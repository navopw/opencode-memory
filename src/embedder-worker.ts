/**
 * Child process that owns the ONNX runtime. Never imported by the plugin.
 *
 * onnxruntime-node is a NAPI addon, and loading it into the OpenCode process
 * turns every Ctrl+C into a hard crash: Bun tears down the JS VM while the
 * addon still holds native state, the addon then creates a JS error through a
 * dead napi_env, and Bun panics with "NAPI FATAL ERROR: Error::New
 * napi_create_error". Running the addon here keeps the host from ever dlopening
 * it, which is the only reliable way to avoid that teardown path.
 *
 * Protocol: newline-delimited JSON, requests on stdin, responses on stdout.
 *   in   {"id":1,"text":"...","isQuery":true}
 *   out  {"id":1,"vector":[...]}  |  {"id":1,"error":"..."}
 *   boot {"ready":true}           |  {"ready":false,"error":"..."}
 *        {"downloading":true} before either, if the model is not on disk yet
 */
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { type Lock, tryLock } from "./lock.ts"

// stdout is the protocol channel, and transformers.js writes progress and
// warnings to it. Move that chatter to stderr before the library is loaded.
console.log = console.info = console.debug = console.warn = (...args: unknown[]) => console.error(...args)

type WorkerConfig = {
	model: string
	/** Commit of the model repository, or empty for its newest state. */
	revision: string
	pooling: "cls" | "mean"
	queryPrefix: string
	documentPrefix: string
	idleMs: number
	maxChars: number
}

type EmbedRequest = { id: number; text: string; isQuery: boolean }

const send = (message: unknown) => {
	try {
		process.stdout.write(`${JSON.stringify(message)}\n`)
	} catch {
		// The parent is gone; the stdin watcher below will end the process.
	}
}

/**
 * Writes straight to the descriptor. The fatal paths below kill this process on
 * the next line, which can discard a buffered stdout write and leave the host
 * reporting a generic "exited before it was ready" instead of the real cause.
 */
const sendFatal = (message: unknown) => {
	const buffer = Buffer.from(`${JSON.stringify(message)}\n`)
	let offset = 0
	// Bounded: a host that is not draining the pipe must not wedge this process.
	for (let attempt = 0; attempt < 1000 && offset < buffer.length; attempt++) {
		try {
			offset += fs.writeSync(1, buffer, offset, buffer.length - offset)
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EAGAIN") return
		}
	}
}

/**
 * Leaves without running JS or native teardown. Exiting cleanly would unwind
 * the ONNX runtime through NAPI, which is exactly the crash this process exists
 * to keep away from the host.
 */
const hardExit = (): never => {
	process.kill(process.pid, "SIGKILL")
	throw new Error("unreachable")
}

const parseConfig = (): WorkerConfig => {
	const raw = process.argv[2]
	if (!raw) {
		sendFatal({ ready: false, error: "worker started without a config argument" })
		hardExit()
	}
	return JSON.parse(raw) as WorkerConfig
}

const config = parseConfig()

let idleTimer: ReturnType<typeof setTimeout> | undefined
/** A host that stopped asking is a host that no longer needs a resident model. */
const resetIdle = () => {
	if (idleTimer) clearTimeout(idleTimer)
	idleTimer = setTimeout(hardExit, config.idleMs)
	idleTimer.unref?.()
}

// The parent's end of the pipe closes when OpenCode exits, whether it exited
// cleanly or was killed. Either way there is nothing left to serve. Only a
// download is finished first, or a few short runs would never complete it.
let downloading = false
let orphaned = false
const onHostGone = () => {
	orphaned = true
	if (!downloading) hardExit()
}
process.stdin.on("end", onHostGone)
process.stdin.on("close", onHostGone)
process.stdin.on("error", onHostGone)
process.stdin.resume()

type Extractor = (
	input: string,
	options: { pooling: "cls" | "mean"; normalize: boolean },
) => Promise<{ tolist: () => number[][] }>

/** Outside the package, so that an update of the plugin does not download the model again. */
function modelFolder(): string {
	const cache = process.env.XDG_CACHE_HOME ?? ""
	const root = path.isAbsolute(cache) ? cache : path.join(os.homedir(), ".cache")
	return path.join(root, "opencode-memory", "models")
}

/** What the library reads of a model. Weights and settings, no code. */
const MODEL_FILES = ["config.json", "tokenizer_config.json", "tokenizer.json", path.join("onnx", "model.onnx")]

/** Lies in the model folders the plugin has made, and it deletes only there. Its date is the last use. */
const USED = "last-used"

/** Another window can run an older version that still needs its own model. */
const KEEP_UNUSED_MS = 30 * 24 * 60 * 60 * 1000

/** What a download leaves free, so that others can go on writing. */
const KEEP_FREE_BYTES = 100 * 1024 * 1024

/** All files below a folder. Links are not followed, what they lead to is not the plugin's. */
function filesIn(folder: string): string[] {
	let entries: fs.Dirent[] = []
	try {
		entries = fs.readdirSync(folder, { withFileTypes: true })
	} catch {
		// Not readable, so not the plugin's either.
	}
	return entries.flatMap((entry) =>
		entry.isDirectory() ? filesIn(path.join(folder, entry.name)).map((name) => path.join(entry.name, name)) : [entry.name],
	)
}

function canWrite(folder: string): boolean {
	try {
		fs.mkdirSync(folder, { recursive: true })
		fs.accessSync(folder, fs.constants.W_OK)
		return true
	} catch {
		return false
	}
}

/** Unknown counts as enough: some file systems do not say, and then the download has to find out. */
function freeBytes(folder: string): number {
	try {
		const { blocks, bavail, bsize } = fs.statfsSync(folder)
		return blocks ? bavail * bsize : Infinity
	} catch {
		return Infinity
	}
}

/** Also deletes the models of earlier versions and settings, but none that somebody else has put there. */
function markUsed(folder: string, model: string) {
	try {
		const own = path.join(model, USED)
		if (fs.existsSync(own)) fs.writeFileSync(own, "")
		for (const name of filesIn(folder)) {
			if (path.basename(name) !== USED) continue
			const mark = path.join(folder, name)
			if (Date.now() - fs.statSync(mark).mtimeMs > KEEP_UNUSED_MS)
				fs.rmSync(path.dirname(mark), { recursive: true, force: true })
		}
	} catch {
		// A folder that can only be read is fine, too.
	}
}

/**
 * The library never fetches a file again that is there, not even a broken one.
 * Hugging Face names the checksum of each file, so only what really differs is
 * deleted. Any other reason why a model does not load must not cost a download.
 */
async function removeDamaged(model: string, url: string) {
	for (const name of filesIn(model)) {
		if (name === USED) continue
		const file = path.join(model, name)
		if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) continue
		const head = { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(10_000) } as const
		const answer = await fetch(`${url}${name}`, head).catch(() => null)
		const [expected] = /[0-9a-f]{64}|[0-9a-f]{40}/.exec(answer?.headers.get("x-linked-etag") ?? "") ?? []
		if (!expected) continue
		const content = fs.readFileSync(file)
		// Large files have a SHA-256, small ones the id that git gives them.
		const hash = expected.length === 64 ? createHash("sha256") : createHash("sha1").update(`blob ${content.length}\0`)
		if (hash.update(content).digest("hex") !== expected) fs.rmSync(file, { force: true })
	}
}

async function loadModel(): Promise<Extractor> {
	const { env, pipeline } = await import("@huggingface/transformers")
	// Not the option for it: the library reads some files from the newest state in
	// any case. This way there is no address without the revision.
	env.remotePathTemplate = `{model}/resolve/${config.revision || "main"}/`
	const url = `${env.remoteHost}${config.model}/resolve/${config.revision || "main"}/`
	const homeIn = (folder: string) => path.join(folder, config.revision, config.model)

	const load = async (folder: string, local_files_only: boolean, progress_callback?: (event: object) => void) => {
		env.cacheDir = path.join(folder, config.revision)
		const options = { local_files_only, progress_callback }
		const loaded = (await pipeline("feature-extraction", config.model, options)) as unknown as Extractor
		markUsed(folder, homeIn(folder))
		return loaded
	}
	// Looked up here first: even for local files only, the library asks the network
	// about missing ones, which can hang.
	const loadLocal = async (folder: string) =>
		MODEL_FILES.every((name) => fs.existsSync(path.join(homeIn(folder), name)))
			? load(folder, true).catch(() => null)
			: null

	// The second one is inside the package, where every version up to 0.5.0 kept
	// the model. It still serves when the first one cannot be written.
	const folders = [modelFolder(), env.cacheDir as string]
	for (const folder of folders) {
		const local = await loadLocal(folder)
		if (local) return local
	}

	send({ downloading: true })
	const folder = folders.find(canWrite)
	if (!folder) throw new Error(`no folder for the model can be written, tried ${folders.join(" and ")}`)
	// Several OpenCode windows can start at once. One downloads, the others wait
	// for its files.
	const lockFile = path.join(folder, "download.lock")
	let lock: Lock | null
	while (!(lock = tryLock(lockFile, 60_000))) {
		await new Promise((resolve) => setTimeout(resolve, 500))
	}
	downloading = true
	try {
		const finished = await loadLocal(folder)
		if (finished) return finished
		// Hundreds of megabytes each, left behind by downloads that were killed.
		for (const name of filesIn(folder)) {
			if (/\.tmp\.\d+\./.test(name)) fs.rmSync(path.join(folder, name), { force: true })
		}
		const home = homeIn(folder)
		if (!fs.existsSync(home)) {
			fs.mkdirSync(home, { recursive: true })
			fs.writeFileSync(path.join(home, USED), "")
		} else if (fs.existsSync(path.join(home, USED))) await removeDamaged(home, url)
		return await load(folder, false, (event) => {
			// Keeps the lock from looking abandoned while the download makes progress,
			// or on a slow line another window would delete it halfway and start over.
			try {
				fs.utimesSync(lockFile, new Date(), new Date())
			} catch {
				// Only a hint for the others.
			}
			const { loaded = 0, total = 0 } = event as { loaded?: number; total?: number }
			if (total > loaded && total - loaded + KEEP_FREE_BYTES > freeBytes(folder))
				throw new Error(`not enough free space for the model in ${folder}`)
		})
	} finally {
		downloading = false
		lock.release()
	}
}

let extractor: Extractor
try {
	extractor = await loadModel()
	if (orphaned) hardExit()
	send({ ready: true })
} catch (e) {
	sendFatal({ ready: false, error: String(e) })
	hardExit()
}

async function handle(line: string) {
	let request: EmbedRequest
	try {
		request = JSON.parse(line) as EmbedRequest
	} catch {
		return
	}
	resetIdle()
	try {
		const prefix = request.isQuery ? config.queryPrefix : config.documentPrefix
		const output = await extractor(prefix + request.text.slice(0, config.maxChars), {
			pooling: config.pooling,
			normalize: true,
		})
		send({ id: request.id, vector: output.tolist()[0] })
	} catch (e) {
		send({ id: request.id, error: String(e) })
	}
	resetIdle()
}

let buffered = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk: string) => {
	buffered += chunk
	for (;;) {
		const newline = buffered.indexOf("\n")
		if (newline < 0) break
		const line = buffered.slice(0, newline).trim()
		buffered = buffered.slice(newline + 1)
		if (line) void handle(line)
	}
})

resetIdle()

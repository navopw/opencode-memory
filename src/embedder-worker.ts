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
import * as fs from "node:fs"
import * as path from "node:path"
import { type Lock, tryLock } from "./lock.ts"

// stdout is the protocol channel, and transformers.js writes progress and
// warnings to it. Move that chatter to stderr before the library is loaded.
console.log = console.info = console.debug = console.warn = (...args: unknown[]) => console.error(...args)

type WorkerConfig = {
	model: string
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

async function loadModel(): Promise<Extractor> {
	const { env, pipeline } = await import("@huggingface/transformers")
	const load = (local_files_only: boolean, progress_callback?: () => void) =>
		pipeline("feature-extraction", config.model, { local_files_only, progress_callback }) as unknown as Promise<Extractor>
	const loadLocal = () => load(true).catch(() => null)

	// Looked up here first: even for local files only, the library asks the network
	// about missing ones, which can hang.
	const cacheDir = env.cacheDir as string
	const local = fs.existsSync(path.join(cacheDir, config.model, "onnx", "model.onnx")) && (await loadLocal())
	if (local) return local

	send({ downloading: true })
	// Several OpenCode windows can start at once. One downloads, the others wait
	// for its files.
	fs.mkdirSync(cacheDir, { recursive: true })
	const lockFile = path.join(cacheDir, "download.lock")
	let lock: Lock | null
	while (!(lock = tryLock(lockFile, 60_000))) {
		await new Promise((resolve) => setTimeout(resolve, 500))
	}
	downloading = true
	try {
		const finished = await loadLocal()
		if (finished) return finished
		// Up to 470 MB each, left behind by downloads that were killed.
		for (const name of fs.readdirSync(cacheDir, { recursive: true }) as string[]) {
			if (/\.tmp\.\d+\./.test(name)) fs.rmSync(path.join(cacheDir, name), { force: true })
		}
		return await load(false, () => {
			// Keeps the lock from looking abandoned while the download makes progress,
			// or on a slow line another window would delete it halfway and start over.
			try {
				fs.utimesSync(lockFile, new Date(), new Date())
			} catch {
				// Only a hint for the others.
			}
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

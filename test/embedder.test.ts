/**
 * Exercises the real out-of-process embedder path: a spawned process, the
 * handshake, and stdio framing. A stub interpreter stands in for bun so no
 * model is loaded; see fixtures/embedder-runtime.sh.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { DEFAULTS, resolveConfig, type Config } from "../src/config.ts"
import {
	embed,
	embedInTime,
	holdEmbedder,
	isEmbedderReady,
	resetEmbedders,
	setEmbedderLogger,
	warmEmbedder,
} from "../src/embedding.ts"
import { createTools } from "../src/tools/index.ts"

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures")
const runtime = path.join(fixtures, "embedder-runtime.sh")

let warnings: string[] = []

const configFor = (mode: string, overrides: Partial<Config> = {}): Config => {
	process.env.FAKE_EMBEDDER_MODE = mode
	return { ...DEFAULTS, embeddingModel: `test/${mode}`, queryPrefix: "Q:", documentPrefix: "D:", ...overrides }
}

beforeEach(() => {
	fs.chmodSync(runtime, 0o755)
	process.env.OPENCODE_MEMORY_RUNTIME = runtime
	process.env.FAKE_EMBEDDER_BUN = process.execPath
	process.env.FAKE_EMBEDDER_WORKER = path.join(fixtures, "fake-embedder-worker.ts")
	warnings = []
	setEmbedderLogger((message) => warnings.push(message))
})

afterEach(() => {
	resetEmbedders()
	setEmbedderLogger(() => {})
	delete process.env.OPENCODE_MEMORY_RUNTIME
	delete process.env.FAKE_EMBEDDER_BUN
	delete process.env.FAKE_EMBEDDER_WORKER
	delete process.env.FAKE_EMBEDDER_MODE
	delete process.env.FAKE_EMBEDDER_SPAWN_LOG
})

describe("out-of-process embedder", () => {
	test("embeds through a spawned worker", async () => {
		const config = configFor("ready")
		// "D:" + "hello", the document prefix applied inside the worker.
		const vector = await embed(config, "hello", false)
		expect(vector).toEqual([7, expect.any(Number), 0])
	})

	test("passes the query and document prefixes to the worker", async () => {
		const config = configFor("ready")
		const asQuery = await embed(config, "hello", true)
		const asDocument = await embed(config, "hello", false)
		// The worker reports prefixed length and which prefix it applied.
		expect(asQuery?.[2]).toBe(1)
		expect(asDocument?.[2]).toBe(0)
		expect(asQuery?.[0]).toBe(7)
	})

	test("reuses one worker across calls", async () => {
		const config = configFor("ready")
		expect(isEmbedderReady(config)).toBe(false)
		await embed(config, "first", false)
		expect(isEmbedderReady(config)).toBe(true)
		expect(await embed(config, "second", false)).not.toBeNull()
	})

	test("reports a per-request failure as no vector", async () => {
		const config = configFor("ready")
		expect(await embed(config, "__fail__", false)).toBeNull()
		// The worker stays usable after a failed request.
		expect(await embed(config, "fine", false)).not.toBeNull()
	})

	test("falls back to keywords and warns when the model cannot load", async () => {
		const config = configFor("fail-load")
		expect(await embed(config, "hello", false)).toBeNull()
		expect(isEmbedderReady(config)).toBe(false)
		expect(warnings.join()).toContain("fake load failure")
	})

	test("does not retry a failed load on every call", async () => {
		const config = configFor("fail-load")
		await embed(config, "hello", false)
		const afterFirst = warnings.length
		await embed(config, "hello", false)
		expect(warnings.length).toBe(afterFirst)
	})

	test("retries once the backoff has passed", async () => {
		const config = configFor("fail-load", { embedderRetryMs: 0 })
		await embed(config, "hello", false)
		const afterFirst = warnings.length
		await embed(config, "hello", false)
		expect(warnings.length).toBeGreaterThan(afterFirst)
	})

	test("forgets a worker that exits, so the next call starts a new one", async () => {
		const config = configFor("exit-early")
		await embed(config, "hello", false)
		expect(isEmbedderReady(config)).toBe(false)
	})

	test("survives an interpreter that cannot be started", async () => {
		// A spawn error settles the start promise and reports the exit in the same
		// synchronous turn, so the exit callback runs before the awaited embedder
		// binding exists. Reading it there used to throw an uncaught ReferenceError.
		const config = configFor("ready")
		process.env.OPENCODE_MEMORY_RUNTIME = path.join(fixtures, "does-not-exist")
		expect(await embed(config, "hello", false)).toBeNull()
		expect(isEmbedderReady(config)).toBe(false)
		expect(warnings.join()).toContain("ENOENT")
	})

	test("does not respawn a worker that keeps dying without answering", async () => {
		// Each spawn loads a model, so a crash loop here would be expensive.
		const spawns = path.join(fixtures, "spawns.log")
		fs.writeFileSync(spawns, "")
		process.env.FAKE_EMBEDDER_SPAWN_LOG = spawns
		const config = configFor("crash")
		for (let i = 0; i < 5; i++) await embed(config, `call ${i}`, false)
		expect(fs.readFileSync(spawns, "utf8").trim().split("\n").filter(Boolean).length).toBe(1)
		fs.rmSync(spawns, { force: true })
	})

	test("respawns a worker that exited after doing its job", async () => {
		// The idle timeout is a normal exit, so the next call must not be delayed.
		const spawns = path.join(fixtures, "spawns.log")
		fs.writeFileSync(spawns, "")
		process.env.FAKE_EMBEDDER_SPAWN_LOG = spawns
		const config = configFor("serve-once")
		expect(await embed(config, "first", false)).not.toBeNull()
		expect(await embed(config, "second", false)).not.toBeNull()
		expect(fs.readFileSync(spawns, "utf8").trim().split("\n").filter(Boolean).length).toBe(2)
		fs.rmSync(spawns, { force: true })
	})

	test("respawns a worker that timed out before it was asked anything", async () => {
		// Regression: this counted as a crash, so whoever opened OpenCode and came
		// back later got keyword search for the next five minutes.
		const config = configFor("idle")
		warmEmbedder(config)
		for (let i = 0; i < 200 && !isEmbedderReady(config); i++) await new Promise((r) => setTimeout(r, 10))
		expect(isEmbedderReady(config)).toBe(true)
		for (let i = 0; i < 200 && isEmbedderReady(config); i++) await new Promise((r) => setTimeout(r, 10))
		expect(isEmbedderReady(config)).toBe(false)
		expect(await embed(config, "hello", false)).not.toBeNull()
	})

	test("releasing the last hold ends a worker that is still loading", async () => {
		const log = path.join(fixtures, "spawns.log")
		fs.writeFileSync(log, "")
		process.env.FAKE_EMBEDDER_SPAWN_LOG = log
		const config = configFor("hang")
		const release = holdEmbedder(config)
		const pending = embed(config, "hello", false)

		const until = async (done: () => boolean) => {
			for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 20))
			return done()
		}
		const pid = () => Number(fs.readFileSync(log, "utf8"))
		const gone = () => {
			try {
				process.kill(pid(), 0)
				return false
			} catch {
				return true
			}
		}
		expect(await until(() => pid() > 0)).toBe(true)
		release()
		expect(await pending).toBeNull()
		expect(await until(gone)).toBe(true)
		expect(warnings).toEqual([])
		fs.rmSync(log, { force: true })
	})

	test("releasing the last hold lets a download finish", async () => {
		// Regression: OpenCode 2 unloads the plugin after a short run. The worker was
		// killed, and the lock it left behind kept every other window waiting.
		const log = path.join(fixtures, "spawns.log")
		fs.writeFileSync(log, "")
		process.env.FAKE_EMBEDDER_SPAWN_LOG = log
		const config = configFor("download")
		const release = holdEmbedder(config)
		expect(await embed(config, "hello", false, false)).toBeNull()
		release()
		for (let i = 0; i < 100 && !fs.readFileSync(log, "utf8").includes("downloaded"); i++) await new Promise((r) => setTimeout(r, 20))
		expect(fs.readFileSync(log, "utf8")).toBe("spawn\ndownloaded\n")
		expect(warnings).toEqual([])
		fs.rmSync(log, { force: true })
	})

	test("embedInTime waits for a model that only has to be loaded", async () => {
		expect(await embedInTime(configFor("ready"), "hello", true)).not.toBeNull()
	})

	test("embedInTime waits no longer than the hook timeout", async () => {
		const started = Date.now()
		expect(await embedInTime(configFor("hang", { hookTimeoutMs: 100 }), "hello", true)).toBeNull()
		expect(Date.now() - started).toBeLessThan(1000)
	})

	test("the tools do not wait for a download", async () => {
		// Regression: a memory was written only after the download, up to three
		// minutes later, and lost if OpenCode was closed before that. A search kept
		// the user waiting for just as long.
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-memory-download-"))
		const config = configFor("download", { dir })
		const tools = createTools({ config, worktree: dir, log: () => {} })
		const started = Date.now()
		const saved = String(await tools.memory_save.execute({ content: "Prefers tabs" }, { worktree: dir } as never))
		expect(saved).toContain("Saved project memory")
		const id = saved.match(/memory (\S+) /)![1]
		expect(await tools.memory_update.execute({ id, content: "Prefers spaces" }, { worktree: dir } as never)).toContain(
			"Updated project memory",
		)
		const recalled = await tools.memory_recall.execute({ query: "spaces" }, { worktree: dir } as never)
		expect(recalled).toContain("1 memory found (embedder unavailable, keyword search only)")
		expect(Date.now() - started).toBeLessThan(5000)
		fs.rmSync(dir, { recursive: true, force: true })
	})

	test("embedInTime does not wait for a download", async () => {
		const config = configFor("download", { hookTimeoutMs: 20_000 })
		const started = Date.now()
		expect(await embedInTime(config, "hello", true)).toBeNull()
		expect(await embedInTime(config, "hello again", true)).toBeNull()
		expect(Date.now() - started).toBeLessThan(5000)
	})
})

describe("the real worker", () => {
	// Runs embedder-worker.ts against a stand-in for the model library.
	const install = () => {
		const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "opencode-memory-worker-")))
		const library = path.join(root, "node_modules", "@huggingface", "transformers")
		fs.mkdirSync(library, { recursive: true })
		for (const file of ["embedder-worker.ts", "lock.ts"])
			fs.copyFileSync(path.join(fixtures, "..", "..", "src", file), path.join(root, file))
		fs.writeFileSync(path.join(library, "package.json"), `{"type":"module","exports":"./index.js"}`)
		fs.writeFileSync(
			path.join(library, "index.js"),
			`import * as fs from "node:fs"
			const cacheDir = ${JSON.stringify(path.join(root, "cache"))}
			export const env = { cacheDir }
			const file = cacheDir + "/m/onnx/model.onnx"
			export async function pipeline(task, model, { local_files_only, progress_callback }) {
				if (!fs.existsSync(file)) {
					// The real one asks the network here, which may never answer.
					if (local_files_only && !fs.existsSync(cacheDir + "/download.lock")) await new Promise(() => {})
					if (local_files_only) throw new Error("not on disk")
					fs.appendFileSync(${JSON.stringify(path.join(root, "downloads"))}, "x")
					fs.mkdirSync(cacheDir + "/m/onnx", { recursive: true })
					// As old as the lock of a download that takes hours.
					fs.utimesSync(cacheDir + "/download.lock", new Date(0), new Date(0))
					progress_callback()
					await new Promise((resolve) => setTimeout(resolve, 700))
					fs.writeFileSync(file, "")
				}
				return async (text) => ({ tolist: () => [[text.length]] })
			}`,
		)
		const options = { model: "m", pooling: "mean", queryPrefix: "", documentPrefix: "", idleMs: 60_000, maxChars: 100 }
		const start = () =>
			Bun.spawn([process.execPath, path.join(root, "embedder-worker.ts"), JSON.stringify(options)], {
				stdin: "pipe",
				stdout: "pipe",
				stderr: "ignore",
			})
		const downloads = () => fs.readFileSync(path.join(root, "downloads"), "utf8").length
		return { root, start, downloads }
	}

	const firstLines = async (child: { stdout: ReadableStream<Uint8Array> }, count: number) => {
		let text = ""
		for await (const chunk of child.stdout as unknown as AsyncIterable<Uint8Array>) {
			text += new TextDecoder().decode(chunk)
			if (text.split("\n").length > count) break
		}
		return text.trim().split("\n").map((line) => JSON.parse(line))
	}

	test("downloads the model once when several start together, and clears up after killed ones", async () => {
		const { root, start, downloads } = install()
		const partial = path.join(root, "cache", "onnx", "model.onnx.tmp.123.abc")
		fs.mkdirSync(path.dirname(partial), { recursive: true })
		fs.writeFileSync(partial, "half a model")

		const workers = [start(), start(), start()]
		for (const lines of await Promise.all(workers.map((worker) => firstLines(worker, 2))))
			expect(lines).toEqual([{ downloading: true }, { ready: true }])
		expect(downloads()).toBe(1)
		expect(fs.existsSync(partial)).toBe(false)
		expect(fs.existsSync(path.join(root, "cache", "download.lock"))).toBe(false)

		// Now it is on disk, so no download is reported.
		const later = start()
		expect(await firstLines(later, 1)).toEqual([{ ready: true }])
		for (const worker of [...workers, later]) worker.stdin.end()
		await Promise.all([...workers, later].map((worker) => worker.exited))
		fs.rmSync(root, { recursive: true, force: true })
	})

	test("finishes a download when OpenCode quits, but does not wait for somebody else's", async () => {
		const { root, start, downloads } = install()
		const first = start()
		await firstLines(first, 1)
		for (let i = 0; i < 100 && !fs.existsSync(path.join(root, "downloads")); i++) await new Promise((r) => setTimeout(r, 10))
		const second = start()
		await firstLines(second, 1)
		second.stdin.end()
		first.stdin.end()

		await second.exited
		const model = path.join(root, "cache", "m", "onnx", "model.onnx")
		expect(fs.existsSync(model)).toBe(false)
		await first.exited
		expect(fs.existsSync(model)).toBe(true)
		expect(downloads()).toBe(1)
		fs.rmSync(root, { recursive: true, force: true })
	})
})

describe("embedderIdleMs", () => {
	test("has a default and is clamped to its bounds", () => {
		expect(DEFAULTS.embedderIdleMs).toBe(30 * 60 * 1000)
		const { config, warnings: w } = resolveConfig({ embedderIdleMs: 1 })
		expect(config.embedderIdleMs).toBe(10_000)
		expect(w.join()).toContain("embedderIdleMs")
	})
})

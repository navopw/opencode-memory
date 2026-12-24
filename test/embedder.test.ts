/**
 * Exercises the real out-of-process embedder path: a spawned process, the
 * handshake, and stdio framing. A stub interpreter stands in for bun so no
 * model is loaded; see fixtures/embedder-runtime.sh.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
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
		const config = configFor("fail-load", { revision: "r1" })
		expect(await embed(config, "hello", false)).toBeNull()
		expect(isEmbedderReady(config)).toBe(false)
		expect(warnings.join()).toContain("fake load failure of test/fail-load at r1")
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
	const roots: string[] = []
	const hubs: { stop: (force: boolean) => unknown }[] = []
	afterEach(() => {
		while (hubs.length) hubs.pop()!.stop(true)
		while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true })
	})

	const FILES = ["config.json", "tokenizer_config.json", "tokenizer.json", "onnx/model.onnx"]

	const install = () => {
		const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "opencode-memory-worker-")))
		roots.push(root)
		const library = path.join(root, "node_modules", "@huggingface", "transformers")
		fs.mkdirSync(library, { recursive: true })
		for (const file of ["embedder-worker.ts", "lock.ts"])
			fs.copyFileSync(path.join(fixtures, "..", "..", "src", file), path.join(root, file))
		fs.writeFileSync(path.join(library, "package.json"), `{"type":"module","exports":"./index.js"}`)
		fs.copyFileSync(path.join(fixtures, "fake-transformers.js"), path.join(library, "index.js"))

		const asked: string[] = []
		// Names the checksums the way Hugging Face does: SHA-256 for large files, git's id for small ones.
		const hub = Bun.serve({
			port: 0,
			fetch: ({ url }) => {
				asked.push(url)
				const name = FILES.find((file) => url.endsWith(`/m/resolve/r1/${file}`))
				if (!name) return new Response(null, { status: 404 })
				const content = `good ${name}`
				const etag = name.endsWith(".onnx")
					? createHash("sha256").update(content).digest("hex")
					: createHash("sha1").update(`blob ${content.length}\0${content}`).digest("hex")
				return new Response(null, { status: 302, headers: { "x-linked-etag": `"${etag}"`, location: "/elsewhere" } })
			},
		})
		hubs.push(hub)

		const models = path.join(root, "xdg", "opencode-memory", "models")
		const start = (env: Record<string, string> = {}, revision = "r1") => {
			const options = { model: "m", revision, pooling: "mean", queryPrefix: "", documentPrefix: "", idleMs: 60_000, maxChars: 100 }
			return Bun.spawn([process.execPath, path.join(root, "embedder-worker.ts"), JSON.stringify(options)], {
				stdin: "pipe",
				stdout: "pipe",
				stderr: "ignore",
				cwd: root,
				env: {
					...process.env,
					HOME: path.join(root, "home"),
					XDG_CACHE_HOME: path.join(root, "xdg"),
					FAKE_LIBRARY: root,
					FAKE_HUB: hub.url.href,
					...env,
				},
			})
		}
		/** Starts a worker, returns what it reports until it is ready or gives up, and ends it. */
		const run = async (env?: Record<string, string>, revision?: string) => {
			const worker = start(env, revision)
			const lines = await firstLines(worker, (line) => "ready" in line)
			worker.stdin.end()
			await worker.exited
			return lines
		}
		const downloads = () => {
			const log = path.join(root, "downloads")
			return fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []
		}
		/** Puts a model where it could be, complete and undamaged. With a date, it is one the plugin has downloaded. */
		const put = (home: string, lastUsed?: number) => {
			for (const name of FILES) {
				fs.mkdirSync(path.dirname(path.join(home, name)), { recursive: true })
				fs.writeFileSync(path.join(home, name), `good ${name}`)
			}
			if (lastUsed) {
				fs.writeFileSync(path.join(home, "last-used"), "")
				fs.utimesSync(path.join(home, "last-used"), new Date(lastUsed), new Date(lastUsed))
			}
			return home
		}
		return { root, models, home: path.join(models, "r1", "m"), start, run, downloads, put, asked }
	}

	const firstLines = async (child: { stdout: ReadableStream<Uint8Array> }, last: (line: object) => boolean) => {
		let text = ""
		const lines = () => text.split("\n").slice(0, -1).map((line) => JSON.parse(line))
		for await (const chunk of child.stdout as unknown as AsyncIterable<Uint8Array>) {
			text += new TextDecoder().decode(chunk)
			if (lines().some(last)) break
		}
		return lines()
	}

	const DAY = 24 * 60 * 60 * 1000
	const DOWNLOADED = [{ downloading: true }, { ready: true }]
	const LOADED = [{ ready: true }]

	test("downloads the model once when several start together, and clears up after killed ones", async () => {
		const { models, home, run, downloads } = install()
		const partial = path.join(home, "onnx", "model.onnx.tmp.123.abc")
		fs.mkdirSync(path.dirname(partial), { recursive: true })
		fs.writeFileSync(partial, "half a model")

		for (const lines of await Promise.all([run(), run(), run()])) expect(lines).toEqual(DOWNLOADED)
		expect(downloads()).toHaveLength(FILES.length)
		expect(fs.existsSync(partial)).toBe(false)
		expect(fs.existsSync(path.join(models, "download.lock"))).toBe(false)

		// Now it is on disk, so no download is reported.
		expect(await run()).toEqual(LOADED)
	})

	test("finishes a download when OpenCode quits, but does not wait for somebody else's", async () => {
		const { root, home, start, downloads } = install()
		const isDownloading = (line: object) => "downloading" in line
		const first = start()
		await firstLines(first, isDownloading)
		for (let i = 0; i < 100 && !fs.existsSync(path.join(root, "downloads")); i++) await new Promise((r) => setTimeout(r, 10))
		const second = start()
		await firstLines(second, isDownloading)
		second.stdin.end()
		first.stdin.end()

		await second.exited
		const model = path.join(home, "onnx", "model.onnx")
		expect(fs.existsSync(model)).toBe(false)
		await first.exited
		expect(fs.existsSync(model)).toBe(true)
		expect(downloads()).toHaveLength(FILES.length)
	})

	test("asks for the pinned commit only, and keeps each commit in a folder of its own", async () => {
		const { models, run, downloads } = install()
		expect(await run()).toEqual(DOWNLOADED)
		expect(await run({}, "r2")).toEqual(DOWNLOADED)
		expect(downloads().filter((url) => url.startsWith("m/resolve/r1/"))).toHaveLength(FILES.length)
		expect(downloads().filter((url) => url.startsWith("m/resolve/r2/"))).toHaveLength(FILES.length)
		// An older version of the plugin still finds its own.
		expect(await run()).toEqual(LOADED)

		// A model without a pinned commit.
		expect(await run({}, "")).toEqual(DOWNLOADED)
		expect(downloads().at(-1)).toBe("m/resolve/main/onnx/model.onnx")
		expect(fs.existsSync(path.join(models, "m", "onnx", "model.onnx"))).toBe(true)
	})

	test("follows XDG_CACHE_HOME only if it is an absolute path", async () => {
		const { root, run } = install()
		await run({ XDG_CACHE_HOME: "cache" })
		expect(fs.existsSync(path.join(root, "home", ".cache", "opencode-memory", "models", "r1", "m"))).toBe(true)
		expect(fs.existsSync(path.join(root, "cache", "opencode-memory"))).toBe(false)
	})

	for (const name of ["config.json", "onnx/model.onnx"])
		test(`downloads a damaged file again, and only that one: ${name}`, async () => {
			const { home, put, run, downloads, asked } = install()
			fs.writeFileSync(path.join(put(home, Date.now()), name), "goo")
			expect(await run()).toEqual(DOWNLOADED)
			expect(downloads()).toEqual([`m/resolve/r1/${name}`])
			expect(asked).toHaveLength(FILES.length)
			expect(await run()).toEqual(LOADED)
		})

	test("does not download a model again that fails to load for another reason", async () => {
		const { home, put, run, downloads } = install()
		put(home, Date.now())
		expect(await run({ FAKE_LOAD_ERROR: "out of memory" })).toEqual([
			{ downloading: true },
			{ ready: false, error: "Error: out of memory" },
		])
		expect(downloads()).toEqual([])
		expect(await run()).toEqual(LOADED)
	})

	test("keeps a damaged file as long as nobody can say what it should be", async () => {
		const { home, put, run } = install()
		const file = path.join(put(home, Date.now()), "tokenizer.json")
		fs.writeFileSync(file, "goo")
		expect((await run({ FAKE_HUB: "http://127.0.0.1:1/" })).at(-1).error).toContain("tokenizer.json is damaged")
		expect(fs.readFileSync(file, "utf8")).toBe("goo")
	})

	test("uses a model that is still inside the package", async () => {
		const { root, put, run, downloads } = install()
		put(path.join(root, "package", "m"))
		expect(await run({}, "")).toEqual(LOADED)
		expect(downloads()).toEqual([])
	})

	test("keeps the model inside the package when the folder cannot be written", async () => {
		const { root, run, downloads } = install()
		fs.writeFileSync(path.join(root, "file"), "")
		const env = { XDG_CACHE_HOME: path.join(root, "file") }
		expect(await run(env)).toEqual(DOWNLOADED)
		expect(await run(env)).toEqual(LOADED)
		expect(fs.existsSync(path.join(root, "package", "r1", "m", "onnx", "model.onnx"))).toBe(true)
		expect(downloads()).toHaveLength(FILES.length)
	})

	test("does not start a download that would fill the disk", async () => {
		const { models, run, downloads } = install()
		const [, { error }] = await run({ FAKE_SIZE: String(2 ** 60) })
		expect(error).toContain("not enough free space")
		expect(downloads()).toEqual([])
		expect(fs.existsSync(path.join(models, "download.lock"))).toBe(false)
	})

	test("deletes models it has not used for a month, and nothing else", async () => {
		const { models, home, put, run } = install()
		const place = (name: string, lastUsed?: number) => put(path.join(models, name), lastUsed)
		const unused = place("r0/m", Date.now() - 31 * DAY)
		// An older version of the plugin in another window needs this one.
		const elsewhere = place("other/model", Date.now() - 29 * DAY)
		const foreign = place("somebody/else")
		fs.utimesSync(path.join(foreign, "config.json"), new Date(0), new Date(0))
		// Its own model was not used for long either, but is now.
		expect(place("r1/m", Date.now() - 400 * DAY)).toBe(home)

		expect(await run()).toEqual(LOADED)
		expect([unused, elsewhere, foreign, home].map((folder) => fs.existsSync(folder))).toEqual([false, true, true, true])
	})

	test("deletes nothing that somebody else has put there, or that a link leads to", async () => {
		const { root, models, home, put, run, downloads } = install()
		const linked = put(path.join(root, "disk", "model"), Date.now() - 400 * DAY)
		const partial = path.join(root, "disk", "video.tmp.1.mp4")
		fs.writeFileSync(partial, "")
		fs.mkdirSync(models, { recursive: true })
		fs.symlinkSync(path.join(root, "disk"), path.join(models, "linked"))

		// Copied by hand and changed: it is used, but never counts as one of the plugin's.
		const own = path.join(put(home), "tokenizer.json")
		expect(await run()).toEqual(LOADED)
		expect(fs.existsSync(path.join(home, "last-used"))).toBe(false)
		fs.writeFileSync(own, "my own")
		expect((await run()).at(-1).error).toContain("tokenizer.json is damaged")
		expect(fs.readFileSync(own, "utf8")).toBe("my own")
		expect(downloads()).toEqual([])
		expect([linked, partial].map((name) => fs.existsSync(name))).toEqual([true, true])

		// What it downloads itself is marked from the start. A file that is a dead link is downloaded again.
		expect(await run({}, "r2")).toEqual(DOWNLOADED)
		const config = path.join(models, "r2", "m", "config.json")
		expect(fs.existsSync(path.join(models, "r2", "m", "last-used"))).toBe(true)
		fs.rmSync(config)
		fs.symlinkSync(path.join(root, "gone"), config)
		expect((await run({}, "r2"))[0]).toEqual({ downloading: true })
		expect(downloads().at(-1)).toBe("m/resolve/r2/config.json")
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

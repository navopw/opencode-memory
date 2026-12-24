import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import plugin from "../src/index.ts"
import { embed, holdEmbedder, isEmbedderReady, resetEmbedders } from "../src/embedding.ts"
import { clearStoreCache, globalPath, legacyProjectPath, loadMemories } from "../src/store.ts"
import { worktreeOf } from "../src/v2.ts"
import type { V2Context, V2Message, V2Prompt, V2Request, V2Tool } from "../src/v2-types.ts"
import { memory, TEST_SIGNATURE, tmpConfig, useBrokenEmbedder, useEmbedder, writeStore } from "./helpers.ts"

const dirs: string[] = []
const tmpDir = (git = true) => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "opencode-memory-v2-")))
	if (git) fs.mkdirSync(path.join(dir, ".git"))
	dirs.push(dir)
	return dir
}

const freshConfig = () => {
	const config = tmpConfig()
	dirs.push(config.dir)
	return config
}

afterEach(() => {
	resetEmbedders()
	while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true })
	clearStoreCache()
})

/** Stands in for OpenCode 2: collects what the plugin registers and plays it back. */
async function load(config: ReturnType<typeof tmpConfig>, directory = tmpDir()) {
	const hooks = new Map<string, ((event: any) => Promise<void> | void)[]>()
	const run = async (name: string, event: unknown) => {
		for (const hook of hooks.get(name) ?? []) await hook(event)
	}
	const tools = new Map<string, V2Tool>()
	const registration = Promise.resolve({ dispose: async () => {} })
	const host = {
		location: { directory, project: { directory } },
		options: { dir: config.dir, embeddingModel: config.embeddingModel },
		session: {
			hook: (name: string, callback: (event: any) => void) => {
				hooks.set(name, [...(hooks.get(name) ?? []), callback])
				return registration
			},
		},
		tool: {
			transform: (callback: (editor: { add(tool: V2Tool): void }) => void) => {
				callback({ add: (tool) => tools.set(tool.name, tool) })
				return registration
			},
		},
	} as unknown as V2Context
	const cleanup = await plugin.setup(host)

	return {
		cleanup,
		directory,
		hooks,
		tools,
		call: async (name: string, input: Record<string, unknown>) => (await tools.get(name)!.execute(input)).content,
		/** Admits a prompt and returns the message OpenCode would store for it. */
		prompt: async (text: string, sessionID: string, metadata?: Record<string, unknown>): Promise<V2Message> => {
			const event: V2Prompt = { sessionID, prompt: { text }, metadata }
			await run("prompt", event)
			expect(event.prompt.text).toBe(text)
			return { role: "user", content: [{ type: "text", text }], metadata: event.metadata }
		},
		request: async (messages: V2Message[], name = "context", sessionID = "ses_test"): Promise<V2Request> => {
			const event: V2Request = { sessionID, system: [{ type: "text", text: "base" }], messages }
			await run(name, event)
			return event
		},
	}
}

const texts = (message: V2Message) => (message.content as { text: string }[]).map((part) => part.text)
const QUESTION = "how do deploys reach the staging cluster"
const deploys = () => memory({ content: "Deploys use the staging cluster", embedding: [] })

describe("entry point", () => {
	test("serves both major versions from one default export", () => {
		expect(plugin.id).toBe("opencode-memory")
		expect(typeof plugin.server).toBe("function")
		expect(typeof plugin.setup).toBe("function")
	})

	test("leaves the process it is loaded into alone", () => {
		// Regression: a dependency replaced process.emit, process.reallyExit and
		// fs.close in OpenCode, and listened to its signals.
		const entry = path.join(import.meta.dir, "..", "src", "index.ts")
		const script = `
			import fs from "node:fs"
			const state = () => [process.emit, process.reallyExit, fs.close, fs.closeSync, process.listenerCount("SIGTERM")]
			const before = state()
			await import(${JSON.stringify(entry)})
			process.stdout.write(String(state().every((value, i) => value === before[i])))
		`
		expect(Bun.spawnSync([process.execPath, "-e", script]).stdout.toString()).toBe("true")
	})
})

describe("project folder", () => {
	const at = (directory: string, project: string) => worktreeOf({ directory, project: { directory: project } })

	test("is the checkout that OpenCode reports, from any folder inside it", () => {
		const root = tmpDir()
		const sub = path.join(root, "a", "b")
		fs.mkdirSync(sub, { recursive: true })
		expect(at(root, root)).toBe(root)
		expect(at(sub, root)).toBe(root)
	})

	test("accepts the .git file of a linked worktree", () => {
		const root = tmpDir(false)
		fs.writeFileSync(path.join(root, ".git"), "gitdir: elsewhere\n")
		expect(at(root, root)).toBe(root)
	})

	test("is the filesystem root outside of git, where OpenCode 1 keeps those memories", () => {
		const plain = tmpDir(false)
		expect(at(plain, plain)).toBe("/")
	})

	test("opens the store OpenCode 1 wrote for a folder outside of git", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		writeStore(legacyProjectPath(config.dir, "/"), [deploys()])
		const host = await load(config, tmpDir(false))
		expect(await host.call("memory_list", {})).toContain("staging cluster")
	})
})

describe("tools", () => {
	test("are offered to the model directly, under the same names", async () => {
		const { tools } = await load(freshConfig())
		expect([...tools.keys()]).toEqual([
			"memory_save",
			"memory_recall",
			"memory_list",
			"memory_update",
			"memory_forget",
		])
		for (const tool of tools.values()) expect(tool.options.codemode).toBe(false)
	})

	test("declare an input schema that OpenCode can validate with", async () => {
		const { tools } = await load(freshConfig())
		const validate = (input: unknown) => tools.get("memory_save")!.input["~standard"].validate(input)
		expect((await validate({ content: "x" })).issues).toBeUndefined()
		expect((await validate({ content: "x", type: "nonsense" })).issues).toHaveLength(1)
	})

	test("save, recall, list, update and forget", async () => {
		const config = freshConfig()
		useEmbedder(config)
		const host = await load(config)

		const saved = await host.call("memory_save", { content: "Deploys use the staging cluster" })
		const id = saved.match(/memory (\S+?):/)![1]
		expect(await host.call("memory_recall", { query: "staging cluster" })).toContain(id)
		expect(await host.call("memory_list", {})).toContain("Project memories (1)")
		expect(await host.call("memory_update", { id, content: "Deploys use canaries" })).toContain("canaries")
		expect(await host.call("memory_forget", { id })).toContain("Forgot project memory")
		expect(await host.call("memory_list", {})).toContain("No memories stored yet")
		expect(fs.existsSync(path.join(host.directory, ".opencode", "memory-id"))).toBe(true)
	})
})

describe("hooks", () => {
	test("do not have to run before memories get the vectors of a new model", async () => {
		const config = freshConfig()
		useEmbedder(config)
		const file = globalPath(config.dir)
		writeStore(file, [memory({ embeddingModel: "former/model#mean" })])
		await load(config)
		const model = () => loadMemories(file, config)[0].embeddingModel
		for (let i = 0; i < 50 && model() !== TEST_SIGNATURE; i++) await new Promise((r) => setTimeout(r, 20))
		expect(model()).toBe(TEST_SIGNATURE)
	})

	test("add the memory block to the system prompt of every request that repeats the conversation", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		const host = await load(config)
		expect((await host.request([])).system).toHaveLength(1)

		writeStore(globalPath(config.dir), [deploys()])
		const first = await host.request([])
		expect(first.system[1].text).toContain("## Persistent memory")
		for (const name of ["context", "compaction", "generate"])
			expect((await host.request([], name)).system).toEqual(first.system)
	})

	test("keep memories out of the prompt text but show them to the model in every request", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		writeStore(globalPath(config.dir), [deploys()])
		const host = await load(config)

		const stored = await host.prompt(QUESTION, "ses_keep", { source: "test" })
		expect(stored.metadata?.source).toBe("test")

		const first = (await host.request([stored])).messages
		expect(texts(first[0])[0]).toBe(QUESTION)
		// OpenCode can join the parts into one string.
		expect(texts(first[0]).join("")).toContain(`${QUESTION}\n\n<memory-context>`)

		const next = await host.prompt(QUESTION, "ses_keep")
		const second = (await host.request([stored, { role: "assistant", content: [] }, next])).messages
		expect(second[0]).toEqual(first[0])
		expect(texts(second[2])).toEqual([QUESTION])
	})

	test("remember what a session has seen when OpenCode reloads the plugin", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		writeStore(globalPath(config.dir), [deploys()])

		const before = await load(config)
		expect((await before.prompt(QUESTION, "ses_reload")).metadata).toBeDefined()
		before.cleanup()
		const after = await load(config, before.directory)
		expect((await after.prompt(QUESTION, "ses_reload")).metadata).toBeUndefined()
	})

	test("show a memory again after compaction removed the message it was added to", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		writeStore(globalPath(config.dir), [deploys()])
		const host = await load(config)

		const first = await host.prompt(QUESTION, "ses_compact")
		expect(first.metadata).toBeDefined()
		expect((await host.prompt(QUESTION, "ses_compact")).metadata).toBeUndefined()
		await host.request([first], "compaction", "ses_other")
		expect((await host.prompt(QUESTION, "ses_compact")).metadata).toBeUndefined()
		await host.request([first], "compaction", "ses_compact")
		expect((await host.prompt(QUESTION, "ses_compact")).metadata).toBeDefined()
	})

	test("nudge towards memory_save when the user asks to remember something", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		const host = await load(config)
		const { messages } = await host.request([await host.prompt("remember that I prefer tabs", "ses_nudge")])
		expect(texts(messages[0])[1]).toContain("memory_save")
	})

	test("leave the turn alone when the store cannot be read", async () => {
		const config = freshConfig()
		useBrokenEmbedder(config)
		fs.mkdirSync(globalPath(config.dir), { recursive: true })
		const host = await load(config)
		const warn = console.warn
		const warnings: string[] = []
		console.warn = (message: string) => void warnings.push(message)
		try {
			const stored = await host.prompt(QUESTION, "ses_broken")
			expect(stored.metadata).toBeUndefined()
			expect((await host.request([stored])).messages).toEqual([stored])
		} finally {
			console.warn = warn
		}
		expect(warnings.length).toBeGreaterThan(0)
	})
})

describe("unloading", () => {
	test("stops the embedder with the last folder that uses it, and not before", async () => {
		const config = freshConfig()
		useEmbedder(config)
		const first = await load(config)
		const second = await load(config)

		first.cleanup()
		first.cleanup()
		expect(isEmbedderReady(config)).toBe(true)
		second.cleanup()
		expect(isEmbedderReady(config)).toBe(false)
		// A call that is still running must not start it again.
		expect(await embed(config, "late", true)).toBeNull()
	})

	test("lets a reloaded plugin use the embedder again", async () => {
		const config = freshConfig()
		holdEmbedder(config)()
		const release = holdEmbedder(config)
		useEmbedder(config)
		expect(await embed(config, "again", true)).not.toBeNull()
		release()
	})
})

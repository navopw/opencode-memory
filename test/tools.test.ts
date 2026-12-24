import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "node:fs"
import { embeddingSignature, type Config } from "../src/config.ts"
import { setEmbedder } from "../src/embedding.ts"
import { coreBlock } from "../src/prompt.ts"
import { clearStoreCache, globalPath, loadStore, projectIdPath, projectPath } from "../src/store.ts"
import { createTools } from "../src/tools/index.ts"
import { cleanup, ctxFor, fakeEmbed, memory, toolCtx, tmpConfig, useBrokenEmbedder, useEmbedder, writeStore } from "./helpers.ts"

const configs: ReturnType<typeof tmpConfig>[] = []

afterEach(() => {
	while (configs.length) cleanup(configs.pop()!)
	clearStoreCache()
})

function setup(overrides: Parameters<typeof tmpConfig>[0] = {}, embedder: "ok" | "broken" = "ok") {
	const config = tmpConfig(overrides)
	configs.push(config)
	if (embedder === "ok") useEmbedder(config)
	else useBrokenEmbedder(config)
	const tools = createTools(ctxFor(config))
	const worktree = config.dir
	const call = async <K extends keyof typeof tools>(
		name: K,
		args: Parameters<(typeof tools)[K]["execute"]>[0],
	): Promise<string> => {
		const result = await tools[name].execute(args as never, toolCtx(worktree))
		return typeof result === "string" ? result : result.output
	}
	return { config, worktree, call }
}

describe("arguments", () => {
	test("outside the schema are refused, because OpenCode 1 does not check them", async () => {
		// Regression: these were reported as saved, and dropped as damaged records
		// the next time the store was read.
		const { config, worktree, call } = setup()
		for (const wrong of [{ type: "rule" }, { tags: "a,b" }, { pinned: "true" }, { scope: "user" }]) {
			const answer = await call("memory_save", { content: "Prefers tabs", ...wrong } as never)
			expect(answer).toContain("Invalid arguments")
			expect(answer).toContain(Object.keys(wrong)[0])
		}
		expect(loadStore(projectPath(config, worktree), config).data.memories).toHaveLength(0)
	})

	test("that are null count as not given", async () => {
		const { call } = setup()
		const saved = await call("memory_save", { content: "Prefers tabs", type: null, tags: null, scope: null } as never)
		expect(saved).toContain("Saved project memory")
		expect(await call("memory_list", { type: null, limit: null } as never)).toContain("Prefers tabs")
	})
})

describe("memory_save", () => {
	test("saves, then finds it again through memory_recall", async () => {
		const { call } = setup()

		const saved = await call("memory_save", { content: "The deploy pipeline runs on Buildkite", type: "fact" })
		expect(saved).toContain("Saved project memory")

		const found = await call("memory_recall", { query: "where does the deploy pipeline run" })
		expect(found).toContain("Buildkite")
	})

	test("routes global and project scopes to different stores", async () => {
		const { config, worktree, call } = setup()

		await call("memory_save", { content: "Prefers tabs over spaces", scope: "global" })
		await call("memory_save", { content: "This repo uses Bun", scope: "project" })

		expect(loadStore(globalPath(config.dir), config).data.memories).toHaveLength(1)
		expect(loadStore(projectPath(config, worktree), config).data.memories).toHaveLength(1)
	})

	test("updates in place instead of duplicating identical content", async () => {
		const { config, worktree, call } = setup()

		await call("memory_save", { content: "Prefers tabs", tags: ["style"] })
		const again = await call("memory_save", { content: "  prefers   TABS  ", tags: ["formatting"] })

		expect(again).toContain("Updated existing")
		const stored = loadStore(projectPath(config, worktree), config).data.memories
		expect(stored).toHaveLength(1)
		expect(stored[0].tags.sort()).toEqual(["formatting", "style"])
	})

	test("refuses a near-duplicate and points at the existing memory", async () => {
		const { config, worktree, call } = setup()

		const first = await call("memory_save", { content: "Prefers dark mode" })
		const id = first.match(/memory (\S+):/)![1]

		const second = await call("memory_save", { content: "Prefers dark mode!" })
		expect(second).toContain("Not saved")
		expect(second).toContain(id)
		expect(second).toContain("memory_update")
		expect(loadStore(projectPath(config, worktree), config).data.memories).toHaveLength(1)
	})

	test("refuses for a project what is already known everywhere, but not the other way round", async () => {
		for (const embedder of ["ok", "broken"] as const) {
			const { call } = setup({}, embedder)
			await call("memory_save", { content: "Prefers dark mode", scope: "global" })
			const refused = await call("memory_save", { content: "Prefers dark mode" })
			expect(refused).toContain("similar global memory")
			// Not to "revise" it: that would change it for every other project too.
			expect(refused).not.toContain("memory_update")
			expect(refused).toContain("force=true")

			await call("memory_save", { content: "Uses tabs" })
			expect(await call("memory_save", { content: "Uses tabs", scope: "global" })).toContain("Saved global memory")
		}
	})

	test("saves a memory that differs in a number, a name or a \"not\", however similar the vectors are", async () => {
		const { config, worktree, call } = setup({ duplicateThreshold: 0.5 })
		for (const content of [
			"Logs of the web shop are kept for 14 days",
			"Logs of the web shop are kept for 90 days",
			"Logs of the admin panel are kept for 90 days",
			"Logs of the admin panel are not kept for 90 days",
		])
			expect(await call("memory_save", { content })).toContain("Saved")
		expect(await call("memory_save", { content: "For 14 days the web shop logs are kept" })).toContain("Not saved")
		expect(loadStore(projectPath(config, worktree), config).data.memories).toHaveLength(4)
	})

	test("names the similar memory it has kept, so that a correction can replace it", async () => {
		const { call } = setup({ duplicateThreshold: 0.5 })
		expect(await call("memory_save", { content: "Logs are kept for 7 days", scope: "global" })).not.toContain("Note:")
		const first = await call("memory_save", { content: "Logs are kept for 14 days" })
		// A project can differ from what holds everywhere else.
		expect(first).not.toContain("Note:")
		const id = first.match(/memory (\S+):/)![1]

		const second = await call("memory_save", { content: "Logs are kept for 90 days" })
		expect(second).toContain("Saved project memory")
		expect(second).toContain("delete it with memory_forget")
		expect(second).toContain(`[${id}][project][fact] "Logs are kept for 14 days"`)
		expect(await call("memory_save", { content: "Uses Bun" })).not.toContain("Note:")
	})

	test("force overrides the near-duplicate check", async () => {
		const { config, worktree, call } = setup()

		await call("memory_save", { content: "Prefers dark mode" })
		const forced = await call("memory_save", { content: "Prefers dark mode!", force: true })

		expect(forced).toContain("Saved project memory")
		expect(loadStore(projectPath(config, worktree), config).data.memories).toHaveLength(2)
	})

	test("still saves when the embedder is unavailable, and says so", async () => {
		const { config, worktree, call } = setup({}, "broken")

		const saved = await call("memory_save", { content: "Prefers tabs" })
		expect(saved).toContain("embedder unavailable")
		expect(loadStore(projectPath(config, worktree), config).data.memories[0].embeddingModel).toBeNull()
	})

	test("points out that a long pinned memory is cut off", async () => {
		const { call } = setup()
		const content = `Never push to main ${"or to a release branch ".repeat(8)}unless asked`
		const saved = await call("memory_save", { content, pinned: true })
		expect(saved).toContain("first 140 characters")
		const id = saved.match(/memory (\S+):/)![1]
		expect(await call("memory_update", { id, content: "Never push to main unless asked" })).not.toContain("first 140")
	})

	test("rejects whitespace-only content", async () => {
		const { call } = setup()
		expect(await call("memory_save", { content: "   " })).toContain("nothing saved")
	})
})

describe("memory_recall", () => {
	test("backfills vectors saved during an outage, then matches semantically", async () => {
		const { config, worktree, call } = setup({}, "broken")
		await call("memory_save", { content: "The deploy pipeline runs on Buildkite" })

		// The model comes back, and recall re-embeds what the outage left bare.
		useEmbedder(config)
		const found = await call("memory_recall", { query: "The deploy pipeline runs on Buildkite" })
		expect(found).toContain("Buildkite")

		const stored = loadStore(projectPath(config, worktree), config).data.memories[0]
		expect(stored.embeddingModel).toBe(embeddingSignature(config))
		expect(stored.embedding.length).toBeGreaterThan(0)
	})

	test("does not wait for all vectors after a change of the model", async () => {
		const { config, call } = setup({ hookTimeoutMs: 100 })
		setEmbedder(embeddingSignature(config), async (text, isQuery) => {
			if (!isQuery) await new Promise((resolve) => setTimeout(resolve, 20))
			return fakeEmbed(text, isQuery)
		})
		const file = globalPath(config.dir)
		const old = Array.from({ length: 50 }, (_, i) =>
			memory({ id: `m${i}`, content: `The service${i} runs on Buildkite`, embeddingModel: "former/model#mean" }),
		)
		writeStore(file, old)

		const started = Date.now()
		expect(await call("memory_recall", { query: "where does service7 run" })).toContain("The service7 runs")
		expect(Date.now() - started).toBeLessThan(700)
	})

	test("still answers when the store cannot be written", async () => {
		// Regression: re-embedding needs the write lock, and a search failed
		// whenever another process held it or the folder was read-only.
		const { config, call } = setup()
		const file = globalPath(config.dir)
		writeStore(file, [memory({ content: "Deploys run on Buildkite", embedding: [], embeddingModel: null })])
		fs.writeFileSync(`${file}.lock`, "")

		expect(await call("memory_recall", { query: "deploys run on buildkite" })).toContain("Buildkite")
	})

	test("filters by type, tag and scope", async () => {
		const { call } = setup()
		await call("memory_save", { content: "Prefers tabs", type: "preference", tags: ["style"], scope: "global" })
		await call("memory_save", { content: "Uses Bun as the runtime", type: "fact", tags: ["tooling"] })

		expect(await call("memory_recall", { query: "tabs bun", type: "preference" })).toContain("Prefers tabs")
		expect(await call("memory_recall", { query: "tabs bun", type: "preference" })).not.toContain("Bun as the")
		expect(await call("memory_recall", { query: "tabs bun", tag: "tooling" })).toContain("Bun as the")
		expect(await call("memory_recall", { query: "tabs bun", scope: "global" })).not.toContain("Bun as the")
	})

	test("shows a long memory exactly as stored, so it can be updated without loss", async () => {
		const { call } = setup()
		const content = `Release steps:\n${"- do the next thing\n".repeat(40)}- announce it`
		await call("memory_save", { content })
		expect(await call("memory_recall", { query: "do the next thing" })).toContain(JSON.stringify(content))
		expect(await call("memory_save", { content: `${content}!` })).toContain(JSON.stringify(content))
	})

	test("finds a word in a long memory that is about many things", async () => {
		// The vector of a long text is close to nothing in particular.
		const { call } = setup()
		const other = Array.from({ length: 80 }, (_, i) => `topic${i}`).join(" ")
		await call("memory_save", { content: `${other} grafana port 3300` })
		expect(await call("memory_recall", { query: "grafana" })).toContain("3300")
	})

	test("reports a clean miss rather than unrelated results", async () => {
		const { call } = setup()
		await call("memory_save", { content: "The deploy pipeline runs on Buildkite" })
		expect(await call("memory_recall", { query: "favourite pizza topping" })).toContain("No memories found")
	})

	test("warns when the store contains records it could not read", async () => {
		const { config, worktree, call } = setup()
		const file = projectPath(config, worktree)
		writeStore(file, [memory({ id: "ok", content: "Uses Bun" })])
		const raw = JSON.parse(fs.readFileSync(file, "utf8"))
		raw.memories.push({ id: "broken" })
		fs.writeFileSync(file, JSON.stringify(raw))
		clearStoreCache()

		expect(await call("memory_recall", { query: "bun" })).toContain("could not be read")
	})
})

describe("a store that cannot be read", () => {
	const damage = {
		"an invalid project marker": (config: Config, worktree: string) => {
			projectPath(config, worktree, true)
			fs.writeFileSync(projectIdPath(worktree), "<<<<<<< HEAD")
		},
		"a project store that is not JSON": (config: Config, worktree: string) => {
			writeStore(projectPath(config, worktree, true), [])
			fs.writeFileSync(projectPath(config, worktree), "{ broken")
		},
	}

	for (const [name, apply] of Object.entries(damage)) {
		test(`leaves global memories usable: ${name}`, async () => {
			// Regression: one unreadable store used to fail every tool and hook.
			const { config, worktree, call } = setup()
			const saved = await call("memory_save", { content: "Prefers tabs", scope: "global" })
			const id = saved.match(/memory (\S+):/)![1]
			apply(config, worktree)

			expect(coreBlock(config, worktree)).toContain("Prefers tabs")
			for (const answer of [await call("memory_recall", { query: "prefers tabs" }), await call("memory_list", {})]) {
				expect(answer).toContain(id)
				expect(answer).toContain("project memories cannot be read")
			}
			expect(await call("memory_update", { id: "nope", pinned: true })).toContain("project memories cannot be read")
			expect(await call("memory_forget", { id })).toContain("Forgot global memory")
			expect(await call("memory_save", { content: "Uses Bun" })).toContain("Failed to save")
		})
	}
})

describe("memory_list", () => {
	test("groups by scope and reports an empty store", async () => {
		const { call } = setup()
		expect(await call("memory_list", {})).toContain("No memories stored yet")

		await call("memory_save", { content: "Prefers tabs", scope: "global" })
		await call("memory_save", { content: "Uses Bun as the runtime", scope: "project" })

		const listed = await call("memory_list", {})
		expect(listed).toContain("Global memories (1)")
		expect(listed).toContain("Project memories (1)")
	})

	test("honours the limit", async () => {
		const { call } = setup()
		for (const n of [1, 2, 3]) await call("memory_save", { content: `Fact number ${n} about the system` })
		const listed = await call("memory_list", { limit: 2 })
		expect(listed.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(2)
		expect(listed).toContain("newest 2 of 3")
		expect(await call("memory_list", {})).not.toContain("newest")
	})

	test("does not call a store empty when only the filter matches nothing", async () => {
		const { call } = setup()
		await call("memory_save", { content: "Uses Bun" })
		expect(await call("memory_list", { type: "todo" })).toContain("No memories match this filter")
	})
})

describe("memory_update", () => {
	test("re-embeds changed content and replaces tags", async () => {
		const { config, worktree, call } = setup()
		const saved = await call("memory_save", { content: "Uses Buildkite", tags: ["ci"] })
		const id = saved.match(/memory (\S+):/)![1]
		const before = loadStore(projectPath(config, worktree), config).data.memories[0].embedding

		await call("memory_update", { id, content: "Uses GitHub Actions", tags: ["pipeline"] })

		const after = loadStore(projectPath(config, worktree), config).data.memories[0]
		expect(after.content).toBe("Uses GitHub Actions")
		expect(after.tags).toEqual(["pipeline"])
		expect(after.embedding).not.toEqual(before)
	})

	test("keeps the vector when only metadata changes", async () => {
		const { config, worktree, call } = setup()
		const saved = await call("memory_save", { content: "Uses Buildkite" })
		const id = saved.match(/memory (\S+):/)![1]
		const before = loadStore(projectPath(config, worktree), config).data.memories[0].embedding

		await call("memory_update", { id, pinned: true })

		const after = loadStore(projectPath(config, worktree), config).data.memories[0]
		expect(after.pinned).toBe(true)
		expect(after.embedding).toEqual(before)
	})

	test("reports an unknown id and rejects empty content", async () => {
		const { call } = setup()
		expect(await call("memory_update", { id: "nope", content: "x" })).toContain("No memory with id")

		const saved = await call("memory_save", { content: "Uses Buildkite" })
		const id = saved.match(/memory (\S+):/)![1]
		expect(await call("memory_update", { id, content: "   " })).toContain("nothing updated")
	})
})

describe("memory_forget", () => {
	test("deletes by id and reports an unknown id", async () => {
		const { config, worktree, call } = setup()
		const saved = await call("memory_save", { content: "Uses Buildkite" })
		const id = saved.match(/memory (\S+):/)![1]

		expect(await call("memory_forget", { id })).toContain("Forgot project memory")
		expect(loadStore(projectPath(config, worktree), config).data.memories).toHaveLength(0)
		expect(await call("memory_forget", { id })).toContain("No memory with id")
	})
})

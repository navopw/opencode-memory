import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import {
	clearStoreCache,
	globalPath,
	legacyProjectPath,
	loadStore,
	parseStore,
	projectIdPath,
	projectPath,
	updateStore,
} from "../src/store.ts"
import { cleanup, memory, tmpConfig, writeStore } from "./helpers.ts"

const configs: ReturnType<typeof tmpConfig>[] = []
const freshConfig = (...args: Parameters<typeof tmpConfig>) => {
	const config = tmpConfig(...args)
	configs.push(config)
	return config
}

afterEach(() => {
	while (configs.length) cleanup(configs.pop()!)
	clearStoreCache()
})

describe("parseStore", () => {
	test("throws on whole-file problems that must not be overwritten", () => {
		expect(() => parseStore("{}", "m.json")).toThrow("Unsupported memory store")
		expect(() => parseStore(JSON.stringify({ version: 1 }), "m.json")).toThrow("Invalid memory store")
		expect(() => parseStore("not json", "m.json")).toThrow()
	})

	test("keeps valid records and reports the ones it skipped", () => {
		const entry = parseStore(
			JSON.stringify({
				version: 1,
				memories: [
					memory({ id: "good" }),
					{ id: "bad", content: "no type" },
					memory({ id: "good-2", content: "second" }),
					null,
				],
			}),
			"m.json",
		)
		expect(entry.data.memories.map((m) => m.id)).toEqual(["good", "good-2"])
		expect(entry.dropped).toHaveLength(2)
	})

	test("drops duplicate ids rather than failing the whole store", () => {
		const entry = parseStore(
			JSON.stringify({ version: 1, memories: [memory(), memory({ content: "duplicate id" })] }),
			"m.json",
		)
		expect(entry.data.memories).toHaveLength(1)
		expect(entry.dropped.join()).toContain("duplicates id")
	})

	test("accepts legacy records with no embeddingModel", () => {
		const legacy: Record<string, unknown> = { ...memory() }
		delete legacy.embeddingModel
		const entry = parseStore(JSON.stringify({ version: 1, memories: [legacy] }), "m.json")
		expect(entry.data.memories[0].embeddingModel).toBeNull()
	})
})

describe("persistence", () => {
	test("writes atomically with owner-only permissions and no leftover temp files", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		updateStore(file, config, (data) => data.memories.push(memory()))

		expect(loadStore(file, config).data.memories).toHaveLength(1)
		expect(fs.statSync(file).mode & 0o777).toBe(0o600)
		expect(fs.readdirSync(config.dir).filter((f) => f.includes(".tmp-"))).toEqual([])
	})

	test("removes the temporary file of a write that was killed", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		const other = path.join(config.dir, "notes.json.tmp-1-abc")
		writeStore(file, [memory()])
		fs.writeFileSync(`${file}.tmp-1-abc`, "forgotten memories")
		fs.writeFileSync(other, "not ours")
		updateStore(file, config, () => {})

		expect(fs.existsSync(`${file}.tmp-1-abc`)).toBe(false)
		expect(fs.existsSync(other)).toBe(true)
	})

	test("re-reads a store that changed on disk underneath the cache", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		writeStore(file, [memory({ content: "first" })])
		expect(loadStore(file, config).data.memories[0].content).toBe("first")

		writeStore(file, [memory({ content: "second" })])
		expect(loadStore(file, config).data.memories[0].content).toBe("second")
	})

	test("refuses to read a store larger than the configured limit", () => {
		const config = freshConfig({ maxStoreBytes: 64 })
		const file = globalPath(config.dir)
		writeStore(file, Array.from({ length: 20 }, (_, i) => memory({ id: `m${i}` })))
		expect(() => loadStore(file, config)).toThrow("exceeds")
	})

	test("refuses a write that would make the store too large to read", () => {
		// Regression: the write went through, and from then on nothing could be
		// recalled or even forgotten.
		const config = freshConfig({ maxStoreBytes: 2000 })
		const file = globalPath(config.dir)
		const add = (id: string) => updateStore(file, config, (data) => data.memories.push(memory({ id })))
		expect(() => {
			for (let i = 0; i < 20; i++) add(`m${i}`)
		}).toThrow("full")

		clearStoreCache()
		const kept = loadStore(file, config).data.memories.length
		expect(kept).toBeGreaterThan(0)
		updateStore(file, config, (data) => data.memories.pop())
		add("again")
		expect(loadStore(file, config).data.memories).toHaveLength(kept)
	})

	test("notices a replaced store with the same modification time", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		const time = new Date(1_700_000_000_000)
		for (const content of ["first", "other"]) {
			fs.mkdirSync(config.dir, { recursive: true })
			fs.writeFileSync(`${file}.new`, JSON.stringify({ version: 1, memories: [memory({ content })] }))
			fs.utimesSync(`${file}.new`, time, time)
			fs.renameSync(`${file}.new`, file)
			expect(loadStore(file, config).data.memories[0].content).toBe(content)
		}
	})

	test("writes through a symbolic link instead of replacing it", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		const real = path.join(config.dir, "dotfiles", "memories.json")
		writeStore(real, [])
		fs.symlinkSync(real, file)
		updateStore(file, config, (data) => data.memories.push(memory()))

		expect(fs.lstatSync(file).isSymbolicLink()).toBe(true)
		expect(loadStore(real, config).data.memories).toHaveLength(1)
	})

	test("puts vectors on one line without touching the content", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		const content = 'a [\n1,\n 2\n] b "[ 3, 4 ]"'
		const embedding = [0.1234, -0.5, 1e-7]
		updateStore(file, config, (data) => data.memories.push(memory({ content, embedding })))

		expect(fs.readFileSync(file, "utf8")).toContain("[0.1234,-0.5,1e-7]")
		clearStoreCache()
		expect(loadStore(file, config).data.memories[0]).toMatchObject({ content, embedding })
	})

	test("keeps a copy of a partially invalid store before rewriting it", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		fs.mkdirSync(path.dirname(file), { recursive: true })
		fs.writeFileSync(
			file,
			JSON.stringify({ version: 1, memories: [memory({ id: "keep" }), { id: "broken" }] }),
		)
		clearStoreCache()

		updateStore(file, config, (data) => data.memories.push(memory({ id: "added", content: "new" })))

		const backup = JSON.parse(fs.readFileSync(`${file}.corrupt`, "utf8"))
		expect(backup.memories).toHaveLength(2)
		expect(loadStore(file, config).data.memories.map((m) => m.id)).toEqual(["keep", "added"])
	})

	test("keeps a copy each time a store is damaged, not only the first time", () => {
		// Regression: with one copy already there, the records damaged later were
		// overwritten without a trace.
		const config = freshConfig()
		const file = globalPath(config.dir)
		for (const content of ["first damage", "second damage"]) {
			writeStore(file, [memory(), { ...memory({ id: content, content }), type: "rule" as never }])
			updateStore(file, config, () => {})
		}

		expect(fs.readFileSync(`${file}.corrupt`, "utf8")).toContain("first damage")
		expect(fs.readFileSync(`${file}.corrupt-2`, "utf8")).toContain("second damage")
	})
})

describe("locking", () => {
	test("gives up with a clear error while another process holds the lock", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		fs.mkdirSync(path.dirname(file), { recursive: true })
		fs.writeFileSync(`${file}.lock`, "")

		expect(() => updateStore(file, config, () => {})).toThrow("busy")
		fs.unlinkSync(`${file}.lock`)
	})

	test("breaks a lock left behind by a dead process", () => {
		const config = freshConfig({ lockStaleMs: 1000 })
		const file = globalPath(config.dir)
		fs.mkdirSync(path.dirname(file), { recursive: true })
		fs.writeFileSync(`${file}.lock`, "")
		const old = new Date(Date.now() - 60_000)
		fs.utimesSync(`${file}.lock`, old, old)

		updateStore(file, config, (data) => data.memories.push(memory()))
		expect(loadStore(file, config).data.memories).toHaveLength(1)
		expect(fs.existsSync(`${file}.lock`)).toBe(false)
	})

	test("does not break a stale lock owned by a live process", () => {
		const config = freshConfig({ lockStaleMs: 1000 })
		const file = globalPath(config.dir)
		const lock = `${file}.lock`
		fs.mkdirSync(path.dirname(file), { recursive: true })
		fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: "live-owner" }))
		const old = new Date(Date.now() - 10_000)
		fs.utimesSync(lock, old, old)

		expect(() => updateStore(file, config, () => {})).toThrow("busy")
		expect(fs.existsSync(lock)).toBe(true)
		fs.unlinkSync(lock)
	})

	test("breaks a very old lock even if its process id is in use again", () => {
		// Regression: after a crash and a restart another program can have the id,
		// and the store stayed "busy" until the lock was deleted by hand.
		const config = freshConfig({ lockStaleMs: 1000 })
		const file = globalPath(config.dir)
		fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.pid, token: "before-the-restart" }))
		const old = new Date(Date.now() - 3_600_000)
		fs.utimesSync(`${file}.lock`, old, old)

		updateStore(file, config, (data) => data.memories.push(memory()))
		expect(fs.existsSync(`${file}.lock`)).toBe(false)
	})

	test("a process that was suspended for long does not undo what another one saved", () => {
		const config = freshConfig({ lockStaleMs: 1000 })
		const file = globalPath(config.dir)
		const late = () =>
			updateStore(file, config, (data) => {
				// Suspended here. The lock grows old, and another process takes it and writes.
				const old = new Date(Date.now() - 3_600_000)
				fs.utimesSync(`${file}.lock`, old, old)
				updateStore(file, config, (current) => current.memories.push(memory({ id: "theirs" })))
				data.memories.push(memory({ id: "mine" }))
			})
		expect(late).toThrow("nothing was written")
		expect(loadStore(file, config).data.memories.map((m) => m.id)).toEqual(["theirs"])
		expect(fs.readdirSync(config.dir)).toEqual(["memories.json"])
	})

	test("allows only one process to recover a stale lock", () => {
		const config = freshConfig({ lockStaleMs: 1000 })
		const file = globalPath(config.dir)
		const lock = `${file}.lock`
		fs.mkdirSync(path.dirname(file), { recursive: true })
		fs.writeFileSync(lock, "")
		fs.mkdirSync(`${lock}.recovery`)
		const old = new Date(Date.now() - 60_000)
		fs.utimesSync(lock, old, old)

		expect(() => updateStore(file, config, () => {})).toThrow("busy")
		expect(fs.existsSync(lock)).toBe(true)
		fs.rmdirSync(`${lock}.recovery`)
		fs.unlinkSync(lock)
	})

	test("recovers an abandoned stale-lock guard", () => {
		const config = freshConfig({ lockStaleMs: 1000 })
		const file = globalPath(config.dir)
		const lock = `${file}.lock`
		const recovery = `${lock}.recovery`
		fs.mkdirSync(path.dirname(file), { recursive: true })
		fs.writeFileSync(lock, "")
		fs.mkdirSync(recovery)
		const old = new Date(Date.now() - 60_000)
		fs.utimesSync(lock, old, old)
		fs.utimesSync(recovery, old, old)

		updateStore(file, config, (data) => data.memories.push(memory()))
		expect(loadStore(file, config).data.memories).toHaveLength(1)
		expect(fs.existsSync(recovery)).toBe(false)
	})

	test("does not remove a replacement lock when releasing", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		const lock = `${file}.lock`

		const replaced = () =>
			updateStore(file, config, () => {
				fs.unlinkSync(lock)
				fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: "replacement" }))
			})

		expect(replaced).toThrow("nothing was written")
		expect(fs.existsSync(lock)).toBe(true)
		fs.unlinkSync(lock)
	})

	test("releases the lock when the update callback throws", () => {
		const config = freshConfig()
		const file = globalPath(config.dir)
		expect(() =>
			updateStore(file, config, () => {
				throw new Error("boom")
			}),
		).toThrow("boom")
		expect(fs.existsSync(`${file}.lock`)).toBe(false)
		updateStore(file, config, (data) => data.memories.push(memory()))
		expect(loadStore(file, config).data.memories).toHaveLength(1)
	})
})

describe("project isolation", () => {
	test("stores project memories outside the worktree, keyed by a local marker", () => {
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(worktree)
		const store = projectPath(config, worktree, true)
		const id = fs.readFileSync(projectIdPath(worktree), "utf8").trim()
		expect(store.startsWith(path.join(config.dir, "projects"))).toBe(true)
		expect(path.dirname(path.dirname(store))).toBe(config.dir)
		expect(path.basename(store)).toBe(`${id}.json`)
		expect(fs.statSync(projectIdPath(worktree)).mode & 0o777).toBe(0o600)
		expect(fs.readdirSync(path.dirname(projectIdPath(worktree))).filter((f) => f.includes(".tmp-"))).toEqual([])
	})

	test("gives two worktrees two different stores", () => {
		const config = freshConfig()
		const a = path.join(config.dir, "a")
		const b = path.join(config.dir, "b")
		fs.mkdirSync(a)
		fs.mkdirSync(b)
		expect(projectPath(config, a, true)).not.toBe(projectPath(config, b, true))
	})

	test("does not add a marker when an empty project is only read", () => {
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(worktree)

		projectPath(config, worktree)
		expect(fs.existsSync(projectIdPath(worktree))).toBe(false)
	})

	test("keeps the same store when a non-git worktree moves", () => {
		const config = freshConfig()
		const original = path.join(config.dir, "project-a")
		const moved = path.join(config.dir, "archive", "project-a")
		fs.mkdirSync(original)
		const before = projectPath(config, original, true)
		fs.mkdirSync(path.dirname(moved))
		fs.renameSync(original, moved)

		expect(projectPath(config, moved)).toBe(before)
	})

	const git = (cwd: string, ...args: string[]) => {
		const { exitCode, stderr } = Bun.spawnSync(
			["git", "-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args],
			{ cwd },
		)
		if (exitCode) throw new Error(stderr.toString())
	}

	test("finds the same store after git clean removed the marker", () => {
		const config = freshConfig()
		const repo = path.join(config.dir, "repo")
		const linked = path.join(config.dir, "linked")
		fs.mkdirSync(repo)
		git(repo, "init", "-q")
		git(repo, "commit", "-q", "--allow-empty", "-m", "first")
		git(repo, "worktree", "add", "-q", linked)

		const stores = [repo, linked].map((folder) => projectPath(config, folder, true))
		expect(stores[0]).not.toBe(stores[1])
		for (const [i, folder] of [repo, linked].entries()) {
			git(folder, "clean", "-fdxq")
			expect(fs.existsSync(projectIdPath(folder))).toBe(false)
			expect(projectPath(config, folder)).toBe(stores[i])
			expect(fs.existsSync(projectIdPath(folder))).toBe(true)
		}
	})

	test("finds the same store after visiting a branch that contains a marker", () => {
		// git replaces an ignored file without asking, and deletes it on the way back.
		const config = freshConfig()
		const repo = path.join(config.dir, "repo")
		fs.mkdirSync(path.join(repo, ".opencode"), { recursive: true })
		git(repo, "init", "-q", "-b", "main")
		fs.writeFileSync(path.join(repo, ".gitignore"), ".opencode/memory-id\n")
		git(repo, "add", ".")
		git(repo, "commit", "-q", "-m", "first")
		git(repo, "checkout", "-q", "-b", "theirs")
		fs.writeFileSync(projectIdPath(repo), crypto.randomUUID())
		git(repo, "add", "-f", ".")
		git(repo, "commit", "-q", "-m", "their marker")
		git(repo, "checkout", "-q", "main")

		const store = projectPath(config, repo, true)
		git(repo, "checkout", "-q", "theirs")
		expect(projectPath(config, repo)).not.toBe(store)
		git(repo, "checkout", "-q", "main")
		expect(projectPath(config, repo)).toBe(store)
	})

	test("does not write through a link in the git folder", () => {
		// An unpacked archive can contain one, unlike a clone.
		const config = freshConfig()
		const repo = path.join(config.dir, "repo")
		const target = path.join(config.dir, "target")
		fs.mkdirSync(path.join(repo, ".git"), { recursive: true })
		fs.writeFileSync(target, "precious")
		fs.symlinkSync(target, path.join(repo, ".git", "opencode-memory-id"))
		const store = projectPath(config, repo, true)
		expect(fs.readFileSync(target, "utf8")).toBe("precious")
		fs.unlinkSync(projectIdPath(repo))
		expect(projectPath(config, repo)).toBe(store)
	})

	test("gives a new clone its own store", () => {
		const config = freshConfig()
		const repo = path.join(config.dir, "repo")
		const clone = path.join(config.dir, "clone")
		fs.mkdirSync(repo)
		git(repo, "init", "-q")
		git(repo, "commit", "-q", "--allow-empty", "-m", "first")
		const store = projectPath(config, repo, true)
		git(config.dir, "clone", "-q", repo, clone)
		expect(projectPath(config, clone, true)).not.toBe(store)
	})

	test("keeps the id of a marker written by an older version", () => {
		const config = freshConfig()
		const repo = path.join(config.dir, "repo")
		fs.mkdirSync(path.join(repo, ".git"), { recursive: true })
		fs.mkdirSync(path.join(repo, ".opencode"))
		const id = crypto.randomUUID()
		fs.writeFileSync(projectIdPath(repo), `${id}\n`)
		const store = projectPath(config, repo)
		expect(path.basename(store)).toBe(`${id}.json`)
		fs.unlinkSync(projectIdPath(repo))
		expect(projectPath(config, repo)).toBe(store)
	})

	test("falls back to the folder path when no marker can be written", () => {
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(worktree)
		fs.writeFileSync(path.join(worktree, ".opencode"), "a file, not a folder")
		expect(projectPath(config, worktree, true)).toBe(legacyProjectPath(config.dir, worktree))
	})

	test("does not read a marker that is not an ordinary small file", () => {
		// A cloned repository can contain such a link. Reading it never ends.
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(path.join(worktree, ".opencode"), { recursive: true })
		fs.symlinkSync("/dev/zero", projectIdPath(worktree))
		expect(() => projectPath(config, worktree)).toThrow("Invalid project memory id")
	})

	test("migrates the canonical-path store on first access", () => {
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(worktree)
		const legacy = legacyProjectPath(config.dir, worktree)
		writeStore(legacy, [memory({ content: "legacy project memory" })])

		const current = projectPath(config, worktree)
		expect(current).not.toBe(legacy)
		expect(fs.existsSync(legacy)).toBe(false)
		expect(fs.statSync(current).mode & 0o777).toBe(0o600)
		expect(loadStore(current, config).data.memories[0].content).toBe("legacy project memory")
	})

	test("fails safely instead of writing through a contended legacy migration", () => {
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(worktree)
		const legacy = legacyProjectPath(config.dir, worktree)
		writeStore(legacy, [memory({ content: "legacy project memory" })])
		const id = crypto.randomUUID()
		fs.mkdirSync(path.join(worktree, ".opencode"))
		fs.writeFileSync(projectIdPath(worktree), id)

		for (const busy of [legacy, path.join(path.dirname(legacy), `${id}.json`)]) {
			fs.writeFileSync(`${busy}.lock`, JSON.stringify({ pid: process.pid, token: "old-writer" }))
			expect(() => projectPath(config, worktree)).toThrow("Failed to migrate")
			expect(fs.existsSync(legacy)).toBe(true)
			fs.unlinkSync(`${busy}.lock`)
			expect(fs.readdirSync(path.dirname(legacy)).filter((f) => f.endsWith(".lock"))).toEqual([])
		}
		expect(projectPath(config, worktree)).not.toBe(legacy)
	})

	test("rejects an invalid project marker", () => {
		const config = freshConfig()
		const worktree = path.join(config.dir, "project")
		fs.mkdirSync(path.dirname(projectIdPath(worktree)), { recursive: true })
		fs.writeFileSync(projectIdPath(worktree), "../../other-project")

		expect(() => projectPath(config, worktree)).toThrow("Invalid project memory id")
	})
})

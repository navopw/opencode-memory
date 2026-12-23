import { createHash, randomBytes, randomUUID } from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"
import lockfile from "proper-lockfile"
import type { Config } from "./config.ts"
import { isMemoryType, type Memory, type StoreData } from "./types.ts"

export const globalPath = (dir: string) => path.join(dir, "memories.json")

export const projectIdPath = (worktree: string) => path.join(path.resolve(worktree), ".opencode", "memory-id")

export const legacyProjectPath = (dir: string, worktree: string) => {
	let identity = path.resolve(worktree)
	try {
		identity = fs.realpathSync.native(identity)
	} catch {
		// The resolved path is still a stable fallback for an unavailable worktree.
	}
	const key = createHash("sha256").update(identity).digest("hex")
	return path.join(dir, "projects", `${key}.json`)
}

const PROJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Undefined without a readable file, null if it holds something else. */
function readId(file: string): string | null | undefined {
	try {
		const stat = fs.statSync(file)
		// A cloned repository can ship anything under this name, even a link to a
		// device that never stops delivering data.
		const id = stat.isFile() && stat.size < 100 ? fs.readFileSync(file, "utf8").trim() : ""
		return PROJECT_ID_PATTERN.test(id) ? id.toLowerCase() : null
	} catch {
		return undefined
	}
}

/**
 * A second copy of the id, next to the one OpenCode keeps there. `git clean -fdx`
 * deletes the marker, and with it the only link to the project's memories. Like
 * the marker it moves with the folder, and a new clone does not have it.
 */
function gitIdPath(worktree: string): string {
	const dotGit = path.join(worktree, ".git")
	try {
		// In a linked worktree, .git is a file that names the folder.
		const [, folder] = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, "utf8")) ?? []
		if (folder) return path.join(path.resolve(worktree, folder.trim()), "opencode-memory-id")
	} catch {
		// A normal checkout, or no git at all.
	}
	return path.join(dotGit, "opencode-memory-id")
}

function ensureProjectId(worktree: string, create: boolean): string | null {
	const file = projectIdPath(worktree)
	const gitFile = gitIdPath(worktree)
	const marker = readId(file)
	if (marker === null) throw new Error(`Invalid project memory id in ${file}`)
	const kept = readId(gitFile)
	if (!marker && !kept && !create) return null

	const id = marker ?? writeProjectId(file, kept ?? randomUUID()) ?? kept ?? null
	if (id && id !== kept) {
		try {
			fs.writeFileSync(gitFile, `${id}\n`, { mode: 0o600 })
		} catch {
			// Not a git checkout, or a read-only one. The marker is enough.
		}
	}
	return id
}

const CANNOT_WRITE_HERE = ["EACCES", "EROFS", "ENOENT", "ENOTDIR", "EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV"]

/** Returns the id in the marker, which another process may have written first. */
function writeProjectId(file: string, id: string): string | null {
	const tmp = tmpName(file)
	try {
		ensureDirectory(path.dirname(file))
		writeDurably(tmp, `${id}\n`)
		fs.linkSync(tmp, file)
		fsyncDirectory(path.dirname(file))
		return id
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code ?? ""
		if (code === "EEXIST") return readId(file) ?? null
		if (CANNOT_WRITE_HERE.includes(code)) return null
		throw error
	} finally {
		remove(tmp)
	}
}

const tmpName = (file: string) => `${file}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`

const remove = (file: string) => {
	try {
		fs.unlinkSync(file)
	} catch {
		// Never created, or already renamed into place.
	}
}

/** Creates a private file, flushed to disk before it is renamed or linked into place. */
function writeDurably(file: string, text: string) {
	const descriptor = fs.openSync(file, "wx", 0o600)
	try {
		fs.writeFileSync(descriptor, text)
		fs.fsyncSync(descriptor)
	} finally {
		fs.closeSync(descriptor)
	}
}

function migrateLegacyProjectStore(config: Config, legacy: string, target: string): string {
	if (statOf(target) || !statOf(legacy)) return target
	let releaseLegacy: (() => void) | null = null
	let releaseTarget: (() => void) | null = null
	let tmp: string | null = null
	try {
		releaseLegacy = acquireStoreLock(legacy, config)
		if (statOf(target) || !statOf(legacy)) return target
		releaseTarget = acquireStoreLock(target, config)
		if (statOf(target) || !statOf(legacy)) return target

		const stat = statOf(legacy)
		if (!stat || stat.size > config.maxStoreBytes) return legacy
		const raw = fs.readFileSync(legacy)
		ensureDirectory(path.dirname(target))
		tmp = `${target}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`
		const descriptor = fs.openSync(tmp, "wx", 0o600)
		try {
			fs.writeFileSync(descriptor, raw)
			fs.fsyncSync(descriptor)
		} finally {
			fs.closeSync(descriptor)
		}
		fs.renameSync(tmp, target)
		fsyncDirectory(path.dirname(target))
		fs.unlinkSync(legacy)
		fsyncDirectory(path.dirname(legacy))
		cache.delete(legacy)
		cache.delete(target)
		return target
	} catch (error) {
		// Once a marker exists, never fall back to a path that migration may
		// concurrently remove. A later access can safely retry the migration.
		if (statOf(target)) return target
		throw new Error(`Failed to migrate project memory store ${legacy}`, { cause: error })
	} finally {
		try {
			if (tmp) {
				try {
					fs.unlinkSync(tmp)
				} catch (error) {
					if (!isNotFound(error)) throw error
				}
			}
		} finally {
			releaseTarget?.()
			releaseLegacy?.()
		}
	}
}

export const projectPath = (config: Config, worktree: string, create = false) => {
	const legacy = legacyProjectPath(config.dir, worktree)
	const id = ensureProjectId(worktree, create || statOf(legacy) !== null)
	if (!id) return legacy
	return migrateLegacyProjectStore(config, legacy, path.join(config.dir, "projects", `${id}.json`))
}

export const emptyStore = (): StoreData => ({ version: 1, memories: [] })

export const newId = () => randomUUID()

/** Embeddings rounded to 4 decimals: ~60% smaller files, negligible cosine error. */
export const roundVector = (v: number[]) => v.map((x) => Math.round(x * 1e4) / 1e4)

export type StoreEntry = {
	data: StoreData
	/** Records that failed validation and were skipped, one message each. */
	dropped: string[]
}

const cache = new Map<string, StoreEntry & { version: string }>()

export const clearStoreCache = () => cache.clear()

const isNotFound = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT"

const statOf = (file: string): fs.Stats | null => {
	try {
		return fs.statSync(file)
	} catch (error) {
		if (isNotFound(error)) return null
		throw error
	}
}

/** Every write puts a new file in place, so the inode changes even when the clock does not. */
const versionOf = (stat: fs.Stats | null) => (stat ? `${stat.ino}:${stat.mtimeMs}:${stat.size}` : "")

const limitOf = (config: Config) => `${config.maxStoreBytes / 1024 / 1024} MiB`

function validate(value: unknown, index: number): Memory | string {
	if (!value || typeof value !== "object") return `record ${index} is not an object`
	const m = value as Partial<Memory>
	if (typeof m.id !== "string" || !m.id) return `record ${index} has no id`
	if (typeof m.content !== "string" || !m.content) return `record ${index} (${m.id}) has no content`
	if (!isMemoryType(m.type)) return `record ${index} (${m.id}) has an unknown type`
	if (!Array.isArray(m.tags) || !m.tags.every((tag) => typeof tag === "string"))
		return `record ${index} (${m.id}) has invalid tags`
	if (typeof m.pinned !== "boolean") return `record ${index} (${m.id}) has an invalid pinned flag`
	if (typeof m.createdAt !== "number" || !Number.isFinite(m.createdAt))
		return `record ${index} (${m.id}) has an invalid createdAt`
	if (typeof m.updatedAt !== "number" || !Number.isFinite(m.updatedAt))
		return `record ${index} (${m.id}) has an invalid updatedAt`
	if (!Array.isArray(m.embedding) || !m.embedding.every((n) => typeof n === "number" && Number.isFinite(n)))
		return `record ${index} (${m.id}) has an invalid embedding`
	if (m.embeddingModel !== undefined && m.embeddingModel !== null && typeof m.embeddingModel !== "string")
		return `record ${index} (${m.id}) has an invalid embeddingModel`

	return {
		id: m.id,
		content: m.content,
		type: m.type,
		tags: m.tags,
		pinned: m.pinned,
		createdAt: m.createdAt,
		updatedAt: m.updatedAt,
		embedding: m.embedding,
		embeddingModel: m.embeddingModel ?? null,
	}
}

/**
 * Whole-file problems (bad JSON, wrong version) throw, because writing over them
 * would destroy data we cannot interpret. Individual bad records are skipped and
 * reported instead, so one damaged entry cannot disable the entire plugin.
 */
export function parseStore(raw: string, file: string): StoreEntry {
	const parsed: unknown = JSON.parse(raw)
	if (!parsed || typeof parsed !== "object" || (parsed as { version?: unknown }).version !== 1) {
		throw new Error(`Unsupported memory store in ${file}`)
	}
	const memories = (parsed as { memories?: unknown }).memories
	if (!Array.isArray(memories)) throw new Error(`Invalid memory store in ${file}`)

	const dropped: string[] = []
	const ids = new Set<string>()
	const valid: Memory[] = []
	memories.forEach((value, index) => {
		const result = validate(value, index)
		if (typeof result === "string") {
			dropped.push(result)
			return
		}
		if (ids.has(result.id)) {
			dropped.push(`record ${index} duplicates id ${result.id}`)
			return
		}
		ids.add(result.id)
		valid.push(result)
	})

	return { data: { version: 1, memories: valid }, dropped }
}

export function loadStore(file: string, config: Config): StoreEntry {
	const stat = statOf(file)
	const version = versionOf(stat)
	const hit = cache.get(file)
	if (hit && hit.version === version) return hit
	if (stat && stat.size > config.maxStoreBytes) {
		throw new Error(`Memory store exceeds ${limitOf(config)}, raise maxStoreBytes to read it: ${file}`)
	}
	const entry: StoreEntry = stat
		? parseStore(fs.readFileSync(file, "utf8"), file)
		: { data: emptyStore(), dropped: [] }
	cache.set(file, { ...entry, version })
	return entry
}

export const loadMemories = (file: string, config: Config): Memory[] => loadStore(file, config).data.memories

/**
 * Keep a copy of a file we could only partially read, before overwriting it. An
 * earlier copy stays: it can hold other records than this one.
 */
function quarantine(file: string) {
	for (let n = 1; ; n++) {
		try {
			return fs.copyFileSync(file, `${file}.corrupt${n > 1 ? `-${n}` : ""}`, fs.constants.COPYFILE_EXCL)
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code !== "EEXIST") throw error
		}
	}
}

/** Indented for people, with each vector on one line. */
const serialize = (data: StoreData) =>
	// A string cannot contain a real line break in JSON, so this finds only arrays of numbers.
	JSON.stringify(data, null, "\t").replace(/\[\n[-\d.,e\s]+\]/g, (vector) => vector.replace(/\s+/g, ""))

function persist(file: string, data: StoreData, config: Config) {
	const text = serialize(data)
	// A larger file could not be read again, not even to delete something from it.
	if (Buffer.byteLength(text) > config.maxStoreBytes) {
		throw new Error(`Memory store is full (${limitOf(config)}), forget memories or raise maxStoreBytes: ${file}`)
	}
	ensureDirectory(path.dirname(file))
	// Write behind a symbolic link, as dotfile managers create it, not over it.
	const target = statOf(file) ? fs.realpathSync(file) : file
	const tmp = tmpName(target)
	try {
		writeDurably(tmp, text)
		fs.renameSync(tmp, target)
		fsyncDirectory(path.dirname(target))
	} finally {
		remove(tmp)
	}
	cache.set(file, { data, dropped: [], version: versionOf(statOf(file)) })
}

function fsyncDirectory(dirPath: string) {
	try {
		const descriptor = fs.openSync(dirPath, "r")
		try {
			fs.fsyncSync(descriptor)
		} finally {
			fs.closeSync(descriptor)
		}
	} catch {
		// Directory fsync is not portable and is only a durability nicety.
	}
}

function ensureDirectory(dirPath: string) {
	const missing: string[] = []
	let current = dirPath
	while (!statOf(current)) {
		missing.push(current)
		const parent = path.dirname(current)
		if (parent === current) break
		current = parent
	}
	fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 })
	for (const created of missing.reverse()) fsyncDirectory(path.dirname(created))
}

const sleepSync = (ms: number) => {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function acquireStoreLock(file: string, config: Config): () => void {
	ensureDirectory(path.dirname(file))
	const lock = `${file}.lock`
	type LockOwner = { pid: number; token: string }
	const readOwner = (): LockOwner | null => {
		try {
			const value = JSON.parse(fs.readFileSync(lock, "utf8")) as Partial<LockOwner>
			return Number.isSafeInteger(value.pid) && (value.pid as number) > 0 && typeof value.token === "string"
				? (value as LockOwner)
				: null
		} catch {
			return null
		}
	}
	const processIsAlive = (pid: number) => {
		try {
			process.kill(pid, 0)
			return true
		} catch (error) {
			return (error as NodeJS.ErrnoException).code === "EPERM"
		}
	}

	for (let attempt = 0; ; attempt++) {
		try {
			const descriptor = fs.openSync(lock, "wx", 0o600)
			const owner = { pid: process.pid, token: randomBytes(16).toString("hex") }
			try {
				fs.writeFileSync(descriptor, JSON.stringify(owner))
				fs.fsyncSync(descriptor)
			} catch (error) {
				fs.closeSync(descriptor)
				try {
					fs.unlinkSync(lock)
				} catch {
					// Preserve the original lock initialization error.
				}
				throw error
			}
			const identity = fs.fstatSync(descriptor)
			return () => {
				fs.closeSync(descriptor)
				const currentOwner = readOwner()
				const current = statOf(lock)
				if (
					currentOwner?.token !== owner.token ||
					currentOwner.pid !== owner.pid ||
					!current ||
					current.dev !== identity.dev ||
					current.ino !== identity.ino
				)
					return
				try {
					fs.unlinkSync(lock)
				} catch (error) {
					if (!isNotFound(error)) throw error
				}
			}
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error

			const stat = statOf(lock)
			const owner = readOwner()
			if (stat && Date.now() - stat.mtimeMs > config.lockStaleMs && (!owner || !processIsAlive(owner.pid))) {
				const recovery = `${lock}.recovery`
				let releaseRecovery: (() => void) | null = null
				let removed = false
				try {
					releaseRecovery = lockfile.lockSync(recovery, {
						lockfilePath: recovery,
						realpath: false,
						stale: Math.max(5000, config.lockStaleMs),
						retries: 0,
					})
					const current = statOf(lock)
					const currentOwner = readOwner()
					if (
						current &&
						Date.now() - current.mtimeMs > config.lockStaleMs &&
						(!currentOwner || !processIsAlive(currentOwner.pid))
					) {
						fs.unlinkSync(lock)
						removed = true
					}
				} catch (recoveryError) {
					if ((recoveryError as NodeJS.ErrnoException).code !== "ELOCKED") throw recoveryError
				} finally {
					releaseRecovery?.()
				}
				if (removed) continue
			}

			if (attempt >= config.lockRetries) throw new Error(`Memory store is busy: ${file}`)
			sleepSync(config.lockRetryMs * (attempt + 1))
		}
	}
}

export function updateStore<T>(file: string, config: Config, update: (data: StoreData) => T): T {
	const release = acquireStoreLock(file, config)
	try {
		cache.delete(file)
		const entry = loadStore(file, config)
		if (entry.dropped.length) quarantine(file)
		const data = structuredClone(entry.data)
		const result = update(data)
		persist(file, data, config)
		return result
	} finally {
		release()
	}
}

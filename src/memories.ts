import { embeddingSignature, type Config } from "./config.ts"
import type { Logger } from "./context.ts"
import { embed } from "./embedding.ts"
import { isComparable } from "./scoring.ts"
import { globalPath, loadStore, projectPath, roundVector, updateStore } from "./store.ts"
import type { Memory, Scope, ScopedMemory, ScopeFilter } from "./types.ts"

export const oneLine = (s: string, max = 140) => {
	const flat = s.replace(/\s+/g, " ").trim()
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** Whether the system prompt, which gives each memory one line, shows all of it. */
export const isCutOff = (content: string) => oneLine(content) !== oneLine(content, Infinity)

export const contentKey = (content: string) => content.replace(/\s+/g, " ").trim().toLowerCase()

export const label = (m: Memory, scope: Scope) => `[${m.type}${scope === "project" ? ", project" : ""}]`

const SCOPES = ["global", "project"] as const

/**
 * Reads each store in scope on its own, so that a damaged project store or an
 * invalid project marker does not take the global memories down with it.
 */
function readStores(config: Config, worktree: string, scope: ScopeFilter) {
	return SCOPES.filter((s) => scope === "all" || scope === s).map((s) => {
		try {
			const file = s === "global" ? globalPath(config.dir) : projectPath(config, worktree)
			const { data, dropped } = loadStore(file, config)
			return { scope: s, file, memories: data.memories, problems: dropped.map((reason) => `${file}: ${reason}`) }
		} catch (error) {
			return { scope: s, file: null, memories: [], problems: [`The ${s} memories cannot be read. ${error}`] }
		}
	})
}

export const storeFor = (config: Config, worktree: string, scope: Scope) =>
	scope === "global" ? globalPath(config.dir) : projectPath(config, worktree, true)

export const collect = (config: Config, worktree: string, scope: ScopeFilter): ScopedMemory[] =>
	readStores(config, worktree, scope).flatMap(({ scope: s, file, memories }) =>
		file ? memories.map((m) => ({ m, scope: s, file })) : [],
	)

/** Stores that cannot be read, and records in them that were skipped. */
export const droppedRecords = (config: Config, worktree: string, scope: ScopeFilter): string[] =>
	readStores(config, worktree, scope).flatMap(({ problems }) => problems)

export const findMemory = (config: Config, worktree: string, id: string) =>
	collect(config, worktree, "all").find(({ m }) => m.id === id) ?? null

// One backfill per store file at a time, so the hook cannot pile up passes.
const backfilling = new Set<string>()

/**
 * Gives vectors to memories that were saved while the embedder was unavailable,
 * or that were embedded with a model the user has since changed away from.
 * Best effort: failures leave the memory on the keyword path. Never throws, a
 * store that cannot be written must not fail the search that asked for this.
 */
export async function backfill(config: Config, worktree: string, scope: ScopeFilter, log?: Logger): Promise<void> {
	const signature = embeddingSignature(config)
	for (const { file, memories } of readStores(config, worktree, scope)) {
		if (!file || backfilling.has(file)) continue
		backfilling.add(file)
		try {
			const completed: { id: string; content: string; embedding: number[] }[] = []
			for (const m of memories.filter((m) => !isComparable(m, config)).slice(0, config.backfillBatch)) {
				const vector = await embed(config, m.content, false)
				if (vector) completed.push({ id: m.id, content: m.content, embedding: roundVector(vector) })
			}
			if (!completed.length) continue

			updateStore(file, config, (data) => {
				for (const item of completed) {
					// Match on content too: the memory may have been edited meanwhile.
					const memory = data.memories.find((m) => m.id === item.id && m.content === item.content)
					if (memory) Object.assign(memory, { embedding: item.embedding, embeddingModel: signature })
				}
			})
		} catch (error) {
			log?.("warn", `backfill failed: ${error}`)
		} finally {
			backfilling.delete(file)
		}
	}
}

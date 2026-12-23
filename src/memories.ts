import { embeddingSignature, type Config } from "./config.ts"
import type { Logger } from "./context.ts"
import { embed, isEmbedderReady } from "./embedding.ts"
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

/** The pass that is running for a store file. Whoever asks for another one waits for it instead. */
const backfilling = new Map<string, Promise<void>>()

/**
 * Gives vectors to the memories that were saved while the embedder was
 * unavailable, and to all of them after a change of the model. Best effort:
 * failures leave the memory on the keyword path. Never throws, a store that
 * cannot be written must not fail the search that asked for this.
 */
export async function backfill(config: Config, worktree: string, scope: ScopeFilter, log?: Logger): Promise<void> {
	for (const { file, memories } of readStores(config, worktree, scope)) {
		if (!file) continue
		let pass = backfilling.get(file)
		if (!pass) {
			pass = backfillStore(config, file, memories, log).finally(() => backfilling.delete(file))
			backfilling.set(file, pass)
		}
		await pass
	}
}

async function backfillStore(config: Config, file: string, memories: Memory[], log?: Logger): Promise<void> {
	const signature = embeddingSignature(config)
	const missing = memories.filter((m) => !isComparable(m, config))
	try {
		// Written in parts, so that OpenCode can be closed halfway. The embedder gets
		// one text at a time and stays free for messages and saves in between.
		let available = config.backfillBatch > 0
		while (available && missing.length) {
			const completed: { id: string; content: string; embedding: number[] }[] = []
			for (const m of missing.splice(0, config.backfillBatch)) {
				const vector = await embed(config, m.content, false)
				if (vector) completed.push({ id: m.id, content: m.content, embedding: roundVector(vector) })
				// One text it cannot embed does not keep the others from getting their vector.
				available = isEmbedderReady(config)
			}
			if (!completed.length) continue

			updateStore(file, config, (data) => {
				for (const item of completed) {
					// Match on content too: the memory may have been edited meanwhile.
					const memory = data.memories.find((m) => m.id === item.id && m.content === item.content)
					if (memory) Object.assign(memory, { embedding: item.embedding, embeddingModel: signature })
				}
			})
		}
	} catch (error) {
		log?.("warn", `backfill failed: ${error}`)
	}
}

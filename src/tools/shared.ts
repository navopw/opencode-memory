import { tool } from "@opencode-ai/plugin"
import { isCutOff, oneLine } from "../memories.ts"
import { MEMORY_TYPES, type Memory, type Scope } from "../types.ts"

export const typeSchema = tool.schema.enum(MEMORY_TYPES)
export const scopeFilterSchema = tool.schema.enum(["all", "global", "project"])
export const scopeSchema = tool.schema.enum(["global", "project"])
export const contentSchema = tool.schema.string().min(1).max(8000)
export const tagsSchema = tool.schema.array(tool.schema.string().min(1).max(50)).max(50)

/**
 * One line per memory, stable across tools so ids are easy to copy back. In full
 * the content is quoted exactly as stored: a model that saw only the beginning,
 * or no line breaks, would lose the rest when it updates the memory.
 */
export function formatMemory(
	m: Memory,
	scope: Scope,
	extra?: { score?: number; updated?: boolean; full?: boolean },
): string {
	const content = extra?.full ? JSON.stringify(m.content) : oneLine(m.content, 200)
	const head = `- [${m.id}][${scope}][${m.type}]${m.pinned ? "[pinned]" : ""} ${content}`
	const meta: string[] = []
	if (extra?.score !== undefined) meta.push(`score ${extra.score.toFixed(2)}`)
	if (extra?.updated) meta.push(`updated ${new Date(m.updatedAt).toISOString().slice(0, 10)}`)
	if (m.tags.length) meta.push(`tags: ${m.tags.join(", ")}`)
	return meta.length ? `${head}  (${meta.join(", ")})` : head
}

/** Tells the model while it can still shorten the text. */
export const pinnedNote = (m: Memory) =>
	m.pinned && isCutOff(m.content)
		? "\n\nNote: every session sees only the first 140 characters of a pinned memory. Shorten it with memory_update, or split it."
		: ""

export const embedderNote = (embedded: boolean) =>
	embedded ? "" : " (embedder unavailable, keyword search only)"

/** Surface what could not be read, so silent data loss is visible. */
export const droppedNote = (problems: string[]) =>
	problems.length
		? `\n\nWarning: some stored memories could not be read and were skipped. A damaged file is copied to the same name with a .corrupt suffix before it is written again.\n${problems
				.slice(0, 5)
				.map((problem) => `  - ${problem}`)
				.join("\n")}`
		: ""

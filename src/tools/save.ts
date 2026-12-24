import { tool } from "@opencode-ai/plugin"
import { embeddingSignature } from "../config.ts"
import type { PluginContext } from "../context.ts"
import { embed } from "../embedding.ts"
import { collect, contentKey, storeFor } from "../memories.ts"
import { cosine, differsInDetail, isComparable } from "../scoring.ts"
import { newId, roundVector, updateStore } from "../store.ts"
import type { Memory, Scope } from "../types.ts"
import { contentSchema, embedderNote, formatMemory, pinnedNote, scopeSchema, tagsSchema, typeSchema } from "./shared.ts"

export const saveTool = ({ config }: PluginContext) =>
	tool({
		description:
			'Save a durable memory for future sessions: a user preference, project fact, architecture decision, or todo. Use scope "global" for user-level preferences across projects, "project" (default) for facts about this codebase. Do not save transient task details or anything derivable from reading the code. Never save passwords, tokens or other secrets, even when asked: every memory is stored as plain text and sent to the model provider.',
		args: {
			content: contentSchema.describe("The memory, one clear statement"),
			type: typeSchema.optional().describe('Memory type, default "fact"'),
			tags: tagsSchema.optional().describe("Short lowercase tags for filtering"),
			pinned: tool.schema
				.boolean()
				.optional()
				.describe("Pin into the system prompt every session. Use sparingly, only for standing instructions."),
			scope: scopeSchema.optional().describe('"project" (default) or "global"'),
			force: tool.schema
				.boolean()
				.optional()
				.describe("Save even if a very similar memory already exists. Prefer memory_update instead."),
		},
		async execute(args, ctx) {
			try {
				if (!args.content.trim()) return "Content is empty, nothing saved."
				const scope: Scope = args.scope === "global" ? "global" : "project"
				// Written without a vector rather than kept waiting for a download: the
				// user could quit before it is done. The vector is added later.
				const vector = await embed(config, args.content, false, false)
				const embedding = vector ? roundVector(vector) : []

				// Block accidental near-duplicates before writing: this is the main
				// way the store degrades, since exact-text matching cannot catch
				// "prefers pnpm" against "uses pnpm for packages". A project sees the
				// global memories too, so they count as well.
				const key = contentKey(args.content)
				const known = collect(config, ctx.worktree, scope === "project" ? "all" : "global")
				const isUpdate = known.some((x) => x.scope === scope && contentKey(x.m.content) === key)
				let note = ""
				if (!args.force && !isUpdate) {
					const similar = known
						.map((x) => {
							const vectorScore = isComparable(x.m, config) ? cosine(embedding, x.m.embedding) : 0
							return { ...x, s: contentKey(x.m.content) === key ? 1 : vectorScore }
						})
						.filter((x) => x.s >= config.duplicateThreshold)
						.sort((a, b) => b.s - a.s)
					const best = similar.find((x) => !differsInDetail(args.content, x.m.content))
					if (best) {
						// Changing a global memory for the sake of one project changes it for all.
						const advice =
							best.scope === scope
								? "Use memory_update with that id to revise it, or call memory_save again with force=true if this is genuinely distinct."
								: "It already applies here, so there is nothing to do if both say the same. If this project differs from it, call memory_save again with force=true, and leave the global memory as it is."
						return (
							`Not saved: a very similar ${best.scope} memory already exists (similarity ${best.s.toFixed(2)}).\n` +
							`${formatMemory(best.m, best.scope, { full: true })}\n\n${advice}`
						)
					}
					// "90 days" next to "14 days" can be a second fact or a correction. Only the
					// model knows, and both would be added to the same messages from now on.
					const near = similar.find((x) => x.scope === scope)
					if (near)
						note = `\n\nNote: this one is very similar and was kept. If the new one corrects or repeats it, delete it with memory_forget.\n${formatMemory(near.m, near.scope, { full: true })}`
				}

				const result = updateStore(storeFor(config, ctx.worktree, scope), config, (data) => {
					const existing = data.memories.find((m) => contentKey(m.content) === key)
					if (existing) {
						existing.type = args.type ?? existing.type
						existing.tags = [...new Set([...existing.tags, ...(args.tags ?? [])])]
						existing.pinned = args.pinned ?? existing.pinned
						existing.updatedAt = Date.now()
						if (embedding.length) {
							existing.embedding = embedding
							existing.embeddingModel = embeddingSignature(config)
						}
						return { memory: existing, updated: true }
					}
					const memory: Memory = {
						id: newId(),
						content: args.content,
						type: args.type ?? "fact",
						tags: args.tags ?? [],
						pinned: args.pinned ?? false,
						createdAt: Date.now(),
						updatedAt: Date.now(),
						embedding,
						embeddingModel: embedding.length ? embeddingSignature(config) : null,
					}
					data.memories.push(memory)
					return { memory, updated: false }
				})

				return `${result.updated ? "Updated existing" : "Saved"} ${scope} memory ${result.memory.id}${embedderNote(embedding.length > 0)}:\n${result.memory.content}${pinnedNote(result.memory)}${note}`
			} catch (e) {
				return `Failed to save memory: ${e}`
			}
		},
	})

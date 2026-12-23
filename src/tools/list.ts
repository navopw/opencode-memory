import { tool } from "@opencode-ai/plugin"
import type { PluginContext } from "../context.ts"
import { collect, droppedRecords } from "../memories.ts"
import { droppedNote, formatMemory, scopeFilterSchema, typeSchema } from "./shared.ts"

export const listTool = ({ config }: PluginContext) =>
	tool({
		description: "List saved memories, most recently updated first. Long ones are cut off, memory_recall shows them in full.",
		args: {
			type: typeSchema.optional().describe("Filter by type"),
			tag: tool.schema.string().optional().describe("Filter by a single tag"),
			scope: scopeFilterSchema.optional().describe('Where to look, default "all"'),
			limit: tool.schema.number().int().min(1).max(100).optional().describe("Max results, default 50"),
		},
		async execute(args, ctx) {
			try {
				const scope = args.scope ?? "all"
				const matching = collect(config, ctx.worktree, scope)
					.filter(({ m }) => (!args.type || m.type === args.type) && (!args.tag || m.tags.includes(args.tag)))
					.sort((a, b) => b.m.updatedAt - a.m.updatedAt)
				const items = matching.slice(0, args.limit ?? 50)

				const warning = droppedNote(droppedRecords(config, ctx.worktree, scope))
				if (!items.length) return `No memories ${args.type || args.tag ? "match this filter" : "stored yet"}.${warning}`

				const sections: string[] = []
				for (const bucket of ["global", "project"] as const) {
					const rows = items.filter((x) => x.scope === bucket)
					if (!rows.length) continue
					const title = bucket === "global" ? "Global" : "Project"
					sections.push(
						`${title} memories (${rows.length}):\n${rows.map(({ m, scope: s }) => formatMemory(m, s, { updated: true })).join("\n")}`,
					)
				}
				if (matching.length > items.length)
					sections.push(`Showing the newest ${items.length} of ${matching.length}. Raise limit or use a filter for the others.`)
				return `${sections.join("\n\n")}${warning}`
			} catch (e) {
				return `Failed to list memories: ${e}`
			}
		},
	})

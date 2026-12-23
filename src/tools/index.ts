import { tool, type ToolDefinition } from "@opencode-ai/plugin"
import type { PluginContext } from "../context.ts"
import { forgetTool } from "./forget.ts"
import { listTool } from "./list.ts"
import { recallTool } from "./recall.ts"
import { saveTool } from "./save.ts"
import { updateTool } from "./update.ts"

/**
 * OpenCode 1 hands over whatever the model wrote without checking it. A memory
 * saved with an unknown type would be reported as saved and then dropped as
 * damaged the next time the store is read. Null means "not given" to some models.
 */
const checked = <T extends ToolDefinition>(definition: T): T => ({
	...definition,
	async execute(args, context) {
		const given = Object.fromEntries(Object.entries(args ?? {}).filter(([, value]) => value !== null))
		const parsed = tool.schema.object(definition.args).safeParse(given)
		if (parsed.success) return definition.execute(parsed.data, context)
		const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
		return `Invalid arguments, nothing was done. Correct them and call the tool again.\n${problems.join("\n")}`
	},
})

export const createTools = (ctx: PluginContext) => ({
	memory_save: checked(saveTool(ctx)),
	memory_recall: checked(recallTool(ctx)),
	memory_list: checked(listTool(ctx)),
	memory_update: checked(updateTool(ctx)),
	memory_forget: checked(forgetTool(ctx)),
})

import type { Hooks } from "@opencode-ai/plugin"
import type { PluginContext } from "./context.ts"
import { createInjector } from "./injection.ts"

type Part = Parameters<NonNullable<Hooks["chat.message"]>>[1]["parts"][number]
type TextPart = Extract<Part, { type: "text" }>

/** OpenCode 1 hooks. What they inject is decided in injection.ts. */
export function createHooks(ctx: PluginContext): Hooks {
	const injector = createInjector(ctx)

	return {
		event: async ({ event }) => {
			if (event.type === "session.compacted") injector.sessionCompacted(event.properties.sessionID)
		},

		"experimental.chat.system.transform": async (_input, output) => {
			const block = injector.systemBlock()
			if (block) output.system.push(block)
		},

		"chat.message": async (input, output) => {
			const text = output.parts
				.filter((p): p is TextPart => p.type === "text")
				.filter((p) => !p.synthetic)
				.map((p) => p.text)
				.join("\n")

			for (const block of await injector.messageBlocks(input.sessionID, text)) {
				output.parts.push({
					// Part ids must carry opencode's "prt" prefix or persistence rejects them.
					id: `prt_mem${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
					sessionID: input.sessionID,
					messageID: input.messageID ?? output.message.id,
					type: "text",
					text: block,
					synthetic: true,
				})
			}
		},
	}
}

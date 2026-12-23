import type { Plugin, PluginModule } from "@opencode-ai/plugin"
import type { Logger } from "./context.ts"
import { warmEmbedder } from "./embedding.ts"
import { createHooks } from "./hooks.ts"
import { createContext } from "./start.ts"
import { createTools } from "./tools/index.ts"
import { setup } from "./v2.ts"

export const MemoryPlugin: Plugin = async ({ client, worktree }, options) => {
	const log: Logger = (level, message) => {
		try {
			void client?.app?.log({ body: { service: "memory", level, message } })
		} catch {
			// Logging is best effort and must never break a turn.
		}
	}
	const ctx = createContext(options, worktree, log)
	warmEmbedder(ctx.config)

	return {
		...createHooks(ctx),
		tool: createTools(ctx),
	}
}

/**
 * One default export for both major versions: OpenCode 1 calls `server`,
 * OpenCode 2 calls `setup`, and each loader ignores the other key. Both read
 * only the default export here, so named exports (including test helpers) are
 * safe. OpenCode 1 releases without object entry points, by contrast, iterate
 * every export and reject anything that is not a function.
 */
export default {
	id: "opencode-memory",
	server: MemoryPlugin,
	setup,
} satisfies PluginModule & { setup: typeof setup }

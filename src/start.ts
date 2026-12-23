import { resolveConfig } from "./config.ts"
import type { Logger, PluginContext } from "./context.ts"
import { setEmbedderLogger } from "./embedding.ts"

/** What both entry points do first: read the options and connect the log. */
export function createContext(
	options: Record<string, unknown> | undefined,
	worktree: string,
	log: Logger,
): PluginContext {
	const { config, warnings } = resolveConfig(options)
	for (const warning of warnings) log("warn", `config: ${warning}`)
	setEmbedderLogger((message) => log("warn", message))
	return { config, log, worktree }
}

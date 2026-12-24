import { resolveConfig } from "./config.ts"
import type { Logger, PluginContext } from "./context.ts"
import { setEmbedderLogger, warmEmbedder } from "./embedding.ts"
import { backfill } from "./memories.ts"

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

/**
 * Loads the model before the first message needs it. After a change of the model
 * no stored vector fits any more, so the new ones are made right away, too.
 */
export async function warmUp({ config, worktree, log }: PluginContext): Promise<void> {
	if (await warmEmbedder(config)) await backfill(config, worktree, "all", log)
}

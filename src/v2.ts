import * as fs from "node:fs"
import * as path from "node:path"
import { tool, type ToolContext } from "@opencode-ai/plugin"
import type { Logger, PluginContext } from "./context.ts"
import { holdEmbedder, warmEmbedder } from "./embedding.ts"
import { createInjector, newInjectionState } from "./injection.ts"
import { createContext } from "./start.ts"
import { createTools } from "./tools/index.ts"
import type { V2Context, V2Location, V2Message, V2Request, V2Tool } from "./v2-types.ts"

/** Where a stored user message keeps the texts that belong to it. */
const METADATA_KEY = "opencode-memory"

// OpenCode 2 unloads a folder's plugins when it is idle and reloads them on
// config changes. Kept here, so that does not make a session forget what it has
// already been shown.
const injected = newInjectionState()

/** OpenCode 2 gives plugins no log of their own; it collects their console output. */
const log: Logger = (level, message) => console[level](`[opencode-memory] ${message}`)

/**
 * The folder that identifies a project, exactly as OpenCode 1 reports it, so
 * both versions open the same store. They agree inside a git checkout. Outside
 * of one, OpenCode 1 says "/" for every folder, OpenCode 2 the folder itself.
 */
export function worktreeOf({ directory, project }: V2Location): string {
	for (let dir = path.resolve(directory); ; dir = path.dirname(dir)) {
		if (fs.existsSync(path.join(dir, ".git"))) return project.directory
		if (dir === path.dirname(dir)) return dir
	}
}

/** The shared tools in OpenCode 2's format. */
export const v2Tools = (ctx: PluginContext): V2Tool[] =>
	Object.entries(createTools(ctx)).map(([name, definition]) => ({
		name,
		description: definition.description,
		input: tool.schema.object(definition.args),
		// Offered to the model directly, as in OpenCode 1. By default OpenCode 2
		// only lets the model reach plugin tools through a script it has to write.
		options: { codemode: false },
		execute: async (input) => {
			// OpenCode has checked the input against the schema above. The worktree is
			// all the tools read from their context.
			const result = await definition.execute(input as never, { worktree: ctx.worktree } as ToolContext)
			return { content: typeof result === "string" ? result : result.output }
		},
	}))

const withMemories = (message: V2Message): V2Message => {
	const blocks = message.metadata?.[METADATA_KEY]
	if (message.role !== "user" || !Array.isArray(blocks)) return message
	// For some providers OpenCode joins the parts into one text, without a break.
	const parts = blocks.filter((text) => typeof text === "string").map((text) => ({ type: "text", text: `\n\n${text}` }))
	return { ...message, content: [...message.content, ...parts] }
}

/** OpenCode 2 entry point. The returned function runs when the plugin is unloaded. */
export async function setup(host: V2Context): Promise<() => void> {
	const ctx = createContext(host.options, worktreeOf(host.location), log)
	const injector = createInjector(ctx, injected)

	// OpenCode 2 has no hidden message parts. The texts are stored in the metadata
	// of the user's message, and added to it again for every request. That keeps
	// them out of the transcript and the earlier part of the request unchanged,
	// which prompt caching relies on.
	await host.session.hook("prompt", async (event) => {
		const blocks = await injector.messageBlocks(event.sessionID, event.prompt.text)
		if (blocks.length) event.metadata = { ...event.metadata, [METADATA_KEY]: blocks }
	})
	const addMemories = (event: V2Request) => {
		const block = injector.systemBlock()
		if (block) event.system.push({ type: "text", text: block })
		event.messages = event.messages.map(withMemories)
	}
	// Compaction and generate requests repeat the conversation, so they need the
	// same text to hit the same prompt cache.
	for (const name of ["context", "compaction", "generate"] as const) await host.session.hook(name, addMemories)
	await host.session.hook("compaction", ({ sessionID }) => injector.sessionCompacted(sessionID))

	const tools = v2Tools(ctx)
	await host.tool.transform((editor) => {
		for (const definition of tools) editor.add(definition)
	})

	const release = holdEmbedder(ctx.config)
	warmEmbedder(ctx.config)
	return release
}

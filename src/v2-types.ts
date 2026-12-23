/**
 * The part of the OpenCode 2 plugin API this package uses, copied by hand from
 * @opencode/plugin 2.6.7. That package is deliberately not a dependency, not
 * even for development: it installs more than 200 packages with open security
 * advisories, and its `Plugin.define` only returns its argument, so nothing of
 * it is needed at run time. See CONTRIBUTING.md for how to compare the two.
 */

import type { tool } from "@opencode-ai/plugin"

type Registration = { readonly dispose: () => Promise<void> }

export type V2Location = {
	readonly directory: string
	readonly project: { readonly directory: string }
}

export type V2Prompt = {
	readonly sessionID: string
	readonly prompt: { text: string }
	metadata?: Record<string, unknown>
}

export type V2TextPart = { type: "text"; text: string }

export type V2Message = {
	readonly role: string
	readonly content: readonly unknown[]
	/** Metadata of the stored message. For hooks only, never sent to the model. */
	readonly metadata?: Record<string, unknown>
}

export type V2Request = { readonly sessionID: string; system: V2TextPart[]; messages: V2Message[] }

export type V2Tool = {
	readonly name: string
	readonly description: string
	/** OpenCode takes any Standard Schema, validates with it and derives the JSON Schema. */
	readonly input: ReturnType<typeof tool.schema.object>
	readonly options: { readonly codemode: boolean }
	readonly execute: (input: Record<string, unknown>) => Promise<{ content: string }>
}

export type V2Context = {
	readonly location: V2Location
	readonly options: Readonly<Record<string, unknown>>
	readonly session: {
		hook(name: "prompt", callback: (event: V2Prompt) => Promise<void> | void): Promise<Registration>
		hook(
			name: "context" | "compaction" | "generate",
			callback: (event: V2Request) => Promise<void> | void,
		): Promise<Registration>
	}
	readonly tool: {
		transform(callback: (editor: { add(tool: V2Tool): void }) => void): Promise<Registration>
	}
}

import { embeddingSignature, type Config } from "./config.ts"
import { type Embedder, startEmbedder } from "./embedder-client.ts"

export type EmbedFn = (text: string, isQuery: boolean) => Promise<number[]>

type EmbedderState = {
	/** Set once the model is loaded, so callers can check readiness without awaiting. */
	fn: EmbedFn | null
	promise: Promise<EmbedFn | null> | null
	/** Resolves when the load turns out to be a download, which hooks do not wait for. */
	downloading: Promise<null> | null
	failedAt: number
	/** Absent when a test installed an embedder directly. */
	child: Embedder | null
	/** Stops a worker that is still loading its model. */
	loading: AbortController | null
	/** Identifies the attempt that owns this entry; see loadEmbedder. */
	generation: number
}

/** Monotonic across the module, so a stale callback can never match a live entry. */
let generations = 0

// Keyed by the full embedding signature, so two instances that differ only in
// pooling or prefix do not share one extractor.
const registry = new Map<string, EmbedderState>()

const newState = (): EmbedderState => ({
	fn: null,
	promise: null,
	downloading: null,
	failedAt: 0,
	child: null,
	loading: null,
	generation: ++generations,
})

const stateFor = (model: string): EmbedderState => {
	let state = registry.get(model)
	if (!state) {
		state = newState()
		registry.set(model, state)
	}
	return state
}

export const resetEmbedders = () => {
	for (const signature of [...registry.keys()]) stopEmbedder(signature)
	holders.clear()
}

function stopEmbedder(signature: string) {
	const state = registry.get(signature)
	// Dropped first, so the exit of this worker is not mistaken for a failure.
	registry.delete(signature)
	state?.loading?.abort()
	state?.child?.kill()
}

/**
 * How many plugin instances use each embedder. OpenCode 2 runs one instance per
 * folder in a server that outlives them, so the last one out has to stop the
 * worker. OpenCode 1 never holds: there the worker ends with the process.
 */
const holders = new Map<string, number>()

/** Keeps the embedder available until the returned function is called. */
export function holdEmbedder(config: Config): () => void {
	const signature = embeddingSignature(config)
	holders.set(signature, (holders.get(signature) ?? 0) + 1)
	let held = true
	return () => {
		if (!held) return
		held = false
		const left = (holders.get(signature) ?? 1) - 1
		holders.set(signature, left)
		if (left === 0) stopEmbedder(signature)
	}
}

/**
 * Diagnostics sink. The embedder now lives in a separate process, so a failure
 * to start it is worth surfacing rather than silently degrading to keywords.
 */
let warn: (message: string) => void = () => {}
export const setEmbedderLogger = (log: (message: string) => void) => {
	warn = log
}

/**
 * Installs an embedder directly, bypassing the worker process. Tests use this
 * to exercise both the ready and unavailable paths deterministically; passing
 * null marks the model as just-failed so no load is attempted.
 */
export function setEmbedder(model: string, fn: EmbedFn | null) {
	registry.get(model)?.child?.kill()
	registry.set(model, { ...newState(), fn, failedAt: fn ? 0 : Date.now() })
}

export const isEmbedderReady = (config: Config) => stateFor(embeddingSignature(config)).fn !== null

/** Starts the worker process if it is not running yet. Never throws. */
function loadEmbedder(config: Config): Promise<EmbedFn | null> {
	const signature = embeddingSignature(config)
	// Every holder is gone: a call still in flight must not bring the worker back.
	if (holders.get(signature) === 0) return Promise.resolve(null)
	const state = stateFor(signature)
	if (state.fn) return Promise.resolve(state.fn)
	if (state.promise) return state.promise
	if (state.failedAt && Date.now() - state.failedAt < config.embedderRetryMs) return Promise.resolve(null)

	const loading = new AbortController()
	state.loading = loading
	let onDownload = () => {}
	state.downloading = new Promise((resolve) => {
		onDownload = () => resolve(null)
	})
	state.promise = (async () => {
		// Identifies this attempt. onExit must not close over the embedder it is
		// handed to, because it can fire before that binding is initialised: a
		// spawn error settles the start promise and reports the exit in the same
		// synchronous turn, before the await below has resumed.
		const generation = ++generations
		state.generation = generation
		let exited = false

		// The worker also leaves on its own once it has been idle long enough, so
		// forget it here and let the next call start a new one.
		const onExit = (crashed: boolean) => {
			exited = true
			const current = registry.get(signature)
			if (!current || current.generation !== generation) return
			current.fn = null
			current.child = null
			// Without a backoff every message would spawn a new one and reload the model.
			if (crashed) current.failedAt = Date.now()
		}

		try {
			const embedder = await startEmbedder(config, { onWarn: warn, onDownload, onExit }, loading.signal)
			// A worker that died between reporting ready and getting here must not
			// be installed, or every later call would use a dead pipe.
			if (!embedder || exited) {
				embedder?.kill()
				state.failedAt = Date.now()
				return null
			}
			state.fn = embedder.embed
			state.child = embedder
			state.failedAt = 0
			return embedder.embed
		} catch (e) {
			// Allow a retry, but not on every turn.
			warn(`the embedder could not be started: ${e}`)
			state.failedAt = Date.now()
			return null
		} finally {
			state.promise = null
			state.loading = null
		}
	})()

	return state.promise
}

export const warmEmbedder = (config: Config) => {
	void loadEmbedder(config)
}

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
	new Promise((resolve, reject) => {
		const timer = setTimeout(() => resolve(null), ms)
		promise.then(resolve, reject).finally(() => clearTimeout(timer))
	})

/**
 * Embeds within hookTimeoutMs, for hooks, which run on every user message. A
 * model that is on disk takes about a second to load, and is worth waiting for:
 * otherwise the first message of a session, or after an idle exit, would be
 * matched on keywords alone. A download can take minutes and is not waited for.
 */
export async function embedInTime(config: Config, text: string, isQuery: boolean): Promise<number[] | null> {
	const load = loadEmbedder(config)
	const { downloading } = stateFor(embeddingSignature(config))
	const run = async () => {
		const fn = await Promise.race([load, downloading ?? load])
		return fn ? fn(text, isQuery) : null
	}
	try {
		return await withTimeout(run(), config.hookTimeoutMs)
	} catch {
		return null
	}
}

/**
 * Embeds, waiting for the model to load if necessary. For tool calls only.
 *
 * Tries twice, because the worker can leave between two calls: its idle timeout
 * can expire just as a request is being written, and the caller should not see
 * that as a failure. The second attempt starts a fresh worker, and a genuinely
 * broken one is held off by the backoff in loadEmbedder rather than retried here.
 */
export async function embed(config: Config, text: string, isQuery: boolean): Promise<number[] | null> {
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const fn = await withTimeout(loadEmbedder(config), config.modelLoadTimeoutMs)
			if (!fn) return null
			return await withTimeout(fn(text, isQuery), config.toolTimeoutMs)
		} catch {
			// The worker went away mid-request; loop to pick up a new one.
		}
	}
	return null
}

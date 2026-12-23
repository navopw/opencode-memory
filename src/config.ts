import * as os from "node:os"
import * as path from "node:path"

export type Config = {
	/** Storage root for the global store and the per-project stores. */
	dir: string
	/** Embedding model, runs locally on CPU via transformers.js (ONNX). */
	embeddingModel: string
	/** Commit of the model repository to load, or empty for its newest state. Not an option. */
	revision: string
	/**
	 * Sentence pooling. Must match how the model was trained: bge uses the CLS
	 * token, e5 and the MiniLM family average the token vectors. Getting this
	 * wrong produces embeddings that still look valid but retrieve poorly.
	 */
	pooling: "cls" | "mean"
	/** Prepended to queries before embedding. */
	queryPrefix: string
	/** Prepended to memories before embedding. Asymmetric models like e5 need it. */
	documentPrefix: string
	/** Max memories injected per user message. */
	topK: number
	/** Minimum score for a memory to be injected into a turn. */
	injectThreshold: number
	/**
	 * Keyword hits required to inject a memory that has no comparable vector.
	 * Capped by the query's token count so short queries can still match.
	 */
	keywordMinHits: number
	/** Hits this similar to an already-selected hit are skipped (diversification). */
	nearDupeThreshold: number
	/** memory_save refuses a second memory this similar to an existing one, unless it differs in a detail. */
	duplicateThreshold: number
	/** System prompt core block limits. */
	maxPinned: number
	maxIndexLines: number
	/** Only memories updated within this window appear in the prompt index. */
	indexMaxAgeDays: number
	/** Timeouts: hooks must stay fast, tools may take longer. */
	hookTimeoutMs: number
	toolTimeoutMs: number
	/**
	 * How long a tool call may wait for the model to be loaded from disk. Kept
	 * separate from toolTimeoutMs because that can take far longer than any
	 * inference and would otherwise look like a failure. Nothing waits for a
	 * download.
	 */
	modelLoadTimeoutMs: number
	/** After a failed embedder load, wait this long before retrying. */
	embedderRetryMs: number
	/**
	 * The embedder runs in its own process (see embedder-worker.ts). It exits
	 * after this long without a request so an idle editor does not hold on to a
	 * resident model; the next call starts a new one.
	 */
	embedderIdleMs: number
	/** Do not re-inject a memory into a session within this many turns. */
	reinjectAfterTurns: number
	/** The backfill writes the store each time it has made this many vectors. 0 turns it off. */
	backfillBatch: number
	/** Refuse unexpectedly large stores instead of blocking the OpenCode process. */
	maxStoreBytes: number
	/** A lock file older than this is treated as abandoned. */
	lockStaleMs: number
	/** Retries and delay when another process holds the store lock. */
	lockRetries: number
	lockRetryMs: number
}

const BGE_QUERY_PREFIX = "Represent this sentence for searching relevant passages: "

export type ModelProfile = Pick<
	Config,
	"revision" | "pooling" | "queryPrefix" | "documentPrefix" | "injectThreshold" | "duplicateThreshold"
>

/** Fits most models, and is what every model had before the limit was measured. */
const DUPLICATE_THRESHOLD = 0.92

/**
 * Everything that has to match the model: the pooling and prefixes it was
 * trained with, and the two similarity thresholds its score distribution implies.
 *
 * They travel together because none of them is portable. Mispooling a model
 * still yields plausible-looking vectors that retrieve measurably worse, and a
 * threshold tuned for one model is meaningless for another: bge-small separates
 * relevant from irrelevant pairs at 0.79 against 0.49, while multilingual-e5
 * puts the same split at 0.93 against 0.77.
 *
 * The thresholds are measured by `bun run bench`, see docs/benchmark.md. Only
 * models that have actually been benchmarked are listed here.
 */
export const MODEL_PROFILES: Record<string, ModelProfile> = {
	"hotchpotch/bekko-embedding-v1-a25m": {
		revision: "44f0b8af0f487acd0ccf1a7cb7ae7a29a6dfc09c",
		pooling: "mean",
		queryPrefix: "",
		documentPrefix: "",
		injectThreshold: 0.52,
		duplicateThreshold: 0.87,
	},
	"Xenova/paraphrase-multilingual-MiniLM-L12-v2": {
		revision: "",
		pooling: "mean",
		queryPrefix: "",
		documentPrefix: "",
		injectThreshold: 0.59,
		duplicateThreshold: DUPLICATE_THRESHOLD,
	},
	"Xenova/bge-small-en-v1.5": {
		revision: "",
		pooling: "cls",
		queryPrefix: BGE_QUERY_PREFIX,
		documentPrefix: "",
		injectThreshold: 0.77,
		duplicateThreshold: DUPLICATE_THRESHOLD,
	},
	"Xenova/multilingual-e5-small": {
		revision: "",
		pooling: "mean",
		queryPrefix: "query: ",
		documentPrefix: "passage: ",
		injectThreshold: 0.91,
		duplicateThreshold: 0.95,
	},
	"Xenova/all-MiniLM-L6-v2": {
		revision: "",
		pooling: "mean",
		queryPrefix: "",
		documentPrefix: "",
		injectThreshold: 0.53,
		duplicateThreshold: DUPLICATE_THRESHOLD,
	},
}

/**
 * Family heuristics for a model with no measured profile. The threshold is a
 * guess in this case, so an unlisted model may need injectThreshold tuned by
 * hand; add it to the benchmark to find the right value.
 */
export function profileFor(model: string): ModelProfile {
	const known = MODEL_PROFILES[model]
	if (known) return known
	if (/e5/i.test(model)) return MODEL_PROFILES["Xenova/multilingual-e5-small"]
	if (/bge/i.test(model)) return MODEL_PROFILES["Xenova/bge-small-en-v1.5"]
	return {
		revision: "",
		pooling: "mean",
		queryPrefix: "",
		documentPrefix: "",
		injectThreshold: 0.45,
		duplicateThreshold: DUPLICATE_THRESHOLD,
	}
}

/**
 * Multilingual, and the best ranking of the models in the benchmark, above all
 * when question and memory are in different languages. Half the download and half
 * the memory of the default before it.
 */
export const DEFAULT_MODEL = "hotchpotch/bekko-embedding-v1-a25m"

export const DEFAULTS: Config = {
	dir: path.join(os.homedir(), ".config", "opencode", "memory"),
	embeddingModel: DEFAULT_MODEL,
	// Supplies everything that depends on the model.
	...profileFor(DEFAULT_MODEL),
	topK: 5,
	keywordMinHits: 2,
	nearDupeThreshold: 0.95,
	maxPinned: 10,
	maxIndexLines: 30,
	indexMaxAgeDays: 90,
	hookTimeoutMs: 3000,
	toolTimeoutMs: 15000,
	modelLoadTimeoutMs: 180_000,
	embedderRetryMs: 5 * 60 * 1000,
	embedderIdleMs: 30 * 60 * 1000,
	reinjectAfterTurns: 8,
	backfillBatch: 100,
	maxStoreBytes: 10 * 1024 * 1024,
	lockStaleMs: 30_000,
	lockRetries: 5,
	lockRetryMs: 40,
}

/** Inclusive bounds for every numeric option, so a bad config cannot wedge the plugin. */
const BOUNDS: Record<string, [number, number]> = {
	topK: [1, 50],
	injectThreshold: [0, 2],
	keywordMinHits: [1, 10],
	nearDupeThreshold: [0, 1],
	duplicateThreshold: [0, 1],
	maxPinned: [0, 100],
	maxIndexLines: [0, 200],
	indexMaxAgeDays: [1, 36500],
	hookTimeoutMs: [100, 60_000],
	toolTimeoutMs: [100, 600_000],
	modelLoadTimeoutMs: [1000, 1_800_000],
	embedderRetryMs: [0, 86_400_000],
	embedderIdleMs: [10_000, 86_400_000],
	reinjectAfterTurns: [0, 1000],
	backfillBatch: [0, 500],
	maxStoreBytes: [1024, 1024 * 1024 * 1024],
	lockStaleMs: [1000, 600_000],
	lockRetries: [0, 100],
	lockRetryMs: [1, 5000],
}

const STRING_KEYS = ["dir", "embeddingModel", "queryPrefix", "documentPrefix"] as const

export const REMEMBER_PATTERN = /\b(remember|don'?t forget|do not forget|note to self|keep in mind)\b/i

// Common English function words, excluded from query keywords so they cannot
// inflate the keyword boost.
export const STOPWORDS = new Set(
	"the and or but if then else when where why how what which who whom this that these those am is are was were be been being have has had having do does did doing will would shall should can could may might must of at by for with about into through during before after to from up down in out on off over under again once here there all any both each few more most other some such no nor not only own same so than too very just you your he him his she her it its they them their we us our me my as an".split(
		" ",
	),
)

/**
 * German function words, spelled as tokenize() returns them. They only do not
 * count where shared words alone decide: next to a vector they hint that memory
 * and message are in the same language, and the ranking is better with them.
 */
export const GERMAN_STOPWORDS = new Set(
	"aber alle allem allen aller alles als also andere anderen auch auf aus bei beim bin bis bist bitte da dabei dafur damit danach dann daran darauf darf das dass dazu dein deine deinen dem den denn der des dessen die dies diese diesem diesen dieser dieses dir doch dort durch ein eine einem einen einer eines einfach einmal etwas euch euer eure fuer fur ganz gar gegen gerade gibt habe haben hat hatte hatten hier hin hinter ich ihm ihn ihnen ihr ihre ihrem ihren ihrer immer ins ist jede jedem jeden jeder jedes jetzt kann kannst kein keine keinem keinen keiner koennen konnen konnt konnte lass machen mal man mehr mein meine meinen mich mir mit moechte mochte mochten muss muessen mussen nach nein nicht nichts noch nun nur oder ohne sehr sein seine seinem seinen seiner seit sich sie sind sogar soll sollen sollte sondern sonst ueber uber und uns unser unsere unserem unseren unter viel vom von vor wann war waren warum was weil welche welchem welchen welcher welches wenn wer werde werden wie wieder will wir wird wirst wurde wurden zum zur zwar zwischen".split(
		" ",
	),
)

export type ResolvedConfig = { config: Config; warnings: string[] }

/**
 * Precedence: opencode.jsonc plugin options > environment > defaults.
 *
 * Invalid values are reported and ignored rather than thrown, because a typo in
 * a config file should not stop OpenCode from starting.
 */
export function resolveConfig(
	options: Record<string, unknown> | undefined,
	env: NodeJS.ProcessEnv = process.env,
): ResolvedConfig {
	const config: Config = { ...DEFAULTS }
	const warnings: string[] = []

	if (env.OPENCODE_MEMORY_DIR) config.dir = env.OPENCODE_MEMORY_DIR

	// Apply the model first: it decides the pooling and prefix defaults that
	// explicit options are then allowed to override.
	const requestedModel =
		(typeof options?.embeddingModel === "string" ? options.embeddingModel : undefined) ??
		env.OPENCODE_MEMORY_MODEL
	if (requestedModel) {
		config.embeddingModel = requestedModel
		Object.assign(config, profileFor(requestedModel))
	}
	if (env.OPENCODE_MEMORY_QUERY_PREFIX !== undefined) config.queryPrefix = env.OPENCODE_MEMORY_QUERY_PREFIX

	for (const [key, value] of Object.entries(options ?? {})) {
		if (value === undefined || value === null) continue
		if (key === "embeddingModel") continue

		if (key === "pooling") {
			if (value !== "cls" && value !== "mean") {
				warnings.push(`option "pooling" must be "cls" or "mean", ignoring ${JSON.stringify(value)}`)
				continue
			}
			config.pooling = value
			continue
		}

		if ((STRING_KEYS as readonly string[]).includes(key)) {
			if (typeof value !== "string") {
				warnings.push(`option "${key}" must be a string, ignoring ${JSON.stringify(value)}`)
				continue
			}
			;(config as unknown as Record<string, string>)[key] = value
			continue
		}

		const bounds = BOUNDS[key]
		if (!bounds) {
			warnings.push(`unknown option "${key}", ignoring`)
			continue
		}
		if (typeof value !== "number" || !Number.isFinite(value)) {
			warnings.push(`option "${key}" must be a finite number, ignoring ${JSON.stringify(value)}`)
			continue
		}
		const [min, max] = bounds
		if (value < min || value > max) {
			warnings.push(`option "${key}" must be between ${min} and ${max}, clamping ${value}`)
		}
		;(config as unknown as Record<string, number>)[key] = Math.min(max, Math.max(min, value))
	}

	return { config, warnings }
}

/**
 * Identifies which settings produced a stored vector. The revision, pooling and
 * the document prefix change the vector as much as the model does, so all of them
 * are compared before a stored embedding is trusted; a change re-embeds via the
 * backfill.
 */
export const embeddingSignature = (config: Config) =>
	`${config.embeddingModel}${config.revision && `@${config.revision.slice(0, 7)}`}#${config.pooling}${config.documentPrefix ? `#${config.documentPrefix.trim()}` : ""}`

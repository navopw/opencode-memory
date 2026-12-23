# Configuration

All options are optional. Set them in the plugin entry of your OpenCode config, in
the form for [OpenCode 2](install.md#opencode-2) or
[OpenCode 1](install.md#opencode-1). Unknown options are ignored and out-of-range
values are clamped, both with a
[warning](troubleshooting.md#see-the-plugins-warnings).

| Option | Default | Purpose |
| --- | --- | --- |
| `dir` | `~/.config/opencode/memory` | Storage root for both stores. |
| `embeddingModel` | `hotchpotch/bekko-embedding-v1-a25m` | Local embedding model. Setting this also sets `pooling`, both prefixes, `injectThreshold` and `duplicateThreshold` to that model's measured profile. |
| `pooling` | from the model profile | `cls` or `mean`. Must match how the model was trained. |
| `queryPrefix` / `documentPrefix` | from the model profile | Prepended before embedding. Asymmetric models such as e5 need both. |
| `topK` | `5` | Max memories injected per user message. |
| `injectThreshold` | from the model profile | Minimum similarity for automatic injection. The main relevance dial, and **model-specific**, see [below](#choosing-a-model). |
| `keywordMinHits` | `2` | Keyword matches required when a memory has no comparable vector. Very short messages need fewer, long ones more. |
| `nearDupeThreshold` | `0.95` | Retrieval hits this similar to a selected hit are skipped. |
| `duplicateThreshold` | from the model profile | `memory_save` refuses content this similar to an existing memory in the same scope, or to a global one, unless it differs in a detail such as a number, a name or a "not". |
| `maxPinned` | `10` | Pinned entries in the system prompt. |
| `maxIndexLines` | `30` | Recent entries in the system prompt. |
| `indexMaxAgeDays` | `90` | Age cutoff for the recent index. |
| `hookTimeoutMs` | `3000` | How long a message may wait for the model, loading it from disk included, and `memory_recall` for vectors that are still missing. |
| `toolTimeoutMs` | `15000` | Inference budget inside tool calls. |
| `modelLoadTimeoutMs` | `180000` | How long a tool call may wait for the model to be loaded from disk. Nothing waits for its download. |
| `reinjectAfterTurns` | `8` | Turns before the same memory may be injected again. |
| `backfillBatch` | `100` | New vectors are written to the store in parts of this many memories. `0` makes none. |
| `maxStoreBytes` | `10485760` | Refuse to read a store larger than this. |
| `lockStaleMs` | `30000` | Age at which a lock file is treated as abandoned. |
| `lockRetries` / `lockRetryMs` | `5` / `40` | Retry policy when another process holds the lock. |
| `embedderRetryMs` | `300000` | Wait before retrying a failed model load. |
| `embedderIdleMs` | `1800000` | Idle time after which the embedder process exits and releases the model. |

`OPENCODE_MEMORY_DIR`, `OPENCODE_MEMORY_MODEL`, and
`OPENCODE_MEMORY_QUERY_PREFIX` still work and are overridden by plugin options.

`OPENCODE_MEMORY_RUNTIME` overrides the interpreter used to start the embedder
process. It is only needed if the automatic choice fails; see
[Architecture](architecture.md#the-embedder-process).

## Choosing a model

Pooling, prefixes, and both thresholds are properties of the model, not of this
plugin, so they are stored together per model and applied when
`embeddingModel` is set. Getting any of them wrong degrades retrieval quietly
rather than failing: the wrong pooling still produces valid-looking vectors, and
a threshold borrowed from another model is meaningless, because each model's
similarity scores sit on a different scale.

| Model | Languages | Inject | Duplicate | Notes |
| --- | --- | --- | --- | --- |
| `hotchpotch/bekko-embedding-v1-a25m` | 100+ | `0.52` | `0.87` | Default. Best ranking, above all across languages. |
| `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | 50+ | `0.59` | `0.92` | Default up to 0.5.0. Twice the download and twice the memory. |
| `Xenova/bge-small-en-v1.5` | English | `0.77` | `0.92` | Strong English paraphrase recall, weak on other languages. |
| `Xenova/multilingual-e5-small` | 100 | `0.91` | `0.95` | Multilingual, but relevant and irrelevant scores sit close together, so the threshold is fragile. |
| `Xenova/all-MiniLM-L6-v2` | English | `0.53` | `0.92` | Smallest and fastest, with the best English paraphrase recall. |

Any other model falls back to a family guess and may need `injectThreshold`
tuned by hand; add it to `bench/run.ts` to measure the right value.

A threshold you set yourself always counts as it is, so check it when you change
the model. One that was set for the default up to 0.5.0 is a little stricter with
the present one: `0.59` adds about 15% fewer memories now.

The default model is pinned to a commit, any other one is loaded in its newest
state.

Changing the model, pooling, or document prefix invalidates stored vectors.
Nothing is lost: the plugin makes new ones in the background as soon as the model
is loaded, in a few seconds for 1,000 memories. Until then the affected memories
are found by keyword.

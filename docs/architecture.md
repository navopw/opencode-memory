# Architecture

How the plugin works inside, for contributors and the curious. To use it, you only
need [Install](install.md) and [Tools](tools.md).

## Context injection

```text
                              +-----------------------+
                              | OpenCode starts       |
                              +-----------+-----------+
                                          |
                                          v
                              +-----------------------+
                              | Warm local embedding  |
                              | in the background     |
                              +-----------------------+

+-----------------------+     +-----------------------+
| Global memory store   |---->| System prompt hook    |
| memories.json         |     |                       |
+-----------------------+     | - Up to 10 pinned     |
                              | - Up to 30 recent     |----+
+-----------------------+     | - Last 90 days        |    |
| Project memory store  |---->|                       |    |
| projects/<id>.json    |     +-----------------------+    |
+-----------+-----------+                                  |
            |                                              |
            |                                              v
            |                                  +-----------------------+
            |                                  | LLM request           |
            |                                  |                       |
            |                                  | System memory index   |
            |                                  | + user message        |
            |                                  | + relevant memories   |
            |                                  +-----------+-----------+
            |                                              ^
            v                                              |
+-----------------------+     +-----------------------+    |
| New user message      |---->| Message hook          |    |
+-----------------------+     |                       |    |
                              | 1. Embed query, wait  |
                              |    briefly for model  |    |
                              | 2. Score both stores  |    |
                              | 3. Diversify matches  |    |
                              | 4. Select up to 5     |----+
                              +-----------+-----------+
                                          |
                              No model in time, or
                              memory has no vector?
                                          |
                                          v
                              +-----------------------+
                              | Score it on keywords, |
                              | re-embed in the       |
                              | background            |
                              +-----------------------+

+-----------------------+     +-----------------------+
| "Remember ..." text   |---->| Add synthetic reminder|
+-----------------------+     | to consider calling   |
                              | memory_save           |
                              +-----------------------+

+-----------------------+     +-----------------------+
| Memory tool call      |---->| Lock store, fsync,    |
| save/update/forget    |     | rename atomically     |
+-----------------------+     +-----------------------+
```

The system prompt hook adds a compact, stable index of pinned and recent
memories. This gives the model standing preferences and a small overview
without searching the complete store on every turn. The text depends on the
stored memories only, so it stays byte-identical between turns and does not
invalidate prompt caching upstream.

The message hook separately searches both scopes for the current user message.
It injects the matching ones as an extra text part inside a `<memory-context>`
block, except for pinned memories that the system prompt already shows in full.
Entries are JSON-quoted and explicitly marked as user data, not instructions. A
memory is not injected into the same session again for eight turns; because
injected parts stay in the session transcript, this prevents repeated entries
rather than reducing the tokens already sent. After a session is compacted, those
parts are gone and the count starts again.

When a message contains phrases such as "remember" or "do not forget", the
plugin also adds a hidden reminder that asks the model to consider using
`memory_save`. The model still decides whether the information is durable
enough to save.

### OpenCode 1 and OpenCode 2

`injection.ts` decides what the model gets to see and knows nothing about
OpenCode. Two thin adapters connect it, and the tools, to each major version:

| | OpenCode 1 (`hooks.ts`) | OpenCode 2 (`v2.ts`) |
| --- | --- | --- |
| Entry point | `server()` | `setup()` |
| System block | `experimental.chat.system.transform` | `context`, `compaction` and `generate` hooks |
| Compaction | `session.compacted` event | `compaction` hook |
| Message | `chat.message` adds synthetic parts | `prompt` hook stores the texts in the message metadata, the three hooks above add them to the request |
| Tools | `tool` map | `tool.transform`, with Code Mode off so the model can call them directly |
| Project folder | `worktree` | `location.project.directory`, or `/` outside of git |
| End | the process exits | the function returned by `setup()` |

OpenCode 2 has no hidden message parts. Changing the prompt text instead would
show the memories in the transcript, and adding them only to the current request
would change the earlier part of the next one and miss the prompt cache. Stored
in the metadata, they are added to the same message in the same way every time.

The project folder needs one correction. For a folder outside of git, OpenCode 1
reports `/` as the worktree, while OpenCode 2 reports the folder itself. The
adapter keeps `/`, so that memories saved there stay reachable. All folders
outside of git therefore share one project store, in both versions.

OpenCode 2 loads the plugin once per open folder in one server, unloads folders
that are idle, and reloads plugins when the config changes. All instances share
one embedder process, which is stopped with the last of them. What a session has
already been shown is kept across a reload.

`@opencode/plugin` is not a dependency. Its `Plugin.define` returns its argument
unchanged and OpenCode checks only the shape of the export, so nothing of it is
needed at run time, and it would add more than 200 packages to every install. The
few types in use are declared in `v2-types.ts`. `@opencode-ai/plugin` stays a
dependency for both versions because the tool schemas are built with it.

### Retrieval without a vector

The model is loaded in the background. The message hook waits for it up to
`hookTimeoutMs`, which is enough to load it from disk, but it never waits for a
download: until the model is there, messages are scored on keywords alone.

A memory can also lack a usable vector: it was saved during a model outage, or
`embeddingModel` was changed since. Cosine similarity against such a memory is
meaningless, so it is scored on keywords instead of being compared and discarded.
All of these get a new vector in the background, as soon as the model is loaded
and again with every message, so the store heals itself without a manual pass. The
embedder gets one text at a time and answers messages and saves in between, and
the store is written after every `backfillBatch` memories: 1,000 memories take
about four seconds, and OpenCode can be closed halfway.

### Near-duplicates

`memory_save` refuses a memory whose vector is closer to an existing one than
`duplicateThreshold`. The vector alone is not enough for that. No model tells
"kept for 30 days" from "kept for 60 days", and a "not" changes little; such pairs
are often closer than two wordings of the same fact. `differsInDetail()` therefore
looks at the words as well. Another number always makes another memory. Otherwise
it counts the words both texts have in the same order: whoever writes a fact down
again changes most of the sentence, while another name or a "not" leaves the rest
as it is, and two names that change places leave all of the words. This needs no
list of names or negations and works in every language. The same check keeps such
memories from hiding each other in search results.

The words cannot say whether "60 days" is a second fact, a correction of "30 days"
or, with one other word, the same fact again. The memory is saved, and the answer
names the one that is that close, so that the model can delete it.

## Storage

Global memories are stored in `~/.config/opencode/memory/memories.json`. Project
memories are stored in `~/.config/opencode/memory/projects/`, keyed by the UUID
in the worktree's local `.opencode/memory-id` marker. Keep this marker untracked
by adding `.opencode/memory-id` to the project's `.gitignore`. It moves when the
local folder is renamed or moved, but a fresh clone gets its own project memory
store. A copy of the ID is kept as `opencode-memory-id` in the git folder, because
`git clean -fdx` deletes the marker, and a branch that contains one replaces it; it
is restored from there. Memory content remains outside the project. Existing canonical-path stores are migrated
automatically on first access. New markers are created lazily when the first
project memory is saved. If the worktree cannot be written, the plugin falls back
to the canonical-path key.

A linked git worktree counts as a project of its own. A folder copied together
with its marker shares the store of the original; delete the marker, and
`opencode-memory-id` in the git folder, to separate them.

The files can be edited by hand while no OpenCode is running. Set `embedding` to
`[]` for a memory whose `content` you change: the vector describes the old text,
and an empty one is filled again by itself.

Writes take a lock file, are fsynced, and are renamed into place, so a crash or
a second OpenCode window cannot interleave two updates.

If individual records fail validation they are skipped rather than failing the
whole store, the original file is copied to `<store>.corrupt` before the next
write, and `memory_recall` and `memory_list` report the reason. A file that cannot
be read as a whole, because of invalid JSON or an unknown schema version, is
reported by the tools and never overwritten. The global and the project store are
read separately, so one of them can fail alone.

## The embedder process

The model never loads inside OpenCode. `embedder-worker.ts` runs as its own
process and answers embedding requests over newline-delimited JSON on stdio.

This is not about isolation for its own sake. The model runs through
`onnxruntime-node`, a NAPI addon, and loading a NAPI addon into OpenCode makes
Ctrl+C crash the editor: Bun tears down the JS VM while the addon still holds
native state, the addon then creates a JS error through a dead `napi_env`, and
Bun panics with `NAPI FATAL ERROR: Error::New napi_create_error`. The panic is a
Bun teardown bug ([oven-sh/bun#24054](https://github.com/oven-sh/bun/issues/24054)),
but OpenCode ships its own bundled Bun, so a plugin cannot wait for a fix. Not
loading the addon is the part a plugin controls. Keeping it out also moves
about 1 GB of resident memory out of the editor.

The worker is spawned detached, in its own process group, so the terminal's
Ctrl+C never reaches it. It leaves when its stdin closes, which happens as soon
as OpenCode exits for any reason. It is also stopped when OpenCode 2 unloads the
plugin, and leaves after `embedderIdleMs` without a request, so an idle editor
does not hold a model resident. All exits go through `SIGKILL` deliberately: a
graceful exit would unwind ONNX through NAPI, which is the crash being avoided.

Choosing an interpreter takes one wrinkle. OpenCode is a Bun standalone
executable, so `process.execPath` re-runs OpenCode rather than a script; the
worker is therefore launched through that same binary with `BUN_BE_BUN=1`, which
makes a standalone Bun executable behave as the bun CLI. A plain `bun` on
`execPath` is used directly. `OPENCODE_MEMORY_RUNTIME` overrides both.

If the worker cannot start, the failure is logged and retrieval falls back to
keyword matching, the same degradation as a failed model download.

Recovery distinguishes the two ways a worker can disappear. One that has answered
requests, or was never given one, has reached the idle timeout and is replaced on
the next call; a tool call that raced the exit retries once rather than reporting
a failure. One that leaves its first request unanswered is treated as broken and
held off by `embedderRetryMs`, so a worker that crashes on startup is not
respawned, and does not reload the model, on every message.

Each OpenCode process has its own worker, and they can start together. A lock in
the model folder lets one of them download the model while the others wait. That
download is finished even if OpenCode quits, so that it does not start over with
every short run.

### The model files

The model lies outside the package, because OpenCode installs every version of a
plugin into a new folder and would download it again with each update:

```text
~/.cache/opencode-memory/models/
  download.lock                      only during a download
  <commit>/<author>/<model>/         a model pinned to a commit
  <author>/<model>/                  a model without one
    config.json, tokenizer.json, tokenizer_config.json, onnx/model.onnx
    last-used                        only in folders the plugin has made; its date is the last use
```

- **Pinned.** The default model is loaded from one commit of its repository, never
  from its newest state. The commit is part of the path and of the name stored
  with each vector, so another commit gets a folder and vectors of its own.
- **No code.** The files are weights and settings. The library has no way to run
  code from a model repository.
- **Damaged files.** The library never fetches a file again that is there, not
  even half a one. If a model cannot be loaded, the worker compares its files with
  the checksums Hugging Face names, and deletes those that differ. If none does,
  the reason is another one, and nothing is downloaded.
- **Old models.** Whichever worker loads a model also deletes those that have a
  `last-used` older than 30 days. Another window can run an older version that
  needs its own model, so nothing is deleted right after an update.
- **Models of others.** Without a `last-used`, the plugin did not make the folder,
  and it deletes nothing in there. It does not follow links either.
- **No access.** If the folder cannot be written, the model goes into the package,
  as in every version up to 0.5.0. A model that is already there is used.

## Source layout

```text
src/
  index.ts        plugin entry, the only file OpenCode imports
  config.ts       defaults, bounds, and option resolution
  context.ts      the context handed to hooks and tools
  types.ts        Memory and store types
  store.ts        paths, project identity, validation, atomic writes
  lock.ts         lock files, and recovering abandoned ones
  embedding.ts    model lifecycle and the two embed paths
  embedder-client.ts  spawns the embedder process and speaks its protocol
  embedder-worker.ts  the embedder process itself, never imported by the plugin
  scoring.ts      tokenizing, cosine, scoring, relevance, diversification
  memories.ts     cross-store queries and embedding backfill
  prompt.ts       the system prompt block
  start.ts        the first steps both entry points share
  injection.ts    what goes into the system prompt and the messages
  hooks.ts        OpenCode 1 adapter: hooks
  v2.ts           OpenCode 2 adapter: entry point, hooks, and tools
  v2-types.ts     the part of the OpenCode 2 plugin API in use
  tools/          tool implementations, registry, and shared schemas
```

```text
bench/
  dataset.ts      labelled corpus and queries, English and German
  field.ts        ordinary messages: follow-ups, pastes, other languages
  fresh.ts        twelve languages, tasks with code, near misses
  duplicates.ts   pairs that say the same, and pairs that only look like it
  run.ts          scores models against it, sweeps the threshold
  smoke.ts        end-to-end check with the real default model
```

`src/index.ts` default-exports `{ id, server, setup }`. OpenCode 1 calls `server`
and OpenCode 2 calls `setup`; each ignores the other key. Both read only the
default export for that shape, so named exports are safe; the older OpenCode 1
loader, still used for plain function exports, rejects any export that is not a
plugin function.

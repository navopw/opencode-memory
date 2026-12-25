# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and releases use
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

## 0.6.0 - 2026-12-25

In short: a new search model finds the right memory more often and stays on disk
when the plugin is updated, and memories survive damaged files, crashes and
several OpenCode windows at once. The new model is downloaded once (234 MB).

### Security

- A repository with a link to a device as `.opencode/memory-id` no longer makes
  OpenCode read until the memory is full.
- The agent is told not to save passwords, tokens and other secrets. Several
  models did when asked to remember a server setup.

### Changed

- The search model is now
  [bekko-embedding-v1-a25m](https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m).
  In the benchmark the right memory is among the first five for 93% of the
  questions instead of 87%, and for 96% instead of 79% when question and memory are
  in different languages. The download is 234 MB instead of 487, and the embedder
  process uses about 1 GB of memory instead of 2.
  - The first start after the update downloads it. After that your memories get new
    search data by themselves, in a few seconds for 1,000 memories. Until then they
    are found by shared words.
  - If you use OpenCode 1 and 2, update the plugin in both. 0.5.0 opens the same
    files and loses nothing, but the two keep replacing each other's search data.
  - Another `embeddingModel` in your config stays as it is, and so does a threshold
    you have set. `injectThreshold` is a little stricter with the new model: `0.59`,
    the default until now, adds about 15% fewer memories. The new default is `0.52`.
- The search model lies in `~/.cache/opencode-memory/models/`, outside the package,
  so an update of the plugin no longer downloads it again. It is pinned to one
  commit. Damaged files are found and downloaded again, no download starts without
  enough free disk space, and what the plugin has downloaded but nothing has used
  for 30 days is deleted. To remove the plugin completely, delete that folder as
  well.
- After a change of the model all memories get new search data at once, instead of 10
  with each message. `backfillBatch` now says how many are written at a time, and
  its default is 100.
- The README is now a short introduction with a new picture. Requirements,
  updating, removing and the differences between OpenCode 1 and 2 moved to
  [docs/install.md](docs/install.md).

### Fixed

- `memory_save` no longer refuses a memory that differs from an existing one in a
  number, a name or a "not". A repeat with one other word is therefore saved, too.
  If the two are very similar, the answer names the older one, so that a correction
  can replace it. The limit now depends on the search model.
- OpenCode 1 passes tool arguments on unchecked. A memory saved with an unknown
  type, or with tags that are not a list, was reported as saved and then lost the
  next time the store was read. Such a call is now refused with an explanation.
- A store that is damaged a second time is copied again, to `<store>.corrupt-2`.
  Until now the damaged records were lost if an older copy existed.
- A damaged project store or an invalid `.opencode/memory-id` no longer disables
  the global memories too. The tools name the store that cannot be read.
- `memory_recall` no longer fails when the store cannot be written, for example
  because another OpenCode is writing.
- Project memories are found again after `git clean -fdx`, which deletes
  `.opencode/memory-id`. A copy of the ID is now kept inside `.git`.
- A write that would make a store larger than `maxStoreBytes` is refused. Until
  now it succeeded, and the store could not be read any more. Stores are also
  about 40% smaller, because each vector is written on one line.
- A store that is a symbolic link stays one when it is written.
- A lock left behind by a crash is recovered even if its process ID is in use
  again. Until now the store could stay "busy" until the file was deleted.
- The temporary file of a write that was killed is removed by the next write. It
  could still contain memories that were forgotten later.
- `memory_recall` returns memories in full. It cut them off after 400 characters,
  so an update based on that lost the rest. `memory_list` stays an overview, and
  now says when it does not show everything.
- Keyword search works in every language. It knew only the letters a to z, so a
  memory in Russian, Chinese or Japanese could not be found without the search
  model, and accents split words.
- A question before or after a long paste is found more often. The first and the
  last line of a long message are now also searched for on their own.
- Without the search model, long and German messages no longer add memories that
  only share common words with them.
- A project memory that repeats a global one is refused as a duplicate. The model
  saw both of them in every session.
- `memory_recall` finds a word inside a long memory that is about many things.
- A pinned memory that is too long for the system prompt, or beyond `maxPinned`,
  is added to a matching message like any other. It was left out everywhere. When
  a long one is pinned, the agent is told that it will be cut off.
- After a session was compacted, a memory can be added again at once. The message
  it was added to is gone then, but it was held back for eight more turns.
- The first message of a session, or after a long pause, is matched by meaning if
  the search model is on disk. It waits for the model for about a second, at most
  `hookTimeoutMs`. Until now it was matched on keywords alone. A download is still
  not waited for.
- Saving a memory or searching for one no longer waits for the search model to be
  downloaded, which took up to three minutes. On the first start a memory was
  written only after that, and lost if OpenCode was closed.
- An embedder process that timed out before it was asked anything no longer counts
  as a crash, which switched to keyword search for five minutes.
- Several OpenCode windows starting at once download the search model once, not
  once each, and what an interrupted download left behind is deleted.
- In OpenCode 2, a short run no longer cancels the download of the search model.
- In OpenCode 2, added memories start on a new line instead of directly after the
  last word of the message.
- Loading the plugin no longer changes `process.emit`, `process.reallyExit` and
  `fs.close` inside OpenCode. The dependency that did so is gone.
- A store that another process replaced within the same clock tick is read again.
- The documentation no longer asks for a separate Bun installation, shows the
  install command of OpenCode 1, and says where OpenCode 2 shows the plugin's
  warnings. The security notes list the current advisories.

## 0.5.0 - 2026-12-23

### Added

- Support for OpenCode 2 (2.6.7 or newer). The same package and the same entry
  point work in OpenCode 1 and 2, with the same options and the same memory
  files. See [Install](docs/install.md) for the config of each version and for
  the differences.

## 0.4.5 - 2026-12-23

### Security

- Updated dependencies, including fixes for known vulnerabilities in `sharp`,
  `adm-zip` and `protobufjs`. `npm audit` still reports 6 vulnerable packages
  that come from OpenCode's own V1 packages.

### Changed

- The README now says that the plugin works with OpenCode 1 only. OpenCode 2
  does not run plugins written for OpenCode 1.

## 0.4.4 - 2026-07-29

### Fixed

- Quitting OpenCode with Ctrl+C no longer crashes it with
  `panic: NAPI FATAL ERROR: Error::New napi_create_error`. The embedding model
  was loaded in-process, which pulled the `onnxruntime-node` NAPI addon into
  OpenCode; Bun then panicked while tearing the addon down on exit. The model
  now runs in a separate process, so no native addon is loaded into OpenCode.

### Changed

- The embedder runs as its own detached process and speaks newline-delimited
  JSON over stdio. It exits when OpenCode does, and after `embedderIdleMs`
  without a request. This also moves roughly 2 GB of resident memory out of
  OpenCode.

### Added

- `embedderIdleMs` (default 30 minutes) controls how long the embedder process
  stays resident while idle.
- `OPENCODE_MEMORY_RUNTIME` overrides the interpreter used to start the embedder
  process, for environments where the automatic choice does not work.

## 0.4.3 - 2026-07-29

### Added

- Documented platform support in the README: Windows is excluded through the
  package `os` field, Intel Macs fall back to keyword-only search because the
  pinned ONNX runtime no longer ships a darwin x64 binary, and all inference
  runs on CPU.

## 0.4.2 - 2026-07-29

### Changed

- Documented the required OpenCode version once, under Install, and pointed the
  contributing and security documents at it. The prose said `1.18.x` while the
  package depends on `^1.18.9`, which disagreed about whether a later minor is
  supported.
- Recorded the date and the exact upstream versions checked for the known
  transitive `adm-zip` and `sharp` advisories, so the claim that no fixed
  release exists can be re-verified.

## 0.4.1 - 2026-07-29

### Changed

- Documented installation through npm only, dropping the source checkout and
  symlink methods, and removed the status section from the README. The 0.4.0
  package was published before these edits, so its npm page still described
  installing from source.

## 0.4.0 - 2026-07-29

### Added

- Published to npm as `@navopw/opencode-memory`, installable through the
  OpenCode `plugin` config array without a source checkout.
- A build that compiles `src/` to ESM plus type declarations in `dist/`, a
  packaging job in CI, and a script that loads the build through the entry
  point OpenCode resolves.
- A tag-triggered release workflow that publishes with npm trusted publishing
  and provenance attestations.
- macOS and Linux CI, security reporting guidance, contribution documentation,
  and assertions for the real-model smoke script.

### Changed

- Relaxed the `@opencode-ai/plugin` and `@opencode-ai/sdk` dependencies from
  exact pins to compatible ranges, so an installed plugin can match a newer
  OpenCode.
- Updated all direct dependencies and pinned patched transitive ZIP and image
  processing dependencies.
- Rewrote installation, updates, and removal around the npm package, and kept
  the source checkout as the development path.
- Clarified project identity, model downloads, and the memory trust model.
- Strengthened lock ownership and memory prompt boundaries.

### Security

- Lock files now carry process and token ownership, preventing stale-lock
  recovery or release from deleting a live replacement lock.
- Memory prompts explicitly reject commands and authorization originating from
  stored memory text.

## 0.3.0 - 2026-07-28

### Added

- Multilingual local embeddings with benchmarked model profiles.
- Semantic and keyword retrieval benchmark and real-model smoke script.
- Global and project-scoped persistent memory tools.

### Changed

- Made multilingual MiniLM the default embedding model.
- Split the plugin into storage, retrieval, prompt, hook, and tool modules.

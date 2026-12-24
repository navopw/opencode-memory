# opencode-memory

[![npm](https://img.shields.io/npm/v/@navopw/opencode-memory)](https://www.npmjs.com/package/@navopw/opencode-memory)
[![CI](https://github.com/navopw/opencode-memory/actions/workflows/ci.yml/badge.svg)](https://github.com/navopw/opencode-memory/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/navopw/opencode-memory/blob/main/LICENSE)

**Tell [OpenCode](https://opencode.ai/) something once, and it still knows in the next session.**

<img src="https://raw.githubusercontent.com/navopw/opencode-memory/main/docs/images/two-sessions.png" width="640" alt="Two OpenCode sessions. In the first, the user says: we never deploy on Fridays, and staging always goes first. The agent saves it with memory_save. In a new session the user asks to ship a fix on Friday at 4 pm. The agent looks it up with memory_recall and answers: No, don't ship it today.">

- **Stop repeating yourself.** Your preferences, project rules and past decisions
  carry over. The ones that fit your message are added to it for you.
- **Ask in your own words.** Search goes by meaning, not only by keyword, and
  across languages: a German question finds an English memory.
- **Every project keeps its own.** Personal preferences follow you everywhere,
  project rules stay with their project.
- **Your memories live on your machine.** No account, no API key, no extra
  service. Only what is used in a chat goes to the model you already work with.

## Install

For macOS and Linux. In OpenCode 2:

```sh
opencode plugin add @navopw/opencode-memory
```

In OpenCode 1:

```sh
opencode plugin -g @navopw/opencode-memory
```

Restart OpenCode and say *"Remember that I prefer short commit messages."* Then
open a new session and ask *"What do you remember about me?"*

The first start downloads a search model of about 234 MB, once.
[More about installing, updating and removing](https://github.com/navopw/opencode-memory/blob/main/docs/install.md)

## Documentation

[Install](https://github.com/navopw/opencode-memory/blob/main/docs/install.md) ·
[Tools](https://github.com/navopw/opencode-memory/blob/main/docs/tools.md) ·
[Configuration](https://github.com/navopw/opencode-memory/blob/main/docs/configuration.md) ·
[Privacy](https://github.com/navopw/opencode-memory/blob/main/docs/privacy.md) ·
[Troubleshooting](https://github.com/navopw/opencode-memory/blob/main/docs/troubleshooting.md) ·
[Architecture](https://github.com/navopw/opencode-memory/blob/main/docs/architecture.md) ·
[Benchmark](https://github.com/navopw/opencode-memory/blob/main/docs/benchmark.md) ·
[Contributing](https://github.com/navopw/opencode-memory/blob/main/CONTRIBUTING.md)

## License

[MIT](https://github.com/navopw/opencode-memory/blob/main/LICENSE). The search
model it downloads is
[bekko-embedding-v1-a25m](https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m)
by Yuichi Tateno, also MIT.

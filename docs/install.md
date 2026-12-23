# Install

## Requirements

| OpenCode | Minimum version | Config key |
| --- | --- | --- |
| 1 | `1.18.9` | `plugin` |
| 2 | `2.6.7` | `plugins` (`plugin` works too) |

| Platform | Support |
| --- | --- |
| macOS (Apple Silicon) | Full |
| Linux (x64, arm64) | Full; CI tests x64 |
| macOS (Intel) | Keyword search only, because the ONNX runtime has no Intel Mac build |
| Windows | Not supported, and excluded by the `os` field in `package.json` |

You do not need to install Bun: the plugin runs on the one inside OpenCode. The
search model runs on the CPU, no GPU is needed.

## OpenCode 2

```sh
opencode plugin add @navopw/opencode-memory
```

This adds the plugin to `~/.config/opencode/opencode.json`. To use it in a single
repository instead, add it to the `opencode.json` there:

```jsonc
{
	"$schema": "https://opencode.ai/config.json",
	"plugins": ["@navopw/opencode-memory"]
}
```

To set [options](configuration.md), use the object form:

```jsonc
{
	"plugins": [{ "package": "@navopw/opencode-memory", "options": { "topK": 8 } }]
}
```

An OpenCode 1 config keeps working in OpenCode 2 as it is. Leave it in that form
if you use both versions, because they share the config file.

## OpenCode 1

```sh
opencode plugin -g @navopw/opencode-memory
```

This adds the plugin to your global config. Leave out `-g` to add it to the
current project only, or edit the config yourself:

```jsonc
{
	"$schema": "https://opencode.ai/config.json",
	"plugin": ["@navopw/opencode-memory"]
}
```

To set [options](configuration.md), use the `[package, options]` form:

```jsonc
{
	"plugin": [["@navopw/opencode-memory", { "topK": 8 }]]
}
```

Quit and restart OpenCode after editing the config. In OpenCode 1 the plugin uses
an experimental system prompt hook, so a later 1.x release can change or remove
it.

## First start

The first start downloads the default search model, about 470 MB, from Hugging
Face. This can take a few minutes. Until it is there, memories are found by
keyword only, and saving one can wait for the download. With the model, the
plugin takes 1 to 1.5 GB in `~/.cache/opencode/`.

To check the installation, ask OpenCode to list its memory tools. It should name
`memory_save`, `memory_recall`, `memory_list`, `memory_update` and
`memory_forget`.

## Pin a version

Add the version to the package name, in the command or in the config:
`@navopw/opencode-memory@0.5.0`. OpenCode 2 needs 0.5.0 or newer.

## Update

Quit every running OpenCode before updating, so that no older version writes to
the memory files while a newer one migrates them. The search model is stored with
the package, so expect it to be downloaded again.

**OpenCode 2** stays on the installed version until you update:

```sh
opencode plugin update @navopw/opencode-memory
```

Include the name: without it, OpenCode 2 skips version 0.4.5 and older, which it
cannot load. With `@navopw/opencode-memory@latest` in the config, OpenCode 2
updates the plugin by itself.

**OpenCode 1** installs the newest version again after you delete the cached one
and restart:

```sh
rm -rf ~/.cache/opencode/packages/@navopw
```

## Remove

In OpenCode 2, name the plugin as it stands in your config, with the version if
you pinned one:

```sh
opencode plugin remove @navopw/opencode-memory
```

In OpenCode 1, delete the entry from your config.

Your memories stay. Delete `~/.config/opencode/memory/` only if you want to erase
all of them.

## Differences between OpenCode 1 and 2

- **Memories are the same.** Both versions use the same files, so you can switch
  back and forth, or run both at once.
- **Tool arguments** are checked by OpenCode 2 before a tool runs. A call with an
  unknown `type`, for example, is refused with an explanation.
- **Added memories** are not shown in the transcript in either version. OpenCode 2
  keeps them in the metadata of your message.
- **The embedder process** that runs the search model belongs to the OpenCode 2
  background server, so it stays after you close the terminal. It ends when the
  server stops, when no open folder uses the plugin any more, or after
  [`embedderIdleMs`](configuration.md) without a request.
- **Plugin warnings** are in the log file in OpenCode 1, but not in OpenCode 2.
  [Troubleshooting](troubleshooting.md#see-the-plugins-warnings) shows how to see
  them.

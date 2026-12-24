# Troubleshooting

## See the plugin's warnings

OpenCode 1 writes them to its log in `~/.local/share/opencode/log/`. OpenCode 2
does not log them. Start it once with its own server to see them, with the prefix
`[opencode-memory]`:

```sh
opencode run --standalone --print-logs "hi"
```

## Memory tools are missing

Check that your config names `@navopw/opencode-memory`, under `plugin` in OpenCode
1 or `plugins` in OpenCode 2, then quit and restart OpenCode. In OpenCode 2, run
`opencode plugin list` in your project; just after a start it can say "No plugins
found", so try again after a few seconds. Releases up to 0.4.5 do not run in
OpenCode 2.

## The plugin cannot be installed

Delete the `@navopw` folder in OpenCode's cache and restart, to install it from
scratch. It is in `~/.cache/opencode/packages/` (OpenCode 1) or
`~/.cache/opencode/npm/` (OpenCode 2). Windows is
[not supported](install.md#requirements).

## Two sets of memory tools appear

The plugin is registered twice, usually in both `~/.config/opencode/` and the
`opencode.json` of a project. Remove one entry.

## A tool reports keyword search only

The model is still downloading, or the embedder process could not start. After a
failure the plugin tries again when `embedderRetryMs` has passed, 5 minutes by
default. A damaged model file is found and downloaded again by itself, but not one
that you copied there. If a model still cannot be loaded, delete
`~/.cache/opencode-memory` and restart. The download does not start if it would
leave less than 100 MB of free disk space. If the
[warnings](#see-the-plugins-warnings) say the embedder could not be started,
install [Bun](https://bun.sh/) and set `OPENCODE_MEMORY_RUNTIME` to the path of
its `bun` binary. On Intel Macs, keyword search is all there is.

## OpenCode crashes on Ctrl+C with `NAPI FATAL ERROR`

Update the plugin. Versions before 0.4.4 loaded the search model inside OpenCode,
which crashed it on exit.

## An embedder process keeps running

One per running OpenCode is expected. It holds the search model and uses about
1 GB of memory. It ends with OpenCode, and after `embedderIdleMs` without a
request. OpenCode 2 keeps a background server after the terminal is closed;
`opencode service stop` ends the server and the embedder. During the first start
one process finishes the download of the model after OpenCode was closed, and
then ends.

## A memory store is busy

Another OpenCode process is writing. Quit the others and try again. Stale locks
recover by themselves. Remove `<store>.lock` or `<store>.lock.recovery` only when
no OpenCode is running.

## A store is damaged

If single records are damaged, they are skipped, and the original file is kept as
`<store>.corrupt` before the next write, or as `<store>.corrupt-2` and so on if
that name is taken. If the whole file cannot be read, it is never overwritten:
repair or restore the JSON file yourself. The other store keeps working, and the
tools name the file with the problem.

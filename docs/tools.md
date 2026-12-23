# Tools

The agent calls these tools by itself. You only talk to it: "remember that...",
"what do you remember about...", "forget that...".

| Tool | Parameters | Purpose |
| --- | --- | --- |
| `memory_save` | `content` (required, 1-8000 characters)<br>`type` (`preference`, `fact`, `decision`, or `todo`; default: `fact`)<br>`tags` (up to 50 tags, each 1-50 characters)<br>`pinned` (default: `false`)<br>`scope` (`global` or `project`; default: `project`)<br>`force` (default: `false`) | Save a durable memory. Identical content is updated in place. Near-duplicate content is refused unless `force` is set. |
| `memory_recall` | `query` (required)<br>`limit` (1-100; default: `5`)<br>`type` (optional type filter)<br>`tag` (optional tag filter)<br>`scope` (`all`, `global`, or `project`; default: `all`) | Search memories by meaning and keywords. Returns the full text with ID, scope, type, score, date and tags. |
| `memory_list` | `type` (optional type filter)<br>`tag` (optional tag filter)<br>`scope` (`all`, `global`, or `project`; default: `all`)<br>`limit` (1-100; default: `50`) | List saved memories, ordered by most recently updated. Long ones are cut off after 200 characters. |
| `memory_update` | `id` (required)<br>`content` (optional, 1-8000 characters)<br>`type` (optional)<br>`tags` (optional; replaces all tags)<br>`pinned` (optional) | Update a memory by ID. Changed content is re-embedded automatically. |
| `memory_forget` | `id` (required) | Permanently delete a memory by ID. |

## Global and project memories

`global` memories are available everywhere, `project` memories only in the project
they were saved in. All folders outside of a git repository share one project
store.

The first project memory creates `.opencode/memory-id` in the project. It holds a
random ID, not your memories. Add it to `.gitignore`; see
[Storage](architecture.md#storage).

## Pinned memories

A pinned memory is part of every session, whatever you ask. Use it for a few short
standing instructions: up to 10 are included, each cut off after 140 characters.
Other memories are listed in short when they are recent, and added in full when
they fit your message; see
[Context injection](architecture.md#context-injection).

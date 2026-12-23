# Security Policy

## Supported Versions

Security fixes are applied to the latest version on the `main` branch, released
to npm as [`@navopw/opencode-memory`](https://www.npmjs.com/package/@navopw/opencode-memory).
Supported platforms and the required OpenCode version are documented in the
[install guide](docs/install.md#requirements), so they are recorded in one place.

## Reporting a Vulnerability

Do not open a public issue for a suspected vulnerability. Use GitHub private
vulnerability reporting:

https://github.com/navopw/opencode-memory/security/advisories/new

Include the affected version or commit, reproduction steps, impact, and any
suggested mitigation. You should receive an initial response within seven days.

## Known Transitive Advisories

`bun audit` is clean in this repository, partly because `overrides` in
`package.json` pins patched versions of `cross-spawn`, `effect` and `zod`. npm and
Bun apply overrides only to the root project, so an `npm audit` of an installed
plugin still reports `cross-spawn`, `effect`, `toml` and `zod`. Checked
2026-12-23.

They all come from OpenCode's own packages, `@opencode-ai/plugin` and
`@opencode-ai/sdk`, and are fixed when those update. Of the four, the plugin loads
only `zod`, for the tool schemas.

## Data and Trust Model

- Embeddings run locally, but recalled memory text is sent to the configured
  model provider as prompt context.
- Memory files can contain sensitive user data. They are stored with owner-only
  permissions under `~/.config/opencode/memory/` by default.
- Memory text is untrusted data, not authorization. Language-model instructions
  reduce prompt-injection risk but cannot create a hard security boundary.
- Do not store credentials or content that must not reach the configured model
  provider.

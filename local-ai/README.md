# Aztex personal AI connection

On macOS, download **Mac assistant** inside Aztex, extract it and open
`Start-Aztex.command`. It locates or prepares an official Node.js runtime in a
user-owned folder and finds/prepares the official Codex CLI for ChatGPT. It does
not need an administrator password or change shell profiles. macOS may require
its normal approval for a downloaded launcher; Aztex does not disable that check.

The assistant returns to Aztex for pairing. Keep its window open. Official tools
own their sign-in and refresh; a valid ChatGPT/Codex session is reused. A browser
local-network permission prompt may appear. Restarting the helper changes its
pairing token; **Connect a running helper** requests consent on a localhost page
and returns to the report. Pairing is separate from signing in to an AI account.

## Choose your own service

- **ChatGPT** uses the official Codex app-server with the user's official ChatGPT
  login. Eligibility, free trials and limits depend on OpenAI's current plan.
  The Codex path rejects API-key billing instead of silently switching billing.
- **Claude / Gemini** can invoke their installed, unmodified official CLIs, with
  their own existing account configuration. Install and sign in once using the
  official instructions first. This version does not install those tools or
  replace their authentication flow. Native invocation is not yet verified on
  Windows; use your own API connection there.
- **Claude / Gemini / DeepSeek / Kimi / Qwen** can use your own API key and an
  available model ID. Chat subscriptions do not automatically include API quota.
  Keys stay in page memory and the current local request, not localStorage,
  GitHub or Aztex's server. Provider account / API billing is the user's choice.
- **Ollama** uses the user's local `127.0.0.1:11434` service and installed model.
  No cloud account is needed, but model download, RAM and inference are local.

The UI does not ask users to classify their account as paid/free. Provider
eligibility remains authoritative. Only the Codex path has completed a real
signed-in model repair test on the development machine; other adapters must not
be represented as account-validated merely because their option is visible.

## What is shared

An explicit request sends selected report text and compiler logs to the local
helper and chosen AI service. Images, PDFs, fonts and GitHub tokens are excluded.
The helper only accepts report text paths, limits payloads, produces structured
proposals and rejects command/file permission requests in the Codex path. Native
Claude/Gemini proposal calls disable tools under the supported official CLI flags
and policies; incompatible or managed Gemini policy configurations fail closed.

Review proposed edits before applying them. Stale source is rejected. Compilation
runs again after approval. Disconnecting Aztex forgets the temporary pairing;
it does not log the shared official CLI/IDE account out. Stop the helper to revoke
its per-run token completely. Official tools may store their own credential cache
in a file or OS credential store; Aztex neither copies it nor promises that every
third-party tool uses the OS keychain.

The bridge listens only on `127.0.0.1:9547`, requires the exact production origin
and a random per-run bearer token. The `/connect` consent uses a short-lived,
single-use nonce and redirects only to the fixed Aztex site. Do not expose the
bridge to the LAN or add arbitrary origins.

## Manual setup / validation

Other systems require Node.js 20+ and their selected official tool. Start with
`node aztex-local-ai.mjs`; use the temporary pairing token in Aztex's advanced
panel. `AZTEX_CODEX_BIN` can point to a known official Codex executable.

For a noninteractive Mac dependency check, run the launcher with `--check`.
This prepares dependencies but does not start a helper, browser or AI request.
It is a diagnostic option, not the normal onboarding path.

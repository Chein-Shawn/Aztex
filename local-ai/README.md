# Aztex local Codex connection

Requires Node.js 20+ and the official Codex CLI, already signed in with ChatGPT.
Start the downloaded helper with `node aztex-local-ai.mjs`, keep its terminal open,
then paste the displayed temporary pairing token into Aztex's local AI panel.
On macOS the helper also detects the Codex bundled with ChatGPT.app.
If Codex is elsewhere, set `AZTEX_CODEX_BIN` to the official executable location.

The helper listens only on `127.0.0.1:9547` and accepts the Aztex website origin
with its random per-run token. Browser local-network permission may be required.
It sends selected report text and the compiler log to the user's local Codex
app-server, which uses its own ChatGPT login. It does not read or export login tokens.
API-key accounts are rejected. Subscription limits still apply.

Only source text is sent by this first version. Images, PDFs and fonts are excluded.
Codex proposes structured edits under read-only execution; command and extra-file
approval requests are declined. The browser shows proposed changes and checks for
concurrent collaborator edits before any shared file changes.
Do not expose this helper to your network or add arbitrary allowed origins.

Claude Code: use its official app/CLI with a locally linked project folder, then
import and review file changes. This helper does not reuse Claude subscription
credentials through a third-party adapter.

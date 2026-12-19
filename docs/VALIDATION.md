# Validation status

Local validation completed; no production deployment or real GitHub OAuth roundtrip is claimed yet.

The owner approved publication of the program and sanitized template, including the covered cover photo. Source is public at `Chein-Shawn/Aztex`; the separate `aztex-report-demo` repository is private. GitHub App creation and its selected private-repository installation were verified. Aztex branding and the About attribution view were verified in the browser; all 44 relevant frontend tests passed after the change. App credentials were checked against tracked source and the source archive with no matches.

Cloudflare deployment update: `aztex-api` is deployed at `lab-api.vocaldive.com`, with only the `SIGNALS` binding. App settings were uploaded as Worker secrets. Live health returned configured peer mode; unauthenticated `/me` returned 401 and a foreign-origin token request returned 403. GitHub App installation was verified to include only the private `Chein-Shawn/aztex-report-demo` repository. The public static editor deployment and real user OAuth/report initialization are still being verified.

Developer setup update: the Cloudflare official agent setup was followed for Codex, with 25 official skill folders installed from commit `632f781b4a1f889050af7dbf70e83375135ba1ad`, the remote `https://mcp.cloudflare.com/mcp` entry added to the user's existing Codex configuration, and MCP OAuth completed. The existing configuration was backed up outside this source repository. New MCP tools require restarting the agent; the existing project continues deploying with its pinned Wrangler version.

| Check | Result | Boundary |
|---|---|---|
| Frontend TypeScript | Passed | Static checking only |
| Relevant frontend regression suites | 6 suites, 44 tests passed | Direct Git protocol, review freshness, backup races, stale AI, auth and existing integrations |
| Worker TypeScript | Passed | Static checking only |
| Worker integration/protocol tests | 23 tests passed | Includes retained central prototype; 10 tests cover peer service/protocol/streaming without AUTH or REPORTS bindings |
| Local AI helper tests | 5 passed | Origin/token checks, path boundaries, API-key rejection, proposal cleanup |
| Three-browser editing | Passed with synthetic Git fixture | Separate ports/origins, independent IndexedDB and BroadcastChannel, real WebRTC edit delivery |
| Writer handoff | Observed | Closed two test pages; remaining page automatically backed up its edit to fixture |
| Pending-backup exit warning | Observed | Returning to report list required a confirmation; canceled safely |
| Actual local Codex | Synthetic repair succeeded | Official CLI with ChatGPT account; no real private report sent |
| Browser LaTeX | Sanitized report compiled, 26-page PDF | BusyTeX XeTeX WASM, Chinese fonts, covered cover retained; not scientific validation |
| Static website build | Approximately 739 MiB | Browser engines/packages dominate; GitHub Pages size/bandwidth still apply |
| GitHub App / live API | Deployed and configured | App installation scope, health, unauthenticated and cross-origin rejection verified; real user OAuth and report initialization still pending |
| Restrictive-network WebRTC / three physical devices | Pending | No default TURN relay |
| Browser Claude Code helper | Not implemented | Official local-folder workflow remains the available route |

The direct Git tests mock API object types and reject a commit SHA used as `base_tree`; snapshots use the actual parent tree SHA and update refs with `force:false`. Synthetic fixtures contain no user credentials and are development-only. Production builds do not enable the synthetic API override.

# Validation status

## 2026-12-24：第二輪（`4a1fec5`）

| 範圍 | 結果 |
|---|---|
| 自動測試 | 型別檢查通過；1,801 項前端測試通過、16 項沿用上游略過；29 項 worker 測試通過；正式建置通過 |
| 雙擊 PDF 跳轉 | 29 頁報告抽測 392 處全部落在正確的行（修正前 0 處） |
| 即時預覽 | 引擎：6 份報告各連續改 100 次無失敗，排版結果與完整編譯逐位元組相同。瀏覽器：26 頁報告 0.8–1.0 秒，一頁文章 0.3 秒 |
| 改字後再編譯 | 正式站的文章與物理報告範本通過；本機四份範本、上傳的報告、LuaLaTeX 報告通過 |
| 錯誤清單 | 21 份故意弄壞的報告，每個問題的檔案與行號都有測試 |
| 介面 | 六個主題的文字對比至少 4.5:1（自動測試）；Chrome 檢查首頁、編輯器、關於、開啟與等待畫面，1280 與 390 px |

GitHub 流程（中斷、接手、重試、取消、分享）使用模擬的 GitHub 驗證。以下**尚未驗證**：Safari、Firefox、實體手機、真實 Gemini 金鑰的引用修正、第二個 GitHub 帳戶的編輯連結與 `@` 通知、真實 GitHub 上的中斷與接手。

## 2026-12-20: published HTTP-cache backup correction 39e91e0

The actual GitHub ref response permits 60-second private caching. A new regression combines the production GitHub client with a cache-preserving synthetic transport: it failed with GitHub 422 before the correction and completed initial backup after `cache: no-store` was added. Two additional regressions cover non-fast-forward retry with a temporarily stale ref and preserving unrelated validation failures. The read-only example-repository diagnostic found no report checkpoint and no remaining initialization lock. No default-branch report files were modified by the diagnostic.

Published source 39e91e0f22f2d138567e8f6f157155b6ea88204c: GitHub checks run 50568031828 and Pages run 50568046440 succeeded. Live served assets contain the no-store API request, bounded non-fast-forward retry and owner-only permission setup guidance. Homepage digest remains unchanged. Production build passed; source archive was checked to exclude App credentials. Receipt: validation/deployment-50568046440.json outside the source repository.

17 PeerReport tests passed; the full frontend run passed 1,282 tests (114 suites), with 16 tests / 4 suites skipped. TypeScript passed. This verifies the cache failure mechanism and correction; interactive user browser retry remains a separate check. Permission copy now distinguishes the site owner's one-time App configuration from an end user's initial installation consent/update.

## Earlier published revision 084aaf4

The new upload-before-login landing, template catalog, automatic compilation/fallback, version history, AI guide and five-step opening flow are now published at https://www.vocaldive.com/latex/. Source commit: 084aaf4b9e512b21afcd0976271e83f6eced0ca1. GitHub checks passed in [run 50566910119](https://github.com/Chein-Shawn/Aztex/actions/runs/50566910119); Pages published successfully in [run 50566918545](https://github.com/Chein-Shawn/shenghai/actions/runs/50566918545). The previous automatic-review usage block was cleared for this authorized publication.

Live HTTP checks confirmed the new entry/bundle, exact Traditional Chinese first-backup copy, five-step counter, template entry, version-history resources, PNG installation icons and all four PDF preview URLs. The homepage SHA-256 remained f5dba0245e8bdd56508f38ad08d0876ca1e16d22b6f3e2bddf389f9d9ac3aef0. This verifies served assets and release identity, not interactive browser OAuth or report operations. A receipt is stored outside source in validation/deployment-50566918545.json.

| Check | Result | Scope and limitation |
|---|---|---|
| Full frontend regression | 114 suites, 1,279 tests passed; 4 suites / 16 tests skipped | Includes direct Git mock, binary assets, stale updates, initialization recovery, metadata persistence, local draft staging and upload, auto compiler, history/copy, local AI review. Skipped inherited suites are not validated. |
| Production build / TypeScript | Passed using pinned Node 24.13.1 | Published through the existing Pages workflow; approximately 789 MiB including four PDF previews and corresponding source. Existing bundler warnings about upstream libarchive Node modules remain. |
| Actual WebAssembly compilers | English PDF, pdfLaTeX to XeLaTeX fallback, fixed-engine failure and invalid-source failure behaved as expected | Node harness uses the same shipped WASM, not a browser-rendering or OAuth test. Logs: validation/actual-wasm-catalog.log and actual-wasm-template.log outside the source repository. |
| Actual complete physics template | XeTeX produced 26 pages, 23,293,325 bytes | Downloaded missing class/package data on demand from configured public TeX endpoint. This is compilation verification, not a scientific-content review. |
| Three additional templates | Article 67,375 bytes; math notes 106,554 bytes; Beamer 164,458 bytes | Actual PDFs produced offline with the shipped recommended WASM bundle. Upstream source/license notices retained in template archives. |
| Actual Codex subscription repair | Synthetic broken TeX repaired through official local Codex, then compiled to a 22,180-byte PDF | ChatGPT account, no API-key billing, no real private report sent. The first combined run later failed on the physics template's missing class; a separate on-demand-package run succeeded. Do not describe the entire initial log as passing. |
| Local AI unit verification | Four non-HTTP tests passed again | Proposal isolation, source/path bounds, API-key rejection, cleanup. The earlier five-test run included loopback origin/token HTTP checks; that listener test was not repeated during the current restricted phase. |
| Cloudflare backend | Prior current-backend run: 25 tests passed | No backend code changed in this revision. No report or user database added. |
| Favicon / install assets | PNG Sun Stone icon emitted by config generator | Checked output paths and manifest; this revision has no browser screenshot validation. |
| Live OAuth, initialization and visual layout | Still pending for this revision | No available browser automation; do not infer end-to-end completion from component tests. |

Remaining release prerequisites: the App owner must enable an appropriate repository-creation permission and accept the installation update before in-app creation/copy can work; existing contents-write access alone does not enable it. Setup URL must point to `/latex/` and Redirect on update must be enabled for installation updates to return automatically. The frontend push, Pages dispatch and live asset verification are complete. Interactive OAuth/report verification remains pending. Claude Code has a documented local-folder workflow, not a direct browser helper.

Reproduction: `node scripts/verify-local-workflow.mjs --offline --with-catalog` runs actual local engines. Optional `--with-template` can require package downloads; `--with-ai` makes a real request using the person's Codex subscription and must not run automatically in CI. The full report preview preserves the owner-approved covered-face cover.

## Earlier evidence, retained for provenance


The static editor and peer API are deployed. Live access checks and a real private-repository Git protocol verification passed. Interactive user OAuth and browser-driven first report initialization are still pending.

The owner approved publication of the program and sanitized template, including the covered cover photo. Source is public at `Chein-Shawn/Aztex`; the separate `aztex-report-demo` repository is private. GitHub App creation and its selected private-repository installation were verified. Aztex branding and the About attribution view were verified in the browser; all 44 relevant frontend tests passed after the change. App credentials were checked against tracked source and the source archive with no matches.

Cloudflare deployment update: `aztex-api` is deployed at `lab-api.vocaldive.com`, with only the `SIGNALS` binding. App settings were uploaded as Worker secrets. Live health returned configured peer mode; unauthenticated `/me` returned 401 and a foreign-origin token request returned 403. GitHub App installation was verified to include only the private `Chein-Shawn/aztex-report-demo` repository. The public static editor deployment and real user OAuth/report initialization are still being verified.

The static deployment completed successfully in `Chein-Shawn/shenghai` run `50489990142`. `/latex/` returns HTTP 200 with title Aztex; its installation manifest is named Aztex. The original homepage's HTML digest is unchanged. `/auth/start` returns the expected GitHub redirect with a Secure, HttpOnly state cookie.

Real GitHub protocol verification passed on private branch `aztex-validation/2026-12-19-849da640` in `Chein-Shawn/aztex-report-demo`: source bytes and Yjs recovery both round-tripped, a divergent stale commit was rejected with HTTP 422, and the default report branch stayed unchanged. The verification used a repository-scoped installation token and revoked it afterward. This is an API-level check, not a completed browser-user OAuth test. The explicit utility is `cloud/scripts/verify-github-backup.mjs`; it never runs automatically in CI.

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

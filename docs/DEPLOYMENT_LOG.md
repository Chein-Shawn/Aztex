# Aztex 部署與工作紀錄

> 2026-12-27 從網站儲存庫 [Chein-Shawn/shenghai](https://github.com/Chein-Shawn/shenghai) 的 `docs/worklog.md` 搬來；更早的修改歷史在那裡。

## 發布正式站的步驟

1. 在本儲存庫提交並推送到 `main`。
2. 在 `shenghai` 的 `docs/worklog.md` 當天日期下加一行，提交並推送。`shenghai` 一定要有新的 commit：GitHub Pages 用它的 commit 編號當部署編號，沒有新 commit 時會顯示成功，但內容不會更換。
3. 執行 `gh workflow run vocaldive-pages.yml --repo Chein-Shawn/shenghai --ref main`。
4. 確認 <https://www.vocaldive.com/AzTex/version.json> 的 `sourceCommit`。
5. 詳細紀錄寫在這份文件。

## 2026-12-30 — Five security findings

- View links now pin an allowlisted report snapshot, reject symbolic links and legacy view tokens, and never expose files added afterward. Sharing stops on backup failure, stale PDF or concurrent source edits.
- Preview backups use the separate `refs/aztex/preview-v2` namespace with parented, non-forced Git updates. Existing branches are untouched. This retains more PDF history in users' GitHub storage.
- Source ZIP uses committed Git objects only, excluding symlinks and untracked/working-copy data. Both report ZIP metadata and explorer ZIP extraction enforce entry, path and actual expanded-size limits.
- C4 review: view reads use the fixed snapshot; existing Cloudflare/GitHub/browser resource ownership is unchanged. Localization review: matching English and Aztex Traditional/Simplified Chinese notices. No website or native-app strings changed.
- Verification before release: 1,861 frontend tests passed (16 upstream skips), 29 Worker tests passed, frontend/Worker type checks passed, source-archive privacy test passed. CI now includes the new sharing, ZIP and packaging regressions. Synthetic fixtures only; no private user report accessed. Production build passed. Released editor `b8a573f` through site marker `095e3be`, Pages run `52677361666` (success); Aztex checks run `52677224457` passed. Live `version.json` matches `b8a573fc3bb03c90e67a5bfe2a46eacd543facb4`, and the two served sharing bundles match the local build by SHA-256. Public source ZIP is available (HEAD checked; the full live ZIP was not downloaded). Worker `b561c6bf-b8ed-4d36-931a-60eebf46f641` is allocated 100% of production traffic. Live health, invalid-token rejection, foreign-origin rejection and unauthenticated share creation checks passed. No real multi-account share/co-editing or cross-browser run was performed in this repair.

## 2026-12-27 — Aztex single-machine Docker edition

- Released `a78d76b`. The editor can now be built as one container that serves the editor, TeX engine and packages for use on a person's own computer, without GitHub sign-in, backup or sharing; the hosted build is unchanged apart from the fix below. A commented-out `\begin{document}` or `graphicx` line no longer misleads figure insertion.
- Verified with the unit tests and type check (one sharing test was corrected and rerun), and with a build from a fresh clone on an Apple Silicon Mac that compiled the article and physics templates. A ZIP download cannot be built because the source is listed with git; the README says to clone. Windows, Linux, x86, Safari and Firefox not checked. No container image is published: third-party licence files and the physics template figures need attention first.
- C4 review: added a self-hosted deployment variant to the Aztex architecture notes; hosted containers and data flow are unchanged. Localization review: one new label, shown only in the single-machine edition, in English and Traditional and Simplified Chinese; other languages not translated.

## 2026-12-25 — Aztex README and source link

- Released `ca6e062`. The About page now links to the source on GitHub in place of the source ZIP download, and the repository README describes how Aztex relates to TeXlyre, its architecture and how to deploy a copy.
- Verified with the type check and the related tests; a static-only copy of the build compiled the article template twice in a browser, and the development server starts. The back-end steps in the README have not been followed on a fresh domain.
- Released `dd7cf0d`. The text cursor was black in every theme and vanished on the dark ones; each theme now has its own cursor colour with a tested contrast, and collaborators' cursors have an edge that keeps dark or pale ones visible. Checked in a browser in all six themes; no new text.
- Released `f33953c`. Diagrams drawn with draw.io are inserted as vector PDF instead of PNG, converted in the browser, with a high-resolution image and a notice for the few things that cannot stay vectors. Checked by drawing, saving and compiling in a browser; Safari and Firefox not checked. C4 review: no new container or external call. Localization review: two Aztex strings in English and Traditional Chinese, Simplified Chinese generated.
- C4 review: no change to containers or data flow. Localization review: one Aztex label changed, in English and Traditional Chinese, with generated Simplified Chinese; no website or native app strings changed.

## 2026-12-24 — Aztex fixes for opening, deleting and PDF jumps

- Released `b36bfe4`. A report whose setup was interrupted resumes at once instead of asking for a ten-minute wait, opening can be cancelled, and retrying can no longer place a sample report in someone's repository. Signing in shows a checking state instead of the template page.
- Double-clicking the PDF now lands on the clicked words: the page margin recorded by XeLaTeX was ignored before. In a 29-page report, 392 of 392 sampled places were correct, against none before.
- Deleting a file takes one step and can be undone, and archives exported by Aztex can be uploaded again.
- Verified with the production bundle in a browser against a stand-in GitHub, plus the full test suite. Interrupted setup with a real GitHub account is still unverified.
- C4 review: no new container. Unchanged GitHub files are now kept in the browser's own storage and cleared at sign-out. Localization review: new Aztex text ships in English and Traditional Chinese; no website or native app strings changed.
- Released `4eb93af`. Every error and warning in the Aztex problem list opens the file and line it is about, and one button repairs all of them: certain mistakes are corrected in the browser, the rest go to the reader's own AI, and the result is compiled on a copy before it is shown. Each change carries its reason and can be left out on its own; missing pictures get an upload button.
- Verified with 21 deliberately broken reports compiled by the real engine and with the production bundle in a browser, using canned AI answers. The complete path with a real Gemini key is still unverified.
- C4 review for the repair: no new container or data flow; the report text, problem list and file names go straight from the browser to the AI service the reader connected, as before. Localization review: new Aztex text ships in English and Traditional Chinese; no website or native app strings changed.
- Released `498ed12`. Aztex now has one home page (recent reports as real PDF pictures, a searchable list, then upload and templates), six themes whose text contrast is tested, one tidy bar above the editor, and `@` mentions in the report chat. Phones get a phone layout instead of a shrunken desktop page.
- Verified with the full test suite and the production bundle in a browser against a stand-in GitHub: six themes, three widths, signed in and out. Mentions between two real accounts and a physical phone are still unverified.
- C4 review for the home page: no new container. Pictures of recent reports are kept in the browser's own storage, read from the reader's own preview branch when missing, and cleared at sign-out. Localization review: Aztex's Traditional Chinese is complete and Simplified Chinese no longer shows Traditional text (generated, not proofread by a native reader); no website or native app strings changed.
- Released `29c89d4`. A report could not be opened in another browser after a text file had been created in the editor: its short id was saved in the backup but refused on opening. Both kinds of id are accepted now. A real backup that failed this way was checked read-only and is complete.
- C4 review for this fix: no change to containers or data flow. Localization review: no new text.
- Released `639548a`. Edits now appear in the PDF while they are typed: 0.8 to 1.0 seconds after the last key in the 26-page physics template and 0.3 seconds in the one-page article, and a full compile of the physics template takes 1.3 to 1.6 seconds. Downloads are always fully compiled. The default TeX data shrank from 163 to 30 MB.
- Those times come from the production bundle in one desktop browser on one Mac. Safari, Firefox, phones and the first visit to the live site are not measured yet. 1,781 front-end and 29 service tests pass.
- Released `4732ea1` right after: the previous release could fail on the second full compile, because kept package files were read as part of the report and selected LuaLaTeX. All four templates, an uploaded report and a LuaLaTeX report now compile again after an edit.
- C4 review for the live preview: added to the architecture entry; the static engine host serves two more public files, and no report data leaves the browser. Localization review: new Aztex text ships in English and Traditional Chinese, with generated Simplified Chinese.
- Released `4a1fec5`. Signing in, opening a report and the first compile now share one waiting design with real progress, and five short silent clips filmed in Aztex with a made-up report show what it does (Chinese and English, about 1 MB each, still pictures when the device asks for less motion or data). The About page is new: measured numbers, the clips, a readable comparison on phones, and when another tool suits better. The problem list reads only the last TeX run, so references solved in a later run are no longer reported.
- Verified with 1,801 front-end tests and the production bundle in one desktop browser at two widths and in five colour schemes. Safari, Firefox and physical phones are not checked.
- Released `8fb5706` right after: the About dialog was too narrow for signed-out visitors, whose page does not load the editor's dialog styles. Checked signed in and signed out at two widths. A first visit to the live site shows the article PDF after 11.6 seconds and the physics report after 20.2 seconds (medians of three fresh browsers on one Mac); the 10-second goal is not met.
- C4 review for the waiting screens: no change to containers or data flow; the clips are static files on this site. Localization review: new Aztex text ships in English and Traditional Chinese, with generated Simplified Chinese; no website or native app strings changed.

## 2026-12-23 — Aztex documentation checkpoint

- Aligned the Aztex architecture entry with the already verified `b540262` editor and `6df0441` site release: `/AzTex/` is the current path, `/latex/` redirects, anonymous editing precedes GitHub sign-in, and Chrome/OpenRouter AI routes have real synthetic repair-to-PDF evidence.
- Kept unverified work explicit: three-account GitHub collaboration, other devices and free Gemini/Groq direct inference remain open. This is documentation only; no new product behavior, C4 data flow or localized user-facing copy changed, and no new live test is claimed.
- Released the faster first compile (`285d8e6`): the TeX engine now comes in checked pieces from a static Cloudflare host, with GitHub Pages as fallback. On the live site with a clean Chrome profile, the article template showed its first PDF after 27.0 and 24.5 seconds.
- Combined project chat and team voice into one closable Chat window, added image previews when hovering an included figure, and kept the bibliography cleanup options closed until requested.
- C4 review: added the engine mirror to the architecture entry; chat and voice keep their existing peer-to-peer data flow. Localization review: new Aztex copy ships in English and Traditional Chinese, with English fallback elsewhere; no website or native app strings changed. A two-person voice call has not been retested.
- Fixed long bibliography files being cut off without a scrollbar. Layout only; no data flow or user-facing copy changed.
- Rebuilt the Aztex AI panel as one path (fix, compare, apply) with a guide to a free Gemini key in a floating window. Removed the browser extension, the Mac helper and the Shortcuts route. Checked in Chrome from a failed compile to a PDF with canned Gemini replies; Google itself answered only a made-up key. A real key has not been retested on this version.
- Added previews when hovering pictures and PDFs in the file list, a context menu in bibliography files, one tab per file, and working dialogs on the Aztex home page.
- C4 review: the browser-to-Gemini call and key storage are added to the architecture entries. Localization review: new Aztex copy ships in English and Traditional Chinese; no website or native app strings changed.
- Released faster compiling for large reports (`9e4640e`). On the live site with a clean Chrome profile, the physics report showed its first PDF after 34.2 seconds (it had not finished within 90 before) and again 5.3 seconds after an edit; the article template took 23.4 and 0.6 seconds. An unchanged report returns its saved PDF. Each figure is one run, not a median. A text mistake no longer triggers a second engine.
- Opening a report now shows its last PDF at once. Clicking in the PDF opens the right file and line, clicking the source moves the PDF, and both ends are framed briefly.
- C4 review: LaTeX packages and the physics template are now also served from the existing static Cloudflare engine host; saved PDFs stay in the browser. Localization review: one new Aztex label ships in English and Traditional Chinese; no website or native app strings changed.
- Released one-day share links (`b9de23f`): an edit link leads through an invitation page and GitHub sign-in into the report, and a view link shows PDF and source without an account. The whole path passed in Chrome against a stand-in GitHub, and the service passed its own tests; joining with a second real GitHub account has not been tested yet.
- C4 review: view links add one data flow, in which the connection service passes files from the owner's repository to a reader without keeping them. The newest PDF now also lives on the `aztex-preview` branch of the owner's repository. Localization review: new Aztex text ships in English and Traditional Chinese; no website or native app strings changed.
- Released the new Aztex home page (`32334e3`): four real compiled templates drawn with three.js, one click to start, a top bar in place of the side rail, and one green and button style across the report list, dialogs and editor. Collaborators now see each other's name, file and line. One Gemini repair waits at most 90 seconds; before, looking up the models had no limit. All editor and connection service tests passed, and starting a report by button and by double-click was checked in Chrome.
- C4 review: no new container or data flow. three.js is a separately loaded part of the home page, and the writing position is shared directly between open browsers through the existing collaboration channel. Localization review: new Aztex text ships in English and Traditional Chinese; no website or native app strings changed.
- Fixed citations printed as [?] (`43c4797`). The compiler stopped at the first LaTeX mistake, so the rest of the report and its bibliography were never read, while the page still reported success. It now finishes the document and states how many errors remain. A user's 30-page report became 31 pages with all five references. Jumping between source and PDF now takes a double-click, and selecting text near the edge no longer scrolls at once. All editor and connection service tests passed, and the three changes were checked in Chrome.
- C4 review: no change to containers or data flows. Localization review: new Aztex text ships in English and Traditional Chinese; no website or native app strings changed.

## 2026-12-21 — Aztex workspace and public feature comparison

- Aligned the homepage AI guide and editor service cards; the homepage can connect first and reuse the same tab authorization when opening a report.
- Replaced installer-first AI onboarding with available browser AI or official OpenRouter OAuth; free router only, user-owned inference resources and tab-scoped credentials. Local native tools are optional.
- Actual Gemini Nano repair → reviewed single-line edit → successful WASM PDF passed in anonymous Chrome. User-approved free cloud OAuth, real synthetic repair through PDF, reload reuse and cancellation passed. No-card alternatives were checked against current official docs; note headings use neutral language. C4/localization reviews updated; full frontend checks recorded in separate source docs.

- Release source: `Chein-Shawn/Aztex` latest no-helper guide revision (follows verified AI release `510f0aa`); this site revision provides a fresh Pages deployment identity.

- Rebuilt the separate editor's source/PDF/AI layout with bounded menus and mobile panel switching; fixed footer styles leaking into AI review actions and generated plugins dropping error-repair controls.
- Rewrote About around six concrete benefits and thirteen comparison topics; the home account area shows connection status rather than a name. Removed routine file-sync toggle notifications.
- C4 and localization review: browser-only components, en/zh-Hant updates, unchanged native app and original homepage. No new operator storage, AI inference or media relay.
- Frontend: 131 suites / 1,371 tests passed, with 4 suites / 16 upstream skips. Actual browser flow: synthetic table error, review, apply, successful PDF at 390px; 1280px/1600px and small-window checks. Personal AI account/device validation remains separate.

## 2026-12-20 — Aztex onboarding, verification and deployment efficiency

- Verified the deployed static editor and configured peer API. Real GitHub source
  and Yjs recovery writes passed in the private example repository, including
  rejection of a divergent stale commit without changing the report main branch.
- Updated deployment and ownership records; interactive user OAuth and browser
  initialization remain pending.
- Added in-app private repository selection/creation, authorization-return drafts,
  a coherent report list and login permission explanations in the separate editor.
- Published the no-install Codex route (editor `HEAD`): the ChatGPT app already
  carries the Codex CLI and a Node runtime, so the helper starts from a shortcut
  with nothing downloaded and no Terminal.
- Published the AI drawer's two-part replies and the richer request context
  (editor `0390735`). A commit here is what makes the deploy take, for the
  reason recorded immediately below.
- Pages reported a successful deployment that never replaced the live content.
  Every `workflow_dispatch` run builds the same `shenghai` commit, and
  `actions/deploy-pages` uses that commit SHA as the deployment id, so a second
  run on an unchanged `shenghai` tree is accepted and reported successful in
  about five seconds without publishing the new artifact. Only the editor repo
  had changed. A deploy that must pick up new editor code therefore needs a new
  commit here too; this entry is that commit.
- Published Aztex at `/AzTex/` instead of `/latex/`. The old path now serves a stub
  that unregisters its service worker, clears the stale caches and forwards the
  query and fragment, so existing links and sign-in redirects keep working. No
  lowercase `/aztex/` alias: it collides with `/AzTex/` on case-insensitive
  filesystems and silently overwrote the app shell in a local dry run.
  Creation needs an App permission update; installation return needs Redirect on
  update. Refreshed C4/localization notes without changing native app strings.
- Fixed report initialization failure cleanup, stage/byte/file progress, partial
  template recovery and same-tab duplicate opening. Isolated the dashboard header
  from inherited layout rules and added the requested Aztex Sun Stone icon.
- Excluded Markdown-only updates from Pages builds to reduce unnecessary rebuilds
  of the browser compiler. The existing homepage HTML remains unchanged.

- Added local upload-before-login drafts, four template previews, automatic compiler
  selection/fallback and auto-compile, Git version restore/private-copy UI, and
  clearer local AI setup/repair. Opening now uses five named steps and explicitly
  explains the first GitHub backup, with safe retries and preserved local edits.
- Full frontend regression passed: 114 suites / 1,279 tests, 16 skipped. Actual
  shipped WASM compiled the full sanitized physics report to 26 pages and three
  extra templates; a synthetic official Codex subscription repair compiled too.
- Refreshed C4, resource ownership, localization and verification notes. New changes
  remain local: automatic approval review hit its usage limit on an external
  download command, so push/deployment have not been rerouted around the block.

- Published editor 084aaf4 after the review-service usage block cleared. GitHub
  checks 50566910119 and Pages run 50566918545 succeeded. Live HTTP checks verified
  new workflow copy/assets, PNG icons and four previews; homepage digest stayed
  unchanged. App creation permission and interactive browser checks remain pending.

- Reproduced first-backup 422 through the real frontend GitHub client with a
  cache-preserving transport. Disabled API HTTP caching and added bounded retry
  for explicit non-fast-forward rejection; other validation errors remain visible.
  Updated permission guidance to distinguish site-owner configuration from user
  consent. Full regression: 1,282 passed / 16 skipped; no demo report files changed
  by read-only diagnostics. Refreshed C4 and English/Traditional Chinese review.

- Published cache fix 39e91e0: source CI 50568031828 and Pages 50568046440
  succeeded. Verified live no-store requests/retry code and owner-only setup copy;
  homepage remained unchanged. User browser retry and App creation consent remain
  separate checks.

- Reviewed the separate AGPL editor's anonymous draft, source-first template, partial visual editor, mobile layout, reviewed AI, diagram and direct voice data flows.
- Updated C4/resource ownership and localization scope; no native app or original website copy changes.
- Source-side tests and deployment outcomes are tracked separately; a local build is not considered live publication. New GitHub repository creation still requires owner-approved App capability.

## 2026-12-19 — Experimental LaTeX collaboration workspace

- Prepared a Pages workflow that fetches the separate `Chein-Shawn/Aztex` AGPL
  editor source, preserves the existing website, and adds `/latex/`.
- Added clear onboarding/report actions, Chinese guide, browser compilation labels,
  report starter, automatic collaborative source linking, and a project-ID handoff fix.
- Prepared the user-supplied superconductivity report as a template, retained the
  already face-covered portrait on request, removed group/date identifiers and image
  metadata, and bundled licensed Noto CJK fonts. Repaired an unmatched list terminator.
- Documented C4/data flow, localization scope, AGPL source distribution, Git-backup
  boundaries and optional local-AI integration. Native app locales/behavior are unchanged.
- Changed the default architecture to browser-to-browser editing and direct browser
  GitHub backup; Cloudflare handles OAuth, signaling, membership checks and push
  notifications, without storing report documents or a user database.
- Local three-origin browser tests verified edit delivery, backup handoff and an
  unsaved-exit warning using synthetic Git data. OAuth and live deployment remain
  pending; detailed evidence is in the separate source architecture document.
- Unified the separate web tool's interface, installed name, icon and collaborator
  labels under Aztex; retained upstream attribution and license in About Aztex.

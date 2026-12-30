# Aztex web tool

> 2026-12-27 從網站儲存庫 [Chein-Shawn/shenghai](https://github.com/Chein-Shawn/shenghai) 的 `docs/latex-lab-architecture.md` 搬來；更早的修改歷史在那裡。

The web interface, installed app name and icons use Aztex. TeXlyre attribution, AGPL license and source links appear in About Aztex. Existing report storage identifiers remain compatible. No native app strings or screens are changed by this separate branding update.

The existing VocalDive homepage and native app remain unchanged. A Pages workflow fetches the separate AGPL source repository [Chein-Shawn/Aztex](https://github.com/Chein-Shawn/Aztex), builds it with pinned dependencies and adds `/AzTex/` to the existing `docs/` website. `/latex/` redirects to the current path. Corresponding modified source is included at `/AzTex/source.zip`.

**Current documentation checkpoint (2026-12-23):** the last verified live release is editor `b540262`, site `6df0441` from 2026-12-21. The 2026-12-23 work aligns documentation only; no new deployment or browser test is claimed. Anonymous editing comes before GitHub sign-in; GitHub is connected for private backup and collaboration. Actual Chrome on-device and user-approved OpenRouter free-model repairs passed reviewed apply through successful browser PDF compilation on synthetic LaTeX. Gemini/Groq free options were researched and origin-preflighted, but have no shipped direct connection or real inference validation. See the dated sections below for historical checkpoints and [AI validation details](https://github.com/Chein-Shawn/Aztex/blob/main/docs/AI_CONNECTIONS_2026-12-21.md).

## 2026-12-30 security boundary update

View links now reference a dedicated immutable Git snapshot with an allowlist from the checked report manifest. Cloudflare checks the signed commit against its revocable share ref, reads only regular blobs from that snapshot, and streams them to readers. A later branch update cannot broaden an existing link. Legacy view tokens are rejected; owners must create new links. Edit invitations continue to use GitHub membership.

Before sharing, the browser saves source and compares its latest PDF fingerprint against live source, attachments and the compilation date. A stale PDF or concurrent edit stops preparation. Matching PDFs use `refs/aztex/preview-v2`, with parented commits and non-forced updates; existing `heads/aztex-preview` is untouched. PDF history and share snapshots consume the report owner's GitHub storage, not an Aztex database. Existing legacy previews are not restored until a new compilation saves a checked PDF.

ZIP metadata and files share a bounded decompression budget in the browser. Public source packaging reads committed Git objects rather than local working-copy files. C4 review: existing containers remain, but the view-share read boundary is now the pinned snapshot. Localization review: English and Aztex Traditional/Simplified Chinese share notices and ZIP errors updated; no native app or website locale changes.

## C4 review

- People: report initiator and collaborators, each using GitHub sign-in and private-repository write permission.
- Static website: the owner's GitHub Pages serves editor code, template, fonts and browser compiler assets; Actions performs deployment builds.
- Engine mirror: the static Cloudflare Worker `aztex-engine` serves the same public TeX engine files in hashed, compressed pieces. It has no code and receives no report or account data. The browser checks every piece and falls back to GitHub Pages.
- Browser: IndexedDB local copies, Yjs/WebRTC peer editing, source comparisons, Git backup creation, WASM LaTeX compilation and PDF preview.
- Owner's Cloudflare: thin OAuth broker, authenticated connection signaling, metadata-only membership checks and signed GitHub push notifications. The deployment uses only `SignalHub`; no central report/user database.
- User's GitHub: private report source, attachments, history and Yjs recovery checkpoints. Browsers transfer these directly to GitHub using a user access token kept only in memory.
- Personal AI: the browser can use an available Chrome on-device model or connect directly to the user's OpenRouter free-model account with OAuth; no operator inference proxy or credential database is added. An optional local helper can call the user's installed Codex or other local tools.

All browsers can save local copies and manually back up. One online browser is elected to auto-commit, with handoff after departure. Every commit checks remote versions and updates the branch without force. External differences pause backups for review. All browsers closed means no background Git worker continues. No paid TURN relay is enabled, so restrictive networks can prevent live peer editing.

The app still uses owner resources for static downloads, builds, OAuth, signaling and permission verification. It does not compile user reports or proxy their assets through Cloudflare. Full ownership/privacy/limits and local versus live validation evidence: [Aztex architecture](https://github.com/Chein-Shawn/Aztex/blob/main/docs/VOCALDIVE_ARCHITECTURE.md).

## Localization review

The separate web tool adds Traditional Chinese and English onboarding/status/review copy while retaining upstream advanced translations. This change adds no native app screens or strings; its fourteen shipped locales and localization-free core are unchanged. The existing bilingual website is copied without editing its text.

## Deployment status

The static editor is published at `/AzTex/` and the configured peer API is deployed at `lab-api.vocaldive.com`. The GitHub App is installed on the owner's private example report. Live health, origin restrictions and actual GitHub source/recovery writes with stale-commit rejection passed. The 2026-12-20 paragraph below records the earlier onboarding state; a three-account, real-world OAuth/invitation/co-editing/backup flow still needs end-to-end validation. AI OAuth has separately passed a user-approved real test, which does not validate GitHub collaboration OAuth.

The Pages workflow rebuilds website assets and deployment changes, excluding Markdown-only documentation commits to avoid unnecessary compiler builds. Source changes in the separate Aztex repository require an intentional deployment workflow run.

## Aztex onboarding update (2026-12-20)

A small information button beside GitHub sign-in and repository authorization opens concise function mappings, the user/app permission intersection and an A/B private repository example. Aztex sign-in explains the three standard GitHub authorization statements and shares navigation with the report list. The list offers search, recent reports, sorting, and in-app connect/create actions. Browsers list installed private writable repositories and call GitHub directly to create a private repository; this adds no Cloudflare report endpoint or user database. The deployed App currently needs the narrow Repository creation write permission enabled before creation can be used. The UI indicates this capability rather than silently requesting broader administration access.

Same-tab GitHub authorization preserves a short-lived report draft in sessionStorage. The fixed OAuth callback returns with a completion marker; the browser reloads authorized repositories before opening a previously chosen project. App installation updates additionally require the owner to enable Redirect on update in official GitHub settings. No URL parameter grants repository access.

Editor backup state remains visible; sharing/history controls move to one menu. AI, compile and settings remain accessible. Traditional Chinese and English web copy were updated; native app locales remain unchanged. New component/service tests, TypeScript and production build pass. This revision has no new visual browser QA or completed real-user OAuth claim.

Initialization now reports actual transfer bytes and file stages, releases only its own failed reservation, and preserves recoverable local template data. The dashboard header is constrained to its main column; the separate app icon uses an Aztex Sun Stone illustration. These add no central report storage. Traditional Chinese and English copy are updated; native app locales remain unchanged.


## Published revision 084aaf4 (2026-12-20)

The new Aztex entry starts with a local upload or one of four templates, before GitHub sign-in. IndexedDB retains source/binary draft files on the user's device; sessionStorage retains only the draft pointer and workflow intent. The browser resumes the same report/name/repository after authorization. Creating a repository or version copy still needs the GitHub App creation permission; installation updates also need Redirect on update. These settings remain owner prerequisites, not a new central database.

Opening reports now shows five steps and actual current-step transfers. First setup says “首次開啟報告，正在備份至 GitHub”; normal opening reads/restores and verifies versions. Elapsed seconds are removed. Git backup retries internal-only races safely, protects real report changes, and never forces branch updates.

Browser components now include StartReport/ReportDraft, AutomaticLaTeXCompiler/AutoCompileScheduler, ReportHistoryPanel/versionService and AIGuide. Automatic compilation uses live text, respects explicitly selected engines and root TeX directives, and retries compatible engines only when appropriate. Version history reads author/time from GitHub; restoration appends a commit, while copying creates a separate private repository without replaying the original CRDT history. Direct AI pairing supports the user's local official Codex; Claude Code uses local files/import review.

C4 review: these are browser-side components. Static public templates/previews increase Pages download/storage resources; compilation, draft storage, text merging and Git snapshot creation use user devices, report history uses their GitHub, and model inference uses their AI subscription. No CF report storage, server compilation, user table, Vercel service or server-side scheduled backup was added.

Localization review: new Aztex flows and error/progress text are updated in English and Traditional Chinese. Native VocalDive UI and its fourteen locales are unchanged. Full local frontend tests passed (114 suites, 1,279 tests; 16 skipped); actual shipped WASM compiled the sanitized full report into 26 pages and all three extra templates. A synthetic repair with the actual Codex subscription compiled successfully. These do not substitute for live user OAuth, current browser UI or three physical devices.

Frontend 084aaf4 is published through Pages run 50566918545; source checks passed in run 50566910119. Live HTTP checks confirmed the new HTML/bundle, first-backup wording, step counter, template/history resources, icons and all four preview URLs. Homepage HTML is unchanged. The earlier approval-review usage block was cleared for this authorized publication; no alternate bypass was used. Interactive browser OAuth/report verification remains pending. Detailed evidence is in the editor's docs/VALIDATION.md.


## HTTP cache correction for the first backup (2026-12-20)

A read-only example-repository diagnostic confirmed that GitHub ref GET responses permit 60-second private caching. The browser's original API client could reuse the head read before its Contents PUT reserved setup, then produce a sibling commit rejected with 422. A regression using the real frontend client plus synthetic HTTP caching reproduced this before the fix and passed afterward. GitHub API fetches now use no-store; immutable blob memory caching remains. Explicit non-fast-forward rejections enter the existing bounded differences/retry flow even if the next ref read lags; unrelated validation errors still surface. No force update or default-branch diagnostic write was added.

C4 review: only browser-side GitHubClient/PeerReport consistency changed. Existing call timing remains; actual GitHub API requests can increase because the browser no longer suppresses them through HTTP caching. No extra CF storage, service or polling was added. Localization review: English/Traditional Chinese permission help maps Repository creation to new private reports/copies and distinguishes developer App configuration from end-user installation consent. The site owner gets direct App-setting and installation-update links. Native app strings are unchanged.

Local checks: 17 PeerReport regressions and 1,282 full frontend tests passed (16 skipped); TypeScript passed. Browser OAuth/retry remains interactive validation, separate from the cache reproduction.


HTTP-cache correction 39e91e0 is published: source CI run 50568031828 and Pages run 50568046440 succeeded. Live assets were checked for no-store API fetches, explicit non-fast-forward retry and the owner-only App-setting guidance. Homepage digest stayed unchanged. Interactive browser retry is still required to confirm the user's session; App creation permission remained disabled at the last public App check.

## Anonymous workspace, visual editing and personal AI (2026-12-20)

The separate Aztex source now supports persistent anonymous drafts, source-first templates, partial visual rendering, mobile workspace tabs, reviewed multi-provider AI, embedded diagrams and ephemeral direct voice. GitHub is connected only for backup/collaboration. The operator still serves assets and handles OAuth/signaling/permissions; devices perform editing, compilation and peer media, and private GitHub stores reports and recovery states. No operator AI quota or TURN relay is added. See the source repository's `docs/IMPLEMENTATION_2026-12-20.md` and `docs/PROGRESS.md` for limits and actual validation.

C4 review: the browser adds local draft/snapshot, visual projection, local AI connector, draw.io and RTC components. Unknown LaTeX remains source; native CLI credentials stay with official tools. Media is not persisted. Locale review: new Aztex copy uses English/Traditional Chinese with English fallback for upstream optional locales; no original website/native strings or native core are modified. The current App still needs the owner-approved repository-creation capability before in-app creation works for new accounts. Local QA is not a claim of deployment or cross-network voice reliability.

## Workspace interface review (2026-12-21)

C4 review: the separate Aztex browser now owns a header/status/workspace/footer shell. The workspace contains the existing file/editor/output controller and a dedicated AI dock. Width breakpoints select simultaneous panes or a full panel; no report data path, API permission or operator compute service changes. WorkspaceMenu uses viewport-bound popovers and retains nested dialog state. Compiler errors and PDF presentation remain in the browser; canonical plugin source is extras/, not generated src/plugins/.

Localization review: the web editor's new English and Traditional Chinese copy includes the About feature matrix, connection/review tabs and small-screen button labels. Upstream optional locales use English fallback. Original VocalDive pages, native fourteen-language resources and localization-free core are unchanged. The About page emphasizes verified advantages and links official comparator features; it does not assert an unmeasured speed lead.

Tests: 131 frontend suites / 1,371 tests passed, with inherited 4 suites / 16 tests skipped. Actual 390px browser flow repaired a synthetic missing-package table through review and produced a PDF. This is a rule-fix integration check, not proof of every personal AI service or physical mobile device. No extra server storage, inference quota or media relay is introduced.


## No-helper AI connection review (2026-12-21)

C4: Aztex browser chooses the on-device Chrome Prompt API when available, or direct browser OAuth PKCE plus `openrouter/free`. A same-origin callback relays only a one-use code/state back to the still-open report. Keys are held in the user tab sessionStorage for eight hours; no operator AI proxy, quota, credential database or Git credential backup. Local native-tool helpers remain optional. Free cloud source/log transmission is disclosed before requests, and no paid fallback is configured.

C4 update 2026-12-23: the Aztex browser now calls the Gemini API directly with the reader's own key as first choice; Chrome's on-device model and OpenRouter remain as alternatives. The key stays in that browser, in localStorage when the reader keeps "Remember on this device" ticked and in sessionStorage otherwise, and never enters a report, Git or an operator service. Long reports are reduced to the parts around the error before sending. The browser extension, the Mac helper and the Shortcuts route are removed.

C4 update 2026-12-23 (editor `9e4640e`): the static Cloudflare engine host also serves whole LaTeX packages and the physics template, each addressed by its content hash; the template's hash is also checked in the browser. Only packages it does not hold are requested from the public TeX service, and names of the reader's own pictures and fonts are answered locally. The last PDF and its click positions are kept in browser storage beside the report and shown before any compile.

C4 update 2026-12-23 (editor `b9de23f`): share links. The connection service creates an encrypted link that lasts one day and works only while a small Git ref (`refs/aztex/share/...`) exists in the owner's repository, so nothing is stored by the operator and deleting the ref turns the link off. For an edit link it adds the signed-in person as a collaborator through the GitHub App. For a view link it passes report files and the last PDF to a reader who has no account, using a read-only token limited to that repository; this is the only case in which report content travels through the operator's service, and it is not kept. The newest PDF and its click positions are stored on the `aztex-preview` branch, which holds a single commit.

C4 update 2026-12-24 (editor `b36bfe4`): the browser keeps unchanged GitHub file objects in its own IndexedDB store (`aztex-git-objects`, at most 250 MB), so reopening a report does not download them again. Signing out clears the store. No service or destination changed.

C4 update 2026-12-24 (editor `639548a`, live preview): the TeX worker in the browser keeps its state after the preamble and typesets only the text on each edit; the preview never leaves the browser. The static Cloudflare engine host additionally serves the live preview engine and a 30 MB core data set, which replaces the 163 MB default. Both are public files addressed by content hash, and the site build fetches them from there and checks the hashes. No new service, and no report data is sent anywhere.

Actual Chrome test repaired a synthetic mathematical command through review/apply and successful browser PDF compilation. User-approved OpenRouter authorization now returns automatically to the report; real free-model repair, reviewed apply, successful WASM PDF and reload without re-login passed. No payment method was added during this test; existing account billing status was not inspected. New English/Traditional Chinese UI is reviewed; optional editor locales retain English fallback. Original VocalDive app languages and homepage are unchanged. See the separate editor's `docs/AI_CONNECTIONS_2026-12-21.md` for research and evidence.

The homepage AI guide now uses the same tab-scoped OAuth service as the editor, supports connecting before a report is opened, and hides optional native-helper setup. Closing/canceling abandons authorization without sending report text. Matching English/Traditional Chinese copy is shipped.

## Single-machine Docker edition (2026-12-27)

A self-hosted variant for one person's computer. One Caddy container serves the same static editor together with the TeX engine, core data and package bundles, so typesetting stays in the browser and reports stay in browser storage. It is built with `VITE_LAB_API_URL=none` and `VITE_AZTEX_SELF_HOSTED=1`, so it has no sign-in, peer API, GitHub backup or sharing. Packages outside the bundles still come from the public TeX Live server. Details are in `docs/DOCKER.md` of the Aztex repository.

## 原本寫在 VocalDive C4 文件裡的 Aztex 紀錄

### 2026-12-20 update - Aztex browser workflow

The separate AGPL Aztex browser app adds a before-login upload/template selector and device-local IndexedDB draft store. OAuth returns to the same workflow; private report files go directly from browsers to the user's GitHub. Browser components perform automatic compiler selection/scheduling, version-history reads, guarded restore/copy, Git backup retries and local AI proposal review. Cloudflare remains the existing auth/signaling/permission service, without report storage or compilation. Four public template archives and PDF previews consume operator Pages bandwidth; private drafts, WASM computation, GitHub repository/API resources and AI subscription use belong to users. See [LaTeX architecture](AZTEX_ARCHITECTURE.md) for current local/live boundaries and required GitHub App settings. New Aztex copy is English/Traditional Chinese; native app locales are unchanged.

### Aztex local-first editing update (2026-12-20)

Aztex no longer requires sign-in before editing. Persistent device drafts and Yjs snapshots are separate from GitHub backup; source-first templates and CodeMirror visual projections open before background WASM PDF work. Personal AI remains behind a localhost origin/token boundary using official tools or the user's chosen API. Embedded draw.io saves report assets; ephemeral WebRTC voice uses existing authenticated signaling, without server recording or TURN. These browser components add no central report database or operator inference service. Resource ownership, actual QA and required GitHub App permission approval are recorded in the separate source docs and [LaTeX architecture](AZTEX_ARCHITECTURE.md). No native product locale/core changes.

## Separate Aztex browser workspace (2026-12-21)

Aztex's editor shell now lays out the file/source/PDF controller and personal-AI review dock within one viewport owner. Viewport-bound secondary menus retain nested dialogs; narrow screens switch panels instead of overlaying controls. All editing, TeX/PDF rendering and rule-based repairs remain client-side. Report storage remains the user's private GitHub; operator Pages/Cloudflare responsibilities do not expand. See [Aztex architecture](AZTEX_ARCHITECTURE.md#workspace-interface-review-2026-12-21) for the component and localization review. Native VocalDive containers and localization-free core are unaffected.


## No-helper AI connection review (2026-12-21)

C4: Aztex browser chooses the on-device Chrome Prompt API when available, or direct browser OAuth PKCE plus `openrouter/free`. A same-origin callback relays only a one-use code/state back to the still-open report. Keys are held in the user tab sessionStorage for eight hours; no operator AI proxy, quota, credential database or Git credential backup. Local native-tool helpers remain optional. Free cloud source/log transmission is disclosed before requests, and no paid fallback is configured.

C4 update 2026-12-23: the Aztex browser now calls the Gemini API directly with the reader's own key as first choice; Chrome's on-device model and OpenRouter remain as alternatives. The key stays in that browser, in localStorage when the reader keeps "Remember on this device" ticked and in sessionStorage otherwise, and never enters a report, Git or an operator service. Long reports are reduced to the parts around the error before sending. The browser extension, the Mac helper and the Shortcuts route are removed.

C4 update 2026-12-23 (editor `9e4640e`): the static Cloudflare engine host also serves whole LaTeX packages and the physics template, each addressed by its content hash; the template's hash is also checked in the browser. Only packages it does not hold are requested from the public TeX service, and names of the reader's own pictures and fonts are answered locally. The last PDF and its click positions are kept in browser storage beside the report and shown before any compile.

C4 update 2026-12-23 (editor `b9de23f`): share links. The connection service creates an encrypted link that lasts one day and works only while a small Git ref (`refs/aztex/share/...`) exists in the owner's repository, so nothing is stored by the operator and deleting the ref turns the link off. For an edit link it adds the signed-in person as a collaborator through the GitHub App. For a view link it passes report files and the last PDF to a reader who has no account, using a read-only token limited to that repository; this is the only case in which report content travels through the operator's service, and it is not kept. The newest PDF and its click positions are stored on the `aztex-preview` branch, which holds a single commit.

Actual Chrome test repaired a synthetic mathematical command through review/apply and successful browser PDF compilation. User-approved OpenRouter authorization now returns automatically to the report; real free-model repair, reviewed apply, successful WASM PDF and reload without re-login passed. No payment method was added during this test; existing account billing status was not inspected. New English/Traditional Chinese UI is reviewed; optional editor locales retain English fallback. Original VocalDive app languages and homepage are unchanged. See the separate editor's `docs/AI_CONNECTIONS_2026-12-21.md` for research and evidence.

The homepage AI guide now uses the same tab-scoped OAuth service as the editor, supports connecting before a report is opened, and hides optional native-helper setup. Closing/canceling abandons authorization without sending report text. Matching English/Traditional Chinese copy is shipped.

# Aztex：同步、資料與資源分配

介面品牌統一為 Aztex：主畫面、安裝名稱、圖示、載入畫面、協作者標示與主題名稱均使用 Aztex。開源來源、AGPL 授權與對應原始碼下載集中於「關於 Aztex」，保留 TeXlyre 著作權聲明。資料儲存格式與連線識別碼保持相容，翻譯資源的品牌調整不會改動使用者的報告正文或名稱。此項 C4 變更新增「關於」介面入口，未增加後端資料儲存。

這份文件對照已部署新版程式。2026-12-20 前端 39e91e0 已由 Pages run 50568046440 成功發布，GitHub checks run 50568031828 通過；包含第四步備份的 HTTP 快取修正。公開網址已核對新版程式、首次備份文案、五步驟計數、四份 PDF 預覽與 PNG 圖示；原首頁 HTML 摘要保持不變。正式 API 已部署至 `lab-api.vocaldive.com`，入口為 `cloud/src/peer/index.ts`。完整真實使用者 OAuth 與新版初始化仍待驗證；本機測試不等同於完整正式流程驗證。

## 目前架構摘要（2026-12-30，與下文不同時以此為準）

| 資料或工作 | 在哪裡 | 會不會經過 Aztex 的伺服器 |
|---|---|---|
| 排版 LaTeX、即時預覽 | 使用者的瀏覽器 | 不會。只從靜態空間下載公開的引擎與 TeX 檔案 |
| 報告內容與備份 | 使用者自己的 GitHub 私人儲存庫 | 不會。瀏覽器直接讀寫 GitHub |
| 上次編譯的 PDF | 同一儲存庫的 `refs/aztex/preview-v2`，以非強制提交保留 PDF 歷史；首頁縮圖另存於瀏覽器 | 不會 |
| 多人即時文字、游標、聊天 | 成員的瀏覽器之間（WebRTC） | 只有連線介紹經過 Cloudflare，內容不經過 |
| 編輯連結 | 對方登入 GitHub 後加入儲存庫 | 只處理邀請，不經過內容 |
| 檢視連結 | 讀者不必登入；固定到建立當下的報告清單與版本 | **會**。Cloudflare 僅轉送該快照的一般檔案與對應 PDF，不保存；舊版唯讀連結需重建 |
| Gemini 修正 | 瀏覽器直接連 Google，用使用者自己的金鑰 | 不會。金鑰只存在該瀏覽器（可選擇只留到關閉分頁） |
| 示範短片、範本 | 網站的靜態檔案 | 只是下載 |

即時預覽的引擎做法見 [LIVE_ENGINE.md](LIVE_ENGINE.md)。

## 同步有兩層

```mermaid
flowchart LR
  pages[你的 GitHub Pages：靜態網站、引擎、模板] --> a[使用者 A 瀏覽器]
  pages --> b[使用者 B／C 瀏覽器]
  a <-->|Yjs / WebRTC：文字、游標、檔案索引| b
  a <-->|直接讀寫檔案與 Git 版本| github[使用者的 GitHub 私人報告儲存庫]
  b <-->|直接讀寫檔案與 Git 版本| github
  a <-->|登入、連線介紹、更新通知| cf[你的 Cloudflare Worker / SignalHub]
  b <-->|登入、連線介紹、更新通知| cf
  github -->|簽章 push webhook| cf
```

**即時共編**：直接看到對方打字。Yjs 合併並行修改，透過瀏覽器間的 WebRTC 傳送，不需要一直讀 GitHub。Cloudflare 介紹連線，並不接收 Yjs 文字更新或附件。唯一例外是檢視連結（2026-12-23 起）：讀者沒有 GitHub 帳戶，所以由 Cloudflare 以唯讀權杖從擁有者的儲存庫取出檔案並轉送，不保存。CRDT 只能合併編輯操作，不能判斷物理內容是否合理。

**Git 備份**：每台瀏覽器都有本機副本，也都能手動備份；在線瀏覽器依共編狀態自動選出一個提交者。它離開後自動換人。分割網路時可能暫時各自選出提交者，因此最後仍由 GitHub 的非強制分支更新防止覆寫。自動提交間隔至少約 60 秒，立即備份不必等。

每次備份先讀 GitHub 分支與檔案樹。沒有外部差異才建立包含原始檔與 Yjs 復原狀態的同一個 commit；更新分支前再次確認父版本，且永遠 `force:false`。中途有人 push 就停止並重試，保留原有歷史。

GitHub 有外部修改時，先暫停備份，再比較「共同已備份版／目前共編版／GitHub 傳入版」。使用者逐檔選擇保留、採用或手動整合。比較期間任一端再次變動，就要求重新比較。另一台 Aztex 瀏覽器產生的有效 Yjs 檢查點，可直接合併復原狀態，保留本機尚未備份的修改。

GitHub push webhook 主動通知在線瀏覽器；備份前的檢查仍會執行，避免漏通知。沒有每秒掃描 GitHub 的背景工作。全部關閉網頁後，沒有伺服器繼續替報告提交。

## 哪些資源由誰負責

| 項目 | 資源擁有者 | 實際工作與保存資料 |
|---|---|---|
| 網站程式、模板、LaTeX 引擎 | 你：GitHub Pages、Actions | 公開靜態檔案、網站建置與下載流量；不是使用者的正式報告 |
| 登入轉接 | 你：Cloudflare Worker | 與 GitHub 交換權杖；工作階段存在使用者瀏覽器的加密 HttpOnly cookie，短效 GitHub user token 僅留在頁面記憶體 |
| App 密鑰 | 你：Cloudflare secrets | App 私鑰、OAuth secret、cookie 加密金鑰、webhook 驗證金鑰；不得出現在前端或 Git |
| 共編連線介紹與通知 | 你：Cloudflare SignalHub | WebSocket、SDP/ICE 連線資訊、目前連線者的 GitHub ID／名稱、儲存庫路由資訊；每約 5 分鐘驗證在線成員權限 |
| 文字合併、比較、Git 快照 | 每位使用者的瀏覽器 | CPU、記憶體、本機 IndexedDB；提交者直接呼叫 GitHub API |
| 報告文字、圖片、字型、版本與復原快照 | 專案發起人的 GitHub | 同一個私人報告儲存庫，由 GitHub 管理合作者。不是每人各自建一份不同的主儲存庫 |
| 檔案傳輸與大部分 Git API 額度 | 使用者瀏覽器與 GitHub 帳號 | 瀏覽器直連 GitHub；user access token 的 API 用量歸該使用者，會與其其他 GitHub 工具共用額度 |
| 連線成員權限驗證 | 該報告的 GitHub App installation；你的 CF 執行 | 後端僅使用限該儲存庫的 metadata-read token 查權限；仍消耗安裝的 API 額度與你的 Worker 用量 |
| LaTeX 編譯、PDF 預覽 | 每位使用者自己的電腦 | WebAssembly 引擎在瀏覽器執行，字型與套件下載後本機運算；你的伺服器不編譯 |
| 選用 AI | 該使用者的電腦與 AI 訂閱 | 本機 helper 呼叫官方 Codex；模型推論在 OpenAI，使用該使用者的方案額度 |

不需要 Vercel，也不需要新增 Aztex 帳密或使用者資料庫。正式模式需要 GitHub 登入，因為必須確認私人儲存庫權限。沒有 D1、R2、KV 報告儲存，也不在 SignalHub 建立報告／使用者資料表。SignalHub 的 alarm 排程仍使用少量 Durable Object 儲存操作，連線附件也不是「完全沒有使用者資訊」。webhook 可能暫時帶有 GitHub 推送者等資料；未開啟應用程式請求日誌。

網站營運者仍控制送出的前端與登入服務，不能宣稱營運者在任何情況都無法取得資料。使用者授權的 GitHub App 也具有指定儲存庫內容讀寫權。這個設計縮小集中儲存與編譯負擔，並非對營運者的端對端零信任保證。

預設沒有付費 TURN 中繼。部分校園／公司網路可能無法建立 WebRTC 直連，這時仍可本機編輯與 Git 備份／比較，不能保證逐字共編。如果日後加入 TURN，必須另計由誰提供頻寬。WebRTC 的 STUN 與對方瀏覽器可能看見連線 IP。

## 發起人與合作者的實際流程

| 步驟 | 發起人／合作者操作 | 前後台分工 |
|---|---|---|
| 1 | 開網站，先上傳 LaTeX／ZIP 或選擇文章、數學筆記、簡報、物理實驗模板 | Pages 傳送介面與公開預覽；選取的檔案與模板 ID 暫存在本人瀏覽器 IndexedDB，分頁 sessionStorage 保存指標，24 小時後不再恢復。登入前不傳私人檔案至後端 |
| 1a | 使用 GitHub 登入並返回原選擇 | CF 驗證 OAuth；登入 cookie 在本人瀏覽器；返回後恢復原始檔案、報告名稱與已建立儲存庫，不重複建立 |
| 2 | 在 Aztex 輸入報告名稱建立私人報告，或從清單連接既有專案 | 瀏覽器直接呼叫 GitHub 建立私人儲存庫；須先啟用 Repository creation write。新增既有儲存庫的 App 存取仍在 GitHub 確認，返回後接續原步驟 |
| 3 | 發起人首次開啟所選報告 | 瀏覽器取得初始化鎖、準備所選檔案或模板並直接備份 GitHub；平常開啟既有報告只還原與檢查版本。新上傳不能覆蓋另一份已初始化報告 |
| 4 | 發起人在 GitHub 邀請兩位同學，分享報告連結 | 同學接受 GitHub 邀請後登入網站；連結本身不授權私人檔案 |
| 5 | 同學開啟同一份報告 | 直接從 GitHub 下載檔案與復原狀態，保存自己的本機副本；發起人不必在線 |
| 6 | 同時編輯 | CF 確認成員、介紹連線；各瀏覽器用 Yjs/WebRTC 同步；新附件由瀏覽器存 Git blob 後分享索引 |
| 7 | 開啟後與修改後自動編譯，也可手動編譯 | 各自在本機 WASM 運算；自動模式依原始碼選擇引擎，必要時切換。明確指定引擎或 TeX program 指令時不擅自改用其他引擎；PDF 預覽與編譯紀錄各自保留 |
| 8 | 自動備份或按立即備份 | 選出的瀏覽器做版本檢查與提交；其他人驗證新檢查點後更新自己的備份狀態 |
| 9 | 離開前確認狀態 | 顯示「已存本機／待備份」「備份中」「已備份時間與 commit」或錯誤；有未備份修改時警告。瀏覽器被強制關閉時不保證能攔截 |

上傳的正式檔案不會送到網站程式的公開 GitHub 儲存庫。發起人擁有私人報告主儲存庫，組員依權限共用；每人另有自己的瀏覽器副本。刪除瀏覽器資料前應先確認 Git 備份成功。

## AI 工具

網站的「本機 AI 工具」提供可下載的 Node helper，只監聽 `127.0.0.1:9547`，使用每次執行的臨時配對碼及指定網站 Origin。使用者自行啟動官方 Codex CLI 的 ChatGPT 登入；helper 拒絕 API-key 帳號，不拿取或匯出帳戶憑證。

使用者按按鈕後，報告原始文字與最近編譯紀錄才送給本機 helper／Codex；圖片、PDF、字型、GitHub token 不在傳送範圍。Codex 回傳建議，先看原版、目前共編版與建議結果，勾選後才套用至 Yjs。若組員在審閱期間修改，拒絕過期結果。這不提供對遠端尚在傳輸中的編輯的全域交易鎖；CRDT 仍可能合併稍後到達的操作。

Claude Code 第一版保留官方工具配合本機資料夾／匯入審閱方式，尚未實作同等瀏覽器 helper；不承諾第三方轉接可共用其月費帳號。連接 AI 不代表模型在本機推論。

## 免費方案與限制

先以 GitHub Pages 靜態網站、Cloudflare Workers Free + SQLite-backed Durable Object 部署；不自動升級付費。免費額度不是無限：超過 CF Free 限制時可能失敗，而非保證繼續運作。GitHub API 也有主要與次級限制，因此不逐字 commit，手動大量提交仍可能受限。

目前本機建置約 789 MiB，主要是瀏覽器 TeX 引擎與套件；網站下載頻寬屬於你的 Pages 額度，不能因為「編譯在使用者端」就忽略。後續可拆分引擎／按需載入以降低首次下載。原始碼、模板及引擎仍需定期維護。

限制來源（部署前再次核對）：[Cloudflare DO 免費用量](https://developers.cloudflare.com/durable-objects/platform/pricing/)、[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[GitHub API 額度](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)、[Pages 限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)。

## 驗證範圍與 C4 review

- 前端：本輪 TypeScript 檢查、42 個相關測試通過，包含 Git race、外部比較、過期 AI、純刪除編輯。
- 後端：本輪含新版 thin service、OAuth 返回／失效 state、通知、來源驗證、儲存庫權限、Git 比較、二進位串流與舊模式迴歸共 25 個測試通過；測試只綁定 SIGNALS，沒有 AUTH／REPORTS。
- 三個不同本機來源的瀏覽器頁面確實互傳 A／B／C 輸入；這些頁面不共用 IndexedDB 或 BroadcastChannel。關閉其中兩頁後，最後一頁自動接手備份；有未備份內容時返回清單會警告。Git 服務為虛構資料 fixture，不能當成正式 GitHub OAuth／線上驗證。
- 使用者的去識別化報告已在瀏覽器 WASM XeTeX 編譯為 26 頁 PDF；遮臉封面保留。這不驗證科學內容，原稿仍有部分缺失引用與重複標籤。
- 本機官方 Codex 的 ChatGPT 帳號已用虛構 TeX 完成一次修復建議；未送出真實私人報告。
- C4：容器分為靜態前端、CF 登入／連線服務、使用者 GitHub、使用者本機 AI helper；資料流如上，不包含中央報告儲存容器。
- 本地化：Aztex 新增流程提供繁中與英文；上游進階介面仍含既有翻譯，尚未全面重寫。原 VocalDive 原生 App 的語系與畫面未修改。

## 登入權限與授權返回（2026-12-20）

| GitHub 顯示的授權項目 | Aztex 流程 | 運算／資料所在 |
|---|---|---|
| Verify your GitHub identity | OAuth 後取得 GitHub ID 與使用者名稱，辨識登入者 | CF 交換權杖並查 `/user`；加密登入 cookie 在本人瀏覽器，沒有中央帳號資料表 |
| Know which resources you can access | 列出 App 與本人均可存取的私人儲存庫，確認共編者寫入權限 | 清單由瀏覽器直接查 GitHub；CF 也在加入連線及定期檢查時查權限 |
| Act on your behalf | 讀取原始碼／附件、提交 Git 備份；新建報告需額外建立權限 | 瀏覽器使用短效 user token 直連 GitHub；GitHub 保存檔案與版本 |

以上是 GitHub App 登入的標準說明，不表示取得整個帳戶的所有操作權。實際權限受使用者權限、App 權限與安裝儲存庫範圍限制；Contents write 仍能修改已授權儲存庫的檔案，不只是新增備份。營運者控制登入服務與 App 憑證，資料未集中保存不等於營運者無法存取指定儲存庫。

前端的 RepositoryService 透過短效 user token 執行清單／建立 API，CF 不新增報告建立端點或儲存。建立請求固定 `private:true`、`auto_init:false`，以獨立儲存庫存放模板；驗證私人回應後才初始化。建立成功但開啟失敗會保留已建立的儲存庫，重試不重複建立。

WorkspaceFlow 僅把報告名稱、選擇的儲存庫和下一步保存在本機分頁 sessionStorage（30 分鐘期限），不保存 access token。官方授權採同分頁導向，OAuth callback 返回固定 `/latex/?auth=complete`；安裝／更新返回時還是重新向 GitHub 驗證可用儲存庫，絕不把 URL 的 installation_id 當成授權證明。未授權邀請會引導至連接專案，而不顯示私人報告快取。

目前 App 的 metadata-read／contents-write 足以開啟、備份與共編既有報告，未啟用建立儲存庫權限。管理員需在官方 App 設定啟用狹義 Repository creation write，現有安裝／使用者依 GitHub 要求接受更新。若帳戶只提供較廣的 Administration write，不能自動替使用者擴權；應先討論範圍。未啟用時新建按鈕會明確顯示限制，既有專案仍可使用。

安裝 Setup URL 須為 `https://www.vocaldive.com/latex/`，並啟用 **Redirect on update**；此設定無法由目前部署 API 代替 App 擁有者修改。未勾選時 GitHub 更新安裝不保證自動返回。首次授權和改權限仍保留 GitHub 官方確認頁。

本輪新增流程提供繁中與英文，授權按鈕旁提供小型說明入口，點開顯示三項權限用途、權限交集與 A／B 私人儲存庫例子；登入／報告清單共用側邊導覽與同一組視覺元件；編輯器持續顯示本機／GitHub 備份狀態，分享與版本入口整合為選單，AI／設定仍可直接使用。移除歡迎標語。新增介面已通過元件測試與正式建置，因目前沒有可用的瀏覽器操作工具，未宣稱完成這一版的視覺截圖或真實使用者 OAuth 測試。

依據：[GitHub App 授權](https://docs.github.com/en/apps/using-github-apps/authorizing-github-apps)、[建立儲存庫](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user)、[Setup URL 與 Redirect on update](https://docs.github.com/en/apps/maintaining-github-apps/modifying-a-github-app-registration)。

## 初始化進度與失敗復原（2026-12-20）

使用者回報首次準備長時間沒有進度，重試又遇到初始化鎖。唯讀核對私人示範儲存庫顯示只有 reserve 提交、沒有第一份報告備份；舊版沒有保存原始失敗階段，因此無法事後判定最初是哪個請求失敗。模板實際 35 檔、80.03 MiB（含約 55 MiB 中文字型），首次下載與 GitHub 上傳確實有成本。

ReportProgress 現在分別呈現驗權、讀取儲存庫、下載模板實際位元組、解壓縮、本機檔案數、上傳檔名／數量與建立備份。未知長度只顯示不定進度，不捏造整體百分比。GitHub 請求設有三分鐘超時；模板下載以一分鐘沒有新資料判斷停滯，本機 IndexedDB 初始化有三十秒等待上限。

準備失敗會比較 SHA 後僅釋放本次建立的鎖，保留其他分頁的有效鎖；錯誤顯示階段、檔名、GitHub 原因或可重試時間。相同分頁同時開啟同一專案會等待同一個 Promise。中斷解壓縮可繼續補檔，不重複插入主文件文字。測試驗證失敗釋鎖、保留他人的鎖、同時開啟等待、進度和部分模板復原；不是新一輪真實瀏覽器視覺／登入驗證。

首頁頁首明確限制在主欄寬度，消除上游全域 header 負邊距；安裝、頁首與分頁圖示改成以太陽石為靈感的 Aztex 圓形浮雕圖示，原圖與說明保存在 design/。新增流程提供英文與繁中，沒有增加營運者的資料庫或報告編譯服務。


## 開啟步驟、編譯與版本功能（2026-12-20，已發布）

開啟畫面固定顯示「第 x／5 步」與五個步驟：確認 GitHub 權限、讀取報告狀態、準備報告檔案、確認 GitHub 備份、開啟編輯器。首次建立的第四步改稱首次 GitHub 備份，文案為「首次開啟報告，正在備份至 GitHub」。不顯示已過秒數；目前步驟仍顯示實際下載位元組、檔名和檔案數。一般開啟第四步顯示確認最新版本，不聲稱重新上傳整份報告。失敗顯示階段、檔案、原因與可重試時間。

備份最多重試三次；只涉及內部檔案且初始化保留權未變的 Git 更新，可重新取得父版本後再嘗試。真正的原始檔差異需比較；初始化期間的報告差異則保留本機檔案並請使用者重新開啟。仍使用非強制分支更新，未移除最後的併發檢查。下載失敗時先恢復傳入檔案，避免用舊的本機附件回寫。切換報告會停止舊報告背景寫入並等候已開始的本機寫入完成。

AutomaticLaTeXCompiler、AutoCompileScheduler 與 LaTeXService 都在瀏覽器端。自動編譯以 1.2 秒合併連續修改；執行中排下一次，不為每個按鍵同時開一個編譯工作。引擎依 Lua、XeTeX、fontspec／中文需求選擇，普通文件先 pdfLaTeX，再依相容性失敗切換 XeLaTeX／LuaLaTeX；已確認是語法錯誤或缺少來源時停止無效重試。每個候選最多一次。編譯直接讀取目前 Yjs 文字與新檔案，不等待延遲保存的舊副本。選擇、主檔案與自動模式保存在共編專案設定，重新開啟不被清單中較少的資訊覆蓋。

ReportHistoryPanel／versionService 直接從使用者 GitHub 讀取提交紀錄、作者與時間。作者是備份提交者，一次提交可以包含多人的共編修改。還原前先備份目前修改，再驗證工作內容與遠端父版本都沒有變；還原建立新 commit，保留歷史。以某版本建立私人副本需 App 建立權限；副本只帶原始檔與附件，不回放原報告的 Yjs 操作。重試可辨認已成功的相同副本，不能覆寫已另行修改的副本。

AI 引導入口說明啟動官方 Codex、本機工具配對、檢查連接、要求提案、逐檔審閱與套用。編譯失敗時顯示 AI 修復入口；核准修改後重新編譯。直接瀏覽器配對目前支援 Codex，Claude Code 為官方工具配合本機資料夾／匯入方式。

C4 review：新增瀏覽器內的 StartReport／ReportDraft、AutomaticLaTeXCompiler／AutoCompileScheduler、ReportHistoryPanel／versionService、AIGuide，並延伸 PeerReport；沒有新增 CF 編譯、報告儲存、使用者資料庫或背景備份容器。四份公開模板與 PDF 預覽增加營運者 Pages 儲存／下載成本；使用者自行上傳的草稿留在本人裝置，正式報告仍直存其私人 GitHub。文章與簡報保留上游來源及授權，數學筆記為原創 CC0，超導模板沿用已核准的去識別化版本與遮臉封面。

本地化 review：Aztex 新流程更新英文與繁中，包括步驟、首次備份、版本紀錄、模板、編譯選項與 AI 引導；沒有修改 VocalDive 原生 App 的十四語系。既有上游進階介面的其他語言範圍不因本次擴充而宣稱完整翻譯。新一輪結果與未完成項目見 [VALIDATION.md](VALIDATION.md)。


## 第四步 422 與 HTTP 快取修正（2026-12-20）

唯讀診斷示範儲存庫：分支查詢回應帶有 `Cache-Control: private, max-age=60, s-maxage=60`；報告尚無首次檢查點，準備與失敗清理提交均存在，未留下有效初始化鎖。原始 GithubClient 使用瀏覽器預設 HTTP 快取，Contents PUT 建立保留提交後，另一個 URL 的 ref GET 可能仍讀到先前父版本，產生非 fast-forward 的第一次備份。舊 Node/API 測試沒有瀏覽器快取，未涵蓋此問題。

新增測試使用真正的前端 GithubClient，配合會保存 ref GET 的模擬 HTTP 快取重現首次開啟的 422；修正前確實失敗，修正後完成來源／復原快照備份並移除本次保留紀錄。GitHub API 請求現在使用 `cache: no-store`，包括 ref、安裝權限與初始化鎖檢查。不可變 blob 的程式記憶體快取保留。明確的 non-fast-forward 拒絕也進入原有的最多三次差異檢查／重試，不依賴緊接著的 ref GET 一定已更新；其他 422 仍顯示原始原因，仍不使用強制更新。

C4 review：變動限於瀏覽器 GitHubClient／PeerReport 的讀寫一致性，沒有增加後端容器或資料庫。API 查詢不再被 HTTP 快取省略，因此使用者 GitHub API 用量可能比舊行為高，但查詢時機不變，未新增持續輪詢。Local regression：17 個 PeerReport 測試通過；完整前端 1,282 項通過、16 項跳過。

本地化 review：英文／繁中權限說明新增 Repository creation 對應新報告／私人副本。網站擁有者的設定提示列出 App 設定與安裝更新兩個入口；其他使用者不會被要求到開發者設定修改 App。App 的請求權限必須先由開發者設定，之後才能在首次安裝確認，既有安裝接受一次更新。既有授權報告的內容讀寫不需要建立權限。這不改變原生 App 的語系。

## 2026-12-20 新工作階段更新

以上正式版本記錄屬於 `39e91e0` 的歷史。正在開發的匿名視覺編輯、多供應商 AI、draw.io、暫時語音與 Git 自動整合，以 [本輪架構](IMPLEMENTATION_2026-12-20.md) 及 [進度與驗收](PROGRESS.md) 為準；待正式部署核對後才標示已上線。新版不再要求登入才開始編輯，舊 AI「僅 Codex」描述也不代表本輪功能範圍。


## 無助手 AI 入口（2026-12-21）

C4 review：LocalAIConnect 的 AI service 選擇改成使用者端 Chrome Prompt API，或瀏覽器直連 OpenRouter OAuth／免費模型路由。本機助手為選用連接。Chrome session 在使用者點擊時準備，避免等待 IndexedDB 導致首次下載失去 user activation；小模型使用行號修補，套用仍核對完整原始版本。新增同源 ai-connect.html/JS 只轉送一次性 code/state，Service Worker 不快取回呼。AI 憑證留在使用者分頁 sessionStorage（8 小時），不經 Cloudflare、不進 Git。

```mermaid
flowchart LR
  ui[使用者瀏覽器：AI 選擇、差異審閱] --> nano[同裝置 Chrome Gemini Nano]
  ui <-->|PKCE 授權、免費模型請求| router[使用者 OpenRouter 帳戶與模型供應商]
  router --> callback[同源短暫回呼頁]
  callback -->|一次性 code/state；原報告仍開啟| ui
  ui -->|審閱套用、版本檢查| report[裝置報告 / Yjs]
  report --> wasm[裝置 WebAssembly PDF 編譯]
```

Localization review：新服務卡片、授權／取消／錯誤與狀態補齊 en / zh-Hant。上游選用語言沿用英文 fallback，原 VocalDive 原生語系不受影響。實際測通瀏覽器模型至 PDF；OpenRouter 僅到官方登入，個人帳戶核准與雲端推論待驗證。詳見 [研究與驗收](AI_CONNECTIONS_2026-12-21.md)。

首頁 AIGuide 與編輯器共用 OpenRouter 連接服務／分頁憑證；可在首頁先完成登入，打開報告時沿用。兩處皆先提供免費雲端與瀏覽器模型，本機助手收進選用設定。關閉／取消會中止授權，首頁不讀取或傳送任何報告來源。en / zh-Hant 一併更新。

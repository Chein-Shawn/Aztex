# Aztex：快速編輯、個人 AI 與協作更新

狀態與測試總表：[PROGRESS.md](PROGRESS.md)。本文件描述本輪程式，並不單憑存在程式就宣告已上線。

## 使用流程

1. 上傳 TeX／ZIP 或選模板，建立裝置內的持久草稿；不用建立 Aztex 帳號或登入 GitHub。模板先取主檔，附件在編譯或備份前下載，進度標示下載／保存兩階段。
2. 預設視覺編輯與 PDF。導言與註解先收合，公式、章節、粗斜體、清單、圖片與簡單表格做局部渲染；不支援的巨集保持原始碼。按原始碼可切回完整 TeX，並非完整 Word／Overleaf 視覺模式。手機以檔案／編輯／PDF 分頁顯示。
3. 自動編譯在最後一段編輯後約 1.2 秒開始；自行指定引擎時不自動換引擎。自動模式可依來源選擇並在適當錯誤時嘗試備援。完整超導報告仍耗費數十秒，不承諾三秒 PDF。
4. 需要備份或共編時，按連接 GitHub。先保存最新 Yjs 文字及附件快照，再去 GitHub 官方授權，返回 Aztex 接續建立／選擇私人儲存庫。原本裝置草稿保留。正式 App 缺少建立權限時清楚說明並提供連接既有報告。
5. 發起人授予合作者私人 repo 寫入權，合作者登入並授權該報告。Yjs／WebRTC 即時交換文字與游標；GitHub 保存較低頻率的版本。一台在線瀏覽器提交，離線後重新選舉。最後離開前看備份狀態。
6. Git 外部文字變更採共同基準／目前版本／傳入版本三方比較。已連結及未開啟的文字檔，非重疊修改自動整合；真衝突可逐區塊保留本機、GitHub 或兩段；刪除與二進位保留人工審閱。畫面標示新增／刪除。恢復舊版本以新 commit 保留歷史。
7. AI 可不連 GitHub 獨立使用。Mac 下載助手後開啟一次，原版 Codex 負責 ChatGPT 登入並沿用有效工作階段。Claude／Gemini 使用已安裝的官方工具或個人 API；其他供應商用個人 API，Ollama 用本人硬體。供應商資格／額度依當下條款，聊天月費不是 API 額度。其他真實帳戶尚未驗證時不得宣稱已通過。
8. AI 收到所選來源與編譯紀錄，回傳建議；使用者審閱後才套用並再編譯。過期建議拒絕。中斷 Aztex 配對不會替 IDE 登出；不複製官方 AI 憑證。沒有 API key 的個人服務不會改用營運者費用。
9. draw.io 在站內打開，保存 `.drawio` 與 PNG 至報告，插入正文並在需要時加 `graphicx`。保存前檢查原圖版本；尚無圖表 CRDT 同時繪製。
10. 語音房間需有私人報告權限，僅 WebRTC 直連，沒有 TURN 中繼。錄音訊息最多 15 秒／2 MiB；不進持久化 Yjs、Git 或 IndexedDB，重整／離開即清除。受限網路失敗時提示改用其他工具。

## C4 review：系統、容器與元件

```mermaid
flowchart LR
 U[使用者／合作者] --> B[瀏覽器 Aztex]
 P[營運者 Pages／Actions<br/>公開程式、模板、WASM] --> B
 B <-->|即時文字／游標／暫時語音，直接連線| C[組員瀏覽器]
 B <-->|登入、權限、SDP/ICE、版本通知| W[營運者 Cloudflare Worker + SignalHub]
 G[使用者私人 GitHub] -->|簽章 webhook| W
 B <-->|來源／附件／版本／Yjs 復原| G
 B <-->|臨時配對與審閱提案| H[使用者本機助手]
 H <-->|原版工具登入或本人 API| A[使用者選擇的 AI 服務／Ollama]
```

- `CloudEntry`／`StartReport`／`LocalHome`：匿名流程與登入銜接。已知本機草稿重新開啟不等待雲端健康檢查；舊的雲端請求不能蓋掉新開啟的草稿流程。
- `localWorkspace`／`reportDraft`：IndexedDB、本機來源快照、附件與文件 ID；`CollabService` 對本機草稿強制不連上游公開訊號服務。
- `latexVisual`／`VisualTools`：同一 CodeMirror／Yjs 原始碼上的局部顯示與插入，撤銷走 Yjs。視覺插入預設放在正文，避免檔首導言被破壞。
- `templateAssets`／`LaTeXService`／BusyTeX：以獨立檔案 store 下載附件，切換報告不會把附件寫到另一份報告。WASM 快取按專案／主檔／引擎／導言分隔，輔助檔限制大小及數量。
- `PeerReport`：GitHub 直接傳送、備份主節點選舉、非強制 commit、三方差異及自動整合。共編與版本歷史分離。
- `LocalAIConnect`／本機 `bridge.mjs`：127.0.0.1、精確網站來源、臨時隨機配對、一次性同意頁、來源白名單、大小限制、過期審閱拒絕。原版 CLI 只產生文字提案，無報告修改或執行指令審批。
- `VoiceSession`／`VoicePanel`：原有已驗證的訊號通道介紹 RTC，音訊及語音訊息由同儕傳送；離開停止所有音軌、連線與 Blob URL。
- 通用 Modal／Popover 和手機分頁將工具列、內容、捲動容器分開。仍要做視窗尺寸與內容變化回歸，CSS 元件庫本身不會保證永不遮擋。

## 哪些資源屬於誰

| 步驟 | 營運者資源 | 使用者資源／資料 |
|---|---|---|
| 進入網站 | Pages 下載流量、Actions 發布 | 瀏覽器 JS／CSS、裝置儲存 |
| 模板與首次 PDF | 公開模板、字型、引擎下載；套件服務供應商 | 解壓縮、字型處理、WASM、PDF 記憶體與 CPU |
| GitHub 登入 | Worker 執行與 GitHub App 機密設定 | 官方登入與個人同意；瀏覽器／HttpOnly 工作階段 |
| 即時共編 | SignalHub 連線介紹與權限檢查 | 瀏覽器 Yjs、WebRTC、文字／附件網路 |
| Git 備份 | 權限與 push 通知相關請求 | 本人／發起人私人 repo、GitHub API、瀏覽器組合與上傳 |
| AI | 無營運者推論／AI 金鑰儲存 | 本機助手、本人登入／API、選定服務額度或本機模型 |
| 語音 | 既有訊號與權限服務，沒有 TURN | 麥克風、RTC、編碼、直連流量、暫時記憶體 |

Cloudflare 不保存報告正文／附件／Yjs 更新，也不是推論或編譯伺服器。仍有授權與訊號的請求、連線及運算用量，免費額度不是無限。GitHub App 私鑰與工作階段保護材料僅在後端 secret，不能放入報告或 source.zip。

Git report 含 `.tex/.bib`、圖片、字型等附件、專案設定、`.vocaldive/project.json` 及 Yjs 復原檢查點。舊版 Yjs 可能保有刪除過的文字，Git 歷史也保留舊內容；必須當成同一份私人報告資料來管權限。沒有 AI refresh token、官方登入快取或 GitHub App 私鑰。

## 比較與改進方向

關於頁並列 Overleaf、LaTeX Workshop＋TeX、MacTeX。MacTeX 是發行版，不能將未內建共編當作同類編輯器缺陷。

| Aztex 較便利的部分 | 仍不如成熟工具的部分 | 後續架構改進 |
|---|---|---|
| 打開瀏覽器可先編輯，免先登入 | 冷引擎／字型下載大 | 主檔先開已完成；可再提供較小中文模板、細分字型／套件快取 |
| 自有 GitHub 可下載來源與歷史 | 本機 TeX 的套件及外部工具更完整 | 可加入使用者電腦 TeX 編譯助手；須保留安全邊界及額外一次設定 |
| 自行連接 AI，無統一綁訂月費 | 官方帳號、安裝與額度不受 Aztex 控制 | 官方安裝器／簽署 App 更易用；仍不能繞過登入與 OS 同意 |
| 直連共編與語音，無音訊代管 | 企業／校園網路可能阻擋 WebRTC | 可讓使用者自帶 TURN；不由營運者負擔，也不能保證免費直連 |
| 原始碼與局部渲染同源、可隨時切換 | Overleaf 視覺編輯支援及成熟度較高 | 增加語法樹、更多結構型工具與 IME／多人測試，保持未知巨集原碼 |
| 本機編譯沒有代管分鐘上限 | 大型 PDF 未必比原生 TeX 快 | 暖 worker、有效輔助快取、減少多餘 pass；不要刪掉必要 bibliography／引用收斂 |

資料核對：2026-12-20。[Overleaf 方案](https://www.overleaf.com/user/subscription/plans)、[Overleaf 限制](https://docs.overleaf.com/getting-started/free-and-premium-plans/plan-limits)、[Workshop 編譯](https://github.com/James-Yu/LaTeX-Workshop/wiki/Compile)、[MacTeX](https://tug.org/mactex/)、[TeXlyre 架構](https://texlyre.github.io/docs/intro)。供應商方案會變動，不聲稱 Aztex 各方面都優於它們。

## Localization review

本輪新頁面使用現有 i18n，新增繁中與英文文案，預設繁中。上游進階語言資源仍保留，新增功能在其他語言回退英文。本獨立 AGPL 編輯器不改 VocalDive 首頁或原生 App；原生 App 的十四種必要語言及 localization-free core 邊界均未更動。模板正文是文件內容，不會被 UI 翻譯改寫。

## 真實服務待辦

目前查到 App `aztex-for-latex` 僅 `contents:write`、`metadata:read`，安裝範圍為選定 repo。站內新建 repo 需 App 擁有者設定 **Repository creation: write**（GitHub 當下介面若僅提供 Administration，需要重新檢視權限範圍），再由安裝者接受新權限。不能因為按了登入就自行擴張 App 的既有權限。其他帳戶須各自安裝／同意，不會因此取得未授權 repo 的內容。

# Aztex

在瀏覽器裡寫 LaTeX 報告：打開網頁就能編輯和排版，接上自己的 GitHub 後可以備份、分享和即時共編。

線上版本：<https://www.vocaldive.com/AzTex/>

![左邊打字，右邊的 PDF 跟著更新](public/demo/live-zh.webp)

> **In English:** Aztex is a report-focused, modified version of [TeXlyre](https://github.com/TeXlyre/texlyre). LaTeX is compiled in the browser, reports are stored in the user's own private GitHub repository, and a small Cloudflare Worker handles sign-in, sharing and peer connection setup. This README explains how it relates to TeXlyre, how it is built, and how to deploy your own copy. AGPL-3.0-or-later.

## 和 TeXlyre 的關係

Aztex 是 [TeXlyre](https://github.com/TeXlyre/texlyre) 的修改版，起點是 TeXlyre 0.15.0（上游提交 [`323467e`](https://github.com/TeXlyre/texlyre/commit/323467e66957b99c3c43215f02eb0b55c003bae0)，2026-12-08），自 2026-12-19 起修改。本儲存庫的 Git 歷史從一份原始碼快照開始，不含上游的提交紀錄。

Aztex 是獨立維護的版本，不是 TeXlyre 官方發行版。Aztex 的問題請回報到本儲存庫，不要回報給上游。

**沿用自 TeXlyre**：React／TypeScript 編輯器、CodeMirror 原始碼與視覺編輯、PDF 檢視與雙向跳轉、BusyTeX（WebAssembly 版 TeX Live）、Yjs 即時協作、外掛架構（`extras/`）和各國語言翻譯。

**Aztex 新增或改寫**：

- 首頁與登入：報告存放在使用者自己的私人 GitHub 儲存庫（`src/components/lab/`）。
- 後端：沒有報告或使用者資料庫的 Cloudflare Worker（`cloud/src/peer/`）。
- 即時預覽與編譯加速：停在 `\begin{document}` 的引擎快照、精簡 TeX 資料（[做法](docs/LIVE_ENGINE.md)）。
- 錯誤清單、一鍵除錯，以及使用者自備金鑰的 AI 修正。
- 編輯連結與檢視連結、介面主題、繁體中文。

上游的其他功能（例如 Typst、LSP、外部儲存與代理）有些程式仍在，但沒有在 Aztex 驗收過。完整功能說明請看[上游的 README](https://github.com/TeXlyre/texlyre#readme)。

## 架構

```mermaid
flowchart LR
  subgraph B[使用者的瀏覽器]
    UI[編輯器 React]
    TEX[TeX 引擎 WebAssembly Worker]
    UI <--> TEX
  end
  UI <-->|讀寫報告與備份| GH[(使用者的私人 GitHub 儲存庫)]
  UI -->|登入 分享 連線介紹| W[Cloudflare Worker]
  W <--> GH
  UI <-->|WebRTC 即時文字 游標 聊天| P[其他成員的瀏覽器]
  TEX -->|下載公開的引擎與套件| S[靜態檔案主機]
  UI -->|使用者自己的金鑰| AI[Gemini 或 OpenRouter]
```

| 資料或工作 | 在哪裡 | 經過 Aztex 的伺服器嗎 |
|---|---|---|
| 排版與即時預覽 | 瀏覽器 | 否 |
| 報告原始檔與版本 | 使用者的 GitHub 儲存庫 | 否，瀏覽器直接讀寫 |
| 上次編譯的 PDF | 同一儲存庫的 `aztex-preview` 分支 | 否 |
| 即時共編 | 成員瀏覽器之間（WebRTC） | 只有連線介紹 |
| GitHub 登入 | 加密的 HttpOnly cookie；網頁使用的權杖只放在記憶體 | 是，Worker 負責換發 |
| 編輯連結 | 加密的連結加上儲存庫裡的一個 Git ref | 只處理邀請 |
| 檢視連結 | 讀者不需登入 | **是**，Worker 轉送檔案，不保存 |
| AI 修正 | 瀏覽器直接呼叫供應商 | 否 |

### 目錄

| 路徑 | 內容 |
|---|---|
| `src/components/lab/` | Aztex 的首頁、GitHub 儲存、分享、AI 與除錯介面 |
| `src/extensions/texlyre-busytex/` | 編譯流程、即時預覽、引擎下載 |
| `src/` 其他部分、`extras/` | 編輯器本體與外掛（多數來自 TeXlyre） |
| `cloud/src/peer/` | 正式使用的 Worker。`cloud/src/index.ts`、`room.ts` 是早期的集中式版本，只供測試 |
| `cloud/engine/` | 引擎靜態主機的設定與檔案清單 |
| `templates/` | 內建範本 |
| `scripts/` | 建置與引擎打包；`scripts/dev/` 是不需真實帳號的測試工具 |

`src/plugins/` 是建置時由 `extras/` 產生的，請改 `extras/`。更多細節見[架構文件](docs/VOCALDIVE_ARCHITECTURE.md)。

## 部署

### 最簡單：用 Docker 在自己的電腦上跑

需要 Docker 和 Git。可以用範本、上傳、編輯、排版和繪圖；沒有 GitHub 登入、備份、分享和共編。

請用 `git clone` 下載。GitHub 網頁上的「Download ZIP」沒有 Git 資料，建置會在最後一步（打包對應原始碼）失敗。

```bash
git clone https://github.com/Chein-Shawn/Aztex.git
```

```bash
cd Aztex
```

```bash
docker build -f docker/Dockerfile.web -t aztex .
```

```bash
docker run -d --name aztex -p 127.0.0.1:8080:80 aztex
```

打開 <http://localhost:8080/AzTex/>。第一次建置要下載約 1 GB。細節、實測和限制見 [docs/DOCKER.md](docs/DOCKER.md)。

以下是不用 Docker、並包含 GitHub 功能的部署方式。

需要 Node 24.13.1 以上（內含 Corepack，使用 pnpm 10.20.0）。建置時會從 GitHub Releases 下載約 1 GB 的引擎與字型素材，`dist/` 約 900 MB。

### 1. 建置前端

```bash
corepack enable
```

```bash
pnpm install --frozen-lockfile
```

```bash
node scripts/build-vocaldive.mjs
```

把 `dist/` 放到任何支援 HTTPS 的靜態主機，網址路徑是 `/AzTex/`。GitHub Pages 的網站上限是 1 GB，空間很緊。

只做到這一步就能使用範本、上傳、編輯和排版；**GitHub 登入、備份、分享和共編需要下面的後端**。

要換路徑或網域，修改 `texlyre.config.ts` 的 `url` 與 `baseUrl`，建置時會更新 `vite.config.ts`、`public/sw.js` 和 manifest。

建置指令會改寫幾個受版本控制的檔案（例如 `public/sw.js`），提交前請先檢查差異。

### 2. 部署後端（GitHub 功能）

需要 Cloudflare 帳戶和一個由 Cloudflare 管理的網域。**網頁和 API 必須在同一個註冊網域下**（例如 `www.example.com` 和 `api.example.com`），因為登入 cookie 使用 `SameSite=Lax`；放在 `github.io` 配 `workers.dev` 會無法登入。

**a. 建立自己的 GitHub App。** 先把 `cloud/scripts/register-github-app.mjs` 裡 `manifest` 的名稱（在 GitHub 上不能重複）和所有網址換成你的，再執行：

```bash
node cloud/scripts/register-github-app.mjs
```

打開 <http://127.0.0.1:8788/> 依畫面建立。App 要求的權限是儲存庫 `contents: write`、`administration: write`（邀請協作者用）和 `metadata: read`。密鑰會寫進 `cloud/app.secrets.json`，這個檔案已被 `.gitignore` 排除，**請勿提交**。

**b. 修改 `cloud/wrangler.jsonc`**：`account_id`、`routes` 的網域、`APP_ORIGIN`、`API_ORIGIN`、`APP_PATH`。

**c. 部署 Worker 並上傳密鑰**，在 `cloud/` 資料夾執行：

```bash
npm ci
```

```bash
npm run check && npm test
```

```bash
npx wrangler login
```

```bash
npx wrangler deploy
```

```bash
npx wrangler secret bulk app.secrets.json
```

`https://api.example.com/health` 應回報 `"configured": true`。

**d. 用你的 API 網址重新建置前端**，回到專案根目錄：

```bash
VITE_LAB_API_URL=https://api.example.com node scripts/build-vocaldive.mjs
```

**e. 改掉原始碼連結。** 把 `src/components/lab/AboutAztex.tsx` 裡的 GitHub 連結換成你的儲存庫（見下方「授權」）。

每位使用者第一次備份時，會在站內被引導安裝你的 GitHub App 到他自己的儲存庫。

### 3. 引擎主機（可不做）

為了加快下載，引擎檔切塊放在另一個靜態主機，預設是維護者的公開主機。瀏覽器抓不到切塊時會改用你網站上的副本；但建置過程中的 `scripts/fetch-made-engine.mjs` 目前需要從這個主機取回兩類自製檔案（即時預覽引擎與精簡 TeX 資料）。

要改用自己的主機：修改 `cloud/engine/host.json` 與 `cloud/engine/wrangler.jsonc`，接著依序執行 `scripts/build-live-engine.mjs`、`scripts/patch-busytex.mjs`、`scripts/publish-engine.mjs --deploy`，再執行一次 `patch-busytex.mjs`，並提交更新後的 `cloud/engine/*.json`。

### 仍依賴的外部服務

| 服務 | 用途 |
|---|---|
| `texlive2026.texlyre.org` | 預載資料沒有的 LaTeX 套件 |
| `ywebrtc.texlyre.org`、`filepizza.texlyre.org` | `texlyre.config.ts` 保留的上游共編與檔案傳送預設值，可改成自己的 |
| `stun.l.google.com` | 語音通話的連線探測 |
| 引擎靜態主機 | 見上一節 |

### 部署驗證到什麼程度

第 1 步由本儲存庫的正式部署在乾淨環境中執行。第 2 步是線上版本使用的設定，但**還沒有人照這份說明在另一個網域從頭部署過**；第 3 步的自建主機流程也一樣。遇到問題歡迎開 issue。

## 開發與測試

安裝相依套件後，啟動開發伺服器：

```bash
pnpm run generate:configs && pnpm run generate:plugins
```

```bash
pnpm dev
```

正式版的 API 只接受正式網站的來源，所以本機無法用它登入。要試 GitHub 相關流程，先建置，再啟動模擬的 GitHub 與登入服務（資料只在記憶體裡）：

```bash
node scripts/dev/mock-github.mjs 4190
```

測試：

```bash
pnpm exec tsc --noEmit
```

```bash
pnpm exec jest
```

後端測試在 `cloud/` 裡執行 `npm test`。已驗證與尚未驗證的項目見 [docs/VALIDATION.md](docs/VALIDATION.md)，進度見 [docs/PROGRESS.md](docs/PROGRESS.md)。

## 授權

[AGPL-3.0-or-later](LICENSE)。Aztex 修改自 TeXlyre，上游的著作權聲明保留在原始碼中。如果你把修改過的版本架在網路上給別人用，必須讓使用者取得你那個版本的原始碼；建置會附上 `dist/source.zip`，也請把站內的 GitHub 連結指到你自己的儲存庫。

範本和字型各有自己的授權，說明在 `templates/` 各資料夾內。物理實驗報告範本是一份實際報告的去識別化版本，引用的圖片版權屬於原作者，**不在本專案的授權範圍內**。

# 用 Docker 部署 Aztex：研究與建議（2026-12-26）

狀態：**單機版已實作，在本機建置並實測（2026-12-27）；尚未發布映像檔。完整版尚未實作。**

## 單機版怎麼用

請用 `git clone` 下載。GitHub 網頁上的「Download ZIP」沒有 Git 資料，建置會在最後一步（打包對應原始碼）失敗。

```bash
git clone https://github.com/Chein-Shawn/Aztex.git
```

```bash
cd Aztex
```

接著在這個資料夾執行：

```bash
docker build -f docker/Dockerfile.web -t aztex .
```

```bash
docker run -d --name aztex -p 127.0.0.1:8080:80 aztex
```

打開 <http://localhost:8080/AzTex/>。停止用 `docker stop aztex`，再啟動用 `docker start aztex`。

相關檔案：`docker/Dockerfile.web`、`docker/Caddyfile`、`.dockerignore`。建置時的兩個開關：

| 開關 | 作用 |
|---|---|
| `VITE_LAB_API_URL=none` | 沒有後端：不顯示 GitHub 登入、分享和備份，也不呼叫任何 API |
| `VITE_AZTEX_SELF_HOSTED=1` | TeX 引擎、套件包和範本都由容器自己提供，不依賴引擎主機 |

### 實測（Apple Silicon，Docker Desktop 4.103.0）

測試用的 Chrome 擋掉 `localhost` 以外的所有網域。

| 項目 | 結果 |
|---|---|
| 文章範本 | 5 至 8 秒出現 PDF |
| 物理實驗報告（XeLaTeX、中文、26 頁） | 12.7 秒出現 PDF |
| 含 `mhchem`、`algorithm` 的上傳檔 | 斷網時失敗；只放行 `texlive2026.texlyre.org` 後成功。正式站的套件包同樣沒有這些檔案 |
| 映像檔大小 | 磁碟 2.19 GB（壓縮後 767 MB） |
| 第一次建置 | 19 分鐘，其中下載引擎素材約 11.5 分鐘 |
| 改程式後重建（下載層有快取） | 5.7 分鐘 |
| 文章範本改字後，PDF 更新（即時預覽） | 約 1.4 秒 |
| draw.io 繪圖視窗 | 斷網可開啟（沒有測插入後編譯） |

**沒有測**：x86 電腦、Windows 和 Linux 主機、Safari 和 Firefox、從別台電腦連線。

會向外連線的地方：上述的 TeX 套件服務，以及沿用自 TeXlyre 的服務狀態檢查（`raw.githubusercontent.com`）。

## Docker 是什麼

把一個網站需要的程式、檔案和設定打包成一個「映像檔」（image）。別人的電腦只要裝了 Docker，下載映像檔後一行指令就能跑起來，不用另外裝 Node、不用自己建置。跑起來的那一份叫「容器」（container）；要同時跑兩個容器時，用一個 `compose.yaml` 寫清楚，再用 `docker compose up` 一次啟動。

## 你需要它嗎

**你自己的 vocaldive.com 不需要。** 現在的 GitHub Pages 加 Cloudflare 免費額度就能運作，換成 Docker 反而要自己顧一台主機。

Docker 的用處是讓**別人**（實驗室、其他老師、學校）在自己的機器上架一套。

## Docker 真的比較方便嗎

看部署者是誰。

| 部署者 | 現在照 README | 用 Docker | 判斷 |
|---|---|---|---|
| 有自己主機的實驗室、學校資訊人員（單機版） | 裝 Node、pnpm，下載約 1 GB，建置，再找主機放 | 裝 Docker，一行指令 | 明顯方便 |
| 同上（完整版） | Cloudflare 帳戶與網域、GitHub App、wrangler、上傳密鑰、建置 | 主機與網域、GitHub App、`.env`、`docker compose up -d` | 少了建置和 Cloudflare 帳戶；GitHub App 與網域仍要做 |
| 沒有主機的個人 | 同上 | 需要一台長時間開機、外面連得到的主機 | 不方便 |

沒有主機的人，比較好的路是「fork 後由 GitHub Actions 自動發布到自己的 GitHub Pages」。現有的 `.github/workflows/deploy.yml` 限定只在 `TeXlyre/texlyre` 執行，fork 後不會動，需要另寫。限制：只有單機版功能，且 `dist/` 約 896 MB，接近 Pages 的 1 GB 上限。

## AGPL-3.0-or-later

用 Docker 發布**不違反** AGPL：它允許散布建置好的程式（第 6 條），也允許別人自架。條件是拿得到對應的原始碼。（以下是整理，不是法律意見。）

- **Aztex 本身**：映像檔的說明頁標明儲存庫和建置用的 commit。建置腳本已經會把 `source.zip` 和版本號放進 `dist/`。
- **部署者改了程式**並讓別人透過網路使用時（第 13 條），他要提供改過的原始碼。「關於」頁的 GitHub 連結目前寫死指向原儲存庫，應改成可設定。
- **密鑰和設定值**不需要公開，也不可放進映像檔。
- **基底映像**（Caddy、workerd）是獨立程式，保留它們原有的授權聲明即可。

發布映像檔前要補的缺口（現在的網站也有同樣情況）：

- `dist/core/` 裡的 `busytex`、`swiftlatex`、`detypify`、`typst`、`perl`、`oniguruma` 資料夾沒有授權檔。TeX 引擎含 GPL 等元件，要附授權文字和原始碼位置（`busytex/versions.txt` 只列了部分來源網址）。
- 物理實驗報告範本引用的圖片版權屬於原作者，不在本專案授權內。映像檔和其中的 `source.zip` 不應包含，或先換成自製圖片。
- draw.io 圖示庫另有限制（不得用於 Atlassian 產品），保留它的授權檔。

## 不能打包進 Docker 的部分

| 項目 | 原因 |
|---|---|
| GitHub 登入、報告儲存、成員權限、邀請 | GitHub 的服務 |
| 每個部署者自己的 GitHub App 與密鑰 | 要在 github.com 上建立 |
| 網域與 HTTPS 憑證 | 部署者提供（Caddy 可以自動申請憑證，網域仍要自己有） |
| Gemini、OpenRouter 的 AI 服務 | 外部服務，使用者自己的金鑰 |
| Codex、Claude 等本機 AI 工具 | 裝在使用者自己的電腦上 |
| 語音用的 STUN（`stun.l.google.com`） | 目前使用 Google 的公開服務 |

**技術上可以打包、但目前沒有**：完整的 TeX 套件庫（現在缺的套件向 `texlive2026.texlyre.org` 抓，整套要好幾 GB）、共編中繼伺服器（TURN）。上游預設設定裡仍有 `texlyre.org` 的代理和共編伺服器位址，Aztex 是否會用到尚未確認。

## Aztex 由哪些部分組成

| 部分 | 現在在哪 | 放進 Docker |
|---|---|---|
| 網頁、編輯器、LaTeX 排版（在瀏覽器裡執行） | GitHub Pages | 可以，只是靜態檔案（約 900 MB） |
| 後端：GitHub 登入、分享連結、邀請、共編牽線 | Cloudflare Worker | 可以，用 Cloudflare 開源的 `workerd`，程式不用改 |
| 報告儲存與成員權限 | GitHub | 不行，仍然需要 GitHub |
| 少見的 TeX 套件 | texlive2026.texlyre.org | 仍向外抓取 |
| AI 除錯 | Google Gemini（使用者自己的金鑰） | 仍向外連線 |

## 後端在 workerd 上的實測（完整版用）

用 `cloud/node_modules` 裡的 `workerd` 直接執行目前的後端（`src/peer`），原始碼沒有修改；GitHub 金鑰是假的測試值。

| 項目 | 結果 |
|---|---|
| `/health` | 200，`configured: true` |
| `/auth/start` | 302，導向 github.com |
| 後端連外到 api.github.com | 200 |
| 兩個連線透過 SignalHub 互傳訊息、ping/pong、閒置 12 秒後再傳 | 成功 |
| 不帶 `Origin` 標頭的 `/me` | 403（見下面第 2 點） |

**沒有測**：在 Docker 裡執行、真實 GitHub 登入、每 5 分鐘的權限檢查、Linux 版映像檔。

## 建議分三步

### 第一步：單機版（一個容器，只有網頁）——已完成

還沒做的：用 GitHub Actions 建置並發布到 ghcr.io。發布前要先補上面列的授權缺口。

### 第二步：完整版（兩個容器）

- `web`：Caddy。提供網頁、自動申請 HTTPS 憑證、把 `/api` 轉給後端。
- `api`：官方映像 `cloudflare/workerd`，執行現有的後端。

需要修改：

1. 前端的 API 位址改成可以用同網域的 `/api`，同一個映像檔才能用在任何網域。
2. 代理要補上 `Origin` 標頭。瀏覽器對同網域的 GET 不帶這個標頭，後端目前會回 403。
3. GitHub App 註冊小工具要能填部署者自己的網址。每個部署者都要建立自己的 GitHub App。
4. 自架版不要使用指向你 Cloudflare 帳戶的引擎鏡像，否則別人的下載量算在你身上。

部署者要做的事：準備一台主機和網域、建立 GitHub App、填一個 `.env` 檔、`docker compose up -d`。

### 第三步：在乾淨的電腦上照說明走一遍

README 現有的 Cloudflare 部署說明還沒有人從頭走過；Docker 版不應重蹈覆轍。

## 完整版的打包草稿（尚未測試）

`.dockerignore` 一定要排除 `cloud/app.secrets.json`（目前已排除）。`docker build` 不看 `.gitignore`；本機的測試資料（`public/__qa/`）也曾因此被帶進建置過程，現在已排除。正式發布的映像檔要在 GitHub Actions 的乾淨環境建置。

### 檔案配置

```
compose.yaml
docker/Dockerfile.web
docker/Dockerfile.api
docker/Caddyfile
docker/config.capnp
docker/env.example
```

### web 映像

沿用 `docker/Dockerfile.web`，把 `VITE_LAB_API_URL` 改成 `/api`（需要先改前端程式），Caddyfile 換成下面的版本。

### docker/Dockerfile.api

```dockerfile
FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY cloud/ .
RUN npm ci && npx esbuild src/peer/index.ts --bundle --format=esm \
    --conditions=workerd,worker,browser --outfile=/out/worker.js

FROM cloudflare/workerd:VERSION   # 實作時固定版本號
COPY --from=build /out/worker.js /app/
COPY docker/config.capnp /app/
ENTRYPOINT ["workerd", "serve", "/app/config.capnp"]   # 啟動指令要實測
```

`config.capnp` 用 `fromEnvironment` 從環境變數讀密鑰，映像檔裡不含任何密鑰。

### compose.yaml（部署者拿到的）

```yaml
services:
  web:
    image: ghcr.io/chein-shawn/aztex-web
    ports: ["80:80", "443:443"]
    environment:
      DOMAIN: ${DOMAIN}
    volumes: ["certs:/data"]        # HTTPS 憑證要留著
    depends_on: [api]
    restart: unless-stopped
  api:
    image: ghcr.io/chein-shawn/aztex-api
    env_file: .env                  # GitHub App 的密鑰
    restart: unless-stopped
volumes:
  certs:
```

### docker/Caddyfile（完整版）

```
{$DOMAIN} {
    @noorigin {
        path /api/*
        not header Origin *
    }
    request_header @noorigin Origin https://{$DOMAIN}
    handle_path /api/* {
        reverse_proxy api:8787
    }
    handle {
        redir / /AzTex/
        root * /srv
        file_server
    }
}
```

## 限制

- 給別人連線一定要 HTTPS。`http://192.168.x.x` 這種區網網址不能用，瀏覽器會停用 Aztex 需要的功能；只有 `localhost` 例外。
- Safari 在 `http://localhost` 上是否接受登入 cookie，尚未確認。
- 共編是瀏覽器直連（WebRTC），沒有中繼伺服器，部分網路環境連不上，Docker 不會改變這點。
- 建置映像檔時仍會從你的引擎主機下載三個檔案（`scripts/fetch-made-engine.mjs`），主機要在線。使用現成映像檔的人不受影響。

## 資料來源

- <https://github.com/cloudflare/workerd/blob/main/docker/README.md>（官方映像的埠號、資料目錄和啟動方式）
- <https://github.com/cloudflare/workerd>（自架方式、`workerd` 不是安全沙箱，只應執行信任的程式）
- <https://docs.docker.com/desktop/setup/install/mac-install/>（授權條件與系統需求）

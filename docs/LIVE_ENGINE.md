# 即時預覽引擎

2026-12-24。這是引擎的部分。介面已接上並發布（`639548a`，修正 `4732ea1`），使用者看到的行為見 `docs/PROGRESS.md`。

## 結論

可行性通過，所以沒有製作備案（「預先跑到導言區結束再等待」）。

- TeX 停在 `\begin{document}`，記住當時的記憶體，之後每次修改都從那裡繼續。
- 6 份報告各連續改 100 次，共 600 次：沒有失敗，全部在 0.6 秒內（最慢 511 ms），引擎記憶體沒有變大。
- 排版結果和原本引擎的完整編譯逐位元組相同（只排除日期時間）。
- 86 頁轉成圖片後，76 頁完全相同；另外 10 頁含大圖，只有四捨五入的差異（見「圖片」）。

## 測量

M 系列 Mac，Node 24，每個數字是 3 次獨立執行的中位數，單位 ms。電腦同時有其他工作。
「原本」是沒有這次改動的引擎。`node tests/live-engine/bench.mjs <報告>` 可以重做。

| 報告 | 頁 | 準備 | 換地方後第一次修改 | 接著修改 | 只換頁 | 正式編譯：原本 → 即時引擎 | 改一處後正式編譯：原本 → 即時引擎 |
|---|---|---|---|---|---|---|---|
| article（pdfTeX） | 1 | 1286 | 131 | 107 | 0 | 213 → 118 | 167 → 115 |
| math-notes（pdfTeX） | 1 | 1314 | 146 | 103 | 0 | 257 → 133 | 206 → 124 |
| article（XeTeX） | 1 | 2313 | 174 | 149 | 92 | 1330 → 142 | 1196 → 143 |
| beamer（pdfTeX） | 23 | 3295 | 388 | 52 | 0 | 3846 → 2675 | 1331 → 969 |
| chapters（合成，多檔案，XeTeX） | 34 | 2981 | 432 | 194 | 98 | 5458 → 1017 | 1894 → 476 |
| superconductor（XeTeX） | 26 | 3529 | 470 | 177 | 100 | 7611 → 1200 | 3864 → 548 |

「準備」包含載入第二個引擎。正式編譯是在準備好之後量的。

連續 100 次修改（`feasibility.mjs`，兩份報告同時跑）：

| 報告 | 換地方後第一次：中位／最慢 | 接著修改：中位／最慢 | 超過 600 ms |
|---|---|---|---|
| article（pdfTeX） | 131／137 | 95／138 | 0 |
| math-notes | 124／182 | 98／250 | 0 |
| article（XeTeX） | 170／207 | 112／175 | 0 |
| beamer | 307／446 | 55／275 | 0 |
| chapters | 445／461 | 245／480 | 0 |
| superconductor | 491／511 | 277／502 | 0 |

superconductor 離上限不遠。前幾輪電腦較忙時，它有過 618 ms 的一次；較慢的電腦會超過 0.6 秒。

在內建瀏覽器（Chromium）的真正 Worker 裡，superconductor 修改約 0.2 秒，換地方後第一次 0.41 秒，
正式編譯 0.47 秒（同一次測試裡，原本引擎的第一次編譯是 5.0 秒）。各只量一次。

### 大小

| 檔案 | 原始 | 下載（gzip） |
|---|---|---|
| `busytex.wasm`（原本） | 32.5 MB | 13.1 MB |
| `busytex-live.wasm` | 32.0 MB | 13.1 MB |
| `texlive-recommended.data`（現在的預設） | 201.2 MB | 163.0 MB |
| `texlive-core.data` | 63.3 MB | 30.1 MB |

核心資料有 1323 個檔案；其餘 8825 個分成 814 包，用到才下載。

從啟動引擎到第一份 PDF，不含下載（中位數 ms），`texlive-recommended` → `texlive-core`：
article 978 → 300、article XeTeX 2075 → 503、beamer 4611 → 3901、chapters 6248 → 2827、superconductor 8469 → 5042。

第一次使用要下載約 43 MB（原本引擎 + 核心資料），即時引擎再加 13 MB。「新電腦 10 秒內看到第一份 PDF」
**沒有實測**，要看網路；以 superconductor 來說，下載必須在約 5 秒內完成，大約需要 70 Mbps。
`busytex_wasm` 可以直接給 `busytex-live.wasm`，就只下載一個引擎。

## 怎麼運作

1. `scripts/build-live-engine.mjs` 用 Binaryen Asyncify 改寫引擎的副本。只改停下來時正在執行的 19 個函式；
   最常用的內層函式另外複製一份，所以 TeX 本身的速度幾乎不變（Beamer 一次排版 1306 → 1323 ms）。原檔不動，並檢查雜湊。
2. `live-engine.js` 攔截讀檔。讀到 `\begin{document}` 前就暫停，並複製記憶體（只存有內容的區塊：pdfTeX 約 70 MB，XeTeX 約 170 MB）。
3. 編輯處前面再留一個檢查點，所以接著打字更快。排版超過 400 ms 的報告另外沿路留 3 個。
4. 檢查點屬於：引擎、導言區、導言區讀過的檔案、專案、檔案清單、日期（`\today`）。任何一項改變就從頭跑。
5. 無法安全暫停時，改跑一般的完整排版；引擎出錯時，正式編譯改用一般流程。
6. XeTeX 只轉換要求的頁（`xdvipdfmx -s N-N`）。pdfTeX 直接寫出整份 PDF。

### 圖片

繪圖程式（例如 matplotlib）存的 PNG 常帶一層完全不透明的透明度。轉換器每次都要解開再壓縮，
superconductor 第 21 頁因此要 350 ms，那一頁的 PDF 有 69 MB。現在：

- 只有**每一點**都不透明才拿掉這一層；顏色數值不變。真的有透明、有色彩描述檔、交錯或損壞的圖保持原樣。
- 沒有色彩描述檔的圖，直接把壓縮好的像素交給轉換器。第 21 頁變成約 110 ms、0.5 MB。
- 這也用在正式編譯。34 張圖從 PDF 取出後，像素全部相同。
- 含這些圖的頁面，畫出來的顏色在 40 dpi 最多差 12/255（圖片邊緣，位置的四捨五入）；superconductor 的圖表頁最多差 1/255。

所以含大圖的正式 PDF 和以前**不是**逐位元組相同。不想要的話，在 `prototype.compile` 拿掉 `lighten`，並在 `_run_cmd` 拿掉 `withPages`。

### 頁面比對

| 報告 | 完全相同 | 只差四捨五入 |
|---|---|---|
| article、math-notes、article XeTeX | 3 / 3 | 0 |
| beamer | 23 / 23（提早結束的部分 4 / 4） | 0 |
| chapters | 31 / 34 | 3 |
| superconductor | 19 / 26 | 7 |

## 訊息介面

傳給 `busytex_worker.js`：`worker.postMessage({live:{id,type,…}})`。
回覆：`{live:{id,type,ok,…}}`，`id` 相同。原本的訊息照舊；要先照原本方式初始化引擎。

共用欄位（`prepare`、`preview`、`compile`）：

| 欄位 | 說明 |
|---|---|
| `files` | `[{path,contents}]`，整個專案。**取代**之前的全部檔案；`main`、`engine` 要一起給 |
| `changes`、`removed` | 只送改過的檔案 `[{path,contents}]` 和刪掉的路徑 `[path]` |
| `main` | 主檔，例如 `main.tex` |
| `engine` | `'xetex'` 或 `'pdftex'` |
| `wasm` | `busytex-live.wasm` 的完整網址（`prepare`、`preview`） |
| `remote_endpoint` | TeX 套件服務，和原本的編譯相同。沒給就找不到不在資料檔裡的套件 |

`files` 要包含 `.aztex-project`（內容是專案的識別碼），和現在的編譯一樣。大多數報告都叫 `main.tex`，沒有它就分不出兩份報告，參考文獻會混在一起。

| `type` | 其他欄位 | 回覆 |
|---|---|---|
| `prepare` | | `ok`（有檢查點）、`reason`、`errors`、`pageCount`、`timings` |
| `preview` | `pages:[1,2]`；`full:true` | 見下 |
| `pages` | `pages:[3,4]` | `ok`、`pdf`、`pages`、`pageCount`；不重新排版 |
| `compile` | LuaLaTeX 用 `engine:'luatex'` 加 `driver:'luahbtex_bibtex8'` | 和原本編譯相同：`pdf`、`synctex`、`log`、`logs`、`exit_code`（沒有 `ok`） |
| `release` | | `ok`；丟掉檢查點 |

`preview` 的回覆：

| 欄位 | 說明 |
|---|---|
| `ok` | 有頁面。內文有錯時仍可能是 `true`，看 `errors` |
| `exact` | 一律 `false`：這是預覽 |
| `pdf`、`pages` | 只含 `pages` 列出的頁，依頁碼排序。pdfTeX 時 `pages` 是 `null`，`pdf` 是整份 |
| `pageCount` | 總頁數 |
| `partial`、`pagesReady` | 長簡報停在改過的投影片之後；只有前 `pagesReady` 頁。閒置時送 `full:true` 補齊 |
| `synctex`、`log`、`errors` | `errors` 是紀錄裡 `!` 開頭的行 |
| `rerun` | 參照改變，再送一次同樣的 `preview` 就會正確 |
| `from` | `'start'`、`'checkpoint'` 或 `'nearby'` |
| `slow` | 內文排版超過 400 ms |
| `checkpoint` | 下一次可以從檢查點開始 |
| `timings` | `{sync,typeset,convert,total}`，ms |

等待中的舊 `preview` 會回 `{ok:false,superseded:true}`，只做最新的。

`reason`：`not-started`（還沒初始化）、`no-live-engine`（沒有即時引擎檔）、`engine`（不支援，例如 LuaLaTeX）、`no-main`、`no-body`（找不到 `\begin{document}`）、
`cannot-pause`（照樣有頁面，但每次都從頭）、`stopped`（TeX 停在錯誤）、`no-preview`、`convert`、`failed`（`error` 有細節）。

建議順序：開啟報告 → `prepare`；打字 → `preview` 加看得到的頁；閒置 → 有 `partial`、`rerun` 時再送 `full:true`；下載或匯出 → `compile`。

## 限制

- 預覽不重跑 BibTeX、makeindex。新的引用在下一次正式編譯前是 `[?]`；上次編譯的參考文獻會沿用。
- `\begin{document}` 和導言區寫在同一行，或導言區以沒寫完的指令結尾時，不能暫停。
- 內文有無窮迴圈時引擎不會自己停；介面要設時限並結束 Worker。
- 改導言區之後的第一次預覽要重跑導言區（superconductor 約 2 秒）。
- 記憶體：superconductor 測試時整個程序最多約 1.3 GB（含測試本身的資料）。手機沒有測。
- 只在 Node 和 Chromium 執行過；**Safari 和 Firefox 沒有測**。暫停前要看呼叫堆疊的文字，格式認不出時會退回完整排版。
- Beamer 正式編譯只快約 27–30%，因為時間大多在內文。
- 核心資料：beamer 第一次會下載套件清單（495 KB，未壓縮）；其他範本不需要。

後來已修正（完整資料原本也有）：`\usepackage[ngerman]{babel}` 等語言選項找不到 `.ldf`；`lipsum` 找不到 `lipsum.ltd`。發布新的套件檔之前，babel 語言檔要向公開 TeX 服務取得，離線時仍會失敗。`francais`、`frenchb`、`canadien` 仍不能用，請改用 `french`。

## 途中失敗的做法

- 改寫所有可能的函式（838–4587 個）：Beamer 一次排版 1.3 → 2.3 秒以上。
- 只改 19 個但不複製內層函式：慢 18%。
- 暫停在最後一個 `\usepackage{…}` 之後：TeX 還在等下一個字，套件每次重載，約 1 秒。現在會補一個 `\relax`。
- 只用一個檢查點：Beamer 每次 1.8 秒。
- 新測試找到、已修正：兩份都叫 `main.tex` 的報告共用參考文獻；先用原本引擎編譯，之後的預覽少了參考文獻；`prepare` 沒發現簡報很慢。

## 建置與發布

```bash
node scripts/build-live-engine.mjs   # 約 40 秒；busytex-live.wasm / .json
node scripts/patch-busytex.mjs       # 改過 live-engine.js 或 package-source.js 後都要再跑
node scripts/pack-core.mjs           # 約 30 秒；texlive-core.js / .data / .json
```

`scripts/publish-engine.mjs` 已經加入這些檔案，會自己執行 `pack-core.mjs --publish`，完成後要再跑一次 `patch-busytex.mjs`。
**還沒有發布**；只在另一份資料夾試跑過，沒有上傳。發布前，核心資料缺的檔案在正式網站上抓不到，所以不要先把預設換成 `texlive-core`。

沒有 `busytex-live.*` 時，原本的引擎照常運作。
`public/core/busytex/` 裡的新檔案會被一般的網站建置一起複製（約 95 MB）。

## 測試

```bash
node node_modules/jest/bin/jest.js tests/unit/liveEngine.test.ts tests/unit/livePictures.test.ts tests/unit/packageSource.test.ts
node tests/live-engine/messages.mjs xetex          # 訊息介面，20 項；也可用 pdftex
node tests/live-engine/feasibility.mjs beamer      # 比對頁面並改 100 次
node tests/live-engine/core.mjs extra              # 核心資料和完整資料比對
node tests/live-engine/bench.mjs beamer            # 3 次中位數
```

`feasibility.mjs` 和 `core.mjs` 需要 `pdftoppm`；`feasibility.mjs` 還需要 `pdfimages`（poppler）。

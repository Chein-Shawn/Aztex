# AI 連接：研究、實作與驗收

更新：2026-12-21，完成使用者同意的 OpenRouter 實際測試。這份文件取代舊紀錄中「有 ChatGPT 就能跨電腦一鍵連接」的推論。只找到執行檔或通過模擬測試，不等於首次使用者流程完成。

## 使用者現在會看到什麼

- 支援內建模型的 Chrome：開啟 AI 即可提出修改，不先要求下載助手或登入。首次按下執行時，由瀏覽器下載模型；下載完成後留在裝置上推論。
- 其他瀏覽器：提供「免費雲端 AI → 登入並連接」。使用 OpenRouter 官方帳戶授權，不需手動建立／貼上金鑰，不需月費。報告保持開啟，登入視窗回傳授權碼後自動關閉。
- 使用電腦上 Codex、Claude Code、Gemini CLI 或 Ollama：收在「連接本機 AI 工具」，首次設定要求明示。助手、Mac 捷徑與手動配對不再是預設入口。
- 所有模型都先產生差異供審閱；使用者套用後才修改報告並重新編譯。套用時再次核對原始版本，避免覆蓋協作者的新修改。

## 已查核官方接法

| 路線 | 結論與限制 | 官方來源 |
|---|---|---|
| Chrome Prompt API／Gemini Nano | 真正本機模型，無帳戶或金鑰；首次下載、硬體與桌面 Chrome 限制；不是 Gemini 側邊欄。英文修復指令已實測，繁體中文潤飾尚未驗證。 | [Prompt API](https://developer.chrome.com/docs/ai/prompt-api) |
| OpenRouter OAuth + `openrouter/free` | 官方 PKCE 帳戶授權可直接回網站；只向免費模型路由送出請求，沒有付費備援。免費額度、供應商與可用性由個人帳戶／平台決定。 | [OAuth](https://openrouter.ai/docs/guides/overview/auth/oauth)、[Free router](https://openrouter.ai/docs/guides/routing/routers/free-router) |
| Sign in with ChatGPT | 官方已提供個人方案推論接法，符合資格的 Plus／Pro 可用。開源本機工具與公開託管網站有不同登記流程；公開網站需取得適用 client ID／核准。不能借用 Codex 的登記或把身分登入當推論授權。未替 Aztex 申請或宣稱已取得資格。 | [Quickstart](https://developers.openai.com/siwc/quickstart)、[OSS / remote hosting boundary](https://developers.openai.com/siwc/token-sharing-open-source)、[Client ID](https://developers.openai.com/siwc/request-client-id) |
| Gemini in Chrome／WebMCP | WebMCP 讓瀏覽器代理操作網站工具，不等於網站可直接呼叫側邊欄雲端推論。尚未找到適合所有訪客、可直接回傳修改的穩定官方側邊欄接法；不要求一般用戶開實驗旗標。 | [WebMCP](https://developer.chrome.com/docs/ai/webmcp) |
| WebLLM | 可作其他 WebGPU 瀏覽器的選用本機模型，但仍需首次下載權重。本輪沒有加入或實測，避免增加另一個未驗證的安裝入口。 | [WebLLM](https://webllm.mlc.ai/docs/user/basic_usage.html) |

## 資源與登入資訊

- 你的 Cloudflare 不代理 AI 請求、不保存 AI 登入資訊、不提供推論額度。既有 GitHub 登入／共編連線介紹服務沒有改動。
- Chrome 模型下載、RAM、推論由使用者裝置負擔。
- OpenRouter：瀏覽器直接向官方授權／推論端點請求；只有按下提出修改時才傳送來源文字、錯誤與檔案清單。OpenRouter 及所選模型供應商可接收這些內容，介面有明示。
- PKCE verifier 與隨機 state 只留在原報告分頁記憶體。回呼驗證 origin、popup source、state，或同源 BroadcastChannel 的隨機 state；一次交換一個授權碼。
- OpenRouter 的連接憑證僅存在本分頁 sessionStorage，8 小時後要求重新連接；刷新頁面可沿用。官方授權請求採一天有效、0.01 USD 上限；這是安全上限，不是購買，實際推論固定 `openrouter/free`。服務不會自動儲值或改用付費模型。
- 中斷連接會移除本地憑證；要撤銷官方金鑰可使用旁邊的 OpenRouter 授權管理連結。沒有伺服器保管長效登入，不能承諾永不重登。
- 回呼頁立即移除網址中的授權碼，禁止 referrer，Service Worker 不快取回呼。憑證不寫入 Git、Yjs、報告、IndexedDB 或 Aztex API。

## 實際測試與仍待驗證

- 真實 Chrome、合成資料測試：首次模型下載加舊格式失敗約 282 秒；舊 FIND 格式因小模型重抄原文不精確被拒絕。改用經範圍驗證的原始行號修補，暖機測試 17,333 ms 修正 `\\fra` → `\\frac`，沒有外部模型請求。
- 真實匿名工作區：建立報告、改成四行合成 LaTeX、編譯出現 Undefined control sequence、瀏覽器 AI 提出單行差異、審閱套用、重新編譯成功顯示 1/2 的 PDF。這是模型推論，不是規則修復；也不是所有報告都能修好的承諾。
- OpenRouter：真實點擊開啟官方註冊／登入頁，報告保留；取消連接會關閉彈窗且保留檔案。後續使用者登入並明確同意一天有效、0.01 USD 上限的授權。實測 Authorize → 自動返回原報告 → `openrouter/free` 真實推論 → 單行差異審閱 → 套用 → 成功 PDF。刷新同分頁後仍保持連接，不需再登入。測試期間沒有新增付款方式；沒有檢視帳戶先前是否已綁卡，因此不把這台帳戶當成所有新帳戶皆免綁卡的實測證明。
- 單元／整合驗證涵蓋行號修補、重疊／路徑拒絕、CRLF、PKCE、新 state、錯誤來源、重播、取消、個人額度錯誤、固定免費模型、分頁儲存與過期；完整結果見 validation。
- 其他電腦、實體手機、中文潤飾、長篇複雜報告與各家本機工具首次設定仍需分別驗收，不冒稱已全部測通。

驗證結果：完整前端 132 組／1,380 項通過，4 組／16 項上游略過；最後新增模型容量防護後，相關 3 組／23 項與 TypeScript 再驗證通過。

## 不綁卡替代方案查核

| 服務 | 免費／付款條件 | 首次連接與 Aztex 狀態 |
|---|---|---|
| Chrome Prompt API | 無帳戶、無卡、使用裝置運算；首次模型下載 | 已完成真實修正到 PDF，仍有桌面 Chrome 與硬體限制 |
| OpenRouter 免費模型 | [官方明示 `:free` 不需要購買點數](https://openrouter.ai/collections/free-models)，低用量免費路由有每日／每分鐘限制；一般 getting started 會引導付費點數，不能混為註冊必須綁卡 | 已完成官方 OAuth 與真實免費推論到 PDF；不需貼 key |
| Gemini API / AI Studio | [新帳戶從 Free Tier 開始](https://aistudio.google.com/docs/billing)，選定免費模型；部分帳戶／專案需[手機裝置驗證](https://aistudio.google.com/docs/verification)，升級 billing 才需要付款設定。免費內容可能用於改善 Google 產品 | 個人 Google 帳戶、首次取得 API key；新手一鍵 OAuth 連接未實作，不把既有 Gemini CLI 助手選項當作已完成瀏覽器直連 |
| Groq Free | [官方分開 Free 與付費 Developer](https://console.groq.com/docs/billing-faqs)，升級 Developer 才要求付款方式；模型別[免費限速](https://console.groq.com/docs/rate-limits) | 首次個人帳戶／API key；尚未完成 Aztex 直連驗收，不宣稱免 key 一鍵登入 |
| Puter | [User-Pays](https://developer.puter.com/pricing/) 是開發者不付費，使用者用自己的免費 allowance，超額自行加值；不是所有訪客永久無限免費 | 官方 SDK 可自動處理使用者登入、免手貼 key；沒有實測新帳戶綁卡條件或 Aztex 整合，暫不列主推薦 |

排除過時推薦：[GitHub Models 已於 2026-07-30 退役](https://docs.github.com/en/github-models)，不能再當成沿用 GitHub 登入的免費推論方案；[Cerebras 現在的註冊贈額需驗證付款方式](https://inference-docs.cerebras.ai/console/account-billing)，不符合免綁卡要求。

用詞修正：模型 NOTES 也可能只是解釋修正內容，標題改為「補充說明」，不再一律寫成「需要你自己處理的部分」。這次僅調整 en / zh-Hant 標題與驗收文件，推論／授權流程不變。

首頁「AI 工具」亦已同步免助手選項，能先連接 OpenRouter 再開報告，沿用相同分頁授權；選用助手不再於首頁預設展開。

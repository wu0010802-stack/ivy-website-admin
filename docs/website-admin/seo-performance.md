# 官網搜尋、GEO 與效能維護

## 交付範圍

此輪只修改本機官網程式，未部署、未開啟正式索引、未更動正式 CMS 或 Google 帳號。五校招生內容仍須園方確認。SEO 改善不等同已被收錄或取得特定排名。

### 搜尋與分享

- 首頁與五校共用 `usePageSeo`，SSR 輸出 title、description、canonical、OG／Twitter 分享圖與圖片 alt。
- JSON-LD（2026-11-11 更新）：首頁是機構、網站與五校 `Preschool`（沒有分校頁，節點掛在首頁五校區塊）；內頁是該頁、麵包屑，加精簡的機構與網站節點；入學頁另有 `FAQPage`（和頁面上同一份問答）；單篇消息是 `NewsArticle`。只引用已發布的名稱、地址、電話、社群、沿革年份與照片。不生成評論、招生年齡、營業時間、收費或地理座標。
- Sitemap 由與頁面相同的當前 release 建立，只列已發布 profile 的校區；沒有可靠發布時間，故不捏造 `lastmod`。
- CMS 既有的少數原型原文由 `publicCopy` 精確比對修正；園方自訂文案保持原樣，示意消息／活動及待補資料繼續明確標示。
- `/admin`、`/preview`、`/visit/manage` 使用 noindex 與 private/no-store，robots.txt 另外擋這三個與 `/api/`。預約頁（`/visit`、`/visit/<校>`）2026-11-11 起開放收錄（使用者裁定，取代 10-12 的 noindex）：照全站收錄開關、進 sitemap，`/visit/<校>` 是各校的搜尋入口。公開頁使用 no-cache，不增加 SWR／ISR／共享 HTML 快取。

### 圖片、影片與字型

原始素材保留。響應式圖片與影片衍生檔使用內容雜湊檔名及 immutable 快取；新增或更新母檔後重新產生，不覆寫相同 URL 的內容。

```sh
python3 scripts/optimize-site-images.py
python3 scripts/optimize-site-videos.py
python3 scripts/optimize-site-fonts.py
```

工具需要 Pillow、ffmpeg、fontTools 與 Brotli。影片順序執行、限制兩個執行緒；保留長度／比例，移除背景片音軌。兩個字型 WOFF2 與原 WOFF 字形完全相同，仍是既有子集；新 CMS 標題缺字問題仍需取得完整授權字型，不能用壓縮取代。

- 首頁與分校只 preload 自己首屏圖片，並與 `<img srcset/sizes>` 一致。
- 下方圖 lazy；影片進畫面才播放，離屏／背景暫停。首屏影片等待封面完成；省流量／慢速網路不自動播放。
- WebGL 模組靠近視窗才 import；省流量不啟動 WebGL，CSS 翻面仍可用。

### 量測管道

`NUXT_PUBLIC_TELEMETRY_ENABLED` 預設於 production 開啟、development 關閉，可明確設 false。尊重 DNT 與 Global Privacy Control。這條第一方量測管道本身不用 localStorage 識別碼，也不連外部分析服務；2026-11-11 起內容興趣統計在 sessionStorage 放一組分頁內的隨機代碼（關掉分頁就消失，見下）。

**跨次造訪的網站來源（2026-11-16 起，同一個開關）**：官網伺服器在訪客進站（整頁載入公開頁）時寫第一方 HttpOnly cookie `ivy_src`，記第一次進站與最後一次不是直接進站的來源代碼、活動代碼（utm_campaign）、日期，以及 OpenAI 的 `oppref` 與 Meta 的 `fbclid`；保存到最後一次造訪後 90 天，不存來源網址、query 原文或 IP。DNT／GPC 開著就不寫、已有的清掉。家長送出預約時後端把來源寫進預約（後台案件明細「網站來源」、招生統計「參觀預約」的「網站來源」表）。規則在 `web/shared/attribution-cookie.ts`、`backend/app/booking/attribution.py`，規格 `docs/specs/2026-11-16-cookie-features-design.md`。

**第三方分析（2026-11-12 起，選用、預設全關）**：GA4（`NUXT_PUBLIC_GA_MEASUREMENT_ID`，格式 `G-XXXXXXXXXX`）與 Meta Pixel（`NUXT_PUBLIC_META_PIXEL_ID`，純數字）。兩個 ID 都沒設（或格式不符）時，頁面不載任何外部腳本、公開頁 CSP 字串與沒有這個功能時一字不差；有設才由 `web/app/plugins/third-party-analytics.client.ts` 用 `createElement` 載入（不用 GTM、不用 inline script）、CSP 才放行該家網域，並會在訪客瀏覽器設第三方 cookie（GA 的 `_ga*`、Pixel 的 `_fbp`；網址帶 `fbclid` 時另有 `_fbc`，2027-01-01 起進站當下就先寫好，不等腳本載入）。規則：與第一方量測互相獨立（`NUXT_PUBLIC_TELEMETRY_ENABLED` 關掉不影響它們），但同樣尊重 DNT 與 Global Privacy Control；`/visit/manage`、`/admin`、`/preview` 完全不送事件（修改連結的識別碼在網址 hash；第一頁就是這些頁面時連腳本都不載入）；GA 的 `page_location` 自組為 origin＋pathname＋只留 `utm_*`、`gclid`、`gbraid`、`wbraid`、`gad_source`、`gad_campaignid`、`fbclid`，不帶 hash；Pixel 關閉自動設定；預約成功只在伺服器回 `confirmed` 時送 GA `generate_lead`、Pixel `Lead`，參數只有白名單的 `campus_key`、`entry`，2027-01-01 起另帶由預約收據算出、推不回原文的去重識別碼；同一個瀏覽器回報過的識別碼記在 localStorage 的 `ivy_reported_leads`（最多 10 筆），不重複回報。啟用步驟（要先發布隱私權政策）、GA 與 Meta 後台要關的自動功能見 `deploy/README.md`「GA4 與 Meta Pixel」。2026-11-15 加第三家：ChatGPT 廣告的 OpenAI 評估像素（`NUXT_PUBLIC_OPENAI_PIXEL_ID`，預設關），只在預約成功時送 `appointment_scheduled`，不送頁面瀏覽、不帶校區或個資；設了才放行 `bzrcdn.openai.com`／`bzr.openai.com`，並多三個第一方 cookie（`__oppref`、`__obref`、`__oaiq_consent`）；`/visit/manage`、`/admin`、`/preview` 同樣完全不送（進去前先暫停）。SDK 的「自動進階比對」（掃表單的 Email／電話、雜湊後送出）平台上關不掉，官網攔下它取設定檔的請求讓它維持關閉，CSP 也不放行 bzrcdn 的 `connect-src`。啟用步驟見 `deploy/README.md`「ChatGPT 廣告」。 2026-11-16 加第四家：LINE Tag（`NUXT_PUBLIC_LINE_TAG_ID`，UUID，預設關），送頁面瀏覽與預約成功的 `Conversion`，不帶個資、不開進階比對與跨網域同步；傳給 `lt.js` 的網址自己清洗（不帶 hash，query 只留歸因參數與 LINE 廣告點擊代碼）；設了才放行 `d.line-scdn.net`、`tag.flvcdn.net`（script）與 `tr.line.me`（img），`apm.yahoo.co.jp` 刻意不放行，並多第一方 cookie `__lt__cid`、`__lt__sid`；`/visit/manage`、`/admin`、`/preview` 同樣完全不送。啟用步驟與實測紀錄見 `deploy/README.md`「LINE Tag」。

**Google 的真實數據（2026-11-12 起，選用、預設關）**：後台「成效統計」可對照 Google 從 Chrome 使用者蒐集的真實速度（CrUX，`WEBSITE_CRUX_API_KEY`，放在「網站狀況」）與 Search Console 的搜尋成效（`WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON`、`WEBSITE_GOOGLE_SC_PROPERTY`，放在「怎麼來、怎麼逛」）。api 向 Google 唯讀查詢，結果只放程序記憶體快取（Search Console 6 小時、CrUX 12 小時），不存資料庫、不新增 Cookie。CrUX 是 28 天滾動、每週更新，口徑與上面第一方量測（自己量到的近 7～90 天）不同，兩邊不能直接相比；Search Console 約有 2–3 天延遲。設定步驟見 `deploy/README.md`「Google Search Console 與 CrUX」。

- `web-vitals` 標準版收集 LCP、INP、CLS；依 document 進入路徑及 mobile／desktop 分組，SPA 換頁不被誤認為新 CWV。
- `/api/telemetry` 僅接受固定公開頁型、五校 key、裝置分類、事件、指標數值及暫時隨機 UUID。拒絕多餘欄位、跨站來源、超大請求與超額事件，每程序每分鐘上限 600 次。
- 事件除了寫成 `website_telemetry` JSON 日誌，也會彙總存進資料庫：`page_view_daily`（日期、頁面、校區、裝置的瀏覽累計）、`web_vital_samples`（網頁速度樣本，保留 90 天，清理在 `backend/app/operations/traffic_service.py`）與去識別化的 `analytics_events`；都不存 IP 與 cookie。平台可能另外保存基礎 HTTP 存取日誌；這不在本程式事件欄位內。
- 內容興趣統計（2026-11-11）：`web/app/plugins/engagement.client.ts` 每秒量一次、只在分頁看得見而且一分鐘內有操作時累計，切到背景、換頁、關分頁時把這次瀏覽的累計值送到同一個 `/api/telemetry`（`event: "engagement"`，請求上限 4096 bytes），轉進 API 的 `/public/engagement`，以瀏覽代碼 upsert 進 `engagement_visits`（保留 90 天，清理在 `backend/app/operations/engagement_service.py`）。一列是一次頁面瀏覽：停留毫秒數、捲動深度、各區塊在畫面中央的停留（元件上的 `data-track-section`）、互動次數（`data-track-action`，只記打開）、消息代號、來源類別（搜尋／Facebook／LINE…，不存來源網址）與分頁內的暫時代碼。不寫 `website_telemetry` 日誌。後台在「數據 → 內容興趣」。同日第二輪：每筆多帶 `rev`（這次瀏覽的第幾次回報，後端用它擋掉晚到的舊回報）、`seq`（這次造訪的第幾頁）與 `campaign`（進站連結的 `utm_campaign`，只留小寫英數、底線、連字號 32 字內）；預約表單進度（`form_*`）、入學試算班別（`class_*`）、首頁點開的消息（`sn_`／`se_`／`sf_` 加內容代號）都記成互動代碼，後端各自彙總；時段用 `updated_at` 換成台北時間；各校實際預約數取 `analytics_events` 的 `request_created`，要有 `admissions.stats` 且在校區範圍內才回傳。新增區塊或互動時：在元件標代碼，並到 `admin/src/api/engagement.ts` 補中文名稱（沒有名稱的代碼後台不顯示）。
- 頁面與預約入口計數為 `page_view`／`visit_click`，不是唯一訪客或成功率。
- 電話／LINE 點擊沿用既有後端 analytics；`request_created`／`visit_confirmed`／`visit_completed` 仍只能由後端真實流程記錄。既有後台 funnel 可看這些計數。
- 新增 CWV 與 page_view 的檢視方式是下列日誌報表，尚未新增後台圖表。平台日誌保存期間依部署方案而定，需定期匯出相同期間資料；指標是客戶端觀測，不作財務或業務完成權威。

```sh
node scripts/summarize-web-vitals.mjs < exported-web-logs.jsonl
```

報表按 metric ID 去重後算 p75。目標：LCP ≤ 2500ms、INP ≤ 200ms、CLS ≤ 0.1；樣本數不足時不宣稱達標。不同裝置分開觀察，固定期間追蹤。

## 正式上線前需使用者完成的外部項目

1. 確認正式網域、DNS／TLS 與所有舊正式 URL。Railway 臨時網域目前仍保持 noindex；不同 hostname 轉址需知道正式網域後設定。
2. 園方在 CMS 審閱／發布五校最新資料；空白、範例與待補內容不應當成核定資訊。現有有用資訊由程式整理，不寫回正式 DB。
3. 正式網址與內容確認後，在部署環境設定下列值並重新驗證。此輪尚未執行：

```sh
# 設定值範本，正式網域須替換；不是目前已啟用狀態。
NUXT_PUBLIC_SITE_ORIGIN=https://正式網域
NUXT_PUBLIC_INDEXING_ENABLED=true
NUXT_PUBLIC_TELEMETRY_ENABLED=true
```

4. 用下列唯讀指令驗證正式站；驗證通過後，在本人 Search Console 帳號完成網域驗證、提交 `/sitemap.xml`、抽查首頁與 sitemap 內主要頁面的 URL 檢查。

```sh
node scripts/check-public-seo.mjs https://正式網域
```

5. 在 Bing Webmaster Tools 也驗證網域並提交 `/sitemap.xml`（可直接匯入 Search Console 的設定）：ChatGPT 搜尋與 Copilot 用的是 Bing 的索引，只做 Google 的話這兩個查不到。
6. 每校 Google 商家檔案由有權限的帳號核對名稱、地址、電話、時間及照片（名稱、地址、電話的寫法要和官網、各校粉專一致，AI 助理與地圖搜尋靠這個判斷是同一所學校）；網站連結設成各校的預約頁 `https://正式網域/visit/<校 key>`（義華 `yihua`、明華 `minghua`、崇德 `chongde`、國際 `international`、仁武 `renwu`；2026-11-11 起開放收錄，頁面有該校地址、電話與參觀方式）。不複製義華社群帳號到其他校。
7. 收錄後固定比較自然搜尋曝光／點擊、商家互動、校區瀏覽／聯絡與後端真實需求筆數。以相同日期範圍比較，不把不同口徑計數拼成精確轉換率。

## 五校內容待補表

| 校區 | 網址 key | 已可使用 | 尚待園方核定 |
| --- | --- | --- | --- |
| 義華 | yihua | 校名、行政區、地址、電話、既有介紹／巡覽、LINE | 年齡、班別、服務／接送／延托時間、當期名額與費用、實際課程案例 |
| 明華 | minghua | 校名、行政區、地址、電話、既有介紹 | 同上；專屬 LINE／FB、實拍巡覽 |
| 崇德 | chongde | 校名、行政區、地址、電話、既有介紹 | 同上；專屬 LINE／FB、實拍巡覽 |
| 國際 | international | 校名、行政區、地址、電話、既有介紹 | 同上；專屬 LINE／FB、實拍巡覽 |
| 仁武 | renwu | 校名、行政區、地址、電話、既有介紹 | 同上；專屬 LINE／FB、實拍巡覽 |

每項內容記錄核定人與確認日期，放入後台「五校介紹」（`/content/campus-profile`）編輯流程（FAQ 內容類型 2026-10-08 已刪除）。不要填推測數字。實際聯絡／參觀流程以各校目前 booking mode 為準，送出需求不等於預約成立。

GEO（讓 AI 助理答得出常春藤的事）以真實校區資訊、可讀 SSR、內部連結與實際教學案例為主，不寫虛構問答或大量近似關鍵字文章。`/llms.txt`（開放收錄後才提供）列一句話介紹、五校地址電話、各頁連結與入學頁同一份常見問題（2026-11-11）。AI 助理多半只讀 HTML 文字、不跑 JavaScript 也不一定讀 JSON-LD，所以最有用的仍是頁面上寫得出來的事實：目前學費、作息時間、交通車、課後延托、各校差異都沒有已發布內容，被問到只能答「請洽校區」。新聞原本維持 dialog；2026-09-26 使用者拍板開放獨立網址 `/news`、`/news/<id>`（示意消息 noindex、不進 sitemap），活動仍用 dialog。

參考：[Google AI 搜尋指引](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide)、[Core Web Vitals](https://web.dev/articles/vitals)、[Google 商家在地搜尋](https://support.google.com/business/answer/7091)。

## 2026-09-21 本機驗證紀錄

- Node 22.23.2：57 項 Vitest、Nuxt typecheck、正式 server build 通過。
- 7 項既有 Playwright SSR／404 測試通過；五校與首頁關閉 JavaScript 仍有內容。
- `check-public-seo.mjs` 驗證索引開啟／關閉、6 頁 metadata／JSON-LD／canonical、sitemap、私有頁 noindex。（2026-11-11 擴充成七頁，加查五校節點、常見問題、robots、llms.txt；見 README 同日段落。）
- 390px／1440px Chrome：無水平溢出、hydration error 或素材破圖；校區換頁、電話事件、手機影片選檔、day 延後下載、save-data 及 DNT 通過。
- 本機正式 live 模式後端不可達：首頁、校區、公開資料及 sitemap 均為 503；無 fixture fallback。事件格式、額外欄位、跨站、超大 payload 與 immutable 素材快取通過。
- `node --check app.js`、`python3 package_preview.py`、`git diff --check` 通過。vanilla 原始碼未變，preview 重打包結果一致。
- 同一台 Chrome、390／1440px、減少動態、首次首頁載入到 networkidle 的 resource transferSize 合計：修改前 1,167,582 bytes，修改後約 701,112／720,164 bytes。不含 HTML 主文件、捲動後資源與自動影片；期間另有使用者輪播修改，不將差值全歸因單一程式變更。不是正式站傳輸量或 CWV 保證。
- 新量測抓出既有 hero 動效初始化造成的手機版面位移約 0.30；已加入首次繪製前的幾何預留，保留無 JS／減少動態的靜態閱讀；高度低於 760px 的手機保留靜態首屏，避免轉場因內容放不下又退回造成跳動。回歸指令：`node scripts/check-layout-stability.mjs`。
- 截圖、網路摘要、layout-shift 診斷與本機 telemetry 日誌彙整在 `output/playwright/seo-performance/`。這些全部為本機測試樣本，不代表真實家長數據。

最後四視口首屏位移回歸通過：375×812 = 0.06666、390×844 = 0.08190、390×667 = 0.00023、1440×900 = 0.00022。此為本機冷載入實驗室樣本，不等於 CrUX／真實流量的 p75。

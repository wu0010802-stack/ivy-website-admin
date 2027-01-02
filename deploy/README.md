# Railway 官網部署

此專案與園務系統完全分離，使用獨立 PostgreSQL。

GitHub Actions 的 `main` 分支 CI/CD 設定與啟用步驟見 [CICD.md](./CICD.md)。2026-09 的部署紀錄（60 段）在 [docs/changelog/deploy-2026-09.md](../docs/changelog/deploy-2026-09.md)；之後每到新的月份，把上個月的日期段落移過去，參考章節（環境變數、初始化、公開資料同步等）留在本檔。`main` push 通過 CI 後會自動正式部署；下方保留手動部署與歷次快照紀錄。

Google OAuth 的 API 變數、公開 callback、管理員資格及 migration 順序見 [google-oauth.md](./google-oauth.md)。2026-09-24 起 API 每次啟動會自動 `alembic upgrade head`，合併進 `main` 的 migration 會在部署時套到正式 DB；撰寫規則與失敗行為見 [CICD.md](./CICD.md)。刪除或改寫既有資料的 migration，合併前仍要先手動備份。

- Railway project：`d606df61-445a-4e65-9c5f-7e94a0766572`（ivy-website-admin）
- environment：`cf5631c7-05b9-4f16-9358-c81d2650eb55`（production）
- web：`e0851ec5-3bc0-4b5c-9471-9d9131616c26`，`deploy/web.Dockerfile`
- api：`9124b9c0-4ddf-4445-bd2f-798b277f44ec`，`deploy/api.Dockerfile`
- 官網：<https://www.ivykidschool.com/>（2026-11-11 起；`https://ivykidschool.com/` 由 Cloudflare 301 過來）
- 後台：<https://www.ivykidschool.com/admin/>
- Railway 網址：<https://web-production-04caa.up.railway.app/>（部署 smoke 與過渡期使用，robots 全擋；轉址與收尾見 `docs/website-admin/migration-checklist.md`「切換後待辦」）

## 2027-01-02 全站品質檢查的修正（第一批 main `f9b2c0ba`、PR #211 main `b73c9cfc`；已部署）

內容見根目錄 README 2027-01-01 段落。沒有 migration、沒有新的環境變數，不需先備份；API 只多選填欄位與兩個端點。要回退可以直接切回上一個映像。

使用者同意後分兩次上線：

- **第一批**（恢復部署關卡、收緊 Meta 像素來源）：兩個提交先在 PR 分支上全綠，再把 main 快轉到 `f9b2c0ba`（[run 53220370057](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/53220370057)，第一次就全綠）。
- **PR #211**（其餘修正）：merge commit `b73c9cfc`（[run 53222560217](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/53222560217)）。**第一次有一項後端測試失敗，部署被擋下**：測試連續打到登入上限時剛好跨過 30 分鐘的計數整點。和這次的程式無關，只重跑那一組就通過並部署；測試改成不受執行時間影響（PR #214）。

正式站唯讀檢查（兩次部署前後同一支腳本，只發 GET、不登入、擋掉統計與第三方）：

- `/release.json` 的 base_commit 先後是 `f9b2c0ba`、`b73c9cfc`；`/api/website/v1/health` 正常；官網與後台 21 個網址的狀態碼、五校預約設定、公開內容種類都和部署前相同（`/news` 轉回首頁、`/anniversary` 是 404，後台關閉中）。
- 首頁、預約頁、義華校預約頁、關於頁、後台登入頁在 1440、390 沒有 JS 錯誤或水平溢出；SEO 檢查通過。
- 新行為在正式站確認：首頁五校選過學校就停住、沒選過照常輪播；各校預約頁標題帶校名；電話連結只有數字；極端日期回 422；`/活動分享` 一次轉到底；CSP 只放行 Meta 的兩個網址。
- **上線後要在後台做**：更新隱私權政策（等這一版上線才正確）、匯入 2027 年國定假日（以前匯入過、又要開週末場次的學校要再匯入一次）。
- **沒驗證**：登入正式後台；真的信箱與 LINE 收到的內容；iPhone、Safari、Firefox 實機。

## 2026-12-24 招生統計打開先看招生進度（PR #204，main `e8f568fb`；已部署）

內容見根目錄 README 2026-12-23 段落。沒有 migration、沒有新的環境變數，不需先備份；API 只多端點、欄位與選填參數。要回退可以直接切回上一個映像。

使用者同意後以 merge commit 合併。main 的 CI 與部署（[run 51389388282](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51389388282)）第一次就全綠，從開始到部署完成約 13 分鐘：後台 4,654 項、後端 6,543 項（另略過 4 項）、官網 2,700 項、端到端 330 項通過，0 失敗。標為正式時跑的 Codex 審查沒有意見；它在合併之後才跑完。

- **PR 的 CI 紅過兩次**（都是端到端，見 README）：手機在區域分析選里後標題被黏住的那一條蓋住，是這次改出來的，已修；素材庫那一支搶在發布之前換頁，是測試自己的問題，也修了。
- **正式站唯讀檢查**（部署前後同一支腳本，只發 GET、不登入）：`/release.json` 的 base_commit 是 `e8f568fb9af263d96b9d5c46ccab55e71b1d48c6`；`/api/website/v1/health` 正常；官網 15 個網址的狀態碼、五校預約方式、公開內容都和部署前相同（`/news` 轉回首頁、`/anniversary` 是 404，後台關閉中）。新端點 `/admin/admissions/progress`、`/progress/campuses` 部署前是 404、部署後沒登入回 401。
- 後台 161 個 JS、74 個 CSS 分塊都載得到，這次新增的六個字串都在，「孩子少，看不出來」與舊的月比說明不在了。登入頁與官網首頁在 1440、390 沒有 JS 錯誤或水平溢出。
- **換版時 API 短暫中斷**：約每 15 秒看一次，只有 01:14:28 那次連不上，下一次就恢復，和以前的部署一樣。
- **上線後會看到的差別**：招生統計預設看所有入學學年、近 30／90 天看參觀日、月比改同期；LINE 週報、月報的「預繳」改成那段期間收到的，第一份新格式的週報是 12/28（週一）。數字和以前不同不是資料變了。
- **沒驗證**：登入正式後台、用真實資料看過一遍；真的 LINE 群組收到的週報；iPhone、iPad、Safari 實機；實際的印表機。

## 2026-12-23 成效統計打開先看總覽（PR #202，main `fb44b36d`；已部署）

內容見根目錄 README 同日段落。沒有 migration、沒有新的環境變數，不需先備份；API 只多回傳欄位與一個選用的 `device` 參數。要回退可以直接切回上一個映像。

使用者同意後以 merge commit 合併。main 的 CI 與部署（[run 51288407184](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51288407184)）第一次就全綠，從開始到部署完成約 12 分鐘：後台 4,531 項、後端 6,444 項、官網 2,700 項、端到端 325 項通過，0 失敗。PR 的 CI 也是一次全綠，標為正式時跑的 Codex 審查沒有意見。

- **正式站唯讀檢查**（部署前後同一支腳本，只發 GET、不登入）：`/release.json` 的 base_commit 是 `fb44b36da9e404716c65a0783966915c1407f993`；`/api/website/v1/health` 正常；五校預約設定與公開內容和部署前相同；三支成效統計 API 沒登入都回 401。
- 後台 144 個 JS、65 個 CSS 分塊都載得到，這次新增的五個字串都在，舊分類「瀏覽與速度」不在了。登入頁桌機與手機的截圖和部署前相同。官網 13 個網址的狀態碼和部署前相同（`/news` 轉回首頁、`/anniversary` 是 404，後台關閉中）。
- **換版時 API 短暫中斷**：約每 15 秒看一次，只有 16:47:17 那次回 502，下一次就恢復，和以前的部署一樣。
- **上線後會看到的差別**：「和上一期比」改成算到同一個時刻，同一段期間的增減會和以前看到的不同，不是資料變了。
- **沒驗證**：登入正式後台、用真實資料看過一遍；iPhone、iPad、Safari 實機。

## 2026-12-23 後台 UI/UX 優化（PR #201，main `46be9582`；已部署）

內容見根目錄 README 同日段落。沒有 migration、沒有新的環境變數，不需先備份；API 只多回傳欄位。

使用者同意後以 merge commit 合併。main 的 CI 與部署（[run 51239283463](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51239283463)）第一次就全綠，從開始到部署完成約 10 分鐘：後台 4,467 項、後端 6,441 項、官網 2,700 項、端到端 323 項通過，0 失敗。

- **PR 的 CI 跑了三輪**：第一輪端到端有兩支紅（案件預覽在 1280、1440），原因是預覽頂端那一行的外框 44px 含 1px 底線、內側只有 43px，行高卻設 44px：macOS 的字型剛好在測試容許值內，CI 的 Linux 字型就超過。改成用排版置中，不靠行高撐滿。第二輪全綠。合併前複審再修三個問題（見 README），第三輪全綠才合併。
- **正式站唯讀檢查**（部署前後同一支腳本，只發 GET、不登入，擋掉統計與第三方）：`/release.json` 的 base_commit 是 `46be9582e877bc787d8822438f530acd0bfb6ac0`；`/api/website/v1/health` 與公開內容正常；五校預約設定和部署前相同；三支後台 API 沒登入都回 401；後台登入頁的截圖和部署前逐像素相同，143 個 JS、65 個 CSS 分塊都能載入，這次新增的四個字串都在。
- 官網 10 個網址在 1440、390 沒有 JS 錯誤、預期外的 4xx／5xx 或水平溢出（`/news` 轉回首頁、`/anniversary` 是 404，後台關閉中）。
- **換版時 API 短暫中斷**：每 15 秒看一次，只有 11:45:06 那次回 502，下一次就恢復。api 掛 volume，舊版要先停、新版才起；以前的部署也有同樣的短暫中斷。
- **沒驗證**：登入正式後台、用真實資料看過一遍；iPhone、iPad、Windows 實機。

## 2026-12-22 iPhone 與 Safari 不再白抓標題字型分片（PR #198，main `d36ae97a`；已部署）

內容見根目錄 README 同日段落。只重組字型 CSS，字型檔沒有變；沒有 migration，不需先備份。

使用者同意後以 merge commit 合併。PR 與 main 的 CI 全綠（端到端 319 項通過、48 項略過）；main 的 CI 與部署（[run 51071072718](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51071072718)）從開始到部署完成約 13 分鐘。

- **正式站前後對照**：同一支腳本部署前後各跑一次，WebKitGTK 2.52.6、390 寬。只發 GET，統計與第三方請求都擋掉。

| 頁面 | LINE Seed 下載量 | 掛上第二包後移動的文字框 |
|---|---|---|
| 首頁 | 160.3 → 52.1 KB | 19 → 0 |
| 環境 | 152.5 → 77.2 KB | 71 → 0 |
| 關於 | 147.9 → 72.6 KB | 120 → 0 |
| 特色教學 | 143.9 → 68.7 KB | 48 → 0 |
| 入學 | 148.0 → 72.7 KB | 88 → 0 |

- Chromium 的首頁與環境頁部署前後相同（52.1、77.2 KB），沒有重複下載。
- `/release.json` 的 base_commit 是 `d36ae97a0749562c2be5bdf6eb96c9c93f22ffc4`；`/api/website/v1/health` 與後台登入頁回 200；新的第二包 `lineseed-extended-f1f34ea85df0.css` 回 200。
- 官網 10 個網址在 1440、390 沒有 JS 錯誤與水平溢出，`/news` 轉回首頁、`/anniversary` 是 404（後台關閉中，預期如此），其他都是 200。首頁與環境頁的首屏截圖和部署前逐像素相同。
- **沒驗證**：iPhone 與 Safari 實機。

## 2026-12-22 更新 glob、minimatch、node-forge（PR #199，main `2e410b66`；已部署）

只動建置與測試用的套件，正式站輸出不含這三個套件；內容見根目錄 README 同日段落。沒有 migration，不需先備份。PR 與 main 的 CI 都是第一次就全綠（[run 51066866606](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51066866606)），從開始到部署完成約 16 分鐘。

- **更新前後的建置比對**：2,390 個檔案只有 5 個不同。4 個是建置編號、時間或頁面清單的排列順序（同一套套件連建兩次，順序也會變）；另一個是伺服器端 `nitro.mjs`，每次建置都會重寫編號與 2,074 筆檔案時間，更新前那份只留雜湊，沒有逐字比對。
- **正式站唯讀檢查**（只發 GET，不登入）：`/release.json` 的 base_commit 是 `2e410b6615260c0d692c266313dfb093e097b163`；官網 9 頁在 1440、390 沒有 JS 錯誤、4xx／5xx 或水平溢出；後台登入頁正常，137 個 JS 分塊都能載入；api 啟動紀錄沒有錯誤。
- GitHub 上這三個套件的警告已關閉；#188、#167 由這個 PR 取代，已自動關閉。

## 2026-12-22 修掉兩支會偶發失敗的測試（PR #197，main `d6ea3a10`；已部署）

只改測試與文件，內容見根目錄 README 同日段落。沒有 migration，不需先備份。PR 與 main 的 CI 都是第一次就全綠（[run 51027182837](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51027182837)），從開始到部署完成約 12 分鐘。

- **正式站唯讀檢查**（只發 GET，不登入）：`/release.json` 的 base_commit 是 `d6ea3a105a3bfc24beb02e251415a2b4b5fdd79f`；官網 9 頁在 1440、390 沒有 JS 錯誤、4xx／5xx 或水平溢出；後台登入頁正常，137 個 JS 分塊都能載入；api 啟動紀錄沒有錯誤。
- 檢查時首頁逾時過一次：伺服器紀錄那段時間沒有錯誤、最慢 0.42 秒，也找不到逾時的那次請求；之後重開一百多頁沒有再發生。判斷在檢查用的電腦，確切原因沒有查到。

## 2026-12-22 後台開發工具 Vite 8.3.5 → 8.4.4（PR #185，main `967d3d46`；已部署）

修補 GHSA-p4f5-76q4-ffq7（只影響對外開放的 Vite 開發伺服器，正式站不受影響）。只動 `admin/package.json` 與 lockfile，沒有 migration，不需先備份。

PR 原本紅在 `web` 的弱點檢查：那次 CI 跑在 12/17，當時 `web/` 還是舊版 Vite；併入最新 main 後通過。使用者同意後以 merge commit 合併。main 的 CI 與部署在 [run 51010174461](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51010174461)。

途中有兩次紅燈，都和這次更新無關，各重跑一次後通過：

- PR 端到端：環境頁「捲動模組晚到」（`#care`、手機 Safari）的準備步驟差 5px。
- main 後端第 2 組：`test_update_group_settings_persists_and_audits` 查兩筆稽核沒有排序就取第一筆，順序不保證；部署因此先被擋下。

兩支測試的原因與修法見根目錄 README 同日「兩支會偶發失敗的測試」。

- **建置比對**：CSS 與檔案清單完全相同，JS 少 11 KB；登入頁 1440、390 截圖沒有差異。
- **正式站唯讀檢查**（只發 GET，不登入）：`/release.json` 的 base_commit 是 `967d3d4637d10a3f349ccee590e0937b9071ceaf`；後台登入頁正常，137 個 JS 分塊都能載入；官網 9 頁在 1440、390 沒有 JS 錯誤、4xx／5xx 或水平溢出；api 啟動後定期工作 `failed_steps=[]`。
- **沒驗證**：登入後的後台只在 CI 端到端測過，正式站沒有登入操作。

## 2026-12-22 環境頁換照：7 處換新，其餘 7 張只調色（PR #195，main `5e5d0ef1`；已部署）

內容見根目錄 README 同日段落，出處與裁法在 DESIGN.md「環境頁換照」。

使用者看過本機預覽與換照前後對照後同意上線。原本的 PR #191 兩輪 CI 都全綠，但等待時 main 先後合併了 #190、#192，README 與 DESIGN.md 開頭一直衝突，改由照片與程式完全相同的 #195 接到最新 main。PR 的 CI（[run 51000932401](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51000932401)）全綠，以 merge commit 合併成 `5e5d0ef1`。main 的 CI 與部署（[run 51003987743](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/51003987743)）全綠。沒有 migration，不需先備份正式庫。

- **推之前**：接到最新 main 後 web 單元測試 176 檔 2,691 項與 typecheck 通過；admin 環境頁相關 58 項與 typecheck 是在前一版 main 上跑的，最新 main 由 CI 全套重跑。135 個新圖檔都確認沒有 EXIF、GPS。
- **正式站唯讀檢查**（只發 GET；統計、錯誤回報與第三方請求在瀏覽器裡擋掉）：
  - `/release.json` 是 `5e5d0ef1`；首頁、關於、特色教學、預約頁、API health 與後台登入頁都是 200。
  - `/environment` 的 HTML 有全部 7 處新替代文字，舊的一處都沒有；首屏圖檔是新的。
  - 桌機 1440、手機 390 各 14 張照片都沒有壞圖，也沒有載入失敗、程式錯誤與水平溢出；換掉的 7 處都在兩種尺寸上看過截圖。
- **沒驗證**：iPhone 實機。

## 2026-12-22 全站檢查：選校斷線整頁空白、招生年級低一班、環境頁推走章節等 15 項（PR #192，main `3ded665a`；已部署）

內容見根目錄 README 同日段落。沒有 migration，不需先備份。

使用者同意後以 merge commit 合併。PR 與 main 的 CI 全綠（PR 端到端 319 項通過、48 項略過）；main 的 CI 與部署（[run 50999691407](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/50999691407)）從開始到部署完成約 12 分鐘。

- **正式站唯讀檢查**（只發 GET；統計與第三方請求在瀏覽器裡擋掉，場次用假資料）。同一支腳本部署前後各跑一次，下列前四項部署前都重現得到，部署後全部通過：
  - 選校時斷線：原本頁首、表單、頁尾都消失，現在留著，恢復後看得到場次月曆（1440、390）。
  - 環境頁捲動腳本晚到：`#care`、`#meals` 原本被推走 945、1,695px，現在留在原位。
  - 關閉中的最新消息：原本每頁原始碼都有全文，現在 8 頁都沒有。
  - 內頁都帶 `Cache-Control: no-cache, max-age=0`；預約頁無 JS 備援文案已換成新的。
  - `/release.json` 的 base_commit 是 `3ded665ae10b09cd09f006fb621dacae8604c78e`；`/api/website/v1/health` 與後台登入頁回 200。
  - 9 個頁面在 1440、390 都沒有 JS 錯誤、4xx／5xx 或水平溢出；api 啟動紀錄沒有錯誤。
- **沒驗證**：iOS 實機；後台那五項在正式站沒有登入操作過（本機真後端與 CI 端到端有驗）；API 卡住時的 0.8 秒退回只在本機驗過。

## 2026-12-22 優化盤點第二批：機器人驗證提示、標題字型重切、兩張首屏照片、Facebook 授權到期提醒（PR #189，main `aed424ec`；已部署）

內容見根目錄 README 同日段落。沒有 migration，不需先備份。

使用者說「把優先級高的先處理掉」，PR 開好後說「幫我併入正式站」。PR 第一次 CI 只有後端第 1 組紅在 pip-audit（Pillow 13.0.0 的新公告 CVE-2026-137940，沒有修正版，和改動無關），使用者同意後放行那一則（2027-03-22 到期），第二次全綠，以 merge commit 合併成 `aed424ec`。main 的 CI 與部署（[run 50969272920](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/50969272920)）：web、admin、後端三組、Deploy 全部成功，從開始到部署完成約 12 分鐘。

- **正式站唯讀檢查**（只發 GET；統計、錯誤回報與第三方請求在瀏覽器裡擋掉，場次用假資料）：
  - `/release.json` 的 base_commit 是 `aed424ecf0179fe437492a8f41b6c5b473fe4e5a`，snapshot `2d76e40fda8c…`。
  - 首頁、`/visit/yihua`、`/api/website/v1/health`、`/api/public-site`、`https://admin.ivykidschool.com/admin/login` 都回 200；系統狀態 API 未登入回 401。
  - 無頭 Chrome 開 8 個頁面（手機 390）加首頁與 `/visit/yihua` 桌機，沒有 JS 錯誤、沒有 4xx／5xx；預約表單、驗證區與月曆都在。
  - 同一支腳本在部署前後各跑一次，手機整頁捲完的標題字型：`/environment` 310→77 KB、`/about` 223→73 KB、`/privacy` 346→72 KB；`/about`、`/admission` 首屏照片從 1200w 變 800w。
  - api 啟動後定期工作 `failed_steps=[]`，部署期間沒有 5xx；警告只有既有的門牌、評鑑 ConnectTimeout。粉專同步第一輪後沒有「Facebook 授權：…查不到」的警告。
- **沒驗證**：
  - 系統狀態「粉專貼文同步」那一列實際寫的到期日（應為 2027/02/24），要總管理者登入看。
  - 真的 Turnstile 驗證失敗時的畫面、iOS 實機。
- **順帶看到、之前就有**：桌機首頁捲到拍立得時，`paperPrints.ts` 的 `baselineIn` 用「永」這個參考字量字身高度，會為了一個字多抓一片約 42 KB 的字型（舊版也是）。換成首屏字型裡已有的字就不用抓，留到下次改官網時一起做。

## 2026-12-21 優化盤點第一批：首屏關鍵字字型、後端測試分組、vite 重大公告、Actions 釘版測試（PR #187，main `ae6ee789`；已部署）

內容見根目錄 README 同日段落。

使用者問「哪裡可以優化」，看完盤點說先做前四項，之後說「幫我合併進 main 並部署」（中途提到 staging，但這個專案只有 main → 正式站一條部署路，沒有 staging 環境）。PR 的 CI（[run 50750713619](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/50750713619)）全綠，以 merge commit 合併成 `ae6ee789`。main 的 CI 與部署（[run 50753080549](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/50753080549)）全綠。沒有 migration，不需先備份正式庫。

- **推之前**：後端全套 6322 通過（唯一失敗是 sparse worktree 沒簽出 `docs/`，補上後過）、新分組第 1 組 2108 通過；web `typecheck` 過、單元測試 2642 通過；`deploy/tests` 48 通過。
- **部署流程變快**：從 run 開始到部署完成 13 分 22 秒 → 11 分 31 秒；開始部署的時間點 9 分 32 秒 → 7 分 56 秒。後端三組 job 9:27／5:55／6:30 → 6:49／6:05／7:52（pytest 300／400／280 秒，同一份分組在 CI 上的耗時會浮動）。現在部署前等的最長兩段是後端第 3 組 7:52 和 Frontend (admin) 7:37，兩者差不多，再要快就得兩邊一起處理。
- **正式站唯讀檢查**（只發 GET；統計、錯誤回報與第三方請求在瀏覽器裡擋掉）：
  - `/release.json` 的 base_commit 是 `ae6ee78980dc01f900db098aa72fd33b47ffd920`，snapshot `9ab339fbae30…`。
  - 首頁、`/about`、`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 都回 200。
  - 首頁 HTML 預載 `lineseed-bd-critical-a28861d5c159.woff2` 與 `lineseed-eb-critical-f527370fe2d8.woff2`，inline CSS 有 800 的 critical 宣告。
  - 無頭 Chrome（本機網路、無快取）桌機 1440 與手機 390 各三輪：關鍵字換成 800 的時間點都落在首次繪製前後一個取樣間隔（50 ms）內（首次繪製 384–1708 ms）。修正前同一支腳本量到首次繪製後約 0.6 秒才換（約 0.8 秒時寬度 197.3 → 189.5 px）。
- **沒驗證**：慢速手機網路與 iOS Safari 實機（`font-display:swap`，字型比首次繪製晚到時仍會換一下）；Dependabot #185、#186 還要 rebase 到新 main 才會轉綠。

## 2026-12-16 Codex 後台查核：批次標記、休假日、結算紀錄四項（PR #181，main `402860e2`；已部署）

內容見根目錄 README 同日段落。另 7 項只開 issue（#174–#180），沒改程式。

使用者說「PR #181 要合併進 main」。開 PR 後 #172 先上線，兩邊 README 頂部衝突，PR 的 CI 沒有觸發；把 main 併回分支（`188c0c1d`）後，PR 的 CI（[run 49821300769](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/49821300769)）全綠，以 merge commit 合併成 `402860e2`。main 的 CI 與部署（[run 49826609544](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/49826609544)）全綠。沒有 migration，不需先備份正式庫。

- **推之前**：
  - admin：`npm run typecheck` 過；全套 225 檔 4097 項通過（1 項條件式略過）；併回 main 後改到的 5 個測試檔 98 項全過。
  - 後端：和場次、休假、停課相關的 44 個測試檔 1164 項通過（獨立測試庫）；ruff 通過。
  - `npm run contract:check` 一致。
  - 正式庫唯讀查詢（使用者用 `!` 跑）：未來沒有休假日仍開放的場次，也沒有同時段兩場開放。
- **正式站唯讀檢查**（只發 GET）：
  - `/release.json` 的 base_commit 是 `402860e20414682d5ad0dc2dbcddbe557a096419`，snapshot `001e52699239…`。
  - 首頁、`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 都回 200。
  - 後台 `notify-*.js` 有「這天設了整天休假，請先取消休假」；`RosterTab-*.js` 有「已經有結算紀錄，要用現在算出來的數字覆蓋嗎」。
- **沒驗證**：登入後的畫面沒在正式站看；後端 `SLOT_DAY_OFF` 要登入才打得到，只靠測試驗證。

## 2026-12-16 成效統計與參觀預約：四個會讓人看錯的標示＋兩個 CI 修正（PR #172，main `ad567cc9`；已部署）

內容見根目錄 README 同日段落。

使用者說「PR #172 併進 main」。PR 第一次 CI（[run 49797041213](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/49797041213)）有兩項紅，都和這次的修改無關，但會讓每個分支都紅：
- 後端：oppref 樣本時間戳過了 30 天。
- web：npm audit 閘門擋下 semver 公告。

同一個 PR 另兩個 commit 修掉後，第二次（[run 49800534036](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/49800534036)）全綠，以 merge commit 合併成 `ad567cc9`。main 的 [run 49806749543](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/49806749543) 第一次就全部成功：web、admin、後端三組、E2E、Deploy。沒有 migration。

- **推之前**：
  - admin：`npm run typecheck` 過；改到的五個測試檔 119 項全過。
  - admin 全套：本機負載平均 45，兩輪各有一批 5 秒逾時（名單不同，都不是改到的檔）。失敗檔放寬到 60 秒重跑，18 檔 469 項全過。
  - 後端 `test_cookie_features_20261116.py`：在獨立測試庫跑，28 項全過。
  - `deploy/npm_audit_gate.py`：web、admin 在本機都通過。
- **正式站唯讀檢查**（只發 GET）：
  - `/release.json` 的 base_commit 是 `ad567cc92c16db1b570691b16dcbae06bc22d41c`，snapshot `8fa7bd298ccc…`。
  - 首頁、`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 都回 200。
  - 後台 `AnalyticsView-*.js` 有「不分裝置」「上面的裝置篩選不套用在這張表」「兩邊不計入的條件相同」，沒有「流失最多」，也沒有舊的「不要追蹤」說法。
  - `AdmissionsStatsView-*.js` 有「取消率看「預約結果」」，沒有「官網需求取消率」。
- **沒驗證**：登入後的畫面（桌機與手機）沒在正式站看，特別是手機上「實際預約（不分裝置）」表頭的斷行。

## 2026-12-08 bug 審查與修正（PR #170，main `90e5af11`；已部署）

內容見根目錄 README 同日段落。

使用者說「幫我併入main」後把 PR #170 轉成正式 PR。PR 的 CI（[run 48260255023](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/48260255023)）全綠後以 merge commit 合併成 `90e5af11`。main 的 [run 48262888820](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/48262888820) 第一次就全部成功：web、admin、後端三組、Deploy（08:47:40–08:51:17 UTC）、E2E。沒有 migration、沒改環境變數。

- **推之前**：後端全套 6326 passed；後台 typecheck、vitest 225 檔 4092 passed、1 skipped；官網 typecheck、vitest 173 檔 2642 passed；`npm run contract:check` 一致。每條修正都先寫會失敗的測試再改。
- **正式站唯讀檢查**（只發 GET）：`/release.json` 的 base_commit 是 `90e5af11686614b9b7eb961ea97366ff5a29092c`、snapshot `c1d6fba93532…`；首頁、`/visit/yihua`、`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 回 200。
- **沒驗證**：LIFF 綁定、通知型訊息（PNP）與圖文選單的修正只用模擬的 LINE 測過，正式站這幾項還沒開；登入後的後台畫面沒在正式站看；E2E 只在 CI 跑。

## 2026-12-08 首屏影片：桌機不再因 Chrome 低估頻寬而不播（PR #169，main `a0f3441d`；已部署）

內容見根目錄 README 同日段落。

使用者說「部署」後開 PR #169（分支 `fix/…` 不在 push 觸發清單，只跑 PR 那組，沒有被取消的問題）。PR 的 CI（[run 48017271772](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/48017271772)）全綠後合併成 `a0f3441d`。main 的 [run 48019810779](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/48019810779) 第一次 Backend (3/3) 失敗、Deploy 被略過：`tests/test_line_oauth.py::test_line_login_is_not_blocked_by_the_password_lock` 預期 429 拿到 200。該片的進度行在 08:30:01.86 UTC 出現，正好跨過帳號額度 300 秒窗口的交界（`LOGIN_WINDOW_SECONDS`，滑動窗口加權近似），10 次錯誤登入被拆到兩個窗口、加權後不到 10 次，跟這次的前台改動無關（同一份程式碼在 PR 那輪是過的）。`gh run rerun 48019810779 --failed` 後 attempt 2 全部成功含 Deploy。只改前台，沒有 migration、沒改環境變數。

- **推之前**：`npm --prefix web run typecheck`、`npm run test:website`（173 檔 2641 項）；本機 dev server、全新啟動的有頭 Chrome 看過 1440×900 與 390×844。
- **正式站唯讀檢查**（只發 GET、站外請求全擋）：`/release.json` 的 base_commit 是 `a0f3441df4cee40f845a1afbc9987ea63582718c`、snapshot `6c477034fae0…`；首頁、`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 回 200。Playwright 每次重新啟動 Chrome、不覆寫 `navigator.connection.downlink`（讀到 1.5–1.75）載入首頁 1440×900 五次：五次都掛上 `hero-desktop-av1` 並連續播放（9 秒時 currentTime 8.0–8.4、掉格 0–3）。修正前同樣條件五次有四次沒掛上影片。
- **沒驗證**：使用者自己的電腦與 Edge；手機與 `/anniversary` 開場影片的同一門檻沒動。
- **偶發測試**：上面那個跨窗口交界的帳號鎖測試沒修（低頻、只影響 CI 重跑），再遇到照樣 `--failed` 重跑。

## 2026-12-08 區域分析加比上月、去年同月、前一年，頁首改寫資料實際的月份（PR #168，main `79e365ba`；已部署）

內容見根目錄 README 2026-12-07 段落。

使用者說「部署」後開 PR #168。PR 的 CI（[run 47832788627](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/47832788627)）全綠，但同分支的 push run 被取消、PR 卡在 BLOCKED；`gh run rerun 47832741593` 重跑通過後合併成 `79e365ba`（[run 47933455568](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/47933455568)）：web、admin、後端三組、E2E、Deploy 全部成功。沒有 migration、沒改環境變數。

- **推之前**：後端全套 6302 passed、1 skipped；後台 typecheck、build、vitest 224 檔 4081 passed；`npm run contract:check` 一致；本機後端＋後台 dev server 以 Playwright 看過 1440×900 與 390×844。
- **正式站唯讀檢查**：`/release.json` 的 base_commit 是 `79e365ba3afa4fc491857b3967063b4f57c15a32`、snapshot `3ba899c4b54e…`；`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 回 200；後台程式檔 `assets/areaFormat-DLSDffiV.js` 裡有「的還沒公布」「上次查來源」「2–5 歲的人數」「比前一年」。
- **沒驗證**：登入後的實際畫面；正式庫有沒有 115-09 的年齡資料（沒有的話「比上月」要等下一期進來）；每天查來源要等背景同步跑過才看得到 `population_checked_at` 更新。

## 2026-12-07 預約頁不寫剩餘場數／組數＋web 相依套件修補版（PR #166，main `1f16ea1c`；已部署）

內容見根目錄 README 同日段落。

使用者說「部署」後開 PR #166。第一次 CI（[run 47780665989](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/47780665989)）Frontend (web) 在 npm audit 閘門失敗：12/1–12/4 的新公告 26 則（tar 21 則、cross-spawn 3 則、ws、terser），`gh api /advisories/<GHSA>` 查過都沒撤回，跟畫面改動無關、任何 PR 都會紅。同一個 PR 補 `b2f4003a` 升修補版（放行清單沒動），[run 47783855828](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/47783855828) 全綠後合併成 `1f16ea1c`（[run 47786406152](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/47786406152)）：web、admin、後端三組、E2E、Deploy 全部成功。只改前台與 web 的鎖檔，沒有 migration、沒有改 API。

- **推之前**：web typecheck、`npm run test:website`（173 檔 2640 項）、`python3 deploy/npm_audit_gate.py --project web` 通過；`nuxt build` 後啟動，`/`、`/visit/yihua`、`/visit/manage`、`/about` 200，`.output` 裡沒有 tar、ws、cross-spawn、terser；dev server 接假的場次 API，Playwright 看過 1440×900 與 390×844 的預約頁、改期頁。
- **正式站唯讀檢查**（只發 GET、站外請求全擋、不送表單）：`https://www.ivykidschool.com/release.json` 的 base_commit 是 `1f16ea1c184c6ea26761bc8271baf109e7eea1f3`、snapshot `555b7fab30a0…`；`/api/website/v1/health`、首頁、`/visit/yihua`、`https://admin.ivykidschool.com/admin/login` 都回 200。Playwright 載入 `/visit/yihua`（1440×900、390×844）選 12/9：開放的日子只有數字，aria-label 是「2026/12/9（週三），可預約」，場次列只有「下午場 14:30–15:00」，沒有「N 場」「尚可預約」。
- **沒驗證**：正式站的改期頁（要有真的修改連結，沒有去拿）；iOS 實機。

## 2026-11-30 入學頁尿布、過敏問答與新生準備叮嚀改寫（main `b5df175c`、`61457198`；已部署）

內容見根目錄 README 同日段落。

使用者說「部署」後直接推 main：`b5df175c`（[run 46352191328](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46352191328)）；使用者接著要求拿掉「老師會轉告廚房」，`61457198`（[run 46352330112](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46352330112)）排在後面。兩次 web、admin、後端三組、E2E、Deploy 全部成功。只改前台文案與測試 fixture：沒有 migration、沒動 API、沒改 Railway 變數，不需要備份。

- **推之前**：web typecheck、`npm run test:website`（172 檔 2635 項）、後端 `test_admission_content.py`＋`test_media_slots.py`（37 項，用臨時測試庫，已刪）；第二次只跑入學問答相關 3 檔 89 項。
- **正式站唯讀檢查**（只發 GET）：`release.json` base_commit `61457198d058…`；health、首頁、後台登入頁 200；/admission 新字句「想家的時候可以告訴老師」「幾套替換衣物」「請直接向校區確認」都有，「第二個媽咪」「老師會轉告廚房」「請先告訴我們」0 次。
- **沒驗證**：手機與桌機畫面截圖（只改文字）；過敏與尿布的實際做法待園方確認。

## 2026-11-29 後台使用小技巧加圖文教學：讓學校的 LINE 群組收到參觀通知（PR #161，main `b0ff4ce4`；已部署）

內容見根目錄 README 同日段落；版型與示意圖的規則在 `DESIGN.md`「後台：使用小技巧頁」。

使用者 11-29 看完本機預覽、追加「把這個 LINE 的文字高亮」後說「部署」。[PR #161](https://github.com/wu0010802-stack/ivy-website-admin/pull/161) 以 merge commit 合併為 `b0ff4ce4`（台北 11-30 00:33）；[main CI/CD 46284710875](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46284710875) 全部成功（web、admin、後端三組、E2E、Deploy，台北 01:15 跑完）。只動後台與截圖腳本：沒有 migration、沒動後端與 API，不需要備份；沒有改任何 Railway 變數。部署後直接生效，不用設定。

- **合併前**：當晚五個 PR 排隊上線（#159、#160、#162、#163、#161），和其他 session 約好順序，#161 排在 #162 後面。併了兩次 main（先 #159＋#160，README 頂部衝突一次；再 #162，沒有衝突），每次併完本機重跑 admin typecheck 與相關單元測試（274 passed；59＋36 passed）。最後一輪 pull_request 組（run 46280773860）與重跑的 push 組（run 46280768737，原本被並行規則取消）都全綠才合併。合併前 #163 先進了 main：本機試併沒有衝突，typecheck 與 134 個相關測試通過，沒有再推一輪 CI；main 的 run 是在 #163 的部署跑完後才開始的。
- **正式站唯讀檢查**（只發 GET、不登入、不送表單）：
  - `https://www.ivykidschool.com/release.json` 的 base_commit 是 `b0ff4ce4ce55f7e5f15b390b6434707eef7a6da4`、snapshot `5d581c827741…`；`/api/website/v1/health`、首頁、`https://admin.ivykidschool.com/admin/login` 都回 200。
  - 後台已上線的 `TipsView` 檔案裡找得到「圖文教學」「讓學校的 LINE 群組收到參觀通知」「LINE 畫面示意」`tip__guide-step`、`is-highlight`、`line-hq-group`；`LineNotificationsView` 找得到「看圖文教學」與 `tip-line-group-setup`。
  - 八張教學圖（`line-guide-invite／refresh／code／paste／switches／assign／test／card`）都回 200、`image/webp`。
- **沒驗證**：登入後的實際畫面與點擊（要本人帳號）；LINE 那四張是示意圖，沒有和真的 LINE 畫面對照；iOS 實機。

## 2026-11-29 後台「成效統計」只給總管理者（PR #163，main `55f16e9a`；已部署）

- 新 capability `analytics.site`（只給 super_admin）。成效統計頁七支 API（`/admin/analytics/traffic`、`engagement`、`monthly`、`health`、`not-found`、`crawlers`、`contact-hours`）其他角色改回 403；側欄入口與路由守衛跟著它。`/auth/me` 的 `effective_capabilities` 總管理者多這一項。
- 沒有 migration、沒有新變數、沒有依賴檔變動，沒有備份。回退可直接切回上一個映像（其他角色會重新看得到成效統計）。
- 部署後檢查：CI 與 Deploy Railway production 全綠；正式站 `/api/website/v1/health` ok；正式站後台打包的成效統計項目帶 `capability:analytics.site`。**沒驗**：用分校帳號實際登入看 403 與側欄不出現（只有本機與 CI 測試）。

## 2026-11-29 廣告名單改版、廣告成效加 Meta 活動的花費與成效（PR #162，main `8898d223`；已部署）

規格 `docs/specs/2026-11-29-meta-ad-campaigns-design.md`（Meta 活動）與 `docs/specs/2026-11-26-meta-lead-inbox-design.md` §6.1（廣告名單）。內容見根目錄 README 同日兩段。

業主 11-29 說「部署」，兩個功能合在一個 PR。[PR #162](https://github.com/wu0010802-stack/ivy-website-admin/pull/162) 以 merge commit 合併為 `8898d223`（台北 11-29 23:50）；[main CI/CD 46280632562](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46280632562) 全部成功（web、admin、後端三組、E2E、Deploy；Deploy 於台北 11-30 00:01 完成）。沒有事先備份（migration 只新增三張空表）。

- **合併前**：同一晚另有 #159、#160 排在前面（各 session 約好誰先綠誰先合、每次等前一個的 Deploy 跑完）。#162 併了三次 main：#159（README 頂部）、#160 與 #159 的部署紀錄（DESIGN.md、deploy/README.md 頂部）、#160 的部署紀錄（README.md、deploy/README.md 頂部），都只是日期段落的文字衝突、兩邊都留；每次都重跑受影響的後台測試，最後一次（`43f00a9d`）等 PR 組 CI 全綠（含後端三組與 E2E）才合併。最後那次是純文件的合併，推送組 CI 沒被觸發，所以不用重跑被取消的那一組。
- **正式站唯讀檢查**（只發 GET、不登入、不送表單）：
  - `https://www.ivykidschool.com/release.json` 的 base_commit 是 `8898d223c8ec627d…`、snapshot `b3cd41eb2af0840c`；`/api/website/v1/health`、首頁、`https://admin.ivykidschool.com/admin/login` 都回 200。
  - 後台網域上 `GET /api/website/v1/admin/admissions/meta-campaigns` 未登入回 401（不存在的路徑回 404），新路由已掛上。
  - 後台已上線的檔案裡找得到新畫面的字：`MetaLeadsView`「自動同步・上次」「新名單都處理完了」，`AdmissionsStatsView`「Meta 活動」「每小時更新」「連結點擊」「已改成自動抓」。
  - api 啟動紀錄：`Running upgrade a4d7e1c9b352 -> b9e4c7a2d615`、`Database schema ready: b9e4c7a2d615`、`Application startup complete`。部署後的紀錄裡沒有「Meta 廣告 … 花費讀取失敗」的警告，也沒有長得像權杖的字串。
- **沒驗證**：登入後的實際畫面（當時瀏覽器外掛沒連上，要本人看）；第一次同步有沒有把活動寫進資料庫只由「沒有失敗警告」推定，沒有查正式庫（`select account_id, last_success_at, last_error, token_data_access_expires_at from meta_ad_accounts;`）。
- **順帶看到、與這次無關**：api 啟動時門牌資料同步（`geo/sync.py` 的 `sync_doorplates`）連外逾時，記了一段 `httpcore.ConnectTimeout` 的 traceback；那個迴圈自己會重試。

- **migration `b9e4c7a2d615`**（parent `a4d7e1c9b352`）只新增 `meta_ad_accounts`、`meta_ad_campaigns`、`meta_ad_campaign_days` 三張空表，不改、不刪既有資料，不需要事先備份；舊版程式不讀不寫這三張表，可直接回退。
- **Railway api 的兩個變數**（兩個都設才啟用；只設一個當成沒設，不會擋啟動）。**2026-11-29 22:15 兩個都已設**，用 `--skip-deploys`，沒有觸發部署（當時線上那一版不讀這兩個變數，23:58 這次部署起生效）；權杖由業主複製、剪貼簿監看程式驗證後直接存進 Railway，沒有經過對話或落地成檔案：
  - `WEBSITE_META_ADS_ACCESS_TOKEN`：用戶權杖，要有 `ads_read`。**不是** `WEBSITE_FACEBOOK_ACCESS_TOKEN` 那把粉專權杖（粉專權杖讀不到廣告花費），那把不要動。
  - `WEBSITE_META_AD_ACCOUNTS=1613677133235486`（義華的廣告帳號；多個用逗號分隔）。
  - 選填 `WEBSITE_META_ADS_SYNC_SECONDS`（預設 3600）。
- **產生權杖（本人登入做，約 90 天要重做一次）**：
  1. <https://developers.facebook.com/tools/explorer/> → 「Meta 應用程式」選「常春藤義華校」、「用戶或粉絲專頁」選「用戶權杖」。
  2. 權限加上 `ads_read`（App 的使用案例已含這個權限，不用改 App）→「Generate Access Token」→ 跳出的視窗按繼續。
  3. 權杖欄旁的 ⓘ →「在存取權杖工具中開啟」→「延長存取權杖」→ 複製下面新出現的那一串（這才是長效的；Explorer 上那串一兩個小時就過期）。也可以直接開存取權杖偵錯工具 <https://developers.facebook.com/tools/debug/accesstoken/>，貼上 Explorer 那串、按「偵錯」、最下面「延長存取權杖」。
  4. `railway variable set WEBSITE_META_ADS_ACCESS_TOKEN --stdin --service api --environment production`（從標準輸入給值，不要寫在命令列）。交接權杖用剪貼簿監看的做法，不要貼進對話。
- **授權到期**：延長過的用戶權杖本身不會到期（`expires_at: 0`），但「資料存取」從授權當天起 90 天到期，**義華這把是 2027-02-27**。畫面在到期前 14 天提醒（廣告成效 → Meta 活動）；到期後同步失敗，寫「讀取廣告帳號（HTTP 400、code 190）」，已抓到的數字留著。重做上面四步換新的就好（改變數會觸發重新部署）。
- **要永久的權杖**：把廣告帳號加進「常春藤義華校」商家資產管理組合（設定 → 帳號 → 廣告帳號 → 新增），再建系統用戶、指派廣告帳號與 App、產生權杖。**廣告帳號加進去之後不能移出**，要業主自己決定。
- **其他四校**：在該校廣告帳號的設定裡把同一個 Facebook 帳號加成分析師，再把帳號 ID 加進 `WEBSITE_META_AD_ACCOUNTS`。
- **驗收**：後台「招生統計 → 廣告成效」出現「Meta 活動」，標題右邊寫「每小時更新・上次 …」；按「立即更新」數字會變。看狀態的 SQL：`select account_id, currency, last_success_at, last_error, token_expires_at from meta_ad_accounts;`。
- **關閉**：刪掉兩個變數任一個（用 CLI 刪變數要另外重新部署）。已抓到的資料留在三張表裡，Meta 花費回到每月手填。
## 2026-11-29 後台拿掉過時與多餘的小字說明（PR #160，main `03d7f11f`；已部署）

內容見根目錄 README 同日段落；規則寫在 DESIGN.md 最上面「後台小字說明：只寫現況、不重複」。

使用者看完盤點結果說「部署」。[PR #160](https://github.com/wu0010802-stack/ivy-website-admin/pull/160) 以 merge commit 合併為 `03d7f11f`（台北 11-29 23:11）；[main CI/CD 46276898408](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46276898408) 全部成功（web、admin、後端三組、E2E、Deploy）。只改後台文字與 3 條測試斷言，沒有 migration、沒動 API。

- **合併前**：同日還有 #159（聯絡片語）、#162（廣告名單＋Meta 活動）要上線，和對方 session 約好順序 #159 → #160 → #162，每次合併前等 main 上一個 run（含 Deploy）跑完。#159 和本 PR 都在 README 頂部插段落、試算會衝突，所以 README 段落先從 PR 拿掉，改隨這份紀錄提交；PR 的 push 那組被並行規則取消過一次，重推後兩組都綠、CLEAN 才合併。
- **正式站唯讀檢查**（只發 GET、不登入）：`https://www.ivykidschool.com/release.json` 的 base_commit 是 `03d7f11f08e4c3ebf71b5036f27cd2e65b5476a3`；`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login` 都回 200。後台 128 個 JS chunk 全部抓下來比對：新字（「留空的平台官網不會顯示」「官網會改列各校的粉絲專頁」「品牌名稱固定，不在這裡修改」「盤子下的名稱放不下」等）都在；舊字（「待園方提供」「待提供」「淺綠底」「剛好兩個場景」「2026/11/11 上線」「立體書左頁」「曬衣繩」「太陽弧」「分校網址顯示找不到」「家長想再約別的時間」等 15 句）0 次。
- **沒驗證**：登入後的實際畫面（要本人帳號）。

## 2026-11-29 後台「聯絡片語」移出側欄，入口改到參觀案件頁右上角（PR #159，main `7eea03e0`；已部署）

內容見根目錄 README 同日段落。純後台前端的改動，沒有 migration、沒有改 API 或型別契約、沒有改 Railway 變數。

使用者說「部署」後，[PR #159](https://github.com/wu0010802-stack/ivy-website-admin/pull/159) 以 merge commit 合併為 `7eea03e0`（台北 11-29 22:49）；[main CI/CD 46274952087](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46274952087) 全部成功（web、admin、後端三組、E2E、Deploy）。

- **合併前**：PR 組 CI 全綠；推送組被並行規則取消，`gh run rerun 46271717897` 重跑後全綠才合併。同時段另一個 session 的 #162（廣告名單改版＋Meta 活動）也要合，雙方約好 #159 先合、#162 併 main 後再合；#160（後台小字）在 #159 之後合併（`03d7f11f`）。
- **正式站唯讀檢查**（只發 GET；後台畫面只用已登入的 Chrome 開頁、沒有點任何會改資料的按鈕）：
  - `https://www.ivykidschool.com/release.json` 的 base_commit 是 `7eea03e0e2560808ad72cbdb29a893b6674ab2bc`、snapshot `7c6ce4f9efd1…`（#160 部署前）；`/api/website/v1/health`、`https://admin.ivykidschool.com/admin/login`、`/admin/visit-requests`、`/admin/contact-phrases` 都回 200。
  - 後台已上線的入口檔裡，聯絡片語的側欄設定帶 `searchOnly`，小技巧分類對照有 `/contact-phrases → visits`；`VisitRequestsView` 那支檔案有「聯絡片語」按鈕和 `contact_phrases.manage` 判斷。
  - 用校區管理者（義華）帳號開參觀案件頁：右上角只有「補登案件」，側欄「參觀預約」沒有聯絡片語。這個帳號本來就沒有片語權限，結果符合預期。
- **沒驗證**：總管理者登入後的實際畫面（右上角三顆按鈕、側欄「系統」少一項、搜「片語」找得到）只在本機用假 API 看過，正式站沒看。

## 2026-11-28 再接六個 LINE API（PR #158，main `7fce6ccf`；已部署）

規格 `docs/specs/2026-11-28-line-apis-design.md`（附錄 B 列了要真的 LINE 帳號才能驗的事）。內容見根目錄 README 同日段落。

使用者 11-28 看完回報後說「部署」。[PR #158](https://github.com/wu0010802-stack/ivy-website-admin/pull/158) 以 merge commit 合併為 `7fce6ccf`（台北 11-29 00:45）；[main CI/CD 46166865314](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/46166865314) 全部成功（web、admin、後端三組、E2E、Deploy）。沒有事先備份（migration 只新增兩張空表）。沒有改任何 Railway 變數，LIFF 仍是關的。

- **合併前**：等 CI 時 main 先後進了 #157（群組手打 @名稱、Meta 名單卡片）與它的部署紀錄，README／deploy/README 衝突兩次，各併一次 main（第一次重跑受影響的後端測試 247 passed 與 `contract:check`；第二次只差對方的兩個文件檔，沒有重跑本機測試），每次都等 push 與 pull_request 兩組 CI 全綠——push 那組被並行規則取消要 `gh run rerun` 才算數。
- **正式站唯讀檢查**（只發 GET、不登入、不送表單）：
  - `https://www.ivykidschool.com/release.json` 的 base_commit 是 `7fce6ccfa2562580b4ed71996218454fb65f3a54`、snapshot `13ddd307cabb…`；`/api/website/v1/health`、首頁、`/visit/yihua`、`https://admin.ivykidschool.com/admin/login` 都回 200。
  - 五校 `/public/booking-config/<校>` 都有新欄位 `line_liff_enabled`，值全為 `false`（`line_notify_enabled`、`line_pnp_enabled` 也仍是 `false`）。
  - 後台網域上三支新的查詢路由（好友輪廓、圖文選單統計、群組成員）未登入回 401（www 網域照舊回 404，後台 API 只在後台網域）。
  - `/visit/yihua` 的 CSP `connect-src` 沒有 `api.line.me`（沒設 LIFF ID，字串和部署前相同）。
  - 後台已上線的檔案裡找得到新畫面的字：`LineNotificationsView`「檢查連線」「位成員（不含官方帳號）」、`lineTools`「只給已預約的家長」、`AnalyticsView`「好友輪廓」、`SystemStatusView`「圖文選單換上與換回」。
- **沒驗證**：登入後的實際畫面與按鈕（要本人帳號）；migration 有沒有建出兩張表只由「API 啟動時自動升級、health 正常」推定，沒有查正式庫；家長一對一的等待動畫與已讀、群組按鈕記名都要真的 LINE 訊息才看得到；其餘見規格附錄 B。
- **待使用者**：圖文選單要不要開、開在哪些帳號（底圖在 `backend/app/notifications/richmenu/`）；LIFF 照下面的步驟建 app、設變數、先補隱私權政策。

- **migration `a4d7e1c9b352`**（接在 `e2c5a8f1d937` 之後）：只新增兩張空表 `line_rich_menus`、`line_rich_menu_users`，不改既有資料，**不必先備份**。可逆（downgrade 刪兩張表）。
- **部署後直接生效**（不用設定）：
  - 家長一對一：程式會回覆的三種訊息（綁定代碼、我的預約、卡片按鈕）先顯示等待動畫；代碼與我的預約處理完標成已讀（只在帳號開著聊天、而且這位家長近 7 天沒有傳過要人回的訊息時）。
  - 群組按鈕（已到場、未到場、招生欄位、統計異常「知道了」）的操作紀錄多記按的人的 LINE 顯示名稱。
  - 後台「LINE 通知」多「檢查連線」「看成員」；成效統計的 LINE 區塊多「好友輪廓」。這三個都是按了才向 LINE 查。
  - 定期工作多一步 `line_rich_menus`（沒有帳號開圖文選單時只做一次查詢）。
- **要在後台打開**：圖文選單（「LINE 通知 → 官方帳號與本月額度」每個帳號各自選）。
- **要設變數**：在 LINE 裡預約就綁定（LIFF）。

| 服務 | 變數 | 用途 |
|---|---|---|
| api | `WEBSITE_LINE_LIFF_ID` | LIFF ID（形如 `1234567890-AbcdEfgh`）。格式不符拒絕啟動 |
| api | `WEBSITE_LINE_LIFF_CHANNEL_ID`（可省略） | 驗 ID token 用的 channel ID；預設取 LIFF ID「-」前面那段，不同時才設 |
| web | `NUXT_PUBLIC_LINE_LIFF_ID` | 同一個 LIFF ID。兩邊都設才生效；**兩個服務的變數一次設好再部署**（11-13 改變數造成停機的教訓） |

**圖文選單（使用者）**
1. 後台「LINE 通知」該帳號選「只給已預約的家長」或「所有好友」。**「所有好友」會蓋掉在 LINE Official Account Manager 設的圖文選單**（LINE 的規則：API 設的預設選單優先）；想保留原本的選單就選「只給已預約的家長」。
2. 校區帳號的三格是「預約參觀／我的預約｜園所位置｜撥打電話」，電話與地址取自已發布的「五校介紹」；缺電話或地址的校區、以及 main／hq 帳號是「預約參觀／我的預約｜校園環境｜官方網站」。
3. 校區改了電話、地址，或 LIFF 開關變了，後台會顯示「選單內容有更新」，按「重新套用」重建。
4. 已預約的家長最慢一輪定期工作後換成「已預約」版；參觀結束、取消、解除綁定後下一輪換回。
5. 底圖是 repo 內建的四張（`backend/app/notifications/richmenu/`，`python3 scripts/build-line-rich-menu-images.py` 產生）；要改字或版面先改腳本、重產，再到後台重新套用。

**LIFF（使用者；要本人登入 LINE Developers）**
1. 先補隱私權政策（規格附錄 A 一段）並發布。
2. LINE Developers：在**和各校官方帳號同一個 provider** 底下建 LIFF app（LINE 建議新的建成 LINE MINI App；用現有的 LINE Login channel 加 LIFF app 也可以，但那個 channel 的名稱會出現在家長看到的同意畫面）。Endpoint URL `https://www.ivykidschool.com/visit`、Size `Full`、Scope 只勾 `openid`。
   - provider 不同的話，拿到的 LINE userId 和官方帳號那邊對不上，綁了也推不到（結果頁會一直顯示「還沒加入好友」）。
3. Railway：api 設 `WEBSITE_LINE_LIFF_ID`、web 設 `NUXT_PUBLIC_LINE_LIFF_ID`（同一個值），一起部署。
4. 該校要先開「家長 LINE 通知」（沒開的校區在 LINE 裡預約不會綁）。
5. 用手機 LINE 開 `https://liff.line.me/<LIFF ID>/yihua`（或圖文選單的「預約參觀」——設好 LIFF 後到後台按「重新套用」，那一格才會換成 LIFF 網址）預約一筆：結果頁應直接顯示「已用 LINE 接收通知」，LINE 收到預約成功卡片。沒加該校官方帳號好友時結果頁會提醒加入。
6. 回退：拿掉兩個變數重新部署即可；已經綁的照舊收通知。
7. 手機上要看的：兩次轉址後有沒有停在該校的預約頁、Safari 遠端偵錯的主控台有沒有 CSP 違規（目前只放行 `connect-src https://api.line.me`，是讀 SDK 原始碼推定的，沒有真的在 LINE 裡跑過）。有違規就把被擋的網域告訴我。

## 2026-11-28 LINE 群組：手打「@官方帳號名稱」叫得出選單、Meta 廣告名單通知改成卡片（PR #157，main `d55935a5`；已部署）

使用者在電腦版 LINE 的總部群組手打「@常春藤官網通知」沒有回應（正式站 11-28 09:18:44 台北收到 webhook、回 200、沒有回覆也沒有錯誤），並要求把 Meta 廣告名單通知做成卡片、樣式和官網通知區隔。做完後使用者說「幫我部署」。只改後端 LINE 群組指令的解析與 Meta 名單通知的版型，沒有 migration、API 契約不變、不需要設任何變數，沒有事先備份。內容見根目錄 README 同日段落。

上線後行為的差別：群組裡手打的「@」後面是官方帳號在 LINE 上的名稱時，等同真的標記（只有名稱 → 選單；名稱後面接「今天」這類短字也會查）；別人的名字照舊不回。新的 Meta 廣告名單通知從純文字＋網址變成卡片：整條 Meta 藍標題列、白字，內容是校區與筆數，一顆「開啟廣告名單」；部署前已經通知過的名單不會重送。

線上核對（2026-11-29 約 00:10 台北，只用公開請求與唯讀日誌）：

- PR 組 run 46160693932 全綠（合併時 main 沒有前進，狀態 CLEAN）；main run 46162145571 全綠（含 E2E 與 Deploy Railway production）。
- `https://www.ivykidschool.com/release.json` 與 `https://admin.ivykidschool.com/release.json` 的 base_commit 都是 `d55935a5`。
- `https://admin.ivykidschool.com/api/website/v1/health` 回 200；api 日誌 00:01:25 `Application startup complete`，之後沒有和 LINE、Meta 名單有關的錯誤。
- 啟動後 `app.admissions.geo.sync` 有兩筆 `ConnectTimeout`（門牌資料、幼兒園評鑑的外部來源連不上），和這次改動無關，下一輪同步會再試。
- 沒驗：電腦版群組手打名稱的實測（待使用者在群組試）、Meta 卡片在 LINE 上的樣子（要等下一筆名單進來）。若手打名稱仍沒回應，再查事件是不是帶了 mention 資料但沒有 `isSelf`（這個情況沒做）。

## 2026-11-27 錯誤回報不收 FB 內建瀏覽器的 Java 橋接錯誤（PR #155，main `69b81e2d`；已部署）

系統狀態收到官網首頁一筆 `Error invoking postMessage: Java object is gone`（Android `FB_IAB/FB4A`，堆疊全是 `iabjs://`），判定是 FB 內建瀏覽器注入腳本的錯誤、不是官網程式。使用者說「直接幫我部署」。只改前端錯誤回報的忽略規則（官網與後台各一份），沒有 migration、API 契約不變，沒有事先備份。內容見根目錄 README 同日段落。

上線後行為的差別：訊息含 `Java object is gone`／`Java exception was raised during method invocation` 的前端錯誤不再送到系統狀態；FB 內建瀏覽器訪客遇到的其他錯誤照常回報。已經記進去的那一筆不會自動消失，要在系統狀態標記已處理。

線上核對（2026-11-27 約 16:00 台北）：

- 第一次 PR 組 run 45952018448、推送組重跑 45951994940 全綠，合併時 main 剛被 #156 推進（README 頂部衝突）；併回 main 後推送組又被取消，重跑途中 main 再進 `b4ad0248`、`d851ea5b`（都只動 `design/**` 與 `*.md`），再併一次只觸發 PR 組 45958693492，全綠後合併。main run 45960518274 全綠（含 E2E 與 Deploy Railway production）。
- `https://www.ivykidschool.com/release.json` 與 `https://admin.ivykidschool.com/release.json` 的 base_commit 都是 `69b81e2d`。
- 程式檔（公開 GET）：官網入口 `/_nuxt/BgZwaGPL.js` 與後台 `/admin/assets/index-E79tWdkx.js` 都含 `Java object is gone`。
- 沒驗：Android FB 內建瀏覽器實機（關掉內建瀏覽器時不再產生回報）。

## 2026-11-27 後台側欄搜尋找人、常用篩選與顯示欄位、指紋／臉部辨識登入（PR #156，main `15b14380`；已部署）

使用者看過「後台還能做什麼」的清單後指定這三項，做完後說「直接上線」。內容見根目錄 README 同日段落與 DESIGN.md「後台：側欄搜尋找人、常用篩選、顯示欄位、指紋登入」。migration `e2c5a8f1d937`（parent `d8b3f1a6c240`）只新增空表 `passkeys` 與有預設值的欄位 `users.passkey_count`，不改既有資料，沒有事先備份。api 映像多一個 Python 套件 `webauthn`；不需要設任何變數（Passkey 的網域取自 `WEBSITE_ADMIN_ORIGIN`）。

上線後行為的差別：登入頁多一顆「用指紋或臉部辨識登入」（沒人登記前按了只會說請改用密碼）；「我的帳號」多「指紋／臉部辨識登入」一塊；側欄搜尋打姓名或電話會列出參觀案件與招生紀錄；參觀案件與訪視明細多「常用篩選」、訪視明細多「顯示欄位」（都只存在瀏覽器）。`/auth/providers` 多 `passkey`、`UserOut` 多 `passkey_count`；停權、重設密碼、「解除綁定並登出」的稽核在有刪到 Passkey 時多 `passkeys_removed`。

線上核對（2026-11-27 約 15:25 台北，只用公開請求）：

- PR 組 run 45952087125 全綠；推送組 45952079753 被取消、重跑後全綠才能合併。main run 45955800678 全綠（含 E2E 與 Deploy Railway production，15:13 部署完）。
- `https://admin.ivykidschool.com/api/website/v1/auth/providers` 回 `{"google":true,"line":true,"passkey":true}`。
- `POST …/auth/passkeys/login/options`（帶後台的 Origin）回 200，`rpId` 是 `admin.ivykidschool.com`、`userVerification` 是 `required`——新表與新套件都在（這支不寫資料，只發一次性的挑戰值）。
- 沒驗：真機的指紋／Face ID（iPhone Safari、Android、Windows Hello）、登入後的畫面（我的帳號登記、側欄找人、常用篩選、顯示欄位）；待使用者照 README 的步驟實機驗收。

## 2026-11-27 後台 QA／TA 修正五項（PR #154，main `92bbca18`；已部署）

同日對正式站後台做只讀的 QA＋TA 測試後，使用者挑五項：漏斗看板比率改成和招生統計同一套（使用者裁定）、側欄搜尋收園方說法、找不到的網址排除掃描程式、手機上還沒開始的案件撥號改整排主鈕、素材庫看不出內容的檔名改標題並可用「用在哪裡」搜尋。使用者說「幫我部署」。沒有 migration、不改既有資料，沒有事先備份。內容見根目錄 README 同日段落與 DESIGN.md「後台 QA／TA 修正五項」。

上線後行為的差別：漏斗看板上方只剩「參觀→預繳率」「預繳→註冊率」，數字和招生統計一致（不再是各欄目前張數相除，和園務系統的看板不同）；「找不到的網址」不列 `/.env` 這類掃描路徑。API 只新增欄位（board 的 `rates`、not-found 的 `probe_hits`／`probe_paths`）與查詢參數（media 的 `q_used_in`）。

線上核對（2026-11-27 約 13:40 台北）：

- PR 組 run 45940897212、推送組重跑 45940875560 全綠；main run 45944145471 全綠（含 E2E 與 Deploy Railway production），排在 #152 的 run 之後部署。
- `https://www.ivykidschool.com/release.json` 與 `https://admin.ivykidschool.com/release.json` 的 base_commit 都是 `92bbca18`。
- 後台程式檔（公開 GET）：入口檔有「颱風」「停班停課」「手機通知」；`AdmissionsView` 有「參觀→預繳率」「預繳→註冊率」、沒有「算法不同」「退費率」；`AnalyticsView` 有掃描說明；`MediaLibraryView` 有新搜尋提示與 `q_used_in`；案件頁共用檔有「撥號給家長」按鈕字。
- 使用者已登入的瀏覽器只讀 GET：not-found 28 天原本 16 個網址，現在列 12 個、`probe_hits` 4／`probe_paths` 4、名單裡沒有 `/.` 開頭的；board 回 `rates`（正式庫招生資料是空的，全為 0）；素材搜「校園探索」＋`q_used_in=campus_tour` 找到 4 張校園探索照片（unnamed 與臉書數字檔名）。
- 沒驗：iPhone 實機、校區管理者帳號實際登入的畫面。

## 2026-11-27 LINE 群組：報表各校明細、查詢切換鈕、統計異常「知道了」（PR #152，main `7eea0be8`；已部署）

使用者 11-27 挑了卡片按鈕第 10、11、12 項，做完後說「部署」。規格 `docs/specs/2026-11-27-line-card-buttons-design.md`，內容見根目錄 README 同日段落。migration `d8b3f1a6c240`（parent `c7a2d9e4b615`＝#148）只新增空表 `stats_health_mutes`，不改既有資料，沒有事先備份。#152 原本疊在 #148 上；#148 先由別的流程於 10:44 合併部署，之後等 #151 先併，再把 main 併進 #152 重跑 CI。push 那組 CI 被同一個並行群組取消、擋住合併，`gh run rerun 45940666789` 重跑全綠後才合併。

上線後行為的差別：總部群組的統計異常提醒從純文字變成卡片（多「知道了，先不提醒」與「開成效統計」兩顆按鈕）；週報後面多一張「看各校明細」小卡、月報卡片多五校按鈕；所有群組的查詢結果在手機上多切換鈕。不需要設任何變數。

線上核對（2026-11-27 約 13:20 台北，只用公開 GET）：

- main run 45944033305 全綠（含 E2E 與 Deploy Railway production）；之後 #154（`92bbca18`）接著部署，包含這次的提交。
- `/release.json` 的 `base_commit` 是 `7eea0be8…`（上一版 `1a6f1d47`，#151）。
- `/api/website/v1/health` 回 200；`admin.ivykidschool.com/admin/` 回 200。
- 後台 `LineNotificationsView-CwyVMuOm.js` 裡有「同樣的問題 3 天內先不提醒」；`labels-BGHLBtbW.js` 裡有「統計異常先不提醒」。
- **沒驗證**：真 LINE 群組裡的快速回覆、明細卡、統計異常卡片（要等下一次查詢、週一週報、12/1 月報或下一次統計異常）；手機上的樣子。

## 2026-11-27 後台權限整理、招生統計可逐人授權給校區管理者（PR #151，main `1a6f1d47`；已部署）

使用者 11-27 選「整理＋擴充逐人授權」、只開招生統計（限負責校區），做完後說「併入 main」。沒有 migration、不改既有資料，沒有事先備份。內容見根目錄 README 同日段落與 DESIGN.md「後台權限：畫面只讀後端算好的權限、招生統計可逐人授權」。

上線後行為的差別：櫃台不再讀得到自己校的操作紀錄 API（`audit.read`）；其餘現有帳號的權限不變。招生統計要總管理者到使用者頁逐人勾選才會開給校區管理者。

線上核對（2026-11-27 約 12:00 台北，只用公開 GET）：

- main run 45935743741 全綠（含 E2E 與 Deploy Railway production）。
- `/release.json` 的 `base_commit` 是 `1a6f1d47…`（上一版 `32b55462`，#148）。
- `/api/website/v1/health` 回 200；`admin.ivykidschool.com/admin/` 回 200；新端點 `/api/website/v1/admin/permission-table` 未登入回 401（已存在）。
- 後台 `UsersView-DavQOySz.js` 裡有「各角色的權限」「可以看負責校區的招生統計」。
- **沒驗證**：登入後的畫面（對照表、授權勾選、最後登入欄、被授權的校區管理者實際看到的招生統計）沒有在正式站操作過。

## 2026-11-27 LINE 總部群組週報與月報、每日摘要加電話與 LINE 點擊、廣告名單每校一把權杖（PR #148，main `32b55462`；已部署）

使用者 11-26 挑了四項、11-27 說「部署」。migration `c7a2d9e4b615`（parent `e84b4724bb8d`）新增 `line_report_runs`，並替現有總部群組的 `kinds` 加上 `weekly_report`、`monthly_report`；只加不刪，沒有事先備份。合併前在併入 main 的分支上核對過只有一個 alembic head、後端全套 6089 passed。等 CI 期間 main 先後進了 #147、#149 與一筆部署紀錄，README 頂部衝突四次，各併一次 main 後重跑。合併後 run 45930125438 含 Deploy 全綠。

線上核對（2026-11-27 約 11:00 台北，只用公開 GET）：

- `/release.json` 的 `base_commit` 是 `32b55462…`（上一版 `5a6a44b4`，#149）。
- `/api/website/v1/health` 回 200；`admin.ivykidschool.com/admin/login` 回 200。
- 後台 `LineNotificationsView-BftquR07.js` 裡有「每週一週報」。

沒驗證：migration 有沒有真的替總部群組打開兩份報表（沒查正式庫；API 啟動時自動升級，health 正常）；週報（下週一 11-30）、月報（12-01）與每日摘要新的那一列在真群組的樣子；登入後的「LINE 通知」頁。

還沒生效、要本人做的：四校的廣告名單。沒設 `WEBSITE_META_LEADS_PAGES` 與各校權杖之前，名單同步的行為和部署前一樣（只有義華）。步驟見下方「Meta 名單型廣告」段。

## 2026-11-27 後台「使用小技巧」補 11 條、修正過期說明、重拍截圖、分類列黏住（PR #149，main `5a6a44b4`；已部署）

只改 admin 前端（`admin/src/views/TipsView.vue`、`admin/src/tips/tips.ts`、`pageSections.ts`、`admin/src/assets/tips/` 34 張截圖）與截圖腳本，沒有 migration，也沒改變數，不需要事前備份。使用者看過建議清單說「都幫我做」，做完後說「合併進 main」。合併前把 `main`（#147）合進分支，README 頂部衝突一次、兩段都保留，型別檢查與相關測試重跑通過。PR 那組 CI（Frontend 兩組、Backend 三組、E2E）全綠；同分支的推送組被 concurrency 取消、讓 PR 顯示 BLOCKED，`gh run rerun 45921021822` 綠了之後合併。合併後 run 45924552416 全綠，Deploy Railway production 成功（01:47–02:02 UTC）。

線上核對（2026-11-27 10:03 台北，只用公開 GET）：

- `/release.json` 的 `base_commit` 是 `5a6a44b4…`（上一版 `3c25ba79`，#147）。
- `/api/website/v1/health` 回 200；`admin.ivykidschool.com/admin/login` 回 200。
- 後台入口 `index-DnrTcVj8.js` 有新的頁首分類對照（`/audit`、`/system-status`、`/line-notifications` → `system`）；`TipsView-BRwSVqns.js` 裡有 `tips__bar`、`tips__pages`、「統計與系統」與新條目 `analytics-detail`、`area-map`、`site-switches`、`audit-more`。

沒驗：登入後的實際畫面（沒有用正式站帳號），請使用者開 `/admin/tips` 看一次黏住的分類列、新的「統計與系統」與限高截圖；Safari／iOS 實機。

## 2026-11-27 全專案 bug 審查的 high／medium 修正（PR #147，main `3c25ba79`；已部署）

修了 11-26 全專案 bug 審查的 high 1 條、medium 15 條，內容見 `README.md` 頂部同名段落。沒有 migration，也沒改變數或 API 契約，不需要事前備份。使用者說「幫我併入main」。

合併前的狀況：
- PR 與 `main` 的 README 頂部衝突一次（兩邊各加一段）。把 `main` 合進分支後兩段都保留。
- 合併後在分支上核對：alembic 只有一個 head；`main` 新的 Meta 名單測試與這次的回歸測試共 140 項通過。
- PR 那次 CI（Backend 三組、Frontend web／admin、E2E）全綠。

合併後 run 45920624633 的 Backend 三組、Frontend、E2E、Deploy 全綠，Deploy 在 2026-11-27 01:13–01:17 UTC。

線上核對（2026-11-27 09:28 台北，只用公開 GET）：
- `/release.json` 的 `base_commit` 是 `3c25ba79…`（上一版 `b392877f`）。
- `/api/website/v1/health`、首頁、`/environment`、`admin.ivykidschool.com/admin/login` 都回 200。
- 後台 bundle 已帶這次的修正：
  - `CampusTourView` 有「缺照片」。
  - `MediaLibraryView` 有上傳中不收新檔的提示。
  - `LineNotificationsView` 兩顆複製鈕都明確傳 `webhook_url`。
  - `VisitCaseTimeline` 有「已換到另一筆案件，剛才的操作沒有送出」。
  - `BookingSettingsView` 有 `onBusy`。
- 官網 bundle 的錯誤回報改用新的 Email 遮蔽寫法（舊的 O(n²) 正規式已不在）。

沒驗：
- 登入後的實際畫面（沒有用正式站帳號）。
- 後端修正在正式站的行為：422、素材標籤、每月彙總、變更信去重、改電話作廢連結、缺額回算、Facebook 連線。這些都只在 CI 與本機測試驗過；照規定不對正式站送寫入請求。
- 每月彙總的 bug 依正式站起算日（11-13）推算 2027-02 才會發作，修正前沒有資料受損。
- 正式站 `/anniversary` 目前回 404（週年頁還沒開），吹蠟燭麥克風的修正等那頁開放後才會用到。

## 2026-11-26 後台成效統計第五輪 UI/UX（PR #145，main `a994a361`；已部署）

只改 admin 前端（`admin/src/views/AnalyticsView.vue`、新 `components/analytics/AnalyticsToc.vue` 與成效統計的五個面板），沒有 migration，也沒改變數，不需要事前備份。使用者看過對照圖後說「繼續幫我部署」。合併前 PR 與 `main` 的 README 頂部衝突一次（兩邊各加一段），把 `main` 合進分支後兩段都保留；PR 那次 CI（Frontend、Backend 三組、E2E）全綠，E2E 含這一頁四個網址的無障礙與鍵盤檢查。合併後 run 45838798818 的 Frontend、Backend、Deploy 全綠（E2E 同時在跑，照規定不擋部署）。

線上核對（2026-11-26 22:36 台北，只用公開 GET）：

- `/release.json` 的 `base_commit` 是 `a994a361…`（上一版 `cb3053a7`）。
- `/api/website/v1/health` 回 200；`admin.ivykidschool.com/admin/login` 回 200。
- 後台入口載入的 `AnalyticsView-B5NLlN4c.js`、`AnalyticsView-DcCSYqfU.css` 裡有這一輪的 `analytics-toc`、`analytics-bar`、`interest-conversion-toggle`、`gbp__cols`、`crux-missing`、`crawlers__group-text`；CSS 檔名和本機 `vite build` 的同一個雜湊。

沒驗：登入後的實際畫面（這次沒有用正式站帳號），請使用者開 `/admin/analytics` 看一次目次、換分類與手機版；Safari／iOS 實機。

## 2026-11-26 Meta 名單型廣告的「廣告名單」（PR #144，main `cb3053a7`；**已部署，義華已啟用，Meta 回傳已開**）

migration `e84b4724bb8d`（parent `c4e7b2a91f63`）只新增 `meta_leads`、`meta_lead_sync` 兩張表，不改既有資料，沒有事先備份（照 `deploy/CICD.md`，純新增不需要）。合併前在合併後的 main 上核對過只有一個 alembic head。PR 第一輪 CI 紅在後台側欄測試：「廣告名單」原本插在參觀場次後面，擠開了「參觀場次→招生入學」的相鄰規則。改排到招生統計後面（`ab9d2ef2`）後全綠。合併後 run 45828117644 含 Deploy 全綠，`/release.json` 的 base 是 `cb3053a7`。線上核對：
- `/api/website/v1/health` 回 200（production）。
- `admin.ivykidschool.com` 未登入打 `/api/website/v1/admin/meta-leads`、`/meta-leads/pending` 回 401，和 `/admin/visit-requests` 一致。www 上同樣路徑回 404，和既有後台 API 一致。

合併部署當下還沒設 `WEBSITE_META_LEADS_ENABLED`，不拉名單；後台「參觀預約 → 廣告名單」顯示還沒接上（同日稍晚啟用，見下）。maintenance 多一步過期名單刪除，沒有資料時是空的 DELETE。

Meta 端（同日，使用者同意後）：App「常春藤義華校」（1537872071714702，仍是開發模式）加了使用案例「使用行銷 API 吸引和管理廣告潛在顧客」。Graph API Explorer 這才選得到 `leads_retrieval`、`pages_manage_ads`。

**同日 22:16 啟用**：
- 使用者在 Graph API Explorer 重新授權（`me/permissions` 七項皆 granted，含 `leads_retrieval`、`pages_manage_ads`）。
- 偵錯工具延長成「永不到期」的用戶權杖，資料存取到期 **2027-02-24**；再以 `GET /146366255237690?fields=access_token` 取 Page token。
- 使用者本人把 Page token 換進 Railway api 的 `WEBSITE_FACEBOOK_ACCESS_TOKEN`，同一次套用 `WEBSITE_META_LEADS_ENABLED=true`。Railway 只重新部署 api 一次（deployment `926d326a`，映像仍是 `cb3053a7`）。
- 核對：deploy log 沒有「Meta 名單 … 失敗」警告，maintenance `meta_leads_purged=0`、`failed_steps=[]`。後台「廣告名單」義華顯示「上次同步 22:19，讀到 0 筆名單」，沒有錯誤（即時表單廣告尚未發布）。

**待使用者**：
- 用潛在顧客廣告測試工具送一筆測試名單，驗證拉取、LINE 群組通知、轉成案件（還沒有真實名單走過完整流程）。
- 資料存取在 2027-02-24 到期，到期前照「各校 Facebook 粉專貼文同步」A 段重做；權限要包含 `leads_retrieval`、`pages_manage_ads`。

**同日 22:43–22:46 開「到場、預繳回傳 Meta」**（照「網站來源…回傳廣告平台」開啟步驟）：
1. 隱私權政策經使用者同意後在後台發布，最後更新日改為 2026-11-26，線上 `/api/public-site` 驗過。改了三處：
   - 第 2 段加「名單型廣告表單留下的資料」。
   - 第 5 段加「到場、預繳時告訴 Meta，只送點擊代碼、瀏覽器代碼或名單編號與校區」。
   - 第 7 段加「點擊代碼與名單編號隨預約資料刪除或匿名化」。
2. Meta 端：權杖由使用者在資料集「常春藤官網 ivykidschool.com」（`1324144629785264`，商家資產管理組合「常春藤義華校」）的 CRM 實作指南按「產生存取權杖」。
   - 名單事件和官網點擊事件送同一個資料集。CRM 指南只要求送到資料集編號，沒有另外綁粉專。
   - 12/19 兩個廣告在個人廣告帳號 `1613677133235486`，不在任何商家資產管理組合。
3. Railway api：Claude 加 `WEBSITE_META_PIXEL_ID=1324144629785264`，使用者貼 `WEBSITE_META_CAPI_TOKEN`，兩個一起部署（deployment `19b3e209`，映像是 `a994a361`）。
   - health 中斷約 10 秒後回 200。
   - 第一輪 maintenance：`ad_conversions_sent=0`、`ad_conversions_failed=0`、`failed_steps=[]`。

**還沒驗**：權杖是否有效、事件是否進得了 Meta，要等第一個「標記已到場／已預繳」的案件，案件得帶 fbc／fbp 或名單編號。之後查 `ad_conversion_jobs.status` 與事件管理工具。

**待做**：收到第一筆事件後，在事件管理工具用 `VisitAttended`、`DepositPaid` 建自訂轉換（自訂事件要先收過才選得到）。

## 2026-11-26 後台營運總覽 UI/UX 兩輪（PR #140、PR #142）

只改 admin 前端（`admin/src/views/DashboardView.vue`；第二輪另動 `admin/src/layouts/AdminLayout.vue` 的手機頁首），沒有 migration，也沒改變數，不需要事前備份。PR #140 已部署：正式站的 `DashboardView-*.css` 裡有 `today__now`、`task-group`（2026-11-26 唯讀抓取確認）。PR #142 是使用者看過對照圖後要求合併 `main`，合併後由 CI 部署；上線後同樣抓 `https://admin.ivykidschool.com/admin/` 引用的 `DashboardView-*.css`，有 `task__more` 就是新版。

## 2026-11-25 補 8 條舊 Wix 網址 301（PR #139，main `c18740a9`）

只改 web 的 `LEGACY_REDIRECTS`，沒有 migration，也沒改變數。PR 那次 CI 的 Backend 1/3 紅在 `test_lookup_writes_stop_at_the_site_wide_cap`（每分鐘限流跨到下一個時間窗的偶發失敗，跟這次改動無關），重跑後全綠。合併後 run 45556227968 含 Deploy 全綠，`/release.json` 的 base 是 `c18740a9`。線上逐條 curl 驗過：`/作品照片分享`、`/副本-2025冬令營`、`/副本-教學理念`、`/副本-特色課程`、`/副本-仁武校介紹`、`-1`、`-3`、`-5` 都回 301，轉到的位置與 README 同日段落一致；`/pk` 照舊回 404。

## 2026-11-25 Google 商家檔案與 Keyword Planner：啟用步驟（`claude/sleepy-carson-d23zr2`；**未合併、未部署**，合併部署後預設關閉）

migration `c4e7b2a91f63` 只新增六張表（商家檔案每日指標、每月搜尋字詞、抓過的月份；搜尋需求關鍵字、每月搜尋量；同步狀態），不改既有資料，不需要事先備份。沒設變數時背景迴圈不啟動、不向 Google 要任何東西；後台「成效統計 → 怎麼來、怎麼逛」多一塊「Google 商家檔案尚未設定」，「招生統計 → 廣告成效」最下面多「搜尋需求」（關鍵字可以先加）。規格 `docs/specs/2026-11-25-business-profile-keyword-planner-design.md`，變數說明在規格 §3。

| 服務 | 變數 | 說明 |
|---|---|---|
| api | `WEBSITE_GOOGLE_API_CLIENT_ID`、`WEBSITE_GOOGLE_API_CLIENT_SECRET` | OAuth 用戶端（網頁應用程式），兩者任一啟用就要，成對 |
| api | `WEBSITE_GBP_REFRESH_TOKEN`、`WEBSITE_GBP_LOCATIONS` | 商家檔案：管理員帳號的 refresh token（scope `business.manage`）＋`yihua=<地點ID>`，成對 |
| api | `WEBSITE_GOOGLE_ADS_REFRESH_TOKEN`、`WEBSITE_GOOGLE_ADS_CUSTOMER_ID` | Keyword Planner：能讀廣告帳戶的帳號的 refresh token（scope `adwords`）＋`582-345-1021`，成對 |
| api | `WEBSITE_GOOGLE_ADS_LOGIN_CUSTOMER_ID` | 選填：經管理員帳戶存取時才設（管理員帳戶編號） |
| api | `WEBSITE_GOOGLE_ADS_DEVELOPER_TOKEN`、`WEBSITE_GOOGLE_ADS_API_VERSION` | 選填：Google 2026-09-09 起不看開發者權杖；版本預設 `v26`（2027-11 停用，之前改成新版即可） |

格式不對或沒成對 api 拒絕啟動，錯誤訊息不帶值。

**前置（業主，Google 核准要時間，可以先做）**

1. 商家檔案：用管理義華商家檔案的帳號填「Application for Basic API Access」（要 Google Cloud 專案編號），最多約 14 天；核准前配額是 0（同步會回 429 或 403）。核准後在同一專案開啟 **Business Profile Performance API**。
2. Keyword Planner：同一個 Cloud 專案開啟 **Google Ads API**，先完成專案的品牌驗證，再到 Cloud Console → Google Ads API → 申請 **Basic** 存取（Explorer 不能用 Keyword Planner；用免費試用帳單帳戶的專案會被拒）。

**啟用**

1. 同一個 Cloud 專案建 OAuth 用戶端（網頁應用程式），授權的重新導向 URI 加 `https://developers.google.com/oauthplayground`。OAuth 同意畫面發布成「正式版」（「測試」狀態的 refresh token 7 天就失效）。
2. 用 OAuth Playground（右上齒輪勾 Use your own OAuth credentials、貼上用戶端 ID 與密鑰）分別授權，各換一把 refresh token：管理義華商家檔案的帳號授權 `https://www.googleapis.com/auth/business.manage`；能讀廣告帳戶 582-345-1021 的帳號授權 `https://www.googleapis.com/auth/adwords`（同一個帳號可以一次勾兩個 scope、兩個變數放同一把）。refresh token 只貼到 Railway，不貼對話或文件。
3. 義華的地點 ID：商家檔案 → 設定 → 進階設定的「商家檔案 ID」。下面第 5 步回 404 時改在 OAuth Playground 呼叫 `GET https://mybusinessaccountmanagement.googleapis.com/v1/accounts` 與 `GET https://mybusinessbusinessinformation.googleapis.com/v1/<accounts/…>/locations?readMask=name,title` 取 `locations/<ID>`。
4. Railway api 服務設上表的變數（改變數會重新部署，先確認沒有人在部署）。
5. 立即同步一次確認（不看今天同步過沒）：`railway ssh --service api --environment production -- python -m app.cli google-sync`。成功印出「商家檔案 yihua：N 天的每日指標、M 個月的搜尋字詞」與「Keyword Planner：K 個關鍵字」（還沒加關鍵字時說要到後台加）；失敗印出步驟與 HTTP 狀態，後台同一塊也會寫原因與該怎麼做。之後背景每小時醒來，商家檔案一天同步一次、Keyword Planner 一週一次（新加的關鍵字下一輪就抓），失敗後隔 3 小時再試。

**關閉**：刪掉 refresh token 那組變數並重新部署；已同步的資料留在表裡，後台改顯示「尚未設定」。

**觀測**：同步失敗記 WARNING（`app.insights.business_profile`、`app.insights.search_demand`），只有步驟與 HTTP 狀態，不含權杖、地點 ID 或 Google 回應內容。

## 2026-11-25 LINE 通知型訊息：啟用步驟（PR #135 合併進 main；部署後**預設關閉**，等 LINE 核准才打開）

沒留 Email、也沒綁 LINE 的家長，用預約時填的手機號碼在 LINE 收到預約完成、提醒、取消通知（範本型）。研究與規則：`docs/specs/2026-11-25-line-notification-messages-research.md`；申請、開通、真機驗收、回退與之後要繼續做的開發項目：`docs/website-admin/line-pnp-runbook.md`。

- **migration `f2b7c4e9a1d3`**：`line_parent_campus_accounts` 加 `pnp_enabled`（預設 false）、新增 `line_pnp_messages`。只新增，不必先備份。
- **新變數**（都沒設＝和現在完全一樣）：
  - `WEBSITE_LINE_HQ_CHANNEL_SECRET`、`WEBSITE_LINE_HQ_ACCESS_TOKEN`：總部／品牌官方帳號的 Messaging API 金鑰，兩個一起設（只設一個拒絕啟動）。
  - `WEBSITE_LINE_PNP_ACCOUNTS`：LINE **已核准開通**通知型訊息的帳號鍵，逗號分隔（例：`hq`）。列了沒設金鑰的帳號會拒絕啟動。

啟用順序（使用者做）：

1. 向 LINE 申請通知型訊息（tw.linebiz.com「廣告方案洽詢」→ 產品「LINE 通知型訊息」、開發團隊「自行開發」），確認總部帳號能用台灣範本 `reservation_completed_zh`、`reservation_cancellation_zh`、`reservation_reminder_zh`。
2. 隱私權政策補研究文件附錄 A 的段落並發布。
3. LINE Developers：總部帳號的 Messaging API channel 取 Channel secret 與長效 access token，在 Railway api 設 `WEBSITE_LINE_HQ_*`；Webhook URL 貼後台 LINE 通知頁列出的 `…/api/website/v1/line/webhook/hq`，打開「Use webhook」（送達事件要靠它）。
4. LINE 通知開通後，設 `WEBSITE_LINE_PNP_ACCOUNTS=hq`。
5. 後台 LINE 通知頁「家長 LINE 通知」：先只替一校選「總部官方帳號」並打開「通知型訊息」，用園方自己的手機（不填 Email）預約一筆，看 LINE 收到的樣子；`line_pnp_messages` 那筆要有 `accepted_at`，送到後 `delivered_at` 也要有值（webhook）。沒有 `delivered_at` 超過 24 小時＝沒送到（封鎖、沒同意、號碼沒綁 LINE）。
6. 看一週送達率再開其他校。

## 2026-11-25 LINE 通知再加七項上線（PR #134，已部署 main `25e79bbd`，migration `f2b7c4e9a813` 只新增兩個欄位）

- **提交**：[PR #134](https://github.com/wu0010802-stack/ivy-website-admin/pull/134)（`claude/keen-cray-rh7a1w`）以 merge commit 合併為 `25e79bbd`。PR CI（run 45526578818）web、admin、後端三組、E2E 全綠；main [run 45528607737](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/45528607737) web、admin、後端三組通過後，Deploy Railway production 於台灣時間 11-25 10:01 成功（E2E 不擋部署）。內容見 README 同日段落，規格 `docs/specs/2026-11-25-line-more-features-design.md`。
- **migration**：`f2b7c4e9a813` 接在 `a6c3e9f2d417` 之後，只在 `visit_requests` 新增 `attendance_confirmed_at`、`attendance_confirmed_slot_id`（可為 NULL），不改既有資料，沒有備份。沒有新設任何環境變數。
- **正式站唯讀驗證**（只發 GET、不登入）：`/release.json` base_commit `25e79bbd`、snapshot `a2f11cea…`；`/api/website/v1/health` 200；首頁、`https://admin.ivykidschool.com/admin/login` 200；五校 `/public/booking-config/<校>` 的 `line_notify_enabled` 仍全為 `false`。
- **已生效（園方群組）**：有綁定的群組（部署時是義華；同日 10:20 起明華校也綁了群組）下一則卡片起多「參觀人數」、取消卡多「取消方」；「待標記」「11/28 參觀」「下週參觀」指令與 @ 選單新按鈕可用；到場結果卡多「下次聯絡」。
- **還沒生效（家長一對一）**：五校家長 LINE 通知都還關著，導航、會準時到、「我的預約」取消要等某校在後台打開才會出現；打開前照 11-16 段落先發布隱私權政策 LINE 段落，建議順便寫「可以在 LINE 回覆是否會到、取消預約」。
- **沒驗證**：真的群組裡打新指令、按下次聯絡；家長真機的會準時到、取消確認卡、手機 LINE 開導航（要本人操作）。

## 2026-11-20 園務同步端點：啟用步驟（`feature/ivy-management-sync-api-20261120`；合併部署後**預設關閉**）

沒有 migration、不新增表。合併部署後這支端點仍是 404，直到在 api 服務設 `WEBSITE_IVY_SYNC_KEY_HASHES`。規格 `docs/specs/2026-11-20-ivy-management-sync-api.md`。

| 服務 | 變數 | 說明 |
|---|---|---|
| api | `WEBSITE_IVY_SYNC_KEY_HASHES` | JSON 物件「校區 → 金鑰的 SHA-256（64 個 hex）」，例 `{"yihua":"<64 hex>"}`。只放雜湊、不放金鑰明文；校區必須是五校代號之一；格式不對 API 啟動失敗（錯誤訊息不帶值）。沒設或 `{}`＝關閉（404） |

**啟用**

1. 在自己的終端機產生金鑰與雜湊（金鑰只印在你的螢幕上，不寫檔、不貼對話）：

   ```bash
   python3 -c 'import secrets,hashlib; k=secrets.token_urlsafe(32); print("金鑰（只給園務）:", k); print("雜湊（設到 Railway）:", hashlib.sha256(k.encode()).hexdigest())'
   ```

2. Railway api 服務加 `WEBSITE_IVY_SYNC_KEY_HASHES={"yihua":"<上面的雜湊>"}`（要開別校就同一個物件多放幾個 key，各校各自一把金鑰）。重新部署。
3. 把**金鑰**（不是雜湊）交給園務那邊，放在園務的部署變數；園務每次請求帶標頭 `X-Ivy-Integration-Key: <金鑰>`，網址用**後台主機** `https://admin.ivykidschool.com/api/website/v1/integrations/ivy-management/leads?campus_key=yihua`。
4. **主機要設 `NUXT_ADMIN_HOST`**（見下方「後台搬到獨立子網域」）：設了才會「官網主機 www 一律 404、只有後台主機服務」；沒設時兩個主機都打得到這條路徑（仍要金鑰才給資料），建議先照該節把 `NUXT_ADMIN_HOST` 設好再啟用。
5. **冒煙測試**（金鑰用環境變數帶，不寫進指令；`read -rs` 不會回顯也不進 shell 歷史）：

   ```bash
   read -rs IVY_SYNC_KEY && export IVY_SYNC_KEY      # 貼上金鑰後按 Enter
   BASE=https://admin.ivykidschool.com/api/website/v1/integrations/ivy-management/leads
   curl -sS -H "X-Ivy-Integration-Key: $IVY_SYNC_KEY" "$BASE?campus_key=yihua&limit=2" | python3 -m json.tool | head -60   # 200，items 最多 2 筆
   curl -sS -o /dev/null -w '%{http_code}\n' -H "X-Ivy-Integration-Key: wrong" "$BASE?campus_key=yihua"                      # 401
   curl -sS -o /dev/null -w '%{http_code}\n' "$BASE?campus_key=yihua"                                                         # 401（沒帶標頭）
   curl -sS -o /dev/null -w '%{http_code}\n' -H "X-Ivy-Integration-Key: $IVY_SYNC_KEY" "https://www.ivykidschool.com/api/website/v1/integrations/ivy-management/leads?campus_key=yihua"   # 404（官網主機）
   unset IVY_SYNC_KEY
   ```

   回應有 `next_cursor` 時，下一頁用 `&cursor=<next_cursor>`，取到 `null` 為止。注意：驗證失敗（含上面故意打的 401）每個來源 5 分鐘內最多 20 次，超過回 429。

**輪替金鑰**：產生新金鑰與雜湊，把 Railway 的雜湊換成新的並重新部署，再把新金鑰交給園務換掉舊的。每校只存一個雜湊，換掉到園務換好之間園務會收到 401（園務下一輪重拉即可，這支端點沒有狀態）；要零中斷就挑園務兩輪拉取之間的空檔做。舊金鑰疑似外洩就立刻換，不必等。

**關閉**：刪掉 `WEBSITE_IVY_SYNC_KEY_HASHES`（或設成 `{}`）並重新部署，路由不再掛上，一律 404；只關單一校區就把那個 key 從物件拿掉。

**觀測**：驗證失敗記 WARNING（`app.integrations.ivy_management`，含來源 IP、校區、有沒有帶標頭，不含金鑰）；成功記 INFO（校區、回傳筆數、是否最後一頁）。不寫稽核表。

## 2026-11-20 後台成效統計第四輪：可讀性（PR #130，已部署 main `19a52c2b`）

[PR #130](https://github.com/wu0010802-stack/ivy-website-admin/pull/130)（feature `cdf5be3e`）PR 組 CI 全綠（含 E2E），Codex 自動審查沒有意見。等 CI 期間 main 併入 #129（成效統計補強七項）造成三處衝突（`README.md`、`DESIGN.md`、`SearchInsightsPanel.vue`），把 main 併進分支（`bf6d3a51`，兩邊內容都保留）後 PR 組 CI 重跑全綠（含 E2E）才合併。使用者要求合併；以 merge commit `19a52c2b` 併入 main，[main CI/CD 44715558517](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44715558517) 成功，台灣時間 18:17 完成。

- 只動 admin（`ContentInterestPanel.vue`、`SiteTrafficPanel.vue`、`CruxPanel.vue`、`SearchInsightsPanel.vue`、`LineInsightsPanel.vue`、`analytics/DailyBars.vue`，新增 `analytics/CountNote.vue`、`analytics/format.ts`）＋四個測試檔＋README／DESIGN.md。沒有 API、契約、migration、Railway 環境變數變更。`DailyBars` 是共用元件，招生統計「預約成效」的每日圖一起變。
- 部署後唯讀檢查（只發 GET、不登入）：正式 `/release.json` 的 base_commit 為 `19a52c2b53927201d85abd2a33c356e39de7a882`，snapshot `f3a5fc430c77e25ada11ec214ae5d15d8fca9b5f1459f87f106ab0116d9461ca`；線上 `AnalyticsView-CKYXx3UI.js`／`AnalyticsView-C4Pw9Vba.css` 有 `count-note`、`interest__label-part`、`crux__dist`、`line-insights__tables`、`interest-pages-records`，`DailyBars-uJo-F_UF.js` 有 `daily-bars__month`。
- 沒驗：登入後正式資料下的實際畫面（手機的各頁停留小卡、回訪表轉向、時段表七段、每日直條日期）、Safari 與手機實機。

## 2026-11-20 招生統計區域分析：往下捲時地圖不再壓在頁首與條件列上面（PR #128，已部署 main `2b088671`）

[PR #128](https://github.com/wu0010802-stack/ivy-website-admin/pull/128)（feature `9970e442`，併入 main 的 #115 與部署紀錄後為 `39e85222`）PR 組 CI 全綠（含 E2E）；推送組兩次被 concurrency 取消、重跑通過。等 #115 的 main run 44697755455 部署完才合併，沒有取代別人的 run。以 merge commit `2b088671` 併入 main，[main CI/CD 44703921774](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44703921774) 全部成功（web、admin、後端三組、E2E、Deploy）。

- 只動 admin 一行 CSS（`AreaMap.vue` 的 `.area-map__frame` 加 `isolation: isolate`）＋`tests/stack/admissions-area.spec.ts` 一條新測試＋README／DESIGN.md。沒有 API、契約、migration、Railway 環境變數變更。
- 部署後唯讀檢查：正式 `/release.json` 的 base_commit 為 `2b088671bc395b305842b7bf15fa26554070f365`，snapshot `219195c0c6871add5ce5d7479591ec5e859c811eeff0ffe7ad829a90d577af67`。使用者的 Chrome 新分頁開 `/admin/admissions-stats?campus=yihua&sub=area`（只讀 DOM、沒有注入樣式、沒有改資料）：`.area-map__frame` 計算值 `isolation: isolate`；地圖上緣捲到頁首後面 150px 時，頁首與條件列位置的最上層是頁首 `H1` 與分類列，條件列下方 60px 是里界 `<path>`（地圖照樣點得到）。修前同一個量法兩處都是里界 `<path>`。
- 沒驗：Safari 與手機實機（900px 以下條件列不黏，理論上不受影響）。

## 2026-11-20 成效統計補強七項：每月比較、統計健康檢查、AI 助理來源、找不到的網址、搜尋字詞分群、電話與 LINE 時段、爬蟲（PR #129，已部署 main `bac46d9a`）

[PR #129](https://github.com/wu0010802-stack/ivy-website-admin/pull/129)（feature `50f716bb`＋併 main `6853dddd`）。推送組 CI 被 concurrency 取消、重跑後全綠（含 E2E）；PR 組的 E2E 因此被擠掉，`gh run rerun --failed` 後通過，PR 變 CLEAN，以 merge commit `bac46d9a` 併入 main。[main CI/CD 44712323675](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44712323675) 前後端與 Deploy 成功。

- 範圍：backend（新服務 `monthly_service`／`stats_health`／`crawler_service`／`contact_hours_service`、新路由 `analytics_more_routes.py`、Search Console 字詞 500 列與分群、GA4 單日事件數、定期工作兩步、LINE 群組種類 `stats_health`）、web（來源 `ai`、404 回報、`server/plugins/crawler-hits.ts`、代理 `SERVER_ONLY_PATH` 加兩支）、admin（第五類「每月比較」、頁頂健康提示、四個新面板、Google 搜尋兩張表、LINE 通知頁總部群組開關）、契約。規格 `docs/specs/2026-11-20-analytics-more-design.md`。
- migration `a6c3e9f2d417`（接 `d8b1a9e5c274`）：新表 `engagement_monthly`、`not_found_daily`、`crawler_hits_daily`、`stats_health_runs`，`visit_requests` 兩條來源 CHECK 加 `ai`。只新增與放寬，不改寫既有資料，沒有事先備份。沒有 Railway 環境變數變更。
- 部署後唯讀檢查：`/release.json` base_commit `bac46d9a`；`/api/website/v1/health` 200；`admin.ivykidschool.com` 上 `/admin/analytics/{monthly,health,not-found,crawlers,contact-hours}` 未登入都回 401（不存在的路徑對照 404）；`www` 直接打 `/api/website/v1/public/crawler-hits` 回 404；後台 `AnalyticsView-*.js` 有「每月比較」「統計可能有狀況」「找不到的網址」「家長什麼時候按電話」「大家在找什麼」。沒有用爬蟲 UA 或 404 去打正式站（會寫進正式統計）。
- 每月彙總由定期工作每天第一輪算（部署後一分鐘內），11 月從 11/13 起算。
- 待使用者：總部 LINE 群組要收「官網統計異常」得在後台「LINE 通知」打開（預設不開）；GA4 那一項要正式站設 `WEBSITE_GA4_PROPERTY_ID` 才會查。
- 沒驗：登入後的實際畫面、LINE 實際推播、正式站上爬蟲與 404 的實際寫入。

## 2026-11-20 環境頁：章節卡只留章名、菜單書夾書籤、一天五餐盤子優先、五校分頁都接得上（PR #115，已部署 main `d13b4768`）

[PR #115](https://github.com/wu0010802-stack/ivy-website-admin/pull/115)（11-18 開的分支，11-20 rebase 到 `bb4a7a47` 後強制推送為 `14e4b76c`）PR 組 CI [44693001382](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44693001382) 全綠（含 E2E）；推送組 [44692993268](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44692993268) 被 concurrency 取消後 rerun 第 2 次全綠，以 merge commit `d13b4768` 併入 main。[main CI/CD 44697755455](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44697755455) 全部成功（web、admin、後端三組、E2E、Deploy 07:56:49–08:00:45Z）。

- 只動 web（`EnvironmentContent.vue`、`environment.css`、`utils/environment-windows.ts`）、admin 一行欄位提示（`EnvironmentPageView.vue`）＋測試、渲染快照、README／DESIGN.md。沒有 API、契約、migration、Railway 環境變數變更。
- 內容：章節卡只留章名、五校面板拿掉地址、戶外廣場拿掉「明華校」膠囊、菜單按鈕拿掉箭頭、營養餐點書加書頁與當月索引籤、一天五餐改盤子優先；修五校分頁只有義華接得上、桌機 WebKit 從 `#meals` 切換減少動態被推走 751px。
- 部署後唯讀檢查（只發 GET、擋追蹤與遙測、不送表單）：正式 `/release.json` 的 base_commit 為 `d13b4768d8909e5cea9e013e9224071f2b4354ae`，snapshot `5512e84a2d777643674926b1e2fcea76796fbf34baa6a9d3a90475f7f70c6ed8`；Playwright（真 Chrome 與 WebKit，1440×900、390×844）`/environment` 章節卡沒有小字與箭頭、索引籤寫「11 月」、一天五餐有 `--cols`、時間牌 19.2px（手機 16px）、五校逐一點分頁都和面板重疊 16px、面板沒有地址連結、無橫向捲動、無頁面錯誤。
- 沒驗：iPhone／Safari 實機、桌機懸停掀封面在實機的手感。

## 2026-11-20 後台成效統計第三輪 UI/UX：條件列黏住、每一類先講答案（PR #127，已部署 main `1f856c21`）

[PR #127](https://github.com/wu0010802-stack/ivy-website-admin/pull/127)（feature `d3f196b8`）PR 組 CI 全綠（含 E2E）；推送組被 concurrency 取消後重跑通過，以 merge commit `1f856c21` 併入 main。[main CI/CD 44686773382](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44686773382) 全部成功（web、admin、後端三組、E2E、Deploy），台灣時間 14:42 完成。

- 只動 admin（`AnalyticsView.vue`、`ContentInterestPanel.vue`、`SearchInsightsPanel.vue`、`analytics/DailyBars.vue`、新增 `analytics/RowsToggle.vue`）＋四個測試檔＋README／DESIGN.md。沒有 API、契約、migration、Railway 環境變數變更。`DailyBars` 是共用元件，招生統計「預約成效」的每日圖一起變。
- 部署後唯讀檢查（只發 GET、不登入）：正式 `/release.json` 的 base_commit 為 `1f856c210b6bc60804dd3c5cebc85019fa24ef4b`，snapshot `0cca7d817b3e921fbbfdbdbf562fe3166b14788c69f320c2babea0d66df5f6b7`；線上 `AnalyticsView-BFsnBGkt.js` 有 `analytics__bar` 的新樣式，內容興趣面板的 chunk 有「次進到預約頁」「顯示全部」等新文字。
- 沒驗：登入後四類的實際畫面（條件列黏住、兩句開頭、空表收成一列）、Safari 與手機實機。

## 2026-11-20 後台登入頁改版「後台的第一個畫面」（PR #121，已部署 main `65f338ea`，線上 `738e3118`）

[PR #121](https://github.com/wu0010802-stack/ivy-website-admin/pull/121) 在 feature `748f72cf` 的 PR 組與推送組（rerun）CI 全綠，之後只再併入 main（#122、#123 與部署紀錄，本機 admin typecheck 與全套單元測試 3,710 項通過，1 項負載逾時單獨重跑通過）成為 `6dd100c8`，以 merge commit `65f338ea` 推上 main；它自己的 main run 44666694394 排隊時被 #125 的 push 取代成 cancelled（不要重跑：舊快照會蓋回線上），接著的 [main CI/CD 44668034328](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44668034328)（main `738e3118`，含 #121、#122、#125）全部成功（web、admin、後端三組、E2E、Deploy），台灣時間 12:00 完成部署。改動內容見 README 的 2026-11-19「後台登入頁改版」。

- 只動 admin（`LoginView.vue` 重寫、新增 `composables/lastSignIn.ts`、`stores/auth.ts` 記住／忘掉回訪者、`AdminLayout.vue` 側欄加 `view-transition-name`、`style.css` 色票與登入專用字級）＋測試與 stack 基準（`login-chrome-darwin.png` 固定時間重拍、`editor-live-preview` 的 localStorage 白名單加回訪者兩個鍵）＋README／DESIGN.md。沒有 API、migration、Railway 環境變數變更。
- 和 #117（記住這台裝置 30 天）合併：#117 先上線，這版 rebase 時把勾選框、`remember=1`、`line_other_browser` 提示搬進新登入頁；`stores/auth.ts` 與 #124 的 `markStaffBrowser()` 並存。
- PR 過程：main 在等 CI 期間前進五次（#117、#120、#124、#122、#123 與各自的部署紀錄），README／DESIGN.md 頂部連續衝突；最後一次把 main 併進 feature（`git merge-base --is-ancestor` 確認已含 main），再在 main 上做 `--no-ff` merge 推上去，樹與 feature 頭相同，GitHub 自動把 #121 標成 merged。
- 部署後唯讀檢查（只發 GET、不登入、不送表單）：正式 `/release.json` 的 base_commit 為 `738e3118254761eb21eb777a787959493a02ef13`，snapshot `9a01eb321c521ecef40d04618a28e999687c4fa2032b9d0906c25f4cfc29dc80`；`https://admin.ivykidschool.com/admin/login` 回 200，Playwright（真 Chrome）1440×900 與 390×844 都是新版：左側 64px 深色側欄（手機為頂端深色列）、台灣時間問候「午安」、Email 欄、「記住這台裝置 30 天」、Google 與 LINE 兩顆、沒有水平溢出、登入鈕底在 579／464px；主控台只有未登入時 `/auth/me` 的 401（預期）。
- 沒驗：實際登入後的側欄展開轉場、回訪者畫面、Google／LINE 往返與「記住這台裝置」在正式站的行為（需要本人帳號）；Safari、Firefox、iOS／Android 實機、LINE 內建瀏覽器。

## 2026-11-20 後台「使用小技巧」搬到頁首＋小技巧頁改成可展開的清單（PR #122，已部署 main `7b84998f`）

[PR #122](https://github.com/wu0010802-stack/ivy-website-admin/pull/122) 以 merge commit 合併為 `7b84998f`（接在 #123 `b9726e76` 之後）；[main CI/CD 44665538553](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44665538553) 全部成功（web、admin、後端三組、E2E、Deploy），Deploy 台灣時間 11:18 完成。之後別的 session 併 #121、#125 的 run 44668034328（main `738e3118`）也包含這筆。

- 只動 admin（`AdminLayout.vue` 頁首、`nav.ts` 的 `SEARCH_ONLY_GROUPS`、`router/index.ts`、新增 `tips/pageSections.ts`、`TipsView.vue` 與三支測試）＋README／DESIGN.md，沒有 API、migration、Railway 環境變數變更。
- PR 過程：PR 組 CI 綠了兩次都因 main 前進（#120 部署紀錄、#124）在 README 頂部相鄰段落衝突，rebase 兩次；第三次把 README 段落放在 #124 那段下面避開相鄰。PR 組全綠後合併被分支保護擋下（推送那組被同 concurrency 取消），`gh run rerun` 推送組綠了才合併（這個 repo 不允許 `--auto`）。
- 部署後唯讀檢查（只發 GET、不登入）：正式 `/release.json` 的 base_commit 為 `7b84998f8c3c3371199a4dd33ca0d3f5dec23a4d`，snapshot `c519081145b7517c2dc6ee8fbc3ff8d7427f6dbea5235cdd06598e5854bc59d0`；後台入口 `index-B58x7_vi.js` 有 `top__tips`、「使用小技巧」、分類對照，沒有小技巧內文（內容只在 `TipsView-d9CrTCBK.js`，200，含 `until-found`、`onBeforematch`、搜尋與全部展開）。
- 沒驗：登入正式後台實際看頁首與小技巧頁（本機 vite dev＋假登入驗過 1440／1280／390／360）；iOS 實機；macOS stack `visual` 四張基準（頁首多一顆、側欄少一列）待重拍。

## 2026-11-20 後台招生統計：四類導覽與黏住的條件列（PR #125，已部署 main `738e3118`）

[PR #125](https://github.com/wu0010802-stack/ivy-website-admin/pull/125) 以 merge commit 合併為 `738e3118`（接在 #122 `7b84998f`、#121 `65f338ea` 之後）；[main CI/CD 44668034328](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44668034328) 全部成功（backend 三組、web、admin、E2E、Deploy Railway production）。這一筆部署同時帶上 #121（後台登入頁）與 #122（使用小技巧頁首）：#121 自己的 main run 44666694394 在排隊時被這次合併取代成 cancelled，不要重跑它（會用舊快照蓋回去）。

- 只改 `admin/` 與 `tests/stack`，後端、契約沒改，沒有 migration、沒有 Railway 環境變數變更。內容見 README 頂部 11-20「後台招生統計」段落與 DESIGN.md「招生統計：四類導覽與黏住的條件列」。
- API deployment：`0da2d72e-a619-4d03-a79c-7cb499bac489`；web deployment：`608bf1ff-188f-40f5-bcab-bfec3c520e41`，兩者 SUCCESS；部署 smoke（release、live API、CMS、首頁、後台入口）通過。
- PR 過程：第一輪 E2E 紅 5 條，都是 `admissions-area.spec.ts` 的「不橫向溢出」（1440 寬多 10px、390 寬多 23px）。原因是招生統計的分頁列不再用 el-tabs，少了 `.el-tabs__content` 自帶的 `overflow: hidden`，區域分析裡比容器寬的內容不再被裁掉；本機的假資料截圖沒涵蓋區域分析所以沒看到。`b412944a` 在內容區補回橫向裁切（`overflow-x: clip`，不支援時退回 `hidden`）後第二輪全綠。**是哪個元素比容器寬沒有查到**（當時正式站登入已失效、沒辦法在舊版上量），這個修正是恢復成和舊版一樣的行為。之後 main 連進幾筆（#124、#123 與它們的部署紀錄、#122、#121），README／DESIGN.md 頂部相鄰段落衝突三次，各段都留。
- 部署後唯讀檢查：正式 `/release.json` 的 base_commit 為 `738e3118254761eb21eb777a787959493a02ef13`，snapshot `9a01eb321c521ecef40d04618a28e999687c4fa2032b9d0906c25f4cfc29dc80`；線上 `/admin/assets/AdmissionsStatsView-ptN75Dz2.js` 有「招生轉換」「五校與廣告」「預約成效」「看名單」與 `stats-nav`，已經沒有「統計範圍：」。
- 沒驗：登入正式後台實際操作（分類切換、排序、未預繳數字卡、「查看」開單筆）；正式站招生訪視目前是 0 筆，總覽、班別、來源、接待、未預繳只看得到空狀態，有數字的版面只在假資料截圖與 E2E 的測試資料上看過。iOS／Safari 實機沒驗。
- 接著的 PR #126（來源「合併相近寫法」，會動後端與契約、沒有 migration）還沒併。

## 2026-11-20 環境頁美術收尾（PR #123，已部署 main `b9726e76`）

[PR #123](https://github.com/wu0010802-stack/ivy-website-admin/pull/123) 以 merge commit 合併為 `b9726e76`（接在 #124 的部署紀錄 `51387c74` 之後，兩邊沒有重疊檔案）；[main CI/CD 44662042293](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44662042293) 全部成功（web、admin、後端三組、E2E 23＋186＋83、Deploy），Deploy 台灣時間 10:45–10:48。

- 只改官網前端（`environment.css`、`environment-windows.ts`、`EnvironmentContent.vue` 與兩支測試），沒有 migration、沒有 Railway 環境變數變更。
- API deployment：`50aa43b7-ac6d-4053-9b11-7413cbb95a5f`；web deployment：`0bafc146-59e4-4db7-8f0f-662d95584554`，兩者 SUCCESS；部署 smoke（release、live API、CMS、首頁、後台入口）通過。
- PR 過程：第一次推分支時 push 與 pull_request 兩組 CI 同一 concurrency 群組，push 組被取消（設計如此）；PR 組全綠後，main 多了 #120 的部署紀錄、README 頂部相鄰段落衝突。README／DESIGN.md 的當日段落改成上線後隨這筆紀錄補回，PR 只留程式與測試，再跑一輪 CI 全綠後合併。
- 部署後唯讀檢查：正式 `/release.json` 的 base_commit 為 `b9726e761f6b010854c410376aaa94b9080f8739`，snapshot `04c35bac2da30ec89ac61aec5d4ab7f66eab374b0d03d8f8c9caa8b1d33c2cd9`；Playwright（擋外部追蹤、POST 本機回 204）在 1440×900 確認釘住敘事、引言在標題下、校園環境章頭靠左、五顆心色片 5 欄、小事說明 17.28px、黃卡縮成內容高且有球、舞台說明貼底、五校照片 7px 窗框、沒選中的角落透明、結尾積木 236／176／292；390×844 確認五校窗框、結尾積木與球沒被改到。兩個尺寸都沒有橫向捲動與頁面錯誤。
- 沒驗：iOS／Safari 實機。PR #115（`feature/environment-cleanup-20261118`）也改 `environment.css`／`EnvironmentContent.vue`，併之前要先接上這次的 main。

## 2026-11-20 成效統計資料核對與修正（PR #124，已部署 main `fc42b711`）

[PR #124](https://github.com/wu0010802-stack/ivy-website-admin/pull/124) 以 merge commit 合併為 `fc42b711`（接在 `6e724910` 之後，PR 上 CI 全綠）；[main CI/CD 44658983963](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44658983963) 前後端、E2E、Deploy Railway production 全部成功。

- 沒有 migration、沒有 Railway 環境變數變更。統計起算日用程式預設值 `analytics_stats_start = 2026-11-13`；要改再設 `WEBSITE_ANALYTICS_STATS_START`（後台 `STATS_START` 要一起改）。
- 部署後唯讀檢查：`/release.json` base_commit `fc42b7113527480fc700b2bb8a180d2fd5412ca8`（snapshot `9acb040f195cdd0c6c729907535bdd9e1a8391ceb4aaf9ee23886ea043b0fc44`）；後台 `AnalyticsView-CGVrlOxN.js` 有「起才列入統計」、`2026-11-13`、實際預約的新口徑與不計入說明，主程式有 `ivy_staff`；官網 entry chunk 的統計閘門已含 `webdriver`、自動化 UA 與 `ivy_staff` 判斷。
- 正式庫清理（使用者 11-20 上午用 `railway ssh` 執行，腳本在 Desktop checkout `output/analytics-data-20261120/remove-test-booking-visit.sql`）：刪掉 11-17 07:50–07:53 那次測試預約造訪的 `engagement_visits` 3 列，之後帶 `booking_done` 的造訪為 0；刪前完整備份 `/var/lib/postgresql/data/ivy-website-backups/before-analytics-cleanup-20261120.dump`。
- 沒驗：登入後的實際畫面（部署時後台登入已逾時）、`ivy_staff` 真的寫進上層網域、官網在這台瀏覽器不再送統計。使用者下次登入後台即會寫入記號。

## 2026-11-20 前台 cookie 帶來的後台統計補齊（PR #120，已部署 main `70b39bc7`）

[PR #120](https://github.com/wu0010802-stack/ivy-website-admin/pull/120) 以 merge commit 合併為 `70b39bc7`（合併前已併入 #117 與其部署紀錄 `44d8c801`，PR 在最終提交 `91c7ac4a` 上 CI 全綠）；[main CI/CD 44653131744](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44653131744) 全部成功（web、admin、後端三組、E2E、Deploy），台灣時間 09:41 完成部署。改動內容見 README 的 2026-11-19「前台 cookie 帶來的後台統計補齊」，規格 `docs/specs/2026-11-19-cookie-stats-design.md`。

- migration `d8b1a9e5c274`（合併時改接在 #117 的 `e7a4c1d9b3f2` 之後）隨 API 啟動自動套用：`engagement_visits` 加 `returning`、`browser_key`（含索引）、`campus_pref`，新表 `visit_remembered_daily`。只新增，依備份閘門規則不需事先備份。
- 部署後唯讀檢查：`/release.json` base_commit `70b39bc74e1eac73f12bcc45e2f02876abdf7e81`（snapshot `a008fd0a5045cd27182cc8cc8e7b8de658af0ed3fb676c1dbe2c15ae6b5ca395`）；`/`、`/visit`、`/api/website/v1/health` 回 200；後台網域 `GET /api/website/v1/admin/admissions/ad-conversions` 未登入回 401（不存在的路徑回 404）；帶瀏覽器文件請求標頭進站，`ivy_src` 含 22 字元匿名代號 `i`，HttpOnly、Secure、SameSite=Lax、90 天；後台 `AdmissionsStatsView`、`AnalyticsView` chunk 已含「回傳廣告平台」「同一瀏覽器」「帶著記住的校區」。
- 沒驗：內容興趣回報實際寫入 `browser_key`、記住預約計數、後台新表格在正式資料下的畫面（會寫正式庫或要登入，只有自動測試）。新統計從部署後才開始累積。
- **待使用者**：隱私權政策分析 cookie 段落補匿名代號那句（擬稿在規格「上線前要做的事」），部署時尚未補。首頁五校卡「切到這一校」的計數口徑從這次部署起改變，前後期比較要注意。
- 沒有 Railway 環境變數變更。

## 2026-11-20 後台「記住這台裝置」30 天＋手機 LINE 登入修正（PR #117，已部署 main `71038291`）

[PR #117](https://github.com/wu0010802-stack/ivy-website-admin/pull/117) 以 merge commit 合併為 `71038291`（接在 `d23ac090` 之後）；[main CI/CD 44637204515](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44637204515) 全部成功（web、admin、後端三組、E2E、Deploy），台灣時間 11-20 07:34 完成部署。改動內容見 README 的 2026-11-19「後台『記住這台裝置』保持登入 30 天＋手機 LINE 登入修正」。

- API deployment：`e556263b-7284-48a4-ad62-1c072284d98d`；web deployment：`b6ade874-590c-4578-b935-b4201bf137b8`，兩者 SUCCESS；部署 smoke（release、live API、CMS、首頁、後台入口）通過。
- migration：API 啟動時套用 `d5e1f7a3b9c2 -> e7a4c1d9b3f2`（`sessions.remember`，只新增有預設值的欄位，沒有事先備份），log 顯示 `Database schema ready: e7a4c1d9b3f2`。既有 session 一律視為沒勾，行為不變。
- 部署後唯讀檢查：正式 `/release.json` 的 base_commit 為 `710382916b11c618da214c496fc084a6c656f32b`，snapshot `937a760d3d10b60b706122f86726b040a1ebf3ba191b5825a4798556065f2542`；`/`、`/api/website/v1/health` 回 200；`https://admin.ivykidschool.com/api/website/v1/auth/line/login?remember=1` 回 302 到 LINE 授權網址，帶 `disable_auto_login=true` 與 PKCE S256，握手 cookie 為 `__Host-ivy_line_oauth`（HttpOnly、Secure、SameSite=Lax、Max-Age 600）；`/auth/providers` 回 Google、LINE 皆開。
- 部署後 API log 只有既有的門牌資料同步連高雄市資料站 ConnectTimeout，與本次無關。
- 沒驗：勾選後實際拿到 30 天 cookie、iPhone 上的 LINE 登入，要本人操作。正式庫目前沒有帳號綁 LINE（11-17 23:14 自行解除後，重新綁定的 callback 沒有回來），要到「我的帳號」重新綁定；關掉自動登入後，每個瀏覽器第一次用 LINE 登入要輸入 LINE 的 Email 與密碼。
- 沒有 Railway 環境變數變更。

## 2026-11-19 資安審查三項修正（PR #119，已部署 main `b0d12fd8`）

[PR #119](https://github.com/wu0010802-stack/ivy-website-admin/pull/119) 以 merge commit 合併為 `b0d12fd8`（接在 #118 `cead8b64` 之後，兩邊沒有重疊檔案）；[main CI/CD 44556385449](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44556385449) 全部成功（web、admin、後端三組、E2E、Deploy），台灣時間 23:53 完成部署。改動內容見 README 的 2026-11-19「資安審查三項修正」。

- API deployment：`faf92994-d547-45ac-8a22-1e4360a6f836`；web deployment：`620d7b21-6cef-49e5-8d58-e171694994df`，兩者 SUCCESS；部署 smoke（release、API、CMS、首頁、後台入口）通過。
- 部署後唯讀檢查：正式 `/release.json` 的 base_commit 為 `b0d12fd86c0aff21386455af35d477f656bb46cc`；`/api/website/v1/public/slots/`、`/public/site/`、`/public/booking-config/yihua/` 的 307 `Location` 改成站內路徑（部署前帶 API 內網主機），跟著轉址回 200；`/`、`/visit`、`/api/website/v1/health` 回 200。
- 沒驗：錯誤推播的兩類節流與 LINE 群組拉回解除綁定只有自動測試，正式站沒有實際觸發（不製造假錯誤、不動真群組）。
- 沒有 migration 或 Railway 環境變數變更。

## 2026-11-19 GA4 事件不再被 CSP 擋下＋換頁標題與選校步驟（PR #118，已部署 main `cead8b64`）

[PR #118](https://github.com/wu0010802-stack/ivy-website-admin/pull/118) 以 merge commit 合併為 `cead8b64`；[main CI/CD 44553363616](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44553363616) 全部成功，台灣時間 23:35 完成部署。改動內容見 README 的 2026-11-19「官網追蹤修正」。

- 部署後 GET 正式 `/release.json`：base_commit 為 `cead8b648594e6f790e4ed3f218f69c8ee47a8e5`，snapshot `a1281f130de480442b83b8da4a4ee79142fecfbfdbc36d764eee13ffed0c2f5b`；首頁回應的 CSP `connect-src` 已含 `https://*.google.com`。之後的 #119（main `b0d12fd8`）接著部署，包含這次的修正。
- 部署後正式站實測（Playwright，不改 CSP；送往 Google／Meta／OpenAI 的請求本機回 204，對官網的 POST 全部本機攔下，不寫正式庫、不發通知）：帶 `gclid` 進站 → `/visit` → `/visit/yihua` → `/curriculum` → `/about`，`page_view` 全部送出、標題正確、同一個 session；預約表單送出後送出 `generate_lead`（`campus_key=yihua`、`entry=visit_page`）與 OpenAI `appointment_scheduled`。剩下的 CSP 違規只有刻意不放行的 `stats.g.doubleclick.net`、`www.google.com.tw/ads/ga-audiences`。
- 合併前 CI：PR 全綠（web、admin、後端三組、E2E）；合併最新 main 後本機 web typecheck 與 165 檔、2,498 項單元測試通過。
- GA4 後台（使用者要求、用 Chrome 調整）：「允許廣告個人化的進階設定」307 區 → 0 區，其餘信號相關設定原本就關。Google Ads 轉換欄要等真實預約（匯入延遲 24–48 小時）才看得到，尚未驗證。
- 沒有 migration、API 或 Railway 環境變數變更。

## 2026-11-19 三輪 QA 的預約、內容與通知修正（PR #116，已部署 main `f3f886bb`）

[PR #116](https://github.com/wu0010802-stack/ivy-website-admin/pull/116) 以 merge commit 合併為 `f3f886bb`；[main CI/CD 44546520651](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44546520651) 全部成功，台灣時間 22:58 完成部署。改動內容見 README 的 2026-11-18「三輪 QA 修正交接」「ChatGPT（Codex）資安複核」與 2026-11-19「Claude 審查 ChatGPT 分支並修正 CI」。

- API deployment：`4eda0195-fffa-4b31-bc50-44bb97e57d40`；web deployment：`629c7fa6-24f4-490b-b63c-e614c1fe6c48`，兩者 SUCCESS。
- snapshot：`adb0ad700a67412036791e8e825265cb17f3596cda6cba6b797cf0e89ed155ea`；部署後 GET 正式 `/release.json`，base_commit 為 `f3f886bbe9fda9a1eb560d3db698d1c184ec2692`；`/`、`/visit`、`/api/website/v1/health` 皆回 200。
- 部署後 API log：定期工作每 60 秒一輪、`failed_steps=[]`，換上新的通知發送鎖後沒有錯誤。期間沒有待送通知，所以實際寄送這一段還沒在正式站觀察到。同時段有門牌資料同步連高雄市資料站 ConnectTimeout 的 Traceback，與本次無關。
- 合併前 CI：11-18 原提交的後端有 23 項 LINE 測試失敗（共用的案件比對被改成沒帶 id 就回 409），11-19 修正後 PR 全綠；同步 main（#114）後再跑一輪也全綠：web、admin、後端三組、E2E。
- 審查記下、未改碼（頻率×嚴重度 <5）：寄送途中資料庫斷線時該批直接中止、這筆不記失敗次數，靠 60 秒租約到期後重領；租約被接手時 drain 可能提早結束，等下一輪；`process_outbox_batch` 收 session 但另開連線（正式呼叫端傳的是乾淨 session，不受影響）；家長取消端點的契約仍標 body 選填。
- 沒有 migration 或 Railway 環境變數變更。家長取消預約時，沒帶案件 id 的舊頁面改回 409（正式站官網一直都有帶 id）。

## 2026-11-19 WebKit 重整定位＋離頁停止轉場遮罩（PR #114，已部署 main `ccb1dcc8`）

[PR #114](https://github.com/wu0010802-stack/ivy-website-admin/pull/114) 審查後 squash 合併為 `ccb1dcc8`；[main CI/CD 44541544780](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44541544780) 全部成功，台灣時間 22:25 完成部署。改動內容見 README 的 2026-11-17「環境頁正式版 WebKit 重整修正」與 2026-11-18「WebKit 重整時停止舊頁面的轉場遮罩工作」。

- API deployment：`fc34cebf-c06f-4bb5-b870-e71d6d8abb7f`；web deployment：`42cbcc78-0932-4417-a13c-7fc99c8547d8`，兩者 SUCCESS；部署 smoke（release、live API、CMS、首頁、後台入口）通過。
- snapshot：`84ae5dbc84805b59caa75afc44f581d90f35443fa48877c07d9821d17f4bc71d`；部署後 GET 正式 `/release.json`，base_commit 為 `ccb1dcc823bd4555aa268534778f4f6bf19b17f4`；`/environment`、`/curriculum`、`/` 皆回 200。
- 合併前 CI：PR 的 web 資安檢查曾被 GHSA-fc5q-39xc-vjpf（picomatch）擋下，該公告已由 GitHub 撤回（Withdrawn），重跑後 audit 閘門通過，沒有加放行清單。PR 與 push 兩輪重跑全綠：web 型別／165 檔單元／build、admin、後端三組、E2E（含正式版 WebKit 桌機與手機、完整 stack、公開站四視口）。
- 分支作者的本機驗證（本次未重跑）：正式版 HTTPS 的 Chrome／WebKit 各桌機與手機 46 項通過、2 項依手機設計略過；WebKit 手機重整／返回／延遲圖片各重複三次，18 項通過。
- 審查後留待觀察、未改碼（頻率×嚴重度 <5）：`beforeunload` 後沒有真的離頁（`tel:`、下載、按停止）且遮罩還沒做好時，該頁不再產生遮罩，下一次整頁載入就恢復；`/environment` 重整／整頁返回改成先等 `load`、沒有上限，慢網路下先捲動可能在 load 後被拉回離開位置（重整與返回多半命中快取，load 很快）。第三方像素在 load 之後才注入，不會拖住這段等待。
- 沒有 migration、API 或 Railway 環境變數變更。Safari／iPhone 實機未驗證。

## 2026-11-17 環境頁「拱窗打開」部署（main `14900354`）

[PR #113](https://github.com/wu0010802-stack/ivy-website-admin/pull/113) 合併，首次 [main CI/CD 44052734893](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44052734893) 全部成功，環境頁 B 設計、真正互動測試與減少捲動讀寫已於 2026-11-17 台灣時間 17:18 部署。

- API deployment：`3afac61a-6b59-472f-9756-93efa4889517`；web deployment：`88f2da29-ba96-4f62-9ac3-228f0b271901`，兩者 SUCCESS。
- snapshot：`7a5a3e4f51804ab6de542ad18cd13c0e959c4308acefe1539d0abf7980276f8c`；2026-11-18 重新 GET 正式 `/release.json` 仍確認 base_commit 為 `1490035417baab94928d0dd648d02e9ead6affb5`。
- 正式 Chrome 桌機／手機唯讀驗收通過；正式 WebKit 驗收找到圖片載入後原生 hash 定位覆蓋還原位置，另修正轉場背景工作在 beforeunload 後讀取 Blob 的問題，兩者由 PR #114 於 11-19 部署（見上段）。
- 沒有 migration、API 或 Railway 環境變數變更。Safari／iPhone 實機未驗證。

## 2026-11-17 園方 LINE 群組互動（`feature/line-group-20261117`，已部署 main `065dc4b9`）

規格 `docs/specs/2026-11-17-line-group-interactions-design.md`。[PR #112](https://github.com/wu0010802-stack/ivy-website-admin/pull/112) 已在完整 CI 通過後合併；[main CI/CD](https://github.com/wu0010802-stack/ivy-website-admin/actions/runs/44042656688) 已全部成功，API／web 於台灣時間 16:07 完成部署。上線前已以唯讀交易核對正式庫：目前僅義華綁定群組，已驗證且未離開，沒有需要重新驗證的舊群組。

- API deployment：`1377cbb1-c46d-4048-b1a5-02caf3c44c42`，web deployment：`044914fa-a409-4bfe-bd74-ee6c4bb77e49`，兩者均為 `SUCCESS`。
- release snapshot：`6e46e69ce0a7d6085a7e225bba6525ec633e181caf13fa3df9c72a2df669d454`；正式網域 `/release.json` 的 `base_commit` 已核對為 `065dc4b9146f454dbf478c639d82ec33ad587124`。
- migration `d5e1f7a3b9c2`（接在 `c4d2e8a1f6b3` 之後）只新增兩張表（`line_group_settings`、`line_digest_runs`），不改既有資料，不必先備份。啟動紀錄確認 migration 成功；另以唯讀交易核對正式 `alembic_version` 為該版本、兩張新表均存在。
- 驗證：PR 與 main 的全部 CI 成功，包括 web/admin 型別、單元測試、建置、後端三組 PostgreSQL、契約、部署腳本、兩組 E2E。正式網域的 release、production/live health、已發布 CMS、首頁與後台登入入口均回 200；CI 的 Railway 網址 smoke 亦通過。
- 本次未變更 Railway 環境變數或群組設定；未代送真實 LINE 訊息。
- 沒有新的環境變數。群組功能走既有的主官方帳號（`WEBSITE_LINE_MESSAGING_*`）；該帳號的 webhook 要維持「Use webhook」開著，且允許加入群組（原本群組推播就需要）。按鈕（postback）與 @ 偵測不需要在 LINE 後台另外設定。
- 預設行為變更：已驗證並綁校區的群組，上線後隔天早上起收「每日摘要」，不再逐筆收「即將參觀」卡片；不想要的群組在後台「LINE 通知」關掉該群組的摘要開關。
- 推播則數：每日摘要每群組每個有參觀的日子 1 則；查名單、確認卡、結果卡、說明、@選單都是 reply，不計則數；@所有人只有當天異動，那一次多 1 則。

**上線後人工檢查（真群組，使用者操作）**
1. 在真群組按卡片按鈕，看稽核有沒有記到按的人的 `userId`（postback 不保證有，沒有的話稽核只記群組）。
2. `{everyone}` 在群組是否真的 @到所有人（用一筆今天的預約測新預約或改期）。
3. 手機 LINE 上卡片按鈕、確認卡、結果卡與原因、來源分類選擇卡的顯示。
4. 「到後台填完整資料」在手機 LINE 點開後，是否跳到外部瀏覽器、登入後落在案件頁。

另外：招生入學的隱私權政策補招生用途（規格 Q1）仍待處理；本功能沒有新增蒐集的個資種類。

## 2026-11-16 後台與 LINE 串聯七項（`feature/line-integrations-20261116`，已部署 main `45d9eb94`）

規格 `docs/specs/2026-11-16-line-integrations-design.md`。migration `b3e8d1c4f9a7` 只新增三張表、放寬 `ad_conversion_jobs.platform` 檢查（加 `'line'`），不改既有資料、不必先備份。除了群組推播改成卡片，其他功能都要設變數或在後台打開才有作用。

| 服務 | 變數 | 用途 |
|---|---|---|
| api | `WEBSITE_LINE_<YIHUA\|MINGHUA\|CHONGDE\|INTERNATIONAL\|RENWU>_CHANNEL_SECRET`、`…_ACCESS_TOKEN` | 各校自己的官方帳號（Messaging API 的 Channel secret 與長效 Channel access token），兩個一起設；家長 LINE 通知、我的預約、好友數。沒設的校區只能用 `WEBSITE_LINE_MESSAGING_*` 那個帳號 |
| api | `WEBSITE_LINE_TAG_ID`、`WEBSITE_LINE_CAPI_TOKEN`、`WEBSITE_LINE_CAPI_TEST` | 到場、預繳回傳 LINE 廣告（Conversion API）。TAG_ID 和 web 的 `NUXT_PUBLIC_LINE_TAG_ID` 同一個；TOKEN 由 LINE 企業管理平台發；TEST=true 時事件帶 test_flag |

**上線步驟（使用者）**
1. 先發布隱私權政策（規格附錄 A 兩段），再做下面任何一步。
2. 家長 LINE 通知用各校帳號時：LINE Developers → 該校官方帳號 → Messaging API，取 Channel secret 與 long-lived access token 設進 Railway api；Webhook URL 填後台「LINE 通知 → 官方帳號與本月額度」列出的 `…/line/webhook/<校>`，開「Use webhook」。OA Manager 的回應模式若是「聊天」，存檔後回 LINE Developers 確認 Use webhook 仍開著。
3. 後台「LINE 通知 → 家長 LINE 通知」替該校選帳號；用自己的手機預約一筆、按「用 LINE 接收通知」、傳送代碼，確認收到「已開啟 LINE 通知」，再在官方帳號傳「我的預約」。取消那筆，確認 LINE 收到取消卡片。
4. 圖文選單：OA Manager → 圖文選單，新增一格動作「文字」、內容「我的預約」；不要另設同字的關鍵字自動回應。
5. 系統狀態「LINE 官方帳號」一列看得到每個帳號本月用量；用到八成會列為要注意。免費的輕用量每月 200 則，推到群組依群組人數計。
6. LINE 廣告轉換回傳：先確認台灣帳號能在 LINE 企業管理平台發 Conversion API token，設三個變數（TEST=true），標記一筆有 LINE 廣告點擊的預約到場，到 LINE 後台看測試事件，再把 TEST 拿掉。

## 編班與缺額（2026-11-15，`feature/admissions-roster-20261114`；**未合併、未部署**，合併與部署等業主開口）

招生入學多第三個分頁「編班與缺額」，設計見 `docs/specs/2026-11-14-admissions-roster-gap-design.md`。

- **migration `d4b7e1a95c26`**：只新增四張表（`roster_classes`、`roster_students`、`roster_tier_targets`、`roster_snapshots`），不改既有資料，上一版程式不讀新表，**不需要部署前備份閘門**。可逆（downgrade 刪四張表）。
- **功能開關**：跟著 `WEBSITE_ADMISSIONS_ENABLED`，關閉時路由不掛、分頁不出現。**2026-10-04 唯讀實測正式站招生路由已掛（開關是開的）**，合併上線後分頁會直接出現給有 `admissions.read` 的人；要先確認是否要等園方準備好再合併。
- **沒有新環境變數、沒有新排程、沒有新外部服務。**
- **個資**：新增在籍幼生的姓名、生日與特教生、原住民標記（比姓名生日更敏感），可見範圍與編班表相同（該校分校管理者、接待、總管理者）；稽核紀錄不放這些值。隱私權政策目前沒有寫在籍幼生資料的用途與保存，上線前請業主確認要不要補。
- **上線前只查、不改**（唯讀；正式庫沒有對外位址，請使用者用 `!` 在已 `railway link` 的目錄跑）：下學年年級目標會直接讀 `grade_intake_targets` 的 (下一學年, 上學期)，正式站若留有 10-05 以前設定的名額會直接顯示成「目標人數」。查詢：

  ```sh
  cd ~/Desktop/ivy-website-admin
  cat > /tmp/roster-intake-check.sql <<'SQL'
  SELECT campus_key, school_year, semester, grade, target_seats
  FROM grade_intake_targets
  WHERE school_year >= 116
  ORDER BY campus_key, school_year, semester, grade;
  SQL
  B64=$(base64 < /tmp/roster-intake-check.sql | tr -d '\n')
  railway ssh --service Postgres --environment production -- \
    "echo $B64 | base64 -d | PGOPTIONS='-c default_transaction_read_only=on' psql \"\${DATABASE_URL:-postgresql:///railway?user=postgres}\" -X -P pager=off"
  ```

  有 (116, 1) 的列：列給業主，不要自行刪。沒有列就不用處理。
- **規格 §13 待業主回覆**：已離園、已退預繳的紀錄要留多久（目前一直留著、只在收合的清單裡看得到）。
- **正式站的看板目前是測試資料**：上線時不回補既有的已預繳卡片（規格 §7），編班表一開始是空的，要請各校自己建班與貼上名單。

## GA4 與 Meta Pixel（2026-11-12 程式，`feature/integrations-20261112`；預設全關，沒設變數就和現在完全一樣）

依 2026-10-03 裁定（有 cookie、不做同意橫幅、尊重 DNT／GPC、揭露放隱私權政策）。規格見 `docs/specs/2026-11-12-external-integrations-design.md` 第 1 節。**只動 web**：沒有 migration、api 不用動；Google Ads、LINE Tag 這次不做。

**兩個變數（web 服務）**

| 變數 | 格式 | 說明 |
| --- | --- | --- |
| `NUXT_PUBLIC_GA_MEASUREMENT_ID` | `G-` 加大寫英數，例如 `G-ABC123DEF4` | GA4 網站資料串流的評估 ID |
| `NUXT_PUBLIC_META_PIXEL_ID` | 純數字（8–20 碼） | Meta Pixel ID（可沿用舊站 ivykids.tw 的 Pixel，由使用者決定） |

- Nitro 把環境變數灌進設定時會先當 JSON 解析，純數字的 Pixel ID 因此變成數字，程式已處理。**例外**：大於 `9007199254740991` 的 Pixel ID（16 位且開頭 `9007` 以上）解析時就失真了，程式偵測到會視同未設定、**不會載入**；這種 ID 要連雙引號一起填成變數值（例如 `"9876543210987654"`），才會被當字串保留完整。驗證步驟 5 一定要確認 Meta 的請求真的送出。

- 兩個可以只設一個。格式不符（例如貼成舊版 `UA-…` 或 GTM 的 `GTM-…`）視同未設定，什麼都不會載入。
- 都是執行期讀取的變數（`nuxt.config.ts` 的預設是空字串，不讀建置時的值）：存檔、讓 web 重新部署就生效，程式不用改。**關閉**：刪掉變數並確認 web 有重新部署（用 CLI 刪變數不會自動重新部署）；訪客瀏覽器裡已存的 `_ga*`、`_fbp` cookie 留到各自到期。
- 兩個都沒設：頁面不載任何外部腳本，公開頁 CSP 字串與現在一字不差（`web/tests/third-party-analytics.spec.ts` 鎖住）。

**程式做了什麼**（`web/app/plugins/third-party-analytics.client.ts`、`web/app/utils/third-party-analytics.ts`、`web/shared/third-party-analytics.ts`）

- 直接載 `gtag.js` 與 `fbevents.js`（`createElement`），**不用 GTM**（GTM 讓有容器權限的人能注入任意腳本到和後台同源的網站）、不用 inline script。
- 2026-11-13 起兩支外部腳本等整頁 `load` 之後、主執行緒有空才載入（`whenPageSettled`，手機效能）；事件先排在 queue 裡。進站 2–3 秒內就離開的訪客 GA／Pixel 不會記到。驗證時要等頁面載完再看 Network。
- 瀏覽器開了「不要追蹤」（DNT）或 Global Privacy Control 就整個不載入。只看自己的 ID 與 DNT／GPC，`NUXT_PUBLIC_TELEMETRY_ENABLED` 關掉不影響這兩個。
- `/visit/manage`（修改連結的識別碼在網址 hash）、`/admin`、`/preview` 完全不送事件：第一頁就是這些頁面時連腳本都不載入；載入後 SPA 換頁進去，換頁前先暫停（GA 用 `ga-disable-<ID>`、Pixel 用 `consent revoke`），離開再恢復。
- GA：`send_page_view:false`，換頁自己送 `page_view`，`page_location` 自組為「origin＋pathname＋只留 `utm_*`／`gclid`／`gbraid`／`wbraid`／`fbclid`」，不帶 hash；`allow_google_signals`、`allow_ad_personalization_signals` 都關。Pixel：`autoConfig` 關（不自動偵測按鈕點擊、頁面 metadata），每次換頁 `PageView`。
- 預約成功：只有伺服器回 `status === 'confirmed'` 才送 GA `generate_lead`、Pixel `Lead`，參數只有白名單的 `campus_key`（五校之一）與 `entry`（CTA 入口代碼，預約表單是 `visit_page`），不送收據編號、修改連結或任何個資。
- CSP（`web/server/utils/security-headers.ts`）：哪一個 ID 有設才加哪一家的 `script-src`／`connect-src`／`img-src` 來源，後台 CSP 不動。GA 的 `connect-src` 自 2026-11-19 起含 `https://*.google.com`（Google 官方 GA4 CSP 基準）：GA4 連結 Google Ads 之後，`gtag.js` 把事件改送 `analytics.google.com`（`*.analytics.google.com` 配不到裸網域）、失敗再退回 `www.google.com/g/collect`，原本兩個都被擋，GA4 一筆都收不到。**沒放行** Google 訊號／再行銷名單用的 `stats.g.doubleclick.net` 與 `www.google.<國碼>/ads/ga-audiences`（廣告個人化是關的），Console 會看到這兩支 CSP 違規，屬預期。

**上線步驟（每一步都要本人登入，程式不會自己做）**

1. **先發布隱私權政策**：後台「全站與素材 → 隱私權政策」。初稿第 5 段已寫入 GA4 與 Meta 像素（用途、預約成功只傳校區、DNT／GPC 不載入、可用瀏覽器設定拒絕）；補完【待確認】、填日期、發布。若只打算開其中一個，發布前把另一個的條列與相關句子刪掉；兩個都不開就不必發布這一版第 5 段。截至 2026-11-12 正式站還沒發布政策（`/privacy` 404）。
2. **GA4**：建立資源與「網站」資料串流，複製評估 ID。在該串流的「強化評估」（齒輪）：**關掉「頁面變更（根據瀏覽器記錄事件）」**——程式已自己送 `page_view`，開著會讓每次換頁（含首頁章節錨點 `#…`）多算一筆，而且那一筆是 Google 的腳本送的，沒有經過程式的 `page_location` 清洗；建議也關「表單互動」。管理 → 資料收集中的 Google 訊號維持關閉。
   - **新建的 GA4 資源會被 Google 自動升級成代碼管理工具容器（`GTM-…`），一定要做這步**：容器裡的「Google Analytics G-…」代碼預設勾著「略過重複的網頁內設定執行個體」，程式的 `send_page_view:false`、`allow_google_signals:false` 都會被忽略，結果每次進站多一筆**未清洗網址**的 `page_view`（2026-11-12 正式站實測）。處理：串流詳情 → Google 代碼「進行代碼設定」→ 代碼 → 該 GA 代碼 → 配置設定 → 配置參數加 `send_page_view`、`allow_google_signals`、`allow_ad_personalization_signals` 三個，值都填 `false` → 儲存 → 提交並發布版本。發布後約 30 分鐘 gtag.js 的 CDN 才換新；驗證時每頁只該有一筆 `en=page_view`、`dl` 只帶 `utm_*`、`npa=1`。
3. **Meta Pixel**：沿用舊站的 Pixel 或新建（由使用者決定；沿用的話新舊網域的事件會進同一個 Pixel，之後可用網域區分）。Events Manager → 該 Pixel → 設定：**關掉「自動進階比對」與「自動事件」**（程式已把 `autoConfig` 關掉，後台也關才雙保險，預約表單有 Email 與電話欄位）。新建資料集時：要先有「商家資產管理組合」；建立視窗預設勾的「連結到 Meta 的轉換 API」取消；建好後設定頁還要關「自動包含更詳細的頁面和商品資訊」（AI 抓頁面內容）。Pixel 一定送完整網址（`dl`／`rl` 含所有 query，hash 不送），程式管不到。
4. **Railway web 服務**設 `NUXT_PUBLIC_GA_MEASUREMENT_ID`、`NUXT_PUBLIC_META_PIXEL_ID`，等重新部署完成。
5. **驗證**（用沒開 DNT 的瀏覽器）：開首頁，DevTools 的 Network 看得到 `googletagmanager.com/gtag/js`、送往 `analytics.google.com`（或 `*.google-analytics.com`）的 `collect`（`en=page_view`，`dl` 沒有 hash）與 `facebook.com/tr`；Console 除了 `stats.g.doubleclick.net`、`ga-audiences` 兩支之外沒有 CSP 違規；GA4「即時」與 Meta Pixel Helper 看得到 `page_view`／`PageView`。開一個預約修改連結，Network 不應出現任何送往這兩家的請求。用測試資料預約一次成功（驗完到後台取消這筆預約），看到 `generate_lead`／`Lead`。開 DNT 再開首頁，不應載入任何一家。

**程式端沒辦法驗證的**：真實 GA4／Meta 後台是否收得到、強化評估與自動比對的設定是否真的關掉，只能在正式站設好變數後照步驟 5 實測。

## Google Ads：把 GA4 的「預約成立」匯進去當轉換（2026-11-13，`feature/ads-click-ids-20261113`；不加新代碼、不加新變數）

**做法**：不裝 Google Ads 自己的轉換代碼（`AW-…`）。GA4 已在正式站運作，官網每筆線上預約成立都會送 `generate_lead`（官網送單一建立就是 `confirmed`）；把這個事件在 GA4 標成重要事件、連結 GA4 與 Google Ads、再到 Google Ads 匯入成轉換即可。沒選 `AW-` 代碼的理由：要多放行 CSP 網域（`googleadservices.com`、`doubleclick.net`、`www.google.com`）、訪客瀏覽器多一組廣告 cookie、隱私權政策第 5 段要再改，換到的只是回報快一點。

**程式只改一處**：`page_location` 保留的參數多了 `gbraid`、`wbraid`（`web/shared/third-party-analytics.ts`）。Google 廣告在 iOS 上拿不到 `gclid` 時改帶這兩個點擊代碼，原本會被濾掉。

**現況限制**：線上預約只有義華校開放（`slots`），明華、崇德、國際、仁武是 `paused`，那四校的廣告量不到預約，只能看點擊數與電話。廣告的到達頁用 `/visit/yihua`，最終網址可加 `?utm_campaign=<代碼>`（小寫英數、底線、連字號，32 字內），後台「成效統計」會分開算。

**步驟（都要本人登入；選單名稱以當時畫面為準）**

1. **GA4 → 管理 → 重要事件**：把 `generate_lead` 設成重要事件（清單裡還沒有就手動新增這個名稱）。
2. **GA4 → 管理 → 產品連結 → Google Ads 連結**：連到要投廣告的 Google Ads 帳戶（同一個 Google 帳號要同時是 GA4 的編輯者與 Ads 的管理員）。連結設定裡的「個人化廣告」關掉（程式本來就送非個人化）。舊站 ivykids.tw 上有 `AW-16479438373`，園方可能已有 Ads 帳戶，可以沿用。
3. **Google Ads → 管理 → 帳戶設定 → 自動標記**：確認是開的（廣告點擊才會帶 `gclid`／`gbraid`／`wbraid`）。
4. **Google Ads → 目標 → 轉換 → 新增轉換動作 → 匯入 → Google Analytics 4 資源（網站）**：勾 `generate_lead`。計算方式選「一次」（同一位家長重複送不重複算），類別選「提交待開發客戶表單」。
5. **驗證**：在首頁網址後面加 `?gclid=test123` 進站，Network 裡送往 `analytics.google.com`（或 `*.google-analytics.com`）的 `collect` 其 `dl` 要帶著 `gclid=test123`；Console 除了 `stats.g.doubleclick.net`、`ga-audiences` 兩支之外不該有 CSP 違規。廣告開跑後，從真的廣告點進來預約一次（驗完到後台取消），24–48 小時內 Google Ads 的轉換欄應該加一。

**還沒驗、要在正式站實測的**

- `allow_google_signals` 關著時，重要事件仍會匯進 Google Ads（Google 文件只說這個設定關掉個人化與再行銷，沒有明講轉換；匯不進來時再評估要不要打開，打開前要改隱私權政策）。
- GA4 連上 Ads 之後，`gtag.js` 會不會多連 `stats.g.doubleclick.net`、`www.google.com` 而被 CSP 擋（看 Console；被擋不影響 GA4 自己的事件）。
  - **2026-11-19 實測答案：會，而且影響 GA4 自己的事件。** 11-16 連結之後 `gtag.js` 把 GA4 事件也改送 `analytics.google.com`、退回 `www.google.com/g/collect`，兩個都被 CSP 擋，GA4 每日使用者 11-17 起掉到個位數、28 天內重要事件 0，匯進 Ads 的轉換因此永遠是 0。修正見上面 GA4 段落的 CSP 說明（`fix/tracking-csp-20261119`）；`stats.g.doubleclick.net` 與 `ga-audiences` 維持擋下。
- 隱私權政策第 5 段目前寫 GA4 用來「了解網站的使用情形與廣告的成效」、預約成功時只告訴 Google 有一筆預約與校區，已涵蓋這個用法；要不要明寫「Google Ads」由園方決定。

## ChatGPT 廣告：OpenAI 評估像素回報「預約成功」（2026-11-15 程式，`feature/openai-ads-pixel-20261115`；預設關，沒設變數就和現在完全一樣）

規格見 `docs/specs/2026-11-15-openai-ads-pixel-design.md`。**只動 web**：沒有 migration、api 不用動。沿用 GA4／Meta Pixel 的規則（有 cookie、不做同意橫幅、尊重 DNT／GPC、揭露放隱私權政策）。

**一個變數（web 服務）**

| 變數 | 格式 | 說明 |
| --- | --- | --- |
| `NUXT_PUBLIC_OPENAI_PIXEL_ID` | 英數、底線、連字號，6–64 字 | 廣告管理平台（ads.openai.com）「轉換 → 資料來源」那顆 Web Pixel 的 Pixel ID |

- 執行期變數：設好、web 重新部署就生效；刪掉並重新部署就關。格式不符視同未設定。沒設時不載任何 OpenAI 的腳本，公開頁 CSP 一字不變（`web/tests/openai-ads-pixel.spec.ts` 鎖住）。
- 設了之後 CSP 多放行 `script-src https://bzrcdn.openai.com`、`connect-src https://bzr.openai.com`、`img-src https://bzr.openai.com`；後台 CSP 不動。官方文件另外要求的 `connect-src https://bzrcdn.openai.com` **刻意不放行**（見下面「自動進階比對」）。訪客瀏覽器多三個第一方 cookie：`__oppref`（廣告點擊代碼，30 天）、`__obref`（隨機瀏覽器代碼，365 天）、`__oaiq_consent`（SDK 記目前是不是暫停中；官方文件沒列，2026-11-15 實測看到）。

**程式做了什麼**（和 GA4／Pixel 同一組檔案）

- 用 `createElement` 載 `https://bzrcdn.openai.com/sdk/oaiq.min.js`，和另外兩家一樣等整頁 `load` 之後、主執行緒有空才載；DNT 或 Global Privacy Control 開著就不載。
- **只回報一件事**：伺服器回 `status === 'confirmed'` 時送標準事件 `appointment_scheduled`（`{ type: 'customer_action' }`），不帶校區、入口、收據編號、修改連結或任何個資。不送 `page_viewed`。
- 廣告點擊代碼（落地頁網址上的 `oppref`，平台在廣告點擊時自動加）在進站當下就讀出來傳給 SDK 的 `init`：SDK 延後載入，家長在那之前站內換頁的話網址上已經沒有它。
- `/visit/manage`、`/admin`、`/preview` 完全不送：第一頁就是這些頁面時不載；載入後 SPA 換頁進去，換頁前先 `oaiq('consent', false)` 暫停，離開再 `consent(true)`。SDK 平常會自己送診斷事件（載入、分頁切到背景），暫停後一筆都不送（2026-11-15 以真的 SDK 實測）。暫停會把 `__oppref` 刪掉，所以程式先把廣告點擊代碼記在記憶體，離開時重新 `init` 帶回去，同一次造訪的歸因不會斷；家長若就在修改頁關掉分頁，下次回來的預約就歸因不到廣告（那時通常已經預約過了）。事件帶的網址本來就只有 origin＋pathname，不含 query 與 hash。
- **「自動進階比對」由官網關掉**：這個功能會掃頁面上的 Email／電話／姓名欄位，雜湊後跟事件一起送。平台上沒有開關——網頁像素一律啟用，`https://bzrcdn.openai.com/pixel-config/v1/<PIXEL_ID>.json` 回的是 `"automatic_advanced_matching_enabled":true`（2026-11-15 建好像素後實測；編輯像素的視窗裡也沒有這個選項）。預約表單有這些欄位、隱私權政策寫明不傳送，所以官網在載入 SDK 前包一層 `fetch`（`keepOpenaiAutoMatchingOff`），只攔 SDK 取那份設定檔的請求、直接回「關」，不連外；CSP 不放行 bzrcdn 的 `connect-src` 當第二道（攔截失效時請求會被 CSP 擋掉，主控台會出現違規，功能仍然是關的）。對照實驗（`output/openai-ads-pixel/verify-aam.cjs`，真的 SDK、假資料、事件在本機攔下）：沒有攔截時事件帶著 Email、電話、名字的雜湊；有攔截時 SDK 自己回報 `automatic_advanced_matching: disabled`，事件裡沒有任何使用者欄位。
- 廣告的追蹤參數（行銷活動層已填）：`utm_source=chatgpt&utm_medium=cpc&utm_campaign=chatgpt-five-campuses&utm_id={campaign_id}&utm_content={ad_id}`。`utm_medium=cpc` 讓後台「成效統計」把這些造訪歸在「廣告」，`utm_campaign` 是後台看得到的活動代碼（小寫英數、底線、連字號，32 字內）。`oppref` 是平台的保留參數，不能自己寫進範本。

**上線步驟（都要本人登入）**

1. **隱私權政策第 5 段補上第三項工具**再開變數（規則同 GA4／Pixel：先發布政策再開）。建議的條列與句子：
   - 「OpenAI 評估像素（OpenAI，ChatGPT 的經營者）：計算 ChatGPT 廣告帶來多少人預約。OpenAI 會在您的瀏覽器設定 cookie（名稱以 `__o` 開頭），用來辨識這次造訪是不是從 ChatGPT 的廣告來的。」
   - 原本「Google 與 Meta 會收到您的 IP 與瀏覽器資訊」「這兩項工具」等句子要改成涵蓋三家；對 OpenAI 只告知「有一筆預約成功」，不含校區。
2. **廣告管理平台 → 轉換 → 建立資料來源**（Web Pixel）。按「建立」等於同意 OpenAI 的《轉換條款》。2026-11-15 已建：名稱「常春藤官網」，Pixel ID `H3LXGVGDAfgHkdJ1svTjbe`（Pixel ID 會出現在公開頁面裡，不是機密）。
3. 「自動進階比對」平台上關不掉，由官網擋（見上）。上線後要確認它真的沒開：見步驟 6。
4. **轉換 → 轉換事件 → 建立**：基準事件選「已排定預約」（`appointment_scheduled`）、資料來源選那顆像素、點擊後歸因 30 天。2026-11-15 已建：「官網預約參觀成功」。
5. **Railway web 服務**設 `NUXT_PUBLIC_OPENAI_PIXEL_ID`，等重新部署完成（改變數前先看有沒有別的部署在跑）。
6. **驗證**：資料來源的三點選單 →「測試」，填官網網址開始測試；在開出來的官網用測試資料預約一次成功（驗完到後台取消這筆預約），回「事件串流」要看到一筆帶 Test 標籤的 `appointment_scheduled`。DevTools 的 Network 看得到 `bzrcdn.openai.com/sdk/oaiq.min.js` 與送往 `bzr.openai.com` 的請求，**不應該有** `bzrcdn.openai.com/pixel-config/…` 的請求（被官網攔下了）；Console 沒有 CSP 違規（有的話代表攔截失效、靠 CSP 擋下，要查 SDK 是不是改了取設定檔的方式）。送往 `bzr.openai.com` 的內容裡要看到 `"automatic_advanced_matching":"disabled"`，預約成功那一筆不應該有 `"user"` 欄位。開一個預約修改連結，不應有送往 `bzr.openai.com` 的事件。
7. **行銷活動 → 編輯 → 轉換事件 → 新增事件**，把步驟 4 的事件掛上去，行銷活動的「轉換次數」欄才會有數字。

**程式端沒辦法驗證的**：平台是否真的收得到事件、轉換是否歸到行銷活動，只能在正式站設好變數後照步驟 6 實測。SDK 是 OpenAI 的外部腳本，行為可能隨版本改變；上面「只帶 origin＋pathname」「不掛換頁事件」「從 `window.fetch` 取設定檔」是 2026-11-15 當時的版本，SDK 大改版後要重跑 `output/openai-ads-pixel/verify-aam.cjs` 那個對照實驗。

## LINE Tag：LINE 廣告回報頁面瀏覽與「預約成功」（2026-11-16 程式，`feature/cookie-web-prefs-20261116`；預設關，沒設變數就和現在完全一樣）

第四家第三方追蹤，沿用 GA4／Meta Pixel／OpenAI 的整套規則（有 cookie、不做同意橫幅、尊重 DNT／GPC、揭露放隱私權政策）。**只動 web**：沒有 migration、api 不用動。

**一個變數（web 服務）**

| 變數 | 格式 | 說明 |
| --- | --- | --- |
| `NUXT_PUBLIC_LINE_TAG_ID` | UUID（`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`，大小寫不拘） | LINE 廣告管理後台（`admanager.line.biz`）「事件管理（Event Manager）→ LINE Tag」裡那顆 Tag 的 Tag ID（也出現在後台給的安裝程式碼 `_lt('init', { customerType: 'account', tagId: '…' })` 裡） |

- 執行期變數：設好、web 重新部署就生效；刪掉並重新部署就關。格式不符視同未設定。沒設時不載任何 LINE 的腳本，公開頁 CSP 一字不變（`web/tests/line-tag.spec.ts` 與 `third-party-analytics.spec.ts` 鎖住）。
- **CSP 設了之後多放行**：`script-src https://d.line-scdn.net https://tag.flvcdn.net`（`lt.js` 與它再載入的 `ltag.js`）、`img-src https://tr.line.me`（事件是 1x1 圖片請求 `tr.line.me/tag.gif`）。`connect-src` 不動；後台 CSP 不動。**刻意不放行** `apm.yahoo.co.jp`：`ltag.js` 是 LINE Yahoo 共用的標籤引擎，內有往那個網域送資料的程式，而且它讀的是完整網址（含 hash），不受下面的網址清洗影響；台灣站用不到，被 CSP 擋下時主控台會有違規訊息，屬預期。
- 訪客瀏覽器多第一方 cookie：`__lt__cid`（瀏覽器代碼，約兩年）、`__lt__sid`（工作階段，30 分鐘），localStorage 另有一份 `__lt__cid`。隱私權政策第 5 段要補第四項工具（見上線步驟 1）。

**程式做了什麼**（和另外三家同一組檔案：`web/shared/third-party-analytics.ts`、`web/app/utils/third-party-analytics.ts`、`web/app/plugins/third-party-analytics.client.ts`、`web/server/utils/security-headers.ts`）

- 用 `createElement` 載 `https://d.line-scdn.net/n/line_tag/public/release/v1/lt.js`，等整頁 `load` 之後、主執行緒有空才載；`_lt` 的 queue stub 與官方 snippet 相同，事件先排在 queue。DNT 或 Global Privacy Control 開著就不載。
- **兩種事件**：每個頁面送一次 `_lt('send', 'pv', [tagId])`；伺服器回 `status === 'confirmed'` 時（與 GA／Pixel／OpenAI 同一個呼叫點 `reportBookingLead`）送 `_lt('send', 'cv', { type: 'Conversion' })`。轉換不帶校區、入口、金額、收據編號、修改連結或任何個資。
- **不送個資、不開進階比對**：`init` 只有 `customerType`、`tagId`、`allowSync: false`、`$location`；不帶 `tel`、`email`、`externalId`、`deduplicationKey`（LINE 的進階比對／重複事件比對就是靠這幾個欄位，傳了才會雜湊後送出），也不設 `autoLink`、`syncByLCS`、`syncByLIFF`（跨網域同步）。
- **網址清洗**：`lt.js` 預設把完整網址放進每個請求（`b_u`、`b_q`、`b_h`＝hash）。`init` 另外傳一個自己的 `$location`（`lineTagLocation`）：origin＋pathname＋只留 `utm_*`、`gclid`、`gbraid`、`wbraid`、`fbclid` 與 LINE 廣告自己的點擊代碼（`ldtag_m`、`ldtag_cl`、`ldtag_t`、`lt_r`、`srclt`，`lt.js` 在 init 時從網址讀，濾掉會歸因不到廣告），hash 一律空。實測：預設會送 `b_h=%23hash-id`、`b_q=…secret=1`；帶 `$location` 後兩者都沒有。例外：`lt.js` 自己出錯時的 `err.gif` 會帶完整網址（內建、改不了），修改頁因為根本不載入而不受影響。
- `/visit/manage`、`/admin`、`/preview` 完全不送：第一頁就是這些頁面時不載；載入後 SPA 換頁進去就不呼叫 `send`（`lt.js` 沒有同意／暫停 API，也不掛 `pushState`／`popstate`，實測 `history.pushState` 到修改頁後 3 秒內 0 個請求）。
- 載入前不把 `pv` 排進 queue（queue 載入時才依序處理，所有 `pv` 都會讀到載入當下的網址），只記「有一次要送」，載入時補送當下那一頁，與 Meta Pixel 同一個做法。

**2026-11-16 實測紀錄**（臨時腳本 `output/cookie-web-prefs/line-tag-probe.cjs`，真的 `lt.js` 3.7.0、假 Tag ID、送往 LINE 的追蹤請求一律 `route.fulfill(204)`，沒有真的送出事件）：載入的 script 只有 `https://d.line-scdn.net/n/line_tag/public/release/v1/lt.js` 與 `https://tag.flvcdn.net/ltag.js`；打到的網域只有 `tr.line.me`（`/tag.gif?…&e=pv`、`&e=cv&d0=Conversion`，皆為 img 請求）；沒有 fetch／XHR／sendBeacon；ltag.js 在 5 秒內沒有額外請求。**沒驗到的**：真實的 `tr.line.me` 回應若帶 `X-Z-BurlS` 標頭，`ltag.js` 會去 fetch 標頭裡列的網址（`no-cors`），那些網址 CSP 不會放行、會被擋；上線後要在 DevTools Console 看有沒有 CSP 違規，有的話再決定是否放行（先確認是什麼網域）。

**上線步驟（都要本人登入）**

1. **隱私權政策第 5 段補上第四項工具**再開變數（規則同 GA4／Pixel：先發布政策再開）。建議的條列：「LINE Tag（LINE 廣告）：計算 LINE 廣告帶來多少人瀏覽與預約。LINE 會在您的瀏覽器設定 cookie（名稱以 `__lt__` 開頭）。」對 LINE 只告知頁面瀏覽與「有一筆預約成功」，不含校區與個資。
2. **LINE 廣告管理後台 → 事件管理 → LINE Tag**：建立（或取用）Tag，複製 Tag ID。**關掉**後台上的自動功能：進階比對（Advanced Matching）、自動事件蒐集等 Tag 設定裡有的開關。
3. **轉換（Conversion）**：在 LINE Tag 底下建立「預約參觀成功」的轉換，事件類型選 Conversion（對應程式送的 `cv`）。
4. **Railway web 服務**設 `NUXT_PUBLIC_LINE_TAG_ID`，等重新部署完成（改變數前先看有沒有別的部署在跑）。
5. **驗證**：DevTools Network 要看到 `lt.js`、`ltag.js` 與送往 `tr.line.me/tag.gif` 的圖片請求（`e=pv`）；請求的 `b_u` 沒有 hash、`b_q` 只有歸因參數；Console 沒有 CSP 違規（除了預期的 `apm.yahoo.co.jp`，若出現）。在官網用測試資料預約一次成功（驗完到後台取消），要看到一筆 `e=cv`、`d0=Conversion`；LINE 廣告後台「事件管理」的測試工具（Tag 詳細頁的事件檢視）要看到 Page View 與 Conversion。開一個預約修改連結，不應有送往 `tr.line.me` 的請求。

**程式端沒辦法驗證的**：LINE 後台是否真的收得到事件、轉換是否歸到廣告，只能在正式站設好變數後照步驟 5 實測。`lt.js` 是 LINE 的外部腳本，行為可能隨版本改變；上面「只在 init 與送事件時讀 `$location`」「圖片請求」「不掛換頁事件」是 3.7.0 當時的行為，大改版後要重跑上面的實測腳本。

## 網站來源、這台裝置記住預約、到場與預繳回傳廣告平台（2026-11-16 程式，`feature/cookie-features-20261116`；migration `a7c3e9f1b250` 只新增欄位與表）

規格 `docs/specs/2026-11-16-cookie-features-design.md`。前兩項不用設變數，部署後就生效；第三項預設全關。

- **網站來源**（`ivy_src`，web 的 `server/middleware/01.attribution.ts`）：跟著 `NUXT_PUBLIC_TELEMETRY_ENABLED`（正式站本來就開）。送出預約時寫進 `visit_requests.first_touch_*`／`last_touch_*`；後台案件明細多一列「網站來源」、招生統計「參觀預約」多一張「網站來源」表、案件匯出多四欄。上線前的預約都是「沒有記錄」。代理多轉 `DNT`、`Sec-GPC` 兩個標頭給 api。
- **這台裝置記住預約**（`ivy_visit_remember`，正式站是 `__Host-ivy_visit_remember`）：送單成立時發，值是修改連結的 token、期限同連結；預約頁上方顯示「您已預約…」，按「修改或取消預約」換家長 session 進 `/visit/manage`。園方重新產生連結、案件取消或完成時自動失效。
- **到場、預繳回傳廣告平台**（`backend/app/ad_conversions/`）：每家「ID＋伺服器端金鑰」兩個都設才啟用、只設一個 api 拒絕啟動。設了之後新的預約才會記點擊識別碼（之前的預約不會回傳）；「標記已到場」與招生訪視「已預繳」排入 `ad_conversion_jobs`，API 定期工作每 60 秒送出，失敗重試 5 次，原因記在 `last_error`。不送姓名、電話、Email 或它們的雜湊。

| 平台 | Railway api 變數 | 去哪裡拿 |
|---|---|---|
| GA4（再匯入 Google Ads） | `WEBSITE_GA4_MEASUREMENT_ID`（同 web 的 `G-KERZKPSV2H`）、`WEBSITE_GA4_API_SECRET` | GA4 管理 → 資料串流 → 網站串流 → Measurement Protocol API 密鑰 → 建立 |
| Meta | `WEBSITE_META_PIXEL_ID`（同 web 的像素 ID）、`WEBSITE_META_CAPI_TOKEN`；`WEBSITE_META_GRAPH_VERSION` 預設 `v26.0` | 事件管理工具 → 資料集（像素）→ 設定 → 轉換 API → 產生存取權杖 |
| ChatGPT 廣告 | `WEBSITE_OPENAI_PIXEL_ID`（同 web 的 `H3LXGVGDAfgHkdJ1svTjbe`）、`WEBSITE_OPENAI_CAPI_KEY` | 廣告管理平台 → 轉換 → 資料來源「常春藤官網」→ Conversions API 金鑰 |

**開啟步驟**：1. 隱私權政策第 5 段補上「到場、預繳會以點擊識別碼回傳廣告平台」（擬稿在規格附錄 A）並發布。2. 一次把要開的那家兩個變數設好（只設一個 api 會起不來；2026-11-13 曾因變數分兩次設造成停機，相依變數一次到位）。3. 在平台後台把事件設成轉換：GA4 把 `visit_attended`、`deposit_paid` 標成重要事件再匯入 Google Ads；Meta 用自訂事件 `VisitAttended`、`DepositPaid` 建自訂轉換；ChatGPT 廣告建自訂事件 `visit_attended`、`deposit_paid`。4. 用測試資料走一次：預約（從帶 `?utm_source=test` 的網址進站）→ 後台標記到場 → 一分鐘後查 `ad_conversion_jobs.status`。

**未驗證**：GA4 Measurement Protocol 送的事件沒有帶 session_id，GA 報表裡這兩個事件的「工作階段來源」可能是 (not set)，匯進 Google Ads 後能不能歸到原本的廣告點擊要實測；Meta 只靠 fbc／fbp 比對，比對率會比帶雜湊個資低（業主不送個資的取捨）。

## Google Search Console 與 CrUX（2026-11-12 程式，`feature/integrations-20261112`；預設全關，沒設變數就和現在完全一樣）

規格見 `docs/specs/2026-11-12-external-integrations-design.md` 第 3、4 節。**只動 api 與後台**：沒有 migration、不存任何資料到資料庫（查到的結果只放 api 程序記憶體）、不新增依賴；web 不用動。後台「成效統計」兩處用到：**「瀏覽與速度」多一區「Chrome 真實使用者」**（CrUX：Google 從 Chrome 使用者蒐集的官網速度，手機與電腦的 p75 與好／需要改善／不佳比例，附近 25 週走勢）、**「怎麼來、怎麼逛」多一區「Google 搜尋」**（Search Console：點進官網、出現次數、點進去的比例、平均排名，前 25 個搜尋字詞、前 25 個頁面、裝置別，期間跟著整頁的近 7／28／90 天）。兩者都只有總管理者看得到（權限同成效統計其他全站數據 `admissions.stats`），沒設定時只顯示一行「尚未設定」。

**四個變數（api 服務）**

| 變數 | 內容 | 說明 |
| --- | --- | --- |
| `WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON` | 服務帳戶金鑰**整份 JSON** | 要有 `client_email` 與 `private_key`；啟動時驗證，格式不對 api 拒絕啟動，錯誤訊息不含金鑰內容。只放 Railway，不進 repo、不貼進對話或文件 |
| `WEBSITE_GOOGLE_SC_PROPERTY` | `sc-domain:ivykidschool.com` 或 `https://www.ivykidschool.com/` | Search Console 資源。**要和 Search Console 左上角那個資源的類型一致**：「網域」資源寫 `sc-domain:網域`，「網址前置字元」資源寫完整網址（含結尾斜線）。**和上一個要同時設**，只設一個 api 拒絕啟動 |
| `WEBSITE_GA4_PROPERTY_ID` | `563982090` | GA4 資源編號（純數字 6–12 位，管理 → 資源設定）。選填；與 Search Console 共用同一個服務帳戶（要把它加進該 GA4 資源的「檢視者」），用來唯讀讀 Google 廣告各活動每月花費與預約轉換（`app/insights/ga4_ads.py`）。格式不對 api 拒絕啟動，錯誤訊息不含值 |
| `WEBSITE_CRUX_API_KEY` | GCP 的 API key | 只用來呼叫 Chrome UX Report API。查的網站是 `WEBSITE_PUBLIC_ORIGIN`（沒設就是 `WEBSITE_ADMIN_ORIGIN`，正式站是 `https://www.ivykidschool.com`） |

**GA4 廣告花費（2026-11-16，`feature/ad-roi-20261116`，未部署）**：招生統計 → 廣告成效的 Google 花費來源，選填，沒設時 Google 列顯示「未設定」，其他功能不受影響。

1. GA4 資源 `563982090` → 管理 → 資源設定：確認幣別是新台幣（TWD）、時區是台北（Asia/Taipei）；不是的話畫面會提醒：幣別不是 TWD 時，Google 列花費後面標幣別、表下多一行「Google 花費以 X 計。」；時區不是台北時多一行「Google 花費依 <時區> 切月份。」。
2. GA4 資源 `563982090` → 管理 → 資源存取管理：把 Search Console 服務帳戶的 email（`WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON` 裡的 `client_email`）加為「檢視者」。
3. 該服務帳戶所屬的 Google Cloud 專案：啟用「Google Analytics Data API」。
4. Railway api 服務設 `WEBSITE_GA4_PROPERTY_ID=563982090`（需先有服務帳戶變數；改變數會重新部署，先確認沒有人在部署）。
5. 驗證：後台招生統計 → 廣告成效，Google 列的花費顯示數字而不是「未設定」或「讀取失敗」。
6. 各里結婚對數隨既有「公開地理資料同步」一起抓，不需要新變數。

四個變數分三組：Search Console 要服務帳戶 JSON 與資源兩個一起設；CrUX 只要金鑰；GA4 廣告花費要同一個服務帳戶 JSON 加 `WEBSITE_GA4_PROPERTY_ID`（沒有服務帳戶時只設編號不會生效）。三組互不影響：只設 CrUX 的金鑰就只有「Chrome 真實使用者」有資料，Google 搜尋仍顯示「尚未設定」。

**程式做了什麼**（`backend/app/insights/`）

- **Search Console**：用服務帳戶金鑰簽 RS256 JWT（既有的 `joserfc`，scope `https://www.googleapis.com/auth/webmasters.readonly`）向 `oauth2.googleapis.com/token` 換 access token，記憶體快取到過期前 5 分鐘。`searchAnalytics.query` 一次查四種（總計、搜尋字詞、頁面、裝置，每種最多 25 列、一次只問一個維度），結果依「資源＋期間＋維度」快取 6 小時，同一份同時只向 Google 要一次。頁面只回路徑（不含網域、查詢字串）。期間最長回到 16 個月前、結束日不能是未來。
- **CrUX**：History API `records:queryHistoryRecord`，origin 層級，PHONE 與 DESKTOP 各查一次，LCP／INP／CLS 的 p75 與好／需要改善／不佳比例，最近 25 個視窗（每週一格、各涵蓋 28 天），每個裝置快取 12 小時。Google 回 404 代表 Chrome 使用者數量不夠，後台顯示「Chrome 使用者數量還不夠，Google 尚未提供這個網站的數據」（不是錯誤）。
- **金鑰不外洩**：CrUX 的 API key 只放 `X-Goog-Api-Key` 標頭，不放網址（httpx 的 INFO 紀錄會印出完整網址，2026-11-10 Facebook 同步曾因此把 token 寫進 log）。access token、JWT、私鑰都不進網址、log、例外訊息與 API 回應；Google 失敗時後台只看到「<步驟>（HTTP n）」，不帶 Google 的回應內容。外部請求的 User-Agent 是 `Mozilla/5.0 (compatible; ivy-website-search-insights/1.0)` 與 `…ivy-website-crux/1.0`，不帶帳號或 email。
- **資料延遲**：Search Console 的資料約晚 2–3 天，期間最後兩三天的數字會偏少（後台區塊有一句小字）。CrUX 是 28 天滾動、每週更新；網域 2026-11-11 才從 Wix 換過來，前幾週混有舊站資料（後台也有一句小字）。

**上線步驟（每一步都要本人登入，程式不會自己做）**

1. **GCP 建專案**：<https://console.cloud.google.com/> 建一個新專案（例如 `ivy-website-insights`；沿用 Google 登入用的專案也可以，由使用者決定）。這兩支 API 都不收費，用量遠低於免費額度。
2. **啟用兩支 API**：APIs & Services → Library，搜尋並啟用「Google Search Console API」與「Chrome UX Report API」。
3. **建服務帳戶與 JSON 金鑰**：IAM & Admin → Service Accounts → Create（不用授予任何 IAM 角色）→ 建好後進該帳戶 → Keys → Add key → Create new key → JSON，下載到本機（下面叫 `~/Downloads/ivy-sc-key.json`）。記下帳戶的 email（`…@….iam.gserviceaccount.com`）。
4. **在 Search Console 把服務帳戶加成使用者**：<https://search.google.com/search-console/> 選官網的資源 → 設定 → 使用者和權限 → 新增使用者 → 貼服務帳戶 email → 權限選「**受限**」（唯讀）。沒做這步查詢會回 HTTP 403。
5. **建 API key 並限制**：APIs & Services → Credentials → Create credentials → API key → 建好後 Edit → API restrictions → Restrict key → **只勾「Chrome UX Report API」**。（Railway 的出口 IP 不固定，不設應用程式限制。）
6. **Railway api 設三個變數**：三個都要加 `--skip-deploys`，全設完再重新部署一次——只設其中一個再部署會因為成對檢查讓 api 起不來（本檔「2026-10-06 預約方式拿掉 inquiry」那段記過 Google OAuth 變數打錯、重部署後 api 回 502 的前例）。JSON 金鑰從檔案讀入，不要貼在命令列（會留在 shell 歷史）：

   ```bash
   railway variable set WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON --stdin --skip-deploys -s api -e production < ~/Downloads/ivy-sc-key.json
   railway variable set 'WEBSITE_GOOGLE_SC_PROPERTY=sc-domain:ivykidschool.com' --skip-deploys -s api -e production
   railway variable set WEBSITE_CRUX_API_KEY --stdin --skip-deploys -s api -e production   # 貼上 API key 後按 Ctrl-D
   rm ~/Downloads/ivy-sc-key.json                  # 設完就刪本機檔（金鑰只該留在 Railway）
   railway redeploy -s api -y                      # 或在 Railway 後台按 Redeploy
   ```

7. **驗收**：後台「成效統計」。「瀏覽與速度」最下面的「Chrome 真實使用者」有手機與電腦的數字（或寫「Chrome 使用者數量還不夠」）；「怎麼來、怎麼逛」最下面的「Google 搜尋」有四個數字與兩張表。畫面上若寫「暫時讀不到…」，括號內是步驟與 HTTP 狀態：

   | 訊息 | 常見原因 |
   | --- | --- |
   | 取得 Google 權杖（HTTP 400／401） | 金鑰 JSON 不對、金鑰已在 GCP 刪除，或服務帳戶被停用 |
   | 簽署服務帳戶憑證（金鑰無法使用） | JSON 裡的 `private_key` 損壞（例如貼的時候換行被弄壞） |
   | 查詢 Search Console（HTTP 403） | 服務帳戶沒加成 Search Console 使用者、`WEBSITE_GOOGLE_SC_PROPERTY` 和資源類型不一致，或沒啟用 Search Console API |
   | 查詢 Search Console（HTTP 400） | 期間超出 Google 保留的 16 個月（正常使用不會遇到） |
   | 查詢 CrUX（HTTP 400／403） | API key 打錯、沒啟用 Chrome UX Report API，或 key 的 API 限制沒勾它 |
   | 查詢 CrUX（HTTP 429） | 超過 Google 的每分鐘查詢上限（預設 150；後台頁面有快取，正常用量遠低於此） |
   | 查詢 CrUX（沒有官網網址…） | api 沒設 `WEBSITE_PUBLIC_ORIGIN`／`WEBSITE_ADMIN_ORIGIN` |

   api log 對應只有一行 `Search Console 查詢失敗：…` 或 `CrUX 查詢失敗：…`（同樣只有步驟與狀態），確認沒有金鑰、token 或 Google 回應內容：`railway logs -s api | grep -E "Search Console|CrUX"`。

**關閉／回退**：刪掉三個變數（用 CLI 刪變數不會自動重新部署，要另外 redeploy）；後台立刻回到「尚未設定」。程式沒有 migration，回退舊版程式不受影響。金鑰外洩或換人時：在 GCP 刪掉該金鑰、重新建一把，再照第 6 步換進 Railway。

**程式端沒辦法驗證的**：測試用 `httpx.MockTransport` 照 Google 文件的回應形狀假造（簽章用測試時現產的 RSA 金鑰，假 Google 會真的驗 JWT 的簽章、`iss`、`scope`、`aud`），**沒有用真實的服務帳戶、Search Console 資源或 CrUX 資料連過 Google**。設好變數後請照第 7 步實測，特別是 `WEBSITE_GOOGLE_SC_PROPERTY` 的資源類型寫法與 CrUX 對新網域（2026-11-11 才換過來）是否已有足夠樣本。

## 外部存活監測：UptimeRobot（2026-11-12 規格第 5 節，不寫程式，帳號與通知收件人由使用者決定）

正式站已有 GitHub Actions 的 `.github/workflows/uptime.yml`（排程寫每 10 分鐘，**實際平均一天約 3 次、最長隔 26 小時**：2026-11-06 到 12-21 只執行了應有次數的 2.2%，11-13 停機 20 分鐘那次完全沒抓到；見下方「前端錯誤回報與外部存活監測」）。UptimeRobot 免費方案是**另一條獨立的外部監測**，補它三個不足：5 分鐘一次、通知收件人不用綁在「最後改排程的人」、不依賴 GitHub 的排程（GitHub 負載高時會略過）。兩個可以並存。**這個帳號不能由 agent 代辦**——需要本人註冊並決定誰收通知。

1. 到 <https://uptimerobot.com/> 註冊免費帳號（免費方案：50 個監測、5 分鐘一次、email 通知）。**註冊前請本人看一眼 <https://uptimerobot.com/terms>**：免費方案 2024 年曾限非商業用途，2026-11-12 查到的官方條款已改成任何用途（含商業）都可用，但說明中心與定價頁仍有舊說法；若條款又改回去，改用同類服務（例如 Better Stack 的免費方案），下面三個監測的設定通用。
2. 建三個監測（Add New Monitor，間隔 5 分鐘）：

   | 名稱 | 類型 | 網址 | 期望 |
   | --- | --- | --- | --- |
   | 官網首頁 | HTTP(s) | `https://www.ivykidschool.com/` | 200 |
   | API 健康 | Keyword | `https://www.ivykidschool.com/api/website/v1/health` | 200，且內容**含**關鍵字 `"status":"ok"`（含引號） |
   | 後台 | HTTP(s) | `https://www.ivykidschool.com/admin/` | 200 |

   健康檢查實際回應（2026-11-12 實測）是 `{"status":"ok","environment":"production","fixture_enabled":false}`；關鍵字選「Alert when keyword **does not exist**」。只寫 `ok` 太鬆（錯誤頁的文字裡也可能出現），所以連同欄位名稱一起比對。
3. Alert Contacts 加通知收件人（email 為主；要 LINE 通知得另接 webhook，LINE Notify 已於 2025-03 終止服務）；三個監測都選它。
4. 驗收：在 UptimeRobot 把其中一個監測的關鍵字暫時改成不存在的字，確認收得到失敗通知，再改回來。

不要把這三個網址之外的路徑加進去（例如 `/api/public-site` 會讀資料庫，GitHub Actions 那條已經在檢查）。

## 寄信：Resend（程式 2026-11-12 已上線；11-12 後台系統狀態已顯示經 Resend 寄出）

正式站 2026-11-12 已照下面設好並開始寄信：寄件地址 `常春藤幼兒園 <noreply@send.ivykidschool.com>`，Resend 網域 `send.ivykidschool.com`（區域 Tokyo），公開預約設定的 `parent_email_enabled` 為 `true`。下面的步驟留給日後換網域或換金鑰時參考；每一步都要本人登入，程式不會自己做。

1. **Resend 帳號與網域**：在 <https://resend.com> 建帳號，Domains → Add Domain。建議用子網域（例如 `send.ivykidschool.com`），不要直接用根網域：根網域的 MX／SPF 是 Google Workspace 的，分開才不會互相影響寄信信譽。區域選離台灣最近的（Tokyo）。
2. **DNS（Cloudflare）**：把 Resend 列出的紀錄照抄進 Cloudflare（DKIM 的 TXT、回信路徑的 MX 與 SPF TXT），全部**灰雲（DNS only）**。回 Resend 按 Verify，等狀態變成 Verified。紀錄內容以 Resend 主控台顯示的為準，不要照別處的範例填。
3. **API 金鑰**：API Keys → Create，權限選 Sending access、限定剛驗證的網域。金鑰只顯示一次，直接貼進 Railway，不要貼進對話或檔案。
4. **Railway api 變數**：`WEBSITE_RESEND_API_KEY`（金鑰）、`WEBSITE_RESEND_FROM`（例如 `常春藤幼兒園 <noreply@send.ivykidschool.com>`，網域要和第 1 步驗證的一致）。確認沒有設 `WEBSITE_SMTP_HOST`（兩個同時設 api 會啟動失敗）。存檔後 Railway 會重新部署。
5. **驗證**：登入後台「系統 → 系統狀態」，寄信那一列應顯示「寄件地址 …，經 Resend 寄出」；按「寄一封測試信給我」，到信箱確認收到、沒進垃圾信。再用自己的 Email 在官網預約一次，確認收到預約成功信。

上線後要知道：

- 設好之後，家長確認信、變更／取消信、參觀前 24 小時提醒、停課通知、重設密碼連結都會開始真的寄出；提醒信第一輪會替接下來 24 小時內的參觀補排（見 `docs/website-admin/operations.md`）。之前因為沒設定而略過的信不會補寄。
- Resend 免費方案有每日與每月寄信上限（以 Resend 定價頁為準）；超過時通知會以 `ResendQuotaError` 失敗並自動重試（2026-12-22 起每日額度與寄太快最多試 25 次、約 10 小時，每月額度用完試 5 次就停）；試過 5 次仍沒送出就列進後台「通知」頁的寄送失敗清單，還會再試的標「還在自動重試」。
- 寄件地址是不收信的位址時，家長直接回信會被退；信的內文已寫「請勿直接回覆」。
- 還沒在 Resend 驗證網域就設變數：每封信都會被拒（`ResendRejectedError`），不會寄出也不會漏到別處。

## 資安強化（2026-11-12）：上線影響與要在各平台做的設定

程式在 PR #73（分支 `claude/nifty-wozniak-vgwr5s`，README 同日「資安強化」），2026-11-12 合進 main（`ca480573`）並部署，紀錄見下方同日「資安強化上線」。

### 合進 main、部署之後

- **所有後台帳號要重新登入一次**：正式站的 session cookie 改名 `__Host-ivy_admin_session`（`backend/app/common/host_cookies.py`），舊的 `ivy_admin_session` 不再採信、會被清掉。家長改期頁開著的人要重新點信裡的連結。Google／LINE 登入照常。
- 新的開關 `NUXT_ADMIN_HOST`、`NUXT_CLOUDFLARE_CLIENT_IP`、`WEBSITE_PUBLIC_ORIGIN` 沒設就不作用，行為和現在一樣。
- 總管理者在「使用者」頁**直接設定新密碼**，也會解除對方的 Google／LINE 綁定並登出所有裝置（原本只有寄重設連結會解除）。對方要用再到「我的帳號」重新綁定。
- 定期工作多兩步（系統狀態頁的步驟名稱是「清除操作紀錄的舊 IP 與裝置」「清除失效的登入與重設連結」）：
  - 操作紀錄超過 `WEBSITE_AUDIT_CLIENT_INFO_RETENTION_DAYS`（預設 365）天的來源 IP 與裝置清成空白，紀錄本身照留；
  - 失效超過 30 天的後台 session、重設連結、家長 session 刪掉。
  第一次上線時積壓的分批清，每輪最多 2 萬筆，下一輪接著做。
- 區域分析的公開資料同步只連已知的資料來源主機，轉址到其他主機會被擋。
- 沒有 migration。

### 要登入各平台確認或設定（程式做不到）

1. **Railway：api 不能有公開網域**。api 服務 → Settings → Networking → Public Networking 底下應該沒有任何網域（只留 private 的 `*.railway.internal`）；有的話刪掉。限流與操作紀錄的 IP 都信任 web 代理帶的 `x-website-client-ip`，api 只要能從外面直接連，任何人都能偽造這個 header（見下方「公開端點限流」）。
2. **GitHub**：
   - Settings → Environments → `production`：Deployment branches 只允許 `main`；`RAILWAY_TOKEN` 要是這裡的 environment secret，不是 repository secret（`deploy/CICD.md` 第 2–4 步）。repo 另有一位 write 權限的協作者，token 放錯地方的話，對方推一個改過 workflow 的分支就能讀到。
   - `main` 的分支保護：要求 PR、CI 通過才能合併，禁止 force push；協作者帳號開兩步驟驗證。push `main` 就是正式部署。
   - Renovate：`renovate/configure` 是 Renovate 的上線設定分支，一直沒合併。改用 Dependabot（`.github/dependabot.yml`）後，到 GitHub 的 Installed GitHub Apps 解除安裝 Renovate、刪掉那個分支，免得兩邊都開 PR。
   - Settings → Code security：Dependabot alerts 已開（11-04）；可以順便開 Dependabot security updates。
3. **Cloudflare：整個網域的 HSTS**。www 送的 `includeSubDomains` 只涵蓋 `*.www.ivykidschool.com`；要保護整個 `ivykidschool.com`（子網域被降級成 http 時塞 cookie），在 Cloudflare → SSL/TLS → Edge Certificates → HTTP Strict Transport Security 開啟：Max Age 先 6 個月、Include subdomains 打勾、Preload 先不勾（進了瀏覽器內建清單幾乎撤不回來）。開之前確認每個會被人用瀏覽器開的子網域都有 https（目前只有 www 與 apex 轉址；`send` 只有寄信用的 DNS 紀錄）。
4. 稽核報告列的其他設定類項目（個資保存天數與清理開關、正式資料庫與素材備份、後台帳號兩步驟驗證）仍待處理，不在這次程式裡。公開預約的 Turnstile 已在同日啟用（見下方「正式站啟用 Turnstile」）。

### 選做：www 改走 Cloudflare 代理（橘雲）

好處是可以用 Cloudflare 的 WAF、機器人防護與邊緣限流。程式已經準備好（`web/server/utils/client-ip.ts`、`cloudflare-ip.ts`）：

1. Railway web 變數設 `NUXT_CLOUDFLARE_CLIENT_IP=true`（灰雲時開著也無害）。`NUXT_TRUSTED_PROXY_HOPS` **維持 1**，不要改 2：改 2 等於相信 Cloudflare 那一層填的 X-Forwarded-For，繞過 Cloudflare 的人可以自己填。
2. Cloudflare → SSL/TLS 模式設 **Full**（不是 Full (strict)，也不是 Flexible；理由見 `docs/website-admin/migration-checklist.md` 第 5 節）。
3. DNS 的 `www` 改成 Proxied。
4. 驗證：用自己的手機網路開官網、在後台操作一次，操作紀錄的 IP 應是自己的 IP，不是 Cloudflare 節點（`104.16–31.x`、`172.64–71.x`、`162.158–159.x` 等）。
5. 之後可以在 Cloudflare 開 WAF 受管規則、Bot Fight Mode，以及針對 `/api/website/v1/public/visit-requests` 的限流規則。

限制：Railway 網址（`web-production-04caa.up.railway.app`）與 Railway edge 仍可直接連，繞過 Cloudflare 的請求不經 WAF；程式只保證繞過的人偽造不了訪客 IP（上一跳不是 Cloudflare 就不信 `CF-Connecting-IP`）。Cloudflare 的 IP 段清單是 2026-11-12 從 `https://www.cloudflare.com/ips-v4`、`ips-v6` 抄的，Cloudflare 公告新增時要同步；沒同步只會讓新段的訪客共用 Cloudflare 節點的限流桶（較嚴，不會放寬）。

### 選做：後台搬到獨立子網域（例如 `admin.ivykidschool.com`）

後台與官網同一個 origin 時，官網頁面只要出現一個 XSS 就能同源呼叫後台 API（目前靠公開頁 CSP 擋）。搬到子網域後，後台的 `__Host-` cookie 只屬於後台主機，官網上的腳本拿不到也送不出。程式已經準備好、預設關閉：web 依 Host 分流（`web/server/utils/admin-host.ts`），api 的家長連結改用 `WEBSITE_PUBLIC_ORIGIN`。照這個順序做：

1. **Railway**：web 服務 → Settings → Networking → Custom Domain 加 `admin.ivykidschool.com`（port 3000），照畫面抄 CNAME 目標與驗證 TXT。
2. **Cloudflare DNS**：加 `admin` CNAME 指到 Railway 給的目標、**DNS only（灰雲）**，加 `_railway-verify.admin` TXT；等 Railway 憑證變 VALID。
3. **Google Cloud Console**（OAuth 用戶端）加授權重新導向 URI `https://admin.ivykidschool.com/api/website/v1/auth/google/callback`；**LINE Developers**（員工登入的 LINE Login channel）加 Callback URL `https://admin.ivykidschool.com/api/website/v1/auth/line/callback`。舊的 www 網址先留著，回退用。
4. **Railway api 變數**（一起改）：`WEBSITE_PUBLIC_ORIGIN=https://www.ivykidschool.com`、`WEBSITE_ADMIN_ORIGIN=https://admin.ivykidschool.com`、`WEBSITE_GOOGLE_REDIRECT_URI`、`WEBSITE_LINE_REDIRECT_URI` 換成第 3 步的網址；`WEBSITE_VAPID_SUBJECT` 若填的是後台網址也一起換。
5. **Railway web 變數**：`NUXT_ADMIN_HOST=admin.ivykidschool.com`。
6. **驗證**：`https://www.ivykidschool.com/admin/` 會 301 到後台主機；後台用帳密、Google、LINE 各登入一次；在後台改一個草稿看右側預覽；用自己的 Email 在官網預約一次，確認信裡的改期連結是 `www` 開頭、點開能改。`https://www.ivykidschool.com/api/website/v1/auth/me` 應回 404。

搬過去之後同事要知道：要在新網址重新登入；瀏覽器存的密碼是跟著網址的，要重新存；手機通知要在新網址的後台重新開一次（舊網址的訂閱會失效）；加到手機主畫面的後台要刪掉重加。LINE 群組推播與信裡的後台連結會自動改成新網址。

回退：拿掉 `NUXT_ADMIN_HOST`，api 的 `WEBSITE_ADMIN_ORIGIN` 與兩個 `REDIRECT_URI` 改回 www，`WEBSITE_PUBLIC_ORIGIN` 可留可拿。

## 2026-11-17 iPhone 預約表單出生年月日欄比姓名欄寬修正上線（main CI 部署，沒有 migration）

- **提交**：PR #109 合併進 main（`7524b700`），main run 44008630281 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功。等待期間 main 先後合進 #105、#108、#111 與它們的部署紀錄，README／DESIGN.md 頂部日期段落連續衝突三次；最後把 README／DESIGN.md 段落從 PR 拿出來，改跟這筆部署紀錄一起推。每次重推都遇到推送那組 run 被 PR 那組取消、PR 被擋，`gh run rerun` 重跑後才合得進去。
- **內容**：只改 web 前端（`visit-booking.css`、`pages/visit/manage.vue`）：預約表單與家長修改預約的日期欄 `appearance:none`、日期文字靠左，避開 iOS Safari 對原生日期欄強制 `content-box` 造成比姓名欄寬 34px、整頁被往右推。守門測試 `web/tests/visit-date-input-ios-20261117.spec.ts`。沒有 migration、API、環境變數變更。
- **正式站唯讀驗證**（11-17，擋掉非 GET、分析、廣告像素與遙測）：`/release.json` base_commit `7524b700`；`/api/website/v1/health` 200；`/visit/yihua` 的 HTML 帶 `input[type=date]{appearance:none}`（打包目標 Safari 15.4，`-webkit-` 前綴被拿掉，屬預期）。Chrome、WebKit 在 390×844 與 1440×900：日期欄 `appearance:none`、`border-box`，寬度與姓名欄相同（350／354px），截圖與部署前一致，Chrome 日曆圖示還在。
- **沒驗證**：iPhone 實機（本機沒有 iOS 模擬器）、Android 實機、家長修改預約頁（要有效的修改連結）。

## 2026-11-17 狀態機登記表與守門測試、後台粉專貼文頁籤修正上線（main CI 部署，沒有 migration）

- **提交**：PR #111 合併進 main（`ae2e177f`），main run 44003543831 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功。合併前 main 進了 #105、#108 與它們的部署紀錄，merge 三次（只有 README 頂部日期段落衝突，各段都留）；每次更新後 PR 的 CI 都重跑到綠才合併。
- **內容**：`backend/app/state_machines.py`（狀態機登記表，不被執行期程式匯入）、`backend/tests/test_state_machines.py`、`backend/scripts/export_state_machines.py` 與它產生的 `docs/state-machines/domain.md`、`contracts/state-machines.json`、`contracts/generated/state-machines.d.ts`；`contract:generate`／`contract:check` 多跑這一支。後台：三個狀態型別改用產生的型別（只改型別）、粉專貼文頁的載入改用 `useRequestSequence`。沒有 migration、API、環境變數變更，`web/` 沒有變更。
- **正式站唯讀驗證**（11-17）：`/release.json` base_commit `ae2e177f`；`/api/website/v1/health` 200；首頁 200；`/admin/` 轉到 admin 子網域後 200。
- **沒驗證**：登入正式站後台實際操作粉專貼文頁的頁籤切換（修正只在本機用測試確認：未修正版紅、修正後綠）。
- **後續**：盤點時記下的低優先待辦在 issue #110。

## 2026-11-17 預約頁 LINE 聯絡改成按鈕、按鈕拿掉箭頭上線（main CI 部署，沒有 migration）

- **提交**：PR #108 合併進 main（`08287900`），main run 43999360150 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功。PR 第一輪 E2E 紅在自己改的兩個 stack 斷言（讀屏說明前多一個空白，`exact` 比不到），改成正規表示式後綠；期間 main 合進 #105 與它的部署紀錄，rebase、merge 各一次（只有 README／DESIGN.md 頂部日期段落衝突，各段都留）。
- **內容**：只改 web 前端（`VisitForm.vue`、`VisitCalendarActions.vue`、`visit-booking.css`）：預約頁第二步的「LINE 聯絡○○校」由底線小字改成帶 LINE 圖示的外框鈕；聯絡步驟與預約成功畫面的按鈕拿掉 ↗；外框鈕補 hover。沒有 migration、API、環境變數變更。
- **正式站唯讀驗證**（11-17，擋掉分析、廣告像素與遙測）：`/release.json` base_commit `08287900`；`/api/website/v1/health` 200。`/visit/minghua` 在 1440×900 與 390×844：致電鈕與 LINE 鈕都是 54px 高，LINE 鈕是 `button outline`、帶 `#i-line` 圖示、連到明華校自己的 LINE、文字裡沒有 ↗；沒有橫向溢出。
- **沒驗證**：正式站的預約成功畫面（要真的送出一筆預約才看得到，只在本機用模擬 API 確認過按鈕沒有 ↗）；iPhone／Android 實機。

## 2026-11-17 環境頁五所校園分頁改直立積木上線（main CI 部署，沒有 migration）

- **提交**：PR #105 合併進 main（`ffe857e3`），main run 43993614668 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功。PR 期間 main 先後合進 #104、#106 與 #106 的部署紀錄，rebase 兩次（只有 README 頂部日期段落衝突，各段都留）；push 那組被 concurrency 取消、擋住合併，重跑後綠。
- **內容**：只改 web 前端（`web/app/assets/css/environment.css`）：第四章五校分頁比例改成比寬略高（桌機 1:1.1、矮視窗 1:0.98、手機 1:1.14 最矮 116px），線稿 cover 貼底放大，選中改成按下去＋校名深綠底白字。沒有 migration、API、環境變數變更。
- **正式站唯讀驗證**（11-17，擋掉分析、廣告像素與遙測）：`/release.json` base_commit `ffe857e3`；`/api/website/v1/health` 200。`/environment` 點崇德校後：1280×720 五塊 219×215、1440×900 230×253、390 寬 111×127、320 寬 88×116；選中的校名背景是深綠、沒有 inset 框；線稿 `object-fit: cover`；四種寬度都沒有橫向溢出、積木不重疊、沒有頁面錯誤。
- **沒驗證**：iPhone／Android 實機。

## 2026-11-16 廣告成效與各里結婚對數上線（main CI 部署，migration `c4d2e8a1f6b3` 只新增）

- **提交**：PR #106 合併進 main（`3d05fa33`），main run 43866225960 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功。PR 期間 main 先後合進 #103、#104，各合一次 main（只有 README 頂部日期段落衝突，兩段都留）；push 那組被 concurrency 取消、擋住合併，重跑後綠。
- **內容**：招生統計新子分頁「廣告成效」（`/admin/admissions/ad-roi`、手填花費 `/admin/admissions/ad-spend`，限總管理者）；官網進站記下廣告平台（`visit_requests.first_touch_ad_platform`／`last_touch_ad_platform`）；GA4 Data API 讀 Google 廣告花費（新變數 `WEBSITE_GA4_PROPERTY_ID`，**尚未設定**，畫面 Google 列顯示「未設定」）；各里結婚對數（戶政 ODRP060）隨公開地理資料同步，下一輪每日同步會從 109-09 回補。migration `c4d2e8a1f6b3`：`visit_requests` 兩欄、`ad_spend_entries`、`geo_village_marriages`、放寬 `geo_dataset_status` 的 dataset 檢查，不改既有資料、沒有備份。
- **正式站唯讀驗證**（11-17）：`/release.json` base_commit `3d05fa33`；`/api/website/v1/health` 200；`admin.ivykidschool.com` 上 `ad-roi`、`ad-spend` 未登入回 401（和既有招生端點相同，www 主機的後台 API 一律 404 是預期）；後台 `AdmissionsStatsView` chunk 有「廣告成效」與「近 12 個月結婚」。
- **沒驗證**：登入正式後台看畫面；GA4 真的連線（要先照「GA4 廣告花費」設定）；結婚資料第一次同步結果（之後查 `geo_dataset_status` 的 `marriages` 列與 `geo_village_marriages` 筆數）。

## 2026-11-16 特色教學手機版美術館進度條＋尾端留白上線（main CI 部署，沒有 migration）

- **提交**：PR #104 合併進 main（`5dc63a87`），main run 43833722836 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功。PR 上 push 那組被 concurrency 取消、擋住合併，重跑後綠；第一次 `gh pr merge` 回 502、接著回「Merge already in progress」卻一直沒合，GitHub 狀態正常，再送一次才合併。
- **內容**：只改 web 前端（`CurriculumContent.vue`、`curriculum.css`）760px 以下：「1 / 8　左右滑動」換成進度條按鈕、清單尾端留白讓最後一件停在起點、清單顏料收小、美術館地板畫往下 16px。沒有 migration、API、環境變數變更。
- **正式站唯讀驗證**（11-17，擋掉分析、廣告像素與遙測）：`/release.json` base_commit 已是之後 PR #106 的 `3d05fa33`（包含 `5dc63a87`）。`/curriculum` 390／320 寬有 8 段進度條、沒有「左右滑動」與 `.cur-count`；點第 5 段停在第 5 件；滑到底最後一件左緣 20px（與第一件起點相同）。1440 寬進度條 `display: none`、作品牆不橫捲。
- **沒驗證**：iPhone／Android 實機。

## 2026-11-16 招生入學「編班與缺額」分頁掛 Beta 標籤上線（main CI 部署，沒有 migration）

- **提交**：PR #103 合併進 main（`bcd507ea`），CI 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功（run 43817039105）。PR 上同一個 commit 的 push 那組因為連推兩次被取消、擋住合併，重跑後綠。
- **內容**：只改後台前端（`admin/src/views/AdmissionsView.vue`）：分頁名後面加一顆 Beta 標籤，359px 以下分頁留白收到 12px。沒有 migration、API、環境變數變更。
- **正式站唯讀驗證**：`/release.json` base_commit `bcd507ea`；`/api/website/v1/health` 200；`admin.ivykidschool.com` 的 `AdmissionsView` chunk 有 `admissions__beta` 與「Beta」，對應的 CSS 也在。
- **沒驗證**：登入正式後台看畫面（未登入只能看到程式包）。

## 2026-11-16 後台與 LINE 串聯七項上線（main CI 部署，migration `b3e8d1c4f9a7` 只新增三張表＋放寬一個檢查）

- **提交**：PR #102 合併進 main（`45d9eb94`），CI 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功（run 43812365946）。PR 第一輪後端 2/3 紅在 `test_google_oauth.py::test_google_login_is_not_blocked_by_the_password_lock`（帳密鎖定在 CI 偶發沒鎖上，本機單獨跑 54 過，和這次無關），重跑後綠。規格 `docs/specs/2026-11-16-line-integrations-design.md`。
- **migration**：`b3e8d1c4f9a7` 接在 `a9c4e7b2d815` 之後，只新增 `line_parent_campus_accounts`、`line_parent_links`、`line_parent_link_codes`，`ad_conversion_jobs.platform` 檢查加 `'line'`；不改既有資料，沒有備份。沒有新設任何環境變數。
- **正式站唯讀驗證**：`/release.json` base_commit `45d9eb94`；`/api/website/v1/health` ok；`/public/booking-config/yihua` 多了 `line_notify_enabled: false`；`/public/visit-manage/line-notify`、`/admin/line-insights` 未登入回 401（路由已掛）；後台 `LineNotificationsView` chunk 有「官方帳號與本月額度」「家長 LINE 通知」，`AnalyticsView` chunk 有 LINE 面板；官網 chunk 有「用 LINE 接收參觀通知」。
- **已生效**：園方群組推播改成卡片（正式站若有設 `WEBSITE_LINE_MESSAGING_*` 且有綁群組，下一則參觀通知就是卡片）；系統狀態「LINE 官方帳號」一列會查額度。
- **還沒生效（等使用者）**：家長 LINE 通知每校預設不開放；開之前先發布隱私權政策（規格附錄 A），再照本檔頂部 11-16 段落設帳號與 webhook。LINE 廣告轉換回傳沒設變數＝關。
- **沒驗證**：登入正式後台看畫面；真的推一則卡片到群組；家長真機綁定與「我的預約」；聊天模式下 webhook 是否還開著；Conversion API 台灣可用性。

## 2026-11-16 區域分析：年份滑桿、五校周邊環境、異動通知上線（main CI 部署，migration `a9c4e7b2d815` 只新增兩張表）

- **提交**：PR #101 合併進 main（`94a84e8d`），CI 全綠（後端三組、E2E、前端兩組）、Deploy Railway production 成功（run 43799180432，含公開 smoke）。分支 `feature/area-compare-notices-20261116`，規格 `docs/specs/2026-11-16-area-compare-notices-design.md`。
- **migration**：`a9c4e7b2d815` 只新增 `geo_change_notices`、`geo_change_notice_baselines`，接在 cookie 功能的 `a7c3e9f1b250` 之後（兩個 PR 原本都接在 `d4b7e1a95c26`，第一輪 CI 因兩個 head 全紅，改接後解決）；沒有備份、沒有新環境變數、沒有依賴檔變動。API 啟動時自動套用。
- **還沒生效／要看的**：異動通知在公開資料同步尾端檢查，要等下一輪自動同步（`WEBSITE_GEO_AUTO_SYNC` 開著、每天一輪）；**第一輪只記帳不發通知**，每校每種各寫一列基準。檢查（使用者在 Railway Postgres 的 Database 分頁）：`select campus_key, kind, established_at from geo_change_notice_baselines order by 1,2;`（有座標的校區兩種各一列）、`select campus_key, kind, notified, count(*) from geo_change_notices group by 1,2,3;`；CLI 手動同步的總結行末尾會多「異動通知：updated（這次發出 N 則）」。
- **沒驗證**：登入正式站實際看畫面（區域分析 2–5 歲滑桿、五校比較的周邊環境表、站內通知）；390 寬度手機排版從沒人工看過。
- **已知取捨**：新設幼兒園以設立日套 90 天時間窗，來源晚收錄的新園會只記帳不發通知（要不要改 365 天待使用者決定）。

## 2026-11-16 官網 cookie 六項功能上線（main CI 部署，migration `a7c3e9f1b250` 只新增欄位與表）

- **內容**：`a6aa9a00`（PR #100，`feature/cookie-features-20261116`）。跨次造訪的網站來源（`ivy_src`）寫進預約＋後台案件明細「網站來源」與招生統計「參觀預約」的網站來源表；到場、預繳回傳 GA4／Meta／ChatGPT 廣告（`ad_conversion_jobs`，**預設全關**）；這台裝置記住預約（`__Host-ivy_visit_remember`，預約頁「您已預約…」）；記住看過的校區（`ivy_campus`）；開場動畫 30 天內不重播；LINE Tag（**預設關**）。規格 `docs/specs/2026-11-16-cookie-features-design.md`，變數與開啟步驟見上面「網站來源、這台裝置記住預約、到場與預繳回傳廣告平台」「LINE Tag」兩節。migration 只新增，沒有備份。
- **推前**：backend 全套 5476 passed；web 2421；admin 3555（1 個負載逾時，單獨重跑過）；web／admin typecheck、`contract:check`、`deploy/tests` 48；stack e2e 新 `cookie-features.spec.ts` 7 個＋hydration、booking-flow、booking-stats、public-csp、roles 等 180 個；預約頁提示列桌機／手機與後台表格截圖對照。
- **CI**：PR 兩輪 pull_request 全綠（中間 main 併了 #99，README 頂部衝突，README 段落改成部署後補）；push 那組被取消擋住合併，`gh run rerun 43792800268` 後 CLEAN。main run 43795556282 全綠，含 E2E 與 Deploy Railway production。
- **部署後正式站驗證**（唯讀，沒有送預約）：`/release.json` base_commit `a6aa9a00`、`/api/website/v1/health` ok；帶 `?utm_source=chatgpt&utm_medium=cpc&utm_campaign=…&oppref=…` 進首頁回 `Set-Cookie: ivy_src=…; Max-Age=7776000; Path=/; HttpOnly; Secure; SameSite=Lax`，解出來是 ads／活動代碼／oppref；帶 `DNT: 1` 不寫、帶 `Sec-GPC: 1` 把已有的清掉；`/public/visit-remembered` 沒 cookie 回 204、假 cookie 回 204 並清掉 `__Host-ivy_visit_remember`；帶 `ivy_campus=minghua` 的首頁 SSR 就選在明華；公開頁 CSP 與前一版相同（沒有 LINE 網域）。
- **沒驗**：真的預約一筆後的提示列與來源寫入（會發真的通知，留給使用者或測試預約時一起看）；正式站 30 週年開關是關的（首頁沒有布幕、`/anniversary` 404），開場不重播要等開關打開才有作用；第 2、6 項沒設變數，維持關閉。
- **隱私權政策**：同日使用者登入正式後台後，由我改第 4 段（拿掉「不使用 cookie 識別您」、補 `ivy_src` 與預約一起保存來源）、第 5 段（必要 cookie 補 `ivy_visit_remember`；分頁暫存那段改成列 `ivy_src`、`ivy_campus`、開場 cookie 與分頁暫存）與最後更新日期 2026-11-16，發布後 `/privacy` 已是新版。第 7 段（廣告點擊代碼的保存）與第三方工具清單等開第 2、6 項時再補。
- **待使用者**：要開第 2、6 項時自己拿金鑰／Tag ID 設 Railway 變數，開之前隱私權政策要再補附錄 A 對應的句子。

## 2026-11-16 後台側欄「官網內容」重新分組上線（main CI 部署，沒有 migration）

- **內容**：`79d48894`（PR #99，`feature/admin-nav-groups-20261116`）。後台側欄「官網內容」從首頁／各校／全站與素材三個子組，改成首頁、各分頁（關於常春藤頁、特色教學頁、常春藤環境頁、校園探索、入學資訊頁、預約文案）、各校、全站共用（網站標題與電話、頁尾文字、隱私權政策）四個子組；素材庫與發布紀錄不收在分組裡，直接列在區段最下面。只動 `admin/`（`router/nav.ts`、`AdminSidebar.vue`、一句提醒文案與測試）和兩支 stack spec；項目名稱、網址、權限都沒變，沒有改 API、變數與資料庫。細節見 `README.md` 同日段落與 DESIGN.md「官網內容的分組」。
- **推前**：admin typecheck；admin vitest 184 檔 3557 項（本機負載高，逾時放寬到 60 秒跑）；vite dev＋假 `/auth/me` 的 Playwright 截圖對照（總管理者收合／全展開、內容編輯、搜尋、圖示欄）。本機沒跑 stack e2e（另一個 session 正在跑）。PR 的 CI 全綠（含 E2E 的 `roles`、`sidebar-collapse`）；推送自動起的那組 run 被 PR 的 run 取消、PR 顯示 BLOCKED，`gh run rerun` 跑綠、狀態轉 CLEAN 才合併。
- **CI**：main run 43792134933 全綠，含 E2E 與 Deploy Railway production。
- **部署後正式站驗證**（唯讀，沒有登入）：`/release.json` base_commit `79d48894`；`https://admin.ivykidschool.com/admin/` 入口 JS（`index-DpL4qAuY.js`）裡有「各分頁」「全站共用」「素材與發布」，已經沒有「全站與素材」。
- **沒驗**：登入正式後台實際看側欄；`tests/stack/visual.spec.ts` 的四張 macOS 基準圖還沒重拍（側欄多三列，CI 在 Linux 不比對像素）。重拍：`npm run e2e:build` 後 `npm run test:e2e:stack -- visual --update-snapshots=changed`。

## 2026-11-16 /about 年數改「邁向 30 週年」＋結尾五張線稿去掉接縫上線（main CI 部署，沒有 migration）

- **內容**：`5f010d67`（PR #98，`feature/about-years-20261116`）。/about「一路走來」結尾年份底下與第一章標題第二行，從「第 30 年」改成「邁向 30 週年」（之後一律「滿 N 年」，差一年滿整十年寫「邁向 N 週年」）；結尾五張線稿左右各淡出 8%，去掉圖與圖之間的直線。只動 `web/` 的 `utils/about-content.ts`、`assets/css/about.css` 與兩支測試；沒有改 API、變數與資料庫。細節見 `README.md` 同日段落。
- **推前**：web typecheck、`test:website` 154 檔 2375 項；fixture dev 上 Playwright 1440／820／390 截圖，標題與年份那行 320–1920 共 11 個寬度量過行數。PR 的 CI 全綠（含 E2E）；推送自動起的那組 run 被 PR 的 run 取消、PR 顯示 BLOCKED，`gh run rerun --failed` 跑綠、狀態轉 CLEAN 才合併。
- **CI**：main run 43787363148 全綠，含 E2E 與 Deploy Railway production。
- **部署後正式站驗證**：`/release.json` base_commit `5f010d67`。Playwright（真 Chrome，1440 與 390 寬，遙測與第三方分析一律攔下回 204、只發 GET）開 `/about`：回 200，結尾「民國 115 年 邁向 30 週年」、第一章標題「走到今年 邁向 30 週年」（正式站 about_page 的第一章標題仍是原文，走自動換算），線稿 10 張圖（淡彩＋墨線）都有左右淡出遮罩，沒有水平溢出、沒有頁面錯誤。
- **沒驗**：iOS／Safari 實機。

## 2026-11-15 ChatGPT 廣告的 OpenAI 評估像素上線並開啟（main CI 部署＋Railway web 變數，沒有 migration）

- **內容**：`143fc9c8`（PR #96，`feature/openai-ads-pixel-20261115`）。只動 `web/`：GA4／Meta Pixel 的架構加第三家，預約成功時送 `appointment_scheduled`。做法與規則見上面「ChatGPT 廣告：OpenAI 評估像素」一節與 `README.md` 同日段落。
- **推前**：web typecheck、`test:unit` 154 檔 2375 項；本機用真的 `oaiq.min.js` 跑四支驗證腳本（事件在本機攔下）。分支連推三次，前兩組 run 被新的取代而取消，PR 顯示 BLOCKED；重跑被取消的 push 那組（43620292360）全綠後轉 CLEAN 才合併。
- **CI**：main run 43622853729 全綠，含 E2E 與 Deploy Railway production。部署當下變數還沒設，官網行為與 CSP 不變。
- **隱私權政策**：合併後、main 部署進行中，在後台改第 5 段（兩項工具改三項、加 OpenAI 評估像素的條列、三處句子涵蓋三家）與最後更新日期（2026-11-15），發布。正式站 `/api/website/v1/public/site` 的第 5 段與備好的新版逐字相同，其餘十一段字數不變。
- **變數**：政策發布、main 部署完成後，`railway variable set NUXT_PUBLIC_OPENAI_PIXEL_ID=H3LXGVGDAfgHkdJ1svTjbe`（web、production）。web 重新部署 01:57:12 開始、約 40 秒完成，期間首頁一直 200。
- **廣告管理平台**（同一晚）：資料來源「常春藤官網」、轉換事件「官網預約參觀成功」（已排定預約）並掛到行銷活動「常春藤幼兒園｜認識高雄五所校園」；行銷活動層的廣告素材強化關掉、追蹤參數與情境提示填好、每日預算 NT$360 → NT$1,000（使用者指定）。
- **部署後正式站驗證**（Playwright 真 Chrome；第一方統計與 GA／Meta 的請求在本機回 204，送往 OpenAI 的照常送）：首頁與 `/visit` 的 CSP 多了 `script-src https://bzrcdn.openai.com`、`connect-src`／`img-src https://bzr.openai.com`；`oaiq.min.js` 有載入；送往 `bzr.openai.com` 的內容帶這顆 Pixel ID、`"automatic_advanced_matching":"disabled"`、`source_url` 只有 origin＋pathname、沒有 `user` 欄位（在 `/visit` 插了填好 Email 與電話的欄位也一樣）；沒有任何 `pixel-config` 請求出去；主控台沒有 CSP 違規。`/visit/manage` 當第一頁：沒有載 SDK、沒有 `oaiq`、沒有送往 OpenAI 的請求。
- **沒驗**：真的預約成功那一筆有沒有進平台（要用測試資料預約一次再到後台取消，會發通知，留給園方做，步驟見上一節第 6 步）；轉換有沒有歸到行銷活動（要等廣告 11-16 開跑後有真的點擊）；iOS／Safari 實機。

## 2026-11-15 特色教學美術創作換成戶外滾筒畫上線（main CI 部署，沒有 migration）

- **內容**：`a61af11d`（PR #95，`feature/curriculum-art-20261114`）。`/curriculum` 五件事・美術創作的內建照片 `cur-daily-art` 從男孩剪紙換成兩個幼幼在草地上用滾筒刷畫畫（Drive「官網」資料夾義華校原檔，母檔去 EXIF），替代文字同步改。只動 `web/` 的一張照片、衍生檔、manifest 與元件一行；沒有改 API、變數與資料庫。細節見 `README.md` 同日段落。
- **推前**：web typecheck、`test:unit` 153 檔 2341 項；fixture dev 上 Playwright 1440／390 截圖。推送自動起的那組 run 被取消、PR 顯示 BLOCKED，重跑後 PR 那組的 E2E 反被取消；`gh run rerun --failed` 後其餘 job 全綠、狀態轉 CLEAN 才合併。
- **CI**：main run 43616736526 全綠，含 E2E 與 Deploy Railway production。
- **部署後正式站驗證**：`/release.json` base_commit `a61af11d`。Playwright（真 Chrome，1440 與 390 寬）開 `/curriculum`，美術創作那格載入新雜湊 `cur-daily-art-1bed1e9e63e9-*.avif`、畫面是新照片。正式站特色教學頁沒有後台覆寫這張照片。
- **沒驗**：iOS／Safari 實機。

## 2026-11-14 常春藤環境頁調亮＋11-13 版面精修上線（main CI 部署，沒有 migration）

- **內容**：`3f7325e6`（PR #94，`feature/env-bright-20261114`）。環境頁的積木色整組換成乾淨的高明度色、頁面底接近純白、章節底色從四條滿版色帶改成三塊圓角底板；同一個 PR 帶著 11-13 還沒上線的版面精修（原 `feature/env-polish-20261113`）。只動 `web/` 的環境頁樣式、元件、兩張內建照片與後台環境頁編輯畫面的兩句說明；沒有改 API、變數與資料庫。細節見 `README.md` 同日兩段與 `DESIGN.md`「環境頁調亮」「環境頁精修」。
- **推前**：web typecheck、`test:website` 153 檔 2341 項；admin typecheck 與 177 檔 3461 項；正式建置上 18 種寬度 × 2 種高度的版面檢查、axe 三種寬度 0 違規、字數壓力測試六種寬度、舊版 Safari 模擬。PR 的 CI 全綠（含 E2E）。當天依賴稽核閘門因新公告全紅，等 #93 升級套件併入後才接上 main 重跑；之後又讓 #92 先部署，前後 rebase 兩次，README 頂部各衝突一次（兩邊段落都留）。推送自動起的那組 run 被 PR 的 run 取消、PR 顯示 BLOCKED，`gh run rerun` 那組跑綠後才合併。
- **CI**：main run 43555620835 全綠，含 E2E 與 Deploy Railway production。
- **部署後正式站驗證**：`/release.json` base_commit `3f7325e6`。Playwright（真 Chrome，1440 與 390 寬，遙測與第三方分析一律攔下回 204、只發 GET）開 `/environment` 共 29 項全過：01 章是粉色圓角底板、02 章白底、積木色是新色票、章節編號深綠底白字、手機目次排成一列、圓點小路有畫、沒有水平溢出、圖片都載得到（教室照片是提亮後的新雜湊、首屏載裁好的直幅）、主控台沒有錯誤。`/`、`/about`、`/curriculum`、`/admission`、`/visit` 都回 200（`/anniversary` 回 404 是後台開關關著，與這次無關）。
- **沒驗**：iOS／Safari 實機（這一頁用到容器單位、`svh`、`:has()`、`subgrid`，舊版 Safari 只做過模擬）。

## 2026-11-14 孩子的一天背景影片拿掉穿鞋那一鏡上線（main CI 部署，沒有 migration）

- **內容**：`9fb2f19b`（PR #92，合併提交 `a5e681f7`；README「2026-11-14 孩子的一天背景影片拿掉穿鞋那一鏡」）。使用者說「常春藤的一天背景影片有一幕是穿鞋的可以幫我拿掉嗎」，看過本機預覽後說「部署」。11-13 的十五鏡拿掉第 2 鏡，其餘順序、裁切、亮度不變；只換 web 的兩支影片與 `video-manifest.json`，封面、樣式、圖說都沒動；沒有 migration、沒有變數要改。
- **CI**：第一輪 PR run 43543169135 被當天的依賴稽核閘門擋下（見下一節，跟這個改動無關）。等 #93 的升級併進 main 後把分支接上 `43acc27a`，第二輪 PR run 43547008365 全綠；推送自動起的 run 43547001804 被 PR 的 run 取代而 cancelled（必要檢查因此算失敗、擋住合併），重跑後全綠才合併，沒有用管理員權限。main run 43549113503 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `a5e681f7`。同時間等著上線的 #94 與這個 PR 錯開，等這輪部署跑完才接 main。
- **線上驗證**：Playwright Chrome 1440×900、1440×560、390×844 開首頁捲到「常春藤的一天」（遙測、錯誤回報、GA／Pixel 全部攔下）：桌機播 `day-desktop-dc6f6f951ae7.mp4`（1440×810、24.67 秒）、手機播 `day-mobile-494ca1502ee8.mp4`（720×1280、24.67 秒），封面照舊，圖說「明華校 · 仁武校」，沒有橫向捲動，console 沒有錯誤。桌機把影片每 1.5 秒截一格共 17 格，擁抱之後直接是沿線走，沒有穿鞋那一鏡。
- **未驗證**：iOS／Android 實機、Safari、Firefox。

## 2026-11-14 手機拍立得換成 WebGL 紙不再跳＋依賴稽核升級上線（main CI 部署，沒有 migration）

- **內容**：PR #93，合併提交 `43acc27a`，三個提交。
  - `d737f83b` 拍立得修正（README「2026-11-14 手機孩子的一天：拍立得換成 WebGL 紙時顏色、文字、陰影不再跳」）。使用者用 iPhone 錄影回報卡片的顏色和文字會跳一下，查出是 CSS 版換成 WebGL 紙那一刻兩版畫得不一樣，修完後說「上線」。只改 `web/`，沒有改 API、後台、內容，沒有變數要改。
  - `d050c739`、`98d1faaa` 依賴升級（README「2026-11-14 依賴稽核閘門擋下部署」）：當天新公告讓稽核閘門擋下所有 PR，`nuxt` 4.6.3 → 4.6.4、overrides 補 `readdir-glob → minimatch ^11.0.1`、後端 dnspython 2.9.0 → 2.9.2。放行清單維持空的。
- **CI**：第一輪 PR run 43543254007 被稽核閘門擋（Frontend (web) 的 npm audit、Backend 1/3 的 pip-audit），同時間的 #92、#94 也一樣。第二輪 lock 檔用 npm 11 產生，CI 的 `npm ci` 回「Missing: @emnapi/core@2.0.0-beta.2 from lock file」；改用 CI 同版的 npm 10 從 main 的 lock 重裝後第三輪全綠。main run 43546820449 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `43acc27a`。
- **線上驗證**：`/api/website/v1/health` `status: ok`；首頁與 `/about`、`/environment`、`/curriculum`、`/admission`、`/visit` 200，`//admin/` 回 301（nuxt 公告講的 `//` 開頭路徑沒有繞過轉址）。Playwright 手機模擬 402×874@3（非 GET 的 API、遙測、GA／Pixel 全部攔下；含 WebGL 紙程式的 chunk 先扣住，拍完 CSS 版再放行）：WebKit 第 2 張正面換手前後照片與紙色差 0、小標／標題／時間戳位移在 1 個實體像素內、卡片右側與下方陰影差 1 階內；WebKit 第 4 張背面兩版斷行相同；Chrome 第 3 張正面照片與紙色差 0。
- **未驗證**：iPhone／Android 實機（回報的那支 iPhone 要請使用者再看一次）；桌機沒有在正式站重截（本機 dev 截過懸停與翻面途中）。

## 2026-11-13 GA4 的 page_location 多留 gbraid／wbraid 上線（main CI 部署，沒有 migration）

- **內容**：`785f4438`（PR #85，`feature/ads-click-ids-20261113`）。只改 `web/shared/third-party-analytics.ts` 的歸因參數白名單；CSP、cookie、變數都沒動。用途與 Google 後台要做的四步見上方「Google Ads」一節。
- **推前**：web 2303 過、typecheck 無錯誤；PR 的 CI 全綠（推送自動起的那組被 PR 的 run 取消，`gh run rerun` 後轉綠才能合併）。當晚 main 很擠，PR 因 README 頂部段落衝突重接三次，最後把那段移出 PR、改隨這筆紀錄補上。
- **CI**：main run 43457075340 全綠，含 Deploy Railway production。
- **部署後正式站驗證**：`/release.json` base_commit `785f4438`。Playwright（真 Chrome、390 寬）開 `/visit/yihua?wbraid=…&gbraid=…&gclid=…&token=secret&utm_campaign=gads-test#frag`，攔下 GA 的 `collect`（回 204、不真的送出）：`en=page_view` 的 `dl` 是 `…/visit/yihua?wbraid=…&gbraid=…&gclid=…&utm_campaign=gads-test`，`token` 與 hash 都沒帶；Console 沒有 CSP 違規。
- **驗證時的陷阱**：把 GA 的請求 `abort` 掉，gtag 會改連 `https://www.google.com/g/collect` 當後備，被 CSP 擋下、Console 出現違規；那是測試手法造成的，回 204 就不會出現。
- **沒驗、待使用者**：GA4 連結 Google Ads、把 `generate_lead` 匯入成轉換（要本人登入）；連結後的真實轉換是否進得了 Ads、Console 有沒有新的 CSP 違規。

## 2026-11-13 環境頁五顆心主照片換成戴聖誕帽的孩子敲木槌上線（main CI 部署，沒有 migration）

- **內容**：`b509c0e8`（PR #87，合併提交 `44e2b8b9`；README「2026-11-13 環境頁五顆心主照片再換一張」）。使用者指定把 `/environment` 五顆心下面的寬幅主照片換成舊官網 ivykids.tw 首頁輪播第 2 張，看過本機預覽後回「ok」。`env-care-teacher` 母檔換成 1880×803、位置 `60% 50%`、替代文字改寫；後台「幼兒保育照片」的內建照片說明一起改。沒有改 API、內容、變數。
- **CI**：等 CI 期間 main 被別的合併推進三次（#86、#88、#89／#84），README 衝突兩次；第三次把 README 段落從 PR 抽出來，改跟這筆紀錄一起補。PR run 43447492750 全綠；推送那組 run 43447482290 被 PR 的 run 取代而取消，重跑時 `test_line_oauth.py::test_line_login_is_not_blocked_by_the_password_lock` 失敗一次（`assert 200 == 429`，跑在 15:15:17Z 的 5 分鐘交界，限流窗口的已知偶發），只重跑那個工作後通過。main run 43453033207 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `44e2b8b9`。
- **線上驗證**：Playwright Chrome 1440×900（DPR 2）與 390×844（DPR 3）開 `https://www.ivykidschool.com/environment`（遙測與追蹤請求全部攔下）：主照片是新檔（桌機 `…-1880.avif`、手機 `…-1200.avif`）、替代文字是新的、頁面裡找不到舊替代文字，無頁面錯誤、無 4xx、無橫向溢出，截圖確認。
- **未驗證**：iOS／Android 實機、Safari；後台環境頁的內建照片說明沒有登入去看。

## 2026-11-13 首屏影片第 3、4 鏡放慢上線（main CI 部署，沒有 migration）

- **內容**：`49e9212a`（PR #84，合併提交 `f8c71c8d`；README「2026-11-13 首屏影片第 3、4 鏡放慢」、`design/hero-mix-minghua-20261029/README.md` 第五版）。使用者請我列出首屏每一幕，看完說第 3 鏡（抱籃球 0.60 秒）、第 4 鏡（老師擁抱 0.70 秒）切太快，看過預覽後說「3、4 放慢 先做這個好了」「部署」。兩鏡放慢到各 1.00 秒（原片前後沒有畫面可多取，中間的格用 `minterpolate` 補），片長 11.73 → 12.43 秒；其餘 11 鏡、色彩、封面不變。只換四支交付檔、母帶與 `video-manifest.json`，沒有改 API、後台、內容，沒有變數要改。同一輪試過加進崇德音樂老師兩鏡，沒有做。
- **CI**：等 CI 期間 main 被別的合併推進兩次（#83 孩子的一天影片、#86 社群列），`video-manifest.json` 與 README 衝突，各重接一次（對照表用 `optimize-site-videos.py` 重產確認一致、本機重跑 typecheck 與單元測試 2295 過）。每次推送自動起的 push run 都被 PR run 取代成 cancelled、PR 因此 BLOCKED，等 PR run 綠了再 `gh run rerun` 那一組才解開。最後 PR run 43446355169、重跑的 43446347736 全綠；main run 43452338033 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `f8c71c8d`。
- **線上驗證**：`/api/website/v1/health` `status: ok`、`fixture_enabled: false`；新四支影片 200 且大小與 repo 相同（桌機 AV1 3,866,447／H.264 6,414,818、手機 AV1 1,526,983／H.264 2,268,416），舊 `hero-desktop-av1-04fdac6ecfc1.mp4` 回 404。Playwright Chrome 1440×900、1288×552、390×844（只放行同網域 GET，統計與第三方請求全部攔下）：桌機播 `hero-desktop-av1-3c17d1bb474f.mp4`、手機播 `hero-mobile-9478c8c1e127.mp4`，都在播放、循環、片長 12.43 秒，封面沒換，無頁面錯誤。
- **未驗證**：iOS／Android 實機、Safari；白字對比沒有在瀏覽器實際播放下重量（模擬值跟上一版相同）。

## 2026-11-13 首頁拍立得照片的 sizes 照實際相框寬度寫上線（main CI 部署，沒有 migration）

- **內容**：`fece03cc`（PR #89，合併提交 `f12fed0f`；README「2026-11-13 首頁拍立得照片的 sizes 照實際相框寬度寫」）。使用者丟首頁 Lighthouse 手機報告，判讀後只修「拍立得照片抓太大」一項，使用者說「幫我處理」「部署」。`web/app/utils/responsive-image.ts` 新增 `dayPrintSizes(寬, 高)`，`DayMomentCard.vue` 改用它（原本寫死 `(max-width: 760px) 100vw, 540px`）；相框是正方形、`object-fit: cover`，所以依每張照片的寬高比算。沒有改 API、後台、內容，沒有變數要改。
- **CI**：開 PR 前 main 有別的合併（#88）造成 README 衝突，把 main 合進分支（`b57e43d9`）、本機重跑 typecheck 與單元測試（2302 過）後才推；PR run 43448326922 全綠；main run 43450204708 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `f12fed0f`。
- **線上驗證**：首頁 HTML 的拍立得 `sizes` 已是新算式（正方形 3 張 `… * 0.723 … 387px`、4:3 的 5 張 `… * 0.964 … 516px`）。Playwright Chrome 360／390／393／412／430 寬手機與 900／1440 寬桌機共 8 組（遙測與追蹤請求全部攔下）：DPR 3 手機正方形照片選到 800w（素材庫兩張是 960 中圖），原本是 1200w／1600 大圖；4:3 的照舊 1200w；每張選到的檔在相框裡都不低於 1:1（最緊 412 寬 DPR 1.75 的 1.02 倍）。
- **未驗證**：iOS／Android 實機、Safari；沒有重跑 Lighthouse（本機負載高，量出來不準）。

## 2026-11-13 健檢報告兩項上線：robots 放行公開素材、轉園題收費說法對齊退費條款（main CI 部署，沒有 migration）

- **內容**：`9ac591f9`（PR #88，合併提交 `4cabe197`；README「2026-11-13 健檢報告兩項」）。外部健檢報告列的兩項「已確認問題」對正式站核對後成立，使用者說「都幫我改」「部署」。`robots.txt` 在 `Disallow: /api/` 前加 `Allow: /api/website/v1/public/media/`（首頁 2 張素材庫照片原本被擋）；入學頁轉園題「按比例收取」改成「分三段收取：全額、2/3 或 1/3」並加「看費用怎麼算」連到 `#faq-refund`。沒有改 API、後台、內容，沒有變數要改。
- **CI**：開 PR 前 main 有別的合併（#86）造成 README 衝突，把 main 合進分支（`8436a212`）、本機重跑單元測試後才推；PR run 43444355600 全綠才合併；main run 43446542569 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `4cabe197`。
- **線上驗證**：`/robots.txt` 有 `Allow: /api/website/v1/public/media/` 且其餘四條 Disallow 與 Sitemap 不變；`/llms.txt` 轉園題是新句子；`/admission` 原始碼新句子 2 次（頁面＋`FAQPage`）、「按比例收取」0 次、`href="#faq-refund"` 1 次；首頁與素材網址照常 200。
- **未驗證**：`node scripts/check-public-seo.mjs https://www.ivykidschool.com` 停在 `/news: canonical`——正式站最新消息開關是關的，腳本沒處理這個情況（這次沒改），所以腳本裡 robots 那兩行新斷言沒有在線上跑到，改用上面的手動比對。正式站沒用瀏覽器點連結（本機 Playwright 驗過）。搜尋引擎實際有沒有開始抓圖要之後在 Search Console 看。三段說法照站上退費條款寫，園方沒有另外確認。

## 2026-11-13 首頁五校卡社群列手機改回靠左上線（main CI 部署，沒有 migration）

- **內容**：`a16e237c`（PR #86，合併提交 `6de4c06f`；README「2026-11-13 首頁五校卡社群列手機改回靠左」）。使用者看過同日上線的「手機三個攤滿整列」後截圖說「手機版幫我往左靠」。只改 `web/app/components/CampusBoard.vue`：拿掉手機單欄剛好三個時的 `justify-content:space-between` 與列寬上限，靠左、間距 20px；340px 以下收成 12px（320 寬 20px 放不下）。沒有改 API、後台、內容，沒有變數要改。使用者說「部署」後開 PR、CI 綠後合併。
- **CI**：第一輪 PR run 43439897116 全綠，但期間 main 有別的合併（#83）造成 README 衝突，把 main 合進分支（`8b94a6f5`）、本機重跑 typecheck 與單元測試後重推；第二輪 PR run 43441658278 全綠才合併；main run 43443972587 全綠（web、admin、後端 3 組、E2E），Deploy 成功。
- **線上驗證**：Playwright Chrome 1440×900、430×844、390×844、320×844（遙測與追蹤請求全部攔下），五校逐一切換：都是 Line／Facebook／Instagram 三個在同一行，列的左緣與地址列左緣相同（手機 24px），`justify-content` 是預設值；兩段間距 390／430／1440 寬 20／20、320 寬 12／12。
- **未驗證**：iOS／Android 實機、Safari；一、二、四個社群的排法沒有改（正式站目前沒有這種校區）。

## 2026-11-13 孩子的一天背景影片換成明華＋仁武十五鏡、影片上的紗拿掉上線（main CI 部署，沒有 migration）

- **內容**：`663fc05b`（PR #83，合併提交 `93257629`；README「2026-11-13 孩子的一天背景影片換成明華＋仁武十五鏡，影片上的紗拿掉」）。使用者逐幕挑鏡排了四輪、遮罩選「紗全部拿掉」，看過本機預覽後說「部署」。只動 web（兩支影片、兩張封面、`styles.css` 拿掉 `.day-film-shade`、圖說）與後台的內建圖說文字；沒有 migration、沒有變數要改。
- **CI**：PR run 43434439283 全綠後 main 有別的合併造成 README 衝突，rebase 重推；第二輪 PR run 43436205583 全綠，推送自動起的 run 43436195322 被 PR 的 run 取代而 cancelled（必要檢查因此算失敗、擋住合併），重跑後全綠才合併，沒有用管理員權限；main run 43440121295 全綠（web、admin、後端 3 組、E2E），Deploy 成功，`release.json` 的 `base_commit` 是 `93257629`。
- **線上驗證**：Playwright Chrome 1440×900、1440×560、390×844 開首頁捲到「常春藤的一天」（遙測與追蹤請求全部攔下）：桌機播 `day-desktop-0842954b3bac.mp4`（1440×810、26.30 秒）、手機播 `day-mobile-33bfbd263082.mp4`（720×1280），封面是新的兩張，頁面上沒有 `.day-film-shade`，圖說「明華校 · 仁武校」，沒有橫向捲動，console 只有被攔下的請求。
- **未驗證／已知**：iOS／Android 實機、Safari、Firefox；紗拿掉後開場大標與圖說的背景對比（不計文字陰影）只有 1.20／1.60，是使用者看過後的選擇，文字陰影加上去之後沒有再量；片源是兩校粉專的 FB 版，不是園方原檔；是否知會明華、仁武校與片中家長待園方。
- **待使用者**：圖說「明華校 · 仁武校」是我暫定的寫法，要換可以在後台「孩子的一天」改或告訴我。

## 2026-11-13 預約表單 Email 改選填、「孩子」改稱「寶貝」上線（main CI 部署，沒有 migration）

- **內容**：`bf45683f`（PR #82，合併提交 `bf992f48`；README「2026-11-13 預約表單 Email 改選填、「孩子」改稱「寶貝」」）。使用者指定 `/visit` 的聯絡 Email 不要必填、表單上的「孩子」都改成「寶貝」。web 與 api 都有動（`VisitRequestCreate` 的 Email 改回選填、契約重產），沒有 migration、沒有變數要改。使用者說「部署」後開 PR、CI 綠後合併。
- **CI**：PR run 43430347627 全綠；推送自動起的 run 43430338770 被 PR 的 run 取代而 cancelled，重跑後全綠才合併；main run 43434517166 全綠（web、admin、後端 3 組、E2E），Deploy 成功。
- **線上驗證**：Playwright Chrome 1440×900、390×844 開 `/visit/yihua`（送單、統計請求全部攔下）：Email 欄位標「選填」、沒有 `required`，說明是「有填的話，確認信與修改連結會寄到這裡。」；區塊標題「寶貝資料」、欄位「寶貝姓名」「寶貝出生年月日」，表單裡沒有殘留「孩子」，沒有 JS 錯誤。API 用一筆必定驗證失敗的請求探測（電話與場次格式錯、不帶 Email）：422 只列 `phone`、`slot_id`，不再列 `email`。
- **未驗證**：正式站有開 Turnstile，沒有在線上真的送出一筆不帶 Email 的預約（本機以假 API 送過、後端測試與 CI 的 stack E2E 有涵蓋）；iOS／Android 實機。
- **待使用者**：後台已發布的隱私權政策第 2 段仍寫 Email 必填，要在後台改成選填後重新發布。

## 2026-11-13 首頁五校卡社群連結等距上線（main CI 部署，沒有 migration）

- **內容**：`192595ea`（PR #81，合併提交 `f69029d9`；README「2026-11-13 首頁五校卡社群連結等距」）。使用者截圖指出 Line／Facebook／Instagram 間距不一樣，以三個為準、手機尤其要等距。只改 `web/app/components/CampusBoard.vue`：Line／Facebook 兩個滿版品牌圖示縮成 Phosphor 的比例，手機單欄剛好三個時攤滿整列。沒有改 API、後台、內容，沒有變數要改。使用者說「部署」後開 PR、CI 綠後合併。
- **CI**：PR run 43425959092 全綠；main run 43428010872 全綠（web、admin、後端 3 組、E2E），Deploy 成功。
- **線上驗證**：Playwright Chrome 1440×900、430×932、390×844、320×700（非 GET、統計與第三方請求全部攔下），五校逐一切換：都是 Line／Facebook／Instagram 一列、三個圖示都是 16.3px；「字到下一個圖示」兩段相等——桌機 21.9／21.9、430 寬 73.4／73.4、390 寬 53.4／53.4、320 寬 18.4／18.4；手機三種寬度列的右緣與預約鈕右緣相同；沒有 JS 錯誤。
- **未驗證**：iOS／Android 實機、Safari；一、二、四個社群的排法沒有改（正式站目前沒有這種校區）。

## 2026-11-13 首屏影片從「抬頭大笑」開始上線（main CI 部署，沒有 migration）

- **內容**：`142e5e6f`（README「2026-11-13 首屏影片從『抬頭大笑』開始」、`design/hero-mix-minghua-20261029/README.md` 第四版）。使用者在矮視窗（約 1288×552）看到首屏第一格幾乎都是老師的後腦。13 鏡的內容、裁切、相鄰順序不變，只把循環起點從老師擁抱轉到抬頭大笑；四支交付檔、封面與衍生圖、分享圖、替代文字（fixture 與 `overlay-baseline`）跟著換。只動 web 的內建素材，沒有改 API、後台、字表，沒有變數要改。使用者說「部署」後直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **CI**：run 43387442516 全綠（web、admin、後端 3 組、E2E），Deploy 成功。之後同日的 `6c3a02e0`（PR #80）也已部署，內容包含這一版。
- **線上驗證**（`release.json` 的 `base_commit` 為 `6c3a02e0` 時）：Playwright Chrome 1288×552、1440×900、390×844（統計、錯誤回報與第三方請求全部攔下）：桌機播 `hero-desktop-av1-04fdac6ecfc1.mp4`、手機播 `hero-mobile-0fb76986a924.mp4`，都在播放、片長 11.73 秒；封面載入 `hero-campus-restored-v1-still-8101759e1b7b-*.avif`；替代文字與 `og:image:alt` 是「常春藤的孩子抬起頭開心大笑的校園影片畫面」；三種視窗沒有橫向溢出、沒有 JS 錯誤。四支影片、封面母檔與分享圖下載後的 SHA-256 與 repo 相同。
- **未驗證**：iOS／Android 實機、Safari；白字對比沒有重量（每一格畫面跟原本一樣，只是播放順序轉了）；社群平台對分享圖的快取要等它們自己更新。
- **沒有一起上線的**：同一輪比稿的「常春藤的一天」背景片重剪（方案三仁武一支，Desktop 工作區 `design/day-film-recut-20261113/`）使用者還沒說要上。另一個 session 的首屏換橫式素材比稿（`design/hero-landscape-20261113/`）若定案，要以這一版的順序為基底。

## 2026-11-13 首頁早安入園、一起用餐與環境頁五顆心主照片換照上線（main CI 部署，沒有 migration）

- **內容**：PR #80 合併為 `6c3a02e0`（README「2026-11-13 首頁拍立得兩張＋環境頁五顆心主照片換照」、DESIGN.md 同名段落）。只動 web 的內建照片與替代文字：`day-hello`（崇德粉專，娃娃車上兩個黃帽孩子）、`day-lunch`（義華粉專，兩個制服男孩吃粽子，正方形母檔）、`env-care-teacher`（園方雲端中秋節，園服老師扶幼幼班孩子，位置改 `50% 0%`）；入學頁首屏另立代號 `admission-hello`，維持兩個男孩那張。沒有改 API、後台、字表，沒有變數要改。
- **CI**：PR run 43388304273 全綠（含 stack）；合併被「base branch policy」擋住是因為推送自動起的 run 43388298528 被 PR 的 run 取代而 cancelled，`gh run rerun` 跑綠後放行，沒有用 `--admin`。main run 43391991151 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `6c3a02e0`。
- **線上驗證**：Playwright Chrome 1440×900 與 390×844（統計、錯誤回報與第三方請求全部攔下）：首頁「早安入園」「一起用餐」兩張拍立得是新照片；`/environment` 五顆心主照片是新照片、替代文字已換、`object-position: 50% 0%`，桌機與手機都看得到老師與孩子的臉；`/admission` 首屏載入 `admission-hello-*`（兩個男孩）、「新生準備」首部曲縮圖是吃粽子那張；三頁都沒有 JS 錯誤。舊檔 `day-hello-03d1cd251836-1600.webp` 回 404。
- **同日在正式站後台發布、不在這次程式裡的兩項**：孩子的一天「美語時光」換成外師拿 snowman 字卡（素材庫 `e919be7f…`，day_experience 第 4 版）；義華校園探索「綠色園藝」換成「生態花園」（內建 `tour-yihua-pond`，campus_tour yihua 第 2 版，順序戶外廣場 → 共創教室 → 生態花園）。舊的美語時光素材 `462a6bc0…` 還在素材庫，沒有刪。
- **未驗證**：iOS／Safari 實機沒看；粉專來源的兩張拍立得原圖最寬 1477–1536px，高解析螢幕放大看會比其他幾張軟一點。
- **後續**：帶故事回家（`day-home`）與義華戶外廣場（`campus`）使用者還沒選定替換的照片，候選在本機 `output/photo-swap-20261113/粉專候選.jpg`（C、E 兩排）。三張新照片與美語時光都有孩子或家長、老師的臉，肖像同意與粉專照片的使用要園方確認。

## 2026-11-13 素材庫改存 Cloudflare R2（只改 Railway 變數，沒有程式變更、沒有 migration）

- **結果**：正式站 api 自 11:05（台北）起 `WEBSITE_MEDIA_STORAGE=s3`，素材上傳、讀取、刪除都走 R2 bucket `ivy-website-media`（Asia-Pacific、Standard、不公開；與資料庫備份的 `ivy-website-db-backups` 同一個 Cloudflare 帳號，各自獨立）。讀檔仍經 API 串流，網址與快取標頭不變。步驟照下方「素材改存 S3 相容物件儲存」。
- **Cloudflare**：R2 權杖 `ivy-website-media (Railway api)`，帳號層級、Object Read & Write、只限這個 bucket、TTL Forever。金鑰由使用者自己貼進 Railway，沒有經過對話或 repo。
- **Railway api 變數**：`WEBSITE_S3_BUCKET`、`WEBSITE_S3_ENDPOINT_URL`（`https://<account id>.r2.cloudflarestorage.com`）、`WEBSITE_S3_REGION=auto`、`WEBSITE_S3_ACCESS_KEY_ID`、`WEBSITE_S3_SECRET_ACCESS_KEY`、`WEBSITE_MEDIA_STORAGE=s3`；沒有設 `WEBSITE_S3_PREFIX`。
- **複製**：`media-copy-to-s3 --dry-run`「將複製 38」→ 實跑「已複製 38、失敗 0」→ 切換後再跑「S3 已有 38」。另在容器內逐檔比對 volume 與 bucket 的 SHA-256：38 個全相同，合計 90.9 MB。
- **線上驗證**（只發 GET）：`/api/published-site` 引用的 20 個素材網址，切換前後狀態碼、大小、內容雜湊全部相同；影片 `Range: bytes=1000-1999` 回 206 與正確的 `Content-Range`，超出範圍回 416；`Cache-Control: public, max-age=31536000, immutable` 不變。容器內 `get_storage()` 是 `S3MediaStorage`。切換後 8 分鐘 api 沒有 5xx。
- **代價**：素材首位元組時間中位數 180 ms → 250 ms（多一段 api→R2）；瀏覽器快取一年，只影響第一次載入。
- **過程中的事故**（詳見下一段 #78 那條）：09:21 先用 CLI 設了 `WEBSITE_S3_BUCKET`（沒有金鑰），剛好撞上 #78 的 CI 部署，api 09:22:56～09:42:53 停機。查 web 的 HTTP 紀錄，這段時間沒有預約送出，五校 `booking-config` 各 12 次 502。**之後這組變數一律在 Railway 後台一次貼完再 Deploy。**
- **過程中的三次重貼**：金鑰第一次 Access Key ID 只貼到 1 個字元（R2 回 400）、第二次 Secret 不是這把權杖的（`SignatureDoesNotMatch`），第三次才對；每次改變數 api 中斷約 20 秒。驗證方式是在容器內對 bucket 做 `list`（要回 OK）與讀不存在的 key（要回 `NoSuchKey`），不要只看格式。
- **Cloudflare 後台的坑**：建權杖的表單按送出後卡在灰色、沒有請求也沒有錯誤，是後台的 service worker（`/tether/sw.js`）卡住；在該分頁取消註冊後重新載入就正常（無痕視窗或換瀏覽器也可以）。
- **未驗證**：後台實際上傳、刪除一個素材（需要登入）；影片上傳後的背景轉檔在 R2 上的實際表現；iOS 實機播放影片。
- **待辦**：volume `api-volume`（`/data`）先留著當備份，上面的 `/data/media` 不再更新；確認無誤後再決定要不要卸下（卸下後 api 才能多實例，但 `geo-sync` 等匯入檔目前也是放在 `/data`）。R2 bucket 本身沒有另外備份或版本保留。

## 2026-11-13 環境頁「安全歡樂遊樂區」換成整座遊具全景照上線（main CI 部署，沒有 migration）

- **內容**：`b4be838c`（README「2026-11-13 環境頁『安全歡樂遊樂區』換成整座遊具的全景照」）。只動 web：`env-space-playground` 母檔與響應式圖、`EnvironmentContent.vue` 的替代文字、圖片清單與環境頁兩份渲染快照。沒有改 API、fixture、後台、字表，沒有變數要改。使用者說「部署」後直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **CI**：run 43386468274 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `b4be838c`。
- **線上驗證**：`/environment` 的 HTML 指向新雜湊（`env-space-playground-7f9eb4d74f60-*.avif`、`-b2f7a461cc7f-*.webp`），替代文字是「孩子們在大型遊具旁溜滑梯、騎小車，一個男孩朝鏡頭走來」，舊雜湊與舊替代文字都不在；1600 寬的 AVIF 回 200（約 105 KB）。
- **未驗證**：推之前本機沒跑 stack e2e（交給 CI，已過）；沒有在實機手機上看。

## 2026-11-13 支援 iOS 15（打包目標 Safari 15.4、不用 import map）與錯誤回報不收爬蟲上線（main CI 部署，沒有 migration）

- **內容**：`218a6442`（README「2026-11-13 iOS 15 的手機整站 500」、DESIGN.md 最上面一段）。只動 web：`nuxt.config.ts` 的打包目標、兩處原始碼、各樣式檔檔尾的 `@supports not` 後備、`/api/client-errors` 擋爬蟲的 User-Agent。沒有改 API、fixture、後台、字表，沒有變數要改。直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **CI**：run 43384358290 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `218a6442`。
- **線上驗證**：首頁 HTML 沒有 `<script type="importmap">`，有 `@supports not (overflow:clip)`。Playwright Chrome 以「模擬 Safari 15」（375×667；把它不支援的 CSS 改成無效寫法、沒有的 JS API 拿掉；只發同站 GET，統計、錯誤回報與第三方請求全部攔下）開 `/`、`/about`、`/curriculum`、`/environment`、`/admission`、`/visit`、`/visit/yihua`：都接手成功、沒有 JS 錯誤、不能左右滑、選單打得開；首頁拍立得有紙底，義華預約頁的月曆與欄位框線都在。`/anniversary` 正式站是關的（404，預期）。腳本在本機 `output/legacy-safari-20261113/sim15.cjs`。
- **未驗證**：沒有真的 Safari 15（舊版 WebKit 在這台 macOS 26 啟動不了），iOS 15 實機、iPadOS 15、macOS Safari 15 都沒看過；爬蟲的回報不入庫只有單元測試，沒有在正式站實際送一筆（會寫進正式資料）。
- **後續**：後台「錯誤回報」11-13 那三筆（兩筆 `#entry`、一筆 Lightpanda 的 `Illegal invocation`）可以標為已處理。之後如果又出現 `#entry` 的回報，代表 import map 被打開了，先看 `web/tests/legacy-safari-20261113.spec.ts`。

## 2026-11-13 預約選校卡點一下就進第二步、桌機金色膠囊移到卡片左上角上線（main CI 部署，沒有 migration）

- **內容**：PR #79 合併為 `90bc6139`（README「2026-11-13 預約選校卡點一下就進去、桌機不再空一行」、DESIGN.md 最上面一段）。只動 web 預約頁第一步（`VisitForm.vue`、`visit-booking.css`）、`telemetry.client.ts` 一行與測試，沒有改 API、fixture、後台、字表，沒有變數要改。使用者說「幫我併入 main」後照 PR 合併，沒有用管理者權限：推送時自動起的那組 run 被 PR 的 run 取代而取消，必要檢查算沒過，重跑那一組（43377281990）轉綠後才併。
- **CI**：PR run 43377288921 全綠（含 stack）；main run 43381096616 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `90bc6139`。第一輪 PR run 後端第 3 組 `test_rate_limits.py::test_failed_logins_are_counted_even_though_request_rolls_back` 紅過一次，之後三輪都過，這次沒有動後端。
- **線上驗證**（Playwright，統計、第三方與所有非 GET 請求全部攔下，沒有留資料）：`/visit` 桌機 1440×900 五張卡都是連結、沒有「下一步」；校名同一條線、撥號同一條線（只撥號的四校不再空一行），金色「可線上預約」只在義華、位於卡片左上角 14／14px；點明華撥號只撥號不換頁，點崇德卡片照片進「歡迎與崇德校聯絡」，按「更換校區」回來焦點在崇德；點義華進表單。換步驟沒有送出 `visit_click`／`booking_cta_clicked`，撥號照常送 `cta_click_phone`（被攔下）。手機 390×664 沒有黏底列、沒有橫向溢出，第一屏兩張完整選校卡，點義華卡右側進 `/visit/yihua`。
- **未驗證**：iOS／Android 實機（觸控點卡片與撥號膠囊的範圍、VoiceOver 讀卡片連結）；LINE、外部網站兩種預約方式的卡片只有 CI 的 stack 測過（正式站五校目前是自選場次與來電）。

## 2026-11-13 手機預約頁色帶放回照片與「預約參觀」淡字上線（main CI 部署，沒有 migration）

- **內容**：`c3589836`（README「2026-11-13 手機預約頁色帶」、DESIGN.md 最上面一段）。只動 web 預約頁第一步 760px 以下的色帶樣式與歡迎照的 `sizes`，沒有改 API、fixture、後台、字表，沒有變數要改。直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **CI**：run 43376125600 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `c3589836`。
- **線上驗證**（Playwright，只發 GET，統計與第三方請求全部攔下）：`/visit` 手機 390×664、436×522、320×568 色帶高 161／181／136px，左邊兩行大標、後面兩行淡字、右邊照片（圖是框寬的 128%、靠左，載 480w AVIF），眉標不顯示，沒有橫向溢出；390×664 黏底列上方兩張完整選校卡。橫拿 667×375 照舊一行標題、照片是透明圖；桌機 1440×900 迎賓區數字與部署前相同（色帶 470px、照片 709×355）。
- **未驗證**：iOS／Android 實機（Safari 工具列收合時的色帶、照片裁切）。

## 2026-11-13 選單五校改純文字切換、參觀專線只出現那一校上線（main CI 部署，沒有 migration）

- **內容**：`e0f304dd`（README「2026-11-13 選單五校只切換、參觀專線只出現那一校」、DESIGN.md 最上面一段）。只動 web 的頁首選單（`SiteHeader.vue`、`studio.css`、`styles.css`）與兩支測試，沒有改 API、fixture、後台、字表，沒有變數要改。使用者說「部署」後直接推 `main`。
- **CI**：run 43375516167 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `e0f304dd`。
- **線上驗證**（Playwright，首頁桌機 1440 與手機 390，統計與第三方請求全部攔下）：選單五校是 `<button aria-pressed>`、沒有底色；預設義華，點崇德、鍵盤移到國際後，參觀專線只有一列且換成那一校（`tel:` 連結正確）、社群跟著換，網址不變、選單不關、沒有橫向溢出。
- **未驗證**：iOS／Android 實機；內頁的選單只在本機看過首頁那一份元件（同一個 `SiteHeader`）。

## 2026-11-13 入學頁細修上線：生日三個下拉、問答展開補間、列印樣式（main CI 部署，沒有 migration）

- **內容**：`34377036`（README「2026-11-13 入學頁細修」、DESIGN.md 最上面一段）。只動 web 的入學頁元件與樣式，沒有改 API、fixture、後台、字表，沒有變數要改。直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **CI**：run 43372012443 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `34377036`。
- **線上驗證**（Playwright，桌機 1440 與手機 390，統計與第三方請求全部攔下，沒有寫進統計）：`/admission` 有 `#birthday-year` 等三個下拉、沒有原生日期欄；選 2022/9/1 回「讀中班」、9/2 回「讀小班」，2022 年 2 月只有 28 天；問答展開高度有補間；`main.ap` 範圍 axe 全規則 0 條、沒有橫向溢出、沒有孤字；新生準備標題括號與首屏那一句的折行跟本機一致。
- **未驗證**：iOS／Android 實機（只用 WebKit 模擬 iPhone 13 看過本機版）；列印只在本機 Chrome 出過 PDF；Safari、Firefox 沒有問答補間（照舊直接開關，是預期行為）。

## 2026-11-13 後台「查看官網」修正上線，連同 QA 報告修正（#78）一起部署（main CI 部署，沒有 migration）

- **內容**：`92552b1c`（README「2026-11-13 後台『查看官網』開回後台自己」）。後端 `features` 多一個 `public_site_origin`，後台用它組官網的絕對網址。沒有變數要改（api 的 `WEBSITE_PUBLIC_ORIGIN` 11-12 已設）。直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **連同 #78**：`cd2849f8`（QA 報告 9 條中度＋35 條輕度）09:14 併入 main 的那次 run 43343368056 測試全綠，但 Deploy 在 api 失敗：同一時間另一個工作階段用 CLI 先設了 `WEBSITE_S3_BUCKET`（沒有金鑰），`Settings()` 驗證不過；api 掛 volume，舊版已先停，09:22:56～09:42:53 api 停機。復原是刪掉該變數後 `railway redeploy --service api`（重跑的是那次失敗的部署，所以 api 從 09:42 起已是 #78 的後端，web 仍是 `dd2925cd`）。這次部署把 api 與 web 都帶到 `92552b1c`，落差消失。
- **CI**：run 43347605874 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `92552b1c`，api health 200。
- **線上驗證**：已登入的瀏覽器開 `https://admin.ivykidschool.com/admin/`，頁首「查看官網」的 `href` 是 `https://www.ivykidschool.com/`（修正前是 `/`，會 302 回 `/admin/`）。
- **未驗證**：首頁內容與五校介紹編輯頁的「查看官網此頁」、發布成功提示裡的連結沒有在正式站實際點（同一個函式，單元測試有涵蓋）；#78 的各條沒有在正式站逐條驗。

## 2026-11-13 手機效能上線：GA4／Pixel 等整頁載完才載入、特色教學手機首屏圖降一級（main CI 部署，沒有 migration）

- **內容**：`dd2925cd`（README「2026-11-12 手機效能：GA4／Pixel 延後載入、特色教學首屏圖降一級」）。只動 web，沒有變數要改。直接推 `main`（管理者繞過「必須走 PR」規則，CI 照跑）。
- **CI**：run 43336343450 全綠（web、admin、後端 3 組、E2E），Deploy 成功；`release.json` 的 `base_commit` 為 `dd2925cd`。
- **線上驗證**（Playwright 手機寬度，GA／Meta 的 beacon 與非 GET 請求全部攔下，沒有寫進統計）：首頁 hydration 完成時 `dataLayer` 已排好 `page_view`、文件裡沒有外部腳本，`load`（2.66 秒）之後約 1.2 秒才請求 `gtag/js` 與 `fbevents.js`；GA `page_view` 的 `dl` 為 `https://www.ivykidschool.com/`。第一頁是 `/visit/manage#…` 時完全不載。`/curriculum` 手機（390 寬、DPR3）首屏圖為 `cur-hero-…-1200.avif`（119 KB，原本 1600w 177 KB）。
- **未驗證**：headless Chrome 裡 Pixel 不發 `facebook.com/tr`，Pixel 的 PageView 與 Lead 要用真瀏覽器在 Meta 事件管理工具確認；iOS Safari 實機未驗。

## 2026-11-12 環境頁崇德戶外廣場、國際中庭操場上線（main CI 部署，沒有 migration）

- **內容**：`5eeb47ca`（README「2026-11-12 環境頁『五所校園』崇德與國際第一張換成校園實景」）。崇德溜滑梯換成戶外廣場；國際美語商店街拿掉，第一張改中庭操場、騎士堡移到第三張。
- **CI**：run 43186062317 全綠（web、admin、後端 3 組、E2E），Deploy 成功。
- **線上驗證**：`/environment` 有戶外廣場、中庭操場、騎士堡，美語商店街與歡樂安全溜滑梯已不在；`tour-chongde-plaza`、`tour-international-court` 衍生檔 200。正式站崇德、國際沒有後台發布的校園探索，不需後台操作。

## 2026-11-12 預約表單預計入學時間改學年＋上下學期上線（main CI 部署，沒有 migration）

- **內容**：`40881596`（README「2026-11-12 預約表單『預計入學時間』選項改成學年＋上下學期」）＋ e2e 修正 `5c68ffc6`。選項文字由「2027 年 2 月」改「115 學年下學期」；存的值、後台顯示、API 範圍不變。
- **CI**：第一輪 run 43177730873 被 `tests/stack/visit-expected-start.spec.ts` 寫死的月份正則擋下（沒部署）；修正後 run 43180799125 全綠，Deploy 成功。
- **線上驗證**：`/visit/yihua` 選項為盡快（這學期）、115 學年下學期、116 學年上學期、116 學年下學期、117 學年上學期（還不確定在 SSR 文字外未抓，另見頁面）。

## 2026-11-12 環境頁五所校園每校三個角落上線（main CI 部署，沒有 migration）

- **內容**：`a39622c5`（README「2026-11-12 環境頁『五所校園』每校三個角落」）。每校順序改成校園環境 → 教室 → 特色；明華新增學習區教室、紅磚迴廊中庭，崇德溜滑梯換有孩子的照片並與 PU 大操場對調，國際騎士堡移到第一張並新增木工創作教室，新照片取自各校 FB 粉專。
- **CI**：run 43177201890 全綠，Deploy 成功。上一輪 43172898906（`9d692961`）是 web 部署被標成 REMOVED 失敗，不是測試問題。本機 stack 175 過、`media.spec` 一項逾時（單獨重跑 2 過）。
- **線上驗證**：`/environment` 有學習區教室、紅磚迴廊中庭、騎士堡、木工創作教室，噴水池花園與校門口已不在；`tour-chongde-playground`、`tour-minghua-courtyard`、`tour-international-woodwork` 衍生檔 200。
- **待使用者**：正式站義華的校園探索是後台發布的內容，仍是舊的戶外廣場／綠色園藝／共創教室；要在後台「全站與素材 → 校園探索 → 義華」刪綠色園藝、新增「生態花園」（照片 `~/Desktop/義華-生態花園-後台上傳用.jpg`），排成戶外廣場 → 共創教室 → 生態花園後發布。

## 2026-11-12 www 改回灰雲（Cloudflare 代理讓台灣訪客多繞美國）

- **量測**（同一台電腦、中華電信 HiNet，各 12 次取中位）：www 橘雲時進 Cloudflare **SJC（聖荷西）**、再到 Railway `lax1`；首頁 HTML 總時間 1023 ms、JS 檔（Cloudflare 快取 HIT）763 ms、API health 669 ms，光 TLS 約 300 ms。同一程式直連 Railway（`hkg1`）分別是 320／348／175 ms。改回灰雲後 www 實測 376／337／164 ms。
- **原因**：社群說法是 Cloudflare 與中華電信在台灣互連要付費，只有企業方案走台北，免費方案導去美國（沒有官方說明，但與實測相符）。Pro／Business 是否改善查無證據；Argo 只優化 Cloudflare→原站那段，解決不了台灣→美國。
- **做法**：Cloudflare DNS 的 `www` 改回 DNS only（16:5x 台北）。`ivykidschool.com` apex 仍橘雲（轉址＋整個網域的 HSTS `max-age=15552000; includeSubDomains`）；www 改由 web 自己送 HSTS 一年版。
- **少掉的**：Cloudflare 的「預約送出限流」規則與 Bot Fight Mode 對 www 不再作用（設定留著，切回橘雲即恢復）。改由程式本身的限流（校區＋手機為主、訪客 IP 同日已修正）與 Turnstile 擋。`NUXT_CLOUDFLARE_CLIENT_IP=true` 留著無害。
- **驗證**：www 解析到 Railway、`x-railway-edge: hkg1`；`/`、`/visit`、`/admission`、`/about` 200；apex 仍 301 到 www。
- **之後要再開橘雲**：先用 HiNet 與手機網路各量一次 `curl -w '%{time_total}'`，確認不再導去美國。

## 2026-11-12 訪客 IP 改採信 X-Real-IP（操作紀錄與限流原本都記成 Railway 的 CDN 節點）

- **問題**：使用者在 admin 網址登入，操作紀錄的 IP 是 `79.127.228.18`（CDN77 香港），Railway HTTP 日誌的 `srcIp` 卻是本人。`trustedClientIp` 從 `X-Forwarded-For` 右邊取 1 層，而 Railway edge 前面多了一層 CDN77，把自己的節點接在最後面。影響：操作紀錄 IP 不可信；限流的「來源」桶以 CDN 節點計（同區訪客共用，較嚴，不會放寬）；`NUXT_CLOUDFLARE_CLIENT_IP` 也沒作用（最後一段永遠不是 Cloudflare）。不是今天 Cloudflare／admin 子網域造成的，10-06 加 IP 紀錄以來可能一直如此。
- **量測**（PR #75 暫時診斷端點 `c2804fc8`，token 把關；只回請求自己的 header）：
  - admin（灰雲）：`X-Forwarded-For: 訪客, 79.127.228.17`、`X-Real-IP: 訪客`、`X-Railway-Edge: hkg1`。
  - www（Cloudflare）：`X-Forwarded-For: 104.22.20.90（Cloudflare）, 84.17.44.229（CDN77 洛杉磯）`、`X-Real-IP: 訪客`、`CF-Connecting-IP: 訪客`、`X-Railway-Edge: lax1`。
  - Railway 網址：同 admin。
  - 偽造：自帶 `X-Forwarded-For: 6.6.6.6`、`X-Real-IP: 7.7.7.7` 三條路都被 Railway 整個覆寫；直連自帶的 `CF-Connecting-IP` 會原樣轉進來（所以 Cloudflare 檢查要保留）；經 Cloudflare 自帶 `CF-Connecting-IP` 被 Cloudflare 回 error 1000。
- **修正**：`web/server/utils/client-ip.ts` 先看 `NUXT_CLIENT_IP_HEADER` 指定的 header（值是 IP 才用），沒有再照舊從 `X-Forwarded-For` 取；Cloudflare 檢查不變。正式站 web 設 `NUXT_CLIENT_IP_HEADER=x-real-ip`。診斷端點與 `NUXT_IP_DIAG_TOKEN` 移除。
- **順帶發現（沒處理）**：經 Cloudflare 的請求進的是 Railway `lax1`（洛杉磯）edge，灰雲直連是 `hkg1`（香港）；台灣訪客走 www 可能多繞美國一趟，要比較 Cloudflare 前後的載入時間再決定要不要留橘雲。

## 2026-11-12 平台設定：HSTS、www 走 Cloudflare 代理、後台搬到 admin.ivykidschool.com（只改平台設定，沒有程式提交）

上方「資安強化（2026-11-12）」的平台項目，使用者說「這些幫我做」，15:10–15:40（台北）做完。

- **Railway api 公開網域**：查 `railway status --json`，api 與 Postgres 的 `customDomains`／`serviceDomains` 都是空、沒有 TCP proxy；只有 web 有 `www.ivykidschool.com` 與 `web-production-04caa.up.railway.app`。不需要改。
- **Cloudflare HSTS**（SSL/TLS → Edge Certificates）：開啟，Max Age 6 個月、Include subdomains 勾、Preload 沒勾、No-Sniff 沒勾。`curl -I https://ivykidschool.com/` 回 `strict-transport-security: max-age=15552000; includeSubDomains`。開之前看過 DNS：會被瀏覽器開的只有 apex（橘雲轉址）與 www、admin，都有 https。
- **www 改橘雲**：web 先設 `NUXT_CLOUDFLARE_CLIENT_IP=true`（`NUXT_TRUSTED_PROXY_HOPS` 沒設、用預設 1），部署成功後把 DNS `www` 改 Proxied；SSL 模式原本就是 Full。之後 `/`、`/visit`、`/admin/`、health 都 200，`server: cloudflare`。**www 的 HSTS 改由 Cloudflare 發（6 個月）**，蓋掉 web 自己送的 1 年。
- **admin 子網域**：Railway web 加 custom domain `admin.ivykidschool.com`（port 3000，CLI `railway domain`）；Cloudflare 加 `admin` CNAME → `vk49sacg.up.railway.app`（灰雲）與 `_railway-verify.admin` TXT，憑證 VALID。Google OAuth 用戶端與 LINE Login channel `2011820492` 都**加上** admin 回呼網址，www 的保留供回退。api 變數一次改 `WEBSITE_PUBLIC_ORIGIN`、`WEBSITE_ADMIN_ORIGIN`、兩個 `REDIRECT_URI`；`WEBSITE_VAPID_SUBJECT` 是 Railway 網址、沒改。web 設 `NUXT_ADMIN_HOST`。api、web 15:35 部署成功。
- **驗證**（未登入，只發 GET）：www `/admin/`、`/preview` 301 到 admin；www `/api/website/v1/auth/me` 404；admin `/admin/` 200、`auth/me` 401；admin 的 Google／LINE 登入轉址 `redirect_uri` 都是 admin 網址；www 首頁、`/visit` 200，health ok。
- **沒驗、待使用者**：
  - 操作紀錄的 IP 是不是自己的（不是 Cloudflare 節點）——Railway 日誌沒有逐筆存取紀錄，要登入後台操作一次看。
  - 後台用帳密、Google、LINE 各登入一次；改草稿看預覽；用自己的 Email 預約一次，確認改期連結是 `www` 開頭。
  - 同事要在新網址重新登入、重存密碼、重開手機通知、重加主畫面捷徑。
- **同日 15:40–15:50 接著做（使用者說「這些幫我做」）**：
  - **Cloudflare WAF**：免費方案的「Cloudflare managed ruleset」本來就是 Always active；可自訂的 Managed rules 要升級付費，沒開。
  - **Cloudflare 限流規則**「預約送出限流」：`(http.request.uri.path eq "/api/website/v1/public/visit-requests")`，同 IP 10 秒超過 5 次 → Block 10 秒（免費方案只能 10 秒）。用 GET 連打 8 次驗證：前 5 次 405（後端不收 GET，不會建立預約）、第 6 次起 429，12 秒後恢復 405。
  - **Bot Fight Mode**：開啟。免費版不能設例外，所以先檢查「伺服器打進來」的請求：LINE 群組推播 webhook 原本填 Railway 網址（不經 Cloudflare），順便改成 `https://admin.ivykidschool.com/api/website/v1/line/webhook`（灰雲、和後台「LINE 通知」頁顯示一致，也不怕之後 Railway 網址轉址），LINE Developers 的 Verify 回 Success。開啟後本機 curl 打首頁、`/visit`、health、sitemap 都 200；手動觸發 GitHub「Website uptime」run 43177786386 全部 ok。
  - **GitHub production environment**：原本就只允許 `main`（custom branch policy），`RAILWAY_TOKEN` 已是 environment secret、沒有 repository secret，不需要改。
  - **main 分支保護**：要求 PR（0 位審核）、6 個 CI job 通過（Frontend web／admin、Backend 1–3/3、E2E）、禁止 force push 與刪除；`enforce_admins` 關，所以 owner 直接推 main 照舊可以，協作者要走 PR。注意 CI 有 `paths-ignore`（`**.md`、docs、design、versions），**協作者只改文件的 PR 不會跑 CI，必要檢查會一直等待**，要由 owner 合併。
  - **Dependabot security updates**：開啟（`automated-security-fixes` enabled）。
  - **Renovate**：關閉 PR #1「Configure Renovate」並刪掉 `renovate/configure` 分支。**GitHub App 本身還沒解除安裝**（要到 github.com/settings/installations 操作；它可能也裝在其他 repo，由使用者決定）。

## 2026-11-12 外部服務串接五項上線：GA4＋Meta Pixel、Instagram、Search Console、CrUX（main CI 部署，migration `f3b8d2a6c19e`）

- **內容**：`9d692961`（README 同日「外部服務串接五項」），分支 `feature/integrations-20261112`。**全部預設關**，正式站沒設任何新變數，行為和之前相同。migration 只在 `facebook_page_posts` 加 `source`（預設 facebook）、`facebook_page_sync` 加四個 `ig_` 欄位，不改寫資料，沒有先備份。
- **推前（本機）**：web 2014、admin 3430（1 略過）、後端 5229（1 略過）全綠，契約一致；rebase 到 `14ccc94a` 後重跑 web 2015 全綠、typecheck 0 錯、alembic 單一 head。
- **CI**：run 43172898906 測試全綠；Deploy job 紅在 `web deployment cd4fa839…: REMOVED`——同一提交在 Railway 有兩次 web 部署，15:25 的 `64a0bfa9` SUCCESS 取代了 CI 等的那份，不是程式問題。api `8b941d4f` 15:21 SUCCESS（啟動前跑 alembic）。
- **部署後正式站驗證**（GET、未登入）：`/release.json` base_commit `9d692961`；health ok；`/admin/crux`、`/admin/search-insights` 回 401（路由在）；首頁 CSP 的 img-src／connect-src 與之前一字不差、HTML 沒有 googletagmanager／fbevents、runtimeConfig 兩個 ID 是空字串。
- **待使用者**：照上方「GA4 與 Meta Pixel」（先發布隱私權政策）、「Instagram 貼文」、「Google Search Console 與 CrUX」、「外部存活監測：UptimeRobot」各段開帳號與設變數；開了之後再做真實驗收。

## 2026-11-12 正式站開通 GA4、Meta Pixel、Search Console、CrUX（只改變數與外部設定，沒有程式部署）

- **Search Console＋CrUX**（api）：GCP 專案 `ivywebsite-510806` 啟用兩支 API；服務帳戶 `website-search-console@ivywebsite-510806.iam.gserviceaccount.com`（JSON 金鑰）在 Search Console `sc-domain:ivykidschool.com` 為「限制」使用者；API 金鑰「官網後台 CrUX」只限 Chrome UX Report API。使用者用 `!` 設三個變數（前兩個 `--skip-deploys`），api `eb859eef` 15:48 SUCCESS；本機金鑰暫存已刪。後台成效統計兩區塊驗過：Search Console 近 28 天點擊 114／曝光 3,996；CrUX 回「資料量不足」（新網域，正常）。
- **隱私權政策**：第 4 段加「第三方分析工具另見第 5 段」、第 5 段改寫 GA4＋Meta 像素（初稿版本），後台重新發布兩次（先只有 GA4、Pixel 建好後加回 Meta），`/api/public-site` 驗過。
- **GA4**：帳戶 ivykids 下新資源「常春藤官網 ivykidschool.com」（563982090），評估 ID `G-KERZKPSV2H`，強化評估關「瀏覽器記錄事件」與「表單互動」；舊站 ivykids.tw 的資源沒動。容器 `GTM-KV9ZKW67` 的 GA 代碼加三個 `false` 參數、發布第 2 版（見上方 GA4 步驟 2 的說明）。web 設 `NUXT_PUBLIC_GA_MEASUREMENT_ID`。
- **Meta Pixel**：使用者新建商家資產管理組合「常春藤義華校」（2094511111952952）並同意條款建資料集「常春藤官網 ivykidschool.com」，Pixel ID `1324144629785264`；轉換 API 連結取消、AI 頁面詳情與自動事件關、自動進階配對本來就關。web 設 `NUXT_PUBLIC_META_PIXEL_ID`。
- **正式站驗證**（Chrome、沒開 DNT）：CSP 只多放行兩家網域；GA 每頁一筆 `page_view`、`dl` 只留 `utm_*`、`npa=1`；Pixel 每頁一筆 `PageView`、SPA 換頁不重複；`/visit/manage` 兩家都不載入、請求 0。測試時往 GA 送過幾筆 `utm_source=test_claude`、一筆 `example.com` 與 `claude_probe` 事件。
- **沒驗**：預約成功的 `generate_lead`／`Lead`（沒有實際送預約）；GA4「即時」報表與 Pixel Helper 畫面。
- **待使用者**：義華 IG 權杖加 `instagram_basic` 後設 `WEBSITE_INSTAGRAM_ENABLED`（粉專已連結 IG）；UptimeRobot。

## 2026-11-12 選單參觀專線五校並列、孩子的一天午休與戶外回答改寫上線（main CI 部署，沒有 migration）

- **內容**：`14ccc94a`（README 同日「選單參觀專線五校並列＋孩子的一天午休／戶外回答改寫」），分支 `fix/day-answers-menu-phone-20261112`。選單底部原本只顯示義華校參觀專線，改成五校電話並列；`DAY_ANSWERS` 改寫 12:30、14:20 兩題回答（待園方確認）。
- **推前（本機）**：`npm --prefix web run typecheck` 過；web vitest 143 檔 1966 條全綠（rebase 到 `149ad31b` 後重跑）；dev server 截圖看過 1440、390×844、390×664 的選單。
- **CI**：run 43172113869 全綠（web、admin、後端三組、E2E），Deploy Railway production 成功。
- **部署後正式站驗證**（GET、未登入）：首頁有 `.menu-phones`，五校 `tel:` 連結與「撥打Ｘ校參觀專線」aria-label 都在；拍立得背面出現「不會強迫閉眼」「改在室內活動」。
- **沒驗**：實機沒看。

## 2026-11-12 入學頁首屏照片改回兩個男孩、逆光女孩移到快樂曲縮圖上線（main CI 部署，沒有 migration）

- **內容**：`4c710a01`（README 同日「入學頁照片：首屏改回兩個男孩，逆光女孩移到『快樂曲』」），分支 `fix/admission-photos-20261112`。只改 `ADMISSION_HERO_IMAGE` 與 `PHASE_PHOTOS`、alt 與圖說，沒有新圖檔。
- **推前（本機）**：`npm --prefix web run typecheck` 過；`npm run test:website` 除兩條讀 backend 的測試因 sparse 缺目錄外全綠，補目錄後那兩條重跑也過；dev server 桌機／手機截圖看過首屏與快樂曲縮圖。
- **CI**：run 43166253748 全綠（web、admin、後端三組、E2E），Deploy Railway production 成功。
- **部署後正式站驗證**（GET、未登入）：`/admission` 引用 `day-hello` 各尺寸與 `admission-hero` 480 縮圖、圖說是「早上到校，牽起好朋友的手。」。
- **沒驗**：實機沒看。

## 2026-11-12 關於頁首屏照片老師美甲改自然指甲、頭髮調黑上線（main CI 部署，沒有 migration）

- **內容**：`9c904a80`（README 同日「/about 首屏照片：老師的美甲改自然指甲、頭髮調黑」），分支 `fix/about-hero-teacher-20261112`。只換 `web/public/assets/about-hero.webp` 與重產的各尺寸 WebP／AVIF、`image-manifest.json`；舊雜湊檔刪掉。使用者看過前後對照說 ok。
- **推前（本機）**：只動圖片，沒跑 typecheck／測試，交給 CI。
- **CI**：run 43164800776 全綠（web、admin、後端三組、E2E），Deploy Railway production 成功。
- **部署後正式站驗證**（GET、未登入）：`/release.json` 的 `base_commit` 是 `9c904a80`；`/about` 200、引用新雜湊 `about-hero-e270248dba64`／`e6332b2f97c9`；`/assets/about-hero.webp` 與 repo 檔案逐位元相同；舊雜湊檔 404。
- **沒驗、待使用者**：網頁版面裡沒實際看過（只看整張照片的放大對照），實機沒看。

## 2026-11-12 入學頁各校不同的規定與流程改成五校共通說法上線（main CI 部署，沒有 migration）

- **內容**：`11ba3ac3`（README「2026-11-12 入學頁：各校不同的規定與流程改成五校共通說法」），分支 `fix/admission-campus-20261112`。使用者說有些分校的規定與流程不同，要把有爭議的地方改寫：流程第 4–6 步拿掉「開學前約一個月／約一週」「前三天以半天為主」；二部曲標題改「適應期（一開學）」「適應之後（快樂來上學）」；首部曲叮嚀加「必備品各校略有不同，報到時會提供完整清單，請依清單為寶貝準備。」；每天穿什麼星期表拿掉、併入註冊須知；收費袋「次月 5 日前」改由校區通知；收退費公告時點照高雄市收退費辦法第 14 條。常見問題「一直哭」、首頁孩子的一天背面、特色教學「老師好愛我」同步。動了 `web/server/data/site-fixture.json`、兩份 overlay 測試基準、`public-copy.ts`、`admission-faq.ts`、後台 `curriculumPageDraft.ts`（特色教學預設）、後端 `test_admission_content.py`。使用者說「幫我部署」。
- **推前（本機）**：web `typecheck` 過；`npm run test:website` 140 檔 1888 項過（負載 40–70 時預設逾時有 2 項紅，`--testTimeout=60000` 全過）；admin 相關 54 項、後端讀 fixture 的 273 項過（獨立測試庫）；Playwright 在 fixture dev server 看 1440×900、390×844，無水平溢出。rebase 到 `aa1552e1` 後入學與後台相關 84 項重跑過。
- **CI**：run 43161894596 全綠（web、admin、後端三組、stack E2E），Deploy 05:52:42Z。
- **部署後正式站驗證**（GET、未登入）：`/release.json` 的 `base_commit` 是 `11ba3ac3`；`/admission` 200，舊字句「每天穿什麼」「上學前三天」「註冊了」「收費袋」「前三天以半天為主」「開學前約」「結束前一個月」整頁（含資料）0 次，新句子與兩個二部曲標題都在；首頁 200、背面是新句子；`/curriculum` 200、「頭三天以半天為主」0 次；`/visit`、`/admin/`、`/api/website/v1/health` 200。
- **順帶看到（和這次無關、沒處理）**：`https://www.ivykidschool.com//`（多一條斜線）回 500。
- **沒驗、待使用者**：實機沒看。設施與餐點描述（套房式衛廁、廚房現煮早餐＋每天兩份蔬果）、導師開學前打電話、名牌、必備品清單內容、入園時家長先陪一下，五校是否一致待確認。

## 2026-11-12 資安強化上線（main CI 部署，沒有 migration）

- **內容**：PR #73 合併 `ca480573`（分支 `claude/nifty-wozniak-vgwr5s`，README 同日「資安強化」）。合併前 main 已前進 6 個提交，README 與 deploy/README 頂部段落衝突，兩邊都保留；同時把文件裡「Turnstile 沒開」改成已啟用（`aa1552e1`）。使用者說「CI 過了就幫我合併部署」。
- **CI**：PR 最後一輪（`d00dde71`）全綠；main run 43164154320 全綠（web、admin、後端 3 組、E2E 兩組），Deploy Railway production success。合併時 main 上一個 run（`11ba3ac3`）還在跑，這次排在它後面。
- **部署後正式站驗證**（未登入，只發 GET；另外 POST 一次 `/public/engagement` 確認會被擋）：
  - `/release.json` 的 `base_commit` 是 `ca480573`（05:59:29Z）；`/api/website/v1/health` 回 ok。
  - 公開頁 CSP 多了 `img-src`／`connect-src`／`frame-src`，HSTS 是 `max-age=31536000; includeSubDomains`；API 回應的 `server` 是 Railway edge 的 `railway-hikari`，不再是 `uvicorn`。
  - 直接 POST `/api/website/v1/public/engagement` 回 404；`/api/site-fixture` 沒有 cookie 回 401。
  - 帶舊的 `ivy_admin_session` 打 `/auth/me` 回 401，並回 `Set-Cookie: ivy_admin_session=; Max-Age=0; Path=/; Secure`；`/auth/google/login` 的握手 cookie 是 `__Host-ivy_google_oauth`（Secure、Path=/、沒有 Domain）。
  - Playwright 開正式站 1440×900 與 390×844 各 10 頁（擋掉遙測與錯誤回報）：CSP 違規 0、頁面 JS 錯誤 0。`/anniversary` 與 `/privacy` 回 404，是 30 週年開關與隱私權政策還沒發布，和這次無關。
- **影響**：後台帳號都要重新登入一次（舊 session cookie 不再採信）。
- **沒驗、待使用者**：
  - 沒有登入正式後台實際操作，要看新 cookie 下登入、Google／LINE 登入、上傳素材、直接重設密碼是否正常。
  - 基底映像換了 digest，Railway 這次建置成功，但本機沒有建置過。
  - 「資安強化（2026-11-12）」裡要登入各平台確認的項目：Railway api 公開網域、Cloudflare HSTS 已在同日做完（見「平台設定」段）；GitHub production environment 與分支保護、Renovate 還沒做。
- **回退**：切回上一版映像即可，沒有資料相依。定期工作這次之後刪掉的失效 session、重設連結、清掉的舊 IP 不會回來；網站 2026-09 才上線，一年以上的操作紀錄目前還沒有。

## 2026-11-12 正式站啟用 Turnstile（Railway 變數，api 重新部署）＋隱私權政策初稿加回 Turnstile 說明

- **Cloudflare**：使用者個人帳號建了 Turnstile widget「常春藤官網預約」，Managed 模式、pre-clearance 關（www 是灰雲，用不到）；hostname `ivykidschool.com`（含 www）與 `web-production-04caa.up.railway.app`（Railway 網址轉址之後可以拿掉）。
- **Railway api**：新增 `WEBSITE_TURNSTILE_SITE_KEY`／`WEBSITE_TURNSTILE_SECRET_KEY`。兩把 key 用 Cloudflare 的複製按鈕貼進 Railway，兩邊以長度與 SHA-256 前綴比對一致，沒有寫進任何檔案或對話。兩個變數在同一次「Deploy Changes」一起套用（只設一個 api 會拒絕啟動），使用者自己按的部署。
- **部署後正式站驗證**（只發 GET、未登入）：`/api/website/v1/public/booking-config/yihua`、`/minghua` 的 `turnstile_site_key` 都回 24 字元的 site key；`/api/website/v1/health` `status: ok`。
- **當時五校預約模式**：義華 `phone`、其他四校 `paused`，沒有一校開線上表單，所以官網畫面上暫時看不到 widget，siteverify 也還沒真的跑過。哪一校開表單之後要驗：表單有 Turnstile、能送出、API log 沒有 `invalid-input-secret`／`missing-input-secret`。
- **隱私權政策初稿**：分支 `fix/privacy-turnstile-20261112`，只動 `admin/src/composables/privacyPolicyDraft.ts`、一支測試與文件，第 4 段加回 Turnstile 說明（改寫成「表單出現時」）、第 6 段委外清單加 Cloudflare；【待確認】仍是 3 處。正式站政策還沒發布（`/privacy` 404），所以啟用 Turnstile 前不需要重新發布；初稿只在後台從沒存過時載入。
- **推前（本機）**：admin 引用初稿或政策頁的 5 檔 118 過、1 略過；`npm --prefix admin run typecheck` 過。rebase 到 `6b89e91a`（deploy/README 頂部衝突，兩段都留）後重跑 `privacyPolicy.test.ts` 6 過。沒跑後端、web 與 stack e2e（沒動到）。使用者用 `!` 推 main（fast-forward `6b89e91a..aa1552e1`）。
- **CI**：main run 43161362184 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success（05:31:44–05:37:55Z）。
- **部署後正式站驗證**（只發 GET、未登入）：`/release.json` 的 `base_commit` 是 `aa1552e1`；`/`、`/visit`、`/admin/` 200，health `status: ok`；CI 重新部署後 `booking-config/yihua`、`/renwu` 的 `turnstile_site_key` 仍是 24 字元（Railway 變數沒被覆蓋）；後台 `PrivacyPolicyView` chunk 有第 4 段「預約表單使用 Cloudflare Turnstile…表單出現時」與第 6 段「- Cloudflare：判斷預約表單是不是自動程式送出」。`/privacy` 仍 404（政策未發布，符合預期）。
- **沒驗、待使用者**：沒登入後台開「隱私權政策」頁——正式站若以前存過這份內容，載入的是存過的版本，要手動貼這兩句。哪一校開線上表單後，實際送一筆確認 widget 出現、能送出、API log 沒有 secret 錯誤。

## 2026-11-12 分校資訊四校補 LINE／IG（後台），「LINE 好友」改叫「Line」上線（main CI 部署，沒有 migration）

- **後台資料**：使用者同意後，用總管理者帳號在正式站後台「五校介紹」把明華、崇德、國際、仁武的 LINE（`https://line.me/R/ti/p/@541hvofc`／`@313cwble`／`@786vupcx`／`@392jltmc`）與 Instagram（`ivyschool_mh`／`ivyschool_chongde`／`ivyinternationalkindergarten`／`ivyschool_2021`）填入並發布（12:42–12:44 台北）。四校發布前「官網顯示的是這一版」、沒有別人的草稿，確認視窗都寫只更新 2 個欄位。來源與新舊帳號的判斷見 README 同日段落。
- **程式**：`8ae37692`（README「2026-11-12 分校資訊四校補 LINE／IG，「LINE 好友」改叫「Line」」），分支 `fix/campus-line-label-20261112`。只動 `CampusBoard.vue` 社群列的字與 aria-label；fixture、後台、後端沒改。這次推 main 沒被本機權限擋。
- **推前（本機）**：web `typecheck` 過、`npm run test:website` 140 檔 1888 項過；Playwright 在 fixture dev server 看 1440×900、390×844。沒跑後端與 `tests/stack`（交給 CI）。
- **CI**：main run 43157826290 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success（05:01:40–05:05:55Z）。
- **部署後正式站驗證**（只發 GET、未登入）：`/release.json` 的 `base_commit` 是 `8ae37692`；`/`、`/visit`、`/admin/`、`/api/website/v1/health` 200；首頁 HTML 有 `aria-label="Line（另開分頁）"`、「LINE 好友」0 次；公開 API 四校 `line`／`instagram` 都是新值。
- **沒驗、待使用者**：實機沒看；明華、仁武各有一個較舊的 LINE 帳號（`@316crhph`、`@474kdbpd`），取最近貼文用的那個，園方若說要用舊的再到後台改。明華 YouTube `@ivy_minghua` 沒填。

## 2026-11-12 入學頁拿掉接送證、拿掉「有美語課嗎？」上線＋入學資訊分頁打開（main CI 部署，沒有 migration）

- **內容**：`0a584b93`＋`a40c8d08`（README「2026-11-12 入學頁：拿掉接送證、「有美語課嗎？」整題拿掉」），分支 `fix/admission-copy-20261112`。使用者說學校沒有接送證：入學頁新生準備、接送安全、常見問題「阿公阿嬤或保母可以來接嗎？」、首頁孩子的一天背面都不再提，代接寫到校前 30 分鐘打電話；「麻煩」改「請」。「有美語課嗎？」先改成融入式（`0a584b93`），使用者再說整段拿掉（`a40c8d08`）。動了 `web/server/data/site-fixture.json`（入學頁兩句）、兩份 overlay 測試基準、`public-copy.ts`、`admission-faq.ts`；後台與後端沒改。使用者說「測完直接部署」；`a40c8d08` 推 main 被本機權限擋下，由使用者自己推。
- **推前（本機）**：web `typecheck` 過；`npm run test:website` 140 檔 1888 項過（`a40c8d08` 那輪 1887 過、`taipei-date.spec.ts` 1 項在機器負載 45 時逾時，單獨重跑過）；Playwright 在 fixture dev server 看 1440×900、390×844：入學頁「接送證」0 次、兩題問答與首頁卡片背面是新句子、沒有頁面錯誤。沒跑後端與 stack e2e（交給 CI）。
- **CI**：`0a584b93` run 43151082924 全綠，Deploy 04:10:00Z；`a40c8d08` 的 run 43152163888 排隊時被 `892a83bb` 的 run 43152969349 取代（cancelled），內容隨那輪部署（見下一段）。
- **入學資訊分頁打開**：使用者要求，部署後用總管理者帳號在正式站後台「網站標題與電話 → 入學資訊分頁」打開並發布（確認視窗寫只更新 1 個欄位；發布前編輯中的就是官網那一版，沒有別人的草稿）。30 週年、最新消息照舊關閉。
- **部署後正式站驗證**（GET、未登入）：`/release.json` 的 `base_commit` 是 `892a83bb`；`/admission` 404 → 200，畫面上「接送證」「有美語課」0 次，問答與接送安全是新句子；首頁卡片背面「換別人來接時，請在對方到校前 30 分鐘打電話告訴老師。」、首頁有 `/admission` 連結、sitemap 列入學頁；`/news` 仍 302；`/`、`/visit`、`/admin/`、`/api/website/v1/health` 200。「美語商店街」只出現在頁面附帶的整站資料（國際校介紹），入學頁畫面沒有。
- **沒驗、待使用者**：實機沒看。特色教學「多元文化課程・沉浸式美語活動」與註冊須知「麻煩家長…繳費」這次沒改。

## 2026-11-12 環境頁「定時消毒」換照片上線（main CI 部署，沒有 migration）

- **內容**：`892a83bb`（README「2026-11-12 環境頁「定時消毒」換照片」），分支 `feature/env-care-clean-20261112`。`env-care-clean` 從義華 NAS 那張背對鏡頭的洗手照（放進半圓後頭被切掉）換成崇德校粉專 2025-05-09 的洗手照；只動 `web/` 的一張母檔、它的響應式檔、替代文字與兩份渲染快照，沒動 fixture、後台與後端。
- **連帶上線**：`a40c8d08`（入學頁常見問題拿掉「有美語課嗎？」，別的 session 推的）的 run 43152163888 在排隊時被這次的 run 取代（cancelled），內容隨這次一起部署。
- **推前（本機）**：web `typecheck` 過、`npm run test:website` 140 檔 1888 項過；`tests/stack` 172 項過、30 項略過（14.5 分；跑在 rebase 之前的 `60f99d12` 上，之後接了 main 的 6 個提交——成效統計分四類、隱私權初稿、入學頁文案與各自的部署紀錄——只重跑 typecheck 與 web 測試）；Playwright 在 dev server 看過 1440×900 與 390×844。
- **CI**：main run 43152969349 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success（04:22:49Z）。
- **部署後正式站驗證**（只發 GET、未登入）：`/release.json` 的 `base_commit` 是 `892a83bb`；`/`、`/environment`、`/visit`、`/admin/` 200，`/api/website/v1/health` 200；`/environment` 載 `env-care-clean-9bd83911d844`（WebP）／`af2716a5a715`（AVIF），新替代文字在、舊替代文字 0；新檔 200（`image/webp`、`image/avif`），舊雜湊 `f25e6a36a52c` 404。
- **沒驗、待使用者**：實機（iOS／Android）沒看；照片來自崇德校公開粉專，放上官網要不要另外知會崇德校與照片裡孩子的家長，待園方確認。文案「每日定時教室消毒」沒改，照片是洗手、不是消毒。

## 2026-11-12 隱私權政策後台初稿補齊上線（main CI 部署，沒有 migration）

- **內容**：`741aaee9`（README「2026-11-12 隱私權政策初稿補三項」），分支 `fix/privacy-draft-20261112`。只動後台的隱私權政策初稿（`admin/src/composables/privacyPolicyDraft.ts`）、一支測試與文件：Turnstile 兩處說明拿掉、寄信服務商填 Resend、第 3 與第 10 段寫明參觀後的招生紀錄、第 7 段不寫保存天數與到期刪除；【待確認】從 9 處剩 3 處（登記名稱、主機地區、聯絡 Email）。官網前台與後端沒有改。使用者說「部署」。
- **推前（本機）**：admin 全套 174 檔——整套跑時機器負載破百，13 檔 51 項逾時失敗；負載降下後單獨重跑那 13 檔全過（504 項中 503 過、1 略過）；`privacyPolicy.test.ts`＋`expectedStart.test.ts` 39 過；admin `npm run typecheck` 過。推之前接了兩次別的 session 的新提交（成效統計分四類、它的部署紀錄），接完只重跑了那兩支測試與 typecheck。沒跑後端與 stack e2e（沒動到）。
- **CI**：main run 43150434230 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success。
- **部署後正式站驗證**（只發 GET、未登入）：`/release.json` 的 `base_commit` 是 `741aaee9`；`/`、`/visit`、`/admin/` 200，`/api/website/v1/health` 200；後台 `PrivacyPolicyView` chunk 有新的三句（Resend、沒有固定保存期限、參觀後的招生聯繫），沒有 Turnstile 說明與 730 天，【待確認】3 處。`/privacy` 仍是 404（政策還沒發布，符合預期）。
- **沒驗、待使用者**：沒登入後台開「隱私權政策」頁——如果正式站以前存過這份內容，後台載入的是存過的版本，這次的初稿不會出現，要手動貼。政策要園方補完 3 處【待確認】、填最後更新日期並發布，`/privacy` 才會有內容。正式站個資清理仍是關的（`WEBSITE_RETENTION_ALLOW_REAL_RUN` 未設）；後台沒有單筆刪除的按鈕。初稿其餘和程式不符的地方（分頁暫存項目與預約表單草稿、LINE 群組推播帶家長稱呼、得知管道六個選項、總管理者看得到全部校區等）還沒改。

## 2026-11-12 成效統計分成四類、整頁共用一組期間上線（main CI 部署，沒有 migration）

- **內容**：`5ab7a531`（README「2026-11-12 成效統計 UI/UX」），分支 `feature/analytics-ux-20261112`。後台 `/admin/analytics` 的 18 張表分成四類（瀏覽與速度／看了什麼／怎麼來、怎麼逛／走到預約，`?tab=`），期間整頁一組（`?days=`）、裝置只在後三類（`?device=`），兩欄各自往下疊，拿掉整排沒有資訊的字。只動 admin 與 stack 測試清單，後端、契約、資料都沒改。使用者說「部署」。
- **推前（本機）**：rebase 到 `4396f9fc`（README／DESIGN 頂部兩段都留）；`npm --prefix admin run typecheck` 過、`npm --prefix admin run build` 過；和這頁相關的 5 檔 55 項過。admin 全套在 rebase 前跑過一輪 175 檔 3,385 過、1 紅（舊測試比對舊的頁首說明，已改斷言），之後沒有整輪重跑，以 CI 為準。畫面用 `vite --port 5199`＋攔截 API 的假資料看過 1470／1280／390 × 四類：水平溢出 0、axe serious／critical 0。沒跑 stack e2e（本機負載 50–77）。
- **CI**：main run 43148554367 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success（03:35Z–03:40Z）；`/release.json` 的 `base_commit` 是 `5ab7a531`（03:36Z）。E2E 含這次加進 axe 與溢出清單的三個分類網址。
- **部署後正式站驗證**（只發 GET）：`/admin/` 的 `AnalyticsView-B9pt_iz6.js` 有「怎麼來、怎麼逛」「走到預約」「流失最多」與新的頁首說明；`/api/website/v1/health` 回 ok。
- **還沒做**：沒有登入正式後台看四類的實際畫面（待使用者看）；iOS／Android 實機沒驗。分類名稱與頁首說明是這一輪新取的，使用者還沒表示意見。

## 2026-11-12 孩子的一天背景影片換成明華校幼幼班六鏡上線（main CI 部署，沒有 migration）

- **內容**：`28fa4e09`（README「2026-11-12 孩子的一天背景影片換成明華校幼幼班六鏡」），分支 `feature/day-film-kathy-20261112`。首頁「孩子的一天」背景影片從義華遊藝表演換成明華校幼幼班六鏡（桌機 1440×810、手機另剪直式 720×1280）、封面兩張、左下角圖說改「明華校 · 幼幼班的一天」；橫拿手機改拿桌機那支。紗沒動。使用者說「幫我部署」。
- **推前（本機）**：rebase 到 `a0625b6c`（README 頂部兩段都留）；`npm --prefix web run typecheck` 過、`npm run test:website` 140 檔 1,886 過；後端讀內建內容的 5 檔 139 過（獨立測試庫，已刪）；後台 `vue-tsc` 過、引用這個畫面的 6 支 180 過。後台全套在本機沒跑出全綠（機器負載 115–150，107 項裡 104 項是逾時，失敗檔與這次改動無關），以 CI 為準。沒跑 stack e2e。
- **CI**：main run 43144864229 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `28fa4e09`（03:04Z）。
- **部署後正式站驗證**（`https://www.ivykidschool.com/`，只發 GET、擋掉遙測，腳本 `output/day-kathy-20261111/verify-prod.cjs`）：1440×900 播 `day-desktop-46f6644bd22c.mp4`（1440×810、20.60 秒）＋封面 `day-poster-df2e758b42c4-1440.webp`；390×844 播 `day-mobile-b6ec4bd9c4b6.mp4`（720×1280）＋直式封面 `day-poster-mobile-b656363be0e8-720.webp`；844×390（橫拿手機）拿桌機那支與桌機封面；三種視窗圖說都是「明華校 · 幼幼班的一天」、沒有主控台錯誤。兩支影片下載後的 sha256 前 12 碼與檔名相同；舊的 `day-desktop-ce1da5e82d75.mp4` 回 404（HTML 已不引用）；`/api/website/v1/health` 回 ok。
- **還沒做**：iOS／Android 實機、Firefox、Windows 沒驗；開場大標最亮像素對比 2.44–2.58（舊片 2.50–2.58，既有問題）沒處理；這支片來自明華校粉專，放上首頁是否另外知會明華校與片中家長待園方確認。

## 2026-11-12 後台 QA 第三輪：成效統計拍立得顯示卡片名稱上線（main CI 部署，沒有 migration）

- **內容**：`cd645c67`（README「2026-11-12 後台 QA 第三輪」），分支 `fix/admin-qa-20261112`。成效統計「點開了什麼」原本把後台新增的拍立得卡顯示成代號（`moment-<時間戳>`），改由後端從發布中的 `day_experience` 帶卡片名稱（`EngagementActionOut.label`），契約重產。使用者說「部署」。
- **推前（本機）**：後端 `test_engagement.py` 31 過（新測試先紅後綠，獨立測試庫已刪）；admin build 過、全套 174 檔 3,372 過；`npm run contract:check` 過。
- **CI**：main run 43141187430 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success。
- **部署後正式站驗證**：登入後台（使用者的 Chrome、總管理者）看成效統計，「點開了什麼」顯示「孩子的一天：翻開「美語時光」」，不再露出代號。
- 另外看到：系統狀態寄信那列已顯示「寄件地址 常春藤幼兒園 <noreply@send.ivykidschool.com>，經 Resend 寄出」，表示正式站 Resend 變數已設（上面「寄信：Resend」段標題的「尚未設定金鑰」已過時）；沒有按測試信。

## 2026-11-12 關於頁整頁重做「紅磚上的常春藤」上線（main CI 部署，沒有 migration）

- **內容**：`eafd0c5d`＋合併提交 `64175bc2`（README「2026-11-11 關於頁整頁重做」與「2026-11-12 關於頁：使用者看過後的修改」），分支 `feature/about-new-20261111`。`/about` 整頁換版；首頁、環境頁、預約結果共用的五校墨線版線稿因為補了 1080／1440 兩級而換了雜湊（畫面不變）；義華第一位家長的內建句子收成「老師把孩子放第一。」。使用者說「先幫我實作」，推 `main` 由使用者執行。
- **推前（本機）**：合併 `origin/main` `18855454`（README／DESIGN.md 頂部兩邊都留、`image-manifest.json` 以 main 為底重加、環境頁快照重產）；`npm --prefix web run typecheck` 過、`npm run test:website` 140 檔 1,885 過；後台相關 13 支 364 過、`vue-tsc` 過；後端讀內建內容的 6 檔 159 過（獨立測試庫，已刪）；`npm run e2e:build` 後 stack e2e 172 過、30 略過（獨立庫 `ivy_website_e2e_aboutnew_test`，已刪）。
- **CI**：main run 43139775276 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success（02:20–02:24Z）；`/release.json` 的 `base_commit` 是 `64175bc2`。
- **部署後正式站驗證**（只發 GET、擋掉遙測，腳本 `output/about-new-20261111/prod.cjs` 16 項全過）：`/about` SSR 是新結構（年份里程表、整章結尾、六張 `about-whole-*`）、第一位家長的話已收短、沒有「義華校家長」、沒有場景照與結尾連結、首屏預載 `imagesizes` 是 `(max-width: 900px) calc(100vw - 40px), 880px`；1440×900 與 390×844 捲完整頁無橫向溢出、圖片都載到、區塊都出現，首屏照片桌機 6:5、手機 3:2；首頁與環境頁的線稿（新雜湊）各 5 張都載得到，舊雜湊的檔名回 404（HTML 已不引用）；沒有主控台錯誤與 4xx／5xx。結尾「還可以看看這幾頁」線上只有兩項，是入學資訊分頁開關目前關著，不是這次造成的。
- **還沒做**：iOS／Android 實機沒驗；六張新照片（園方雲端的活動照）的肖像同意待園方確認；`/about` 的後台欄位說明改了字（「我們的期許的照片」、焦點預覽電腦 6:5），沒有登入正式後台實看。

## 2026-11-12 好奇探索、遊樂區、入學頁首屏換照上線（main CI 部署，沒有 migration）

- **內容**：`9323f075`（README「2026-11-12 ivykids.tw 輪播照換上前台」），分支 `feature/slider-photos-20261112`。孩子的一天「好奇探索」、環境頁「安全歡樂遊樂區」換成義華 NAS 原檔，入學頁首屏改用新代號 `admission-hero`。使用者說「上線」。
- **推前（本機）**：rebase 到 `4e121f67`（README 頂部衝突兩段都留）；`npm --prefix web run typecheck` 過、`npm run test:website` 141 檔 1,874 過；後端讀 fixture 的 6 檔 157 過（獨立測試庫，已刪）；`npm run e2e:build` 後 stack e2e 172 過、30 略過（獨立庫 `ivy_website_e2e_test_slider20261112`，已刪）。
- **CI**：main run 43132857601 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `9323f075`。
- **部署後正式站驗證**（只發 GET）：`/release.json`、`/api/website/v1/health`、首頁 200；首頁 `day-discover`、`/environment` 的 `env-space-playground` 都是新雜湊；`admission-hero` 衍生檔 200。`/admission` 回 404 是入學資訊分頁開關目前關著（`site_meta.admission_enabled`），不是這次造成的。
- **還沒做（要本人登入後台）**：「常春藤的一天」的「好奇探索」替代文字存在正式站 CMS，仍是紫高麗菜那句，要改成新照片的描述。

## 2026-11-12 寄信接上 Resend 上線（main CI 部署，沒有 migration）

- **內容**：`4f4be3e4`（PR #72 squash，README「2026-11-11 寄信接上 Resend」），分支 `feature/resend-20261111`。後端多一條經 Resend HTTPS API 寄信的路（`WEBSITE_RESEND_API_KEY`／`WEBSITE_RESEND_FROM`，和 SMTP 擇一），「有沒有設定寄信」統一看 `Settings.real_email_enabled`；後台系統狀態寄信那列改叫「寄信」、測試信多一種結果 `quota`。使用者要求 commit 並併入 main。
- **推前（本機）**：後端全套 5087 過，1 項（`test_google_oauth.py::test_google_login_is_not_blocked_by_the_password_lock`）在機器負載 100 以上時失敗、單獨重跑整檔 54 項過；admin 全套過（sparse worktree 缺 `web/shared` 的一檔與一項 120 秒逾時，補目錄後單獨重跑 76 項過）；admin typecheck、`npm run contract:check` 過。沒有真的打過 Resend（沒有金鑰）。
- **CI**：PR run 43128101724 全綠（web、admin、後端 3 組、E2E）；main run 43129606038 全綠，Deploy Railway production success；`/release.json` 的 `base_commit` 是 `4f4be3e4`。
- **部署後正式站驗證**（只發 GET）：`/release.json` 200、`/api/website/v1/health` 200、首頁與 `/admin/` 200、`/api/website/v1/admin/system-status` 未登入回 401；`/api/website/v1/public/booking-config/yihua` 的 `parent_email_enabled` 仍是 `false`（正式站沒設任何寄信變數，行為和部署前相同）。沒有登入正式站後台看系統狀態頁。
- **還沒做（要本人登入）**：Resend 帳號、網域驗證（Cloudflare DNS）、金鑰與 Railway api 兩個變數，步驟在上面「寄信：Resend」。設好之前所有 Email 照舊不寄。


## 2026-11-12 特色教學手機版只留一條橫滑上線（main CI 部署，沒有 migration）

- **內容**：`3c6e4952`（README「2026-11-11 特色教學手機版：只留美術館一條橫滑」），分支 `feature/cur-mobile-20261111`，從 `e3eb1c08` 開、快轉 main。使用者回報 `/curriculum` 手機上很多內容都要左右滑；760px 以下原本三條橫滑，改成只留美術館一條（作品等高），課程方向沿用平板兩欄、五件事一列一件。使用者看過對照圖後說「部署」。只動 web（`curriculum.css` 的 760 區塊、`CurriculumContent.vue`、`useWatercolor.ts`）。沒有 migration、沒有新變數、OpenAPI 契約沒變。
- **推前（本機）**：web typecheck 過；全套 141 檔 1,874 項過（加 `--testTimeout=30000`：當時機器負載 100 以上，預設 5 秒有 7 項重運算測試逾時，都不在這次改的檔案）。admin、後端、stack e2e 本機沒跑，以 CI 為準。
- **CI**：main run 43127720161 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `3c6e4952`（00:37:22Z）。
- **部署後正式站驗證**（只發 GET；Playwright 擋掉所有非 GET 與統計、遙測）：`/`、`/curriculum`、`/about`、`/visit`、`/admin/` 都 200。`/curriculum` 量 320／390／768／1440：整頁都沒有橫向溢出；320、390 課程方向兩欄、五件事直排，兩條都不能橫捲也沒有 tabindex，美術館可以橫捲、張數跟著變（3、6、8、回到 1），直排清單沒有被裁掉的字；768、1440 沒有張數、三條清單都不橫捲，版面高度和改前的量測一致。390 寬整頁 8,099px（改前 6,551px）。390 的整頁截圖看過。
- **沒驗**：iOS／Android 實機。
- **回退**：切回上一版映像即可，沒有資料變更。
## 2026-11-11 拍立得 WebGL context 遺失修正上線（main CI 部署，沒有 migration）

- **內容**：`4cfaaec8`（README「2026-11-11 拍立得：WebGL context 遺失時不再留下別張卡的殘影」），分支 `fix/paper-context-lost-20261111`，rebase 到 `e3090816` 後快轉 main（只有 README 頂部衝突）。使用者回報真手機上「常春藤的一天」的卡片出現上一個畫面的殘影；共用的 WebGL context 被系統收走後，拍立得改成退回 CSS 版、再用新的 context 重掛，同一頁第二次遺失就停用 WebGL。只動 web（`paperPrints.ts`、`DayMomentCard.vue`、`paper-budget.ts`）。沒有 migration、沒有新變數、OpenAPI 契約沒變。
- **推前（本機，rebase 後）**：web typecheck 過、全套 140 檔 1864 過。admin、後端、stack e2e 本機沒跑，以 CI 為準。
- **CI**：main run 43041527974 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `4cfaaec8`（14:52:32Z）。
- **部署後正式站驗證**（只發 GET；Playwright 擋掉所有非 GET）：`/`、`/about`、`/visit`、`/admin/`、公開內容 API 都 200。390×844 手機模擬，用 `WEBGL_lose_context` 讓共用 context 連續遺失兩次，Chromium 與 WebKit 結果相同：第一次遺失 0.35 秒內畫面上的卡都卸回 CSS 版、4 秒內用新的 context 重掛；翻面正常；第二次遺失後維持 CSS 版，點卡片照樣翻面，沒有再建第三個 context，沒有 JS 錯誤。Chromium 截圖逐張看過，每張卡都是自己的照片與文字。
- **沒驗**：iOS／Android 實機（原始回報來自真手機，真機上 context 被收走的觸發點是推論）；WebKit 的 CSS 版畫面只看了 DOM 狀態（Playwright 的 WebKit 截圖不會隱藏 `backface-visibility:hidden` 的背面，截圖不可信）。**請使用者用原本那支手機開首頁、切到別的 App 再回來幾次確認。**
- **回退**：切回上一版映像即可，沒有資料變更。
## 2026-11-11 內容興趣第二輪上線（main CI 部署，migration `e7a1c93b5d20` 加三個欄位）

- **內容**：`e3090816`（PR #70 squash，README「2026-11-11 內容興趣第二輪」），分支 `claude/busy-johnson-er03ju`。預約表單卡在哪一步、入學試算班別、每日造訪與上一期比較、首頁消息分篇、進站頁／離開頁／瀏覽順序、只看手機或電腦、瀏覽時段、各校興趣對照實際預約、活動代碼；並修掉 PR #69 審查指出的兩件事（各校消息代號沒分篇、晚到的舊回報蓋掉新資料）。使用者要求併入 main。
- **Migration**：`e7a1c93b5d20` 在 `engagement_visits` 加 `seq`、`campaign`、`rev` 三個可為 NULL 的欄位，不回填；本機在全新資料庫升、降、再升都過。
- **推前（本機）**：後端 `test_engagement.py` 30 過（真 PostgreSQL；全套本機沒跑完，以 CI 為準）、web 139 檔 1855 過、admin typecheck 過（全套 174 檔中 173 檔過，`engagement.test.ts` 在改到一半時跑到而失敗，改完單獨重跑 12 項過）、契約檢查過；本機 dev server＋真 API 用無頭 Chromium 走過帶活動代碼的整段預約流程，資料正確入庫。
- **CI**：合併前 PR head `1340e6c` 的 web、admin、後端 3 組全綠，E2E 還在跑（不擋部署）。main run 43038908050 全綠（含 E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `e3090816`。
- **部署後正式站驗證**（只發 GET）：`/release.json` 200、首頁 200、`/api/website/v1/admin/analytics/engagement?device=mobile` 未登入回 401。沒有登入正式站後台看面板，也沒有確認正式資料庫的新欄位已經有值。
- **PR #70 的自動審查在合併後才回來**，指出一件事：入學試算同一頁查兩個同班別的孩子只算一次，和面板說明不符。下一個 PR 修（試算改成查一次算一次）。
- **回退**：切回上一版映像即可；多出來的三個欄位都可為 NULL，上一版（#69）照常寫入。再往前（#69 之前）的版本不讀不寫這張表。

## 2026-11-11 後台「內容興趣」統計上線（main CI 部署，migration `d2f6b8a13c47` 新增一張表）

- **內容**：`08833a3b`（PR #69 squash，README「2026-11-11 後台「內容興趣」統計」），分支 `claude/busy-johnson-er03ju`。官網回報各頁停留、捲動、區塊停留、互動、消息讀完與來源類別；API 新增 `POST /public/engagement`、`GET /admin/analytics/engagement`；後台「數據」頁多一段「內容興趣」。使用者要求併入 main。
- **Migration**：`d2f6b8a13c47` 只新增 `engagement_visits`，不動既有資料，API 啟動時自動套用。
- **推前（本機）**：後端全套 5042 過（真 PostgreSQL）、web 139 檔 1852 過、admin 174 檔 3367 過、兩邊 typecheck 與契約檢查過；本機 dev server＋真 API 用無頭 Chromium 在 390×844 與 1440×900 走過一遍，資料正確入庫。合併當下 PR 的 E2E 還在跑（不擋部署）。
- **CI**：main run 43034669679 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `08833a3b`。
- **部署後正式站驗證**（只發 GET）：`/release.json` 200；`/api/website/v1/admin/analytics/engagement` 未登入回 401（路由已掛上）；首頁 HTML 有 `data-track-section`（hero、about、day、campuses；最新消息在正式站是關閉的，所以沒有 news）。沒有登入正式站後台看面板，也沒有確認正式資料庫已經收到第一筆紀錄。
- **上線後要知道**：面板從部署這一刻開始累積，之前沒有資料。最新消息在正式站關閉期間，「單篇消息」不會有資料。隱私權政策草稿已補上對應說明，政策本身還沒發布。
- **PR #69 的自動審查在合併後才回來**，指出兩件事：各校消息的代號帶冒號（`yihua:open-day`）沒被分篇統計、晚到的舊回報會蓋掉新的區塊與互動。兩項都在下一輪（PR #70）修，這一版先帶著上線；最新消息目前關閉，第一項暫時沒有影響。
- **回退**：切回上一版映像即可；`engagement_visits` 留著不影響舊版（舊版不讀不寫）。

## 2026-11-11 後台入學資訊分頁開關上線（main CI 部署，沒有 migration）

- **內容**：`964b03bb`（README「2026-11-11 後台可以先隱藏入學資訊分頁」），分支 `feature/hide-admission-20261111`，rebase 到 `849289d8` 後快轉 main。後台「網站標題與電話」新增「入學資訊分頁」開關（`site_meta.admission_enabled`，預設開、發布後生效）；關閉時 `/admission` 回 404，主選單、頁尾、關於頁與環境頁結尾拿掉入學資訊連結，sitemap 與 llms.txt（含常見問題段）不列，舊站五條入學網址改 302 到首頁。沒有 migration、沒有新變數、OpenAPI 契約沒變。
- **和最新消息開關的合併**：同一天兩個開關改同一批檔案。`content-overlay.ts` 結尾三個開關（30 週年、入學資訊、最新消息）的選單與頁尾過濾收成同一份清單，選單過濾後是空的就退回內建選單、同樣套整份清單。
- **推前（本機，rebase 後）**：web typecheck 過、全套 136 檔 1830 過；admin typecheck 過、全套 173 檔 3355 過；後端 `test_content_rules.py`＋`test_site_meta_seo.py` 78 過；契約檢查一致；stack e2e `admission-toggle`、`anniversary-toggle`、`news-toggle` 三支過。後端全套本機沒跑，以 CI 為準。
- **CI**：main run 43000989030 全綠（web、admin、後端 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `964b03bb`。
- **部署後正式站驗證**（只發 GET）：後台 `SiteMetaView` 的 bundle 已有「在官網顯示入學資訊分頁」；公開內容 API 的 `site_meta` 還沒有 `admission_enabled`（已發布版本早於這個欄位＝顯示）；`/admission` 200、首頁有入學資訊連結、sitemap 有 `/admission`、舊站 `/分班表` 照舊 301 到 `/admission#classes`。最新消息維持關閉（`news_enabled=false`、`/news` 302 回首頁），沒有被這次部署動到。
- **還沒做**：正式站的開關沒有關——**部署後入學資訊分頁照常顯示**，要隱藏由使用者在後台關掉並發布。沒有登入正式站後台看畫面（開關與說明字在本機 stack 截圖看過）。
- **回退**：切回上一版映像即可；`site_meta` 已存的 `admission_enabled` 欄位舊版會忽略（舊版官網會照常顯示入學資訊）。
## 2026-11-11 後台最新消息開關上線，並已在正式站關閉最新消息（main CI 部署，沒有 migration）

- **內容**：`cb5569ca`（README「2026-11-11 後台最新消息開關」），分支 `feature/hide-home-news-20261111`，rebase 到 `9f008bab` 後快轉 main（只有 README 頂部衝突）。後台「網站標題與電話」新增「最新消息」開關（`site_meta.news_enabled`，預設開、發布後生效）；關閉時首頁不放最新消息那一章、`/news` 與 `/news/<id>` 302 回首頁、主選單與頁尾拿掉最新消息連結、sitemap 與 llms.txt 不列。沒有 migration、沒有新變數、OpenAPI 契約沒變。
- **推前**：先推 feature 分支跑一輪 CI（run 42996445652，`b48b8752`）全綠：web 135 檔 1814 過、admin 173 檔 3351 過、後端 3 組、E2E stack 171 過（含 `tests/stack/news-toggle.spec.ts`）＋公開站 34 過。本機 web typecheck 與全套過（rebase 後 1815 過）；本機 admin 全套因機器負載 50–85 有逾時，以 CI 為準。
- **CI**：main run 42998776156 全綠，Deploy Railway production success（10:02:43Z）；`/release.json` 的 `base_commit` 是 `cb5569ca`。
- **部署後、關開關前**（只發 GET）：`/`、`/news`、`/about`、`/visit`、`/admin/`、公開內容 API 都 200，首頁仍有最新消息那一章（開關預設開，畫面不變）。
- **關閉最新消息**（使用者指示，10:05Z 前後）：用總管理者帳號在正式站後台「網站標題與電話」把「在官網顯示最新消息」關掉，「儲存並發布」（確認框顯示只更新 1 個欄位：最新消息）。
- **關閉後正式站驗證**（只發 GET；Playwright 擋掉所有非 GET）：公開內容 API `site_meta.news_enabled=false`；`/news`、`/news/no-such`、`/news?campus=yihua` 都 302 到 `/`；首頁 HTML 沒有 `id="latest-news"`、`.home-news`、`.news-transition`，`#campuses` 還在；`/`、`/about`、`/admission`、`/environment`、`/curriculum`、`/visit` 都 200 且沒有連到最新消息的連結；sitemap 11 個網址、沒有 `/news`；llms.txt 沒有最新消息。1440×900 與 390×844 捲到底：五校區塊後面直接接頁尾，頁尾沒有「最新消息」，沒有 JS 錯誤（唯一的 console 錯誤是被擋掉的非 GET 請求）。
- 正式站後台「最新消息與活動」編輯頁最上面有出現「官網目前沒有顯示最新消息」的提醒，沒有未儲存的修改。
- **沒驗**：iOS／Android 實機、WebKit；「各校消息與活動」編輯頁的提醒在正式站的畫面（單元測試與同一個元件驗過）；搜尋引擎已收錄的 `/news` 網址之後的變化。
- **要再打開**：後台同一個開關打開並發布即可，消息內容都還在。
- **回退**：切回上一版映像即可；`site_meta` 已存的 `news_enabled` 欄位舊版會忽略（舊版官網會照常顯示最新消息）。
## 2026-11-11 正式網域上線後收尾：頁面原始碼不帶原型備註、維運預設網址改正式網域（main CI 部署，沒有 migration）

- **內容**：`9f008bab`（README「2026-11-11 正式網域上線後收尾」），分支 `fix/launch-cleanup-20261111`，使用者自己推、快轉 main（`b604ecc5..9f008bab`）。web：`public-copy.ts` 公開輸出前多拿掉整份的 `_source`、消息區 `note`、拍立得 `caption`；維運：`uptime_check.py` 預設網址與 `uptime.yml` 備援值、`scripts/` 兩支工具、`.env.example` 改正式網域，`railway_ci.py` 的 smoke 留在 Railway 網址並加註解。沒有 migration、沒有新變數。
- **推前本機**：`web/tests/public-copy.spec.ts` 新增一條先紅後綠；web typecheck 過；`npm run test:website` 134 檔 1808 條，機器負載 66 時 4 條失敗（3 條逾時、1 條時序斷言，`smoothness-20261105-anniversary`／`smoothness-20261105-prints`／`taipei-date`，與改動無關），三個檔單獨重跑 30 條全過；後端 `tests/test_uptime_check.py` 20 過。admin、後端全套、stack e2e 交給 CI。
- **CI**：run 42997042656 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success；`/release.json` 的 `base_commit` 是 `9f008bab`（09:46:35Z）。
- **正式站驗證**（只發 GET）：`/`、`/about`、`/curriculum`、`/admission`、`/environment`、`/news`、`/visit`、`/visit/yihua`、`/visit/chongde` 都 200，原始碼裡「示範內容」「原型」「示意」「待補」「app.js」都是 0 次（部署前公開資料裡各有 1／1／4／1／3 次，每一頁都帶著）；`/api/published-site` 沒有 `_source`、`news.note`，八張拍立得都沒有 `caption`。
- **沒驗**：畫面沒有重新截圖比對（三個欄位元件都沒讀）；巡檢的預設網址只在 repo 變數 `UPTIME_BASE_URL` 沒設時才用到，目前變數有設。

## 2026-11-11 正式網域切換：www.ivykidschool.com 上線、開放收錄（只改後台設定，沒有程式部署）

- **DNS**：使用者在 Wix 把 nameserver 改成 Cloudflare（05:55Z 註冊局生效）；Cloudflare zone（使用者帳號、Free）照 Wix 匯入後改成：`www` CNAME Railway（DNS only）、Railway 驗證 TXT、apex A `192.0.2.1` Proxied＋Redirect Rule 301 到 www、MX 與 google-site-verification 照搬。註冊商仍在 Wix。
- **Railway**：web 加自訂網域 `www.ivykidschool.com`（port 3000），憑證 VALID；變數 api `WEBSITE_ADMIN_ORIGIN`／`WEBSITE_ADMIN_EXTRA_ORIGINS`／Google、LINE `REDIRECT_URI`，web `NUXT_PUBLIC_SITE_ORIGIN`、`NUXT_PUBLIC_INDEXING_ENABLED=true`，觸發兩次重新部署都 SUCCESS。
- **其他**：Google OAuth 與 LINE Login 回呼新舊並列；Search Console 網域資源驗證、提交 sitemap、首頁要求建立索引；GitHub 變數 `UPTIME_BASE_URL` 改 www；`website.yml` 部署環境連結改 www（本提交）。
- **驗證**（只發 GET，另有一個無效權杖的重設密碼 verify 用來測 Origin）：www 各頁 200、`/release.json` 有版本、舊網址 `/分班表` 301 到 `/admission#classes`；apex `https`／`http` 都 301 到 www 同路徑並保留查詢字串；canonical、og:url、JSON-LD 都是 www；robots 開放並指向 www sitemap（16 個網址），Railway 網址 robots 仍全擋；Origin：www 與 Railway 網址通過（410 無效權杖）、其他網域 403；Google／LINE 登入起點帶 www 回呼；公開 DNS 的 MX 正確。
- **沒驗**：本人實際登入後台寫入、Google／LINE 實際登入往返、Workspace 收信（請園方寄一封測試）；各地 DNS 快取（本機曾短暫解析到舊 Wix）。
- 切換後待辦見 `docs/website-admin/migration-checklist.md`「切換結果」。

## 2026-11-11 前台 QA 修正：錯誤頁標題結尾、手機選校卡義華的撥號膠囊（main CI 部署，沒有 migration）

- **內容**：`e10bc80e`（README「2026-11-11 前台 QA」），分支 `fix/qa-fixes-20261111`，直接快轉 main（推之前 main 沒有新提交）。只動 web：`error.vue` 的 `<title>` 改用 `TITLE_BRAND`；`visit-booking.css` 在 338–760px 與橫拿手機把義華的撥號膠囊用 `order:-1` 換到「可線上預約」前面。沒有 migration、沒有新變數。
- **推前本機**：`web/tests/qa-fixes-20261111.spec.ts` 5 條先紅後綠；web typecheck 過；`npm run test:website` 134 檔 1807 過；dev server（fixture，預約設定轉正式站唯讀 API）Playwright 量 9 種視窗並實際點卡片。admin、後端、stack e2e 交給 CI。
- **CI**：run 42968430554 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（06:01:56Z）；`/release.json` 的 `base_commit` 是 `e10bc80e`。
- **正式站驗證**（只發 GET）：`/`、`/visit`、`/visit/yihua`、`/news`、`/admin/`、公開內容 API 都 200；`/qa-no-such-page` 回 404，SSR 與 hydrate 後標題都是「找不到這一頁｜常春藤幼兒園」；`/visit` 義華卡在 338／360／390／430／844×390 撥號膠囊 x=18、金色膠囊 x=150，撥號範圍在左下角、不蓋金色膠囊；320／336 兩顆疊兩行、768／1440 直卡上下疊，位置和部署前相同；九種寬度都沒有水平溢出。
- **沒驗**：iOS 實機；336px 以下撥號範圍往上蓋到金色膠囊 4px（部署前就有，這次沒動）。
## 2026-11-11 後台 QA 修正：粉專頁校區下拉、手機編輯頁操作列（main CI 部署，沒有 migration）

- **內容**：`39328c8d`（README「2026-11-11 後台 QA」），分支 `fix/admin-qa-20261111`，rebase 到 main `76839d66`（只有 README 頂部段落衝突，兩段都留）。只動 admin：`FacebookPostsView.vue` 校區下拉固定 160px（720px 以下 100%）、同步說明逗號後的空白；`ContentEditor.vue` 手機直排操作列改不換行。沒有 migration、沒有新變數。
- **推前本機**：admin 全套 173 檔 3350 過 1 略過（rebase 前）；rebase 後 `siteMetaSeo`＋兩個改到的測試檔 74 過、admin typecheck 過、`npm --prefix admin run build` 過（rebase 前）。stack e2e 交給 CI。
- **CI**：run 42953422863 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（03:51:29Z）；`/release.json` 的 `base_commit` 是 `39328c8d`。排在 run 42952863472（76839d66）後面。
- **正式站驗證**（只發 GET）：`/admin/`、`/`、`/news`、`/visit`、health 都 200；線上 `FacebookPostsView-*.css` 有 `.fb-campus.el-select{width:160px}` 與 720px 以下 `width:100%`，`readonlyValues-*.css` 的手機操作列是 `flex-flow:column`，`FacebookPostsView-*.js` 的同步說明已是一行字串。
- **沒驗**：沒有登入正式後台看修好後的實際畫面（部署前用注入同樣 CSS 的方式在正式站量過：下拉 44px → 160px、操作列回到 386px 寬的畫面內）。
## 2026-11-11 搜尋與 AI 助理資料補強：五校結構化資料、常見問題、預約頁開放收錄（main CI 部署，沒有 migration）

- **內容**：`76839d66`（README「2026-11-11 搜尋與 AI 助理（SEO／GEO）補強」），分支 `feature/seo-geo-20261111`，直接快轉 main（推之前 main 沒有新提交）。只動 web 與後台一個提示字常數，沒有 migration、沒有新變數。首頁結構化資料加回五校、每頁帶機構與網站節點、入學頁 `FAQPage`、llms.txt 補事實、預約頁照全站收錄開關並進 sitemap、robots.txt 只擋 `/visit/manage`、標題結尾改「常春藤幼兒園」（使用者裁定不加「高雄」）、`og:site_name`。
- **推前本機**：web typecheck、`npm run test:website` 133 檔 1802 過；admin 相關 6 檔 189 過（放寬逾時、單一 worker）；dev server（fixture，`https://ivy.localhost`）開放收錄與未開放兩種模式 `check-public-seo.mjs` PASS。admin 全套、stack e2e、後端交給 CI。
- **CI**：run 42952863472 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（03:40:02Z）；`/release.json` 的 `base_commit` 是 `76839d66`。
- **正式站驗證**（只發 GET）：`SEO_EXPECT_INDEXABLE=false node scripts/check-public-seo.mjs https://web-production-04caa.up.railway.app` PASS（七頁）；`/`、`/about`、`/curriculum`、`/admission`、`/environment`、`/anniversary`、`/news`、`/visit`、`/visit/yihua`、`/visit/renwu`、`/admin/`、health 都 200；內頁與預約頁標題結尾是「常春藤幼兒園」、首頁標題不變；首頁有五個 `Preschool`、入學頁 `FAQPage` 11 題、各校預約頁各帶自己的 `Preschool`；`og:site_name` 每頁都有。
- **現在還看不到的**：正式站 `NUXT_PUBLIC_INDEXING_ENABLED=false`，全站仍 noindex、robots.txt 仍 `Disallow: /`、sitemap 是空的、`/llms.txt` 404。開放收錄後才會生效，屆時用同一支腳本不帶 `SEO_EXPECT_INDEXABLE=false` 再驗一次（會查 robots、sitemap 的預約頁與 llms.txt）。
- **沒驗**：後台登入後看「各頁搜尋與分享」的提示字（只改一個常數，單元測試逐字比對過）。
## 2026-11-11 網域移轉前置：舊 Wix 網址 301、主網域轉址開關、過渡期雙網域寫入（main CI 部署，沒有 migration）

- **內容**：`690ce04e`（README「2026-11-11 網域移轉前置」），分支 `feature/domain-migration-20261111`，rebase 到 main `801f80b1`（只有 README 頂部段落衝突，兩段都留）。web：舊站 30 個網址的對照表與 301 middleware、`NUXT_REDIRECT_HOSTS` 開關、robots.txt 只在正式網址主機放行；api：`WEBSITE_ADMIN_EXTRA_ORIGINS`。沒有 migration；**兩個新變數都沒設**，Railway 網址行為不變。切換步驟在 `docs/website-admin/migration-checklist.md`。
- **推前本機**：web typecheck、`npm run test:website` 133 檔 1789 過；後端全套（rebase 前）5010 過 1 略過、rebase 後相關 8 檔 279 過；正式建置帶 Host 驗轉址開關兩種狀態；Playwright 1440／390 八頁。stack e2e 交給 CI。
- **CI**：run 42941306008 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（01:57:23Z）；`/release.json` 的 `base_commit` 是 `690ce04e`。等前一個 run 42939707049（801f80b1）部署完才推。
- **正式站驗證**（只發 GET）：`/`、`/about`、`/admission`、`/environment`、`/curriculum`、`/news`、`/visit`、`/anniversary`、`/admin/`、health 都 200（Railway 主機沒被轉址）；`/分班表` 301 `/admission#classes`；`/仁武校介紹?lang=zh` 301 `/?campus=renwu&lang=zh#campuses`；待確認的 `/作品照片分享` 404；robots.txt 仍 `Disallow: /`。
- **沒驗**：正式網域相關（還沒接）；後台登入寫入（行為不變，沒用本人帳號測）。
## 2026-11-11 特色教學顏料團不再被切成直線（main CI 部署，沒有 migration）

- `b6c112d1` 顏料團修正（扁長框超框改拉伸、基底反折重抽，21 塊只換 5 塊）；同批另有兩個擋部署的修正（`801f80b1` 前兩個 commit）：node-forge 1.4.3（三則 moderate 公告，只改 web lockfile 一段）、後端 VAPID 壞公鑰測試約 1/4 偶發失敗。
- 第一次 run 42937966508 被上述兩項擋下（未部署）；第二次 run 42939707049 全綠、Deploy Railway production 成功（main `801f80b1`）。
- 部署後在正式站以 Playwright 量 1512／1100／390 每個顏料團背景圖四邊：全部乾淨；「4 歲」截圖確認已是新形狀。

## 2026-11-10 課程活動、情緒安撫、定時消毒換新照片（main CI 部署，沒有 migration）

- **內容**：`45198055`（README「2026-11-10 特色教學『課程活動』換種苗校外教學照」與「環境頁『情緒安撫』『定時消毒』換義華 NAS 照片」），分支 `feature/cur-activities-582-20261110`，rebase 到 `23552c49`（README 頂部衝突兩段都留）後單一提交推 main。只改 web：三張母檔與響應式檔、`CurriculumContent.vue`／`EnvironmentContent.vue`／`about-content.ts` 替代文字與焦點、環境頁兩份渲染快照；沒有 migration、沒有新環境變數。推前本機：web typecheck、`npm run test:website` 132 檔 1765 過；stack e2e（獨立測試庫 `ivy_website_e2e_photo582_test`，跑完已刪）170 過、30 略過、0 失敗。
- **CI**：run 42833633378 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（14:35:57Z）；`/release.json` 的 `base_commit` 是 `45198055`。
- **正式站驗證**（只發 GET）：`/curriculum` 載 `cur-activities-6cd25c60efaf`／`b0033b5efbd0`；`/environment` 載 `env-care-clean-f25e6a36a52c`／`797bb43335ab` 與 `env-care-comfort-6af7f61ad3e8`／`ad4a5b2e3dd0`；`/about` 也是新的 comfort 雜湊；三段新替代文字都在；六組舊雜湊 0；新 AVIF 200。
- **待園方**：情緒安撫照片裡的大人是老師還是家長、肖像同意；「定時消毒」文案沒改（照片是洗手）。
- **沒驗**：實機、/about「情緒」格的畫面截圖（圖在互動層裡）。

## 2026-11-10 前台渲染流暢度：捲動先讀後寫、拍立得少畫幾幀、五校水彩分段（main CI 部署，沒有 migration）

- **內容**：`0b0aa009`（README「2026-11-10 前台渲染流暢度」、DESIGN.md「前台流暢度第三批」），分支 `feature/render-jank-20261110`，rebase 到 `8122ee10` 後單一提交直接推 main。只改 web 前端（新增 `utils/scrollFrame.ts`；`paperPrints`、`cornerCurl`、`campusSketch`、`watercolor` 與八個捲動處理器），沒有 migration、沒有新環境變數。推前本機：web typecheck、`npm run test:website` 132 檔 1765 過；同 commit 兩份 production build（fixture）交錯量測與 13 個捲動位置截圖逐像素相同。admin、後端沒改，沒在本機跑；stack e2e 交給 CI。
- **CI**：run 42820257332 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（13:05→13:09Z）；`/release.json` 的 `base_commit` 是 `0b0aa009`。
- **正式站驗證**（只發 GET、擋掉遙測）：health 200；`/`、`/about`、`/environment`、`/curriculum`、`/admission`、`/visit`、`/news`、`/anniversary` 在 1440 與 390 都 200、沒有頁面錯誤與主控台錯誤、沒有橫向溢出、沒有 4xx/5xx 請求。首頁拍立得走 WebGL（桌機 8 張、手機 3 張），翻面正常。首頁捲動（負載 5–8）：桌機掉幀 1.9／3.4%、長任務 0；手機 4 倍降速掉幀 1.8／2.1%（部署前同法量 4.9–15.1%／6.9–11.6%，當時負載 10–19，只供參考）。
- **沒驗**：iOS／Android 實機、Safari（沒有 LoAF，WebGL 行為不同）。

## 2026-11-10 粉專影片貼文連影片一起轉成消息（main CI 部署，migration `c4e9a2b7d815`）

- **內容**：`88a58ee5`（README「2026-11-10 粉專影片貼文連影片一起轉成消息」），分支 `feature/fb-video-20261110`，併入 main `dbb2953a` 後壓成單一提交。migration `c4e9a2b7d815`（parent `a7d3f8c21e60`）只在 `facebook_page_posts` 加 `video_url`、`video_media_id` 兩個可空欄位，不改既有資料，照備份閘門不需先備份。沒有新環境變數，現有權杖與權限就拿得到影片檔、不用重新授權。推前本機：後端全套 5000 過 1 略過、admin vitest 173 檔（30 條高負載逾時，放寬逾時重跑全過）、`npm run test:website` 131 檔 1760 過、web／admin typecheck、`contract:check`；拋棄式測試庫＋義華粉專真實資料實測兩輪（同步→影片貼文轉草稿→背景轉檔→發布→官網四種寬度播放）。stack e2e 沒在本機跑。
- **CI**：run 42775969754 全綠（Frontend web／admin、Backend 3 組、E2E），Deploy Railway production success（07:41→07:45Z）；`/release.json` 的 `base_commit` 是 `88a58ee5`。
- **正式站驗證**（只發 GET、擋掉遙測；另讀 api log）：api log 有 `Running upgrade a7d3f8c21e60 -> c4e9a2b7d815` 與 `Database schema ready: c4e9a2b7d815`；部署後第一輪同步（07:44Z）兩個 Graph 請求都是 200，`published_posts` 的 `fields` 已帶 `attachments{media_type,media{source}}`，最近 400 行 log 沒有 token。health 200，`/`、`/news`、`/admin/` 200。已發布的萬聖節消息頁（`/news/yihua:fb-…`）1440／390：封面 1 張、內文 5 段、沒有橫向溢出、沒有頁面錯誤，樣式表已有 `.np-cover-video` 與 `--hn-video-ratio`。後台 `FacebookPostsView` 的 chunk 有「影片也放進內文了」「影片沒有帶進來」，消息編輯器的 chunk 有「影片下方文字」。
- **沒驗**：登入正式後台看收件匣的「影片」標示、實際把一則影片貼文轉成草稿並發布（要本人帳號）；正式庫 `video_url` 的筆數（`railway ssh` 會被自動模式擋，只看得到同步請求 200）；iOS／Android 實機；橫式影片與超過上限的影片沒有真實資料。
- **注意**：萬聖節那則是影片上線前就轉成消息的，不會自動補上影片（已轉成消息的貼文不能再轉一次）。Reel 配的音樂多半是 Meta 音樂庫授權，只涵蓋在 Meta 平台上播，發布前請園方確認。

## 2026-11-10 關於頁首屏照片裁掉左邊的木柱，照片框 3:2 改 4:3（main CI 部署，沒有 migration）

- **內容**：`cc06c5a1`（README「2026-11-10 關於頁首屏照片裁掉左邊的木柱，照片框 3:2 改 4:3」），worktree `about-ta-20261110` 快轉到 main `1a1fdac0` 後直接疊上去，沒有衝突。`about-hero` 母檔裁成 1600×1200（WebP `ecfe7c085bad`、AVIF `46d315c72e09`，舊雜湊十個衍生檔刪掉）、`.abh-hero-art .abh-card{--ar:4/3}`、`ABOUT_HERO_SIZES` 改 `calc(100vw - 40px), 700px`；後台關於頁首屏照片的說明與焦點預覽比例改 4:3。
- **推之前**：web typecheck、單元 130 檔 1750 項全過；admin `aboutPage.test.ts` 20 項與 `vue-tsc` 過；本機 dev（fixture）六個寬度看過、axe（WCAG A／AA，桌機＋手機）頁面本身 0 項。stack e2e 沒在本機跑（交給 CI）。等前一個 run 42772478288（首頁照片調亮）跑完才推，沒有取消別人的部署。
- **CI**：run 42774736803 全綠（含 E2E）、Deploy Railway production success（07:21→07:34Z）；`/release.json` 的 `base_commit` 是 `cc06c5a1`。
- **正式站驗證**（只發 GET、擋掉遙測）：`/about` SSR 新雜湊 AVIF 8 處、WebP 4 處，舊雜湊 0；預載 `imagesizes` 是 `(max-width: 900px) calc(100vw - 40px), 700px`；舊的 `about-hero-5c5da0dc22b9-2000.avif` 回 404。Playwright 1440×900（DPR 2）載 1600w AVIF、照片 694×521；390×844（DPR 3）載 1200w AVIF、350×263；比例 1.333、沒有 4xx、沒有頁面錯誤、沒有橫向溢出。
- **沒驗**：iOS／Android 實機；後台關於頁的焦點預覽沒登入正式後台看。

## 2026-11-10 首頁「把每個孩子 放在心上」照片調亮（main CI 部署，沒有 migration）

- **內容**：`aa8313e7`（README「首頁『把每個孩子 放在心上』照片調亮」），分支 `feature/home-about-brighten-20261110`，從 main `82ed7767` 快轉。只換 `web/public/assets/home-about.webp`（由原檔重出：暗處補光＋中間調提亮，使用者從輕／中／強選「中」）與它的衍生檔、`image-manifest.json`；版面、文字、替代文字沒動。推前本機：web typecheck、vitest 130 檔 1750 項全過；dev server 上 1440／390 截圖看過。沒跑本機 stack e2e（只換圖檔位元組，CI 的 E2E 有跑）。
- **CI**：run 42772478288 全綠（含 E2E）、Deploy Railway production success（07:13→07:18Z）；`/release.json` 的 `base_commit` 是 `aa8313e7`。
- **正式站驗證**（只發 GET、擋掉遙測）：首頁 SSR 引用新雜湊（WebP `9b9f2503d00b` 3 處、AVIF `419c7c4f2a99` 4 處）、舊雜湊 0 處；新的七個衍生檔與母檔都回 200、位元組數與本機相同，舊雜湊 `d94cfbb255e3`／`59cd2ec51bf7` 回 404；Playwright 1440／390：關於段載到新 AVIF、無橫向溢出、無頁面錯誤，截圖看過。
- **沒驗**：iOS／Android 實機。

## 2026-11-10 最新消息頁 UI/UX：最新一則放大＋照片格、粉專消息的重複段落與封面裁切（main CI 部署，沒有 migration）

- **內容**：`82ed7767`（README「最新消息頁 UI/UX」），分支 `feature/news-page-ux-20261110`，從 main `391801ee` 開、推之前重接到 `aa3a4da9`（README／DESIGN.md 頂部的衝突是兩邊段落都留）。只動 web/：`NewsIndexContent.vue`、`NewsArticleContent.vue`、`NewsBody.vue`、`news-page.css`、`news-content.ts`，首頁 `NewsDialog.vue`／`HomeStoryViewer.vue` 的消息摘要套 `tidyNewsText`。推前本機：web vitest 130 檔 1750 項全過、typecheck 過（最後一次重接前）；dev server 接假 API（正式站內容＋多則消息兩種情境）在 320–1440 十二個寬度看過，沒跑 stack e2e。
- **CI**：run 42771296698 全綠（含 E2E）、Deploy Railway production success（07:01→07:05Z）；`/release.json` 的 `base_commit` 是 `82ed7767`。同一次部署帶上 `aa3a4da9`（拿掉首頁作息提醒、特色教學頁兩個延伸連結）：它自己的 run 42771166220 排隊時被這次取代、顯示 cancelled，內容已包含在這次。
- **正式站驗證**（只發 GET、擋掉遙測，Playwright 1440／390）：`/news` 最新一則放大（直式照片框，1440 是 420×525、390 是 350×350），標題分成「萬聖節變裝派對｜」「小小變裝家出動啦！」兩段，沒有校區篩選（只有義華有消息），結尾五校粉專；單篇頁 meta 只有「義華校」、沒有重複的導言、內文沒有全形標點後的空白，封面 1440 在右欄 360×640 整張、390 是 350×438；`/news?campus=minghua` 篩選是全部／義華校／明華校，粉專下面有「其他校區最近」一則；首頁消息摘要同樣沒有多餘空白。四頁都沒有橫向溢出與主控台錯誤。
- **沒驗**：iOS／Android 實機；多則消息與近期活動的版面只在本機假資料看過（正式站目前只有一則消息、沒有活動）。

## 2026-11-10 拿掉首頁作息提醒、特色教學頁兩個延伸連結（main CI 部署，沒有 migration）

- **內容**：`aa3a4da9`（README「2026-11-10 拿掉首頁作息提醒、特色教學頁兩個延伸連結」），分支 `feature/home-copy-trim-20261110`，推前 rebase 到 main `ac0fa71b`（只有 README 兩段並存的衝突）。只動 web/：`public-copy.ts` 把作息提醒原文與短句輸出成空字串、`DayExperience.vue` 的 `.day-note` 有內容才畫、`styles.css` 用 `.day-prints:last-child` 補回收尾留白；`CurriculumContent.vue` 拿掉「用生日查孩子讀哪一班」「課綱六大領域與核心素養」與 `curriculum.css` 的 `.cur-link` 樣式。推前本機：web typecheck 通過、web 單元 129 檔 1727 項全過、admin `curriculumPage.test.ts` 16 項過。
- **CI**：自己的 run 42771166220 排隊時被隨後推上的 `82ed7767`（最新消息頁）取代而 cancelled；run 42771296698（head `82ed7767`，含 `aa3a4da9`）全綠（含 E2E）、Deploy Railway production success（07:01→07:05Z）；`/release.json` 的 `base_commit` 是 `82ed7767`。
- **正式站驗證**（只發 GET）：首頁 `day-note`、「作息略有不同」都是 0；`/curriculum` 兩個連結文字與 `cur-link` 都是 0、`#years` 仍在。Playwright 1440×900／390×844：最後一張拍立得底到區塊底桌機 259px、手機 180px（改前 259／181），兩頁無頁面錯誤。
- **沒驗**：iOS／Android 實機。

## 2026-11-10 首頁分校資訊的英文加回來（main CI 部署，沒有 migration）

- **內容**：`a28d0d77`（README「首頁分校資訊的英文加回來」），分支 `feature/campus-english-20261110`，從 main `391801ee` 快轉。只動 web/：`public-copy.ts` 不再把 `campusBoard.eyebrow` 的原文 Campuses 換成空字串、`CampusBoard.vue` 校名下加回 `<span lang="en">`（YIHUA CAMPUS 這種）與兩條樣式。推前本機：web typecheck、vitest 128 檔 1714 項全過；stack e2e（獨立測試庫）170 過、30 略過；dev server 上 390／1440 截圖看過。
- **CI**：run 42768681504 全綠（含 E2E）、Deploy Railway production success（06:27→06:39Z）；`/release.json` 的 `base_commit` 是 `a28d0d77`。
- **正式站驗證**（只發 GET、擋掉遙測）：首頁 SSR 有 `<span lang="en">Campuses</span>` 與 `YIHUA CAMPUS`；Playwright 1440／390：Campuses 在「分校資訊」上方，五校逐一切換是 YIHUA／MINGHUA／CHONGDE／INTERNATIONAL／RENWU CAMPUS，無橫向溢出、無頁面錯誤。
- **沒驗**：iOS／Android 實機。
- **待使用者決定**：Campuses 是 Georgia 斜體，跟下面 YIHUA CAMPUS 的 Source Sans 3 不是同一套；要不要統一、分校資訊的顏色與字距要不要跟其他大標一致，還沒改。

## 2026-11-10 各校 Facebook 粉專貼文 → 消息草稿，先接義華（main CI 部署，migration `a7d3f8c21e60`）

- **內容**：`a621cd7d`（README「2026-11-10 各校 Facebook 粉專貼文 → 消息草稿」），分支 `feature/fb-news-sync-20261028`（10-28 寫好、11-10 rebase 到 main `6305ef14` 後改寫成單一提交）。migration `a7d3f8c21e60`（parent `b5e8f1c3a7d2`）只新增 `facebook_page_posts`、`facebook_page_sync` 兩張表，不改既有資料，照備份閘門不需先備份。推前本機：後端全套 4991 過 1 略過、admin vitest 173 檔 3345 過、`npm run test:website` 1706 過、web／admin typecheck、`contract:check`、stack 170 過 30 略過（6.2 分鐘），測試庫獨立。
- **Meta 端**：義華粉專 `ivy.kids.fb`（ID `146366255237690`）不在任何 Business Manager，改用 App「常春藤義華校」（1537872071714702，開發模式）產生的長效 Page token（到期「永不」，**資料存取到期 2027-02-24**（2026-11-26 為了名單權限重新授權後更新；原本 2027-02-08），到期前照「各校 Facebook 粉專貼文同步」A 段重做）。
- **變數**：api 服務 `WEBSITE_FACEBOOK_ACCESS_TOKEN`（`--stdin`、`--skip-deploys`，值從 worktree `.env` 帶、不經對話）＋ `WEBSITE_FACEBOOK_PAGES=yihua=146366255237690` 一次設好；使用者在 CI 跑完前先設，觸發的重部署 `f771022d` 用的是舊映像（設定 `extra="ignore"`，略過不認得的變數），SUCCESS、health 正常，功能等新程式部署才開。
- **CI**：run 42747476046 全綠（含 E2E），Deploy Railway production success（03:15→03:21Z）；`/release.json` 的 `base_commit` 是 `a621cd7d`。
- **正式站驗證**：api log `Running upgrade b5e8f1c3a7d2 -> a7d3f8c21e60`、`Database schema ready: a7d3f8c21e60`；背景同步第一輪 03:18:39Z 兩次 Graph v27.0 請求都 200，log 裡的網址不含 token（`access_token=`、`EAA…` 都是 0 筆）；`GET /api/website/v1/admin/facebook-posts` 未登入回 401（路由已掛）。
- **沒驗**：登入正式後台看「各校 → Facebook 貼文」與實際轉成草稿（要本人帳號；本機實測已做過）；正式庫筆數（`railway ssh` 會被自動模式擋）。其他四校還沒接，後台顯示「還沒接上」。

## 2026-11-10 入學頁文字改白話＋章節頭與分班工具細修（main CI 部署，沒有 migration）

- **內容**：`aa14bf2e`（README「入學頁文字照目標家長改成白話」「入學頁：章節頭收乾淨、流程格重排、分班工具細修」），分支 `feature/admission-ux-20261109`，推前 rebase 到 main `a621cd7d`（只有 DESIGN.md／README 兩份文件衝突，兩邊都留）。只動 web/：`public-copy.ts` 的 `ADMISSION_TA_COPY`（18 條內建文字輸出時換成白話，fixture 與後台預設不動）、`admission-faq.ts`、`AdmissionContent.vue`、`admission-passport.css`、`admission-classes.ts`。推前本機：web typecheck、vitest 127 檔 1711 項全過；dev server 上 390／1440 無溢出、無 console 錯誤。本機沒跑 stack e2e 與正式建置（交給 CI）。
- **CI**：run 42748582382 全綠（含 E2E）、Deploy Railway production success（03:18→03:34Z）；`/release.json` 的 `base_commit` 是 `aa14bf2e`。
- **正式站驗證**（只發 GET）：`/admission` 已出現「歡迎直接問校區」「學校會安排專人陪您走一圈」「班導師會打電話給您」「第 1 步」，「請勿」「以免」「本學年」都是 0；Playwright 390／900／1440 無橫向溢出、無頁面錯誤。
- **沒驗**：iOS／Android 實機。
- **待園方**：「適應期（上學前三天）」「註冊了（快樂來上學）」的時間點；園方之後在後台發布入學頁內容時，改過的句子照園方的、沒改的仍會換成白話。

## 2026-11-10 後台「使用小技巧」頁（main CI 部署，沒有 migration）

- **內容**：`8c562469`（README「2026-11-10 後台「使用小技巧」頁」），分支 `feature/admin-help-20261110`（基底 main `d372b82a`），只動 admin/（新頁 `/admin/tips`、側欄最後一項）、`tests/stack`（截圖 spec、a11y 加 `/tips`）、`scripts/build-admin-tips-images.py`。截圖 32 張是拋棄式測試庫的虛構資料。推前本機：admin typecheck、vitest 全套（負載 40–58 下 4 項 5 秒逾時，單獨重跑全過）、build；stack `a11y`／`visual`／`sidebar-collapse`／`keyboard`／`roles` 52 項全過（獨立測試庫，已刪）。
- **CI**：run 42743950663 全綠（含 E2E）、Deploy Railway production success（02:36→02:46Z）；`/release.json` 的 `base_commit` 是 `8c562469`。
- **正式站驗證**（只發 GET、不登入）：後台入口 JS 有「使用小技巧」與 `/tips` 路由；`TipsView-*.js` chunk 有小技巧內容；31 張 WebP 都回 200 `image/webp`（第 32 張小於 4 KB，Vite 內嵌在 chunk 裡）。
- **沒驗**：登入正式後台實際看畫面（要本人帳號）；iOS 實機。

## 2026-11-09 前台技術稽核修正：素材原檔、字型字表、撥號膠囊（main CI 部署，沒有 migration）

- **內容**：`704bdb6f`（合併提交，含 `6250c6aa` 素材大圖、`29ca4656` 字表重切、`6108d0d7` 撥號膠囊等、`45620eb4` README；README「2026-11-09 前台技術稽核修正」），分支 `feature/web-tech-audit-20261109`，推前合進 main `cb3131d6`（前台流暢度第二批，無衝突）。推前本機：web typecheck、`npm run test:website` 126 檔 1706 項、後端全套 4964 過 1 略過、stack 169 項全過（9.4 分鐘），測試庫獨立、已刪。
- **CI**：run 42581355390 全綠、Deploy Railway production success；`/release.json` 的 `base_commit` 是 `704bdb6f`（07:54:19Z），首頁 critical 分片雜湊 `87586e9e5522` 與 repo 相同。
- **正式站驗證**（Playwright，只發 GET、擋 telemetry）：LINE Seed 首頁 5 片 55 KB（原 15 片 245 KB）、`/visit/yihua` 5 片 40 KB（原 9 片 152 KB），手機桌機相同；手機首頁「讚」PNG 改載 640w 中圖 97 KB（原 1.7 MB 原檔）；五校撥號膠囊 390／1440 點擊高度都 44px；週年燈箱打開前圖片未下載；地圖署名、環境頁照顧圓點 12px；`SEO_EXPECT_INDEXABLE=false node scripts/check-public-seo.mjs` PASS；`node scripts/page-font-chars.cjs --check` 回報字表與正式站一致。
- **素材回補（同日，使用者以 `! railway ssh … regenerate-media-variants` 執行）**：dry-run 列 3 張「缺大圖」（`1017聯合招生.png`、`day-english.jpg`、`day-create.jpg`），`--apply` 已重新產生 3、失敗 0。正式站複驗：公開 API 三張都有 `large`（1024／1600／1600，WebP 166／144／145 KB）；桌機首頁改載大圖、不再載原檔（原本兩張 JPEG 原檔 365／353 KB），手機照舊載中圖。
- **沒驗**：iOS 實機；載入時間（本機負載高）。

## 2026-11-09 關於頁手機沿革並排、六圈 3 秒、第三章窗戶照片放大（main CI 部署，沒有 migration）

- **內容**：`120c7953`（README「2026-11-09 關於頁 UI/UX」），分支 `feature/about-ux-20261109`（基底 main `b12e7696`），只動 web/（`about.css`、`AboutContent.vue`、`AboutWholePerson.vue`）。沿革照片的 CG 換實拍做過後使用者說先不要改，已還原、沒上線。推前本機 stack 169 項全過（6.6 分鐘，獨立測試庫，已刪）。
- **CI**：run 42544278506 第一次只有 Backend 1/3 紅在「Audit runtime Python dependencies」，是 pip-audit 連 PyPI 被中斷（`RemoteDisconnected`），不是新漏洞；其他 job 與 E2E 全過、Deploy 跳過。整個 run 結束後 `gh run rerun --failed`，第二次 Backend 1/3 過、Deploy success。`/release.json` 的 `base_commit` 是 `120c7953`（01:28:43Z）。
- **正式站驗證**（Playwright，擋 telemetry、只發 GET）：1440／1024／820／390／360（含減少動態）axe 0 項、無橫向捲動、沿革字與卡紙不重疊；390 寬第一章 1111px（原 2275）、整頁 6640px（原 7804）；窗戶照片 1440 寬 121×93、390 寬 76×58；沿革五張仍是原封面；六圈捲進畫面 3.6 秒後 `data-progress` 1.000。
- **沒驗**：iOS 實機。

## 2026-11-06 招生統計分頁列捲到選中分頁（main CI 部署，沒有 migration）

- 來源：同日正式站後台唯讀 QA。窄螢幕用網址直進後段子分頁（`?sub=potential` 等），Element Plus 2.14 掛載時還沒標成可捲動、不捲，選中分頁在可見範圍外。新增 `admin/src/composables/useScrollActiveTabIntoView.ts`，套在招生統計子分頁與區域分析完整表格。
- `188dee65`（run 42176552618 全綠、部署成功）連續 6 幀呼叫，正式站實測在過場動畫中途重算、捲過頭；`69d0ff50`（run 42178819299 全綠、部署成功，release.json `base_commit` 相符）改成可捲動後只呼叫一次。
- 驗證：本機 Playwright（假 API）390／1440 寬 11 個子分頁 22 種情況全部在可見範圍，換回 `188dee65` 版手機有 5 個不過；正式站把統計區限縮 340px 量 11 個子分頁全部在可見範圍。
- **沒驗**：區域分析完整表格只有單元測試；iOS 實機。

## 2026-11-06 錯誤回報、外部存活監測、照片 AVIF、後台手機通知（main CI 部署，migration `9d4e7a2c1f60`、`b5e8f1c3a7d2`）

- **內容**：`90e86e11`（README「2026-11-05 錯誤回報、外部存活監測、照片 AVIF、後台手機通知」）＋CI 修正 `604af673`，分支 `feature/monitor-push-avif-20261105`（基底 main `e1bea567`），使用者要求直接推 main。兩支 migration 只建表與加一個可為空的欄位（`error_groups`、`push_subscriptions`、`error_groups.alerted_at`），不改寫既有資料，沒有先備份。新依賴 `http-ece`、`py-vapid`（pip-audit 無漏洞）。
- **第一次 CI 紅**：`90e86e11` 的 run 42139368077 只有 Frontend (admin) 失敗、Deploy 跳過，正式站沒變。`errorReport.test.ts` 載入 `web/shared/client-error.ts` 時 Vite 往上找到 `web/tsconfig.json`，它引用的 `web/.nuxt/` CI 沒有（本機有所以沒抓到）；`admin/vitest.config.ts` 指定 `tsconfig: 'tsconfig.app.json'`。本機移開 `web/.nuxt` 重現同一錯誤，修正後 admin 全套 170 檔 3322 過、1 略過。第一次推送時網路斷線（`curl 55`），改 `http.version=HTTP/1.1` 重推成功。
- **CI**：`604af673` 的 run 42161006975 全綠（web、admin、後端三組、E2E），Deploy success（04:18:48–04:23:14Z）。`/release.json` 的 `base_commit` 是 `604af673`。
- **線上驗證**（只發 GET；瀏覽器擋遙測與 `/api/client-errors`）：
  - health `status ok`；後台 `/admin/error-groups`、`/admin/push/config` 未登入回 401（路由在）；`/api/website/v1/public/client-errors` 直接打回 404（只能經 Nitro 轉送）。
  - AVIF：首頁 SSR 12 個 `<source type="image/avif">`、首屏 preload 帶 `type="image/avif"`；AVIF 檔 `content-type: image/avif`、一年 immutable。內頁 SSR 的 AVIF source 數：/about 7、/admission 3、/curriculum 22、/environment 28、/visit 6、/anniversary 13、/news 0（只有後台素材）。Chrome 1440（DPR2）與 390（DPR3）開 /、/admission、/about、/visit、/curriculum：已載入的照片除了「孩子的一天」封面都是 AVIF，沒有寬度 0、可見的 `<source>`、橫向捲動或 pageerror。封面在 800 寬以上沒有 AVIF（沒小於 WebP 的 90%，腳本沒產），AVIF srcset 在這些寬度指回同一份 WebP，只發一個請求，屬預期。
  - 後台 PWA：`manifest.webmanifest`（`application/manifest+json`、no-cache）、`sw.js`（no-cache）、三張 `pwa-*.png` 都 200；不存在的 `pwa-999.png` 回 404；`/admin/` 的 CSP 有 `worker-src 'self'`、`manifest-src 'self'`，HTML 有 manifest 與 apple-touch-icon。
  - 存活監測：本機 `uptime_check.py` 打正式站四項全部正常；Actions 手動執行 run 42162397664 成功、四項 ok。排程（00:47Z 註冊）到 05:25Z 還沒有自動觸發過，要再觀察。
- **手機通知啟用**（05:22Z）：使用者在自己的終端機用最新 main 的 `generate-vapid-keys` 產金鑰（主 checkout 落後 main 1084 個 commit 沒有這個指令，另開只含 `backend/` 的臨時 worktree），三個 `WEBSITE_VAPID_*` 一起設到 Railway api。變數觸發的 api redeploy `e6745c50` 05:23:54Z SUCCESS（金鑰不合 API 會拒絕啟動，所以 SUCCESS 代表啟動驗證過了），有 volume 換版中斷約 20 秒；之後 uptime 四項正常、`/admin/push/config` 未登入 401。金鑰沒有經過對話或 repo。
- **沒驗**：登入後台看錯誤回報與手機通知畫面（正式站）、真實推播送達、iPhone 主畫面實機、Safari 實機 AVIF、排程失敗信。

## 2026-11-05 首頁「關於常春藤」照片撐滿左欄、換崇德操場照、內文改寫（main CI 部署，沒有 migration）

- **內容**：`98b63a60`（README「2026-11-05 首頁『關於常春藤』照片對齊、換照、內文改寫」），分支 `feature/home-about-a-20261105` rebase 到 main `f0fa90f6` 後由使用者推上。
  - `studio.css`／`AboutSection.vue`：≥901px 照片從標題那列跨到內文末行、撐滿後 `object-fit:cover`（`contain:size`、最高 52vw），有 SINCE 時 `.has-since`；≥1101px 左欄收到內文寬、欄距 5vw；`sizes` 改寫。
  - `home-about` 母檔換 115 招生照片「戶外活動5」（1477×1108），新雜湊 `d94cfbb255e3`、舊 `aa3afde8717a` 5 檔刪除；fixture／overlay 替代文字、後台「首頁 → 關於常春藤」內建圖說明與焦點預覽同步。
  - `public-copy.ts` `ABOUT_BODY_FACTS` 改成新的三段介紹（後台內容仍是原文、一字不差才換）。沒有新環境變數、後端與資料庫變動。
- **提交前驗證**：web typecheck 通過、`test:website` 1499 過；admin 三檔 102 過、`vue-tsc` 無錯；後端 `test_media_slots.py`＋`test_about_page_content.py` 48 過（獨立測試庫）；本機 stack e2e 169 過（`E2E_DB_NAME=ivy_website_e2e_homeabout_test`）。
- **CI**：main run 42023618788 全綠（web、admin、後端三組、E2E），Deploy success（12:07:52–12:12:15Z）。
- **線上驗證**（只發 GET，Playwright 擋遙測）：首頁 SSR 新雜湊 3 處、舊雜湊 0、舊檔 404、新檔 200；新內文第一句與新替代文字在，`/api/published-site` 的 `home.about.bodyText` 是新版；1440（DPR2）照片頂 195、底 617、末行字底 620，載母檔；390（DPR3）載 1200w；兩個寬度都沒有橫向捲動。
- **沒驗**：iOS 實機、axe。

## 2026-11-05 孩子的一天大標下的小字改英文（main CI 部署，沒有 migration）

- **內容**：`dcf47c06`（README「2026-11-05 孩子的一天小字改英文」），分支 `feature/day-cards-20261105` rebase 到 main `303bd926` 後由使用者推上。
  - `public-copy.ts` 的 `dayEyebrow`：後台兩欄都是原文（「孩子的一天」＋「A DAY AT IVY」）時只留英文；園方改過任一欄就照園方的。
  - `DayExperience.vue` 只剩英文時加 `.is-en`，`styles.css` 讓英文沿用整行眉標字級。
  - 只動 web 的輸出與樣式，沒有新環境變數、後端與資料庫變動。同批提的兩張新卡（10:00 美語時光、15:30 一起創作）是後台內容，不在這次部署。
- **提交前驗證**：web typecheck 通過，`test:website` 1372 過；本機 stack e2e 169 過（`E2E_DB_NAME=ivy_website_e2e_daycards_test`）。
- **CI**：main run 41953549570 全綠（web、admin、後端三組、E2E），Deploy success（02:18:38–02:22:54Z）。之後別的 session 的 `3c475d33` 再部署，包含這次提交。
- **線上驗證**（只發 GET，Playwright 擋遙測）：首頁 SSR 是 `<span class="is-en eyebrow"><span lang="en">A DAY AT IVY</span></span>`；桌機 1440、手機 390 截圖，大標下是金色英文小字、字級與原本的中文相同。
- **沒驗**：iOS 實機；金色小字的對比沒有重新量。

## 2026-11-05 前台流暢度第一批：頁首 :has 改 class、@property 集中（main CI 部署，沒有 migration）

- **內容**：`3c475d33`（README「2026-11-05 前台流暢度第一批」），從 main `9ffc09e8` fast-forward 推上（PR #61，分支 `claude/kind-sagan-61hcdh`），使用者要求推 main。
  - studio.css 117 條 `body:has(...)` 後代規則改掛 header 自己的 `.is-hero-page`／`.is-pill-nav`，特異度相同。
  - 首頁六個 `@property` 搬到 studio.css。
  - 新增 `utils/decoded-bitmap.ts`，這一批沒有呼叫端。
  - 只動 web 的樣式與頁首，沒有新環境變數、後端與資料庫變動。
- **提交前驗證**：web typecheck 通過，受影響與新增的單元測試通過。production build（fixture）上，頁首 computed style 比對三種寬度 × 九頁 × 四種狀態，共 10,690,018 個值、0 差異。PR #61 的 CI（web、admin、後端三組、E2E）全綠。
- **CI**：main run 41995555256 全綠（web、admin、後端三組、E2E 的 stack 與公開站四視口），Deploy success（08:41:12–08:44:53Z）。
- **線上驗證**（只發 GET，Playwright 攔遙測）：
  - `/release.json` 的 base_commit 是 `3c475d33`，created_at `2026-11-05T08:41:41Z`；`/api/website/v1/health` 200。
  - 量了 `/`、`/about`、`/admission`、`/curriculum`、`/anniversary`、`/environment`、`/news`、`/visit` 八頁，桌機 1440（DPR2）與手機 390（DPR3），全部 200、無頁面錯誤、無橫向溢出。
  - 頁首 class：首頁是 `header is-hero-page is-pill-nav`，其餘頁照舊。position、底色、捲過 600px 的 compact 膠囊狀態與部署前（`5354fed0`）相同。
  - 在 main 插入再移除一個 span 時的樣式重算元素數，部署前 140–867、部署後 1–2。
- **沒驗**：iOS 實機；`/preview` 的預覽首頁頁首（要後台登入）。

## 2026-11-05 頁尾底色改 #21543F（main CI 部署，沒有 migration）

- **內容**：`5354fed0`（README「2026-11-05 頁尾底色改 #21543F」）。`tokens.css` `--ivy-footer-bg` `#094328` → `#21543F`（`oklch(40.4% .066 164)`，白字對比 8.73）；白字、白 30% 分隔線、頂端 2px 黃銅線、字級沿用 11-04，`SiteFooter.vue` 只改註解。比稿在 Desktop 工作區 `design/footer-colour-directions-20261105/`、綠色頁尾參考圖板在 `output/footer-green-refs-20261105/`（都不進版控）。
- **提交**：worktree `footer-green-21543f-20261105`（從 origin/main `5304c0f1`，sparse）。web typecheck 通過、單元 112 檔 1372 全過；fixture dev server 用 Playwright 量七頁（`/`、`/about`、`/environment`、`/curriculum`、`/admission`、`/visit`、`/news`）桌機 1440／手機 390 的頁尾底色、字色、黃銅線，無橫向溢出。沒跑本機 stack e2e（只改一個色票，後台視覺基準不含頁尾）。
- **CI**：main run 41963765220 全綠（含 E2E），Deploy success（03:55:21–03:58:45Z）；排在 `5304c0f1` 的 run 之後，沒有被取消。
- **線上驗證**（只發 GET，Playwright 攔遙測）：`/release.json` base_commit `5354fed0`、created_at `2026-11-05T03:55:49Z`；`/api/website/v1/health` 200。上述七頁桌機 1440（DPR2）與手機 390（DPR3）：頁尾底色 `rgb(33, 84, 63)`、文字 `rgb(255, 255, 255)`、頂端 `2px oklch(0.78 0.075 85)`，無橫向溢出、無頁面錯誤。
- **沒驗**：iOS 實機。

## 2026-11-05 admin 開發依賴 glob 14、minimatch 11（main CI 部署，沒有 migration）

- **內容**：`5304c0f1`（README「2026-11-05 admin 開發依賴：glob 14、minimatch 11」）。上一筆升級後 GitHub 重新掃描冒出 minimatch GHSA-g3hv-75wg-m249；`admin/package.json` 新增 `overrides`：`js-beautify` 的 `glob ^14.0.3`、`editorconfig` 的 `minimatch ^11.0.4`（都是 `@vue/test-utils` 帶進來的開發依賴，正式打包內容不變）。
- **提交**：worktree `deps-admin-20261105`（從 origin/main `a72a3d40`，sparse），main 沒動、直接推。admin `npm audit` 0、typecheck、`vite build` 過；本機全套在負載 15–53 下兩次各有不同檔逾時失敗、單獨重跑全過，以 CI 為準。使用者用 `!` 推 main。
- **CI**：main run 41962622079 全綠，Frontend (admin) 167 檔 3216 passed、1 skipped；E2E 03:36:12–03:48:31Z；Deploy success（03:42:44–03:47:07Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `5304c0f1`、created_at `2026-11-05T03:43:10Z`；health 200；`/`、`/visit`、`/admin/` 200。Dependabot #183 minimatch、#1 glob（admin）已 fixed；剩 #180 deepmerge（無修正版）與 #184（`versions/` 舊快照），dismiss 待使用者決定。

## 2026-11-05 依賴升級：glob 14（web 建置依賴）與 pytest 9（main CI 部署，沒有 migration）

- **內容**：`a86a3382`（README「2026-11-05 依賴升級：Dependabot 三則警示」）。web `overrides` 只對 `@vercel/nft`、`archiver-utils` 指定 `glob ^14.0.3`（GHSA-3g3m-2fjr-6pw4）；backend 開發依賴 pytest 9.2.0（GHSA-6w46-j5rx-g56g），pytest-asyncio 1.4.1.post1、pytest-split 0.11.0 跟著升，補 `asyncio_default_fixture_loop_scope = "function"`。deepmerge（GHSA-gcqx-w48m-w2h4）沒有修正版、只在建置時用，未處理。
- **提交**：worktree `deps-audit-20261105`（從 origin/main `dcf47c06`，sparse），main 沒動、直接推。web typecheck、web 112 檔 1372 全過，`nuxt build` 後啟動正式伺服器 `/`、`/visit`、`/about` 200；後端全套 4734 passed、1 skipped（測試庫 `ivy_website_deps1105_test` 已刪，`-W error::pytest.PytestDeprecationWarning` 無觸發）；沒跑 admin 與本機 stack e2e。使用者用 `!` 推 main。
- **CI**：main run 41955506006 全綠（含 E2E，02:29:10–02:42:22Z），Deploy success（02:34:56–02:39:43Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `a86a3382`、created_at `2026-11-05T02:35:21Z`；health 200；`/`、`/visit`、`/about`、`/admission`、`/admin/` 都 200。Dependabot #181 glob、#3 pytest 於 02:31Z 自動標 fixed；#180 deepmerge 仍 open。
- **沒驗**：登入後台實際操作（依賴只動建置與測試工具）。

## 2026-11-05 預約頁迎賓區文字與照片改 5:7（main CI 部署，沒有 migration）

- **內容**：`20759ff8`（README「2026-11-05 預約頁迎賓區版面比例」）。使用者截圖 /visit 第一步迎賓區要調版面比例：`.visit-welcome-inner` 欄寬 `1.05fr:1fr` → `5fr:7fr`、欄距上限 96 → 64px，大標上限 4.25 → 4.75rem（961 以上且高 820 以下 3.5 → 4rem），色帶上下內距收小吸收照片變高；照片比例（2:1／12:5）、960 以下單欄、760 以下拿掉照片都不動；歡迎照 `sizes` 改 `(max-width: 960px) calc(100vw - 64px), min(52vw, 710px)`。
- **提交**：worktree `visit-hero-ratio-20261105`（從 origin/main `38a57069`，sparse），main 沒動、直接推。web typecheck 通過、web 112 檔 1371 全過；只改 CSS 與 sizes，沒跑後端測試與本機 stack e2e。使用者用 `!` 推 main。
- **CI**：main run 41950957562 全綠（含 E2E，01:53:01–02:06:01Z），Deploy success（01:59:51–02:03:47Z）。
- **線上驗證**（只發 GET，Playwright 攔遙測）：`/release.json` base_commit `20759ff8`、created_at `2026-11-05T02:00:21Z`；health 200。七種桌機視窗量到的幾何與本機一致：1440×900 照片 709×355、標題與照片間距約 220px（原 391）、選校標題 y=752、選校卡上緣仍在第一屏；1288×760 照片 662×276、大標 54px；1280×720 選校標題 y=600。390×844 照片 `display:none`、第一張卡 y=448；768×1024 第一張卡 y=911；兩者無橫向捲動。
- **沒驗**：iOS／Android 實機、瀏覽器字級放大。

## 2026-11-05 頁尾退回原版（main CI 部署，沒有 migration）

- **內容**：`38a57069`（README「2026-11-05 頁尾退回原版」）。使用者看了 `f6643bbd` 上線的頁尾（每校多一行地址連 Google 地圖、標題「各校地址與電話」）說「這邊太長了 幫我退回上一版」：`SiteFooter.vue` 還原成 `a9b9e54a` 版（一校一列校名、區域、電話），`withTaFacts` 拿掉頁尾標題替換，標題照舊「我們的大家庭」。同批其他改動不動。
- **提交**：worktree `footer-revert-20261105`（從 origin/main `3e81c94a`，sparse）。web typecheck 通過、web 112 檔 1371 項全過；`SiteFooter.vue` 與 `a9b9e54a` 比對一字不差。使用者用 `!` 推 main。
- **CI**：main run 41950058346 全綠（含 E2E，01:40:09–01:52:57Z），Deploy success（01:46:36–01:50:55Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `38a57069`、created_at `2026-11-05T01:47:05Z`；health 200。`/`、`/admission`、`/visit` 的 SSR 頁尾：標題「我們的大家庭」、五列、五支電話、沒有地址列與「各校地址與電話」。
- **沒驗**：畫面截圖（元件與 11-04 部署前那版相同）。

## 2026-11-05 前台 TA 檢視快修：給家長看的事實（main CI 部署，沒有 migration）

- **內容**：`f6643bbd`（README「2026-11-04 前台 TA 檢視：不需園方資料的快修」）。分班工具對還沒到幼幼班的孩子先講滿 2 歲那天、已滿 2 歲有名額就能入學，印章不再寫「預計入學」，320 寬答案不溢出（`.ap-fields` `minmax(0,1fr)`）；入學頁常見問題轉園題排第一、預設打開並列各校電話，新增長輩接送題，`#faq-midterm` 舊錨點轉到轉園題，流程第 1 格與預約說明不寫死哪幾校能線上預約；首頁五校卡拿掉「LINE · 待園方提供」；`public-copy.ts` 的 `withTaFacts`（原文一字不差才換）改首頁關於段（第一句交代身分、分三段）、孩子的一天五則答案、頁尾標題「各校地址與電話」；頁尾每校加地址連 Google 地圖；預約選校卡義華加撥號、地址 14px、校名對齊，第二步地址連地圖；特色教學年段卡與統整課程、環境頁兩句（fixture＋後台初稿）。T01（首頁與 /news 的測試消息「讚」）是後台內容，不在這次部署，部署後仍在線上，待使用者在後台移除。
- **提交**：worktree `ta-quick-fixes-20261104`（從 origin/main `a9b9e54a`，sparse），main 沒動、直接推。web／admin typecheck 通過，web 112 檔 1371、admin 167 檔 3216（1 skipped）全過，後端讀 fixture 的 10 支 273 項過（測試庫 `ivy_website_taqf_test`）；沒在本機跑 stack e2e。使用者用 `!` 推 main。
- **CI**：main run 41946883562 全綠（含 E2E，01:12:23–01:25:14Z），Deploy success（01:18:49–01:23:32Z）。
- **線上驗證**（只發 GET，Playwright 攔遙測）：`/release.json` base_commit `f6643bbd`、created_at `2026-11-05T01:19:20Z`；health 200。Playwright 54 項全過：桌機 1440、手機 390 的首頁關於段第一句與分段、孩子的一天五則答案（下雨天照舊）、明華社群列只剩 Facebook、畫面沒有「待園方提供」、頁尾五個地址連 Google 地圖且電話下緣點到的是電話；入學頁轉園題第一題預設打開附 5 支電話、目錄「轉園、補助、退費等 N 題」、流程第 1 格、長輩接送題、分班工具已滿／未滿 2 歲（320 寬三種生日不被卡片切掉）；特色教學、環境頁改寫；`/visit` 義華卡撥號、地址 14px、1440／1024／961 五張卡校名對齊；`/visit/yihua` 地址連地圖、連結 44px。
- **沒驗**：iOS／Android 實機、瀏覽器字級放大；後台編輯欄位與草稿預覽仍是原文（`withTaFacts` 只換一字不差的原文），沒登入看。

## 2026-11-04 環境頁首屏彩虹疊疊樂換成赤陶拱積木，修 901–1100 目次蓋到照片（main CI 部署，沒有 migration）

- **內容**：`48845aab`（README「2026-11-04 環境頁首屏：彩虹疊疊樂換成赤陶拱積木，修 901–1100 目次蓋到照片」）。`EnvironmentContent.vue` 首屏五層 `.renv-rb` 換成 `.renv-arch`（赤陶拱窗＋錯開的芥末拱）；901 以上 `.renv-hero-fig` 改 `container-type: size`、拱底與目次底切齊；1180 以下目次改六欄排法、901–1180 照片欄 46%；`ENVIRONMENT_HERO_ASPECT` 4/5、sizes `(max-width: 900px) calc((100vw - 74px) * f), 480f px`；後台首屏照片裁切預覽 4:5。比稿三輪 A–H 在 Desktop 工作區 `design/environment-hero-frame-directions-20261104/`（不進版控）。
- **提交**：worktree `env-hero-arch-20261104`（從 origin/main `6a89d10e`，sparse），rebase 到 `3220631d`（頁尾那版，README／DESIGN 開頭段落衝突，兩段都留）。rebase 前：web／admin typecheck 通過，web 111 檔 1363、admin 167 檔 3216（1 skipped）全過，本機 `test:e2e:stack` 169 項全過（測試庫 `ivy_website_e2e_envarch_test` 已刪）；rebase 後重跑 web typecheck 與 web 單元 1363 全過。
- **CI**：main run 41768279401 全綠（含 E2E），Deploy success（03:43:54–03:48:22Z）。
- **線上驗證**（只發 GET，Playwright 攔遙測）：`/release.json` base_commit `48845aab`、created_at `2026-11-04T03:44:20Z`；health 200。`/environment` SSR 有 `.renv-arch`／`-back`／`-face`／`-photo` 各一、沒有 `renv-rainbow`，首屏 sizes `calc((100vw - 74px) * 2.62), 1258px`。1440（DPR2）／1024（DPR2）／960／390（DPR3）：無橫向溢出、目次與拱（含芥末墊塊）不重疊、901 以上拱底與目次底差 0；照片 454×578／367×469／340×435／317×403，主控台沒有錯誤。
- **沒驗**：iOS／Android 實機（`container-type: size` 需 Safari 16 起）；後台首屏照片的 4:5 裁切預覽沒登入看。

## 2026-11-04 頁尾改賽車綠底＋白字＋黃銅上緣、字級升一階（main CI 部署，沒有 migration）

- **內容**：`3220631d`（README「2026-11-04 頁尾改賽車綠底＋白字＋黃銅上緣、字級放大」）。`tokens.css` `--ivy-footer-bg` `#094328`、`--ivy-footer-text` `#fff`、`--ivy-footer-line` 白 30%、新增 `--ivy-footer-edge` 黃銅 `oklch(78% .075 85)`（`SiteFooter.vue` 頂端 2px）；頁尾字級各升一階（連結 16px、區域 14px、標籤 18px、版權 14px、英文副標 13px／≤400px 12px、手機品牌名 20px）。兩輪深綠比稿在 Desktop 工作區 `design/footer-dark-green-directions-20261104/`（不進版控），比稿用的 dev 切換列 plugin 已刪。
- **提交**：worktree `footer-olive-20261104`（從 origin/main `b957d9dc`，sparse），rebase 到 `6a89d10e`（只有部署紀錄，無衝突）。web typecheck 通過、單元 111 檔 1361 全過；fixture dev server 用 Playwright 量九頁桌機 1440／手機 390 的頁尾底色與金線、1440／1000／390／320 無橫向溢出。
- **CI**：main run 41766670832 全綠（含 E2E），Deploy success（03:28:33–03:32:27Z）。
- **線上驗證**（只發 GET，Playwright 攔遙測）：`/release.json` base_commit `3220631d`、created_at `2026-11-04T03:29:00Z`；health 200。`/`、`/about` 桌機 1440（DPR2）與手機 390（DPR3）：頁尾底色 `rgb(9, 67, 40)`、文字 `rgb(255, 255, 255)`、頂端 `2px oklch(0.78 0.075 85)`；連結 16px、標籤 18px、區域 14px、版權 14px、英文副標桌機 13px／手機 12px；無橫向溢出。
- **沒驗**：iOS 實機；其他七頁只在本機 fixture 量過。

## 2026-11-04 五件事閱讀、五件事結尾寬幅、環境頁保育主照片換新照片（main CI 部署，沒有 migration）

- **內容**：`b957d9dc`（README「2026-11-04 換三張照片：五件事閱讀、五件事結尾寬幅、環境頁保育主照片」）。`cur-daily-reading` 崇德校 FB 粉專圖書室（1280×800）；`cur-kite`（代號沿用）園方雲端「STEAM人造雪」（2000×1125）取代放風箏；`env-care-teacher` 園方雲端「外師戶外課」（2640×1200）取代 1477px 絲瓜棚，男孩衛衣卡通印花經使用者同意修成素面。三段替代文字、環境頁測試與兩份渲染快照、後台「幼兒保育照片」內建說明同步。三格正式站都沒有後台上傳的照片，部署即生效。
- **提交**：worktree `chongde-fb-reading-20261104`（從 origin/main `93b161ae`，sparse），rebase 到 `ee93b32c`（README 頂部與資安強化衝突，兩段都留）。web typecheck、單元 111 檔 1361 全過；admin `environmentPage*`／`curriculumPage` 3 檔 60 過；後端獨立測試庫 `test_media_slots.py`＋`test_content_rules.py` 34 過；本機 stack 169 項全過；fixture dev server 用 Playwright 截 1440（DPR2）／390（DPR3）。
- **CI**：main run 41760294546 全綠（含 E2E），Deploy success（02:28:36–02:32:38Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `b957d9dc`、created_at `2026-11-04T02:29:02Z`。`/curriculum` 新雜湊 `cur-daily-reading-86594546a10f` 3 處、`cur-kite-533c8fb39fb9` 5 處，舊雜湊 `c480ef38a5a3`／`e62bd741f841` 0；`/environment` 新雜湊 `env-care-teacher-e0497f7d0b49` 5 處、舊 `064bff104ef0` 0、「絲瓜棚」0；三段新替代文字都在；新衍生檔（含 2640w）回 200；health ok。
- **沒驗**：iOS 實機；後台環境頁編輯畫面沒有登入看；照片肖像同意待園方確認。

## 2026-11-04 資安強化：公開頁 script-src CSP、拿掉 x-powered-by（main CI 部署，沒有 migration）

- **內容**：`6223f93c`（README「2026-11-04 資安強化：公開頁加上 script-src CSP」）。公開頁 CSP 改成 `script-src 'self' https://challenges.cloudflare.com 'sha256-…'; script-src-attr 'none'; form-action 'self'` 加原本三條；SSR 頁面在 `render:html` 依實際 HTML 算 inline script 雜湊，用戶端換頁插入的 script 本文集中在 `web/app/utils/inline-scripts.ts`；拿掉 `x-powered-by: Nuxt`；開發依賴 werkzeug 3.1.9。
- **提交**：worktree `security-hardening-20261104`（從 origin/main `93b161ae`，sparse），fast-forward 推 main。本機 web typecheck、單元 111 檔 1361 全過；stack 整套 156＋新 `public-csp.spec.ts` 14 全過；後端 moto 兩檔 29 過。
- **CI**：main run 41754502905 全綠（含 E2E），Deploy success（01:36:26–01:40:07Z）。
- **線上驗證**（擋 telemetry／analytics-events、只發 GET）：`/release.json` base_commit `6223f93c`、created_at `2026-11-04T01:36:53Z`；`/`、`/about`、`/anniversary`、靜態字型都帶新 CSP，`/admin/` 仍是後台 CSP，`x-powered-by` 已不見；health ok。Playwright（Chrome）桌機 1440 與手機 390 各 11 頁（含 404 頁）＋用戶端換頁 /about → /anniversary → / → /news → /visit：`securitypolicyviolation` 0 筆、都有 hydrate、`motion-layout` 有跑，換頁時 `anni-intro-gate`、`entrance-curtain` 有插入且沒被擋。反向對照：在 /news 注入 inline script、`onerror` 屬性、外站腳本，三種都被擋（部署前三種都會執行）。
- **GitHub 設定（同日，不在部署裡）**：開了祕密掃描、推送防護、Dependabot 告警、私下回報漏洞；使用者用 `!` 加了 main 規則集（禁 force push／刪除，id 26499371）與 Actions `sha_pinning_required`。Dependabot 開啟後回報 181 則：173 則在 `versions/` 兩個 9 月快照的舊 lock 檔（15 critical、89 high 全在這裡，不建置不部署）；正式程式 8 則都是 medium／low（werkzeug 本次已升、Mako 只影響 Windows 的 TemplateLookup，和這段紀錄同一次推送升 1.4.3（只動 `backend/uv.lock`，會再觸發一次 CI 與部署）、其餘是 npm 放行清單裡的建置鏈與開發依賴）。
- **沒驗**：iOS／Android 實機；Turnstile 正式站沒設 key，載入路徑只驗到 CSP 有放行；後台登入後的 /preview 即時預覽只在本機 stack 驗過。

## 2026-11-03 關於頁首屏改成一張 3:2 卡紙，照片換成中都濕地校外教學（main CI 部署，沒有 migration）

- **內容**：`71f8f2bd`（README「2026-11-03 關於頁首屏：一張 3:2 卡紙、照片換成校外教學」）。拿掉後排小卡（`about-curious` 只剩預約頁用）；首屏卡紙 3:2、框 16px（900px 以下 10px）、淡漸層、照片邊細線、`--abh-shadow-lift`；`about-hero` 換成園方雲端「20250529 中都濕地校外教學」06（2000×1333）、替代文字改寫；`ABOUT_HERO_SIZES` 改 `(max-width: 900px) calc(100vw - 68px), 560px`；4 個舊雜湊衍生檔移除。後台「關於常春藤頁」拿掉首屏後排照片欄、首屏預覽改 3:2；後端 `hero_back_photo` 欄位保留。
- **提交**：worktree `about-hero-photo-20261103`（從 origin/main `bd0cd5ab`，sparse），rebase 到首頁換照 `83d1aaf8`（README 頂部衝突，兩段都留）。web typecheck、單元 110 檔 1351 全過；admin `aboutPage`／`editorSectionFields` 52 過；fixture dev server 用 Playwright 量七個寬度。本機 stack 156 項 155 過，`media.spec`（首頁選素材發布，已知的時序間歇失敗）單獨重跑過；rebase 後重新 build，`a11y`／`editor-live-preview`／`media` 45 項全過。使用者說「上線」後用 `!` 推 main（fast-forward）。
- **CI**：main run 41614634003 全綠（含 E2E），Deploy success（10:00:09–10:04:44Z）。
- **線上驗證**（擋 telemetry、只發 GET）：`/release.json` base_commit `71f8f2bd`、created_at `2026-11-03T10:00:45Z`。`/about` 新雜湊 `about-hero-8e949646c81c` 10 處、舊雜湊 `5036036202de` 0、`about-curious` 0；預載 `imagesizes` 是新值；1440（DPR2）首屏只有一張卡紙、照片 545×363 選 1200w，390（DPR3）322×215 選 1200w，沒有橫向捲動；新衍生檔 200，預約頁的 `about-curious.webp` 仍 200。
- **沒驗**：iOS 實機；後台關於頁編輯畫面沒有登入看。

## 2026-11-03 首頁「關於常春藤」照片換成孩子在花園讀繪本（main CI 部署，沒有 migration）

- **內容**：`83d1aaf8`（README「2026-11-03 首頁「關於常春藤」照片換成孩子讀繪本」）。新圖片代號 `home-about`（雲端「20240423 故事車」P1133699，母檔 1800×1200、已裁 3:2）取代首頁的創辦人合照；`site-fixture.json`／overlay 基準／後台「首頁 → 關於常春藤」內建圖預覽同步。`about-together` 檔案保留給 `/about` 期許章。正式站這格沒有後台上傳的照片，部署即生效。
- **提交**：worktree `home-about-photo-20261103`（從 origin/main `c34c047d`，sparse），兩次 rebase 到 `77b6daf5`（README 頂部與 `bd0cd5ab` 衝突，兩段都留）。web typecheck、單元 110 檔 1351 全過；admin 三檔 85 過；後端獨立測試庫 `test_media_slots.py` 21＋讀 fixture 9 檔 252 過；fixture dev server 用 Playwright 看 1440／390。本機 stack 156 項 155 過，`admissions-flow.spec.ts:184`（390px 五校比較骨架 10 秒未消失，負載 30）單獨重跑該檔 4 項過。使用者說「上線」後用 `!` 推 main（第一次 non-fast-forward 被拒，同步後再推）。
- **CI**：main run 41612742268 全綠（含 E2E），Deploy success（09:46:21–09:50:14Z）。
- **線上驗證**（只發 GET，Playwright 攔遙測）：`/release.json` base_commit `83d1aaf8`、created_at `2026-11-03T09:46:48Z`。首頁五個 `home-about-aa3afde8717a-*` 衍生檔都在且回 200、首頁引用 `about-together` 0 次、新替代文字在；`/about` 仍引用 `about-together`。1440（DPR2 載 1600w）與 390（DPR3 載 1200w）截圖正常。
- **沒驗**：iOS 實機；故事車照片的肖像同意待園方確認。

## 2026-11-03 特色教學首屏、自主學習、教具操作換明華校 FB 粉專照片（main CI 部署，沒有 migration）

- **內容**：`bd0cd5ab`（README「2026-11-03 特色教學換三張明華校 FB 粉專照片」）。`cur-hero` 彩虹傘（2048×1152）、`cur-autonomy` 外師科學課滴管（4:3 1820×1365）、`cur-daily-materials` 雷射光木框（8:5 2048×1280）；`curriculum.css` 首屏焦點桌機 `45% 45%`、拿掉 1100 以下的 `62%`；`CURRICULUM_HERO_SIZES` 改 `(max-width: 900px) calc((100vw - 40px) * 1.34), 1070px`；13 個舊雜湊衍生檔移除。
- **提交**：worktree `minghua-fb-photos-20261103`（從 origin/main `c34c047d`，sparse），rebase 到 `9f2c9904`。web typecheck、單元 110 檔 1351 全過；admin `curriculumPage`／`pageCopyFields` 52 過；fixture dev server 用 Playwright 截 1440／1024／390。本機 stack 156 項 155 過，`media.spec`（發布後首頁 10 秒內沒等到照片，已知的時序間歇失敗）單獨重跑過。使用者說「上線」後用 `!` 推 main（fast-forward）。
- **CI**：main run 41610447330 全綠（含 E2E），Deploy success（09:28:55–09:32:07Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `bd0cd5ab`、created_at `2026-11-03T09:29:23Z`。`/curriculum` 三個新雜湊（`cur-hero-720f22257e7e`、`cur-autonomy-b4602e98d90c`、`cur-daily-materials-a522264f8a9a`）都在、舊雜湊 0；三段新替代文字都在、舊的天平與積木 0；首屏 `sizes` 是新值；新衍生檔與母檔都回 200。
- **沒驗**：iOS 實機；肖像同意與彩虹傘是否明華自己的活動待園方確認。

## 2026-11-03 關於頁首屏大標加字距、放大，介紹段落跟大標同寬（main CI 部署，沒有 migration）

- **內容**：`c34c047d`（README「2026-11-03 關於頁首屏大標：字距、字級、介紹段落同寬」）。只動 `web/app/assets/css/about.css`：`.abh h1` 字距 `.02em`、桌機上限 `4.25rem`、900px 以下 `clamp(1.875rem,10.5vw,2.75rem)`；`.abh-hero-text` `width:fit-content`（保底 `min(100%,22.5rem)`）、`.abh-lede` `contain:inline-size`。
- **提交**：worktree `about-title-20261103`（從 origin/main `db7861b3`，sparse），比稿 A／B／C 選 A。web typecheck、單元 110 檔 1351 全過；fixture dev server 用 Playwright 量 1680–320 十個寬度、短標題與長標題退路。使用者說「部署」後用 `!` 推 main（fast-forward）。沒跑本機 stack e2e。
- **CI**：main run 41606926415 全綠（含 E2E），Deploy success（09:02:15–09:06:17Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `c34c047d`、created_at `2026-11-03T09:02:42Z`。`/about` 1440：大標 66.56px、字距 1.33px、最長一行 407px、介紹段落 407px；1100：55px、段落 360px（保底）；390：40.95px；三個寬度都沒有橫向捲動。
- **沒驗**：iOS 實機。

## 2026-11-03 入學頁收退費收進「常見問題」、新增 11 題問答（main CI 部署，沒有 migration）

- **內容**：`7a0c72c0`（README「2026-11-03 入學頁：收退費收進『常見問題』、新增 11 題問答」）。`/admission` 第 5 頁「收退費辦法」換成「常見問題」三組 11 題：退費條款收成一題預設收合、補助那題沿用 `#fees` 預設打開放育兒津貼表；「怎麼預約參觀」列五校電話、不連 /visit；網址錨點打開題目；手機分班對照沒輸入生日不顯示空白章框；入學頁搜尋描述與 llms.txt 改寫（後台 `pageSeoDefaults` 同步）；LINE Seed `page-font-chars.json` 只換 `/admission` 一項後重切 68 片。只動 web/、admin 預設值與文件。
- **提交**：worktree `admission-ux-20261103`（從 origin/main `7e450530`，sparse），推之前字型統一 `0ed388ef` 先上 main，rebase 衝突：入學頁明體字型檔一律取刪除、元件與 CSS 取常見問題版（字型改用 main 的變數）、README／DESIGN.md 兩段都留。rebase 後 web typecheck、單元 110 檔 1351 全過（本機殘留空目錄 `public/assets/fonts/admission` 刪掉後），admin `siteMetaSeo`／`admissionContent` 過；fixture dev server 截 1440／1100／900／390／320、axe 常見問題區 0 違規。使用者說「部署」後推 main（fast-forward）。沒跑本機 stack e2e。
- **CI**：main run 41602625514 全綠（含 E2E），Deploy success（08:27:31–08:32:52Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `7a0c72c0`、created_at `2026-11-03T08:28:00Z`。`/admission#faq-refund` 桌機 1440／手機 390：`#faq` 11 題、舊 `.ap-refunds` 不在、`#fees` 與 `#faq-refund` 都打開、5 支 `tel:` 電話、main 裡沒有 `/visit` 連結、無橫向捲動；LINE Seed 抓 9 片 69 KB。
- **待園方**：作息時間、交通車、課後延托、學費金額、生病規定、班級人數、親師聯絡方式沒有資料沒寫成問答；步驟 1「以電話或親友介紹」仍待確認。

## 2026-11-03 前台字型統一成 LINE Seed TW、標題大字拿掉逗號句號（main CI 部署，沒有 migration）

- **內容**：`0ed388ef`（README「2026-11-03 前台字型統一成 LINE Seed TW、標題大字拿掉逗號句號」）。全站標題改 LINE Seed 700，分校明體、入學護照明體、環境頁圓體與芫荽退場（刪 16.38 MB 字檔、四支腳本），LINE Seed 依新用字重切；`plainTitleLine` 在輸出時拿掉標題行尾「，。」、行中間換空格。動 web/、admin/、scripts/ 與文件，沒動後端。
- **提交**：worktree `font-unify-20261103`（從 origin/main `8c230fd4`，sparse，補 `assets/fonts` 給分片腳本比對）。web typecheck＋單元 1342、admin vue-tsc＋vitest 3216（1 skipped）、web build、本機 `test:e2e:stack` 156、`test:e2e` 34（6 skipped）全過。推之前 main 前進到 `7e450530`→`f9a72d94`，rebase 時 README 頂部兩段都留，合併後重跑 web 單元與 typecheck。使用者說「commit 合進 main 部署」後由使用者推 main（fast-forward `f9a72d94..0ed388ef`）。
- **CI**：main run 41601326207 全綠（含 E2E），Deploy success（08:16:13–08:20:23Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `0ed388ef`、created_at `2026-11-03T08:16:40Z`；health 200。Playwright＋CDP 桌機 1440：首頁 h1、「分校資訊」、校名、「最新消息」，環境頁 h1／h2／積木名稱／時間，入學頁 h2 都是 LINE Seed Bold；環境頁內文、小標籤、按鈕與入學頁小標是系統字；三頁的字型請求只有 LINE Seed 分片與頁首品牌字，沒有明體、圓體。h1–h3 與 28px 以上大字的逗號句號從 31 個變 0，只剩刻意保留的「寶貝何時入學？」「想先認識哪所校園？」「「我自己來！」」。

## 2026-11-03 特色教學兩張寬幅照拿掉圖說、段落水彩下緣淡出（main CI 部署，沒有 migration）

- **內容**：`7e450530`（README「2026-11-03 特色教學：兩張寬幅照拿掉圖說、段落水彩不再被切成直線」）。`/curriculum` 04 五件事風箏照、03 美術館地板畫拿掉圖說，刪掉 `.cur-band figcaption`；`.cur-sec > .cur-wash` 在下方留白區 mask 淡出，修掉五件事與課程方向藝術共創底部被 canvas 切出的水平直線。只動 web/ 與文件。
- **提交**：worktree `curriculum-kite-20261103`（從 origin/main `518227ed`，sparse），web typecheck＋單元 1355 全過、Playwright 截 1440／1280／1100／900／390。推之前 main 前進到 `8c230fd4`，rebase 後 README、DESIGN.md 兩處「同位置各加一段」衝突（兩段都留），重跑 typecheck、單元 1357 全過。使用者說「幫我部署」後由使用者推 main（fast-forward）。沒跑本機 stack e2e。
- **CI**：main run 41598380901 全綠（含 E2E），Deploy success（07:51:40–07:55:19Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `7e450530`、created_at `2026-11-03T07:52:06Z`；health 200。`/curriculum` 200，「果嶺公園」「一起畫地板畫」0 次、兩張照片還在，頁面只剩四個年段一個圖說；內嵌 CSS 有段落下緣 mask、沒有 `.cur-band figcaption`。Playwright 桌機 1440@2x／手機 390@3x：兩張寬幅照都沒有圖說，風箏照下方綠色在留白區淡掉、沒有直線，console 只有被攔下的 `/api/telemetry`。

## 2026-11-03 環境頁保育主照片、特色教學四個年段換成雲端素材（main CI 部署，沒有 migration）

- **內容**：`1d14ed10`（README「2026-11-03 環境頁保育主照片、特色教學『四個年段』照片換成雲端素材」）。環境頁保育主照片 `env-care-teacher` 換成 115招生照片「絲瓜棚1」（1477px，裁 2.2:1）、特色教學「從幼幼班到大班」`cur-years` 換成中秋節活動照（Canon 原檔縮 1800×1200）；替代文字重寫，四個年段圖說內建值改「老師陪在身後，孩子笑著往前走。」。檔名不變，正式站這兩格照片沒在後台換過，部署即生效。只動 web/、admin 預設值與測試。
- **提交**：worktree `care-years-photos-20261103`（從 origin/main `518227ed`，sparse），web typecheck＋單元 111 檔 1355 全過、admin 三檔 61 過；本機 `test:e2e:stack`（測試庫 `ivy_website_e2e_careyears_test`，跑完已刪）156 項全過。推之前 `env-tour-colour` 先推了 `fd7264bb`，rebase 後 README 與環境頁渲染快照有衝突（快照取 main 版重產，和 main 只差保育主照片那一處），重跑 typecheck、單元 1357 全過。使用者說「部署」後由使用者推 main（fast-forward）。
- **CI**：main run 41591111644 全綠（含 E2E），Deploy success（06:45:30–06:50:29Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `1d14ed10`、created_at `2026-11-03T06:46:08Z`；health 200。`/environment`、`/curriculum` 200，新雜湊都在（保育 3 次、四個年段 5 次）、舊雜湊 0 次，新替代文字、保育 `50% 50%`、新圖說都在；新圖檔 200 `image/webp`。Playwright 桌機 1440@2x／手機 390@3x：兩張都載到新檔，console 只有被攔下的 `/api/telemetry`。
- **更正**：提交時以為四個年段圖說是後台已發布值、要另外在後台改；實際上正式站的特色教學頁從沒在後台發布過（`/api/published-site` 的 `curriculumPage` 走 fixture），新圖說已隨部署生效，不用改後台。
- **待園方**：保育主照片要「絲瓜棚」原始檔（桌機 Retina 只有 0.6 倍像素）。

## 2026-11-03 環境頁五所校園分頁的建築上色（main CI 部署，沒有 migration）

- **內容**：`fd7264bb`（README「2026-11-03 環境頁五所校園分頁的建築上色」）。`/environment` 第四章五校分頁在墨線底下墊一層透明底淡彩 `campus-line-art-<校>-wash`（由首頁既有的 `-colour` 轉成透明底，單張 240w、12–15 KB），不用混合模式。只動 web/、圖片腳本與測試；首頁五校分頁沒改。
- **提交**：worktree `env-tour-colour-20261103`（從 origin/main `518227ed`，sparse），web typecheck＋單元 111 檔 1357 全過；本機 `test:e2e:stack`（測試庫 `ivy_website_e2e_envtour_test`，跑完已刪）156 項全過（負載 34–40）。使用者說「上線」後由使用者推 main（fast-forward）。
- **CI**：main run 41590017165 全綠（含 E2E），Deploy success（06:34:26–06:38:26Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `fd7264bb`、created_at `2026-11-03T06:34:54Z`；health 200。`/environment` 200，五張 `renv-tour-wash` 都在、新雜湊圖檔 200 `image/webp`。Playwright 桌機 1440@2／手機 390@3：五校都載到 `-wash` 240w＋`-ink` 480w、兩層框完全重合、沒有橫向捲動，失敗請求只有被攔下的 `/api/telemetry`。
- **沒驗證**：iOS 實機。

## 2026-11-03 特色教學四張、環境頁安全角落換成 115 招生照片（main CI 部署，沒有 migration）

- **內容**：`e64839f9`（README「2026-11-03 特色教學四張、環境頁安全角落換成『115招生照片』」）。統整課程、多元文化、自主學習、五件事大肌肉時間、環境頁安全角落設計換成園方雲端「115招生照片」（推測崇德校、待園方確認，替代文字不寫校名）；原檔是 LINE 壓過的 1477px，母檔照原尺寸。檔名不變，正式站已發布內容裡這兩頁的課程方向、五件事、六個空間照片欄位全是空的（部署前用 `/api/published-site` 確認），部署即生效。只動 web/ 與測試。
- **提交**：worktree `chongde-photos-20261103`（從 origin/main `f68a5b3b`，sparse），web typecheck＋單元 111 檔 1355 全過；本機 `test:e2e:stack`（測試庫 `ivy_website_e2e_chongde_test`，跑完已刪）156 項 154 過、2 項 60 秒逾時（`booking-flow` 兩分頁取消、`editor-live-preview` /preview 即時模式；當時負載 28–35，都沒碰這次的照片），兩個檔單獨重跑 21 項全過。使用者說「上線」後由使用者推 main（fast-forward）。
- **CI**：main run 41569025251 全綠（含 E2E），Deploy success（03:01:35–03:05:10Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `e64839f9`、created_at `2026-11-03T03:02:01Z`；health 200。`/curriculum`、`/environment` 200，五張新雜湊都在、舊雜湊 0 次，新替代文字與多元文化 `25% 50%` 都在；新圖檔 200 `image/webp`。Playwright 桌機 1440／手機 390：五張都載到新衍生檔、沒有橫向捲動，console 只有被攔下的 `/api/telemetry`。
- **待園方**：確認這批照片是不是崇德校；照顧大圖要原始檔（絲瓜棚那張）；萬聖節、科工館、警察局參訪、Blue Day、校際足球賽可寫成最新消息，要日期與內文。

## 2026-11-01 升 nuxt 4.6.3、放行清單縮成 glob 與 minimatch（main CI 部署，沒有 migration；PR 尚未併入）

- **內容**：`web/package.json` nuxt 4.6.2 → 4.6.3（lockfile 由 npm 10.9.4 重產，約 350 行版本號變動、少 16 個套件）。修掉 GHSA-9v7c-q64q-vv33（唯一會跑在正式環境的一則）與三則 `@nuxt/vite-builder` dev server 公告；`deploy/npm-audit-allowlist.json` 從 6 則縮成 glob（GHSA-3g3m-2fjr-6pw4）、minimatch（GHSA-g3hv-75wg-m249）兩則，到期日仍是 2026-11-30。
- **Nuxt 內部**：`router-options.spec.ts` 鎖的 `router.options.js` 4.6.2 → 4.6.3 只差 `//#region` 註解標記，scrollBehavior 實作沒變，只更新雜湊。
- **驗證**（本機）：`typecheck` 通過；`test:website` 111 檔 1355 項、`deploy/tests` 48 項全過；閘門 web 通過（只放行 glob、minimatch）；`e2e:build` 後公開站 e2e 34 過 6 跳過、stack e2e（a11y、keyboard、hydration、booking-flow、visit-family-page、anniversary-toggle）58 項全過。
## 2026-11-01 關於頁新增：六大領域點開、年數由今年算、沿革接 30 週年（main CI 部署，沒有 migration）

- **內容**：`ed1c55e2`（README「2026-10-31 關於頁新增」）：六大領域改成點開看說明（一次開一項，打開時六圈其他五圈淡掉）；首屏介紹的「近三十年來」與第一章標題依台北今年換算，第一章改「走到今年，是第 30 年。」；沿革尾端加「看常春藤 30 週年」，跟著後台 30 週年開關。只動 web/ 與測試，沒動後端、fixture、後台。
- **提交**：worktree `about-content-20261031`（從 origin/main `9c4783ec`，rebase 到 `8dbc2085`、再到 `9e6fcf3a`，README 衝突兩段都保留）。驗證：
  - web typecheck 通過，單元測試 111 檔 1355 全過。
  - 本機 stack（`npm run e2e:build`＋a11y、hydration、editor-live-preview、media、anniversary-toggle，測試庫 `ivy_website_e2e_aboutcontent_test`，跑完已刪）56 項全過；`anniversary-toggle.spec.ts` 新增關於頁的連結檢查。
  - 使用者說「上線」後推 main；第一次被拒（#59 剛併入），rebase 後第二次推上（fast-forward）。推之前 #59 的 run 41259882711 已部署完，沒有取代進行中的部署。
- **CI**：main run 41319430332 全綠（含 E2E），Deploy success（15:05–15:18 UTC）。
- **線上驗證**（只發 GET，遙測與分析攔下）：
  - `/release.json` base_commit `ed1c55e2`、created_at `2026-11-01T15:12:28Z`；`/about` 200。
  - SSR HTML：第一章標題「走到今年，／是第 30 年。」、首屏介紹仍是「近三十年來」（2026 年）、6 個 `details` 預設都沒打開且說明文字在 HTML 裡、沿革尾端有 `/anniversary` 連結。
  - Playwright 1440、768、390、352：同一時間只開一項、沒有橫向捲動、桌機連結對準中軸線；1440 與 390 點開時五圈淡掉、關掉後恢復、Enter 可打開。
- **未驗**：Safari／iOS 實機。

## 2026-11-01 npm audit 閘門改成逐則放行（CI 設定，沒有 migration；PR 尚未併入）

- **為什麼**：10-31 新公告讓 web 的 `npm audit --omit=dev --audit-level=moderate` 失敗。PR #58（前台 QA 四項修正，`8dbc2085`）10-31 04:29 UTC 併入 main，run 41168780112 的 Frontend (web) 在「Audit runtime npm dependencies」失敗，typecheck／單元測試／build 都被跳過，Deploy 沒有跑，正式站維持 `9be4b9f6`（`/release.json` 實查）。同一份 lockfile 在本機同樣失敗，不是 PR 內容造成。
- **公告**：web 共 7 則（6 則 moderate、1 則 low），沒有非破壞性修正版：
  - `nuxt` 4.6.0–4.6.2 的 GHSA-9v7c-q64q-vv33（dot segment 繞過 `server/middleware` 與 routeRules，唯一會跑在正式環境的一則）、`@nuxt/vite-builder` 三則 dev server 公告（GHSA-3xf4-9g3c-4h4w、GHSA-x287-wcfc-q46c、GHSA-648h-gw55-m2g7）。**nuxt 4.6.3 修正這四則**，但升上去後 `npm audit` 仍失敗：
  - nitropack 建置鏈上的 `glob`（GHSA-3g3m-2fjr-6pw4）、`minimatch`（GHSA-g3hv-75wg-m249）與 low 的 `deepmerge`（GHSA-gcqx-w48m-w2h4）沒有修正版，npm 建議的 `--force` 是降到 nuxt 4.1.3（破壞性變更）。
- **做法**（使用者 11-01 選「暫時放寬」）：`deploy/npm_audit_gate.py` ＋ `deploy/npm-audit-allowlist.json`，workflow 的 audit 步驟改呼叫它。6 則 moderate 逐則登記原因，**到期日 2026-11-30**，到期閘門會自己失敗；清單以外的公告、`npm audit` 輸出不是 JSON、專案不符（admin 不能借用 web 的放行）都照舊擋下。low 的 deepmerge 本來就不擋（`--audit-level=moderate`）。
- **不影響的依據**（逐則寫在清單的 `reason`）：
  - glob、minimatch、deepmerge 只在 nitropack 建置工具鏈；`deploy/web.Dockerfile` 最後一階只複製 `.output`，本機 build 的 `.output/server` 沒有這三個套件。
  - 三則 Vite dev server 公告只影響 `nuxt dev`，正式環境跑 `node .output/server/index.mjs`。
  - GHSA-9v7c：`server/middleware/preview-headers.ts` 與 routeRules 只設快取、robots、referrer 標頭與 `/campuses` 301，沒有授權靠它們（`/api/site-fixture` 在 handler 內自己驗 session）；繞過的結果只是手工組的請求少幾個標頭，頁面不含個資。
- **之後**：升 nuxt 4.6.3 另開 PR（可把清單縮成 glob、minimatch 兩則）；nitropack 出修正版後清單整個刪掉。本機驗證：`python3 -m unittest discover -s deploy/tests` 48 項過（新增 23 項）；web 與 admin 現場跑閘門都通過，從 repo 根目錄、`deploy/` 執行也一樣（閘門自己切到專案目錄）。獨立審查（另一位 agent 讀 diff 並在本機 production build 實測 dot segment 繞過）後補強：severity 只有 info／low 略過、未知值一律擋；npm 輸出不是 auditReportVersion 2 或 exit 1 卻解析不到公告就失敗；清單不得重複、到期日最多 90 天、剩 14 天內印 `::warning::`；`--project` 限 web／admin。**部署還沒發生**，併入 main 後由 CI 一併部署 #58，屆時在這裡補 run 與 release。

## 2026-10-30 關於頁細修＋joserfc 安全更新（main CI 部署，沒有 migration）

- **內容**：
  - `d625879c`（README「2026-10-30 關於頁再一輪細修」）：全人教育 900px 以下的多餘間距、手機沿革卡紙左緣不齊、沿革卡紙拿掉重複的年份貼紙與校名。
  - `9be4b9f6`：`joserfc` 1.7.5 → 1.7.7（CVE-2026-119284，authlib 的依賴，Google／LINE 登入用），只改 `backend/uv.lock`。
- **提交**：worktree `about-polish-20261030`（從 origin/main `8f64a667`，快轉到 `76979dc7`）。驗證：
  - web typecheck 通過，單元測試 110 檔 1332 全過；後台 `aboutPage.test.ts` 20 項過。
  - 本機 stack（`npm run e2e:build`＋a11y、hydration、editor-live-preview、media 四檔，測試庫 `ivy_website_e2e_aboutpolish_test`，跑完已刪）54 項全過。
  - joserfc：本機 `pip-audit@2.10.1` 無漏洞；登入相關後端測試 8 檔 197 項全過（測試庫 `ivy_website_aboutpolish_test`，跑完已刪）。
  - 使用者說「上線」後推 main（fast-forward，兩次）。
- **CI**：
  - 第一次推 `d625879c`：main run 41082107006 的 Backend 1/3 在「Audit runtime Python dependencies」被 pip-audit 擋下（`joserfc 1.7.5`，CVE-2026-119284，當天新公布），Deploy skipped，正式站維持 `8f64a667`。其他 job 全綠。
  - 第二次推 `9be4b9f6`：main run 41084603476 全綠（含 E2E），Deploy success。
- **線上驗證**（只發 GET，遙測攔下）：
  - `/release.json` base_commit `9be4b9f6`、created_at `2026-10-30T15:58:49Z`；health 200。
  - `/about` 沒有 `abh-tag`；Playwright 量 1440、1024、768、390、352：四章編號到標題都是 16px、標題到下一段 18–24px（手機第一章 17–19 是大標兩行的字距差）；700px 以下五張卡紙左緣都在 54px；頁高 390 寬 8.8、1440 寬 6.4 個畫面。
- **未驗**：Safari／iOS 實機；正式站 Google／LINE 實際登入往返（測試已涵蓋 authlib 流程）。

## 2026-10-30 常春藤環境頁換成木頭積木版（main CI 部署，沒有 migration）

- **內容**：`8f64a667`（README「2026-10-30 常春藤環境頁換成木頭積木版」、DESIGN.md 最上面一節）。比稿選 D2：照片裝在積木形狀裡、彩虹疊疊樂首屏、校園環境圓點小路、餐點水平時間軸；拿掉 Rough.js 手繪層、GSAP 小腳印、蠟筆塗鴉、照片圖說與便條；字型沿用圓體並重切分片（約 700 個字型檔換雜湊）；後台常春藤環境頁不列官網不顯示的七欄（資料保留）。正式站內容沒換過這頁照片，部署即生效。
- **提交**：worktree `env-blocks-20261030`（從 origin/main `d00ba65a`，rebase 到 `6ccc368c`）。驗證：
  - web typecheck 通過，單元測試 110 檔 1332 全過；後台 typecheck 通過，167 檔 3218 全過。
  - 本機 stack（`npm run e2e:build`＋`test:e2e:stack`，測試庫 `ivy_website_e2e_envblocks_test`，跑完已刪）156 項全過。
  - 使用者說「上線」後推 main（fast-forward）。
- **CI**：main run 41075941786 全綠（含 E2E），Deploy success（15:01:26–15:07:04Z）。
- **線上驗證**（只發 GET，遙測攔下）：
  - `/release.json` base_commit `8f64a667`、created_at `2026-10-30T15:01:56Z`；health `status: ok`、`fixture_enabled: false`。
  - `/environment` 200：五道彩虹拱、圓點小路、時間軸、`tour-tab-yihua`、`section.renv-section.renv-tour` 都在；`data-rough`、`renv-doodle`、`renv-note` 都是 0。
  - Playwright 桌機 1440、手機 390：沒有橫向捲動；圓點小路捲完全亮（283／192 顆）；標題字型是 Chiron GoRound TC。
- **未驗**：Safari／iOS 實機；後台登入後的環境頁編輯與預覽（stack 已跑過「改首屏大標、預覽即時換字」）。

## 2026-10-30 關於頁換成 H 版（main CI 部署，沒有 migration）

- **內容**：`05e08427`（README「2026-10-30 關於頁換版：H『原版風格×四季結構』」）。桌機立體書與手機卡紙疊換成一套排法；拿掉五所校園結尾；家長章標題「孩子的進步，家長看得見。」寫在程式裡；web 拿掉 `motion` 依賴。
- **提交**：worktree `about-h-20261030`（從 origin/main `c4c0a1ab`）。驗證：
  - web typecheck 通過，單元測試 1349 全過；後台 about／preview 54 項全過。
  - 本機 stack 跑了 a11y、hydration、editor-live-preview、media。第一次 a11y 抓到仁武卡紙對比，修正後全過。
  - 使用者說「推 main」後，由使用者推上（fast-forward）。
- **CI**：main run 41032196496 全綠（含 E2E），Deploy success（09:22:41–09:27:00Z）。
- **線上驗證**（只發 GET，遙測攔下）：
  - `/release.json` base_commit `05e08427`、created_at `2026-10-30T09:23:09Z`；health `status: ok`、`fixture_enabled: false`。
  - `/about` 用 Playwright 看了桌機 1440、手機 390：新版 `main.abh` 在，舊的 `.abk`／`.ams`／`#campuses` 都不在；首屏四章索引與家長章標題正確；首屏照片是 4:3；沒有橫向捲動；console 只有被攔下的遙測請求。
- **未驗**：iOS 實機；後台登入後的關於頁預覽。

## 2026-10-30 環境頁遊樂區、操作教具、戶外廣場、安全角落換照片（main CI 部署，沒有 migration）

- **內容**：`0c3a8864`（README「2026-10-30 環境頁校園環境換四張有孩子的照片」）。遊樂區大圖、多樣操作教具、戶外廣場（明華校）、安全角落設計換成有孩子的照片（義華 NAS 三張、園方雲端明華外師戶外課一張），便條「溜滑梯」移到右下、四處箭頭重新對位；檔名不變，正式站後台這幾個位置沒換過照片，部署即生效。
- **提交**：worktree `env-photos3-20261030`（從 origin/main `3441c181`），web typecheck＋單元 1385 全過；本機 `test:e2e:stack` 156 全過；使用者說「上線」後推 main（fast-forward）。
- **CI**：main run 41019846128 全綠（含 E2E），Deploy success（07:30:46–07:34:27Z）。
- **線上驗證**（只發 GET，遙測攔下）：`/release.json` base_commit `0c3a8864`、created_at `2026-10-30T07:31:11Z`；health `status: ok`、`fixture_enabled: false`。`/environment` 200，四張新雜湊各出現 4 次、舊雜湊 0 次，新替代文字與遊樂區箭頭座標都在；新圖檔 200 `image/webp`；Playwright 截桌機／手機，箭頭指在溜滑梯、跑步的女孩、軟墊牆上。
- **待園方**：照顧大圖（鈴鼓）、健康把關、定時消毒、乾淨溫馨的教室，NAS 與雲端都沒有更好的照片，要補拍。

## 2026-10-30 前台拿掉沒有意義或重複的文字（main CI 部署，沒有 migration）

- **內容**：`fc3a5dfd`（README「2026-10-30 前台拿掉沒有意義或重複的字」）。首頁、關於、特色教學、環境、入學、消息、預約、404 拿掉眉標、念清單的引言、英文小字、操作說明、口號圖說與署名；後台可改的欄位由 `publicCopy` 只換一字不差的原文，正式站後台內容不必動。
- **提交**：worktree `web-copy-distill-20261030`（從 origin/main `041eee82`，推前 rebase 到 `8a502a18`），web typecheck＋單元 1385 全過；本機 `test:e2e:stack` 156 項 155 過，`admissions-withdraw`（後台招生統計手機寬 400>390）單獨重跑通過，這次沒動 admin／backend；使用者要求後推 main（fast-forward）。
- **CI**：main run 41008989706 全綠，Deploy success（05:39:18–05:43:03Z）。
- **線上驗證**（只發 GET，非 GET 全部攔下）：`/release.json` base_commit `fc3a5dfd`、created_at `2026-10-30T05:39:45Z`；health `status: ok`、`fixture_enabled: false`。八頁（`/`、`/about`、`/curriculum`、`/environment`、`/admission`、`/news`、`/visit`、`/visit/yihua`）皆 200，拿掉的 30 組字串 0 次（入學頁只剩印章環狀字「常春藤幼兒園・入學護照」，是圖案不是眉標）；保留的「把每個孩子，放在心上」「各校、各班作息略有不同」「還可以看看這幾頁」「9 月 2 日到隔年 9 月 1 日出生為同一屆」都在。
- **待使用者**：正式站最新消息有一則義華校 10-24「test／讚」，看起來是測試資料，要在後台刪。

## 2026-10-30 環境頁照顧三張、義華校園探索兩張換成義華 NAS 照片（main CI 部署，沒有 migration）

- **內容**：`bb32e879`（README「2026-10-30 環境頁照顧三張、義華校園探索兩張換成義華 NAS 照片」）。`env-care-meal`／`env-care-clothes`／`env-care-comfort` 換掉戴口罩的舊照（1600×1200）；義華校園探索 `campus`／`classroom` 換掉 960px 舊照（1600×1000），正式站後台場景代號不變，換檔即生效。
- **提交**：worktree `yihua-nas-photos2-20261030`（從 origin/main `041eee82`），web typecheck＋單元 1385、後端 `test_media_slots.py`＋`test_content_rules.py` 34、本機 `test:e2e:stack` 156 全過；使用者要求後推 main（fast-forward）。
- **CI**：main run 41002072076 全綠，Deploy success（04:24:06–04:28:14Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `bb32e879`、created_at `2026-10-30T04:24:35Z`；health `status: ok`、`fixture_enabled: false`。`/environment` 伺服器 HTML 有三段新替代文字與 `campus-ead876867cb6`、`classroom-82d5b983af61`；舊替代文字與舊 campus 雜湊 0；五張 800w 衍生檔皆 200。

## 2026-10-30 特色教學換義華 NAS 照片、加地板畫與放風箏寬幅照（main CI 部署，沒有 migration）

- **內容**：`31c23345`（README「2026-10-30 特色教學換兩張、加兩張寬幅照片」）。`cur-daily-materials`、`cur-daily-art` 換成義華校 NAS 的積木課與剪紙（1600×1000）；03 美術館結尾加 `cur-floor-painting`、04 五件事結尾加 `cur-kite`。正式站沒有特色教學頁的後台內容，用內建照片。
- **提交**：worktree `yihua-nas-photos-20261030`（從 origin/main `055d857c`），web typecheck＋單元 1383、本機 `test:e2e:stack` 156 全過；使用者要求後推 main（fast-forward）。
- **CI**：main run 40998428398 全綠，Deploy success（03:44:24–03:48:26Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `31c23345`、created_at `2026-10-30T03:44:49Z`、service `web+api`；health `status: ok`、`fixture_enabled: false`。`/curriculum` 伺服器 HTML 有四張新圖的雜湊檔（800w 皆 200）、兩段新替代文字與兩段圖說；舊替代文字 0。

## 2026-10-30 特色教學統整課程與大肌肉時間換照片（main CI 部署，沒有 migration）

- **內容**：`b00f31ef`（README「2026-10-30 特色教學再換兩張」）。`cur-integrated` 換成幼幼班感統區爬彩虹拱橋（4:5 位置 36%）、`cur-daily-motor` 換成足球賽搶球（1600×1000）；五件事署名改「介紹：義華校；照片：義華校與各校活動」。正式站沒有特色教學頁的後台內容，用內建照片與 fixture 原文。
- **提交**：worktree `photo-refresh2-20261030`（從 origin/main `c5afe9c0`），web typecheck＋單元 1383、admin `curriculumPage.test.ts` 16、本機 `test:e2e:stack` 156 全過；使用者要求後推 main（fast-forward）。
- **CI**：main run 40992706173 全綠，Deploy success（02:43:56–02:47:31Z）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `b00f31ef`、created_at `2026-10-30T02:44:24Z`、service `web+api`；health `status: ok`、`fixture_enabled: false`。`/curriculum` 伺服器 HTML 有 `cur-integrated-d4a559b5d3e0`、`cur-daily-motor-5db2914cccb6`、兩段新替代文字與新署名；舊署名「照片與介紹：義華校」與舊替代文字 0。

## 2026-10-30 前台 9 處照片換成園方雲端的活動照（main CI 部署，沒有 migration）

- **內容**：`caa98966`（README「2026-10-30 前台照片換成園方雲端的活動照」）。孩子的一天六張（新代號 `day-rest`）、特色教學多元文化與課程活動、關於頁後排小卡與預約頁歡迎照（`about-curious`），入學頁首圖與新生準備縮圖共用；替代文字、入學頁首圖圖說、孩子的一天署名（「照片：各校日常」）一起改。正式站後台這些位置的 photo 都是 null，用內建照片，不必動後台。
- **提交**：worktree `photo-refresh-20261030`（從 origin/main `aa60f2d8`），提交後 rebase 到另一個 session 剛推的 `e43cb1e6`（首屏全明華 13 鏡），只有 README 頂部衝突、兩段都留。推前本機重跑 web typecheck＋單元 1383、後端素材相關 36 項，`test:e2e:stack` 156 項全過；使用者要求後推 main（fast-forward）。
- **CI**：main run 40986074045 全綠（排在 `e43cb1e6` 的 run 40985185850 後面，兩個都 success），Deploy success（01:39:50–01:43:54Z）。
- **線上驗證**（只發 GET、擋 telemetry）：`/release.json` base_commit `caa98966`、created_at `2026-10-30T01:40:17Z`、service `web+api`；`/api/website/v1/health` `status: ok`、`fixture_enabled: false`。伺服器 HTML：首頁六張 `day-*` 新雜湊（含 `day-rest-8011418a7ecd`）、入學頁 `day-hello／lunch／home` 新雜湊與「牽起好朋友的手」、特色教學 `cur-multicultural-167b1d2d1846`／`cur-activities-8e1c6b91fead`、關於頁與預約頁 `about-curious-bef30fd859ff`；「照片：各校日常」出現、「照片：義華校日常」0。Playwright 桌機截圖拍立得與入學頁首圖已是新照片。

## 2026-10-30 後端測試提速與不穩定測試修正（main CI 部署，沒有 migration）

- **內容**：`7e597d48`（PR #56 squash，README「2026-10-29 後端測試提速與不穩定測試修正」）。只動測試與 CI：`backend/tests/route_cache.py` 讓預約 router 進路由快取、新增 `tests/test_route_cache.py`；`test_admissions_potential_api.py` 改成逐一比對回應數值（就是 10-29 run 40904623394 偶發失敗的那支）；`website.yml` 後端與 E2E 的拋棄式 PostgreSQL 設 `POSTGRES_HOST_AUTH_METHOD: trust`；CLAUDE.md 更正 `tests/e2e` 已在 CI 跑。正式站的 web、admin、backend 程式與 `046198c` 相同。
- **提交**：分支 `feature/test-speed-fixes-20261029`，PR #56 CI（run 40976101409）全綠後使用者要求併入 main，以 squash 合併（REST，帶 head sha 防呆）。合併前 Codex review 對 `2252937` 完成、沒有意見。
- **CI**：main run 40978921213 全綠，Deploy success（312 秒）。後端三組 pytest 251／331／257 秒（PR 那次 229／307／252 秒；main 前四次每次最慢那組 440–524 秒）。
- **線上驗證**（只發 GET）：`/release.json` base_commit `7e597d48`、created_at `2026-10-30T00:26:15Z`、service `web+api`；`/api/website/v1/health` `status: ok`、`environment: production`、`fixture_enabled: false`。

## 2026-10-29 改回視覺方向 B 之前的版本（main CI 部署，沒有 migration）

- **內容**：`2bcce4c8`（README「2026-10-29 改回視覺方向 B 之前的版本」）revert `3c93176a`。web、admin、tests、backend 與 `256d5cc1`（＝已上線的 `6d7b01e3`）逐字相同；後台六個欄位恢復顯示。B 的程式留在 `3c93176a` 與分支 `feature/visual-b-20261029`。
- **提交**：使用者看過上線的 B 後要求「先改回本來的版本」。從 origin/main `28fc62b3` 開 worktree `revert-visual-b-20261029`，`git revert 3c93176a`，由使用者 `!` 推 main（fast-forward）。推前沒重跑本機測試：程式樹與已通過 CI 的 `6d7b01e3` 相同。
- **CI**：main run 40904623394。第一次 Backend（1/3）`test_admissions_potential_api.py::test_potential_never_returns_the_band_shares` 偶發失敗、Deploy skipped：測試檢查比例數字前 6 碼「0.0112」不在回應字串裡，剛好撞到時間戳記微秒「.011231」，與這次改動無關。`gh run rerun 40904623394 --failed` 第二次全綠，Deploy success。
- **線上驗證**：
  - `/release.json` base_commit `2bcce4c8`、created `2026-10-29T16:30:33Z`；`/api/website/v1/health` `status: ok`。
  - 伺服器輸出 HTML：首頁 `belief-watermark`／`belief-since`、預約頁 `visit-ghost`、入學頁 `ap-passport`／`ap-cover-mark`／`ap-runhead`、課程頁英文眉標、環境頁 `renv-box`／`renv-trail-hint` 都回來；B 的 `ivy-kicker`／`ivy-photo`／`ivy-blob-no`／`ivy-kid-frame`／`ivy-kid-paper` 全部 0。
  - Playwright（只發 GET，telemetry 與非 GET 全擋）截圖：預約頁薄荷帶與淡字、入學頁護照封面已恢復。

## 2026-10-29 視覺方向 B「兩個世界＋共用文具」（main CI 部署，沒有 migration）

- **內容**：`3c93176a`（README「2026-10-29 視覺方向 B」、DESIGN.md 最上面一節）。
  - 新增全站 `stationery.css`＋tokens 第 16 節（白框相片、「編號＋中文」章節頭、顏料團編號、色紙框＋紙膠帶、點格紙；圓角 3／12／999px、陰影一種）。
  - 品牌頁（首頁、關於、入學、預約、消息）米白紙＋白框相片：拿掉首頁薄荷底、浮水印與「的一天」接力淡入，預約頁薄荷帶與淡字，入學頁護照封面、防偽細紋、頁眉頁碼；關於頁立體書保留只換白框與奶油桌面；頁尾奶油色。
  - 孩子頁（特色教學、常春藤環境）共用點格紙與顏料團章節頭；特色教學照片改色紙框；環境頁標題回 LINE Seed，拿掉看完打勾與三句提示。
  - 英文小字只留頁尾品牌名；後台不列六個官網不再顯示的欄位（資料保留、契約不變）。
  - 只動 web、admin 與測試，沒有新環境變數。
- **提交**：使用者看完比稿 A／B 選 B 後要求部署。從 origin/main `256d5cc1` 開 sparse worktree `visual-b-20261029`，由使用者 `!` 推 main（fast-forward `256d5cc1..3c93176a`）。
- **推送前閘門**（本機，Node 22.23.2）：
  - web `typecheck` 0 錯、`test:unit` 111 檔 1373 passed；admin `typecheck` 0 錯、vitest 167 檔 3218 passed。
  - `bash tests/stack/build.sh` 成功；stack e2e 整套 156 項 155 過，1 項是孩子的一天後台欄位改名（「小標（中文）」→「小標」），修正測試後單獨重跑該支 14 passed；公開站 e2e 34 passed（6 skipped）。獨立測試庫。
  - fixture dev server 上 Playwright 拍七頁桌機 1440／手機 390；首頁關於區逐 300px 捲動確認簾幕節奏（尾段留白 42svh）。
- **CI**：main run 40900281892（`3c93176a`）。Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（15:28:39Z → 15:33:48Z）全部 success。
- **線上驗證**：
  - `/release.json` base_commit `3c93176a`、created `2026-10-29T15:29:05Z`；`/api/website/v1/health` `status: ok`。
  - `/`、`/about`、`/curriculum`、`/environment`、`/admission`、`/news`、`/visit`、`/visit/yihua`、`/admin/` 200。
  - Playwright（只發 GET，telemetry 與非 GET 全擋）1440 與 390：stationery.css 已載入；浮水印、SINCE 1997、預約淡字、護照封面底色、防偽細紋、環境頁打勾方框與小腳印提示、五校英文校名都是 0；特色教學色紙框 21 個、顏料團編號 8 個，環境頁顏料團 8 個；h1–h3 全是 LINE Seed（五校校名照舊明體）；沒有橫向溢出、沒有頁面錯誤。

## 2026-10-29 前台評析修正：預約步驟進網址、來電校區卡片直接撥號（main CI 部署，沒有 migration）

- **內容**：`6d7b01e3`（README「2026-10-29 前台 UI/UX 評析修正」）。
  - 預約頁合成 `pages/visit/[[key]].vue`，下一步換到 `/visit/<校>`、更換校區回 `/visit`，填到一半的資料暫存在分頁。
  - 暫停或來電的校區在選校卡直接給撥號膠囊。
  - 選單五校連到 `/?campus=<校>#campuses`，首頁章節攔截遇到帶不同 query 的連結不攔。
  - 選單不顯示「待提供」；孩子的一天、特色教學、環境頁的原型來源說明換成署名。
  - 月曆錯誤只標一顆；手機選日期後把場次捲進畫面；關於頁手機分頁字級下限 12px；預約頁補描述、分享圖、canonical（照舊 noindex）。
  - 只動 web，沒有新環境變數。
- **提交**：使用者看完評析挑 8 條後要求部署。從 origin/main `3fec1f9d` 開 sparse worktree `web-ux-fixes-20261029`，提交後重接到 `602a2b0d`（README 頂部衝突，新段落放上面），由使用者 `!` 推 main（fast-forward）。
- **推送前閘門**（本機，Node 22.23.2）：
  - web `typecheck` 0 錯、`test:unit` 113 檔 1383 passed（重接後重跑）。
  - `bash tests/stack/build.sh` 成功。
  - stack e2e 預約相關 7 支 32 passed、公開站 e2e public-site＋legacy-routes 10 passed（獨立測試庫，已刪）。
  - fixture dev server＋假 API 上 Playwright 驗 390／1440 的預約流程、選單、月曆、關於頁四種寬度。
- **CI**：main run 40883612242（`6d7b01e3`），排在 602a2b0d 的 run 後面。Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（13:59:45Z → 14:04:21Z）全部 success。
- **線上驗證**：
  - `/release.json` base_commit `6d7b01e3`、created `2026-10-29T14:00:28Z`；`/api/website/v1/health` `status: ok`。
  - `/`、`/visit`、`/visit/yihua`、`/about`、`/curriculum`、`/environment`、`/news`、`/admin/` 200，`/visit/nope` 404。
  - `/visit/yihua` 標題「預約參觀義華校｜常春藤教育機構」、有描述與 canonical。
  - Playwright（只發 GET，telemetry 與非 GET 全擋，沒送出預約），390 與 1440 都過：
    - 選校卡四校給撥號、號碼取五校介紹的電話。
    - 下一步換到 `/visit/yihua`，重新整理資料還在，上一頁回選校。
    - 空送出月曆只標一顆。
  - 選單五校是連結、點明華到首頁明華、沒有「待提供」；`/about` 390／360 分頁 13／12px；三頁來源說明已換成署名（正式站後台內容是原文，替換生效）。
- **待園方**：後台「預約設定」四校說明仍是「線上預約即將開放，歡迎來電洽詢。」。
- **沒驗證**：iOS／Android 實機、Safari／WebKit；真的送出預約（只在本機假 API 測過成功後清暫存、上一頁收起結果）。
- **回退**：切回上一版映像即可，沒有資料相依。sessionStorage 暫存只在瀏覽器分頁內。

## 2026-10-30 首屏影片改成全明華 13 鏡（main CI 部署，沒有 migration）

- **內容**：`e43cb1e6`（README「2026-10-30 首屏影片改成全明華 13 鏡」）。比稿選 C：從〈快樂城堡〉挑 13 鏡、11.73 秒，不再用舊片；色調照原片。開場老師擁抱改從 3.02 秒起，封面、衍生圖（`dbbf70b7f134` → `100a072566f2`）與分享圖重做，分享圖加 `OG_CENTERING`；替代文字改「常春藤的老師抱住孩子們、大家笑成一團的校園影片畫面」。交付檔：桌機 AV1 3,833,753／H.264 6,233,075、手機 AV1 1,522,571／H.264 2,213,951 bytes。只動 web 素材、fixture 文字與圖片腳本，沒有新環境變數。
- **提交**：使用者看過 Desktop 比稿頁（`design/hero-mix-20261029/more.html`）選 C，由使用者 `!` 推 main（fast-forward，接在 `aa60f2d8` 後）。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck` 0 錯、`test:unit` 1383 passed；後端 `test_media_slots.py` 21 passed（獨立測試庫，已刪）；四支交付檔解碼 0 錯誤、352 格、標記 `tv／bt709／iec61966-2-1／bt709`；Chrome 原尺寸播放對沒標記的原片 13 格平均差 H.264 1.44/255、AV1 2.01；fixture dev server 白字對比導覽 4.62–4.67、手機頁首 4.79（第二版 4.94／5.04）。
- **CI**：main run 40985185850（`e43cb1e6`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（01:25:06Z → 01:29:26Z）全部 success。
- **線上驗證**：`/release.json` base_commit `e43cb1e6`、created `2026-10-30T01:25:35Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200。新四支影片、`campus-run-36ab9cc62580.mp4`、新封面衍生圖 200，第二版影片與舊衍生圖 404；首頁 HTML 引用 `100a072566f2` 三種寬度、`og:image:alt` 是新替代文字，分享圖與 repo 逐位元相同。Playwright：Chrome 1440 播 AV1、390 手機模擬播 H.264，11.73 秒、在播放；正式站檔對原片平均差 H.264 1.44、AV1 2.01；telemetry 回 204 時 console 0 錯誤。
- **沒驗證**：iOS／Android 實機、Safari／WebKit。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-29 首屏影片第二版：色調以明華原片為準（main CI 部署，沒有 migration）

- **內容**：`602a2b0d`（README「2026-10-29 首屏影片第二版：色調以明華原片為準」）。明華六鏡不再套 10-24 提亮調色，改燒原片在 Mac 螢幕上的樣子（`screen-17.cube`）再標 sRGB；舊開場、結尾兩鏡用 `match.py` 往明華拉。開場鏡頭重調色，封面 `hero-campus-restored-v1-still` 衍生圖 `a8cdc5a3b16c` → `dbbf70b7f134`、分享圖重做。交付檔：桌機 AV1 3,527,337／H.264 5,703,562、手機 AV1 1,369,502／H.264 2,037,000 bytes。只動 web 素材，沒有新環境變數。
- **提交**：使用者要求「以明華那支影片的色調為準」，看過本機對照頁後由使用者 `!` 推 main（fast-forward，接在 `222f50ac` 後）。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck` 0 錯、`test:unit` 112 檔 1366 passed；四支交付檔解碼 0 錯誤、276 格、標記 `tv／bt709／iec61966-2-1／bt709`；Chrome 原尺寸播放對沒標記的原片（同裁切）平均差 H.264 1.51/255、AV1 2.14（第一版 20.13）；fixture dev server 白字對比 1440／1280／1024 導覽 4.94–4.95、手機頁首 5.04。
- **CI**：main run 40883174308（`602a2b0d`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（13:44:01Z → 13:49:58Z）全部 success。
- **線上驗證**：`/release.json` base_commit `602a2b0d`、created `2026-10-29T13:44:33Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200。新四支影片、`campus-run-36ab9cc62580.mp4`、新封面衍生圖 200，第一版影片與舊衍生圖 404；首頁 HTML 引用 `dbbf70b7f134` 三種寬度。Playwright：Chrome 1440 播 AV1、390 手機模擬播 H.264，9.2 秒、在播放；正式站檔對原片平均差 H.264 1.51、AV1 2.14（同本機）。中止 telemetry 時有一筆 `ERR_FAILED`，改回 204 後 console 0 錯誤。
- **沒驗證**：iOS／Android 實機、Safari／WebKit。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-29 首屏影片換成舊片＋明華〈快樂城堡〉混剪、升 authlib／dnspython（main CI 部署，沒有 migration）

- **內容**：`b4b87b46`（README「2026-10-29 首屏影片換成舊片＋明華〈快樂城堡〉混剪」）。首屏改成舊第 1、3 鏡＋明華六鏡（9.2 秒），同一套 grade.py 調色與 BT.709／sRGB 標記，AV1＋H.264（桌機 3,802,336／5,975,099、手機 1,432,074／2,082,404 bytes）；第一鏡逐格相同、封面不換。消息「一起跑向前」改讀 `campus-run`（10-24 舊首屏手機檔原樣複製）。`3fec1f9d`：backend `uv.lock` 升 authlib 1.8.0 → 1.9.1、dnspython 2.8.0 → 2.9.0。
- **為什麼有第二個提交**：第一次 main run 40833464107 只有 Backend（1/3）的 Audit runtime Python dependencies 紅（10-29 新公告 authlib 六個、dnspython 一個 CVE），Deploy skipped，正式站停在 `34b3902f`。兩個修正版都發布兩週以上。
- **提交**：使用者選比稿 B 後要求部署。從 origin/main 開 sparse worktree `hero-mix-minghua-20261029`；auto 模式擋 push main，兩次都由使用者 `!` 推（fast-forward）。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck` 0 錯、`test:unit` 112 檔 1366 passed；fixture dev server 實際播放停格量白字對比，1440／1280／1024 與 390 頁首都不低於正式站現行片；依賴修正後 Google／LINE OAuth 與登入測試 166 passed（獨立測試庫 `ivy_website_test_heromix`，已刪）、`pip-audit@2.10.1` 無已知漏洞。沒在本機跑 stack e2e。
- **CI**：main run 40835154895（`3fec1f9d`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（07:33:29Z → 07:37:47Z）全部 success。
- **線上驗證**：`/release.json` base_commit `3fec1f9d`、created `2026-10-29T07:33:57Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200。新四支與 `campus-run-36ab9cc62580.mp4` 200、舊 `hero-desktop-0dd0185c5b15.mp4` 404；線上 AV1 與 repo 逐位元相同、標記 `tv／bt709／iec61966-2-1／bt709`；首頁 JS 引用 `campus-run`。Playwright（擋 telemetry）：Chrome 1440 播 AV1、390 手機模擬播 H.264，長度 9.2 秒、在播放。
- **沒驗證**：iOS／Android 實機、WebKit；authlib 升版後真人 Google／LINE 登入往返（請使用者登入一次）。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-27 資安稽核修正＋前端依賴升級（main CI 部署，沒有 migration）

- **內容**：`34b3902f`（README 同日「資安稽核修正」）。修了這些：
  - 公開點擊事件 `campus_key` 限長，不是五校代碼直接 404。
  - 素材上傳在讀本文前檢查 `media.manage`。
  - 操作紀錄搜尋詞改走 `X-Ivy-Search` header。
  - 家長改資料每案每日上限在鎖內重數。
  - 密碼錯誤路徑補到 50 ms 下限。
  - web 升 nuxt 4.6.2、vue 3.5.44、vitest 4、happy-dom 21，undici／serialize-javascript 用 overrides。
  - admin 升 vite 8.3.5、vitest 4.1.12。
  - CI 前端 job 加 `npm audit --omit=dev`。
- **提交**：使用者要求「都幫我處理」後要求部署。從 origin/main `cba9f0a0` 開 sparse worktree `security-fixes-20261027`，期間 main 沒前進，使用者以 `!` 推上 main。
- **推送前閘門**（本機，Node 22.23.2）：
  - 後端全套 4731 passed、1 skipped。
  - web：typecheck、1365 passed、`nuxt build`。admin：typecheck、全套、build。`contract:check` 一致。
  - stack e2e：143 passed、13 failed，都是 load 18 下的逾時；那 3 個 spec 單獨重跑 39 passed。兩個測試庫都已刪。
- **CI**：main run 40470314070（`34b3902f`）。Frontend web／admin（含新加的 npm audit）、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **線上驗證**：
  - `/release.json` 的 base_commit 是 `34b3902f`，created `2026-10-27T08:06:54Z`。
  - `/api/website/v1/health` 回 `status: ok`；`/`、`/about`、`/visit`、`/admin/` 都是 200。
  - 公開點擊事件送 NUL 校區回 404（不是 500）；未登入上傳素材回 401。
  - 線上 `AuditView-*.js` 不再把 `q` append 進網址。
- **沒驗證**：登入後台實際操作（唯讀帳號上傳得到 403、操作紀錄搜尋）。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-25 關於頁手機版改成卡紙疊起來（main CI 部署，沒有 migration）

- **內容**：`30f7230a`（README 同日「關於頁手機版改成卡紙疊起來」）。900px 以下的 /about 由上翻畫冊改成一章一張卡紙，讀到底下一張疊上來；封面底下露出整疊分頁（目次）、讀進去後頂端資料夾分頁；紀念章在章名旁、讀到哪一校翻到哪一年。上翻畫冊與高雄地圖產生器、資料一併刪除。桌機立體書不變。
- **提交**：使用者看過比稿（`design/about-redesign-directions-20261025/`，Desktop 工作區）選手機 A 第二版、拿掉地圖後要求實作並部署。從 origin/main `59fc1b2d` 開 sparse worktree `about-mobile-sheets-20261025`，期間 main 沒前進，使用者以 `!` 快轉推上 main。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck` 0 錯、`test:website` 112 檔 1365 passed、`nuxt build`；stack e2e 156 passed（5.9 分，獨立測試庫已刪）；`page-copy-stress.cjs /about` 減少動態與一般動態五種寬度通過；axe（WCAG 2.1 AA）390／820／減少動態無違規。
- **CI**：main run 40199936527（`30f7230a`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（14:07:05Z → 14:11:01Z）全部 success。
- **線上驗證**：`/release.json` base_commit `30f7230a`、created `2026-10-25T14:07:32Z`；`/api/website/v1/health` `status: ok`；`/`、`/about`、`/admin/` 200。Playwright（擋 `POST /api/telemetry`，不寫正式庫）390×844、375×667：`.ams is-live is-stacked`、5 張卡紙、沒有舊畫冊、頁長 7.2／8.5 個畫面、沒有橫向捲動，除了被擋的 telemetry 沒有 console 錯誤；1440×900 仍是立體書（卡紙疊隱藏）。
- **沒驗證**：iOS Safari／Android 實機（sticky＋clip-path＋svh 的組合）。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-25 孩子的一天背景影片補 sRGB 色彩標記（main CI 部署，沒有 migration）

- **內容**：`9e7aeb26`（PR #55，README 同日「孩子的一天影片補 sRGB 色彩標記」）。「孩子的一天」背景影片原本沒有色彩標記（Mac 的 Chrome／Safari 會抬亮中間調），改用 17³ 色票實測的顯示轉換（`design/day-film-color-20261025/screen-17.cube`）燒進像素再標 BT.709 原色／矩陣＋sRGB，螢幕上外觀不變；封面改取新中間檔第 0 格，開播不再跳色（封面略亮）。桌機 9,635,511、手機 7,302,624 bytes。只動素材與 `scripts/optimize-site-videos.py`，沒有新環境變數，`DayExperience.vue` 不變。
- **提交**：使用者看過本機對照頁後要求上線。PR CI（run 40190740290）全綠後 main 前進到 `1ffc885d`（前台優化複查），README 頂部衝突，合併 main（`932024b8`）兩段都保留；等 `1ffc885d` 的 main 部署（run 40191805613）完成、PR 重跑 CI（run 40191953322）全綠才 squash 合併。
- **推送前閘門**（本機，Node 22.23.2，合併 main 後）：web `typecheck` 0 錯、`test:website` 112 檔 1363 passed；後端 `test_media_slots.py` 21 passed（合併前、獨立測試庫已刪）；新檔 12 格螢幕實測與正式站平均差 1.6–2.0/255、封面接第一格 11.2 → 2.1/255。
- **CI**：main run 40193014512（`9e7aeb26`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（12:33:43Z → 12:37:58Z）全部 success。
- **線上驗證**：`/release.json` base_commit `9e7aeb26`、created `2026-10-25T12:34:08Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200。兩支影片線上檔與 repo 逐位元相同、ffprobe 為 `bt709／iec61966-2-1／bt709／tv`（手機檔第一次下載在傳輸中被截斷，重抓 `content-length` 與雜湊都對）；首頁 HTML 引用新封面 `2a6dbef88732` 四種寬度，舊檔 `day-desktop-8ab1f375be85.mp4` 404。Playwright（攔 `POST /api/telemetry`）：Chrome 1440 與 WebKit 1440 載入新桌機檔、Chrome 390 手機模擬載入新手機檔，都淡入、沒有 page error；同捲動位置同一格的 Chrome 桌機整頁截圖，上線前後平均差 0.40/255；頁面上封面接第一格（含疊層）平均差 Chrome 0.87、WebKit 0.94，沒有偏移。
- **沒驗證**：iOS／Android 實機、Firefox、Windows。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-25 前台優化複查：消息 landmark、台北日期、單則消息版面（main CI 部署，沒有 migration）

- **內容**：`1ffc885d`（README「2026-10-25 前台優化複查」）。首頁手機 `HomeStories` 根節點改 div（axe landmark-unique）；`utils/taipei-date.ts` 固定 UTC+8 取代三處 Intl 時區格式器；消息檢視器「看完整消息」焦點框改米白；只有一則消息又沒有活動時不再被拆成兩欄、主圖 `sizes` 依版面；web `styles.css` 移除 1150 斷點。content-visibility 與首頁 lazy hydration 評估後不採用（DESIGN.md「主執行緒長任務」）。
- **提交**：使用者要求部署。從 origin/main 開 sparse worktree `web-perf-20261025`，rebase 到 `099a17b8`（README 頂部衝突兩段都留）；先推 `feature/web-perf-20261025` 跑完整 CI（run 40190853784，Frontend、Backend 三組、E2E／Playwright 全 success，Deploy 依設計 skipped），再由使用者推 main（fast-forward）。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck` 0 錯、`test:unit` 112 檔 1363 passed；production build（fixture）上 axe 9 頁／尺寸 0 違規、6 頁無 hydration 警告、1150 斷點刪除前後 6 頁 × 7 寬度逐元素比 computed style 只差 1101–1150px 頁尾欄距。
- **CI**：main run 40191805613（`1ffc885d`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（12:16:40Z → 12:20:38Z）全部 success。
- **線上驗證**：`/release.json` base_commit `1ffc885d`、created `2026-10-25T12:17:01Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admission`、`/curriculum`、`/environment`、`/admin/` 200。Playwright（只發 GET、擋 telemetry）：手機首頁「最新消息」landmark 只剩一個、axe 首頁 1440／390 0 違規；「看完整消息」焦點框 `oklch(0.99 …)`；桌機首頁現在只有一則消息，feed 單欄 560px、主圖 559px、`sizes="560px"`（部署前 251px）；入學頁顯示 115 學年度；7 頁 console 無錯誤。
- **沒驗證**：iOS／Android 實機。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-25 首屏影片第二版調色、sRGB 色彩標記與 AV1（main CI 部署，沒有 migration）

- **內容**：`319cb4ab`（PR #54，README「2026-10-24 首屏影片第二版調色、色彩標記與 AV1」）。首屏影片改用每鏡 3D LUT 調色（取代 10-20 soft-light，黑位回到原片深度、拿掉背景綠灰）、去掉原片壓縮方塊；交付檔標 BT.709 原色／矩陣＋sRGB 轉換函數（舊檔沒標記，Mac 的 Chrome／Safari 開播時比封面亮 10–13/255）；新增 AV1 10-bit（桌機 3,910,018、手機 1,528,428 bytes），瀏覽器回報能順播才用、失敗退 H.264（桌機 5,766,897、手機 2,222,998）；影片第一格開始播才淡入。首屏與「一起跑向前」封面一併換新。只動 web 素材與前端，沒有新環境變數。
- **提交**：使用者看過本機對照頁（`design/hero-video-polish-20261024/index.html`）後要求併入 main；Codex 審查沒有建議，PR CI（run 40145475642）全綠後 squash 合併。PR 的 push run 40145456650 被 pull_request run 取代而 cancelled，不是失敗。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck` 0 錯、`test:website` 111 檔 1361 passed；後端 `test_media_slots.py` 21 passed（獨立測試庫、已刪）；fixture dev server Playwright：Chrome 桌機播 AV1、Chrome 手機模擬與 WebKit 播 H.264、AV1 回 404 時換 H.264 續播。
- **CI**：main run 40146318206（`319cb4ab`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production（00:30:42Z → 00:34:56Z）全部 success。
- **線上驗證**：`/release.json` base_commit `319cb4ab`、created `2026-10-25T00:31:06Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200。四支影片線上檔與 repo 逐位元相同、ffprobe 為 `bt709／iec61966-2-1／bt709／tv`；首頁 HTML 引用新封面 `a8cdc5a3b16c` 三種寬度，舊檔 `hero-desktop-a29a608cdd4d.mp4` 404。Playwright（攔 `POST /api/telemetry`）：Chrome 1440 播 AV1、Chrome 390 手機模擬與 WebKit 1440／390 播 H.264，都淡入、沒有 page error；封面接第一格平均差 1.7–2.7/255（上線前 10–13）。
- **沒驗證**：iOS／Android 實機（含低耗電模式與硬體 AV1 機種）、Firefox、Windows 的色彩處理。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-24 後台 30 週年開關（main CI 部署，沒有 migration）

- **內容**：`464f42a2`（PR #52，README 同日「後台 30 週年開關」）。後台「網站標題與電話」新增「30 週年」開關（`site_meta.anniversary_enabled`，預設開、發布後生效）；關閉時首頁不放進站布幕、`/anniversary` 回 404、主選單與頁尾拿掉 30 週年連結（選單只剩 30 週年時退回內建選單）、sitemap 與 llms.txt 不列 30 週年。開著時官網輸出與改動前相同，**上線後畫面不變**。
- **提交**：使用者要求併入 main；合併 main 兩次解 README 頂部衝突，Codex 審查一條（選單只剩 30 週年時關閉後仍留連結）修正於 `172e2e3`，PR CI 全綠後 squash 合併。
- **推送前閘門**（本機，Node 22.22.0）：web `typecheck` 0 錯、`test:website` 1358 passed；admin `typecheck`、`test:unit` 通過；後端內容相關 17 檔 394 passed（本機 PostgreSQL 16）；`contract:check` 一致；stack e2e `anniversary-toggle.spec.ts`、`a11y.spec.ts` 通過。
- **CI**：main run 40092141075（`464f42a2`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **線上驗證**（未登入）：`/release.json` base_commit `464f42a2`、created `2026-10-24T12:07:25Z`；`/api/website/v1/health` `status: ok`；`/`、`/anniversary`、`/about`、`/news`、`/visit`、`/admin/` 200；首頁 HTML 仍有進站布幕 bootstrap、`href="/anniversary"` 3 處（開關為開）。
- **沒驗證**：正式站後台開關畫面（需登入）、實際關閉後的正式站行為（只在 stack e2e 驗過；正式站沒有動開關）。
- **回退**：切回上一版映像即可；`site_meta` 已存的 `anniversary_enabled` 欄位舊版會忽略。

## 2026-10-24 首屏調色：中性遮罩＋實心品牌金（main CI 部署，沒有 migration）

- **內容**：`beef1df5`（PR #51，README 同日「首屏調色：中性遮罩＋實心品牌金」）。首屏影片上的文字遮罩由墨綠 `18 29 24` 改中性暖灰 `--ivy-hero-scrim-rgb: 28 26 24`（透明度不動），首屏白字陰影一起改；「新發現」色塊拿掉 `opacity:.75` 改不透明品牌金。只動 web 的 CSS，沒有新環境變數，影片與封面素材不變。
- **提交**：使用者看過比稿選 A、要求併入 main；PR #51 CI 全綠後 squash 合併。
- **推送前閘門**（本機，Node 22.22.0，合併 main `44481999` 後）：web `typecheck` 0 錯、`test:website` 111 檔 1357 passed；fixture dev server 以 Playwright 量 12 幀＋封面在 1440／1280／1024／390 的白字對比，與改前相差 ≤.04。PR CI Frontend web／admin、Backend 三組、E2E／Playwright 全部 success。
- **CI**：main run 40087129035（`beef1df5`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **線上驗證**：`/release.json` base_commit `beef1df5`、created `2026-10-24T10:55:01Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200；Playwright 1440／390：`.studio-hero` 的 `--hero-scrim` 為 `28 26 24`、`.hero-swatch g` opacity 1 且填品牌金、頁首白字陰影為 `rgba(28, 26, 24, .45)`，沒有橫向溢出、沒有 console／page error。
- **沒驗證**：Safari／iOS 實機。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-24 手機首頁最新消息沒有消息時改回限動樣式（main CI 部署，沒有 migration）

- **內容**：`44481999`（PR #50，README 同日「手機首頁最新消息沒有消息時改回限動樣式」）。手機首頁沒有消息時恢復校區圈（「全部」＋五校粉專連結）、影片後接五校粉專直式卡，拿掉下方粉專清單。只動 web，沒有新環境變數。
- **提交**：使用者要求合併上線，PR #50 CI 全綠後 rebase 合併進 main。
- **推送前閘門**（本機，Node 22.22.0）：web `typecheck` 0 錯、`test:website` 111 檔 1357 passed；PR CI Frontend web／admin、Backend 三組、E2E／Playwright 全部 success。
- **線上驗證**：`/release.json` base_commit `44481999`、created `2026-10-24T09:31:50Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200；Playwright 390×844：校區圈「全部」＋五校「粉專 ↗」、五張粉專卡連到各校 Facebook、點「全部」打開動態檢視、沒有橫向溢出、沒有 console／page error。
- **沒驗證**：Safari／iOS 實機。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-24 質感審查修正：五校參觀入口、拿掉內建示意消息（main CI 部署，沒有 migration）

- **內容**：`79a4237b`（README 同日「官網質感審查：五校參觀入口與示意消息」）。首頁五校卡依各校預約設定：義華維持「預約參觀義華校」，暫停線上預約的明華、崇德、國際、仁武改「致電Ｘ校預約參觀」（`tel:`）；後台沒發布全站消息時不再沿用 fixture 示意消息，首頁與 /news 改列各校 Facebook 粉專；/about 手機地圖授權署名改實色。只動 web，沒有新環境變數。同分支的比稿提交（`?entrance=`、`?day=`）沒有上線。
- **提交**：使用者要求部署改好的部分。agent 推 main 被 workspace 守衛擋下，由使用者推 `3c004e92..79a4237b`。
- **推送前閘門**（本機，Node 22.23.2）：只含 `79a4237b` 的乾淨樹 web `typecheck` 0 錯、web vitest 111 檔全過；dev server 讀正式站已發布內容（唯讀代理）以 Playwright 驗 1440／390 五校按鈕、消息空狀態、/news、橫向溢出。磁碟只剩約 900MB，本機公開站 e2e 沒跑，交給 CI。
- **CI**：main run 40064401470（`79a4237b`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **線上驗證**：`/release.json` base_commit `79a4237b`、created `2026-10-24T05:08:02Z`；`/api/website/v1/health` `status: ok`；`/`、`/news`、`/visit`、`/about`、`/admin/` 200；首頁 SSR 不含「示意內容／設計示意」；Playwright 1440／390：義華連 `/visit/yihua`、明華為 `tel:07-556-6796` 並顯示「線上預約即將開放，歡迎來電洽詢。」、消息區顯示粉專清單、沒有橫向溢出與 page error。
- **行為變化**：四校按鈕改 `tel:` 後，成效統計首頁五校卡的 `booking_cta_clicked` 會變少，改記成聯絡點擊（電話）。
- **沒驗證**：Safari／iOS 實機；點按 `tel:` 實際撥號。
- **回退**：切回上一版映像即可，沒有資料相依。

## 2026-10-23 三批一起上線：後台資料匯入、bug 稽核七條、資安稽核八條（main CI 部署，含 data migration）

- **內容**：`131368ce`（10-21 後台資料匯入，Railway 故障時沒部署成功）、`6539e688`（10-22 bug 稽核七條，見 README 同日）、`46175a31`（10-22 資安稽核八條，另一個 session 推的，見 README 同日）。
- **Railway 資安事件**：10-21 起 Railway 故障並發布資安通知，事件前建立的 API token 與 Project Token 全部作廢。run 39869276855（`6539e688`）與 39870429976（`46175a31`）的 Deploy 都在 `railway up` 回 `UNAUTHORIZED`。10-22 23:40Z 使用者新建 production Project Token、在自己的終端機用 `gh secret set` 互動貼上（之前用 `pbpaste` 存進去的是剪貼簿裡的指令文字，不是 token）。
- **備份**：`c3f1a9d27b54` 會清掉已匿名化招生訪視的「家長介紹」（無法還原）。使用者 10-23 裁定這次不備份直接部署（被清的是本來就該刪的第三人姓名，統計沒用到）。
- **CI**：run 39870429976 測試 job 第一次就全過；第 2 次只重跑 Deploy，success（快照 created 2026-10-22T23:54:32Z）。
- **線上驗證**：`/release.json` base_commit `46175a31`；`/api/website/v1/health` 回 `status: ok`（資安稽核起只回 status／environment／fixture_enabled）；`/`、`/visit`、`/admin/`、`/preview` 200；後台 chunk 有新的解除綁定文案、已沒有「自動重新綁定」，/preview chunk 有「草稿內容沒有讀到」。
- **沒驗證**：登入後台實際操作、真實相機 MPO 上傳、migration 實際清了幾列（health 不再顯示背景工作，要登入後台系統狀態頁看）。
- **回退**：切回上一版映像即可；`c3f1a9d27b54` 的資料清除不可回退。

## 2026-10-21 前台掃描前五條修正（main CI 部署，沒有 migration）

- **提交**：使用者要求 commit 並推上 main。`fix/web-audit-20261021` rebase 到 `d4fafb19` 後直接推，`f992103e`。內容見 README 同日「前台效能與畫面掃描：前五條修正」：three 不再 prefetch 到首頁以外的頁面、米白膠囊與加入行事曆選單的焦點框、/visit 首圖 `fetchpriority=high`、/anniversary 開場影片連線閘門。只動 web，沒有新環境變數。
- **推送前閘門**（本機，Node 22.23.2）：web `typecheck`、`test:website` 111 檔 1,344 passed；`e2e:build`＋公開站 `test:e2e` 34 passed／6 skipped。等上一個 main run 39535280922 success 後才推。
- **CI**：main run 39536608493 全部 success（Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production，部署 2026-10-21T03:13:40Z–2026-10-21T03:17:21Z）。
- **線上驗證**：`/release.json` base_commit 為 `f992103e`；/、/news、/visit、/about、/environment 的 HTML 都沒有 three chunk 的 prefetch，Playwright 開 /about、/visit 全程沒有下載它；/about 收合後 Tab 進膠囊，外框是深綠；/visit 第一張校區照 initialPriority 為 High；/anniversary 的開場閘門含 downlink 判斷。
- **回退**：切回上一版映像即可。

## 2026-10-21 維護一批：web 依賴、預約小修、寄信只認 SMTP、公開站 e2e 進 CI（main CI 部署，沒有 migration）

- **提交**：`fix/maint-tests-20261021`（併入後台、web＋後端兩條子分支，內容見 README 同日「維護一批」），`7d26bbd0..d4fafb19` 由使用者推上 main。沒有 migration、沒有新環境變數，沒有先備份。
- **行為變更**：正式站 outbox 背景寄信改走 `deployment_email_adapter`，沒設 SMTP 時不再落到 sink 資料夾（目前正式站沒設 SMTP，家長信照舊 skipped）；停用分校的取消信不附重新預約網址；web 只動開發／建置工具鏈依賴（`.output` 不含任何漏洞套件）。
- **回退**：切回上一版映像即可，沒有資料相依。
- **推送前閘門**：本機 stack e2e 155 passed、`npm run test:e2e` 34 passed／6 skipped；`feature/maint-20261021` 第一輪 CI 抓到一個 monkeypatch 舊名字（後端第 3 組）與 `schedule-flow` 既有競態（E2E），修正後 run 39534217609 全部 success。
- **CI**：main run 39535280922（`d4fafb19`），Frontend web／admin、Backend 三組、E2E／Playwright（含新接的公開站四視口）、Deploy Railway production 全部 success（部署 02:59–03:05 UTC）。
- **正式 `release.json`**：base commit `d4fafb19ee967164126cffb22bbfb5c8ff38f1ab`，snapshot `fb2b9b67…`，created `2026-10-21T02:59:46Z`。`/api/website/v1/health` `status: ok`、`background_jobs.last_failed_steps` 為空（03:04:54Z 部署後跑完一輪）；`/visit/yihua`、`/admin/`、`/sitemap.xml` 200。
- **未驗證**：登入後台看五校比較與總覽；正式站預約表單送出 422 時的焦點（只有單元測試）；Safari／iOS 實機。

## 2026-10-21 全專案 bug 與資安 11 項修正＋Pillow 13（main CI 部署，沒有 migration）

- **為什麼這次才上**：#49（`2480f516`，README 2026-10-20「全專案 bug 與資安掃描：11 項修正」）10-21 09:04 併入 main，run 39525121498 的 Backend 第 1 組在 `pip-audit` 擋下（`pillow` 12.3.0 8 個公告、`certifi` 2026.7.22 1 個），部署被跳過，正式站停在 `fa6759d6`。
- **提交**：`fix/deps-audit-20261021` 只升 Pillow 13.0.0（約束 `>=13.0,<14`）與 certifi 2026.10.19，`4de29b3c..7d26bbd0` 由使用者推上 main（auto 模式擋 agent 推 main）。從 `fa6759d6` 到 `7d26bbd0` 沒有 migration，沒有先備份。
- **回退**：切回上一版映像即可，沒有資料相依；但上一版映像的 Pillow 有已知漏洞，不建議長期停在那裡。
- **推送前閘門**：本機 `uvx pip-audit@2.10.1` 0 項；素材相關 15 個測試檔加 `-W error::DeprecationWarning:PIL` 202 passed、1 skipped（HDR 需要 zscale）。`feature/deps-audit-20261021` 的 CI（run 39529341144）Frontend web／admin、Backend 三組、E2E／Playwright 全部 success。
- **CI**：main run 39530507285（`7d26bbd0`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success（部署 02:10–02:15 UTC）。
- **正式 `release.json`**：base commit `7d26bbd00b28514abea35ac45e158be83b9d86bb`，snapshot `2a16a985…`，created `2026-10-21T02:10:25Z`。`/api/website/v1/health` `status: ok`、`background_jobs.last_failed_steps` 為空。
- **未驗證**：正式站實際上傳一張照片走 Pillow 13 的處理（只有測試覆蓋）；11 項修正的登入後畫面。

## 2026-10-20 手機孩子的一天拍立得換手不再跳字距與紙色（main CI 部署，沒有 migration）

- **提交**：使用者要求併入 main。PR #48（`feature/day-print-mobile-20261020`，1 個提交）在 GitHub 以 rebase 併入，`1f00cc2c..fa6759d6`。等 CI 期間 main 進了效能整理 7 個提交，分支先 rebase（`paperPrints.ts` 顏色改讀 token 與本次字距欄位衝突，保留兩邊）再重跑 CI 才併。只動 `web/app/utils/paperPrints.ts`（WebGL 紙照 CSS 字距畫字、平放時燈光等於貼圖原色）與測試、文件。
- **回退**：切回上一版映像即可，沒有資料或 migration 相依。
- **推送前閘門**（雲端 session，Node 22）：rebase 後 web `typecheck` 通過、全套 109 檔 1328 passed；dev server（fixture 模式）Playwright 390×844 觸控換手前後截圖，紙色 247,237,217 → 245,236,216、字距一致。PR 上 CI（`0fb5666`）Frontend web／admin、Backend 三組、E2E／Playwright 全部 success。
- **CI**：main run 39448473980（`fa6759d6`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success（部署 15:51–15:55 UTC）。
- **正式 `release.json`**：base commit `fa6759d6494675f566aacb6da8ff2b45df737864`，snapshot `7a3dc334…`，created `2026-10-20T15:51:02Z`。`/api/website/v1/health` `status: ok`、`last_failed_steps` 為空。
- **未驗證**：真機 iPhone／Android 上滑到孩子的一天停下時的換手畫面。

## 2026-10-20 效能與維護整理（main CI 部署，migration `111d9d36cda7`）

- **提交**：使用者要求併入 main。PR #47（`feature/optimization-20261020`，7 個提交）在 GitHub 以 rebase 併入，`95542b52..1f00cc2c`。內容見 README 同日「效能與維護整理」：雜湊素材一年 immutable、影片母帶移到 `web/media-src/`、three 具名匯入、品牌字 woff2、後台 Element Plus 按元件載樣式與標籤拆檔、outbox 清空式處理、API 映像預編 bytecode、CI ffmpeg 快取、`booking/routes.py` 與 `admissions/schemas.py` 拆檔（OpenAPI 不變）。沒有新環境變數；只新增索引，沒有先備份。
- **Migration**：`111d9d36cda7` 新增 `ix_visit_request_events_request_type_created`（visit_request_id, event_type, created_at）、`ix_outbox_messages_due`（status, next_attempt_at），不改資料、舊的單欄索引保留。API 啟動時 `alembic upgrade head` 與 schema 檢查通過才會起來。
- **回退**：切回上一版映像即可；新索引對舊程式無害，不必降級。要拿掉索引才跑 `alembic downgrade 76c4bf84b907`。
- **推送前閘門**（雲端 session，Node 22）：web `typecheck`、1,323 passed；admin `typecheck`、3,103 passed／1 skipped、`build`；後端全套 4,532 passed；`contract:check`、`deploy/tests` 通過；本機 stack e2e 148 passed（抓到並修正 `/visit` hydration mismatch；`exports.spec.ts` 下載檔名在本機 Chromium 失敗、改版前 build 同樣失敗，CI 的 Chrome 通過）。PR CI 第一輪抓到後台補登對話框 TDZ（`slotRequests` 在 immediate watch 之後宣告），修正並加回歸測試後 `f4f2bff` 全部 success。
- **CI**：main run 39444128996（`1f00cc2c`）第一次 Frontend (admin) 卡在 checkout 20 分鐘被取消（還沒跑到任何測試），部署被跳過；只重跑失敗的 job 一次後 Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success（部署 15:33–15:41 UTC，smoke：release、live API、CMS、首頁、後台入口）。新的 ffmpeg 快取步驟在後端三組與 e2e 都成功。
- **線上唯讀檢查**：`/assets/anniversary/*` 回 `cache-control: public, max-age=31536000, immutable`；`noto-sans-tc-600-brand.woff2` 回 200、`font/woff2`；搬走的 `/assets/hero-campus.mp4` 回 404（頁面用 `optimized/` 雜湊檔）。
- **未驗證**：Docker 映像本機建置（Docker Hub 429，Railway 建置成功）、Safari／iOS 實機。
- **後續**：15:51 又部署了手機拍立得換手修正（上一段），已含本次變更。

## 2026-10-20 官網調亮第一層：孩子的一天、頁尾、膠囊、薄荷色帶（main CI 部署，沒有 migration）

- **提交**：使用者要求部署，使用者自己執行 `git push origin HEAD:main`（`8f5a7a0c..7f5cba03`，fast-forward、沒有開 PR）。分支 `feature/brighten-20261020`（從 `87ec0d95` 開發、rebase 到 `8f5a7a0c`，README／DESIGN.md 頂部和首屏調亮、招生第二三波的段落並列）。內容見 README 與 DESIGN.md 同日「官網調亮第一層」：孩子的一天常駐紗減半、開場大標那一屏另疊一層並跟 `--word-fade` 淡掉、底部說明字帶加深；頁尾淡綠底＋深綠字；浮動膠囊米白毛玻璃；`--ivy-forest-mist` 提彩。只改 CSS 與 `DayExperience.vue` 一行（`--word-fade` 改寫在 section 上）。沒有 migration、沒有新環境變數、依賴檔沒有變動。
- **回退**：直接切回上一版映像即可（純前端樣式）。
- **推送前閘門**（本機，Node 22）：rebase 後 web typecheck 0 錯 0 警告、vitest 108 檔 1,321 passed；e2e 公開站 6 支打 dev server（fixture）54 passed、8 failed，失敗只有 `public-site.spec.ts` 的 booking-config 與 robots/sitemap 兩項 × 4 個寬度，未改動的 dev server 上同樣失敗；孩子的一天抽 12 幀量白字對比，1440／1280／1024／390 每一項都不低於舊版。只改公開站樣式，本機 stack e2e 沒跑。
- **CI**：main run 39402735887（`7f5cba03`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `7f5cba030ce857bfbf9f34df4c1b2c5abe3ed4e3`，snapshot `055b22d5…`，created `2026-10-20T09:53:26Z`。
- **線上唯讀檢查**（攔掉遙測）：`/api/website/v1/health` 回 200；首頁 1440 與 390 實際生效值都對：`.day-film-shade` `.34／.18 42%／.36`、`::before` `.39／.2 42%／.48`、頁尾底 `oklch(.92 .038 150)`＋字 `oklch(.37 .057 157)`、膠囊 `oklch(.99 .008 95 / .9)`、`--ivy-forest-mist` `oklch(90% .04 152)`。首頁逐屏平均 L*（含同日首屏影片調亮）：桌機 61.2 → 70.2、手機 62.5 → 75.5；暗部（L* < 35）桌機 23.9% → 8.4%、手機 27.4% → 9.0%。
- **注意**：同日上線前，比對截圖（`shoot`／`shoot-sim`／`probe` 腳本）在正式首頁跑了約 9 次沒攔遙測，10-20 的首頁瀏覽數會多出這幾筆。
- **未驗證**：Safari、Firefox、iOS 實機；/about 與預約頁只在 dev server 上看過。
- **後續**：之後 main 又部署了效能整理與手機拍立得修正（到 `fa6759d6`）；10-21 確認 main 上的紗、開場層、頁尾、膠囊、薄荷色與 `--word-fade` 寫在 section 上都還在，沒有被覆蓋。

## 2026-10-20 招生潛力第二、三波：停辦釋出、現有的里、新建案（main CI 部署，沒有 migration）

- **提交**：使用者要求部署，使用者自己執行 `git push origin HEAD:main`（`3358c0a0..8f5a7a0c`，fast-forward、沒有開 PR；第一次推送因另一個 session 剛推部署紀錄被拒，rebase 後重推）。分支 `feature/admissions-potential2-20261020` 33 個提交：停辦回補檔延伸到 2022-08（`kindergarten-closures-20261020.csv`，94 筆；移除 10-15 檔）、同步時補寫回補停辦事件、異動保留 24 → 72 個月、`backend/app/admissions/potential.py` 三個來源、`GET /admin/admissions/potential` 多 `potential`、後台卡片／來源表／停辦標記。規格 §11。沒有 migration、沒有新環境變數，沒有先備份（只新增停辦園所列與事件，不改寫既有資料）。
- **回退**：直接切回上一版映像。舊映像保留 24 個月，下一輪幼兒園同步會清掉 24 個月前的回補事件；再切回新映像會由回補檔補回。
- **推送前閘門**（本機，Node 22，worktree `admissions-potential2-20261020`）：後端全套 4518 passed／1 skipped（獨立庫 `ivy_website_test_potential2`）；admin 全套 184 檔 3098 passed／1 skipped（另兩次全套各有 3 個與本分支無關的招生入學頁測試在機器負載 38 時逾時，單獨重跑 66 passed）、typecheck 通過；契約一致；stack 用獨立庫 `ivy_website_e2e_test_potential2`、埠 8732／3732，全套 155 passed。rebase 到 `3358c0a0` 後聚焦測試 294 passed、admin potential 92 passed、契約一致。
- **CI**：main run 39401354610（`8f5a7a0c`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `8f5a7a0cc2786a01490ee00a140eb48e0164b2d6`，snapshot `b927e019…`，created `2026-10-20T09:39:34Z`。`/api/website/v1/health` `status: ok`、`last_failed_steps` 為空。
- **部署後**：剛部署時來源一是 0（回補事件只在幼兒園名單同步時寫入，正式站每 7 天一輪）。使用者用 `!` 跑 `railway ssh … --service api -- python -m app.cli geo-sync --force`：門牌 ConnectTimeout（已知，高雄市資料平台擋境外 IP）、幼兒園評鑑 ConnectTimeout，總結行沒印出、結束碼 255；但幼兒園名單那一步已完成並補寫停辦事件。
- **線上檢查**（使用者已登入的瀏覽器，義華）：市佔率 1.93%；每年還能多招約 24 位（8～63），目前空位 18 位；附近園所停辦釋出 5／19／55（和本機驗證一致）、現有的里還沒招到 3／4／7（報告 B-11 是 1.2／5.2／11.3）、新建案搬進來 1／1／1；走勢圖 112–115 學年有停辦標記。
- **未驗證**：評鑑 ConnectTimeout 是偶發還是被擋（下一輪自動同步再看系統狀態）；手機實機畫面。

## 2026-10-20 首屏影片與封面調亮（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `feature/hero-brighten-20261020` 到 main（`87ec0d95..1c0475eb`，fast-forward、沒有開 PR）。內容見 README 與 DESIGN.md 同日「首屏影片調亮」：從園方原片重做首屏影片，壓縮前加白色 soft-light 亮度曲線（強度 .6）＋色度 ×1.06；首屏封面與消息「一起跑向前」封面套同一條曲線。影片雜湊網址換成 `hero-desktop-a29a608cdd4d.mp4`（5,434,804 bytes）／`hero-mobile-01773132b829.mp4`（2,152,348 bytes），封面衍生圖換成 `-d4f9f61b23bf-*`，舊檔刪除。重製腳本與說明在 `design/hero-video-grade-20261020/`。沒有 migration、沒有新環境變數、依賴檔沒有變動、遮罩與版面沒改。
- **回退**：直接切回上一版映像即可（純前端素材）。
- **推送前閘門**（本機，Node 22，分支從 main `87ec0d95` 開）：web typecheck 0 錯、vitest 108 檔 1,321 passed；dev server（fixture）Chrome 1440／1280／1024／390 截圖版面與文字位置前後相同、桌機與手機都播到新檔；12 幀＋封面離線量白字對比最差 4.67（原 4.66）、新爆白 0%。只換素材，本機 stack e2e 沒跑。
- **CI**：main run 39398513281（`1c0475eb`）09:08:38Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 09:16:00Z–09:22:48Z success。
- **正式 `release.json`**：base commit `1c0475ebdc0678c533d1ffad9e21757a6157efb1`，snapshot `d6e71916…`，created `2026-10-20T09:16:23Z`。
- **線上唯讀檢查**（擋掉 POST 與遙測）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；兩支新影片、封面（母檔與 1080w）、活動影片封面、分享圖都回 200 且大小與本機相同，舊 `hero-desktop-7dd03551eb53.mp4` 回 404；首頁 1440 播 `hero-desktop-a29a608cdd4d.mp4`、封面 `-d4f9f61b23bf-1080.webp`，390 播 `hero-mobile-01773132b829.mp4`、封面 `-800.webp`，沒有頁面錯誤與 hydration 警告。headless 要覆寫 `navigator.connection`（它估的頻寬 1.75 Mbps 會讓首屏只留封面）。
- **未驗證**：Safari、Firefox、iOS 實機（只換素材，沒有新的瀏覽器特效）。

## 2026-10-20 招生統計新分頁「招生潛力與市佔率」第一波（main CI 部署，1 支 migration）

- **提交**：使用者要求部署，使用者自己執行 `git push origin HEAD:main`（`dfd0a195..4c90ef58`，fast-forward、沒有開 PR）。分支 `feature/admissions-potential-20261020`，24 個提交：規格與計畫、三張新表、目標執行統計表解析與 extract／import 指令、每年九月底人口（舊里代碼換碼、九月補漏）、國小一年級人數同步、市佔率與國小對帳服務、`GET /admin/admissions/potential`、後台新子分頁與總審查修正。規格 `docs/specs/2026-10-20-admissions-potential-share-design.md`（§10 實作紀錄）。migration `76c4bf84b907`（接 `a6c2e9f4b8d1`）只新增 `campus_term_enrollment`、`geo_village_ages_september`、`geo_elementary_grade1` 三張表並讓 `ck_geo_dataset_status_dataset` 多收 `elementary`，沒有先備份。沒有新環境變數（`WEBSITE_GEO_ELEMENTARY_URL_TEMPLATE` 有預設值）。
- **回退**：切回上一版映像前先 `alembic downgrade a6c2e9f4b8d1`（刪 `elementary` 狀態列、還原約束、刪三張表；歷年註冊與兩種公開資料要重新匯入）。
- **推送前閘門**（本機，Node 22，worktree `admissions-potential-20261020`）：後端全套 4307 passed／1 skipped（11 分 10 秒，獨立庫 `ivy_website_test_potential`）；admin 全套 183 檔 3042 passed／1 skipped、typecheck 通過；契約一致；stack 用獨立庫 `ivy_website_e2e_test_potential`、埠 8731／3731，`e2e:build` 後全套 155 passed（5.5 分鐘）。
- **CI**：main run 39374305069（`4c90ef58`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `4c90ef58d924706533c45dada9aa68c090902534`，snapshot `69fe5a94…`，created `2026-10-20T05:27:23Z`。
- **部署後匯入**：agent 用 `railway volume … upload` 上傳 18 個檔到 api volume（歷年註冊 JSON 1、九月底人口 `september-10709-1.json`～`september-11509-1.json` 9、國小 `107_basec.csv`～`114_basec.csv` 8）；使用者用 `!` 跑 `geo-sync --september-file …×9 --elementary-file …×8` → 「九月底人口：updated（這次寫入 9 年）；國小一年級人數：updated（最新 114 學年，這次寫入 8 學年）」；`enrollment-history-import --file /data/enrollment-history-yihua-20261020.json` → 「匯入 yihua：132 列（99上～115上）」加 3 條總人數注意（104下、105上、114下）。歷年註冊 JSON 是本機 extract 產生（原始 xls 沒上傳）。
- **線上檢查**：`/api/website/v1/health` `status: ok`、`last_failed_steps` 為空；未登入 `GET /admin/admissions/potential?campus_key=yihua` 回 401；使用者已登入的瀏覽器開義華新分頁：115 學年市佔率 1.93%（189 ÷ 9,788 位）、歷年最高 1.94%（108 學年）、走勢 107～115 學年、國小對帳 29 所 3,869 位、比值 0.94（歷年 0.92–0.98），和本機驗證一致。
- **未驗證**：Railway 自動同步連不連得到 `stats.moe.gov.tw`（下一學年才會抓）；手機實機畫面。volume 上 18 個匯入檔待使用者刪。

## 2026-10-20 資安與 bug 稽核 14 條修正（main CI 部署，1 支 migration）

- **提交**：使用者要求部署，使用者自己執行 `git push origin HEAD:main`（`ba1030b5..c8424306`，fast-forward、沒有開 PR）。五個提交：`998fab53` 預約與通知、`fb40c86e` 認證／招生／個資清理、`e96ada04` 素材、`f8d9210b` 官網、`c8424306` README。內容見 README 同日一節。migration `a6c2e9f4b8d1`（`media_variants.size_bytes`，接 `b8e2d6a4f931`）只加可為空的欄位、不回填，沒有先備份。沒有新環境變數。
- **回退**：切回上一版映像前先 `alembic downgrade b8e2d6a4f931`（只刪 `size_bytes` 欄位）。
- **推送前閘門**（本機，Node 22，worktree `audit-fixes-20261020`）：後端全套 4062 passed／1 skipped（9 分 4 秒，獨立庫 `ivy_website_auditfix_test`）；admin 全套 3002 passed、typecheck 與 build 通過；web 全套 1321 passed、typecheck 與 build 通過；契約一致；`check_schema.py` 通過；`deploy/tests` 22 項 OK；stack 用獨立庫 `ivy_website_e2e_auditfix_test`、埠 8731／3731，全套 155 passed（5.8 分鐘）。
- **CI**：main run 39370492539（`c8424306`），Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `c84243061974dbf14164fd633ca777c3824d4489`，snapshot `328cde23…`，created `2026-10-20T04:44:00Z`。
- **線上唯讀檢查**：`/api/website/v1/health` `status: ok`、`fixture_enabled: false`；`/`、`/visit` 200；義華 `GET /public/slots` 從今天查到 365 天後回 200（伺服器截到開放範圍，82 場）；未登入 `POST /admin/retention/run` 回 401；後台 `PoliciesView` chunk 含新的版本衝突文案。
- **未驗證**：登入後的畫面、停課日家長信實際寄送、轉檔配額（要等下一支影片上傳）、場次使用情況上限是否影響真實統計。

## 2026-10-20 場次使用情況小修＋預售建案＋附近幼兒園裁罰與評鑑（main CI 部署，2 支 migration）

- **提交**：agent 經使用者同意推 `feature/admissions-data-20261020` 到 main（`817d516d..a5ac4998`，fast-forward、沒有開 PR）。內容：場次使用情況審查延後 8 條＋手機判讀欄提前、預約設定／場次列表控制字元回 500 修正；預售建案（規格 `docs/specs/2026-10-20-admissions-presale-design.md`）；附近幼兒園裁罰明細與評鑑（`docs/specs/2026-10-20-peer-penalties-evaluations-design.md`）。migration `a3d7f1c9b5e2`（預售兩張表）→ `b8e2d6a4f931`（裁罰、評鑑兩張表；`geo_dataset_status.dataset` 放寬到 32 字），只新增、不改寫既有資料，沒有先備份。沒有新環境變數；新增評鑑用的公開中繼憑證 `backend/app/admissions/geo/certs/twca-secure-ssl-2023g3.pem`（到期 2030-10-16）。
- **回退**：切回上一版映像前先 `alembic downgrade d4a8f2c6e913`（四張新表與 dataset 約束會刪掉，都是公開資料、可重抓）。
- **推送前閘門**（本機，Node 22，從 main `817d516d` 開的 worktree）：後端全套 4019 passed／1 skipped（8 分 55 秒，獨立庫 `ivy_website_admdata1020_test`）；admin 全套 2988 passed／1 skipped、typecheck 0 錯；契約 `export_openapi.py --check`＋`check-contract-types.mjs` 一致；stack 用獨立庫 `ivy_website_e2e_admdata1020_test`、埠 8761／3761，`e2e:build` 後全套 155 passed（6.3 分鐘）。
- **CI**：main run 39361821538（`a5ac4998`）02:58:43Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `a5ac499826cc262bcb7c47e9d175d14eb1acc7ee`，snapshot `15dce4bd…`，created `2026-10-20T03:05:10Z`。
- **線上唯讀檢查**：`/api/website/v1/health` `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空（背景工作 03:13:30Z 跑完一輪）；未登入 `GET /admin/admissions/area/presale`、`/admin/admissions/area/kindergartens/<id>/records` 回 401。
- **地號座標**：使用者 10-20 在本機跑 `fetch_presale_parcels.py`（649 地號，646 有座標）；661 案 655 案（99.1%）可點入里。檔案在 worktree `output/presale/presale_parcels.csv`（gitignored），要上傳 api volume 後 `geo-sync --presale-parcels-file` 匯入（見下方「預售建案」段）。
- **部署後匯入（使用者用 `!` 跑）**：地號座標 `geo-sync --presale-parcels-file` → 匯入 654 列、預售建案重比改變 655 案；裁罰正式站自動同步已寫入（標籤 2026-10-20），評鑑仍「尚未匯入」。本機 `fetch_geo_bundle.py --kindergarten-only`（裁罰 571 筆／238 檔、評鑑 689 所／69 頁／1556 筆，換頁在真站正常）→ `geo-sync --bundle` → 裁罰 updated 534 筆、評鑑 updated 1556 筆。
- **未驗證**：正式站評鑑自動同步為什麼沒寫入（看後台「系統狀態」該列 `last_error`；可能是 TLS、限時或還沒輪到）；GitHub API 在 Railway 會不會被限流；登入後的畫面。volume 上的 `/presale_parcels.csv`、`/geo-bundle-kindergartens.zip` 待使用者刪。

## 2026-10-19 關於頁手機版改成上翻畫冊（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `feature/about-mobile-flipbook-20261019` 到 main（`89b0f65b..72a6064c`，fast-forward、沒有開 PR）。內容見 README 與 DESIGN.md 同日「關於頁手機版：上翻畫冊」：900px 以下 `/about` 換成頂端線圈裝訂的畫冊（`AboutFlipBook.vue`、`AboutFlipMap.vue`、`about-flipbook.css`、`utils/about-flipbook.ts`），第一章五校改成高雄立體地圖（`scripts/build-about-map.mjs` → `web/app/generated/about-map.ts`）；桌機立體書包在 `.abk`、`about-popup` 只在 901px 以上建立。沒有 migration、沒有新環境變數、依賴檔沒有變動。
- **回退**：直接切回上一版映像即可（純前端）。
- **推送前閘門**（本機，Node 22，分支從 main `89b0f65b` 開）：web typecheck 0 錯、vitest 106 檔 1,313 passed、`nuxt build` 通過；stack 用獨立庫 `ivy_website_e2e_flipbook_test`、埠 8710／3710，`e2e:build` 後全套 155 passed（6.1 分鐘），測試庫跑完已刪；dev server 與 build 產物（fixture）Playwright 多尺寸、axe 0 項、CLS 0、`page-copy-stress.cjs /about` 通過。
- **CI**：main run 39210993053（`72a6064c`）06:37:32Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 06:43:01Z–06:49:14Z success。
- **正式 `release.json`**：base commit `72a6064ce6140dbc5bd5984d5609f2331999e996`，snapshot `cff8c65a…`，created `2026-10-19T06:43:39Z`。
- **線上唯讀檢查**（擋掉 POST 與遙測）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；`/about` 390×844 與 375×667 畫冊整本釘住（`.afb[data-fit]=pinned`、14 頁），封面、五校地圖（房子一頁多一間、虛線、紀念章一頁翻一年）、六圈、蠟筆畫、家長、封底書籤都正常；1440 立體書照舊（`is-live`）、畫冊隱藏；三個尺寸都沒有頁面錯誤、hydration 警告與橫向捲動。
- **未驗證**：Safari、Firefox、iOS 實機（3D 翻頁、`backface-visibility`、`scroll-snap` 與 sticky、`svh`）。

## 2026-10-19 常春藤環境頁加蠟筆塗鴉（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `feature/environment-doodles-20261019` 到 main（`52e99730..140b52ad`，fast-forward、沒有開 PR）。內容見 README 與 DESIGN.md 同日「常春藤環境頁加蠟筆塗鴉」：`/environment` 九個蠟筆塗鴉（aria-hidden、不可聚焦，手繪層畫完才動態載入 `utils/environment-doodles.ts`）、第四章校舍塗色（新增 `web/public/assets/tour-paint-<校>(-roof).png` 十張，由 `scripts/environment-tour-paint.py` 產生）、03 太陽改塗橘黃。沒有 migration、沒有新環境變數、依賴檔沒有變動。
- **回退**：直接切回上一版映像即可（純前端加靜態遮罩圖）。
- **推送前閘門**（本機，Node 22，分支從 main `52e99730` 開）：web typecheck 0 錯、vitest 105 檔 1,297 passed；stack 用獨立庫 `ivy_website_doodles1019_e2e_test`、埠 8761／3761，`e2e:build` 後全套 155 passed（7.0 分鐘），測試庫跑完已刪；dev server（fixture）Playwright 1440／390／減少動態都畫出九個塗鴉、沒有 console 錯誤與 hydration 警告。
- **CI**：main run 39202462786（`140b52ad`）05:02:13Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 05:08:35Z–05:13:49Z success。
- **正式 `release.json`**：base commit `140b52adf81b89b0898cc319faaa4b1ec3507df5`，snapshot `7f56925b…`，created `2026-10-19T05:08:59Z`。
- **線上唯讀檢查**（擋掉 POST 與遙測）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；`/environment` 1440 與 390 九個塗鴉都畫出、選中的義華校舍塗上兩層、`/assets/tour-paint-yihua.png`／`-roof.png` 回 200、塗鴉不可聚焦，沒有頁面錯誤或 hydration 警告。
- **未驗證**：Safari、Firefox、iOS 實機（SVG 濾鏡、CSS `mask`）。

## 2026-10-19 入學頁拿掉訂位金 5,000 元（main CI 部署，沒有 migration）

- **提交**：agent 經使用者同意，把 `fix/admission-deposit-20261019` 推到 main（`7efc441a..ba4f9033`，fast-forward、沒有開 PR）。內容見 README 頂部「入學頁拿掉訂位金 5,000 元」：只改 `web/server/data/site-fixture.json` 入學流程第 3 格一句文案（改成「跟園所確認，就幫寶貝留下名額。」）和兩份 overlay 測試資料。沒有 migration、沒有新環境變數、依賴檔沒有變動。
- **回退**：直接切回上一版映像即可（只差 fixture 文案）。
- **推送前閘門**（本機，Node 22，獨立測試庫 `ivy_website_test_deposit1019`，跑完已刪）：web typecheck 0 錯、vitest 103 檔 1,272 passed；後端 `test_admission_content.py` 16 passed；dev server（fixture）1440／390 Playwright 看第 3 格。stack 沒跑：涵蓋 `/admission` 的只有 a11y／keyboard／hydration，不比對文字，視覺基準只有後台頁。
- **CI**：main run 39192194259（`ba4f9033`）02:55:03Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 03:01:58Z–03:09:51Z success。
- **正式 `release.json`**：base commit `ba4f9033f6b35708fdd08adc2a213c62dc6064e9`，snapshot `a557dc8c…`，created `2026-10-19T03:02:20Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；`/admission` HTML 裡「訂位金」0 次，新句出現。
- **待園方**：同頁第 1 格「以電話或親友介紹，確認名額並預約參觀時間。」和線上預約矛盾，這次沒動。

## 2026-10-17 首頁近期活動與最新消息改版（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `feature/news-next-20261017` 到 main（`4a2d4912..2668f61a`，fast-forward、沒有開 PR；分支先 rebase 到 `4a2d4912`，沒有衝突）。內容見 README 與 DESIGN.md 同日「首頁近期活動與最新消息」：桌機方向 1（活動放大、加入行事曆、校區篩選、不輪播）、手機方向 3（動態卡列取代活動影片色帶），這一區不放參觀入口；後台只改文案。
- **回退**：直接切回上一版映像即可（純前端加後台文案）。
- **推送前閘門**（本機，Node 22，rebase 後的 `2668f61a`，stack 用獨立庫 `ivy_website_news_e2e_test`、預設埠 8710／3710）：`e2e:build` 後 stack 全套 155 passed（5.9 分鐘）；web typecheck 0 錯、vitest 103 檔 1,272 passed；admin typecheck 0 錯、vitest 整套 3 項招生測試在本機負載 43 時逾時，兩檔單獨重跑 66 passed。
- **CI**：main run 38988742565（`2668f61a`）00:57:38Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 01:03:21Z–01:07:43Z success。
- **正式 `release.json`**：base commit `2668f61ab73da82c37e76c43dec924bc51557b7e`，snapshot `6ea1692b…`，created `2026-10-17T01:03:43Z`。
- **線上唯讀檢查**（擋掉 POST 與遙測）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`；首頁 1440 顯示新版兩欄（活動卡、六個校區篩選、一大三列、沒有輪播倒數），390 顯示動態卡列 12 張與六個校區圈，點卡片打開全螢幕檢視；兩個尺寸都沒有頁面錯誤或 hydration 警告。
- **正式內容現況**：後台示意說明欄仍有值，所以照樣標「示意內容」，唯一的活動（10/17）顯示「日期未定」、沒有倒數與加入行事曆；10/18 起這個活動過期，桌機左欄不出現、消息改整寬。清空示意說明欄、填真實活動後才會看到倒數與加入行事曆。

## 2026-10-17 區域分析改成地圖工作台（main CI 部署，沒有 migration）

- **提交**：agent 經使用者同意，把 `feature/area-workbench-20261016` 推到 main（`60a9684c..6bf64d1c`，fast-forward、沒有開 PR）。分支先併入 main（merge `6bf64d1c`，只有 README 衝突、兩段都保留）。內容見 README「區域分析改成地圖工作台」與規格 `docs/specs/2026-10-16-admissions-area-workbench-design.md`：只改後台前端（`admin/src` 區域分析元件、`useAdmissionsFilters` 的 `map`／`village`／`table` 網址參數）與 stack e2e。沒有 migration、沒有後端或 API 改動、沒有新環境變數；admin 依賴檔沒變（web／backend 的鎖檔變動來自併入的 main）。
- **回退**：直接切回上一版映像即可（純前端）。網址多出的 `map=`／`village=`／`table=` 在舊版會被當成認不得的參數拿掉，不影響其他頁。
- **推送前閘門**（本機，Node 22，合併後的 `6bf64d1c`，stack 用獨立庫 `ivy_website_workbench1017_e2e_test`、埠 8731／3731）：admin typecheck 0 錯；`e2e:build` 後 stack 全套 155 passed（5.9 分鐘）；web vitest 103 檔 1,258 passed；admin vitest 174／175 檔、2,925 passed、1 skipped，唯一失敗是 `admissionsView` (h) 的 5 秒逾時（當時別的 session 在跑 pytest，load 10→91；和基準 `d196036b` 交替比較耗時沒有差別，單獨跑會過）。後端 pytest 本機沒跑（後端沒改，交給 CI）。
- **CI**：main run 38985934548（`6bf64d1c`）00:20:43Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success（admin 那支在 CI 上也過了），Deploy Railway production 00:26:11Z–00:30:25Z success。
- **正式 `release.json`**：base commit `6bf64d1ca067c6649d385c3ec853a554303f2498`，snapshot `3fddaa16…`，created `2026-10-17T00:26:32Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；`/api/website/v1/admin/admissions/area?campus_key=yihua` 回 401。
- **待使用者**：登入正式後台看 `/admin/admissions-stats?campus=yihua&sub=area`（在籍學生點、里卡片、六個表格分頁；本機只拍測試庫）；「近 12 個月全範圍淨遷入」那句新版沒有顯示，要不要放回待決定。

## 2026-10-17 入學頁拿掉過時的補助券（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `fix/admission-subsidy-20261017` 到 main（`9db0fe48..877c9453`，fast-forward、沒有開 PR）。內容見 README 頂部「入學頁拿掉過時的補助券」：只改 `web/server/data/site-fixture.json` 的入學頁文案（清空三張補助券、收退費說明拿掉「補助款撥到園再轉發」）和對應的測試資料。沒有 migration、沒有新環境變數、依賴檔沒有變動。
- **回退**：直接切回上一版映像即可（只差 fixture 文案）。
- **推送前閘門**（本機，Node 22，獨立測試庫 `ivy_website_admsub_test`／`_e2e_test`，跑完已刪）：讀 fixture 的後端測試 272 passed；web typecheck 0 錯、vitest 103 檔 1,258 passed；`e2e:build` 後 stack 的 `hydration`、`a11y`、`keyboard` 三支（涵蓋 `/admission`）49 passed，stack 全套沒跑。
- **CI**：main run 38983323139（`877c9453`）23:48:21Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 23:54:25Z–23:58:38Z success。
- **正式 `release.json`**：base commit `877c9453b50b26c3836c39b945bc63d6cf3cbfb5`，snapshot `b7cc7b2e…`，created `2026-10-16T23:54:47Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；`/admission` 回 200，HTML 裡「教育部補助」「15,000」「高雄市政府補助」「特殊家庭」「撥款到園」「補助券」「政府補助」都是 0 次、`ap-coupon` 0 個；「私立幼兒園 2–6 歲育兒津貼」表、新的收退費說明、退費規定都在。
- **待使用者／園方**：同頁「預先繳交訂位金 5,000 元」超過「高雄市教保服務機構收退費辦法」預收學費 1,500 元上限，這次沒動。

## 2026-10-17 後台第 3 波：預約表單預計入學時間＋預約案件排除標記（main CI 部署，migration 只新增）

- **提交**：使用者在本機推 `feature/admin-wave3-20261015` 到 main，兩次都是 fast-forward、沒有開 PR。內容見 README 頂部「預約表單預計入學時間、預約案件排除標記」、DESIGN.md 同名兩節、規格 `docs/specs/2026-10-15-visit-expected-start-design.md`、`docs/specs/2026-10-15-visit-exclusion-design.md`（各有 §7 實作紀錄）。
  - 第一次 `f80c304c..df8cf21c`（10-16 15:39Z）：run 38925681075 的 Frontend (web) 紅，Deploy 被跳過，正式站留在 `f411c53a`。原因是第 3 波新增的 `web/tests/visit-expected-start-manage.spec.ts` import `@vue/test-utils`，main 同一天在 `fecb3b33` 已把它從 web 依賴拿掉；worktree 的 `web/node_modules` 還留著舊套件，所以本機全套是綠的。
  - 第二次 `df8cf21c..718a127b`：`718a127b` 把那支測試改成 `createApp` 掛載（斷言不變，突變驗證過），web 重新 `npm ci` 後全套 103 檔通過。
- **migration**：`b7e3c1a9d5f2`（接 `5c8e1f3a9d27` 第 2 波退出原因分類）在 `visit_requests` 加可空欄位 `expected_start` 與格式 CHECK；`d4a8f2c6e913` 加 `excluded_at`、`excluded_by`（→ users，SET NULL）、`exclude_reason`、`exclude_note` 與兩條 CHECK。只加可空欄位，升級不改既有資料，所以沒有備份。沒有新環境變數；依賴檔沒有變動。
- **回退**：舊映像不認得 `d4a8f2c6e913`，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade 5c8e1f3a9d27`（預計入學時間與排除標記的欄位會一起刪掉），再切舊映像。
- **推送前閘門**（本機，Node 22，獨立測試庫 `ivy_website_wave3_1015_test`／`_e2e_test`）：`707951e2` 後端全套 3,736 passed／1 skipped、admin vitest 168 檔 2,704 passed／1 skipped、web vitest 103 檔 1,258 passed、admin 與 web typecheck 無錯誤、契約 `--check` 兩項一致、stack 全套 151 passed（視覺基準不用更新）；alembic 單一 head `d4a8f2c6e913`。之後 `a2db0f98` 重跑排除相關的後端 54 項與 admin 24 項；`718a127b` web 重新 `npm ci` 後全套 1,258 passed、typecheck 0 錯。
- **CI**：main run 38978661677（`718a127b`）22:56:23Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 23:01:48Z–23:06:29Z success，E2E 23:07:26Z 結束。
- **正式 `release.json`**：base commit `718a127b8dedf9ec8bc726c0f3332eff1714ebfa`，snapshot `6252e220…`，created `2026-10-16T23:02:14Z`。
- **線上唯讀檢查**（未登入，2026-10-16T23:08Z）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空（`last_completed_at` 23:07:17Z；API 有起來代表 schema 已到 `d4a8f2c6e913`）；首頁、`/admin/`、`/visit`、`/visit/manage` 都回 200；`POST /admin/visit-requests/{id}/exclude` 與 `GET /admin/visit-requests?excluded=hide` 未登入回 401；官網 `/visit` 的 chunk 有「預計入學時間」；後台 lazy chunk 裡 `VisitDetailView-*.js` 有「標記為排除（測試或重複）」與匿名化案件的提示、`VisitRequestsView-*.js` 有「已排除・」「隱藏已排除」、`AdmissionsStatsView-*.js` 有「筆測試或重複的預約已排除」、`PrivacyPolicyView-*.js` 有「預計入學時間」。
- **待使用者／園方**：登入正式後台看一次案件明細的排除入口與橫幅、列表的「隱藏已排除」；已發布的隱私權政策要在後台補「預計入學時間」一項再發布（後台草稿已補）；家長只改預計入學時間也會寄「預約已變更」信（目前和改其他欄位一致，可推翻）。

## 2026-10-16 密碼雜湊改直接用 bcrypt、九月的日期紀錄移到 docs/changelog（main CI 部署，沒有 migration）

- **提交**：`feature/passlib-docs-20261016` 三個 commit（`17382f43`..`f411c53a`），從 main `585d3fc2` 開出、期間 main 沒有前進，使用者推 main（fast-forward `585d3fc2..f411c53a`，沒有開 PR）。內容見 README 頂部「密碼雜湊改直接用 bcrypt、九月的日期紀錄移到 docs/changelog」。
- **migration**：沒有。依賴變動：拿掉 `passlib`、`bcrypt` 4.0.1→5.0.0（`backend/uv.lock` 用 uv 0.8.22 重產）。雜湊格式相同，既有帳號不用重設密碼；沒有新環境變數，沒有備份。回退可直接切回上一個映像（舊映像的 passlib 讀得了新程式產生的雜湊）。
- **推送前閘門**：本機後端全套 3579 passed／1 skipped（`ivy_website_passlib1016_test`）、`deploy/tests` 22 項通過；feature 分支 CI run 38910202999（`f411c53a`）Frontend web／admin、Backend 三組、E2E 全部 success，pip-audit「No known vulnerabilities found」。
- **CI**：main run 38911854207（`f411c53a`）13:57:09Z 開跑，全部 success；Deploy Railway production 14:02:24Z–14:07:17Z。
- **正式 `release.json`**：base commit `f411c53a`，snapshot `666bb7c88c3e…`，created `2026-10-16T14:02:47Z`，`web+api`。
- **線上檢查**（2026-10-16T14:09Z）：health `status: ok`、`environment: production`、`fixture_enabled: false`、`last_failed_steps` 為空（API 能啟動代表 import 時的 bcrypt `hashpw` 正常）；`/`、`/admin/login` 回 200；以不存在的帳號 `smoke-test-20261016@example.com` 打一次 `POST /api/website/v1/auth/login` 回 401「帳號或密碼錯誤」、0.68 秒（走過一次 rounds 12 的 `checkpw`），操作紀錄因此多一筆登入失敗（日常登入預設不顯示）。
- **未在線上驗證**：沒有用真實帳號登入（沒有帳密）；請使用者登入後台一次確認既有密碼照常可用。Google／LINE 登入不經密碼雜湊，沒有影響。

## 2026-10-16 清掉 web 的死 CSS 與比稿殘留（main CI 部署，沒有 migration）

- **提交**：`feature/web-deadcode-20261016` 四個 commit（`c21c8e92`..`fcf4a1b0`），推之前 rebase 到 main `d196036b`（招生統計獨立頁先上；衝突只有 README.md 頂部；那個提交沒有動 `web/`），使用者推 main（fast-forward `d196036b..fcf4a1b0`，沒有開 PR）。內容見 README 頂部「清掉 web 的死 CSS 與比稿殘留」。
- **migration**：沒有。只刪 CSS、死函式、兩個沒用的測試套件（`web/package-lock.json` 變動）與後台兩個範本 SVG；沒有新環境變數，沒有備份。回退可直接切回上一個映像。
- **推送前閘門**：feature 分支 CI run 38879238782（`0bf3e44d`）Frontend web／admin、Backend 三組、E2E 全部 success；最後一次 rebase 後 `web/` 與它完全相同。本機：web vitest 101 檔 1227 passed、web／admin typecheck 0 錯、admin vitest 165 檔 2599 passed／1 skipped、`nuxt build` 成功；dev server 75 個狀態的 computed style 刪前刪後一致（方法見 README）。
- **CI**：main run 38881531499（`fcf4a1b0`）09:35:45Z 開跑（前一個 run 38879353923 剛結束），全部 success；Deploy Railway production 09:42:02Z–09:49:14Z。
- **正式 `release.json`**：base commit `fcf4a1b0`，snapshot `3419ddb9970b…`，created `2026-10-16T09:42:24Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-16T09:49Z）：health `status: ok`、`environment: production`、`fixture_enabled: false`、`last_failed_steps` 為空；`/`、`/about`、`/admission`、`/visit`、`/environment`、`/curriculum`、`/anniversary`、`/news`、`/admin/login` 都回 200。每頁內嵌 CSS（`<style>` 合計）：`/` 169→138.3 KB、`/about` 164→133.0、`/admission` 162→131.0、`/visit` 162→130.9；gzip 後首頁 HTML 66→60.5 KB。首頁與常春藤環境頁桌機、手機首屏與捲動後截圖目視正常（頁首、膠囊、手繪版面）。
- **未在線上驗證**：沒有逐頁做 computed style 比對（正式站是 CMS 內容，fixture 上做過）；選單打開、對話框等互動狀態只在 dev server 比過。

## 2026-10-16 招生統計抽成獨立側欄頁、只給總管理者（main CI 部署，沒有 migration）

- **提交**：`feature/admissions-stats-page-20261016` 一個 commit `d196036b`，使用者推 main（fast-forward `c4524ed5..d196036b`，沒有開 PR）。內容見 README 頂部「招生統計抽成獨立側欄頁、只給總管理者」、DESIGN.md「後台：招生統計抽成獨立頁、只給總管理者」。
- **migration**：沒有。權限改在 `backend/app/auth/permissions.py`：新增 `admissions.stats`（只給 super_admin），18 支統計 API 改用它；刪除 `analytics.read`（`/auth/me` 的 `effective_capabilities` 少這一項）。沒有新環境變數、沒有依賴檔變動，沒有備份。回退可直接切回上一個映像（分校管理者、接待會重新看得到統計）。
- **推送前閘門**（本機，Node 22，從 main `c4524ed5` 開、推送前 main 沒有新提交）：後端全套 3,568 passed／1 skipped（獨立測試庫 `ivy_website_admstats1016_test`）；admin `vue-tsc` 無錯誤、vitest 全套 166 檔 2,634 passed／1 skipped；契約 `--check` 兩項一致；stack 全套 147 passed（含視覺基準）。web 沒有改動，沒跑 web 測試。
- **CI**：main run 38879353923（`d196036b`）09:16:42Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 09:22:45Z–09:29:23Z。
- **正式 `release.json`**：base commit `d196036b49a65ce246af0bb30a92060047500bac`，snapshot `652b040b…`，created `2026-10-16T09:23:31Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-16T09:30Z）：`/api/website/v1/health` 回 `status: ok`、`environment: production`、`fixture_enabled: false`、`last_failed_steps` 為空；`/admin/admissions-stats` 回 200；`/api/website/v1/admin/admissions/stats` 未登入回 401；後台入口 bundle `index-r-YYHJt9.js` 有 `admissions-stats` 路由與舊連結 `tab=stats` 的轉址，lazy chunk `AdmissionsStatsView-DFdKGD98.js` 存在。
- **待使用者**：登入正式後台看側欄「招生統計」與舊連結轉址；分校管理者、接待帳號會看不到統計（含未預繳名單），這是這次的裁定。

## 2026-10-16 後台第 2 波：招生歷程兩種事件＋退出原因分類（main CI 部署，migration 只新增）

- **提交**：使用者在本機推 `feature/admin-wave2-20261015` 到 main（fast-forward `5a08b3dc..c3c6498d`，沒有開 PR）。內容見 README 頂部「招生歷程兩種事件＋退出原因分類」、DESIGN.md「招生入學：招生歷程兩種事件與退出原因分類」、規格 `docs/specs/2026-10-15-admissions-history-events-design.md`、`docs/specs/2026-10-15-withdraw-reason-category-design.md`（各有 §7 實作紀錄）。
- **migration**：`5c8e1f3a9d27`（接在 `f2b8c4d1e7a9` 附近同業比較之後）只在 `recruitment_visits` 加可空欄位 `withdraw_reason_category` 與兩條 CHECK（值在八項內、有分類必須已退出），升級不改既有資料，所以沒有備份。沒有新環境變數、沒有依賴檔變動。轉給園務的 JSONL：`columns` 鍵集合不變，`withdraw_reason` 組成「分類」或「分類：說明」，分類另放 `extensions.withdraw_reason_category`；兩種新歷程事件是官網專用、不轉。
- **回退**：舊映像不認得 `5c8e1f3a9d27`，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade f2b8c4d1e7a9`（分類欄位會一起刪掉），再切舊映像。
- **推送前閘門**（本機，Node 22）：合併第 1 波、small-fixes、ci-speed 後，`bafcf434` 後端全套 3,568 passed／1 skipped、stack 全套 147 passed；`068ee7a0` admin vitest 全套 165 檔 2,623 passed／1 skipped；admin、web typecheck 無錯誤；契約 `--check` 兩項與園務漂移檢查（`dfd230c3`）一致；alembic 單一 head。
- **CI**：main run 38857284556（`c3c6498d`）05:43:45Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production success，整個 run 05:58:35Z 結束。
- **正式 `release.json`**：base commit `c3c6498d5f619df35b576a574367bd27ad52fc7e`，snapshot `a57022a2…`，created `2026-10-16T05:49:38Z`。
- **線上唯讀檢查**（未登入，2026-10-16T05:59Z）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空（`last_completed_at` 05:58:50Z；API 有起來代表 schema 已到 `5c8e1f3a9d27`）；首頁、`/admin/`、`/visit` 都回 200；`/api/website/v1/admin/admissions/stats` 未登入回 401；後台 lazy chunk 裡 `StatsTab-*.js` 有「未預繳與退出原因」「退出原因分佈」、`constants-*.js` 有八項分類、`TransitionDialog-*.js` 有「退出原因」。
- **待使用者／園方**：既有的退出紀錄全部是「未分類」，請到招生入學 → 訪視明細篩「未分類（舊資料）」逐筆補分類；登入正式後台看一次退出對話框與「未預繳與退出原因」分頁。

## 2026-10-16 後端測試提速、後台場次 N+1、文件更正（main CI 部署，沒有 migration）

- **提交**：`feature/ci-speed-20261016` 六個 commit（`0e57b9d1`..`702e5178`），途中兩次 rebase 到 main（第 1 波、延後小問題一批與兩筆部署紀錄先上；衝突只有 README.md 頂部、`deploy/README.md` 家長自選場次標題、`docs/website-admin/operations.md` 提醒段，都是文件），使用者推 main（fast-forward `a908d815..702e5178`，沒有開 PR）。內容見 README 頂部「後端測試提速、後台場次 N+1、文件更正」。
- **migration**：沒有。正式程式只改 `GET /admin/slots` 的已占名額查法（回應形狀不變）與一行註解；其餘是測試、CI 設定與文件。沒有新環境變數、沒有依賴檔變動，沒有備份。回退可直接切回上一個映像。
- **推送前閘門**：本機後端全套在合併第 1 波後 3533 passed／1 skipped（5 分 23 秒，獨立測試庫 `ivy_website_cispeed1016_test`），之後只多了延後小問題的 `journey.py`，受影響兩檔 69 passed。feature 分支 CI run 38853918244（`de5fd51e`）Frontend web／admin、Backend 三組、E2E 全部 success；最後一次 rebase 與它只差 `deploy/README.md`。沒有在本機跑前端與 stack e2e（沒改 web、admin）。
- **CI**：main run 38854910359（`702e5178`）05:16:24Z 開跑，全部 success；Backend 三組 pytest 235／232／174 秒（前幾次 main 是 554–853 秒），Deploy Railway production 05:21:37Z–05:26:40Z。push 到開始部署 5.2 分鐘（以前 12.7–15.5）、到部署完成 10.3 分鐘（以前 18–21）；現在最長的是 E2E（11.1 分鐘，不擋部署），擋部署的是 Frontend（admin）約 4 分鐘與 Backend 約 5 分鐘。
- **正式 `release.json`**：base commit `702e5178bc6b7f76cf801506220d20737523997a`，snapshot `37ccd1152f50…`，created `2026-10-16T05:21:59Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-16T05:29Z）：`/api/website/v1/health` 回 `status: ok`、`environment: production`、`fixture_enabled: false`、`background_jobs.last_failed_steps` 為空；`/`、`/admission`、`/about`、`/visit/yihua`、`/admin/`、`/admin/login` 都回 200；`/api/website/v1/admin/slots` 未登入回 401。
- **未在線上驗證**：沒有登入後台看接待月曆的已占名額數字（行為由新測試 `test_admin_slots_uses_constant_number_of_queries` 驗）；concurrency 群組要等下一次同分支 push＋PR 才看得到效果。

## 2026-10-16 延後小問題一批修正（預約全程、參觀場次、預約完成頁、驗收 A23）（main CI 部署，沒有 migration）

- **提交**：`fix/small-fixes-20261016` 五個 commit（`f0ef179f`..`23ab4a5c`）從 `263fea2a` 開出；第一次推 main 時第 1 波剛好先上（`4f1e0603`），被拒後合併 main 成 `2d56b439`（只有 README.md 衝突、兩段都留，程式檔不重疊），使用者推 main（fast-forward `4f1e0603..2d56b439`，沒有開 PR）。內容見 README 頂部「延後小問題一批修正＋文件校正」、DESIGN.md「招生入學：預約全程漏斗」與「參觀場次」兩節。
- **migration**：沒有。API 回應形狀沒變（只改 `journey.py` 的批次條件），沒有新環境變數、沒有依賴檔變動，沒有備份。
- **推送前閘門**（本機，Node 22）：合併 main 前在 `23ab4a5c` 跑 stack 整套 145 passed；合併後在 `2d56b439` 重跑：admin、web typecheck 無錯誤，admin vitest 165 檔 2,599 passed／1 skipped，web vitest 101 檔 1,229 passed，重新 `e2e:build` 後 stack 整套 146 passed。後端只跑了受影響的三檔 53 passed，全套交給 CI。
- **CI**：main run 38851560588（`2d56b439`）04:37:16Z 排進、等第 1 波的 run 38850358405 跑完，04:47:14Z 開跑；Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 05:03:46Z–05:09:12Z success。
- **正式 `release.json`**：base commit `2d56b4390981059f09adcb95f8f5a41f0ed20955`，snapshot `31b6977e…`，created `2026-10-16T05:04:10Z`，`web+api`。這一版也一起帶上第 1 波（`4f1e0603` 之前的提交）。
- **線上唯讀檢查**（未登入，2026-10-16T05:10Z）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`background_jobs.last_failed_steps` 為空；首頁、`/admission`、`/visit`、`/about`、`/admin/` 都回 200；`/api/website/v1/admin/admissions/journey` 未登入回 401。
- **未在線上驗證**：沒有登入後台看預約全程的摘要、匯出 CSV、接待月曆的「不在開放規則內」與網址換校的詢問；沒有在正式站重送預約看完成頁文案。

## 2026-10-16 後台第 1 波：系統狀態頁＋家長參觀提醒信（main CI 部署，無 migration）

- **提交**：使用者在本機推 `feature/admin-wave1-20261015` 到 main（fast-forward `263fea2a..4f1e0603`，沒有開 PR）。內容見 README 頂部「後台第 1 波」、DESIGN.md「後台：系統狀態頁」「預約：參觀前 24 小時家長提醒信」、規格 `docs/specs/2026-10-15-admin-system-status-design.md`、`docs/specs/2026-10-15-parent-visit-reminder-design.md`（各有 §7 實作紀錄）。同一次推送也帶進第 2、3 波的規格與計畫（只有文件）。
- **migration**：無；沒有新環境變數、沒有依賴檔變動。新權限 `system.status` 只給總管理者。
- **回退**：沒有 schema 變動，可直接切回上一個映像。
- **推送前閘門**（本機，Node 22；合併 `origin/main` `e420e9f2`／`263fea2a` 後在 `4205463d`）：後端全套 3,518 passed／1 skipped，另 14 個 error 全是本機 PostgreSQL「too many clients」（同時間別的 session 在用），所在 12 個檔案單獨重跑 247 passed；admin vitest 全套 165 檔 2,593 passed／1 skipped；admin、web typecheck 無錯誤；契約 `--check` 兩項一致；stack 全套 145 passed。
- **CI**：main run 38850358405（`4f1e0603`）04:23:20Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production success，整個 run 04:47:11Z 結束。
- **正式 `release.json`**：base commit `4f1e060381c2c2d9f9284752daed46ee3aabcedc`，snapshot `c29c58eb…`，created `2026-10-16T04:40:54Z`。
- **線上唯讀檢查**（未登入，2026-10-16T04:48Z）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空（`last_completed_at` 04:47:51Z）；首頁、`/admin/`、`/visit` 都回 200；新端點 `/api/website/v1/admin/system-status` 未登入回 401（路由已掛）。
- **待使用者**：登入正式後台看「系統 → 系統狀態」，確認寄信（SMTP）、Turnstile 等列的實況；寄信已設定的話自己按一次「寄一封測試信給我」（會寄真信到自己的帳號）。正式站沒設 SMTP 之前，家長提醒信一律 skipped。

## 2026-10-16 區域分析：附近同業收費（main CI 部署，migration 只新增）

- **提交**：使用者在本機先推 `feature/peer-fees-20261015`（CI run 38841989719 全綠、部署照設計跳過），再推到 main（fast-forward `303df4bf..e420e9f2`，24 個 commit，沒有開 PR）。內容見 README 頂部「區域分析：附近同業收費」、DESIGN.md「附近同業收費」、規格 `docs/specs/2026-10-15-peer-comparison-design.md`。
- **migration**：`f2b8c4d1e7a9`（接在 `f2a7c1e9d4b3` 之後）只新增 `geo_kindergarten_fees` 表、`geo_kindergartens` 四欄、`geo_babycare` 五欄，並放寬 `ck_geo_dataset_status_dataset` 多收 `kindergarten_fees`；升級不改既有資料，所以沒有備份。沒有依賴檔變動、沒有新環境變數。
- **回退**：舊映像不認得 `f2b8c4d1e7a9`，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade f2a7c1e9d4b3`，再切舊映像（見下方「幼兒園收費與托嬰明細」）。
- **推送前閘門**（本機，Node 22，`db80b1f5`；rebase 到 `303df4bf` 後和測過的版本只差 main 那份 `deploy/README.md`）：後端全套 3,446 passed／1 skipped；admin vitest 全套 164 檔 2,571 passed／1 skipped；admin typecheck 無錯誤；契約 `--check` 兩項一致；alembic 單一 head；重新 `e2e:build` 後 stack 整套 144 passed。真實資料閘門（本機完整網路同步）：收費 114 學年 603 所、托嬰明細 152 所，義華 3 公里數字和規格 §2 一致，五校都對到本校。
- **CI**：main run 38842036783（`e420e9f2`）02:45:13Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright 全部 success，Deploy Railway production 03:01:11Z–03:07:33Z success。
- **正式 `release.json`**：base commit `e420e9f28676436f6c29a7bf678f96800eb5af25`，snapshot `203a14a9…`，created `2026-10-16T03:01:34Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-16T03:08Z）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；首頁、`/admission`、`/visit`、`/admin/` 都回 200；新端點 `/api/website/v1/admin/admissions/area/fees` 未登入回 401「未登入」。
- **還沒確認**：第一輪背景同步的結果。收費與托嬰明細「從沒匯入過」，api 重新部署後的第一輪背景同步就會抓（不用 `--force`），全域同步鎖內多約 5–6 分鐘。請在 Railway Postgres 的 Database 分頁跑：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset in ('kindergartens','kindergarten_fees','babycare');`、`select age, count(*) from geo_kindergarten_fees group by age order by age;`、`select count(*), count(monthly_fee), count(evaluation_grade), count(quasi_public) from geo_babycare where is_active;`。預期 `kindergarten_fees` 的 label 是 `114`、各年齡約 600 列（2 歲約 490）、托嬰營業中幾乎每所都有 `quasi_public`。
- **幽靈園所**：上一筆的名單修正要等下一輪幼兒園同步（約 10-21）才下架 47 所；在那之前同業統計可能混進那幾所停辦園所，名單同步後自動消失。
- **未在線上驗證**：登入後的「附近同業收費」區塊、附近清單的收費與托嬰月費。這裡沒有讀 Railway 的權限，沒看 Railway 日誌。

## 2026-10-16 幼兒園營業中改以教育部名單判斷（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `fix/kindergarten-registry-20261015` 到 main（fast-forward `9dbf413f..54031d7c`，14 個 commit，含併入當時 main「在籍學生分布」的 merge `51bd6710`，沒有開 PR）。內容見 README 頂部「幼兒園營業中改以教育部名單判斷」、DESIGN.md「停辦怎麼知道」、規格 `docs/specs/2026-10-15-kindergarten-registry-design.md`、`backend/app/admissions/geo_data/README.md`「幼兒園停辦回補」。
- **migration**：無；alembic head 仍是 `f2a7c1e9d4b3`（在籍學生那一輪帶進來的）；沒有依賴檔變動；沒有備份。新增設定 `WEBSITE_GEO_KINDERGARTENS_REGISTRY_URL`（有預設值，正式站不用設）。
- **回退**：可直接切回前一個映像（只改同步邏輯、CLI 參數與後台小字，沒有新表、新欄位）。但第一輪新邏輯同步之後寫進 `geo_provider_events` 的停辦事件與下架的 `is_active` 不會因回退而復原。
- **推送前閘門**（本機，Node 22，合併 main 後在 `51bd6710`）：後端全套 3,316 passed／1 skipped；admin vitest 全套 161 檔 2,532 passed／1 skipped；admin typecheck 無錯誤；重新 `e2e:build` 後 stack `admissions-area.spec.ts` 15 passed。
- **CI**：main run 38825639162（`54031d7c`）23:47:12Z 開跑，Frontend web／admin、Backend 三組、E2E／Playwright、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `54031d7ce571fe0e398cfaf87a4f1d924c13c07e`，snapshot `3ce5715a…`，created `2026-10-16T00:03:07Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-16T00:31Z）：`/api/website/v1/health` 回 `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；首頁、`/admission`、`/visit`、`/admin/` 都回 200；`/api/website/v1/admin/admissions/area/changes` 未登入回 401。
- **還沒生效**：新判斷要等下一輪幼兒園同步（每 7 天；上一輪推測 10-14，所以約 10-21，未查正式庫確認）。要立刻生效：先確認名單筆數正常（`curl -s https://kiang.github.io/ap.ece.moe.edu.tw/data/%E9%AB%98%E9%9B%84%E5%B8%82.csv | wc -l` 約 690），再在 api 跑 `python -m app.cli geo-sync --force`（會連門牌一起強制重抓，連不到高雄市資料平台時門牌 failed、結束碼 1，幼兒園照樣更新）。預期與查法見上方 README 與本檔「公開地理資料同步」的轉換輪說明：營業中約 689、停辦事件 16、依回補檔下架 33、改名下架 14。
- **未在線上驗證**：登入後的區域分析畫面（附近幼兒園少掉幽靈園所、變化列表出現停辦、新小字）；第一輪同步結果。這裡沒有讀 Railway 的權限，沒看 Railway 日誌。

## 2026-10-15 在籍學生分布（main CI 部署，migration 只新增兩張表）

- **提交**：使用者在本機推 `feature/enrolled-map-20261015` 到 main（fast-forward `1ca98981..9dbf413f`，24 個 commit，含合併 origin/main `1ca98981` 的 merge `42984079`，沒有開 PR）。內容見 README 頂部「在籍學生分布」、規格 `docs/specs/2026-10-15-admissions-enrolled-map-design.md`、DESIGN.md「招生入學：區域分析」。
- **migration**：`f2a7c1e9d4b3`（接在 `c6a9e3f15d27` 後），只新增 `enrolled_rosters`、`enrolled_student_points` 兩張表，不改既有資料，沒有備份；API 啟動時自動套用。
- **回退**：可直接切回前一個映像（舊程式不讀新表）；要連資料一起拿掉就 `enrolled-import --clear --campus yihua`，或 `alembic downgrade c6a9e3f15d27`（刪兩張表）。
- **推送前閘門**（本機，Node 22；合併 origin/main 後的 `42984079`）：後端全套 3,256 passed／1 skipped；admin vitest 全套 161 檔 2,531 passed／1 skipped；admin 與 web typecheck 無錯誤；契約檢查一致；完整 stack 套件（重新 build）142 passed。
- **CI**：main run 38821712749（`9dbf413f`）23:08:10Z 開跑，23:27:36Z 完成（19.4 分），全綠：Frontend web 1.6 分、admin 5.9 分；Backend 三組 14.1／12.2／15.0 分；E2E／Playwright 9.9 分；Deploy Railway production 4.3 分（23:23:16Z 開始）。
- **正式 `release.json`**：base commit `9dbf413ff27e296ca4c46132502117e0127d8494`，snapshot `1804b6b9…`，created `2026-10-15T23:23:39Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`fixture_enabled: false`、`last_failed_steps` 為空；首頁與 `/admin/` 回 200；`/admin/admissions/area/enrolled` 未登入回 401（路由已掛）。
- **在籍學生匯入**（照上方「在籍學生匯入」步驟，2026-10-16 台北時間）：義華清冊在本機比對（門牌 115-10）產生去識別 JSON（34,322 bytes），agent 用 `railway volume -p d606df61-… -e production files -v api-volume upload` 上傳到 `/enrolled-yihua-20261015.json`（`-p` 要用專案 ID，寫專案名稱會回 Project not found）；使用者用 `!` 執行 `railway ssh … --service api -- python -m app.cli enrolled-import --file /data/enrolled-yihua-20261015.json`，輸出「匯入 yihua：192 位（有點 180 位），清冊日期 2026-10-15」，沒有門牌版本提醒（正式站仍是 115-10）。volume 上的 JSON 由使用者自行刪除。
- **未在線上驗證**：登入後的「在籍學生」畫面（本機用真資料與真底圖看過 1440／390）。其他四校尚未匯入，按鈕停用並寫「尚未匯入在籍名冊。」。

## 2026-10-15 區域分析驗證後的修正：國小學區整里／部分、招生機會沒填地址（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `fix/area-data-fixes-20261015` 到 main（fast-forward `aae0debc..15a81e60`，3 個 commit：`1cebdae8` 學區、`c8b42478` 招生機會文案、`15a81e60` 文件，沒有開 PR）。內容見 README 頂部「區域分析驗證後的修正」、`backend/app/admissions/geo_data/README.md`、兩份規格的 10-15 更正。
- **migration**：無；alembic head 仍是 `c6a9e3f15d27`；沒有依賴檔變動；沒有備份。學區對照檔隨程式提交，部署後就生效。
- **回退**：可直接切回前一個映像（API 只多一個回應欄位 `no_address_visit`，沒有新表、新欄位）。
- **推送前閘門**（本機，Node 22）：後端全套 3,158 passed／1 skipped；admin vitest 全套 161 檔 2,507 passed／1 skipped；admin typecheck、契約檢查一致；stack `admissions-area.spec.ts` 13 passed。
- **CI**：main run 38766809138（`15a81e60`）16:10:58Z 開跑，16:28:52Z 完成（17.9 分），全綠：Frontend web 2.0 分、admin 6.2 分；Backend 三組 12.5／12.2／11.3 分；E2E／Playwright 12.5 分；Deploy Railway production 5.2 分（16:23:37Z 開始）。
- **正式 `release.json`**：base commit `15a81e603378c67d596d261bf13cfb71364caae9`，snapshot `4b00863c…`，created `2026-10-15T16:24:02Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`fixture_enabled: false`；首頁、`/admission`、`/visit`、`/admin/` 都回 200；`/area/opportunity` 未登入回 401；後台 lazy chunk（121 個）裡 `areaFormat-*.js` 有「參觀率不到 0.1%」與 `no_address_visit`、`StatsTab-*.js` 有「沒填地址、只到區、未定位的訪視」。
- **同日的正式資料操作**（不依賴這次部署）：使用者重匯 114S4–115S3 新成屋，七賢一路 63 筆重比，`unplaced` 63 → 0（見下方「公開地理資料同步」的跨區界道段落）。
- **未在線上驗證**：登入後的畫面與 `/area/opportunity`、`/area/trends` 的新值（推送後讀時登入 session 已過期，被導到登入頁）。預期：義華招生機會寫「另有 3 位沒填地址」、「參觀率不到 0.1%」；依國小學區新甲國小「9 里＋部分 1 里」、大東國小「5 里」。

## 2026-10-15 預約全程漏斗與退出時點（main CI 部署，沒有 migration）

- **提交**：使用者在本機直接推 `feature/booking-journey-20261015` 到 main（fast-forward `7ae6de45..59f4d2a1`，17 個 commit，沒有開 PR）。feature 分支先推過一次，CI run 38675440483 六個 job 全 success，Deploy 照預期 skipped。內容見 README 頂部「預約全程漏斗與退出時點」、DESIGN.md「招生入學：預約全程漏斗與退出時點」、規格 `docs/specs/2026-10-15-booking-journey-design.md`（§8 是實作中的裁定）、計畫 `docs/superpowers/plans/2026-10-15-booking-journey.md`。
- **migration**：無；alembic head 仍是 `c6a9e3f15d27`；沒有依賴檔變動；沒有備份。
- **回退**：可直接切回前一個映像（新增的是唯讀 API 端點與後台畫面，沒有新表、新欄位）。
- **推送前閘門**（本機，Node 22）：
  - 後端全套 3,136 passed／1 skipped（跑在 `975bad7a`；其後 `backend/app` 與契約沒有變動，只改兩個預約全程測試檔，那兩檔在 `6e040835` 另跑 44 passed）；`ruff` 無錯誤。
  - 後台 vitest 全套 161 檔 2,506 passed／1 skipped；admin 與 web typecheck、契約檢查（不經 `uv run`）一致。
  - 完整 stack 套件（重新 build）140 passed，含新增的 2 個預約全程案例。
- **CI**：main run 38677552289（`59f4d2a1`）03:41:14Z 開跑，04:01:54Z 完成（20.7 分），全綠：
  - Frontend web 1.5 分、admin 6.6 分；Backend 三組 15.2／12.5／10.5 分；E2E／Playwright 10.6 分；Deploy Railway production 5.3 分（03:56:36Z 開始）。
- **正式 `release.json`**：base commit `59f4d2a1bdbbf52a2a01d87a0a9dd04cb6e1e603`，snapshot `5f6aa0a6…`，created `2026-10-15T03:56:58Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-15T04:03Z）：
  - `/api/website/v1/health` 回 `status: ok`，`fixture_enabled: false`，`last_failed_steps` 為空（背景工作 04:01:30Z 完成一輪）。
  - 首頁、`/admission`、`/visit`、`/about`、`/anniversary`、`/admin/` 都回 200（0.15–0.60 秒）。
  - `GET /api/website/v1/admin/admissions/journey` 未登入回 401（路由已掛）。
- **未在線上驗證**：
  - **登入後的畫面**（招生入學 → 統計分析 → 預約全程）：只有本機 Playwright 截圖與 CI 的 E2E，沒有登入正式後台看過，也沒看手機 390px 的正式畫面。
  - **正式資料的連結率**：招生訪視連到預約的比例沒查，所以漏斗後半段的數字在正式資料上是否可信未驗證（招生功能關閉期間到場、事後沒補建的案件會讓後半段偏低）。查法（Railway Postgres 的 Database 分頁，尚未執行）：`select count(*) filter (where visit_request_id is not null) as linked, count(*) as total from recruitment_visits where visit_date >= current_date - 90;`；已到場的預約有幾成有訪視：`select count(*) filter (where exists (select 1 from recruitment_visits v where v.visit_request_id = r.id)) as with_visit, count(*) as completed from visit_requests r where r.status = 'completed' and r.created_at >= now() - interval '90 days';`。
  - 這裡沒有讀 Railway 的權限，沒看 Railway 日誌。

## 2026-10-14 多年出生數走勢（main CI 部署，沒有 migration）

- **提交**：使用者在本機直接推 `feature/birth-series-20261014` 到 main（fast-forward `c13f2c88..ad7352d5`，16 個 commit，沒有開 PR），其中 `2054facd` 是併入 main 當時「里的變化 B2」的 merge commit。內容見 README 頂部「多年出生數走勢」、DESIGN.md「招生入學：多年出生數走勢」、規格 `docs/specs/2026-10-14-birth-series-design.md`。
- **migration**：無。`geo_village_births` 結構不變，只改保留月數；alembic head 仍是 `c6a9e3f15d27`。沒有備份。
- **回退**：可直接切回前一個映像（沒有 migration）。舊程式下一次寫入出生時會把多出的月份裁回 25 個月，資料不會壞；舊程式仍抓 ODRP010，ODRP010 缺的月份照舊缺。
- **推送前閘門**（本機，合併 main 之後）：
  - 後端全套 3,093 passed／1 skipped；後台 vitest 全套 159 檔 2,468 passed／1 skipped；admin 與 web typecheck、`contract:check` 一致。
  - 完整 stack 套件（重新 build）138 passed，含新增的 2 個出生走勢案例。
- **CI**：main run 38653363933（`ad7352d5`）2026-10-14T23:19:34Z 開跑，23:37:20Z 部署完成（17.8 分），全綠：
  - Frontend web 1.4 分、admin 6.0 分；Backend 三組 10.8／8.7／13.8 分；E2E／Playwright 10.6 分；Deploy Railway production 3.9 分（23:33:28Z 開始）。
- **正式 `release.json`**：base commit `ad7352d5dc26dddc888741d3980d98afb25b1401`，snapshot `3705095a…`，created `2026-10-14T23:33:56Z`，`web+api`。
- **線上唯讀檢查**（未登入，2026-10-15 00:25Z）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空（背景工作 00:25:31Z 完成一輪）。
  - 首頁、入學、預約、`/admin/` 都回 200（0.17–0.79 秒）。
  - `GET /api/website/v1/admin/admissions/area/trends` 未登入回 401（路由已掛）。
- **未在線上驗證**：
  - **出生回補第一輪**：正式站出生表原本 21 個月（見上一段紀錄），`WEBSITE_GEO_AUTO_SYNC=true` 已開，部署後第一輪應回補到視窗起點 109-10（預估約 50 個請求、5～8 分鐘、約 55 MB，**實際沒看到**：這裡沒有讀 Railway 的權限）。Railway 連得到 ris.gov.tw 已在 10-14 第一輪同步實測；72 個月回補的請求數、時間與用量沒實測。
  - 查法（Railway Postgres 的 Database 分頁）：`select min(month), max(month), count(distinct month) from geo_village_births;`，補完後預期 `109-10`／最新月份／`71`（111-03 兩個資料集都查無，是永久缺月）；`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset in ('births', 'migration');`，births 的 `checked_at` 在補完那一輪才更新、`last_error` 應為空。第一輪若 `last_error` 寫「同步超過 20 分鐘」或「可能被來源擋下」，隔天看 `min(month)` 有往前推就不必手動介入。
  - 另查 `select min(month) from geo_village_migration;`：確認正式站遷入遷出是 25 個月齊全；若比視窗短，每天會多問缺的月份（每個月份一個請求）。
  - 登入後的畫面（「近幾年的出生數」）：只有本機 Playwright 截圖與 CI 的 E2E。
  - 20 位門檻同時套到「比前一年同期」那句：1 公里這類小半徑原本顯示的百分比可能變成不顯示，沒有正式資料可算會不會發生。

## 2026-10-14 里的變化 B2：新屋交屋上畫面與跨區界道比對（main CI 部署，沒有 migration）

- **提交**：使用者在本機推 `feature/village-new-homes-b2-20261014` 到 main（fast-forward `03eaa872..eb5779bf`，5 個 commit）：`e1b058f1` 跨區界道比對、`34bc5084` B2 本體、`69cca639` 合併組在地圖上依各里自己的筆數上色（和規格 §5.6 的刻意差異，可單獨還原）、`314492a9` 文件、`eb5779bf` 併入 main 當時的托嬰部署紀錄 `03eaa872`。內容見 README 頂部 10-14「B2 段」、DESIGN.md「招生入學：里的變化」、規格 §18。
- **migration**：沒有，不改既有資料，所以沒有先備份。要退可直接切回前一個映像（沒有新表、新欄位；API 新增的是回應欄位）。**已存的新成屋列與訪視是用舊規則比對的，新規則要等下一次門牌換版（或重匯新成屋）才會重比**，所以線上七賢一路 61–95 號那 63 筆目前仍是「只到區」。
- **推送前閘門**（本機，Node 22；各數字跑在哪個 commit 見 README 頂部驗證條）：
  - 後端 geo／招生／稽核／權限相關 1232 passed（`69cca639`；不是後端全套，全套由 CI 跑）。
  - 後台 vitest 全套 157 檔、2456 passed、1 skipped（`--testTimeout=60000`）；`typecheck` 無錯誤；契約 `export_openapi.py --check` 與 `check-contract-types.mjs` 一致。
  - stack 端到端只跑區域分析：`admissions-area.spec.ts` 11 passed（含 1440／390 不橫向溢出）。
- **CI**：main run 38575188946（`eb5779bf`）13:50:17Z 開跑，14:10:33Z 部署完成（20.3 分），全綠：
  - Frontend web 1.6 分、admin 5.8 分；Backend 三組 9.2／12.1／14.2 分；E2E／Playwright 10.7 分；Deploy Railway production 5.9 分（14:04:39Z 開始）。
- **正式 `release.json`**：base commit `eb5779bf2d5a57387f6c2e0fe4ae67aafb33fd81`，snapshot `723f817d…`，created `2026-10-14T14:05:04Z`，`web+api`。
- **線上唯讀檢查**（未登入，約 14:15Z）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空（背景工作 14:11:27Z 完成一輪）。
  - 後台 lazy chunk（`AreaMap`、`areaFormat`、`StatsTab`）含「近 4 季新屋」「新屋交屋」「新成屋資料尚未匯入」「0 筆或在半徑外」與 `new_homes_by_code`。
  - **沒驗到**：登入後的實際畫面與 `/area/trends` 的回應欄位（要登入）。請使用者登入後台看「統計分析 → 區域分析」的「里的變化」表（多「近 4 季新屋」欄）與地圖第五個著色「新屋交屋」。

## 2026-10-14 托嬰中心與園所異動（main CI 部署，1 支 migration）

- **提交**：使用者在本機直接推 `feature/provider-changes-20261014` 到 main（fast-forward `3fb67463..1f472d15`，28 個 commit，沒有開 PR）；其中 `fc404ff7` 是併入「里的變化」的 merge commit，`1f472d15` 併入 main 當時的部署紀錄 PR #46。內容見 README 頂部 10-14「托嬰中心與園所異動」、DESIGN.md「招生入學：托嬰中心與園所異動」、規格 `docs/specs/2026-10-14-provider-changes-design.md`。
- **migration**：`c6a9e3f15d27`（接在 `e4f1a8c6b203` 之後，alembic 單一 head）：新增 `geo_babycare`、`geo_provider_events`，`geo_kindergartens` 加 `registered_on`，`geo_dataset_status` 加 `baseline_on` 並放寬 `ck_geo_dataset_status_dataset`（多收 `babycare`）。不改既有資料，所以沒有先備份。API 啟動時自動 `alembic upgrade head`；部署成功表示已套用，**沒有直接查 `alembic_version`**。
- **回退**：舊映像不認得 `c6a9e3f15d27`，`check_schema.py` 會擋（見 CICD.md）。要退先用新映像跑 `alembic downgrade e4f1a8c6b203`（刪兩張新表與兩個新欄位、約束改回、刪掉 `babycare` 狀態列，已記的異動一併消失），再切舊映像。
- **推送前閘門**（本機；各數字跑在哪個 commit 見 README 頂部驗證條）：
  - 後端全套（`fc404ff7`）3,067 passed／1 skipped。
  - 後台 vitest 全套 157 檔：第一次 6 檔共 11 個案例在高負載下逾時（`Test timed out in 5000ms`），改 `--testTimeout=60000` 重跑 182 passed；admin 與 web typecheck、`contract:check` 一致。
  - 完整 stack 套件 130 passed、6 項逾時（27.7 分，當時別的專案同時在跑測試）；那 6 項重跑後都通過，沒有在乾淨負載下一次跑完整套。
- **CI**：main run 38535057966（`1f472d15`）08:25:58Z 開跑，08:48:43Z 部署完成（22.8 分），全綠：
  - Frontend web 1.3 分、admin 5.6 分；Backend 三組 16.4／12.1／13.7 分；E2E／Playwright 8.6 分；Deploy Railway production 6.2 分（08:42:31Z 開始）。
- **正式 `release.json`**：base commit `1f472d152b6ab31014d8175063cfb487759d7d7d`，snapshot `83fdd913…`，created `2026-10-14T08:42:54Z`，`web+api`。
- **線上唯讀檢查**（未登入，08:50Z）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空（背景工作 08:48:40Z 完成一輪）。
  - 首頁、入學、預約、`/admin/` 都回 200（0.24–0.46 秒）。
  - `GET /api/website/v1/admin/admissions/area/babycare`、`/area/changes` 未登入回 401（路由已掛）。
- **未在線上驗證**：
  - **自動同步第一輪**：使用者已在 api 開 `WEBSITE_GEO_AUTO_SYNC=true`（見下一段紀錄）。api 啟動約 30 秒後第一輪會把幼兒園補上設立日、建立基準日（`baseline_on` 空算到期，第一次只建基準、不寫事件），並第一次匯入托嬰名單（高雄約 160 筆、營業 151）。Railway 連不連得到來源沒實測（這裡沒有讀 Railway 的權限）；連不到時各自寫 `last_error`。看狀態的 SQL 在下方「托嬰名單與園所異動」。
  - 登入後的畫面（切換托嬰名單、「附近園所的變化」、地圖托嬰菱形圖層）：只有本機 Playwright 截圖與 CI 的 E2E；托嬰菱形與「孩子增減」減少色疊在一起的畫面沒有實際看到（fixture 沒有孩子增減資料）。
  - 規格 P7（準公共續約護欄）的取捨、`--force` 一旗兩義、殘缺檔檢查只比淨數量，都在等使用者裁定，見 README 頂部 10-14 段與規格。

## 2026-10-14 招生區域「里的變化」A、C、D、B1 段（main CI 部署，3 支 migration）

- **提交**：使用者要求合併，06:36–06:38Z 依序把 PR #40（A 段：各里出生、遷入遷出、孩子增減，`d2f75ea8`）、#43（C 段：各里所得，`ae192c76`）、#44（D 段：國小學區，`0e7fdf39`）、#45（B1 段：新成屋同步與比對、不上畫面，`1cddfc3a`）以 merge commit 併入 main（`5fe246ba..1cddfc3a`）。內容見 README 頂部 10-14 四段、規格 `docs/specs/2026-10-14-admissions-village-trends-design.md` §14–§17。
- **migration**：`c5e9a1f3b7d2`（`geo_village_births`／`geo_village_migration`／`geo_village_ages`）、`d8b3f6a2c914`（`geo_village_income`）、`e4f1a8c6b203`（`geo_new_home_sales`），三支都只新增表、把 `ck_geo_dataset_status_dataset` 放寬成多收 `births`、`migration`、`income`、`new_homes`，不動既有資料，沒有備份（`deploy/CICD.md` 只要求刪改既有資料的 migration 先備份）。
- **回退**（2026-10-14 托嬰那次部署時更正）：**不能**直接切回 `5fe246ba` 的映像——舊映像不認得 `c5e9a1f3b7d2`、`d8b3f6a2c914`、`e4f1a8c6b203`，`check_schema.py` 會擋、停站（見 CICD.md）。要退先用新映像 `alembic downgrade b4d7e1a92c58`（刪掉這三支建的新表、約束改回，已匯入的資料消失、同步會重抓），再切舊映像。
- **推送前閘門**（各分支，本機）：
  - C 段後端全套 2,835 passed／2 failed，失敗的是 `test_geo_sync` 兩項（假網站缺所得來源），已在 `f7525dbc` 修正。
  - 後台 vitest 全套 156 檔 2,385 passed、typecheck；`contract:check` 一致；三支 migration upgrade／downgrade／upgrade 與 `deploy/check_schema.py` 通過。
  - 四個 PR 的 CI（後端三組、前端兩組、E2E）在合併前的最後 head 上都是綠的。
- **CI**：
  - main run 38523210483（`d2f75ea8`，只有 A 段）06:36:34Z 開跑，06:54:07Z 部署完成：Backend 三組 13.1／11.3／12.6 分、Frontend web 1.5 分、admin 4.9 分、E2E 10.3 分、Deploy Railway production 4.4 分，全綠。
  - #43、#44 的 run（38523291089、38523339788）在排隊時被較新的 run 取代（`main` 的 concurrency 不取消執行中的 run，只取代排隊中的），沒有部署。
  - main run 38523432261（`1cddfc3a`，四段全部）06:54:10Z 開跑，07:10:09Z 部署完成：Backend 三組 10.0／11.2／11.3 分、Frontend web 1.5 分、admin 5.9 分、E2E 10.6 分、Deploy Railway production 4.7 分，全綠。
- **正式 `release.json`**：base commit `1cddfc3a70636e5821163cdcd768f129e4b006dd`，snapshot `330f5680…`，created `2026-10-14T07:05:54Z`，`web+api`。
- **線上唯讀檢查**（未登入，07:2x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空（背景工作 07:20:42Z 完成一輪）。
  - 首頁、入學、特色教學、關於、環境、預約、義華預約、`/admin/` 都回 200（0.38–0.76 秒）。
  - `GET /api/website/v1/admin/admissions/area/trends` 未登入回 401（路由已掛；招生開關沒開時會是 404）。
- **未在線上驗證**：
  - **公開資料自動同步**：使用者 10-14 約 07:40Z 回報已在 api 設好 `WEBSITE_GEO_AUTO_SYNC=true`（10-12 紀錄只看到變數名稱；10-14 深度掃描那段寫「仍是關閉的」，以這次回報為準；變數的值當時沒看到；下面第一輪的結果證明 api 已重新部署、同步迴圈有跑）。api 重新部署後約 30 秒跑第一輪：門牌、幼兒園 10-12 已匯入，30 天內不重抓；新表是空的，會去抓各里出生、遷入遷出、一年前的年齡、所得、新成屋 8 季。**第一輪結果（10-14，使用者在 Railway Postgres 查 `geo_dataset_status` 與各表筆數貼回）：全部成功、八列 `last_error` 都是空的，不需要打包匯入**——births／migration 115-09（06:52Z，出生 21 個月有資料、遷入遷出 25 個月）、population 115-09（893 里，年齡歷史 2 個月）、income 112（879 列）、new_homes 115S3（26,035 列，07:08Z）、doorplates 115-10、kindergartens 2026-10-12（10-12 匯入）。**ris.gov.tw、www.fia.gov.tw、plvr.land.moi.gov.tw 從 Railway 都連得到**（只有 `data.kcg.gov.tw` 擋境外 IP，門牌仍要每月手動）。國小學區是隨程式提交的對照檔，部署後就有。**看結果要看資料庫，不要只靠日誌**：日誌只看得到最新那次部署的容器（出生、遷入遷出在較早的 deploy 就跑完，07:08Z 的容器日誌只剩所得「各里所得已更新」與新成屋「新成屋已更新」兩行）；背景迴圈的總結行「公開地理資料同步：」只有門牌、幼兒園、人口三項至少一項真的做了事才印（`workers/geo_loop.py`），三項都 skipped（30 天內不重抓）時不會有，沒看到不是異常。查法：Railway Postgres 的 **Database** 分頁（Console 分頁是容器裡的 bash，不是 SQL 視窗；要在 Console 用 `psql "$DATABASE_URL"`）跑 `select dataset, label, synced_at, checked_at, last_error from geo_dataset_status order by 1;`，另可看 `select count(distinct month) from geo_village_births;`、`select count(*) from geo_new_home_sales;`。日誌：`railway logs -p <project> -e production -s api -d --since 3h -n 3000 -f 'admissions.geo'`（`-n` 上限比 20000 小，3000 可用；`-f` 是伺服器端文字篩選，Python 日誌走 stderr，別用 `@level`）；auto 模式會擋 agent 讀正式環境日誌，要使用者用 `!` 跑。
  - Railway 能不能連上面三個來源：沒實測。
  - 登入後的畫面（里的變化表、所得欄、依國小學區表、地圖「孩子增減」）：只有本機 Playwright 截圖與 CI 的 E2E。
  - B2（新成屋上畫面）要先在台灣網路跑 `geo_match_report.py --new-homes` 量命中率（到里 ≥ 90%）。

## 2026-10-14 深度掃描 14 項中的 13 項（main CI 部署，沒有 migration）

- **提交**：`abc994ce`（`fix/security-scan-20261013`，base 為 main `2a4710c6`）由使用者推上 main，`2a4710c6..abc994ce`。內容見 README 頂部 10-13「深度掃描 14 項」段落；第 14 項（編輯直接改已發布素材的替代文字與裁切）等業主決定，沒改。
- **migration**：無。API 介面與契約都沒動。沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **推送前閘門**（合併後的樹，本機）：
  - 受影響的後端測試 1182 passed；對假日休園新進程式碼重跑交集 171 passed；`export_openapi.py --check` 與 `check-contract-types.mjs` 一致。
  - admin `vue-tsc -b --noEmit` 通過、`authGuardSwitchUser.test.ts` 20 passed。
  - 後端全套、stack e2e、web 單元測試沒在本機重跑，交給 CI。
- **CI**：main run 38508036535（`abc994ce`），03:47:10Z 排進佇列（前一個 run `2a4710c6` 還在跑），03:53:11Z 開跑，04:07Z 結束。Backend 三組 9.1／7.3／8.8 分、Frontend web 1.3 分、admin 4.9 分、Deploy Railway production 4.6 分，都成功；**E2E／Playwright 失敗 1 條**（133 passed），Deploy 不等 E2E，所以部署照常完成：
  - `editor-live-preview.spec.ts:413`「資安（真瀏覽器）：草稿不進預覽網址、storage…」斷言 `sessionStorage` 必須是空的，而第 6 項新增的 `ivy-visit-note-draft-owner`（只存登入者編號，不含任何草稿文字）讓它多出一個 key。是本次改動造成的測試斷言過嚴，不是功能問題。
  - 修正：斷言改成排除這個 key（草稿文字的 token 比對照舊）。本機 `npm run e2e:build` 後只跑這條（加 setup）2 passed；storage 實測只有 `ivy-visit-note-draft-owner` 一個 session key。其餘 133 條在 CI 上已通過。
- **正式 `release.json`**：base commit `abc994ceb9e530fc4a65dd5c2b4eea4f24b89ed2`，snapshot `59728a56…`，created `2026-10-14T04:02:53Z`，`web+api`。
- **線上唯讀檢查**（未登入，04:1x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`fixture_enabled: false`，`last_failed_steps` 為空（背景工作 04:09:53Z 完成一輪、無失敗步驟）。
  - 首頁、入學、特色教學、關於、環境、預約、義華預約、`/admin/` 都回 200（0.15–0.48 秒）。
- **未在線上驗證**：
  - 預約連結／session、改密碼、Google／LINE 綁定的競態：都需要真並發與登入，只有本機真並發測試。
  - 保存政策清理（第 8 項）下次排程才會碰到正式資料；清理會順手補清「已標記匿名化卻還有個資」的舊案。
  - 公開資料同步的大小與時間上限（第 12、13 項）：自動同步在正式站仍是關閉的，沒用真實來源實測；正式資料若超過上限，同步會失敗並把原因寫進狀態列。
  - 備份／還原（第 9 項）：只有手動執行，下次備份時 DSN 若帶了不認得的參數，腳本會拒絕執行。
- **測試斷言修正的第二次部署**：`025f502d` 與本紀錄 `c056b2c9` 由使用者推上 main（`abc994ce..c056b2c9`）。動到 `tests/`，所以又跑一次完整 CI 並重新部署同一份應用程式碼（內容沒變）：
  - main run 38512541226（`c056b2c9`），04:39:47Z 開跑，04:57:41Z 部署完成，**全綠，含 E2E／Playwright 8.0 分**（上一個 run 失敗的那條已通過）。
  - Backend 三組 12.6／7.4／9.0 分、Frontend web 1.5 分、admin 4.4 分、Deploy Railway production 5.2 分。
  - 正式 `release.json`：base commit `c056b2c92866f417c2d0258259fbdf793c06f797`，snapshot `633034ef…`，created `2026-10-14T04:52:52Z`，`web+api`。`/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。

## 2026-10-14 bug 盤點兩條修正：站內換頁回首頁的布幕蓋層、排程發布與退回審核死結（main CI 部署，沒有 migration）

- **合併**：PR #41（`feature/fix-entrance-publish-lock-20261014`，head `d6162142`）由 GitHub 以 merge commit 併入 main `3a047c29..93ddc9b1`。內容：
  - `web/app/utils/entrance-policy.ts`：開場 bootstrap 只有 SSR 解析中的那一份能啟動。
  - `backend/app/content/publish_jobs.py`：排程先拿站台鎖，再鎖排程列。
  - 對應測試。
  - 細節見 README 頂部 10-14 段落、DESIGN.md 最上方一節。
- **migration**：無。API 介面與契約都沒動。沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **推送前閘門**：本機結果見 README 頂部同名段落。PR 上的 CI 全綠：web、admin、後端三組、stack e2e。
- **CI**：main run 38498704758（`93ddc9b1`），02:00:00Z 開跑，02:20:17Z 部署完成，全綠：
  - Frontend web 1.5 分、admin 6.0 分。
  - Backend 三組 10.0／9.0／11.2 分。
  - E2E／Playwright 8.1 分。
  - Deploy Railway production 9.0 分。
- **正式 `release.json`**：base commit `93ddc9b1406243a6fc360a2bb4b8536c75c6ad74`，snapshot `298e3608…`，created `2026-10-14T02:11:43Z`，`web+api`。
- **線上唯讀檢查**（未登入，02:2x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`fixture_enabled: false`，`last_failed_steps` 為空。
  - 首頁、入學、特色教學、關於、環境、消息、30 週年、預約八頁都回 200（0.43–0.81 秒）。首頁 HTML 已帶新的 `document.readyState!=='loading'` 判斷。
  - Chromium headless，1440 與 390 兩種寬度：
    - 先進 `/admission` 再點校徽回首頁：不再出現布幕蓋層，`data-ivy-entrance` 維持空值。
    - 首次進首頁：開場照常播。把網路估計固定成 4g 時，標記 4 ms 設成 pending，約 1 秒開出布幕對話框；手機 5.7 秒收掉，桌機 11.0 秒收掉。
    - 同一工作階段再從內頁回首頁也沒有蓋層。
  - 沒固定網路估計時，Chromium 偶爾把這條連線估成 3g，這時開場本來就不播（既有的慢網路判斷），與這次修正無關。
- **未在線上驗證**：
  - 排程發布與退回審核的死結需要真並發，線上沒有重現；以真 PostgreSQL 並發測試為準（舊程式 `DeadlockDetectedError`，修正後連跑 5 次都過）。
  - Safari／iOS 實機。

## 2026-10-13 全站精修：以國際設計獎的完成度逐頁檢查（main CI 部署，沒有 migration）

- **合併**：PR #37（`claude/award-polish-20261013`，head `cda82b6c`）由 GitHub 以 merge commit 併入 main `ca6d2132..25b166b9`。只改官網 `web/`（各頁版面、文字換行、圖片 sizes、30 週年開場動畫、特色教學水彩上色方式）與 README／DESIGN。內容見 README 頂部 10-13「全站精修」、DESIGN.md 最上方一節。
- **migration**：無。後端、API、契約都沒動。沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **推送前閘門**（合入 `ca6d2132` 之後）：web typecheck 通過、vitest 101 檔 1225 過；PR 上每一批的 CI 全綠（web、admin、後端三組、stack e2e）。改版前後同機 Lighthouse A/B 沒有退步（數字見 README）。
- **CI**：main run 38478756505（`25b166b9`），22:35:03Z 開跑，22:51:27Z 部署完成，全綠：
  - Frontend web 1.2 分、admin 4.4 分；Backend 三組 9.7／10.0／11.5 分；E2E／Playwright 10.7 分；Deploy Railway production 4.8 分。
- **正式 `release.json`**：base commit `25b166b912cbe62bce1935495521c3da691a3a3f`，snapshot `1f87d461…`，created `2026-10-13T22:47:08Z`，`web+api`。
- **線上唯讀檢查**（未登入，23:0x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`fixture_enabled: false`，`last_failed_steps` 為空。
  - 首頁、入學、特色教學、關於、環境、消息、30 週年、預約八頁都回 200（0.44–0.65 秒）；Chromium 1440 開過八頁，沒有 console 錯誤、沒有水平溢出。
  - 八頁都載到新的 `::selection` 規則；入學頁有補助券直排編號（`.ap-tcy`）與 `.ap .ap-slots` 間距規則。
- **未在線上驗證**：
  - 特色教學水彩的新顏色只在本機與截圖看過，**待業主確認**。
  - Safari／iOS 實機、真機 GPU 下的首頁開場效能。
  - 正式站的消息是園方發布的內容（有 campusKeys），校區篩選的修正主要影響示意消息，線上沒有逐校點過。

## 2026-10-13 審查四條修正：招生機會缺人口資料／舊月份人口檔、預約取鎖後重讀場次（main CI 部署，沒有 migration）

- **提交**：直接推 main，`fbed245a..d3486cac` 兩個 commit（`4fd5f3b0` 招生、`d3486cac` 預約）。內容見 README 頂部 10-13「審查四條修正」。
- **migration**：無。API 回應只新增 `no_population_villages[]`（契約已重新產生），資料表沒動。沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **推送前閘門**：
  - 兩條招生在 `8c4ec20a` 上：後端全套 2584（2494 passed、1 skipped；另 89 個先前因 sparse worktree 缺 `web`／`deploy` 目錄而 `FileNotFoundError`，補檔後全過）、admin vitest 2306 passed、`vue-tsc` 無錯、`contract:check` 一致。
  - 兩條預約在 `8c4ec20a` 上：後端全套 2582（2581 passed、1 skipped、1 failed）。唯一失敗是 `test_referral_text_matches_admin_labels`，原因是該 worktree 沒有 `admin/src/api/labels.ts`；補檔後單獨跑 14 passed。新增 `test_booking_stale_reads.py` 5 個（真並發），撤掉修正時 5 個全紅、套回後連跑 8 次全過。
  - 接上 `fbed245a`（含別的 session 併入的場次使用情況與新 migration `b4d7e1a92c58`）後：測試庫升到 head，預約／場次／招生機會／門牌相關 379 passed；`contract:check` 一致；`areaFormat`、`areaMap` vitest 71 passed；`vue-tsc` 無錯。接上 `72d0f933` 時另跑過招生與預約相關 44 個檔共 1085 passed。
- **CI**：main run 38419719691（`d3486cac`），建立 15:10:15Z，排在 run 38418981759（`fbed245a`）之後，15:22:38Z 開跑，15:39:55Z 部署完成，全綠：
  - Frontend web 1.9 分、admin 10.1 分；Backend 三組 9.8／7.9／11.6 分；E2E／Playwright 8.9 分；Deploy Railway production 5.6 分。
- **正式 `release.json`**：base commit `d3486cac876b819d5d9175ca62e917a1b7214591`，snapshot `4dcc468f…`，created `2026-10-13T15:34:43Z`，`web+api`。
- **線上唯讀檢查**（未登入，15:4x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。
  - 後台 `areaFormat-BVrl5a8-.js` 含「沒有人口資料」「沒算進去」；`AreaMap-DPtlKTyX.js` 含「沒有算進附近平均」。
- **未在線上驗證**：
  - 預約兩條的競態需要真並發，線上沒有重現；以上述真 PostgreSQL 並發測試為準。
  - 沒登入後台看地圖畫面；正式站的人口資料有沒有缺里也沒查。
  - 舊月份人口檔的擋下只在測試庫驗證過，正式站下一次匯入時才會碰到。

## 2026-10-13 場次使用情況（main CI 部署，migration 只新增一張表）

- **合併**：使用者在本機直接推 `feature/visit-slot-usage-20261013` 到 main（fast-forward `b6cc2f4d..fbed245a`，15 個 commit，沒有開 PR）。內容見 README 頂部 10-13「場次使用情況」、DESIGN.md「參觀場次：場次使用情況」、規格 `docs/specs/2026-10-13-visit-slot-usage-design.md`。
- **migration**：`f3c8a2d47b19` → `b4d7e1a92c58`，新增 `slot_lookup_daily`（日×校×五區間→次數）。不改既有資料，所以沒有先備份。API 啟動時自動 `alembic upgrade head`；部署成功表示已套用，**沒有直接查 `alembic_version`**。
- **回退**：舊映像不認得 `b4d7e1a92c58`，`check_schema.py` 會擋（見 CICD.md）。要退先用新映像跑 `alembic downgrade f3c8a2d47b19`（刪掉 `slot_lookup_daily`，已記的次數一併消失），再切舊映像。
- **推送前閘門**：本機結果見 README 頂部同名段落。對齊 main `72d0f933` 後：完整 stack 套件 134 passed、後端相關檔 191 passed、admin 相關 116 passed、web 相關 70 passed、`contract:check` 一致。後端全套 2626 passed 是對齊前、最終審查修正前跑的。
- **CI**：main run 38418981759（`fbed245a`），建立到部署完成 17.5 分鐘，全綠：
  - Frontend web 1.4 分、admin 5.5 分；Backend 三組 11.4／10.2／12.2 分；E2E／Playwright 11.0 分。
  - Deploy Railway production 5.1 分，成功。
- **正式 `release.json`**：base commit `fbed245a8d1d176a7f289d9cfbb9ad4beda64f01`，snapshot `9f265c6e…`，created `2026-10-13T15:17:52Z`，`web+api`。
- **線上唯讀檢查**（未登入，15:3x UTC；刻意不帶 `purpose=new_booking`，避免在正式庫多記一筆）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。
  - `GET /public/slots?campus_key=yihua&date_from=…&date_to=…`（不帶 `purpose`）回 200 與場次清單；`purpose=bogus` 回 422（`Input should be 'new_booking'`）。
  - 未登入 `GET /admin/visit-slot-usage?campus_key=yihua&weeks=4` 回 401，路由已上線。
  - 後台 chunk：`VisitCalendarView-CjgI1sJp.js` 有「場次使用情況」「最早能約哪天」與 `SlotUsagePane`。
- **未做**：沒有登入正式後台看「場次使用情況」頁籤的實際畫面；沒有查 `slot_lookup_daily` 的列數（新預約表單要有家長打開才會開始累積，剛上線是空的，頁面會寫還沒有記錄）；沒有讀 Railway log。
  - 唯讀查法：`select day, campus_key, bucket, lookups from slot_lookup_daily order by day desc, campus_key, bucket limit 20;`（一天一校一區間一列）。

## 2026-10-13 效能第五輪（main CI 部署，沒有 migration）

- **合併**：PR #36（`feature/perf-20261013`，head `3390d6ae`）由 GitHub 以 merge commit 併入 main `8c4ec20a..72d0f933`。內容見 README 頂部 10-13「效能第五輪」、DESIGN.md 最上方一節。
- **migration**：無。後端只改可能範圍的快取與門牌／幼兒園同步的解析位置，API 與契約沒改。沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **推送前閘門**：本機結果見 README 頂部同名段落（web unit 1170、admin 2306 passed、後端全套 2578 passed、`contract:check` 一致、stack e2e 以 Chromium 跑）。PR 上的 CI（`3390d6ae`）全綠。
- **CI**：main run 38410820917（`72d0f933`），建立到部署完成 22.8 分鐘，全綠：
  - Frontend web 1.3 分、admin 5.9 分；Backend 三組 9.7／9.6／12.1 分；E2E／Playwright 8.1 分。
  - Deploy Railway production 約 10.5 分，成功；其中 checkout 一步就花了 6.1 分，比前幾次慢。
- **正式 `release.json`**：base commit `72d0f9339b77c25a95eb4e4f81fe04efa3dd3e63`，snapshot `60a52996…`，created `2026-10-13T14:27:05Z`，`web+api`。
- **線上唯讀檢查**（未登入，14:3x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。
  - `/`、`/about` 的 HTML 帶 `content-encoding: br`（SSR 壓縮改非同步後照常）。
  - 代理壓縮 JSON：`/api/website/v1/public/site` 帶 `Accept-Encoding: gzip` 回 `content-encoding: gzip`、`vary: Accept-Encoding`，4,438 bytes（不壓 9,479），解壓後和不壓的內容逐位元組相同。
  - 後台：`/admin/` 多了 `vue-C-Nk7iAn.js`、`labels-BeXPTfd5.js` 兩個 chunk。`DashboardView-b_2XoL6Y.js` 只動態載入 RecordDialog；`AdmissionsView-COPbQE1j.js` 動態載入 RecordsTab、StatsTab（RecordDialog 仍是漏斗看板的靜態依賴）。
  - `/about` 的 motion chunk `BHDyLS79.js` 原始 68,562 bytes（原本約 135 KB），以 brotli 送。
- **未做**：沒有登入正式後台實際操作總覽標記到場、區域分析換著色；沒有讀 Railway log；門牌同步改執行緒解析要等下次換月或 `--force` 才會跑到。

## 2026-10-13 招生機會地圖（main CI 部署，migration 只新增表並放寬一個約束）

- **合併**：PR #34（`claude/amazing-cannon-0cqnpc`，head `ad66341e`，其中 `ee3170ff` 已合入 PR #33 的 main `00428c2f`）由 GitHub 以 merge commit 併入 main `00428c2f..58ec755d`。內容見 README 頂部 10-13「招生機會地圖」、DESIGN.md 最上方一節、規格 `docs/specs/2026-10-13-admissions-opportunity-design.md`。
- **migration**：`ad783510900a` → `f3c8a2d47b19`。
  - 新增 `geo_village_population`；把 `geo_dataset_status` 的 dataset 約束重建成多收 `population`。
  - 不改既有資料，所以沒有先備份。API 啟動時自動 `alembic upgrade head`；部署成功表示已套用，**沒有直接查 `alembic_version`**。
- **回退**：舊映像不認得 `f3c8a2d47b19`，`check_schema.py` 會擋（見 CICD.md）。要退先用新映像跑 `alembic downgrade ad783510900a`（刪掉人口表與 `population` 狀態列、約束改回），再切舊映像；匯入過的各里人口一併消失，下次同步重抓。
- **推送前閘門**：本機結果見 README 頂部同名段落（合入 `00428c2` 後重跑：後端 geo 與招生 876 passed、admin vitest 2304 passed、web unit 1157 passed、`contract:check` 一致、stack 20 passed）。PR 上的 CI（`ad66341e`）全綠。
- **CI**：main run 38352283382（`58ec755d`），建立到部署完成 17.8 分鐘，全綠：
  - Frontend web 1.5 分、admin 6.2 分；Backend 三組 12.9／9.3／11.4 分；E2E／Playwright 10.3 分（含 `admissions-area` 新加的兩支與 `exports`）。
  - Deploy Railway production 4.7 分，成功。
- **正式 `release.json`**：base commit `58ec755d2814406fc3cac5b6e8f96837bd1e2483`，created `2026-10-13T05:50:14Z`，`web+api`。
- **線上唯讀檢查**（未登入，05:5x UTC）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空；`/admin/` 200。
  - 未登入 `GET /admin/admissions/area/opportunity?campus_key=yihua&radius_km=3` 回 401（同前綴不存在的路徑回 404），路由已上線。
  - 後台 chunk：`AdmissionsView-DM-6aJgy.js` 有「招生機會」「各里人口」「照附近應有」「顯示全部」；`AreaMap-D4WkKVFh.js` 有「2–5 歲孩子」「明顯偏少」「招生機會讀取中」；`AreaMap-Bz_tNl_i.css`、`index-6Kj4RtFR.css` 有 `--area-chance`。
- **各里人口同步**：正式 api 已設 `WEBSITE_GEO_AUTO_SYNC`（見 10-12「招生入學區域分析」紀錄），所以這次部署後，背景迴圈第一輪（api 啟動約 30 秒後）會因為人口表是空的而立刻去抓內政部 API。**結果還沒看**：沒有讀 Railway log，也沒有登入後台看狀態列。
  - 狀態列寫「各里人口 115 年 9 月」＝成功；寫「各里人口尚未匯入」多半是內政部也擋境外 IP，照下方「公開地理資料同步 → 各里人口」的手動退路匯入。
  - 唯讀查法：`select dataset, label, synced_at, last_error from geo_dataset_status where dataset = 'population';`
- **未做**：沒有登入正式後台看招生機會的實際畫面；正式站目前多是測試參觀資料，判讀多半會寫「附近參觀還不到 10 位，先不判斷」。

## 2026-10-13 參觀預約統計搬到招生入學＋桌機側欄收合（main CI 部署，沒有 migration）

- **合併**：`feature/booking-stats-move-20261013` 的 `da61c64c` 從 `9cb26f26` 開。合入 origin/main `60332d8f`（另一個 session 的桌機側欄收合，README 頂部兩段都留）成 `e1a995b0`，再加 `a5d790cf`（web 偶發測試修正），快轉推 main `60332d8f..a5d790cf`。
  - 這次 run 同時部署兩件：參觀預約統計搬移（README／DESIGN 頂部 10-13「參觀預約統計搬到招生入學」）與桌機側欄收合 `60332d8f`（README／DESIGN 頂部 10-13「後台側欄可以收合」）。
  - 側欄收合自己的 run 38330629293 紅在 web 偶發測試、Deploy 被略過，那個 run 沒有重跑部署，改由這次一起上線。
- **migration**：無。只改後台畫面、測試與文件，後端 API 與契約沒改。沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **web 偶發測試**：`web/tests/about-voices-preview.spec.ts`「影片還在原位時」本機約三成紅。
  - 原因：`vi.mock` 換掉 about-popup 攔不住 `AboutContent.vue` 的動態 `import('~/utils/about-popup')`。async 工廠（`await importOriginal`）還沒跑完時再載入一次，會拿到原模組（側欄 session 查到）。真的立體書動畫在測試等待的 20ms 內載入時，選片被延後。
  - 修法 `a5d790cf`：改走元件本來就有的強制色彩模式，`onMounted` 不載入動畫。本機連跑 10 次全過；拿掉重設邏輯時另外兩項照樣紅。
- **推送前本機閘門**（合入 `60332d8f` 之後）：
  - admin：typecheck 通過，相關 16 檔 223 passed。全套在負載 20–60 下只有逾時，失敗檔逐一單獨重跑全過。
  - web：typecheck 通過，vitest 95 檔 1152 passed。
  - stack：55 passed，含 booking-stats、keyboard、a11y、sidebar-collapse、admissions-flow、visual。
- **CI**：main run 38332211341（`a5d790cf`），建立到完成 17.6 分鐘。
  - 通過：Frontend admin 5.1 分、web 1.4 分；Backend 三組 12.1／9.2／11.2 分；Deploy 5.3 分成功。
  - **E2E／Playwright 紅 1 條**（10.8 分，124 passed、1 failed）：`roles.spec.ts:17`「接待人員…」的 beforeAll 送公開預約拿到 429 `BOOKING_LIMIT`。
  - 原因是新的 `booking-stats.spec.ts` 也從預設來源替義華送了一筆，整套超過同來源、同校每小時 5 筆的上限；本機推前只跑了部分 spec，沒抓到。
  - 修正：那支 spec 改用自己的 `X-Forwarded-For`（198.51.100.41），和這份紀錄同一個提交。E2E 不擋部署，線上不受影響。
  - 修正後本機跑完整 stack 套件兩輪：
    - 第一輪 126 passed、1 failed：`booking-flow.spec.ts:217` 送單時「yihua 沒有可預約的場次」，逾時。義華只開 3 場 × 3 位，整套共用。這支排在 booking-stats 之前，CI 上也過，判斷為既有的偶發。
    - 第二輪 127 passed。
- **正式 `release.json`**：base commit `a5d790cf`，created `2026-10-13T01:40:04Z`，`web+api`。
- **線上唯讀檢查**（未登入）：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。未登入 `GET /admin/analytics/funnel` 回 401。
  - `AnalyticsView-DbirriHs.js` 有「官網的瀏覽量與網頁速度」，沒有「預約流程」「查看校區」。
  - `AdmissionsView-D7-6-tzD.js` 有「參觀預約」「這個分頁不分入學學年學期」「預約流程」「預約孩子的班別」與 `stats-booking`。
  - 側欄（側欄 session 檢查）：`index-Hxbjo34A.js` 有「收合側邊欄」「展開側邊欄」與 `ivy-admin-sidebar-collapsed`，CSS 有 `--side-w-collapsed:64px`。
- **未做**：沒有登入正式後台實際看參觀預約子分頁與側欄收合。

## 2026-10-13 後台與官網內容一批補強（main CI 部署，migration 只新增表）

- **合併**：
  - `feature/admin-batch-20261012` 從 `371b0e99` 開。
  - 中途合入 origin/main（預繳速度、區域分析定位、門牌檔案匯入、手機 UX），沒有衝突。
  - 使用者快轉推 main `e144bb78..a13fc430`。
  - 內容見 README 頂部 10-12 同名段落、規格 `docs/specs/2026-10-12-admin-batch-design.md`、計畫 `docs/superpowers/plans/2026-10-12-admin-batch.md`。
- **migration**：
  - `ad783510900a` 只新增 `contact_phrase_sets`，並插入 `key='default'` 的 6 句預設片語（`ON CONFLICT DO NOTHING`）。
  - 不改既有資料，所以沒有先備份。
  - API 啟動時自動 `alembic upgrade head`。
- **回退**：
  - 可直接切回前一個映像。舊程式不讀這張新表，留著無害。
  - `site_meta` 新存的版本不再帶 `admission_title／description`，而是寫進 `page_seo.admission`。
  - 回退後，舊程式讀不到新結構，入學頁搜尋標題會顯示內建文字。正式站目前沒設過這兩欄，所以實際沒有差別。
- **打包變更**：
  - `content/` 已刪，`deploy/api.Dockerfile` 改成把 `web/server/data/site-fixture.json` 複製到 `/app/content/site-fixture.json`，正式站指令路徑不變。
  - `railway_ci.py` 的 `SOURCE_PATHS` 已拿掉 `content`。
  - 環境頁字型目錄從 8.2 MB 增為 14 MB。
- **推送前本機閘門**（10-13，HEAD `a13fc430`）：
  - 後端全套 2503 passed、1 skipped。
  - web unit 1152 passed；admin unit 2250 passed、1 skipped；兩邊 typecheck 通過。
  - `contract:check` 一致；deploy tests 通過。
  - stack e2e 全套 117 passed。
- **CI**：main run 38320751399（`a13fc430`）全綠，從建立到完成 17.3 分鐘。各 job 耗時：
  - Frontend：admin 5.7 分、web 1.3 分。
  - Backend 三組：11.8／8.0／11.1 分。
  - E2E／Playwright：10.0 分。
  - Deploy：5.4 分。
- **正式 `release.json`**：base commit `a13fc430`，created `2026-10-12T23:23:22Z`，`web+api`。
- **線上唯讀檢查**（10-13 07:30 左右，台北）：
  - **健康檢查**：`/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。
  - **頁面**：`/`、`/about`、`/admission`、`/environment`、`/curriculum`、`/news`、`/anniversary` 都 200，`<title>` 是內建值。
    - 已發布的 `site_meta` 只有初始化的四欄，沒有 `page_seo`。
    - `/privacy` 仍是 404，因為隱私權政策還沒發布，和部署前相同。
  - **環境頁與關於頁**：
    - `/environment` 第四章新句子「空間配置各校不同…各校的教室」已上線，舊的「取自各分校頁」已不見，五校分頁在。
    - `/about` 有 `#voices`。
    - `/assets/fonts/chars-environment.txt` 回 200。
  - **新端點未登入一律回 401**：`GET /admin/contact-phrases`、`GET /admin/admissions/area/boundaries`、`PATCH /admin/visit-requests/{id}/details`。
  - **後台 chunk**：
    - `ContactPhrasesView` 有「聯絡片語」「新增一句」。
    - `EnvironmentPageView` 有「首屏大標」。
    - `SiteMetaView` 有「各頁搜尋與分享」「機構社群」。
    - `CampusProfileView` 有「家長分享影片」。
- **未做**：
  - 沒有登入正式後台實測：改家長資料、片語、各頁搜尋設定、里界 gzip 都要登入才看得到。
  - LINE 通知連結沒有在真的 LINE 裡點過。
  - 正式站 `environment_page` 沒有已發布版本，官網用內建內容；第一次在後台存檔發布後才會有。
  - Railway api 上殘留的 `WEBSITE_INDEXING_ENABLED` 不擋啟動，可自行刪除。

## 2026-10-12 招生統計：預繳速度與可能範圍（main CI 部署，沒有 migration）

- **合併**：`feature/admissions-deposit-pace-20261012` 從 `f09ad269` 開，推前兩次合入 origin/main（`cb26e52b` 區域分析後續、`b56d5ee1` 其部署紀錄；衝突只在 README 頂部段落，兩邊都留，契約重產後與自動合併一致），快轉推 main `b56d5ee1..ee62f74b`。內容見 README 頂部同日段落、DESIGN.md「招生統計：預繳速度與可能範圍」、規格 `docs/specs/2026-10-12-admissions-deposit-pace-design.md`。
- **migration**：無。API 只新增欄位（`/stats` 的 `deposit_timing`、`deposit_pace`，各統計列的 `visit_to_deposit_range`），「本月漏斗轉換下滑」「來源結構失衡」兩個警示的判斷與文案改了（轉移契約第 19 點）。只讀計算、不改資料，沒有備份。
- **回退**：可直接切回前一個映像，資料不受影響。
- **推送前本機閘門**：合入 `cb26e52b` 後，後端全套 2012 passed、1 skipped，另有 2 個媒體測試因共用暫存目錄與筆電睡眠失敗，單獨重跑 47 passed；admin typecheck、build 通過，vitest 全套只有負載逾時，單獨重跑 63 passed；web typecheck、vitest 934 passed；`contract:check` 一致；stack 招生三支 14 passed。`b56d5ee1` 只動文件。
- **CI**：main run 38238777687（`ee62f74b`）全綠，建立到完成 14.3 分鐘。各 job：Frontend admin 3.8 分、web 1.1 分；Backend 三組 9.6／7.6／8.2 分；E2E／Playwright 9.7 分；Deploy 4.5 分。
- **正式 `release.json`**：base commit `ee62f74b`，created `2026-10-12T11:00:05Z`，`web+api`。
- **線上唯讀檢查**：
  - `/api/website/v1/health` 回 `status: ok`，`last_failed_steps` 為空。
  - 未登入 `GET /admin/admissions/stats?campus_key=yihua` 回 401。
  - 後台 chunk `AdmissionsView-CUj_IBAC.js` 有「怎麼看可能範圍與預繳速度」「預繳速度」「實際預繳過」「還沒有家長參觀滿」「往這張表的全體平均靠」與 `visit_to_deposit_range`。
  - 共用表格所在的 `AnalyticsExplainer-DTvLhzyW.js` 有 CSV 的「下限」「上限」。
- **未做**：沒有登入正式後台實際看統計。正式庫目前是測試資料，預繳速度卡應顯示「預繳過的家長還不到 10 位」，兩個警示暫時不判斷。

## 2026-10-12 區域分析打開就定位在分校、文案與手機表格小修（main CI 部署）

- **合併**：`feature/admissions-area-locate-20261012` 的 `cb26e52b` 從 `371b0e99` 開，快轉推 main `371b0e99..cb26e52b`。內容與驗證見 README 頂部同日段落。
- **migration**：無（API 只多 `campus.district`）。沒有備份。
- **CI**：main run 38207828613（`cb26e52b`）全綠，建立到完成 14.8 分鐘：Frontend admin 3.9／web 1.1 分鐘，Backend 三組 7.3／7.5／9.0 分鐘，E2E／Playwright 9.8 分鐘，Deploy 5.7 分鐘。本機因高負載沒跑完的後端全套由這次 CI 補上。
- **正式 `release.json`**：base commit `cb26e52b`，created `2026-10-12T05:34:30Z`，`web+api`。
- **線上唯讀檢查**：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；未登入 `GET /admin/admissions/area?campus_key=yihua` 401。後台 chunk：`AreaMap-Cn_5H0uS.js` 有「地圖先顯示」、`AdmissionsView-MI8_9Ojh.js` 有「算不出距離；匯入後自動補上」「幼兒園名單尚未匯入」、`StatsDimensionTable-BHDqJOdV.js` 有 `stats-table__name-link`；舊文案「匯入後會自動比對」「幼兒園資料尚未匯入」掃 98 個 chunk 都沒有。用使用者已登入的瀏覽器讀義華區域分析：圖例下「本校位置未標示（門牌資料尚未匯入），地圖先顯示三民區。」，底圖 zoom 13、893 個里界。
- **地理同步**：使用者已在 api 設 `WEBSITE_GEO_AUTO_SYNC`（只看變數名稱、沒看值）。部署後 05:36 第一輪：幼兒園匯入成功（狀態列「幼兒園名單 10/12 更新」）；**門牌失敗「下載或匯入失敗：ConnectTimeout」**——api 連 `data.kcg.gov.tw` 15 秒內連不上（同時間從本機連 0.19 秒、200）。門牌沒有使用中版本時每一輪都會重試，但背景迴圈一天才一輪。是偶發還是平台擋境外 IP 待查，本校座標、里與距離要等門牌匯入。
- **門牌改用檔案匯入**（台北 19:02 另一個 session 部署讓 api 重啟，自動同步又試一次，仍是 ConnectTimeout；兩次都失敗，判斷是平台擋 Railway 的境外 IP、不是偶發）：使用者依序執行 `railway volume … files -v api-volume upload <本機 115-10 CSV，107,127,922 bytes> /doorplates-115-10.csv`（volume 根目錄＝容器 `/data`，上傳後 `files list` 大小相符）、`railway ssh … --service api -- python -m app.cli geo-sync --doorplates-file /data/doorplates-115-10.csv`，輸出「門牌：updated（使用中 115-10）；幼兒園：skipped；重算訪視 2 筆」。用使用者已登入的瀏覽器讀義華區域分析：狀態列「門牌資料 115 年 10 月版・幼兒園名單 10/12 更新」，本校星號在地圖正中央（681×520 的 341, 260）、3 公里圈 340px、zoom 13，附近幼兒園列 20 所，原本待比對的那筆訪視到里、距離分布有數字。使用者誤把匯入指令再跑一次，輸出相同（新批次取代舊批次、舊批次自動刪，無重複）。CSV 用完後刪除：Railway CLI 拒絕由 agent 執行 `files … delete`（「agents cannot delete files」），由使用者在自己的終端機刪；之後 `files list` 只剩 `lost+found`、`media`。
- **未做**：沒有在正式站實際點換半徑、手機排行的名稱連結（本機真瀏覽器驗過）；Safari／iOS 實機。

## 2026-10-12 參觀案件可以提早完成參觀（main CI 部署，沒有 migration）

- **合併**：`feature/visit-complete-early-20261012` 的 `f09ad269`（從 origin/main 開，推前兩次 rebase 接上 `c7cbe1bc` 區域分析與 `6fcd3911` 其部署紀錄，衝突只在 README、DESIGN 頂部段落，兩邊都保留），快轉推 main `6fcd3911..f09ad269`。內容與規則見 README 頂部 2026-10-12 段落、DESIGN.md「提早完成參觀」。
- **migration**：沒有。提早到、約在之後日子的案件把 `slot_id` 設成 NULL（資料表只要求「已確認」有場次），不改結構。
- **回退**：可直接切回前一個映像；已用新端點標記的案件仍是一般的「已到場」，舊版照常顯示（釋出場次的那幾筆列表寫「沒有場次」）。
- **推送前本機閘門**：rebase 前後端全套 1704 passed、1 skipped，admin vitest 全套 1862 passed（2 項負載逾時，單獨重跑過），web vitest 933 passed、typecheck；接上 `c7cbe1bc` 後重跑 `contract:check`、admin typecheck、後端受影響 7 檔 63 passed、admin 相關 7 檔 87 passed，重新 build 後 stack 新 spec＋`visual.spec` 5 張基準 8 passed（admin 全套在本機負載 109 時有 73 項逾時，改由 CI 判定）。`6fcd3911` 只動文件，程式與已驗證的 `1d1670f8` 相同。
- **CI**：main run 38191155223（`f09ad269`）全綠，建立到完成 14.5 分鐘：Frontend web 1.4／admin 4.9 分鐘，Backend 三組 9.8／5.7／9.4 分鐘，E2E／Playwright 8.6 分鐘，Deploy 4.5 分鐘。
- **正式 `release.json`**：base commit `f09ad269132e5e97df40920802c67f7d6b169c85`，created `2026-10-12T01:25:23Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 為空；`POST /admin/visit-requests/<uuid>/complete-early` 401（對照 `/complete` 401、不存在的路徑 404，路由已掛）；後台 bundle 的 `VisitCaseTimeline-*.js` 含「家長提早到了」與 `complete-early`，`labels-*.js` 含「提早標記已到場」。
- **未做**：沒有登入後台實際按過（正式站預約都是測試資料，要試請挑測試案件）；部署期間開著的舊後台分頁要重新整理；Safari／iOS 實機。

## 2026-10-12 招生入學區域分析（main CI 部署，含 1 支只新增表的 migration；自動同步仍關）

- **合併**：`feature/admissions-area-20261008`（44 個 commit，含 `a85aecba` 合入後台工程清理）快轉推 main `41345e1a..c7cbe1bc`。內容、設計與驗證見 README 頂部 2026-10-08 段落與 `docs/specs/2026-10-08-admissions-area-design.md`；延後項目在 `docs/superpowers/plans/2026-10-08-admissions-area-followups.md`。
- **migration**：正式庫 `a9e11038c869` → `e7a1c4d9b2f6`（只新增 `recruitment_visit_geo`、`geo_doorplates`、`geo_kindergartens`、`geo_dataset_status` 四張表，不改既有資料，所以這次沒做備份閘門）。API 啟動時自動 `alembic upgrade head`；部署成功表示已套用，**沒有直接查 `alembic_version`**。
- **回退**：舊映像不認得新 revision，不能直接切回；要回退先用新映像跑 `alembic downgrade a9e11038c869`（刪掉四張表，區域分析的比對結果與公開資料一併消失）再切舊映像。
- **推送前本機閘門**（合入 origin/main 之後重跑，皆本機結果）：後端全套 1964 passed、1 skipped；admin vitest 144 檔 1960 passed、1 skipped；web vitest 85 檔 934 passed；`contract:check`、admin typecheck 通過；`alembic heads` 單一，降級再升級成功；stack e2e 完整套件 107 passed（專屬庫與 port）。
- **CI**：main run 38189062589（`c7cbe1bc`）全綠：Frontend web 1.0／admin 4.0 分鐘，Backend 三組 8.6／10.9／6.8 分鐘，E2E／Playwright 9.9 分鐘，Deploy Railway production 成功。
- **正式 `release.json`**：base commit `c7cbe1bc0dc77d80c29ebee9a31c0353ef0d4764`，created `2026-10-12T00:54:35Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/admin/` 200，其 CSP 的 `img-src` 含 `https://wmts.nlsc.gov.tw`、公開首頁的 CSP 不含；`/api/website/v1/health` `status: ok`、`background_jobs.last_failed_steps` 為空；`/admin/admissions/area`、`/area/boundaries`、`/options` 皆 401，路由存在，也代表正式站招生功能開關是開的（開關關閉時是 404）。
- **目前狀態**：沒有設 `WEBSITE_GEO_AUTO_SYNC`（預設關），所以區域分析預期顯示「門牌資料尚未匯入」，地圖與距離分布要等門牌匯入後才有內容。**沒有登入後台實測、沒看過實際畫面**。要開同步：照下方「公開地理資料同步」，先確認 Railway PG 剩餘空間 ≥ 500MB，再設 `WEBSITE_GEO_AUTO_SYNC=true` 並重新部署。
- **2026-10-12 補**（區域分析定位那一輪）：用使用者已登入的瀏覽器看了正式站義華的區域分析：門牌、幼兒園都沒匯入，本校沒座標，地圖框住整個高雄（畫面是嘉義到台東）。`railway volume list` 顯示 Postgres volume 1133MB／50000MB，空間條件（≥ 500MB）已滿足；同步仍未開。

## 2026-10-09 後台工程清理：刪改期申請／FAQ／site_settings、素材分頁、一次標完已讀（main CI 部署，含 3 支刪表刪資料 migration）

- **合併**：`chore/admin-cleanup-20261008` 的 `826b78fe`（程式與測試）、`9e89b8ff`（文件）從 `82937a9f` 開，快轉推 main `82937a9f..9e89b8ff`。內容、上線前步驟與驗證見 README 頂部 2026-10-08 段落。
- **migration**：正式庫 `c4e8a2f61b97` → `304dd12e96bc`（drop `site_settings`）→ `e48a3ccedcd8`（drop `reschedule_requests`）→ `a9e11038c869`（刪 FAQ 內容，downgrade 不還原）。**使用者 10-09 裁定正式庫資料都是測試資料，這次不備份**，也沒有先查正式庫的待核准改期申請與 FAQ 筆數。API 啟動時以 `check=True` 跑 `alembic upgrade head`（`deploy/api-start.py:46`），失敗就不會啟動；部署後 health 正常，表示三支已套用（沒有直接查 `alembic_version`）。
- **回退**：舊映像不認得新 revision，不能直接切回；要回退先用新映像跑 `alembic downgrade c4e8a2f61b97`（重建兩張空表，FAQ 資料回不來）再切舊映像。
- **推送前本機閘門**：後端 pytest 全套 1695 passed、1 skipped、1 failed（寫死 head 的測試，修正後該檔 8 passed）；admin vitest 138 檔 1855 passed、1 skipped，typecheck、build；web vitest 85 檔 933 passed，typecheck、build；`contract:check`、`deploy/check_schema.py`、`deploy/tests` 通過；stack 104 項 103 passed，唯一失敗是 `admissions-follow-up.spec.ts` 的台北 00–01 點時間相依，01:08 單獨重跑 passed。台北週五當天先跑過 `test_booking_consent_readiness`、`test_booking_concurrency`（31 passed），沒有擋部署。
- **CI**：main run 37854413799（`9e89b8ff`）全綠，建立到完成 13.6 分鐘：Frontend admin 3.8／web 1.4 分鐘，Backend 三組 8.2／7.3／6.4 分鐘，E2E／Playwright 7.1 分鐘，Deploy 5.3 分鐘。
- **正式 `release.json`**：base commit `9e89b8ff`，created `2026-10-08T22:44:00Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/`、`/visit`、`/about`、`/environment`、`/admission`、`/curriculum`、`/anniversary`、`/admin/login`、`/sitemap.xml` 皆 200；`/api/website/v1/health` `status: ok`、`media_jobs.enabled: true`。`POST /admin/notifications/read-all`、`GET /admin/media` 401（端點存在）；`/admin/reschedule-requests`、`/admin/site-settings`、`/admin/content-kinds` 404；`/admin/visit-requests/group-counts` 401（被 `/admin/visit-requests/{id}` 接住、先擋登入，端點已刪）；公開 `reschedule-request` 410。`/public/site` 沒有 `shared_faq`／`campus_faq`，`booking_content` 沒有同意文字與橫幅三欄、`campus_profile` 沒有簡介／詳細介紹／FB 備註。線上後台 `NotificationsView` chunk 有 `notifications/read-all`、沒有 `reschedule-requests`；`MediaLibraryView` 有 `state_total`；`MediaPickerDialog` 有「載入更多」。
- **未做**：沒有登入後台實際操作（全部標記已讀、素材分頁與選圖器、匯出、即時預覽欄高）；部署期間開著的舊後台分頁要重新整理；Safari／iOS 實機。

## 2026-10-07 後台匯出擴充、參觀案件明細時間線與列表行程清單（C、B）、內容編輯三欄＋即時預覽（D）（main CI 部署）

- **合併**：整合分支 `merge/admin-bcd-20261007` 從 `feature/admin-exports-20261006`（`bfe9b924`）開，依序合入 origin/main（`2510dcfe`）、`feature/admin-visit-ux-20261006`（`983015a1`）、`feature/admin-editor-preview-20261006`（`f1c22e49`），成 `6408063d`，快轉推 main `2510dcfe..6408063d`。衝突只在 README／DESIGN.md／`docs/website-admin/acceptance.md`（各段都保留）與 `backend/app/booking/routes.py`（保留 C、B 的 `GET /admin/visit-requests/view-counts`，刪掉已搬到 `app/common/csv_export.py` 的舊 `_safe_cell`）；`npm run contract:generate` 後契約無變化。內容與各分支驗證見 README 頂部三個 2026-10-06 段落。
- **migration**：無（三個分支都沒有 alembic 版本）。沒有備份。
- **推送前本機閘門**（`6408063d`）：後端 pytest 全套 1681 passed、1 skipped（9 分 54 秒）；admin vitest 136 檔 1798 passed、1 skipped，`npm run typecheck` 無錯；`npm run test:website` 85 檔 931 passed，`npm --prefix web run typecheck` 0 WARN；`npm run contract:check` 一致；`deploy/tests` 通過；`npm run e2e:build` 後 stack 全套 101 passed（4.5 分鐘，`E2E_DB_NAME=ivy_website_mergebcd1007_e2e_test`）。
- **CI**：main run 37617750110（`6408063d`）全綠，建立到完成 14.4 分鐘：Frontend admin 3.9／web 1.4 分鐘，Backend 三組 7.4／7.5／7.9 分鐘，E2E／Playwright 9.0 分鐘，Deploy 6.3 分鐘。
- **正式 `release.json`**：base commit `6408063d`，created `2026-10-07T12:07:07Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/`、`/visit`、`/about`、`/admin/login`、`/sitemap.xml`、`/preview` 皆 200；`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/admin/` 的 CSP 有 `frame-src 'self'`、`frame-ancestors 'self'`；`/preview?embed=1&live=1` 有 `X-Frame-Options: SAMEORIGIN`、`frame-ancestors 'self'`、`Cache-Control: private, no-store`、`X-Robots-Tag: noindex, nofollow`；`/admin/visit-requests/view-counts`、帶 `created_from`／`limit` 的 `/admin/audit-log` 未登入皆 401。線上後台 chunk 找得到 `records/export`、`no-deposit-records/export`、`created_from`、`view-counts`、`visit_asc`、「接下來」「匯出範圍」「草稿有」「和官網不同」「預覽的是還沒存的修改」、`allow-scripts allow-same-origin`、`visit-preview`。
- **未做**：沒有登入後台實際操作（匯出下載、行程清單、右側預覽、即時預覽往返都只在本機 stack 驗過）；正式站招生開關沒查（關閉時兩個招生匯出端點 404，屬預期）；Safari／iOS 實機。

## 2026-10-07 公開資料拿掉維護備註 `_todo`、更正分校頁過時文件（main CI 部署）

- **合併**：`fix/public-todo-strip-20261007` 的 `471966fc` 從 `f82471f0` 開，快轉推 main `f82471f0..471966fc`。內容與驗證見 README 頂部同日段落。
- **migration**：無（只改 `web/app/utils/public-copy.ts`、測試與文件）。沒有備份。
- **CI**：main run 37547289806（`471966fc`）全綠，建立到完成 10.1 分鐘：Frontend admin 4.2／web 1.5 分鐘，Backend 三組 6.2／6.8／5.2 分鐘，E2E／Playwright 5.9 分鐘，Deploy 3.1 分鐘。
- **正式 `release.json`**：base commit `471966fc`，created `2026-10-06T23:41:40Z`，`web+api`。
- **部署前後對照**（未登入，打 `/api/published-site`）：部署前有 7 處 `_todo`（`home.hero`、五校、`siteMeta.headerPhone`），回應還帶著 `design/hero-video-restoration…` 內部路徑；部署後 0 處、不含該路徑，首頁 SSR 內容也沒有。五校 key、頁首電話、hero 圖照舊。
- **線上唯讀檢查**：`/`、`/visit`、`/about`、`/admin/login`、`/sitemap.xml` 皆 200；`/campuses/yihua` 301 回首頁；`/api/website/v1/health` `status: ok`、`last_failed_steps` 空。
- **未做**：沒有登入後台看內容；fixture 沒改，`_todo` 仍留在 repo 供後端初始化與維護者使用，只是不再進公開資料。

## 2026-10-06 成效統計改三個頁籤、五校表置頂、說明收合（main CI 部署）

- **合併**：`feature/analytics-ux-20261006` 的 `dd9da598` 從 `0ae1f089` 開，合入 `1cefe5cd`（招生 nodeposit 部署紀錄；README 一個標題衝突）成 `3d50e0a1`，推 main `1cefe5cd..3d50e0a1`。內容與驗證見 README 頂部同日段落、DESIGN.md「成效統計：三個頁籤與兩欄格線」。
- **migration**：無（只改後台畫面與測試）。沒有備份。
- **CI**：main run 37473874441（`3d50e0a1`）全綠，建立到完成 13.4 分鐘：Frontend admin 4.2／web 1.8 分鐘，Backend 三組 8.2／6.9／8.5 分鐘，E2E／Playwright 5.8 分鐘，Deploy 4.8 分鐘。
- **正式 `release.json`**：base commit `3d50e0a1`，created `2026-10-06T13:58:39Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/admin/` 的 `AnalyticsView-C3d0lBwg.js` 有「官網瀏覽與速度」「預約孩子的班別」「這些數字怎麼算」。
- **未做**：沒有登入正式後台實際切三個頁籤、看五校表與「現在」兩欄的連結。

## 2026-10-06 招生：未預繳口徑對齊、逾期看參觀日、拿掉待追蹤分頁（main CI 部署，第一次 Deploy 卡在 waiting）

- **合併**：`feature/admissions-nodeposit-20261006` 的 `fc24889c` 從 `7a8d19e4` 開；期間 main 先上了訪視紀錄表單四區展開＋來源分類六項、參觀案件拿掉承辦人、總覽今天的行程板，合入三次成 `72f8a574`（README、DESIGN.md 兩段並存；`DashboardView` 取行程板新版面，再拿掉它重新加回的「參觀後該聯絡的家長」卡），推 main `8bac33d4..72f8a574`。內容與驗證見 README 頂部同日段落、DESIGN.md「招生：未預繳口徑對齊、逾期看參觀日、拿掉待追蹤分頁」。
- **migration**：無。沒有備份。
- **CI**：`72f8a574` 的 run 37446846614 測試全綠，但 Deploy job 停在 GitHub environment 的 `waiting` 超過 12 分鐘（平常 1–3 秒就排進去；production 環境只有 main 分支規則、沒有審核人與等待時間，設定 09-22 後沒改過，GitHub 狀態頁全部正常）。使用者同意後取消這個 run。排在後面的 run 37447384176（`0ae1f089`，含 `72f8a574` 與另一個 session 的 `169dac9e`、兩筆部署紀錄）接著跑、全綠，建立到完成 29 分鐘（前面約 16 分鐘在排隊）：Frontend admin 3.3／web 1.5 分鐘，Backend 三組 8.4／7.0／6.4 分鐘，E2E／Playwright 5.6 分鐘，Deploy 3.9 分鐘。之後再遇到 Deploy 卡 `waiting`，先查 `pending_deployments` 與環境規則，沒有閘門就取消讓下一個 run 接手（或重跑）。
- **正式 `release.json`**：base commit `0ae1f089`，created `2026-10-06T10:30:36Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/admin/` 的 `AdmissionsView-*.js` 有「開啟後這裡會出現漏斗看板、訪視明細與統計分析。」與「逾 14 天待追、冷名單＝參觀滿 14、90 天仍未預繳」，沒有 `followups`、`follow-ups`；`DashboardView-*.js` 沒有「參觀後該聯絡的家長」與 `admissions_follow_up_due`；未登入 `GET /admin/admissions/records?has_deposit=false` 回 401。
- **未做**：沒有登入正式後台看明細「預繳：否」、統計的逾期與冷名單數字、舊連結 `tab=followups` 退回看板。

## 2026-10-06 總覽改成「今天的行程板」（main CI 部署）

- **合併**：`design/admin-mockup-20261006` 的 `87937429` 從 `b7675b2a` 開，期間 main 先上了拿掉承辦人（`7706a7a6`）與來源分類收斂（`0909491c`），合入成 `8bac33d4`（DashboardView、README 衝突：以行程板版面為底，拿掉名單的承辦人欄與 API 的 `assignee_*` 欄位），推 main `7706a7a6..8bac33d4`。內容與驗證見 README 頂部同日段落、DESIGN.md「官網後台總覽：今天的行程板」。
- **migration**：無（只多回傳欄位與 `week_campuses` 彙總）。沒有備份。
- **CI**：main run 37441837401（`8bac33d4`）全綠，建立到完成 19 分鐘（排在拿掉承辦人的 run 之後）：Frontend admin 4.4／web 1.4 分鐘，Backend 三組 8.0／5.7／7.4 分鐘，E2E／Playwright 6.4 分鐘，Deploy 3.7 分鐘。
- **正式 `release.json`**：base commit `8bac33d4`，created `2026-10-06T09:32:21Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`；`/admin/` 的 `DashboardView-*.js` 已有「今天的參觀」「本週五校」「要處理」與 `week_campuses`。
- **未做**：沒有登入正式後台實際看今天的名單與本週五校的數字。

## 2026-10-06 參觀案件拿掉承辦人（main CI 部署）

- **合併**：`feature/remove-assignee-20261006` 從 `7a8d19e4` 開；期間 main 先上了訪視紀錄表單（`ee086b4d`＋紀錄 `b7675b2a`）與來源分類（`0909491c`＋紀錄 `01b1a8d9`），rebase 三次都只有 README 頂部衝突。rebase 後重跑 `vue-tsc -b`、後台 vitest 109 檔 1378 項、招生與案件相關後端 323 項、stack e2e 相關 21 項（招生流程、家庭版面、預約流程、角色、畫面基準）都過；契約重產與合併結果一致。推 main `01b1a8d9..7706a7a6`。內容與驗證見 README 頂部同日段落、DESIGN.md「參觀案件拿掉承辦人」。
- **migration**：無（`visit_requests.assigned_staff_id` 欄位與舊值保留，程式不再讀寫）。沒有備份。
- **CI**：main run 37441120295（`7706a7a6`）全綠，建立到完成 13 分 33 秒：Frontend admin 4.0／web 1.4 分鐘，Backend 三組 9.0／7.2／7.4 分鐘，E2E／Playwright 5.9 分鐘，Deploy 4.3 分鐘。
- **正式 `release.json`**：base commit `7706a7a6`，created `2026-10-06T09:19:51Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`GET /admin/visit-requests/<id>/assignee` 回 404（路由已刪），`/admin/visit-staff` 未登入回 401（仍在）；`/admin/` 的 `VisitDetailView`、`VisitRequestsView`、`DashboardView`、`VisitCalendarView`、`UsersView` chunk 都沒有「承辦」「visit-assignee」「我承辦的案件」，月曆 chunk 用的是 `calendar__visit-source`。
- **之後**：另一個 session 把總覽「今天的行程板」（`87937429`）合入成 `8bac33d4`（run 37441837401），已確認合併後沒有加回承辦人。線上 chunk 發現 `VisitDetailView`「下一筆」沿用列表條件的 `LIST_KEYS` 還留著 `assignee`（後端已忽略，結果不受影響），以 `169dac9e` 清掉並補測試，和這筆紀錄一起推。
- **未做**：沒有登入正式後台實際操作；資料表欄位之後要不要刪待使用者決定（要刪先備份）。

## 2026-10-06 招生來源分類收斂成六項（main CI 部署）

- **合併**：`feature/source-category-choices-20261006` 的 `b99e9f43` 從 `7a8d19e4` 開，期間 main 先上了訪視紀錄表單四區展開（`ee086b4d`＋紀錄 `b7675b2a`），合入成 `0909491c`（RecordDialog、admissionsRecords 測試、README 三處衝突，以 main 版面為底套上來源分類那一行），推 main `b7675b2a..0909491c`。內容與驗證見 README 頂部同日段落、DESIGN.md「來源分類收斂」。
- **migration**：無（資料仍是園務九類代碼，只改後台下拉與顯示）。沒有備份。
- **CI**：main run 37438706672（`0909491c`）全綠，建立到完成 11 分 57 秒：Frontend admin 2.7／web 1.6 分鐘，Backend 三組 6.0／7.0／7.2 分鐘，E2E／Playwright 6.2 分鐘，Deploy 4.6 分鐘。
- **正式 `release.json`**：base commit `0909491c`，created `2026-10-06T08:57:15Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/admin/` 的 `RecordDialog-*.js` 有六項清單（在校生弟妹、畢業生弟妹、家長介紹／社區招生、自報生（廣告、鄰居、網路、活動）、邀約來園、舊生復學），`AdmissionsView-*.js`、`VisitDetailView-*.js` 都從它匯入；未登入 `GET /admin/admissions/options` 回 401。
- **未做**：沒有登入正式後台實際打開下拉、看選過不列類別的舊資料。

## 2026-10-06 訪視紀錄表單：四區展開、帶參觀老師多位、家長介紹（main CI 部署）

- **合併**：`feature/record-dialog-20261006` 的 `ee086b4d` 從 `7a8d19e4` 開、期間 main 沒前進，直接快轉，推 main `7a8d19e4..ee086b4d`。內容與驗證見 README 頂部同日段落、DESIGN.md「訪視紀錄表單：四區展開、帶參觀老師多位、家長介紹」。
- **migration**：無（多位帶參觀老師仍存 `tour_guide_name` 一欄）。沒有備份。
- **CI**：main run 37435632035（`ee086b4d`）全綠，建立到完成 15 分 10 秒：Frontend admin 4.1／web 1.3 分鐘，Backend 三組 7.4／7.6／6.8 分鐘，E2E／Playwright 6.2 分鐘，Deploy 7.4 分鐘。
- **正式 `release.json`**：base commit `ee086b4d`，created `2026-10-06T08:30:12Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/admin/` 的 `RecordDialog-*.js` 有「打名字按 Enter，可加多位」「哪位家長介紹來的」，`AdmissionsView-*.js` 有 `by_tour_guide`、`tour_guide_source_cross` 與接待人員口徑；未登入 `GET /admin/admissions/options` 回 401。
- **未做**：沒有登入正式後台實際新增一筆、加多位帶參觀老師、看接待分析。

## 2026-10-06 Google 登入改成在「我的帳號」綁定（main CI 部署）

- **合併**：`fix/google-self-link-20261006` 的 `4437174d` 直接疊在 `d4d8a08c` 上，推 main `d4d8a08c..4437174d`。內容與驗證見 README 頂部同日段落、DESIGN.md「Google 登入改成在『我的帳號』綁定」。
- **migration**：無。
- **CI**：main run 37429465171（`4437174d`）全綠，建立到完成 15 分 17 秒：Frontend admin 4.3／web 1.3 分鐘，Backend 三組 5.4／7.1／8.2 分鐘，E2E／Playwright 5.8 分鐘，Deploy 5.0 分鐘。
- **正式 `release.json`**：base commit `4437174d`，created `2026-10-06T07:35:09Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/auth/providers` 回 `google:true`、`line:true`；`/auth/google/login` 302 到 accounts.google.com，`scope=openid`（舊版會多要 email）、`code_challenge_method=S256`；未登入 `POST /auth/google/link` 回 401；`/admin/` 的 `AccountView-*.js` 有「綁定 Google」與 `google_link`。
- **注意**：README 那段寫「正式站 Google 登入沒開」是實作當時；使用者 15:09 已在 Railway 開了 Google 登入，所以 15:09 到這次部署（約 15:39）之間線上跑的是舊版 Email 自動綁定，這段期間若有人用 Google 登入，綁定會留著。部署後沒綁定的後台帳號要先到「我的帳號」按「綁定 Google」才能用 Google 登入。
- **未做**：沒有本人真實 Google 往返（綁定→登出→Google 登入、未綁定帳號被拒、取消授權、手機）；沒查正式庫這段期間有沒有自動綁定。

## 2026-10-06 標記已到場後接著填招生資料（main CI 部署）

- **合併**：`feature/arrival-admissions-form-20261006`（`d4d8a08c`）從 `0c521a95` 開，commit 前 main 前進到 `39f48c9e`（拿掉 inquiry `da749b97`＋其部署紀錄），rebase 只有 README 衝突（兩段都留）。推 main `39f48c9e..d4d8a08c`。內容與驗證見 README 頂部同日段落、DESIGN.md「標記已到場後接著填招生資料」。沒有 migration，沒有備份。
- **推前發現正式 api 部署卡住**：`da749b97` 的 main run 37425274473 測試全綠，但 Deploy 的 api 狀態 `FAILED`（14:49 起連 3 次）。`railway logs -d` 看到啟動時 `alembic upgrade head` 讀設定失敗：「Google OAuth 必須同時設定 CLIENT_ID、CLIENT_SECRET 與 REDIRECT_URI」；api 服務的變數名拼成 `WEBSITE_GOOGLE_CLIENT_SECERT`。使用者在 Railway 改名後，api 15:07 的重新部署成功；這段期間線上一直是 14:40 那版。
- **推前本機**（rebase 到 `39f48c9e` 後）：admin `vue-tsc -b` 通過；vitest 整套在負載 59–85 下有 14 檔 5 秒逾時，`--testTimeout=30000` 重跑那 14 檔 222 項全過（rebase 前整套 107 檔 1356 項全過）。stack e2e 只跑受影響的 `admissions-flow`、`admissions-follow-up`、`visit-family-page`（6 項全過）。
- **CI**：main run 37428220783（`d4d8a08c`）全綠，建立到完成 13 分 31 秒：Frontend admin 3.2／web 1.0 分鐘，Backend 三組 8.6／7.0／7.8 分鐘，E2E／Playwright 5.2 分鐘，Deploy 4.8 分鐘。`da749b97`（拿掉 inquiry，migration `c4e8a2f61b97`）隨這次一起經 CI 部署。
- **正式 `release.json`**：base commit `d4d8a08c`，created `2026-10-06T07:21:25Z`，`web+api`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`；`/admin/` 的 `useArrivalAdmissionsForm-*.js` 有「之後再填」「招生資料可以現在填」「招生資料表單打不開」，`RecordDialog-*.js` 有「接著打開招生資料表單」。
- **之後**：別的 session 緊接著推了 `4437174d`（Google 登入改自行綁定），由它自己的 run 部署。
- **未做**：沒登入正式後台實際按一次「到了」。

## 2026-10-06 預約方式拿掉 inquiry（main CI 部署，含 14:49–15:07 API 停擺）

- **合併**：`feature/no-inquiry-20261006` rebase 到 main（操作紀錄 IP 與裝置 `bb10a5b4` 先進，migration `c4e8a2f61b97` 改接它的 `a3c7e9d1f5b2`），使用者推 main `0c521a95..da749b97`。內容與驗證見 README 頂部同日段落、DESIGN.md「拿掉舊狀態程式」。
- **migration**：`c4e8a2f61b97`（down `a3c7e9d1f5b2`），殘留 INQUIRY 切 PAUSED 後重建 `booking_mode` 型別；正式站五校 10-01 起都不是 inquiry。
- **API 停擺（不是這次程式造成）**：14:49 有人在 Railway api 新增 Google OAuth 變數，把 `WEBSITE_GOOGLE_CLIENT_SECRET` 打成 `WEBSITE_GOOGLE_CLIENT_SECERT`；改變數觸發 Railway 自動重部署（deployment `6ba5946e`），`api-start.py` 跑 alembic 前 Settings 驗證「Google OAuth 必須同時設定 CLIENT_ID、CLIENT_SECRET 與 REDIRECT_URI」失敗，舊容器已停，API 回 502。這次 main run 37425274473（`da749b97`）測試全綠，Deploy 的 api deployment `7cf68e0f` 同一個原因 FAILED。查法：`railway logs -s api -d <deployment id>` 看 traceback，`railway variables --json` 只列名稱比對（不印值）。使用者 15:03 前後改正變數名稱，Railway 重部署 `96b4fca5` 成功（用的是 `da749b97` 的映像，log：`Running upgrade a3c7e9d1f5b2 -> c4e8a2f61b97`、`Database schema ready: c4e8a2f61b97`），15:07 起 API 恢復。
- **web 補上**：main 已有更新的 run 37428220783（`d4d8a08c`，另一個 session，包含 `da749b97`），所以沒重跑失敗的 Deploy（舊 snapshot 會蓋掉新版）；該 run 全綠並部署 api＋web。
- **正式 `release.json`**：base commit `d4d8a08c`，created `2026-10-06T07:21:25Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；五校公開預約設定為 yihua `slots`、minghua／chongde／international／renwu `paused`；`/api/website/v1/auth/google/login` 302 到 accounts.google.com（OAuth 變數修正後生效）。
- **未做**：沒登入正式後台送一次 inquiry 驗 422（測試涵蓋）；Google 登入沒有實際往返。

## 2026-10-06 操作紀錄多記 IP 與裝置（main CI 部署）

- **合併**：`feature/audit-ip-device-20261006` 從 `0c534043` 開，期間 main 前進兩次：先 rebase 到 `5fb9edbb`（拿掉舊狀態程式第二版），migration 由接 `d65fa082ff87` 改接 `e870893fac95`；再 rebase 到 `1c9d3e19`（後台 bug 稽核修正，只有 README 衝突）。等 `1c9d3e19` 部署完，使用者推 main `1c9d3e19..bb10a5b4`。內容與驗證見 README 頂部同日段落、DESIGN.md「操作紀錄記 IP 與裝置」。
- **migration**：`a3c7e9d1f5b2`（down `e870893fac95`），`audit_log_entries` 加 `ip_address` String(64)、`user_agent` String(512)，可為 NULL、不回填；只改目錄、不重寫資料，部署前沒有備份。之後 `da749b97` 的 `c4e8a2f61b97` 接在它後面。
- **推前本機**（rebase 到 `5fb9edbb` 後）：後端整套 pytest 1558 passed、1 skipped；admin `vue-tsc -b`、vitest 102 檔 1298 過、2 項逾時（負載 22，`admissionsRecords.test.ts` 單獨重跑 34 項全過）；web typecheck、`test:website` 829 項；`contract:check`；stack e2e 整套 76 項全過；測試庫從零升到 head、downgrade／upgrade 各一次。rebase 到 `1c9d3e19` 後：稽核與 bug 稽核相關後端 90 項、admin 73 項、`vue-tsc -b`、`contract:check`、stack e2e 整套 76 項全過。
- **CI**：main run 37424272105（`bb10a5b4`）全綠，建立到完成 12 分 41 秒：Frontend admin 3.9／web 1.3 分鐘，Backend 三組 8.0／6.9／7.2 分鐘，E2E／Playwright 6.5 分鐘，Deploy 4.6 分鐘。
- **正式 `release.json`**：base commit `bb10a5b4`，created `2026-10-06T06:40:35Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`（API 啟動會 `alembic upgrade head` 並核對 revision，起得來＝migration 已套用）；`/admin/` 的 `AuditView-*.js` 已有 `audit-source` 與 UA 解析；未登入 `GET /admin/audit-log` 仍 401。
- **未做**：沒登入正式後台看一筆新紀錄，正式站經 Railway edge 帶進來的 IP 是否為真實位址待使用者確認。

## 2026-10-06 後台 bug 稽核修正（main CI 部署）

- **合併**：`fix/admin-bug-audit-20261006`（`a781413e` 修正、`20933258` media.spec 時序）合進 main 兩次（舊狀態程式第二版 `5fb9edbb`、其部署紀錄 `a11e840b`；衝突在 README、`VisitDetailView.vue`、`workflow_service.py`），使用者推 main `a11e840b..1c9d3e19`。內容與驗證見 README 頂部同日段落、DESIGN.md「後台 bug 稽核修正」。
- **migration**：沒有新的；正式庫已在 `e870893fac95`，不用備份。
- **推前本機**（合併 main 後）：後端整套 pytest 1582 passed、1 skipped；admin vitest 105 檔 1327 項、`vue-tsc -b`；官網 829 項與 typecheck；`contract:check`；stack e2e 74 過＋`media.spec` 修正後單獨重跑通過。
- **CI**：main run 37423023653（`1c9d3e19`）全綠，建立到完成 11 分 30 秒：Frontend admin 4.1／web 1.0 分鐘，Backend 三組 5.3／6.7／7.0 分鐘，E2E／Playwright 6.0 分鐘，Deploy 4.3 分鐘。
- **正式 `release.json`**：base commit `1c9d3e19`，created `2026-10-06T06:26:14Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；後台 lazy chunk 有新文案（`UsersView` 的「確認是你本人」、內容編輯的「這一版已被退回，請修改後重新儲存。」）。
- **未做**：沒登入正式後台實際操作（帳號頁重新驗證、招生鎖學期、加開重複場次）。

## 2026-10-06 拿掉參觀預約的舊狀態程式，第二版（main CI 部署）

- **合併**：`feature/visit-legacy-drop-20261006` 的 `5fb9edbb` 疊在第一版 `0c534043` 上（main 期間沒有其他提交），使用者推 main `0c534043..5fb9edbb`。內容與驗證見 README 頂部同日段落、DESIGN.md「拿掉舊狀態程式」。
- **migration**：`e870893fac95`（down `d65fa082ff87`），drop `visit_requests.hold_expires_at`（含索引）、`booking_configs.slots_auto_confirm`，加 CHECK `ck_visit_requests_status`、`ck_visit_requests_confirmed_slot`。使用者確認正式庫預約資料都是測試資料，部署前沒有備份；兩個欄位在第一版之後沒有有意義的值。API 起得來＝migration 已到 head（約束建立沒有違反的列）。
- **推前本機**：後端整套 pytest 1544 passed、1 skipped（另 3 項在負載 31 時逾時，負載降下後重跑 63 項全過）；admin `vue-tsc -b`、`analyticsOutcomes` 12 項；`contract:check`；stack e2e 從零跑到 `e870893fac95` 整套 75 項全過；本機測試庫 downgrade／upgrade 各一次。
- **CI**：main run 37421150198（`5fb9edbb`）全綠，建立到完成 14 分 16 秒：Frontend admin 2.4／web 1.1 分鐘，Backend 三組 8.0／6.4／6.9 分鐘，E2E／Playwright 6.1 分鐘，Deploy 5.6 分鐘。
- **正式 `release.json`**：base commit `5fb9edbb`，created `2026-10-06T06:06:34Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；義華公開預約設定 `slots`、明華 `paused`；義華未來 30 天公開場次 38 個、剩餘名額正常（讀案件表算名額）。
- **未做**：沒登入正式後台實際補登、取消；`inquiry` 預約方式仍在（改公開設定端點被 auto 模式擋下，待使用者決定）。

## 2026-10-06 拿掉參觀預約的舊狀態程式，第一版（main CI 部署）

- **合併**：`feature/visit-legacy-cleanup-20261006` rebase 到 main `d70bce03`（只多兩個文件提交，沒有衝突），使用者推 main `d70bce03..0c534043`。內容與驗證見 README 頂部同日段落、DESIGN.md「拿掉舊狀態程式」。
- **migration**：`d65fa082ff87`（down `3fe1cfb2dbf7`），只清資料：再刪舊狀態與「已確認卻沒有場次」的案件、舊流程通知未寄或失敗的標 skipped；downgrade 不還原。使用者確認正式庫預約資料都是測試資料，部署前沒有備份。實際刪幾筆、標幾筆沒有查（auto 模式擋 railway ssh 讀正式庫；部署前 10-05 晚以總管理者看過五校沒有舊狀態案件）。
- **推前本機**：後端整套 pytest 1549 passed、1 skipped；admin vitest 101 檔 1279 項、`vue-tsc -b`；web typecheck、`test:website` 829 項；`contract:check`；stack e2e 整套 75 項全過。
- **CI**：main run 37399019336（`0c534043`）全綠，建立到完成 10 分 55 秒：Frontend admin 4.4／web 1.4 分鐘，Backend 三組 7.0／4.7／5.2 分鐘，E2E／Playwright 5.4 分鐘，Deploy 3.7 分鐘（這次沒有卡 INITIALIZING）。
- **正式 `release.json`**：base commit `0c534043`，created `2026-10-06T01:32:19Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空（定期工作已沒有 expire_holds 步驟）；`POST /admin/visit-requests/{id}/confirm` 回 404；義華公開預約設定 `mode: slots`；後台 `VisitDetailView` chunk 沒有「確認這個場次」「排入場次」「取消這筆需求」「舊需求」，有「取消預約」。
- **未做**：沒登入正式後台實際補登一筆、取消一筆；Safari／iOS 實機。第二版（drop `hold_expires_at`、`slots_auto_confirm`，加 status CHECK）另外推。

## 2026-10-05 預約明細當家庭頁（main CI 部署）

- **合併**：`feature/visit-family-page-20261005`。分支先疊在紙本補欄位 `5c6c1424` 上，再兩次合 origin/main（`4f9de0b6`、`4140145d`；README 兩段都留），HEAD `9299bd7f`，使用者推 main `4140145d..9299bd7f`。內容見 README 頂部同日段落、DESIGN.md「預約明細當家庭頁」，規格 `docs/specs/2026-10-05-visit-family-page-design.md`。
- **migration**：無。後端只在看板卡片（`FunnelCardOut`）與待追蹤列（`FollowUpRowOut`）多回 `visit_request_id`，屬於加欄位；轉移契約 `contracts/ivy-recruitment` 不變。部署前沒有備份。
- **推前本機**：
  - 後端整套 pytest 1544 passed、1 skipped（`ivy_website_familypage_test`）。
  - admin vitest 101 檔 1282 項、`vue-tsc -b`、`contract:check` 一致。
  - 整套 stack e2e 75 項全過（埠 8797／3797，`ivy_website_e2e_familypage_test`，跑完已刪庫）。刻意在台北 01:01 之後跑：`admissions-follow-up` 的「甲到期」斷言「今天」，在台北 00:00–01:00 會跨日變成「逾 1 天」，是 main 既有的時間相依問題。
- **CI**：main run 37385758336（`9299bd7f`）全綠，建立到完成 12 分 33 秒。各 job：
  - Frontend：admin 4.1、web 1.1 分鐘。
  - Backend 三組：7.3／5.5／6.7 分鐘。
  - E2E／Playwright 6.0 分鐘。
  - Deploy 5.0 分鐘。
- **正式 `release.json`**：base commit `9299bd7f`，created `2026-10-05T23:06:40Z`。
- **線上唯讀檢查**（未登入）：
  - `/api/website/v1/health` `status: ok`；`/admin/login` 200。
  - `VisitDetailView` lazy chunk 有「家長預約時填寫的資料」「參觀前記在預約」「招生資料讀不到」。
- **未做**：
  - 沒登入正式後台實際點一次家庭版面（正式站義華目前沒有已到場的預約，需要有一筆到場才看得到）。
  - Safari／iOS 實機。
  - axe 掃描補家庭頁、唯讀帳號與開關關閉的截圖。

## 2026-10-05 招生訪視照紙本補欄位、官網得知管道加兩項（main CI 部署）

- **合併**：`feature/admissions-paper-fields-20261005` 的 `a4ffeafc` 合 origin/main 兩次（`8b0efde2` 參觀案件拿掉待處理、`4f9de0b6` 校園探索改由總部控制；DESIGN／README 各段都留）成 `9ab739ae`，使用者要求後推 main `4f9de0b6..9ab739ae`。內容與驗證見 README 頂部同日段落、DESIGN.md「招生訪視照紙本補欄位」。
- **migration**：`3fe1cfb2dbf7`，原本接 `4373bcc82d9d`，合併時改接 `8b0efde2` 的 `1e5612e187ff`（維持單一 head）。只在 `recruitment_visits` 加三個可空欄位、重建 `ck_recruitment_contact_logs_channel` 放行 `revisit`，不改既有資料，部署前沒有另外備份（同一批的 `1e5612e187ff` 刪舊案，已隨 `8b0efde2` 那次部署）。
- **推前本機**（第二次合併後）：後端整套 pytest 1537 passed、1 skipped；admin vitest 94 檔 1207 項、`vue-tsc -b`；web typecheck、`test:website` 829 項；`contract:check` 一致；stack e2e 整套 74 項全過。第三次合併（`4f9de0b6`，沒有 migration、不碰招生）後重跑 admin vitest 95 檔 1213 項、web 829 項、`contract:check`，以及校園探索、素材庫、招生、得知管道、總覽相關的後端 270 項，全過；整套 pytest 與 stack 沒再重跑，交給 CI。
- **CI**：main run 37334783908（`9ab739ae`）全綠，建立到完成 25 分 36 秒（含排在 `4f9de0b6` 那次後面）：Frontend admin 3.5／web 1.4 分鐘，Backend 三組 8.0／5.8／7.3 分鐘，E2E／Playwright 5.8 分鐘，Deploy 8.0 分鐘。
- **正式 `release.json`**：base commit `9ab739ae`，created `2026-10-05T15:58:51Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空（API 起得來代表 migration 已到 head）；`/admin/login` 200；`/visit/yihua` SSR 有「哥哥姊姊讀過或正在讀」「傳單／DM」；`AdmissionsView` lazy chunk 有「來源備註」「帶參觀老師」「父親職業」「搭娃娃車」，`labels` chunk 有「再參觀」。
- **未做**：沒登入正式後台實際新增一筆訪視、記錄一次再參觀；正式站招生開關開或關沒確認（關閉時後台看不到招生入學，官網兩個新選項不受影響）；Safari／iOS 實機。

## 2026-10-05 校園探索改由總部帳號直接控制（main CI 部署）

- **合併**：`feature/admin-no-campus-tour-20261005` rebase 到 main `8b0efde2`（衝突只在 README.md 頂部，兩段都保留），使用者快轉推 main `8b0efde2..4f9de0b6`。內容與驗證見 README 頂部同日段落、DESIGN.md「校園探索改由總部管理」。
- **migration**：無；API 契約不變，已存的校園探索內容與素材不動。
- **推前本機**（rebase 後）：後端整套 pytest 1538 passed、1 skipped；admin vitest 95 檔 1209 項、`vue-tsc -b`、`contract:check` 通過；stack e2e 整套 74 項全過。
- **CI**：main run 37332419460（`4f9de0b6`）排在 `8b0efde2` 的 run 37326517800 之後。測試（Frontend admin／web、Backend 三組、E2E／Playwright）第一次就全綠，但 Deploy 第一步 `railway up`（api）6 秒就失敗；Railway 的錯誤訊息在 `--json` 模式下被 `railway_ci.py` 接走，log 只有 `CalledProcessError`，正式站維持 `8b0efde2`。確認 main 沒有更新的 run 後 `gh run rerun 37332419460 --failed`，第 2 次 Deploy 成功。
- **正式 `release.json`**：base commit `4f9de0b6`，created `2026-10-05T15:38:11Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；後台 entry chunk 的 `campus-tour` 側欄項目為 `roles:['super_admin'], shared:!0`、關鍵字含「五所校園」；`CampusTourView` chunk 有「由總部統一管理」；公開 `/environment` 第四章仍是 5 個校的分頁。
- **未做**：沒登入正式後台實際操作（總部編輯、分校帳號被擋只在 stack e2e 與拋棄式測試庫驗過）；有授權但非總管理者的真帳號；Safari／iOS 實機。

## 2026-10-05 參觀案件拿掉「待處理」、刪除舊案（main CI 部署）

- **合併**：`feature/visit-no-pending-20261005` rebase 到 main `e0819f3a`（README 兩邊都留），使用者推 main `e0819f3a..8b0efde2`。內容與驗證見 README 頂部同日段落、DESIGN.md「拿掉「待處理」」。
- **migration**：`1e5612e187ff`（down `4373bcc82d9d`），刪除 new／contacting／pending_confirmation 的案件與指向它們的站內通知，downgrade 不還原。使用者確認正式庫預約資料都是測試資料、可以刪，**部署前沒有備份**。
- **推前本機**：後端整套 pytest 1532 passed、1 skipped；admin vitest 94 檔 1203 項、`vue-tsc -b`、`contract:check`；web typecheck、`test:website` 829 項；stack e2e 整套 74 項全過。
- **CI**：main run 37326517800（`8b0efde2`）測試全綠：Frontend admin 3.5／web 1.3 分鐘，Backend 三組 5.8／6.6／7.0 分鐘，E2E／Playwright 4.6 分鐘。**第一次 Deploy 失敗**：Railway api deployment `e50ed018` 停在 INITIALIZING 約 15 分鐘（同名額規劃那次），`railway_ci.py` 等待逾時，正式站維持 `51332515`；main 沒有更新的 run，`gh run rerun --failed` 重跑 Deploy 成功（20.7 分鐘，attempt 2）。
- **正式 `release.json`**：base commit `8b0efde2`，created `2026-10-05T15:07:47Z`。
- **線上檢查**（登入總管理者，瀏覽器唯讀）：`?group=pending` 導回全部，頁籤「全部／預約正常 5 件／時間已過／已取消 1 件」；側欄沒有 `.sidebar__badge`；`group=pending` API 回 422；`/admin/dashboard` 沒有 `new_requests`／`awaiting_confirmation`／`next_hold_expires_at`；09-24 舊案（義華 `e048dc79`）回 404。五校剩 5 筆預約正常、1 筆崇德已取消（10-01），沒有任何舊狀態案件；部署前五校原有幾筆舊案沒有查（總管理者部署前沒看，校區管理者只看得到義華 1 筆）。
- **未做**：Safari／iOS 實機。

## 2026-10-05 招生入學拿掉名額規劃、官網預約兩個分頁（main CI 部署）

- **合併**：`feature/admissions-no-arrivals-20261005` 的 `51332515` 疊在 main `55c9d68f`（拿掉名額規劃）上，使用者快轉推 main `55c9d68f..51332515`。內容與驗證見 README 頂部同日兩段、DESIGN.md「拿掉官網預約分頁」「拿掉名額規劃」。
- **名額規劃那次的 run 37315727803**：測試全綠，但第一次 Deploy 失敗——Railway api deployment `46b5a802` 停在 INITIALIZING 15 分鐘、沒有 build（`railway logs --build` 回「Deployment does not have an associated build」），`railway_ci.py` 等待逾時；Railway 狀態頁無事件，正式站維持 `982af30d`。重跑 Deploy 時這次的 `51332515` 已在跑，重跑排在它後面會用較舊的 snapshot 把它回退，所以手動取消重跑（因此顯示 cancelled）；`55c9d68f` 隨這次部署一起上線。`46b5a802` 在這次部署後變成 REMOVED，沒有手動處理。再遇到 INITIALIZING 卡住：先看 main 有沒有更新的 run，有的話別重跑舊的。
- **migration**：無。後端刪掉 `GET /admin/admissions/arrivals`（只有後台在用），補建端點 `POST /admin/admissions/from-visit-request/{id}` 保留；名額 API 與資料不動。
- **推前本機**：後端整套 pytest 1531 passed、1 skipped；admin vitest 94 檔 1203 項、`vue-tsc -b`、`contract:check` 通過；stack e2e 整套 74 項全過。
- **CI**：main run 37319156480（`51332515`）全綠，建立到完成 25 分 42 秒（含等前一個 run 被取代）：Frontend admin 2.9／web 1.4 分鐘，Backend 三組 8.9／6.1／6.7 分鐘，E2E／Playwright 5.8 分鐘，Deploy 5.3 分鐘。
- **正式 `release.json`**：base commit `51332515`，created `2026-10-05T14:05:25Z`。
- **線上唯讀檢查**（未登入，只抓後台靜態檔）：`/api/website/v1/health` `status: ok`、`last_failed_steps` 空；`/admin/login` 200；`AdmissionsView` lazy chunk 有「去標記到場」，沒有「官網預約有」與 `admissions/arrivals`；`VisitRequestsView` chunk 有「勾選後一次標記已到場」「位標記已到場」。
- **未做**：沒登入正式後台操作（案件列表批次標記、看板提示只在 stack e2e 與拋棄式測試庫驗過）；部署前請使用者先在舊分頁補建「已到場但沒有招生訪視」，有沒有補、補了幾筆未確認；Safari／iOS 實機。

## 2026-10-05 通知顯示家長稱呼、點開就算已讀（main CI 部署）

- **合併**：`feature/admin-notify-names-20261005` 的 `ebdb4b46` 合 origin/main 兩次（招生入學＋側欄的程式、側欄部署紀錄；README／DESIGN 頂部衝突兩段並存）成 `982af30d`，推 main `f0b9a2e4..982af30d`。內容與驗證見 README 頂部同日段落、DESIGN.md「通知顯示家長稱呼、點開就算已讀」。
- **migration**：無（`parent_name` 讀取時 join 案件，不寫進 payload）。
- **推前本機**（合併後）：`vue-tsc -b`、`contract:check` 通過；vitest 8 項在 load 90 時 5 秒逾時，單獨重跑全過；stack e2e 75 項全過。
- **CI**：main run 37310178152（`982af30d`）success，總長 11 分 43 秒：Frontend admin 2.6／web 1.2 分鐘，Backend 三組 6.0／5.1／7.0 分鐘，E2E／Playwright 5.2 分鐘，Deploy 4.4 分鐘。
- **正式 `release.json`**：當時沒讀；之後名額規劃那次第一次 Deploy 失敗期間，線上維持 `982af30d`（見上一段）。
- **線上唯讀檢查**（10-06 補，未登入）：`/admin/` 的 `NotificationsView-*.js` 有 `parent_name`。
- **紀錄補寫**：當晚部署後沒補紀錄，10-06 與 inquiry 部署紀錄一起推。
- **未做**：沒登入正式後台點一次通知看已讀；真的 LINE 群組推播沒看；園方隱私權政策第 6 段待補 LINE。

## 2026-10-05 招生入學 UI/UX（main CI 部署）

- **合併**：`feature/admissions-ux-20261005` 的 `288e9dc7` 合 origin/main 三次（站內通知頁、它的部署紀錄、側欄改版；`style.css` 的淺色主色鈕規則兩邊一字不差、採 main 註解，DESIGN／README 各段都留）成 `6e0fdf8c`，使用者快轉推 main `0f68dd15..6e0fdf8c`（第一次推時側欄剛進 main 被拒，再合一次）。內容與驗證見 README 頂部同日段落、DESIGN.md「招生入學 UI/UX」。
- **migration**：無（只改後台前端、測試與文件，沒動 API）。
- **推前本機**（合併側欄後）：stack e2e 75 項全過（含招生六個分頁 a11y、招生流程、參觀後追蹤、視覺基準）；`vue-tsc -b`、`vite build` 通過；admin vitest 整套在另一個 session 跑 pytest（load 約 80）時有 5 秒逾時，逾時的兩檔單獨重跑 51 項全過，合併側欄前整套 1216 項全過。
- **CI**：main run 37304344486（`6e0fdf8c`）全綠，總長 16 分 17 秒：Frontend admin 3.7／web 1.4 分鐘，Backend 三組 8.0／7.1／5.7 分鐘，E2E／Playwright 4.9 分鐘，Deploy 4.2 分鐘。
- **正式 `release.json`**：base commit `6e0fdf8`，created `2026-10-05T11:52:04Z`。
- **線上唯讀檢查**（未登入，只抓後台靜態檔）：`/api/website/v1/health` `status: ok`；`AdmissionsView` lazy chunk 有「這個分頁不分入學學年學期」「找幼生姓名」「標記預繳」「勾選後一次標記已到場」「依各欄目前張數相除」「更多篩選」「去確認到場」「移到已預繳」「進行中」「超額」；共用 chunk 有「還不能記下」「上次：」（記錄聯絡）與「個百分點」（統計）；入口 CSS 有 `.el-button--primary.is-plain{--el-button-text-color:var(--admin-accent-hover)}`。
- **未做**：沒確認正式站招生入學功能開關（`WEBSITE_ADMISSIONS_ENABLED`）現在開或關（未登入時 API 先回 401；10-02 上線時是關閉），畫面只在拋棄式測試庫與 stack e2e 驗過；沒登入正式後台操作；Safari／iOS 實機。

## 2026-10-05 官網後台側欄 UI/UX（main CI 部署）

- **合併**：`feature/admin-sidebar-20261005` 的 `bf00586e` 合 origin/main 兩次（站內通知頁 `75caffa1`、它的部署紀錄 `6721b29d`；README／DESIGN 頂部衝突皆兩段並存）成 `0f68dd15`，使用者快轉推 main `6721b29d..0f68dd15`。內容與驗證見 README 頂部同日段落、DESIGN.md「官網後台側欄：層級、尺寸與鍵盤」。
- **migration**：無（只改後台前端、測試、視覺基準與文件）。
- **推前本機**（合併後）：stack e2e 75 項全過（含重拍的 4 張後台視覺基準與 a11y）；admin vitest 94 檔 1174 項、`vue-tsc -b`、`vite build` 通過。
- **CI**：main run 37303528997（`0f68dd15`）success，總長 11 分 36 秒。
- **正式 `release.json`**：base commit `0f68dd1`，created `2026-10-05T11:40:02Z`。
- **線上唯讀檢查**（未登入，只抓後台靜態檔）：`/api/website/v1/health` `status: ok`；入口 JS 有 `aria-keyshortcuts` 的 `Meta+K Control+K`、`sidebar__kbd`、`has-current`，側欄圖示是 `House`／`PieChart`／`Film`／`Memo`（沒有 `HomeFilled`／`TrendCharts`／`Grid`／`List`）；入口 CSS 有 `--sidebar-scroll-shadow`、`--nav-row:36px`／`44px`、`content:"↵" / ""`。
- **未做**：沒登入正式後台實際操作（⌘K、↓↑、Esc、捲動陰影只在拋棄式測試庫與 stack e2e 驗過）；Safari／iOS 實機、Windows 的 Ctrl+K。

## 2026-10-05 官網後台站內通知頁 UI/UX（main CI 部署）

- **合併**：`feature/admin-notifications-20261005` 的 `75caffa1` 直接接在 `23c6aa2e` 後，快轉推 main `23c6aa2e..75caffa1`。內容與驗證見 README 頂部同日段落、DESIGN.md「官網後台站內通知頁」。
- **migration**：無（只改後台前端、測試與文件）。
- **推前本機**：stack e2e 75 項全過（含視覺基準與 a11y）；admin vitest、`vue-tsc -b`、`vite build` 通過。
- **CI**：main run 37299477016（`75caffa1`）success，總長 13 分 4 秒。
- **正式 `release.json`**：base commit `75caffa`，created `2026-10-05T11:03:29Z`。
- **線上唯讀檢查**（未登入，只抓後台靜態檔）：`/api/website/v1/health` `status: ok`；`NotificationsView` lazy chunk 有新文案與結構（「顯示哪些通知」頁籤、「今天／昨天」分組、`notice__main` 整列連結、「未讀：」、`unread` 網址參數）；入口 CSS 有 `.el-button--primary.is-plain{--el-button-text-color:var(--admin-accent-hover)}`。
- **未做**：沒登入正式後台實際操作（頁籤、點進案件再返回、標記已讀都只在拋棄式測試庫與 stack e2e 驗過）；Safari／iOS 實機。

## 2026-10-05 官網後台第九輪 UI/UX（main CI 部署）

- **合併**：`feature/admin-ux9-20261005` 的 `e8d7e261` 合 origin/main（只多部署紀錄，README 頂部衝突已解）成 `54048545`，使用者快轉推 main `f83bdd3..54048545`。內容與驗證見 README 頂部同日段落、DESIGN.md「官網後台第九輪 UX」。
- **migration**：無（只改後台前端、文件與兩張 stack 視覺基準）。
- **CI**：main run 37278508988（`54048545`）全綠：Frontend admin 3.7／web 1.2 分鐘，Backend 三組 7.9／6.3／6.7 分鐘，E2E／Playwright 6.0 分鐘，Deploy 4.4 分鐘。
- **正式 `release.json`**：base commit `5404854`，created `2026-10-05T07:43:01Z`。
- **線上唯讀檢查**（未登入，只抓後台靜態檔）：`/api/website/v1/health` `status: ok`；後台 lazy chunk 有新文案與樣式——`VisitRequestsView`（「到了」、「拿掉這個條件」）、`DashboardView`（`summary-cols`、`today__attendance`）、`PageHeader`（「收起說明」）、`UsersView`（「停用帳號」）、`VisitDetailView`（「新場次剛好額滿」）、內容編輯共用 chunk（「存草稿並預覽」）；入口 CSS 有 `--text-base:14px` 等字級 token。
- **未做**：沒登入正式後台實際操作（接待「到了／沒來」、篩選標籤、存草稿並預覽都只在拋棄式測試庫與 stack e2e 驗過）；Safari／iOS 實機。

## 2026-10-05 效能第四輪：字型依頁面分組、圖片 1600w、後台按需引入、後端熱路徑、CI 分三組（main CI 部署）

- **合併**：`feature/perf-20261005` 七個提交接在 `126093f` 後，使用者快轉推 main `126093f..bcf6005`。內容與驗證見 README 頂部同日段落、DESIGN.md「效能第四輪」。
- **migration**：`e5b9c3a7d214 → 4373bcc82d9d`，只建索引（預約案件建立時間／同校同手機、時段校＋日期、稽核紀錄時間排序）、不改資料，依 `deploy/CICD.md` 規則部署前沒有另外備份。
- **CI**：main run 37273689299（`bcf6005`）全綠。後端第一次分三組平行（pytest-split）：三組 job 9.0／7.6／7.3 分鐘、其中 pytest 7.4／6.2／6.3 分鐘（之前單一 job 12–20 分鐘），推送到開始部署約 9 分鐘；Frontend web／admin、E2E／Playwright、Deploy 都過。
- **正式 `release.json`**：base commit `bcf6005`，created `2026-10-05T06:50:50Z`。
- **線上唯讀檢查**（未登入、擋非 GET）：`/api/website/v1/health` `status: ok`；`/api/website/v1/public/site` 200 帶 ETag，同 ETag 重送回 304；`/public/booking-config/yihua` 200；後台入口 `index-*.js` brotli 48.7 KB（原 218 KB），CSS 仍是 `index-BId_xDU5.css`；`/about` 的 inline 字型宣告是新分片。
- **線上手機實測**（`output/playwright/perf-audit-20261005/lab.cjs`，1.6 Mbps／150 ms／CPU 4×、DPR3，與早上同條件）：LCP `/visit` 6.1→3.5 s、`/about` 6.5→4.8 s、`/environment` 7.2→5.3 s、`/admission` 3.8→2.6 s、`/curriculum` 3.9→2.9 s、`/` 2.7→2.3 s；各頁總傳輸少 23–42%（`/about` 1168→798 KB、`/visit` 1204→671 KB），LINE Seed 每頁 185–529 KB → 37–77 KB。單次量測，有波動。
- **未做**：沒登入後台實際操作（按需引入只靠單元測試、stack e2e 與視覺基準）；Safari／iOS 實機。

## 2026-10-05 素材背景轉檔＋特色教學頁、關於常春藤頁開放後台編輯（main CI 部署）

- **合併**：`merge/wave3-20261004` 整合 `feature/page-cms-20261004`（`1381a82`）與 `feature/media-jobs-20261003`（`799d884`），期間 main 前進三次都再合進來（README／DESIGN／deploy 文件衝突兩邊都留；`contentHints.ts`、`useDraftPreview.ts`、`content-overlay.ts`、`media-slots.spec.ts` 的程式衝突保留 main 拿掉的舊欄位、留下新的兩個內容種類與轉檔版本），使用者 push main `ba32b9b..11ccc8e`。
- **migration**：`d2b7f4c9e1a3 → b8e3f1a6c4d7（參觀後追蹤）→ e5b9c3a7d214（素材背景轉檔）`，單一 head；只新增 `media_jobs` 表與 `media_variant_kind` 三個 enum 值、不改既有資料，依 `deploy/CICD.md` 規則部署前沒有另外備份。
- **CI**：main run 37247647686（`11ccc8e`）Frontend web／admin、Backend／PostgreSQL／contracts（1527 passed、0 skipped——HLG 轉色調整合測試在 CI 的 ffmpeg 有 zscale，實跑通過）、E2E／Playwright（含新的影片轉檔 spec 與 `/about` hydration／axe）、Deploy 全綠。緊接著別的 session 推 `7d132eb`（含 `11ccc8e`），run 37248705351 也全綠並再部署一次。
- **正式 `release.json`**：base commit `7d132eb`（含本次），created `2026-10-05T01:25:42Z`。
- **線上唯讀檢查**（未登入）：`/api/website/v1/health` `status: ok`、`media_jobs.enabled: true`（`last_processed_at` 為 null，還沒有轉過影片）；`/curriculum`、`/about`、`/` 都 200（約 0.33–0.36 秒），內建文字在；後台 bundle 有 `AboutPageView`、`CurriculumPageView` chunk，素材庫 chunk 有「轉檔中」「重新處理」，關於頁 chunk 有沿革順序提醒與紀念章說明。
- **待使用者（auto 模式擋 `railway ssh`）**：
  1. 查 api 服務 `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`（建議 ≥ 35）：`! railway variables --service api --environment production | grep DRAINING`
  2. 查正式映像有沒有 zscale（CI 有不代表 Debian 映像有）：`! railway ssh --service api --environment production -- sh -c 'ffmpeg -hide_banner -filters | grep -E " (zscale|tonemap) "'`
  3. 後台上傳一支短影片，看卡片「轉檔中」→可用，並在 Railway metrics 看 api 記憶體與 CPU 峰值。
  4. 既有影片回補、既有圖片補中圖（先備份媒體 volume、看剩餘空間，見上方「素材背景轉檔上線步驟」第 5、6 點）。
  5. 園方確認義華創校年份（1997／1998），要改就在後台「關於常春藤頁」改沿革第一站與首屏介紹；30 週年頁與 llms.txt 要另外改程式。（2026-10-08 註：業主 10-03 已裁定 1997，這步不用做。）
- **未做**：沒登入看兩個新編輯頁與素材庫；沒上傳影片實測轉檔與記憶體；iOS Safari 實機。

## 2026-10-05 官網公開輸出再拿掉原型預約示範資料（main CI 部署）

使用者要求「booking.fields 也幫我清掉」。盤點時同一個 `booking` 物件另有 `demoNote`（「這是官網互動提案…」）、`steps`（含「示範完成，尚未送出預約」）、`isDemo` 也沒被讀，一併在公開輸出拿掉（`web/app/utils/public-copy.ts`），型別只留 `privacyNotice`、`ctaLabel`、`ctaLabelEn`。只動 web；fixture、後端、後台、契約、DB 都不動，沒有 migration。`feature/booking-demo-fields-20261005` 兩個提交接在 `4423e29` 後，等 wave3（`11ccc8e`，run 37247647686）開始跑之後才推（避免在 main 的 concurrency 群組把它的 pending run 取代掉），由使用者快轉推成 `7d132eb`。

- **CI**：main run 37248705351（`7d132eb`）E2E／Playwright、Backend／PostgreSQL／contracts、Frontend web／admin、Deploy Railway production 全部 success（2026-10-05 01:05–01:28 UTC）。
- **正式 `release.json`**：base commit `7d132eb`，created `2026-10-05T01:25:42Z`；`/api/website/v1/health` 200。
- **線上唯讀檢查**（未登入）：`/`、`/environment`、`/visit`、`/visit/yihua`、`/about`、`/curriculum`、`/admission`、`/news`、`/anniversary` 都 200，HTML 沒有「這是官網互動提案」「示範完成」「demo-consent」「consentText」「demoNote」；`ctaLabel` 照常（頁首預約按鈕）。
- **未做**：Safari／iOS 實機。

## 2026-10-05 30 週年分頁 v2：高雄蠟筆地圖、結尾畫成 30、吹蠟燭（main CI 部署）

使用者看過預覽、要求拿掉頁面上的開發輔助用字後說「commit 和推上線」。`feature/anniversary-v2-20261004` 一個提交，rebase 到 main `135b03fe`（中途 main 前進兩次：分校頁殘留清理、資安掃描補修，都沒動到 web 的這幾個檔）後由使用者自推成 `ba32b9ba`。規則見 DESIGN.md「30 週年分頁 v2」。

- **內容**：時間軸旁黏住的孩子畫的高雄地圖（內政部區界＋OSM 湖河地標＋門牌座標，跟著年份長出校園與路線）、結尾線畫成 30 與校徽印在 0 裡、「幫常春藤吹蠟燭」（按住／劃過／麥克風）、畫板復原重播分享、2027「滿 30 年」、拿掉頁面上的操作說明與狀態字。
- **資安標頭**：只有 `/anniversary` 文件是 `microphone=(self)`，其他頁維持 `microphone=()`（使用者推送即同意）。
- **沒有 migration**，只動 web。
- **CI**：main run 37246768321（`ba32b9ba`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-05 00:27–00:44 UTC，排在另一個 session 的 run 之後）；同時排隊的資安掃描 run 37246594548 被這次取代（cancelled），它的提交在 `ba32b9ba` 的歷史裡，一起部署。
- **正式 `release.json`**：base commit `ba32b9ba`，created `2026-10-05T00:40:57Z`。
- **線上唯讀檢查**（Playwright，擋 `POST /api/telemetry`）：`/anniversary` 標頭 `microphone=(self)`、`/` 與 `/about` 仍是 `microphone=()`；HTML 有地圖卡、結尾舞台、蠟燭段落與地圖署名，沒有已拿掉的說明字；1440×900、390×844 第一次進站開場自動播放→略過→整頁往下往回捲，沒有 pageerror、沒有橫向捲動（console 只有被我擋下的兩個 telemetry 請求）；按住吹氣 3.5 秒 30 支全熄、出現「再點一次蠟燭」。
- **之後**：main 接著有 wave3 合併（背景轉檔＋頁面 CMS）等提交，都包含 `ba32b9ba`、沒動到 30 週年的檔案。
- **未做**：iOS Safari／Android 實機與真人對麥克風吹氣、聲音實際聽感。

## 2026-10-05 資安掃描複核補三處殘留（main CI 部署）

使用者交來 Codex Security 掃描報告（15 項）。報告掃的是落後 main 655 個 commit 的 `feature/website-admin`（`d11d7e79`），逐條對 main 複核後 13 項已修，補其餘 3 處；細節見 README 2026-10-04「資安掃描複核」。`fix/security-scan-20261004` 的 `f29dddb` 兩度合併 main（只有 README 頂部衝突），由使用者推成 `135b03f`。

- **內容**：資料庫錯誤堆疊遮掉 PostgreSQL DETAIL 與參數編碼錯誤裡的值（`backend/app/logging_config.py`，掛在 root 與 uvicorn handler）；已匿名化案件新增聯絡紀錄回 409 `VISIT_REQUEST_ANONYMIZED`；`design/entrance-curtain-a-velvet-20260922/render-posters.cjs` 本機伺服器改用 `path.relative` 判斷路徑。沒有 migration、API 契約不變。
- **CI**：`135b03f` 的 run 37246594548 排隊時被下一個 push（`ba32b9b`，30 週年分頁）取代而 cancelled（main 的 concurrency 只保留最新一個 pending）；`ba32b9b` 包含本次提交，它的 run 37246768321 E2E／Playwright、Backend／PostgreSQL／contracts、Frontend web／admin、Deploy Railway production 全部 success（2026-10-05 00:27–00:44 UTC，部署 00:40–00:44）。
- **正式 `release.json`**：base commit `ba32b9b`，created `2026-10-05T00:40:57Z`。
- **線上唯讀檢查**（00:5x UTC，未登入）：`/api/website/v1/health` 200；未登入 POST 聯絡紀錄 401。
- **未做**：正式站沒有登入驗證 409（要有已匿名化的案件）；沒有在正式站觸發資料庫錯誤看日誌（遮罩以本機 uvicorn `LOGGING_CONFIG` 實測）。


## 2026-10-05 後台拿掉首屏小標與校園探索熱點、官網公開輸出去舊欄位（main CI 部署）

使用者確認範圍（後台＋後端規則＋官網死碼）後要求 commit 併入 main。`feature/admin-legacy-fields-20261004` 的 4 個提交 rebase 到 `1069193`（只有 README 頂部衝突），由使用者執行 `git push origin HEAD:main` 快轉成 `5f6a0e8`。內容與本機驗證見 README 同日段落，規則見 DESIGN.md「後台欄位要對得上官網」。

- **內容**：後台拿掉首頁大圖標語的小標欄位、校園探索的整套熱點編輯與「熱點待複核」；後端小標與熱點改選填、拿掉換照片的熱點複核發布擋；官網刪除 `CampusTour`／`CampusFaq`／`CampusTestimonials` 與死 CSS，公開輸出（`public-copy.ts`）不帶已退場欄位。**沒有 migration**、不改寫已存資料，照 `deploy/CICD.md` 不需事先備份。
- **CI**：main run 37246311312（`5f6a0e8`）Backend／PostgreSQL／contracts、Frontend web／admin、Deploy Railway production success（2026-10-05 00:08–00:27 UTC）。E2E／Playwright 在 `uv sync` 從 PyPI 下載 `websockets==17.1` 連續 3 次失敗（測試未開始，與程式無關）；重跑（attempt 2）在 main 的 concurrency 群組排隊時被較新的 pending run 取代而取消。之後包含本批提交的 main run 37246768321（`ba32b9b`）E2E／Playwright success（00:27–00:32 UTC）。
- **正式 `release.json`**：base commit `5f6a0e8`，created `2026-10-05T00:23:24Z`；`/api/website/v1/health` 200。
- **線上唯讀檢查**（未登入）：後台 `assets/CampusTourView-*.js`、`HomeHeroView-*.js`、`MediaLibraryView-*.js`（含素材替換對話框）都沒有「熱點」「待複核」「標語上方的小標」，CampusTourView 有新的「原比例」說明。官網 `/`、`/environment`、`/visit`、`/about`、`/curriculum`、`/admission` 200，HTML 沒有 `faq`、`fbNote`、`heroPhotoPos`、原型的「僅示範流程」「我了解這是操作示範」；`/environment` 校園場景照常渲染。剩下的 `consentText` 字樣來自 fixture 的 `booking.fields`（舊原型表單欄位清單，官網沒有讀，不在本次範圍），`/admission` 的 `spots` 是 SVG 濾鏡名稱。
- **之後**：wave3（`merge/wave3-20261004`，page-cms＋media-jobs）在 `11ccc8e` 合進 main 時已含本批，查過 `content-overlay.ts`／`public-copy.ts`／`site-content.ts`／後台兩頁沒有把拿掉的欄位加回去。
- **未做**：正式站登入後台實際操作校園探索與首屏標語；Safari／iOS 實機。

## 各校 Facebook 粉專貼文同步

後台「各校 → Facebook 貼文」把各校粉專最近 25 則貼文列出來，按一下就轉成該校的消息草稿（規格 `docs/specs/2026-10-28-facebook-news-sync-design.md`）；影片貼文連影片一起進素材庫、放進消息內文（§8，2026-11-10，不用新變數也不用重新授權）。api 程序內每小時同步一次（`app/workers/facebook_loop.py`），也可以在後台按「立即同步」或跑 `python -m app.cli facebook-sync [校區 ...]`。沒設定時功能關閉、後台頁面顯示「還沒接上」，其他功能不受影響。

**Meta 那邊要先做（使用者本人登入）。** token 有兩種來源，程式都吃：

**A. 單一粉專的長效 Page token（2026-11-10 義華用這個）**：粉專不在任何 Business Manager 裡、建不了系統用戶時用。

1. developers.facebook.com 用粉專管理員的個人帳號（不是切到粉專身分）建 App（現有：「常春藤義華校」，App ID 1537872071714702，開發模式即可、不用送審），使用案例「管理粉絲專頁所有內容」→ 權限加 `pages_show_list`、`pages_read_engagement`、`pages_read_user_content`。開發者帳號若顯示「需要確認帳號」，先在 Facebook 切回個人檔案再按確認（用粉專身分會出現「技術問題」）。
2. Graph API Explorer 選這個 App、勾上面三個權限 →「Generate Access Token」→ 授權時勾要接的粉專。
3. 存取權杖偵錯工具貼上這個（短效、約 1 小時）權杖 →「偵錯」→ 最下方「延長存取權杖」→ 拿到約 60 天的用戶權杖。
4. 用長效用戶權杖查 `GET /{粉專ID}?fields=access_token`，回來的 Page token「到期：永不」，這個才放進 Railway。粉專 ID：Business Suite 網址的 `asset_id`，義華是 `146366255237690`。
5. **資料存取期限**：Page token 不會到期，但偵錯工具會標「資料存取到期」（產生它的帳號 90 天沒用這個 App 就要重新授權）。義華這組是 **2027-02-24**（2026-11-26 加名單權限重新授權後）；到期前重做 2–4 步換新 token，權限要包含 `leads_retrieval`、`pages_manage_ads`（「Meta 名單型廣告 → 廣告名單」在用）。到期後同步會失敗、後台寫錯誤代碼。

**B. Business Manager 系統用戶 token（五校都接時建議）**：

1. Meta Business Manager → 商家設定 → 帳號 → 粉絲專頁：五校粉專都在這個商家底下（不在的要「新增」→「要求存取權限」，由粉專管理員同意）。
2. developers.facebook.com 建 App（類型「商家」），連到同一個 Business Manager。
3. 商家設定 → 使用者 → 系統用戶：新增一個「一般」系統用戶 → 「指派資產」把五個粉專給它（權限只要「內容」的檢視即可）→「產生新的權杖」：選上面那個 App、到期「永不」、勾 `pages_show_list`、`pages_read_engagement`、`pages_read_user_content`。系統用戶沒有 A 的 90 天資料存取期限。
4. 查五校粉專 ID：粉專 →「關於」→「粉絲專頁資訊」最下方，或商家設定的粉專清單。

**api 服務的環境變數：**

| 變數 | 預設 | 作用 |
| --- | --- | --- |
| `WEBSITE_FACEBOOK_ACCESS_TOKEN` | 空 | A 的 Page token 或 B 的系統用戶權杖。放 Railway Variables，不要貼進對話或 repo；程式只用 `Authorization` header 送給 Graph，不放網址、不進 log |
| `WEBSITE_FACEBOOK_PAGES` | 空 | `yihua=粉專ID,minghua=粉專ID,…`；和權杖要**同一次**設（只設一個 api 拒絕啟動，Railway 改變數會自動重部署，分兩次設會讓 api 起不來，參考 10-06 Google 變數拼錯停擺） |
| `WEBSITE_FACEBOOK_APP_SECRET` | 空 | App 開了「Require App Secret」時要設（請求會帶 `appsecret_proof`） |
| `WEBSITE_FACEBOOK_GRAPH_VERSION` | `v27.0` | Graph API 版本（11-10 實測 v27.0）；Meta 停用舊版時改這裡 |
| `WEBSITE_FACEBOOK_SYNC_SECONDS` | `3600` | 背景同步間隔（600–86400 秒） |
| `WEBSITE_INSTAGRAM_ENABLED` | `false` | 2026-11-12。`true` 時每校 Facebook 同步完再同步粉專連結的 Instagram 貼文，進同一個收件匣（開通步驟見下方「Instagram 貼文」）。要先有上面的 `WEBSITE_FACEBOOK_ACCESS_TOKEN` 與 `WEBSITE_FACEBOOK_PAGES`，否則 api 拒絕啟動 |

**驗收**：設好重新部署後，到後台「Facebook 貼文」選一校按「立即同步」，看到貼文與照片；挑一則「轉成消息草稿」，到「各校消息與活動」確認最上面多一則、照片在素材庫；挑一則標「影片」的，確認內文第一塊是影片、素材庫多一支「Facebook 粉專貼文」的影片，轉檔完成（約幾分鐘）後才能發布。同步失敗時頁面會寫「最近一次同步失敗」與 HTTP 狀態／Meta 錯誤代碼（code 190＝權杖失效、10／200＝權限不足）。看狀態的 SQL：`select campus_key, last_success_at, last_error, last_count from facebook_page_sync;`。

### Instagram 貼文（2026-11-12 程式，`feature/integrations-20261112`；預設關，沒設 `WEBSITE_INSTAGRAM_ENABLED` 就和現在完全一樣）

規格 `docs/specs/2026-11-12-external-integrations-design.md` 第 2 節。開了之後，同一個收件匣多出粉專連結的 Instagram 專業帳號貼文：用同一把 Page token、不另設 IG 帳號 ID（從 `GET /{粉專ID}?fields=instagram_business_account` 找）、轉成消息草稿的流程完全共用。照片貼文取照片、影片（含 Reels）取影片檔與封面、相簿取第一張圖片（相簿裡的影片不取）。

- **migration `f3b8d2a6c19e`**（parent `e7a1c93b5d20`）只加欄位：`facebook_page_posts.source`（預設 `facebook`，CHECK 只收 `facebook`／`instagram`）、`facebook_page_sync` 的四個 `ig_` 欄位。不改、不刪既有資料，照備份閘門不需先備份；舊版程式不讀不寫這些欄位，可直接回退。
- **Instagram 失敗不影響 Facebook**：Facebook 那一段先寫完、提交，Instagram 才開始；Instagram 的結果與錯誤另記在 `ig_` 欄位，後台頁面多一行「Instagram：上次同步…」，失敗時有自己的警告。錯誤只記步驟、HTTP 狀態與 Meta 錯誤代碼，不含回應內容與 token。
- **學校常同一篇 Facebook、Instagram 都發**：收件匣會出現兩則，由人略過其中一則，**不做自動去重**。每則有來源標示，可依來源篩選；Instagram 貼文轉成消息時，素材庫的來源說明寫「Instagram 貼文」、內文最後的連結寫「在 Instagram 看原文」。

**開通步驟（每一步都要本人登入，程式不會自己做；義華 IG 是 `ivy.kids.school.ig`）**

1. **Instagram 轉成專業帳號**：Instagram App → 設定 → 帳號類型和工具 → 切換為專業帳號（商家或創作者皆可）。
2. **連結到粉專**：用粉專管理員身分，Facebook 粉專（Business Suite）→ 設定 → 連結的帳號／Instagram → 連結帳號，登入該 Instagram 帳號。沒連結時同步會記「粉專沒有連結 Instagram 專業帳號」。
3. **重新授權加 `instagram_basic`**：Graph API Explorer 選同一個 App（「常春藤義華校」），權限在原本的 `pages_show_list`、`pages_read_engagement`、`pages_read_user_content` 之外再勾 `instagram_basic` →「Generate Access Token」，授權對話框裡**同時勾粉專與那個 Instagram 帳號**。沒有這個權限時 Graph 回 code 10 或 200，後台會寫「權杖沒有 Instagram 權限」。
4. **延長並換 Page token**：照上方 A 的第 3、4 步（偵錯工具延長成約 60 天用戶權杖 → `GET /{粉專ID}?fields=access_token`），把新的 Page token 換進 Railway 的 `WEBSITE_FACEBOOK_ACCESS_TOKEN`（`WEBSITE_FACEBOOK_PAGES` 不用動）。資料存取到期日會跟著重算，順手更新上面 A 第 5 步記的日期。
5. **Railway api 設 `WEBSITE_INSTAGRAM_ENABLED=true`**（可以和上一步的新 token 同一次設，只會重新部署一次）。Facebook 兩個變數沒設就開這個，api 會拒絕啟動。
6. **驗收**：後台「Facebook 貼文」選義華按「立即同步」→ 頁面出現「貼文來源」篩選與「Instagram：上次同步…」一行，貼文標出 Facebook／Instagram；挑一則 Instagram 貼文「轉成消息草稿」，到「各校消息與活動」確認最上面多一則、內文最後是「在 Instagram 看原文」、素材庫來源說明是「Instagram 貼文」；挑一則 Reels，確認影片進素材庫。看狀態的 SQL：`select campus_key, ig_last_attempt_at, ig_last_success_at, ig_last_error, ig_last_count from facebook_page_sync;`。

**關閉**：把 `WEBSITE_INSTAGRAM_ENABLED` 刪掉或設 `false`（用 CLI 刪變數要另外重新部署）。已收進收件匣的 Instagram 貼文與已轉成的消息不受影響，頁面仍會標出它們的來源。

**要注意**：Instagram 的影片若含版權音樂，Meta 會省略該則的 `media_url`，這種貼文只會有封面；Reels 配樂的授權問題和 Facebook Reels 一樣（見 `docs/specs/2026-10-28-facebook-news-sync-design.md` §8），搬到官網前請園方確認。**程式端沒用真實 Instagram 帳號驗過**（測試用 `httpx.MockTransport` 照 Graph 文件的回應形狀假造）；開通後第一次同步請照步驟 6 實測，並看 api log 沒有 token。

### Meta 名單型廣告 → 廣告名單（2026-11-26 程式，PR #144 已部署；預設關，沒設 `WEBSITE_META_LEADS_ENABLED` 就和現在完全一樣）

規格 `docs/specs/2026-11-26-meta-lead-inbox-design.md`。開了之後，各校粉專即時表單的名單每分鐘拉進後台「參觀預約 → 廣告名單」，新名單推一則（只有校名與筆數）到該校 LINE 群組；櫃檯確認後「轉成參觀案件」走原本的補登。規格 6.2 不得自動建案，名單不占場次名額。用同一把 Page token，不另設表單 ID（從 `GET /{粉專ID}/leadgen_forms` 讀全部表單）。

- **其他四校要接時（2026-11-26 程式，規格 `docs/specs/2026-11-26-line-group-reports-design.md` §5；五校粉專由不同的 FB 帳號管理）**：
  1. 各校粉專的管理員先被加進 App「常春藤義華校」（1537872071714702）的角色，再照上方「A. 單一粉專的長效 Page token」第 2–4 步產生**自己那個粉專**的 Page token，權限要含 `pages_show_list`、`pages_read_engagement`、`leads_retrieval`、`pages_manage_ads`。token 一定要出自這個 App（`WEBSITE_FACEBOOK_APP_SECRET` 只有一份）。
  2. Railway api **同一次**套用：`WEBSITE_FACEBOOK_MINGHUA_ACCESS_TOKEN`、`WEBSITE_FACEBOOK_CHONGDE_ACCESS_TOKEN`、`WEBSITE_FACEBOOK_INTERNATIONAL_ACCESS_TOKEN`、`WEBSITE_FACEBOOK_RENWU_ACCESS_TOKEN`（有哪校放哪校；`WEBSITE_FACEBOOK_YIHUA_ACCESS_TOKEN` 不用設，義華沿用共用的 `WEBSITE_FACEBOOK_ACCESS_TOKEN`）＋ `WEBSITE_META_LEADS_PAGES=yihua=…,minghua=…,…`（**義華也要列**；有設這個變數就只拉裡面的校區）。`WEBSITE_FACEBOOK_PAGES` 不要動：它管的是「粉專貼文→消息草稿」，加了校區那校的貼文也會開始同步。
  3. 該校要有綁好的 LINE 群組才收得到「新的 Meta 廣告名單」通知。
  4. 驗收：後台「廣告名單」選那一校，看到「上次同步 …，讀到 N 筆名單」而不是錯誤代碼（190＝權杖失效、10／200＝權限不足）。各校 token 的資料存取到期日各自計算，記在這裡。
  5. **還沒驗證**：App 是開發模式，可能讀不到沒有 App 角色的一般家長送出的名單。先用義華一筆真的名單確認，再擴到四校。
- **migration `e84b4724bb8d`**（parent `c4e7b2a91f63`）只新增 `meta_leads`、`meta_lead_sync` 兩張表，不改、不刪既有資料；舊版程式不讀不寫這兩張表，可直接回退。
- **個資**：轉成案件時名單上的姓名、電話、作答立刻清掉；沒轉的名單收到 `WEBSITE_META_LEADS_RETENTION_DAYS`（預設 90）天後由每分鐘的定期工作刪除（不看開關，功能關掉後照刪）。LINE 通知不含家長個資。

**開通步驟（每一步都要本人登入，程式不會自己做）**

1. **重新授權加名單權限**：Graph API Explorer 選同一個 App（「常春藤義華校」），權限在原本的 `pages_show_list`、`pages_read_engagement`、`pages_read_user_content`（有開 Instagram 就再加 `instagram_basic`）之外再勾 `leads_retrieval`、`pages_manage_ads` →「Generate Access Token」→ 授權時勾義華粉專。
2. **潛在顧客存取權**：粉專（Business Suite）→ 設定 →「潛在顧客存取權」（Leads Access Manager）若有限制，把產生 token 的帳號（或系統用戶）與這個 App 加進去。
3. **延長並換 Page token**：照上方 A 的第 3、4 步換出新的 Page token，換進 Railway 的 `WEBSITE_FACEBOOK_ACCESS_TOKEN`。
4. **Railway api 設 `WEBSITE_META_LEADS_ENABLED=true`**（可和上一步同一次設）。Facebook 兩個變數沒設就開這個，api 會拒絕啟動。選填 `WEBSITE_META_LEADS_SYNC_SECONDS`（預設 60，60–3600）、`WEBSITE_META_LEADS_RETENTION_DAYS`（預設 90，30–365）。
5. **驗收**：後台「廣告名單」選義華按「立即同步」，頁面沒有錯誤；用 Meta 的「潛在顧客廣告測試工具」送一筆測試名單，一分鐘內出現在新名單、義華 LINE 群組收到通知；按「轉成參觀案件」選場次送出，案件建立、名單移到「已轉案件」。失敗時頁面寫步驟與 Meta 錯誤代碼（190＝權杖失效、10／200＝權限不足）。看狀態的 SQL：`select campus_key, last_success_at, last_error, last_count, cursor_at from meta_lead_sync;`。

**關閉**：把 `WEBSITE_META_LEADS_ENABLED` 刪掉或設 `false`。已收進來的名單與已轉成的案件不受影響，沒轉的名單照保存天數到期刪除。

**要注意**：**程式端沒用真實 Meta 帳號驗過**（測試用 `httpx.MockTransport` 照 Graph 文件的回應形狀假造），開發模式的 App 能不能讀名單、要不要另外申請存取等級，第一次開通請照步驟 5 實測，並看 api log 沒有 token。

## 公開地理資料同步（招生區域分析）

招生區域分析（後台「招生入學 → 統計分析 → 區域分析」）需要多種公開資料（以下四種是起頭的，「里的變化」另有出生、遷入遷出、所得、新成屋，各段在下方）：高雄市門牌坐標（比對家長地址的里與距離）、全國教保資訊網的高雄市幼兒園（附近幼兒園清單）、內政部各里人口（招生機會，2026-10-13，見下方「各里人口」）與托嬰中心名單（2026-10-14，見下方「托嬰名單與園所異動」）。這一段說明怎麼開自動同步、以及自動抓不到時的手動退路。**這是操作說明，不是部署紀錄**；部署後會另在上方補一段帶日期的紀錄（日期、commit、實際開關狀態）。規格 `docs/specs/2026-10-08-admissions-area-design.md` §7、§13，程式在 `backend/app/admissions/geo/sync.py`、`backend/app/workers/geo_loop.py`。

**同步後的異動通知（2026-11-16）**：`run_geo_sync` 在鎖內、重比之後會檢查五校 3 公里內的園所新設、停辦、類型變動與新公布的裁罰，寫進後台「站內通知」（只有總管理者看得到，`area_provider_change`／`area_penalty`）。**上線第一輪只記帳不發通知**（每校每種各寫一列基準，之後才發）；失敗只記 log，同步結果多 `notices`（updated／failed）與 `notices_sent`，CLI `geo-sync` 總結行多「異動通知」。migration `a9c4e7b2d815` 只新增 `geo_change_notices`、`geo_change_notice_baselines` 兩張表，不需要部署前備份；沒有新環境變數。

**六個環境變數**（api 服務，全部選填；沒設就用預設）：

| 變數 | 預設 | 作用 |
| --- | --- | --- |
| `WEBSITE_GEO_AUTO_SYNC` | `false`（所有環境） | 自動同步總開關。`true` **且** `WEBSITE_ADMISSIONS_ENABLED` 也是 `true` 時，api 啟動約 30 秒後開始背景同步迴圈；關著時迴圈不啟動，後台區域分析（從未匯入過資料時）顯示「門牌資料尚未匯入，家長地址暫時對不到里、算不出距離；匯入後自動補上。」，本校沒有座標，地圖先框住校址所在的行政區。手動指令 `geo-sync` 不看這個開關 |
| `WEBSITE_GEO_DOORPLATE_URL` | 空 | 空＝自動在高雄市政府資料開放平台找最新年度、最新月份的門牌檔。指定時必須是 `https://` 的檔案直連網址（平台改版、自動找不到時的退路），月份標籤改用同步當天的民國年月 |
| `WEBSITE_GEO_KINDERGARTENS_URL` | `https://kiang.github.io/ap.ece.moe.edu.tw/preschools.json` | 幼兒園資料（kiang 每日整理全國教保資訊網）。必須是 `https://` |
| `WEBSITE_GEO_KINDERGARTENS_REGISTRY_URL` | `https://kiang.github.io/ap.ece.moe.edu.tw/data/%E9%AB%98%E9%9B%84%E5%B8%82.csv` | 教育部高雄市幼兒園名單（kiang 每日從全國教保資訊網爬下，約 200KB）。營業中以它為準；抓不到時幼兒園整輪不換版。必須是 `https://` |
| `WEBSITE_GEO_BABYCARE_URL` | `https://kiang.github.io/ncwisweb.sfaa.gov.tw/babycare.json` | 托嬰名單（kiang 每日整理衛福部社家署公開資料，約 1.4MB）。必須是 `https://` |
| `WEBSITE_GEO_SYNC_CHECK_SECONDS` | `86400` | 背景迴圈多久醒來檢查一次，允許 300 到 604800 秒。醒來後門牌、各里人口距上次確認超過 30 天、幼兒園與托嬰超過 7 天才真的去看來源（門牌先找最新月份，和使用中的一樣就不下載） |

設定都在 api 啟動時讀取，只改變數不重新部署不會生效。

**開啟前**：

- 確認 Railway PG 剩餘空間 **≥ 500MB**。門牌一版（775,772 列）含索引約 185MB（表 94MB＋索引 91MB）；每月換版時新舊兩版並存約 370MB，換完才刪舊版。`DELETE` 不會把空間還給檔案系統（只是讓 autovacuum 之後的新批次重用），所以第一次換版之後 `geo_doorplates` 在磁碟上會一直維持約兩版，穩態約 **370–400MB**（另加膨脹），不會回到 185MB。幼兒園只有幾百筆，可忽略。在 Railway Postgres 服務看 volume 用量與上限。
- 背景自動同步只在 `WEBSITE_ADMISSIONS_ENABLED=true` 時才會啟動；手動指令 `geo-sync` 不檢查這個開關，也不看 `WEBSITE_GEO_AUTO_SYNC`。
- 同步期間有一條專用連線握著 advisory lock，所以 `WEBSITE_GEO_AUTO_SYNC=true` 時連線池要能多借一條：`WEBSITE_DB_POOL_SIZE` ≥ 2，或 `WEBSITE_DB_MAX_OVERFLOW` ≥ 1（預設 10＋10 沒問題）；兩者都不符時 api 啟動直接報錯。同步的下載只跟 https 轉址。
- 匯入只用 `INSERT`／`DELETE`（`COPY` 寫入、清批次用 `DELETE`，不用 `TRUNCATE`），已改用只有 DML 權限的執行期角色時不需要額外權限。
- 首次匯入要下載約 100MB 的 CSV 並串流寫入（不落地、不整檔讀進記憶體）。本機從檔案匯入 77.6 萬列約 25 秒；Railway 上含下載的耗時與記憶體沒有量過，第一次開要看 api 的記憶體與 CPU。

**開啟步驟**：

1. Railway api 服務 Variables 設 `WEBSITE_GEO_AUTO_SYNC=true`（`WEBSITE_ADMISSIONS_ENABLED` 需已是 `true`）。
2. 重新部署 api。
3. 看 api log：啟動約 30 秒後開始同步。成功會有「門牌資料已更新：115-10，775772 筆」、「幼兒園資料已更新：N 所…」與「托嬰名單已更新：N 所…」；失敗是「門牌資料同步失敗：…」、「幼兒園資料同步失敗：…」或「托嬰名單同步失敗：…」；另一個副本正在同步時是「公開地理資料同步：另一個同步正在進行，這一輪跳過」。log 只記等級與原因，不含地址。
4. 後台「招生入學 → 統計分析 → 區域分析」狀態列應寫「門牌資料 115 年 10 月版・幼兒園名單 MM/DD 更新・托嬰名單 MM/DD 更新・各里人口 115 年 9 月」，原本「待比對」的訪視在同步結束時重算成到里或未定位。後台畫面不顯示失敗原因，要看原因查資料庫（只讀）：`select dataset, label, synced_at, checked_at, last_attempt_at, last_error from geo_dataset_status;`，`last_error` 只記原因、不含地址。
5. 確認舊批次已清掉：`select dataset_version, count(*) from geo_doorplates group by 1;` 只剩一個批次標記（列數每月略有不同，約 77 萬）。看 PG 空間時要有心理準備：換過一次版之後磁碟用量不會掉回 185MB，穩態約 370–400MB（見上面「開啟前」）。

**手動退路**（平台改版抓不到、想立刻更新、或想離線匯入）：

```bash
python -m app.cli geo-sync [--force] [--doorplates-file <CSV>] [--doorplates-version 115-10] [--kindergartens-file <JSON> --kindergartens-registry-file <CSV>] [--babycare-file <JSON>] [--population-file <JSON> ...]
```

Railway 上在 api 容器內跑（auto 模式會擋 `railway ssh`，自己在終端機執行）：`! railway ssh --service api --environment production -- python -m app.cli geo-sync`。

- 不帶參數＝和背景迴圈同一套（門牌、各里人口超過 30 天、幼兒園與托嬰超過 7 天才下載），結束時檢查「各校已發布校址＋使用中門牌批次」有沒有變、有變才重算訪視。`--force` 略過到期天數（30／7 天）與「月份相同」的判斷，立刻重抓；對幼兒園與托嬰也同時略過殘缺檔檢查（見下方「托嬰名單與園所異動」）。
- 指定任一個檔案＝完全不連外，沒指定檔案的那一種跳過，也不檢查門牌筆數下限。幼兒園檔案要和名單檔（kiang `docs/data/高雄市.csv`）一起給，只給一個會報錯。只帶一種檔案時另一種不會匯入：同時帶 `--kindergartens-file` 與 `--kindergartens-registry-file`（或 `--doorplates-file`），或之後再跑一次不帶檔案的 `geo-sync`；幼兒園資料沒匯入前，後台附近幼兒園清單寫「幼兒園資料尚未匯入」，不是附近沒有園所；托嬰同理，沒匯入前寫「托嬰名單尚未匯入」。檔案路徑是執行指令的那個容器裡的路徑（例如先放到 `/data` volume）。`--doorplates-version` 省略時從檔名找「115-10」「115_10」，找不到用今天的民國年月。
- 自動找不到門牌檔時：設 `WEBSITE_GEO_DOORPLATE_URL` 指到直連網址，或下載 CSV 後用 `--doorplates-file`。
- **正式站連不到高雄市資料平台**（2026-10-12 實測：api 自動下載兩次都 `ConnectTimeout`，同時間從台灣連 0.19 秒；判斷是擋境外 IP）：門牌的背景同步每次都會失敗（幼兒園與托嬰來源在 GitHub Pages，照常更新），畫面繼續用已匯入的版本；上次成功滿 30 天後，每一輪都會記一次「門牌資料同步失敗」WARNING。要換新月份就手動：在本機下載當月 CSV（資料平台搜尋「門牌坐標資料」，或用 `app.admissions.geo.sync.discover_doorplate_source` 找 `File/DirectDownload/<guid>`）→ `! railway volume -p <project> -e <env> files -v api-volume upload <本機 CSV> /doorplates-115-11.csv`（volume 根目錄＝容器 `/data`；檔名帶月份，`--doorplates-version` 就能省略）→ `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli geo-sync --doorplates-file /data/doorplates-115-11.csv` → 刪掉 CSV：`railway volume -p <project> -e <env> files -v api-volume delete /doorplates-115-11.csv`。auto 模式會擋前兩條，用 `!` 由使用者執行；刪檔連 `!` 都會被 Railway CLI 拒絕（偵測到 agent 環境），要在自己的終端機視窗或 Railway 網頁版的 volume 檔案頁刪。
- **結束碼 1**：另一個同步正在進行（會印「另一個公開資料同步正在進行，稍後再試」，什麼都沒做），或門牌、幼兒園、托嬰、各里人口、里的變化各種資料（出生、遷入遷出、所得、新成屋）任一種同步失敗（原因在 `geo_dataset_status.last_error`）。同一時間只允許一個同步，背景迴圈、CLI、多個副本共用同一把資料庫 advisory lock。

**各里人口（招生機會，2026-10-13）**：同一套同步多了第三種資料，給「區域分析」的招生機會用。規格 `docs/specs/2026-10-13-admissions-opportunity-design.md` §4。

- 來源：內政部戶政司 ODRP014「村里戶數、單一年齡人口」API，帶 `COUNTY=高雄市` 只回高雄 893 里（`https://www.ris.gov.tw/rs-opendata/api/v1/datastore/ODRP014/<民國年月>?COUNTY=高雄市&page=1`，一頁約 4.4MB、回應約 7 秒）；只留 0–6 歲人數與全里人口，寫進 `geo_village_population`（893 列，空間可忽略；本機解析峰值約 22MB）。不需要新的環境變數。
- 自動：和門牌、幼兒園同一個背景迴圈與開關（`WEBSITE_GEO_AUTO_SYNC`）。資料表空時立刻抓，之後超過 30 天才再看；從上個月往回最多找 4 個月，月份和使用中的一樣就只讀第一頁、不寫入。log：成功「各里人口已更新：115-09，893 個里，略過 0 列」，失敗「各里人口同步失敗：…」。驗證不過（月份不一致、數字不是整數、少於 850 個里、代碼重複）就不換版，畫面繼續用舊月份。
- 手動退路（正式站連不到內政部時；和門牌一樣可能被擋境外 IP，**還沒在 Railway 實測過**）：在本機下載 `curl -sSG "https://www.ris.gov.tw/rs-opendata/api/v1/datastore/ODRP014/11509" --data-urlencode "COUNTY=高雄市" --data-urlencode "page=1" -o population-11509.json`（`totalPage` 不是 1 時其餘頁照樣各存一檔）→ 上傳到 api volume（同門牌的 `railway volume … files -v api-volume upload`）→ `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli geo-sync --population-file /data/population-11509.json`（多頁就重複 `--population-file`）→ 刪掉上傳的檔案。指定人口檔時同樣完全不連外、門牌與幼兒園跳過；月份取資料本身的 `statistic_yyymm`。
- 看狀態：`select dataset, label, synced_at, last_error from geo_dataset_status where dataset = 'population';`；後台區域分析狀態列最後一段寫「各里人口 115 年 9 月」或「各里人口尚未匯入」。

**各里出生、遷入遷出與一年前的年齡（里的變化，2026-10-14，A 段）**：同一套同步再多兩種資料，給「區域分析」的「里的變化」表與地圖的「孩子增減」。規格 `docs/specs/2026-10-14-admissions-village-trends-design.md` §4。**尚未部署**。

- 來源：內政部戶政司 ODRP061（各里出生；2026-10-14 起取代 ODRP010：逐里數字相同、含 ODRP010 缺的月份、109-09 起連續）、ODRP011（遷入遷出），網址同 ODRP014，只把代碼換掉；帶 `COUNTY=高雄市` 一個月一頁（約 1.15 MB、1.2 MB）。寫進 `geo_village_births`（留最新月份往回 72 個月，約 6.4 萬列，給「近幾年的出生數」）、`geo_village_migration`（25 個月，約 2.2 萬列）。人口同步換月份時順便寫一份到 `geo_village_ages`，並補抓一年前那個月（約 4.4 MB），給「這一年淨增」比同一批孩子。不需要新的環境變數。
- migration `c5e9a1f3b7d2` 只新增三張表、放寬 `ck_geo_dataset_status_dataset`（多收 `births`、`migration`），不動既有資料。回退：舊映像不認得 `c5e9a1f3b7d2`，`check_schema.py` 會擋（見 CICD.md）；要退先用新映像跑 `alembic downgrade b4d7e1a92c58`（三張表刪掉、約束改回），再切舊映像。
- 自動：同一個背景迴圈與開關。表空時立刻回補到視窗起點：出生 72 個月、遷入遷出 25 個月，一個月一個請求，ris.gov.tw 每個請求隔 3 秒（連抓約 70 次曾回 HTML 擋頁，2026-10-14 實測）。一個月份一個交易：中途失敗已寫的保留，下一輪（隔天）從缺的接著補；整輪做完才記確認時間，之後 30 天看一次。出生表的視窗是 72 個月：表裡最舊月份比視窗起點晚 2 個月以上（例如部署前正式站只有 21 個月）就算到期，不管確認時間，隔天接著補，補到頭才回到 30 天一次（預估約 50 個請求、5～8 分鐘、約 55 MB；111-03 兩個資料集都查無，是永久缺月，畫面寫「缺 111 年 3 月」）。Railway 連得到 ris.gov.tw（10-14 第一輪同步實測，見上方 2026-10-14「里的變化」A、C、D、B1 段的部署紀錄）；72 個月回補的請求數、時間與用量正式站還沒實測，失敗才走下面的「一次打包」。來源查無資料的月份不記錄（出生改抓 ODRP061 後只缺 111-03），下次再問。log：成功「各里出生已更新：最新 115-09，這一輪寫入 N 個月份」，失敗「各里出生同步失敗：…」；一年前的年齡失敗寫在 `population` 的 `last_error`（開頭「一年前的人口：」），不影響使用中的人口。
- 手動：`--births-file <JSON>`、`--migration-file <JSON>` 可重複（一個月一檔，月份取資料本身）。`--population-file` 給比使用中舊的月份時改成只寫進年齡歷史（結果 `history`），不再當錯誤；使用中的人口照樣不倒退。
- **一次打包（正式站連不到內政部時）**：在台灣的電腦 `cd backend && uv run python scripts/fetch_geo_bundle.py --out geo-bundle-11509.zip`（不需要資料庫與環境變數；出生抓 72 個月後約 106 個檔，時間與 zip 大小打包時量，2026-10-14 A 段實測 48 個檔、2.4 MB 是出生 25 個月的版本）→ `! railway volume -p <project> -e <env> files -v api-volume upload geo-bundle-11509.zip /geo-bundle-11509.zip` → `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli geo-sync --bundle /data/geo-bundle-11509.zip` → 在自己的終端機刪掉 volume 上的 zip（同門牌）。zip 裡有 `manifest.json`（每個檔的種類、期間、來源、sha256），manifest 不對或 sha256 不符整包不匯入、exit 1。門牌 CSV 不進打包檔。
- 看狀態：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset in ('births', 'migration', 'population');`、`select count(distinct month) from geo_village_births;`（補完後預期 71 個月：109-10 到最新月份，缺 111-03；`select min(month), max(month) from geo_village_births;`）、`select month, count(*) from geo_village_ages group by 1;`（應有使用中月份與一年前兩個月）。

**各里所得（里的變化 C 段，2026-10-14）**：同一套同步再多一種資料，給「里的變化」表的「所得中位數」欄。規格 `docs/specs/2026-10-14-admissions-village-trends-design.md` §4.4。**尚未部署**（要在 A 段之後）。

- 來源：財政部財政資訊中心「綜稅綜合所得總額各縣市鄉鎮村里統計分析表-高雄市」（`https://www.fia.gov.tw/WEB/fia/ias/ias112/112_165-E.csv`，約 90 KB）；新年度從 data.gov.tw 資料集 17971（`https://data.gov.tw/api/v2/rest/dataset/17971`）的檔案清單找，每年約 8 月出新年度。寫進 `geo_village_income`（只存最新一個年度、879 列）。不需要新的環境變數。
- migration `d8b3f6a2c914` 只新增一張表、放寬 `ck_geo_dataset_status_dataset`（多收 `income`），不動既有資料。回退：舊映像不認得 `d8b3f6a2c914`，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade c5e9a1f3b7d2`，再切舊映像。
- 自動：表空時立刻抓，之後 30 天看一次有沒有新年度；data.gov.tw 讀不到時直接試下一個年度（404＝還沒出，只記確認時間）。`www.fia.gov.tw` 常 reset 連線（2026-10-14 實測約一半），下載間隔 2、4、8 秒最多重試三次。log：成功「各里所得已更新：112 年度，879 個里，略過 11 列」，失敗「各里所得同步失敗：…」。
- 手動：`--income-file <CSV>`，年度取檔名（`112_165-E.csv`）或 `--income-year 112`；比使用中舊的年度要加 `--force`。打包檔（`fetch_geo_bundle.py`）也會帶最新年度的所得。
- 看狀態：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset = 'income';`、`select year, count(*) from geo_village_income group by 1;`（112 年度應有 879 列）。

**新成屋交屋（里的變化 B1 段，2026-10-14）**：同一套同步再多一種資料。B1 只同步與比對；**B2（2026-10-14）起「里的變化」表多「近 4 季新屋」欄、地圖多「新屋交屋」著色**（API 欄位與實作差異見規格 §18）。規格 `docs/specs/2026-10-14-admissions-village-trends-design.md` §4.3。B1 已隨 main 部署（正式站 10-14 同步第一輪已寫入 8 季、26,035 列）；**B2 尚未部署**。

- 來源：內政部實價登錄高雄市買賣季檔 `https://plvr.land.moi.gov.tw/DownloadSeason?season=<115S3>&fileName=e_lvr_land_a.csv`（一季約 3.5 MB）。寫進 `geo_new_home_sales`，留最新季往回 8 季（約 2.6 萬列、5 MB）。不需要新的環境變數。
- migration `e4f1a8c6b203` 只新增一張表、放寬 `ck_geo_dataset_status_dataset`（多收 `new_homes`），不動既有資料。回退：舊映像不認得 `e4f1a8c6b203`，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade d8b3f6a2c914`，再切舊映像。
- 自動：表空時立刻抓——從今天所在的季往回試三季找最新季，再回補 8 季（約 30 MB）；之後 30 天看一次有沒有下一季。HTTP 200 的錯誤頁＝那一季還沒出。每季一個交易，中途失敗隔天接著補。同步結束時，比對時門牌月份和使用中不同的列整批重比（門牌換版、或匯入時門牌還沒進來）。log：「新成屋已更新：最新 115S3，這一輪寫入 N 季」、「新成屋同步失敗：…」。
- 手動：`--new-homes-file 115S3_e_lvr_land_a.csv`（可重複，季別取檔名；檔名沒有季別時配 `--new-homes-season 115S3`，只能一個檔）；打包檔也帶 8 季。
- **命中率報告（B2 閘門，2026-10-14 已量、已過）**：在台灣網路下載門牌後跑（雲端與正式站連不到 `data.kcg.gov.tw`）：`WEBSITE_ENVIRONMENT=test WEBSITE_DATABASE_URL=… WEBSITE_TEST_DATABASE_URL=postgresql+asyncpg://localhost/<庫名要含 geo 與 test> WEBSITE_SESSION_SECRET=… uv run python scripts/geo_match_report.py <門牌.csv> <preschools.json> --new-homes 115S3_e_lvr_land_a.csv --season 115S3`（腳本自己匯入門牌，不必先 `geo-sync`；不會自動下載，三個檔案要先備好；庫要先 `alembic upgrade head`、用完 `dropdb`）。到里（exact＋nearby＋street）≥ 90% 才做 B2。**結果：98.9%（3,805 筆裡 exact 3,765），補跨區界道後 99.9%（exact 3,801）**，寫在規格 §2.2；幼兒園地址 97.6%。
- **跨區界道修正的部署注意（B2 分支）**：不需要 migration、不需要備份。已存在表裡的新成屋列與訪視是用舊規則比對的，要等下一次門牌換版（每月手動匯入 115-11 之後的 `geo-sync` 結尾會重比）才會補上；七賢一路 61–95 號那 63 筆目前存的是「苓雅區、只到區」。想立刻補：用打包檔或 `--new-homes-file` 重匯新成屋（檔案模式會整季重比，不連外）。
  - **2026-10-15 已補**：使用者在本機下載 114S4–115S3 四季 `e_lvr_land_a.csv`、上傳到 api volume 根目錄，跑 `geo-sync --new-homes-file /data/114S4_e_lvr_land_a.csv …（四個）`，輸出「新成屋：updated（最新 115S3，這次寫入 4 季，重比 0 筆）」（重比 0 是結尾「門牌月份不同」那一段；四季本身由檔案匯入重新比對），其他資料全部 skipped。之後讀義華 `/area/trends`（3 公里）：`sources.new_homes.unplaced` 63 → 0，有新屋的里仍 17 個、近 4 季 1,524 筆、最新季 469 筆；里的變化不再寫「範圍內的區另有…只到區」。volume 上的四個 CSV 要由使用者在自己的終端機刪（Railway CLI 拒絕 agent 刪檔）。
- 看狀態：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset = 'new_homes';`、`select season, count(*) from geo_new_home_sales group by 1 order by 1;`、`select match_level, count(*) from geo_new_home_sales group by 1;`。

**預售建案（2026-10-20，`feature/admissions-data-20261020`，10-20 已部署 main `a5ac4998`）**：同一套同步再多一種資料，給區域分析的「在建預售」模式、「各里」表的「在建預售（戶）」欄與「預售建案」分頁用。規格 `docs/specs/2026-10-20-admissions-presale-design.md`（§8 實作紀錄）。

- 來源：內政部實價登錄「預售屋建案備查」高雄市單檔 `https://plvr.land.moi.gov.tw/Download?PayType=saleremark&fileName=e_lvr_buildcase.csv`（約 180 KB，每月 1 日重產、自 110-07 起累計）。寫進 `geo_presale_buildcases`（約 660 案）。**不存起造人**（整欄不讀）。不需要新的環境變數。
- migration `a3d7f1c9b5e2`：只新增 `geo_presale_buildcases`、`geo_parcel_points` 兩張表、放寬 `ck_geo_dataset_status_dataset`（多收 `presale_buildcases`），不動既有資料，不需要先備份。回退：先用新映像跑 `alembic downgrade d4a8f2c6e913`（先刪 `presale_buildcases` 狀態列、再還原約束、刪兩張表），再切舊映像。
- 自動：表空時立刻抓，之後 30 天一次；內容 sha256 沒變只記確認時間。換版以新檔為準（不在新檔裡的案刪掉）；高雄筆數少於上次的 80%（上次 ≥ 100 案）不換、原因寫進 `last_error`，確定來源真的縮小才用檔案模式加 `--force`。log：「預售建案已更新：N 案（115-10），壞行 …」、「預售建案同步失敗：…」。
- **地號座標只能手動**（正式站同步不連國土測繪中心）。街名法本機實測只有約 6 成的案到里（真門牌 115-10 加真檔：到里 407／661，只到區 254），地號座標補上才準：
  1. 在台灣的電腦：`cd backend && uv run python scripts/fetch_presale_parcels.py --out presale_parcels.csv`（不需要資料庫與環境變數；第一次約 660 次查詢、每次間隔 ≥ 1 秒、至少 11 分鐘，每 25 個存檔一次，中斷重跑會接著做；查無的寫空座標、下次不重查，要重查加 `--retry-missing`；`--limit 50` 可以先試跑）。國土測繪中心的地號查詢沒有公開文件與授權（使用者 10-20 選擇照用），只在本機、低頻、不帶任何帳號。
  2. 打包：`uv run python scripts/fetch_geo_bundle.py --presale-parcels presale_parcels.csv --out geo-bundle-11510.zip`（會連同出生、遷入遷出、人口、所得、新成屋與預售建案檔一起抓）。只想補預售建案時也可以不打包，直接把兩個檔上傳。
  3. 上傳匯入（同上面「一次打包」；agent 不能刪 volume 檔，刪檔用自己的終端機）：`! railway volume -p <project> -e <env> files -v api-volume upload geo-bundle-11510.zip /geo-bundle-11510.zip` → `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli geo-sync --bundle /data/geo-bundle-11510.zip`；單檔用 `--presale-file /data/presale-buildcases-115-10.csv --presale-parcels-file /data/presale_parcels.csv`（版本月份取檔名「115-10」，沒有就用今天）。輸出會有「預售建案：updated（使用中 115-10，這次寫入 N 案，重比改變 M 案）；地號座標：updated（匯入 K 列）」。
  4. 匯入地號座標後整批重比；之後每月把新建案的地號補查一次（只查輸出檔裡還沒有的）。
- 看狀態：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset = 'presale_buildcases';`、`select match_level, count(*) from geo_presale_buildcases group by 1;`、`select count(*), count(lon) from geo_parcel_points;`。後台「系統狀態」頁的資料集清單多「預售建案」。
- 注意：已登記的建案不再算在建；建照超過 6 年還沒登記的歸「不明」，不進任何統計（規格 P3）。預計交屋是依建照日與規模的粗估（P4），畫面一律標「粗估」。

**幼兒園裁罰與評鑑（2026-10-20，`feature/admissions-data-20261020`，10-20 已部署 main `a5ac4998`）**：同一套同步再多兩種資料，給「區域分析 → 附近幼兒園」清單的「近 3 年裁罰 N 件」、最近一次評鑑小字與展開的明細用。規格 `docs/specs/2026-10-20-peer-penalties-evaluations-design.md`（§8 實作紀錄）。

- 裁罰來源：kiang 的 `ap.ece.moe.edu.tw` 整理（`kiang.github.io/ap.ece.moe.edu.tw/data/punish/高雄市/<園名>.json`，約 240 檔、570 筆），檔名清單走 GitHub API `contents/docs/data/punish/高雄市`。寫進 `geo_kindergarten_penalties`。**來源每筆的「負責人／行為人：姓名」只取標籤轉成對象類別（`operator`／`staff`），姓名不進資料庫、API、日誌與狀態列錯誤訊息。**評鑑來源：教保資訊網公開搜尋 `https://ap.ece.moe.edu.tw/webecems/pubSearch.aspx`（ASP.NET 表單，高雄約 689 所、69 頁、沒有驗證碼），只讀評鑑表的學年度、完成日、結果，同一區塊的負責人、電話一律不讀；寫進 `geo_kindergarten_evaluations`（只存名稱對得到園所的列）。不需要新的環境變數。
- migration `b8e2d6a4f931`（接 `a3d7f1c9b5e2`）：只新增兩張表（各一個 `source_id` 索引）、放寬 `ck_geo_dataset_status_dataset`，並把 `geo_dataset_status.dataset` 欄由 20 字放寬到 32 字（新資料集名稱 22、24 字；PostgreSQL 放寬 varchar 長度不重寫資料表）。不動既有資料，不需要先備份。回退：先用新映像跑 `alembic downgrade a3d7f1c9b5e2`（先刪兩個新狀態列、還原約束與欄寬、刪兩張表），再切舊映像。
- 自動（`WEBSITE_GEO_AUTO_SYNC` 開著、幼兒園名單這一輪沒失敗時，跟在幼兒園同步之後）：從沒匯入過就第一輪抓，之後裁罰每 7 天、評鑑每 30 天整表替換。log：「幼兒園裁罰已更新：N 筆（M 所），略過 …、下載錯誤 K 檔（保留舊列）」「幼兒園評鑑已更新：N 筆（對到園所 M 所），搜尋結果 … 所、69 頁」「…同步失敗：原因」。
  - 裁罰：單檔 256 KB、請求間隔 0.2 秒、整輪 10 分鐘（外層另有 12 分鐘硬性逾時）；404 不算錯誤。換版門檻：檔名清單少於表內園所數的 80%（表內至少 50 所）、或下載錯誤超過一成就不換、原因寫進 `last_error`、保留舊資料；沒抓成功的那幾所保留舊列。**GitHub API 對共用 IP 的未驗證請求限流（60 次／小時），Railway 出口 IP 可能被限**：清單讀不到時自動退回「營業中園所名稱＋表裡已有的名稱」逐一試（約 700 個請求，log 會寫「裁罰檔名清單讀不到（…），改用已知園所名稱逐一試」）；退回時漏掉的新檔下次清單讀得到再補。
  - 評鑑：單頁 2 MB、請求間隔 1 秒、整輪 15 分鐘（外層 17 分鐘）；GET 表單頁 → POST 搜尋 → 逐頁 POST 換頁，每頁回來檢查頁碼，對不上就中止（「換頁後頁碼對不上」）。換版門檻：抓到的園所少於 600 所或頁數少於 60 就不換。**第一次對真站走完 69 頁是上線後第一輪**（開發時只對真站做過一次 GET 加一次 POST 的第 1 頁），換頁行為若和假站不同，會在這一輪以上述訊息失敗、不會寫壞資料。
  - **TLS**：教保資訊網伺服器只送葉憑證、沒送 TWCA 中繼憑證，Python 驗證會失敗。**不關閉驗證**：用 certifi 的根憑證加上隨程式提交的 `backend/app/admissions/geo/certs/twca-secure-ssl-2023g3.pem`（TWCA Secure SSL Certification Authority，檔頭註明來源、指紋、**有效期間至 2030-10-16**）。TWCA 改簽發鏈時驗證會失敗，`last_error` 是「憑證驗證失敗（TLS）」：換新的中繼憑證檔重新部署，或改用下面的本機打包。
- 看狀態（Railway Postgres 的 Database 分頁）：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset in ('kindergarten_penalties','kindergarten_evaluations');`、`select kind, subject, count(*) from geo_kindergarten_penalties group by 1,2 order by 1,2;`、`select count(*), count(source_id), count(distinct school_name) from geo_kindergarten_penalties;`、`select count(*), count(distinct source_id), max(school_year) from geo_kindergarten_evaluations;`。預期：裁罰約 530 列（本機真檔實測 534 列，對到園所 441 列、194 所）、label 是上線當天；評鑑約 1,200–1,800 列（第 1 頁每所 2–3 筆推估，沒有實測）。後台「系統狀態」頁的資料集清單多「幼兒園裁罰」「幼兒園評鑑」。CLI `geo-sync` 會多印一行「幼兒園裁罰：updated（2026-10-20，這次寫入 N 筆）；幼兒園評鑑：…」，失敗時 stderr 印「幼兒園裁罰同步失敗：…」並以結束碼 1 結束。
- **手動退路（正式站連不到來源、或評鑑 TLS 失敗時）**：在台灣的電腦 `cd backend && uv run python scripts/fetch_geo_bundle.py --kindergarten-only --out geo-bundle-kindergartens.zip`（不需要資料庫與環境變數；抓 238 個裁罰檔約 1 分鐘、評鑑 69 頁約 2–3 分鐘，轉成我們自己的 CSV：裁罰沒有人名欄、評鑑只有名稱／學年度／完成日／結果，下載有失敗或評鑑少於 600 所／60 頁就不打包），上傳到 api volume 後 `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli geo-sync --bundle /data/geo-bundle-kindergartens.zip`（單檔用 `--kindergarten-penalties-file`、`--kindergarten-evaluations-file`）；匯入整表替換、不檢查筆數下限；用完在自己的終端機刪 volume 上的檔。不加 `--kindergarten-only` 則連同人口、出生、所得、新成屋、預售建案一起打包。
- 人工放行殘缺門檻（`--force` 不會略過）：裁罰在資料庫 `delete from geo_kindergarten_penalties; delete from geo_dataset_status where dataset = 'kindergarten_penalties';` 下一輪當作從沒匯入、整批重抓；評鑑同理（表與 `kindergarten_evaluations`）。
- 注意：表裡的同一件（同園所、裁處日、文號）在畫面算一件，件數是「近 3 年」（含三年前的同月同日）；3 年前的另外標「3 年前有裁罰」。裁罰對象為教保人員個人（行為人）時畫面寫「教保人員個人受罰」，不代表園方受罰。

**每年九月底人口與國小一年級人數（2026-10-20，`feature/admissions-potential-20261020`，10-20 已部署 main `4c90ef58`）**：同一套同步再多兩種資料，給招生統計新分頁「招生潛力與市佔率」算市佔率的分母與國小對帳。規格 `docs/specs/2026-10-20-admissions-potential-share-design.md`（§10 是第一波實作紀錄），來源與檔案細節在 `backend/app/admissions/geo_data/README.md` 最後一節。

- migration `76c4bf84b907`（接 `a6c2e9f4b8d1`）：新增 `campus_term_enrollment`（歷年註冊，見下方「歷年註冊匯入」）、`geo_village_ages_september`、`geo_elementary_grade1` 三張表，放寬 `ck_geo_dataset_status_dataset`（多收 `elementary`）。只新增表與放寬約束，不動既有資料，**不需要先備份**；上一版程式不讀新表也不寫 `elementary` 狀態列，先跑 migration 再換程式也相容。回退：先用新映像跑 `alembic downgrade a6c2e9f4b8d1`（先刪 `elementary` 狀態列、再還原約束、刪三張表；已匯入的歷年註冊與這兩種公開資料一併消失），再切舊映像。
- 來源：九月底人口是內政部戶政司 ODRP014（和各里人口同一支 API，**107 年起**每年九月底一批，不刪舊年）；國小一年級人數是教育部統計處「國民小學校別學生數」`https://stats.moe.gov.tw/files/detail/<學年>/<學年>_basec.csv`（一學年一檔，107～114 學年；115 學年 2026-10-20 實測還沒公布）。唯一的新環境變數是選填的 `WEBSITE_GEO_ELEMENTARY_URL_TEMPLATE`（預設就是上面的網址，必須是含 `{year}` 的 `https://`）。
- 自動（`WEBSITE_GEO_AUTO_SYNC` 開著）：人口同步寫到九月時直接寫進九月表，另外每次寫完年齡歷史會把年齡歷史裡有、九月表沒有的九月補進去（九月表的寫入用 SAVEPOINT 包住，失敗只記 WARNING「九月底人口 … 寫入失敗，不影響人口與年齡歷史」「九月底人口從年齡歷史補漏失敗，下一輪再補」，不會拖累人口更新）；國小每 30 天看一次，從表內最新學年＋1 抓到「目前學年 − 1」（空表從 107 抓起），404 視為還沒公布。**Railway 連不連得到 `stats.moe.gov.tw` 沒實測過**，而且九月底人口要一次補 107～115 共九個月，所以第一次匯入建議走下面的打包。
- **第一次匯入（打包，建議）**：在台灣的電腦 `cd backend && uv run python scripts/fetch_geo_bundle.py --out geo-bundle-11510.zip`（不需要資料庫與環境變數；會連同其他資料一起抓。九月底人口抓 107 年起到人口最新月份以前最後一個九月，已抓過的月份不重抓，檔名 `september-<民國年月>-<頁>.json`、種類 `september`；國小抓 107 學年起到前一學年共 8 個檔，404 跳過、先驗證再打包，檔名 `<學年>_basec.csv`、種類 `elementary`）→ 上傳與匯入同上面「一次打包」：`! railway volume -p <project> -e <env> files -v api-volume upload geo-bundle-11510.zip /geo-bundle-11510.zip` → `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli geo-sync --bundle /data/geo-bundle-11510.zip` → 在自己的終端機刪掉 volume 上的 zip。輸出會多「九月底人口：updated（這次寫入 N 年）；國小一年級人數：…（最新 114 學年，這次寫入 N 學年）」，預期 N 分別是 9（107～115）與 8（107～114）。
- **單檔手動**：`--september-file <JSON>`（可重複，一頁一檔；**只收統計月份是九月的檔**，收到其他月份整批不匯入、印原因、exit 1；只寫九月底人口表，不動使用中的人口月份與年齡歷史）、`--elementary-file <NNN_basec.csv>`（可重複，學年取檔名，檔名不是 `<三位數學年>_basec.csv` 整批不匯入；每學年整批取代）。指定任一個檔就完全不連外。下載：`curl -sSG "https://www.ris.gov.tw/rs-opendata/api/v1/datastore/ODRP014/10709" --data-urlencode "COUNTY=高雄市" --data-urlencode "page=1" -o september-10709-1.json`（`totalPage` 不是 1 時其餘頁各存一檔；10709、10809、10901 這幾個月的回應每列第一個鍵帶 BOM，程式會剝掉）、`curl -sSLo 114_basec.csv https://stats.moe.gov.tw/files/detail/114/114_basec.csv`。上傳到 api volume、`geo-sync` 帶檔案路徑（`/data/…`）、刪檔的做法同上面「手動退路」。
- 看狀態：`select year, count(*), sum(age_2 + age_3 + age_4 + age_5) from geo_village_ages_september group by 1 order by 1;`（預期 107～115 九年；本機實測 107、108 年各 891 列、115 年 893 列，107、108 年的舊里代碼寫入時已換成現行代碼）、`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset = 'elementary';`、`select school_year, count(*), sum(grade1) from geo_elementary_grade1 group by 1 order by 1;`（預期 107～114 學年，每學年高雄市約 246～249 所）。後台「系統狀態」頁的資料集清單多「國小一年級人數」，過期門檻是 400 天（一學年才更新一次），不是其他資料的 30 天。
- 匯入後打開後台「招生統計 → 招生潛力與市佔率」：還沒匯入歷年註冊的校區只寫一句「尚未匯入歷年註冊。」，匯入後義華最新學年（115）應是 189 ÷ 9,788 位、1.93%。

**國小學區（里的變化 D 段，2026-10-14）**：對照檔隨程式提交（`backend/app/admissions/geo_data/school-districts-115.csv` 等），沒有同步、沒有 migration、不需要環境變數；部署就生效。每學年（約 1 月）教育局公告新一覽表後要改程式重新部署，步驟在 `backend/app/admissions/geo_data/README.md`「換學年」。**尚未部署**（要在 A、C 段之後）。

**托嬰名單與園所異動（2026-10-14）**：同一套同步再多一種資料，給「區域分析」的托嬰清單與「附近園所的變化」用。規格 `docs/specs/2026-10-14-provider-changes-design.md` §4。

- 來源：`https://kiang.github.io/ncwisweb.sfaa.gov.tw/babycare.json`（kiang 每天用 GitHub Actions 整理，與幼兒園同一個 `kiang.github.io`，Railway 連得到；本機下載曾花 70 秒，正式站逾時預算 120 秒、整種資料上限 5 分鐘、檔案上限 8MB）。只留高雄市營業中的機構，寫進 `geo_babycare`。
- 自動：和門牌、幼兒園同一個背景迴圈與開關（`WEBSITE_GEO_AUTO_SYNC`）。**幼兒園與托嬰每 7 天看一次來源**（門牌、各里人口與里的變化各種資料仍是 30 天）；`geo_dataset_status.baseline_on` 還是空的（還沒用異動比對的程式同步過）也算到期，所以部署後第一輪背景同步就會補上幼兒園設立日、建立托嬰名單與基準日。
- 異動：同步不再刪光重寫，改成依 `source_id` 比對；名單裡不見的標停辦（`is_active` 假、列留著），新設、停辦、類型變動寫進 `geo_provider_events`。第一次同步只建立基準、不寫事件。停辦後 30 天內又出現的視為來源漏收，撤掉停辦事件。新名單營業中的數量少於上次的 80%（上次 ≥ 20 所才檢查）不換版，原因寫進 `last_error`；確定來源真的大幅縮減才用 `geo-sync --force`。
- 手動退路（正式站連不到時）：本機下載 `curl -sSLo babycare.json https://kiang.github.io/ncwisweb.sfaa.gov.tw/babycare.json`，上傳到 api volume 後 `python -m app.cli geo-sync --babycare-file /data/babycare.json`（刪檔用自己的終端機，agent 不能刪 volume 檔）。
- **放行殘缺檔檢查要用檔案模式**：單獨 `geo-sync --force` 會同時強制重抓門牌、各里人口與里的變化各種資料（Railway 連不到高雄市資料平台時門牌會 failed、結束碼 1），而且 `--force` 同時也是略過殘缺檔檢查。只想放行托嬰或幼兒園（確定來源真的縮小）時，先把檔案下載到本機、上傳到 api volume，再跑 `geo-sync --babycare-file <JSON> --force`（或 `--kindergartens-file <JSON> --kindergartens-registry-file <名單 CSV> --force`；幼兒園的 JSON 和名單 CSV 要成對給，名單也要先下載、上傳）——單一種資料、不連外。
- 看狀態：`select dataset, label, synced_at, baseline_on, last_error from geo_dataset_status where dataset in ('kindergartens', 'babycare');`；看異動：`select provider, change, occurred_on, count(*) from geo_provider_events group by 1, 2, 3 order by 3 desc limit 20;`。後台區域分析狀態列會寫「托嬰名單 MM/DD 更新」或「托嬰名單尚未匯入」。
- 回退：舊映像不認得新 revision，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade e4f1a8c6b203`（刪新表與新欄位、約束改回，已記的異動一併消失）再切舊映像。不 downgrade 就切舊映像會被 `check_schema.py` 擋下（停站）；若有人繞過檢查硬啟動舊版，舊版同步是「刪光重寫」，會把已停辦（`is_active` 假）的列一併刪掉，已記的 `closed` 事件變成孤兒（畫面讀取時 join 不到、直接忽略），之後再上線新版也補不回來，要重新建立基準與事件就先 downgrade 再 upgrade。

**幼兒園營業中改以教育部名單判斷（2026-10-15）**：幼兒園的營業中不再看 kiang `preschools.json` 的 `is_active`（一旦是 1 就不會變回 0），改以教育部名單（`WEBSITE_GEO_KINDERGARTENS_REGISTRY_URL`，kiang `docs/data/高雄市.csv`）為準；規格 `docs/specs/2026-10-15-kindergarten-registry-design.md`。名單抓不到或格式不對，幼兒園整輪不換版。不新增 migration、不需要新環境變數（名單網址有預設值）。

- **回補檔（同步每一輪都會讀，不要刪）**：`backend/app/admissions/geo_data/kindergarten-closures-20261015.csv` 隨程式提交，47 筆；檔不在或格式不對時幼兒園整輪不換版、原因寫進 `last_error`。只有某所「這一輪要下架」時才用到其中一列。說明與重產指令在 `backend/app/admissions/geo_data/README.md`。**（2026-10-20 起這份檔由 `kindergarten-closures-20261020.csv`（94 筆）取代並已移除，換版與預期值見下面「招生潛力第二、三波」一節；下面「轉換輪的預期值」以 10-15 檔為準，若轉換輪在換版之後才跑，停辦事件會是 33 而不是 16。）**
- **轉換輪的預期值**（部署後第一輪幼兒園同步，把 kiang 還標營業中、但已不在名單的 47 所一次下架）：api 日誌（背景同步迴圈才印 INFO，手動 `geo-sync` 不印；Railway 日誌 auto 模式會擋，要使用者用 `!` 跑：`railway logs -p <project> -e production -s api -d --since 3h -n 3000 -f 'admissions.geo'`）會有一行「幼兒園資料已更新：689 所，略過 … 筆、名單有但沒有座標 … 筆；停辦事件 16、依回補檔下架 33、改名下架 14、重新營業 0、類型變動 0」，以 2026-10-15 的回補檔為準：
  - 營業中約 **689**（名單 689 所，之後名單增減會跟著變）。
  - 停辦事件＝回補檔有日期的停辦 **16**（日期介於 2025-08-22 與 2026-10-13），另加 10-15 之後才離開名單的（不在回補檔裡，日期記同步當天）。
  - 依回補檔下架＝回補檔 `closed` 列數 **33**（其中 17 筆沒日期，只下架不寫事件）。
  - 改名下架＝回補檔 `renamed` 列數 **14**，另加規則（同地址、同設立日）認出的新改名。
  - 重新營業、類型變動通常是 0，不是 0 就逐筆看。
  - 以資料庫為準（Railway Postgres 的 Database 分頁）：`select change, occurred_on, count(*) from geo_provider_events where provider = 'kindergarten' group by 1, 2 order by 2;` 與 `select count(*) from geo_kindergartens where is_active;`。
- **立刻生效要手動 `geo-sync --force`**：它會同時略過 80% 殘缺護欄，跑之前先確認名單筆數正常（`curl -s 'https://kiang.github.io/ap.ece.moe.edu.tw/data/%E9%AB%98%E9%9B%84%E5%B8%82.csv' | wc -l` 約 690 行，含標頭）；名單歷史出現過只有一半的殘缺版本（2025-07-09 只有 351 列）。不想等也可以用成對的檔案模式（見上方「放行殘缺檔檢查要用檔案模式」）。

**幼兒園收費與托嬰明細（2026-10-15，附近同業比較）**：給「區域分析 → 附近同業收費」、附近幼兒園的公告收費與空間服務、附近托嬰的月費與評鑑用。規格 `docs/specs/2026-10-15-peer-comparison-design.md` §4、§10。migration `f2b8c4d1e7a9`（接在在籍學生 `f2a7c1e9d4b3` 之後）只新增 `geo_kindergarten_fees` 表與幾個欄位，不改既有資料，不需要備份閘門。

- **收費來源**：kiang 整理的全國教保資訊網收費檔 `https://kiang.github.io/ap.ece.moe.edu.tw/data/slip{學年}/高雄市/<園名>.json`（一所一檔，約 37 KB；和幼兒園名單同一台主機，Railway 連得到）。**目前停在 114 學年**：115 學年在教保資訊網的驗證碼後面，kiang 的爬蟲寫死 114，我們不繞過驗證碼；kiang 一更新就會自動換新。只讀每檔的 `slip`（收費表），不讀 `meta`。
- **收費時機**：幼兒園名單這一輪更新成功（每 7 天）就接著做；**收費從沒匯入過時不等名單到期**（部署後第一輪背景同步就會抓，不必 `--force`）。名單同步失敗時不做（避免拿舊名單補收費）。檔案匯入模式（`--kindergartens-file` 等）不抓收費，不支援收費檔匯入。
- **收費做法**：從目前學年往回試三年找最新學年（探測 5 所：已有收費的園所，沒有就挑私立與準公共）。學年換新、距上次全量 30 天或 `--force` 時全量（約 690 檔、0.2 秒間隔，本機實測約 5 分鐘），否則只補沒有收費的園所。全量抓到的園所少於上次 80%（上次 ≥ 20 所才檢查）、或下載錯誤超過一成就不換版；找到的學年比使用中的舊也不換版；原因都寫進 `last_error`。單檔 512 KB、整輪 20 分鐘上限（外層另有 22 分鐘硬性逾時）。404＝這所沒公布收費，不算錯誤。狀態列 `kindergarten_fees`（label＝學年）。**`--force` 不會略過上面三道門檻**（規格沒給放行）；kiang 真的大幅減檔時，人工放行的做法是在資料庫 `delete from geo_kindergarten_fees; delete from geo_dataset_status where dataset = 'kindergarten_fees';`，下一輪就當作從沒匯入、整批重抓。
- **托嬰明細**：托嬰名單這一輪更新成功就逐所抓 `https://kiang.github.io/ncwisweb.sfaa.gov.tw/data/高雄市/<id>.json`（高雄營業中約 150 所、每所約 5 KB、0.2 秒間隔）；名單沒更新時只補還沒有明細的那幾所。只存平均月費（日間托育「托育費」）、費用說明、評鑑等級與年度、準公共，不存負責人、電話、違規與退費說明。單所失敗保留舊值；整段 5 分鐘硬性上限；這一段怎麼失敗都只寫 WARNING，不改托嬰名單的結果、不中斷後面的資料種類。`--babycare-file` 匯入時不抓明細。
- **部署後第一輪的預期**（本機 2026-10-16 對真實資料跑過一次完整同步）：幼兒園收費 updated、114 學年、約 603 所有收費（2 歲 494 列、3–5 歲各 603 列）；托嬰明細全部抓到（152 所，有月費 145、有評鑑 111）。全域同步鎖內多出約 5–6 分鐘；之後每週約 90 個補缺請求＋150 個托嬰明細，每 30–37 天一次收費全量。
- **注意幽靈園所**：教保資訊網名單修正（`54031d7c`）要等正式站下一輪幼兒園同步才會下架那 47 所。若收費比名單修正先跑，那幾所停辦園所會出現在同業統計，名單同步下架後自動消失（統計只看營業中的園所）。介意的話上線前先確認 `kindergartens` 的 `checked_at` 晚於 `54031d7c` 的部署時間。
- **上線驗收 SQL**（Railway Postgres 的 Database 分頁）：`select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset in ('kindergartens','kindergarten_fees','babycare');`、`select age, count(*) from geo_kindergarten_fees group by age order by age;`、`select count(*), count(monthly_fee), count(evaluation_grade), count(quasi_public) from geo_babycare where is_active;`、`select count(*) filter (where indoor_m2 is not null), count(*) filter (where has_shuttle) from geo_kindergartens where is_active;`。CLI `geo-sync` 會多印一段「幼兒園收費：updated（114 學年，這次 N 所）」，失敗時 stderr 印「幼兒園收費同步失敗：…」並以結束碼 1 結束。
- **回退**：舊映像不認得 `f2b8c4d1e7a9`，`check_schema.py` 會擋；要退先用新映像跑 `alembic downgrade f2a7c1e9d4b3`（刪 `geo_kindergarten_fees` 與新欄位、`kindergarten_fees` 狀態列），再切舊映像。

**本校改址後**：不存家長座標，距離無法即時重算。校區地址在後台改過並發布後，已存的距離仍是以舊校址算的，要等下一次同步發現校址指紋變了才會重算（自動同步開著時最久約等一個 `WEBSITE_GEO_SYNC_CHECK_SECONDS`，預設一天），要立刻更新就手動跑一次 `geo-sync`（不必加 `--force`）。新校址比對不到門牌時，區域分析的距離分組會立刻全部歸「無距離」。

**上線前就存在的訪視**：這些訪視沒有 `recruitment_visit_geo` 列，`recruitment_visits.district` 也是空的。`district` 只在新建訪視、改地址、或重算時寫入，而重算只在 `geo-sync`（背景迴圈或 CLI）結束時觸發，沒有別的入口。在第一次同步之前，它們在區域分析歸「待比對」，**不會出現在行政區排行**。第一次同步時資料庫沒有 `campuses` 那一列指紋，程式視為「有變」，會重算所有未匿名化的訪視；不論是背景迴圈第一輪（api 啟動約 30 秒後）、不帶參數的 CLI、或檔案模式的 CLI 都一樣，下載失敗的那一輪也一樣，不需要 `--force`。所以啟用自動同步後第一輪結束，行政區排行就會含舊訪視；想在啟用前先補，就在 api 容器內跑一次 `geo-sync`（`! railway ssh --service api --environment production -- python -m app.cli geo-sync`）。若那時門牌還沒匯入成功，舊訪視先得到行政區與 `pending`，等門牌匯入完成（指紋含使用中門牌批次，會變）會自動再重算一次補上里與距離。已匿名化的舊訪視不補建。重算每 100 筆一個交易。

**回滾再上線**：回滾到舊版程式的期間，舊版改地址不會更新 `recruitment_visit_geo` 與 `district`，新建的訪視也沒有比對列，舊版的匿名化也不清比對列裡的里與距離。再上線時重算只在指紋（各校已發布校址＋使用中門牌批次）變了才觸發，回滾期間沒變就不會自動補。做法：

1. 在資料庫刪掉指紋列，下一次同步就會視為「有變」而重算：`delete from geo_dataset_status where dataset = 'campuses';`（只刪這一列，`doorplates`、`kindergartens`、`babycare`、`population` 等其他列不能動；先用 `select dataset, active_version from geo_dataset_status;` 確認）。
2. 立刻跑一次 `! railway ssh --service api --environment production -- python -m app.cli geo-sync`（不帶參數時門牌、各里人口未滿 30 天、幼兒園與托嬰未滿 7 天會跳過、不下載，只做重算）；自動同步開著的話等下一輪也行，最久約一個 `WEBSITE_GEO_SYNC_CHECK_SECONDS`。這會重算所有未匿名化訪視，回滾期間改過地址或新建的都補上。
3. **重算跳過已匿名化的訪視**，所以回滾期間被舊版匿名化的訪視，比對列的里與距離還在。區域分析的統計不受影響（已匿名化的不進里表與距離分布），但資料留著；用下面的 SQL 清掉（規則同 `retention.py` 的匿名化：里與距離清空、有行政區退到 `district`、沒有退到 `unlocated`，原因 `anonymized`）：

```sql
update recruitment_visit_geo g
   set village = null, distance_m = null,
       match_level = case when coalesce(v.district, '') <> '' then 'district' else 'unlocated' end,
       unlocated_reason = 'anonymized'
  from recruitment_visits v
 where v.id = g.visit_id and v.anonymized_at is not null
   and (g.village is not null or g.distance_m is not null);
```

**資料來源更新頻率**：高雄市資料平台每年一個新資料集（「高雄市115年門牌坐標資料-TWD97」）、每月一個新檔案（檔案網址的 guid 每月不同），所以網址不能寫死，程式每次找最新月份；年初新資料集還沒有資源時會退回前一年度。頁面格式改版時會失敗並保留舊版（`last_error`：「找不到高雄市門牌坐標資料的下載檔」）。kiang 的幼兒園與托嬰資料每日更新，官網每 7 天抓一次。里界檔隨程式提交、不同步，換版見 `backend/app/admissions/geo_data/README.md`。

**關閉**：把 `WEBSITE_GEO_AUTO_SYNC` 改回 `false`（或移除）並重新部署。已匯入的門牌與幼兒園、已寫好的比對結果都保留，不會刪除；要釋放空間得另外處理。

### 在籍學生匯入（2026-10-15；2026-10-21 起以後台上傳為主）

**主要做法：後台上傳**（規格 `docs/specs/2026-10-21-admin-data-import-design.md`）。總管理者登入後台，到「招生統計 → 資料匯入」（`/admin/admissions-stats?sub=imports`）的「在籍清冊」區塊，不用跑指令、不用 Railway。只有總管理者（`admissions.stats`）能用；招生開關關閉時整組端點回 404。

1. 用頁首的校區下拉選學校。這一頁一次只能對一所學校操作，預覽與確認對話框都會用大字寫「匯入到：〇〇校」；選錯校會整校蓋掉別校，90% 門檻擋不住（他校學生也住高雄），所以送出前要看這一行。
2. 按「選擇清冊檔」，選教保資訊網匯出的「園所幼生清冊」`.xls`；選好後頁面自動預覽（沒有另外的預覽按鈕）。預覽旁會顯示檔案上的園所名稱（只在畫面上給你核對校區，不送出），並把這校目前的清冊日期與人數跟新的並列。清冊裡找不到列印日期時，要自己選日期。
3. 預覽會列出共幾位、有點幾位與比例、各班人數、比對等級與補區方式，以及沒有點的學生（等級、原因、街路名）。
4. 按「確認匯入」：這所學校的在籍資料整批換成新的，操作紀錄寫一筆。成功後「目前資料」會顯示新的清冊日期、人數與匯入時間。
5. 要清掉這所學校的在籍資料：同一區塊的「清除這校在籍資料」。這顆鈕只在這校已有在籍資料時才會出現，會再確認一次；真的刪到資料才寫操作紀錄，這校本來就沒有資料則不寫。

**離開瀏覽器的資料**：姓名、編號、性別、入學日期在瀏覽器讀檔時就丟掉；生日只用來算班別，算完就丟。送到伺服器的只有「班別＋地址」（一次最多 2000 位、地址最長 120 字），而且地址只在選檔後自動預覽的那一次送出，用來和正式站使用中的門牌比對，比對完就丟：不存進資料庫、不寫日誌、不進操作紀錄、不出現在錯誤回應。伺服器只存小數 3 位的點、區、里、比對等級與原因（和 CLI 匯入的內容相同）。「確認匯入」送回的是預覽回來的去識別資料，沒有地址。1 MB 的本文上限沒有放寬。

**限制**：
- 有點的比例不到 90% 時，預覽會寫明原因、「確認匯入」停用，頁面上沒辦法匯入；要匯入就用下面的本機指令加 `--allow-low-hit`。
- 預覽到確認之間，如果正式站的門牌換版了，確認會被拒絕（409「門牌已換版，請重新預覽」），頁面會清掉預覽，請重新選檔預覽。目前資料的門牌版本和使用中的不同時，頁面也會提醒「可以重新上傳清冊」。
- 操作紀錄的內容只有人數、有點人數、清冊日期與門牌版本。
- 部署本身沒有新 migration（用現有兩張表）、沒有新環境變數；比對前提和 CLI 一樣：正式站要有門牌資料，且這所學校有已發布的校址座標，不然預覽會直接說明缺什麼。

#### 備用（本機指令）

清冊地址只在本機比對，正式站只收去識別 JSON（規格 `docs/specs/2026-10-15-admissions-enrolled-map-design.md`）。指令與輸出沒有變，後台上傳不能用時（例如有點比例不到 90% 而要放行）才用。

1. 本機：照規格 §3.1 建比對庫（門牌版本要和正式站使用中的一樣；庫名要含 `test`），先 `cd backend`，再用下面這組環境變數跑（兩行都是一般的 shell 指令，不加 `!`；`WEBSITE_ENVIRONMENT=test` 時，兩個資料庫連線都要指向名稱含 `test` 的本機庫）：

   ```
   cd backend
   WEBSITE_ENVIRONMENT=test WEBSITE_DATABASE_URL=postgresql+asyncpg://localhost/<比對庫，名稱含 test> WEBSITE_TEST_DATABASE_URL=postgresql+asyncpg://localhost/<同一個庫> WEBSITE_SESSION_SECRET=<隨機字串，至少 16 字元> uv run python -m app.cli enrolled-match --roster <清冊 xls> --campus <key> --out <JSON>
   ```

   有點比例不到 90% 不會寫檔（結束碼 2，報告仍會印出；確認後才加 `--allow-low-hit`）。
2. `! railway volume -p <project> -e <env> files -v api-volume upload <JSON> /enrolled-<key>-<日期>.json`
3. `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli enrolled-import --file /data/enrolled-<key>-<日期>.json`
   （輸出「匯入 <key>：N 位（有點 M 位），清冊日期 …」；同一校整批取代。如果多印一行「注意：比對用的門牌版本…」，代表正式站的門牌已經換版：點的位置不受影響，只有里名可能和現行門牌不一致；要完全一致，就用新門牌重跑一次本機比對再匯入。）
4. 在自己的終端機或 Railway 網頁刪掉 volume 上的 JSON（agent 刪不了；檔內有取整座標）。

刪除整校（正式站）：`! railway ssh --project <project> --environment <env> --service api -- python -m app.cli enrolled-import --clear --campus <key>`。在本機跑只會清本機庫。migration `f2a7c1e9d4b3` 只新增兩張表，不需要備份。

### 歷年註冊匯入（2026-10-20，10-20 已部署，義華已匯入；2026-10-21 起以後台上傳為主）

**主要做法：後台上傳**（規格 `docs/specs/2026-10-21-admin-data-import-design.md` §6 做法 C）。總管理者在同一頁「招生統計 → 資料匯入」的「歷年註冊」區塊，用頁首校區下拉選學校，按「選擇統計表」選園方的「目標執行統計表」`.xls`（一學期一張表），選好後頁面自動預覽（沒有另外的預覽按鈕），按「確認匯入」後整校取代。權限、404、「匯入到：〇〇校」的大字確認與在籍清冊相同。

1. 預覽會列出學期 × 年級的註冊人數表與警告（列在頁面的「提醒」下，和 CLI 同一套規則、內容和 CLI 印的「注意：…」相同），並把這校目前的歷年註冊跟新檔並列：兩邊都有、但註冊人數不同的學期會列出來。統計表標題列只有「常春藤」、沒有校區名，所以選對學校要靠這個並列與大字確認。
2. 整校取代時，資料庫裡有、新檔裡沒有的學期（園方只給部分學期時會發生）會列在預覽裡，要多勾「我知道這些學期會被刪掉」才能按「確認匯入」，不然市佔率走勢會靜靜斷掉。
3. 統計表看不懂時，頁面會顯示各表第 2、3 列的表頭與第 0 欄的年級標籤（其他第 0 欄格子一律遮成「…」，規則同 CLI `--headers-only`），可以整段複製給開發者核對。
4. 沒有「清除」功能（CLI 本來也沒有）；資料不對就匯入正確的檔蓋過去。

**離開瀏覽器的資料**：瀏覽器用 SheetJS 讀活頁簿，每張工作表只取表名、第 2、3 列的表頭，以及第 0 欄是「大班／中班／小班／幼幼班／總人數」的年級列（這幾列裡不是數字的文字格換成固定的「非數字」記號，內容不送）。**第 9 列以後寫著幼生姓名的備註列完全不擷取，不會離開瀏覽器**，原始 xls 也不上傳。選錯檔（例如學生名單）時：只要有一張工作表的表名不是「學年＋上／下」（例：104上），整份不擷取、不送出任何請求，頁面列出那幾張表名。伺服器收到的是這種格子表，用和 CLI 相同的規則解析（正式站映像不裝 xlrd，解析層不依賴它），預覽不寫資料庫；「確認匯入」送回的是預覽回來的數字資料。本文遠小於 1 MB，上限沒有放寬。

**部署時要知道的**：沒有新 migration、沒有新環境變數、後端沒有新依賴（`pyproject.toml` 的 `[project].dependencies` 沒動）。後台多了 SheetJS 0.20.3，npm registry 上的 0.18.5 有已公開的弱點，所以官方 tarball 放在 `admin/vendor/xlsx-0.20.3.tgz`（來源、雜湊與更新步驟見 `admin/vendor/README.md`），`deploy/web.Dockerfile` 在 `npm ci` 之前多一行 `COPY admin/vendor ./admin/vendor`，因為 `file:` 相依在 `npm ci` 時就要讀得到 tarball（Docker 實際建置尚未驗證）。SheetJS 在獨立的 chunk，只有在歷年註冊區塊選了統計表檔時才動態載入，其他後台頁面與在籍清冊都不受影響。歷年註冊要先有 migration `76c4bf84b907`（見上面「每年九月底人口與國小一年級人數」，已部署）。

#### 備用（本機指令）

以下指令與輸出沒有變。園方「目標執行統計表」xls 只在本機讀，正式站只收只有數字的 JSON（格式名 `ivy-enrollment-history/1`；規格 `docs/specs/2026-10-20-admissions-potential-share-design.md` §3.1）。**原始 xls 的第 9 列以後是寫著幼生姓名的備註：不進 repo、不上傳、不交給 subagent。** extract 只讀第 0 欄是「大班／中班／小班／幼幼班／總人數」的年級列，備註列不讀、不存、不印。migration 見上面「每年九月底人口與國小一年級人數」（`76c4bf84b907`，要先跑）。

1. 本機（一次）：`cd backend && uv sync --group extract`（xlrd 只在 `extract` 依賴群組，正式站映像不裝）。以下三條都在 `backend` 跑，是一般 shell 指令、不加 `!`、**不需要資料庫與環境變數**。
2. 先確認表頭都認得：`uv run python -m app.cli enrollment-history-extract --headers-only --file <xls>`（每張工作表印第 2、3 列的表頭文字與第 0 欄，非年級列的文字一律遮成「…」；義華真檔預期 33 張表 `99上`～`115上` 全部列出）。
3. 抽數字：`uv run python -m app.cli enrollment-history-extract --file <xls> --campus yihua --out <JSON>`（印「已寫出 <JSON>：132 列（99上～115上）」與每條「注意：…」警告。警告是表名加數字、照樣輸出，義華真檔有 3 條：`104下`、`105上`、`114下` 的「總人數」列既不等於年級加總、也不等於加上重讀保留生，不影響市佔率。輸出前先用匯入的驗證器驗過，所以寫得出來的檔一定收得下；`cat` 看一眼只有年級、數字與警告字串）。
4. `! railway volume -p <project> -e <env> files -v api-volume upload <JSON> /enrollment-history-<key>-<日期>.json`
5. `! railway ssh --project <project> --environment <env> --service api -- python -m app.cli enrollment-history-import --file /data/enrollment-history-<key>-<日期>.json`（輸出「匯入 yihua：132 列（99上～115上）」再逐條「注意：…」；同一校整批取代、別校不動；多一個欄位或任何值不合就整份拒絕、舊資料不動，印「檔案格式不對，沒有匯入：…」並 exit 1）。
6. 在自己的終端機或 Railway 網頁刪掉 volume 上的 JSON（agent 刪不了）。

每學期園方更新表（9/15、3/15 之後）重跑 2–6 即可整批取代。其他校區有同格式的表時改 `--campus`。公開資料（九月底人口、國小）要先匯入，後台才算得出市佔率；歷年註冊先匯入而人口還沒有時，各學年的市佔率寫「—」。

### 招生潛力第二、三波：停辦回補檔換版與部署後檢查（2026-10-20，`feature/admissions-potential2-20261020`，尚未部署）

規格 `docs/specs/2026-10-20-admissions-potential-share-design.md` §11。**沒有 migration、沒有新環境變數、沒有新依賴**，所以部署本身沒有人工步驟，也不需要先備份（資料上只有背景同步會新增停辦園所列與停辦事件，不改、不刪既有列）。推 main＝部署，要使用者同意。

- **回補檔換版**：`backend/app/admissions/geo_data/kindergarten-closures-20261015.csv`（47 筆）→ `kindergarten-closures-20261020.csv`（**94 筆**：停辦 62、改名 32，全部有離開日 `left_on`，最早 2022-09-20、最晚 2026-10-13；欄位多了名稱、核定、座標、類型）。舊檔 47 筆全保留、有日期的 29 筆日期不變，原本沒日期的 18 筆現在都有日期。舊檔已從 repo 移除。這份檔**同步每一輪都會讀，不要刪**；檔不在或格式不對時幼兒園整輪不換版、原因寫進 `last_error`。
- **事件保留期 24 → 72 個月**（`providers.EVENT_RETENTION_MONTHS`，幼兒園與托嬰共用），不然下一輪同步就會把 24 個月前的回補事件刪掉。畫面其他地方仍只看近 12 個月，不受影響。
- **部署後第一次幼兒園同步會補寫停辦事件**：每輪幼兒園同步成功後，把檔裡 `closed` 且有離開日的園所補寫成停辦事件；資料表沒有的園所先補一列 `is_active=false`（名稱、核定、座標、類型取自檔；`district`、`address` 是空字串）。已有任何 `closed` 事件的園所略過，營業中的園所不碰，重跑不重複。
  - 時機：幼兒園每 7 天看一次來源，部署後第一輪背景同步未必到期。要立刻補，用上面「立刻生效要手動 `geo-sync --force`」那段的做法與警語（`--force` 會同時略過殘缺檔檢查、重抓全部資料；不想全抓就用該段的檔案模式）。
  - 日誌（背景同步才印 INFO；Railway 日誌 auto 模式會擋，要使用者用 `!` 跑，指令同上面轉換輪那段）會多一個「回補檔補寫停辦事件 N」。N 看正式站當下的狀態，**依程式推算、沒有在正式站驗證**：10-15 轉換輪已經跑過（已替 16 筆有日期的停辦寫過事件）約 **46**；轉換輪還沒跑（這一輪同時處理 10-15 的 47 所舊筆）約 **29**，此時前面那一段「幼兒園資料已更新」的停辦事件會是 33、依回補檔下架 33、改名下架 14。N 不是驗收數字，驗收看下面的 SQL。
- **驗收 SQL**（Railway Postgres 的 Database 分頁）：
  - `select count(*), min(occurred_on), max(occurred_on) from geo_provider_events where provider = 'kindergarten' and change = 'closed' and occurred_on >= '2022-09-01';`：至少 **62**（回補檔的停辦全數），最早 **2022-09-20**；10-13 之後又離開名單的停辦用同步當天的日期，會多出幾筆。
  - `select count(*) from geo_kindergartens where not is_active and district = '';`：補進來的列（`district` 空字串），最多 62，約 29 上下。
  - `select dataset, label, synced_at, checked_at, last_error from geo_dataset_status where dataset = 'kindergartens';`：`synced_at` 是最近一次同步、`last_error` 空白。
- **後台檢查**（總管理者，義華）：招生統計 → 招生潛力與市佔率（`/admin/admissions-stats?sub=potential`）。
  1. 右邊那張卡「每年還能多招」有「約 N 位」「低～高 位」，下一行「目前空位 18 位」（核定 210 − 在籍 192）；三個來源都有數字時不寫「只含：…」。
  2. 三個來源表都是「有數字」：來源一約 **5～55 位**（本機驗證庫 5.3／19.0／55.3，那個庫沒有收費資料，價格係數全為 1，正式站有收費資料的園所會被打折，可能略低）；來源二、三本機沒有真資料可比，**第一次在正式站看**，量級對報告 B-11 的 1.2／5.2／11.3 與 B-06 的 1.0／1.6／2.5（來源三只算一年內交屋，應更小）。某個來源是「沒有資料」就看畫面上的原因（沒有在籍清冊、在籍人數太少、附近有孩子的里太少、算不出距離曲線、沒有預售資料）。
  3. 展開來源一「怎麼算」：參數照列，最下面「沒有收費資料 N 所」（本機 35 所）。裡面的停辦事件表是 **8 公里內、只含已結束學年窗口**（2022-10 到 2026-09）的事件，所以會比 3 公里的 11 所多（只載入回補檔的本機驗證庫，8 公里內到 2026-09 共 37 所，核定沒填的略過不列），而且**不含**進行中窗口的 2026-10-13 愛爾蘭。表裡的數量與合計核定不要拿去對 3 公里的數字。
  4. 走勢圖 x 軸下方有停辦三角形（懸停看園名與核定），只畫 **3 公里內、且落在圖上學年範圍內**的事件；停辦標在該停辦學年的**下一個**學年（童年綠地 2026-09 → 115 學年）。愛爾蘭（2026-10-13）標在 116 學年，不在圖上，所以圖上的三角形至少比 3 公里的 11 所少這一所。
  5. 3 公里內的停辦**用 SQL 驗**（Railway Postgres 的 Database 分頁；回補檔的停辦在義華 3 公里內、2022-10 起共 **11 所、核定合計 1,578 席**，含愛爾蘭；正式站會因為 10-13 之後才離開名單的園所多幾所，以此為準，不要數畫面）：

```sql
select count(*) as schools, sum(k.approved_capacity) as seats
from geo_provider_events e join geo_kindergartens k on k.source_id = e.source_id
where e.provider = 'kindergarten' and e.change = 'closed' and e.occurred_on >= '2022-10-01'
  and 2 * 6371008.8 * asin(sqrt(power(sin(radians(k.lat - 22.6424556) / 2), 2)
      + cos(radians(22.6424556)) * cos(radians(k.lat)) * power(sin(radians(k.lng - 120.3437133) / 2), 2))) <= 3000;
```

  6. 窄螢幕（≤720px）兩張卡上下排、來源表一個來源一張卡，沒有橫向捲動。
- **系統狀態**：幼兒園名單那一列的同步時間是最近一次、沒有錯誤。回補檔讀不了時整輪不換版，`last_error` 會寫「kindergarten-closures-20261020.csv 第 N 列不對」之類的原因。
- **回退**：沒有 migration，不需要 `alembic downgrade`，直接切回舊映像即可。舊映像的事件保留期是 24 個月，下一輪同步會刪掉 24 個月前的事件（2022～2024 年的回補事件）；再切回新映像後下一輪同步會補回來（補寫是冪等的）。這兩句是依程式推得，沒有實測。
- **重產回補檔**（通常不必：kiang 的名單歷史不會改，之後的停辦由同步當下偵測）：只有要把窗口往前推、或發現某筆日期掃錯時才重產。需要已登入的 `gh`，在 `backend/`：

```bash
uv run --frozen python scripts/build_kindergarten_closures.py --since 2022-08-31 \
    --merge app/admissions/geo_data/kindergarten-closures-20261020.csv \
    --out app/admissions/geo_data/kindergarten-closures-<新日期>.csv --cache /tmp/closures-cache
```

  `--merge` 以舊檔的 `left_on`、`reason`、名稱為準，`--cache` 讓重跑不重抓（請求數依窗口內的離開區間而定）。產出後改 `closure_backfill.BACKFILL_FILE` 與 `tests/test_geo_closure_backfill.py` 裡的檔名斷言、刪掉舊檔再提交。欄位與規則見 `backend/app/admissions/geo_data/README.md`「幼兒園停辦回補」。

## 素材背景轉檔上線步驟（2026-10-04，10-05 已部署 main `11ccc8e`，`feature/media-jobs-20261003`）

migration `e5b9c3a7d214`（接在參觀後追蹤的 `b8e3f1a6c4d7` 之後）只新增 `media_jobs` 表與 `media_variant_kind` 的 enum 值，不改既有資料。API 啟動時自動 upgrade。

部署前：

- 照慣例先備份正式 DB 與媒體 volume（或 S3 bucket），做法見下方「部署後（必做）」第 1 點，由使用者本人執行。
- 確認 `alembic heads` 仍只有一個；push 後確認 CI 的 HLG 整合測試是 pass 而不是 skip（本機 ffmpeg 沒有 zscale，只有 CI 會跑）。
- 轉檔與 API 在同一個容器。本機實測（Apple 8 核，轉檔限 2 執行緒）：25 秒 720p 影片桌機版 10.1 秒、峰值記憶體約 235 MB；合成 4K60 6 秒來源約 524 MB。HDR（zscale）本機量不到。正式站 api 容器的記憶體與 CPU 上限要本人在 Railway 看；2 vCPU 的話轉檔期間 API 只分到很少 CPU（已 nice 10）。不夠就升級方案或另開 worker 服務，後者是付費服務，需本人同意。

部署後（auto 模式會擋 `railway ssh`，以下請自己在終端機跑）：

1. `curl -s https://<正式網域>/api/website/v1/health | python3 -m json.tool`：`media_jobs.enabled` 為 `true`。
2. 查 `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`（SIGTERM 到 SIGKILL 的寬限秒數）：Railway api 服務 Variables，或 `railway variables --service api --environment production | grep DRAINING`。為 0 或很短時，部署碰上轉檔都算一次嘗試（最多 3 次）；抽 poster 的 ffmpeg 最多 30 秒不可中止，建議寬限不要低於 35 秒。
3. 查正式映像有沒有 HDR 需要的 `zscale`：`! railway ssh --service api --environment production -- sh -c 'ffmpeg -hide_banner -filters | grep -E " (zscale|tonemap) "'`。沒有 zscale 時 HDR 影片帶 tonemap 的轉檔會失敗並退回不轉色調，顏色偏灰，要另外決定是否換 ffmpeg 來源。
4. 後台上傳一支短影片：卡片先顯示「轉檔中」，幾十秒內變可用；同時在 Railway metrics 看 api 記憶體與 CPU 峰值，對照上面的本機數字。再用一支手機直拍影片確認方向，並用 iOS Safari 播放轉檔版本。
5. 既有影片補轉檔（**先備份媒體 volume 或 S3 bucket，並看 volume 剩餘空間**；每支影片多兩個衍生檔）：
   - `! railway ssh --service api --environment production -- python -m app.cli transcode-media-videos`（dry-run，確認清單）
   - `! railway ssh --service api --environment production -- python -m app.cli transcode-media-videos --apply`（排入，API 逐支轉；進度看素材庫或 health 的 `media_jobs`）
   - 已是可直接播的 H.264 且轉完不小於原檔 90% 的影片，會沿用原檔、不寫衍生檔。沒有 `--force`；之後改轉檔參數，要手動清 `media_jobs` 對應的 done 工作才會重列。
6. 既有圖片補中圖：`! railway ssh --service api --environment production -- python -m app.cli regenerate-media-variants`（dry-run）→ 加 `--apply`。因「缺中圖」會把每張圖的縮圖／中圖／大圖全部重產，**全站圖片網址會換一次，瀏覽器與 CDN 快取失效一次**，建議挑離峰時間；有 Cloudflare 之類的 CDN 可順便 purge `/api/website/v1/public/media/*`。
7. 部署紀錄補在下方：health 結果、draining 秒數、zscale 有無、記憶體峰值、回補的各項數量。

## 特色教學頁、關於常春藤頁開放後台編輯（`feature/page-cms-20261004`，10-05 已部署 main `11ccc8e`）

不需要 migration、不需要改環境變數。上線後**不必**跑 `initialize-content`：官網沒發布過這兩份內容（`curriculum_page`、`about_page`）時顯示內建內容，後台打開編輯頁會帶出同一份。若要跑，先加 `--dry-run`，確認清單只有 `curriculum_page`、`about_page` 再跑（指令由使用者用 `! railway ssh …` 執行）；它會連帶補建其他從未建立的項目。

（2026-10-08 註：業主 10-03 已裁定 1997，以下只在日後改年份時參考；llms.txt 的 1997 實際在 `web/app/utils/seo.ts` :294、:298。）若園方確認義華創校年份是 1998：在後台「關於常春藤頁」改沿革第一站的年份，並檢查首屏介紹與其他段落文字裡的「1997」一起改；`/about` 的搜尋標題、描述與首頁 JSON-LD 會跟著沿革年份。30 週年頁（`web/app/utils/anniversary/timeline.ts` 等）與 `llms.txt`（`web/app/utils/seo.ts` 約 :266）的 1997 不會跟著改，要另外請工程師改。

## 2026-10-04 參觀後追蹤：參觀案件與招生入學接成一條流程（main CI 部署）

使用者看過 PR #31 後要求合併進 main。`feature/admissions-follow-up-20261004` 合併前已同步 main 到 `bdab2ec`（`33fa709`，只有 README 頂部衝突），以 merge commit 併成 `bd22112`。規格 `docs/specs/2026-10-04-admissions-follow-up-design.md`，規則見 DESIGN.md「參觀後追蹤」，驗收 F01–F19 見 `docs/website-admin/acceptance.md`。

- **內容**：招生入學「待追蹤」分頁、記錄聯絡（新表 `recruitment_contact_logs`）、改期與追蹤負責人、歷程抽屜合併參觀前後紀錄、批次標記到場、預約明細「參觀後追蹤」、總覽待辦「參觀後該聯絡的家長」；轉移契約多一個延伸匯出檔（`contracts/ivy-recruitment/README.md`）。
- **migration `b8e3f1a6c4d7`**（接 `d2b7f4c9e1a3`）：`recruitment_visits` 加三個可空欄位與 CHECK `ck_recruitment_visits_follow_up_open`、新表與索引，只新增、不改寫資料，照 `deploy/CICD.md` 不需事先備份。這次 Actions log 看不到 api 容器輸出；`deploy/api-start.py` 是 `alembic upgrade head`（`check=True`）→ `check-schema.py` 比對 DB revision 必須等於映像的 head，不符就不啟動，api 部署 SUCCESS 且 smoke 打到 live API，等同正式庫已在 `b8e3f1a6c4d7`。
- **CI**：main run 37201630298（`bd22112`）E2E／Playwright、Backend／PostgreSQL／contracts、Frontend web／admin、Deploy Railway production 全部 success（2026-10-04 12:18–12:39 UTC；部署 12:36–12:39，api 12:37:27、web 12:39:25 SUCCESS，public smoke passed）。
- **正式 `release.json`**：base commit `bd22112`，created `2026-10-04T12:36:10Z`。
- **線上唯讀檢查**（12:5x UTC，未登入）：`/api/website/v1/health` 200；`/admin/admissions/options`、`/admin/admissions/follow-ups` **401**，對照 `/admin/admissions/nope-xyz`、`/admin/definitely-not-a-route-xyz` 404。招生路由只在 `WEBSITE_ADMISSIONS_ENABLED=true` 時掛上（`backend/app/main.py:217`），401＝路由已掛，**正式站開關實測是開的**；10-02 部署時同一端點是 404。repo 與 `deploy/`、`.github/` 都沒有設這個變數，是在 Railway 直接設的，本 repo 沒有開啟紀錄。
- **與上線前提不符**：`/privacy` 仍 404（隱私權政策尚未發布），追蹤規格附錄 A.5 的 ①（發布含招生用途與 730 天保存的政策）還沒做；保存政策「招生訪視」天數無法在未登入下確認。是否維持開啟、或先關掉補完 ①–③，由使用者決定；本次沒有改任何正式站設定。
- **未做**：正式站沒有登入看「待追蹤」分頁與總覽待辦；Safari／iOS 實機。

## 2026-10-04 官網預約成功只通知園方一則（main CI 部署）

使用者回報預約成功後校區 LINE 群組收到「新的參觀需求」與「參觀預約已確認」兩則，要求修正後 commit 並推上 main。`fix/booking-notify-once-20261004` 先 rebase 到 `59a06d8`（main 期間前進 3 個只動 web／文件的提交，只有 README 頂部衝突），再快轉推成 `bdab2ec`。這是 10-01 起待裁定的「送單兩則通知」，規則見 DESIGN.md 後台第七輪 UX 的待裁定項。

- **內容**：送單只排 `visit_request_created`，標題改「新的參觀預約」（後端 `_KIND_LABELS`、後台 `NOTIFICATION_KIND_LABELS`）；`visit_request_confirmed` 只留給園方確認補登。沒有 migration，API 只改一行 schema 說明。
- **CI**：main run 37200341757（`bdab2ec`）E2E、Backend／PostgreSQL／contracts、Frontend web／admin、Deploy Railway production 全部 success（2026-10-04 11:55–12:17 UTC）。
- **正式 `release.json`**：base commit `bdab2ec`，created `2026-10-04T12:13:52Z`。之後別的 session 合併 #31（`bd22112`，已含本提交）又觸發一次部署。
- **線上唯讀檢查**：正式後台 `/admin/assets/labels-*.js` 已是「新的參觀預約」。
- **未做**：正式站真實預約一筆看 LINE 群組實收（會發真實通知、寄家長信，留給使用者自己送測試預約確認）。

## 2026-10-04 預約頁背景大字不再被選校區蓋掉（main CI 部署）

使用者回報 `/visit` 背景大字「參觀」被切掉，要求修正後 commit 並推上 main。`fix/visit-ghost-fit-20261004` 先 rebase 到別的 session 剛推的部署紀錄 `8195372`（只有 README 頂部衝突，那筆只動文件），再快轉推成 `503ec36`。規則見 DESIGN.md「預約頁 UI／UX 優化（2026-10-02）」的迎賓區收短。

- **內容**：`.visit-ghost` 移進 `.visit-welcome`，改成 `container-type:size`，字級取 `min(原尺寸, 100cqh / 2.08)`。只改 CSS 與 DOM 位置，沒有 migration，也沒動 API。
- **CI**：main run 37199039953（`503ec36`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-04 11:31–11:46 UTC）。
- **正式 `release.json`**：base commit `503ec36`，created `2026-10-04T11:44:10Z`。
- **線上唯讀檢查**（Playwright，擋 telemetry）：在 12 種視窗量「參觀」的行框底與內容區上緣，涵蓋 1920×1080 到 320×568，含 720×450 橫拿手機。部署前正式站有 9 組被蓋 15–241px，部署後 12 組都是 0，也沒有水平溢出；1000×800 截圖兩行完整。
- **未做**：iOS Safari／Firefox 實機。

## 2026-10-04 30 週年改成正式分頁：主選單、頁尾、sitemap（main CI 部署）

使用者說「幫我做成一個分頁沒關係」、看過 PR #30 後要求合併到 main。PR #30（`feature/anniversary-nav-20261004`）以 rebase 合併成 `f935801`（main 沒有前進、沒有其他部署在跑）。規則見 DESIGN.md「30 週年分頁」。

- **內容**：fixture 主選單第五項「30 週年 / Anniversary」與頁尾連結（後台 `DEFAULT_PRIMARY_NAV`／`DEFAULT_FOOTER_LINKS` 同步）；`anniversarySeo`、sitemap、llms.txt，頁面改走 `usePageSeo`；telemetry `page` 與 `CTA_ENTRIES` 加 `anniversary`（後端、web、後台標籤，重產契約）；`studio.css` 1101–1180px 選單間距 32→20px。
- **沒有 migration**：telemetry 的 page、CTA entry 都是字串欄位。正式站後台沒存過主選單與頁尾連結（公開 API 的 `site_meta`、`site_footer` 都沒有這兩欄），官網讀 fixture，不必到後台改。
- **CI**：PR 全綠；main run 37197924853（`f935801`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-04 11:12–11:28 UTC）。
- **正式 `release.json`**：base commit `f935801`，created `2026-10-04T11:24:31Z`。
- **線上唯讀檢查**（Playwright，擋 `POST /api/telemetry`）：`/`、`/about`、`/anniversary` 頁首都是五項、第五項「30 週年→/anniversary」（在 /anniversary 有 `aria-current`）、頁尾有「30 週年」；`/anniversary` canonical 正確、robots 照全站設定為 noindex（`NUXT_PUBLIC_INDEXING_ENABLED=false`，sitemap 仍是空的，開放收錄後才會列）；頁首 1440／1280／1180／1126／1110／1101／1100／1000／901 都一列、預約鈕不超出、沒有橫向捲動；390 手機選單面板第 05 項「30 週年」；沒有 pageerror。
- **未做**：iOS Safari／Android 實機；後台成效頁要等有人瀏覽後才看得到「30 週年」這列。

## 2026-10-04 30 週年分頁 `/anniversary`（main CI 部署，不公開）

使用者轉達業主同意：先以不公開方式上線（noindex、不進主選單與 sitemap），30 週年校徽可以用在這頁。PR #29（`feature/anniversary-page-20261004`）rebase 到 main `d559cae`（重設密碼連結，另一個 session）之後以 rebase 方式合併成 `9068de8`；等 `d559cae` 那次部署跑完才合併，兩次部署沒有疊在一起。規則見 DESIGN.md「30 週年分頁」。

- **內容**：`pages/anniversary.vue`、`AnniversaryContent.vue`、`AnniversaryIntro.vue`、`utils/anniversary/*`、`assets/css/anniversary.css`；頁首 `PILL_PAGES` 加 `/anniversary`；素材 `web/public/assets/anniversary/*`（影片桌機 11.6MB、手機 6.0MB，其餘約 0.6MB，`scripts/build-anniversary-media.py` 產生）。
- **沒有 migration**：只動 `web/`、`scripts/` 與文件。
- **CI**：PR run 37168723849／37168721696（`16dd36a`）全綠；main run 37169637468（`9068de8`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-04 01:59–02:13 UTC）。
- **正式 `release.json`**：base commit `9068de8`，created `2026-10-04T02:10:22Z`。
- **線上唯讀檢查**（Playwright，擋 `POST /api/telemetry`）：1440×900 與 390×844 都是 200、標題「常春藤 30 週年｜1997—2027｜常春藤教育機構」、`robots: noindex, nofollow`；開場自動播放（桌機 `film-desktop`、手機 `film-mobile`），略過後飛進首屏海報；時間軸五張卡片都立起、終點校徽、拼圖、畫板可用；兩種寬度都沒有橫向捲動、沒有 pageerror 與失敗請求。影片 Range 206 `video/mp4`。預約按鈕顯示各校實際設定（義華「選擇參觀日期與場次」、崇德「線上預約即將開放」）。
- **未做**：iOS Safari／Android 實機；真人聽開場配樂。

## 2026-10-04 官網後台總管理者寄重設密碼連結（main CI 部署）

使用者要求合進本機 main 後自行 push。本機 main 先快轉到 origin/main `fb3757c`，再 `--no-ff` 合入 `feature/admin-password-reset-20261003`（`fe88466`）成 `d559cae`，推送 `fb3757c4..d559cae6`（快轉）。規則見 DESIGN.md「官網後台重設密碼連結」。

- **合併衝突**：只有 README 頂部（新段落在上，第八輪 UX 標題保留已部署版本）；`docs/website-admin/acceptance.md` 自動合併。合併結果與已驗證的 `fe88466` 只差 `fb3757c` 的三個文件檔，程式碼相同。
- **Migration**：`d2b7f4c9e1a3`（新表 `password_reset_tokens`，只新增表、不改既有資料），down_revision `4a7e2c9d1b63`；只新增表，部署前不需先備份正式 DB。第三波背景轉檔 `e5b9c3a7d214` 合併前要改接 `d2b7f4c9e1a3`（已通知該 session）。
- **本機驗證**（分支 `abd244d` 程式）：後端 pytest 全套 1363 passed；admin typecheck 0 錯、vitest 1054 passed（`admissionsRecords.test.ts` 2 項 5 秒逾時，單獨重跑 24 passed）；web typecheck 0 錯、753 passed；`contract:check` 一致；stack e2e 全套 69 passed（含新 `password-reset.spec.ts`）。
- **CI**：run 37168565117（`d559cae`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-04 01:37–01:57 UTC）。
- **正式 `release.json`**：base commit `d559cae`，created `2026-10-04T01:54:20Z`。
- **線上唯讀檢查**：`/`、`/about`、`/visit`、`/admin/`、`/admin/reset-password` 200；`POST /auth/password-reset/verify` 帶假 token 回 410 `RESET_LINK_INVALID`／`link_unknown`（路由在線、新表可查，migration 已跑）；`/auth/me` 與寄出端點未登入回 401；後台主程式有「設定新密碼」「密碼已更新，請用新密碼登入」，`UsersView` chunk 有「寄重設連結到」「尚未設定寄信，不能寄重設連結」「這個帳號已停用，不能寄重設連結」。
- **部署即生效的行為改變**（使用者 10-04 確認）：總管理者「直接設定新密碼」也會解除對方的密碼登入暫停。
- **未做**：正式站沒有設定 `WEBSITE_SMTP_*`，「寄重設連結」目前顯示為停用並附說明；設定後才會實際寄信（尚未實寄驗證）。沒登入看後台畫面；iOS Safari／Gmail／LINE 內建瀏覽器實機未驗證。

## 2026-10-04 官網後台成效統計補強＋第八輪 UX（main CI 部署）

使用者要求合併並部署。`feature/admin-analytics-phase1-20261003`（`937502c`）與 `feature/admin-ux8-20261003`（`eb1aeed`）依序合進 `merge/admin-wave1-20261004`；驗證期間 main 前進到 `e3a7600`（關於頁紀念章，另一個 session），再合 origin/main 成 `b4bb570`，快轉推上 main。

- **合併衝突**：`backend/app/operations/dashboard_service.py` 的 import 區（保留 `open_condition` 與 `User`，拿掉已無人使用的 `group_condition`）；README 與 `docs/website-admin/acceptance.md` 兩邊新增的段落都保留。`npm run contract:generate` 重產後沒有差異。
- **沒有 migration**：alembic head 仍是 `4a7e2c9d1b63`，不需要先備份正式 DB。
- **本機驗證**（`b312c43`，合 origin/main 之前；之後只多 web 與文件）：後端 pytest 1334 passed；admin typecheck 0 錯、vitest 84 檔 1038 passed、build 成功；web typecheck 0 錯、748 passed；`contract:check` 一致；stack e2e keyboard 10 passed、整套 67／68——失敗的 `media.spec` 是 main 既有的測試時序問題（e2e 庫 `home_about` 第 2 版的 `photo.media_id` 正確）。合 origin/main 後 web typecheck 0 錯 0 警告、753 passed。
- **CI**：run 37161427628（`b4bb570`）E2E、Frontend web／admin、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-03 23:19–23:40 UTC）。
- **正式 `release.json`**：base commit `b4bb570`，created `2026-10-03T23:37:05Z`。
- **線上唯讀檢查**：後台 lazy chunk 有新字樣——`AnalyticsView`「五校比較」「預約孩子的班別」「每日變化」「樣本較少」、`DashboardView`「我承辦的案件」「承辦人已停用」、`VisitDetailView`「最後處理」「這筆案件剛有更新」、`index`「登入帳號已改變」；三支新統計 API 與 `/auth/me` 未登入回 401（路由存在）；`/`、`/about`、`/visit`、`/admin/` 200。
- **未做**：正式站沒登入看後台畫面；Safari／iOS 實機。待使用者確認（都先照預設上線）：到場率分母、班別預設學年與是否含已取消、唯讀角色看「我承辦的案件」、停用帳號不清承辦人、到期前 15 分鐘提醒、家長端錯誤訊息改中文狀態名。已知限制（沒有未儲存修改的分頁，在別的分頁換成另一個帳號登入後會直接以那個帳號回到原頁）**已修（2026-10-12）**：被登出導來時先記住原本的帳號（auth store 的 `previousUserId`），登入頁的 `authGuard` 在 reason 為 `session-changed`／`other-user` 時用 `restoreSession({ expectUserId })` 先比對 `/auth/me`，不同人就不寫進 store、停在登入頁說明「這個瀏覽器已改用其他帳號登入」，同一人才恢復並導回原頁；沒有 `previousUserId`（書籤、重新整理）維持原行為。測試 `admin/src/__tests__/authGuardSwitchUser.test.ts`。

## 2026-10-04 關於頁第一章：紀念章取代「拉拉看」、正反交替（main CI 部署）

使用者要求上線 `feature/about-medal-20261003` 的兩個提交：`3c9e1fd`（章名旁紀念章跟著捲動翻面，取代拉紙條）與 `e3a76001`（正反交替，2001／2020 落在米白正面）。推送 `66a77a1c..e3a76001`（快轉）。規則見 DESIGN.md「關於頁第一章：紀念章取代『拉拉看』」。

- **內容**：新元件 `AboutMedal.vue`（CSS 3D，不載 three）；`about-popup.ts` 紙條段改成紀念章捲動（`medalSequence`／`medalTurn`／`medalFaces`／`medalShown`／`medalPinTop`），第一章外包 `.abk-track` 釘住；面圖 `web/public/assets/about-medal/{front,label,back}.webp` 共 63KB（`scripts/about-medal/build.py`）。義華創校 1997 為業主 10-03 裁定。
- **沒有 migration**：只動 `web/`、`scripts/` 與文件。
- **CI**：run 37160587018（`e3a76001`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-03 23:04–23:19 UTC）。
- **正式 `release.json`**：base commit `e3a76001`，created `2026-10-03T23:17:13Z`；health 200；三張面圖 200 `image/webp`。
- **本機驗證**（推送前，Node 22）：web typecheck 0 錯 0 警告、`test:website` 75 檔 753 項、`npm run build` 成功（postcss「Lexical error」警告是首頁 hero 既有的 `--motion-vh` 寫法，非本次）。
- **線上唯讀檢查**（Playwright，擋 `POST /api/telemetry`，唯一失敗請求就是它）：1440×900 釘住（pin top 52）、1440×780 往上推 8px 釘住、1366×650 不釘（經過時走完五站）、390×844 與 375×667 釘右頁；各捲動點紀念章步數與正反面、卡紙 `--up`、沿革上色一致，往回捲倒著翻；都沒有橫向捲動、沒有 pageerror。
- **未做**：iOS Safari／Android 實機（sticky 與網址列收合）；減少動態只在本機驗過。

## 2026-10-03 404 頁立體書校徽，連同上一批未部署的分支（main CI 部署）

使用者要求部署 `aa7b380`（feat(web): 404 頁加立體書校徽）。推送前查到 main `15fd9a5` 的 run 37088224504 是紅的：Frontend (admin) `ux20260928E`「刪除場景後選旁邊那一個」間歇失敗（找不到確認鈕：刪除），Deploy 被略過，正式站還停在 `899196b`。所以 `15fd9a5` 那一批（關於頁五校卡紙等大、拍立得捲動不再飄動、後台拿掉官網已沒有頁面顯示的編輯頁、CI 的 bcrypt rounds 4 與 paths-ignore）這次才第一次上線。推送 `15fd9a5..c8d2e33`。

- **404 立體書校徽**：`CrestPopup`（純 CSS 3D，不載 three），只有 404 放、503 不放；素材 `web/public/assets/crest-popup/*.webp` 五張共 54KB。
- **測試修正 `c8d2e33`**：popconfirm 由計時器延後打開，負載高時一輪 `flushPromises` 還沒渲染出確認鈕（本機加診斷證實：失敗當下 `.el-popconfirm` 為 0，200ms 後兩顆按鈕都在）；`confirmPop` 改用 `vi.waitFor`。修正前整檔 7 次失敗 3 次，修正後連跑 8 次全過。上一節記的「admin 957／958 間歇失敗」就是這一項。
- **沒有 migration**：`899196b..c8d2e33` 後端只動 `backend/tests/conftest.py`，不需要先備份正式 DB。
- **CI**：run 37130938511（`c8d2e33`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-03 14:48–15:05 UTC）；Backend job 12.5 分鐘（先前約 22 分）。
- **正式 `release.json`**：base commit `c8d2e33`，created `2026-10-03T15:01:29Z`。
- **本機驗證**（`c8d2e33`，Node 22）：admin typecheck 0 錯、946 passed；web typecheck 0 錯 0 警告、748 passed、`npm run build` 成功且 `.output/public/assets/crest-popup/` 五張都在。沒有重跑 stack e2e（CI 的 E2E job 有過）。
- **線上唯讀檢查**（Playwright，擋 telemetry）：不存在的網址回 404，桌機 1440 校徽 220px 在文字欄右側外、手機 390 132px 在 404 字樣上方，五張紙片都載入、`aria-hidden="true"`、兩種寬度都沒有橫向捲動；五張 webp 直接取 200 `image/webp`；`/`、`/about`、`/visit`、`/environment` 200；後台入口 bundle 沒有 `SharedFaqView`／`CampusFaqView`，`CampusTourView`、`PrivacyPolicyView` 仍在。
- **未做**：Safari／iOS 實機；正式站沒登入看後台畫面；滑鼠轉向與點擊闔上再打開沒有在正式站操作驗證（單元測試 `web/tests/crest-popup.spec.ts` 有涵蓋）。

## 2026-10-03 隱私權政策頁與一批已完成分支（main CI 部署）

使用者要求先把隱私權政策頁併入 main 部署，接著把「已完成的分支」一起併入部署。兩次推送：`60240c1`（隱私權政策頁，含同步 main 的「拿掉各校分校資訊頁」）與 `a749480`（下列分支）。`60240c1` 的 CI 在排隊時被 `a749480` 的 run 取代而取消，內容由 `a749480` 一起部署。

- **隱私權政策頁**：後端共用內容 `privacy_policy`（沒有 migration）、後台「全站與素材 → 隱私權政策」、官網 `/privacy`、頁尾連結取代個資使用說明按鈕、預約表單對話框加完整政策連結。**園方還沒發布，所以正式站 `/privacy` 目前是 404、頁尾沒有連結。**
- **一起併入的分支**：`feature/remove-map-hint-20261003`（首頁分校地址旁「地圖 ↗」字樣拿掉）、`feature/visit-no-party-size-20261003`（預約表單拿掉參觀人數與想先了解的事，得知管道改四選項；後端 `party_size` 維持選填、舊代碼照收）、`feature/website-admin` 上的 `4cb2835`（明華、崇德、仁武、國際校改用各自的 FB 粉專連結）、`feature/admin-ux-20261002` 的部署紀錄（純文件）。
- **刻意沒併**：`cb9bc89`（預約頁背景大字修正，寫在舊版面上，和 main 已重排的預約頁衝突）、`fix/visit-consent-blur-20260930`（同意勾選已拿掉）、舊的 deploy／wip／renovate／merge-attempt 分支。
- **衝突處理**：隱私頁併 main 時，`usePageSeo`、`sitemapXml`、`draft-preview.ts`、`preview.vue`、`sitemap.xml.get.ts` 對齊 main 新簽章（拿掉校區參數）；預約表單改版與政策入口並存（`VisitForm.vue` 拿掉「想先了解」區塊、保留政策入口）。隱私政策初稿同步改成「不再蒐集參觀人數與想了解的事、得知管道四選項」。沒有 migration。
- **CI**：run 37082027328（`a749480`）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（2026-10-03 00:32–01:00 UTC）。
- **正式 `release.json`**：base commit `a749480`，created `2026-10-03T00:57:08Z`。
- **本機驗證**（`a749480`，Node 22）：`contract:check` 一致；web／admin typecheck 0 錯、web 754 passed；後端相關 90 passed、先前隱私頁分支全套 1293 passed；`e2e:build` 成功、stack 整套 67 passed、`media.spec.ts` 間歇失敗單獨重跑通過。admin 單元 957／958：`ux20260928E`「刪除場景後選旁邊那一個」間歇失敗（找不到確認鈕：刪除，連跑兩次一次過一次失敗），隱私頁分支與前一次整合時也出現過，疑為時序不穩定，不是這批改動造成。
- **線上唯讀檢查**：health 200；`/privacy` 404；首頁頁尾沒有 `/privacy` 連結；`/visit` 200 且表單沒有「參觀人數」；`/campuses/yihua` 301（分校頁已拿掉）；後台 bundle 有 `PrivacyPolicyView`。
- **未做**：正式站沒登入看後台畫面；Safari／iOS 實機。
- **園方接下來**：後台補完隱私權政策的【待確認】（9 處標記、8 項事項）、填最後更新日期、發布；保存天數要在保存政策設定並開啟自動清理，政策文字才算與實際一致。

## 隱私權政策頁（`feature/privacy-policy-20261003`，已併入並部署，見上一節）

後台「全站與素材 → 隱私權政策」編輯，發布後官網多 `/privacy` 頁、頁尾多「隱私權政策」連結、預約表單的個資使用說明對話框多「完整隱私權政策」連結。**沒有 migration、沒有新環境變數、沒有新端點。**

- 部署後，政策在園方發布之前**官網沒有這一頁**（`/privacy` 回 404、頁尾與 sitemap 都沒有）。
- 園方上線步驟：後台打開「隱私權政策」會看到初稿 → 補完 9 處【待確認】（8 項事項：登記名稱、招生用途寫法、Turnstile 是否啟用、寄信服務商、主機地區、預約與招生訪視保存天數、聯絡 Email）→ 填最後更新日期 → 發布。含【待確認】或沒填日期時發布鈕會被擋。
- 政策第 7 段寫的保存天數要和實際設定一致：保存政策預設不自動清理，要在後台設天數、開啟自動清理，部署設定也要有 `WEBSITE_RETENTION_ALLOW_REAL_RUN=true`。
- 本頁沒有 cookie 橫幅（2026-10-03 使用者裁定）。之後上線 GA4、廣告像素或第一方歸因 cookie 之前，要先改寫政策第 5 段並發布，同時改 `docs/website-admin/seo-performance.md:33` 的承諾。
- 上線後唯讀檢查：`/privacy` 發布前 404；發布後 200、頁尾有連結；`/sitemap.xml`（開放索引後）有 `/privacy`。

**本節尚未部署，部署後才補部署紀錄。**

## 2026-10-02 後台補登也拿掉同意勾選（main CI 部署）

使用者追加拿掉補登的「已向家長說明，並取得同意留存聯絡資料」，要求併入 main 並部署（PR #27，`feature/manual-no-consent-20261002`）。

- **合併**：GitHub merge commit `4f9ba57`。
  - 內容：`163113f` 補登拿掉同意勾選（後台、後端、契約、測試）；`4acbd50` 同步 main（後台第七輪 UX）；README 驗證紀錄。
  - 沒有 migration。
- **CI**：run 37029295379 的 Frontend web／admin、E2E、Backend／PostgreSQL／contracts（24 分鐘）、Deploy Railway production 全部 success（10-02 23:46 – 10-03 00:17 台灣時間）。
- **正式 `release.json`**：base commit `4f9ba57f54d1c281550fca088c8b7a60591c7425`，snapshot `121f938e9805bbfdf8525d16f304f0133db5515a3a14acf2144d848221d3827f`，created 10-03 00:11 台灣時間。
- **線上驗證**：補登要後台登入，所以只用 GET 抓正式站 `/admin/` 的 71 個 JS 檔比對：
  - 「並取得同意留存聯絡資料」「還沒勾選同意」「manual__consent」都是 0 檔。
  - 「補登不需勾選同意」「官網預約不需勾選同意」各 1 檔。
  - 補登對話框在 `ManualVisitDialog-B01mISEz.js`。
  - 沒有實際補登案件。

## 2026-10-02 官網後台第七輪 UI／UX（main CI 部署）

使用者要求「commit 並同步 main」後「push 上線」。分支 `feature/admin-ux-20261002` 的功能提交 `d237737`，合併 main 的 PR #25（拿掉同意勾選）。衝突在 `AdminSidebar.vue` 與 README，已解。之後再合兩次 main 的部署紀錄，最後 `dbf7b4f` 推上 main。這次沒有 migration：API 改了 dashboard 的 `awaiting_attendance`、audit-log 游標、通知加 `slot`、CSV 改中文欄名，契約已同步，部署前不需要備份正式庫。

- **推送前本機驗證**（Node 22）：
  - admin typecheck 通過，vitest 74 檔 952 項通過。
  - 後端全套 pytest 1270 passed，用獨立測試庫。
  - `npm run contract:check` 一致。
  - stack e2e 跑兩輪：第一輪 64 項通過，案件明細的視覺基準因為文案改動失敗（預期內），另一項是連帶失敗。重拍案件明細、五校介紹兩張基準（`022d52f`），重跑 visual 6 項通過。
- **CI**：run 37024872322，Backend／PostgreSQL／contracts、Frontend admin／web、E2E、Deploy Railway production 全部 success。
- **正式 `release.json`**：base commit `dbf7b4f`，created `2026-10-02T15:38:53Z`。
- **線上驗證**（唯讀）：API health 200。後台 lazy chunk 已有新文案：`DashboardView` 有「看今天的名單」「還沒標記到場」，`AuditView` 有「載入更早的紀錄」，`VisitDetailView` 有「家長到了嗎」。沒有用正式帳號登入操作。

## 2026-10-02 關於常春藤頁立體書精修＋第四章「家長怎麼說」（main CI 部署）

使用者要求「直接併入 main」。分支 `feature/about-refine-20261002` 從 origin/main `c01fb24` 開出，提交 `c893b4c` rebase 到 `ac79a03`（衝突只在 README.md，兩邊段落都保留）後推上 main。只動 `web/`（`AboutContent.vue`、`AboutWholePerson.vue`、`about.css`、`utils/about-popup.ts`、`tests/about.spec.ts`），沒有 migration、API 或 schema 變更，部署前不需要備份正式庫。

- **推送前本機驗證**（rebase 後，Node 22）：web typecheck 0 錯 0 WARN；`npm run test:website` 74 檔 743 項通過。rebase 前另在 dev server＋fixture 用 Playwright 驗 1440×900、390×844、減少動態，量 320／390／600／768／844×390／1280×720／1440×900 卡紙都在舞台內，axe（WCAG 2.1 AA）無違規。
- **CI**：`c893b4c` 的 run 37011280568 前端、E2E 都 success，Backend 跑到第 30 分鐘時被 PR #25（預約拿掉同意勾選）推上 main 觸發的新 run 取消（concurrency）。新 run 37015343286（`a2ed829`，已含 `c893b4c`，/about 相關檔案與 `c893b4c` 相同）Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（22:12–22:17 台灣時間部署）。
- **正式 `release.json`**：base commit `a2ed829`，created `2026-10-02T14:12:45Z`。
- **線上驗證**（Playwright，只放行 GET，統計回報 POST 一律擋下；唯一失敗的請求是被擋的 `POST /api/telemetry`）：

  | 項目 | 1440×900 | 390×844 |
  |---|---|---|
  | 四章翻開、卡紙站好、常春藤長好 | 通過 | 通過 |
  | 目次「一路走來 3／全人教育 5／我們的期許 7／家長怎麼說 9／五所校園 書籤」、頁碼 1–10 | 通過 | 通過 |
  | 紙槽示範拉到第 5 站、左頁沿革同步；鍵盤 Home → →→ 停在 2005 崇德校 | 通過 | 通過 |
  | 第四章點第二位：清單與大卡紙換成榕榕媽咪、後排小卡換成其他三位、影片在畫面內；按播放插入 `youtube-nocookie.com/embed/U5kRPt7By90` | 通過 | 通過 |
  | 水平溢出、console／page error | 無 | 無 |
  | axe（WCAG 2.1 AA，`#main`） | 無違規 | 無違規 |

- **注意**：axe 那兩次載入沒有擋統計回報，正式庫的瀏覽次數多記了 2 筆 /about（2026-10-02 約 22:30 台灣時間）。
- **未做**：iPhone Safari／Android 實機的 3D 翻頁；1280×720 首屏跨頁下緣約 68px 在視窗外（已記在 DESIGN.md）。

## 2026-10-02 官網預約拿掉同意勾選、手機場次卡一張一列（main CI 部署）

業主裁定拿掉同意勾選，使用者要求併入 main 並部署（PR #25，`feature/no-consent-20261002`）。

- **合併**：GitHub merge commit `a2ed829`。
  - 內容：`cc6233a` 拿掉同意勾選（官網、後端、後台、契約、測試）；`d2f0121` 同步 main。
  - 沒有 migration。
  - 這次部署也帶上了 `c893b4c`（關於頁立體書精修）。它自己的 run 37011280568 因 Backend job 超過 30 分鐘被取消、沒有部署。
- **CI**：run 37015343286 的 Frontend web／admin、E2E、Backend／PostgreSQL／contracts（24 分鐘）、Deploy Railway production 全部 success（10-02 21:47–22:16 台灣時間）。
- **正式 `release.json`**：base commit `a2ed829eb62be1d35dd4dd00e8e789d4bd4eb710`，snapshot `62143148d6d81ed24c5f4dab9aa2d36699629e187190cc261a619c8cbbd38cd4`，created 10-02 22:12 台灣時間。
- **線上驗證**：Playwright Chromium，1440×900 與 390×844。非 GET 一律擋下（只擋到 `POST /api/telemetry`），沒有送出預約。

  | 項目 | 結果 |
  |---|---|
  | `GET /public/booking-config/yihua` | 欄位只剩 campus_key、mode、version、line_url、phone、external_url、message、parent_email_enabled、privacy_notice、turnstile_site_key（沒有 consent_*） |
  | `/visit/yihua` 同意勾選框 | 0 個 |
  | 場次卡 | 390 寬一欄（350px）；1440 寬在月曆右側一欄 |
  | 送出列頂線 | 0px（只剩選填區底線） |
  | 「閱讀個資使用說明」 | 0 個（正式站沒有發布個資說明） |
  | 橫向溢出、pageerror | 兩種寬度都是 0 |

- **部署後待園方**：預約文案還沒有個資使用說明，表單與頁尾都沒有入口。補登仍要人員勾選「已向家長說明」，要不要一起拿掉待決定。

## 2026-10-02 預約頁 UI／UX 優化：日期月曆、確認預約摘要、選校卡標參觀方式（main CI 部署）

使用者要求把 PR #23（`feature/visit-ux-20261002`）併入 main 並部署。

- **合併**：GitHub merge commit `c01fb24`。
  - 內容：`a6753a2` 預約頁與管理頁改版；`0399fff` 同步 main（招生入學）；`ecd6080` 招生入學 stack 測試改用月曆；`8ab3a4b` README 驗證紀錄。
  - 只動 `web/` 與 stack 測試，沒有 migration、沒有後端程式改動。
- **CI**：run 37003438291 的 Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（10-02 19:52–20:45 台灣時間）。它排在前一次部署（37001162130）之後才開始。
- **正式 `release.json`**：base commit `c01fb24e0ef9186629edf300efe6afaa9d132141`，snapshot `e8f415915165bec7ac584d0a066374ec594f2c4e76758bdc82fc5c7be2cf8dbb`，created 10-02 20:42 台灣時間。
- **線上驗證**：Playwright Chromium，1440×900 與 390×844。非 GET 請求一律擋下（只擋到 `POST /api/telemetry`），沒有送出預約。

  | 項目 | 結果 |
  |---|---|
  | `/visit` 選校卡 | 義華「可線上預約」，其他四校「來電洽詢」；眉標「預約校園參觀」 |
  | `/visit` 第一屏 | 步驟列頂端 1440 寬 671px、390 寬 398px（部署前截圖量約 890px，正好在 1440×900 第一屏下緣） |
  | `/visit/yihua` 日期 | 月曆 20 個開放日，沒有 `select#visit-date`；選第一天出現 2 個場次 |
  | 送出列 | 「確認預約」，摘要「義華校 10 月 5 日（週一）・上午場 10:00–10:30」 |
  | Email 說明 | 「園所會用這個 Email 聯絡你；修改連結會顯示在預約完成頁。」（正式站 `parent_email_enabled` 為 false） |
  | `/visit/minghua` | 步驟第二格「參觀方式」 |
  | 橫向溢出、pageerror | 兩種寬度都是 0 |

- **未在線上驗證**：`/visit/manage` 改場次要真的預約連結，只在本機假 API 與 stack e2e 驗過。
- **部署後待園方**：後台「預約文案」的同意文字仍寫「送出需求後，仍須由園方確認參觀時間」，和自選場次矛盾，要發布新版。

## 2026-10-02 手機版第三輪優化：分校線稿墨線版、首頁 CLS、關於頁卡紙（main CI 部署）

使用者要求把 PR #20（`feature/mobile-ux-20261002`）併入 main 並部署。

- **合併**：GitHub merge commit `f520031`。內容：
  - `622d192`：五校線稿小圖改透明底墨線版。
  - `f75bfd7`：手機版第三輪審查修正。
  - `31e4482`：同步 main（#19 SEO）。
  - 沒有 migration、沒有後端程式改動。
- **CI**：run 36998071531 的 Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（10-02 18:54–19:18 台灣時間）。
- **正式 `release.json`**：base commit `f520031099017c92782fe0fe59b46371e9d016ae`，snapshot `e7fa236a438a7e0a43382f1b646ec5c8a81346f62b799bb22a6dd190f3dab1e2`，created 10-02 19:15 台灣時間。
- **線上驗證**：Playwright Chromium，非 GET 請求一律擋下（只擋到 `POST /api/telemetry`）。

  | 項目 | 結果 |
  |---|---|
  | 首頁分校分頁線稿 | 五張都是 `-ink` 墨線版（390 寬 240w、1440 寬 160w），`mix-blend-mode:normal`、無 filter |
  | 環境頁五校分頁 | 五張都是 `-ink`，無混合模式 |
  | 首頁捲完 CLS | 390 寬 0.0014、1440 寬 0.0005（部署前 390 寬實測 0.29，全來自拍立得畫布） |
  | 關於頁卡紙與舞台 | 844×390、768×1024 卡紙頂端都在舞台內（距離 13–22px），390 與 1440 跟部署前相同 |
  | 「拉拉看」紙條字色 | `rgb(17, 42, 33)`（`--ink`） |
  | `/news` 麵包屑「首頁」 | 透明偽元素左右各補 8px（28→44） |
  | 12 頁 × 390／1440 | 全部 200，沒有水平溢出、沒有 pageerror |

- **之後的部署**：部署完成前，另一個 session 已把招生入學併入 main（`71820a4`），並同步了本次修正（`2eafc1b`）。那次 CI（run 36999602663）會再部署一次，招生入學的說明見下節；本次改動的檔案在 `2eafc1b` 與 `f520031` 相同。
- **未驗證**：iPhone Safari 實機的方塊底，本機只有 Chromium。

## 招生入學（2026-10-02 已部署 `2eafc1b`，後續修正隨 `a2ed829` 上線；原規劃開關關閉，10-04 實測正式站已開，見頂部紀錄）

`feature/admissions-20261001`：後台「招生入學」，階段 A（後端與轉移契約）、B（後台畫面）、C（統計、五校比較、stack e2e）。2026-10-02 使用者要求併入 main 並部署（合併提交 `71820a4`，同步 main 後 `2eafc1b`）；正式站**開關仍關閉**。規格 `docs/specs/2026-09-30-website-admissions-design.md`。

- **開關** `WEBSITE_ADMISSIONS_ENABLED`（api，預設 `false`）。關閉時：後台側欄與側欄搜尋不列「招生入學」（`/auth/me` 的 `features.admissions`）；`/api/website/v1/admin/admissions/*`（含 `stats`、`compare`、`no-deposit-records`）不掛路由、一律 404，後台「招生入學」頁顯示「招生入學尚未啟用」；預約「標記已到場」照常，但不建招生訪視；保存政策的招生類別照常顯示（沒資料就是 0 筆）。
- **規格 §15 Q1 裁定前不可在正式站開啟**：預約同意書是否涵蓋參觀後的招生聯繫與紀錄、招生訪視保存幾天。同意文字建議跟家長自選場次改版的同意文字同一次改。
- **開啟方式**：Q1 裁定、同意文字改版發布後，先在保存政策設好招生訪視天數（預設空白＝不自動清理，業主裁定天數後由總管理者設定），再到 Railway api 服務 Variables 設 `WEBSITE_ADMISSIONS_ENABLED=true` 並重新部署 api（設定在啟動時讀、路由在建立 app 時決定，只改變數不重啟不會生效）。
  - 2026-10-04 起官網預約已不勾選同意，Q1 改由隱私權政策告知。擬稿與順序見 `docs/specs/2026-10-04-admissions-follow-up-design.md` 附錄 A：① 後台「隱私權政策」換上附錄 A.2 的三處、補完其他【待確認】後發布；② （選做）預約文案的個資使用說明加一段；③ 保存政策「招生訪視」設 730 天（建議值）；④ 才打開開關。
- **參觀後追蹤（`feature/admissions-follow-up-20261004`，10-04 隨 main `bd22112` 部署，見頂部紀錄）**：migration `b8e3f1a6c4d7`（接 `d2b7f4c9e1a3`）只在 `recruitment_visits` 加三個可空欄位與一個 CHECK、新增 `recruitment_contact_logs`，不改寫既有資料，可隨程式上線；開關關著時一樣不會有資料。開啟後已到場的新案件只帶負責人，不自動排聯絡。
- **舊的已到場預約不會自動補建**：開啟後，關閉期間（或本功能上線前）已到場的預約會列在後台「招生入學 → 官網預約」下方「已到場但沒有招生訪視」，逐筆按「建立招生訪視」。
- **權限不用改帳號**：新增 `admissions.read／write／convert`，預設總管理者、分校管理者全有，接待人員有 read／write（規格 Q2 未回覆照預設）；內容編輯、唯讀沒有。
- **Migration `4a7e2c9d1b63`**（`backend/migrations/versions/4a7e2c9d1b63_admissions.py`，接在 `c7d2e9f4a1b8`〔家長自選場次〕之後）：新建 `recruitment_visits`、`recruitment_event_log`、`grade_intake_targets` 三張表，`retention_policies` 加可為 NULL 的 `admissions_days` 與 CHECK；不改寫既有資料，可以安全隨程式上線（API 啟動時自動 upgrade），開關關著時三張表維持空的。和家長自選場次一起上線時，那一支改寫資料的 migration 仍要先備份。合併前 rebase 到 main、重跑 `npm run contract:generate`，並用 `alembic heads` 確認只有一個 head。
- 端到端測試（`tests/stack/start-api.sh`）設 `WEBSITE_ADMISSIONS_ENABLED=true`；pytest 的測試設定（`backend/tests/conftest.py`）也預設開啟。

上線後唯讀檢查：
- `/api/website/v1/health` 200。
- 開關關著時，`/admin/admissions/*` 一律 404、後台頁面顯示尚未啟用。
- 開關開啟後，總管理者開 `/admin/admissions?tab=stats`，沒有資料時寫原因、不報錯。
- `GET /api/website/v1/admin/admissions/compare?school_year=115`（換成當時的學年；不帶 `semester`＝件數算整學年、名額剩餘用上學期，回應 `seat_semester: 1`）回物件，`rows` 有五列。

### 2026-10-02 部署紀錄（main `2eafc1b`）

- **合併**：整合分支 `merge/admissions-20261002` 從 origin/main `6270d3c` 開出，`--no-ff` 併入招生分支（`71820a4`，衝突只在 README.md、deploy/README.md 兩份文件，兩邊段落都保留）；推送前 main 被推進到 `f520031`（手機版第三輪修正、五校線稿、預約測試星期），再同步一次（`2eafc1b`，衝突只在 README.md）。alembic 單一 head `4a7e2c9d1b63`。
- **推送前本機驗證**（`2eafc1b`，Node 22）：`contract:check` 一致；web typecheck 0 錯 0 WARN、web vitest 720 passed；後端 `test_booking_consent_readiness.py`＋`test_admissions_stats.py` 46 passed（`71820a4` 時另跑招生全部測試檔＋預約 196 passed）；`e2e:build` 成功、stack e2e 整套 68 passed。admin 在合併中沒有變動，沿用招生分支 886 passed。
- **CI**：run 36999602663 的 Backend／PostgreSQL／contracts、E2E／Playwright、Frontend web／admin、Deploy Railway production 全部 success（2026-10-02 19:11–19:47 台灣時間；Backend 19:18–19:42）。
- **正式 `release.json`**：base commit `2eafc1b`，created `2026-10-02T11:43:34Z`。
- **migration**：api 部署 log「Running upgrade c7d2e9f4a1b8 -> 4a7e2c9d1b63」、「Database schema ready: 4a7e2c9d1b63」。只新增表與欄位，照 `deploy/CICD.md` 不需事先備份。
- **線上唯讀檢查**：`/api/website/v1/health` 200；`/api/website/v1/admin/admissions/options` 404（開關關閉、路由未掛）、`/api/website/v1/admin/visit-requests` 401（對照：路由有掛）；後台 bundle 有 `AdmissionsView` chunk。
- **未做**：正式站沒有登入看畫面（開關關閉時頁面只會顯示尚未啟用）；Safari／iOS 實機。
- **之後的修正**：`feature/admissions-followups-20261002`（頁首學年 +3…−2、統計子分頁 `sub` 進網址、390px 名額欄寬、開關關閉時側欄不顯示招生入學、五校比較件數跟頁首學期）隨 `a2ed829` 上線，紀錄見下一段。

### 2026-10-02 後續修正部署紀錄（推送 `ac79a03`，隨 main `a2ed829` 部署）

使用者裁定 1A–5A 並要求做完一起推 main。
- **內容**：`e572fb3`（頁首學年選項 +3…−2；統計子分頁寫進網址 `sub`，未預繳名單「查看」後上一頁回到名單）、`7053d5f`（390px 名額規劃「計畫名額」欄 min-width 152，不再截出省略號）、`b246839`（`/auth/me` 與登入回應帶 `features.admissions`，開關關閉時側欄與側欄搜尋不列「招生入學」，直接開網址仍到「尚未啟用」頁）、`978004f`（`/compare` 的 `semester` 選填：不帶時件數算整學年、名額剩餘用上學期，回應多 `seat_semester`；說明句依回應組）、`3c76cee`（README）。沒有 migration。
- **推送前本機驗證**：`3c76cee` 時 `contract:check` 一致、admin typecheck 0、admin vitest 69 檔／897 passed、admin build 成功、後端 `test_admissions_*.py`＋`test_auth*.py`＋`test_permission*.py` 193 passed；同步 main `c01fb24`（預約頁 UI／UX）後 `adad9cd`：web typecheck 0 錯 0 WARN、web vitest 732 passed、`e2e:build` 成功、stack e2e 整套 68 passed（`E2E_DB_NAME=ivy_website_e2e_test_admfollow`、埠 8741／3741，因 8731 被另一個 session 占用）。再同步只改 `deploy/README.md` 的 `182ee2e` 後推 `ac79a03`。
- **CI**：`ac79a03` 的 run 37009424665 排隊時被後到的 run 取代（main 不取消進行中、只保留最新排隊）；`c893b4c`（另一個 session，含 `ac79a03`）的 run 37011280568 Backend 在「Install uv and media test dependency」異常花 13.8 分、pytest 23 分，撞 `timeout-minutes: 30` 被取消（pytest 62% 時零失敗），Deploy 略過；`a2ed829`（含 `ac79a03`）的 run 37015343286 全部 success（Backend 13:47–14:12 UTC，Deploy 14:12–14:16 UTC）。
- **正式 `release.json`**：base commit `a2ed829`，created `2026-10-02T14:12:45Z`。
- **線上唯讀檢查**：health 200；`/api/website/v1/admin/admissions/compare?school_year=115` 404（開關關閉）；後台 bundle：`AdmissionsView` chunk 有「同名額規劃」、`seat_semester`、`[3,2,1,0,-1,-2]`、計畫名額欄 `152`、`nodeposit` 子分頁網址；`auth` chunk 有 `features`。
- **未做**：正式站沒登入看側欄（要帳號；以 bundle 確認）；開關開啟後的 `/compare` 實際回應。
- **提醒**：後端 pytest 在 CI 約 23 分，`timeout-minutes: 30` 只剩約 7 分餘裕，安裝步驟一慢就逾時；可考慮放寬到 45 或拆分。

## 2026-10-01 品質檢查後續：書籤對比、點擊範圍、後台確認率與流量說明（main CI 部署）

使用者要求把 `fix/report-followups-20261001` 併入 main 並部署。分支從 `origin/main` `b216133` 開出，所以這次是 fast-forward 推上 main。

- **提交**：`c5aaf04`（兩份報告與截圖）、`d97fe9a`（唯讀檢查腳本）、`2dea316`（web：書籤字色、點擊範圍）、`1ea1ce8`（admin：確認率、流量說明）、`6b76f11`（README／DESIGN 紀錄）。沒有 migration，也沒有 API 或 schema 變更，所以部署前不需要備份正式庫。
- **CI**：run 36866196528 的 Frontend web／admin、E2E、Backend／PostgreSQL／contracts、Deploy Railway production 全部 success（10-01 21:05–21:29 台灣時間）。
- **正式 `release.json`**：base commit `6b76f112adfbbf748874a9979db8b6273879eeaf`，snapshot `e4d4324181107dc9b04ad2c8c537db541d35fde410c1dc743a13c8f4e5f1e8a8`，created 10-01 21:25 台灣時間。
- **線上驗證**：所有檢查都只發 GET，非 GET 請求一律擋下。

  | 項目 | 結果 |
  |---|---|
  | `/about` 五校書籤對比（390、1440 寬） | 仁武 5.22:1，其餘 ≥10:1 |
  | 校區連結可點範圍 | 70×44 |
  | `/visit` 與 `/campuses/yihua` 麵包屑「首頁」可點範圍 | 44×44（桌機 44×48），「五所校園」點擊不受影響 |
  | 後台 `AnalyticsView` chunk | 有「不計確認率」與「2026/09/30 起也計入」，沒有舊的「還沒有計入」 |
  | `scripts/audit-public-site.mjs routes` | 36 組 HTTP 200，沒有溢出、破圖或 pageerror |

- **本機驗證**（Node 22.23.2）：

  | 項目 | 結果 |
  |---|---|
  | web typecheck | 通過 |
  | web vitest | 69 檔 689 項通過 |
  | admin typecheck | 通過 |
  | admin vitest | 54 檔 700 項通過 |
  | admin build | 成功 |

- **未做**：stack e2e 沒在本機跑。它的視覺基準只涵蓋後台的案件明細、預約方式、五校介紹、使用者、登入頁，而且 e2e 沒有碰到分析頁、關於頁或麵包屑；CI 的 E2E 是通過的。後台分析頁要登入才能看，所以線上只核對了 bundle 內容，沒有登入看畫面。Safari／iOS 實機也沒驗。

## 2026-10-01 全人教育 A2 六圈、移除操作鈕（web-only，已部署）

使用者定案採用 A2，保留全人教育左頁原樣，並要求移除「再看一次」按鈕及部署。右頁由紙轉盤換成六張透明圓片；進場播放一次，完成停住，沒有下方控制鈕。

- 僅部署 web：`f24d6e9b-cf09-4e5c-9fd6-7e4ecd88fe69`，Railway `SUCCESS`（2026-10-01 10:41 台灣時間）。
- 正式 `release.json` 已核對：snapshot `6100d899f5c94f68a6cdf12a26f486c349c599b18a0024259c67ed4b62eee40a`；base commit `392a41c6f52b1d12cd9a692e56e89e54d4df9dc4`。
- 基底從該 commit 重建，hash 與當時正式快照 `ed106ef4566b8b595bbb1847c48eeb73b5c9f59d0cf40d6d732eafcbdcadb9b0` 完全相同。只疊入 AboutContent／AboutWholePerson、about.css／tokens.css、about-popup.ts／about.spec.ts 六個檔案。
- API 維持 `544f5966-244f-43df-b87f-e2fd6042b86b`；Postgres 維持 `be22e502-02ad-41b3-8559-0ce90ae03043`。沒有 API 部署、migration、CMS 寫入或其他設定異動。
- 本機 Node 22：typecheck、65 檔 665 項單元測試、production build 全部通過。五種寬度左頁 DOM／尺寸／位置比對一致；無 JS、減少動態、離屏暫停與恢復通過。
- 線上 Playwright 1440／390px：左頁 DOM／元素尺寸／相對位置與部署前一致，右頁無按鈕、無橫向溢出、無 page error；一般動態播放一次後停止。公開唯讀 smoke：release、production/live API、CMS、首頁、about、五校頁及 admin 登入入口全部通過。
- 原始碼快照 `/private/tmp/ivy-website-whole-person-a2-release-20261001`；證據在工作目錄的 `output/railway-whole-person-a2-20261001/`；工作目錄 `/private/tmp/ivy-website-whole-person-a2-20261001`。Safari／iOS 實機未驗。
- **Git 狀態**：部署當時以核准的限定快照直接部署 web，尚未 commit／push／合併；`origin/main` 為 `392a41c`。本次依使用者要求將已上線的六檔差異與紀錄提交，供 main 整合；Git 同步與正式部署為不同步驟。可復原 patch 與交接：Desktop 工作區的 `design/whole-person-circles-20261001/integration-a2.patch`、`integration-a2.md`。

## 組成

web 以 Node 22 建置 Nuxt SSR 及 Vue admin，後台放在同源 `/admin/`，深層路由回傳後台入口，遺失的後台 assets 維持 404。`VITE_WEBSITE_ASSET_BASE` 在 build 時設為空字串，素材使用同源路徑。web 程序使用 `node` 非 root 使用者。

api 使用 Python 3.12、lockfile 依賴及 FastAPI 0.136.1。`/data` 掛 Railway volume，素材固定 `/data/media`；啟動程式確認掛載、設定素材目錄權限，降為 UID/GID 10001 並設定該帳號的家目錄後測試讀寫，再啟動 API。API 無公開 domain，由 web 的同源代理透過 Railway 私有網路連線。

## 環境變數

所有秘密只存 Railway Variables，不寫入 repo。API 的 `WEBSITE_DATABASE_URL` 使用新建 Postgres 服務的變數參照，以 `postgresql+asyncpg://` 開頭。

| 服務 | 設定 |
| --- | --- |
| web | `PORT=3000`、`NUXT_WEBSITE_ENV=production`、`NUXT_PUBLIC_CONTENT_MODE=live` |
| web | `NUXT_WEBSITE_API_INTERNAL_BASE=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:8000` |
| web | `NUXT_PUBLIC_SITE_ORIGIN=https://www.ivykidschool.com`、`NUXT_PUBLIC_INDEXING_ENABLED=true`（2026-11-11 正式網域切換並開放收錄；之前是 Railway 網址與 `false`） |
| web | `NUXT_REDIRECT_HOSTS`（選填，2026-11-11；列出的主機 301 到 `NUXT_PUBLIC_SITE_ORIGIN`，`/api/**`、`/release.json` 除外。2026-11-11 切換後仍未設＝不轉，預計各地 DNS 快取更新後設成 Railway 主機名；步驟見 `docs/website-admin/migration-checklist.md`） |
| api | `PORT=8000`、`WEBSITE_ENVIRONMENT=production`、`WEBSITE_ENABLE_FIXTURE=false`、`WEBSITE_INDEXING_ENABLED=false` |
| api | `WEBSITE_SESSION_SECRET`（隨機產生的秘密）與 `WEBSITE_DATABASE_URL`（Postgres 參照） |
| api | `WEBSITE_ADMIN_ORIGIN=https://www.ivykidschool.com`（2026-11-11 起；Google／LINE 的 `REDIRECT_URI` 同源） |
| api | `WEBSITE_ADMIN_EXTRA_ORIGINS`（選填，2026-11-11；網域移轉過渡期另外接受寫入的 origin，逗號分隔、production 必須 https。2026-11-11 起設為 `https://web-production-04caa.up.railway.app`，過渡期結束拿掉，見 `docs/website-admin/migration-checklist.md`） |
| api | `RAILWAY_RUN_UID=0`（僅供啟動準備）、`WEBSITE_MEDIA_ROOT=/data/media` |
| api | `WEBSITE_TRUSTED_CLIENT_IP_HEADER=x-website-client-ip`（預設值，見下方「公開端點限流」） |
| api | `WEBSITE_MEDIA_QUOTA_BYTES_PER_CAMPUS`（選填，預設 5 GiB；每校與共用素材各一份的原檔累計上限） |
| api | `WEBSITE_BACKGROUND_JOBS_INTERVAL_SECONDS`（選填，production 預設 60；0＝關閉 api 內建定期工作） |
| api | `WEBSITE_LINE_MESSAGING_CHANNEL_SECRET`、`WEBSITE_LINE_MESSAGING_ACCESS_TOKEN`（選填，兩個一起設才啟用 LINE 群組推播，見下方） |
| api | `WEBSITE_LINE_<校>_CHANNEL_SECRET`、`WEBSITE_LINE_<校>_ACCESS_TOKEN`（選填，2026-11-16，各校自己的官方帳號，家長 LINE 通知用；見頂部 11-16 段落） |
| api | `WEBSITE_LINE_TAG_ID`、`WEBSITE_LINE_CAPI_TOKEN`、`WEBSITE_LINE_CAPI_TEST`（選填，2026-11-16，到場與預繳回傳 LINE 廣告） |
| api | `WEBSITE_MEDIA_STORAGE`（`local`｜`s3`，預設 local）與 `WEBSITE_S3_*`（選填，見下方「素材改存 S3」） |
| api | `WEBSITE_VAPID_PUBLIC_KEY`／`WEBSITE_VAPID_PRIVATE_KEY`／`WEBSITE_VAPID_SUBJECT`（選填；後台手機通知 Web Push 的 VAPID 金鑰。**公鑰與私鑰要一起設才啟用**，SUBJECT 填後台網址（`https://…`）或 `mailto:` 信箱，沒設就沿用 `WEBSITE_ADMIN_ORIGIN`，建議三個一起設。用 `python -m app.cli generate-vapid-keys` 在終端機產生，印出的三行直接貼進 Railway api 的變數；**私鑰只放 Railway**，不進 repo、不貼進對話或文件。格式不對、公私鑰不配對或 subject 不合法時 API 拒絕啟動，錯誤訊息不含金鑰；見下方「後台手機通知」） |
| web | `NUXT_TRUSTED_PROXY_HOPS`（選填，預設 1；訪客與 web 之間的可信代理層數，見下方） |
| web | `NUXT_CLOUDFLARE_CLIENT_IP`（選填，預設 false，2026-11-12；www 改走 Cloudflare 代理時設 true：上一跳是 Cloudflare 節點才採信 `CF-Connecting-IP`，見上方「資安強化（2026-11-12）」） |
| web | `NUXT_CLIENT_IP_HEADER`（選填，預設空白，2026-11-12；**正式站設 `x-real-ip`**：Railway edge 前面多一層 CDN77，`X-Forwarded-For` 最後一段是 CDN 節點；`X-Real-IP` 由 Railway 覆寫成訪客本人。空白時照舊從 `X-Forwarded-For` 右邊取，見下方「訪客 IP 改採信 X-Real-IP」） |
| web | `NUXT_ADMIN_HOST`（選填，預設空白，2026-11-12；後台獨立子網域的主機名稱，例如 `admin.ivykidschool.com`。設了之後官網主機的 `/admin`、`/preview` 轉到這裡，後台與登入 API 只在這裡服務；啟用步驟見上方「資安強化（2026-11-12）」） |
| web | `NUXT_API_PROXY_TIMEOUT_SECONDS`（選填，預設 120，2026-11-12；代理到 API 時上游多久沒給回應標頭就回 504，素材串流上傳不套用）／`NUXT_MEDIA_IDLE_TIMEOUT_SECONDS`（選填，預設 120；素材下載的客戶端多久沒讀走資料就斷線） |
| api | `WEBSITE_AUDIT_CLIENT_INFO_RETENTION_DAYS`（選填，預設 365，30–3650，2026-11-12；操作紀錄的來源 IP 與裝置保留天數，超過由定期工作清成空白） |
| api | `WEBSITE_PUBLIC_ORIGIN`（選填，預設等於 `WEBSITE_ADMIN_ORIGIN`，2026-11-12；官網的 origin。家長信裡的改期與重新預約連結用它，家長頁的寫入也接受這個 Origin。後台搬到獨立子網域時才需要設） |
| api | `WEBSITE_SMTP_HOST`／`WEBSITE_SMTP_PORT`／`WEBSITE_SMTP_SECURITY`（`starttls`｜`ssl`，production 不允許 `none`）／`WEBSITE_SMTP_USERNAME`／`WEBSITE_SMTP_PASSWORD`／`WEBSITE_SMTP_FROM`（選填，設 HOST 就必填 FROM；不設定就只寫本機 sink 檔＋站內通知） |
| api | `WEBSITE_RESEND_API_KEY`／`WEBSITE_RESEND_FROM`（選填，2026-11-11；經 Resend 的 HTTPS API 寄信。兩個要一起設、和 `WEBSITE_SMTP_HOST` 只能擇一；寄件地址的網域要先在 Resend 驗證。步驟見「寄信：Resend」） |
| api | `WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON`／`WEBSITE_GOOGLE_SC_PROPERTY`（選填，預設空白＝關，2026-11-12；Google Search Console：服務帳戶金鑰整份 JSON，加上資源 `sc-domain:網域` 或 `https://網址/`。**兩個要同時設**，只設一個或 JSON 格式不對 api 拒絕啟動，錯誤訊息不含金鑰內容。JSON 只放 Railway，用 `railway variable set … --stdin` 從檔案讀入，見上方「Google Search Console 與 CrUX」） |
| api | `WEBSITE_CRUX_API_KEY`（選填，預設空白＝關，2026-11-12；CrUX（Chrome 真實使用者速度）的 GCP API key，限制成只能呼叫 Chrome UX Report API，只走 `X-Goog-Api-Key` 標頭；查的網站是 `WEBSITE_PUBLIC_ORIGIN`，沒設用 `WEBSITE_ADMIN_ORIGIN`） |
| api | `WEBSITE_GOOGLE_CLIENT_ID`／`WEBSITE_GOOGLE_CLIENT_SECRET`／`WEBSITE_GOOGLE_REDIRECT_URI`（選填，三項都留空就不顯示 Google 登入入口；redirect_uri 需與 `WEBSITE_ADMIN_ORIGIN` 同源） |
| api | `WEBSITE_LINE_CHANNEL_ID`／`WEBSITE_LINE_CHANNEL_SECRET`／`WEBSITE_LINE_REDIRECT_URI`（選填，員工「用 LINE 登入」，與上面的 LINE Messaging API 群組推播是不同的 LINE channel） |
| api | `WEBSITE_RETENTION_ALLOW_REAL_RUN`（選填，預設 false；同時控制手動個資清理與定期工作的自動清理，兩邊都要靠這個開關） |
| api | `WEBSITE_ADMISSIONS_ENABLED`（選填，預設 false；招生入學模組開關，規格 §15 Q1 裁定前不可開，見上方「招生入學（未部署）」。正式站實際是開的：2026-10-04 那次部署後與 2026-11-12 未登入打 `/admin/admissions/options` 都回 401；隱私權政策到 11-12 還沒發布，Q1 的告知仍欠著） |
| api | `WEBSITE_GEO_AUTO_SYNC`（預設 false）／`WEBSITE_GEO_DOORPLATE_URL`／`WEBSITE_GEO_KINDERGARTENS_URL`／`WEBSITE_GEO_KINDERGARTENS_REGISTRY_URL`／`WEBSITE_GEO_BABYCARE_URL`／`WEBSITE_GEO_SYNC_CHECK_SECONDS`（86400）（皆選填；招生區域分析的公開門牌、幼兒園與托嬰資料同步，開之前先看上方「公開地理資料同步（招生區域分析）」） |
| api | `WEBSITE_MEDIA_MAX_IMAGE_MB`（預設 15）／`WEBSITE_MEDIA_MAX_VIDEO_MB`（預設 150）／`WEBSITE_MEDIA_PURGE_DELAY_DAYS`（預設 7，待清理素材保留幾天才真的刪檔） |
| web | `NUXT_MEDIA_MAX_UPLOAD_MB`（選填，預設 150；請設成上面兩個 MEDIA_MAX 較大的值，否則後台大檔上傳會先被 web 代理擋掉） |
| web | `NUXT_ERROR_REPORTS_ENABLED`（選填，預設 production 開、其他環境關；官網與後台前端錯誤回報的開關，設 `false` 即停止收錄，伺服器直接回 204，見下方「前端錯誤回報與外部存活監測」） |
| web | `NUXT_PUBLIC_GA_MEASUREMENT_ID`（選填，預設空白＝關，2026-11-12；GA4 評估 ID，格式 `G-` 加大寫英數，例如 `G-ABC123DEF4`，格式不符視同未設定。執行期變數，改了重新部署即生效；先發布隱私權政策再設，見上方「GA4 與 Meta Pixel」） |
| web | `NUXT_PUBLIC_META_PIXEL_ID`（選填，預設空白＝關，2026-11-12；Meta Pixel ID，純數字，格式不符視同未設定。可沿用舊站 ivykids.tw 的 Pixel，由使用者決定；步驟同上） |
| api | 2026-09-29 起 production 啟動硬性檢查：`WEBSITE_ENVIRONMENT` 必須有值；`WEBSITE_ADMIN_ORIGIN` 必須是不含路徑的 `https://` 網址；`WEBSITE_SESSION_SECRET` 不得含 `change-me`／`changeme`／`change_me`／`example`／`placeholder`。任一不符 API 拒絕啟動，見下方「2026-09-29 資安稽核修正」 |
| api | `WEBSITE_MIGRATION_DATABASE_URL`（選填；schema owner 連線，只給 alembic 與啟動時的 schema 核對用，設定後 `WEBSITE_DATABASE_URL` 可改成只有 DML 權限的角色） |
| api | `WEBSITE_DB_POOL_SIZE`（10）／`WEBSITE_DB_MAX_OVERFLOW`（10）／`WEBSITE_DB_POOL_TIMEOUT_SECONDS`（10）／`WEBSITE_DB_LOCK_TIMEOUT_MS`（10000）／`WEBSITE_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`（300000，0＝不設）（皆選填） |
| api | `WEBSITE_TURNSTILE_SITE_KEY`／`WEBSITE_TURNSTILE_SECRET_KEY`（選填，兩個一起設才啟用公開預約的 Cloudflare Turnstile；site key 經公開預約設定 API 給官網，web 不必另設。2026-11-12 下午正式站已設（widget「常春藤官網預約」在使用者的 Cloudflare 帳號，Managed、hostname `ivykidschool.com`＋Railway 網址），隱私權政策初稿第 4、6 段同日加回；**關掉 Turnstile 時要把政策裡這兩句拿掉並重新發布**，見 `docs/specs/2026-10-03-privacy-policy-page-design.md` 第 8 節末） |
| api | `WEBSITE_SESSION_IDLE_MINUTES`（120）、`WEBSITE_BOOKING_SLOT_HOLDS_PER_SOURCE_PER_DAY`（5）、`WEBSITE_BOOKING_SUBMISSIONS_PER_CAMPUS_PER_HOUR`（30）、`WEBSITE_TELEMETRY_GLOBAL_PER_MINUTE`（600）／`_DAILY_CAP`（20000）、`WEBSITE_ANALYTICS_CLICKS_GLOBAL_PER_MINUTE`（120）／`_DAILY_CAP`（5000）（皆選填） |

### 公開端點限流與訪客 IP（2026-09-22）

公開 API 一律經 web 的同源代理透過私有網路連進 api，所以 api 看到的
`request.client.host` 恆為代理的位址。限流若直接綁這個值，全站訪客會共用
同一個桶，正常流量就會互相擠掉（analytics 的 CTA 點擊原本就是這樣被靜默
丟棄的）。

api 改成優先採信 `WEBSITE_TRUSTED_CLIENT_IP_HEADER` 指定的 header，
`web/server/routes/api/website/v1/[...].ts` 則把訪客 IP 放進去，並**顯式
覆寫**該 header（不覆寫的話任何人都能自己帶一個來偽造訪客身分）。

**2026-11-12 起正式站改採信 `X-Real-IP`（`NUXT_CLIENT_IP_HEADER=x-real-ip`）**，下面「從右邊數層數」只在沒設這個變數時使用；原因與實測見頂部同日「訪客 IP 改採信 X-Real-IP」。

2026-09-24 起訪客 IP 由 `web/server/utils/client-ip.ts` 取得：從
`X-Forwarded-For` **右邊**數 `NUXT_TRUSTED_PROXY_HOPS` 層（Railway edge
一層，預設 1），不是最左段——最左段是訪客自己能填的，原本用
`getRequestIP(event, { xForwardedFor: true })` 取第一段，換一個值就換一個
限流桶。前面多加一層 CDN／反向代理時要把層數調成實際值。

同日另加本文上限：web 代理只轉送有 `Content-Length` 的本文（素材上傳 205 MB、
其他 1 MB，超過 413、chunked 沒有長度 411），素材上傳改串流轉送；api 端
`BodySizeLimitMiddleware` 在解析前再擋一次，素材上傳路徑先驗證後台 session。

限流另外刻意設計成不會因為這層設定失準就誤傷正常流量：

- 公開送單以「校區＋手機號碼」為主要限流鍵（10 分鐘 5 次），完全不依賴
  代理設定；來源桶放寬到 10 分鐘 60 次，只擋單一來源換號碼狂灌。
- 後台登入的帳號桶只在密碼錯誤時累計，且正確密碼一律放行，任何人都無法
  用連續錯誤密碼把管理者鎖在門外；來源桶 5 分鐘 100 次。
  （2026-09-29 起改為：同帳號 5 分鐘錯 10 次就在驗密碼之前鎖住該帳號的密碼登入
  15 分鐘，正確密碼也擋，Google／LINE 登入不受影響，見上方「2026-09-29 資安稽核修正」。）

2026-09-24 起限流計數存在 PostgreSQL 的 `rate_limit_counters`（migration
`7f0680b2eb47`），不再放在各 process 記憶體：多個 uvicorn worker 或 api 副本共用
同一組上限，重新部署也不會歸零。key（手機、email、訪客 IP）以
`WEBSITE_SESSION_SECRET` 做 HMAC 後才存，不留明文；換 session secret 等於
所有限流計數歸零。過期的列由 api 內建背景工作清除（見下一節）。

**這個 header 只有在 api 不直接對外時才可信任**（目前 api 無公開 domain，
符合此前提）。若日後把 api 直接暴露到公網，必須先拿掉這個設定或改成解析
可信任的 `X-Forwarded-For` 尾段，否則任何人都能偽造訪客 IP 繞過限流。

2026-11-12 起 web 代理轉給 api 的請求標頭改成白名單（`web/server/utils/api-proxy.ts`）：
`X-Forwarded-*`、`Forwarded`、`X-Real-IP`、`Authorization` 等不再轉送，api 端日後就算
開了 uvicorn 的 proxy headers 也拿不到訪客自己填的值。後端新增要讀的標頭時，要一起加進
那份白名單（`web/tests/api-proxy.spec.ts` 有清單測試）。

### 前端錯誤回報與外部存活監測（2026-11-05）

**前端錯誤回報**：官網（`web/app/plugins/error-report.client.ts`）與後台（`admin/src/utils/errorReport.ts`，只在正式建置）的未處理 JS 錯誤，以及 API 的未處理例外（`backend/app/main.py` 的兩個 handler），依 fingerprint 分組存進 `error_groups` 表（migration `9d4e7a2c1f60`，只新增一張空表）。總管理者在後台「系統狀態」頁的「錯誤回報」區塊（`/admin/system-status#errors`）看、標為已處理；同一種錯誤再發生會自動回到未處理。過去 24 小時還有未處理錯誤時，系統狀態多一列「錯誤回報」顯示「要注意」，計入營運總覽的「系統狀態有 N 項要注意」。

- **路徑**：瀏覽器 → web `POST /api/client-errors`（來源檢查、本文上限 8192 bytes、白名單驗證、每來源每分鐘 20 筆／全站 300 筆）→ api `POST /api/website/v1/public/client-errors`（單一來源每分鐘 60 筆超過回 429、全站每日 5000 筆超過安靜丟棄）。瀏覽器不能直接打 api 的這支（web 代理回 404）。
- **不存個資**：不存 IP、cookie、帳號，也不存 query string 與 hash；頁面路徑只留 pathname；訊息與堆疊先在瀏覽器遮蔽（網址 query、Email、身分證、7 位以上數字、20 字以上的連續串），api 收到後再遮一次；API 例外另外套資料庫例外的遮蔽（和平台日誌共用同一份邏輯）。**不因 DNT／GPC 停用**（回報裡沒有識別資訊），隱私權政策初稿已補一句。
- **保存**：最後發生超過 90 天的錯誤組自動刪除（每個程序每天最多清一次）。
- **開關**：`NUXT_ERROR_REPORTS_ENABLED`（web，選填）。production 預設開；設 `false` 後伺服器直接回 204（執行期改變數即可，不用重建映像）。
- **回退**：舊版程式不認識 `error_groups`，表留著不影響；要停用只關開關即可。

**外部存活監測**：`.github/workflows/uptime.yml` 排程每 10 分鐘（GitHub 實際平均一天只跑約 3 次，2026-12-22 統計；要及時知道停機得靠 UptimeRobot）執行 `deploy/uptime_check.py`，從 GitHub 的機器打正式站，檢查首頁、`/api/website/v1/health`（status ok、environment production）、`/api/public-site`（有已發布內容，會讀資料庫）、`/admin/`；每項最多 3 次、間隔 20 秒（撐過部署重啟）、逾時 15 秒，失敗就用 `::error::` 註記並讓 workflow 失敗。User-Agent 固定 `ivy-website-uptime/1.0`，不帶帳號或 email。

- **通知**：workflow 失敗時 GitHub 寄失敗通知信給**最後修改排程（cron 那一行）的人**；對方的 GitHub 帳號通知設定要開 Actions 失敗通知（Settings → Notifications → Actions）。要換人，由新的人修改一次 `uptime.yml` 的 cron 並提交。
- **限制**：排程只在預設分支（main）執行，GitHub 負載高時會略過，實測大多數都被略過；公開 repo 連續 60 天沒有任何活動，GitHub 會自動停用排程（到 Actions 頁手動重新啟用）。這是外部的粗略監測，不取代 Railway 自己的 healthcheck。
- **改網址**：預設打正式站網址；要改打別的網址，在 repo 的 Settings → Secrets and variables → Actions → Variables 設 `UPTIME_BASE_URL`。也可以在 Actions 頁手動 Run workflow 立刻跑一次。
- **本機試跑**：`python3 deploy/uptime_check.py [網址]`（結束碼 0 全部正常、1 有項目失敗）。macOS 的 python.org 版 Python 沒裝憑證時四項都會報 `SSLCertVerificationError`（不是網站壞了），前面加 `SSL_CERT_FILE=/etc/ssl/cert.pem`；GitHub 的機器不受影響。

### 後台手機通知與加到主畫面（2026-11-05）

後台是 PWA（`admin/public/manifest.webmanifest`、`sw.js`）：老師把後台加到手機主畫面後，在「我的帳號」→「手機通知」按「開啟通知」，之後：

- 官網有人預約參觀（`visit_request_created`）時，涵蓋該校、能處理案件（`booking.handle`）的人手機會跳通知，點了開預約明細。內容只有校名與參觀時間，**不放家長姓名、電話、Email**（鎖定畫面看得到）。
- 網站出現新的錯誤（錯誤回報第一次出現的一組，或已處理後又發生）時，啟用中的總管理者會收到通知，點了開系統狀態頁的錯誤區塊。**全站 15 分鐘節流**：任何一組在 15 分鐘內推過，就不再推別組（部署出狀況時一次冒出幾十種錯誤，手機只響一次），被擋掉的那組不補推、仍在系統狀態頁。
- iPhone 一定要先在 Safari 按分享 →「加入主畫面」、從主畫面打開才能開啟通知（iOS 16.4 起的限制）。

**啟用步驟**（需要人在終端機做，agent 不替你設）：

1. 在 `backend/` 執行 `python -m app.cli generate-vapid-keys`，印出三行 `WEBSITE_VAPID_*`。
2. 把三行設到 Railway 的 api 服務變數，重新部署。公鑰與私鑰缺一個、或不配對，API 會拒絕啟動，所以兩個要一起設。
3. 到後台「系統狀態」看「手機推播」一列變成「正常」；再到「我的帳號」開啟通知、按「傳送測試通知」。

**運作細節**：

- 資料表 `push_subscriptions`（migration `b5e8f1c3a7d2`，連同 `error_groups.alerted_at` 一個可為 NULL 的欄位；新增空表與欄位，不改既有資料，上一版程式照常可用）。每台裝置一列、每人最多 10 台；回 404／410 或連續失敗 10 次的訂閱自動刪除。
- 伺服器只對推播服務的白名單位址送請求（`fcm.googleapis.com`、`updates.push.services.mozilla.com`、`web.push.apple.com`、`*.push.apple.com`、`*.notify.windows.com`，https、預設埠），訂閱時驗一次、送出前再驗一次，不跟隨轉址。API 與 log 都不回傳 endpoint 與金鑰。
- 推播失敗（任何原因）只記 warning，不影響站內通知、LINE、Email，也不讓整筆 outbox 重試。同一則新預約對同一人最多推一次（`notification_deliveries` 去重）。超過 24 小時的舊訊息不推。
- 出貨檢查：`/admin/sw.js`、`/admin/manifest.webmanifest` 回 `Cache-Control: no-cache`（每次重新驗證）；建置漏檔時這兩個與 `pwa-*.png` 回 404，不回 `index.html`。
- **回退**：拿掉 `WEBSITE_VAPID_*` 變數即停用（API 照常啟動、「手機推播」一列顯示未設定、「我的帳號」顯示「尚未開放」）；資料表與欄位留著不影響。要整批清掉訂閱：`DELETE FROM push_subscriptions`。換金鑰後，每台裝置要在「我的帳號」重新按「開啟通知」（舊訂閱綁在舊的公鑰上，畫面會自動當成還沒開啟）。

### 通知 worker 與逾期占位（2026-09-22）

`python -m app.cli process-notifications` 現在會**先**釋放逾期的時段占位
（規格 222：人工待確認的 slot 案件占位 24 小時，到期轉 cancelled、記
`hold_expired`、釋放名額並通知園方），再處理 outbox。這個指令需要由排程
定期呼叫；沒有排程的話逾期占位不會被標成 cancelled。

2026-09-24 起：釋放占位不再依賴寄信設定（未設定
`WEBSITE_NOTIFICATION_EMAIL_SINK_DIR` 時仍會釋放，只是不處理 outbox）；
容量計算本身也排除已到期的待確認占位，所以排程沒跑時名額也不會被卡住。

2026-09-24 起同一個指令也負責**排程發布**（到期才發布，執行前重新檢查排程人
權限、分校是否啟用、素材是否就緒），並可用 `WEBSITE_SMTP_*` 設定真實寄信
（細節見 `docs/website-admin/operations.md`）。本次改動沒有碰正式站設定；
正式站是否已有 cron 呼叫這個指令、是否要設 SMTP secret，需上線前在 Railway 確認。

**2026-09-24 起 api 自己定期跑這些工作**（`app/workers/maintenance.py`，production
預設每 60 秒一輪），不需要 Railway cron：repo 與部署設定裡從來沒有呼叫這個指令
的排程，排程發布與通知在正式站上其實都沒有動過。部署後確認
`/api/website/v1/health` 的 `background_jobs.enabled` 為 true、`last_completed_at`
有在更新。要關掉時設 `WEBSITE_BACKGROUND_JOBS_INTERVAL_SECONDS=0`。若 Railway
後台另外設過 cron 也無妨：同一時間只會有一輪（advisory lock），後到者跳過。
上線後第一輪會把累積在 outbox 的舊訊息處理掉：一律寫站內通知，但超過 24 小時的舊訊息
不寄信（`EXTERNAL_DELIVERY_STALE_AFTER`），不會一次把幾天前的通知寄給所有人。

### LINE 群組推播（2026-09-24）

參觀案件通知可以推到各校員工的 LINE 群組（LINE Notify 已停止服務，改用官方帳號
的 Messaging API）。migration `9b2b0ebc14ae` 新增 `line_groups`、`line_campus_targets`。
啟用步驟（全部在 LINE 與 Railway 後台操作，程式不會自己建任何東西）：

1. LINE Developers → 官方帳號的 Messaging API channel：取得 **Channel secret** 與
   **Channel access token（long-lived）**，存進 Railway api 的
   `WEBSITE_LINE_MESSAGING_CHANNEL_SECRET`、`WEBSITE_LINE_MESSAGING_ACCESS_TOKEN`。
   這是 Messaging API channel，與「用 LINE 登入」的 LINE Login channel 不同。
2. Webhook URL 設為 `https://<官網網域>/api/website/v1/line/webhook`（後台「LINE 通知」頁
   也會顯示），開啟 Use webhook。webhook 驗 `X-Line-Signature`，簽章不符一律 401。
3. LINE Official Account Manager：允許加入群組，關閉自動回應。
4. 把官方帳號拉進各校員工群組。
5. 後台「系統 → LINE 通知」按「產生驗證碼」，把驗證碼貼到要綁定的群組（10 分鐘內有效、
   只能用一次），回後台按「重新整理」，群組顯示「已驗證」後再替該校選群組 → 送測試訊息。
   2026-09-29 起未驗證的群組不能被選為新的推播目標（任何人都能把官方帳號拉進自己取名的
   群組）；修補前已綁定的群組照常推播，但建議找時間也貼一次驗證碼。

群組訊息 2026-11-16 起是卡片：類型、校區、參觀時段、家長稱呼與「開啟案件」按鈕（電話、Email、孩子資料不放；
手機通知預覽只有類型、校區與時段）。推播會用掉官方帳號的每月訊息則數（推到群組依群組人數計）；每則通知每個群組只推一次（`X-Line-Retry-Key` 與
`notification_deliveries` 去重）。webhook 只記錄群組 ID 與名稱，不存任何訊息內容。

### 素材改存 S3 相容物件儲存（2026-09-24 程式；**2026-11-13 正式站已切到 Cloudflare R2**，紀錄見上方同日段落）

切換前素材存在 api 的 Railway volume（`/data/media`）：檔案只在那一顆 volume 上，api 只能
單一實例，repo 裡也沒有備份機制。程式支援 S3 相容物件儲存（Cloudflare R2、AWS S3 等）：
`WEBSITE_MEDIA_STORAGE=s3` 時上傳、讀取、刪除都走 bucket，api 啟動不再要求 volume。
讀檔仍經 API 串流（網址、權限、快取標頭不變，Range 轉給儲存服務，iOS 影片可播）。

| 變數 | 說明 |
| --- | --- |
| `WEBSITE_S3_BUCKET` | bucket 名稱（建議私有，不要開公開存取） |
| `WEBSITE_S3_ENDPOINT_URL` | R2 為 `https://<account id>.r2.cloudflarestorage.com`；AWS S3 留空 |
| `WEBSITE_S3_REGION` | R2 填 `auto`；AWS 填 bucket 所在區域 |
| `WEBSITE_S3_ACCESS_KEY_ID`、`WEBSITE_S3_SECRET_ACCESS_KEY` | 只授權這個 bucket 讀寫的金鑰，存 Railway Variables |
| `WEBSITE_S3_PREFIX` | 選填，物件 key 前綴（例如 `media`） |

切換步驟（bucket 與金鑰由園方自己建，程式不會建任何外部服務）：

1. 先只設 `WEBSITE_S3_*`，**不要**設 `WEBSITE_MEDIA_STORAGE`，部署。此時仍讀寫 volume。
   `WEBSITE_S3_BUCKET`、`WEBSITE_S3_ACCESS_KEY_ID`、`WEBSITE_S3_SECRET_ACCESS_KEY` 三個**要在
   Railway 後台一次加完再 Deploy**：只設其中一兩個時 `Settings()` 驗證不過，api 掛著 volume
   會先停舊版，部署失敗就是停機（2026-11-13 發生過）。用 CLI 加 `--skip-deploys` 分次設也不安全，
   中途任何一次 main 部署都會吃到半套變數。
2. 預覽：`railway ssh --service api --environment production -- python -m app.cli media-copy-to-s3 --dry-run`
3. 複製：同上去掉 `--dry-run`。只讀 volume、只寫 bucket、不動 DB；bucket 已有同大小的檔案
   會跳過，可以重跑；上傳後核對大小，失敗的檔案列在最後且指令以非 0 結束。
4. 設 `WEBSITE_MEDIA_STORAGE=s3` 並重新部署；部署後**再跑一次第 3 步**，補上複製到切換
   之間新上傳的檔案。
5. 抽查官網圖片、影片與後台素材庫。volume 先保留一段時間當備份，確認無誤後再卸下。

## `feature/admin-gaps-20260925` 累積變更（尚未部署，2026-09-25／26）

此分支到 `84e9c41`（B10）為止已合併進 `main` 並部署（正式庫在 2026-09-25 已上線狀態那次同步升到 `c4d8e2f6a913`）；`84e9c41` 之後（B11–B14＋B15 這次文件同步）**尚未合併進 `main`、尚未部署**。之後部署這個分支或把它併回 `main` 時要注意：

- **Migration**：目前分支唯一 head 是 `de61f57ec77d`，從 `c4d8e2f6a913` 之後新增的 revision 全部只加欄位／新表／enum 值，皆有 `nullable`／`server_default` 或只新建表，可安全套用在有資料的正式庫；API 啟動時的 `alembic upgrade head` 會自動套用，不需手動介入。其中 `e5b1c7a9d402`（個資匯出逐人授權）會回填「目前啟用中的分校管理者」補上 `booking.export`；`31eb94190b1c` 會在正式站發布一版與官網現有文字相同的 `booking_content`（同意版本追蹤上線用）；其餘（例如 `a8c3e5f7b219` 樂觀鎖版本欄位、B09／B10 的素材封存與衍生檔欄位）都只加欄位，不回填或只回填衍生尺寸。
- **新環境變數**（見上方環境變數表）：`WEBSITE_SMTP_*`（真實寄信，選填）、`WEBSITE_GOOGLE_*`（後台 Google 登入，選填）、`WEBSITE_LINE_CHANNEL_ID`／`_SECRET`／`_REDIRECT_URI`（後台 LINE 登入，與群組推播是不同 channel）、`WEBSITE_RETENTION_ALLOW_REAL_RUN`（同時控制手動與定期自動清理）、`WEBSITE_MEDIA_MAX_IMAGE_MB`／`_MAX_VIDEO_MB`／`_PURGE_DELAY_DAYS`、`NUXT_MEDIA_MAX_UPLOAD_MB`。全部選填、留空時退回舊行為（不寄真實信、不顯示 Google 登入入口等），不會因為沒設定而報錯。
- **部署後要跑一次 `initialize-content`**（2026-10-08 註：FAQ 已整個拿掉，現在不會再建立 `shared_faq`，以下 FAQ 部分只是當時紀錄）：會建立並發布 `shared_faq`（全站共用常見問題），並把「目前發布版仍是原型匯入、之後沒有新版本」的各校常見問題改用共用題目（先加 `--dry-run` 確認影響範圍）；也會補上之前就存在但還沒發布過的內容項。
- **CI**：`website.yml` 新增 `e2e` job（`tests/stack/`，postgres service＋系統 Chrome），目前不在 `deploy` 的 `needs` 裡，不會擋部署；第一次在 GitHub runner 跑之前，建議先觀察幾次 feature 分支的結果。
- **Google／LINE 登入**：三個 `WEBSITE_GOOGLE_*` 都留空就不顯示 Google 登入入口；後台「我的帳號」可自行解除 Google 綁定。這些是選填功能，不影響現有帳密登入。
- 詳細清單、逐項驗證見 `docs/website-admin/acceptance.md` 底部「2026-09-25／26 小結」。

## 初次初始化

下列指令會寫資料庫，僅對已明確核准的新官網資料庫執行。2026-09-24 起 API 啟動時會自動 `alembic upgrade head`，第一行只在需要手動介入時用；CMS 初始化與管理員建立仍需另行執行。

```sh
railway ssh --service api --environment production -- python -m alembic upgrade head
# 2026-09-22 正式 head 為 8cf3e2b5a641，新增孩子／聯絡資料欄位。
# 前置 a1c4f7e92b30 含唯一索引、占位及通知去重；會封存重複 Email 帳號，
# 執行前先確認影響範圍。本次正式 runner 額外檢查零重複，否則停止。
railway ssh --service api --environment production -- python -m app.cli seed --dry-run
railway ssh --service api --environment production -- python -m app.cli initialize-content /app/content/site-fixture.json
railway ssh --service api --environment production -- python -m app.cli bootstrap-admin
```

`initialize-content` 驗證所有 payload 後，僅補 `latest_version=0` 的空白項目。重跑不覆蓋既有草稿、不多建版本。2026-10-12 起來源是官網用的 `web/server/data/site-fixture.json`（映像把它複製到 `/app/content/site-fixture.json`，所以上面的指令路徑不變；原本另有一份 `content/site-fixture.json`，已刪除），共初始化 21 筆：11 種共用內容、五校介紹、五校校園探索（FAQ 已於 2026-10-08 拿掉）。正式站早已初始化過，重跑只補還沒有版本的項目：明華、崇德、國際、仁武四校的校園探索以前讀舊 fixture 時是待補樣板、沒建過，現在會用 fixture 的真實場景建立並發布，內容與官網內建的相同。（以下為 2026-09 首次初始化當時的紀錄：共 20 筆，其他四校巡覽保留待補狀態，來源文案原樣保留，包含尚未改成正式用語的原型說明。）

**官網瀏覽量與速度上線步驟（2026-09-24）**：新增 migration `b7d2e4f1a903`（只建 `page_view_daily`、`web_vital_samples` 兩張表，不動既有資料）。（2026-09-24 更正：「schema 檢查擋下時正式站維持舊版」不成立。api 掛 volume，Railway 先停舊容器，檢查擋下就是停站；現已改為啟動時自動 upgrade。）

**home_news 上線步驟（2026-09-24）**：不需要 migration，但部署後要再跑一次上面的 `initialize-content`，才會建立並發布 `home_news`（只補這一筆，其餘 18 筆已有版本不會動）。沒跑之前官網仍顯示程式內建的示意消息，畫面與現在相同；跑完後由後台「首頁 → 最新消息與活動」編輯，示意說明清空後首頁才拿掉「示意內容」標示。

**admission_content 上線步驟（2026-09-24）**：不需要 migration。部署後再跑一次上面的 `initialize-content`，只會補建並發布 `admission_content` 這一筆（其餘已有版本不會動）。沒跑之前 `/admission` 顯示程式內建的同一份內容，畫面相同；跑完後由後台「全站與素材 → 入學資訊頁」編輯。頁面上方的提醒（「金額與補助依各校公告…」）在園方確認金額後可於後台清空。

初始五校預約維持 `paused`，搜尋索引關閉。通知寄送已支援真正的 SMTP adapter（見上方環境變數表的 `WEBSITE_SMTP_*`）；正式站要不要寄真實 email，由使用者決定要不要在 Railway api 設定這幾個變數——沒設定時 outbox 只寫站內通知，不會報錯也不會累積等日後補設定。

## 更新部署

先跑 web 型別／測試／build、admin build／測試及本次修改相關 backend 測試。上傳範圍只包含 `web/ admin/ backend/ content/ contracts/ deploy/ .dockerignore`，排除 `.env*`、本機依賴、快取與 `backend/var/`。不要把本機資料庫、素材或帳密交付檔上傳。

```sh
railway up <已檢查的程式快照目錄> --path-as-root --project d606df61-445a-4e65-9c5f-7e94a0766572 --environment production --service api --detach
railway up <同一份快照目錄> --path-as-root --project d606df61-445a-4e65-9c5f-7e94a0766572 --environment production --service web --detach
```

CLI 上傳部署包含工作目錄變更，不等於 Git commit 部署；記錄快照 SHA-256，並在快照內產生 `web/public/release.json` 供線上版本驗證。上線後需確認 Railway SUCCESS、API live health、CMS release、五校 SSR、後台登入及素材持久磁碟，而非僅看 build 成功。

## 2026-10-03 拿掉各校分校資訊頁（`feature/remove-campus-pages`，main CI 部署）

- main `26eb29d`（拿掉分校頁）＋`27b2fa2`（併發測試場次日期改台北日期）；部署 run 37080768171。第一次 Backend job 紅（`test_booking_concurrency` 在 UTC 跑、台北已跨日時差一天，Deploy 被跳過），改測試後 Frontend（admin）的 `ux20260928E`「刪除場景」偶發失敗，重跑失敗 job 後全綠、Deploy Railway production success。
- 未執行 migration、未寫入業務資料。
- 線上核對（唯讀）：`/`、`/about`、`/environment`、`/visit`、`/visit/yihua`、`/admin/login`、`/api/website/v1/health`、`/sitemap.xml` 皆 200；`/campuses/yihua`、`/campuses/renwu`、不存在的校區皆 301 轉 `/`；首頁 HTML 沒有 `/campuses` 連結，JSON-LD 只有 EducationalOrganization 與 WebSite。未做瀏覽器檢查。
- 後台分校簡介、常見問題、環境導覽、預約橫幅文案仍可編輯，但公開站已沒有頁面顯示。

## 家長自選場次（上線前草稿；10-01 已部署 main `b216133`，下列人工步驟仍適用）

**2026-10-16 補註**：上線當天只有義華開放場次、其他四校顯示「即將開放」；文末「送單兩則通知」已在 2026-10-04 改成一則（`bdab2ec`，見上方紀錄）。

`feature/parent-self-booking-20260930`：官網預約只剩自選場次、送出即預約成功。2026-10-01 已隨 main `b216133` 上線（10-16 補註）。規格 `docs/specs/2026-09-30-parent-self-booking-design.md` §7。

上線前人工步驟：
1. **寄信帳號**：Railway api 設 `WEBSITE_SMTP_HOST／PORT／SECURITY／USERNAME／PASSWORD／FROM`（Gmail／Google Workspace 應用程式密碼最省事；用學校網域寄件要先設 SPF／DKIM）。不設也能上線，家長只在畫面上看到修改連結（`parent_email_enabled=false`）。
2. **各校設定場次**：上線後各校到後台「參觀場次」按「套用常用場次」→ 調整 →「儲存並開放線上預約」。上線時沒設場次的校先顯示暫停；上線前若已有每週規則，migration 會直接切成自選場次。
3. **同意文字**：確認各校已發布的預約同意文字提到 Email 用於寄送預約確認與修改連結（參觀後的招生用途寫法由業主裁定）。
4. 依備份閘門備份正式 DB（改寫資料的 migration）；用 `railway` MCP 或使用者自己的終端機執行，不要在 auto 模式跑 railway ssh。
5. **web 與 api 必須同一次上線**：舊官網表單送出會先收到 422（缺 `slot_id`／`email`）或 `BOOKING_CONFIG_CHANGED`。
6. 更換 `WEBSITE_SESSION_SECRET`：已發出的修改連結仍可用到到期，但系統無法再重算（重送、寄信拿不到連結），園方可按「重新產生連結並寄出」。
7. 家長端每案每日上限：改期 5 次、改資料 10 次；每個來源 24 小時最多占 5 個場次名額（`WEBSITE_BOOKING_SLOT_HOLDS_PER_SOURCE_PER_DAY`）。

上線前用 SQL **唯讀**查兩件事：(1) 哪些 inquiry 校已有每週規則或未來場次（預先確認 migration 會把五校各切成 slots 或 paused）；(2) 未來、`closed_source IS NULL` 的已關閉場次上有沒有 confirmed 案件（這些不再列入待人工處理）。

上線後唯讀檢查：對五校 `GET /api/website/v1/public/booking-config/{yihua,minghua,chongde,international,renwu}`，看 `mode` 與 `parent_email_enabled` 是否符合預期；smoke 逾時先查 `release.json` 與 railway http log。

待業主決定：每筆官網預約同時通知園方「新的參觀需求」與「參觀預約已確認」兩則（LINE 群組一筆兩則推播），要不要合併成一則。

合併前：origin/main 已前進（審查時為 392a41c，動到 `contracts/openapi.json` 與 `operations/routes.py`），先 rebase 並重跑 `npm run contract:generate` 與後端全套。**本節只是草稿，部署後才補部署紀錄。**

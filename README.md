## 2026-12-16 成效統計與參觀預約：四個會讓人看錯的標示（`fix/analytics-labels-20261216`，未部署）

使用者貼來一份成效統計／招生統計的口徑檢查報告，要我看看，再要求「幫我處理」。對正式版程式（`772d1eea`）逐條查過，挑出四個會讓人看錯的地方修掉；只動後台畫面與說明，後端與統計口徑沒變。報告裡的新增指標、第一屏重排與共用指標定義層沒做（28 天只有 4 件官網預約，新比率的分母都不到 20）。

- **「預約表單卡在哪一步」不再標「流失最多」**：各步只看同一次造訪有沒有做過，不看先後、也不分校；預約方式不是自選場次的校區（LINE、電話洽詢、外部預約網站、暫停預約）一定停在「選好校區」，差額最大那一步標成「流失最多」會被讀成義華選日期有問題。保留「比上一步少 N 次」，表下面直接寫出這件事，說明補上「比上一步少不是在那一步離開的造訪數」（`ContentInterestPanel.vue`）。
- **「造訪」說明的原因寫錯**：原本說次數比「瀏覽與速度」少是因為「不要追蹤」，但兩邊都走同一個 `statsAllowed`。改寫成實際原因：這裡的瀏覽在離開那一頁時才回報，沒送出就沒有紀錄。
- **裝置篩選的範圍**：選了只看手機或電腦時，「各校的興趣與預約」的「實際預約」欄名與 CSV 欄名加「（不分裝置）」；同一分類的「家長什麼時候按電話、LINE」開頭那句、「網站來源」的涵蓋範圍也寫明不分裝置（`AnalyticsView.vue` 傳 `deviceFiltered`）。
- **招生統計 → 參觀預約的「預約流程」不再算取消率**：流程是事件次數，排除不掉標成測試或重複的預約（例：義華開站至今流程寫取消率 20%，「預約結果」同一批案件是 0%）。漏斗的「已取消」與「依來源」表、手機小卡、CSV 都只寫次數，說明指向「預約結果」的取消率（`BookingStatsPane.vue`）。

**順帶修兩個會讓每個分支 CI 都紅的問題**（和上面四項無關）：
- 後端 `test_cookie_features_20261116.py` 的 OpenAI 點擊代碼樣本時間戳固定在 2026-11-16，程式只收 30 天內的，12-16 起過期；走真 API 的那一條改用現在時間。
- web 的 semver 7.8.5 → 7.8.6（GHSA-rfgr-cjwv-66j6，12-15 發布、沒撤回），只動 lockfile。

另開 issue 記「預繳率」三處名稱相同、分母不同（頻率×嚴重＝4，只記不改；招生統計那邊沿用園務名稱是 11-20 的裁定）。

驗證：admin `npm run typecheck` 過；改到的五個測試檔 119 項全過；admin 全套結果見 PR 說明。

## 2026-12-08 bug 審查與修正：11-26 全專案審查之後的改動（PR #170，已部署 main `90e5af11`，紀錄見 `deploy/README.md`）

使用者要求「看看有沒有 bugs」，再要求「都幫我處理」。範圍是 11-26 全專案審查（`6c185aa`）之後約 244 個檔的改動。審查結果是 0 high、6 medium、1 條在還沒開的 LIFF、10 條 low，全部修了。每一條都先寫會失敗的測試，再修到通過。

**已上線的功能**
- 營運總覽「草稿尚未公開」：草稿 4 項以內時，逐項清單下面又多列一排不帶校區的種類連結。原因是 `v-else` 接到「顯示全部」鈕上（`DashboardView.vue`）。
- Passkey 登入不算「最後登入」，90 天後被標成久未登入（`audit_service.SUCCESSFUL_LOGIN_ACTIONS`）。另外，匿名用亂打的憑證編號就能寫入登入失敗稽核，改成比照密碼登入，不替不存在的對象寫（`passkey.py`）。
- 使用者頁不認得 Passkey。只登記 Passkey 的人沒有「解除綁定並登出」，重設密碼前也不說會清掉 Passkey。三處改看 `passkey_count`，說明照實際有的寫（`labels.clearableLoginsText`）。
- 廣告名單：
  - 同步中斷超過一天後補進來的名單，原本全部直接記成已通知；「24 小時內才通知」改看抓進來的時間。第一次同步照舊不通知舊名單。
  - 保存天數設得比 90 短時，清掉的名單會被下一輪同步寫回，現在不再寫回（`meta_leads/sync.py`）。
- Meta 廣告花費：成功過一次後只重抓最近 35 天，權杖過期太久才換會留下缺口。改成從上次成功那天往前 35 天補抓，最多 400 天（`meta_ads/sync.sync_window`）。
- 廣告名單與 Meta 活動的「立即同步」等 Meta 時握著資料庫連線，改成先放掉（同 11-26 修過的 Facebook 路由）。

**還沒開的功能（LIFF、通知型訊息、圖文選單）**
- 在 LINE 裡預約就綁定，但家長不一定加了好友。沒留 Email、這校又開了通知型訊息時，送出前查一次好友狀態：
  - 確定不是好友：改送通知型訊息，不推 LINE。
  - 是好友或查不到：照舊推 LINE。
  - 同一則通知兩種只送一種（`notifications/service.py`；規格 `2026-11-28-line-apis-design.md` §9）。
- 圖文選單：
  - 停用時，取消預設或刪選單失敗回 502，資料庫不動。原本照清，後台顯示已停用，選單卻還掛在 LINE 上。
  - 從「所有好友」改成「只給已預約」時，取消預設選單移到寫資料庫之前。
  - 統計：LINE 還沒彙整的結果不再快取 6 小時。
- 官網：
  - 結果頁的 LINE 通知區塊離開頁面後不再開始輪詢。
  - 「更換校區」等 LIFF 初始化最多 3 秒。

**其他 low**
- 稽核紀錄與「我的帳號」認得「招生統計」授權。
- 廣告名單換校區時：
  - 先清掉舊校清單。
  - 讀不到時顯示錯誤。
  - 同步途中換校，舊校的回應不蓋掉新校。
- 掃描程式的試探網址（`/.env` 這類）另有一天 100 個的上限，不再佔掉 404 網址每天 300 個的名額。
- 成效統計的小技巧只列給總管理者。
- 停用分校的確認框拿掉「分校網址會顯示找不到頁面」（分校頁 10-03 已拿掉）。
- 招生明細套用常用篩選時，只留這校認得的負責人。

**驗證**
- 後端：全套 `uv run --frozen pytest -q` 6326 passed（本機 PostgreSQL 16，27 分鐘；審查前 6303）。
- 後台：`npm --prefix admin run typecheck` 通過；`test:unit` 225 檔，4092 passed、1 skipped。
- 官網：`npm --prefix web run typecheck` 通過；`test:unit` 173 檔，2642 passed。
- `npm run contract:check` 一致。這次沒有改 API 契約、沒有 migration。

**沒跑**
- 兩組 e2e。
- 正式站畫面。
- LIFF、通知型訊息、圖文選單在真的 LINE 帳號上的行為：本機都是 MockTransport，功能在正式站也還沒開。

## 2026-12-08 首屏影片：桌機不再因 Chrome 低估頻寬而不播（PR #169，已部署 main `a0f3441d`，紀錄見 `deploy/README.md`）

使用者回報「電腦的首屏影片有時候打開會直接卡住」。查正式站：影片檔本身沒問題（faststart、可完整解碼、伺服器支援 Range），播放中也沒有卡住（固定頻寬估計時 3 次都順播、12.4 秒循環點正常接回）。真正的原因是**影片根本沒掛上**：`heroMayAutoplay()` 在封面載完當下讀 `navigator.connection.downlink`，低於 5 Mbps 就留靜態封面、連播放鈕也藏起來。剛啟動的 Chrome 在這個時間點（約 0.5–0.8 秒）回報的是網路品質估計器的預設值：實際約 44 Mbps 的網路，5 次全新啟動有 4 次讀到 1.45–1.7，只有 1 次讀到 7.5 才播。封面就是影片第一格，所以看起來像影片一打開就停住；「有時候」是因為估計值每次不同（同一個 Chrome 瀏覽過其他網站後才會升高）。09-30 註解寫的「沒有估計時回報上限 10」不成立。

- `media-policy.ts` 的 `heroMayAutoplay` 多一個 `compact` 參數：downlink 門檻只用在手機（`COMPACT_ENTRANCE_MEDIA`，LCP 取捨是在手機量的）；桌機只看省流量、3G 以下與減少動態。`HeroVideo.vue` 先算 `compact` 再判斷。
- 驗證：`web/tests/media-policy.spec.ts`（先紅後綠）、`npm --prefix web run typecheck`、`npm run test:website` 173 檔 2641 passed。本機 dev server＋全新啟動的有頭 Chrome（不覆寫 downlink，讀到 1.5–1.65）1440×900 四次都掛上影片並連續播放；390×844 低估值照舊留封面、估值 10 才播（行為不變）。部署後正式站同樣條件（downlink 讀到 1.5–1.75）5 次都播放。
- 沒動、待決定：手機同一個門檻也會被同樣的預設值觸發（390×844 兩次都讀到 1.45–1.5），Android Chrome 第一次進站大多看不到影片；`/anniversary` 開場影片的 inline 閘門（`inline-scripts.ts` `ANNI_INTRO_GATE_SCRIPT`）用同一個門檻，桌機也一樣會被擋。

## 2026-12-07 區域分析：里卡片加「比上月／比去年同月／比前一年」，頁首改寫資料實際的月份（未部署）

使用者看區域分析時問「資料時間 2026/12/07 17:33 更新了什麼」，並希望看得到即時與同比環比。查了之後：那個時間是**打開頁面的時刻**（`stats.as_of`），不是資料更新的時間；人口、出生、結婚、遷入遷出都是戶政司的月資料（次月公布），本來就不會即時。以下做法是 Claude 的判斷（使用者指示「照你的判斷直接做」），不是逐項裁定。

- **頁首**（`StatsTab.vue`）：區域分析分頁不再寫「資料時間」，改寫各里人口實際的月份與查來源的日期——「各里人口 115 年 10 月・11 月的還沒公布（12/07 查過）」／「…・最新一期」／落後不只一期或超過兩天沒查時「…・上次查來源 MM/DD」（`areaFormat.ts` `populationPeriodText`）。其他分頁照舊寫資料時間；900px 以下這一行本來就不顯示（頁尾的資料版本照舊）。
- **同比環比**（`backend/app/admissions/trends.py`，「里的變化」API 每一列與基準列多 `infants`、`compare`）：不接新的資料來源，用資料庫裡已有的月份算。
  - 2–5 歲、0–1 歲人數：比上月、比去年同月。
  - 出生、結婚、淨遷入：近 12 個月比前一年（往回第 13–24 個月）；近 3 個月比前 3 個月、比去年同期。單一里的單月數字太小，環比一律看 3 個月。
  - 比不出來就是 `null`、畫面不寫：那段期間缺月份、這個里在那段沒有資料、或前一年里界調整過（門檻同既有的合併規則：調整人數 ≥ 20 且 ≥ 里人口 1%）。**既有的合併分組不因為多讀較早的月份而改變**（較早的遷入遷出與上個月的年齡另外放）。
- **畫面**：里卡片（`VillageCard.vue`、`villageFacts.ts`）在 2–5 歲、0–1 歲、近 12 個月出生／結婚／淨遷入下面各多一到兩行小字；「里的變化」的半徑總結多兩句。用字不寫「同比／環比」，寫「比上月」「比去年同月」「比前一年」「近 3 個月…比前 3 個月…比去年同期」。百分比只在基期 ≥ 20 時寫；淨遷入有正有負，不寫百分比。合併組的 0–1 歲卡片寫的是半徑內組員的人數，和整組的比較對不上時不比。各里表格與 CSV 沒有加欄。
- **同步變勤**（`geo/sync.py`）：各里人口、出生、結婚、遷入遷出原本 30 天才看一次來源，新月份公布後最慢要等一個月才進來。改成「上個月的資料還沒進來」時每天看一次（`MONTHLY_RECHECK_AFTER` 20 小時，配合每天一輪的背景同步），進來之後回到 30 天。區域分析的資料狀態多 `population_checked_at`（上次查過來源的時間）。
- 沒有新的資料表與 migration。上線後第一輪背景同步就會開始每天查；年齡歷史只留 25 個月、沒有回補上個月的機制，上個月那一期若當時沒同步到，「比上月」就不寫。
- 讀法提醒：「這一年淨增」比的是同一批孩子（一年前 1–4 歲 → 現在 2–5 歲），新加的「比去年同月」比的是 2–5 歲這個年齡層的人數；出生變少、但有人搬進來時兩個數字會一正一負，半徑總結那句因此寫明「2–5 歲的人數」。右欄很窄，卡片上長的一句只在「：」「・」後面換行。
- 驗證：後端全套 `uv run --frozen pytest -q` 6302 passed、1 skipped；後台 `npm run typecheck`、`npm run build`、`npx vitest run` 224 檔 4081 passed；`npm run contract:check` 一致。畫面：本機後端（拋棄式測試庫，比照 `tests/stack/start-api.sh` 匯入樣本，另用 SQL 補 36 個月出生／結婚、25 個月遷入遷出、上月與去年同月的年齡）＋後台 dev server，Playwright 看過 1440×900 與 390×844 的「里的變化」半徑總結與里卡片，卡片數字和資料庫逐項對過，頁面不橫向溢出、主控台沒有錯誤。沒跑：`web/` 的檢查（沒動 web）、stack e2e（工作區沒裝 web 的相依套件；既有規格沒有開「里的變化」模式，也沒有斷言區域分析的頁首）。正式站畫面未驗。

## 2026-12-07 預約頁：月曆不寫「N 場」、場次列不寫「尚可預約 N 組」（PR #166，已部署 main `1f16ea1c`，紀錄見 `deploy/README.md`）

使用者要求預約頁不用特別標出當天剩幾場，場次也不用寫「尚可預約 1 組」。

- 月曆（`VisitDatePicker.vue`）：開放的日子只剩日期數字；讀螢幕從「N 場可預約」改唸「可預約」。能不能選仍看 `counts` 有沒有那一天。
- 場次列：預約頁（`VisitForm.vue`）與改期頁（`pages/visit/manage.vue`，共用同一個月曆）都只寫時段與時間。額滿的場次本來就不列出來（`remaining > 0` 過濾），這次沒動。
- 驗證：`web/tests/visit-hide-counts-20261207.spec.ts`；dev server 接假的場次 API，Playwright 看過 1440×900 與 390×844 的預約頁、改期頁。
- **相依套件（同一個 PR，為了過 npm audit 閘門）**：12/1–12/4 新公告讓 web 的閘門一次多 26 則不過（tar 21 則、cross-spawn 3 則、ws、terser，都沒撤回），跟這次改動無關，但任何 PR 都會紅。只動 web 的鎖檔：`cross-spawn` 7.0.6 → 7.1.2、`ws` 8.21.3 → 8.23.1、`terser` 5.51.2 → 5.51.4（都在上游要求的範圍內，`npm update --package-lock-only`）；`tar` 7.x 沒有修正版，`@mapbox/node-pre-gyp`（`@vercel/nft` 帶進來）只收 `^7.4.0`，照既有做法在 `web/package.json` 的 `overrides` 只對它指定 `tar ^8.0.2`（解到 8.1.4）。四個都只在 `nuxt dev`／建置時用，`.output` 裡沒有。放行清單沒動（仍是空的）；low 等級的 minimatch、node-forge 閘門不擋，沒動。升完 typecheck、`test:website`、`nuxt build`＋啟動後 `/`、`/visit/yihua`、`/visit/manage`、`/about` 200。

## 2026-11-30 入學頁：尿布、過敏問答與新生準備叮嚀改寫（已部署 main `b5df175c`、`61457198`，紀錄見 `deploy/README.md`）

使用者要改 /admission 三處用字，並要求直接用後台更新；這幾段不在後台（問答在 `web/app/utils/admission-faq.ts`，新生準備讀內建 fixture，正式站 `admission_content` 從沒發布），改走程式。

- 「還沒戒尿布」：拿掉衛廁格局，改答報到時告訴老師換尿布和上廁所的習慣、向校區確認尿布與替換衣物數量（「如廁」是測試擋的行話）。
- 「會過敏」：保留菜單連結，改答報到時告訴導師是哪些食物與反應、替代餐點向校區確認。「老師會轉告廚房」使用者要求先拿掉，班級與廚房怎麼核對待園方確認。
- 新生準備：「老師是你的第二個媽咪」換成「想家的時候可以告訴老師，老師會陪你，我也會在約好的時間來接你。」；fixture 與兩份 overlay 同步，`ADMISSION_TA_COPY` 拿掉對應那條。

## 2026-11-29 後台「成效統計」只給總管理者（PR #163，已部署 main `55f16e9a`，紀錄見 `deploy/README.md`）

使用者要求 `/admin/analytics` 只給總管理者。原本這頁是全站匿名彙總，所有登入的後台帳號都能看。

- 後端權限表新增 `analytics.site`（只給 super_admin），成效統計頁的七支 API（`/admin/analytics/traffic`、`engagement`、`monthly`、`health`、`not-found`、`crawlers`、`contact-hours`）改用它，其他角色 403。
- 側欄「成效統計」與路由守衛跟著 `analytics.site`；使用小技巧的角色說明、使用者頁的唯讀／總管理者角色說明一併改。
- 招生統計頁的參觀預約統計（`funnel` 等四支，`admissions.stats`）與逐人授權不變。沒有 migration。

## 2026-11-29 廣告成效：Meta 廣告活動的花費與成效自動抓（PR #162，已部署 main `8898d223`，紀錄見 `deploy/README.md`）

業主問「有辦法讓我透過 Meta 接入廣告或是這個活動的期間嗎，這樣我才可以記錄每次活動的花費以及成效」，選了先照 Meta 上建的廣告活動抓（「直接幫我做」）。規格與我施工時定的判斷在 `docs/specs/2026-11-29-meta-ad-campaigns-design.md`；變數與上線步驟在 `deploy/README.md` 同日段落。

- **Meta 活動表**（招生統計 → 廣告成效）：一列是 Meta 廣告管理員裡的一個行銷活動，名稱下面寫狀態與期間（「進行中・11/27 起，預計到 12/19」「已暫停・9/10～9/24」），後面是花費、曝光、連結點擊、名單、轉成案件、到場、預繳，與每筆名單、每位到場、每位預繳各花多少。名單是 Meta 回報的；轉成案件、到場、預繳是這些名單在後台的後續。數字是整檔活動的累計，不受月份區間影響。
- **每小時自動更新**，也可以按「立即更新」。讀取失敗寫出步驟與 Meta 錯誤代碼，數字留著上次成功的。
- **平台表的 Meta 花費改成自動加總**，不用再每月手填；手填清單裡既有的 Meta 那筆標「已改成自動抓，這筆不計入」，新增花費的平台選單不再有 Meta。
- **廣告名單轉成的案件算進 Meta 的預約、到場、預繳**。原本補登的案件一律不算，所以 Meta 的名單型廣告有花費卻永遠 0 筆預約。
- **權杖**：粉專權杖讀不到花費，要另一把你個人帳號的用戶權杖（`ads_read`），放在新變數、不動現有那把。**授權約 90 天要重做一次**（延長過的權杖本身不會到期，但資料存取 90 天到期；義華這把是 2027-02-27），到期前 14 天畫面會提醒。義華的廣告帳號是個人廣告帳號、不在商家資產管理組合裡，所以建不了系統用戶權杖；要完全不用重做，得先把廣告帳號加進去（加了不能移出）。

我定的、業主沒逐項確認的：
- 活動表不跟月份區間（跨月的活動被切開反而看不懂）；一開始列 8 個、其餘按「顯示全部」。
- 「進行中」要 Meta 上開著而且最近 3 天有投放：排程跑完的活動在 Meta 上仍是開著的。
- 沒有表單的活動（加強推廣貼文）成果欄寫破折號，不寫 0。
- 點擊用連結點擊，不用含按讚、留言的總點擊。
- 設了自動之後，手填的 Meta 金額直接不計入，不做「自動＋手填相加」。
- 兩個變數只設一個時當成沒設、不擋啟動（11-13 的停機教訓）。

- **API**：新增 `GET`／`POST /admin/admissions/meta-campaigns(/sync)`；`AdRoiOut` 形狀沒變。migration `b9e4c7a2d615` 只新增三張表。
- **驗證**：後端 `tests/test_meta_ads.py` 17 個通過，連同 `test_ad_roi.py`、`test_ad_spend.py`、`test_meta_leads.py` 共 94 個通過；admin typecheck 通過，新測試與廣告成效相關測試通過；畫面用假 API（虛構資料）拍桌機 1440 與手機 390，腳本在 `output/meta-campaigns-20261129/`。
- **用真的 Meta API 實測（11-29，唯讀；業主當場產生的短效用戶權杖，寫進本機測試庫）**：後端的同步程式第一次往前抓 400 天，8 個請求全部成功，讀到 22 個有投放的活動（Meta 清單回 14 個，另外 8 個是已封存、只出現在花費報表的）；進行中那一檔名單型廣告的期間、花費、名單數和廣告管理員的數字對得上。httpx 的請求紀錄與輸出裡沒有權杖（查權杖到期用 POST 表單）。正式站四筆名單都帶得到活動編號（現有的粉專權杖就拿得到），對得上這一檔活動。Meta 上 14 個活動有 9 個是 `ACTIVE`，真的在跑的只有 1 個，所以「進行中」不能只看 Meta 的狀態。
- **Railway 變數（11-29 22:15）**：`WEBSITE_META_ADS_ACCESS_TOKEN`（業主複製的長效權杖，剪貼簿監看程式驗證後直接存入）與 `WEBSITE_META_AD_ACCOUNTS=1613677133235486` 都已設在 api，用 `--skip-deploys`、沒有觸發部署；用存好的權杖唯讀再查一次，讀得到廣告帳號、14 個活動與每日花費。線上那一版不讀這兩個變數，合併部署後才生效。
- **沒驗證**：登入後的實際畫面、正式站第一次同步的結果（見 `deploy/README.md` 同日段落）。後端全套與 E2E 已由 PR 與 main 的 CI 跑過。
## 2026-11-29 後台「廣告名單」：姓名電話認不出來的修正＋版面重排（PR #162，已部署 main `8898d223`，紀錄見 `deploy/README.md`）

使用者要求優化 `/admin/meta-leads` 的 UI/UX。先看正式站，發現版面之外有一個更要緊的問題，一起處理。

**一、名單的姓名、電話一直沒被認出來（正式站四筆都是）。** 中文表單回來的內建欄位名稱是「全名」「電話號碼」，程式只認英文代碼（`full_name`、`phone_number`），結果每筆的標題都寫「（沒有填姓名）（沒有填電話）」，真正的姓名電話混在下面的作答裡；電話不能點，按「轉成參觀案件」時補登表單的家長稱呼與手機也是空的，要自己重打。

- 後端 `contact_fields` 認得「全名」「電話號碼」（只收正式站實際看過的名稱），電話照舊轉成 09 開頭。
- 已經收進來的名單不改資料庫：讀的時候再拆一次（`service.lead_contact`）。沒轉成案件的名單到期就刪、轉成案件時整份清掉，不值得為這幾筆寫 migration。
- 「已轉案件」原本每一列都只寫「已轉成參觀案件」，分不出誰是誰。名單自己的個資照舊清掉，姓名改從案件讀（`visit_parent_name`，同一校、沒匿名化才回）。

**二、版面。**

- 一筆一張卡片改成一個面板裡一列一筆：姓名（放大）與電話在最上面，作答排成兩欄，送出時間與來源收成最下面一行小字。桌機一列從 234px 變 128px，一個畫面看得到的名單多一倍；手機第一筆從畫面 395px 處上移到 295px。
- 送出時間寫等了多久（「25 分鐘前送出・20:25」），滑鼠停留看得到完整時間。
- 題目結尾的問號先拿掉，不再出現「孩子目前幾歲？：未滿2歲」；帶進案件聯絡紀錄的那段文字也一樣。
- 「轉成參觀案件」改淺色鈕（列表頁不放實心鈕的既有規則），手機上兩顆鈕撐滿一列、44px。
- 同步狀態從清單上方的一整行改成頁籤右邊的小字「每分鐘自動同步・上次 20:42」，「立即同步」跟著移過去變成文字鈕。原本寫的「讀到 0 筆名單」是上一輪新寫入的筆數，放在「新名單 4」上面看起來像對不上，拿掉；按「立即同步」的提示改成「多了 N 筆新名單／沒有新的名單」。
- 頁首說明縮成一句，其餘收進「說明」。
- 按「略過」後提示寫出是誰，並帶一個「放回」，按錯不必換頁籤去找。
- 切回這個分頁或視窗時，離上次讀取超過一分鐘就安靜地重讀（同參觀案件列表，不做定時輪詢）；正在操作或補登對話框開著時不動。
- 沒有新名單時分兩種說法：「新名單都處理完了。」／「還沒有收到廣告名單。」
- 「使用小技巧」的廣告名單那一條跟著改。

- **API**：`MetaLeadOut` 多一個選填欄位 `visit_parent_name`，契約已重新產生；沒有 migration。
- **驗證**：後端 `tests/test_meta_leads.py` 28 個通過（新增中文欄位名稱、舊名單讀取補救、已轉案件帶姓名）；`npm --prefix admin run typecheck` 通過、`test:unit` 222 檔 4045 個通過；契約檢查三項一致。畫面用假 API（虛構資料）在本機拍桌機 1440 與手機 390，腳本與截圖在 `output/meta-leads-ux-20261129/`。
- **沒驗證**：後端全套測試沒跑（只跑廣告名單那一檔，其餘交給 CI）；正式站的真資料、iOS 實機、stack e2e 沒跑。
- **沒做**（要動狀態機或超出這一頁）：「打過電話沒接」的記號、側欄的新名單數字、校區下拉標出哪幾校有新名單、Email 欄位的中文名稱對應（現在的表單沒有 Email 題）。
## 2026-11-29 後台拿掉過時與多餘的小字說明（PR #160，已部署 main `03d7f11f`，紀錄見 `deploy/README.md`）

使用者：「幫我看看後台有些過時或是不必要的小字說明幫我拿掉」。盤點 `admin/src` 模板裡約 730 條小字（欄位說明、提示、引言、提示框），逐條對照官網與後端現行程式，改了 14 個程式檔：

- **過時，改成現況**：五校介紹的社群欄說留空時首頁寫「LINE · 待園方提供」、頁首選單標「待提供」（官網 10-29／11-04 起缺的社群直接不出現），四句欄位說明拿掉，改在社群小節開頭寫一次「留空的平台官網不會顯示」，引言同句也拿掉；分校停用卡「分校網址顯示找不到頁面」（分校頁 10-03 起 301 回首頁）；入學資訊「運動服淺綠底、便服黃底」（官網是制服綠章、運動服紅章、便服虛線框，整句拿掉）；首頁消息引言「官網會顯示『目前沒有新的消息』」（10-24 起改列各校粉絲專頁）；校園探索引言「剛好兩個場景時並排」（拱窗版第一張仍是大窗）；內容興趣統計兩處「2026/11/11 上線」（起算日是 11/13，口徑說明已寫）；字數超過時的原因還在講立體書、卡紙、頁緣、曬衣繩、太陽弧，改成不綁舊版面的說法。
- **多餘，拿掉**：頁尾引言「依 2026-09-19 核可」；關於頁首屏介紹的年份提醒（沿革第一列已講更完整的一次）；章名欄位的「第一章」「第二章」「第三章」（重複欄位名「章名第 N 個」，第四章的「整章不出現」留著）；新增使用者密碼欄「建立後會顯示密碼與複製鈕」；家長案件「家長想再約別的時間？」（按鈕已寫「重新預約（另建新案）」）；招生統計總覽口徑重複的「近 30／90 天依建檔時間」（同頁上方已寫）。
- **刻意沒動**：其他 session 正在改的檔（LINE 通知、使用小技巧、廣告名單、手動建案、廣告成效）；成效統計「網域 11/11 才換過來」（CrUX 28 天窗約 12/9 才完全越過，現在還對）；統計頁的口徑、樣本太少、資料起算、匯出範圍、權限與個資說明、會不會通知家長、不可逆操作的警告。

驗證：`npm --prefix admin run typecheck` 通過；涵蓋改動的 42 個 admin 單元測試檔 1148 項通過，`siteMetaSeo.test.ts` 一項在 load 78 下逾時、單獨重跑 52 項全過（那支沒改）。改了 3 條測試斷言（`engagement`、`pageCopyFields`、`environmentPageDraft` 的測試名稱）。CI（含 stack e2e）全綠；沒在瀏覽器看過登入後畫面。

## 2026-11-29 後台「聯絡片語」移出側欄，入口改到參觀案件頁右上角

使用者不想讓聯絡片語出現在側欄「系統」。我提了三個位置：片語列旁邊、參觀案件頁右上角、只留側欄搜尋，使用者選參觀案件頁右上角。

- 參觀案件頁右上角的按鈕依序是「補登案件／聯絡片語／匯出 CSV」，只有能維護片語的人（總管理者）看得到。放在匯出前面，是因為「匯出範圍」那行小字靠右對齊，要落在「匯出 CSV」正下方。
- 側欄不再列出它，但側欄搜尋打「片語」「範本」還找得到；片語頁的麵包屑從「系統」改成「參觀預約」，網址 `/contact-phrases` 沒變。
- `nav.ts` 的 NavItem 加了 `searchOnly`（側欄平常不列、搜尋才出現，路由標題、權限與麵包屑照常）。沒有放進 `SEARCH_ONLY_GROUPS`，原因是在那邊另開一個「參觀預約」分組時，搜「預約」會把聯絡片語整組帶出來，而且會多一個同名的分組標題。
- 小技巧「記聯絡紀錄」那句改成「在『參觀案件』右上角的『聯絡片語』設定」；從片語頁點「使用小技巧」改成打開參觀案件類。

## 2026-11-29 後台「使用小技巧」加圖文教學：讓學校的 LINE 群組收到參觀通知（PR #161，已部署 main `b0ff4ce4`，紀錄見 `deploy/README.md`）

使用者：「LINE 通知特別做一個教學，就是學校端的參觀通知」「就是圖文步驟」，放在使用小技巧的「統計與系統」。

- **新的版型：圖文教學**。原本每條小技巧只有幾句步驟＋一張截圖；把 LINE 群組接上參觀通知要在後台與 LINE 之間來回八步，每一步畫面都不同。`tips.ts` 的步驟現在可以帶自己的小標與截圖（`lead`／`image`／`imageAlt`／`caption`），有帶圖的那一條展開後是「編號＋小標＋說明＋那一步的圖」一路往下排，收起的列在標題旁標「圖文教學」。搜尋、標出符合的字、複製連結、截圖放大照舊（放大的標題是那一步的小標）。截圖的 `<figure>` 拆成 `TipShot.vue`，一般條目與教學共用。
- **教學內容**（`line-group-setup`，總管理者）：把官方帳號邀進群組 → 後台重新整理 → 產生驗證碼 → 貼到群組 → 再重新整理、挑要收哪些通知 → 替這一校選群組、送測試訊息 → 群組收到測試訊息 → 之後收到的卡片怎麼用（開啟案件、已到場、未到場、輸入「指令」）。原本三句話的「LINE 群組要先貼驗證碼，才會出現通知開關」由它取代；總部群組那一句另成一條 `line-hq-group`。
- **截圖八張**：後台四張是真的「LINE 通知」頁（測試庫沒接 LINE，`/admin/line` 的回應在截圖腳本裡換成假的官方帳號與群組）；LINE 那一側四張拍不到真的，用 `tests/stack/fixtures/line-guide-chat.html` 照聊天室的樣子畫，卡片的欄位與按鈕照 `line_flex.staff_card`，圖下面標「LINE 畫面示意」。群組名稱、家長姓名、驗證碼都是虛構的。
- **這一條特別標出來**（使用者看完預覽後追加：「把這個 LINE 的文字高亮，這是我特別想強調的功能」）：`tips.ts` 的 `highlight: true`，那一列鋪淡藍底、標題用操作色加粗、「圖文教學」標籤改實心；搜尋時符合的字照樣標得出來。目前只有這一條有。
- **入口**：「LINE 通知」頁設定步驟下面多一個「看圖文教學」連結，直接展開這一條（`/tips#tip-line-group-setup`）；頁首的「使用小技巧」照舊帶到「統計與系統」。
- **轉檔腳本**：`scripts/build-admin-tips-images.py` 後面接檔名就只轉那幾張、併進原本的 `manifest.json`，其他 WebP 不動（原本只重拍幾張會把沒拍到的全部刪掉）。只重拍這八張的指令寫在 `tests/stack/admin-tips-shots.spec.ts` 開頭。

我定的、使用者沒逐項確認的：教學寫成「怎麼設定」為主、最後一步帶到群組裡怎麼用（沒有另外做一份給學校同仁的群組操作教學）；LINE 畫面用示意圖；圖一律排在說明下面；舊條目改寫成教學＋總部群組兩條。規則記在 `DESIGN.md`「後台：使用小技巧頁」。

驗證（本機，Node 22.23.2）：

| 指令 | 結果 |
|---|---|
| `npm --prefix admin run typecheck` | exit 0 |
| admin `npx vitest run`（用到小技巧頁或 LINE 通知頁的 7 個檔） | 139 passed；`tips.test.ts` 新增 4 個（教學資料完整、版型、搜尋小標與說明、手機放大），`lineNotifications.test.ts` 新增 1 個（教學連結）。加上強調樣式後 `tips.test.ts`＋`lineNotifications.test.ts` 重跑 51 passed（多 1 個：只有這一列被標出來） |
| admin `npx vitest run`（全套 222 檔，`VITEST_MAX_FORKS=2`） | 4040 passed、1 failed、1 skipped。失敗的是沒動到的 `admissionsView.test.ts` 一項 5 秒逾時（當時另有幾個 session 在跑整套測試，負載 100 以上）；單獨重跑那一檔 21 passed |
| `ADMIN_TIPS_SHOTS=1 npx playwright test -c playwright.stack.config.ts admin-tips-shots -g 'LINE 群組圖文教學'`（獨立測試庫與埠） | 3 passed（含 setup），產出 8 張；`python3 scripts/build-admin-tips-images.py <8 個檔名>` 轉成 WebP 共 224 KB，manifest 34 → 42 張，其他檔沒動 |
| stack：`a11y.spec.ts` 的 `/admin/tips`，另加一次性腳本對**展開的教學**跑 axe（1440 與 390 寬） | 都沒有任何違規 |
| 一次性 Playwright 腳本（正式建置＋stack）：1440／1280／390 三種寬度，從「LINE 通知」頁按「看圖文教學」 | 著陸後那一條自己展開、標題接在黏住的分類列下面 16px（修正前被蓋住）；八張圖都載入；桌機圖以原寸顯示（只有第 2 步限高縮到 92%）；手機上四張後台截圖有「放大」、對話框標題是那一步的小標；console 沒有錯誤 |

強調樣式另外在預覽上看過（1440 與 390 寬）：收起、滑鼠移上去、搜尋「LINE」、展開四種狀態，axe 沒有違規。這一輪之後整套單元測試沒有重跑（只多一個 class 與幾條 CSS）。

沒驗：真的 LINE 畫面與示意圖對照（官方帳號在 LINE 上的系統訊息用字可能略有不同）；登入正式後台實看；iOS 實機。web 沒動，`npm --prefix web run typecheck`、`npm run test:website`、`contract:check` 沒跑（沒有動到 web、API 或型別契約）。

## 2026-11-28 再接六個 LINE API：檢查連線、已讀與等待動畫、圖文選單、群組成員、好友輪廓、在 LINE 裡預約就綁定（PR #158，已部署 main `7fce6ccf`，紀錄見 `deploy/README.md`）

使用者問「LINE 有什麼 API 可以接上」，看完 10 項盤點後挑了 1、2、3、4、5、9（「先做這個」）。規格與我施工時定的判斷在 `docs/specs/2026-11-28-line-apis-design.md`；變數與上線步驟在 `deploy/README.md` 同日段落。

- **檢查連線**（後台「LINE 通知 → 官方帳號與本月額度」）：每個帳號一顆，向 LINE 查後台填的 webhook 網址對不對、「使用 Webhook」有沒有開，再請 LINE 實際打一次。四校帳號之後要設 webhook，設錯當場看得出來。
- **等待動畫＋已讀**（家長一對一）：綁定代碼、「我的預約」、卡片按鈕處理前先顯示等待動畫；代碼與「我的預約」回覆後標成已讀，園方的聊天收件匣不會堆這些未讀。LINE 的已讀是「這則之前全部已讀」，所以家長近 7 天傳過任何要人回的訊息（問問題、貼圖、圖片，或代碼夾在一句問題裡）就不標，免得把園方還沒看的問題一起標掉。
- **圖文選單**：程式替每個官方帳號建兩版（一般／已預約），後台每個帳號選「不使用／只給已預約的家長／所有好友」。已預約的家長自動換成「我的預約」版，參觀結束、取消或解除綁定後換回。校區帳號是「預約參觀｜園所位置｜撥打電話」，總部與推播帳號是「預約參觀｜校園環境｜官方網站」。可以看近 28 天每一格被點幾次。**選「所有好友」會蓋掉在 LINE Official Account Manager 設的選單**。底圖四張由 `scripts/build-line-rich-menu-images.py` 產生（官網的 LINE Seed TW 子集、Phosphor 圖示、官網色）。
- **群組成員**：後台每個通知群組一顆「看成員」，列出人數與成員的 LINE 名稱（即時查、不存資料庫）；群組按鈕的操作紀錄多記「按的人」。
- **好友輪廓**（成效統計的 LINE 區塊）：各官方帳號好友的性別、年齡層、地區、加好友多久。LINE 的估計值，好友滿 20 位才有。
- **在 LINE 裡預約就綁定**（LIFF，預設關）：家長在 LINE App 裡開預約頁送出時，預約當下就綁到他的 LINE，不用再傳代碼；結果頁直接顯示「已用 LINE 接收通知」，沒加該校官方帳號好友時提醒加入。要在 LINE Developers 建 LIFF app 並設兩個變數才開；驗不過、逾時都只是不綁，預約照常成立。
- **順手補的防線**：LINE 把家長帶進預約頁的那一刻，網址的 hash 帶著 LINE 的 access token。Meta Pixel 會自己讀完整網址，所以第三方統計外掛改成「網址乾淨了才啟動」（平常的網址行為不變）。GA、LINE Tag、OpenAI 像素本來就只送清洗過的網址。

我定的、使用者沒逐項確認的：

- 選單中間那格寫「園所位置」不寫「導航到園所」：「航」不在官網的 LINE Seed TW 子集裡，補不了字。
- 已讀的 7 天保護期，以及「代碼夾在問題裡不標已讀」。
- 操作紀錄裡「按的人」是園方員工的 LINE 顯示名稱，看得到那筆紀錄的人都看得到（群組代號與 userId 照舊只給有通知管理權限的人）。
- 圖文選單的圖是內建的，後台不能上傳自己的圖；要改先改腳本重產。
- LIFF 驗證走 LINE 的 verify 端點（不自己驗簽章）。SDK 用 npm 打包（`@line/liff` 2.32.0）的**可拆裝版**（核心＋三個模組）：完整版在初始化時會從 LINE 的 CDN 再載一支橋接腳本，公開頁的 CSP 會擋、初始化就失敗（正式建置實測抓到的）；核心版不載外站腳本、不含 LINE 的使用量統計。CSP 只多放行 `connect-src https://api.line.me`，`script-src` 不動。SDK 只在 LINE App 內的瀏覽器載入，其他訪客連預先下載都沒有。
- 沒加好友時第一則「預約成功」LINE 送不到，不補送（有留 Email 的照樣收信）。

驗證（本機，Node 22.23.2；LINE 全部用假伺服器，沒有連真的 LINE）：

| 指令 | 結果 |
|---|---|
| 後端 `uv run --frozen pytest -q`（全套，獨立測試庫） | 6250 passed、3 failed、1 skipped（12 分 45 秒）。失敗的 3 個是要跟著新欄位更新的守門測試（稽核涵蓋的例外清單、兩個自己重算 payload hash 的測試要排除 `line_id_token`）；改完後這 3 檔＋4 個 LINE 相關檔重跑 206 passed。之後沒有再改後端程式，全套沒有重跑第二次 |
| 後端新測試 `tests/test_line_tools_20261128.py`、`tests/test_line_rich_menu_liff_20261128.py` | 44＋31 個，含在上面 |
| `npm run contract:check` | 狀態機匯出檔一致、契約型別與 openapi.json 一致 |
| `python3 -m unittest discover -s deploy/tests` | 48 OK |
| `npm --prefix admin run typecheck` | exit 0 |
| `npm --prefix admin run test:unit` | 222 檔：4033 passed、3 個逾時、1 skipped。逾時的是 `admissionsRecords`、`admissionsView`（沒動到的檔；當時機器負載平均 140，系統程序在跑），`--testTimeout=120000` 單獨重跑 2 檔 75 passed。全套沒有在低負載下重跑 |
| `npm --prefix web run typecheck` | exit 0（只有既有的 `MediaImage` 重複匯入 WARN） |
| `npm run test:website` | 172 檔、2635 passed |
| 後台畫面（vite dev＋假 API，Playwright 真 Chrome，1440×900 與 390×844） | 「官方帳號與本月額度」的檢查連線結果、圖文選單三選一／重新套用／點擊統計，「看成員」對話框，成效統計的好友輪廓：版面正常、沒有水平溢出。主控台的兩個錯誤來自別的面板吃到假 API 的空物件，不是新元件 |
| 官網正式建置＋真 CSP（`nuxt build`，假 LIFF ID，對外請求全在瀏覽器端攔下） | 一般瀏覽器開 `/visit/yihua` 不請求 SDK 區塊；LINE 的 User-Agent 才載、沒有 CSP 違規、頁面沒有錯誤、表單照常。完整版 SDK 的橋接腳本被 CSP 擋就是這一步抓到的 |
| `python3 scripts/build-line-rich-menu-images.py` | 四張 2500×843 PNG，61–68 KB |
| `python3 deploy/npm_audit_gate.py --project web`（新增 `@line/liff`，連帶 79 個套件） | 通過 |

沒跑：`tests/stack`、`tests/e2e`（要起整套服務；沒設 LIFF ID 時 CSP 字串不變，單元測試鎖住）；官網結果頁的「已用 LINE 接收通知／還沒加入好友」只有元件測試，沒有開瀏覽器走完預約流程看。

沒驗證（要真的 LINE 帳號，規格附錄 B）：LIFF 在 LINE App 裡的兩次轉址與取 token、CSP 只放 `api.line.me` 夠不夠、LIFF 與五校官方帳號同一個 provider 的假設、圖文選單在手機上的樣子與統計、已讀在開著聊天的帳號上的效果、成員名單在推播帳號能不能用（要認證帳號）、群組按鈕事件有沒有帶 userId。登入後的後台畫面沒有開瀏覽器看。隱私權政策要在開 LIFF 前補一段（規格附錄 A）。
## 2026-11-28 LINE 群組：手打「@官方帳號名稱」叫得出選單、Meta 廣告名單通知改成卡片（PR #157，已部署 main `d55935a5`，紀錄見 `deploy/README.md`）

**一、手打「@常春藤官網通知」沒有回應。** 使用者在電腦版 LINE 的總部群組打「@常春藤官網通知」（沒有從名單選），正式站 09:18:44 收到 webhook、回 200、沒有任何回覆失敗的紀錄——訊息被當成閒聊略過。原因：手打的 @ 不帶 mention 資料，`line_group_commands._addressed` 剝掉「@」後剩下「常春藤官網通知」，既不是空字串（→ 選單）也不是指令；原本只認「@」單獨一個字與「@名稱 完整指令」。

- **修正**（`backend/app/notifications/line_group_commands.py`）：手打 @ 而且沒對到指令時，拿官方帳號在 LINE 上的名稱（`line_parent.bot_info`，快取一小時）比對開頭；相符（後面是結尾或空白）就把名稱拿掉、當成真的標記。只有名稱 → 選單；「@常春藤官網通知 今天」這種短字也認。
- **不變**：別人的名字（「@小明」「@小明 今天」）、名稱只對到一半（「@常春藤官網通知書」）、名稱查不到（LINE 連不上）都照舊不回；一般閒聊與原本就認得的指令不會多查一次帳號名稱（測試有數次數）。
- 圖文選單（rich menu）只會出現在一對一聊天，群組與多人聊天室不顯示，這是 LINE 的限制；群組裡的替代品就是這張 @ 選單。

**二、Meta 廣告名單通知改成卡片。** 原本是純文字＋網址（LINE 自動展開成連結預覽）。現在是 Flex 卡片：標題列整條鋪 Meta 的品牌藍 `#0866FF`、白字（「Meta 廣告／新的廣告名單」），內容是校區與筆數，一顆同色的「開啟廣告名單」按鈕（開後台該校的廣告名單）。

- **和官網通知的區隔**：官網參觀通知是白底、標題依種類換色（綠／藍／橙／紅）；Meta 卡片是鋪色標題列，眉標也從「常春藤官網」換成「Meta 廣告」。顏色不和任何一種官網卡片相同，白字對比 4.8（測試會算）。
- **個資規則不變**：卡片與 altText 只有校名與筆數，不放家長姓名與電話。沒設 `admin_origin` 時沒有按鈕、卡片照送。重試鍵（`X-Line-Retry-Key`）的算法不變。
- 版型在 `line_flex.meta_leads_card`（`_bubble` 多一個 `header_fill`）；`meta_leads/sync.py` 的 `notification_text` 改成 `notification_message`、用 `push` 送。API 契約、資料表都沒動。

驗證（本機，獨立測試庫 `ivy_website_typedname1128_test`）：

| 指令 | 結果 |
|---|---|
| 新測試先紅後綠：`tests/test_line_typed_own_name_20261128.py`、`tests/test_line_group_cards.py`、`tests/test_meta_leads.py` | 改實作前 3＋3 failed；改後全過 |
| `uv run --frozen pytest -q tests/test_line_*.py tests/test_meta_leads.py` | 358 passed |

未驗證：真機上卡片的樣子（要等下一筆 Meta 名單進來，或在群組實際收到）；電腦版手打名稱要部署後在群組實測。

## 2026-11-27 錯誤回報不再收 FB 內建瀏覽器的「Java object is gone」（PR #155，已部署 main `69b81e2d`，紀錄見 `deploy/README.md`）

系統狀態收到一筆官網首頁的 `Error: Error invoking postMessage: Java object is gone`（UA 是 Android 的 `FB_IAB/FB4A`，堆疊三格全是 `iabjs://`）。這是 FB 內建瀏覽器**自己注入的腳本**透過 Android WebView 的 Java 橋接（`@JavascriptInterface`）呼叫 App，使用者關掉內建瀏覽器或切到背景、原生物件已回收時就丟；官網沒有註冊任何橋接，不是我們的程式出錯，也沒有可以修的東西。

- **忽略規則**多一條：訊息含 `Java object is gone` 或 `Java exception was raised during method invocation`（Chromium Java 橋接的兩種錯誤）不送。`web/shared/client-error.ts` 與後台副本 `admin/src/utils/errorReport.ts` 同步改，對照測試補兩個樣本。
- **刻意看訊息、不看 `iabjs://`**：FB 的注入腳本也會包住頁面的事件，我們自己的錯誤堆疊下層可能有 iabjs frame；用 `iabjs://` 當標記會連 FB 廣告進站訪客遇到的真錯誤一起吞掉（測試有這個反例）。
- **範圍**：只有前端回報端過濾，`backend/` 與 API 契約不變；已經進來的那一筆照常在「系統狀態」標記已處理即可。

驗證（本機，Node 22.23.2）：

| 指令 | 結果 |
|---|---|
| 新測試先紅後綠：`web` `tests/client-error.spec.ts`、`admin` `src/__tests__/errorReport.test.ts` | 改實作前各 1 failed；改後 29／22 passed |
| `npm --prefix web run typecheck` | exit 0（只有既有的 `MediaImage` 重複匯入 WARN） |
| `npm --prefix web run test:unit` | 171 檔、2592 passed |
| `npm --prefix admin run typecheck` | 通過 |
| `npm --prefix admin run test:unit` | 全套跑時 7 檔 15 個逾時（負載平均 37、另有兩個 session 在跑 pytest，每個 5–94 秒）；這 7 檔都沒有匯入改動的檔案，`--testTimeout=120000` 單獨重跑 7 檔 189 passed。全套沒有在低負載下重跑 |

## 2026-11-27 後台三項：側欄搜尋找人、常用篩選＋顯示欄位、指紋／臉部辨識登入（PR #156，已部署 main `15b14380`，紀錄見 `deploy/README.md`）

使用者問「後台還有沒有新時代網頁 SaaS 可以做的功能」，看完清單後指定全域搜尋、儲存常用篩選＋自訂欄位、用指紋登入（「幫我做這些」）。規則與我施工時定的判斷在 DESIGN.md「後台：側欄搜尋找人、常用篩選、顯示欄位、指紋登入」。

- **側欄搜尋順便找人**：原本的搜尋框（⌘K）打姓名（至少 2 個字）或電話（至少 4 碼），除了功能另外列出符合的參觀案件與招生紀錄各最多 5 筆，點了直接到那一筆（招生紀錄會開到那一校的訪視明細並展開）。搜尋字照舊走 `X-Ivy-Search` header、不進網址；沒有新的後端端點。
- **常用篩選**（參觀案件、招生入學的訪視明細）：篩選列多一顆「常用篩選」，把目前的條件取名存起來、之後一鍵套回，最多 12 組。**存在這台裝置的瀏覽器、依帳號分開**，換裝置要重存；搜尋字與家長介紹人不存。手機只留星號圖示。
- **顯示欄位**（訪視明細表格）：姓名與操作固定，其餘七欄可以勾掉，記在這台裝置。參觀案件列表不是表格，沒有做。
- **指紋／臉部辨識登入（Passkey）**：「我的帳號」多一塊，登記這台手機或電腦（要重新驗證，同綁定 LINE）；登入頁多一顆「用指紋或臉部辨識登入」，不用打 Email，吃同一個「記住這台裝置 30 天」。一律要過生物辨識或裝置密碼，後台只存公鑰；停權、重設密碼、「解除綁定並登出」會一併刪掉。綁在後台網域上，不需要新的環境變數。
- **範圍**：`backend/`（新 `app/auth/passkey.py`、`passkeys` 表與 `users.passkey_count`、migration `e2c5a8f1d937`、新相依套件 `webauthn`；`service.clear_external_logins` 改成 async 並多收 `db`）、`admin/`（新 `SavedViews.vue`、`PasskeyPanel.vue`、`usePeopleSearch`／`useSavedViews`／`useColumnPrefs`、`api/passkey.ts`；改側欄、參觀案件、訪視明細、登入頁、我的帳號）、`contracts/`（已重產）。`web/` 沒動。
- **部署注意**：migration 只新增一張空表與一個有預設值的欄位，不需要先備份正式庫。api 映像要重建（多一個 Python 套件）。
- **沒驗**：真的手機指紋／Face ID（本機用 Chrome 的虛擬驗證器）、iOS Safari、Windows Hello；正式網域 `admin.ivykidschool.com` 上的登記與登入；「使用小技巧」還沒補這三項的說明；stack e2e 與視覺基準沒跑。

驗證（本機，Node 22.23.2、獨立測試庫 `ivy_website_saas1127_test`）：

| 指令／方式 | 結果 |
|---|---|
| 後端全套 `pytest -q` | 6166 passed、1 skipped、**8 failed**（20 分鐘）：都是這次改動造成的預期變化（`/auth/providers` 多 `passkey`、稽核 metadata 多 `passkeys_removed`、稽核涵蓋守門測試沒列新端點）。改成「有刪到才記旗標」、更新兩條測試、補一條豁免後，重跑這 8 條所在的檔加 `test_passkey.py` 共 201 passed；**沒有再跑全套** |
| 新測試 `test_passkey.py` | 10 passed（軟體模擬驗證器：登記→不打 Email 登入、要重新驗證、重送／錯網域／沒過生物辨識／重複登記都拒絕、刪除後不能登入、停權與清除登入方式會刪掉） |
| migration `e2c5a8f1d937` 降版 → 升版、`alembic heads` | 正常；只有一個 head |
| `npm run contract:check` | 契約、狀態機、型別都一致 |
| `npm --prefix admin run typecheck`、`npm --prefix web run typecheck` | exit 0 |
| admin 全套 `npx vitest run` | 220 檔、3984 passed、1 skipped、**3 failed**（機器負載 13～200 時逾時）；失敗的兩檔單獨重跑 75 passed。之後只再改了 `SavedViews.vue` 的手機樣式，重跑相關 7 檔 130 passed |
| 新測試 `saasListTools.test.ts`、`passkey.test.ts` | 10＋9 passed |
| `npm run test:website` | 171 檔、2591 passed |
| 真 Chrome（Playwright＋CDP 虛擬驗證器，`output/playwright/admin-saas-20261127/*.cjs`） | 登記 → 登出 → 按指紋登入進得來；刪除可用；側欄搜「林小安」列出招生紀錄並開到那一筆；勾掉「來源」欄表頭少一欄；存「全部未排除」後一鍵套回、網址正確；390px 寬沒有橫向捲動，搜尋框 170px |

## 2026-11-27 LINE 群組：報表各校明細、查詢切換鈕、統計異常「知道了」（PR #152，已部署 main `7eea0be8`，紀錄見 `deploy/README.md`）

使用者問「卡片按鈕還有什麼功能可以做」，看完 12 項後挑 10、11、12（「都幫我做」）。建在 PR #148（週報、月報）之上，#148 併 main 後再併。規格 `docs/specs/2026-11-27-line-card-buttons-design.md`。

- **報表各校明細（總部群組）**：月報卡片下面多五校按鈕；週報是純文字掛不了按鈕，後面同一次推播多一張「看各校明細」小卡（LINE 照收件人數算，不多算一則）。按校名回那一校**那一期**的明細：預約筆數、進件管道、官網預約的第一次進站來源、各種結果與到場率、取消方、預繳，以及未到場、待標記的家長稱呼與參觀日（各最多 8 位）。原本提案的「按義華＝幫你打『義華 上週統計』」施工時發現週報裡已經有那一行，改成上面這份真正的明細。唯讀，沒貼過驗證碼的舊總部群組也能按。
- **查詢切換鈕（所有群組）**：查詢結果下面掛 LINE 快速回覆，例如看完「今天參觀」直接有「明天參觀／本週參觀／待標記／今天名額」；指令前加了校名，切換鈕也帶同一個校名。只在手機 LINE 顯示，群組有人再傳訊息就收起來。選單、說明、權限不足、額度、各種推播不掛。
- **統計異常「知道了」（總部群組）**：提醒從純文字改成卡片，兩顆按鈕：「知道了，先不提醒」（**同樣的問題 3 天內早上不再推**，第 4 天起問題還在就再推；群組看得到是誰按的）與「開成效統計」。原本提案寫「今天不再提醒」，但提醒本來就一天一次，所以改成 3 天。後台成效統計頁頂端照常顯示。只有驗證過的總部群組能按，太舊的卡片（檢查日早於 2 天前）不寫入；按了寫操作紀錄 `line.group.stats_health_mute`。
- **範圍**：`backend/`（新 `notifications/line_group_report_actions.py`；`line.py`、`line_flex.py`、`line_group_commands.py`、`line_group_actions.py`、`line_group_reports.py`、`line_reports.py`、`operations/stats_health.py`、`audit_service.py`、`operations/models.py`）、migration `d8b3f1a6c240`（只新增一張空表 `stats_health_mutes`，不必先備份）、`admin/`（操作紀錄的動作與欄位標籤、LINE 通知頁說明）。API 契約不變，`web/` 沒動。
- **沒驗**：快速回覆、明細卡、統計異常卡片在手機 LINE 上的樣子；快速回覆在真群組的顯示（LINE 文件寫群組支援、iOS／Android 才顯示）；postback 的 displayText 會不會另外觸發訊息事件（照前幾輪的做法，這幾句都確認不是指令）。

驗證（本機，Node 22.23.2、獨立測試庫 `ivy_website_cardbtn1127_test`）：

| 指令／方式 | 結果 |
|---|---|
| 後端全套 `pytest -q` | 6103 passed、1 skipped、**1 failed**（18 分鐘）：`test_operations.py` 的守門測試要求每種 LINE 群組按鈕稽核都驗過「分校帳號看不到群組 ID」，新動作沒列進去；補進測試後重跑 `test_operations.py` 26 passed，沒有再跑全套 |
| 新測試 `test_line_card_buttons_20261127.py` | 15 passed（切換鈕每句都能被解析、日期前後一天、校名前綴、拒絕的回覆不掛；明細內容與授權、不認得的資料不回應；「知道了」暫停 3 天後恢復、不縮短、非總部／未驗證／太舊的卡片） |
| migration `d8b3f1a6c240` 降版 → 升版、`alembic heads` | 表拿掉又建回來；只有一個 head |
| `deploy/check_schema.py`（升版後的測試庫） | `Database schema ready: d8b3f1a6c240` |
| `export_openapi.py --check`、`export_state_machines.py --check` | 契約與 API 一致、狀態機匯出檔一致 |
| `npm --prefix admin run typecheck` | exit 0 |
| admin 全套 `npx vitest run --maxWorkers=2` | 210 檔、3909 passed、1 skipped（含新的 `lineCardButtons20261127.test.ts` 2 條） |

沒跑：`web/` 的測試（沒動）、stack e2e、真 LINE 群組。

## 2026-11-27 後台權限整理＋招生統計可逐人授權（PR #151，已部署 main `1a6f1d47`，紀錄見 `deploy/README.md`）

使用者：「https://admin.ivykidschool.com/admin/users 可以幫我優化權限設計嗎」→ 盤點後選「整理＋擴充逐人授權」，只開**招生統計（限負責校區）**。規則與裁定在 DESIGN.md「後台權限：畫面只讀後端算好的權限、招生統計可逐人授權」。沒有 migration；有 API 與契約變動（已重產）。

- **招生統計可以逐人開給校區管理者**（預設仍只有總管理者）：使用者頁「角色與校區」多一個勾選「可以看負責校區的招生統計」。被授權的人側欄出現「招生統計」，只看得到負責的校區（別校回 404）；五校比較、預約成效只列自己的校。
- **仍只有總管理者**：廣告成效、廣告花費、Google 商家檔案、搜尋需求與搜尋成效、CrUX、LINE 成效改查 `admissions.stats_site`；匯入／清除在籍清冊與歷年註冊改查 `admissions.imports`。被授權的校區管理者在招生統計看不到「廣告成效」分頁與「資料匯入」按鈕，直接開網址會退回總覽。
- **畫面不再另抄角色表**：側欄、路由守衛、側欄搜尋、起始頁改讀後端回傳的 `effective_capabilities`（`NavItem.roles` → `NavItem.capability`）。預約設定頁的分校狀態、操作紀錄的全站範圍與 IP、使用者頁入口原本寫「是不是總管理者」，改查對應的權限。後端新增 `content.browse`（列出官網內容各頁）、`content.shared_publish`（可直接發布共用內容）給畫面用。
- **操作紀錄收緊**：看自己校的操作紀錄原本借用 `booking.read`，櫃台因此打得到 API（後台沒有入口）；改成 `audit.read`，只有總管理者與校區管理者。
- **使用者頁**：
  - 新按鈕「各角色的權限」：五個角色 × 24 件事的對照表（可以／要授權／不行），資料來自新的 `GET /admin/permission-table`。
  - 新增使用者、調整角色時多一塊「這樣設定可以做的事（N 項）」，跟著角色與勾選即時變。
  - 清單多「最後登入」欄（從操作紀錄算）；啟用中的帳號超過 90 天沒登入會標出來，只提醒、不自動停用。
- **驗證**（Node 22.23.2，本機 PostgreSQL 測試庫 `ivy_website_perm1127_test`）：

| 指令／方式 | 結果 |
|---|---|
| 後端 `uv run --frozen pytest`（全套，在加 `permission-table` 端點之前） | 6083 通過、1 略過（1018 秒） |
| 之後重跑 `test_stats_grant.py`、`test_permission_table.py`、`test_roles_and_passwords.py`、`test_display_names.py` | 53 通過 |
| `npm run contract:check` | 通過（契約型別與 openapi.json 一致） |
| `npm --prefix admin run typecheck` | 通過 |
| admin vitest 全套 | 210 檔、3916 通過、1 略過（118 秒） |
| admin vite dev＋Playwright 攔 API 的假資料（權限表用後端程式實際算出的 JSON），1440 與 390 | 橫向溢出 0、console 錯誤 0；對照表 24 列；被授權的校區管理者側欄有招生統計、沒有廣告成效分頁與資料匯入；未授權者與櫃台開 `/admissions-stats` 被導回起始頁 |

- **沒做／沒驗證**：使用者頁新加的勾選、最後登入欄與對照表只有 `permissionLabels.test.ts`（規則與後端對表）與上面的瀏覽器檢查，沒有另寫元件測試；`npm run test:website` 與 stack e2e 沒跑（沒動 `web/`；e2e 由 CI 跑）；真後端登入後的畫面與正式站沒看；使用小技巧（`tips.ts`）裡各條「適用角色」仍是寫死的角色清單，另一個 session 正在改那一頁，這次沒動；`docs/website-admin/acceptance.md` E02 的敘述沒更新。
- **部署時注意**：沒有 migration、不改既有資料；上線後現有帳號的權限只有一處變窄（櫃台打不到操作紀錄 API），其餘不變。要讓某位園長看統計，需總管理者到使用者頁勾選。

## 2026-11-27 後台 QA／TA 修正五項（PR #154，已部署 main `92bbca18`，紀錄見 `deploy/README.md`）

同日先對正式站後台做只讀的 QA＋TA 測試（37 頁桌機＋390px，0 個 API 失敗、0 個主控台錯誤），使用者從清單挑這五項說「先幫我處理這些問題」。規則寫在 DESIGN.md 頂部「後台 QA／TA 修正五項」。

- **漏斗看板比率和招生統計同一套**（使用者在選項中選定）：看板上方改成「參觀→預繳率」「預繳→註冊率」，由後端 `GET /admin/admissions/board` 新的 `rates` 算（母體同招生統計：同校、同入學學年學期的全部訪視），拿掉「和招生統計算法不同」那行與招生統計沒有的退費率。取代規格 B20「照園務、各欄目前張數相除」，和園務系統的看板因此不同。
- **側欄搜尋收園方說法**：停課、颱風、放假、國定假日、寒暑假→參觀場次；取消預約、未到場、補登、重寄確認信→參觀案件；手機通知→我的帳號。「上傳照片」這類關鍵字在搜尋字裡的也找得到，但只在沒有直接命中時才列。使用小技巧頁搜不到時列的頁面同一套。
- **找不到的網址排除掃描程式**：`/.env`、`/.git/config` 這類有一段以「.」開頭的路徑（`/.well-known/` 除外）不列、不算次數，表下一句話說明不用處理。後端讀取時排除，舊資料一樣適用。
- **手機上還沒開始的案件，撥號是整排主鈕**，排在「家長提早到了」上面；桌機、預覽面板、場次進行中照舊。（QA 報告裡「手機上還顯示 ⌘／Ctrl＋Enter」是我用桌機滑鼠模擬的假象，觸控裝置本來就藏，沒改。）
- **素材庫**：`unnamed.webp`、`facebook.jpg`、臉書數字檔名的卡片，標題改用圖片說明或「用在哪裡」，檔名放第二行；搜尋也比對用在哪裡（打「校園探索」找得到用在校園探索的照片）。
- **範圍**：`backend/`（`operations/crawler_service.py`、`analytics_more_routes.py`、`admissions/funnel.py`、`admissions/schemas/records.py`、`media/routes.py`）、`admin/`（側欄、使用小技巧、漏斗看板、404 面板、案件頁首、素材庫）、`contracts/`（兩個回應欄位、一個查詢參數，都是新增）。沒有 migration，`web/` 沒動。

驗證（本機，Node 22.23.2、獨立測試庫 `ivy_website_qafix1127_test`、stack 用 `ivy_website_qaview1127_test`）：

| 指令／方式 | 結果 |
|---|---|
| 新增與改寫的測試先看到失敗再轉綠 | 後端 4 條（404 掃描 2〔含純函式 1〕、看板比率 1、素材用途搜尋 1）；admin `navSearch.test.ts` 15 條（含自查時抓到的回歸：搜分組名「參觀預約」只剩兩項，已修）、404 面板 1、撥號 1、素材 2、看板 2 條改寫 |
| `npm --prefix admin run typecheck` | exit 0 |
| admin 全套 `VITEST_MAX_FORKS=2 npx vitest run` | 217 檔、3976 passed、1 skipped |
| `npm --prefix web run typecheck` | exit 0（2 條 `Duplicated imports "MediaImage"` 警告是既有的，`web/` 沒動） |
| `npm run test:website` | 171 檔、2591 passed |
| `npm run contract:check` | 契約、狀態機、型別都一致 |
| stack e2e `visit-schedule`、`media.spec`、`admissions-flow`、`visual` | 15 passed（含 macOS 視覺基準） |
| 暫時的 stack 檢查腳本（跑完已刪）：真後端造資料後截圖 1440 與 390 | 看板 50.0%（2/4）＝招生統計 KPI；404 表只剩舊網址、多一句掃描說明；側欄五個詞都命中對的頁；手機撥號鈕 44px 高、在「家長提早到了」上方，觸控下快捷鍵提示不顯示；素材卡片標題與「校園探索」搜尋正確。截圖在 `output/qa-fixes-20261127/` |
| 後端全套 `pytest -q` | 6144 passed、1 skipped（13 分 43 秒） |

沒驗：iPhone 實機、正式站資料下的畫面；其他角色（校區管理者看漏斗看板、櫃台）的實際登入畫面只靠單元測試。

## 2026-11-26 LINE 群組：週報、月報、電話／LINE 點擊小結、四校廣告名單的每校權杖（PR #148，已部署 main `32b55462`，紀錄見 `deploy/README.md`）

使用者問「各校通知群組還可以做什麼」，看完 13 項後挑 7、8、12、13，並回覆「五校粉專不是同一個 FB 帳號在管」。規格 `docs/specs/2026-11-26-line-group-reports-design.md`。

- **週報（總部群組）**：每週一 09:00–12:00 推一則文字。上週送出的預約（口徑同「上週統計」），預約與預繳後面寫與前一週的差（`預約 12（前一週 9，+3）`）；另加一段「上週實際來參觀的（依參觀日）」各校到場、未到場、到場率——依送出日算，上週才預約的多半還沒來。
- **月報（總部群組）**：每月 1 日 09:00–12:00 推一張卡片。合計的預約、到場率、預繳與前一個月比較；每校一條橫條（長度＝預約數 ÷ 五校最大值）與到場率、預繳。橫條用 Flex 的 box 畫，不產圖檔。
- 兩份都是新的通知種類（`weekly_report`、`monthly_report`），後台「LINE 通知」總部群組多兩個開關；**migration 會幫現有的總部群組直接打開**。同一期每個群組只推一次（新表 `line_report_runs`），推失敗下一輪再試、過 12:00 不補。指令「週報」「月報」（總部群組才回）隨時重看，不計則數。
- **電話／LINE 點擊**：每日摘要第一張卡片多一列「昨天官網：按電話 3 次｜按 LINE 5 次」（校區群組只看自己的校，總部群組列各校與不分校區；沒有人按就不放）。摘要 08:00 推，所以是昨天的數字；當天沒有參觀的群組不會為了這個另推一則。指令「今天聯絡」（或 @ 官方帳號＋「聯絡」）回今天到目前與昨天的次數。事件同後台「電話與 LINE 的時段」。文字寫「按」不寫「來電」。
- **四校廣告名單**：每校可以放自己粉專的 token（`WEBSITE_FACEBOOK_<校>_ACCESS_TOKEN`，沒放沿用共用的）；名單有自己的粉專清單 `WEBSITE_META_LEADS_PAGES`（沒設沿用 `WEBSITE_FACEBOOK_PAGES`），加校區拉名單時不會連帶同步那校的粉專貼文。沒設新變數時行為和現在完全一樣。Railway 要設的變數與步驟在 `deploy/README.md`「Meta 名單型廣告」，要本人做。
- **範圍**：`backend/`（新 `notifications/line_reports.py`；`line_group_reports.py`、`line_flex.py`、`line_group_commands.py`、`line_digest.py`、`workers/maintenance.py`、`config.py`、`facebook/graph.py`、`meta_leads/`）、migration `c7a2d9e4b615`（只新增一張表、替總部群組的 kinds 加兩個值，不必先備份）、`admin/`（LINE 通知頁兩個開關與標籤）。API 契約不變，`web/` 沒動。
- **沒驗**：月報卡片與摘要新的一列在手機 LINE 上的樣子、真群組收到的時間；四校 token 與真的名單；Meta App 開發模式能不能讀到一般家長送出的名單（義華也還沒被真名單驗過）。

驗證（本機，Node 22.23.2、獨立測試庫 `ivy_website_linereports_test`）：

| 指令／方式 | 結果 |
|---|---|
| 後端全套 `pytest -q` | 6085 passed、1 skipped、**4 failed**（18 分 39 秒）。4 條都在 `test_line_group_commands_more_20261125.py` 的待追蹤名單，原因是我把摘要卡片多一列的改動誤套到待追蹤卡片（`NameError: contact`）；改掉後沒有再跑全套 |
| 修正後重跑 LINE 群組相關 7 個測試檔（含上面 4 條、新測試、每日摘要、名單） | 107 passed |
| 新測試 | `test_line_group_reports_20261126.py` 10 條、`test_line_group_digest.py` 加 2 條、`test_meta_leads.py` 加 2 條、admin `lineGroupSettings.test.ts` 加 1 條 |
| migration `c7a2d9e4b615` 升版 → 降版 → 升版（測試庫放一個總部群組、一個一般群組） | 總部群組多了兩個種類、一般群組不變；降版拿掉 |
| `npm --prefix admin run typecheck` | exit 0 |
| admin 全套 `npx vitest run --maxWorkers=2` | 209 檔、3897 passed、1 skipped |
| `export_openapi.py --check`、`export_state_machines.py --check` | 契約與 API 一致、狀態機匯出檔一致（`check-contract-types.mjs` 沒跑，契約檔沒變） |

沒跑：`web/` 的測試（沒動）、stack e2e、lint（這個環境沒裝 ruff）。

## 2026-11-27 後台「使用小技巧」補 11 條、修 10 條過期說明、截圖重拍、黏住的分類列（PR #149，已部署 main `5a6a44b4`，紀錄見 `deploy/README.md`）

使用者看正式站 `/admin/tips` 後說「幫我看看可以怎麼優化」，看完建議清單回「都幫我做」。只改 `admin/` 與截圖腳本，沒有後端、契約、migration 變動。規則補在 DESIGN.md「後台：使用小技巧頁」。

- **補沒寫到的頁面**：原本 34 條全在參觀案件、場次、招生入學、官網內容，正式站搜「廣告」「成效」「編班」都是 0 條。新增 11 條：廣告名單、編班表拖拉與復原、編班表選單與整欄貼上（含 9/15、3/15 結算日）、未預繳名單預設只列高潛力、區域分析地圖、Facebook 貼文轉完官網還看不到、網站開關發布後才生效、成效統計（算法、每日數字、匯出）、操作紀錄、LINE 群組驗證、系統狀態。新分類「統計與系統」；頁首從廣告名單、站內通知、成效統計、操作紀錄、系統狀態、LINE 通知點進來會先選對應分類。各校預約方式、個資設定、聯絡片語、總覽本週五校看過，不是藏起來的功能，沒寫。
- **修正過期說明**（逐條對照原始碼）：側欄分組名（11-16 重分組後已沒有可收合的「官網內容」）、更多篩選的「預約來源」改叫「來源」、批次標記按鈕帶人數、「填招生資料」只在參觀案件列表有（總覽沒有）、畫面上沒有叫「場次」的卡、操作紀錄的匯出不是靠匯出授權、「進階設定」要先按「修改場次」、招生統計只有三張表有「查看明細」、內容編輯的按鈕依狀態是「送審／儲存並送審」、「改成自訂」只有家長影片是這顆按鈕（另兩處是總管理者專屬頁、手機活動影片是開關）。「我的帳號」補一句測試通知與移除舊裝置。
- **截圖重拍**：32 張全部用目前的後台重拍（原本都是 11-10 拍的），側欄搜尋那張改打「名額」，跟步驟與說明文字一致；新增「網站開關」「操作紀錄」兩張，共 34 張約 1.0 MB。
- **頁面**：分類與搜尋列在桌機黏在頁首下面，捲到下面換分類會回到清單開頭；拿掉「全部展開」；放在文字下面的截圖限高 440px（即時預覽 780 → 440、寬螢幕預覽 594 → 440），縮小後有「放大」；搜不到小技巧時列出名稱對得到、這個帳號進得去的後台頁面（搜「SMTP」→ 系統狀態）。
- **驗證**（Node 22.23.2）：admin `vue-tsc -b --noEmit` 通過、`npm run e2e:build` 通過；`tips.test.ts` 31 項全過（新增黏住的列、搜不到列頁面、限高與放大、新頁面的分類對照）；admin vitest 全套 209 檔 3,909 項中 11 項 5 秒逾時（都在沒動的 `admissionsRecords`、`admissionsView`、`listUx`、`siteMetaSeo`），這 4 檔單獨重跑 149 項全過。`ADMIN_TIPS_SHOTS=1` 截圖腳本 32 項全過。e2e 環境實測（1440×900 總管理者、390×844 櫃台）：列黏在 64px、`--tips-bar-h` 115px、從 `#tip-system-status` 進來不被蓋住、即時預覽截圖 621×440 且「放大」在圖的右下角、390 寬不黏；axe 掃 `.tips` 0 項。
- **沒驗證**：正式站與真後端沒看；iOS 實機沒試；stack 全套 e2e 沒跑（`a11y.spec.ts` 有 `/tips`）。新條目裡廣告名單、編班、未預繳、區域分析、Facebook 貼文、成效統計、LINE、系統狀態 8 條沒有截圖。

## 2026-11-26 全專案 bug 審查與 high／medium 修正（`claude/fervent-brown-3zx1iq`，未合併、未部署）

使用者要「全專案 bugs 審查」，看完報告後說「從 high 和 medium 開始修」。審查對 `main` `6c185aa`，範圍是 backend/app、backend/migrations、admin/src、web/app、web/server、deploy、scripts、tests/stack（根目錄凍結原型不在內）。切成 37 個審查單元，其中 6 個是跨模組視角：交易與並發、權限與校區範圍、時區、前後端契約、migration、部署與測試。每條候選至少經過一輪對抗式驗證；high、medium 再由第三位獨立驗證者用拋棄式 PostgreSQL 庫、暫存 vitest 或真 Chrome 實際重現。結果去重後 113 條（high 1、medium 15、low 97），另推翻 6 條。審查前既有的後端 pytest、web／admin vitest 與 typecheck、`contract:check` 全部通過，所以這些 bug 原本都沒有測試覆蓋。報告頁沒有進 repo。

修了 high 與 15 條 medium，一條一個提交（編班的兩條合成一個，共 15 個）。每條都先寫一個在原程式上會失敗的測試，再修，最後由另一位審查者看過 diff、把修正撤回確認測試會紅，有問題當場改。新測試都在 `backend/tests/test_bugfix_20261126_*.py`、`admin/src/__tests__/*Bugfix.test.ts`、`web/tests/*-20261126.spec.ts`。

- **（high）每月互動彙總被殘缺紀錄永久覆蓋**（`operations/monthly_service.py`）：判斷「這個月月初是否已被 90 天清除清掉」時看的是 engagement_visits 現存最早一天，而清除會把它往後推。當天清除比彙總先跑（部署重啟一次就會），已完整的月份就被只剩後半段的紀錄蓋掉，畫面仍顯示完整。以正式站起算日 11-13 推算，2027-02 起會開始發生。改看這個月本來的起算日。
- **先補 Email 再改電話，誤送的修改連結不作廢**（`booking/workflow_service.py` `_phone_carried_link`）：今天資安修正的判斷在「改之前已有 Email」時直接略過，事後才補 Email 的預約之後再改電話，陌生人的連結、session 與綁上的 LINE 都留著。改成只看有沒有改電話、有沒有送過通知型訊息。
- **變更信去重併進已部分送達的訊息**（`booking/outbox.py`）：Email 已送、LINE 等重試的變更信仍是 pending，之後的改期、重新產生連結、更正 Email 都被併進去，已送出的那個管道永遠收不到新內容，園方卻看到「已寄出」。現在只併還沒有任何管道送出的。
- **非 UTF-8 的非 JSON 本文讓 422 變 500**（`main.py`）：匿名就能觸發錯誤群組與總管理者推播。422 處理器對 bytes 改用 replace 解碼。
- **素材標籤收下孤立代理字元**（`media/schemas.py`、`media/routes.py`）：存進一筆就讓素材庫列表與所有選圖器永久 500。PATCH 改回 422；既存的壞標籤在列表的 jsonb 轉換與回應裡都略過，存檔即修回。
- **缺額統計漏算下學年新生**（`admissions/roster/service.py`、`calc.py`）：入學 (Y+1,上) 的幼生只收「現在仍是預繳」的，之後退預繳或已入園的，回算到之前的日期也會消失。改成照規格 §6.3、§11 依日期回算。
- **錯誤回報遮蔽的正規式是 O(n²)**（`operations/error_reports.py`、`web/shared/client-error.ts`、`admin/src/utils/errorReport.ts`）：公開端點送一筆長斜線串就讓唯一的 uvicorn 事件迴圈卡 0.5 秒以上（API 本文上限 50000 字時是 15 秒）。網址 query、Email、堆疊位置三條改成逐段掃描，結果與舊正規式窮舉及亂數比對約 386 萬筆完全一致；`client_entry` 先截再遮。
- **Facebook 三支路由等 Meta 時握著 DB 連線**（`facebook/routes.py`）：照片代理、轉成消息、立即同步在下載前先 `db.close()` 還連線，Meta 慢時不再占滿主池讓公開預約 500。
- **參觀案件動作寫到另一筆**（`admin/src/composables/useVisitCase.ts`）：按「家長到了／提早到了」後在招生查詢回來前換案件，會不跳確認框直接把動作 POST 到新的那筆；取消、未到場、改期在確認框開著時按上一頁也一樣。現在按下時記住案件與 generation，等待後換了就不送；等招生查詢也算處理中。
- **校園探索可發布沒照片的場景**（`content/registry.py` 的 publish_blocker、`CampusTourView.vue`、`useContentItem.ts` 的 `publishBlocker`、`web/app/utils/content-overlay.ts`）：官網環境頁出現 `/assets/.webp` 破圖。發布、排程（建立與到期）、核准、還原並發布都擋下並指出是哪個場景；後台先標「缺照片」；官網 overlay 略過沒照片的場景。存草稿照常可以。
- **「複製 Webhook 網址」複製到 `[object PointerEvent]`**（`LineNotificationsView.vue`）：第 1 步的按鈕沒帶參數，預設參數被點擊事件蓋掉。
- **素材上傳中拖放的檔案被默默略過**（`mediaUpload.ts`、`MediaLibraryView.vue`）：佇列上傳中不收新檔，拖放時提示；還有檔案等待時不顯示成功、不關對話框。
- **停用分校確認期間換校，停用到另一校**（`CampusStatusCard.vue`、`BookingSettingsView.vue`）：按下時鎖住校區，途中換校不送出；流程進行中鎖住校區選單。
- **編班：補登預繳連點重複建立、三段目標連續編輯互相覆蓋**（`admin/src/components/admissions/roster/`）：對話框送出中停用並略過重複點擊；缺額表與班級目標輸入框記住打的字（`numberDrafts.ts`），重讀時不再整個重掛清空，只有被後端擋下才回到伺服器的值；三段目標送同一列當下的三個值，依區塊排隊並在排入時記下校別。
- **30 週年吹蠟燭的麥克風一直開著**（`web/app/utils/anniversary/cake.ts`、`AnniversaryCake.vue`）：連點或權限框開著時離頁，串流永遠不關。10-14 盤點列為「已確認、未修」的那條，這次修掉。請求中共用同一個請求，晚到的串流立刻還回去，按鈕請求中停用。

沒有 migration，API 契約不變。兩份規格順手補上新行為：`docs/specs/2026-09-30-parent-self-booking-design.md`（變更信去重）、`docs/specs/2026-11-25-line-notification-messages-research.md` 3.4（先補 Email 再改電話）。

驗證（本機 PostgreSQL 16、Python 3.11、Node 22.23）：後端全套 6,100 項通過（審查前 6,046 項，新增 54 項）；web typecheck 通過、vitest 171 檔 2,591 項通過；admin typecheck 通過、vitest 213 檔 3,903 項通過、1 項略過；`npm run contract:check` 一致。**沒跑**：e2e（`tests/e2e`、`tests/stack`）；後台與官網的畫面改動（按鈕停用狀態、「缺照片」標籤、上傳區停用樣式）沒有在 dev server 用 Playwright 看過。

97 條 low 還沒修。主要幾類：
- 極端日期、NUL 字元、巢狀過深的 cookie、格式不合的 CSV 讓公開或後台端點回 500。
- 三處可能死結，依取鎖順序推論，沒有實測：停課只推 LINE 對上改期、審核對上存草稿、招生預繳對上改家長資料。
- 後台換校或換案件時舊回應覆蓋畫面。
- 官網動畫與 WebGL 資源沒有釋放。
- 部署與測試腳本：`scripts/build-anniversary-media.py` 先刪後驗；e2e 的 `start-api.sh` 沒有清掉 Resend 金鑰。

## 2026-11-26 後台「使用小技巧」搜尋、連結與截圖放大（`claude/magical-ritchie-nxsz8t`，未合併、未部署）

使用者：「https://admin.ivykidschool.com/admin/tips 幫我優化這邊的功能」。版面照 11-20 的可展開清單不動，只修實際操作（vite dev＋假登入，總管理者與櫃台，1440／1280／820／390／360）遇到的問題。只改 `admin/`，沒有後端、契約、migration 變動，截圖沒有重拍。規則補在 DESIGN.md「後台：使用小技巧頁」。

- **搜尋找得到畫面上沒寫的說法**：側欄搜尋用「快捷鍵」把人帶到這頁，但在這頁搜「快捷鍵」「鍵盤」是 0 條；「圖片」（內文都寫照片）、「颱風假」「改時間」「忘記密碼」「報到」也都找不到。`tips.ts` 每條加 `keywords`（不顯示，34 條共 107 個詞；標題或步驟已經有的字不重複列，測試會擋），有寫按鍵的條目自動多收「快捷鍵、鍵盤、按鍵、熱鍵」。
- **選了分類時，別類有符合的會講**：頁首從參觀案件、官網內容等頁點進來都已經選好一類，這時搜「密碼」只會看到「沒有符合『密碼』的小技巧」，其實別的分類有 3 條。現在寫「『參觀案件』這一類沒有符合…，其他分類有 3 條」＋「看全部分類」；這一類有結果時在清單下面寫「其他分類還有 N 條符合」。報讀器念的結果數也加上這句。
- **看得出為什麼找到**：符合的字用 `<mark>` 標出來（標題、步驟、按鍵都標）；搜尋字只在步驟裡時（例如「游標」），收起的列在標題下面列出那一句。新元件 `admin/src/components/TipText.vue`（按鍵 `<kbd>`＋`<mark>`，不用 `v-html`）。
- **展開的那一條寫進網址**：點開就是 `#tip-<id>`（`router.replace`，不多一筆上一頁、不捲動）。原本按「前往參觀案件」去試、再按上一頁，回來整頁都收起來、要重找；現在回來仍展開並捲到那一條。展開的內容多一顆「複製這一條的連結」（不帶分類與只列我能用的），貼給同事打開就是這一條；連結指的那一條被分類或「只列我能用的」濾掉時會先拿掉條件。
- **截圖可以放大**：手機上 1100px 寬的截圖被縮到 296px（字約 3px），看不出要按哪裡。顯示不到原本七成五的截圖整張可以點（右下角「放大」），對話框裡是原本的大小、在框裡上下左右拖。1280 以上的桌機縮得不多，不出現這顆。
- **按鍵寫法**：「按住 `mod` 再點」在 Windows 顯示成「按住 Ctrl＋ 再點」，改成「Ctrl」（`mod+K` 仍是 Ctrl＋K）。
- **驗證**（Node 22.23.5）：admin `vue-tsc -b --noEmit` 通過、`vite build` 通過（小技巧內容仍只在 `TipsView` chunk，41.7 kB／gzip 19.4 kB）；vitest 全套 206 檔 3,864 項通過、1 項略過（跑完之後只再動了 CSS 與測試替身的寫法，`tips.test.ts` 單獨重跑全過）。`tips.test.ts` 19 → 29 項：`splitMatches`／`matchSnippet`／搜尋用字、同義詞、標示與那一句、別的分類還有幾條、網址 hash（點開不捲動、收起與全部收起拿掉）、被濾掉的連結、複製連結（成功與失敗）、截圖放大（手機有、桌機沒有）。vite dev＋Playwright 假登入看 1440／1280／820／390／360：0 橫向溢出、無 console 錯誤；axe-core（WCAG 2.2 AA）在 1440 搜尋＋展開、390 展開、390 放大對話框都是 0 項。實際操作：「快捷鍵、鍵盤、颱風假、圖片、忘記密碼、請假、報到」都有結果；點開時那一列位置不動；「前往」後按上一頁，網址是 `#tip-batch-attend`、那一條展開並捲到頁首下方；剪貼簿拿到的是 `/admin/tips#tip-batch-attend`；櫃台開 `?section=content&mine=1#tip-account` 會拿掉條件並展開。
- **沒做／沒驗證**：使用者頁新加的勾選、最後登入欄與對照表只有 `permissionLabels.test.ts`（規則與後端對表）與上面的瀏覽器檢查，沒有另寫元件測試；stack e2e 沒跑（`a11y.spec.ts` 有 `/tips`，CI 會跑）；真後端與正式站沒看（假登入攔 API）；iOS 實機沒試。沒做的功能：各頁連到單一條、新功能上線提示、互動式導覽、搜尋字寫進網址（11-20 刻意不寫）、側欄搜尋直接搜小技巧內容。

## 2026-11-26 後台成效統計第五輪 UI/UX：類內目次、換分類回到開頭、手機第一屏（PR #145，已部署 main `a994a361`，紀錄見 `deploy/README.md`）

使用者指著正式站 `/admin/analytics` 說「優化這個模組的 UI/UX」。11-20 之後又加了補強七項與 Google 商家檔案，五類現在是 3,693／3,481／5,351／5,669／1,264px（桌機 1440，正式站量級的假資料；資料多時「怎麼來、怎麼逛」到 8,048px；手機 390 寬前四類 5,540～9,250px）。用兩組假資料（比照正式站 11/13 起 14 天、另一組一年份）在 1440／1280／1100／768／390 逐類看，問題是三種：一類裡有什麼、怎麼到某一張表沒有線索；換分類會落在新那一類的中後段；手機第一屏幾乎都是頁首與條件。只動 `admin/`，後端、契約、匯出內容都沒改，沒有 migration。規則在 DESIGN.md「成效統計：類內目次、換分類回到開頭」。

- **類內目次**：條件列第二行列出這一類的表（「怎麼來、怎麼逛」是從哪裡來、貼文與廣告、跨次造訪、進站與離開、瀏覽順序、回訪、時段、Google 搜尋、商家檔案、LINE），桌機跟著條件列黏住。點了捲到那一張、焦點移到那張表的標題；捲動時標出現在看到哪一張。只列畫面上有的（沒有權限、還在讀取的不列）。放不下時左右捲，還有項目的那一邊淡出。
- **換分類回到那一類的開頭**：原本在「怎麼來、怎麼逛」3,000px 處換到「走到預約」，畫面停在同樣的位置，看到的是最後面的「帶著記住的校區回來」；現在回到開頭那一句答案。還在頁面最上面時不動。
- **黏住的條件列最多兩行**：內容區放不下「分類＋條件」一行時（視窗約 1,150px 以下而且側欄展開），條件改和目次同一行，不疊成三行。
- **手機第一屏**：五類從三列（2＋2＋1）改成兩列（3＋2）；裝置與期間同一列；「瀏覽次數」三格數字排一列（原本第三格自己掉到下一列）；頁首說明縮成一句，「每月比較」的說明收進「說明」。390×844、沒有統計異常提示時，第一個數字（或開頭那一句）離視窗頂端：瀏覽與速度 494 → 469px、看了什麼 550 → 469px、怎麼來怎麼逛 451 → 369px，而且多了一排目次。
- **長表先列前 10 項**：「看過哪些內容的造訪比較會預約」（正式站量級 33 列、約 1,500px，預約少的時候後面二十幾列都是 1%～3%）與 Google 商家檔案的搜尋字詞（25 個）。「走到預約」桌機 5,669 → 4,739px。
- **Chrome 真實使用者**：某個裝置完全沒有數據時不留一整欄（原本電腦那一欄三列各寫一次「Chrome 使用者數量還不夠」），改在表格下面寫一句；手機上有數據的那一欄才有位置。
- **Google 商家檔案**：每月的表與搜尋字詞在 1100px 以上並排（原本上下疊、字詞表右邊空著）。資料多時「怎麼來、怎麼逛」桌機 8,048 → 6,902px。
- **爬蟲表（手機）**：類別那一列的說明只佔看得到的寬度（原本照表格寬度排，後半句在畫面外）。
- **無障礙**：單篇消息、活動代碼兩張表在手機上名稱長時會左右捲，補成鍵盤到得了的區域（axe `scrollable-region-focusable`，只有資料多時才測得出來）。
- **看過、沒有動**：「找不到的網址」假資料裡是 `%e6%8b…` 的編碼，查過正式站記的是解碼後的路徑（`web/shared/not-found.ts` 的 `notFoundPath`），不是問題。統計健康檢查的黃色提示手機上約 190px 高，文字沒改。900px 以下條件列仍不黏。

改的檔案：`admin/src/views/AnalyticsView.vue`、新 `components/analytics/AnalyticsToc.vue`、`components/analytics/filters.ts`（`ANALYTICS_SECTIONS`）、`ContentInterestPanel.vue`、`SiteTrafficPanel.vue`、`CruxPanel.vue`、`analytics/BusinessProfilePanel.vue`、`analytics/CrawlerPanel.vue`；測試新 `analyticsToc.test.ts`，改 `analyticsView`、`engagement`、`googleData`、`googleInsights` 四檔。

驗證（Node 22.23.5，雲端容器）：

| 指令／方式 | 結果 |
|---|---|
| `npm --prefix admin run typecheck` | 通過（`vue-tsc -b --noEmit` exit 0）；`npx vite build` 也過 |
| `npx vitest run --maxWorkers=2 --testTimeout=30000`（admin 全套） | 207 檔、3,871 條通過、1 條略過（282 秒）；之後只改樣式與模板縮排，改到的 7 個測試檔重跑 139 條全過 |
| 新增與改到的測試先在改之前的程式上跑（暫時 worktree） | 7 條失敗（另 `analyticsToc.test.ts` 找不到元件），改完後全過 |
| 本機 API（空的測試庫）＋ admin vite，Playwright 把成效統計的 12 支 GET 換成假資料：兩組資料 × 五類 × 1440／1100／768／390 共 40 個畫面，另加 1280 | 橫向溢出 0、console 錯誤 0、axe（WCAG 2.1 A／AA）serious／critical 0 |
| 互動（1440 與 390）：點目次、鍵盤 Enter、3,000px 處換分類 | 表停在條件列下 12px、焦點在該表標題、目次標對項目；換分類後開頭那一句在條件列下 20px |
| 分校管理者（沒有 `admissions.stats`）五類的目次 | 只列畫面上有的：沒有 Chrome 真實使用者、Google 搜尋、商家檔案、LINE、網站來源；console 錯誤 0 |

stack e2e 本機沒跑，PR 的 CI 跑過全綠（`tests/stack` 的 a11y／keyboard 清單含這一頁四個網址）。沒驗：正式站實際資料與登入後的畫面、Safari／iOS 實機（目次的邊緣淡出與條件列的 `@container` 在不支援的舊瀏覽器會退回不淡出、條件自己一行）。截圖與腳本在 `output/analytics-ux-20261126/`（gitignore，不進版控）。

## 2026-11-26 後台營運總覽 UI/UX 第二輪（`claude/brave-einstein-0wx65y`；使用者看過對照圖後要求合併 `main`）

使用者：「https://admin.ivykidschool.com/admin/ 幫我優化營運總覽的ui/ux」。同日第一輪（下面那段，PR #140）已經上線：正式站的 `DashboardView-*.css` 裡有 `today__now`、`task-group`。這一輪在上線版上重拍截圖（vite dev＋Playwright 攔 API 灌假資料；總管理者重度／一般／全空／草稿很多、校區管理者一早、櫃台），只修畫面上看得到的問題，結構不變。規則補在 DESIGN.md「官網後台總覽：今天的行程板」的「2026-11-26 第二輪」。改 `admin/src/views/DashboardView.vue` 與 `admin/src/layouts/AdminLayout.vue`（頁首只動 900px 以下、而且有未讀通知鈕的情況），沒有後端、契約、migration 變動。

- **手機頁首**：有「通知」鈕時頁名只剩約 63px，「營運總覽」折成「營運總／覽」（第一輪列為沒動的外殼問題）。有通知鈕時間距收到 8px、「查看官網」視覺上只留「官網」（「查看」留給報讀器），390／375／360 寬都排成一行；沒有通知鈕時照舊。
- **手機名單列**：校區貼上緣、電話在 44px 點擊範圍中間，看起來像錯開的兩行；改成置中對齊。有電話的列下留白收掉（點擊範圍裡已經有空白），一列 98px → 86px。
- **摘要句**：兩校以上先寫「共 8 組：」；各校照五校固定順序（原本跟著今天誰先來，隔天順序就變）；「N 組結束了還沒標記」放不下時整段換行，不從中間折。
- **右欄寬度**：固定 340px 改成 `clamp(340px, 34%, 400px)`。1440 寬時是 382px，「開放選場次，但沒有可預約的場次」「內容缺少素材或素材還沒處理好」不再折成兩行；1280 以下仍是 340px。
- **要處理的子清單**（排程沒執行、素材問題、草稿）：一項固定兩行，連結在上、狀態在下。原本排同一行、放不下才折，同一張清單有的一行有的兩行；手機上狀態離自己的連結比離下一項還遠。手機補回連結文字和箭頭之間被 `inline-flex` 吃掉的空白。「官網上1 個已刪除」「草稿2 個…」補上數字前的空白。
- **草稿尚未公開**：超過 4 項時先列最近存的 3 項，按「顯示全部 N 項」展開、再按「只列最近 3 項」收回（`aria-expanded`）。這是要處理裡最不急、也最容易變長的一項，十幾列時會把系統提醒與本週五校推到兩三屏之外；排程沒執行、送審、素材問題不收合。
- **「重新整理」**：原本是和內文同色的 12px 字，看不出能按；改成操作色的文字連結鈕。手機上 44px 點擊範圍用負邊距收回去，「更新於…」那一行 44px → 22px。
- **對比**：進行中（淡綠底）列的電話連結只有 4.41:1（13px 要 4.5:1，既有問題，這次 axe 掃到）；淡綠、淡暖底列的電話連結改用 `--admin-accent-hover`。
- **驗證**（Node 22.23.5）：admin `vue-tsc -b --noEmit` 通過；vitest 全套 206 檔 3,862 項通過、1 項略過；`vite build` 通過。`dashboard.test.ts` 新增 8 項，其中 5 項在改版前的檔案上是紅的（另 3 項是「單校不寫共」「4 項以內不收合」「沒有通知鈕不收窄」的對照）；`publishingWorkflow.test.ts` 一項跟著改成「官網上 1 個已刪除」。截圖 6 種情境 × 1440／1280／390（重度、草稿很多、一般另拍 1120／820／375／360）：都沒有水平溢出、沒有 console 錯誤。axe-core 4.14.1（WCAG 2.1 A／AA）掃 6 種情境 × 1440／1280／390：`color-contrast` 0 項。
- **沒做／沒驗證**：使用者頁新加的勾選、最後登入欄與對照表只有 `permissionLabels.test.ts`（規則與後端對表）與上面的瀏覽器檢查，沒有另寫元件測試；stack e2e 沒跑；真後端資料沒看（正式站要登入）。axe 4.14.1 另報 `label-content-name-mismatch`（側欄帳號鈕、頁首通知鈕、「到了／沒來」、帶說明段的待辦連結：看得到的字不在 `aria-label` 裡），都是這次沒動的既有寫法；repo 鎖的 axe-core 4.13.0 這條規則還是 experimental（預設不跑），升到 4.14 之後 `tests/stack/a11y.spec.ts` 會開始紅。1280 寬的重度畫面因為子清單改成兩行，整頁高了約 44px。

## 2026-11-26 資安檢查與六項修正（`claude/confident-faraday-wc9bn2`，未合併、未部署）

使用者要「全方面的資安檢查」。對 `main` `a24df7f`（11-19 審查 `14900354` 之後 97 個提交）分六路唯讀檢查：登入與 session、公開預約、後台資料權限、素材與內容、web 伺服器與兩個前端、外部串接與 webhook。另外看了依賴套件、機密外洩與 CI。**沒有嚴重、高或中風險**；`npm audit`（web、admin、根目錄，含開發依賴）與 `pip-audit` 都是 0；檔案與 git 歷史裡沒有真的金鑰或真實家長個資（repo 是公開的）。使用者看過報告說「好」，修了建議先修的六項（都是低風險，每條在原版程式上先確認測試會失敗）：

- **網站來源 cookie 結尾換行造成 500**（`backend/app/booking/attribution.py`）：驗證用 `re.match`＋`$`，會放過結尾的 `\n`。32 字的活動代碼加換行寫進 `String(32)` 欄位時資料庫回「value too long」，匿名訪客就能讓送單 500、建錯誤群組並推播總管理者，還佔住 11-19 才分出來的 API 錯誤推播節流。全部改 `fullmatch`。
- **LINE 通知型訊息：電話更正作廢連結**（`booking/workflow_service.py` `_phone_carried_link`、`notifications/line_pnp.py`）：打錯的電話收到通知型訊息時，按鈕裡的修改連結就在陌生人手上，陌生人還能用它把自己的 LINE 綁上來、從此收走所有通知；原本只有改 Email 會作廢連結。現在沒留 Email、送過通知型訊息（LINE 沒回「收不到」）的預約改了電話，舊連結與家長 session 一律作廢、家長 LINE 綁定解除。家長自己改的保留正在用的 session、換發新連結隨變更通知送到新電話；園方改的只作廢（後台照既有文字提示「原本的連結已失效，請重新產生」）。沒送過通知型訊息的預約（正式站目前全是）改電話照舊不動連結。
- **LINE 通知型訊息：家長觸發的每案每日上限**（`line_pnp.PARENT_DAILY_CAP`＝3、`booking/outbox.py` 的 `by_parent`）：家長在修改頁一直改電話，一筆預約一天能讓官方帳號對十幾支任意號碼發「預約完成通知」；規格 3.4 寫「一個電話一天最多送幾則」但沒做。現在家長自己觸發的（送出、改資料、改期、取消）每案 24 小時最多 3 則；園方與系統的通知不受影響，變更信去重只併同一種來源。outbox payload 多一個 `by_parent: true`（不是個資）。通知型訊息目前還沒在正式站開，這兩項要在開之前就位。規格 `docs/specs/2026-11-25-line-notification-messages-research.md` 3.4 已改寫。
- **LINE 群組被移出後又回來**（`notifications/line_routes.py` `_is_rejoin`、`_reset_rejoined_group`）：11-19 只解除校區綁定，驗證紀錄與群組名都留著，後台照樣顯示「已驗證」與離開前的名稱，總管理者不用新驗證碼就能再綁校區或設總部群組。現在回來時一併清掉驗證紀錄與名稱（重新向 LINE 取）、取消總部群組。另外離開的 webhook 漏收（部署重啟時回 5xx、同批事件出錯整批回滾）時，拉回來的 `join` 原本什麼都不解除；現在收到 `join` 就當作回來，只有 LINE 標 `isRedelivery` 的舊 `join` 不算。
- **ffmpeg 錯誤輸出不再整段留在記憶體**（`media/metadata.py` 去除拍攝資訊、`media/processing.py` 抽 poster 與兩支 ffprobe）：原本 `capture_output=True`，特製影片（大量壞掉的小樣本）在 `-loglevel error` 下實測 1.3 MB 的檔 2 秒印 13.7 MB，150 MB 的檔推估在逾時前累積數百 MB，可能讓單一 API 程序被砍、預約一起停（要內容編輯以上的帳號才能上傳）。去除拍攝資訊的輸出直接丟掉；抽 poster 改用 `run_keeping_stderr_tail`（邊讀邊丟，只留最後 4 KB 給錯誤訊息）；ffprobe 的錯誤輸出丟掉、stdout 只有一條影像軌的幾個欄位。
- **外站網頁不能把同一個 IP 的登入額度用光**（`auth/oauth_common.py` `started_from_another_site`、`auth/google.py`、`auth/line.py`）：Google／LINE 的登入起點與 callback 和密碼登入共用「每個來源 5 分鐘 100 次」，外站網頁在員工的瀏覽器裡用 `<img>` 打一百次，同一個 IP 的人密碼、Google、LINE 都登不進來。現在 `Sec-Fetch-Site: cross-site`／`same-site` 的起點直接回失敗、不計數（也順帶擋掉從外站連結預先勾好「記住這台裝置」）；沒有握手的 callback 本來就不打外部、不寫稽核，改成也不計數。有握手的 callback 照舊計數。

沒有 migration，API 契約不變（`npm run contract:check` 通過）；web、admin 沒有改動。

檢查報告列了、這次沒修的（都是低風險或資訊級）：內容編輯能在排程發布前改素材替代文字與焦點（`media/routes.py:661` 只看目前上線版本）；「找不到的網址」每日 300 個名額可被匿名回報或假冒爬蟲灌滿；園務同步偽造游標帶極端時間回 500（要有金鑰）；公開頁 CSP 會替文案欄位 attribute 裡的 `<script>` 算雜湊；`/preview` 在後台主機上卻放行第三方分析腳本網域；登出後推播仍送到這台瀏覽器；後台主機轉址遇到非 ASCII 路徑 500；另有約 15 條強化建議（幾個機密設定沒標 `repr=False`、Google OAuth state 不是一次性等）。**要在正式站實測一次**：直接連線自帶 `CF-Connecting-IP` 時 Railway 給的 `X-Real-IP` 會不會被換成那個值（會的話訪客能自選限流與操作紀錄的 IP；11-12 的實測沒涵蓋這個情況）。平台面仍待處理：資料庫沒有自動備份（Railway PITR 沒開）、後台沒有兩步驟驗證。

驗證（本機 PostgreSQL 16、Python 3.11）：後端全套分三組平行跑 6,049 項，1 項失敗是 `test_parent_email.py::test_outbox_payloads_only_carry_ids`（payload 多了 `by_parent`，測試改成允許這個布林旗標、仍擋其他欄位；修正後該檔 16 項全過）；新測試在 `backend/tests/test_security_review_20261126.py` 與 `test_line_pnp.py`、`test_google_oauth.py`、`test_line_oauth.py`、`test_secfix_media.py`；`npm run contract:check` 通過。

## 2026-11-26 後台營運總覽 UI/UX 優化（`claude/laughing-shannon-ucwh7s`，未合併、未部署）

使用者：「可以優化後台營運總覽的 uiux 嗎」。結構照 10-06「今天的行程板」（A 方向）不動，只修現況截圖（假 API，總管理者與櫃台，1440／1280／390）看到的問題。規則補在 DESIGN.md「官網後台總覽：今天的行程板」的「2026-11-26 調整」。只改 `admin/src/views/DashboardView.vue`，沒有後端、契約、migration 變動。

- **今天的名單**：第一組還沒開始的參觀前面畫一條「現在 14:20」線（前後都有參觀才畫，`aria-hidden`）；結束了還沒標記的列整列淡暖色底；摘要句的「N 組結束了還沒標記」加粗用暖色字。沒有名單（今天沒參觀，或只拿到總數）時不寫摘要句，原本上下各一句「今天沒有參觀。」。
- **更新時間搬到日期旁**：「更新於 HH:mm・重新整理」原本在「要處理」標題列，但重讀的是整頁，改放在「今天的參觀」日期後面；手機自成一行。
- **要處理**：排在本週五校前面（要動手的先看）；分「參觀預約」「官網內容」「系統」三組，只有一組時不寫組名；組內急的在前（內容：排程沒執行 → 送審 → 素材 → 內容通知 → 草稿；系統：系統狀態 → 寄送失敗）。每一件的第一行固定是數字、標題、動作（動作靠右），說明與子清單在下面和標題對齊；原本「設定參觀場次」「查看素材庫」會掉到標題和說明中間。手機標題列上的連結維持 44px 點擊範圍但不撐高標題列。
- **常用**：桌機排在今天名單下面（原本在整張板子下面，要處理一長就出了第一屏）；DOM 仍在最後，鍵盤順序與單欄版面不變。
- **本週五校**：自選場次但還可約 0 的格子用警示色；電話、LINE 這類已開放的方式，入口字從「開放」改成「設定」（暫停的校仍是「開放」）。
- **驗證**（Node 22.23.5）：admin `vue-tsc -b --noEmit` 通過；vitest 全套 206 檔 3,854 項通過、1 項略過。`dashboard.test.ts` 新增 6 項（現在線位置與不畫的情況、摘要加粗、更新時間位置、右欄與常用的順序、分組與組名、本週表警示與入口字），其中 5 項在改版前的檔案上是紅的；`dashboard.test.ts` 兩項、`openRequestsUx.test.ts` 一項原本斷言「沒有名單也寫摘要句」，改成斷言空狀態。vite dev＋Playwright 攔 API 灌假資料，拍 1440／1280／390（重度、一般、全空、櫃台）：都沒有水平溢出、沒有 console 錯誤。
- **沒做／沒驗證**：使用者頁新加的勾選、最後登入欄與對照表只有 `permissionLabels.test.ts`（規則與後端對表）與上面的瀏覽器檢查，沒有另寫元件測試；stack e2e、axe 沒跑（新顏色都用既有 token：現在線白字壓 `--el-color-primary`、0 用 `--el-color-warning-dark-2`，對比沿用既有說明）；真後端資料沒看。手機頁首標題「營運總覽」在有通知鈕時會折成兩行，是外殼（`AdminLayout.vue`）共用的問題，沒動。

## 2026-11-25 補 8 條舊 Wix 網址 301（`fix/legacy-redirects-20261125`）

使用者要判讀 GEO 成效後補轉址。正式庫 `not_found_daily`（11-20 起）顯示搜尋引擎與 AI 爬蟲仍在抓舊站的 Wix 複製頁，6 天共 23 次 404，全部是 `migration-checklist.md` 的 #23–#30 待確認項。`LEGACY_REDIRECTS` 補上對應：美術館 → `/curriculum#gallery`，招生說明會 → `/admission`（入學分頁隱藏時去首頁，沿用既有邏輯），2025 冬令營 → `/curriculum`（消息關著，所以不轉 `/news`），生活影片 → `/#life`，仁武子站的特色課程 → `/curriculum`，其他三頁 → `/?campus=renwu#campuses`。`/pk` 不是舊站網址，照舊回 404。

- 同日 Bing Webmaster「AI 成效」報表：3 個月內 Copilot 引用 15 次，其中舊網址 `/一日流程` 7 次、apex 7 次、`/admission` 1 次；這兩個舊網址早就有 301。另外對入學、課程、預約與五校預約頁共 8 個網址送出了索引要求。
- 驗證：`site-redirects.spec.ts`、`admission-toggle.spec.ts` 30 條通過，web typecheck 過。

## 2026-11-25 Google 商家檔案與 Keyword Planner 搜尋量（`claude/sleepy-carson-d23zr2`，未合併、未部署；合併部署後預設關閉）

使用者 11-25 要把廣告成效規格（`docs/specs/2026-11-16-ad-roi-design.md`）的階段二（商家檔案）、階段三（Keyword Planner）先做好，等 Google 核准後設變數即可開。規格 `docs/specs/2026-11-25-business-profile-keyword-planner-design.md`；啟用步驟見 `deploy/README.md` 頂部。migration `c4e7b2a91f63` 只新增六張表。

- **查證後和原稿不同**（2026-11-25 讀 developers.google.com）：兩者都用 Google 帳號的 OAuth refresh token（商家檔案沒有服務帳戶的官方做法）；Google Ads 開發者權杖 2026-09-09 起不再生效，存取等級綁在 Cloud 專案、Keyword Planner 要 Basic；商家檔案的 `BUSINESS_CONVERSATIONS` 已移除，改要 `MESSAGING_CLICKS`；Keyword Planner 地區只有高雄市、三民區、左營區（鳥松、仁武在 Google 的清單裡只有郵遞區號）。
- **商家檔案**（成效統計 →「怎麼來、怎麼逛」，Google 搜尋下面）：背景每天同步每日指標（第一次往回抓到 Google 給得出的最早一天、最多 18 個月；之後重抓最近 7 天）與每月搜尋字詞；按月顯示搜尋／地圖曝光、手機占、電話、路線、網站、訊息，最近一個整月的前 25 個字詞（「少於 N」照實寫）。不隨頁首期間。
- **搜尋需求**（招生統計 → 廣告成效最下面）：總管理者維護最多 50 個關鍵字；背景每週同步最近 48 個整月的 Google 每月搜尋量（繁中、只算 Google 搜尋），新加的一小時內抓；表是關鍵字 × 最近 12 個整月、地區可切。量太少寫「量太少」，不補 0。
- **同步**：`GoogleSyncLoop` 每小時醒來，商家檔案或 Keyword Planner 任一個設定好才啟動；失敗後 3 小時再試；錯誤只記「哪一步（HTTP n）」，後台補一句該怎麼做。`python -m app.cli google-sync` 立即同步一次，設好變數時用來確認。
- **稽核**：`search_keyword.create`／`search_keyword.delete`（後台標籤已補）。
- **驗證**：後端全套 5,966 passed（本機 PostgreSQL 16，26 分鐘）；新增 60 條（設定 15、商家檔案 22、搜尋需求 23）；migration 升、降、再升各一次。admin typecheck 過、`googleData.test.ts` 21 條＋`adsTab`、`labelCoverage` 通過，admin 全套 vitest 205 檔 3,841 條通過、1 條略過；`contract:check` 過；web typecheck 過（只有既有的 `MediaImage` 重複匯入提示）。假 API 在 1440／390 截圖兩塊：橫向溢出 0、頁面錯誤 0（途中修掉一個：搜尋需求表頭的 `.visually-hidden` 跑出捲動框，把手機頁面撐到 919px）。
- **沒驗**：真的 Google（沒有核准的專案與 refresh token）、OAuth Playground 實際畫面、商家檔案資料保留多久與晚幾天、Keyword Planner 收不收區層級的地區（三民、左營失敗時只會在畫面註明，高雄市照常）、stack e2e、`backend/.test_durations` 沒重產。

## 2026-11-25 LINE 群組指令擴充：以總部群組為基準（`claude/keen-cray-rh7a1w`，未部署）

使用者在群組打「@當日參觀」「@待標記」沒有回應（開頭手打的 @ 不算指令），看完可加的指令後說「以總部群的指令為準，我要擴張這個群組的指令」。規格 `docs/specs/2026-11-25-line-group-commands-design.md`。全部是回覆（reply），不計每月則數；校區群組用同一套、只看自己的校區。

- **指令怎麼認**：手打的「@待標記」「＠今天參觀」也認得（全形先轉半形）；同義字「當日／今日參觀」「明日參觀」「這週／本周參觀」「未標記」；短字（今天、名額、休假、說明…）仍只在標記官方帳號或手打 @ 時才認。標記別的成員的訊息不算。
- **指令前加校名**：「義華 今天參觀」「明華校待追蹤」只看那一校（總部群組一次五校，名單容易超過 12 張）；群組沒有服務那一校回「這個群組查不到○○校。」
- **待追蹤**：招生訪視下次聯絡已到的名單（同後台待追蹤「到期」），每筆有「明天／3 天後／1 週後聯絡」與「開啟案件」；只放家長稱呼，不放孩子姓名與電話。下次聯絡這個按鈕放寬成園方自建的訪視也能按（其餘結果欄位照舊只收官網預約建立的）。
- **名額**：今天／明天／指定日期列每個場次「已約 1／2 組」（額滿、已關閉、已開始另標）；本週／下週／@名額（近 7 天）每天一列「剩 3 組（2 場）」。算法同後台月曆。
- **休假日**：近 14 天的休假與停課、原因、那天還有幾筆預約要聯絡。
- **待辦**：各校現在的今天參觀、待標記、待追蹤、停課要聯絡（條件同後台總覽）。
- **統計（只有總部群組）**：本週／上週／本月／上月，各校預約、到場、未到場、取消、待標記、尚未參觀、預繳與到場率；口徑同後台成效統計「預約結果」（依預約送出日）。
- **額度（只有總部群組）**：各官方帳號本月已用／上限，八成以上加註。
- **選單與說明**：只 @ 官方帳號的選單改成兩顆一列、十顆（總部多統計與額度）；輸入「指令」隨時看說明，新成員說明同一份。
- **範圍**：只動 `backend/`（`line_group_commands.py` 改寫解析、新 `line_group_reports.py`、`line_flex.py` 的名單卡與選單、`booking_outcomes_service.deposited_cases`）；沒有 migration、API 契約不變、後台與官網沒改。
- **驗證**：新測試 20 項；LINE 相關與守門測試（狀態機、權限表、schema drift）359 passed；後端全套結果見下方更新。沒驗：真群組裡長文字與卡片在手機上的樣子。

## 2026-11-25 家長通知改用 LINE 通知型訊息（用手機號碼送；PR #135 合併進 main，預設關閉）

使用者要用已認證的總部官方帳號，透過 LINE「通知型訊息」用電話號碼把預約通知送到家長的 LINE。研究、查證過的 LINE 規則與使用者的決定：`docs/specs/2026-11-25-line-notification-messages-research.md`。

- **誰會收到**：沒留 Email、也沒綁 LINE 通知的家長（有 Email 的只收信，使用者決定）。綁了 LINE 的照舊推卡片。
- **範本**：預約成功與變更用 `reservation_completed_zh`、取消用 `reservation_cancellation_zh`、提醒用 `reservation_reminder_zh`；停課沒有合適範本，不送。「查看詳情」按鈕放修改連結（使用者決定；過了線上修改期限不放），取消改連重新預約頁。不放家長姓名、孩子資料。
- **帳號**：新增總部帳號鍵 `hq`（`WEBSITE_LINE_HQ_*`，每校都能選，webhook `/line/webhook/hq`）；`WEBSITE_LINE_PNP_ACCOUNTS` 列 LINE 已開通的帳號；後台 LINE 通知頁每校多一個「通知型訊息」開關（選的帳號已開通才能開）。
- **不重複送**：通知型訊息 API 不支援 `X-Line-Retry-Key`，所以先寫 `line_pnp_messages` 再呼叫 LINE。連不上或 LINE 回 4xx／5xx（422 除外）才刪掉重試；422（這支電話收不到）記 `rejected_at` 不重試；送出後逾時不重送。送達靠 webhook 的 `delivery` 事件（`X-Line-Delivery-Tag`＝outbox 訊息 id）記 `delivered_at`。
- **官網**：這校開了通知型訊息時，預約表單 Email 欄說明多一句「沒填的話…會用 LINE 通知型訊息傳到綁定這支手機號碼的 LINE」。
- **migration `f2b7c4e9a1d3`** 只新增欄位與表。契約與狀態機文件已重產（只改了「給家長的信」那條轉移的條件文字）。
- **驗證**（Node 22，獨立測試庫 `ivy_website_test_pnp`）：後端新測試 `tests/test_line_pnp.py` 21 項通過；後端全套其餘 5906 passed；migration 在另一個空庫 upgrade → downgrade → upgrade 都成功。admin typecheck 通過、vitest 204 檔 3824 項全過（`--maxWorkers=2`）；web typecheck 通過、vitest 168 檔 2572 項全過（第一次跑有 1 項失敗，連續重跑 3 次都沒再出現，看起來是不穩定的既有測試）；`contract:check` 一致。後台 LINE 通知頁在 1440×900 與 390×844 用 Playwright（API 用假資料）截圖確認，沒有橫向捲動。
- **之後要做的**整理在 `docs/website-admin/line-pnp-runbook.md`（申請問題清單、開通步驟、真機驗收、回退、剩下的開發項目）。
- **沒做**：後台案件頁還看不到單筆的送達狀態（寄送紀錄頁在 LINE 收下時顯示已推 LINE）；每日送達則數 API 沒接。**全部只用模擬回應測過，沒有真的呼叫過 LINE**，要開通後用真機驗證。

## 2026-11-25 LINE 通知再加七項：待標記、指定日期、卡片人數與取消方、下次聯絡按鈕、導航、會準時到、從「我的預約」取消（PR #134，已部署 main `25e79bbd`）

使用者看完「LINE 通知還能加什麼」的 11 項盤點後挑了 1–4、8、9、11。規格 `docs/specs/2026-11-25-line-more-features-design.md`。除了「取消通知」照舊用掉 1 則，新的互動全是回覆（reply），不計每月則數。

- **群組「待標記」**：參觀時間已開始、還沒標記到場或未到場的預約（同後台總覽「待標記到場」的條件），新的在前，每筆有已到場／未到場按鈕。@官方帳號選單多「待標記」「下週參觀」。
- **群組指定日期**：「11/28 參觀」（全形也認）、「下週參觀」；@官方帳號時「11/28」「下週」也行。月／日取離今天最近的那一天（12 月查 1/5 是明年）；過去的日子不列名單，改請用「待標記」或後台。
- **群組卡片**：推播卡片、名單、摘要多一列「參觀人數」；取消卡片多「取消方」（家長取消／園方取消）。altText 不變。
- **到場結果卡「下次聯絡」**：明天／3 天後／1 週後的台北 10:00（同後台快捷鍵），寫進招生訪視（`follow_up.update_follow_up`，負責人不動）；稽核沿用 `line.group.recruitment_field`（`field=follow_up_at`、值是天數）。
- **家長卡片「導航到園所」**：預約成功、已變更、參觀提醒三種；後台「五校介紹」填了地圖網址就用它，否則用地址組 Google 地圖搜尋。Email 不變。
- **參觀提醒「會準時到」**：家長按了記下時間與當時的場次（migration `f2b7c4e9a813`：`visit_requests` 加兩個可為 NULL 的欄位），改期後自動不算。後台案件明細多「家長回覆」一列、歷程多「家長回覆會準時到」（來源「家長（LINE）」），群組名單每筆標出來。
- **「我的預約」直接取消**：線上異動期限內每張卡多「取消預約」，按了先回確認卡，「確定取消」帶 5 分鐘的無狀態 token；規則同官網家長頁（鎖列重讀、已確認、期限內，停課日不受限），走同一個 `workflow_service.cancel`，取消方算「家長」。期限過了卡片改寫「請來電」。稽核 `line.parent.cancel`。
- **歷程來源新增 `line_parent`**（後台「家長（LINE）」）：`analytics_service.cancel_reason` 把它算成家長取消。
- **驗證**：後端全套 5,930 passed（含新測試 26 項）；admin 全套 3,823 passed／1 skipped、typecheck 過；`npm run contract:check` 過；migration `f2b7c4e9a813` 降一版再升回 head 各一次。沒驗：真的 LINE 上按鈕的樣子、一對一聊天的 `displayText`、手機 LINE 開導航。

## 2026-11-20 園務同步端點：園務系統定期拉官網招生資料（`feature/ivy-management-sync-api-20261120`；合併部署後預設關閉，設了金鑰雜湊才啟用）

使用者 2026-11-20 裁定：過渡期就要讓園務持續拿到官網的招生資料，**取代**招生規格（`docs/specs/2026-09-30-website-admissions-design.md` §3.2）「過渡期不與園務串接或同步」那一句。官網仍用獨立資料庫、不連園務資料庫；是園務（另一套 FastAPI）定期來拉官網的唯讀 HTTP 端點。規格：`docs/specs/2026-11-20-ivy-management-sync-api.md`。

- **端點**：`GET /api/website/v1/integrations/ivy-management/leads?campus_key=…&cursor=…&limit=…`（limit 1–200，預設 200）。標頭 `X-Ivy-Integration-Key`；每校一把金鑰，env 只放金鑰的 SHA-256（`WEBSITE_IVY_SYNC_KEY_HASHES`，JSON 物件「校區 → 64 位 hex」）。沒設或空物件＝功能關閉，路由不掛、404；不綁 `WEBSITE_ADMISSIONS_ENABLED`（招生關閉時仍回預約，只是沒有招生訪視）。
- **驗證**：不用後台 session（帶有效 session 沒金鑰一樣 401）。沒帶、金鑰不對、該校沒設定、校區代號不認得，一律同一種 401；失敗依來源 IP 限流（5 分鐘 20 次，第 21 次起 429＋`Retry-After`），WARNING log 不記金鑰；成功只記一行 INFO，不寫稽核表。
- **內容**：一筆 lead＝一個家長報名。先是該校沒被排除的預約（`vr:<預約 uuid>`，有招生訪視就帶預繳、註冊、階段），再是沒有預約的招生訪視（`rv:<訪視 uuid>`）。被排除的預約與它的訪視都不回；已匿名化的列個資欄位一律 null。游標分頁（`(created_at, id)` keyset，不用 OFFSET），回應 `Cache-Control: no-store`。
- **主機**：`web/server/utils/admin-host.ts` 把 `integrations` 與 `admin`、`auth` 同級——設了 `NUXT_ADMIN_HOST` 後，這條路徑只在後台主機（`admin.ivykidschool.com`）服務，官網主機（www）一律 404；`x-ivy-integration-key` 靠既有 `x-ivy-` 前綴規則轉送，不必改白名單。
- **沒有 migration**、沒有新表或欄位。契約（`contracts/openapi.json`、`contracts/generated/website-api.d.ts`）已重產；`scripts/export_openapi.py` 用假雜湊讓契約包含這支端點。啟用步驟見 `deploy/README.md`，lead 欄位說明見 `contracts/ivy-recruitment/README.md`「持續同步端點」。

## 2026-11-20 後台成效統計：補強七項的新面板也照可讀性規則走（PR #131，未部署）

PR #130（可讀性）和 PR #129（成效統計補強七項）同一天各自進 main。#129 的新面板寫的時候還沒有可讀性那幾條規則，合在一起後同一頁有兩種寫法（一張表寫 1920、隔壁寫 2,890），手機上也有同類的擠壞。這裡把新面板補齊；只動 `admin/`，後端、契約、匯出內容都沒改。

- **找不到的網址**：手機上網址被擠成三個字一行（「/po／st/2／023…」七行）→ 網址那一欄留 11 個字寬的下限，放不下讓表左右捲。
- **大家在找什麼**（搜尋字詞分群）：第一欄一字一行 → 字詞類的三張表（分群、常出現卻很少人點、搜尋字詞）名稱欄以最長的詞為下限；數字欄表頭只在「點進／官網」「出現／次數」斷行，手機上字詞那一欄多一點空間。
- **家長什麼時候按電話、LINE**：手機上七個時段一次看完（做法同「什麼時候有人看」：格子內距縮小、數字置中、每列的「星期」收起來）。
- **千分位**：每月比較四張表、找不到的網址、爬蟲、電話與 LINE 的次數都用 `formatCount`（比例、停留時間、排名照舊；匯出仍是原始數字）。爬蟲表「最常抓的頁」那一串文字裡的次數沒有改。
- **驗證**：admin typecheck 過；admin 全套 vitest 204 檔 3,820 條通過、1 條略過（新增 3 條、在既有一條裡補 2 個斷言）。假資料（含五支新 API 與搜尋分群）在 1440／1100／768／390、五類截圖：橫向溢出 0、console 錯誤 0。沒驗：`web/`、`backend/` 的測試（沒動到）、stack e2e、正式站真實資料下的畫面。

## 2026-11-20 後台成效統計第四輪：可讀性（PR #130，已部署 main `19a52c2b`，紀錄見 `deploy/README.md`）

使用者說「幫我增加後台成效統計的可讀性」。用假資料（比照正式站 11/13 起算後 8 天的量級、有預約）把 `/admin/analytics` 四類在 1440／1100／768／390 跑起來逐張看，問題集中在兩種：手機上有幾張表擠到讀不了，桌機上數字對不齊、名稱斷在詞的中間。只動 `admin/`，後端、契約、匯出內容都沒改，沒有 migration。規則在 DESIGN.md「成效統計：可讀性」。

- **手機上讀不了的四處**：
  - 「各頁停留」頁面名稱被擠成一字一行（「預／約／參／觀」四行）→ 手機改成一頁一張小卡（名稱＋瀏覽次數一行，停留、10 秒內離開、捲動深度在下面）；桌機照舊是表。
  - 「同一瀏覽器的回訪」第一欄「首／次／觀／測／當／天」六行 → 表轉向：一個行為一列、首次觀測當天與跨日回訪各一欄（桌機也是），兩種造訪的比例左右並排。匯出不變。
  - 每日直條的日期黏成「11/1311/1411/15…」、直條連成一面 → 直條之間留縫；圖表窄時日期只寫「日」，月份留在第一根與換月那一根。招生統計「預約成效」共用同一個元件，一起改到。
  - Chrome 真實使用者的「良好 83%・需要改善 15%・不佳 2%」不換行、蓋到隔壁欄 → 接在數值下面靠左，在「・」後換行。
- **手機上少捲一點**：時段表七個時段一次看完（原本最多人看的晚上、深夜在畫面外）；「各校的興趣與預約」五欄放得下；長表頭只在標好的位置斷行；Google 搜尋的頁面已有中文名稱時不再重複寫路徑。
- **數字**：畫面上四位數以上加千分位（1617 → 1,617；匯出仍是原始數字）。「次數（比例）」同一格的欄位（來源、活動代碼、跨次造訪、進站頁、回訪、記住的校區、瀏覽順序）次數與比例各自對齊，不再因為括號裡字數不同左右跑。
- **名稱**：「直接進站（輸入網址、書籤、看不出來源）」拆成名稱＋下面一行小字；「孩子的一天：翻開「一起用餐」」這類「類別：內容」在冒號後換行、類別淡一階，「點開了什麼」的名稱欄也放寬，桌機上一行放得下；其餘名稱換行時兩行等長、不留孤字；搜尋字詞在空格換行、不拆詞。
- **LINE**：兩張表的字級、表頭底色和同頁其他表一致，寬螢幕並排（原本三欄的校區表拉滿 1,100px，名稱和數字隔了半個畫面）。
- **沒做**：口徑用語（造訪、瀏覽器、跨日回訪）沒有改寫；「走到預約」頁尾的網站來源（和招生統計共用的表）手機上仍是橫捲。
- **驗證**：admin typecheck 過；admin 全套 vitest 203 檔 3,804 條通過、1 條略過（新增 11 條、改 2 條斷言：千分位、每日直條日期的選擇器）。假資料在 1440／1100／768／390 四個寬度、四類截圖，橫向溢出 0、console 錯誤 0；改之前與改之後同一批假資料對照。`web/`、`backend/` 沒動，沒有跑它們的測試；stack e2e 沒在這個環境跑（`tests/` 沒有用到這次改的選擇器）。沒有對正式站資料實測。
- **合併 main（含 #129 成效統計補強七項）**：`README.md`、`DESIGN.md`、`SearchInsightsPanel.vue` 三處衝突，兩邊都保留；#129 在 Google 搜尋新加的兩張表（字詞分群、常出現卻很少人點）也加千分位，同一個面板的數字寫法才一致。合併後 admin typecheck 過、全套 vitest 204 檔 3,817 條通過、1 條略過；五類（含每月比較）在四個寬度重截，橫向溢出 0、console 錯誤 0。#129 的新面板在手機上還有同類問題（找不到的網址路徑被擠成三字一行、字詞分群第一欄一字一行、次數沒有千分位），這次沒動，另外處理。
## 2026-11-20 成效統計補強七項：每月比較、統計健康檢查、AI 助理來源、找不到的網址、Google 搜尋字詞分群、電話與 LINE 的時段、搜尋引擎與 AI 爬蟲（`feature/analytics-more-20261120`，未部署）

使用者問 `/admin/analytics` 還有什麼統計可以做，看完盤點說「這些都做」。規格 `docs/specs/2026-11-20-analytics-more-design.md`。migration `a6c3e9f2d417`：四張新表＋預約來源 CHECK 加 `ai`，只放寬與新增、不改既有資料。

- **每月比較**（成效統計第五類）：內容興趣原始紀錄只留 90 天，定期工作每天把「整個月的紀錄都還在」的月份重算一次存進 `engagement_monthly`，之後一直留著；一列一個月（瀏覽、造訪、手機占、回訪占、每次看幾頁、停留、進到預約頁、送出預約、實際預約），明年同月起每一格下面寫「去年 ±x%」。另有每月來源、表單各步、各頁三張表。
- **統計健康檢查**：昨天瀏覽歸零、內容興趣不到瀏覽兩成、近 7 天官網預約都沒有網站來源、GA4 前天零事件（有設 GA4 資源編號才查）時，成效統計頁頂端顯示；總部 LINE 群組可以開「官網統計異常」（預設不開），每天 09:00–12:00 推一次。
- **AI 助理來源**：來源多一個 `ai`（ChatGPT、Perplexity、Gemini、Copilot、Claude 等的回答裡點進來，含 `utm_source=chatgpt.com`）；廣告仍算付費廣告。部署後才開始分，不回補。
- **找不到的網址**（瀏覽與速度）：訪客看到 404 時記路徑與從哪裡來；搜尋引擎與 AI 爬蟲抓到 404 另記。看 Wix 舊網址要補哪些轉址；留 90 天。
- **Google 搜尋**：字詞多抓到 500 個，分「找我們／帶高雄地名／找園所／其他」四群，另列「常出現、卻很少人點」（曝光 ≥ 20、點閱率 < 2%）。
- **電話與 LINE 的時段**（走到預約）：讀點擊當下的成效事件，算上班時間（暫定週一到週五 8–18 點）以外的比例、星期 × 時段、各校。
- **搜尋引擎與 AI 爬蟲**（瀏覽與速度）：官網伺服器依 User-Agent 認 35 種爬蟲，每分鐘彙總一次，依「AI 即時來讀／AI 搜尋索引／AI 訓練／搜尋引擎／社群預覽／SEO／監測」分組，看抓了哪些頁與錯誤。
- **驗證**：後端全套 5,865 passed（唯一紅燈是爬蟲表欄位叫 `status` 被狀態機守門擋下，改名 `status_class` 後相關 76 條重跑過）；admin 全套 3,804 passed（兩條舊測試補 stub／維護步驟中文後重跑過）、web 全套 2,561 passed；兩邊 typecheck、`contract:check`、deploy 測試過；migration 升降各一次。官網正式建置（fixture）＋假 API 實測：Googlebot／GPTBot 的正常頁、301、404 都進一分鐘彙總，404 不會因內部錯誤頁記兩次，`/_nuxt` 與一般瀏覽器不算；真 Chrome 打開不存在的網址回報 `not_found`（來源搜尋引擎）；直接打 `/api/website/v1/public/crawler-hits` 404。後台新畫面以假資料在 1470／390 截圖：橫向溢出 0、console 錯誤 0、axe 0。沒驗：正式資料下的畫面、GA4 事件數查詢（正式站沒設 GA4 資源編號）、LINE 實際推播。

## 2026-11-20 環境頁：章節卡只留章名、菜單書夾書籤、一天五餐盤子優先、五校分頁都接得上（PR #115，已部署 main `d13b4768`，紀錄見 `deploy/README.md`）

PR #115（11-18）rebase 到 main `bb4a7a47`（接上 11-20 的美術收尾 `b9726e76`）後，使用者 11-20 再指定六處。菜單書與一天五餐比稿兩個方向（私人 Artifact https://claude.ai/artifact/NvhTPbY2W8wZjtDYqfiNQJ ），**兩題都選 A**，比稿參數已移除。規則寫在 DESIGN.md 最上面同日那一節。

- 首屏四張章節卡只留章名，拿掉箭頭與小字，整張卡片仍可跳到該章。
- 五所校園面板拿掉地址與地圖連結，校名下面直接接角落。
- **菜單書看得出能點**：封面後面露出一疊白色書頁、右緣夾一張寫當月的索引籤（手機也看得到）；桌機懸停時書浮起、封面從書脊掀開一點，滑到「看 N 月菜單」按鈕時書也一起動。
- **一天五餐盤子優先**：拿掉盤子上方那排大數字時間，改成掛在盤緣的小牌子；正餐寬欄、水果窄欄；圓點小路照舊穿過盤心。
- **修正：選第 2～5 校時分頁和面板斷開，只有義華接得上。** `.renv-tour-panel+.renv-tour-panel{margin-top:40px}` 原本寫在 `@media (scripting:none)` 外面，隱藏的面板也算前一個兄弟，打開的面板被推下 40px（分頁與面板從重疊 16px 變成相距 24px）；家長上次選過別校，一進頁就是斷開的。改成只在沒有腳本時才有間距，並補回歸測試。
- 同一個 PR 原本就有的：戶外廣場拿掉「明華校」膠囊（後台欄位保留）、「看 N 月菜單」按鈕拿掉箭頭（保留另開分頁的報讀提示）。
- **修正：桌機 Safari 從 `#meals` 進頁、切換減少動態後章節被推走 751px**（PR #115 原本在 WebKit 就會紅，main 不會）。`environment-windows.ts` 的 `anchor()` 判斷「正在看哪一章」只容許頁首線下 1px；WebKit 捲動位置只能是整數，`#meals` 落在 113.4（線在 113），改挑成上一章「六個空間」，換回釘住版面後那章長高 751px。判斷線改成多留 `ANCHOR_SLACK = 4`。PR #115 拿掉章節卡小字後版面剛好帶小數才觸發，main 也有同樣的潛在問題。
- 測試：`environment-windows-20261117.spec.ts` 補分頁銜接、盤子優先、菜單書、章節判斷容差四條；`:has()` 守門改成也放行「`.renv-meals-top:has(` 開頭、最外層沒有逗號」的獨立規則，`color-mix` 守門改成「每個都包在 `@supports` 裡」；渲染快照更新。

驗證（Node 22.23.2，本機 fixture dev server 3232）：

| 指令／方式 | 結果 |
|---|---|
| `npm --prefix web run typecheck` | 通過（只有 main 既有的 `MediaImage` 重複匯入提示） |
| `npm --prefix web run test:unit` | 167 檔、2,530 項通過 |
| 後台 `environmentPageView`、`environmentPageDraft`、`pageCopyFields`、`previewProtocol`、`engagement` ＋ `admin typecheck` | 140 項通過、型別通過 |
| `npx playwright test -c playwright.environment.config.ts`（Chrome／WebKit × 桌機／手機） | 修正前桌機 WebKit「切換減少動態」穩定紅（暫時 worktree 對照：PR #115 原提交紅、origin/main 綠、只套 PR 的元件修改就紅）；修正後 45 過 2 略過 1 紅，紅的是負載 22 時手機 WebKit「五校分頁」，單獨連跑兩次都過 |
| Playwright 逐校點分頁量分頁底與面板頂（1440、390） | 五校都重疊 16px（修正前第 2～5 校相距 24px） |
| Playwright 320–1920 十種寬度 | 無橫向捲動、文字不重疊；320 寬索引籤不出畫面 |
| Playwright 一般動態捲到一天五餐 | 盤子與時間牌一起上桌（縮放），沒有頁面錯誤 |
| axe（章節卡、餐點、五所校園；1440／390 × 預設／明華／仁武） | 0 違規 |

沒驗：iPhone／Safari 實機、stack e2e。

## 2026-11-20 招生統計區域分析：往下捲時地圖不再壓在頁首與條件列上面（PR #128，已部署 main `2b088671`，紀錄見 `deploy/README.md`）

使用者截圖：正式站 `/admin/admissions-stats?sub=area` 往下捲，地圖蓋住頁首（使用小技巧那一列）與黏住的條件列（校區、學年、分頁）。Leaflet 的圖層與控制鈕自帶 z-index 200–1000，地圖外框 `.area-map__frame` 原本只有 `position: relative`，沒有自成一層，這些圖層就直接跟頁首（10）、條件列（5）比。PR #125 讓條件列黏住之後才明顯（頁首本來就黏著，同一個問題早就有，只是蓋到的範圍小）。只動 `admin/` 一行 CSS 與 `tests/stack`，規則寫進 DESIGN.md「招生統計：四類導覽與黏住的條件列」。

- **修法**：`.area-map__frame` 加 `isolation: isolate`，把 Leaflet 的圖層關在地圖裡。框內的載入字、通知、移動地圖鈕與地圖圖層的相對順序不變。沒有反過來把頁首、條件列的 z-index 往上追（只解這一個元件，追到 2000 還會蓋住 Element Plus 的下拉與對話框）。
- **驗證**：正式站在新分頁暫時注入同一條 CSS 量過（只讀 DOM，沒改資料）：修前在頁首、條件列的位置點下去最上層是里界 `<path>`，修後是頁首與條件列，地圖本身的里照樣點得到。新增 stack e2e「地圖捲進黏住的頁首與條件列底下時被蓋住，不壓在上面」，修前紅（「地圖壓在頁首上面」）、修後整份 `admissions-area.spec.ts` 22 條全過；admin typecheck 過，`areaMap`／`areaTab`／`areaSidePane` 單元測試 231 條全過。

## 2026-11-20 後台成效統計第三輪 UI/UX：條件列黏住、每一類先講答案、沒有資訊的表不佔版面（PR #127，已部署 main `1f856c21`，紀錄見 `deploy/README.md`）

使用者指著正式站 `/admin/analytics` 說「優化這整個區塊的 UI/UX」。11-19 cookie 統計加了六張表後，四類分別是 1,400／3,400／4,600／2,800px；條件列捲走就換不了分類與期間；「怎麼來、怎麼逛」「走到預約」最上面排的是樣本最少的 cookie 表（8 次可分類的造訪、5×6 全是 0 的去向表），真正回答問題的來源表與預約表單排在第三、第四張。只動 `admin/`，後端、契約、匯出都沒改，沒有 migration。規則在 DESIGN.md「成效統計：條件列黏住、每一類先講答案」。

- **條件列黏在頁首下面**（分類、裝置、期間同一列；900px 以下不黏）。用 Tab 走到被它蓋住的位置時，捲動多留一列的高度。
- **每一類先講答案**：「怎麼來、怎麼逛」「走到預約」開頭多一句話（例：「280 次造訪裡，最多是直接進站（151 次，54%），其次是搜尋引擎（49 次，18%）」「280 次造訪裡，69 次進到預約頁（25%），0 次送出預約」）。面板重排：來源、活動代碼、跨次來源在左欄，進站頁、瀏覽順序、回訪在右欄；預約表單與各校興趣排最前面，再來是各校去向、內容與預約、記住的校區。
- **沒有資訊的表不佔版面**：沒有紀錄的表收成一列（標題＋一句話，位置不變）；整段期間沒有人預約時，「看過哪些內容…」不排一整排 0%，各項次數收在下面；各校去向每一格都是 0 時只寫一句話；多欄的各校表 0 淡一階。
- **長清單先列前 10 項**：「點開了什麼」、Google 搜尋的字詞與頁面可以展開看全部（匯出仍是全部）。
- **每日直條**：限寬（天數少時不再是一整面色塊）；10 天以內每根上面寫數字、下面寫日期。招生統計「預約成效」的每日圖共用同一個元件，一起改到。
- **小修**：「從哪裡來」造訪旁寫占比；回訪表數字欄表頭靠右；手機上校名不再拆成一字一行；「網站來源」的期間和整頁同一段（不早於 11/13）、日期用斜線，和上一張面板之間補回間距。
- **驗證**：admin typecheck 過；全套 vitest 203 檔 3,794 條裡 16 條 5 秒逾時（機器負載 70 上下，都在沒動到的檔案），那 8 個檔放寬逾時連同這次改的 4 個測試檔重跑 299 條全過。假資料（比照正式站 11-20／有預約的 28 天）在 1470／1280／390 截圖，橫向溢出 0、console 錯誤 0、axe 0。stack e2e 沒在本機跑。

## 2026-11-20 後台招生統計：四類導覽、黏住的頁首條件、可排序的表（PR #125，已部署 main `738e3118`，紀錄見 `deploy/README.md`）

使用者要看「怎麼優化招生統計這整個模組的 UI/UX」。評析 25/40，主要問題：十二個子分頁平鋪成一排（1440 寬只看得到十個半）、頁首條件對哪一頁有效看不出來、捲下去換不了分頁、表格不能排序。導覽比稿 `design/admissions-stats-directions-20261120/`（Desktop 工作區，不進版控）A 分類＋分頁、B 頁內左欄、C 收進側欄，**選 A**。只動 `admin/` 與 `tests/stack`，後端、契約沒改，沒有 migration。規則在 DESIGN.md「招生統計：四類導覽與黏住的條件列」。

- **導覽**：上層四類（招生轉換／參觀預約／區域與市場／五校與廣告），下層是該類的分頁；「資料匯入」移出分頁列，在分類右邊。整塊黏在頁首下面（900px 以下不黏）。網址的 `sub` 不變，舊連結照用。「參觀預約」子分頁改名「預約成效」（和分類同名）。
- **頁首條件只出現在用得到的分頁**：不分入學學年學期的分頁不顯示學年學期（原本是停用），五校比較與廣告成效不顯示校區。廣告成效原本誤掛「統計範圍：義華・115 學年」，一併修掉。頁首的說明句、「統計範圍」那行拿掉，只留資料時間。
- **統計表**（班別、來源、接待）：數字欄可排序；可能範圍畫成區間條（色條是範圍、點是實際值、虛線是全體平均）；欄數少的表限寬 760px；「未填寫」固定排最後。接待 × 年級的格子拆成兩行。欄位、口徑、匯出都不變。
- **總覽**（區塊順序與比率上色照園務不動）：參考月份只留標題列那一處；補回園務本來就有的月度圖（上面預繳率、下面參觀人數）；「本範圍合計」分主次；警示依嚴重度排；沒有變化寫「持平」。
- **未預繳**：三張數字卡可以點（篩名單並捲過去）；「查看」直接到訪視明細開那一筆（網址多一個 `open`）。
- **預約成效**：期間與更新時間在分頁頂端寫一次，各卡註腳只留單位；卡片裡的小卡攤平；第一張表改名「各校預約」（原本也叫「五校比較」）。
- **沒做**：來源「合併相近寫法」（合併後的可能範圍要後端用同一支函式算，另開）；總覽重排與比率上色（會和園務分歧，使用者裁定不動）。

## 2026-11-20 環境頁美術收尾（PR #123，已部署 main `b9726e76`）

使用者請我看 `/environment` 的 UI 美術還能怎麼優化。評析找出六類問題，照片那一類（教室、套房式衛廁、健康把關、衣物保暖四張最弱）這次不動；其餘做成前後對照給使用者看過，回覆「都幫我修」。規則寫在 DESIGN.md「環境頁美術收尾」。

- 章頭的一句話收回大標正下方；校園環境的章頭改靠左，四章一致。
- 五顆心打開時，小心形裡先是那顆心的顏色，相連時才褪成照片（原本會露出糊掉的書櫃、切一半的臉）。
- 五件照顧小事的說明 16px → 17.3px。
- 遊樂區的黃色文字積木只有內容高、和照片站在同一條底線；視窗高 720 以上，積木上方放一顆珊瑚橘的球。
- 六個空間舞台：六個形狀的底都貼著底線（半圓不再浮在半空），說明貼底、緊接六顆進度積木。
- 五所校園面板：照片加一圈米白窗框；左欄沒選中的角落不畫半透明底。
- 結尾（桌機）：三塊連結積木高低錯落、底邊切平，站在頁尾上緣。
- 首屏拱窗展開途中，右下那塊綠色小積木不再從橫幅露出一截。

改的檔案：`web/app/assets/css/environment.css`、`web/app/utils/environment-windows.ts`（`heartsFrame` 多回傳 `tint`、`stopShapes` 的半圓貼底）、`web/app/components/EnvironmentContent.vue`（五顆心照片層多一個色片 span）；測試 `environment-windows-20261117.spec.ts` 兩條斷言跟著改、逐字快照更新（差異只有那個色片 span）。

驗證（Node 22.23.2，本機 fixture dev server 3241）：

| 指令／方式 | 結果 |
|---|---|
| `npm --prefix web run typecheck` | 通過（只有 main 既有的 `MediaImage` 重複匯入提示） |
| `npm --prefix web run test:unit` | 165 檔、2,503 項通過 |
| 後台讀官網原始碼的 4 支（`environmentPageDraft`、`pageCopyFields`、`engagement`、`previewProtocol`） | 109 項通過 |
| `node scripts/page-copy-stress.cjs /environment`，一般與 `STRESS_MOTION=1` | 320／390／820／901／1024／1100／1440 全部通過 |
| Playwright 量遊樂區球、舞台說明、結尾積木（901–1920 寬、600–1080 高九種視窗，內建與上限字數） | 球不碰章標題、說明不壓進度積木、結尾三塊底邊切齊站在頁尾上、無橫向捲動 |
| `tests/e2e/environment-windows.spec.ts`（Chrome／WebKit × 桌機／手機） | 第一輪 37 過 9 紅，只重跑紅的 5 過 4 紅。紅的都不是版面斷言：重新整理後 5 秒內模組還沒載入、dev 模式 `_nuxt/builds/meta/dev.json` 被中斷記成主控台錯誤、瀏覽器 session 斷線、開分頁就花 15 秒而整項逾時（桌機 WebKit 五校分頁那一項 trace 裡每個斷言都通過）。當時本機負載 22–36（其他 session 在跑測試），沒有在低負載下重跑。PR #123 的 CI（正式建置、乾淨環境）E2E 三段 23＋186＋83 全過，含環境頁四組視窗 |

| 部署後正式站（Playwright，擋追蹤、POST 本機回 204） | `release.json` base_commit `b9726e76`；1440×900 與 390×844 的八處改動都生效、無橫向捲動、無頁面錯誤 |

PR 與上線經過、Railway 部署見 `deploy/README.md` 同日段落。沒驗：stack e2e（CI 有跑）、iOS／Safari 實機。

## 2026-11-20 成效統計資料核對與修正（PR #124，已部署 main `fc42b711`，紀錄見 `deploy/README.md`）

使用者要確認正式站 `/admin/analytics` 的資料正確性。用已登入的後台唯讀抓 API、逐張表對照算法：加總、比例、中位數、時段（台北時間）都對，但資料本身有四個問題，使用者說「全部都幫我修」。

- **混進上線前與內部流量**：網域 11-11 13:55 才切到新站，「近 28 天」2279 次瀏覽有 965 次（42%）是 10/24–11/10 的內部瀏覽；11-12 單日 250 次造訪（28 天 544 次的 46%），239 次直接進站、152 次只看 /about（當天 /about 上線驗證與首屏文案量斷行都用自動化瀏覽器跑正式站），把停留、直接進站比例、時段熱圖都拉歪。
  - 後端新設定 `analytics_stats_start`（`WEBSITE_ANALYTICS_STATS_START`，預設 **2026-11-13**；測試設 None）：瀏覽與速度、內容興趣的期間碰到它就從它開始，上一期有任何一天在它之前就不比。紀錄照留、不刪。Google 搜尋與 LINE 的期間在後台截（`searchPeriod`），整頁同一段；期間文字補「官網 11/13 起才列入統計」。
  - 官網第一方統計（瀏覽、速度、內容興趣、預約鈕與聯絡點擊）新閘門 `statsAllowed`：「不要追蹤」之外，`navigator.webdriver`（Playwright、Lighthouse）、爬蟲與無畫面瀏覽器（沿用錯誤回報的 `isAutomatedUserAgent`）、登入過後台的瀏覽器都不送。後台登入或恢復登入成功時寫 `ivy_staff=1`（admin 子網域寫在上層網域 `ivykidschool.com`，約 400 天，登出不清）；GA／Pixel 不看這兩條，照舊只看 DNT／GPC。
- **測試預約被算成實際預約**：期間唯一一筆預約是 11-17 標成「測試」排除的案件，成效統計卻在「實際預約」「送出預約的造訪」「預約成功」都算 1（招生統計正確顯示 0）。「各校的興趣與預約」的實際預約改讀案件：官網送出、沒被排除（`exclusion.not_excluded()`），和招生統計 `web_cases` 同口徑；後台補登的不算。瀏覽器回報的「送出預約的造訪」連不回案件，改由上面的後台人員閘門擋住之後的測試；已經寫進去的那一筆另外清（見 deploy/README）。
- **五校預約頁瀏覽漏記約六成**：`/visit` → `/visit/<校>` 共用頁面實例、沒有 `page:finish`，第一方瀏覽統計沒記（11-11 起 36 次，內容興趣 96 次）。比照 11-19 GA 的修法，換頁完成時 `reusesPageInstance` 就補記一次。
- **小問題**：Google 搜尋的頁面路徑解碼成中文；404 等錯誤頁（例如關掉的 30 週年頁）不再算瀏覽與造訪。核對時 0.18% 顯示成「0%」的問題，PR #120 已改成小比例顯示兩位小數，這裡不另外改。

驗證：合併 PR #120 前後端全套 5825 passed／1 skipped、web 全套單元 2507（一支負載逾時單獨重跑過）；合併 main（`6e724910`，含 #120）後重跑相關的後端 172、web 159、admin 112，web／admin typecheck、contract:check 都過。畫面只多文字（期間後面的起算說明、排除說明、解碼後的路徑），沒有跑 Playwright 截圖。

已寫進正式庫的那一次測試預約造訪要另外清：`output/analytics-data-20261120/remove-test-booking-visit.sql`（Desktop checkout，未進版控；`-v apply=0` 試跑、`apply=1` 提交，筆數對不上會自己停），11-20 上午使用者已用 `railway ssh` 跑完（刪 3 列，刪前已備份）。

## 2026-11-20 後台「使用小技巧」搬到頁首＋小技巧頁改成可展開的清單（PR #122，已部署 main `7b84998f`，紀錄見 `deploy/README.md`）

使用者：「幫我優化 /admin/tips，使用小技巧移到頂部區塊」（附「營運總覽」頁首截圖）。

- **入口搬到頁首**：每一頁頁首「查看官網」左邊多一顆「使用小技巧」（燈泡＋字，900px 以下只留燈泡、字給報讀器，44px），側欄最後那一項拿掉；側欄搜尋「教學」「說明」「怎麼用」仍找得到（`nav.ts` 的 `SEARCH_ONLY_GROUP` 改成 `SEARCH_ONLY_GROUPS`，「個人」我的帳號＋「說明」使用小技巧）。在小技巧頁上標成目前位置。
- **從哪一頁點就先打開那一類**（`admin/src/tips/pageSections.ts`，小檔，不把 tips.ts 內容拉進主程式）：參觀案件與案件明細→參觀案件、參觀場次→參觀場次、招生入學／招生統計→招生入學、官網內容／素材庫／發布紀錄→官網內容、使用者／我的帳號→帳號；其他頁打開全部。
- **小技巧頁**：原本 34 張卡片連截圖一路攤開（1440 寬整頁約 15,900px），改成每類一個面板、每條一列（標題｜誰能用），點標題展開步驟、前往連結與截圖，全部收起時約 2,540px。「誰能用」寫在面板標題列一次，900px 以下排到標題下面。加「全部展開／全部收起」與搜尋（標題、步驟、誰能用、分類名；⌘K 與 Ctrl＋K 兩種寫法都對得到；空白分開的字都要對到；不寫進網址），找不到時有「清除搜尋」，結果數量給報讀器念。收起的內容用 `hidden="until-found"`：⌘F 找得到並自動展開。從 `#tip-<id>` 連進來那一條自己展開。分類與「只列我能用的」照舊寫在網址；選了某一類又搜到 0 條時那顆分類鈕留著。
- **驗證**（Node 22，本機負載 15–32）：admin `typecheck` 通過、`vite build` 通過（小技巧內容只在 `TipsView` chunk）；vitest 全套 196 檔，第一輪 3 檔失敗：`adminUx` 字級規則（圖示寫了 px，已改 token）是真的，`siteMetaSeo`、`admissionsRecords` 是負載逾時，單獨重跑全過；修正後相關 34 檔與其餘 162 檔分批重跑全過。新增測試：頁首連結位置與各頁帶的分類、側欄不再列、展開／全部展開、`until-found`／`beforematch`、`#tip-<id>` 自動展開、搜尋。vite dev＋假登入用 Playwright 看 1440／1280／390／360：0 橫向溢出；axe（WCAG 2.2 AA）serious／critical 0，只有「全部展開」滑鼠停著時 4.43:1——是全後台 `el-button` 預設 hover 配色，原本就有。**沒跑**：stack e2e（`a11y` 有 `/tips`，CI 會跑）；macOS `visual` 四張基準要重拍（頁首多一顆、側欄少一列，基準本來就待重拍）。

## 2026-11-19 後台登入頁改版：方向 1「後台的第一個畫面」（PR #121，已部署 main `65f338ea`，線上 `738e3118`，紀錄見 `deploy/README.md`）

使用者從第六輪比稿（`design/admin-login-directions-20261119/`，Desktop checkout 未追蹤）選方向 1。登入頁長在後台的殼裡：左邊是 64px 的收合側欄（同後台收合後的圖示欄），右邊是後台淺色工作區，台灣時間的問候語（早安／午安／晚安）＋「官網後台登入」，顏色與控制項跟後台內頁同一套（青藍）。原本的大校徽與白卡拿掉。

- **登入成功的轉場**：支援 View Transition 的瀏覽器，登入頁的側欄與 `AdminLayout` 的 `.side` 同名（`view-transition-name: admin-side`），原地展開成真的側欄、右邊交叉淡入起始頁；不支援或減少動態就直接換頁。只在登入那一次（`html.is-entering-admin`）套用。
- **回訪者**（`admin/src/composables/lastSignIn.ts`）：登入或恢復登入成功時，在這台瀏覽器的 localStorage 記下 Email、側欄同一套的名字與「角色・校區」；下次打開是「早安 林老師」＋「用 LINE 繼續」（或只問密碼），可「換帳號」、「改用密碼登入」。**主動登出就忘掉是誰**（共用電腦下班），逾時被登出不忘。上次的方式另存、登出不清，用來標「上次使用」並排前面；Google／LINE 要導回後台恢復登入成功才算（按下時先放 sessionStorage）。清除時機是 Claude 的取捨，使用者 11-20 直接要求部署，沒有另外改。
- **表單**：「帳號」改叫 Email、拿掉星號與重複的提示字；顯示密碼改成有名稱與狀態的按鈕；大寫鎖定提醒；「忘記密碼」點開才說明（畫面在標籤右邊、鍵盤順序在密碼欄之後）；帳密錯誤、限流、被導回原因改成表單內的一列（不再用 el-alert）；只有滑鼠鍵盤的電腦才自動聚焦。
- **LINE 內建瀏覽器**：LINE 登入排第一，Google 改成「用瀏覽器開啟，改用 Google 登入」（`openExternalBrowser=1`）。
- 900px 以下（後台改抽屜選單的寬度）側欄變成頂端深色列；矮筆電（1366×657、1280×720）登入鈕在第一屏。
- **「記住這台裝置 30 天」**（下一段 PR #117，11-20 rebase 時已在 main）：新登入頁沿用同一個 `remember` 與 `remember=1`，勾選框改成原生 checkbox（`data-test="login-remember"` 不變），放在登入鈕上面；回訪者的「用 LINE／Google 繼續」上面也有，勾了網址就帶 `remember=1`。`line_other_browser` 的提示一併搬過來；回訪者從 Google／LINE 失敗導回來（取消、逾時、開到別的瀏覽器）時，密碼欄下面多一個「使用 LINE 登入」原地再試，沒綁定與限流不給。`rememberDevice.test.ts` 每個測試後清 localStorage（登入成功會記住回訪者）。
- 新增色票 `--login-soft`、`--login-ring`、`--login-spinner-track`，字級例外 `--text-display`／`--text-display-sm`（只給登入頁問候語，`adminUx.test.ts` 守門）；拿掉不再用的 `--login-crest-shadow`（`--login-bg` 留給設定新密碼頁）。stack 的兩個登入步驟改用 `getByLabel('Email')`；登入頁視覺基準用 `page.clock.setFixedTime` 固定在 11-19 週四早上（問候語、日期才不隨拍攝時刻變），`login-chrome-darwin.png` 已在 macOS 重拍。
- 驗證：admin typecheck 通過；全套單元測試 196 檔 3,680 項中 3,677 項通過、1 項略過，2 項在機器高負載下逾時（`admissionsRecords`、`environmentPageView`），單獨重跑 80 項全過；新增 `loginReturning.test.ts`（併入記住裝置後 21 項）。11-20 rebase 到 main（含 #117）後：typecheck 通過，登入相關 9 檔 214 項通過；stack 重 build 後 a11y、audit-client-info、password-reset、keyboard、sidebar-collapse、visual 54 項全過；假 API 重截 15 種狀態仍無溢出，1366×657 登入鈕底在 460px，鍵盤順序 Email → 密碼 → 顯示密碼 → 忘記密碼 → 記住這台裝置 → 登入 → Google → LINE。本機 vite＋假 API（`output/login-rail/`）截 15 種尺寸與狀態都沒有水平溢出、登入鈕都在第一屏；實測帳密錯誤（焦點回密碼欄並全選）、成功登入與轉場、鍵盤順序（Email → 密碼 → 顯示密碼 → 忘記密碼 → 登入 → Google → LINE）；axe 掃五種狀態沒有 serious／critical。
- stack e2e（11-20 本機 macOS，`npm run e2e:build` 後跑 a11y、audit-client-info、exports、keyboard、password-reset、roles、sidebar-collapse、visual 八組）：64 項中 63 項通過；`keyboard` 的「1440px：後台主要頁面沒有橫向溢出」第一次卡在五校介紹頁（右側預覽還在「正在確認管理身分…」，該項跑了 50 秒），單獨連跑兩次都通過，判斷是預覽載入慢的偶發，與登入頁無關。
- 沒驗證：Safari（View Transition 18 起才有）、Firefox、iOS／Android 實機、真的 LINE 內建瀏覽器與真的 Google／LINE 往返沒測。

## 2026-11-19 前台 cookie 帶來的後台統計補齊（PR #120，已部署 main `70b39bc7`，紀錄見 `deploy/README.md`）

接在 ChatGPT 的 `feature/analytics-journeys-20261118`（`c313ad24`，11-18「各校預約去向、回訪與來源統計」）之後：保留可用的部分、修掉審核發現的問題，再補齊 11-19 盤點的 8 項。規格與審核結論：`docs/specs/2026-11-19-cookie-stats-design.md`。

- **網站來源**（招生統計 → 參觀預約；成效統計「走到預約」看授權校區合計）：多了「第一次來源 × 預約前最後外部來源」（含到場、預繳，算出廣告助攻）、「從第一次進站到送出預約隔了幾天」（依第一次來源拆列、含中位數，分段到 31 天以上）、「家長自填 × 網站記到的第一次來源」對照、「這台裝置記住預約」使用次數。
- **廣告成效**：每個廣告平台多一欄助攻（最後一次口徑）／收尾（第一次口徑），不分攤花費；頁底新增「回傳廣告平台（近 30 天）」：各平台已送／待送／失敗／略過、最近的問題、預約帶得到識別碼的比例（`GET /admin/admissions/ad-conversions`）。
- **同一瀏覽器的跨次統計**：`ivy_src` 多一組隨機代號 `i`，內容興趣回報改帶同源 cookie，官網代理轉給 API，API 只存 HMAC 後的 `engagement_visits.browser_key`（不寫進預約、90 天清掉）。成效統計新增「同一瀏覽器的跨次造訪」（預約前來了幾次、最早來源之後有沒有預約），「看過哪些內容比較會預約」可切「同一瀏覽器（跨次）」。
- **記住的校區**：內容興趣回報帶 `pref`（造訪開始時 `ivy_campus`），成效統計「走到預約」新增「帶著記住的校區回來」。
- **App 內建瀏覽器重新整理**：只靠 User-Agent 認出的 LINE／FB／IG 來源不再蓋掉當天的廣告來源（11-16 已知問題）。
- ChatGPT 分支的處理：各校預約去向的「完成線上預約」改成比照各校實際預約數的權限（沒權限回 `null`、畫面「—」）；預約表單送出流程的改寫還原（超出範圍、動到預約核心），只留場次有無的記錄；`_rate` 小比例不四捨五入還原。首頁五校卡「切到這一校」改在 `pick()` 計數（鍵盤、拖曳、鄰卡、進度點都算，重選不算）保留，**口徑從部署日起改變**。
- migration `d8b1a9e5c274`（ChatGPT 版擴充）：`engagement_visits` 加 `returning`、`browser_key`（含索引）、`campus_pref`，新表 `visit_remembered_daily`；只新增，不需備份閘門。
- **待使用者**：隱私權政策分析 cookie 那段要補一句匿名代號的說明（擬稿在規格「上線前要做的事」）；11-20 部署時尚未補。

## 2026-11-19 後台「記住這台裝置」保持登入 30 天＋手機 LINE 登入修正（PR #117，已部署 main `71038291`）

使用者要求後台保持登入、做 30 天。登入頁密碼欄下方加「記住這台裝置 30 天」勾選框（預設不勾，旁邊寫「共用的電腦請不要勾」），帳密、Google、LINE 三種登入都適用：

- **有勾**：session cookie 帶 `Max-Age` 30 天；伺服器端 session 最長 30 天，閒置也是 30 天（使用者裁定，30 天內沒開後台也不會登出；`backend/app/auth/service.py` 的 `REMEMBER_TTL`、`REMEMBER_IDLE`）。
- **沒勾**：跟原本一樣，是瀏覽器 session cookie（關掉瀏覽器就登出），閒置 120 分鐘失效、最長 12 小時。
- Google／LINE 的入口網址加 `remember=1`，這個選擇寫進簽章過的握手，回呼時照著建 session。
- 安全機制照舊：改密碼、重設密碼、停權、解除綁定仍會登出所有裝置；綁定 LINE／Google、改角色這類要重新驗證的動作，看的還是「登入後 10 分鐘內」，session 再長也不能免輸入密碼。
- 稽核：有勾的登入在 `user.login_password`／`login_google`／`login_line` 記 `{"remember": true}`，操作紀錄顯示「記住這台裝置 30 天」。
- 到期前 15 分鐘的提醒拿掉「每次登入最長 12 小時」這句（記住的 session 上限是 30 天）。
- migration `e7a4c1d9b3f2`：`sessions` 加 `remember`（boolean，預設 false），只新增欄位、既有 session 一律當成沒勾，不需要先備份。

**手機 LINE 登入失敗**（使用者回報「明明綁定了，LINE 授權後又無法登入」）：正式站 HTTP 紀錄 11-17 23:13、11-18 23:47 兩次都是 iPhone **Safari** 按 LINE 登入，3 秒後回呼卻從 **Chrome** 打進來。有 PKCE 時 LINE 預設自動登入、直接跳 LINE App，App 把回呼開在預設瀏覽器（使用者的是 Chrome），握手 cookie 在 Safari，於是一律「LINE 登入未完成」。另外使用者 11-17 23:14 在 Chrome 解除了 LINE 綁定、重新綁定沒有完成，正式庫目前沒有任何帳號綁 LINE，要重新綁一次。

- 授權網址加 `disable_auto_login=true`（登入與綁定都帶）：LINE 不再自動跳 App，流程留在同一個瀏覽器；在這個瀏覽器登入過 LINE 的顯示一鍵 SSO，沒有的要輸入 LINE 的 Email 與密碼。
- 回呼帶 state 但這個瀏覽器沒有握手 cookie 時，改回 `oauth_error=line_other_browser`，登入頁提示「在這個瀏覽器再按一次」，不再是含糊的「未完成或已逾時」。沒有 state 的隨手請求照舊 `line_failed`。

## 2026-11-19 官網追蹤修正：GA4 事件被 CSP 擋下、換頁標題落後一頁、選校沒記到（PR #118，已部署 main `cead8b64`）

使用者要求確認 GA4、Google Ads、GCLID、跨頁追蹤與招生轉換是否正常。正式站實測（Playwright 的 Chrome、WebKit 各跑一次，加上使用者本人的 Chrome）找到三個問題：

- **GA4 一筆事件都送不出去（最嚴重）**：11-16 GA4 連結 Google Ads 之後，`gtag.js` 把事件改送 `analytics.google.com/g/collect`，失敗再退回 `www.google.com/g/collect`。公開頁 CSP 的 `connect-src` 只有 `*.analytics.google.com`（萬用字元不含裸網域）、沒有 `www.google.com`，兩個都被擋。GA4 報表：每日活躍使用者 11-16 約 30 人、11-17 掉到約 4 人；28 天內重要事件（`generate_lead`）0 筆，所以匯進 Google Ads 的「官網預約參觀 generate_lead」轉換也只會是 0。修正：GA 的 `connect-src` 加 `https://*.google.com`（Google 官方 GA4 CSP 基準）。Google 信號／再行銷名單的 `stats.g.doubleclick.net`、`www.google.<國碼>/ads/ga-audiences` 刻意維持擋下（廣告個人化是關的），主控台會留這兩支 CSP 違規。
- **換頁的 `page_title` 落後一頁**：11-14 升級的 Nuxt 4.6 帶 unhead v3，head 重繪排在 `setTimeout` 之後，`page:finish` 當下 `document.title` 還是上一頁（正式站 `/visit` 記成首頁標題、`/curriculum` 記成預約頁標題）。改成等 unhead 的 `dom:rendered` 才送 `page_view`，500ms 保底（`afterHeadRendered`）。
- **`/visit` → `/visit/<校>` 沒有 `page_view`**：預約頁 `definePageMeta({ key: 'visit' })` 讓兩個網址共用同一個頁面實例，不會有 `page:finish`。改成路由換頁完成時，若是同一頁面實例換網址（`reusesPageInstance`）也排一次 `page_view`。Meta Pixel 與 LINE Tag 走同一個掛鉤，一起修好。

確認正常、沒改的：apex／http 轉 `www` 保留 `gclid` 與 utm；落地頁 `page_location` 保留 `gclid`、`_gcl_aw` cookie 寫入、站內換頁維持同一個 session（`sid` 不變）；預約成功送 `generate_lead`（`campus_key`、`entry=visit_page`，網址不帶 token）與 OpenAI `appointment_scheduled`；第一方 `ivy_src` 記成 `ads`／`google`＋活動代碼。Meta Pixel 在真 Chrome 有送 `PageView`（Playwright 看不到是 Meta 對自動化瀏覽器不送）。

驗證（Node 22.23.2）：

| 指令／方式 | 結果 |
|---|---|
| `npm --prefix web run typecheck` | 通過（只有 main 既有的 `MediaImage` 重複匯入提示） |
| `npm run test:website` | 165 檔、2,490 項通過 |
| 正式站頁面套修正版 CSP（Playwright 攔下文件回應換 CSP，GA／Meta／OpenAI 請求本機回 204） | 帶 `gclid` 進站 → 4 次換頁 → `page_view` 全部送出、同一個 session；只剩上述兩支預期的違規 |
| 正式站走完預約表單（所有 POST 本機攔下、送出回假的 confirmed，不寫正式庫、不發通知） | 同一個 session 送出 `generate_lead`（`campus_key=yihua`、`entry=visit_page`） |
| 本機 `nuxt dev`（fixture）首頁 → `/visit` → `/visit/yihua` → `/curriculum` → `/about` → 上一頁 | 6 筆 `page_view` 標題都對到該頁，`/visit/yihua` 有記到 |

GA4 後台（使用者要求、11-19 用 Chrome 調整）：資料收集 →「允許廣告個人化的進階設定」由 307 個區域全開改成 0 個區域，與 11-16「個人化廣告關」的裁定一致；重要事件仍會匯出到 Google Ads，只標成不可用於個人化（官網事件本來就帶 `npa=1`）。Google 信號資料收集、收集使用者提供的資料、Google 代碼容器的三個 `false` 參數、Ads 連結的個人化廣告原本就是關的，沒動。改完 30 分鐘後重測，`stats.g.doubleclick.net` 與 `ga-audiences` 仍會嘗試（gtag 連著 Ads 時固有），繼續由 CSP 擋下。

部署後正式站實測（不改 CSP，送往 Google 的請求本機回 204）：帶 `gclid` 進站 → `/visit` → `/visit/yihua` → `/curriculum` → `/about`，5 筆 `page_view` 全部送出、標題各自正確、同一個 session；走完預約表單（POST 全部本機攔下）送出 `generate_lead`。

未驗證：GA4「即時」與 Google Ads 轉換欄是否真的開始有數字（要等真家長從廣告進來預約，匯入延遲 24–48 小時）。第一方統計外掛（`telemetry.client.ts`）也是掛 `page:finish`，`/visit` → `/visit/<校>` 可能同樣漏記，這輪沒動（另一個 session 正在改第一方統計）。

## 2026-11-19 資安審查三項修正（`fix/security-review-20261119`，部署狀態見 `deploy/README.md`）

對 `origin/main` `14900354` 做資安審查（10-27 稽核之後新增的功能為主），沒有高、中風險；以下三項低風險修掉，修正接在 `6b9b60f1` 之後。

- **API 轉址不再露出內網位址**：路徑結尾多一個斜線時，FastAPI 回 307，`Location` 用 API 收到的內網主機組成，代理原樣轉給瀏覽器。`web/server/utils/api-proxy.ts` 的 `publicRedirectLocation` 把指回 API 自己的 `Location` 改成站內路徑（開頭多個斜線收成一個）；Google／LINE 等外部網址與站內相對路徑照舊。
- **錯誤通知的節流分成兩類**：`backend/app/notifications/error_alerts.py` 原本全站共用 15 分鐘窗口，匿名的瀏覽器錯誤回報能一直佔住它，連 API 的真實錯誤都不推。現在 API 與瀏覽器回報（官網、後台）各算各的。瀏覽器回報本來就無法辨識真假，這一類仍可能被偽造的回報佔住或重新開啟。
- **LINE 群組被移出後再拉回，不恢復校區綁定**：總部群組本來就在離開時取消；校區群組改在官方帳號回到群組的那一刻解除綁定，要總管理者在後台重新選（`_unbind_rejoined_group`）。離開期間保留綁定，後台照樣顯示「群組已離開」。解除會記一筆操作紀錄（`line.campus_target.update`，原因 `line_group_rejoined`），後台已加中文說明。

沒有 migration，API 契約不變。驗證（基準 `7095ea05`）：後端全套 5,798 過、1 略過；三條新測試在原版確認失敗；web、admin 型別檢查與 `npm run contract:check` 通過；web 全套 2,483 項中 1 項 CSS 掃描測試在本機高負載下逾時（與修改無關），admin 稽核與 LINE 相關 220 項（1 項負載逾時、單跑通過）。接上 `6b9b60f1` 後以 PR 的 CI 為準。

## 2026-11-19 Claude 審查 ChatGPT 分支並修正 CI（`feature/chatgpt-security-review-20261118`）

- **修正 LINE 通知端點被誤擋**：11-18 把共用的 `_require_same_visit_request` 改成「沒帶案件 id 就回 409」，但 LINE 通知的查詢、取代碼、解除三個端點也共用它，CI 後端第 3 組 23 項失敗（`test_line_integrations_20261116.py`）。改回「有帶才比對」，「取消一定要帶 id」只在 `parent_cancel` 檢查，QA「A 分頁取消到 B 的預約」的防護不變。正式站官網一直都有帶 id，家長端沒有受到影響。
- **npm audit 閘門紅燈**：11-18 起各分支 web job 卡在 picomatch 公告 GHSA-fc5q-39xc-vjpf。GitHub 已於 11-18 15:38（UTC）撤回該公告，本機 `npm audit` 回 0，不升套件也不登記放行。
- **審查記下、這次沒改的通知 worker 行為**（頻率低）：發送途中資料庫斷線時直接中止該批，這筆不記失敗次數，之後靠租約到期重領；一批裡有租約被接手時 drain 會提早結束，等下一個 60 秒；發送鎖讓全站同時只跑一批（API 目前單一副本）。
- 驗證：後端全套（修正前）5,779 過、23 失敗，失敗全在上述 LINE 測試；修正後 LINE、家長存取、QA 迴歸、預約存取並發、LINE 通知五檔 102 項通過；`web/tests/api-proxy.spec.ts` 43 項通過；`npm run contract:check` 通過。

## 2026-11-18 三輪 QA 修正交接

補齊 CMS 首次開啟的併發處理、通知租約保護，以及家長取消預約時的案件比對。逐項核對與驗證方式見 [QA 修正交接](docs/website-admin/qa-review-2026-11-18.md)。

## 2026-11-18 ChatGPT（Codex）資安複核（11-19 Claude 已審查，見上）

分支為 `feature/chatgpt-security-review-20261118`，基於 GitHub 的 `main` `14900354`。11 月 17 日掃描的版本是較舊的 `feature/website-admin` `d11d7e79`。兩項程式問題的防護已在主分支上。

- **API 代理**在讀取本文前限制大小。超過上限回 `413`，沒有 `Content-Length` 的串流請求回 `411`。ChatGPT 新增兩個走實際代理路由的回歸測試，確認這兩種情況都不會轉送後端。測試使用本機模擬後端。
- **CSV 匯出**已使用共用的 `csv_export.safe_cell`。前導 TAB、空白、控制字元與全形公式符號由既有防護處理。這一輪複核只新增代理測試與本段交接紀錄；分支另含上面 11-18 三輪 QA 的後端修正（通知 worker、CMS 首次建立、家長取消），合併時要一起看。

驗證結果（Node 22.23.2、Python 3.12.13）

- `npm --prefix web run typecheck` 通過。
- `npm run test:website` 共 165 檔、2,480 項通過，包含兩個新增案例。
- 在 `backend/` 以 `WEBSITE_SKIP_DEFAULT_APP=1 python -m pytest --noconftest -q tests/test_csv_export.py` 驗證既有 CSV 防護，38 項通過。這組測試使用合成資料，未連資料庫。

## 2026-11-18 WebKit 重整時停止舊頁面的轉場遮罩工作（部署狀態見 `deploy/README.md`）

正式版 HTTPS 的 WebKit 回歸找到全站轉場外掛的背景快取問題：`beforeunload` 之後，舊頁面仍開始產生遮罩並讀取 Blob；WebKit 此時已拒絕讀取，光接住 Promise 或改快取格式仍會回報資源錯誤。實際時序記錄在 `/private/tmp/ivy-blob-lifecycle.log`，CI trace 留在本機 `output/env-webkit-ci-second/`。

- `curriculum-enter.client.ts` 從 `beforeunload`／`pagehide` 起停止背景遮罩工作，以世代編號使晚到回呼失效，釋放未完成的 Blob URL；bfcache 返回時重新排入閒置工作。已完成的遮罩保留，正常轉場畫面不變。
- 快取以 ArrayBuffer 寫入，並接住同步／非同步儲存失敗；快取不可用時仍完成這次的三張遮罩。
- 新增實際掛載外掛的回歸，涵蓋離頁後延遲回呼、返回後重建、快取圖片內容與同步／非同步失敗。離頁測試先在修正前重現兩項失敗，再確認修正後通過。
- 最終驗證：web typecheck 通過、165 檔 **2,484 項單元測試通過**、官網與後台正式建置通過；正式版 HTTPS 的 Chrome／WebKit 各桌機與手機 **46 項通過、2 項依手機版設計略過**。日誌 `output/env-cache-{typecheck,unit,build,e2e}.log`。
- WebKit 手機的四個直接連結重整、無 hash 返回、延遲圖片情境各重複三次，**18 項全部通過**，日誌 `output/env-cache-repeat.log`；沒有啟用失敗重試。
- CI 把正式版 WebKit 提到完整 stack／公開站 e2e 前面，及早顯示引擎差異；三組仍全部執行。沒有 migration、API 或正式環境變數異動。

## 2026-11-17 環境頁正式版 WebKit 重整修正（部署狀態見 `deploy/README.md`）

首次部署後的正式網域唯讀驗收，找到 WebKit 在圖片載完前後再次套用原生 hash 定位，蓋掉離開前的捲動位置。正式版 hydrate 比開發版快，原本只等模組、字型與穩定高度不足；整頁重新整理／歷史返回現在先等文件 load，再還原位置，SPA 導航維持原流程。

- 新增延遲圖片的真瀏覽器回歸：已在修正前的正式建置重現 WebKit 桌機／手機失敗，修正後通過。
- `E2E_ENVIRONMENT_BUILD=1 npm run test:e2e:environment` 可直接驗正式建置，使用本機 fixture 與一次性 HTTPS 憑證；WebKit 正式版 Secure cookie 也能實際驗證。測試 cookie 網址取自當次 `baseURL`。
- CI 加跑正式版 WebKit 桌機與手機，失敗時保留 trace；11-18 起先跑 WebKit，再跑完整 stack／公開站 e2e。首輪 Linux WebKit 抓到測試在初始章節定位／Nuxt manifest 預抓完成前就開始操作；已改成等待實際完成條件，保留錯誤與鍵盤焦點斷言，沒有加入重試或略過。
- 實際驗證：web typecheck 通過、165 檔 2,478 項單元測試通過、官網與後台正式建置通過；正式版 Chrome／WebKit 各桌機／手機共 **46 項通過、2 項手機不啟用釘住舞台而略過**，沒有重試。日誌 `output/env-webkit-{typecheck,unit,build,full-final}.log`。
- 本次只修 Router 與測試環境，沒有 API、migration 或正式環境變數異動。Safari／iPhone 實機仍未驗證。

## 2026-11-17 環境頁接手修正與驗收（`feature/env-windows-20261117`，實作完成，部署狀態見 `deploy/README.md`）

接續 Claude 用量中斷的工作，沿用原工作樹 `/Users/yilunwu/Repositories/ivy-website-wt/env-windows-20261117`。開工前快照在 `versions/before-env-windows-fixes-20261117-154219/`，保留原有 B「拱窗打開」設計及所有未提交變更。

- **修正導航位置**：直接開 `#care`／`#spaces`／`#meals`／`#campuses`，等釘住版面與字型就緒才定位；重新整理、整頁返回與 SPA 返回還原離開位置。章節連結改由 Router 記錄歷史，保留 href 與修飾鍵操作。Chrome 需在 beforeunload 保存位置；WebKit 整頁返回可能遺失 history.state，補同分頁、相同 URL 的 sessionStorage 備援。首次沒帶 hash 時不補一次延後的 `{0,0}`，避免覆蓋使用者剛開始的捲動。
- **減少捲動讀寫**：`environment-windows.ts` 每幀先量各段位置、各段只量一次，首屏兩條軌道共用量測且合併繪製；高度與距離在 layout／ResizeObserver 更新，同值樣式不重寫。卸載時取消兩層重播 RAF、清除 SVG 與 observer。
- **新增真正的互動測試**：`web/tests/environment-windows-runtime.spec.ts` 建立模組並派發事件；`tests/e2e/environment-windows.spec.ts` 實際捲動、點按與鍵盤切換，涵蓋直接連結、重新整理、同頁／整頁／SPA 上下頁、減少動態與延遲模組。新增 `playwright.environment.config.ts` 和 `npm run test:e2e:environment`，用 Chrome、WebKit 各測桌機與手機；同一支 spec 也納入公開站正式版 e2e。
- **調整檔案**：環境頁元件、捲動模組、Router、相關守門測試，以及上述新增測試與設定。沒有新增內容欄位、沒有再次更動視覺方案；Claude 已完成的裁切預覽與素材規則保留。原實作刪除的 `environment-route.ts` 維持刪除。

本輪實際驗證（Node 22.23.2；同時只跑一組瀏覽器）：

| 指令 | 結果 |
|---|---|
| `npm --prefix web run typecheck` | 通過 |
| `npm run test:website` | 164 檔、2,474 項通過 |
| `npm --prefix admin run typecheck` | 通過 |
| `npm --prefix admin run test:unit -- src/__tests__/environmentPageDraft.test.ts src/__tests__/pageCopyFields.test.ts src/__tests__/engagement.test.ts src/__tests__/previewProtocol.test.ts src/__tests__/environmentPageView.test.ts` | 5 檔、135 項通過 |
| `npm run test:e2e:environment` | 42 項通過、2 項手機不啟用釘住舞台而略過 |
| `npm run test:e2e:environment -- --grep '沒有 hash' --repeat-each=5` | 20 項通過，含 Chrome／WebKit 各桌機與手機，沒有重試掩蓋失敗 |
| `npm run test:e2e:environment -- --grep '模組晚到'` | 正式版攔截修正後再驗 Chrome／WebKit 桌機與手機，4 項通過 |
| `npm run e2e:build` | 官網與後台正式建置通過 |
| `PGHOST=localhost E2E_PUBLIC_DB_NAME=ivy_codex_env_public_20261117_test npm run test:e2e` | 79 項通過、13 項依視口條件略過 |
| `PGHOST=localhost E2E_DB_NAME=ivy_codex_env_stack_20261117_test npm run test:e2e:stack` | 186 項通過、30 項手冊截圖產生器依既定條件略過 |
| `git diff --check` | 通過 |

正式版測試的第一輪找到延遲載入測試只認開發版檔名，已改為同時辨認正式版模組內容，重跑公開站完整通過。兩組全站 e2e 都只用上述本機隔離測試庫，沒有碰正式資料、推送或部署。日誌：`output/env-windows-public-e2e.log`、`output/env-windows-stack-e2e.log`。

本機驗收預覽：`http://127.0.0.1:3232/environment`（fixture 內容，非正式站）。

本輪桌機／筆電／手機截圖在 Desktop 工作區 `output/env-windows-20261117/codex/`（`desktop-top.png`、`desktop-stage.png`、`laptop-top.png`、`laptop-stage.png`、`mobile-top.png`），已目視檢查。視覺仍依原比稿 B；首屏保持原有 CSS 起始版面，這次只修互動、定位與計算。初次實作的無 JS／有 JS 首屏比對與字數上限結果保留在下一節。

未驗證：Safari／iPhone 實機與低階手機效能；Playwright WebKit 通過不等同實機測試。既有 `MediaImage` 重複匯入提示及測試環境 iframe／localhost 警告仍存在，未造成型別檢查、建置或單元測試失敗。後台舊版面說明文字依原指示未改。

## 2026-11-17 環境頁改成「拱窗打開」（`feature/env-windows-20261117`，實作完成，部署狀態見 `deploy/README.md`）

使用者說環境頁「不夠有份量、不夠驚豔」，比稿四個方向（`design/environment-grand-directions-20261117/`）選 B「拱窗打開」，又指定優化了一天五餐與五所校園面板左欄後說「ok 實作」。這一輪把比稿頁 `b-windows.html` 做進 `web/`：積木的形狀與顏色照舊，但每塊積木都是一扇窗，捲動時打開。

- **畫面**：桌機首屏是左邊大標＋右邊一扇拱窗，往下捲拱窗打開成約 1,176px 的大畫面；五顆心長成一張 1,200px 的照片；六個空間在同一扇 800px 的窗裡依序變形（釘住的舞台）；一天五餐是墨綠餐桌，圓點小路穿過盤子；五所校園是五扇線稿拱窗分頁，面板左欄有校名、地址（連 Google 地圖）、角落按鈕（按了換大窗）與「下一所」。900 以下（手機、平板）是不釘住的單欄簡化版。
- **伺服器輸出完整內容**：沒有 JS、減少動態時就是每扇窗都打開的完成畫面；桌機首屏的起始畫面由 CSS 媒體查詢成立，hydrate 前後第一個畫面一樣（關掉 JS 與開著 JS 截圖比對：390×844 逐像素相同，1440×900、1280×720 只有拱頂弧線的反鋸齒差）。捲動敘事在 `web/app/utils/environment-windows.ts`，只在瀏覽器動態載入；後台即時預覽不釘住。
- **首屏照片**：桌機用橫幅母檔、900 以下用裁好的直幅，`<picture>` 與預載都各帶 `media`；後台換照片照常生效。
- **第四章先開哪一校**：`?campus=<校>` ＞ 記住的校區（cookie `ivy_campus`）＞ 第一校；點分頁、方向鍵會記住。
- **文字的差異**（逐字快照 `web/tests/fixtures/environment-text-20261012.json` 重存）：拿掉章節編號 01–04、五件小事與六個空間的編號、各校的「X區・N 個角落」；新增分頁上的行政區、各校地址、每校的角落按鈕、「下一所」＋下一校校名、舞台進度鈕的報讀名稱；「孩子在學校 一天吃這些」拆成兩段。內容欄位與後台欄位都沒有增減。
- **刪除**：`web/app/utils/environment-route.ts`（六個空間的圓點小路沒有了，餐點的改成純 CSS）與它的測試。
- **後台**：`EnvironmentPageView.vue` 的裁切預覽比例跟著新的照片框改（五件小事、六個空間每一張各給各的）；欄位與說明文字沒動，其中幾條說明還在講舊版面（見 DESIGN.md）。
- **驗證**：`web` typecheck 通過；`web` `npm run test:unit` 163 個檔、2,471 個測試全過；`admin` typecheck 通過、指定的五支測試 135 個全過；`scripts/page-copy-stress.cjs /environment`（字數上限）七個寬度、有無動態都通過。fixture dev server 用 Playwright（Chrome）在 1440×900、1280×720、1100×600、820×1180、390×844、320×640 與比稿頁逐屏對照，另量 320–1920 共 14 個視窗：沒有水平溢出、主控台錯誤與 hydration 警告。這是初次實作的驗證紀錄；接手後的導航修正與完整建置／e2e 結果見最上方接手驗收紀錄。
- 規則寫在 DESIGN.md「環境頁拱窗打開」；守門測試 `web/tests/environment-windows-20261117.spec.ts`。

## 2026-11-17 園方 LINE 群組互動（`feature/line-group-20261117`，已部署 main `065dc4b9`）

規格 `docs/specs/2026-11-17-line-group-interactions-design.md`，計畫 `docs/superpowers/plans/2026-11-17-line-group-interactions.md`。園方 LINE 群組除了收卡片，現在能查名單、按按鈕處理參觀。

- **每日摘要（1）**：台灣時間 08:00–12:00，每個開了摘要的群組收一則「今日參觀」卡片（沒有已確認參觀就不發）。**預設行為變更**：群組不再逐筆收「即將參觀」卡片，改由摘要取代；關掉該群組的摘要開關就退回逐筆。員工的站內通知與寄信照舊。
- **群組查名單（2、13）**：打「今天參觀」「明天參觀」「本週參觀」，或 @官方帳號叫出三顆按鈕；回覆不計推播則數。
- **已到場／未到場按鈕（4）**：卡片與名單每筆有兩顆按鈕，按下去先出確認卡，按確認才寫入（寫入走後台同一套流程，歷程顯示「LINE 群組」）。已標記的結果卡可再用按鈕填招生的預繳結果、未預繳原因、來源分類（六項，與後台表單相同）、搭交通車，並有「到後台填完整資料」連結。**「已預繳」也要二次確認**（會送出無法收回的廣告回傳）；其餘欄位可再按來更正，不在群組輸入任何姓名、電話或自由文字。
- **卡片顏色（7）**：新預約深綠、已確認藍、已改期橘、已取消紅。
- **每群組開關與總部群組（8）**：後台「LINE 通知」每個群組可分開開關四種通知、每日摘要、@所有人，並可設為總部群組（額外收五校全部）。
- **@所有人（11）**：參觀日是今天的新預約、改期、取消，會多帶一則 @所有人（只有當天異動）。
- **新成員說明（12）**：有人加入群組，自動回使用說明（同群組 10 分鐘一次）。
- 指令與按鈕只在綁定校區（或設為總部）的群組或多人聊天室有作用，別的群組不回應；已綁校區的群組按到別校的案件會被拒絕。會寫入的按鈕另外要群組貼過驗證碼（2026-09-29 以前綁定、沒驗證過的舊群組照常收卡片與查名單，按鈕不回應）；總部群組被移出後再拉回來，不會自動恢復總部身分。確認卡的「確認」會以按的人的名義在群組留下「確認已到場」之類的一句，看得出誰確認的。
- 操作紀錄裡群組按鈕的紀錄，分校帳號看得到但看不到群組 ID 與按的人的 LINE userId（搜尋也比對不到），只有總管理者看得到。
- 驗證：PR #112 的 CI 全數通過，包含 web/admin 型別、單元測試、建置、後端 PostgreSQL、契約、部署腳本與兩組 E2E；詳細數字見規格 §9.2。真群組的四項實測（`userId`、@所有人、手機呈現、外部瀏覽器）尚未做。

## 2026-11-17 iPhone 預約表單「寶貝出生年月日」比姓名欄寬（`feature/visit-date-field-20261117`，已部署 main `7524b700`）

- **現象**：手機上「寶貝出生年月日」的框比上面「寶貝姓名」寬一截、右緣貼到畫面外，整頁還被往右推。桌機 Chrome／Safari、Playwright 在 280–1440px 各寬度量兩欄都一樣寬，只有手機原生日期欄才會出現。
- **原因**：iOS Safari 的原生日期欄（`appearance:auto`）只要寬度不是固定 px，WebKit 就強制 `box-sizing:content-box` 並加最小寬度（`RenderThemeIOS.mm` 的 `adjustInputElementButtonStyle`）。我們寫的是 `width:100%`＋左右 padding 16px＋邊框，於是比容器寬 34px。把使用者截圖照 390px 視窗換算：姓名 350、日期 384、頁面被推 14px，三個數字都對得上。
- **修正**：預約表單（`web/app/assets/css/visit-booking.css`）與家長修改預約（`web/app/pages/visit/manage.vue`）的日期欄加 `-webkit-appearance:none;appearance:none`，日期文字 `::-webkit-date-and-time-value{text-align:start}`（iOS 預設置中）。點了照樣跳系統日期選擇器。守門測試 `web/tests/visit-date-input-ios-20261117.spec.ts`。
- **驗證**：桌機 Chrome、WebKit 的 390／1440px 修改前（正式站）與修改後的日期欄寬高、截圖都一樣（Chrome 日曆圖示還在）；`npm --prefix web run typecheck`、`test:unit`（162 檔 2,458 個）通過；正式站部署後桌機 Chrome、WebKit 量到日期欄 `appearance:none`、寬度和姓名欄相同。**iPhone 實機還沒驗**：本機沒有 iOS 模擬器。

## 2026-11-17 狀態機登記表＋粉專貼文頁籤修正（`feature/state-machines-20261117`，已部署 main `ae2e177f`）

盤點全站的隱性狀態機（狀態與轉移只存在各函式的 `if` 裡），做法與前端流程地圖見 `docs/state-machines/README.md`。

- **後端登記表** `backend/app/state_machines.py`：10 台有狀態欄位的（預約案件、通知 outbox、內容審核、排程發布、素材、轉檔、招生階段、編班、廣告回傳、粉專貼文）＋8 台由欄位推導的（家長連結、場次、登入 session、重設密碼連結、帳號、素材刪除、排程是否已處理、錯誤回報）。只描述、不參與執行期判斷，**正式站行為沒有改變**；`backend/tests/test_state_machines.py` 負責讓它和程式對齊，登記以外的檔案寫狀態欄位會被擋。
- **自動產生**（`npm run contract:generate`，`contract:check` 會檢查）：`docs/state-machines/domain.md`（狀態圖與轉移表）、`contracts/state-machines.json`、`contracts/generated/state-machines.d.ts`。後台的素材、排程、粉專貼文狀態型別改用產生的型別；`admin/src/__tests__/stateMachineLabels.test.ts` 檢查每個狀態都有中文標籤。
- **後台：粉專貼文快速切換頁籤**時，較晚回來的舊頁籤回應不再蓋掉目前頁籤的清單（`FacebookPostsView.vue` 改用 `useRequestSequence`）。
- 沒有 migration、沒有 API 變更。

## 2026-11-17 預約頁 LINE 聯絡改成按鈕、按鈕拿掉箭頭（`feature/visit-line-contact-20261117`，已部署 main `08287900`）

使用者看線上明華校的「歡迎與明華校聯絡」截圖，要求優化 LINE 聯絡的樣子並拿掉箭頭，預約成功畫面按鈕上的箭頭也一起拿掉。

- **LINE 聯絡**：原本是金色致電鈕旁一條底線小字加 ↗，像附註；改成和「重新載入參觀方式」同一種外框鈕，前面放 LINE 圖示，和致電鈕等高（桌機並排、760px 以下各佔一列）。參觀方式設成 LINE 時的主要按鈕「透過 LINE 聯絡」也加上同一個圖示。
- **拿掉 ↗**：聯絡步驟的「透過 LINE 聯絡」「前往預約網站」「LINE 聯絡○○校」，以及成功畫面的「加入 Google 日曆」「Google 地圖導航」。另開分頁改由只給讀屏的「（另開新視窗）」說明。
- 預約頁的外框鈕原本沒有 hover，補上淡色底（「複製連結」「重新載入場次」等一起有）。
- 沒動：「確認預約 →」送出鈕、選校卡右上角的箭頭、成功畫面「用 LINE 接收通知」步驟裡那條文字連結的 ↗（功能預設關閉）。
- 測試：`web/tests/visit-line-contact-20261117.spec.ts`；`tests/stack/booking-modes.spec.ts` 兩顆外開按鈕的名稱斷言加上「（另開新視窗）」。規則寫在 DESIGN.md 同名章節。

## 2026-11-16 環境頁五所校園分頁改直立積木（`feature/env-tour-tabs-20261116`，已部署 main `ffe857e3`）

使用者說第四章五校分頁「有點扁」。原因是桌機視窗高不到 760px 時積木被壓成 1:0.66（1280×720 筆電量到 219×145），白框裡的校舍也只佔中間一條。比稿 A–D 選 A：積木改成比寬略高（桌機 1:1.1、矮視窗 1:0.98、手機 1:1.14 最矮 116px），兩層線稿 `cover` 貼底放大、依校別往下挪到地面貼齊白框；選中從「3px 墨綠框＋小圓點」改成「按下去＋校名深綠底白字」，鍵盤操作不再出現兩圈黑框。只動 `web/app/assets/css/environment.css`，規則記在 DESIGN.md「五所校園直立積木分頁」，守門測試在 `web/tests/environment.spec.ts`。驗證：web typecheck、`test:unit` 全過；fixture dev server 1440×900、1280×720、1280×650、820、390、320 截圖無溢出，鍵盤左右鍵換校只有一圈焦點框。

## 2026-11-16 廣告成效與各里結婚對數（`feature/ad-roi-20261116`，已部署 main `3d05fa33`）

規格 `docs/specs/2026-11-16-ad-roi-design.md`。

- **招生統計新子分頁「廣告成效」**（`/admin/admissions-stats?sub=ads`，只有總管理者，五校合計）：每個平台一列，欄位為花費、點擊、預約、到場、預繳、每筆預約／每位到場／每位預繳成本；可選月份區間與「最後一次／第一次進站」歸因。另有 Google 活動明細、各校廣告預約、每月手填花費清單。除了規格列出的平台，多一列「沒有來源紀錄」（沒帶來源 cookie 的預約，例如開了 DNT／GPC、11-16 之前的預約）。預約數含之後取消的。
- **花費來源**：Google 由 GA4 Data API 自動讀（約晚一天，要業主先設定，見下方待辦）；ChatGPT、Meta、LINE、其他網路廣告與離線花費由後台「新增」每月手填。沒設定顯示「未設定」，有預約但沒填顯示「未填」，兩者與填 0 分得開。
- **廣告平台判斷變更**：官網進站時多記廣告平台（google／openai／meta／line／other），ChatGPT 的 `oppref` 與 LINE 的 `ldtag_cl` 進站現在算「付費廣告」（沒有 `oppref` 但 `utm_source` 是 chatgpt／openai（算 ChatGPT）或 line 開頭（算 LINE）、且 `utm_medium` 是付費，也認得）。這會連帶改變**第一方「網站來源」統計的來源分布**：11-16 之後 ChatGPT 進站從原本的「其他／直接」、LINE 廣告進站從原本的「LINE」移到「付費廣告」，跨過這天的月份比較要留意。
- **各里結婚對數**（戶政 ODRP060，自 109-09）：隨公開地理資料同步一起抓（也可用 CLI `--marriages-file` 匯入），顯示在區域分析里表「近 12 個月結婚（對）」與出生走勢。
- **migration** `c4d2e8a1f6b3` 只新增（`visit_requests` 兩欄、`ad_spend_entries`、`geo_village_marriages`、放寬 dataset 檢查），不需要備份閘門。
- **業主待辦**：(1) GA4 資源 563982090 把 Search Console 服務帳戶加為檢視者、啟用 Google Analytics Data API、在 Railway api 設 `WEBSITE_GA4_PROPERTY_ID`（步驟見 `deploy/README.md`「GA4 廣告花費」）；(2) 申請 Google Business Profile API 存取權；(3) 申請 Google Ads developer token。
- **之後投 Meta 廣告**：廣告網址要帶 `utm_medium=paid&utm_source=facebook`；只有 `fbclid` 會被當成一般 Facebook 分享（見 `docs/website-admin/operations.md`）。

## 2026-11-16 特色教學手機版美術館：進度條＋尾端留白（`feature/cur-gallery-ticks-20261116`，已部署 main `5dc63a87`）

使用者問手機版 03 兒童美術館的橫滑有沒有更好的呈現方式，看過三個方向的比稿（`design/curriculum-gallery-mobile-20261116/`）後選 A 小修。只動 760px 以下，桌機與平板的作品牆不變。

- 「1 / 8　左右滑動」換成一件一段的進度條，目前這件深綠，點一段捲到那一件（`CurriculumContent.vue` 的 `.cur-ticks`、`showArt`）。
- 清單尾端補一段留白（`.cur-art-wall::after`），滑到底時最後一件停在起點，左邊不再露出上一件的殘邊。實測 320／375／390 寬，最後一件的左緣都在 20px，與第一件起點相同；拿掉留白時是 58px。
- 清單的顏料收在作品後面，地板畫在手機往下 16px，進度條和地板畫的顏料不再連成一片。
- 測試：`web/tests/curriculum-gallery-ticks-20261116.spec.ts`、`tests/e2e/curriculum-gallery.spec.ts`；`curriculum-mobile-rails-20261111.spec.ts` 的張數斷言改成進度條。規則寫在 DESIGN.md「特色教學手機版美術館：進度條＋尾端留白」。

## 2026-11-16 招生入學「編班與缺額」分頁掛 Beta 標籤（`feature/roster-beta-20261116`，已部署 main `bcd507ea`）

使用者要求這個功能先標成 Beta。分頁名後面加一顆操作色的小標籤（`admin/src/views/AdmissionsView.vue`，用 `el-tag`，不另寫色碼）；只是標示，功能、權限、網址都沒動。320px 寬的手機加了標籤會放不下、Element Plus 會改成箭頭捲動並切掉目前分頁，所以 359px 以下把分頁之間的留白從 20px 收到 12px。分頁文字變成「編班與缺額Beta」，三個單元測試與兩個 stack spec 的斷言跟著改；之後拿掉標籤時要一起改回。

## 2026-11-16 後台與 LINE 串聯七項（`feature/line-integrations-20261116`，已部署 main `45d9eb94`）

使用者看完「後台還可以跟 LINE 串聯什麼」的盤點後，挑了七項（規格 `docs/specs/2026-11-16-line-integrations-design.md`）。除了第 2 項，都要設變數或在後台打開才有作用。

1. **每月訊息額度**：後台 LINE 通知頁與系統狀態列出每個官方帳號本月用了幾則，用到八成算要注意（推到群組依人數計，用完會一直推播失敗）。
2. **群組推播改成卡片**：類型、校區、參觀時段、家長稱呼，加「開啟案件」按鈕；手機通知預覽不帶家長稱呼與網址。
3. **家長用 LINE 收通知**：後台每校選用哪個官方帳號；家長在預約完成頁或修改頁按「用 LINE 接收通知」，把一組代碼傳給官方帳號就綁好，之後的確認、提醒、改期、取消、停課通知也推到 LINE。沒留 Email 的家長也收得到。
4. **我的預約**：家長在官方帳號傳「我的預約」，回覆綁定的預約與修改連結（不計則數）；圖文選單由園方在 OA Manager 加。
5. **LINE Tag**：程式 11-16 已在 main，只差隱私權政策與變數。
6. **到場、預繳回傳 LINE 廣告**（Conversion API，預設關，台灣可用性待確認）：官網記 `ldtag_cl` 與 LINE Tag 的瀏覽器 cookie。
7. **成效統計的 LINE**：各帳號期間內新增好友、封鎖增減，對照官網 LINE 按鈕點擊與綁定數。

migration `b3e8d1c4f9a7` 只新增三張表、放寬一個檢查。上線步驟見 `deploy/README.md` 頂部同日段落。

## 2026-11-16 區域分析：人口年份滑桿、五校周邊環境、園所異動通知（`feature/area-compare-notices-20261116`，已部署 main `94a84e8d`）

業主 11-16 從候選清單挑了三項，規格 `docs/specs/2026-11-16-area-compare-notices-design.md`、計畫 `docs/superpowers/plans/2026-11-16-area-compare-notices.md`。

- **年份滑桿**：招生統計 → 區域分析 → 「2–5 歲孩子」模式多一條年份滑桿（九月底 107 年起到最新月份），▶ 每秒前進一格（偏好減少動態時不放）。新 API `GET /admin/admissions/area/children-history`；色階所有年份共用最大值（換年份才看得出變化）；右欄排行「比前一年」，兩點之間有界線調整（115-07）就寫「界線 115-07 調整」不寫增減；新設的里調整前畫成沒有資料；已廢止的里只在地圖下方列名。網址 `year` 參數，進模式才讀、不在格子裡的年份退回最新。
- **五校周邊環境**：五校比較分頁在招生件數表下多一張表（1／3／6 公里，預設 3）：2–5 歲、一年增減、四種幼兒園與托嬰家數（不含常春藤各校）、本校 3 歲收費、私立一般中位數與排名（本校不是私立一般只寫類型）、近 12 月異動。新 API `GET /admin/admissions/area/compare`，逐校各自一個 savepoint，一校出錯只有那一列寫原因。`trends` 新增 `kids_only`（只算孩子與淨增，數字和單校一致）。
- **異動通知**：公開資料同步尾端（鎖內）檢查五校 3 公里內的園所新設／停辦／類型變動與新公布的裁罰，寫進站內通知（只給總管理者）。兩張記帳表 `geo_change_notices`／`geo_change_notice_baselines`（migration `a9c4e7b2d815`，只新增表）；首輪只記帳不發，之後異動超過 90 天、裁罰超過 365 天只記帳；`ON CONFLICT DO NOTHING` 保證同步重疊也只發一則。非總管理者的列表、計數、全部已讀、單筆已讀都排除這兩種。
- **驗證**：見 `deploy/README.md`「公開地理資料同步」補述。實作紀錄在規格 §12。

## 2026-11-16 官網 cookie 六項功能（`feature/cookie-features-20261116`，已部署 main `a6aa9a00`）

使用者看完「有什麼可以用 cookie 但還沒用」的盤點後說「都幫我做」（規格 `docs/specs/2026-11-16-cookie-features-design.md`，隱私權政策改寫擬稿在附錄 A）。沿用 10-03 裁定：不做同意橫幅、追蹤類尊重 DNT／GPC。

1. **跨次造訪的網站來源**：官網伺服器在進站時寫 HttpOnly cookie `ivy_src`（第一次進站、最後一次不是直接進站的來源與 utm_campaign，90 天），送出預約時寫進預約。後台案件明細多「網站來源」、招生統計「參觀預約」多一張「網站來源」表（來源 → 預約、到場、預繳，可切第一次／最後一次）、案件匯出多四欄。來源判斷搬到 `web/shared/engagement-source.ts` 前後端共用。
2. **到場、預繳回傳廣告平台**（預設全關）：GA4 Measurement Protocol、Meta Conversions API、OpenAI Conversions API；標記已到場、招生訪視轉已預繳時排入 `ad_conversion_jobs`，API 定期工作送出。只送平台的點擊／瀏覽器代碼與校區，不送個資或個資雜湊。
3. **這台裝置記住預約**：送單成立時發 `__Host-ivy_visit_remember`（值是修改連結 token），預約頁上方顯示「您已預約…」與「修改或取消預約」「不是我的預約」。沒留 Email 的家長關掉結果頁後也找得回來。
4. **記住看過的校區**（`ivy_campus`，180 天）：頁首選單參觀專線與首頁五校卡第一個畫面就停在上次選的那一校；預約流程不變。
5. **開場動畫回訪不重播**（`ivy_seen_entrance`、`ivy_seen_anni_intro`，30 天）：伺服器看到 cookie 就不輸出開場的 inline script。
6. **LINE Tag**（`NUXT_PUBLIC_LINE_TAG_ID`，預設關）：頁面瀏覽與預約成功 Conversion，網址自己清洗、不開進階比對與跨網域同步；`apm.yahoo.co.jp` 刻意不放行。

migration `a7c3e9f1b250` 只新增欄位與一張表。上線前要做的事見 `deploy/README.md`「網站來源、這台裝置記住預約、到場與預繳回傳廣告平台」與「LINE Tag」。

## 2026-11-16 後台側欄「官網內容」重新分組（`feature/admin-nav-groups-20261116`，已部署 main `79d48894`）

使用者附側欄截圖要優化「官網內容」的分類。原本三個子組裡「全站與素材」長到 11 項：四個分頁的編輯頁、校園探索、預約文案、隱私權政策、頁尾、網站標題與電話、素材庫、發布紀錄全收在一起，組名也看不出裡面有各分頁。

- **照官網的結構分成四組**：首頁（5，不變）→ 各分頁（6：關於常春藤頁、特色教學頁、常春藤環境頁、校園探索、入學資訊頁、預約文案，順序同官網主選單，校園探索跟著環境頁）→ 各校（3，不變）→ 全站共用（3：網站標題與電話、頁尾文字、隱私權政策）。
- **素材庫、發布紀錄不收在分組裡**：兩項是編哪一頁都會用到的工具，直接列在「官網內容」最下面、不必展開（`NavGroup.flat`）；內容編輯與唯讀帳號原本要先展開只有這兩項的「全站與素材」。搜尋結果裡這組的分組名是「素材與發布」。
- 項目名稱、網址、圖示、權限、搜尋關鍵字都沒動；頁首麵包屑仍是「官網內容」。「最新消息」關閉時的提醒改寫成「全站共用 → 網站標題與電話」。
- 驗證：`npm --prefix admin run typecheck`、`npm --prefix admin run test:unit`；前後對照圖 `output/admin-nav-groups-20261116/`（`shots.cjs` 用 vite dev＋假的 `/auth/me` 截，不需要後端）。規則見 DESIGN.md「官網內容的分組」。
## 2026-11-16 /about 年數改「邁向 30 週年」＋結尾五張線稿去掉接縫（`feature/about-years-20261116`）

使用者截了 /about「一路走來」結尾（2026、五所校園、五張線稿），說了兩件事：

- **「2026 應該不是 30 年」**：原本把創校那年（1997）算第 1 年，2026 寫「第 30 年」，算法沒錯，但大字 2026 旁邊讀起來像已經滿 30 年，和 30 週年頁「到 2027 年滿 30 年」對不上。使用者在三個選項（滿 29 年／邁向 30 週年／維持）裡選「邁向 30 週年」。`yearsRunning` 改成一律寫已經滿幾年、差一年滿整十年寫「邁向 N 週年」：2026「邁向 30 週年」、2027「滿 30 年」、2028「滿 31 年」（原本 2028 會從「滿 30 年」跳到「第 32 年」）。第一章標題（後台原文沒改過時自動換算）第二行改用同一個函式：「走到今年⏎邁向 30 週年」。首屏介紹「近三十年來」不變；30 週年頁時間軸的「第 N 年」計數器不動。
- **「圖片之間都有一條線」**：五張線稿的淡彩層（樹叢、草地）畫到圖片左右邊緣，五張又緊貼排成一排，邊緣被直直切斷就成了一條線。`.abh-sky-art img` 左右各淡出 8%（比過 8% 與 14%，14% 會淡到國際校左邊的塔）；遮罩放在 img 上，後台換過線稿的 is-blend 仍能 multiply 到紙底。
- **驗證**：`npm --prefix web run typecheck`、`npm run test:website`；dev server（fixture）用 Playwright 截 1440／820／390 的五張線稿（原樣、淡出 8%、14% 三版對照，套進 CSS 後與注入版逐像素相同），第一章標題與年份底下那行在 320–1920 共 11 個寬度都是兩行／一行、無橫向捲動。

## 2026-11-15 招生入學新增「編班與缺額」分頁（`feature/admissions-roster-20261114`，未合併、未部署）

使用者 11-13 要把各校 Excel 的編班表、缺額統計搬進官網後台（規格 `docs/specs/2026-11-14-admissions-roster-gap-design.md`、計畫 `docs/superpowers/plans/2026-11-15-admissions-roster-gap.md`）。招生入學多第三個分頁「編班與缺額」（`tab=roster`，學期篩選在這頁隱藏）：

- **編班表**：一班一欄（姓名＋備註欄），年級四色表頭，最上面是班導、副班導、美師；姓名字色依身分標記（橘不足齡、紫特教、藍原住民、綠新生，圖例五校統一用義華的）；預繳未入園的格子淡灰底；最右欄是下學年 8 月入園的預繳生。可拖拉換班與排序（原生 HTML5 drag and drop，成功後可復原）、點班級最後一格直接打字或貼上整欄、點姓名開選單（已入園、編輯資料、移到其他班級、離園／退預繳）。手機不拖拉，用選單的「移到其他班級」。
- **預繳名單**：Y 上、Y 下、Y+1 上三組 × 四個年級，右上「補登預繳」（一次貼多個姓名），底下收合的「已離園、已退預繳」可以恢復。
- **缺額統計**：這學期預估（在籍＋兩段預繳）與下學年預估（升班後－不讀＋大班重讀＋8 月預繳），各自對目標算達成率與缺額／超額；「不足齡」由生日自動判定（下一學年 9/1 還沒滿 3 歲）。統計日期可以往回調（9/15、3/15 結算日快速鍵），存成結算紀錄。全校三段目標只顯示達成狀況，不算獎金。數字全由後端算好，前端不重算。
- **和漏斗看板鬆耦合**：看板轉成「已預繳」時自動在編班表多一位待編班的預繳生（補登過同名、生日不矛盾的那位會被認領）；編班表的動作不改看板，看板後來退預繳或註冊只在姓名旁提醒。
- **後端**：`backend/app/admissions/roster/`（四張新表 `roster_classes`／`roster_students`／`roster_tier_targets`／`roster_snapshots`，migration `d4b7e1a95c26` 只新增表）。班內順序的移動先鎖班級（依 id 排序）再鎖幼生，並發移動不會丟掉其中一次。權限 `admissions.read`／`admissions.write` 依校區，跟著 `WEBSITE_ADMISSIONS_ENABLED`；稽核 `roster_*` 不放姓名、生日、身分標記。
- **個資**：編班表開始存在籍幼生的姓名、生日與特教生、原住民標記。測試與文件一律虛構姓名。已離園、已退預繳的紀錄這次不自動清除（規格 §13 待業主回覆）。
- 驗證與上線前要查的事見 `deploy/README.md`「編班與缺額」。

## 2026-11-15 ChatGPT 廣告的轉換追蹤：OpenAI 評估像素（`feature/openai-ads-pixel-20261115`）

園方在 ChatGPT 廣告管理平台開了第一檔廣告，平台只看得到點擊。使用者要把「點進來的家長有沒有預約」接起來。規格 `docs/specs/2026-11-15-openai-ads-pixel-design.md`，上線步驟 `deploy/README.md`「ChatGPT 廣告」。沒有 migration、沒有改 API。

- **做法**：GA4／Meta Pixel 的同一組檔案加第三家。新變數 `NUXT_PUBLIC_OPENAI_PIXEL_ID`，預設空白＝關；設了才載 `oaiq.min.js`、CSP 才放行 `bzrcdn.openai.com`（腳本）與 `bzr.openai.com`（事件）。DNT／GPC 不載。
- **只回報預約成功**：伺服器回 `confirmed` 時送標準事件 `appointment_scheduled`，不送頁面瀏覽，不帶校區、入口或任何個資。
- **廣告點擊代碼**：落地頁網址上的 `oppref` 進站當下就傳給 SDK 的 `init`（SDK 等整頁載完才載入，家長先站內換頁的話網址上已經沒有它）。
- **「自動進階比對」由官網關掉**：這個功能會掃頁面上的 Email／電話／姓名欄位，雜湊後跟事件一起送。平台上沒有開關（網頁像素一律啟用）。官網在載入 SDK 前攔下它取設定檔的請求、直接回「關」，CSP 也不放行 bzrcdn 的 `connect-src` 當第二道。用真的 SDK 做過對照：沒攔時事件帶 Email、電話、名字的雜湊；有攔時 SDK 回報 disabled、事件沒有使用者欄位。
- **預約修改頁、後台、草稿預覽完全不送**：第一頁是這些頁面就不載；載入後換頁進去先暫停（`consent(false)`），離開時恢復並把點擊代碼帶回去。
- **隱私權政策**第 5 段補上第三項工具（後台內容，已發布）。
- **驗證**：`npm --prefix web run typecheck`、`npm --prefix web run test:unit`（154 檔 2375 項，新增 `web/tests/openai-ads-pixel.spec.ts` 34 項）；真的 SDK 的四支驗證腳本與正式站驗證腳本在 `output/openai-ads-pixel/`（事件在本機攔下）。正式站結果見 `deploy/README.md` 同日段落。

## 2026-11-15 特色教學「美術創作」換成戶外滾筒畫（`feature/curriculum-art-20261114`）

使用者截了五件事・美術創作那張（男孩拿剪刀剪紙）說換掉，從候選板（`output/curriculum-art-photo-20261114/候選板.jpg`，A1–A5）選 A2。

- **`cur-daily-art`**：Drive「官網」資料夾幼幼主題的手機原檔（盤點編號 460，5712×4284，判斷是義華校），兩個穿罩衣的幼幼在草地上拿滾筒刷塗顏色；置中偏上裁 8:5 → 1600×1000，**母檔去 EXIF**（原檔帶 GPS）。代號不變，替代文字改成「兩個穿罩衣的小小孩站在草地上，拿滾筒刷在紙板上塗顏色」。
- `optimize-site-images.py --only cur-daily-art` 重產衍生檔，舊雜湊檔刪除。
- **驗證**：`npm --prefix web run typecheck`、`npm --prefix web run test:unit`（153 檔 2341 項）通過；fixture dev server 上 Playwright 截桌機 1440／手機 390。

## 2026-11-14 常春藤環境頁調亮（`feature/env-bright-20261114`）

使用者看正式站 `/environment` 說「背景配色有點舊舊的」，舉諾貝爾、吉的堡當明亮的參考。積木的視覺語言、內容、照片都沒換，這一輪換的是整組顏色與章節底色的鋪法；同一個分支也帶著 11-13 還沒上線的精修（下一段）。設計規則在 `DESIGN.md`「環境頁調亮」。沒有 migration、沒有改 API。

- **積木色**：赤陶、芥末、鼠尾草綠、霧藍、粉五個灰濁色，換成珊瑚橘、陽光黃、嫩葉綠、天空藍、蜜桃粉（明度 75–90%、彩度 .08–.15，`web/app/assets/css/tokens.css` 第 15 節，變數名不變）。墨綠字與深綠按鈕沒動。
- **底色**：頁面底接近純白。章節底色從四條滿版色帶改成三塊圓角底板（01 櫻花粉、03 奶油黃、04 晴空藍），左右內縮、四周露白；02 校園環境改白底。版心寬度與位置不變。
- **目次積木**：01、03 的顏色對調，四塊的顏色和各章的章節色一致。
- **章節編號**（01–04 小圓）改成深綠底白字；01 章主照片後面的墊塊改陽光黃、04 章的墊塊不用藍（同色不疊同色）；小標籤改成平的；照片外緣加一圈極淡的線（淺色照片在白底上不會缺角）。
- **手機首屏的目次排成一列**（只留編號與章名）：原本兩列大積木佔掉一整屏，現在第一屏就看得到大標、照片與四章目次；整頁少約 280px。
- **一天五餐的圖示**：吐司改珊瑚橘、蘋果改蜜桃粉（原本黃吐司在白盤上看不清、橘色蘋果像橘子）；白盤側面從灰米色改成奶油色。
- **兩張偏暗的內建照片提亮**（`env-space-classroom`、`env-space-animals`，沒有換照片）：白平衡與暗部提亮，教室去掉橘色偏色。原檔在 git 歷史裡；前後對照在 `output/env-bright-20261114/`。
- 六個空間的標題與內文放大一級；兩塊底板相鄰留 24px 的白。
- 360 以下的手機，營養餐點書那一組不再超出版心。11-13 精修新增的容器單位與欄 `subgrid` 補了舊版 Safari（iOS 15）的後備。
- 兩個獨立審查代理各看了正式站與新版：配色方向一致；採納與沒採納的意見記在 `DESIGN.md`「環境頁調亮」。**要園方決定的內容問題**（沒動）：「乾淨溫馨的教室」內文講的是課程與戶外；「套房式衛廁」配的是洗手台；「早餐美語」放在餐點底下語意不清；家長最在意的「安全角落設計」「套房式衛廁」排在第 4、5 站（順序可在後台調）。
- 墨綠字在積木上的對比從 4.7–8.9 提高到 6.1–10.6；全部色值在 sRGB 色域內。

**驗證**：`npm --prefix web run typecheck`、`npm run test:website`（152 檔 2325 項）、admin typecheck 與 `test:unit`（177 檔 3461 項）、`nuxt build`；正式建置上跑 18 種寬度 × 2 種高度的版面檢查（水平溢出、版心寬度、出版心）0 問題、axe 三種寬度 0 違規、主控台無錯誤、舊版 Safari 模擬（`output/legacy-safari-20261113/sim15.cjs`）手機與桌機無溢出；`npx impeccable detect` 只剩刻意的錯位陰影。檢查腳本與前後截圖在 `output/env-bright-20261114/`。`scripts/page-copy-stress.cjs /environment` 六種寬度通過（章名寫到 6 個字的上限時，手機目次平均折成兩行）。**沒驗**：stack e2e、iOS／Safari 實機。

## 2026-11-13 常春藤環境頁精修（`feature/env-polish-20261113`，併在 11-14 的 `feature/env-bright-20261114` 一起出）

使用者要「繼續優化這個分頁」。木頭積木的視覺語言、內容與照片都沒換，這一輪修的是版面、斷行、效能與各種螢幕尺寸。設計規則寫在 `DESIGN.md`「環境頁精修」。沒有 migration、沒有改 API；後台只改了兩句照片說明與手機的裁切預覽比例。

**版面**

- **分三級**：901 以上桌機、641–900 平板、640 以下手機。平板原本是把手機單欄等比例放大（768 寬整頁 14,380px 高、首屏只看得到大標和半張照片），改成沿用桌機的兩欄構圖縮小（7,500px）；手機單欄的版心最寬 440px，481–640 不再放大。
- **留白與首屏目次跟著視窗高度收**：章節留白取視窗寬、視窗高換算較小的那個；首屏四塊目次積木照 `--b` 等比例縮放，1366×650、1440×558 這類矮視窗也看得到完整首屏（不到 700px 高時目次排成一列）。目次的圓、拱、方統一同寬（原本 192／188／180，兩列間距不一）；手機 03 補回小字。
- **01 幼兒保育**：五顆心固定一列、兩端貼齊右欄（901–1150 寬原本第五顆會掉到第二列）；第五件「定時消毒」從半圓＋一塊空平板改成圓角方塊；手機的橫幅照片從 2.2:1 改 1.7:1；手機第五件改成左圖右字。
- **02 校園環境**：圓點小路只從第 1 站走到第 6 站，頭尾懸空的那兩小段拿掉；同一欄的照片寬度統一（左欄 76%、右欄撐滿），墊塊錯開的量算進間距，每站之間等距。
- **03 幼兒餐點**：兩欄改頂端對齊（章節標籤離色塊頂的距離和其他三章一樣）；時間軸的圓點改成盤子和盤子之間各一小段、段內置中，不再有被盤子切掉一半的圓點。
- **04 五所校園**：小照片在右欄一左一右錯開往下疊、圓與方交替，名稱都放在自己那張照片正下方；矮視窗時分頁積木壓扁、大圖照高度收，換校後整張大圖看得到。選中分頁的小圓點不再把校名往右推。
- **墊塊不出版心**：照片後面錯開的墊塊一律算在版心內，手機不再貼到螢幕邊（原本三處貼邊或出血）。
- 結尾三塊積木的標題對齊同一條線；鍵盤焦點外框跟著積木外形走；粉色積木加深一階（01 章淡粉底上對比太弱）。
- 首屏四塊目次與拱後面的墊塊進場時落定（純 CSS，不等 JS；首屏照片不動）。

**文字**

- **短說明不從詞中間斷行**（`web/app/utils/phrase.ts`）：原本「提升孩／子的健康」「每日定／時測量體溫」。伺服器用 `Intl.Segmenter` 斷詞、併成小段，小段之間放 `<wbr>`；結果放進 `useState` 送到瀏覽器，hydrate 沿用同一份。Chrome 的 `word-break: auto-phrase` 對中文無效（實測 157）。

**效能**（正式建置，手機 4 倍 CPU 降速＋1.6 Mbps，三次）

- 首屏照片改載裁好的直幅 `env-hero-hug-arch`（747×934）：拱窗只看得到橫幅原圖的 38%，手機卻要下載整張 1960w。LCP 約 2.28 秒 → 約 1.6 秒，LCP 那張圖 93 KB → 49 KB，取景逐像素相同。
- 「健康把關」母檔重裁成 4:5（原本 1961×934 的橫幅放在拱裡）：手機 91 KB → 57 KB；`sizes` 改照「照片比框寬多少」算（`pageCoverPhotoAttrs`），原本這張在 Retina 桌機只拿到需要的 0.67 倍。
- CLS 載入與整頁捲動都是 0。

**驗證**：`npm --prefix web run typecheck`、`npm run test:website`（148 檔 2275 項）、admin typecheck 與 3461 項、`scripts/page-copy-stress.cjs /environment`（六種寬度，補上內建留空的五個欄位）、axe 三種尺寸 0 違規、25 種寬度 × 2 種高度的版面檢查（溢出、互壓、字出框、墊塊出版心）0 問題、關閉 JavaScript 內容完整。**沒驗**：stack e2e、iOS／Safari 實機。
## 2026-11-14 孩子的一天背景影片拿掉穿鞋那一鏡（`feature/day-no-shoes-20261114`）

使用者：「常春藤的一天背景影片有一幕是穿鞋的可以幫我拿掉嗎」。11-13 的十五鏡拿掉第 2 鏡（明華｜孩子坐在鞋櫃前自己穿鞋），其餘順序不變，擁抱直接溶到沿線走。

- 影片：擁抱 → 沿線走 → 套盒 → 圖書室 → 俯拍看書 → 小女孩看書 → 手指繪本 → 薰衣草 → 空拍校舍 → 粉筆畫 → 揮手 → 溜滑梯 → 兩個女孩 → 牽手（溶回擁抱）。十四鏡 24.67 秒（原本十五鏡 26.3 秒）；桌機 1440×810 6.72 MB、手機 720×1280 3.86 MB（原本 7.24／4.05 MB）。每秒平均 Y 桌機 121.3／最亮一秒 125.1、手機 120.9／130.5。
- 做法：`design/day-film-mix-20261113/build.py` 加 `pick5`，沿用 11-13 的各鏡中間檔重新接片，其餘十四鏡的裁切框與亮度曲線都沒變（`manifest.json` 逐鏡核對過）。母帶 `web/media-src/day-film*.mp4`、`optimize-site-videos.py` 的 `DAY_MASTERS`、`video-manifest.json` 跟著換；比稿目錄裡的 `day-pick4-*.mp4` 換成 `day-pick5-*.mp4`。
- 封面沒換：第一鏡還是擁抱，新片第 0 格跟現有的 `day-poster*.webp` 只差重新壓縮的雜訊（每個像素平均差 1.5／255）。
- 樣式、元件、圖說都沒動。
- 驗證：`npm --prefix web run typecheck`、`npm run test:website` 151 檔 2303 過、後端 `tests/test_media_slots.py` 21 過（自己的測試庫）；fixture dev server 用 Playwright 看 1440×900／1440×560／390×844：播的是新檔（24.67 秒）、逐格截圖沒有穿鞋那一鏡、沒有 console 錯誤與橫向捲動。admin 測試、e2e、stack、實機沒跑（沒動到）。

## 2026-11-14 依賴稽核閘門擋下部署：升 nuxt 4.6.4、dnspython 2.9.2（隨 `fix/day-card-jump-20261114` 一起上）

11-14 早上新公告三則，CI 的稽核閘門把所有 PR 都擋下（跟各 PR 自己的改動無關）：

- web：`GHSA-mjrq-cffv-q4qc`（@nuxt/schema）、`GHSA-r99w-jh2x-3mg9`（@nuxt/nitro-server，請求路徑開頭 `//` 可繞過 server middleware 與 route rules）。`nuxt` 4.6.3 → 4.6.4。
- 升完多出一則 `GHSA-g3hv-75wg-m249`（minimatch 7～11.0.0）：nitropack 2.13.6 的 archiver 8 → readdir-glob 3 帶進 minimatch 10.2.6。`web/package.json` 的 overrides 補 `readdir-glob → minimatch ^11.0.1`（解到 11.0.8，跟既有 glob 那條同一份）；放行清單維持空的。
- 後端：dnspython 2.9.0 的 `CVE-2026-128089`，`uv lock --upgrade-package dnspython` 升到 2.9.2（`uv.lock` 只動 3 行）。
- lock 檔要用 **CI 同版的 npm 10**（Node 22 內附的 10.9.x）產生：第一次用 npm 11 重裝，CI 的 `npm ci` 回「Missing: @emnapi/core@2.0.0-beta.2 from lock file」（npm 11 不寫進非本機平台 wasm 綁定的選用依賴，npm 10 卻要它們在 lock 裡）。推之前用同版 npm 跑 `npm ci --dry-run` 就能在本機重現。vue 仍是單一份 3.5.44。
- 驗證：`python3 deploy/npm_audit_gate.py --project web` 通過；`uvx pip-audit@2.10.1` 無公告；web typecheck、`test:website` 2319 過；`nuxt build` 成功，啟動後首頁與各內頁 200；readdir-glob 搭 minimatch 11 實際列檔正常。

## 2026-11-14 手機孩子的一天：拍立得換成 WebGL 紙時顏色、文字、陰影不再跳（`fix/day-card-jump-20261114`）

使用者用 iPhone 錄影回報：首頁「常春藤的一天」的拍立得，卡片的顏色和文字有時候會跳一下。逐格看錄影，跳的都是同一刻——手機停止滑動後，已經在畫面上的 CSS 版卡片換成 WebGL 紙（`paperPrints.ts`）。本機 WebKit 與 Chromium 手機模擬都重現（同一頁先拍 CSS 版、再放行 WebGL 版逐像素比），差在五個地方：

| 哪裡跳 | 原因 | 修正前 → 修正後 |
|---|---|---|
| 照片像蒙一層霧 | 紙面材質有鏡面反射（主光在平放的紙上加一層固定亮度），貼圖又在照片左上疊一道亮面漸層 | 暗部 +15～32 階 → 0 |
| 紙色略暗 | 同上（材質的漫射不是剛好等於貼圖原色） | −2 階 → 0 |
| 正面小標往下掉 | 基線用「行高 × 0.78」估，不是照 CSS 行框算；時間戳的斜切基準點與外框也量錯 | 小標往下 1.5～2px、時間戳右偏 1.5px → 1 個實體像素內 |
| 背面整段字重排 | 背面段落是 `text-wrap:pretty`，iPhone（Safari 26）會整段重新平均斷行，貼圖卻自己用貪婪法折行 | 每段斷行不同 → 照 DOM 實際的行畫 |
| 卡片周圍亮一下 | CSS 版是大而柔的 `box-shadow`，WebGL 版是光源投的小影子；點過的卡還黏著 `:hover` 的加深陰影 | 右側與下方 +15～20 階 → 1 階內 |

- `web/app/utils/paperPrints.ts`：紙面改純漫射材質（`MeshLambertMaterial`，暖身場景同步）；拿掉照片上的亮面漸層與外框線；小標、標題、時間戳的基線改用 `baselineIn`；時間戳量斜切前的版面框、繞中心斜切、光暈讀 CSS 的 `text-shadow`；背面三段用新的 `linesOf` 讀 DOM 實際斷行；平放時在自己的畫布上畫 CSS 的 `--print-shadow`（`drawRestShadow`），抬起的頭三成高度交叉淡到光源投的影子。
- `web/app/assets/css/styles.css`：相紙陰影值搬到 `--print-shadow`（數值沒變）；懸停加深的陰影包進 `@media(hover:hover) and (pointer:fine)`。
- `web/app/utils/three-lite.ts`：補匯出 `MeshLambertMaterial`。
- **桌機也看得到的改變**：WebGL 紙上的照片不再偏霧（與 CSS 版、原圖同色）；平放時的陰影變成 CSS 版那道（較大較柔、落在右下），懸停與翻面時照舊是光源投的影子。翻面、掀角、懸停的動作都沒改。
- 驗證：`web/tests/day-print-handoff-20261114.spec.ts`（新）；typecheck；`npm run test:website` 152 檔 2319 過。畫面：WebKit／Chrome 手機模擬 402×874@3、360×740@2、320×568@2，第 1、2、3、5 張正面與第 2、3、4 張背面換手前後比對；桌機 1440×900 截進場、懸停、翻面途中。**iPhone 實機還沒驗**（本機 Mac 的 canvas 文字比 DOM 略粗是 macOS 字體平滑造成的，錄影裡的 iPhone 沒有這個差）。已上線（main `43acc27a`，PR #93），正式站驗證見 `deploy/README.md`。

## 2026-11-13 Google 廣告轉換：GA4 的 page_location 多留 gbraid／wbraid（`feature/ads-click-ids-20261113`）

使用者要幫官網打 Google 廣告。盤點後不裝 Google Ads 自己的轉換代碼：GA4 已在正式站運作、預約成立會送 `generate_lead`，連結 GA4 與 Google Ads 再匯入成轉換就夠（步驟與待實測項在 `deploy/README.md`「Google Ads」）。

- 程式只改 `web/shared/third-party-analytics.ts`：`page_location` 保留的參數從 `utm_*`／`gclid`／`fbclid` 多加 `gbraid`、`wbraid`（Google 廣告在 iOS 上拿不到 `gclid` 時用的點擊代碼）。CSP、cookie、載入時機都沒動。
- 現況：線上預約只有義華校開放，其餘四校暫停，廣告只量得到義華的預約。
- 驗證：`web/tests/third-party-analytics.spec.ts` 先紅後綠；typecheck；`npm run test:website` 2303 過。沒有畫面變更。已上線（main `785f4438`，PR #85），正式站驗證見 `deploy/README.md`。

## 2026-11-13 環境頁五顆心主照片再換一張（`feature/env-care-photo-20261113`）

使用者截 `/environment` 五顆心下面那張寬幅主照片（當天下午才換上的明華中秋節「老師扶幼幼」，候選 D4）說「這張照片幫我換掉」。前兩版（義華粉專野餐、仁武粉專老師牽幼幼揮手）使用者都沒要，最後自己截了舊官網 ivykids.tw 首頁輪播第 2 張指定「換這張」。

- `env-care-teacher` ← ivykids.tw 首頁輪播第 2 張（`upload/fc/4a/fc4ad4ff0065fc81a107a568dccc3ebf.jpg`，2000×803）：戴聖誕帽的孩子握著小木槌敲彩色木樁。裁掉最左邊 120px 的深色人影 → 母檔 1880×803（2.34:1，q96 WebP、無 EXIF；衍生 480／800／1200／1600／1880 都有 AVIF）。本來就是寬橫幅，桌機 2.75:1 只裁上下、手機 2.2:1 只裁左右，**不必像 D4 那樣把背景拉寬**。桌機 Retina 約 0.76 倍。repo 裡的孤兒檔 `cur-visit` 是同一張但只有 1204×803，沒有用它。
- `EnvironmentContent.vue`：位置 `50% 0%` → `60% 50%`（桌機上下置中：帽子留到帽沿、下緣露出木樁；手機往右偏一點把孩子放中間），替代文字改寫；後台環境頁「幼兒保育照片」的內建照片說明一起改（原本還停在更早的外師照）。代號仍叫 `env-care-teacher`，雖然這張照片裡沒有老師。
- 10 個舊雜湊檔 `git rm`；`environment-page-overlay.spec.ts` 的替代文字、環境頁兩份渲染快照同步。
- 前兩版與其他候選（已裁成實際框形）留在 Desktop checkout `output/env-care-photo-20261113/候選對照.jpg`，使用者都沒選。
- 驗證：web typecheck、`npm run test:website` 過、Playwright 1440／1288×600／820／390 在 dev server（fixture）截圖，無頁面錯誤、無橫向溢出；admin 測試與 stack e2e 交給 CI（PR #87 全綠）。已上線，見 `deploy/README.md`。

## 2026-11-13 首頁拍立得照片的 sizes 照實際相框寬度寫（`fix/print-sizes-20261113`）

使用者丟了一份首頁 Lighthouse 手機報告（效能 68、最佳做法 77）。扣分多半來自跑報告的那個 Chrome（擴充功能、登入中的 Facebook、本機負載高），網站這邊值得改的只有「拍立得照片抓太大」這一項，使用者說處理。

- 原本 `DayMomentCard.vue` 寫 `(max-width: 760px) 100vw, 540px`。Playwright 量 320–1920 寬：相框在手機是 0.7224 ×（視窗 − 40px）（390 寬 253px），761–1100 是 0.42 ×（視窗 − 104px），1101 以上最寬 386px，等於手機多估約五成、桌機四成。
- 相框是正方形、`object-fit: cover`。橫幅照片照框高畫滿，要畫的寬度是框寬 × 寬高比；所以不能整批改成一個固定比例（一開始估的 68vw 會讓 4:3 的照片在手機變糊：390 寬 DPR 3 相框高 759 實體像素，800w 的檔只有 600 高）。
- 新增 `dayPrintSizes(寬, 高)`（`web/app/utils/responsive-image.ts`），依每張照片的比例算；元件改用 `photoAttrs`。
- 效果（正式站 8 張裡 3 張正方形：內建的一起用餐、後台換的兩張）：DPR 3 手機（360–412 寬）內建正方形照片 1200w → 800w（AVIF 110 KB → 59 KB）、素材庫兩張 1600 大圖 → 960 中圖（168 → 86 KB、148 → 75 KB），三張合計少約 205 KB（正式站 11-13 查到的檔案大小）；Retina 桌機內建正方形 1200w → 800w。4:3 的 5 張在多數寬度選到的檔不變，430 寬手機 1600w → 1200w。Lighthouse 模擬機（412 寬 DPR 1.75）正方形 800w → 480w。
- 驗證：typecheck、`npm run test:website` 2301 過（新增 `web/tests/day-print-sizes-20261113.spec.ts` 6 項）；Playwright 在 18 組寬度／DPR 確認每張選到的檔在相框裡都不低於 1:1（最緊的是 402 寬 DPR 3 與 412 寬 DPR 1.75，1.02 倍）；一起用餐那張 390 寬 DPR 3 與 1440 寬 DPR 2 各截新舊對照，肉眼看不出差別。e2e 未跑、實機未驗、未部署。
- 報告其餘項目沒動：TBT 最大一筆是拍立得 WebGL 探測（刻意排在 load 後 3 秒的閒置時段）、第三方 cookie 來自 Meta Pixel、three 沒附 source map、首屏影片 2.2 MB、logo 快取 1 天。

## 2026-11-13 健檢報告兩項：公開素材放行爬蟲、轉園題收費說法對齊退費條款（`fix/health-report-20261113`）

外部健檢報告（`常春藤官網健檢報告_20261113.md`）列的兩項「已確認問題」，對正式站核對後都成立，使用者說「都幫我改」。報告其餘建議（首頁標題加地名、補分校介紹頁、首屏加五校捷徑）牴觸先前裁定，沒做。

- **robots.txt 放行公開素材**（`web/app/utils/seo.ts` `robotsTxt`）：`Disallow: /api/` 前加 `Allow: /api/website/v1/public/media/`。素材庫的照片走這個路徑，正式站首頁有 2 張（6 個尺寸網址）被擋；其餘 API、`/admin`、`/preview`、`/visit/manage` 照舊。`scripts/check-public-seo.mjs` 加驗這兩行。
- **轉園題不再寫「按比例收取」**（`web/app/utils/admission-faq.ts` `faq-transfer`）：改成「學費和雜費依入園時間分三段收取：全額、2/3 或 1/3，越晚入園收得越少」，和同頁退費那題（高雄市收退費辦法：未逾 1/3 全額、逾 1/3 收 2/3、逾 2/3 收 1/3）同一種寫法；題目下加「看費用怎麼算」連到 `#faq-refund`（點了會把那題打開）。頁面、`FAQPage`、`llms.txt` 讀同一份，三處一起變。退費那題被後台清空時連結跟著拿掉（`AdmissionContent.vue`）。
- 驗證：`npm --prefix web run typecheck`（0 錯）、`npm run test:website` 150 檔 2296 過；fixture dev server 以開放收錄的樣子（`ivy.localhost`）跑 `scripts/check-public-seo.mjs` PASS、`robots.txt`／`llms.txt`／`FAQPage` 三處輸出看過；Playwright 1440×900、390×844 看轉園題與連結（點下去退費題打開、無 console 錯誤、無橫向捲動）。
- **沒驗／待確認**：三段的說法是照站上已有的退費條款寫的，園方沒有另外確認；admin 測試、e2e、stack、實機沒跑；放行後搜尋引擎實際有沒有抓圖要等部署後在 Search Console 看。

## 2026-11-13 首頁五校卡社群列手機改回靠左（`fix/social-row-left-20261113`）

使用者看過同日稍早上線的「手機三個攤滿整列」後截圖指定：手機版往左靠。

- `CampusBoard.vue`：拿掉手機單欄（700px 以下）剛好三個時的 `justify-content:space-between` 與 `max-width:390px`。三個社群靠左、左緣對地址電話的圖示，兩段間距都是 20px（360／375／390／414／430 寬量到 20／20）。
- 320 級窄機 20px 放不下（三個要 279px、欄寬只有 272px）會把 Instagram 擠到第二行，所以 340px 以下且剛好三個時收成 12px（320 寬量到 12／12，仍在同一行）。
- 圖示等大（`icon-bleed`）與桌機沒動；「手機三個攤滿整列」不要再主動提。
- 驗證：typecheck、`npm run test:website` 2295 過、Playwright 320／360／375／390／414／430／600／700 量位置與間距並截圖（fixture 的義華有四個社群，三個的情形是腳本移掉 YouTube 後量的）。e2e 未跑、iOS／Android 實機未驗。

## 2026-11-13 首屏影片第 3、4 鏡放慢（`feature/hero-slow-20261113`）

使用者請我列出首屏影片的每一幕，看完說第 3 鏡（抱籃球）、第 4 鏡（老師擁抱）切換太快，同一輪也試了加進崇德音樂老師的鏡頭，最後說「3、4 放慢，先做這個」。

- **原本**：13 鏡 11.73 秒，平均一鏡 0.9 秒；抱籃球只有 0.60 秒、老師擁抱 0.70 秒，是最短的兩鏡。
- **做法**：這兩鏡在原片前後都沒有畫面可以多取（抱籃球之後臉被裁掉、老師擁抱往前是老師的後腦），所以放慢播放到各 1.00 秒（約 0.59／0.66 倍速），中間的格用 `minterpolate` 補（`design/hero-mix-minghua-20261029/build.py` 的 `SLOW`）。片長變 12.43 秒、373 格。
- 其餘 11 鏡的內容、裁切、順序、色彩都沒動；封面重產後跟原本逐位元相同，衍生圖、分享圖、替代文字都不用換。
- 跟著換的只有四支交付檔與母帶：桌機 AV1 3.83 → 3.87 MB、H.264 6.24 → 6.41 MB；手機 AV1 1.53 → 1.53 MB、H.264 2.22 → 2.27 MB。
- 補出來的格逐格看過：籃球舉起來那幾格上緣有一圈很淡的殘影，播放時看不出來。白字對比模擬值跟原本一樣（導覽 4.86）。
- 「一起跑向前」（`campus-run`）不受影響。
- 沒做：音樂老師兩鏡（比稿留在 Desktop 工作區 `design/hero-music-teacher-20261113/`，不進版控）。
- 驗證：四支交付檔解碼 0 錯誤、373 格、標記 `tv／bt709／iec61966-2-1／bt709`；沒動的 11 鏡與上一版逐格對齊（最低 PSNR 46 dB）；web typecheck、`npm run test:website` 2295 過；後端 `test_media_slots.py` 21 過（獨立測試庫，已刪）；fixture dev server 上 Chrome 1440×900、1288×552、390×844 實際播放：桌機播 AV1、手機播 H.264，片長 12.43 秒、循環、無頁面錯誤，封面不變。
- **未驗證**：實機、Safari；admin 整套、後端整套、stack e2e 沒跑（只換了影片檔與 manifest）。
## 2026-11-13 孩子的一天背景影片換成明華＋仁武十五鏡，影片上的紗拿掉（`feature/day-film-mix-20261113`）

使用者逐幕挑鏡、排了四輪順序（比稿與每一輪的指示在 `design/day-film-mix-20261113/README.md`）。遮罩在比稿頁先選「紗拿掉＋影片不壓暗」，看過本機預覽後改成「紗全部拿掉」（影片維持壓暗）。

- 影片：擁抱 → 穿鞋 → 沿線走 → 套盒 → 圖書室 → 俯拍看書 → 小女孩看書 → 手指繪本 → 薰衣草 → 空拍校舍 → 粉筆畫 → 揮手 → 溜滑梯 → 兩個女孩 → 牽手（溶回擁抱）。十五鏡 26.3 秒，全部放慢、溶接 0.7 秒；桌機 1440×810 7.24 MB、手機另剪直式 720×1280 4.05 MB（原本 20.6 秒、7.02／3.78 MB）。片源是明華〈幼幼寶貝的快樂生活〉與仁武〈仁武區最快樂的美語幼兒園〉的 FB 版，燒在畫面裡的字幕與校徽用裁切避開、沒有補畫面。
- 影片本身照舊壓暗：每一鏡各自壓到平均 Y 118，每秒平均 Y 桌機 121.2／最亮一秒 126.4、手機 120.8／129.9（原本 118.1／131.3、118.8／132.3）。
- `styles.css`：`.day-film-shade` 兩層墨綠紗整個拿掉（`DayExperience.vue` 的 `<span>` 與 `--word-fade` 寫入一起拿掉）；大標、圖說各加一圈文字陰影。強制色彩模式的底色改掛在 `.day-film`。
- 圖說「明華校 · 仁武校」（fixture、`overlay-baseline`、後台 `DayExperienceView.vue` 三處）。
- 驗證：`npm --prefix web run typecheck`、`npm run test:website` 150 檔 2292 過、後端 `tests/test_media_slots.py` 21 過（自己的測試庫）、fixture dev server 用 Playwright 看 1440×900／1440×560／390×844（新片有播、沒有紗、沒有 console 錯誤與橫向捲動）。
- **沒驗／已知**：紗拿掉後開場大標、圖說直接壓在亮的影片上，量到的背景對比（不計文字陰影）大標 1.20、圖說 1.60，遠低於 4.5——使用者看過比稿與本機預覽後的選擇；陰影加上去之後沒有再量。admin 測試、e2e、stack、實機都沒跑。

## 2026-11-13 預約表單 Email 改選填、「孩子」改稱「寶貝」（`feature/visit-email-optional-20261113`）

使用者指定 `/visit` 兩件事：聯絡 Email 不要必填；表單上的「孩子」都改成「寶貝」。

- **Email 選填**（2026-09-30～11-13 是必填）：欄位標「選填」、拿掉 `required`；沒填就不帶 `email` 欄位，有填才驗格式。後端 `VisitRequestCreate` 沿用父類別的 `EmailStr | None`，空字串與空白也當沒填（存 `None`）；`contracts/` 已重產。
- 沒填 Email 的家長沒有確認信，修改連結只在預約完成頁：欄位說明改成「有填的話，…」，完成頁不列空白的 Email，重複送出（`IDEMPOTENCY_CONFLICT`／`ALREADY_BOOKED`）的提示只有「有開寄信而且有填 Email」才叫他去信裡找連結。
- **家長管理頁（`/visit/manage`）不變**：已經留過 Email 的不能清空（後端 `ParentDetailsUpdate` 照舊擋），前端檢查從共用驗證搬到 `validateEdit`。
- **孩子 → 寶貝**：預約表單的區塊標題、欄位名、提示、錯誤訊息、完成頁與管理頁的欄位名、行事曆說明那一句。首圖替代文字、後台與匯出欄位名沒有動。
- 後台「隱私權政策」初稿範本的蒐集欄位改成「Email（選填）」；**正式站已發布的那一份不會跟著變**，要在後台自己改第 2 段。
- 驗證：web typecheck、`npm run test:website` 2295 過、`contract:check` 過、後端預約相關 42 支 683 過（獨立測試庫）、Playwright 1440／390 在 dev server 上假 API 實際送出（不帶 `email`、完成頁沒有 Email 列、格式錯誤仍擋）。**未驗證**：admin 整套（機器負載約 200，逾時 15～45 項且每次不同；引用初稿範本的兩支單獨跑過）、後端整套、stack e2e（三支只換了欄位名）。
## 2026-11-13 首頁五校卡社群連結等距（`fix/social-row-spacing-20261113`）

使用者截圖指出 Line／Facebook／Instagram 三個間距不一樣，以三個為準、手機尤其要等距（正式站五校目前都是這三個）。

- 原因：Line／Facebook 是畫到邊的品牌圖示（24 格滿版），Instagram／YouTube 是 Phosphor（256 格、四邊各留 24 格）。同樣 20px 的框，量到「字到下一個圖示」20／22px、「圖示到自己的字」8／10px，前兩個圖示也大一圈。
- `CampusBoard.vue`：滿版的兩個加 `icon-bleed`，縮成 Phosphor 的比例（16.25px＋四邊 1.875px，框仍是 20px），三個圖示一樣大，間距桌機都是 21.9／9.9px。sprite 沒動（首頁故事、消息頁另外用到 Facebook 圖示）。
- 手機單欄（700px 以下）剛好三個時 `justify-content:space-between` 攤滿整列：左緣對地址電話的圖示、右緣對下方預約鈕，中間兩段留白相等（390 寬 53.4／53.4、430 寬 73.4／73.4、360 寬 38.4、320 寬 18.4；原本 320 寬會把 Instagram 擠到第二行）。列寬上限 390px，更寬的單欄不再拉開。一、二、四個社群與不支援 `:has` 的瀏覽器照舊靠左。
- 驗證：typecheck、`npm run test:website` 2292 過、Playwright 1440／820／700／430／390／360／320 量間距並截圖。e2e 未跑、未加自動測試（fixture 的義華有四個社群，三個的情形是腳本移掉 YouTube 後量的）。

## 2026-11-13 首頁拍立得兩張＋環境頁五顆心主照片換照（`feature/photo-swap-20261113`）

使用者截圖指定要換七處：首頁「孩子的一天」01 早安入園、03 美語時光、04 一起用餐、08 帶故事回家，環境頁五顆心主照片、義華校戶外廣場、義華校綠色園藝。第一版（義華 NAS）使用者只留美語時光與生態花園，其餘要從各校 FB 粉專挑；候選板、原圖與 fbid 對照在 Desktop checkout 的 `output/photo-swap-20261113/`（`粉專候選.jpg`、`fb/`）。

- `day-hello` ← 崇德粉專（fbid 122216592290272677，候選 A3）：兩個戴黃色小帽的孩子趴在娃娃車椅背上笑。原圖 1477×1108，放大到 1600×1200。
- `day-lunch` ← 義華粉專（fbid 1509778041166952，候選 B2）：兩個穿制服的男孩並肩吃粽子。原圖是直式 1536×2048，**母檔改成正方形 1536×1536**（拍立得本來就是正方形）；入學頁「新生準備」首部曲的縮圖共用這張，替代文字一起改。
- `env-care-teacher` ← 園方雲端「20240913 中秋節／Moon Festival (40)」（明華粉專也有，候選 D4）：穿園服的老師彎腰扶著幼幼班孩子。老師的頭到孩子的下巴比桌機框（2.75:1）高，所以把左邊 1650px 的水面背景漸進拉寬 1400px（接縫處 1:1、越往左拉越多），再從上緣裁 2.2:1 → 2640×1200；`EnvironmentContent.vue` 的位置從 `50% 50%` 改成 `50% 0%`（貼上緣，桌機才不會切到老師的臉）。
- **入學頁首屏另立代號 `admission-hello`**：原本和拍立得共用 `day-hello`，使用者 11-12 指定入學頁要兩個男孩那張，所以把換照前的母檔複製成新代號，`ADMISSION_HERO_IMAGE` 改指過去，兩處不再連動。
- 帶故事回家（`day-home`）與義華戶外廣場（`campus`）使用者還沒選定，沒有動。
- 舊雜湊檔 `git rm`；`avif-picture.spec` 的「部分寬度沒有 AVIF」範例從 `day-lunch` 換成 `day-outside`（新的 `day-lunch` 五級都有 AVIF）；`overlay-baseline`、環境頁兩份渲染快照同步。
- 驗證：typecheck、`npm run test:website` 2275 過、後端讀 fixture 的四支過（獨立測試庫）、Playwright 1440／390 截圖（首頁兩張拍立得、環境頁五顆心、入學頁首屏與縮圖），無頁面錯誤。stack e2e 未跑。
- **正式站後台已發布的兩項（不在這個分支裡）**：「美語時光」換成雲端「20241213 STEAM人造雪／IMG_9341」外師拿 snowman 字卡（素材庫 e919be7f…）；義華校園探索「綠色園藝」換成「生態花園」（內建 `tour-yihua-pond`）。
## 2026-11-13 首屏影片從「抬頭大笑」開始（`feature/hero-first-frame-20261113`）

使用者在矮視窗（約 1288×552）看首頁，第一個畫面幾乎都是老師的後腦，要求換第一個畫面。

- **原因**：首屏第一鏡是老師擁抱，封面也是那一格。矮而寬的視窗只看得到影片中段，剛好是老師的頭。
- **做法**：影片本來就循環播放，13 鏡的內容、裁切、相鄰順序都不動，只把循環起點轉到「抬頭大笑」（`design/hero-mix-minghua-20261029/build.py` 的 `SHOTS`）：抬頭大笑 → 踢足球 → 抱籃球 → 老師擁抱 → … → 紫色手掌。每個剪接點跟原本一樣，片長一樣 11.73 秒。
- **為什麼是這一鏡**：把 13 鏡各自當第一格套到頁面上，截 1288×552、1440×900、390×844 三種視窗比過。抬頭大笑的臉在右邊、左邊是暗的樹叢，大標剛好壓在樹叢上，三種視窗都不會切到臉。
- 跟著換的：四支交付檔（AV1／H.264、桌機／手機）、封面 `hero-campus-restored-v1-still.webp` 與衍生圖、分享圖（沿用垂直 75% 置中，整張臉都在）、替代文字改「常春藤的孩子抬起頭開心大笑的校園影片畫面」（fixture 與 `overlay-baseline`）。舊衍生圖與舊影片檔已刪。
- 色彩、壓縮參數、遮罩都沒動。白字對比沒有重量：每一格畫面跟原本一樣，只是播放順序轉了。
- 「一起跑向前」（`campus-run`）不受影響。
- **未驗證**：實機。比稿與 13 鏡的截圖在 Desktop 工作區 `design/hero-first-frame-20261113/`、`output/hero-first-20261113/`（不進版控）。
## 2026-11-13 環境頁「安全歡樂遊樂區」換成整座遊具的全景照（`feature/env-playground-20261113`）

使用者看 `/environment` 第二章主打照片說太暗，要換同題材的照片。11-12 換上的「溜滑梯前揮手」是逆光拍的，孩子的臉和制服都在陰影裡。

- `env-space-playground` 換成義華 NAS `2026/2026-08-03  開學日/8月3日  開學日/5D4A9658.JPG`（使用者從對照圖選備選 B）：整座組合遊具全景，穿新制服的孩子溜滑梯、騎小車，一個男孩朝鏡頭走來。均勻光、沒有口罩。母檔 1600×1067（整張不裁、不帶 EXIF）。
- 修圖兩處：前景男孩胸前名牌的班級與姓名兩行在原尺寸塗掉（機構名稱那行保留）；中間調略提亮（gamma 0.86，整張平均亮度 0.49 → 0.54，高光沒有多裁）。
- 替代文字改成「孩子們在大型遊具旁溜滑梯、騎小車，一個男孩朝鏡頭走來」。版面、文案、便條都沒動；正式站這一格沒有後台覆寫，部署後直接生效。
- 第一版用的是 `2024/2024-02-01 踩街+新春表演+紅包/0201新生/IMG_2811.jpg`（幼幼班孩子在黃色溜滑梯上大笑），使用者看過後改選 B。
- 挑片範圍：NAS 歷年新生照、廣場照與 2026 開學日共 1,543 張，另掃五校粉專已搬到本機的印樣約 7,200 張。對照圖、備選 A–E、粉專小圖 F1–F4（fbid 在 `fb/fbids.json`）都在 Desktop checkout 的 `output/env-playground-20261113/`（gitignored）。
- 驗證：typecheck、`npm run test:website` 2284 過（環境頁渲染快照兩份更新）、Playwright 1440×900 與 390×844 截圖。沒有動 fixture、API、後台。

## 2026-11-13 iOS 15 的手機整站 500：打包目標降到 Safari 15.4；錯誤回報不收爬蟲（`fix/legacy-safari-20261113`）

後台「錯誤回報」11-13 中午三筆。兩筆 `Module specifier, '#entry' does not start with "/"…` 是同一位 iOS 15.8（Safari 15.6）的訪客：首頁開兩次、後來開 `/visit/renwu`，三次都被換成「500 網站暫時無法顯示」。一筆 `/admission` 的 `Illegal invocation` 是 `Lightpanda/1.0`（無畫面瀏覽器、DOM 實作不完整），不是真人。

- **原因**：Nuxt 預設用 import map 把各 chunk 的 `#entry` 對到進入點，Safari 16.4 以前沒有 import map，chunk 全部載入失敗、頁面被換成錯誤頁。正式站把 import map 拿掉重現過，首頁、`/visit`、`/admission` 都是 500。
- **打包目標**（`web/nuxt.config.ts`）：Vite 預設把 Safari 定在 16.4，改成 `safari15.4`／`ios15.4`，並明寫 `experimental.entryImportMap: false`。JS 不再有 `#entry`；CSS 的 `(width<=760px)` 還原成 `(max-width:760px)`（舊 Safari 不認得範圍寫法，手機版樣式會整批不套用）。停在 15.4 不降到 15.0：`oklch()`、`svh`、`:has()` 都是 15.4 才有。
- **原始碼兩處**：`AnniversaryContent.vue` 的 `split(/(?<=，)/)`（lookbehind，舊 Safari 執行到就丟 SyntaxError）改成 `match`；`environment-route.ts` 的 `matchMedia('(width <= 900px)')` 改 `(max-width: 900px)`。
- **樣式後備**：`color-mix()`、容器查詢與容器單位、`subgrid`、`overflow:clip` 在 iOS 15 都沒有。各檔檔尾補 `@supports not (…)`：拍立得的紙底、入學頁的格線與選中底色、預約欄位框線、30 週年各校那一格的單欄、頁尾五校列等。條件只在不支援的瀏覽器成立。規則在 DESIGN.md 最上面一段。
- **錯誤回報不收爬蟲**：`web/server/api/client-errors.post.ts` 看請求的 User-Agent（`isAutomatedUserAgent`，`web/shared/client-error.ts`），Lightpanda、Googlebot、HeadlessChrome 之類照樣回 204，但不佔配額、不轉給 API。
- **代價**：client JS 1,540→1,542 KB（gzip 495→495 KB）、CSS 295→299 KB（gzip 62.2→62.7 KB，多的是後備規則）。進入點一變，import 它的 chunk 檔名跟著變，部署後訪客要重新下載的檔案變多。
- **驗證**：`npm --prefix web run typecheck`、`npm run test:website`（149 檔 2,283 條）通過。新舊設定各打包一份、fixture 內容、Playwright Chrome 以 375×667 與 1440×900 截整頁逐列比對：9 頁中 8 頁像素相同，特色教學頁的差異是水彩形狀每次載入本來就不同（同一份截兩次也不同）。另外用「模擬 Safari 15」跑 9 頁（把它不支援的 CSS 改成無效寫法、沒有的 JS API 拿掉）：都接手成功、沒有 JS 錯誤、不能左右滑，`/visit`、`/visit/yihua` 與一般瀏覽器像素相同。
- **未驗證**：沒有真的 Safari 15 可以跑（Playwright 的 WebKit 15.4 在這台 macOS 26 啟動不了），以上都是模擬；iOS 15 實機、iPadOS 15 與 macOS 的 Safari 15 桌機版面沒看過。30 週年頁的開場影片在 iOS 15 播不播得完沒驗（有「略過開場」）。後台 `admin/` 的打包目標沒動。
- 測試：`web/tests/legacy-safari-20261113.spec.ts`（打包目標、原始碼不用 lookbehind 與 matchMedia 範圍寫法）、`client-error.spec.ts`、`client-errors-route.spec.ts` 各加一段。
## 2026-11-13 預約選校卡點一下就進去、桌機不再空一行（`feature/visit-campus-pick-20261113`）

`/visit` 第一步的兩項（使用者要求），規則在 DESIGN.md 最上面一段。

- 選校卡改成連結，點一下（或鍵盤 Enter）就進那所校園的第二步；「下一步：查看參觀方式／填寫資料」按鈕、「已選擇○○校」與手機的黏底列拿掉。卡片角落原本選中才出現的打勾換成一直都在的箭頭。沒有用雙擊（觸控上沒有提示、和放大手勢衝突、讀屏的雙擊本來就是「點一下」）。
- 桌機直卡的金色「可線上預約」移到卡片左上角：五張卡底部都是校名、地址、撥號三行，只撥號的四校不再在地址和電話之間空一行。手機細條卡照舊（撥號在左、金色膠囊在旁邊）。
- 撥號膠囊照舊疊在卡片上、點了只撥號（44px 高）；從第二步回來，焦點回到剛才那所校園。停用 JS 時卡片連結也走得到。
- 同一頁裡換步驟不記成「點進預約頁」（`data-visit-step`，`telemetry.client.ts`），成效統計的口徑和原本的按鈕一樣。
- 實測（dev＋假的預約設定：義華自選場次、其他四校來電）：390×664 第一屏看得到 2 張完整的選校卡、第三張露出八成（黏底列原本佔約 79px；同日色帶放回照片後色帶高 161px）；1440／1024／768／390／320／橫拿 844×390 都沒有橫向溢出；axe 0 項、沒有 hydration 警告；字級 150%／200% 卡片不裁切。
- 沒有改 API、fixture、後台、字表。測試：`web/tests/visit-campus-links-20261113.spec.ts`，另更新五個鎖舊寫法的測試與 `tests/stack/booking-modes.spec.ts`（stack 本機沒跑，交給 CI）。

## 2026-11-13 手機預約頁色帶：照片與「預約參觀」淡字回來（`feature/visit-mobile-photo-20261113`）

使用者看手機選校頁說還是想要照片和電腦版的「預約參觀」。手機色帶改成桌機的縮小版：左邊兩行大標、右邊照片、淡字墊在大標後面，規則在 DESIGN.md 最上面一段。

- 只動 760px 以下的第一步色帶：`visit-booking.css`、`VisitForm.vue`（照片 `sizes` 加手機 `50vw`、透明圖只剩橫拿手機）。桌機、平板、第二步、選校卡都沒動。
- 實測（Playwright，fixture）：色帶高 390 寬 161px、436 寬 181px、320 寬 136px、600–760 寬 222px；390×664 黏底列上方兩張完整選校卡（原本三張），390×844 三張，436×522 第一張卡露出校名與地址，320×568 一張完整。橫拿 667×375 照舊一行標題、沒有照片；768×1024 與 1440×900 數字不變。
- 同日第二輪（使用者看過第一版）：照片鏡頭往左拉（圖放大 128% 靠左，右邊樹叢少 22%）。淡字的排法另比過三種，使用者選回原本兩行墊在大標後面。色帶高度與選校卡位置不變。
- 測試：`web/tests/visit-mobile-first-screen-20261111.spec.ts`（第一步那一段改寫）、`mobile-ux-20261012`、`visit-ghost-20261004` 各改一條。

## 2026-11-13 選單五校只切換、參觀專線只出現那一校（`feature/menu-campus-switch-20261113`）

使用者：選單「找到你的校園」那一列不要做成按鈕，單純切換就好。

- 外觀：拿掉整列的底盤與滑過／選中的反白方塊，改成一列純文字、靠左對齊標題；選中的那校字色加深、校名畫底線（同選單卡標出目前這一頁的畫法）。
- 行為：滑過、聚焦、點一下都只換下方反白的參觀專線與那一校的社群，不離開選單。10-29 改成「點了到首頁五校區塊那一校」的連結拿掉；首頁讀 `?campus=` 的行為保留（舊站各校介紹網址的轉址還在用）。
- 參觀專線只出現選中那一校的電話（使用者同日第二則）：一校一行大字號碼，上面切到哪一校就換哪一支，社群照舊跟著。11-12 的五校並列小格拿掉。
- 五校的鍵盤焦點框畫在自己那一格裡面（靠左排之後往外推會壓到隔壁校名）；320 寬內距收小，校名不折行。
- 檔案：`web/app/components/SiteHeader.vue`、`web/app/assets/css/studio.css`、`styles.css`（點按反白的選擇器）。測試：`web/tests/web-ux-20261029.spec.ts`、`mobile-ux-20261012.spec.ts`。

## 2026-11-13 入學頁細修（`feature/admission-polish-20261113`）

`/admission` 不動結構的一輪細修（章序、大標、首屏、文案都沒改），規則在 DESIGN.md 最上面一段。

- 生日從原生日期欄改成年／月／日三個下拉，年份寫「112 年（2023）」；班別按鈕拿掉對不上畫面的 `aria-label`。
- 新生準備標題的全形括號左右對稱；首屏那一句照句子折行；只有一點的須知不編號。
- 問答與完整對照表展開收合有高度補間（支援 `::details-content` 的瀏覽器）；矮視窗桌機首屏留白收一點；1101–1180 寬「今年學年度」不再折成兩行。
- 新增列印樣式：A4 直印約 8 頁，問答自動攤開，不印導覽與裝飾。
- 沒有改 API、fixture、後台、字表（沒有新的標題用字）。測試：`web/tests/admission-polish-20261113.spec.ts`。

## 2026-11-13 後台「查看官網」開回後台自己（`fix/view-site-link-20261113`）

11-12 後台搬到 `admin.ivykidschool.com` 之後，頁首「查看官網」點了仍是後台：連結是相對路徑 `/`，而後台主機的 `/` 會被 web 轉回 `/admin/`（`web/server/utils/admin-host.ts`）。首頁內容與五校介紹的「查看官網此頁」、發布成功提示裡的「查看官網」（`/`、`/#campuses`）同樣受影響；其他頁（`/about` 等）本來就會被 301 回官網，所以沒被發現。

- 後端 `/auth/login`、`/auth/me` 的 `features` 多一個 `public_site_origin`（`WEBSITE_PUBLIC_ORIGIN`，沒設是 `null`）；契約已重新產生，沒有 migration。
- 後台連到官網頁面的網址改由 `admin/src/composables/websiteLinks.ts` 的 `websitePageUrl` 組：有官網 origin 用絕對網址，沒有（同網域部署、本機開發）照舊。素材與草稿預覽 `/preview` 仍走後台主機。
- 正式站 api 已設 `WEBSITE_PUBLIC_ORIGIN=https://www.ivykidschool.com`（11-12 部署紀錄），不用加變數。

## 2026-11-12 QA 報告的 9 條中度＋35 條輕度問題（`fix/qa-report-20261112`）

依 11-12 的 QA 測試報告（main `04c0ce2`）逐條修正。沒有 migration、沒有改 API 欄位（契約不變）。

**中度**

- **M1** 不合法 JSON（孤立 surrogate、`1e999`、`NaN`）讓 422 的回應寫不出去、變成 500 並觸發總管理者推播：422 handler 帶回原始輸入前先整理成寫得出去的 JSON（`backend/app/main.py` 的 `_json_safe`）。
- **M2** 素材標籤、說明、圖說、來源、授權含控制字元一律 422（原本標籤含 NUL 存得進去，之後整個素材庫 500）；上傳表單同樣檢查、校區代碼不存在回 404、檔名裡的控制字元拿掉；列表對更早存進去的壞標籤防呆（那一筆當成沒有標籤）。
- **M3** 成效統計的 Chrome 真實使用者與 Google 搜尋兩個面板只給有 `admissions.stats` 的人（總管理者），其他角色不再看到永遠失敗的「請重新載入」。
- **M4／M5** 同校同場次同一支手機已有占名額的預約時，官網送單回 409 `ALREADY_BOOKED`（鎖內檢查，不放進 Turnstile 之前的預檢）；預約表單把送出用的 key 一起存進分頁暫存，回應沒收到、重新整理再送會拿回同一張收據。
- **M6** 同一分頁開第二條家長管理連結時 token 留在網址列與上一頁：`router.replace` 加 `force`（原本被當成重複導覽略過，還取消了瀏覽器那次換 hash 的導覽）。
- **M7** 招生統計唯一幼生：姓名是「（未填姓名）」且沒有生日的訪視一筆算一個。
- **M8** 案件 CSV 匯出的「參觀日期」和列表同一個算法，提早到場的案件不再空白。
- **M9／L8** 草稿預覽與即時預覽和官網同一條輸出（`publicCopy`、示意消息）；分校帳號讀不到的別校內容不再向後台要（原本 8 個 404），改用官網已發布的。

**輕度**

- 後端：內容 API 帶不存在的校區回 404（L6）；總管理者不能停用自己、改自己的角色（L9）；休假日不能設在過去、不能建立開始時間已過的場次（L12／L13）；聯絡紀錄不收只有空白的內容與沒時區的時間（L17）；影片封面失敗訊息去掉 ffmpeg banner、只留尾段（L20）；消息封面與場景圖只收素材庫 UUID 或內建圖片代號，不收網址（L21）；Resend 寄信帶 Idempotency-Key，同 key 內容不同的 409 視為已寄出（L23）；`test_engagement` 的兩可斷言改成唯一值（L25）；手機號碼收全形數字、孩子生日下限 18 年（L30／L31，前後端同規則）。
- 官網：頁面 404 的原因片語是 Not Found（L1）；`robots.txt`／`sitemap.xml`／`llms.txt` 收 HEAD（L2）；API 代理只收六種方法，其餘 405（L3）；頁面網址正規化成單一寫法並 301（尾斜線、大小寫、連續斜線；`///admin/`、`/Preview` 也一樣），Host 標頭格式錯誤回 400，後台標頭與分流判斷不分大小寫、先收斜線（L4／L5／L27，`web/server/plugins/url-canonical.ts`）；前端錯誤回報截斷不切斷 emoji（L18）；帶 `fbclid` 的 Instagram 流量算 Instagram（L22）；單校消息結尾的參觀入口跟著那一校的預約方式（L26）；30 週年馬賽克容器寬度 0 時不拋例外（L28）；「前一天會提醒」只描述 .ics（L29）；停用 JS 時預約頁改顯示來電說明、首頁手機版關於段全部展開（L32，`@media (scripting: none)`）。
- 後台：密碼字數以 code point 計、密碼長度的 422 轉中文（L10）；別的分頁換帳號後只出現一個提示（L11）；加開場次時今天已過的時間不能選（L13）；已不是線上選場次的校區切換預約方式時不再提「家長不能再選場次」（L14）；案件標題長字串可斷行（L15）；409 提示用完整狀態「預約時間已過・已到場」（L16）；操作紀錄搜尋補齊細節欄用到的標籤表（L19）；隱私權政策初稿的 cookie 名改成 `__Host-ivy_parent_session`（L24）；瀏覽平均不到 1 時寫「不到 1 次」（L33）；沒有「實際預約」欄的人不顯示那段說明（L34）；保存政策頁句中連結加底線（L35）。

**沒有改**

- **L7** `/visit/manage` 沒有家長 session 時 console 的 401：session 是 HttpOnly cookie，頁面要問伺服器才知道有沒有；改用瀏覽器端的記號來省掉這次請求，Safari 七天清掉 localStorage 後會把還有效的 session 誤判成過期。401 是正確的回答，畫面正常，維持原狀。
- **L32** `/about` 全人教育面板：內容本來就在 SSR 的 HTML 裡、停用 JS 也看得到，不需要處理。

**行為改變要留意**：同一支手機同一場次只能有一筆有效預約（取消後可再約）；消息封面與場景圖若舊資料存的是外部網址，之後存檔或還原會被擋（那種圖本來就是破圖）；`/about/`、`/About` 這類網址現在會 301。
## 2026-11-12 手機效能：GA4／Pixel 延後載入、特色教學首屏圖降一級（`feature/mobile-perf-20261112`）

使用者要求優化前台手機版的渲染流暢度與效能。先對正式站 7 頁做手機寬度實測（390×844、DPR3；當時本機負載 25–50，所以只採計次數與執行緒 CPU 時間 `tdur`，不採計牆鐘毫秒），再改兩件量得到效益的事。

- **GA4 與 Meta Pixel 的外部腳本延後載入**（`web/app/utils/third-party-analytics.ts`、`plugins/third-party-analytics.client.ts`）：兩家共約 360 KB，比每頁自家 JS（160–270 KB）還大，原本 hydration 完成當下就載。正式站實測：每頁載入時的腳本求值時間約九成是這兩家（桌機 CPU 合計約 190ms，落在載入後第一秒；中階手機約四倍），慢速網路（1.6 Mbps／150ms）下擋掉它們內頁 LCP 快 0.4–0.6 秒。現在 queue stub 照舊先建、事件先排，外部腳本等整頁 `load` 之後主執行緒有空才加進文件（`whenPageSettled`：`requestIdleCallback` 上限 2 秒，Safari 等 1 秒，另有 8 秒保底）。
  - GA 的 page_view 自帶網址，載入前換過頁也各送各的；Pixel 的 PageView 取送出當下的網址，載入前只記一次、載入時補送。
  - 輪到載入時人在預約修改頁就不載，離開再載；這段期間不把 `consent revoke／grant` 排進 Pixel 的 queue（實測 fbevents.js 清 queue 遇到 revoke 就停，後面的指令會卡住）。
  - 代價：進站後 2–3 秒內就離開的訪客，GA／Pixel 不會記到（第一方統計 `/api/telemetry` 不受影響）。
- **特色教學首屏圖**（`CURRICULUM_HERO_SIZES`）：DPR 2.5 以上的手機把寬度估成七成（做法同預約頁校區卡），390 寬 DPR3 從 1600w（181 KB）改挑 1200w（122 KB），框裡仍有約 2.5 倍密度。這張原本是六頁手機 LCP 圖裡最大的。
- **本機並排**（同一 commit 的 production build、fixture、1.6 Mbps／150ms、交錯各 3 次，中位數）：`load` 六頁都提早約 1.9–2.4 秒（例：首頁 5.60→3.70、預約 5.54→3.22）；LCP 特色教學 4.47→2.70 秒、預約 3.62→3.21 秒，其餘四頁不變（本機伺服器快，LCP 本來就早於第三方腳本）；/about 最後一片字型 5.59→4.39 秒。
- **量過、沒改**：捲動時的同步樣式重算——把孩子的一天 scroll 事件裡的 `window.scrollY` 併進共用捲動幀，重算次數少兩成但 CPU 時間不變（工作只是從事件移到 rAF），已還原。環境頁圓點（SVG 轉場每幀要排版）、特色教學水彩單塊 11–20ms、GA 自己的捲動監聽（單次最長 11–14ms，是 GA 後台「加強型評估」的設定）都在可接受範圍，未動。
- **未驗證**：headless Chrome 裡 Pixel 不發 `facebook.com/tr` 請求（正式站也一樣），Pixel 只驗到 queue 內容與腳本載入時機；部署後要用真瀏覽器在事件管理工具確認 PageView 與 Lead。真機（iOS Safari）未驗。
- 驗證：`npm --prefix web run typecheck`、`npm run test:website`；延後載入四個情境以 Playwright 在 production build 上跑過（beacon 全部攔下不外送）。

## 2026-11-12 訪客 IP 改採信 X-Real-IP（`fix/client-ip-real-ip-20261112`）

- 操作紀錄與限流的訪客 IP 一直記成 Railway edge 前面那層 CDN77 的節點。實測 Railway 會覆寫 `X-Real-IP` 為真正的連線來源（訪客自帶的蓋掉），`web/server/utils/client-ip.ts` 改成先看 `NUXT_CLIENT_IP_HEADER`（正式站 `x-real-ip`），沒設才照舊從 `X-Forwarded-For` 取。暫時的診斷端點移除。細節見 `deploy/README.md` 同日段落。

## 2026-11-12 環境頁「五所校園」崇德與國際第一張換成校園實景（`feature/env-tour-photos-20261112`）

使用者看線上後要求：國際校美語商店街不要用這個主題、換成真實的操場外觀，騎士堡照片不換；崇德溜滑梯整個換主題、不要溜滑梯，改用學校的廣場。照片都取自各校 FB 粉專（對照頁 `design/env-tour-photos-20261112/`）。

- **崇德**：戶外廣場（新，`tour-chongde-plaza`，2026-02-06，三層紅磚校舍圍著綠色廣場、全校坐在廣場上，1477×923）→ 寬敞明亮閱讀室 → PU 大操場；`tour-chongde-playground` 不再使用（圖檔留著沒刪）。
- **國際**：中庭操場（新，`tour-international-court`，二樓俯拍中庭操場與紅磚拱廊、孩子玩彩虹傘，1477×923）→ 木工創作教室 → 騎士堡（照片不變、移到第三張）；美語商店街拿掉（`tour-international-street` 圖檔留著）。
- 照片裡有少數大人戴口罩、遠處路邊車牌，未修圖。正式站這兩校沒有後台發布的校園探索，部署後直接用內建資料。

## 2026-11-12 預約表單「預計入學時間」選項改成學年＋上下學期（`feature/expected-start-term-20261112`）

官網預約表單與家長管理頁的選項由開學月份（「2027 年 2 月」）改成「115 學年下學期」，盡快／還不確定不變；存的值（`115-2`）、後台顯示（「2027 年 2 月（115 學年下學期）」）、API 範圍都不動。改 `web/app/utils/visit-form.ts`、`backend/app/booking/expected_start.py` 的 `public_choices`、共用案例 `contracts/expected-start-cases.json`。

## 2026-11-12 環境頁「五所校園」每校三個角落：校園環境 → 教室 → 特色，新照片取自各校 FB 粉專（`feature/campus-tour-fb-20261112`）

使用者要每校剛好三張、順序一致：第一張（拱形大圖）是有操場的校園環境，第二張是教室，第三張是各校特色。新照片從各校 FB 粉專挑（五校約 12,000 張相片逐一看過，避開口罩、角色印花、校外活動，並和全站 121 張已用照片比對過不重疊）；使用者截圖指定的照片（明華戶外廣場、崇德 PU 大操場、國際美語商店街、仁武整校）不動；看過 mock 後使用者再要求：假山錦鯉池改名、崇德溜滑梯換照、國際第一張換騎士堡。

- **義華**：戶外廣場 → 共創教室 → **生態花園**（新，照片裡看不到錦鯉所以不叫錦鯉池、使用者也不要「假山」兩字，`tour-yihua-pond`，2024-11-28 感恩節，2048×1280）；綠色園藝拿掉（`garden` 圖仍給消息用）。
- **明華**：戶外廣場 → **學習區教室**（新，`tour-minghua-classroom`，2024-01-17 專業攝影，2048×1280）→ **紅磚迴廊中庭**（新，`tour-minghua-courtyard`，2024-02-06，裁 1600×1000 把右側戴口罩的大人裁掉）；噴水池花園拿掉。
- **崇德**：順序改成歡樂安全溜滑梯 → 寬敞明亮閱讀室 → PU 大操場（溜滑梯與操場對調）；溜滑梯換成有孩子的照片（新，`tour-chongde-playground`，2026-09-11，孩子溜紅色雙滑梯、旁邊是紅磚校舍，1477×923），舊空景 `tour-chongde-slide` 留著沒刪。
- **國際**：**騎士堡**（原「室內遊戲區」改名、移到第一張，照片沿用 `tour-international-play`；粉專的騎士堡照片都有孩子戴口罩）→ **木工創作教室**（新，`tour-international-woodwork`，2025-11-21，1171×732）→ 美語商店街；校門口拿掉（圖檔留著沒刪）。
- **仁武**：不動。
- 新場景照 fixture 慣例附熱點資料（環境頁目前不顯示熱點）。`overlay-baseline-20260925.json`、`overlay-initial-content.json`（只有義華）、環境頁渲染快照跟著更新。
- **正式站**：明華、崇德、國際、仁武沒有後台發布的校園探索，部署後直接用新內建資料；**義華在正式站後台有已發布的校園探索**（內容跟舊內建一樣），要在後台「全站與素材 → 校園探索 → 義華」改成新的三個場景才會生效。

## 2026-11-12 外部服務串接五項：GA4＋Meta Pixel、Instagram、Search Console、CrUX、存活監測（`feature/integrations-20261112`）

使用者問「還可以接什麼外部網站或 API」，從建議表挑五項。規格 `docs/specs/2026-11-12-external-integrations-design.md`。**全部預設關**：沒設環境變數就和現在完全一樣（不載外部腳本、CSP 一字不變、不打外部 API），帳號與金鑰由使用者開，步驟在 `deploy/README.md`。

- **GA4＋Meta Pixel**（web）：`NUXT_PUBLIC_GA_MEASUREMENT_ID`、`NUXT_PUBLIC_META_PIXEL_ID`，執行期變數。不用 GTM、不用 inline script；DNT／GPC 不載；`/visit/manage`、`/admin`、`/preview` 完全不送事件（第一頁就是這些頁時連腳本都不載）；GA 的 `page_location` 自組（不帶 hash、query 只留 utm_*／gclid／fbclid；2026-11-13 起多留 gbraid／wbraid）；Pixel 關 `autoConfig` 與 pushState 自動 PageView；預約成立（confirmed）才送 `generate_lead`／`Lead`，參數只有校區與入口代碼。CSP 只在對應 ID 有設時放行那一家。隱私權政策初稿第 4、5 段同步改寫。**先發布隱私權政策再開。**
- **Instagram 貼文 → 粉專收件匣**（api＋後台）：`WEBSITE_INSTAGRAM_ENABLED`，共用 FB 的 Page token，從粉專找連結的 IG 專業帳號；`facebook_page_posts.source`、`facebook_page_sync.ig_*`（migration `f3b8d2a6c19e`，只加欄位）。後台收件匣標來源、可篩選、IG 同步狀態獨立；IG 失敗不影響 FB。先做義華。
- **Google Search Console**（api＋後台成效統計「怎麼來、怎麼逛」）：服務帳戶 JWT（joserfc，不加依賴），總計／前 25 字詞／前 25 頁／裝置別，記憶體快取 6 小時、不存資料庫。
- **CrUX 真實使用者速度**（api＋後台「瀏覽與速度」）：History API，手機／電腦 p75 與好壞比例、近 25 週；金鑰走 `X-Goog-Api-Key` 標頭不進網址；快取 12 小時。
- **外部存活監測**：不寫程式，`deploy/README.md` 新增 UptimeRobot 三個監測（和既有 GitHub Actions `uptime.yml` 並存）。

## 2026-11-12 選單參觀專線五校並列＋孩子的一天午休／戶外回答改寫（`fix/day-answers-menu-phone-20261112`）

使用者看過 Gemini 的檢視意見後選了兩項（其他幾項核對後不成立或已否決：alt 沒有截斷、拍立得背面已 `inert`、標題不加「高雄」）：

- **選單參觀專線**（`SiteHeader.vue`、`studio.css`）：底部原本只顯示一校（預設義華）的「義華校參觀專線」，其他四校的家長會以為只有一支電話。改成「參觀專線」標題，底下五校的電話並列（兩欄，每格「校名＋號碼」都是 `tel:` 連結，aria-label 寫「撥打Ｘ校參觀專線」）；滑過或聚焦上面五校的那一校會反白，下面的社群照舊跟著那校。矮手機（900 寬以下、高度 760 以下）排三欄兩列，390×664 打開選單五支電話都在摺線上（底 631px）。
- **孩子的一天 12:30／14:20 回答**（`public-copy.ts` 的 `DAY_ANSWERS`）：原本是「老師怎麼陪，參觀時可以先聊聊」「參觀時可詢問……」，把問題丟回給家長。改成「午休請帶自己的棉被和枕頭。孩子還不習慣午睡的話，老師會在旁邊輕聲陪著，也可以安靜看繪本，不會強迫閉眼。」與「每天都有大肌肉活動時間；遇到下雨或天氣太熱，改在室內活動。」室內空間五校不同，不寫體能教室、感覺統合；**待園方確認**。園方在後台改過的句子照園方的。

## 2026-11-12 入學頁照片：首屏改回兩個男孩，逆光女孩移到「快樂曲」（`fix/admission-photos-20261112`）

使用者要入學頁首屏照片換回上一版，並把早上換上的逆光女孩改放到「新生準備」02 快樂曲的縮圖：

- 首屏 `ADMISSION_HERO_IMAGE` 由 `admission-hero` 改回 `day-hello`（借孩子的一天「早安」），alt 與圖說改回「早上到校，牽起好朋友的手。」（`9323f075` 以前的寫法）。
- `AdmissionContent.vue` 的 `PHASE_PHOTOS` 第二張由 `day-home`（爸爸抱女兒）換成 `admission-hero`（逆光女孩），既有響應式檔直接沿用、沒有重產圖檔。

## 2026-11-12 /about 首屏照片：老師的美甲改自然指甲、頭髮調黑（`fix/about-hero-teacher-20261112`）

使用者要把首屏照片右邊老師的美甲 P 掉、頭髮黑一點。母檔沿用 11-10 修過小孩的無損版（`design/about-hero-retouch-20261110/about-hero-retouched.png`，與正式站同一張）：

- **指甲**：右手五片、左手兩片，只動橢圓範圍內低彩度（指甲油）的像素。顏色取旁邊手指的皮膚往白拉、降彩度，保留一半原本的明暗；左手在陰影裡的兩片提亮得少，免得像白色指甲油。
- **頭髮**：頭頂多邊形範圍內暗、低彩度、不是皮膚／樹葉／領子的像素，亮度曲線往下壓（亮處壓多）、彩度降到 55%，邊緣羽化。
- `scripts/optimize-site-images.py --only about-hero` 重產各尺寸，舊雜湊檔刪掉。腳本與前後對照在 `design/about-hero-teacher-retouch-20261112/`（不進版控）。

## 2026-11-12 資安強化：代理、CSP、__Host- cookie、Cloudflare／後台子網域準備、依賴自動更新（`claude/nifty-wozniak-vgwr5s`，PR #73）

使用者要「提升這個專案的資安」。先分四路唯讀稽核（後端登入／權限、後端資料處理、web 伺服器層與兩個前端、部署／CI／GitHub）：**沒有可直接利用的高風險漏洞**，剩下的風險多在正式站設定（個資清理沒開、資料庫沒有自動備份、後台沒有兩步驟驗證；公開預約的 Turnstile 已由同日另一個 session 在正式站啟用，新 CSP 照 Cloudflare 文件放行 `script-src`／`frame-src` 的 `challenges.cloudflare.com`），那些要使用者在各平台處理，清單在 `deploy/README.md`「資安強化（2026-11-12）」。使用者要求把程式能做的都做掉：

- **web 代理**（`web/server/utils/api-proxy.ts`、`stream-proxy.ts`、`routes/api/website/v1/[...].ts`）：
  - 不再用 h3 的 `proxyRequest`（它會把訪客的請求標頭幾乎原樣轉給 API），改成白名單：只轉後端會讀的標頭，`X-Forwarded-*`、`Forwarded`、`X-Real-IP`、`Authorization` 都不轉。
  - 回應拿掉 `server: uvicorn`。
  - 上游 120 秒沒給回應標頭就回 504（串流上傳不套用）；素材下載的客戶端 120 秒沒讀走資料就斷線並中止上游。
  - `/public/engagement` 比照 telemetry、client-errors，只給 `telemetry.post.ts` 從伺服器端轉送，瀏覽器直接打回 404。
  - `/api/site-fixture` 在正式環境被執行期變數設成 fixture 模式時回 503；`/api/public-site` 加 8 秒逾時。
- **公開頁 CSP**（`server/plugins/security-headers.ts`、`utils/security-headers.ts`）：
  - inline script 雜湊只算 head 與 bodyAppend（head 管理器與 Nuxt 自己的）。app 本體與 `<Teleport to="body">` 裡的 script 不再自動放行，伺服器端漏出的 `<script>` 會被擋。
  - 新增 `img-src 'self' data: blob: https://i.ytimg.com`、`connect-src 'self' https://challenges.cloudflare.com`、`frame-src 'self' https://www.youtube-nocookie.com https://challenges.cloudflare.com`；不收 `default-src`（字型、樣式、影片維持原樣）。
  - HSTS 加 `includeSubDomains`（整個網域要在 Cloudflare 的 apex 開，見 deploy/README）。
- **`__Host-` cookie**（`backend/app/common/host_cookies.py`）：正式環境的後台 session、家長改期 session、LINE／Google OAuth 握手 cookie 一律改成 `__Host-` 寫法（Secure、Path=/、沒有 Domain），由最外層 middleware 統一改名，路由程式不用動。沒有前綴的同名 cookie 不採信並清掉，子網域塞 cookie（cookie tossing）造成的 login CSRF 因此擋住。**上線後所有人要重新登入一次。**
- **Cloudflare 代理準備**（`NUXT_CLOUDFLARE_CLIENT_IP`，預設關）：www 改橘雲後，上一跳確實是 Cloudflare 節點（IP 段寫在 `web/server/utils/cloudflare-ip.ts`）才採信 `CF-Connecting-IP`，繞過 Cloudflare 直接打 Railway 的人偽造不了 IP。
- **後台獨立子網域準備**（`NUXT_ADMIN_HOST`、`WEBSITE_PUBLIC_ORIGIN`，預設關）：
  - web 依 Host 分流（`web/server/utils/admin-host.ts`，排在靜態檔之前）：官網主機的 `/admin`、`/preview` 轉到後台主機，後台與登入 API 在官網主機一律 404；後台主機上的公開頁 301 回官網。
  - api 的家長改期與重新預約連結改用 `WEBSITE_PUBLIC_ORIGIN`。
  - 啟用步驟（DNS、Railway 網域、Google／LINE 回呼網址）在 deploy/README。
- **帳號**（`backend/app/auth/routes.py`）：總管理者直接設定新密碼時，也解除對方的 Google／LINE 綁定。原本只有寄重設連結會解除，帳號被盜時直接重設，攻擊者綁上的 LINE 還能登回來。後台「使用者」頁的說明與成功訊息跟著改（有綁定才提）。
- **定期工作的清理**（`workers/maintenance.py`、`operations/audit_service.py`、`auth/service.py`、`auth/password_reset.py`、`booking/access_service.py`）：
  - 操作紀錄的來源 IP 與 User-Agent 超過 `WEBSITE_AUDIT_CLIENT_INFO_RETENTION_DAYS`（預設 365，下限 30）天就清成 NULL，紀錄照留；
  - 失效超過 30 天的後台 session、重設連結、家長 session 刪除。家長修改連結本身（`parent_access_tokens`）刻意不刪：送單重播要靠「這個案件發過幾條連結」判斷能不能拿回連結（2026-10-06 稽核）。
  - 分批、一批一個交易，每輪最多 2 萬筆；系統狀態頁多兩個步驟名稱。沒有 migration；查過 PostgreSQL 的外鍵，沒有表參照這幾張。
- **區域分析資料同步**（`admissions/geo/sync.py`）：原本只檢查 https，現在只能連 `SOURCE_HOSTS`（由各資料的固定來源網址推出，加上 `WEBSITE_GEO_*_URL` 設定的主機），轉址到其他主機會在送出前被擋。
- **依賴**：
  - 新增 `.github/dependabot.yml`：每週一檢查 `deploy/*.Dockerfile` 同 tag 的新 digest，以及 workflow 的 action SHA；忽略 Python／Node 大小版本。
  - base image 換成 2026-11-12 的 digest（`python:3.12-slim`、`node:22-alpine`）。
  - npm audit 放行清單原本 11-30 到期，重新評估時兩則公告已由 web 的 overrides 修掉，清單清空。現在只剩 low 等級的 deepmerge（建置鏈），閘門不擋。
- **驗證**（本機，Node 22.23、PostgreSQL 16）：
  - `npm --prefix web run typecheck` 過；web 全套 143 檔 1965 項全過。新測試：`api-proxy`（標頭白名單、engagement、504、閒置斷線）、`script-csp`（本體與 Teleport 的 script 不算雜湊）、`security-headers`、`admin-host`、`cloudflare-client-ip`、`site-fixture-route`。
  - `npm --prefix admin run typecheck` 過；`usersUx`、`auditUx` 30 項過。`npm run contract:check` 一致。
  - `python3 -m unittest discover -s deploy/tests` 48 項過。
  - 後端（獨立測試庫）：
    - `test_host_cookies`、`test_public_origin`、`test_parent_access`、`test_config_isolation` 49 項過。
    - 帳號與重設密碼相關 5 檔 70 項過，含新的「直接設密碼與同時綁定」競態測試。
    - `-k geo` 1343 項過，含轉址到內網、冒充主機被擋，以及整輪同步 8 台來源都連得到。
    - `test_maintenance_housekeeping`＋`test_maintenance` 25 項過。
    - 全套跑了一次，5111 過、1 失敗：`test_audit_coverage`，那時另一邊正在改後端；在最終程式上單獨重跑通過。全套以 CI 為準。
  - `npm run e2e:build` 後跑 stack 的 `public-csp`（11 頁沒有違規，注入的腳本、外站圖片、fetch、iframe 都被擋）、`editor-live-preview`、`booking-flow`、`media`、`password-reset`、`audit-client-info`：38 項全過。
  - PR #73 第一批提交（web、`__Host-`、依賴）的 CI 全綠。
- **沒驗**：Docker 映像本機建置（這台機器沒有 Docker daemon，新 digest 要等 Railway 建置）；正式站的 `__Host-` cookie 實際登入（測試環境不開，只用包 middleware 的測試驗）；`NUXT_ADMIN_HOST`、`NUXT_CLOUDFLARE_CLIENT_IP` 在真網域上的行為（要先做 deploy/README 的平台設定）；iOS／Android 實機。

## 2026-11-12 入學頁：各校不同的規定與流程改成五校共通說法（`fix/admission-campus-20261112`）

使用者要檢視 /admission 的文字，「有些分校的規定跟流程有所不同，有爭議的地方幫我改寫」。正式站入學頁讀內建 fixture，所以改 fixture（＋兩份 overlay 基準、後端驗證測試），原本對應的五條白話對照拿掉。

- **入學流程**：第 4 步「開學前約一個月」→「開學前」，內文改成校區會通知報到時間、說明註冊費代辦費怎麼繳與要領的用品；第 5 步「開學前約一週」→「報到之後」；第 6 步「前三天以半天為主」→依寶貝狀況慢慢拉長在校時間、各校怎麼安排報到時說明。
- **新生準備**：二部曲標題「適應期（上學前三天）」→「適應期（一開學）」、「註冊了（快樂來上學）」→「適應之後（快樂來上學）」（原本「先適應、再註冊」跟第 4 步「開學前就報到繳費」順序相反）；首部曲叮嚀加第 1 條「必備品各校略有不同，報到時會提供完整清單，請依清單為寶貝準備」；快樂曲第 1 條改成書包餐袋在報到或開學時發（原本和首部曲的名牌、第 4 步的代辦品互相矛盾）。
- **每天穿什麼**星期表拿掉，改成註冊須知第 1 點；**收費袋「次月 5 日前」**改成繳費方式與期限由校區通知（保留請家長親自繳費、不要讓寶貝帶錢）；**收退費公告**從「每學期結束前一個月」（查無法源）改照高雄市收退費辦法第 14 條「每學期開始一個月前公布」。
- 問答「剛上學一直哭」、首頁孩子的一天背面、特色教學「老師好愛我」裡的前三天半天、開學前約一週同步改（特色教學那句壓在 50 字內）。
- 標題新字都在入學頁 LINE Seed 分片裡，不用重切字型。
- 驗證：web `typecheck` 過；`npm run test:website` 140 檔 1888 項過（系統負載 40–70，預設 5 秒逾時有 2 項逾時紅，`--testTimeout=60000` 全過）；admin 相關 3 檔 54 項過；後端 `test_admission_content`／`test_curriculum_page_content`／`test_media_slots`／讀 fixture 的測試 273 項過（獨立測試庫）；Playwright 1440×900、390×844 看流程與新生準備兩章，無水平溢出。**沒跑**：stack e2e、後台全套、實機。
- 待確認五校是否一致（沒改）：套房式衛廁、廚房現煮早餐＋每天兩份蔬果、導師開學前打電話、名牌、必備品清單、入園時家長先陪一下。

## 2026-11-12 正式站啟用 Turnstile，隱私權政策初稿加回說明（`fix/privacy-turnstile-20261112`）

使用者說「Turnstile 幫我直接操作 chrome 完成」，之後同意把政策初稿的 Turnstile 說明加回。

- **設定（不是程式）**：Cloudflare 建 widget、Railway api 設兩個 key 並重新部署，細節與驗證在 `deploy/README.md` 同日段落。五校目前都沒有線上表單，畫面上暫時看不到 widget。
- **程式**：後台隱私權政策初稿第 4 段加回 Turnstile 說明、第 6 段委外清單加 Cloudflare（`admin/src/composables/privacyPolicyDraft.ts`）；第 4 段照前端實際行為寫「表單出現時」連到 Cloudflare，不是規格原本的「送出預約時」。`privacyPolicy.test.ts` 加一條斷言；規格附錄 A、第 8 節、deploy/README 環境變數表同步。

## 2026-11-12 分校資訊四校補 LINE／IG，「LINE 好友」改叫「Line」（`fix/campus-line-label-20261112`）

使用者說首頁「分校資訊」除了義華只有 FB，要從各校粉專找 LINE@ 和 IG。

- **後台資料（不是程式）**：從各校 FB 粉專「關於」、站內搜尋貼文與 IG 自介查到明華 `@541hvofc`／`ivyschool_mh`、崇德 `@313cwble`／`ivyschool_chongde`、國際 `@786vupcx`／`ivyinternationalkindergarten`、仁武 `@392jltmc`／`ivyschool_2021`。經使用者同意，在正式站後台「五校介紹」四校的 LINE（`https://line.me/R/ti/p/@ID`）與 Instagram 欄填入並發布（12:42–12:44），發布前四校都沒有未發布草稿、確認框只更新這兩欄。明華、仁武各有一個較舊的帳號（`@316crhph`、`@474kdbpd`），取最近貼文用的那個；明華 YouTube `@ivy_minghua` 沒填。`site-fixture.json` 沒改（正式站讀後台）。
- **程式**：`CampusBoard.vue` 社群列的「LINE 好友」改成「Line」（aria-label 同步），和旁邊的 Facebook、Instagram 一樣只寫平台名。頁首選單「義華校 LINE」等其他地方沒動。
- 驗證：web `typecheck` 過、`npm run test:website` 140 檔 1888 項過；dev server（fixture 模式）Playwright 看 1440×900 與 390×844 義華卡片顯示「Line | Facebook | Instagram | YouTube」；正式站 HTML 不輸出模板註解。**沒跑**：後端測試（沒動 fixture）、`tests/stack`、實機。

## 2026-11-12 環境頁「定時消毒」換照片（`feature/env-care-clean-20261112`）

使用者截了環境頁「五件照顧的小事」第五格說「這張照片幫我換掉」，來源不限義華 NAS，粉專、園方雲端都可以。11-10 換上的那張是女孩背對鏡頭洗手，放進半圓以後頭被圓弧切掉，只剩身體和手。

- **換成** `env-care-clean` ← 崇德校粉專 2025-05-09 的洗手照（`facebook.com/photo/?fbid=122188786028272677`，原圖 1477×1108）：男孩在一整排水龍頭前搓肥皂，臉和手都看得到。母檔裁 y70–808 → 1477×738（2:1，和半圓同比例），焦點改 `50% 50%`。上緣裁在 y70 是為了避開後面戴口罩的孩子；男孩頭頂離圓弧只剩 3% 左右，之後重裁別再往上收。
- 文案「每日定時教室消毒」沒改，照片仍然是洗手、不是消毒（和 11-10 一樣）。真的在消毒教室的照片只有義華粉專 2019、2022 年的手機照（背噴霧器、戴口罩），2022 那張人在畫面最左邊，放進半圓頭會被切掉；2019 那張放得進去但人很小、畫質舊。
- 其他看過沒用的：義華 NAS 同一場「開學第二天」的 5D4A0321（男孩在水龍頭下洗抹布，專業相機，只拍到後腦勺）、5D4A0227（洗手台前一群孩子，雜）、5D4A0222（兩個女孩洗手，2:1 放不下頭和手）。五校粉專搜「消毒」只有義華那個粉專有結果，「大掃除」沒有可用的。
- `optimize-site-images.py --only env-care-clean` 重產 WebP／AVIF（480／800／1200／1477），舊雜湊 10 個 `git rm`；`environment-render.spec.ts` 兩份渲染快照 `-u` 更新，差異只有這一格的 `<img>`（尺寸、雜湊、焦點、替代文字）。
- 驗證：web `typecheck` 過、`npm run test:website` 140 檔 1886 項過；Playwright 在 dev server（fixture 模式）看 1440×900 與 390×844，第五格載到新檔、頭完整、沒有 console 錯誤；推 main 前本機 `tests/stack` 172 項過、30 項略過。**沒跑**：後端測試（沒動 fixture）、實機。
- 待園方確認：照片來自崇德校公開粉專，放上官網要不要另外知會崇德校與照片裡孩子的家長；手機照 1477px，這一格最寬只顯示 265px（DPR3 約 800px），夠用。

## 2026-11-12 入學頁：拿掉接送證、「有美語課嗎？」整題拿掉（`fix/admission-copy-20261112`）

使用者說學校**沒有接送證**，代接一律打電話；「麻煩」改「請」。另外「有美語課嗎？」要委婉一點：幼兒園不能分科教美語、只能融入式，但仍要講出美語特色，也不要強調國際校。

- **接送證四處都拿掉**：入學頁新生準備（第一天發的東西不再列 2 張接送證）、接送安全（「請出示接送證（使用一個月）」整句刪）、常見問題「阿公阿嬤或保母可以來接嗎？」、首頁孩子的一天背面接送那張。內建原文（`web/server/data/site-fixture.json`）與兩份 overlay 測試基準同步改；`public-copy.ts` 的白話對照表跟著換。
- **接送寫法**：問答「可以。阿公阿嬤、保母或其他人來接寶貝時，請在對方到校前 30 分鐘打電話告訴老師；老師確認身分、登記之後，才會把寶貝交給對方。」接送安全同一句（多一個「先」）；孩子的一天背面「換別人來接時，請在對方到校前 30 分鐘打電話告訴老師。」
- **美語那題**：先改寫成融入式（`0a584b93`，美語融入一整天、不另外排成一堂課、拿掉國際校美語商店街），使用者看了說「先整段拿掉」，整題刪除（常見問題少一題，目錄題數自動跟著變）。後台成效統計 `faq_english` 的名稱對照留給舊紀錄。
- 測試：`admission-faq.spec.ts`、`admission-ta-copy.spec.ts` 擋接送證、「麻煩在」、`faq-english`、「美語課／沉浸式／全美語／商店街」。
- 正式站入學資訊頁目前是關的（後台開關），上線後要打開才看得到；首頁孩子的一天那張部署後就換。

## 2026-11-12 隱私權政策初稿補三項（`fix/privacy-draft-20261112`）

使用者要先看隱私頁的內容。正式站 `/privacy` 是 404（政策從沒發布），預約文案的個資使用說明也是空的，所以官網目前沒有任何個資告知。拿後台初稿逐條對了程式之後，使用者要先處理其中三項；其餘不符的地方（分頁暫存項目數與預約表單草稿、LINE 群組推播帶家長稱呼、得知管道六個選項、總管理者看得到全部校區、保存期限的實際條件等）還沒改。

- **Turnstile**：正式站沒啟用，初稿第 4 段與第 6 段的兩處說明拿掉。日後啟用前要先加回並重新發布，文字留在隱私頁規格第 8 節末，`deploy/README.md` 的環境變數表也加了提醒。
- **寄信服務商**：填 Resend（11-12 正式站已開始寄信）。`deploy/README.md`「寄信：Resend」開頭那句「目前沒有任何寄信設定」已過時，改成現況。
- **招生紀錄**：正式站招生功能是開的，所以第 3、7、10 段直接寫明參觀後的招生聯繫與紀錄，文字取自招生追蹤規格附錄 A.2，並照現在的欄位補上住址、英文名、父母職業，拿掉「只有參觀校區的人員看得到」。
- 初稿從 9 處【待確認】剩 3 處：蒐集者登記名稱、主機與資料庫所在地區、聯絡 Email。
- 動到的檔案：`admin/src/composables/privacyPolicyDraft.ts`、`admin/src/__tests__/privacyPolicy.test.ts`、隱私頁規格（第 8 節與附錄 A）、`docs/website-admin/acceptance.md`、`deploy/README.md`。
- **要注意**：初稿只在後台從沒存過這份內容時才載入；正式站後台如果已經存過草稿，要把這三處手動貼進去。沒有查正式站資料庫，以上正式站狀態都來自未登入的公開請求。
- **正式站沒有開個資清理**：使用者同日用 `railway variables` 查 api 服務，沒有 `WEBSITE_RETENTION_ALLOW_REAL_RUN`（預設 false），所以自動與手動清理都只能試算，預約資料與招生紀錄目前不會到期刪除。使用者決定政策先不寫保存天數：第 7 段前兩行（預約資料 N 天、招生紀錄 730 天到期刪除）合成一句「目前沒有設定固定的保存期限，可依第 9 段請求刪除，日後訂出期限會更新」。開清理時要換回的兩行留在隱私頁規格第 8 節末。後台沒有單筆刪除的按鈕，家長請求刪除時要由工程端處理。
## 2026-11-12 成效統計 UI/UX：18 張表分成四類、整頁共用一組期間（`feature/analytics-ux-20261112`）

使用者要優化正式站 `/admin/analytics`。11-11 加了內容興趣後，這一頁是 18 張表排成一長條（正式站 1470 寬約 7,542px），「官網瀏覽與速度」「內容興趣」各有一個期間選單（第二個在 1,400px 以下），「各區塊有多少人看到」旁邊空了約 1,300px，剛上線樣本少時整排都是「上一期沒有」「樣本太少」「0%，比上一步少 0 次」。規則寫在 DESIGN.md 最上方「成效統計：四類、整頁一組期間」。**只動 admin 與 stack 測試清單，後端、契約、資料都沒改；尚未 commit、尚未部署。**

- **四類**：瀏覽與速度／看了什麼／怎麼來、怎麼逛／走到預約，寫在網址 `?tab=`；每一類 1,100～2,900px（原本一頁 7,542px）。舊連結 `?tab=booking` 回到第一類。
- **期間整頁一組**（近 7／28／90 天），裝置只在後三類出現；兩者也寫在網址（`?days=`、`?device=`）。換分類不重讀資料。
- **兩欄各自往下疊**，長表旁邊不再空一大塊；「各區塊有多少人看到」「點開了什麼」等清單一列一行（原本兩行），長度少一半。
- **少一點沒有資訊的字**：上一期沒有紀錄時不放「和上一期比」；預約表單沒人走到的步驟只留 0，流失最多的一步改成名稱旁的小標籤；時段表的 0 淡一點；內容與預約樣本不到 20 次的項目收在表格下面。
- **順手修掉**：手機上各頁停留、時段、各校三張表可左右捲但鍵盤到不了（axe `scrollable-region-focusable`，11-11 起就有；stack 的 axe 只跑桌機所以沒抓到）。側欄搜尋多認「速度、停留、來源、興趣」。
- 檔案：`admin/src/views/AnalyticsView.vue`、`components/SiteTrafficPanel.vue`、`components/ContentInterestPanel.vue`、新 `components/analytics/filters.ts`、新 `__tests__/analyticsView.test.ts`；`tests/stack` 的 axe 與溢出清單加三個分類的網址。
- 驗證：`npm --prefix admin run typecheck` 過、`npm --prefix admin run build` 過；admin 全套 `vitest run --maxWorkers=2 --testTimeout=30000` 175 檔 3385 過、1 紅（`analyticsFunnel.test.ts` 還在比對舊的頁首說明文字，改斷言後和成效統計相關 5 檔 55 項重跑全過；全套沒有再整輪重跑）。畫面用 admin `vite --port 5199`＋Playwright 攔截 API 的假資料（資料多／正式站現況兩組 × 1470／1280／390 × 四類）：水平溢出 0、axe serious／critical 0、無 console 錯誤；截圖與腳本在 Desktop repo `output/analytics-ux-20261112/`。**沒跑** `tests/stack`（本機負載太高），也還沒在正式站看過。

## 2026-11-12 孩子的一天背景影片換成明華校幼幼班六鏡（`feature/day-film-kathy-20261112`）

使用者看過 `design/day-film-kathy-20261111/` 的比稿後說「先做明華幼幼・六鏡（紗不加重）」。首頁「孩子的一天」的背景影片從義華遊藝表演（25 秒 4 鏡的舞台片，一直是暫用的）換成明華校幼幼班的日常：校門口老師抱住孩子 → 小手把形狀放進套盒 → 孩子背著手排隊 → 沒有人的遊戲場與薰衣草 → 紅磚牆前溜下滑梯 → 坐在鞋櫃前自己穿鞋，溶回早上。20.6 秒循環、全部慢動作、每次換鏡都是 1 秒溶接，沒有硬切。深綠紗照舊，沒有加重。

- **影片**：桌機 1440×810（7.36 MB，舊 9.64 MB）；手機改成另剪的直式 720×1280（3.96 MB，舊 7.30 MB 是桌機那支換編碼）。兩支都在 `design/day-film-kathy-20261111/`（`build.py` 剪接表、`manifest.json` 雜湊），複製到 `web/media-src/day-film.mp4`、`day-film-mobile.mp4` 當母帶；`scripts/optimize-site-videos.py` 原樣交付、雜湊對不上就停。片源是明華校粉專〈幼幼寶貝的快樂生活〉（同園方雲端〈2024幼幼班介紹Kathy.mp4〉），校徽與字幕是燒在片裡的，裁切時躲開。
- **橫拿手機拿桌機那支**：原本橫拿手機（寬度過 760、高度 500 以下）拿「手機編碼」，現在手機檔是直式，放進橫的視窗會被裁掉七成，`backgroundVideoSrc('assets/day-film.mp4', …)` 改成一律給桌機檔（`web/app/utils/media-policy.ts`）。
- **封面兩張**：桌機 `day-poster.webp`（影片第 0 格），手機另一張直式 `day-poster-mobile.webp`（fixture 新欄位 `filmPosterMobile`）。共用一張的話，手機上封面和直式影片的構圖差兩成，影片淡入時會跳一下。`DayExperience.vue` 在要給封面 `src` 的那一刻依寬度決定用哪張；後台換過封面時照舊桌機手機共用那一張。
- **圖說**：左下角「義華校 · 遊藝表演」→「明華校 · 幼幼班的一天」（`site-fixture.json`、後台 `DayExperienceView.vue` 的內建說明與提示字）。正式站後台沒有自訂過影片、封面、圖說，用的都是內建，上線後就會換。
- **沒改的**：`.day-film-shade`（紗）、`object-position`、六張拍立得、暫停鍵、減少動態／省流量／慢速連線時只顯示封面。fixture 的 `note` 還寫著「背景取自義華遊藝表演紀錄」，那一行前台本來就不顯示（`public-copy.ts` 換成空字串），正式站資料庫裡存的也是同一句，這次沒動。
- **片裡沒有的畫面**：用餐、午休、放學。這支片的用餐鏡頭都拍正臉，所以「一起用餐」那個時段放的是排隊的背影；午休用空景、放學用穿鞋代替。背景影片自己循環，本來就沒有跟拍立得的時段同步。
- **白字對比**（照 10-20 的方法：抽 24 幀換掉影片、字設透明、取每行字範圍內最亮的背景像素；新片對舊片，1440／1280／1024／390 四個寬度）：圖說 4.99–5.24 → 5.53–6.68、眉標 4.11–4.88 → 4.71–5.27（手機金色眉標 4.11 → 4.71，過了 4.5）；開場大標 2.50–2.58 → 2.44–2.58，仍低於 3.5——這是 10-20 就記下的已知問題（最亮像素、不計文字陰影），新片最差在溜滑梯那鏡孩子的白衣領。
- 驗證：web `typecheck` 過、`npm run test:website` 140 檔 1886 項過；後端 `tests/test_media_slots.py` 21 項過（自建測試庫）；後台 `vue-tsc` 過。Playwright 在 dev server（fixture 模式）看 1440×900、390×844、844×390（橫拿手機）、820×1180（平板直放）：影片與封面各拿到該拿的檔、圖說已換、沒有 console 錯誤；封面與影片第 0 格的整頁差 0.92–1.19／255。**沒跑**：`tests/stack`、`npm run test:e2e`、實機（iOS／Android）、Firefox、Windows。
- 待園方確認：這支片是明華校對外公開的粉專影片，放上官網首頁要不要另外知會明華校與片中家長。之後拿得到沒有字幕與校徽的拍攝原檔，畫面可以不用裁、再寬一點。
## 2026-11-12 後台 QA 第三輪（`fix/admin-qa-20261112`）

正式站唯讀巡檢（總管理者）：側欄 34 頁 SPA 換頁無 JS 錯誤、無 4xx/5xx；390px 寬 34 頁沒有超出畫面；網站標題頁的三個開關（30 週年、最新消息、入學資訊都關）和正式站一致（`/admission`、`/anniversary` 404、`/news` 轉址）。

- **成效統計「點開了什麼」露出拍立得代號**：後台新增的「孩子的一天」卡片代號是 `moment-<時間戳>`，後台名稱對照只認得內建六張，正式站顯示「翻開「moment-1793877225050」」。改成後端從發布中的 `day_experience` 帶出卡片名稱（`EngagementActionOut.label`，其他互動為 null），後台優先用它；卡片已移除時顯示「已移除的卡」，不露代號。契約已重產。
- 沒修、待決定：系統狀態仍是門牌超過 35 天沒換版、評鑑同步 ConnectTimeout（同 11-06／11-11）；預約表單沒有機器人驗證（Turnstile 未設）。

## 2026-11-12 關於頁：使用者看過後的修改（`feature/about-new-20261111`）

使用者看了下面那一版（11-11「紅磚上的常春藤」）後截圖提了六點，這一段是照著改的結果；和下面那段不一樣的地方以這段為準。

- **一路走來每一站不放校園場景照**（「只要學校就好 不用校園特色」）：各校校園探索的場景實拍整組拿掉，每一站只剩手繪線稿、年份校名、沿革、地址電話。
- **左邊不再空**：原本整個章頭（標題＋介紹＋年份）一起釘住，視窗矮的時候（使用者的視窗約 1288×558）釘不住、左邊整片空白，還會跑出手機用的年份條。改成章頭照常捲走，只有特大年份停在視窗中間一路跟著；年份條只在 1000px 寬以下出現。
- **結尾兩個連結先拿掉**：「看五校的校園環境」「看常春藤 30 週年」。`anniversary` 這個 prop 留著（兩個頁面照舊傳），連結加回來時直接用；`tests/stack/anniversary-toggle.spec.ts` 改成檢查關於頁內文沒有 30 週年連結。
- **六大領域的六張照片換掉**（「跟其他分頁重複了」）：原本借特色教學、環境頁的照片，換成這頁專用的六張 `about-whole-*`，取自園方雲端「未分類素材區／照片」——足球賽（`足球聯賽_ (46).jpg`）、中都濕地校外教學聞葉子（`IMG_7839.jpg`）、故事車聽故事（`P1133709.JPG`）、中秋節兩個女孩一起跑（`Moon Festival (42).jpg`）、感恩節比愛心（`2024感恩節大餐_IMG_8207.jpg`）、聖誕迷宮彩繪畫紙箱（`IMG_9714.jpg`）。都裁成 4:3、1800×1350、去掉 EXIF；替代文字與窄條的對準位置（`focus`／`zoom`）跟著重寫。
- **第一位家長的話收短**（「這個聽起來在教育家長」）：內建的「老師把孩子放第一，不是把父母放第一。」改成「老師把孩子放第一。」。這句是園方 YouTube 影片標題的前半句，沒有新寫字。動到的地方：`site-fixture.json`、`overlay-baseline-20260925.json`、後台 `campusTestimonialsDraft.ts` 與編輯頁的範例字、三支測試。正式站的家長影片沒有在後台自訂過，用的是內建內容，上線後就會換。
- **首屏電腦版改成左右並排**（901px 以上）：使用者要「中間女孩置中、照片裁掉左邊」，看過正方形的裁法後說「左邊可以再多一點」。定案：左邊大標在上、介紹在下，右邊一張 6:5 的照片，只露出母檔右邊八成（左邊剛好裁到木柱為止，左邊女孩舉起來的手完整入鏡）；母檔仍是 3:2 的修圖版，用 `object-position` 裁、沒有另外出檔。照片高度不超過「視窗高 − 190px」，矮視窗也整張看得到。900px 以下不變（標題底下一張寬圖）。`ABOUT_HERO_SIZES` 改 `(max-width: 900px) calc(100vw - 40px), 880px`；後台焦點預覽改成電腦 6:5、手機 3:2。
- **結尾「還可以看看這幾頁」**：不放照片（使用者 11-12 要求，另一個 session 先拿掉的），只有頁名、一行說明與箭頭；版面從「左邊標題、右邊三大列」改成三頁排成一排、每一格上面一條線，和首屏的章節索引同一個樣子（左邊不再空一大塊，整段高度約 480px → 200px）；手機一列一頁。
- **家長章不特別寫義華校**：介紹改成「家長在學校 YouTube 頻道上的分享。」、連結「到 YouTube 看更多分享」、每一位底下只寫稱呼。之後有兩校以上放影片時才標校名（分得出是哪一校）。
- 驗證：web `typecheck` 過、`npm run test:website` 138 檔 1861 項過、`nuxt build` 過；後台 `campusTestimonials`＋`aboutPage` 測試 47 項過、`vue-tsc` 過；後端讀內建內容的 5 支測試（`test_campus_testimonials`、`test_content_initialize`、`test_about_page_content`、`test_media_slots`、`test_site_structure_content`）139 項過（自建測試庫，跑完已刪）；`output/about-new-20261111/qa.cjs` 32 項全過（axe 改成和 a11y 閘門一樣用減少動態掃整頁，另外在有動態時單掃深綠裡還沒亮的引言）。整頁高度桌機 10,380 → 8,387px、手機 9,362 → 8,170px。**沒跑**：`tests/stack`、實機、後台整套測試。
- 待園方確認：六張新照片的肖像同意（都是園方自己雲端裡的活動照）。
- **提交與上線前檢查（11-12）**：`eafd0c5d` 提交在 `feature/about-new-20261111`，再合併 `origin/main` `18855454`（README／DESIGN.md 頂部兩邊都留；`image-manifest.json` 以 main 為底重新加入這次的照片；環境頁快照重產，和 main 只差線稿候選檔）。合併後：web `typecheck` 過、`test:website` 140 檔 1885 項過；後台相關 13 支 364 項與 `vue-tsc` 過；後端讀內建內容的 6 支 159 項過；本機 stack（真後端＋正式建置）172 過、30 略過。**尚未推 `main`、尚未部署。**

## 2026-11-11 關於頁整頁重做「紅磚上的常春藤」（`feature/about-new-20261111`）

使用者對線上的 `/about`（11-10「乾淨留白」版）說「全新方向重做」，不滿意三件事：整體質感不夠專業、內容說服力不夠、動效與互動沒有記憶點。這一輪從 `origin/main` 重做整頁，沒有沿用未上線的「常春藤一年一年長」（worktree `about-pro-20261110`，仍在、未動）。只動 `web/`、`admin/` 的說明文字與測試、一支圖片腳本，沒動後端與資料（提交與上線狀態見上一段）。設計規則在 `DESIGN.md` 最上面一段。

- **方向**：配色取自五校的紅磚校舍與手繪線稿——米白紙底、常春藤深綠、磚紅（新 token `--ivy-about-brick`）、暖黃。大標用品牌字放大，照片放大，整頁只有兩種欄位切法。
- **首屏**：特大標題在上、介紹在右下，底下一張和版心同寬的寬幅照片（母檔換回 3:2 的修圖版，不裁成 4:3）；再一排章節索引。
- **一路走來**：左邊章頭跟著捲動，底下一組特大的年份像里程表一樣滾（新元件 `AboutYear.vue`，1997 → 2001 → 2005 → 2020 → 2021）；手機是貼在頁首底下的一條。右邊一校一站：手繪線稿（捲到才畫出來、上色）、年份校名、沿革、**地址電話**、**那一校的場景實拍**（各校「校園探索」的前三個場景：PU 大操場、美語商店街、生態池…，五校看得出差別）。整章收在今年：特大年份滾到今年、「第 30 年」、紀念章、五張線稿排滿一整排。
- **全人教育**：六張實拍排成一排，選到的展開、底下換那一段說明（滑鼠停留、點、鍵盤左右鍵都能換；沒有 JS 也能選）。手機是左右滑的六張卡片。六圈拿掉。
- **我們的期許**：整塊深綠，創辦人照片放大（底下寫「創辦人和常春藤的孩子」），引言隨捲動一句一句亮起來。蠟筆屋拿掉。
- **家長怎麼說**：第一位家長放大（影片在左、那句話放大在右），其餘三位排一列；各自原地播，一次只播一支。
- **結尾**：其他頁面一列一頁、配那一頁的照片。
- **過程**：做完第一版後請只看截圖的代理做了兩輪設計評析（6 分 → 7 分），採納後改了：手機年份條和內容對不上、每章同一套眉標、右欄起點不一致、六色名牌、場景照太小、家長影片錯開沒對齊、弧形分隔、進場動畫停在半透明、整章沒有收尾、斷行把詞拆開、窄條照片切到臉。
- **檔案**：
  - `web/app/components/AboutContent.vue`、`web/app/assets/css/about.css` 重寫；新增 `AboutYear.vue`；`utils/about-content.ts`（拿掉蠟筆屋座標與濾鏡，新增 `yearDigits`、`yearsRunning`、`quotePhrases`、六大領域的 `focus`／`zoom`）；`utils/responsive-image.ts` 的 `ABOUT_HERO_SIZES`；`tokens.css` 新增四個 `--ivy-about-*`。
  - 刪 `AboutCrayon.vue`、`AboutWholePerson.vue`、`generated/about-crayon.ts`、`scripts/about-crayon/`、`tests/about-crayon.spec.ts`。
  - 圖片：`about-hero` 換回 2000×1333 的修圖版並重產衍生檔；`scripts/optimize-site-images.py` 的 `INK_WIDTHS` 補 1080、1440（線稿在這頁放大到約 400px，DPR 2 要 800px 以上），五校 `-ink` 衍生檔因此換了雜湊（首頁、環境頁、預約結果用的是同一批，只多了大的候選檔；`environment-main-20261012.html` 基準檔只差這幾個候選檔）。
  - 後台：`hope_photo` 的欄位名「紙房子窗戶的照片」→「我們的期許的照片」；首屏與期許照片的說明、焦點預覽比例（首屏電腦 2:1＋手機 3:2、期許 3:2）跟著改。欄位本身沒變。
  - `scripts/page-copy-stress.cjs` 的 `/about` 選擇器跟著改。
- **新寫的字**（其餘都是後台既有內容）：第三章內建照片底下的「創辦人和常春藤的孩子」（照片裡的長輩是創辦人，使用者 10-02 確認；姓名未提供、不寫）、沿革結尾的連結「看五校的校園環境」。年份里程表的「第 N 所校園」「第 30 年」「五所校園」由資料算。
- **沒做、要園方才能補**：創辦人姓名；沿革每站那一句（現在是後台原文，如「左營區的第二所校園。」）換成更有內容的話；各校一句特色。
- **驗證**（Node 22）：`npm --prefix web run typecheck` 過；`npm run test:website` 138 檔 1856 項過（機器負載高時要加 `--testTimeout=30000`，不然有二十幾項和這頁無關的逾時）；後台和這頁有關的 13 支測試 360 項過、`vue-tsc` 過；`nuxt build` 過。fixture dev server（3190）與正式建置各跑一次 `output/about-new-20261111/qa.cjs` 30 項全過：22 個寬度（320–1920）無橫向溢出、年份里程表每一站對得上（含跳回頁頂、一次跳過整章）、手機年份條到站才換、六張照片點／鍵盤／滑鼠停留、整塊高度不跳、影片一次只播一支且是 youtube-nocookie、捲完沒有區塊還收著、沒有 JS 內容全看得到、減少動態沒有動畫、觸控目標 44px、axe WCAG A/AA 桌機與手機各章 0 項、WebKit 桌機與手機。`scripts/page-copy-stress.cjs /about` 五個寬度過；首屏照片上的一句話另外用 20 字量過缺口不超出照片。**沒跑**：`tests/stack`（真後端的 a11y、hydration、後台即時預覽）、iOS／Android 實機、後台整套測試（只跑了有關的 13 支）、後端測試（沒動後端與 fixture）。

## 2026-11-12 ivykids.tw 輪播照換上前台（`feature/slider-photos-20261112`）

使用者挑了 ivykids.tw 首頁輪播的 8 張照片，問前台哪些照片可以換。原檔用縮圖特徵比對從義華 NAS（`/IVY Photos and Videos` 14,411 張＋`/IVY Designs`）找出來。

- **換了三處**：
  - 孩子的一天「好奇探索」`day-discover`：碎石地三個男孩（NAS `2024/2024-11農友戶外教學/2024-11-05 戶外教學D2/修/5D4A1671`，6720×4480，裁 x20%–100%、y10%–100%）。取代戴口罩拿紫高麗菜的舊照。fixture 的 alt、caption 一起改。
  - 環境頁「安全歡樂遊樂區」`env-space-playground`：六個孩子坐在溜滑梯前揮手（`2024/2024-02-23 車車封面＋吃湯圓reels/IMG_5755`，3984×2656，裁 x7%–93%、y14%–100% → 1600×1067）。原本規劃放「早安」`day-hello`，但原圖是廣角，拍立得只露出正方形，六個孩子的臉都太小，所以改放這格。
  - 入學頁首屏改用自己的 `admission-hero`（不再借 `day-hello`）：逆光仰頭笑的女孩（`2026/2026-01-08 三鳳中街/選/選修/5D4A4519拷貝`，裁 x13%–64%、y22%–79%）。右後方大人戴口罩，右邊裁到女孩頭髮外緣；臉放在上半部，避開右下角「歡迎入學」印章。圖說改「早上到校，一抬頭就笑開了。」
- **沒換**：
  - 合十、趴著畫畫、笑著拉朋友：NAS 比對不到原檔，網站上的版本只有 2000×803、1440×578。合十那張背後孩子的口罩被雙手擋在中間，裁不掉。
  - 拉朋友原本規劃放的「戶外廣場」只能用明華校的照片。
  - 吉祥物（`2025/2025-04-30 草地音樂會/5D4A6890`）沒有合適的位置；4:3 試裁可以當「課程活動」的備選。
- 驗證：`npm --prefix web run typecheck` 過；`npm run test:website` 141 檔 1,874 項過（環境頁渲染快照、`overlay-baseline` 跟著新 alt 更新；`avif-picture.spec.ts` 的「部分寬度沒有 AVIF」範例改用 `day-lunch`，因為新的 `day-discover` 每個寬度都有 AVIF）。後端讀 fixture 的 6 檔 157 項過（獨立測試庫，跑完已刪）。dev server（fixture 模式）用 Playwright 截了桌機 1440 與手機 390 的三處。
- 正式站注意：孩子的一天的 alt 存在 CMS，部署後要到後台「常春藤的一天」把「好奇探索」的替代文字改掉，否則正式站還是寫紫高麗菜。

## 2026-11-12 30 週年紀念影片：五校的說明寫成一個小故事（`claude/determined-brown-8ob4jc`，同一個 PR）

使用者看了上一輪的成片：五校那五句「內容可以更多一點、更有故事性」。我去核對正式站各校的介紹想拿來用，使用者：「故事直接幫我想，不一定要照正式站內容」。所以這一輪是新寫的故事。改的還是第一、二幕（0:00–0:53）；地圖、星環、配樂、音效都沒動。細節在 `design/anniversary-film-20261110/TREATMENT.md` 最後一節。**未合併、未部署。**

- **字**：每校在接力的那一句後面多一句（義華時間最長，三行），星軌那段也多一句，六段連起來是一個小故事：
  - 義華「三民區義華路上，第一間常春藤開了門。故事，從這裡開始。」
  - 明華「四年後，走進左營，多了一群孩子喊老師早。」
  - 崇德「再四年，左營的第二所，更多孩子在家附近上學。」
  - 2006–2019「一年，又一年。孩子換了一屆又一屆。」
  - 國際「十五年後，到了鳥松，當年的孩子，都長大了。」
  - 仁武「隔年，第五所在仁武，想做的事，一直沒變。」
- **怎麼寫的**：寫每所學校都會有的事，不寫人數、人名、哪一年辦了什麼這類查得出真假的細節（沒有資料，寫了就是編的）。「當年的孩子，都長大了」算得出來（1997–2005 入學的孩子 2020 年都滿 18 歲）；「孩子換了一屆又一屆」「想做的事一直沒變」是關於頁已上線的說法。沒寫「當年的孩子帶自己的孩子回來」，要園方確認真的有才能寫。
- **讀得完嗎**：字多了，所以字改成跟著年份一起收（比光窗晚約 0.8 秒）、進場加快。明華到仁武各約 20 個字、看得到約 3.3–3.6 秒，一秒約 6 個字，是偏快但讀得完的速度；再加字就讀不完了。每行最多 12 個字。
- **重算與交付**：兩種畫面比例各重算第 0–1620 格（橫 12 分鐘、直 13.5 分鐘），四個成品重新合成：橫式主片 358 MB／網路版 96 MB、直式主片 345 MB／網路版 96 MB，都是 4320 格、144.000 秒、-14.4 LUFS，真峰值 -1.4～-1.2 dBTP（聲音和上一版同一份混音）。
- **官網素材**：兩支網頁版重壓（桌機 44.7 MB、手機 27.6 MB，-14.4 LUFS、真峰值 -1.3／-1.2 dBTP）。頁面程式與其他素材沒動。
- **驗證**（Node 22）：動手前先出橫直定格（六段各一張，另看字收掉的時間點）才重算；重算後橫式第 300–1440 格每半秒一格、直式整段每秒一格的總表逐張看過，新舊分段接點（第 1620 格）前後影格差沒有跳動（橫直都量），成片每 2 秒一格的總表重出。web `typecheck` 通過、`npm run test:website` 140 檔 1885 項全過。本機 fixture dev server：`tests/e2e/anniversary-film.spec.ts` 四視口 12 項全過；實際播到 0:24 與 0:49（桌機 1920×1080、手機 720×1280，沒有 console 錯誤）。
- **未驗證**：影片沒有用耳朵聽過（這一輪聲音沒動）；動態只看了影格總表，沒有即時播放看過，「一秒 6 個字讀不讀得完」要實際播才知道；iOS／Android 實機沒試；stack e2e 與正式的 `npm run test:e2e` 沒在本機跑（交給 CI）。
- **要園方看的**：上面六段新寫的字。

## 2026-11-12 30 週年紀念影片：五校說明改成接力的一句話、星環裡浮出高雄（`claude/determined-brown-8ob4jc`，同一個 PR）

使用者看了星環版的定格：「旁邊的文字可以更有故事性一點嗎，但是也不要太多文字，因為停留的時間不多。然後幫我想想看要怎麼更強調星星連起來後代表在高雄的地理位置，我想要有那種 30 年在地深耕的感覺。先給我你的想法」。我提了做法，使用者：「好，都照你建議的下去做」。改的還是第一、二幕（0:00–0:53），配樂、音效與 0:53 之後沒動。細節在 `design/anniversary-film-20261110/TREATMENT.md` 最後一節。**未合併、未部署。**

- **五校的說明**：原本照抄官網沿革的五句，像五筆資料。改成前後接力、每校一行：「從三民區義華路開始。」「四年後，走進左營。」「再四年，左營的第二所。」「十五年後，到了鳥松。」「隔年，第五所在仁武。」間隔由成立年份算出來、區名照沿革，沒有編情節。字比原本少，字級放大。**這五句是新寫的字**（官網時間軸的沿革沒動）。
- **星圖落地**：星環合起來的那一拍，圈裡由圈心往外浮出高雄——區界（細虛線）、愛河（一道光）、澄清湖與金獅湖（微亮的水面），小字標出左營、仁武、鳥松、三民四個區與愛河、澄清湖。五顆星就落在各自的門牌位置。圈是三十年，圈裡是高雄。字幕收掉後地圖多留半秒，鏡頭再衝進明華那顆星。
- **「高雄 · 1997 — 2027」**：第 18 小節年份那一行前面加「高雄」，不多一行字。結尾「從一間幼兒園，長成五所校園。」保留。
- **地圖資料**和頁面時間軸旁那張地圖同一份（`web/app/utils/anniversary/map-data.ts`），`scripts/make_map.mjs` 換成星空座標寫到 `film/map-data.js`。區界＝內政部國土測繪中心、湖與愛河＝OpenStreetMap，所以出處要跟著標：
  - 頁面影片下面那一行後面接「片中地圖：© OpenStreetMap 貢獻者・內政部國土測繪中心」（`FILM_CREDITS`）。這一行變長，改成一段出處一組，放不下時先在兩段之間換行，不會把「內政部國土測繪中心」拆開。
  - 社群貼文說明多一行（`DELIVERY.md`）。
- **取捨**：蓮池潭大半在星環外面，只露出一角、不標名字；只標有校園的四個區；地圖只在第 18 小節出現（開場要留一點謎，星軌那段星空在轉）。沒做經緯度數字（太冷）、沒把星座線變成街道（沒有真實道路資料）。
- **重算與交付**：兩種畫面比例各重算第 0–1620 格（橫 12 分鐘、直 13 分鐘），四個成品重新合成：橫式主片 358 MB／網路版 96 MB、直式主片 346 MB／網路版 95 MB，都是 4320 格、144.000 秒、-14.4 LUFS，真峰值 -1.4～-1.2 dBTP（聲音和上一版同一份混音）。
- **官網素材**（`scripts/build-anniversary-film.py`）：兩支網頁版重壓（桌機 44.7 MB、手機 27.6 MB，-14.4 LUFS、真峰值 -1.3／-1.2 dBTP），「影片裡的話」第一句的縮圖跟著換（同一格，圈裡多了鋪到一半的地圖）。
- **驗證**（Node 22）：動手前先出橫直定格（五校說明五張、地圖鋪開與衝進明華各十幾格）看過才重算；重算後橫直兩版第 0–1620 格的總表逐張看過，新舊分段接點（第 1620 格）前後影格差沒有跳動（橫直都量），成片每 2 秒一格的總表重出（`preview/contact-sheet-16x9.jpg`）。web `typecheck` 通過、`npm run test:website` 140 檔 1885 項全過（出處那一行的斷法與地圖出處各加了斷言）。本機 fixture dev server：`tests/e2e/anniversary-film.spec.ts` 四視口 12 項全過；實際播到 0:03 與 0:49（桌機 1920×1080、手機 720×1280，沒有 console 錯誤）；出處那一行在 1440／1024／390／375 四種寬度量過，沒有橫向溢出，1440 一行、1024 兩行、390 三行。
- **未驗證**：聲音沒動所以沒重量混音以外的東西，但影片仍然沒有用耳朵聽過；動態只看了影格總表，沒有即時播放看過；iOS／Android 實機沒試；stack e2e 與正式的 `npm run test:e2e` 沒在本機跑（交給 CI）。
- **要園方看的**：五校那五句新寫的說明。

## 2026-11-11 30 週年紀念影片第一、二幕加上「三十年的星環」（`claude/determined-brown-8ob4jc`，同一個 PR）

使用者看完〈星圖〉：「這隻做得不錯……這些位置可以幫我看看可以怎麼樣繼續優化，我想要更多的呈現 30 週年的感覺」。原本這兩幕（0:00–0:53）講的是「五所校園」，沒有「三十年」：年份停在 2021，片中第一次出現 30 要等到片尾的校徽。這一輪把三十年做成畫面上看得見的東西；原有的點亮、光窗、金色連線、星軌、記憶光球、衝進明華都保留，配樂沒動，0:53 之後沒動。細節在 `design/anniversary-film-20261110/TREATMENT.md`「第一、二幕再加強」。**未合併、未部署。**

- **三十年的星環**：三十顆年份星排成一圈（1997 在正上方、順時針一年一顆），還沒到的年份是空心小圓，到了那一年亮成金色的星，校園成立的五年大一點。只在拉遠的鏡頭出現（開場、星軌、星座），特寫時收掉；星軌繞的就是星環的圓心。
- **一年亮一顆**：校園成立那年跟校園星一起亮；2006–2019 一個八分音符一顆；2022–2026 在第 17 小節最後一拍連續亮起，第 18 小節重拍星環合起來。
- **第 N 年**：年份上方多一行「第 1 年」……「第 30 年」，算法和 30 週年頁的計數器一樣（1997 是第 1 年）。
- **開場**：前 5 秒先是整圈還沒亮的星環與「常春藤 30 週年　1997 — 2027」，再推進到義華的位置。
- **第 18 小節**：年份換成大大的「30 週年」，底下「1997 — 2027」與原本那句「從一間幼兒園，長成五所校園。」，幾道流星劃過；五校標籤全部排在圈內。
- **夜空一年一年變暖**（星環中心的暖光跟著亮過的年份數變亮）；拉遠時底圖左邊會露出底色的問題一併修掉。
- **聲音**（`foley.py`、`mix_final.py`）：開場推進的空氣聲、2022–2026 上行的五聲鐘聲（接第 18 小節的和弦）、星環合起來繞一圈的閃光、流星的氣聲；點亮的鐘聲音高都改到調上。新音效的音頭撞到配樂峰值的地方閃避 20 毫秒（`duck_under_peaks`），整體響度不變。
- **只用已有的事實**：星環的星只代表年份，沒有把哪張照片或哪件事對到某一年（日常照片沒有年份資料）；新增的字都是 30 週年頁已有的寫法（頁面標題、年份、計數器的「第 N 年」）。
- **重算與交付**：兩種畫面比例各重算第 0–1620 格（橫 12 分鐘、直 13.5 分鐘），四個成品重新合成：橫式主片 358 MB／網路版 95 MB、直式主片 346 MB／網路版 95 MB，都是 4320 格、144.000 秒、-14.4 LUFS，真峰值 -1.4～-1.2 dBTP。規格表在 `design/anniversary-film-20261110/DELIVERY.md`。
- **官網素材**（`scripts/build-anniversary-film.py`）：兩支網頁版重壓（桌機 44.7 MB、手機 27.5 MB，都是 -14.4 LUFS），「影片裡的話」第一句的縮圖換成星環合起來那一格。聲音由 AAC 160k 改 192k：新的混音用 160k 編碼後橫式真峰值量到 -0.9 dBTP（超過 -1），192k 是 -1.3／-1.2。腳本多一個 `--remux-audio`（只換聲音、影像不重壓）。頁面程式沒改。
- **驗證**（Node 22）：新舊分段接點（第 1620 格）前後影格差沒有跳動（橫直都量）；橫直兩版第 0–1620 格每半秒一格的總表逐張看過，成片每 2 秒一格的總表也重出（`preview/contact-sheet-16x9.jpg`）；web `typecheck` 通過、`npm run test:website` 133 檔 1799 項全過；本機 fixture dev server 跑 `tests/e2e/anniversary-film.spec.ts` 四視口 12 項全過，另外實際播到 0:03 與 0:49（桌機播 1920×1080、手機播 720×1280，沒有 console 錯誤）。
- **未驗證**：聲音只量了響度與峰值，沒有用耳朵聽過；動態只看了影格總表，沒有即時播放看過；iOS／Android 實機沒試；stack e2e 與正式的 `npm run test:e2e` 沒跑（要真後端與測試庫）。

## 2026-11-11 30 週年頁首屏換成紀念影片的放映區（`claude/determined-brown-8ob4jc`，同一個 PR 接在影片後面）

使用者做完 30 週年紀念影片後：「那如果這個影片放在 30 週年分頁，幫我看看分頁內容可以怎麼改，分頁內容不用跟影片一定要有所呼應」。規則寫在 `DESIGN.md`「30 週年頁首屏：紀念影片的放映區」一節。**未合併、未部署。**

- **取捨**：10-04 的 30 秒開場動畫《手牽手，走到 30》（一進頁面自動播、飛進首屏海報相框）拿掉，換成 2 分 24 秒的《長成自己喜歡的樣子》。新片有配樂、長度也不適合擋在頁面前面，改成首屏的放映區，按了才播。時間軸、結尾畫成 30、蠟燭、作品拼圖、畫板、預約都沒動——它們不依賴舊片，也是使用者 10-04 到 10-13 逐項看過的。
- **首屏**（`AnniversaryFilm.vue`、`anniversary-film.css`、`utils/anniversary/film.ts`）：
  - 標題列＋影片＋「影片裡的話」＋這一頁的索引。桌機 1440×900 一個畫面看得到影片與六句話；手機是標題 → 直式影片 → 六句（橫向滑動）→ 介紹 → 索引。
  - 封面是孩子的照片，條件允許時疊一段約 10 秒的無聲預告（偏好減少動態、省流量、2G／3G 不播，整頁載完才抓）。
  - 按播放：從頭播、有聲音，整頁關燈，影片四周透出畫面的顏色；暫停、播完、Esc、捲走就開燈，捲走時順便暫停。
  - 直拿的手機播直式那一版；播到一半轉向會換檔、接著原本的秒數。
  - 片中的六句（都是官網已上線的文字）播到哪一句、哪一句亮，點了從那一段播。
  - 「分享影片」：手機開系統的分享面板，其他複製連結（帶 `#film`）。
  - 首屏下方多一排索引：三十年／吹蠟燭／孩子的作品／換你畫。
- **素材**（`scripts/build-anniversary-film.py` → `web/public/assets/anniversary-film/`、`utils/anniversary/film-media.ts`）：桌機 1920×1080 44 MB、手機 720×1280 27 MB（都是 4320 格、144.000 秒，-14.5 LUFS、真峰值 -1.2／-1.1 dBTP），預告 2.9／2.2 MB，封面三種寬度、六張縮圖。舊片的影片與海報 6 個檔（約 18 MB）從 `web/public/assets/anniversary/` 刪掉。
- **SEO**：30 週年頁的結構化資料多一個 `VideoObject`（片長、縮圖、影片檔網址，六句寫進描述）；預設描述改成提到紀念影片（後台「各頁搜尋與分享」的提示字同步）。
- **驗證**（Node 22）：web `typecheck` 通過；`npm run test:website` 133 檔 1799 項全過（`anniversary.spec.ts` 新增紀念影片 14 項；六個測試檔裡守舊開場的條目拿掉）；後台 `siteMetaSeo.test.ts` 48 項通過（改了預設描述的提示字）。本機 fixture 內容、dev server 與 production build 各跑一輪 Playwright：
  - 新增 `tests/e2e/anniversary-film.spec.ts` 3 項 × 四視口（1440、1024、390、375）12 項全過（dev 與 production build 各一次，用臨時設定指向本機伺服器；正式的 e2e 要真後端，這裡沒起）。
  - 還沒按播放時只下載預告、沒下載正片；按了之後有聲音、來源桌機／手機各自正確。
  - 減少動態：沒有預告、沒有任何 mp4 請求，按了照樣播。沒有 JS：封面是連到影片檔的連結，六句讀得到。
  - 鍵盤：Tab 第 11 站到封面，Enter 播放、焦點移到影片。
  - axe（WCAG 2.1 A／AA）首屏三種狀態（封面、暫停、播放關燈）與手機封面都沒有違規。
  - 封面白字對封面圖與預告七個鏡頭的實際像素：片名最低 7.2:1、小字最低 5.5:1（金色小字只有 4.0–4.4:1，所以改白）。
  - 整頁捲到底（桌機、手機）：14 個 canvas 都掛上、沒有 console 錯誤、沒有橫向捲動；索引四個錨點都捲得到。
  - production build：LCP 元素是封面圖，CLS 桌機 0.0007、手機 0；影片檔 Range 請求回 206、`cache-control` 是 immutable。
- **未驗證**：stack e2e 與正式的 `npm run test:e2e` 沒跑（要真後端與測試庫）；iOS／Android 實機沒試（Safari 的自動播放與全螢幕行為只能靠規則推斷）；焦點在原生控制列裡面時 Esc 不會暫停（瀏覽器吃掉按鍵，用控制列的暫停鈕）；影片在正式站的串流速度要上線後才量得到。
- **上線前要園方確認**：片中孩子的肖像授權範圍涵蓋官網播放；新寫的幾個字（紀念影片、影片裡的話、分享影片、索引四項）。

## 2026-11-11 寄信接上 Resend（`feature/resend-20261111`）

使用者要求接 Resend。正式站一直沒有設定寄信（家長確認信、參觀提醒、停課通知、重設密碼連結都寄不出去），原本只支援 SMTP。**程式 2026-11-12 已部署（`4f4be3e4`，PR #72），正式站還沒設定金鑰**：不設變數行為完全不變，部署紀錄見 `deploy/README.md`。

- **做法**：後端多一個走 Resend HTTPS API 的寄信 adapter（`backend/app/notifications/email_adapter.py` 的 `ResendEmailAdapter`，`POST https://api.resend.com/emails`，純文字信）。不走 Resend 的 SMTP 介面：部署平台可能擋對外的 SMTP 連接埠，HTTPS 一定通，也不用多管 port 與加密方式。
- **設定**：api 新增 `WEBSITE_RESEND_API_KEY`、`WEBSITE_RESEND_FROM`，兩個要一起設；和 `WEBSITE_SMTP_HOST` 只能擇一（同時設會在啟動時擋下，不默默挑一個）。金鑰不進 `repr`、不出現在系統狀態。
- **「有沒有設定寄信」改成同一個判斷**：`Settings.real_email_enabled`（SMTP 或 Resend）。公開與後台預約設定的 `parent_email_enabled`、重寄確認信、停課通知、重設密碼連結、背景寄信與系統狀態測試信原本各自看 `smtp_host`，現在都看這個。
- **錯誤分類**：Resend 回的錯誤轉成 `ResendAuthError`（金鑰無效或停用）、`ResendRejectedError`（寄件網域還沒驗證或地址有誤）、`ResendQuotaError`（每日／每月額度或寄太快）、`ResendServerError`；例外只帶狀態碼與錯誤種類，不帶回應內文（可能含收件地址）。後台「通知」頁的失敗原因與操作紀錄會顯示對應的中文。
- **後台系統狀態**：寄信那一列改叫「寄信」（原本寫「寄信（SMTP）」），經 Resend 時顯示「寄件地址 …，經 Resend 寄出」；測試信多一種結果「額度用完或寄得太快」（API 的 `error` 多一個值 `quota`，契約已重新產生）。
- 改動：`backend/app/config.py`、`backend/app/notifications/email_adapter.py`、`backend/app/operations/system_status.py`、`backend/app/booking/{access_routes,config_routes,schedule_routes}.py`、`admin/src/api/labels.ts`、`admin/src/utils/systemStatusFormat.ts`、`contracts/`；新測試 `backend/tests/test_resend_adapter.py`。上線步驟見 `deploy/README.md`「寄信：Resend」。
- **沒做**：沒有真的打過 Resend（沒有金鑰，測試用 `httpx.MockTransport`）；信仍是純文字、沒有 HTML 版；沒帶 `Idempotency-Key`（逾時後重試理論上可能重複寄一封）；沒接退信／客訴 webhook，也沒有 Reply-To（家長直接回信會寄到寄件地址）。
## 2026-11-11 特色教學手機版：只留美術館一條橫滑（`feature/cur-mobile-20261111`）

使用者回報 `/curriculum` 手機上很多內容都要左右滑，要改善體驗。規則在 DESIGN.md 同日章節。

- **改前（正式站，390×844）**：02 課程方向、03 兒童美術館、04 五件事連著三條橫滑，共 20 張，不滑只看得到 3 張，要滑 17 次才看完。課程方向一張 280×400 的卡只放 19–40 個字；五件事每張 62–87 字，是全頁字最多的地方；美術館直幅 325px、橫幅 198px 同寬混排，5 張橫幅底下各空 127px。
- **使用者裁定**（看過現況／全部直排／建議版三欄對照）：美術館留橫滑、改等高；頁面變長約 2 個螢幕可以接受。
- **改後（760px 以下）**：
  - 02 課程方向沿用平板的兩欄，七個方向不用滑。清單 430 → 1,360px。
  - 03 兒童美術館是唯一的橫滑：作品等高（390 寬 234px，直幅寬 176、橫幅 312），沒有空洞；吸附改鬆。清單 357 → 301px。張數「1 / 8　左右滑動」留著。
  - 04 五件事一列一件，左邊方形照片（390 寬 121px）、右邊編號＋標題＋內文。清單 444 → 1,175px。
  - 整頁 6,551 → 8,147px（7.8 → 9.7 個螢幕）。
- 順手修：`useWatercolor.ts` 判斷清單是不是橫滑只看 `scrollWidth`，往外暈的顏料團會把它撐大；改成要有 `overflow-x`。平板（761–1100px）的課程方向在視窗改過大小後不再多一個鍵盤停點。
- 改動：`web/app/assets/css/curriculum.css`（只動 `@media (width <= 760px)` 區塊）、`web/app/components/CurriculumContent.vue`（張數只剩美術館、拿掉兩條清單的 `data-wash-mobile`、照片 `sizes` 跟著新版面）、`web/app/composables/useWatercolor.ts`（`scrollsX`）。桌機與平板的版面不動。
- 驗證：`npm --prefix web run typecheck` 過；`npm run test:website` 141 檔 1,874 項過（新增 `web/tests/curriculum-mobile-rails-20261111.spec.ts` 13 項，動手前先寫的 12 項有 10 項紅；張數那一組從 `mobile-menu-rail-count-20261111.spec.ts` 搬過來）。全套是加 `--testTimeout=30000` 跑的：當時機器負載 100 以上（別的 session 在跑測試），預設 5 秒有 7 項重運算的測試逾時，都不在這次改的檔案，放寬後全過。dev server（fixture 模式）用 Playwright 量 320／390／760／768／1440 五種寬度：整頁都沒有橫向溢出；760 以下課程方向、五件事不能橫捲也沒有 tabindex，美術館可以橫捲、張數跟著變（3、6、8、回到 1）；「六歲定八十」320 寬也是一行；直排清單裡沒有被裁掉的字；768 與 1440 沒有張數、三條清單都不橫捲。整頁截圖看過 320 與 390。
- 沒驗：iOS 實機；正式站家長實際滑了幾張沒有數據，「多半不滑」是依版面推斷。
- 沒做：美術館兩欄瀑布牆、五件事滿版大圖直排（試排過，清單 2,234px）。試排與對照圖在 `output/cur-mobile-ux-20261111/`（主 checkout，未進版控）。

## 2026-11-11 拍立得：WebGL context 遺失時不再留下別張卡的殘影（`fix/paper-context-lost-20261111`）

使用者回報：真手機開正式站，「常春藤的一天」的卡片上會出現上一個畫面的殘影。部署紀錄見 `deploy/README.md` 同日段落。

- **原因**：整頁的拍立得共用一個 WebGL context（`utils/paperPrints.ts`），每張卡 render 完再把共用畫布 `drawImage` 到自己的 2D 畫布。手機切到背景、記憶體吃緊時系統會把 context 收走，three 的 render 之後什麼都不畫，共用畫布留著最後一張成功畫出的卡，程式卻照樣複製。WebKit（iPhone 上所有瀏覽器）之後要畫的每一張卡都變成那一張、點了不翻面、context 還原後也不重畫；Chromium 複製到空白，卡片整張不見（DOM 正反面在 `.webgl-ready` 底下是透明的）。
- **重現**：Playwright 手機模擬對正式站，用 `WEBGL_lose_context` 讓共用 context 遺失。WebKit 滑到第 4、5 張，畫面上都是第 3 張「美語時光」；Chromium 同一步驟卡片消失。兩邊還原 context 後都不會自己好。真機上遺失的觸發點（切 App、記憶體）是推論，沒有實機紀錄。
- **修法**：紙每次要畫之前先問 context 還在不在（`isContextLost()`；`webglcontextlost` 事件晚一拍才到，也一起聽）。遺失的那個 renderer 不再用，掛著的紙通知卡片卸回 CSS 3D 版（DOM 的內容永遠是對的），1.2 秒後照平常的路用新的 context 重掛（手機照舊等捲動停下）。同一頁遺失第二次就停用 WebGL、維持 CSS 版，不來回閃。建不出 context（`new WebGLRenderer` 丟錯）也回 null，不再留下卡住的掛載。
- 改動：`web/app/utils/paperPrints.ts`（共用 renderer 改成一個 renderer 一份狀態、`handleContextLost`、`render()` 的檢查、`initial.onLost`）、`web/app/components/DayMomentCard.vue`（`onPaperLost`）、`web/app/utils/paper-budget.ts`（`REMOUNT_AFTER_LOSS_MS`）。規則在 DESIGN.md 同日章節。
- 驗證：`npm --prefix web run typecheck` 過；`npm run test:website` 140 檔 1864 過（新增 `web/tests/paper-context-lost-20261111.spec.ts` 9 項，修正前 8 項紅）。修正版 dev server（fixture 模式）手機模擬連續遺失兩次：Chromium、WebKit 第一次都馬上露出 DOM 卡片、4 秒內用新 context 重掛且畫的是自己；第二次之後維持 CSS 版，點卡片照樣翻面，沒有第三個 context。**沒在真機驗**；Playwright 的 WebKit 截圖不會隱藏 `backface-visibility:hidden` 的背面（最小翻面卡也一樣），CSS 版在 WebKit 的畫面只能看 DOM 狀態，不能看截圖。
- 沒做：減少 context 被收走的機率（`pixelRatio` 3 → 2，11-10 起待業主決定）；30 週年布幕、關於頁立體書的 WebGL 沒查。
## 2026-11-11 入學試算的班別改成查一次算一次（`claude/busy-johnson-er03ju`）

PR #70 合併後自動審查指出：後台「家長查的是哪個班別」寫「同一次瀏覽查了兩個孩子會各算一次」，但同一頁查兩個**同班別**的孩子只算一次（官網每個班別只記「做過」，後端也只數瀏覽數）。

- 官網改成查一次算一次（`countEngagementAction`，`AdmissionContent.vue`）；後端班別改加總次數（`engagement_service.py`）。其他互動（表單進度、讀到文末、預約成功）照舊是「做過就記 1」。
- 驗證：後端 `tests/test_engagement.py` 30 項過（真 PostgreSQL）、`web/tests/engagement.spec.ts` 與入學資訊相關共 7 檔 92 項過、`npm --prefix web run typecheck` 過。沒有 migration，沒有改 API 契約。
- 同一個 PR 補上第二輪的部署紀錄（`deploy/README.md`）。

## 2026-11-11 內容興趣第二輪：趨勢、預約表單流失、試算班別、瀏覽順序、時段、各校、活動代碼（`claude/busy-johnson-er03ju`）

使用者看過第一輪（PR #69，見下一段）後要求把提案的 1～9 項都做。全部沿用第一輪的匿名做法（不用 cookie、不記 IP、不連預約案件），後台仍在「數據 → 內容興趣」。**尚未部署**：合進 `main` 會自動套用 migration `e7a1c93b5d20`（`engagement_visits` 加 `seq`、`campaign`、`rev` 三個可為 NULL 的欄位，不回填）。

- **預約表單卡在哪一步**：進到預約頁 → 選好校區 → 選了日期 → 選了場次 → 開始填資料 → 按了確認 → 預約成功，以造訪為單位，標出流失最多的一步；另記「看到沒有開放場次」與「送出時欄位沒過」的造訪數。只記走到了，不記填的內容（`VisitForm.vue`）。
- **家長查的是哪個班別**：入學資訊頁生日試算算出的班別（還沒到幼幼班／幼幼／小／中／大班／已到國小年齡），只記班別不記生日，停 1.5 秒才記（`AdmissionContent.vue`）。
- **每日造訪與上一期比較**：每日造訪直條；造訪次數、各頁與單篇消息的瀏覽都有「和上一期比」。紀錄只留 90 天，選近 90 天時沒有上一期。
- **首頁點開的消息分篇**：消息、活動、影片各自計數（`HomeStories.vue` 的 `markSeen`），只列目前發布中的內容；卡片上原本的 `story_open` 拿掉。
- **進站頁、離開頁與瀏覽順序**：每筆瀏覽多帶「這次造訪的第幾頁」，後台列第一頁、最後一頁與最常見的 10 種順序（前 4 頁）。
- **只看手機或電腦**：面板多一個裝置選單，整段統計一起篩（`?device=`）。
- **什麼時候有人看**：星期 × 七個時段的瀏覽次數（台北時間），列出最多人看的三個時段。
- **各校的興趣與預約**：首頁切到哪一校、點哪一校地址、進哪一校預約頁，和這段期間實際送出的預約數並排。實際預約數取 `analytics_events` 的 `request_created`，要有 `admissions.stats` 而且在自己的校區範圍內才看得到，其餘校區顯示「—」。
- **哪一則貼文或廣告帶來的**：進站連結的 `utm_campaign`（只留小寫英數、底線、連字號 32 字內，中文略過）記成活動代碼，後台列各代碼的造訪與送出預約。面板裡有加代碼的寫法。
- **修掉 PR #69 自動審查指出的兩件事**：（1）各校自己發布的消息代號帶校區前綴（`yihua:open-day`，網址上冒號是編碼過的），第一輪把它當成不合格式、單篇消息統計整個漏掉各校消息；現在代號與互動代碼都收冒號，標題也到各校的 `campus_news` 對。（2）回報是 fire-and-forget、不保證照順序到，晚到的舊回報會把區塊與互動蓋回舊值（可能蓋掉「預約成功」「讀到文末」）；每筆多帶回報序號 `rev`，序號比較舊就不動區塊與互動。
- **官網端的改動**：瀏覽紀錄改在元件 setup 之前就開始（plugin 啟動與 `router.afterEach`），元件一掛上就回報的進度才記得到；原本等 `page:finish`。
- **隱私權政策草稿**再補三句：依序看了哪些頁面與瀏覽時段、預約表單填到哪一步與試算班別（不含內容與生日）、連結上的活動代碼。**發布前請使用者看過**。
- **已知限制**：預約方式是 LINE／電話的校區沒有表單，造訪會停在「選好校區」；首頁一打開就顯示的那一校「切到這一校」偏低；時段用離開那一頁的時間；第二輪上線前的紀錄沒有頁序與表單進度；還開著舊版頁面的瀏覽器不帶新欄位（都是選填，照常收）。
- 驗證：後端 `tests/test_engagement.py` 30 項過（真 PostgreSQL，全套結果見 PR）；migration 在全新資料庫升、降、再升都過；`npm --prefix web run typecheck` 過、`npm run test:website` 139 檔 1855 過；`npm --prefix admin run typecheck` 過、`test:unit` 174 檔（`engagement.test.ts` 12 項）過；`npm run contract:check` 過。本機 dev server＋真 API＋拋棄式資料庫，無頭 Chromium 手機 390×844 帶 `?utm_source=facebook&utm_campaign=Open-Day-1122` 走首頁（點開消息）→ 入學資訊（輸入生日）→ 選校 → 義華表單（選日期場次、Email 填錯再改對）→ 預約成功：頁序 1–4、活動代碼、`sn_garden`、`class_middle`、表單六個代碼與 `booking_done` 都正確入庫；桌機進沒有場次的校區記到 `form_no_slots`。後台面板 1440 與 390 寬無水平溢出。沒跑 `tests/stack`、`tests/e2e`。

## 2026-11-11 後台「內容興趣」統計：停留、區塊、互動、單篇消息、來源與預約關聯（`claude/busy-johnson-er03ju`）

使用者想知道 TA 對官網哪些內容有興趣。原本後台「數據」頁只有各頁瀏覽次數、預約鈕點擊與網頁速度，沒有停留、捲動或單篇內容的資料。這一輪加上匿名的內容興趣統計，後台在「數據」頁「官網瀏覽與速度」下面多一段「內容興趣」。**尚未部署**：合進 `main` 會自動套用 migration `d2f6b8a13c47`（只新增 `engagement_visits` 一張表）。

- **量什麼**（`web/app/plugins/engagement.client.ts`、`web/app/utils/engagement.ts`）：每一頁實際在看的時間（分頁在前景、一分鐘內有操作才算）、捲動深度、畫面中央停在哪個區塊多久、點開了什麼（拍立得、常見問題、首頁五校切換與地址、首頁影片、首頁消息、班別對照表；只算打開）、消息內文有沒有讀到文末、這次造訪從哪一類管道來（搜尋／Facebook／Instagram／LINE／YouTube／付費廣告／其他／直接進站，只留類別不留網址），以及這次造訪有沒有送出預約。
- **怎麼送**：切到背景、換頁、關分頁時把這次瀏覽的累計值送到既有的 `/api/telemetry`（請求上限 2048 → 4096 bytes），轉進 API 新的 `POST /public/engagement`，以瀏覽代碼 upsert（數字只會變大、別的造訪蓋不掉）。和瀏覽統計共用限流與全站上限；部署關閉統計或瀏覽器開 DNT／GPC 就不送。
- **隱私**：不用 cookie、不記 IP、不和預約案件連結。為了把同一次造訪的頁面串起來，在 sessionStorage 放一組分頁內的隨機代碼（關掉分頁就消失）。紀錄保留 90 天。隱私權政策草稿（`admin/src/composables/privacyPolicyDraft.ts` 與規格附錄 A）第 4、5、7 節已補上這幾項；**政策發布前要請使用者看過這幾句**。
- **後台**（`GET /admin/analytics/engagement`、`admin/src/components/ContentInterestPanel.vue`）：造訪概況、各頁停留與 10 秒內離開比例、各區塊有多少人看到與停留、點開了什麼、單篇消息的瀏覽與讀完率、從哪裡來、看過哪些內容的造訪比較會預約；每段都能匯出 CSV，樣本不到 20 寫「樣本太少」。登入的後台帳號都能看（同瀏覽統計，全站匿名彙總）。
- **新增區塊或互動時**：在官網元件標 `data-track-section="代碼"`／`data-track-action="代碼"`，並到 `admin/src/api/engagement.ts` 補中文名稱；沒有名稱的代碼後台不顯示（公開端點任何人都能送，亂送的代碼不會出現在畫面上）。測試會擋官網標了但後台沒名稱的區塊。
- **已知限制**：手機直接滑掉分頁時最後一段停留可能送不出來（手機數字偏低）；DNT 的訪客不計入；「送出預約的造訪」由瀏覽器回報，只用來比較內容，正式預約數仍看預約漏斗；隔天才回來預約的不會串起來；首頁直接點開的消息不分篇；LINE／Facebook App 常不帶來源，認不出來的算「直接進站」（貼連結加 `?utm_source=line` 可以分準）。
- **沒做**：GA4、Meta Pixel、Google Ads、LINE Tag 與跨次造訪的 cookie 歸因（2026-10-03 決定的第 2、3 部分）。需要使用者提供各平台的 ID，且要先改寫隱私權政策的 Cookie 段，另開一輪。
- 驗證：後端真 PostgreSQL 全套 5042 項過（新增 `tests/test_engagement.py` 18 項）；`npm --prefix web run typecheck` 過、`npm run test:website` 139 檔 1852 過（新增 `web/tests/engagement.spec.ts`；`environment-main-20261012.html` 基準檔只多了五個 `data-track-section`）；`npm --prefix admin run typecheck` 過、`test:unit` 174 檔 3367 過（新增 `engagement.test.ts`）；`npm run contract:check` 過。本機 dev server＋真 API＋拋棄式資料庫，無頭 Chromium 390×844 與 1440×900 各走首頁 → 入學資訊 → 消息內文：首頁五個區塊、拍立得、常見問題（收起來不算）、讀到文末、來源都正確入庫；後台面板桌機與手機無水平溢出。沒跑 `tests/stack`、`tests/e2e`。

## 2026-11-11 手機選單與特色教學橫滑清單（`claude/vigilant-babbage-i2cuuv`）

使用者要求優化前台手機版體驗。先把八頁在 390×844、360×640 量過一遍（水平溢出、40px 以下的點擊目標、12px 以下的字、16px 以下的輸入欄），再逐段看截圖：各頁都沒有水平溢出，輸入欄都是 16px 以上（iOS 不會自動放大）。修上一輪（同日預約頁）留下的兩項；30 週年頁使用者指示先不動。

- **矮手機的選單卡**（`studio.css`，900 寬以下且可視高度 760 以下）：導覽列 64 → 52px、標題與間距收小。選單卡內容 744 → 648px：390×664 打開就看得到五校、參觀專線（y 605–683 → 509–587）與社群列上半（原本參觀專線只露出一半、社群列完全在摺線下）；360×640 參觀專線完整、375×553 還是要捲。高度超過 760 的手機照舊。
- **特色教學三條橫滑清單有張數**（`CurriculumContent.vue`、`curriculum.css`，760 以下）：七個課程方向、孩子的作品、五件事底下各一行「1 / 7　左右滑動」，數字跟著捲動變（捲到底算最後一張）。原本只露出下一張的邊，看不出後面還有幾張。張數 `aria-hidden`（讀屏已經有清單項目數），桌機不顯示。
- 驗證：`npm --prefix web run typecheck` 過、`npm run test:website` 138 檔 1843 過（新增 `web/tests/mobile-menu-rail-count-20261111.spec.ts`）。dev server（fixture 模式）無頭 Chromium 手機模擬：選單量 390×664、375×553、360×640、390×844、768×700；張數在 390×844、320×568 三條清單逐張捲都對（1…7、1…8、1…5），1440×900 不顯示；皆無水平溢出、沒有 JS 錯誤。**沒在真機 iOS Safari 上看**；`tests/e2e`、`tests/stack` 本機沒跑。
- 還沒修：30 週年頁空白年份太長（每列 44px，2006–2019 連續 616px）與畫板卡捲動（使用者指示先不管）。

## 2026-11-11 手機預約頁第一屏：看得到三所校區、月曆進第一屏（`claude/serene-maxwell-mipt4c`）

使用者要求先檢查前台手機版排版，再修其中兩項：預約選校頁第一屏幾乎看不到選項、表單頁第一屏沒有可以操作的欄位。只動 760px 以下，桌機與平板（761 以上）量測位置不變。

- **選校頁（`/visit`）**：可視高度 760 以下，薄荷色帶收成一行標題「帶著好奇　來校園走走」（眉標與巨大淡字拿掉），步驟列與「想先認識哪所校園？」的間距收小。390×664 第一張卡 y=442 → 253，黏底「下一步」上方完整的選校卡 1 張 → **3 張**；375×553（iPhone SE）0 張 → 2 張；360×640、320×568 各 2 張。高度超過 760 的手機色帶照舊（兩行大標＋淡字）。
- **表單頁（`/visit/<校>`）**：頁名與「填寫參觀資料」只留給讀屏（步驟列已經寫「2 參觀資料」）；所選校園收成兩列——縮圖＋校名＋區域｜更換校區、地址｜電話（原本四列）；步驟列與「參觀安排」上下間距收小。390 寬月曆起點 y=601 → 312：664 高第一屏看得到 **4 週**（原本 0）、553 高 2 週。地址、電話、更換校區的點擊高度仍是 44px。來電洽詢的校區與送出後的結果頁共用同一條校園列，一起變短。
- **麵包屑**：預約頁 760px 以下不顯示（占 58px；頁首 logo 就是回首頁，結構化資料的麵包屑照舊輸出），761 以上照舊。
- 驗證：`npm --prefix web run typecheck` 過、`npm run test:website` 137 檔 1837 過（新增 `web/tests/visit-mobile-first-screen-20261111.spec.ts`，`mobile-ux-20261012.spec.ts` 的眉標條件由 620 改成 760）。本機 production build＋真後端＋拋棄式測試庫，無頭 Chromium 手機模擬量 390×664、375×553、360×640、320×568、390×844、430×932、667×375 橫拿與 768×1024、1440×900：皆無水平溢出；390×664 走完選校 → 選場次 → 填表 → 送出 → 管理頁，按「下一步」與「更換校區」後的捲動位置正常。**沒在真機 iOS Safari 上看**；`tests/e2e`、`tests/stack` 本機沒跑（兩組都沒有手機視口下的預約頁版面斷言）。
- 同一輪檢查沒修的：30 週年頁空白年份太長與畫板卡捲動、幾個偏小的點擊目標、特色教學輪播沒有張數提示、選單社群列在摺線下，等使用者決定。（後兩項同日已修，見上一段；偏小的點擊目標複查後都有透明補墊到 44px。）

## 2026-11-11 後台權限與資安稽核：十項低風險修正（`claude/zealous-turing-dl5e9h`）

使用者要求檢查後台權限與資安。唯讀審查 `backend/app` 全部路由、`web/server` 代理、`admin/src`、OAuth／重設密碼、`deploy/`（只讀程式碼，沒打正式站）：**沒有高、中風險，沒有跨校區或跨角色的越權**；後端 Python 依賴 `pip-audit` 無已知漏洞。修掉查到的十項低風險：

- **前端錯誤回報可被單一來源灌爆**：`/public/client-errors` 只有每分鐘與全站每日 5000 兩道上限，一個 IP 約 4 小時用光全站額度，之後真的錯誤整天被安靜丟棄。加單一來源每日 200（`error_reports.CLIENT_ERROR_SOURCE_DAILY`，代理有帶訪客 IP 時才套用，比照 telemetry）。
- **匿名訪客可把自訂文字推到總管理者手機**：新錯誤的推播原本帶前端回報的類型與訊息前 60 字。官網／後台前端回報的錯誤改成只帶來源與「長得像識別字」的類型（否則顯示「前端錯誤」），不帶訊息；API 自己的錯誤照舊（`notifications/error_alerts.py`）。
- **內容編輯不經審核就能改線上圖片的替代文字與裁切焦點**：這三欄直接輸出到公開官網。線上版本正在用的素材改這三欄要有發布權限（分校＝`content.publish`＋校區；共用＝`can_publish_shared_content`），否則 403 `MEDIA_LIVE_NEEDS_PUBLISH`；標籤、圖說等不公開的欄位與還沒上線的素材照舊（`media/routes.py`）。
- **素材稽核抄了原始檔名**：上傳的稽核早就寫明不記檔名（常有家長或孩子的名字），刪除、復原、封存、清理卻有記；一律拿掉（`media/service.py`）。舊紀錄不動，後台 `auditLabels.ts` 的檔名標籤留著給舊紀錄用。
- **分校帳號在操作紀錄看得到 LINE 群組 ID**：`line.campus_target.update` 帶校區、metadata 有群組 ID，設定頁本身限總管理者。沒有 `notifications.manage` 的人看校區操作紀錄與操作者清單時排除（`audit_service.NOTIFICATION_SETTINGS_ACTIONS`）。
- **推播訂閱可被同事改綁**：以 endpoint 為衝突鍵直接覆寫 `user_id`。改綁到別人名下要帶同一組金鑰（同一台裝置換人登入照舊），否則 409 `PUSH_ENDPOINT_IN_USE`（`notifications/push_routes.py`）。
- **上傳的替代文字／來源超長回 500**：`Form` 補 `max_length`（500／255），改回 422；`contracts/openapi.json` 同步。
- **CSV 公式注入防護不擋全形 ＝＋－＠**：前後端 `safe_cell`／`safeCell` 都先 NFKC 再比對。
- **案件頁 `mailto:` 沒編碼家長填的 Email**：可夾帶 `?cc=…&body=…`；`VisitCaseFacts.vue` 改成編碼（保留 `@`）。
- **不含連字號的素材 UUID 躲過引用追蹤**：舊的 `image` 欄位收 32 碼寫法，只被歷史版本這樣引用的素材會被當成沒人用而刪掉；`media/references.py` 兩種寫法都找。
- 驗證：每項都有新測試（`test_error_reports`、`test_error_alerts`、`test_push_routes`、`test_operations`、`test_csv_export`、`test_media_library`、admin `csvUtil.test.ts`）；後端全套 5022 過（本機真 PostgreSQL）；`npm --prefix admin run typecheck` 過、admin 全套 173 檔 3354 過；`npm run contract:check` 過。stack e2e 本機沒跑。
- 沒修、待確認：正式站 API 是否確實沒有公開網域、Railway 邊緣的 `X-Forwarded-For` 行為（限流與稽核 IP 的可信度靠這兩點，repo 驗不到）；招生開關在正式站是開的但隱私權政策還沒發布（見 `deploy/README.md`）；Turnstile 失敗時放行、帳號鎖可被外人觸發 15 分鐘都是既有的刻意取捨。
## 2026-11-11 後台可以先隱藏入學資訊分頁（`feature/hide-admission-20261111`）

使用者要求在後台加一個開關，先把官網 `/admission` 藏起來。做法比照 10-24 的 30 週年開關：`site_meta` 多一個欄位 `admission_enabled`（預設開），沒有 migration、沒有新 API 與權限，走既有的存檔與發布流程。

- **後台**：「網站標題與電話」（`admin/src/views/SiteMetaView.vue`）多一段「入學資訊分頁」，開關「在官網顯示入學資訊分頁」，**發布後生效**；段落目錄顯示目前是顯示或隱藏，側欄搜尋「隱藏入學資訊」「隱藏分頁」找得到。「入學資訊頁」的內容照常能編輯與預覽，再打開並發布就回來。權限同這一頁其他欄位（總管理者，或被授予共用內容的帳號）。
- **官網隱藏時**：`/admission` 回 404；主選單與頁尾拿掉連到入學資訊的連結（內建與後台自訂的都算，`content-overlay.ts`，和 30 週年共用同一段過濾）；關於頁、環境頁結尾「還可以看看這幾頁」從三張變兩張；`sitemap.xml` 不列 `/admission`；`llms.txt` 不列「入學資訊」，也不列每題都連到入學頁錨點的「常見問題」。FAQPage 結構化資料只掛在入學頁自己身上，頁面 404 後就沒有。
- **舊站入學網址**：`/常春藤入學-admission`、`/寶貝入學流程`、`/分班表`、`/新生入園須知`、`/收退費辦法` 平常 301 到 `/admission` 各章節；隱藏期間改成 302 到首頁、不給快取（`web/server/middleware/00.site-redirects.ts`），免得剛切網域、還留在搜尋結果裡的舊連結落到 404。只有這五條會讀已發布內容，其他請求照舊同步回應；讀不到內容時照原本的 301。瀏覽器若在隱藏前就快取了那五條 301（一小時），這段時間仍會到 404 頁。
- **沒有動**：後台「各頁搜尋與分享」的入學資訊頁籤、成效統計的入學頁項目、`/preview?page=admission` 草稿預覽。舊的已發布版本沒有這個欄位＝顯示，開著時官網輸出和加開關之前逐欄相同（`overlay-baseline-20260925.json` 不用動）。
- 驗證：`web/tests/admission-toggle.spec.ts`、`admin/src/__tests__/siteMetaSeo.test.ts`（入學資訊分頁開關）、`backend/tests/test_content_rules.py`（存得進去、發布後公開內容帶 false）、`tests/stack/admission-toggle.spec.ts`（後台點開關並發布 → 官網 404、連結拿掉、舊網址 302 → 打開後回來）。
## 2026-11-11 後台最新消息開關：官網先不顯示最新消息（`feature/hide-home-news-20261111`）

使用者要先把前台的「最新消息」收起來（首頁那一章、列表頁、單篇頁、選單與頁尾連結都不對外），之後要能自己打開。做法比照 10-24 的 30 週年開關。

- **開關放在後台「網站標題與電話」（`/admin/content/site-meta`）的「最新消息」段落**，**發布後生效**；側欄搜尋「隱藏最新消息」「關閉最新消息」「消息開關」找得到。欄位是 `site_meta.news_enabled`，**預設開**，舊版本沒有這個欄位＝開，不需要 migration、OpenAPI 契約沒變。**部署後官網不會自己變**，要到後台把開關關掉並發布才會收起來。
- **關閉時官網**：
  - 首頁不放最新消息那一章：`pages/index.vue` 不渲染 `HomeNewsTransition`（五校→消息的換頁紙），五校區塊後面直接接頁尾；`#campuses` 錨點不再當成釘住的章節。`performance.css` 補一條量測前的預先疊位（`.day-reveal:not([data-motion]) > .campus-panorama`），沒有換頁層時量測前後位置一樣、不位移。
  - `/news` 與 `/news/<id>` 一律 **302 導回首頁**（暫時性轉址：打開後網址照舊；單篇頁不論有沒有那一則都導回，不露出 404）。
  - 主選單與頁尾拿掉連到最新消息的連結（`/news`、`/news?…`、`/news/<id>`、`/#latest-news`，內建或後台設定的都算，`content-overlay.ts` 的 `isNewsHref`）；後台選單只剩最新消息時退回內建選單。
  - sitemap 不列 `/news` 與任何一則消息、llms.txt 不列最新消息。
  - 開著時官網輸出跟加開關前逐欄相同（只在關閉時寫 `siteMeta.newsEnabled=false`）。
- **後台照常可以編輯**：消息內容、粉專轉消息、發布都不受影響，只是官網不顯示。關著時「最新消息與活動」「各校消息與活動」兩個編輯頁最上面出現「官網目前沒有顯示最新消息」的提醒（`usePublishedNewsHidden` 讀官網發布中的 `site_meta`；讀不到就不提醒、不擋編輯）。後台的草稿預覽（`/preview`）不跟著開關，關著時照樣看得到消息，方便先準備內容。
- 測試：`web/tests/news-toggle-20261111.spec.ts`（7 條）、`backend/tests/test_content_rules.py`、`admin/src/__tests__/newsFaqEditors.test.ts`、`siteMetaSeo.test.ts`；端到端 `tests/stack/news-toggle.spec.ts`（後台按開關發布 → 官網消息頁 302、首頁沒有那一章、沒連結、編輯頁有提醒 → 打開再發布回來，結束時一定打開）。
- 驗證：`npm --prefix web run typecheck` 過；`npm run test:website` 135 檔 1814 過；dev server（fixture 暫時設 `newsEnabled:false`，驗完還原）用 Playwright 看 1440×900 與 390×844：首頁沒有 `.home-news`／`.news-transition`、五校區塊後面直接接頁尾、沒有 JS 錯誤，`/news` 與 `/news/abc` 回 302 到 `/`；量測前後五校區塊位置相同（margin-top 都是 -900px、頁面總高相同）。admin `vue-tsc` 過，`newsFaqEditors`＋`siteMetaSeo` 57 過；後端 `tests/test_content_rules.py` 14 過（獨立測試庫 `ivy_website_test_hide_news`）。
- 沒驗證：本機負載 50–85（其他 session 同時在跑），admin 全套 173 檔那次有 48 檔失敗；放寬逾時重跑和這次改動有關的 34 檔，32 過、2 檔各 1 條 120 秒逾時（`admissionsView` 與這次無關；`editorSectionFields` 單獨重跑 32 過）——**admin 全套、後端全套、stack e2e 的乾淨結果以 CI 為準**。開著時的首頁畫面沒有另外截圖（程式路徑沒變）；iOS 實機、WebKit 沒驗。

## 2026-11-11 正式網域上線後收尾：頁面原始碼不帶原型備註、維運預設網址改正式網域（`fix/launch-cleanup-20261111`）

正式網域 `www.ivykidschool.com` 切換並開放收錄後，把正式站 16 個網址爬過一遍（只發 GET）：站內連結 18 條、資源 161 個、外部連結 20 條、舊 Wix 網址 20 條都正常。找到一處該修的：每一頁原始碼的頁面資料（`__NUXT_DATA__`）帶著原型時期寫給維護者看的字句。畫面與版面都沒動。

- **原型備註不進公開資料**：`web/app/utils/public-copy.ts` 的 `withoutRetiredFields` 多拿掉三處，整份的 `_source`（「示範內容，非正式資料」）、消息區的 `note`（「文案、日期與活動均為原型示意」）、拍立得的 `caption`（2026-09-23 起不顯示；正式站後台存的還是「午休照片待補」「入園情境示意」）。fixture 與後台存的值不動，`NewsContent.note`、`DayMoment.caption` 型別改選填。首頁關於段的 `caption` 是另一個欄位，不受影響。
- **維運預設網址改正式網域**：`deploy/uptime_check.py` 的預設網址與 `uptime.yml` 的備援值（repo 變數 `UPTIME_BASE_URL` 沒設時才用到）、`scripts/audit-public-site.mjs`、`scripts/page-font-chars.cjs`、`backend/.env.example` 的範例。`deploy/railway_ci.py` 的部署後 smoke 刻意留在 Railway 網址（不經正式網域的 DNS，網域出狀況不擋部署），加了註解。
- **文件**：`deploy/README.md` 開頭的官網／後台網址與環境變數表改成切換後的實際值。
- 驗證：`web/tests/public-copy.spec.ts` 新增一條，未修正版先紅（`_source` 還在）後綠；`npm --prefix web run typecheck` 過；`npm run test:website` 134 檔 1808 條，機器負載 66 時有 4 條逾時（`smoothness-20261105-anniversary`、`smoothness-20261105-prints`、`taipei-date`，和這次改動無關），三個檔單獨重跑 30 條全過；後端 `tests/test_uptime_check.py` 20 過（拋棄式測試庫）。
- 沒驗到：後端、admin 全套與 stack e2e 沒在本機跑（交給 CI）；部署後要再抓正式站原始碼確認這些字句是 0 次。

## 2026-11-11 前台 QA：錯誤頁標題結尾、手機選校卡義華的撥號膠囊（`fix/qa-fixes-20261111`）

對正式站做唯讀 QA（只發 GET、telemetry 與寫入全擋，預約沒有真的送出）：16 個路由 × 桌機 1440／手機 390，主要路由另跑 320／768／900／1024／1100／1920 六種寬度與 WebKit（桌機＋iPhone 14），加上導覽、首頁、入學生日查班、預約到送出前、管理預約、週年頁、404 的互動流程。沒有 JS 錯誤、破圖、水平溢出，站內連結全部 200；QA 途中正式站換了三版（`690ce04e`→`76839d66`→`39328c8d`），新版重跑巡檢結果相同。修兩處：

- **錯誤頁 `<title>` 結尾**：`web/app/error.vue` 寫死「常春藤教育機構」，同日全站標題改成「常春藤幼兒園」時漏改；改用 `TITLE_BRAND`。
- **手機選校卡（`/visit`）義華的撥號膠囊換到最左**：義華有「可線上預約」＋撥號兩顆，撥號排在後面，136×44 的撥號範圍落在卡片下半正中間（佔卡片 16%），想點卡片選義華的人點到會跳撥號；其他四校的撥號都在左下角。`visit-booking.css` 在兩顆並排的寬度（338–760px 與橫拿手機）用 `order:-1` 把撥號換到金色膠囊前面，範本順序、Tab 順序、44px 點擊範圍都不變。336px 以下兩顆本來就疊成兩行靠左、761 以上直卡上下疊，都沒動。
- 驗證：`web/tests/qa-fixes-20261111.spec.ts` 5 條先紅後綠；`npm --prefix web run typecheck` 過；`npm run test:website` 134 檔 1807 過。dev server（fixture，預約設定轉正式站唯讀 API）用 Playwright 量 320／336／338／360／390／430／844×390／768／1440：338 起撥號膠囊 x=18、金色膠囊 x=150，撥號範圍不蓋金色膠囊；390 實際點卡片正中央、下半正中、金色膠囊、右下都選到義華；404 頁 SSR 與 hydrate 後標題都是「找不到這一頁｜常春藤幼兒園」。e2e／stack 本機沒跑。
- 沒修、待確認：環境頁「五顆心」第 5 項（定時消毒）照片是半高拱形＋一條空的黃色積木，是不是刻意；336px 以下撥號範圍往上蓋到金色膠囊 4px（修正前就有）。沒驗到：WebKit 互動流程與 iOS 實機、預約與修改預約的成功路徑、五校 FB 粉專連結（FB 對機器人回 400）、效能。QA 腳本與結果在 `output/qa-web-20261111/`（Desktop 那份 checkout，已 gitignore）。

## 2026-11-11 後台 QA：粉專頁校區下拉縮成箭頭、手機編輯頁「放棄修改」超出畫面（`fix/admin-qa-20261111`）

用總管理者帳號唯讀巡檢正式站後台：側欄 35 頁＋招生統計 11 分頁（桌機），再用 390px 同源 iframe 跑 36 頁手機寬度。沒有 JS 錯誤、沒有 4xx/5xx。修三處：

- **Facebook 貼文頁（桌機）**：選到還沒接粉專的分校時沒有「立即同步」鈕，頁首動作區只剩校區下拉，沒寬度縮成 44px、看不到校名。`FacebookPostsView.vue` 給下拉固定 160px（720px 以下 100%），比照參觀場次頁。
- **內容編輯頁（手機）**：`ContentEditor.vue` 底部操作列直排時還留著桌機的 `flex-wrap: wrap`，摘要那一列寬度變成文字全長，「放棄修改」超出畫面、整頁可橫向捲 8px（從沒發布過的頁面一改就會遇到，例如隱私權政策）。直排改 `nowrap`，摘要照原設計省略。
- Facebook 貼文頁同步說明「，」後面多一個空白。
- 驗證：新增 3 個測試先紅後綠；引用到這兩個元件的 19 個測試檔 476 過；`npm --prefix admin run build` 過；兩條都在正式站畫面注入同樣的 CSS 量過；admin 全套 173 檔 3350 過。stack e2e 本機沒跑。
- 沒修、待決定：SMTP 未設、門牌逾 35 天、評鑑同步 ConnectTimeout（都和 11-06 相同）；隱私權政策初稿沒動也會跳「離開前要儲存嗎？」；粉專轉進素材庫的檔名一律 `facebook.jpg`／`facebook.mp4`；側欄搜「臉書」第一筆是五校介紹；正式站測試案件 4 筆還沒標記到場。
## 2026-11-11 搜尋與 AI 助理（SEO／GEO）補強（`feature/seo-geo-20261111`）

使用者要求優化 SEO 與 GEO。盤點正式站（`web-production-04caa.up.railway.app`，目前全站 noindex）各頁實際輸出後，最大的缺口是：10-03 拿掉分校頁以後，五校的地址只剩 noindex 而且被 robots.txt 擋掉的 `/visit` 讀得到，首頁 HTML 只有輪播當下那一校；開放收錄後搜尋引擎與 AI 助理都拿不到四校的地址。頁面上的字與版面都沒動，改的是 `<title>`、分享標記、結構化資料、robots、sitemap、llms.txt。

**使用者裁定兩項（同日）**

- **預約頁開放收錄**（取代 10-12 的 noindex）：`/visit`、`/visit/<校>` 照全站收錄開關，進 sitemap；`/visit/<校>` 是各校的搜尋入口，也給 Google 商家檔案連。`/visit/manage` 照舊不收。仍不進後台「各頁搜尋與分享」，標題描述用內建。
- **搜尋標題結尾改成「常春藤幼兒園」**：內頁與預約頁的標題結尾從品牌名「常春藤教育機構」改成「常春藤幼兒園」（`seo.ts` 的 `TITLE_BRAND`，後台提示字 `pageSeoDefaults.ts` 同步）。原本選了加「高雄」，使用者看過後說**標題不要加「高雄」**；首頁標題維持「常春藤幼兒園｜每一天都有新發現」不動。

**其餘改動**

- **首頁結構化資料加回五校**（`web/app/utils/seo.ts` `campusNode`）：`Preschool` ×5，校名、地址（拆縣市與行政區）、電話（國際寫法）、地圖連結、各校自己的社群、沿革年份，網址是各校預約頁。機構節點加別名「常春藤幼兒園」、服務範圍（高雄市）、`subOrganization`。不輸出經緯度、營業時間、收費、評分。
- **每一頁都帶機構與網站節點**：內頁原本的 `isPartOf`／`publisher` 指到只有首頁才定義的 `@id`。預約頁新增結構化資料（頁面、麵包屑；`/visit/<校>` 另帶那一校的 `Preschool`，和首頁同一個 `@id`）。
- **入學頁常見問題的結構化資料**（`FAQPage`，11 題）：和頁面上同一份問答（`web/app/utils/admission-faq.ts` `admissionFaqEntries`），津貼表、退費條款、各校電話攤平成句子；後台清空的題目一起拿掉。頁面的顯示條件改用同一個函式（`admissionFaqVisible`）。
- **llms.txt**：補一句話介紹、五校地址電話、常見問題 11 題；「預約參觀」那行原本寫成每一校都能線上選場次，改成和預約頁一致的說法。
- **robots.txt**：`Disallow: /visit` 改成只擋 `/visit/manage`。`web/server/middleware/preview-headers.ts`：`/visit` 的 `X-Robots-Tag` 改成部署沒開索引才送（同首頁）。
- **分享標記**：全站加 `og:site_name`；單篇消息 `og:type=article`＋`article:published_time`，封面沒有說明時用標題。
- **檢查腳本** `scripts/check-public-seo.mjs`：從只查首頁擴到七個固定頁，加查五校節點、常見問題錨點、`og:site_name`、robots、llms.txt、預約頁標頭與 sitemap；本機用 `*.localhost` 當正式主機名可驗開放收錄的樣子（用法在檔頭）。
- **外部項目**（Search Console、Bing Webmaster、各校 Google 商家檔案）見 `docs/website-admin/seo-performance.md`。

**驗證**（Node 22.23.2）：web typecheck 通過；`npm run test:website` 133 檔 1802 項全過（`seo.spec.ts`、`web-ux-20261029.spec.ts`、`preview-headers.spec.ts` 共新增 13 項）；admin 讀到這次改動檔案的 6 個測試檔 189 項通過（機器負載高，放寬逾時、單一 worker 跑；預設 5 秒逾時下有一批逾時失敗，放寬後全過）。dev server（fixture，`https://ivy.localhost`）開放收錄與未開放兩種模式 `check-public-seo.mjs` 都 PASS；逐頁看過標題、robots、canonical、結構化資料，`/sitemap.xml` 列出 `/visit` 與五個 `/visit/<校>`，`/visit/manage` 兩種模式都 noindex。**未跑**：admin 全套、stack／e2e、後端測試（沒動後端與 fixture；`tests/e2e/public-site.spec.ts` 只改了測試名稱）。未 commit、未部署；正式站 `NUXT_PUBLIC_INDEXING_ENABLED=false`，開放收錄前只有標題與分享標記的改動看得到。

## 2026-11-11 前台 QA 後續：stack 溢出檢查改成重量到穩定、CLAUDE.md 更正關於頁現況

使用者要求做前台 QA，再要求處理 QA 列出的四件事。前台本身沒有發現要修的缺陷；這輪只動測試輔助與文件，沒有動 `web/`、`admin/`、`backend/` 的程式。

- **`tests/stack/pages.ts` 的 `expectNoHorizontalOverflow` 改用 `expect.poll`（最多 2 秒）**：`admissions-withdraw.spec.ts` 在雲端容器穩定失敗（頁面寬 400／390）。實測是 `setViewportSize` 後的那一格，篩選列的 `el-select.records-filters__wide`（220px 寬、帶 transition）還停在舊版面，50ms 後再量就是 390。不是使用者看得到的溢出；真的溢出不會自己消失，等滿 2 秒照樣失敗。
- **匯出檔名變成 `download` 是容器 locale 造成的**：容器預設 POSIX，Chrome 把中文下載檔名換成 `download`；`LANG=C.UTF-8` 下 `exports.spec.ts` 全過。程式沒問題，做法記進 CLAUDE.md「驗證工具的本機繞法」。
- **CLAUDE.md**：`/about` 那條還寫「900px 以下是上翻畫冊（`AboutFlipBook.vue`）」，實際 10-30 起桌機手機同一份 DOM（`AboutContent.vue`），已更正。
- **首頁手機版較重（three.js 538 KB、週年投影圖 462 KB）不改**：只有每個工作階段第一次進首頁才載（布幕開場），減少動態、省流量、慢速連線都略過，動態載入且逾時就放棄（`web/app/utils/entrance-policy.ts`）；正式站有 brotli。屬於已做過取捨的設計。
- **正式站唯讀檢查（未登入）**：`/privacy` 404、公開內容沒有 `privacyPolicy`；義華預約模式是 `slots`、`privacy_notice` 空白，所以預約表單目前沒有任何個資告知入口。要園方在後台「全站與素材 → 隱私權政策」發布（擬稿在 `docs/specs/2026-10-04-admissions-follow-up-design.md` 附錄 A）；本輪沒有改任何正式站設定或內容。
- **驗證**（Node 22，雲端容器，`LANG=C.UTF-8`）：`npm run test:e2e:stack` 170 passed、30 skipped、0 failed（改之前同環境 2 failed）；`npm run test:e2e` 34 passed、6 skipped；web `typecheck` 通過、`test:unit` 133 檔 1789 passed。只用 Chrome，沒有測 Safari／Firefox。
- 由 PR #65 併入 main（使用者要求）；只動測試輔助與文件，正式站行為不變。

## 2026-11-11 網域移轉前置：舊網址 301、主網域轉址開關、過渡期雙網域寫入（`feature/domain-migration-20261111`）

使用者要把 `www.ivykidschool.com` 從 Wix 移到 Cloudflare（Registrar＋DNS）、網站接 Railway，本輪只準備、不切換。完整步驟、DNS 紀錄表、對照表與待提供資料在 `docs/website-admin/migration-checklist.md`。

- **舊 Wix 網址 301**：`web/server/utils/site-redirects.ts` 的對照表（舊站 sitemap 30 個網址，22 個有對應、8 個待確認照常 404），`web/server/middleware/00.site-redirects.ts` 只轉 GET／HEAD、保留查詢字串。
- **主網域轉址**：web 新變數 `NUXT_REDIRECT_HOSTS`，預設空白不轉；設了以後列入的主機 301 到 `NUXT_PUBLIC_SITE_ORIGIN`，`/api/**`、`/release.json` 例外（CI 驗證、LINE webhook 照常）。
- **robots.txt**：開放收錄後只有正式網址那台主機放行，其他主機 `Disallow: /`。
- **過渡期雙網域寫入**：api 新變數 `WEBSITE_ADMIN_EXTRA_ORIGINS`；原本後台寫入、家長修改頁、重設密碼只認一個 Origin，換網域時另一邊會 403。
- 未 commit、未部署；正式環境變數與 DNS 都沒動。
## 2026-11-11 特色教學扁長顏料團不再被切成直線（`fix/curriculum-blot-edge-20261111`）

使用者指出 /curriculum「一年一年學」的天藍水彩下緣被切開，接著指出年段「4 歲」也有。

- 兩種原因，都在 `data-blot` 顏料團（不是段落 canvas）：(1) 約 4:1 的扁長框變形外擴超出框高，背景圖被切（一年一年學、理念最長兩條）；(2) 基底多邊形反折，團內疊出直邊與分離小塊（4 歲、五件事 03）。
- `web/app/utils/watercolor.ts` 新增 `blotPolygons`／`fitInside`／`foldRatio`／`selfIntersects`：超出框才改走「2:1 變形再拉伸」，反折面積超過 0.5% 才重抽基底。頁面 21 塊只換有問題的 5 塊，其他逐點相同。細節與否決做法見 DESIGN.md 同日章節。
- **驗證**（Node 22）：web typecheck 通過；web 單元 132 檔全過（`watercolor.spec.ts` 新增 9 項，未修正版紅燈已確認）；dev server（fixture）Playwright 在 1512／1100／390 讀每個顏料團背景圖四邊的 alpha：正式站三種寬度各 3 塊被切，修正後 0 塊；21 塊總表與 4 歲、03、一年一年學、理念清單前後截圖確認形狀自然。
- 11-11 已部署 main（`b6c112d1`，連同 node-forge 1.4.3 與 VAPID 偶發測試修正，最後 `801f80b1`）；CI 全綠含 stack e2e。未驗證：實機。

## 2026-11-10 環境頁「情緒安撫」「定時消毒」換義華 NAS 照片（同分支 `feature/cur-activities-582-20261110`）

使用者看過雲端與 NAS 兩輪候選後指定：消毒換 NAS #13439、安撫換 NAS #3273。

- **定時消毒** `env-care-clean` ← 「2026/2026-08-04 開學日Day2／8月4日 開學第二天／5D4A0223.JPG」（6720×4480）：女孩背對鏡頭在洗手台前洗手。母檔裁 x0–6300、y1000–4000 → 2100×1000（和舊檔一樣約 2.1:1，切掉右緣粉紅衣服），半圓焦點 `36% 64%`。取代戴口罩擦門把的舊照；文案「每日定時教室消毒」沒改，照片是洗手、不是消毒。
- **情緒安撫** `env-care-comfort` ← 「2024/2024-12-10 照片／未命名檔案夾／5D4A2780.JPG」（6720×4480）：大人抱著剛哭過的女孩替她擦臉。母檔裁 x1500–6300、y600–4200 → 1600×1200，拱形焦點 `48% 36%`。大人是老師還是家長看不出來，替代文字只寫「大人」；**上線前要請園方確認身分與肖像同意**。這張同時用在 /about「情緒」那格（`about-content.ts` 替代文字一起改）。
- `optimize-site-images.py --only env-care-clean`、`--only env-care-comfort` 重產 WebP／AVIF，舊雜湊 18 個 `git rm`；`environment-render.spec.ts` 兩份渲染快照 `-u` 更新（只差這兩格的替代文字、雜湊與焦點）。
- **取原檔**：NAS 直連只在園區網路通；改走 QuickConnect 中繼 DSM。第一張用頁面 `<a download>` 落到「下載項目」，第二張被 Chrome 的連續下載封鎖（無提示、檔案不落地），經使用者同意建了一筆暫時的 File Station 分享連結、curl 抓完立即刪除（分享清單查無、連結 302）。
- **驗證**（Node 22）：web typecheck 通過；web 單元 130 檔 1750 項全過；dev server Playwright 1440／390 環境頁兩格截圖確認、無 4xx。/about「情緒」那格的圖在互動層裡、預設不可見，沒有截到圖。
- 未驗證：stack e2e、實機。**未 commit、未部署。**

## 2026-11-10 特色教學「課程活動」換種苗校外教學照（`feature/cur-activities-582-20261110`）

使用者要我替四個位置找替換照片，從園方雲端「未分類素材區／照片」761 張挑候選後，課程活動選了 #582。

- **換的照片**：`cur-activities` ← 「20250317 種苗校外教學／種苗_-6676.jpg」（Canon 3526×2355、sRGB），穿園服的女孩捧著種子仰頭大笑。母檔裁 x700–3100、y0–1800 → 1600×1200 q88（左邊兩個孩子裁掉，左下角留一點辮子頭頂）；`scripts/optimize-site-images.py --only cur-activities` 重產 WebP／AVIF、更新 manifest，舊雜湊 7 個 `git rm`。
- **焦點**：`CurriculumContent.vue` position 改 `38% 42%`。桌機 4:5 框只容得下原圖寬度的六成，她雙手張開的姿勢放不完整；38% 讓臉、拿種子的手和伸出去的手臂都在框內，最遠那隻拳頭出框。平板與手機 4:3 不裁切、整張都在。替代文字改「戶外教學到苗圃，女孩捧著種子仰頭大笑」。
- **驗證**（Node 22）：web typecheck 通過；web 單元 130 檔 1750 項全過；本機 dev server（fixture）Playwright 1440×900 與 390×844 截圖確認，載到新雜湊 AVIF。
- 未驗證：stack e2e、實機。**未 commit、未部署。** 照片肖像同意與攝影授權同園方雲端其他活動照。
## 2026-11-10 30 週年紀念影片《長成自己喜歡的樣子》（`design/anniversary-film-20261110/`）

使用者要「做一隻常春藤 30 週年的影片，不計時間與成本，用一切可以運用的技術，媲美專業工作者的成品」。自訂主題：片名取自頁尾「陪伴每一個孩子，長成自己喜歡的樣子。」；開場兩幕是原創的〈星圖〉——五所校園是深綠夜空裡依序點亮的五顆星，連成的星座就是五校在高雄的真實位置。企劃與分鏡在 `TREATMENT.md`，做法與重建步驟在該資料夾 `README.md`。

- **規格**：主片 16:9 1920×1080、30 fps、2 分 24 秒；另出直式 9:16 1080×1920（同一條時間軸重新排版，給 LINE／IG／FB）。成品在 `output/anniversary-film/final/`（不進版控）。
- **五幕**：〈一間〉1997 深綠夜空裡星光聚成一點，第 4 小節點亮義華那顆星，星光拉開成寬銀幕光窗、裡面是義華實景 →〈長大〉2001／2005／2020／2021 每顆星在重拍點亮、金色星座線牽過去，2006–2019 拉遠成縮時星軌、年份每半拍跳一年、十四張日常照片像記憶光球一樣亮過，第 18 小節五星連成星座並標上校名，鏡頭衝進明華那顆星、白光接進明華的影片 →〈每一天〉明華 4K 影片快剪 →〈發光〉2026 畢業典禮（手牽手、舞台）→〈30〉30 週年校徽拆成 12 層逐層組裝、品牌字標收尾。
- **素材**：園方雲端「官網素材／影片」的兩支 4K 直式影片，每個鏡頭的 16:9（與 9:16）框都避開燒入字幕與校徽；慢動作用 RIFE 4.26 補幀（網路結構自己重寫、權重只載入張量）。五校位置取自週年頁地圖資料的門牌座標（只取座標、不畫地圖）。文字全部取自官網已上線的句子（「一年，又一年。」是唯一新寫的轉場句）。
- **配樂**：原創，90 BPM、D 大調、高潮升 E；Salamander Grand Piano（CC BY 3.0）＋MuseScore General（MIT），自寫取樣器與混音，-14 LUFS、真峰值 ≤ -1 dBTP；所有提示點對齊畫面格數（±10 ms）。另合成〈星圖〉的音效（聚光氣聲、點亮的鐘聲、光窗掃頻、鏡頭移動、星軌氣流、衝進明華的風聲），比配樂小 13–24 dB。
- **第一、二幕改版（同日）**：使用者看完第一版後要求第一、二幕「用原創概念、不要跟前台風格有任何的相同」。原本的線稿 → 水彩 → 實景、米白紙、藤蔓、里程表、時間軸小相片、五聯屏全部拿掉，換成 `film/sky.js` 的〈星圖〉：canvas 加色合成的多層視差星空、星點亮（星芒、光環、火花、鏡頭鬼影）、2.38:1 光窗、星軌與黃金角散開的記憶光球；夜空底圖由 `scripts/make_sky.py` 以 fbm 雜訊算出。配樂與第三幕起的畫面不動，設計細節在 `TREATMENT.md` 最後一節。
- **算圖**：`film/film.js`＋`film/sky.js` 一格一格由 frame 決定（無 CSS 動畫），無頭 Chromium 逐格截圖 → 近無損分段 → 加底片顆粒與輕暗角、BT.709 標記。
- **驗證**（〈星圖〉版重新合成後）：四個交付檔（橫／直 × 主片／網路版）都是 144.000 秒、4320 格（逐格計數）、30 fps、BT.709；響度都是 -14.4 LUFS、真峰值主片 -1.4、網路版 -1.3 dBTP（AAC 編碼後以 ffmpeg ebur128 量）。新開場橫、直各以半秒一格的總表看過，點亮、光窗、鏡頭移動、衝進明華接影片這幾段另以 3–5 格一張逐格看過，沒有跳格或閃爍；直式星座原本兩側標籤出框，已另設錨點與縮放修正。每 2 秒一格的全片總表已更新（`preview/contact-sheet-16x9.jpg`），剪接點自動掃描沒有跨鏡頭。剪接時改掉的鏡頭與字卡位置記在 `TREATMENT.md` 末段。
- **未驗證**：配樂與〈星圖〉音效沒有人耳試聽過（只有響度、峰值、頻譜與提示點時間的量測）；動態只以逐格抽樣檢查，沒有即時播放看過；未在 iOS／Android 實機與各社群平台上傳測試。影片裡孩子的肖像授權範圍請園方確認。

## 2026-11-10 前台渲染流暢度（`feature/render-jank-20261110`）

使用者：「幫我看看我前端的渲染有哪裡不夠流暢的」，看完後「好 幫我修」。正式站實測：其他頁都順（手機 4 倍降速掉幀 0.6–3.5%、CLS 全站 ≤ 0.0011），首頁最差（桌機掉幀 5–15%、手機 4 倍降速 7–12%），集中在孩子的一天與五校。規則寫在 `DESIGN.md` 最上面。

- **捲動先讀後寫**：新增 `web/app/utils/scrollFrame.ts`，頁首、兩道簾幕、首屏揭幕、消息紙、頁尾備援、孩子的一天淡出、環境頁圓點小路、五校露出偵測改排進同一幀，先一起讀版面、再一起寫，`scrollY` 每幀只讀一次。原本後面的處理器讀 `scrollY`／rect 時，前面已經寫了 clip-path、CSS 變數、inert，每次逼出同步重排（正式站 LoAF：頁首 10–33ms、淡出 12–39ms、簾幕 17–30ms、環境頁 48ms，皆 4 倍降速）。
- **拍立得**：顯影期間貼圖每秒最多重傳 30 次、狀態沒變的幀不 render 也不複製畫布；角落捲曲的逐點計算不再每點建閉包；共用 WebGL renderer 改在閒置時先建。
- **五校淡彩速寫**：水彩多邊形每 6 層讓出一次主執行緒（原本一團 22 層一步，手機 4 倍降速 40–80ms）。`smoothness-20261105-campus.spec.ts` 的攔截改到 `washBase`／`washLayer`，步數預期 13 → 47。
- **前後對照**（同一個 commit 的 production build，fixture 內容，3341 基準／3342 修正交錯跑；本機負載 10–30，只看相對）：
  - 拍立得主執行緒時間（桌機捲過首頁一次，CPU profile）：716／1306ms → 373／400ms。
  - 強制重排（trace）：桌機首頁 833／791 次、52／81ms → 549／506 次、27／34ms；手機 4 倍降速首頁 1382／1392 次、488／435ms → 1085／1004 次、307／339ms；頁首捲動處理觸發的 44–69ms 長任務消失；環境頁 LoAF 歸屬的強制重排 50／25ms → 0。
  - 掉幀百分比被負載雜訊蓋過（同一版兩輪差到 10 個百分點），不拿來下結論。
- **外觀不變**：基準與修正在桌機首頁 6 個、手機首頁 4 個、手機環境頁 3 個位置截圖逐像素相同（影片暫停在第 0 秒；桌機一處 1×7px 是輪播進度）；兩邊各翻一張拍立得，翻面前後卡片相同、WebGL 路徑啟用（桌機 4、手機 3 張）、主控台沒有錯誤。
- **量過、不改**：開限時動態卡在 `showModal()`（不是捲動鎖）；切五校分頁的簾幕重量是必要的先寫後讀；手機第一張拍立得掛載仍有 140–230ms（4 倍降速）長任務；拍立得 `pixelRatio` 3→2 是畫質取捨，要業主決定。
- **驗證**（Node 22）：web typecheck 通過；web 單元 132 檔 1765 項全過（rebase 到 main 8122ee10 後重跑；新增 `scroll-frame-20261110.spec.ts` 5 項，整合測試在未修正版上紅燈：每幀讀 3 次 `scrollY`）。沒跑 stack e2e（需真後端，且 e2e 用減少動態，這次的路徑大多不執行）、沒有 iOS／Android 實機。**未 commit、未部署。**

## 2026-11-10 粉專影片貼文連影片一起轉成消息（`feature/fb-video-20261110`）

使用者看了當天上線的「各校 → Facebook 貼文」：「這個可以也拉影片嗎」。原本影片貼文（Reel）只拿得到影片的某一格當照片。規格 `docs/specs/2026-10-28-facebook-news-sync-design.md` §8，規則見 DESIGN.md 最上方一段。

- **同步**：向 Graph API 多要 `attachments{media_type,media{source}}`，影片貼文的 mp4 網址存進收件匣（migration `c4e9a2b7d815`，`facebook_page_posts` 加 `video_url`、`video_media_id` 兩個可空欄位）。現有權杖與權限就夠，不用重新授權、沒有新環境變數。
- **轉成消息草稿**：影片跟照片一起下載進該校素材庫（照一般上傳去拍攝資訊、排背景轉檔），放在消息內文最前面；封面照舊用貼文的照片。影片太大（超過 150 MB）、太長（超過 10 分鐘）或格式不合時照樣轉成草稿、只是不帶影片，後台會講原因；連結過期請先「立即同步」。
- **消息內文多一種「影片」區塊**（全站消息與各校消息都能用，不限粉專來的）：後台內文編輯器可加素材庫影片＋影片下方文字；官網消息頁先顯示封面、點了才載入播放，直式影片限高置中。影片在內文第一塊時（粉專轉來的都是），消息頁把影片放在封面照片的位置，不讓同一個畫面出現兩次；直式影片沿用同一天上線的直式封面版面（桌機在內文右欄）。
- **後台 Facebook 貼文頁**：影片貼文的照片左下角標「影片」；轉完的提示會說影片有沒有一起放進去。
- **已經轉成消息的貼文不會回頭補影片**；要的話到那則消息的內文自己加影片區塊。相簿裡夾的影片不取。
- **注意**：Reel 配的音樂多半是 Meta 音樂庫授權，只涵蓋在 Meta 平台上播；搬到官網前請園方確認音樂沒問題，不確定就把影片區塊移除。
- **驗證**（Node 22，本機負載 15–55）：後端全套 5000 過、1 略過（獨立測試庫，14 分鐘；另 1 條 `test_audit_coverage` 是測試跑到一半改了 `routes.py`、`inspect.getsource` 讀錯行的誤報，單獨重跑通過），Facebook／消息內文／素材相關 5 檔 129 項在最終程式上重跑通過。admin `typecheck` 通過；vitest 173 檔 3316 過、31 失敗——30 條是高負載下的 5 秒逾時（放寬逾時重跑那 14 檔 277 項全過），1 條 `labelCoverage` 抓到新的操作紀錄鍵 `video_media_id` 沒歸類，已補。web `typecheck` 通過、`npm run test:website` 131 檔 1760 項全過；`contract:check` 通過；migration 單一 head `c4e9a2b7d815`。
- **實測**（本機拋棄式測試庫＋義華粉專真實資料、背景轉檔模式，併入 main 前後各一輪）：同步 25 則、7 則標「影片」；萬聖節那則轉成草稿 5–6 秒（19 MB、63 秒、720×1280），約 2 分鐘轉檔完成後發布。官網單篇頁 1440／1280／768／390 四種寬度：影片站在封面位置（720px 以上在內文右欄 360×640、手機在標題下方 342×608）、只有一支影片、沒有封面照，播放前只抓封面、沒抓影片檔，按下播放後影片框大小不變，沒有橫向溢出；手機用手機版轉檔。同一輪轉的照片貼文版面照舊。API log 沒有 token；測完測試庫與下載的素材都刪了。
- 未驗證：stack e2e 沒在本機跑（CI 會跑）；iOS／Android 實機；橫式影片、超過上限的影片只有單元測試，沒有真實資料。
## 2026-11-10 關於頁首屏照片裁掉左邊的木柱，照片框 3:2 改 4:3（`feature/about-ta-20261110`）

使用者截圖 /about 首屏：「這張照片的左邊有點空」。修掉背對鏡頭的小孩之後，照片左邊約三成只剩兩根木柱和一塊樹叢，人都擠在右邊。做了三種裁法套進頁面對照（A 4:3／B 維持 3:2／C 5:4，都是把木柱整段裁掉），使用者選 A。

- **照片**：`web/public/assets/about-hero.webp` 由修圖母檔（2000×1333）裁 x 392–2000、y 41–1247，縮成 1600×1200（q92）；木柱整段不留，老師頭頂與前面女孩衣服上的校名都保留。`scripts/optimize-site-images.py --only about-hero` 重產 480／800／1200／1600（WebP `ecfe7c085bad`、AVIF `46d315c72e09`），舊雜湊十個衍生檔已刪。
- **照片框**：`.abh-hero-art .abh-card` 的 `--ar` 3/2 → 4/3（桌機、手機同一個比例）。桌機 1440 寬照片 694×463 → 694×521，首屏高 57px；1288×800 的視窗章節索引會落到第一屏下緣之外（使用者看過對照後選的）。
- **`ABOUT_HERO_SIZES` 一併更正**：`calc(100vw - 68px), 560px` → `calc(100vw - 40px), 700px`。同日改乾淨留白時拿掉卡紙框、欄寬改 5：8，照片從約 545px 變寬到 694px，sizes 沒跟著改，桌機 DPR 2 只抓到 1200w；現在抓 1600w。`page-hero.spec.ts` 加一條：桌機那一段不得小於 694px。
- **後台**：關於頁首屏照片的說明與焦點預覽比例改成 4:3（`AboutPageView.vue`、`aboutPageDraft.ts`）。園方自己上傳的首屏照片也會照 4:3 裁。
- **工作檔**（Desktop checkout）：對照圖 `output/about-hero-crop-20261110/`（`desktop.jpg`、`mobile.jpg`、`final-a.jpg`）；4:3 成品另存 `design/about-hero-retouch-20261110/about-hero-crop-4x3.webp`。
- **驗證**（Node 22）：web typecheck 通過；web 單元 130 檔 1750 項全過；admin `aboutPage.test.ts` 20 項過、`vue-tsc` 通過（依賴借 worktree `fb-video-20261110` 的，同一份 lock）；本機 dev server（fixture 模式）Playwright 1000／1288／1440／1920 與 390／768：載到新雜湊的 AVIF、比例 1.333、沒有 4xx、沒有橫向溢出，截圖看過。
- 未驗證：iOS／Android 實機；stack e2e（axe）與正式建置沒在本機跑。

## 2026-11-10 首頁「把每個孩子 放在心上」照片調亮（`feature/home-about-brighten-20261110`）

使用者截圖首頁關於段那張照片（崇德校操場、孩子跑向鏡頭）：「可以試著幫我把這張照片調亮嗎」。做了輕／中／強三個強度的對照，使用者選「中」。

- **為什麼不整張加亮**：陰天逆光拍的，天空已經很亮（亮度約 228／255）、人和草地偏暗（整張亮度中位數 117），整張加亮天空會爆。
- **做法**（只用 PIL＋numpy，白平衡不動）：先用保邊的平滑亮度當遮罩補暗處——只提亮樹蔭、背光的臉與衣服這種「整塊暗」的地方，頭髮、鞋子不跟著浮起來；再用中間調往上推的曲線整體提亮（黑點白點不動）、疊一點對比；最後補 5% 彩度。亮度中位數 117 → 144，過曝（≥250）佔比 0.11% → 0.14%。
- **換的檔**：`web/public/assets/home-about.webp`（1477×1108、q88，由原檔 JPEG 重出，不是拿舊 WebP 再壓一次）；`scripts/optimize-site-images.py --only home-about` 重產 480／800／1200 WebP 與四個 AVIF、更新 `image-manifest.json`，舊雜湊七個檔刪掉。版面、文字、替代文字都沒動。
- **工作檔**：`design/home-about-brighten-20261110/`（三個強度的母檔、四版並排與放大對照圖、對照頁、`brighten.py`／`compare.py` 可重現）。
- **驗證**（Node 22）：web typecheck 通過；web 單元 130 檔 1750 項全過；本機 dev server（fixture 模式）Playwright 1440×900 與 390×844，首頁關於段載到新雜湊的 AVIF、沒有 404、沒有橫向溢出，截圖看過。
- 未驗證：iOS／Android 實機；stack e2e 與正式建置沒在本機跑。**未 commit、未部署。**

## 2026-11-10 最新消息頁 UI/UX（`feature/news-page-ux-20261110`）

使用者：「幫我優化最新消息頁的 ui/ux」。對正式站 `/news` 與單篇頁做評析後直接修；起因多半是 11-10 上線的粉專貼文轉消息——這類消息沒有分類、摘要就是內文開頭、封面常是 9:16 的 Reels 畫面、標題用「｜」，原本的版面沒考慮到。規則在 `DESIGN.md` 最上面。

- **單篇頁的錯誤**：摘要與內文第一段是同一段話（讀兩次，第一次還斷在「孩子們穿著自己喜…」）→ 摘要是內文開頭的重複時不當導言；沒有分類時「義華校 ·」留一個點 → 有分類才寫；直式封面被壓成 480px 高的橫條，萬聖節那則只剩校舍的磚牆、孩子與大南瓜都被裁掉 → 720px 以上放內文右邊整張看得到（內文比照片長時跟著捲動停在頁首下方），手機用 4:5；橫式與方形封面照原比例放（最高 620px）。
- **文字**：粉專一句一行，轉成消息後變成「……特色服裝， 一起來參加……」的空白 → 官網輸出時拿掉全形標點旁的空白（`tidyNewsText`，後台內容不改；首頁消息區的摘要一起套用）。標題在「｜」「：」後也可以換行，手機列表不再斷成「…派對｜小／小變裝家出動啦！」（首頁同一支 `titleClauses`，一起受惠）。
- **列表版面**：最新一則放大（照片 4:3，直式照片 4:5）、其餘排成正方形照片格（桌機三欄、平板兩欄、手機回到 104px 縮圖列）；meta 是校名、日期、分類一行（14px，原本 12px、分類另起一行）。大標與校區篩選同一列，「所有消息」緊接在大標下面時只留給讀屏。390 寬第一則消息從 y=451（96×72 的縮圖）提到 y=245（350×350 的照片），1440 寬從 y=504（220×165）提到 y=340（420×525）。
- **校區篩選**：只列有自己的消息或近期活動的校區（同首頁 10-17 的規則），少於兩校就不出；原本五校全列，正式站只有義華有消息，另外四顆點了都是空的。手機排成一列、放不下左右滑。
- **結尾**：有消息時也接各校粉絲專頁（沿用空狀態那句與清單，沒有新文案）；只看一校而沒有消息時，粉專下面補「其他校區最近」三則；單篇頁結尾加「其他消息」三則（同校與全校優先）。
- **長列表**：先列 1＋12 則，「看更早的消息」每次多 12 則（`?show=<n>`，不開 JavaScript 也能用）。每校上限 12 則、五校加全站，最多會到七、八十則。
- **近期活動**：meta 的日期（日期牌已經有）換成星期幾；兩個活動時各佔一半、對齊內容欄右緣；英文月份 10→11px。
- **驗證**：`web` typecheck 過、單元測試 1734 項全過（新增 `news-page-ux-20261110.spec.ts` 23 項，三支舊測試改了被版面換掉的斷言）；本機 dev 接假 API（正式站內容＋多則消息兩種情境），320–1440 十二個寬度 × 六頁沒有橫向溢出、觸控目標都有 44px、主控台沒有錯誤；`npx impeccable detect` 只剩米白底色的既有誤報。本機沒跑 stack e2e、iOS 實機。**11-10 已部署 main `82ed7767`**（CI 含 E2E 全綠），正式站驗證見 `deploy/README.md`。
## 2026-11-10 拿掉首頁作息提醒、特色教學頁兩個延伸連結（`feature/home-copy-trim-20261110`）

使用者要拿掉兩處：首頁「孩子的一天」卡片下面那行「各校、各班作息略有不同，以園所安排為準。」，以及特色教學頁「四個年段」左欄底下的「用生日查孩子讀哪一班 →」「課綱六大領域與核心素養 →」。

- **作息提醒**：`web/app/utils/public-copy.ts` 的 `SOURCE_NOTES` 把原型原文和 10-30 換上的短句都換成空字串；`DayExperience.vue` 的 `.day-note` 改成有內容才畫，園方在後台「孩子的一天」另外寫的說明照常顯示。那行原本帶著區塊收尾的下邊距，拿掉後在 `styles.css` 用 `.day-prints:last-child` 補回（桌機 268px、手機 152px），卡片底到區塊底與正式站一樣（桌機 +118、手機 +88，正式站 +118／+89）。
- **兩個延伸連結**：`CurriculumContent.vue` 拿掉 `.cur-links`，`curriculum.css` 的 `.cur-link`／`.cur-links` 樣式一起清掉。被連過去的 `/admission#birthday-tool`、`/about#whole-child` 錨點都還在，只是這頁不再連。
- **驗證**（Node 22，本機 dev server fixture 模式 port 3187）：新增 `web/tests/copy-trim-20261110.spec.ts` 4 項，改 `web-ux-20261029`、`about`、`mobile-ux-20261012` 三支裡斷言舊連結與舊句子的地方；web typecheck 通過；web 單元 129 檔 1718 項全過。Playwright 1440×900 與 390×844：首頁沒有作息提醒、區塊收尾留白與正式站相同；特色教學頁沒有兩個連結、沒有頁面錯誤。
- 未驗證：iOS／Android 實機；stack e2e 與正式建置沒在本機跑。

## 2026-11-10 關於頁大修：沿革一列、六大領域選一個看說明＋實拍、家長小圖、蠟筆屋放大（`feature/about-ta-20261110`）

使用者：「/about 根據我們的 TA 優化 UI/UX，先給我 mock-up」→ mock 在 Desktop checkout `design/about-ta-mockup-20261110/`（四項）→「先做這個（沿革一列、六圈可點）然後幫我優化 ui」→「繼續幫我優化，可以直接做 uiux 大修」。規則見 DESIGN.md 最上方一段。

**第一輪（mock 的第 2、3 項）**
- **桌機沿革五站一列**（≥1001px）：卡紙在上、橫軸與圓點在中、年份校名與一句話在下，「看常春藤 30 週年」放在橫軸尾端下方；五張卡紙一張接一張站起來。1000px 以下不變（701–1000 左右交錯、700 以下字旁小卡紙）。
- **六大領域選一個看說明**：六個收起的 `details` 改成一排選項（原生 radio，預設第一項）＋一張說明，說明文字就是原本收在「＋」裡那一段；右邊六圈選到的那圈加深，點六圈也會換，滑過先預覽。「六大核心素養」從一份清單收成出處前的一行。

**風格改成「乾淨留白」（同日）**
- 使用者看過三輪比稿後選：「先走三　乾淨留白」（Desktop checkout `design/about-style-directions-20261110/` 的 `/s3`）。只換樣式：卡紙相框、微斜、陰影、薄荷色帶、膠囊鈕都拿掉；照片圓角直接放、首屏照片放大，全人教育上下各一條細線，六大領域的選項變成一排文字（選到的底下一條線），家長清單選到的那位左邊一條線，沿革軸線變細、圓點深綠，章節編號只留數字。蠟筆畫、六圈、紀念章、首屏索引的書籤保留。規則見 DESIGN.md 最上方一段。
- 改的檔：`web/app/assets/css/about.css`、`AboutContent.vue`（拿掉卡紙色與傾斜角度）、`AboutWholePerson.vue`（外框 .3）、`utils/about-content.ts`（拿掉 `MILESTONE_LOOKS`）、`web/tests/about.spec.ts`。改版前快照在 Desktop checkout 的 `versions/before-about-style3-20261110-143304/`（未進版控）。
- 驗過：typecheck 通過、`npm run test:website` 126 檔 1714 項通過；dev server 上 Playwright 看 1440 與 390 全頁、16 個寬度（320–1920）無橫向溢出且大標都是兩行、換領域（含方向鍵）、換家長、播放影片正常、無主控台錯誤。沒驗：axe 對比、iOS 實機、後台預覽。

**首屏照片修圖（同日）**
- 使用者：「我喜歡這張照片，但是旁邊有一個小孩有點往外跳的感覺，可以幫我把它 P 掉嗎」。`web/public/assets/about-hero.webp` 換成修過的版本：左邊背對鏡頭的小孩修掉，後面接回木柱、橫木、兩條欄杆與樹叢，旁邊女孩被擋住的上衣側邊接回去。看了三版，使用者說可以。
- 各尺寸與 `image-manifest.json` 用 `python3 scripts/optimize-site-images.py --only about-hero` 重產（WebP `af434a1e489c`、AVIF `5c5da0dc22b9`），舊的衍生檔已刪。修圖腳本與原圖在 Desktop checkout `design/about-hero-retouch-20261110/`。
- 正式站後台如果另外上傳過這張首屏照片，要一併換。

**第二輪（大修：多放真的孩子與家長）**——這頁原本只有首屏一張孩子的照片，其他是校舍圖、圖表與蠟筆畫。
- **六大領域各配一張實拍**：說明左邊一張 4:3 照片（格子窄於 480px 時改在上、16:9）。用站上現有的園方照片：足球（身體動作）、光的實驗（認知）、圖書室（語文）、同學擁抱（社會）、老師抱著孩子（情緒）、大塊布上色（美感）。內建在 `utils/about-content.ts` 的 `DOMAINS`，不開放後台換。
- **家長清單前面放影片封面小圖**（112px，手機 96px）：原本是一顆圓點，現在看得到說話的人；選到的那位小圖外一圈卡紙色。
- **第三章蠟筆屋放大兩成**：窗戶照片桌機 121→145px、手機 76→91px；煙對準新的煙囪位置，畫高 540→600 個單位。
- **桌機第一章章頭**：標題與紀念章在左、介紹段落靠右下（原本右半邊整塊空著）。
- **單欄時六圈最寬 320px**（說明多了照片，圖讓一點高度）。
- **沒做**：mock 的另外兩項。結尾預約列和「頁面內容不放預約參觀」（`about.spec.ts` 守門，環境頁、入學頁同一條，09-28 使用者裁定）衝突；章節換序（家長怎麼說提前）要連動後台「第二章／第三章／第四章」的標示與說明文字，使用者沒說要之前先不動。

**量到的**（fixture dev server，1440×900／390×844）：

| | 改版前（正式站） | 這版 |
|---|---|---|
| 桌機全頁 | 5874px | 5073px |
| 桌機 01 一路走來 | 1485px | 659px |
| 手機全頁 | 6640px | 6652px |
| 手機 全人教育 | 1460px（兩份清單，說明要點開） | 1467px（一張照片＋一段說明） |
| 第三章窗戶照片 | 121×93／76×58 | 145×112／91×70 |

- **改的檔**：`web/app/components/AboutContent.vue`、`AboutWholePerson.vue`、`web/app/utils/about-content.ts`、`web/app/assets/css/about.css`、`web/tests/about.spec.ts`、`about-render.spec.ts`、`about-crayon.spec.ts`。沒動後端、fixture、後台、字表（沒有新的標題字）。
- **驗證**（Node 22）：`npm --prefix web run typecheck` 通過；`npm run test:website` 126 檔 1714 項全過。fixture dev server（3172）Playwright：320／360／390／700／820／901／1000／1001／1100／1280／1440／1920 皆 0 橫向溢出、無主控台錯誤、選項高度 ≥44px、1001 以上五站文字同一列；選領域、點六圈、方向鍵、滑過離開回到選到的那圈、手機點圈、關掉 JS 仍能換說明都實測過。截圖在 Desktop checkout `output/about-ta-20261110/`。
- **沒做／沒驗**：stack e2e（含 axe）、iOS 實機、正式建置；後台「關於常春藤頁」預覽沒登入看。

## 2026-11-10 首頁分校資訊的英文加回來（`feature/campus-english-20261110`）

使用者截圖首頁五校區塊：「分校資訊這邊本來底下有英文，每校下面本來也有英文，可以幫我加回來嗎」。兩處都是 10-30 拿掉重複文字（`fc3a5dfd`）時一起拿掉的。規則見 DESIGN.md 最上方一段。

- **區塊標題**：「分校資訊」上方的 Campuses 回來了。`web/app/utils/public-copy.ts` 不再把 `campusBoard.eyebrow` 的原文換成空字串；正式站後台這一欄現在的值就是 `Campuses`，上線後直接顯示。位置照 09-23 定案是英文在上、中文在下。
- **每校校名下**：`web/app/components/CampusBoard.vue` 加回 `<span lang="en">` 與兩條樣式，五校依序是 YIHUA／MINGHUA／CHONGDE／INTERNATIONAL／RENWU CAMPUS。
- **驗證**（Node 22，本機 dev server fixture 模式 port 3181）：新增 `web/tests/campus-english-20261110.spec.ts` 3 項（改之前 2 項紅燈）；web typecheck 通過；web 單元 128 檔 1714 項全過。Playwright 1440×900 與 390×844：Campuses 在「分校資訊」上方、Georgia 斜體；五校逐一切換英文都對，桌機 12px、手機 11px、Source Sans 3；沒有橫向溢出、沒有頁面錯誤。
- 未驗證：iOS／Android 實機；stack e2e 與正式建置沒在本機跑。

## 2026-11-10 各校 Facebook 粉專貼文 → 消息草稿：接上義華粉專實測（`feature/fb-news-sync-20261028`）

10-28 做好程式、只用假 Meta 回應測過；11-10 rebase 到最新 main（migration 改接 `b5e8f1c3a7d2`），使用者登入 FB、Claude 操作 Chrome 拿到義華粉專的長效 Page token，連真的 Graph API 從頭驗到尾。

園方發在粉專的活動不用再打一次：後台新增「各校 → Facebook 貼文」，每小時同步各校粉專最近 25 則，挑一則按「轉成消息草稿」就把照片收進該校素材庫、在該校消息最上面加一則草稿，之後照原本的送審與發布。規格 `docs/specs/2026-10-28-facebook-news-sync-design.md`。

- **後端**：`app/facebook/`（Graph API、同步、欄位對照、路由）、`app/workers/facebook_loop.py`、CLI `facebook-sync`；migration `a7d3f8c21e60` 新增 `facebook_page_posts`、`facebook_page_sync` 兩張表。
- **後台**：`views/FacebookPostsView.vue`，分成未處理、已轉成消息、已略過三類；照片經 API 代理，員工瀏覽器不直接連 Meta。
- **設定**：Railway api 一次設好 `WEBSITE_FACEBOOK_ACCESS_TOKEN`、`WEBSITE_FACEBOOK_PAGES`（步驟在 `deploy/README.md`「各校 Facebook 粉專貼文同步」）。沒設定時功能關閉。義華粉專不在任何 Business Manager 裡，建不了系統用戶，改用 App「常春藤義華校」（開發模式）產生的長效 Page token；其他四校還沒接。
- **11-10 實測發現並修正**：(1) token 原本放網址 `access_token=`，httpx 的 INFO 紀錄會印完整網址，等於把 token 寫進 log → 改走 `Authorization: Bearer` header，測試改抓 DEBUG 等級並要求網址不帶 token；(2) 園方貼文第一行是「🎃👻【標題】👻🎃」、結尾一整段 hashtag → 標題去 emoji 與外層【】，整行與行尾 hashtag 不進內文，句中 hashtag 只去 `#`；(3) 後台成功提示改顯示實際存進去的標題（匯入回應加 `article_title`）；(4) Graph API 預設版本改 `v27.0`（實測可用）。
- **實測**：本機獨立庫 `ivy_website_fbnews_dev` 同步義華 25 則（含 Reel、相簿、6 則沒字的單張照片），後台把萬聖節、國慶日兩則轉成草稿，照片從 fbcdn 下載進素材庫、草稿標題正確；「立即同步」與背景迴圈都正常，已轉換的狀態不被覆蓋。Reel 的封面是影片某一格，轉成草稿後可能要「更換照片」。
- **注意**：Page token 本身不會到期，但 Meta 標示「資料存取到期 2027-02-08」（產生 token 的帳號 90 天沒用這個 App 就要重新授權一次）；到時同步會失敗、後台顯示錯誤代碼。

## 2026-11-10 後台「使用小技巧」頁（`feature/admin-help-20261110`）

使用者：「可以幫我做後台的使用者教學嗎」，選了「做使用者不容易發現的內容就好」「一份通用版」「做進後台裡」「本機假資料截圖」，其餘交給我判斷。規則見 DESIGN.md 最上方一段。

- **新頁面 `/admin/tips`「使用小技巧」**：側欄最後一項（所有角色都看得到），側欄搜尋「教學」「說明」「怎麼用」也找得到。34 條分六類：找功能與畫面（⌘K 搜尋、側欄收窄、網址可以傳給同事）、帳號（點名字進我的帳號、重設密碼與停用在「更多」）、參觀案件（寬螢幕右側預覽與 ⌘ 點開新分頁、更多篩選與條件標籤、一次標記多組到場、列表與總覽直接按到了／沒來、家長提早到了、片語與 ⌘＋Enter、下一筆、場次卡、排除、通知已讀規則、匯出範圍）、參觀場次（先點日期、停班停課與國定假日、場次使用情況）、招生入學（看板拖曳與移到…、歷程、訪視明細的展開與更多、統計查看明細）、官網內容（三欄與即時預覽、版本紀錄、排程發布、送審核准、上下架日期、改成自訂、裁切焦點、選照片時上傳、素材更多、標題 Enter 換行、整站還原）。
- **每條寫誰能用**，可勾「只列我能用的」（櫃台 19 條、總管理者 34 條）；招生開關關閉時招生類不列。「前往」連結只給進得去的帳號。
- **截圖 32 張**（約 0.9 MB、只在這頁載入、延遲載入）：`tests/stack/admin-tips-shots.spec.ts` 在拋棄式 e2e 測試庫建虛構家長與內容後拍，`scripts/build-admin-tips-images.py` 轉 WebP。功能畫面改了要重拍（指令在 spec 開頭）。
- **驗證**（Node 22，本機負載 40–58）：admin `typecheck` 通過；`tips.test.ts` 13 項全過；admin 全套 172 檔 3336 過、4 項 5 秒逾時（`admissionsRecords`／`admissionsView`／`openRequestsUx`，三檔單獨重跑 88 項全過）。stack（獨立測試庫）`a11y`、`visual`、`sidebar-collapse`、`keyboard`、`roles` 52 項全過，`/admin/tips` 已加進 axe 清單；視覺基準差異在 1% 容許內沒有更新。Playwright 1440／390、總管理者與櫃台：34 條全列、32 張圖都載入、0 橫向溢出、無 console 錯誤；`#tip-notes` 直接連進來會捲到那一條；側欄搜尋「教學」第一筆是使用小技巧。
- **沒做／沒驗**：各頁「說明」連到對應小技巧、新功能上線提示、互動式導覽；正式站畫面（截圖是測試庫，家長資料都是虛構的）；iOS 實機。
## 2026-11-10 入學頁 UI/UX（`feature/admission-ux-20261109`，未部署）

使用者要優化 `/admission`。11-09 做過一輪，使用者 11-10 說不要，已全部還原；這一段只有 11-10 留下的修改（worktree 已快轉到 main `d372b82a`）。規則見 DESIGN.md 最上方一段。

- 章節頭改單欄、刪兩句空話、問答大標收成一行；流程「第 N 格」→「第 N 步」；1100px 以下流程格印章放標題右邊、說明跨欄；分班工具空狀態不寫操作說明、「今年學年度」收成一行、還沒滿 2 歲那句不再斷在「2／歲」、之後每一年附西元、出生區間標西元；學費那題列各校電話；手機叮嚀與須知 16px。
- **驗證**（Node 22，本機 dev server fixture 模式 port 3173）：web typecheck 通過；web 單元 126 檔 1707 項全過（入學頁新增 1 項、改 1 項）；Playwright 320／360／390／430／760／768／1024／1280／1440 九個寬度沒有橫向溢出、沒有 console 錯誤；axe（WCAG 2.2 AA）桌機、平板、手機都 0 項；桌機與手機逐屏截圖看過。大標沒有新字，LINE Seed 字表不用重收。
- **同日再做：文字照目標家長改成白話**（使用者：「根據我們的 TA 優化文字內容」）。18 條內建文字（首屏那句、流程說明、老師的叮嚀、制服、接送、註冊、津貼表小字）在官網輸出時換成口語短句（`public-copy.ts` 的 `ADMISSION_TA_COPY`，fixture 不動），問答 5 題換掉行話；只改說法、數字與事實不變。同日再照使用者調兩次語氣：先「客氣一點」（請家長做的事加「請／麻煩／建議／歡迎」），再「更正式一點」（內文對家長說話用「您」、不寫「爸爸媽媽」，共 4 處）。新增 `admission-ta-copy.spec.ts` 4 項；web 單元 127 檔 1711 項全過、typecheck 通過；390／1440 截圖看過、無溢出無 console 錯誤。
- 未驗證：iOS／Android 實機；stack e2e 沒在本機跑；正式建置沒跑。
- 被還原的兩份修改留著備查（gitignore）：`output/admission-ux-20261109-pre-merge.patch`（11-09 那輪）、`output/admission-r1r2-combined-20261110.patch`（兩輪疊在一起）。

## 2026-11-09 前台技術稽核修正：素材原檔、字型字表、撥號膠囊（`feature/web-tech-audit-20261109`）

使用者：「幫我看看前台有哪裡可以優化的」→ 對正式站（release 120c7953）做技術稽核 15/20，「都幫我處理」。規則見 DESIGN.md 最上方一段。

- **後台素材不再直接送原檔**：`needs_large_rendition` 門檻 1600→480，長邊 481–1600 也產同尺寸 WebP 大圖；`mediaImage()` 同寬時選大圖、PNG／GIF 原檔有衍生檔就不進 srcset、`src` 用最大候選。正式站首頁的「讚」測試消息是 1024×1536 PNG 1.7 MB，手機桌機都載；本機接正式站內容實測手機首頁改載 640w 中圖（97 KB）。**部署後要跑回補**（見下）才會有 1024w 大圖、1600×1600 JPEG 也才換成 WebP。
- **字表重收＋重切**：`page-font-chars.cjs` 直接列五校預約頁（`/visit` 校區卡是按鈕，原本找不到第二步），對正式站重收後重切 LINE Seed。以正式站目前用字計算：首頁 245 KB／15 片→55 KB／5 片（11-05 後台新增兩張拍立得卡標題沒進字表），預約第二步 152 KB／9 片→40 KB／5 片，其他頁 ±2 KB。新增 `--check`：只比對不寫檔，字表落後回傳 1 並列出新字。
- **撥號膠囊**：只撥號的四校本來就是 44px（稽核時量外框誤報）；義華「可線上預約」後面那顆 36→44px（直卡上 6 下 14、手機上下 10）。
- **P3**：消息沒填摘要時 description 取內文第一段（110 字截斷），連內文都沒有用全站描述；`check-public-seo.mjs` 改成和路由一致（未開放索引時 sitemap 回 200 空 urlset，對正式站跑 PASS）；週年作品燈箱圖加 `loading="lazy"`（關著不下載 1200w）；週年地圖署名 10px、環境頁手機照顧編號 .72rem 改 `var(--fs-xs)`。
- **核對後不改**：`paperPrints.ts` 色碼只是讀不到 computed style 時的備援；`entranceCurtain.ts`、`anniversary/media.ts` 是 3D 打光與動畫資料。
- **驗證**（Node 22，本機負載 10–20）：`npm --prefix web run typecheck` 通過；`npm run test:website` 120 檔 1589 項全過；後端全套（獨立測試庫）4964 過、1 略過。本機 dev server 接正式站內容（live）Playwright 實測：手機首頁不再載 PNG 原檔；首頁 LINE Seed 5 片 55 KB、`/visit/yihua` 5 片 40 KB（dev server 每片會請求兩次，以不重複網址與 `document.fonts` 計）；五校撥號膠囊 390／1440 點擊高度都 44px、義華那顆不蓋到金色膠囊；燈箱打開前圖片未載入、打開後載入；`/visit`、`/anniversary`、`/environment`、`/` 在 320／390／1440 皆 0 溢出、無 pageerror。`node scripts/page-font-chars.cjs --check` 對正式站跑，重收前正確回報首頁 12 個新字與 `/visit/[key]` 缺頁。
- **部署後要做**：`! railway ssh --service api --environment production -- python -m app.cli regenerate-media-variants`（dry-run，會列「缺大圖」）→ 加 `--apply`；會重產這些圖的縮圖／中圖／大圖、網址換一次。
- **沒做／沒驗**：T01「讚／test」測試消息與 /privacy 未發布仍待使用者／園方；載入時間（LCP／TBT）因本機負載高沒量；iOS 實機。另一個 session 的 `admission-ux-20261109`（入學頁大標）若晚於本分支併入，要重跑 `page-font-chars.cjs` 與 `subset-critical-fonts.py`。

## 2026-11-09 舊快照的依賴清單改名，Dependabot 不再掃（`chore/snapshot-manifests-20261109`）

`versions/before-seo-performance-20260921-203736/web/` 的 `package.json`、`package-lock.json` 與 `versions/before-backend-bugfix-20260922-133652/backend/` 的 `pyproject.toml`、`uv.lock` 改名加 `.snapshot`（內容不變）。這兩個快照不會建置或部署，但 GitHub 照檔名把它們當依賴清單掃，09-21 那份 lock 已產生 50 多則警示、每次都要手動 dismiss（最新 #184 minimatch）。使用者同意後改名；要用快照還原時把 `.snapshot` 拿掉即可。之後新增 `versions/` 快照不要複製依賴清單檔原名（要留就加 `.snapshot`）。同日 #180 deepmerge（`web/` 建置依賴、無修正版、`.output` 驗證沒有它）以 not_used dismiss，open 警示 0。

## 2026-11-09 關於頁 UI/UX：手機沿革並排、六圈 3 秒、窗戶照片放大（`feature/about-ux-20261109`）

使用者：「/about 幫我優化這邊的 ui/ux」。對正式站（release 69d0ff50）重新量過 11-03 評析的問題，只做不用園方資料、不改文字的項目；規則見 DESIGN.md 最上方一段。

- **手機沿革**（≤700px）：卡紙從字下面的滿寬大圖改成字在左、四成寬小卡紙在右；`sizes` 改 `(max-width: 700px) 40vw, 300px`。390 寬第一章 2275→1111px，整頁 7804→6640px（9.2→7.9 屏）。701–900 維持左右交錯。
- **六圈**（`AboutWholePerson.vue`）：播放 8.6→3 秒，各段比例不變；原本色帶可見後約 6.8 秒「全人」才出現，多數人捲過去只看到六個分開的圓。
- **第三章窗戶**：照片框 43%→50%、上提 10 單位（底緣仍在門上方），桌機畫的那欄從 5fr 放成 1fr（跟引言對半）；1440 寬 92×71→121×93px、390 寬 64×49→76×58px。
- **驗證**（Node 22）：`npm --prefix web run typecheck` 通過；`npm run test:website` 120 檔全過；fixture dev server Playwright 1440／1024／820／390／360（含減少動態）：axe（wcag2a/2aa/21aa，範圍 main）0 項、無橫向捲動、沿革字與卡紙不重疊、無 pageerror。
- **沒做／沒驗**：沿革崇德、國際、仁武的 CG 示意圖換實拍做過後使用者說「先不要改」，已還原，照片照舊；stack e2e、iOS 實機；首屏「近三十年來」與第一章「第 30 年」並列、索引小字「第二個家」不同型、沿革每站只有一句（要園方給每校一句事實）都是文字，沒動。

## 2026-11-05 前台流暢度第二批：各頁捲動與載入少做重工（`claude/kind-sagan-61hcdh`）

接第一批（下一段，已上線）。分區做法如下：
- 6 個區塊各自在獨立 worktree 實作，檔案不重疊。
- 每項都用像素雜湊、computed style、次數或元素數驗證等價；不等價的實作後撤回。
- 合併後再做 6 路對抗式審查，找到 1 個 major bug 並修好。

規則與「量過、不做」見 DESIGN.md 頂部。

- **拍立得**（`paperPrints.ts`、`DayMomentCard.vue`、`DayExperience.vue`、`styles.css`）：
  - 取色不再插拔節點：每色重算 745–771 個元素 → 1。
  - 掛載時正面上傳 3 → 2 次、render 2 → 1 次。
  - WebGL 接手後，藏起來的 DOM 不再跑轉場（8 → 0 個）。
  - 大標淡出的 `--word-fade` 只寫在讀者上：每次重算 225 → 12 個元素。
- **首頁消息紙**（`HomeNewsTransition.vue`、`useNewsTransition.ts`、`useHomeReveal.ts`、`useHomeFooterFade.ts`）：
  - 頁尾段陰影改由 `::before` 淡出：手機 sheet Paint 31 → 2、raster tiles 417 → 26；桌機 30 → 0。
  - `inert` 值沒變就不寫。
  - JS 備援的每幀重算 762 → 221 個元素。
- **五校淡彩速寫**（`campusSketch.ts`、`CampusBoard.vue`）：
  - 線稿改在 worker 解碼。
  - 水彩多邊形、濾鏡線稿層、淡彩層有快取，多邊形在有換校意圖時才於閒置時間預算：手動換校時，17 萬次 `Math.log` 從點擊的 task 移出。
  - 暫存 canvas 重用；`.photo-card` 的強制版面讀取 6 → 0。
  - 只合成有新筆觸的列。
  - 照片暈開在遮罩蓋滿時精確截斷（1.7s → 1.1s，收尾時機不變）。
  - 審查找到的 bug：共用點陣圖被提早 `close()`。改成計數，最後一個用完才關。
  - 卸載時釋放快取；強制色彩下不預算。
  - 11 個情境 × 2 種視口逐幀 `getImageData` 雜湊，與基準相同。
- **特色教學**（`curriculum.css`、`useWatercolor.ts`、`plugins/curriculum-enter.client.ts`）：
  - 照片暈開截斷（2.2s → 724ms），各時間點截圖與基準逐位元組相同。
  - 段落淡出改成蓋一層紙色，canvas 不再掛 mask（最多差 3/255）。
  - pump 只重合成改到的區塊（面積約剩 39–48%）。
  - 轉場遮罩改成只在暈開那一步寫到 `<html>`，並跨頁快取在 Cache Storage（名稱帶 buildId），第二頁起不再每頁重畫三張 1024² PNG。
- **30 週年**（`utils/anniversary/*`）：
  - 貼圖在 worker 解碼，18 張讀回逐位元組相同。
  - 蛋糕吹熄後 rAF 停止。
  - 畫面外的卡片與隱藏的紙偶不畫（原本約 42–53% 的繪製在畫面外）。
  - 取色不插 DOM（強制色彩照舊走探針）。
  - `measure()` 先讀後寫；拼圖輪詢只在看得到時跑。
- **環境頁、入學頁**：
  - 圓點小路載入只建一次（原本 3 次，結果逐點相同）。
  - 未亮的圓點 `visibility:hidden`。
  - 防偽細紋在寬度沒變的 resize 不重算。
- **共用**：`decodedBitmap` 的請求明講低優先權，註解寫明平滑品質的限制。
- **撤回**（實測不是逐像素相同）：
  - 拍立得照片改在 worker 解碼（high 平滑品質下最多差 12/255）。
  - 30 週年蠟筆改 globalAlpha（差 1–3）。
  - /about 六圈播放中關轉場（約 1 階）。
  - 五校自動換校沿用預覽線稿（最多差 14/255）。
  - 入學蓋章補間中的幾何字級（補間途中約 1px，待使用者決定）。
- **量測**：雲端容器、production build（fixture）；手機 390 CPU 4×、桌機 1440 CPU 2×；基準 `9ffc09e` 對合併版（含第一批），交錯各 2 輪平均。這台沒有 GPU，WebGL 與 canvas 的時間被軟體繪製放大，以下看主執行緒數字。
  - 捲動中 style 重算時間：
    - 首頁：手機 2.97 → 0.62s、桌機 1.64 → 0.24s。
    - /anniversary：手機 1.49 → 0.37s、桌機 0.86 → 0.20s。
    - /admission 手機 0.35 → 0.22s。
  - 長任務合計：
    - 首頁：手機 31.7 → 23.2s、桌機 20.4 → 16.2s。
    - /anniversary 桌機 4.0 → 2.1s。
    - /curriculum 桌機 1.0 → 0.5s。
    - /admission 手機 0.69 → 0.24s。
  - p95 畫格：
    - /admission 手機 33.3 → 16.8ms。
    - /curriculum 手機 66.7 → 50ms、桌機 117 → 92ms。
    - /anniversary 桌機 183 → 117ms。
    - /environment 桌機 41.6 → 33.4ms。
  - 整頁換頁後 3 秒內的主執行緒阻塞（手機 4×，同一個瀏覽器工作階段連續換頁）：
    - / → /about 1691 → 912ms。
    - /admission → /environment 1490 → 724ms。
    - /environment → /anniversary 1872 → 1102ms。
    - /curriculum → /admission 1528 → 1077ms。
    - /anniversary → /news 736 → 459ms。
    - /visit → / 補量 4 輪：2045 → 1866ms。
    - /news → /visit 312 → 378ms，在雜訊內。
    - 合計 11.2 → 9.0s。
- **驗證**（Node 22）：
  - web `typecheck` 通過；單元測試 120 檔、1616 項全過。
  - 新增 `smoothness-20261105-{prints,curtains,campus,curriculum,anniversary,about-env-admission}.spec.ts`。每支都做過突變檢查：把原始檔換回舊寫法，新測試會失敗。
  - 截圖比對：基準 `9ffc09e` 對合併版 `de6ed77`，八頁 × 八個捲動位置 × 桌機 1440／手機 390，先慢捲一輪讓一次性效果跑完再拍。
    - /admission、/curriculum、/environment、/news、/visit：兩種視口每個位置 0.00%。
    - /about 最多 0.07%、/anniversary 最多 0.28%，都與基準對基準的雜訊同級（0.12%、0.14%）。
    - 首頁的差異只在背景影片（每次拍到的影格不同）與拍立得進場輕掀的收尾時刻；卡片內容、文字、頁首相同。基準對基準手機也有 1–2%。
- **沒驗**：iOS／Android 實機、有 GPU 的 Chrome（WebGL 與 canvas 的實際收益要真機量）、Safari 的 Cache Storage 與 `priority` 支援。

## 2026-11-05 錯誤回報、外部存活監測、照片 AVIF、後台手機通知（`feature/monitor-push-avif-20261105`）

使用者問前台除了 RWD 還能導入什麼技術，從建議清單挑了四項先做：錯誤監控、外部存活監測、AVIF、後台 PWA＋推播。規則見 DESIGN.md 最上方三段。

- **錯誤回報**：官網（`web/app/plugins/error-report.client.ts`）、後台（`admin/src/utils/errorReport.ts`）的未處理錯誤經 Nitro `POST /api/client-errors` 轉給 API；API 的 5xx 由 `main.py` 兩個 handler 擷取（`backend/app/operations/error_reports.py`）。分組存進 `error_groups`（migration `9d4e7a2c1f60`），系統狀態頁新增「錯誤回報」區塊（`ErrorReportsPanel.vue`，`#errors`）與總覽的「需要注意」列。不存 IP／query／hash，訊息與堆疊遮蔽，保存 90 天；分組指紋不含行號與打包雜湊；網路中斷、擴充套件等不回報。隱私權政策初稿（`privacyPolicyDraft.ts`）加一句錯誤紀錄。
- **外部存活監測**：`.github/workflows/uptime.yml`＋`deploy/uptime_check.py`，每 10 分鐘打首頁、health、`/api/public-site`、`/admin/`，三輪、間隔 20 秒，失敗由 GitHub 寄 workflow 失敗信。合併到 main 後才會開始排程。
- **AVIF**：`optimize-site-images.py` 對 manifest 裡 79 張照片產 321 個 AVIF（24 MB，約同寬 WebP 的 71%），`image-manifest.json` 只多 `avif` 欄位。新元件 `ResponsivePicture.vue` 取代 49 處 `<img v-bind>`，首屏預載改預載 AVIF（`heroPreloadLink`），預取改 `prefetchImage()`；CSS 子代選擇器補 `:where(picture)>img`。後台上傳素材沒動。
- **後台手機通知**：`admin/public/manifest.webmanifest`、`sw.js`、三張圖示（`scripts/build-admin-pwa-icons.py`）；「我的帳號」新增「手機通知」區塊。後端 `push_subscriptions` 表（migration `b5e8f1c3a7d2`）、`notifications/web_push.py`（`http-ece`＋`py-vapid`＋httpx，pip-audit 無漏洞）、訂閱 API、新預約與網站錯誤兩種推播、系統狀態的「手機推播」列、CLI `generate-vapid-keys`。後台 CSP 補 `worker-src`／`manifest-src`，`/admin/sw.js` 等找不到時回 404（不再回 index.html）。正式站要設三個 VAPID 變數才會啟用（`deploy/README.md`「後台手機通知與加到主畫面」）。
- **主 session 審查後的修正**：分組指紋拿掉行號與打包雜湊；前後台忽略連不上伺服器的 fetch 錯誤；`<source>` 加 `display:none`（入學頁照片被擠到第二欄）；錯誤推播收件人改用權限表 `roles_with("system.status")`（`test_permission_table` 擋下寫死角色）；錯誤列表手機版標題換行。
- **推 main 後 CI 修正（11-06）**：`90e86e11` 的 Frontend (admin) 紅、Deploy 跳過。`errorReport.test.ts` 動態載入 `web/shared/client-error.ts`，Vite（oxc）編譯它時往上找到 `web/tsconfig.json`，引用的 `web/.nuxt/tsconfig.app.json` 要 `nuxt prepare` 才有，CI 的 admin job 沒有（本機有所以沒抓到）。`admin/vitest.config.ts` 明確指定 `tsconfig: 'tsconfig.app.json'`；只影響測試，`vite build` 用的 `vite.config.ts` 沒動。本機把 `web/.nuxt` 移開重現同一個錯誤，修正後單檔 22 項過，同樣沒有 `web/.nuxt` 跑 admin 全套 170 檔 3322 過、1 略過，typecheck 通過。
- **驗證**（Node 22，本機負載 10–14）：
  - web typecheck 通過；`npm run test:website` 120 檔 1584 項全過。admin typecheck 通過；admin 全套 3323 項中 3321 過、1 略過，`admissionsView.test.ts` (h) 在全套並行時逾時，單獨跑 21 項全過。契約檢查一致。
  - 後端全套（獨立測試庫）4961 過、1 敗（寫死角色，已修；`test_permission_table`＋`test_error_alerts` 重跑 23 項過）。
  - e2e：公開站 34 項、stack 169 項全過。
  - AVIF 版面：本機 production build 用正式站內容（live）對正式站，7 頁 × 桌機 1440／手機 390，每張 `<img>` 位置、大小、頁高逐一比對，修正後 14 組 0 差異、無 pageerror。圖片傳輸量（含延遲載入）：桌機 /visit 1385→924 KB、/curriculum 2505→1931 KB、/about 561→418 KB，手機 /about 961→681 KB、/visit 374→260 KB；首頁內建照片 2458→1721 KB（另有約 2.3 MB 後台素材未轉）。AVIF 偵測用的 1×1 data URI 在 Chrome 解得開。
  - 後台畫面：stack 環境用測試金鑰截桌機與手機，錯誤列表、手機通知各狀態（可開啟、iPhone 未加入主畫面、編輯者看不到）、無橫向捲動、無 pageerror；headless Chrome 沒有推播服務，按「開啟通知」會失敗並提示「通知沒有開啟成功，請再試一次」，Service worker 有註冊成功。
- **沒驗**：真實推播服務（FCM／Apple／Mozilla）的送達與 VAPID 簽章、iPhone 從主畫面開啟的實機流程、Safari 實機的 AVIF 與偵測、GitHub 排程的實際執行與失敗信。

## 2026-11-05 首頁「關於常春藤」照片對齊、換照、內文改寫（`feature/home-about-a-20261105`）

使用者截圖首頁「把每個孩子 放在心上」：「幫我調整一下照片跟文字的位子，以及照片幫我換一張」，之後又給一份新的介紹文字，問要濃縮還是縮小字，看過濃縮版再要求改寫。比稿 `design/home-about-directions-20261105`（代理正式站，`?layout=a|b|c&photo=p1…p6`）選 A 對齊修正＋候選 4。規則見 DESIGN.md「關於常春藤：單張圓角照片」底下的 11-05 補充。

- `studio.css`／`AboutSection.vue`：照片從標題那列跨到內文末行、撐滿後 `object-fit:cover`（`contain:size`，最高 52vw），左欄收到內文寬、欄距收成 5vw；有 SINCE 小標時 `.has-since` 從第 2 列起；`sizes` 照實際畫出的寬改寫。1440 照片 606×404 → 680×422，頂對標題字面頂、底對末行字面底（差 3–4px）。
- 照片：`home-about` 母檔換成 115 招生照片「戶外活動5」（1477×1108，保留 4:3），`optimize-site-images.py --only home-about`，舊雜湊 5 檔 git rm；fixture／overlay 基準的替代文字改「穿著園服的孩子們在操場草地上笑著朝鏡頭跑過來」；後台內建圖名稱、焦點預覽（手機 3:2＋電腦窄螢幕接近正方）與說明改寫。
- 內文：使用者的四段約 600 字先濃縮成三段，使用者再要「不一定要是我們學校真正的特色」，改寫成給家長讀的三段約 240 字（`public-copy.ts` `ABOUT_BODY_FACTS`；手機摘要＝「民國 86 年…現在是五所幼兒園。」）；兩個單元測試的摘要期望值同步。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 112 檔 1371 項全過；admin `editVersionsUx`／`pageCopyFields`／`bugfixRegressions` 102 項過、`vue-tsc` 無錯；後端獨立測試庫 `test_media_slots.py`＋`test_about_page_content.py` 48 項過；fixture dev server 用 Playwright 量 1920／1440／1280／1101／1024／901／390／320：沒有橫向捲動，1440 DPR2 選母檔、390 DPR3 選 1200w，數字與「年」不再斷行。
- **stack e2e**：rebase 到 c4a53ce3 後重新 `npm ci`、`e2e:build`，整套 169 項全過（7.1 分鐘）；rebase 後 web 1499、admin 102、後端 48 項重跑也全過。
- **沒跑**：axe、iOS 實機。

## 2026-11-05 前台流暢度第一批：頁首 :has 改 class、@property 集中（`claude/kind-sagan-61hcdh`）

使用者要「優化前台流暢度」。先在 production build（fixture）量各頁：手機 390、CPU 4×、觸控捲動，桌機 1440。量的是捲動畫格、長任務、Long Animation Frame 腳本歸因（sourcemap 對回原始碼）與靜止時的背景工作，再分 8 個區塊讀碼找原因。這一批是全站共用、已驗證的三項，使用者要求先推 main；各頁的修正（拍立得、五校、特色教學、30 週年等）另批。規則見 DESIGN.md 頂部。

- **頁首 `body:has(...)` 改成 header 自己的 class**（`studio.css`、`SiteHeader.vue`、`pages/index.vue`、`pages/preview.vue`）：117 條 `body:has(.studio-hero) X`／`body:has(:is(.studio-hero,.is-pill-nav)) X` 改寫成 `body .is-hero-page X`、`body :is(.is-hero-page,.is-pill-nav) X`；目標是 header 本身時寫成 `body .header.is-hero-page…`。特異度逐條相同。SiteHeader 新增 `hero` prop，首頁與 `/preview` 的首頁預覽傳入。`--hero-line` 只有 `.header-top` 讀，定義從 body 搬到 header。原本 body 內任何節點插入或移除，Blink 都要重新判定 body 的 `:has`，整頁重算 630–820 個元素（五校換校、週年頁換年份、入學蓋章、環境頁圓點、拍立得取色、選單開合、表單互動都被放大），改後 1 個。
- **首頁六個 `@property` 搬到 `studio.css`**（原在 `CampusBoard.vue`、`HomeNewsTransition.vue`、`pages/index.vue`）：其他頁的頁首校徽、頁尾品牌、預約鈕是 NuxtLink，會預取首頁與 /visit，Vite 把那些 CSS 掛進目前頁；載入後才註冊新屬性，整頁重算一次（/admission 載入後約 2.5 秒、826 個元素、手機 4× 約 84ms）。實測任何新 `@property` 註冊都會整頁重算，一般樣式表不會。
- **新增 `utils/decoded-bitmap.ts`**：canvas／WebGL 用的圖改成 fetch→blob→createImageBitmap，在 worker 解碼；失敗回 null，讓呼叫端退回 `<img>`。這一批還沒有呼叫端，下一批的拍立得、五校速寫、週年頁貼圖會接上。
- **驗證**（Node 22）：
  - 頁首 computed style：1440／1000／390 三種寬度 × 首頁、/about、/admission、/curriculum、/anniversary、/environment、/news、/visit、404，各量頂端、捲過 600px、選單打開、鍵盤焦點四種狀態，header 內所有元素（含偽元素）的全部屬性逐一比對，共 10,690,018 個值，0 差異。
  - 在 main 裡插入再移除一個 span 的重算元素數：首頁 783→1、/about 628→1、/admission 822→1、/environment 782→1、/anniversary 788→1、/news 214→1、/visit 218→1。
  - web `typecheck` 通過。新增 `smoothness-20261105.spec.ts`（禁止 body／html 的 `:has` 接後代選擇器、`@property` 只准寫在 studio.css）、`decoded-bitmap.spec.ts`，連同受影響的測試都過。PR #61 的 CI（web、admin、後端三組、E2E）全綠。
- **沒驗**：`/preview` 要後台登入，本機沒量到預覽首頁的頁首（改法同樣是傳 `hero`）。iOS 實機也沒驗。

## 2026-11-05 頁尾底色改 #21543F（`feature/footer-green-21543f-20261105`）

使用者問頁尾的綠可以換成什麼，「只考慮綠色」；看過兩輪比稿與其他網站的綠色頁尾參考後，指定 `#21543F`（Tulane University 頁尾的綠）。

- `web/app/assets/css/tokens.css` 第 6 節 `--ivy-footer-bg` `#094328` → `#21543F`（`oklch(40.4% .066 164)`），白字對比 11.4 → 8.73。白字、白 30% 分隔線、頂端 2px 黃銅線、字級都沿用 11-04，`SiteFooter.vue` 只改註解。
- 比稿在 Desktop 工作區 `design/footer-colour-directions-20261105/`（第一輪 N1–N6 非綠色、第二輪 G1–G9 綠色；本機代理正式站＋`?fc=` 切換），參考圖板在 `output/footer-green-refs-20261105/`（實際量 141 站頁尾，第三方截圖不進版控）。規則記在 DESIGN.md 最上方。

## 2026-11-05 admin 開發依賴：glob 14、minimatch 11（`fix/deps-admin-20261105`）

上一段升級推上去後，GitHub 重新掃描多出 minimatch 的新警示（GHSA-g3hv-75wg-m249，`>=7 <11.0.1`，10-30 公布）：#183 在 `admin/package-lock.json`（開發依賴、沒被自動略過），#184 在 `versions/` 舊快照。web 已經是 11.0.4（隨 glob 14 帶進來），不受影響。

- admin 的 glob 13.0.6 與 minimatch 10.2.6 都來自 `@vue/test-utils` → `js-beautify` → `editorconfig`，上游都還沒升。`admin/package.json` 新增 `overrides`：`js-beautify` 的 `glob ^14.0.3`、`editorconfig` 的 `minimatch ^11.0.4`。editorconfig 只用 `Minimatch` 類別、`escape()` 與 `matchBase`／`dot` 選項，11 版都在；11 版拿掉的是 `makeRe`。順帶解掉 GitHub 已自動略過的 #1 glob。
- 驗證：`npm audit`（含開發依賴）0 個漏洞；admin typecheck、`vite build` 通過。全套單元測試跑兩次，系統負載 15–53（Spotlight 索引）時各有 7、2 項逾時類失敗、兩次是不同檔案，五個失敗檔單獨重跑 142 項全過；正式數字以 CI 的 Frontend (admin) 為準。

## 2026-11-05 依賴升級：Dependabot 三則警示（`fix/deps-audit-20261105`）

推 main 時 GitHub 提示預設分支有漏洞，使用者要「幫我升級」。當時 open 的 Dependabot 警示只有三則（`versions/` 舊快照與 admin 開發依賴的已被略過）：

- **#181 glob（中，web）**：`>=9 <=14.0.1`，修正版 14.0.2。`@vercel/nft` 要 `^13`、`archiver-utils` 要 `^10`，上游都還沒升，`web/package.json` 的 `overrides` 只對這兩個上游指定 `glob ^14.0.3`（不用全域覆寫，免得以後有人要 glob 7 時被強升）。glob 14 只換了 minimatch 11、path-scurry 3，API 不變；lock 少了 glob 10 那一串子依賴。用 `npx npm@11.6.2 install`（npm 10 會撞 arborist `edgesOut`，見 10-27）。
- **#3 pytest（中，backend 開發依賴）**：`<9.0.3`。`pytest>=9.0.3,<10`（鎖 9.2.0），pytest-asyncio 0.23 不支援 pytest 9，一起升 `>=1.3,<2`（鎖 1.4.1.post1），pytest-split 0.10 也卡 `<9`，升 0.11。pytest-asyncio 1.x 要明寫 `asyncio_default_fixture_loop_scope = "function"`（與 0.23 每個測試各自一個 event loop 相同）。
- **#180 deepmerge（低，web）**：`>=4.2.0 <=4.3.1`，**沒有修正版**（4.3.1 就是最新）。只有 `@rollup/plugin-node-resolve`（nitropack 建置時合併外掛選項）用，輸入是我們自己的設定，正式伺服器執行時不載入。沒改；`npm audit --omit=dev` 剩的 7 則 low 全是這一條往上傳遞。
- **驗證**：web typecheck、web 單元 112 檔 1372 全過，`nuxt build` 成功且 `.output/server/index.mjs` 啟動後 `/`、`/visit`、`/about` 都 200；後端全套（獨立測試庫 `ivy_website_deps1105_test`，跑完已刪）4734 passed、1 skipped，加 `-W error::pytest.PytestDeprecationWarning` 也沒有任何一條；`--splits 3 --group 1` 收集正常。沒跑 admin 與 stack e2e（兩者都沒改）。

## 2026-11-05 孩子的一天小字改英文（`feature/day-cards-20261105`）

使用者截圖首頁「常春藤的一天」：「孩子的一天幫我改成英文」，同時要「多加兩張卡片，看看插在哪」。

- `public-copy.ts` 新增 `dayEyebrow`：後台兩欄都是原文時，大標下的小字只留「A DAY AT IVY」；`DayExperience.vue` 只剩英文時加 `.is-en`，`styles.css` 讓英文沿用整行眉標字級。`public-copy.spec.ts` 補測園方改過任一欄的情況。
- 新卡片是正式站後台內容，不在程式裡：建議插在 09:10 與 11:40 之間（10:00 美語時光，外師戶外課照）、14:20 與 16:30 之間（15:30 一起創作，聖誕大紙板彩繪照），時段取自官網一日流程的「多元課程」與「藝術共創／感覺統合」。正方形照片與文案在 Desktop checkout 的 `output/day-cards-20261105/`（未進版控），要在後台「孩子的一天 → 時刻卡」新增後發布。
- 規則見 DESIGN.md 頂部。

## 2026-11-05 預約頁迎賓區版面比例（`fix/visit-hero-ratio-20261105`）

使用者截圖預約頁第一步迎賓區：「版面比例 幫我調整一下」。標題和照片中間空太多、照片偏小。

- `visit-booking.css`：文字與照片欄 `1.05fr : 1fr` → `5fr : 7fr`，欄距上限 96 → 64px，大標上限 4.25 → 4.75rem（矮視窗 3.5 → 4rem），色帶上下內距收一點吸收照片變高。1440×900 標題與照片間距約 391 → 220px，照片 582×291 → 709×355，選校卡上緣仍在第一屏（露 75px）。
- `VisitForm.vue`：歡迎照 `sizes` 照實際寬度改寫。
- 規則見 DESIGN.md 頂部。

## 2026-11-05 頁尾退回原版（`fix/footer-revert-20261105`）

11-04 TA 快修（`f6643bbd`）在頁尾每校加了一行地址連 Google 地圖、標題改「各校地址與電話」。上線後使用者截圖頁尾：「這邊太長了 幫我退回上一版」。

- `SiteFooter.vue` 還原成 `a9b9e54a` 的版本（一校一列：校名、區域、電話；沒有地址列、電話圖示、`aria-labelledby`）。
- `public-copy.ts` 的 `withTaFacts` 拿掉頁尾標題替換，標題照舊「我們的大家庭」；`public-copy.spec.ts`、`media-slots.spec.ts` 跟著改。同一批的其他改動（分班工具、常見問題、首頁文字、預約頁、特色教學、環境頁）不動。
- DESIGN.md 頂部「前台 TA 檢視快修」的頁尾那條改成「維持原版」。

## 2026-11-04 前台 TA 檢視：不需園方資料的快修（`feature/ta-quick-fixes-20261104`）

使用者看完前台 TA（目標家長）檢視（私人 Artifact `74KNJ2Si4f2DGpFm59XyUW`；原始結果、截圖與腳本在 Desktop checkout 的 `output/ta-review-20261104/`，未進版控）後要「不需園方資料、現在就能動手的這些都先做」。清單 12 條：T01（首頁與 /news 唯一一則是標題「讚」、分類 test 的測試消息）是正式站後台內容，要在後台「各校消息與活動」→ 義華校把那則移除後發布，**不在程式裡**；其餘 11 條如下。規則見 DESIGN.md 頂部「前台 TA 檢視快修」。

- **T07 首頁五校卡**：沒有 LINE 的校區不再顯示「LINE · 待園方提供」（`CampusBoard.vue`），整列沒有社群就不出現；拿掉用不到的 `.social-row span` 樣式。
- **T02 分班工具**（`admission-classes.ts`、`AdmissionContent.vue`）：還沒到幼幼班的孩子，已滿 2 歲說「已經滿 2 歲，有名額就可以來上學」，未滿說滿 2 歲那天；另列「照生日分班，116 學年度讀幼幼班」與「116 學年度以前先來上學，編在哪一班，參觀時和校區確認」。原本說「2027 年 8 月起可以開始讀幼幼班」，今天已滿 2 歲的家長會以為現在不收。印章不再寫「預計入學」；320 寬答案句與生日欄被撐出卡片的問題一併修（`.ap-fields` 改 `minmax(0,1fr)`）。
- **T14／T15／T38 入學頁常見問題**（`admission-faq.ts`）：轉園與學期中入學合成第一題、預設打開、題下列各校電話；`#faq-midterm` 舊連結落到這題；目錄提示改「轉園、補助、退費等 N 題」；「幾歲可以入學」改滿 2 歲有名額就能入學；「怎麼預約參觀」與流程第 1 格（fixture）不寫死哪幾校能線上預約；新增「阿公阿嬤或保母可以來接嗎？」。
- **T12／T13 首頁文字**（`public-copy.ts` 的 `withTaFacts`，原文一字不差才換）：關於段第一句改成「1997 年，第一間常春藤在高雄義華路成立，現在有義華、明華、崇德、國際、仁武五所幼兒園。」並分三段（`AboutSection.vue` 支援換行分段，`utils/about-copy.ts`）；孩子的一天背面五則從「參觀時再問」改成站上已有的事實，下雨天那則照舊。
- **T23 頁尾**（`SiteFooter.vue`）：每校加一行完整地址連 Google 地圖、電話前加圖示；校區清單標題改「各校地址與電話」（`withTaFacts`），並加 `aria-labelledby`。
- **T24 預約頁**（`VisitForm.vue`、`visit-booking.css`）：義華卡在「可線上預約」旁也放撥號；選校卡地址 12→14px；五張卡校名在 1440／1024／961 寬對齊；第二步地址連 Google 地圖。桌機色帶壓矮沒做（要使用者決定）。
- **T34／T37 環境頁、特色教學**（fixture，同步後台初稿 `curriculumPageDraft.ts`、`environmentPageDraft.ts` 與 `overlay-baseline-20260925.json`，環境頁兩份渲染快照 `-u`）：年段卡改家長視角、「螺旋式課程」改「一年一年學」、統整課程解釋奧福與感統；環境頁拿掉「贏在人生的起跑點」「快速戒除尿布」。
- **審查**：程式正確性、文案事實與規則、UI 與無障礙三份審查加逐條反證（30 條、推翻 2 條），修了 320 寬分班答案被切、頁尾地址蓋到電話下緣、義華卡校名高 30px 與撥號膠囊蓋到金色膠囊、地址只剩「號」換行、第二步地圖連結太小、讀屏「今年在這一格」、學期中編班說法的範圍、「開學前三天」歧義、拍立得「每天有」改「常做」等。
- **驗證**：`npm --prefix web run typecheck`、`npm --prefix admin run typecheck` 通過；web 全套 112 檔 1371 項、admin 167 檔 3216 項（1 skipped）全過；後端讀 fixture 的 10 支（content_initialize、curriculum／environment／about／admission 內容、media_slots、home_news、publishing_workflow、campus_testimonials、site_structure）273 項過（自己的測試庫 `ivy_website_taqf_test`）。本機 nuxt dev 接正式站公開 API（只發 GET）用 Playwright 斷言 54 項全過：桌機 1440、手機 390，320 寬分班工具三種生日不被切掉，1440／1024／961 寬五張選校卡校名對齊，頁尾電話下緣用 elementFromPoint 點到的是電話。
- **沒跑**：後端全套、stack／公開 e2e（grep 過 `tests/` 沒有依賴改動的字；`editor-live-preview` 用校名篩頁尾列，新地址不含他校校名）、`contract:check`（沒動 API 與型別契約）、iOS／Android 實機與瀏覽器字級放大。字型：常見問題題目與頁尾標題是內文字型；特色教學新小標只用該頁字表已有的字；分班工具答案句只在輸入生日後出現，沒有重切 LINE Seed。
- **沒做／待決定**：預約頁桌機色帶壓矮；已滿 2 歲時大印章仍是「116 學年度 幼幼班」（視覺取捨）；首屏副文、主選單加「五所校園」、年段配圖（都挑戰既有定案）；T38「（使用一個月）」與新生準備改名、學期中滿 2 歲的實際編班（待園方）；後台編輯欄位與草稿預覽仍是原文（`withTaFacts` 只換一字不差的原文）。沒有 `versions/` 快照（sparse worktree，改動都在 git）。

## 2026-11-04 環境頁首屏：彩虹疊疊樂換成赤陶拱積木，修 901–1100 目次蓋到照片（`feature/env-hero-arch-20261104`）

使用者截圖 /environment 首屏的彩虹疊疊樂要「換個框」；比稿三輪 A–H（`design/environment-hero-frame-directions-20261104/`，Desktop checkout、未進版控）選 A。規則見 DESIGN.md「環境頁首屏換成赤陶拱積木」。

- `EnvironmentContent.vue` 五層 `.renv-rb` 換成 `.renv-arch`：赤陶拱（邊 20px，900 以下 14px）中間開拱窗放照片，窗頂露出一道赤陶側面，後面錯開 26px（900 以下 13px）墊一塊同形芥末拱。
- **站在地上**：901 以上 `.renv-hero-fig` 是 `container-type: size`（不撐高），拱貼右下角，正面底緣和四塊目次的底緣切齊、拱頂最高到大標頂。1440 寬照片 320×419 → 454×578；390 寬 250×312 → 317×403。
- **修版面 bug**：目次積木桌機是固定寬（最寬一列 502px），901–1100 兩欄時字欄比它窄，「04 五所校園」「02 校園環境」蓋到首屏照片（量測 901／960／1024／1100 都重疊）。1180 以下目次改用手機的六欄排法縮到字欄寬，901–1180 照片欄收到 46%。
- `ENVIRONMENT_HERO_ASPECT` 3/4 → 4/5（實際拱窗約 0.785），`environmentHeroSizes` 改 `(max-width: 900px) calc((100vw - 74px) * f), 480f px`（內建照片 1258px）；後台首屏照片的裁切預覽改 4:5、說明改「赤陶拱積木的拱窗」。
- 測試：`environment.spec.ts` 改寫首屏照片那條、加「站在地上」與「901–1180 目次縮放」兩條；`environment-page-overlay.spec.ts` 換照片的 sizes；admin `environmentPageDraft.test.ts` 預覽比例；`environment-render.spec.ts` 快照 `-u`（只差首屏那段）。
- **驗證**：`npm --prefix web run typecheck`、`npm --prefix admin run typecheck` 通過；web 全套 111 檔 1363 項、admin 167 檔 3216 項（1 skipped）全過；fixture dev server 用 Playwright 量 1440／1280／1181／1180／1100／1024／960／901／768／390／360：都沒有橫向捲動、目次與拱（含芥末墊塊）不重疊、901 以上拱底與目次底差 0、主控台沒有錯誤；axe（wcag2a／2aa／21aa／22aa）首屏 1440／1024／390 沒有違規；`page-copy-stress.cjs /environment` 目次章名 6 字在五個寬度都塞得下（另有 5 條「找不到 .renv-lede 等」是 fixture 內容沒有那些欄位，和這次無關）。
- **沒跑**：stack e2e（視覺基準只有後台頁，不含環境頁；a11y／hydration／keyboard 會走 /environment）、iOS／Android 實機（`container-type: size` 是 Safari 16 起）；沒有 `versions/` 快照（sparse worktree，改動都在 git）。

## 2026-11-04 頁尾改賽車綠底＋白字＋黃銅上緣、字級放大（`feature/footer-olive-20261104`）

使用者先指定頁尾 RGB 98 121 78＋白字＋文字大一點，看過後保留字級與白字、底色另外比稿：第一輪十個深綠選 E 森林綠，第二輪以 E 延伸十色 × 三種收尾，定案 E4 賽車綠＋金色上緣。規則見 DESIGN.md「頁尾賽車綠底＋白字＋黃銅上緣、字級升一階」；比稿在 Desktop 工作區 `design/footer-dark-green-directions-20261104/`（`index.html` 第二輪、`round1.html` 第一輪）。

- `tokens.css` 第 6 節：`--ivy-footer-bg` `oklch(92% .038 150)` → `#094328`、`--ivy-footer-text` `--green` → `#fff`、`--ivy-footer-line` `--line` → 白 30%、新增 `--ivy-footer-edge` 黃銅 `oklch(78% .075 85)`；`SiteFooter.vue` 頂端 2px 黃銅線。白字對比 11.4:1。
- 字級各升一階：連結／校名／電話／標語 16px、區域 14px、「我們的大家庭」18px、版權列 14px、英文副標 13px（≤400px 12px）、手機品牌名 20px。`docs/brand/brand-guidelines.md` 頁尾列同步改。
- 比稿時在 dev server 用的切換列（`web/app/plugins/zz-footer-compare.client.ts`，只在 nuxt dev 載入）定案後已刪除。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 111 檔 1361 項全過；fixture dev server 用 Playwright 量九頁（首頁、關於、入學、30 週年、特色教學、環境、最新消息、預約、/privacy 的 404 頁）桌機 1440 與手機 390：頁尾底色都是 `rgb(9, 67, 40)`、頂端 2px 黃銅線、頁尾頂端沒有被其他區塊蓋住（elementFromPoint）；字級與白字的量測同上一版，1440／1000／390／320 無橫向溢出，英文副標 320–1440 都是一行。
- **沒跑**：stack e2e（視覺基準只拍後台）、後端測試（沒動 fixture）、iOS 實機。

## 2026-11-04 換三張照片：五件事閱讀、五件事結尾寬幅、環境頁保育主照片（`feature/chongde-fb-reading-20261104`）

使用者看過崇德＋國際校 FB 相片盤點（3343＋4307 張）後先換閱讀這張，接著指定換掉五件事結尾的放風箏與環境頁保育主照片（絲瓜棚）。規則見 DESIGN.md「五件事閱讀素養換崇德校 FB 粉專照片」「五件事結尾寬幅與保育主照片換園方雲端原檔」。

- `cur-daily-reading` ← 崇德校圖書室，三個孩子坐在坐墊上各自看繪本（2025-07-03 貼文，FB 原圖 1280×960，母檔置中裁 8:5 → 1280×800，WebP q88）；取代 1200×816 的兩個女孩看繪本。
- `cur-kite`（代號沿用）← 園方雲端「20241213 STEAM人造雪／IMG_9510」：三個孩子坐在人造雪堆旁笑開（4759×3188 置中裁 16:9 → 2000×1125）；焦點 `24% 50%` → `50% 50%`。同批 IMG_9249 構圖更好但左上有孩子戴口罩、右邊女孩鞋子印彩虹小馬，沒用。
- `env-care-teacher` ← 園方雲端「20260123 外師戶外課／2026戶外外師課-9164」：外師蹲在拿球棒的男孩身邊替他加油（6090×4060，從 y=500 裁 2.2:1 → 2640×1200）；取代 1477×671 的絲瓜棚（桌機 Retina 只有 0.56 倍）。**男孩衛衣原本印史努比與 WORLD FAMOUS，使用者同意後修成素面**（OpenCV，只修印花筆畫，球棒與手貼回原像素，腳本在 session scratchpad `tools/retouch_print.py`）。同一堂課 8964（老師扶著揮棒）放進桌機 2.75:1 會切掉老師頭頂與球棒，沒用。
- `optimize-site-images.py --only cur-daily-reading cur-kite env-care-teacher`，16 個舊雜湊檔 `git rm`；三段替代文字改寫；`environment-page-overlay.spec.ts` 跟著改替代文字、環境頁兩份渲染快照 `-u` 更新（只差替代文字與 srcset）；後台環境頁「幼兒保育照片」的內建照片說明與焦點提示改寫。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 110 檔 1351 項全過；admin `environmentPage*` 2 檔 44 項過；fixture dev server 用 Playwright 截 1440（DPR2）／390（DPR3）：閱讀卡桌機 800w／手機 1200w，寬幅桌機 2000w／手機 1200w（4:3 三個孩子都在），保育主照片桌機 2640w（2.75:1 老師與孩子都在、頭沒切）／手機 1200w。
- **沒跑**：stack e2e（含視覺基準）、後端測試（沒動 fixture 與檔名）、iOS 實機；沒有 `versions/` 快照（sparse worktree，改動都在 git）。原圖在 session scratchpad。

## 2026-11-04 資安強化：公開頁加上 script-src CSP（`fix/security-hardening-20261104`）

使用者要「提升專案的資安」。10-27 稽核之後後端幾乎沒有新改動，這輪改看公開 repo、CI 供應鏈、正式站設定與依賴，並補上延後已久的公開頁腳本 CSP（稽核 `shared-origin-no-script-csp`）。

- **為什麼**：後台與公開站同源、session cookie 是 `Path=/`，公開頁（含編輯看草稿的 `/preview`）只要被注入一段腳本，就能同源呼叫後台 API。正式站原本的公開頁 CSP 只有 frame-ancestors／base-uri／object-src；實測在正式站注入 inline script、`onerror` 事件屬性、外站腳本三種都會執行。
- **做法**（`web/server/utils/script-csp.ts`、`server/plugins/security-headers.ts`）：公開頁 CSP 改成 `script-src 'self' https://challenges.cloudflare.com 'sha256-…'; script-src-attr 'none'; form-action 'self'` 加原本三條。SSR 頁面在 `render:html` 依最後送出的 HTML 逐支算 inline script 雜湊（Nuxt 的 importmap、`window.__NUXT__` 設定、`useHead` 放的幾支）；用戶端換頁時 head 管理器會再插入的 script（`motion-layout`、首頁布幕、30 週年開場閘門）本文集中到 `app/utils/inline-scripts.ts`，雜湊事先放進每一頁。不用 nonce（日後加 HTML 快取也不會對不上）、不用 `strict-dynamic`（會讓 `'self'` 失效）。`application/json`／`ld+json` 資料區塊不算。nuxt dev 不收 script-src。style-src 不收。
- **順手**：拿掉 Nuxt renderer 固定送的 `x-powered-by: Nuxt`；後端開發依賴 werkzeug 3.1.8 → 3.1.9（PYSEC-2026-4312，只有 moto 用，不進正式映像）。
- **追加（同日、部署後）**：開 Dependabot 告警後補升 Mako 1.4.1 → 1.4.3（GHSA-5639-2j2p-m4mx，只影響 Windows 的 `TemplateLookup`，alembic 產 migration 範本才用；pip-audit 沒抓到）。本機完整 `alembic upgrade head` 與 migration 相關測試 7 項通過。
- **防呆**：`web/tests/script-csp.spec.ts` 掃 `app/` 與 `nuxt.config.ts`，`useHead` 的 script 本文不是登記過的常數就失敗（沒登記的 inline script SSR 那次會動，用戶端換頁插入時才被擋，最容易漏）；新增 stack e2e `tests/stack/public-csp.spec.ts`：11 頁帶 script-src 且沒有違規、用戶端換頁沒有違規、注入腳本三種都被擋。三支原始碼比對的舊測試改讀 `inline-scripts.ts`。
- **GitHub（已直接開）**：公開 repo 原本祕密掃描、推送防護、Dependabot 告警、私下回報漏洞都是關的，四項已開（都可關回）。git 歷史 1,893 個 commit 用規則掃過，只有測試用假密碼，沒有真金鑰或個資。
- **驗證**：`npm --prefix web run typecheck` 通過；web 全套 111 檔 1361 項全過；production build 用 Playwright 對桌機與手機各 11 頁＋用戶端換頁（/about → /anniversary → / → /news → /visit）收 `securitypolicyviolation`：0 筆、hydration 正常、錯誤頁也帶雜湊版 CSP；反向對照在同一份 build 注入三種腳本都被擋、在正式站都會執行。
- **stack e2e**：本機 `e2e:build`＋整套 156 項全過（含 `editor-live-preview` 後台嵌 /preview，負載約 23 時 8.3 分）；新加的 `public-csp.spec.ts` 14 項全過。後端用獨立測試庫跑用到 moto 的 `test_media_s3.py`／`test_secfix_media.py` 29 項全過。
- **沒跑**：iOS／Android 實機（CSP 雜湊與 importmap 是 CSP2／Safari 16.4 起的標準功能，未實測）；Turnstile 正式站沒設 key，載入路徑只驗到 CSP 字串含 `https://challenges.cloudflare.com`；後端全套（只改開發依賴，跑了用到 moto 的測試檔）。

## 2026-11-03 關於頁首屏：一張 3:2 卡紙、照片換成校外教學（`feature/about-hero-photo-20261103`）

使用者要調整 /about 首屏兩張卡紙的照片與框；比稿 A／B／C（`design/about-hero-photo-directions-20261103/`，Desktop checkout、未進版控）選 B，並要換照片。規則見 DESIGN.md「關於頁首屏：一張 3:2 卡紙」。

- `AboutContent.vue` 拿掉後排小卡（`about-curious` 只剩預約頁用）；`about.css` 首屏卡紙改 3:2、轉 `-1.5deg`、框 16px（900px 以下 10px）、左上受光淡漸層、照片邊 1px 細線、兩層陰影（新 token `--abh-shadow-lift`）；內文卡紙不動。
- `about-hero` 換成園方雲端「20250529 中都濕地校外教學」06（Canon 6085×4057 → 2000×1333 WebP q90）：兩個女孩回頭笑、老師在旁邊；`optimize-site-images.py --only about-hero`，4 個舊雜湊檔 `git rm`；替代文字改寫。
- `ABOUT_HERO_SIZES` 改 `(max-width: 900px) calc(100vw - 68px), 560px`（母檔與框同比例，照框寬寫）。
- 官網內容對應不再讀 `hero_back_photo`；後台「關於常春藤頁」拿掉「首屏後排照片」欄，首屏裁切預覽改 3:2。後端欄位保留、沒有 migration。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 110 檔 1351 項全過；admin `aboutPage`／`editorSectionFields` 兩檔 52 項過、`vue-tsc` 無錯；fixture dev server 用 Playwright 量 1920／1440／1100／901／900／390／320：首屏一張卡紙、沒有橫向捲動，1440 照片 545px 選 1200w、390（DPR3）322px 選 1200w，`<img>` 與預載的 sizes 一致。
- **stack**：本機 `e2e:build`＋整套 156 項，155 過；`media.spec`（首頁「關於常春藤」選素材後發布，跟這次無關）整套連跑時首頁仍是舊照，單獨重跑通過，是已知的時序問題。rebase 到首頁換照（`83d1aaf8`）後重新 build，`a11y`／`editor-live-preview`／`media` 三組 45 項全過，web 全套與後台關於頁測試也重跑過。
- **沒跑**：axe（本機沒裝，stack 的 a11y 已過）、後端測試（沒動後端與 fixture）、iOS 實機；沒有 `versions/` 快照（sparse worktree，改動都在 git）。原圖在 session scratchpad。

## 2026-11-03 首頁「關於常春藤」照片換成孩子讀繪本（`feature/home-about-photo-20261103`）

使用者指定換掉首頁「把每個孩子 放在心上」區塊的創辦人與孩子合照，想用更適合介紹常春藤的照片。規則見 DESIGN.md「關於常春藤：單張圓角照片」底下的 11-03 補充。

- 來源：園方雲端「未分類素材區／照片／20240423 故事車」`P1133699.JPG`（Panasonic GH5 5184×3888、無 GPS）。從兩個素材庫挑 8 張排成首頁實際 3:2 圓角裁切的對照板（`output/home-about-photo-20261103/board.jpg`，gitignored），使用者選 A：四個穿園服的孩子坐在花園草地上讀繪本。
- 新增代號 `home-about`（母檔 1800×1200 q88，取原圖靠下的 3:2、少帶到圍欄外的機車），跑 `scripts/optimize-site-images.py --only home-about`。`about-together` 檔案不動：`/about` 期許章小窗、後台關於頁內建圖還在用它。
- `site-fixture.json` 的 `home.about.photos[0]` 改 `home-about`、替代文字「穿著園服的孩子們坐在花園草地上，低頭讀繪本」；`web/tests/fixtures/overlay-baseline-20260925.json` 同步；後台「首頁 → 關於常春藤」的內建圖預覽、說明與替代文字範例改成新照片。
- 正式站 `/api/published-site` 的 `home.about.photos` 沒有後台上傳的照片（仍是 fixture 的 `about-together`），部署後直接生效，不用進後台改。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 110 檔 1351 項全過（先紅 2 項＝overlay 基準，同步後過）；admin `editVersionsUx`／`pageCopyFields`／`aboutPage` 85 項過；後端用獨立測試庫跑 `test_media_slots.py` 21 項、讀 fixture 的另 9 檔 252 項全過；fixture dev server 用 Playwright 看 1440（DPR2，載 1600w）與 390（DPR3，載 1200w），替代文字正確。
- **stack e2e**：本機 156 項 155 過；`admissions-flow.spec.ts:184`（390px 五校比較）在負載 30 時骨架 10 秒內沒消失，單獨重跑該檔 4 項全過。視覺基準只拍後台頁面，不含首頁這區。
- **沒跑**：iOS 實機。

## 2026-11-03 特色教學換三張明華校 FB 粉專照片（`feature/minghua-fb-photos-20261103`）

使用者看過明華粉專相片盤點（742 張）後挑三張。規則見 DESIGN.md「特色教學換明華校 FB 粉專照片」。

- 首屏 `cur-hero` ← 彩虹傘下跑出來的女孩（2026-04-01 貼文，2048×1152）；`curriculum.css` 首屏焦點桌機改 `45% 45%`、拿掉 1100 以下的 `62%`（那是為了舊照合十的手），900 以下 4:3 照舊 `80%`（女孩和右邊男孩都在框內）；`CURRICULUM_HERO_SIZES` 照新比例改成 `(max-width: 900px) calc((100vw - 40px) * 1.34), 1070px`。
- 自主學習 `cur-autonomy` ← 外師科學課男孩用滴管（2024-09-28，2048×1365 置中裁 4:3 → 1820×1365），取代上午才換的 1477px 青蛙天平。
- 五件事教具操作 `cur-daily-materials` ← 孩子圍著老師自製的雷射光木框（2025-01-09，2048×1382 置中裁 8:5 → 2048×1280），取代 NAS 積木照。
- 母檔 WebP q88；`optimize-site-images.py --only cur-hero cur-autonomy cur-daily-materials`，13 個舊雜湊檔 `git rm`；三段替代文字改寫；署名在正式站本來就隱藏，不用改。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 110 檔 1351 項全過；admin `curriculumPage`／`pageCopyFields` 2 檔 52 項過；fixture dev server 用 Playwright 截 1440（DPR2）／1024（DPR2）／390（DPR3）：首屏女孩置中、手機 4:3 兩個孩子都在框內，桌機選到 2048 母檔、手機選 1600w。
- **沒跑**：stack e2e（含視覺基準）、後端 `test_media_slots.py`（沒動 fixture 與檔名）、iOS 實機；沒有 `versions/` 快照（sparse worktree，改動都在 git）。原圖在 session scratchpad。

## 2026-11-03 關於頁首屏大標：字距、字級、介紹段落同寬（`feature/about-title-20261103`）

使用者覺得 /about「從一間幼兒園 長成五所校園」排版怪。比稿 A／B／C 後選 A，規則見 DESIGN.md「關於頁首屏大標」。

- `about.css`：`.abh h1` 加字距 `.02em`、桌機上限 `3.75rem`→`4.25rem`（1440 寬 60→66.6px）、900px 以下 `8.4vw`/`2.5rem`→`10.5vw`/`2.75rem`（390 寬 32.8→41px）；`.abh-hero-text` 改 `width:fit-content`（保底 `min(100%,22.5rem)`）、`.abh-lede` 加 `contain:inline-size`，介紹段落跟大標同寬（1440 寬 504→407px）。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 110 檔 1351 項全過；fixture dev server 用 Playwright 量 1680／1440／1280／1100／960／901／900／768／390／320：大標兩行、沒有溢出與橫向捲動，桌機文字欄等於大標寬（1100 以下由 22.5rem 保底）；把標題換成「關於我們」時段落維持 360px、換成兩行 11 字的長標題時照常在欄內折行。
- **沒跑**：stack e2e（含視覺基準）、iOS 實機；沒有 `versions/` 快照（sparse worktree，改動都在 git）。

## 2026-11-03 入學頁：收退費收進「常見問題」、新增 11 題問答（`feature/admission-ux-20261103`）

使用者要求優化入學頁 UI/UX、多新增幼兒園的問答、退費縮小或拿掉。規則見 DESIGN.md「入學頁：收退費收進常見問題、新增 11 題問答」。

- `AdmissionContent.vue`：第 5 頁「收退費辦法」換成「常見問題」三組 11 題；退費條款收成一題預設收合，補助那題（沿用 `#fees`）預設打開放津貼表與補助券；「怎麼預約參觀」列各校電話（新選填 prop `campuses`，`pages/admission.vue`、`pages/preview.vue` 傳入）；網址錨點會打開對應題目。問答文字在新檔 `utils/admission-faq.ts`。
- `admission-passport.css`：刪掉退費手風琴、收退費兩欄格線與「政府補助」小標的樣式，新增常見問題樣式；手機還沒輸入生日不顯示空白章框。
- 同日先上線的「前台字型統一」已拿掉護照明體，rebase 時入學頁字型檔一律取刪除。LINE Seed：`page-font-chars.json` 只換 `/admission` 一項後重切（68 片換新），入學頁從 12–13 片 152–182 KB 降到 9 片 69 KB。
- 入學頁搜尋描述與 llms.txt 那句改寫（`seo.ts`＋後台 `pageSeoDefaults.ts`）。
- 新測試 `web/tests/admission-faq.spec.ts`（SSR 渲染：退費收在一題、補助預設打開、題數、電話、清空後題目拿掉、新生準備清空時連結拿掉）。
- **驗證**：`npm --prefix web run typecheck` 通過；rebase 到字型統一（`0ed388ef`）之後 `npm run test:website` 110 檔 1351 項全過（本機殘留的空目錄 `public/assets/fonts/admission` 刪掉後）；後台 `siteMetaSeo`／`admissionContent` 兩檔過；fixture dev server 用 Playwright 截 1440／390、axe（WCAG 2.2 AA）常見問題區 0 違規、可點目標都 ≥44px、`#faq-refund`／`#fees` 錨點會打開題目。
- **沒跑**：stack e2e（含視覺基準）、iOS 實機；沒有 `versions/` 快照（sparse worktree，改動都在 git）。

## 2026-11-03 前台字型統一成 LINE Seed TW、標題大字拿掉逗號句號（`feature/font-unify-20261103`）

使用者看過正式站字型盤點後要「統一成首屏『在常春藤每一天都有新發現』那套」，之後再要「標題大字的句號跟逗號拿掉」。規則見 DESIGN.md 最上面兩節。

- **字型**：全站標題一律 LINE Seed TW 700（800 只留首屏「新發現」、30 週年大標），內文、小標籤、按鈕系統字。首頁「分校資訊」與五校校名、預約頁校名（明體 500）、入學護照印章與券根（明體 900）、環境頁標題與積木名稱（圓體 800）都改 LINE Seed 700；入學護照 12–14px 小標（明體 600）與環境頁內文（圓體 400）改系統字；首頁「最新消息」區塊標題（系統黑體 600）改 LINE Seed 700。
- **刪除**：分校明體三個子集、入學護照明體分片、環境頁圓體與芫荽分片（共 16.38 MB）、四支產生腳本、`admission-fonts.spec.ts`／`environment-fonts.spec.ts`、`chars-serif.txt`／`chars-environment*.txt`、`studio.css` 沒人用的 `--campus-heading`。後台缺字提示只剩 `bd`／`eb` 兩份字表。
- **LINE Seed 重切**：`page-font-chars.json` 改用本機新版畫面讀正式站發布內容重量（只送 GET），再跑 `subset-critical-fonts.py`。各頁 LINE Seed：首頁 5 片 51.5 KB、關於 8 片 55.0 KB、特色教學 6 片 56.5 KB、環境 6 片 59.1 KB、入學 9 片 68.9 KB、預約 4 片 35.5 KB、30 週年 7 片 62.8 KB。環境頁原本還要另載圓體 critical 三片約 165 KB、入學頁另載明體 critical 兩片約 109 KB，現在都不用。印章試過 800：入學頁 LINE Seed 到 15 片 113.5 KB、超過每頁 100 KB，改 700。
- **標點**：`plainTitleLine` 在官網輸出時把標題行尾的「，。」拿掉、行中間的換成空格；問號、驚嘆號、頓號、引號照留。改前正式站 31 個大標有逗號或句號。後台內容不用改，後台標題欄位說明補一句「逗號、句號官網會自動拿掉」。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 109 檔 1342 項全過（環境頁兩份渲染快照只差標點，已更新）；admin `vue-tsc` 通過、`vitest` 167 檔 3216 項過（1 skipped）；`npm --prefix web run build` 通過。fixture dev server 用 Playwright 量桌機 1440／手機 390：各頁大標都是 LINE Seed（CDP 逐字查）、大標沒有逗號句號；不再請求明體、圓體字檔。
- **e2e**：`npm run test:e2e:stack` 156 項全過（7.6 分）、`npm run test:e2e` 34 過 6 skipped；stack 的 visual 基準只有後台五張，這次沒動到。
- **沒跑**：後端測試（沒動後端與 fixture）、iOS 實機。
- **已部署**：main `0ed388ef`（run 41601326207 全綠），線上驗證見 deploy/README.md。

## 2026-11-03 特色教學：兩張寬幅照拿掉圖說、段落水彩不再被切成直線（`feature/curriculum-kite-20261103`）

使用者要求拿掉 04 五件事結尾風箏照的圖說，並指出照片下方顏料「分層怪怪的」；接著 03 美術館地板畫的圖說也拿掉。規則見 DESIGN.md「特色教學寬幅照拿掉圖說、段落水彩下緣淡出」。

- `CurriculumContent.vue`：`KITE`、`FLOOR` 拿掉 `caption` 與 `<figcaption>`；`curriculum.css` 刪掉沒用到的 `.cur-band figcaption`。
- `curriculum.css`：`.cur-sec > .cur-wash` 下方留白區 mask 淡出，修掉 04 五件事（900–1440）與 02 課程方向藝術共創（1280–1440）底部被 canvas 切出的水平直線。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 111 檔 1355 項全過；fixture dev server 用 Playwright 截 1440／1280／1100／900／390：風箏照沒有圖說、兩處切口都改成在留白區淡掉，地板畫圖說還在。
- **已部署**：main `7e450530`（run 41598380901 全綠），線上驗證見 deploy/README.md。
- **沒跑**：stack e2e（含視覺基準）、iOS 實機。

## 2026-11-03 環境頁保育主照片、特色教學「四個年段」照片換成雲端素材（`feature/care-years-photos-20261103`）

使用者指定換這兩張舊照（保育主照片是戴口罩的影片截圖、四個年段是年代久的老照片），從園方雲端兩個素材庫（「未分類素材區／照片」約 490 張、「115招生照片」44 張）挑。規則見 DESIGN.md「保育主照片與四個年段換雲端素材」。

- **環境頁保育主照片** `env-care-teacher`：115招生照片「絲瓜棚1」，老師抱著孩子在絲瓜棚前托起剛開花的小絲瓜。原檔被 LINE 壓到 1477×1108，裁成手機框比例 2.2:1（1477×671、取原圖 18%–79% 高），桌機 2.75:1 框取中段 `50% 50%`；`sizes` 手機從 `(100vw - 32px) * 1.36` 改回 `100vw - 32px`（新母檔和手機框同比例，不再溢出）。替代文字重寫；後台「內建照片」說明跟著改。
- **特色教學「從幼幼班到大班」** `cur-years`：未分類素材區「20240913 中秋節／Moon Festival (40)」（Canon 5516×3677），穿園服的老師彎腰護在綁雙馬尾的小女孩身後，母檔縮成 1800×1200（3:2 不裁）。替代文字重寫，圖說內建值改「老師陪在身後，孩子笑著往前走。」（fixture、後台預設草稿、overlay 基準一起改）。
- 母檔 q88 WebP、無 EXIF；`optimize-site-images.py --only env-care-teacher cur-years`，被取代的 10 個舊雜湊衍生檔刪除。檔名（代號）不變，正式站後台這兩格沒換過照片，部署後直接生效。
- **圖說不用改後台**（部署後更正）：正式站的特色教學頁從沒在後台發布過，走 fixture，新圖說已隨部署生效。保育主照片的圖說與便條（「鈴鼓」）前台早就不顯示、後台也不能改，沒動。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 111 檔 1355 項（環境頁兩份渲染快照只差保育主照片的尺寸、雜湊、sizes、焦點、替代文字，已更新）；admin 環境頁／特色教學三檔 61 項過（負載 41 下要放寬逾時）、`vue-tsc` 無錯；fixture dev server 用 Playwright 截桌機 1440@2x／手機 390@3x，兩張都載到新檔。
- **已知取捨**：保育主照片在桌機 Retina（框約 1240px）只有 0.6 倍像素，看得出比較軟，有原檔再換；四個年段照片老師的頭在原圖就貼頂，水彩邊緣會吃掉額頭，手機版連眼睛也蓋住、只看得到笑著的嘴，孩子完整。
- **沒跑**：stack e2e、後端測試（沒動檔名與焦點欄位，只改 fixture 圖說字串，後端沒有斷言它）、iOS 實機。

## 2026-11-03 環境頁五所校園分頁的建築上色（`feature/env-tour-colour-20261103`）

使用者要 `/environment` 第四章五校分頁「裡面的建築物上成彩色」。規則見 DESIGN.md「環境頁五所校園分頁建築上色」。

- 沿用首頁五校分頁 hover 時的淡彩層 `campus-line-art-<校>-colour`，`optimize-site-images.py` 另產透明底 `-wash`（單張 240w，12–15 KB），在 `EnvironmentContent.vue` 墊在 `-ink` 墨線底下，不用混合模式。
- 試過把淡彩和墨線合成一張：480w 要 47–76 KB，改兩層堆疊（20＋15 KB）；淡彩層 240w 放大和 480w 看不出差別。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 111 檔 1357 項全過（`campus-line-ink.spec.ts` 新增兩項；環境頁 `<main>` 快照只多五張淡彩層）；fixture dev server 用 Playwright 截桌機 1440@2 與手機 390@3：五校都載到 `-wash` 240w＋`-ink` 480w，兩層框完全重合、`mix-blend-mode` 都是 normal。
- **沒跑**：stack e2e、iOS 實機。

## 2026-11-03 特色教學四張、環境頁安全角落換成「115招生照片」（`feature/chongde-photos-20261103`）

使用者給園方共用雲端的「115招生照片」資料夾問哪些適合放前台，盤點後同意先換「解析度夠用的卡片位置」。挑片板與原檔在本機 `output/drive-115-recruit-20261103/`（不進版控）。推測是崇德校（招生影片片尾地址、操場場地），待園方確認，所以替代文字不寫校名。規則見 DESIGN.md「特色教學與環境頁換『115招生照片』」。

- **統整課程** `cur-integrated`：孩子在戶外遊具上拉吊環、爬繩梯、盪鞦韆（戶外活動6），4:5 位置 `36% 50%` → `50% 50%`。
- **多元文化** `cur-multicultural`：外師坐在教室地板上帶動物模型與圖卡，孩子圍坐（美語課程3），4:5 位置 `12% 50%` → `25% 50%`。
- **自主學習** `cur-autonomy`：兩個孩子把小青蛙放上天平比重量（自主操作課），4:3 不裁。
- **五件事・大肌肉時間** `cur-daily-motor`：足球課，三個孩子把球停進紅色圈圈（足球課程3），裁成 8:5 母檔 1477×923。
- **環境頁・安全角落設計** `env-space-corner`：Hape 遊戲室，孩子笑著爬過軟墊積木（Hape Playroom3）。原本的球池照原檔只有 900×675、放大到 1600；便條與文字照用。
- 原檔全被 LINE 壓到 1477×1108，母檔照原尺寸存 WebP、不放大，`optimize-site-images.py --only` 自動略過 1600w；被取代的 18 個舊雜湊衍生檔刪除。檔名（代號）不變，正式站後台這些位置沒換過照片，部署後直接生效。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 111 檔 1355 項全過（環境頁兩份渲染快照只差安全角落的尺寸、雜湊與替代文字）；fixture dev server 用 Playwright 截桌機 1440／手機 390：五張都載到新衍生檔、構圖在框內、沒有橫向捲動、console 無錯誤。
- **沒跑**：stack e2e、後端 `test_media_slots.py`（沒動 fixture 與檔名）、iOS 實機。

## 2026-10-31 關於頁新增：六大領域點開看說明、年數由今年算、沿革接 30 週年（`feature/about-content-20261031`）

上一輪細修後列了可以新增的內容，使用者同意先做不用等園方資料的三項。規則寫在 DESIGN.md 關於頁 H 那節的「10-31 新增」。

- **六大領域點開看說明**：Jason 10-29 建議的那項（原本做在 `jason-feedback-20261029`，接的是已拿掉的舊元件），搬進現在的版面。點開時六圈其他圈淡掉；手機版六大領域改一欄滿寬，核心素養接在下面排兩欄。
- **年數由今年算**：首屏介紹「近三十年來」、第一章標題原本寫死，改在顯示時依今年（台北）算；2026 年介紹的字和原本一樣。
- **第一章標題**：「近三十年，長出五所校園。」和首屏大標「從一間幼兒園，長成五所校園。」重複，改成「走到今年，是第 30 年。」。
- **沿革最後接 30 週年頁**：「看常春藤 30 週年 →」，後台關掉 30 週年時不出現。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 110 檔 1343 項全過（新增年數換算、SSR 渲染、details 的測試）；fixture dev server 1440／768／390／352 截圖與互動：同一時間只開一項、Enter 可開、打開時其他五圈淡掉、週年連結對準中軸線、沒有橫向捲動；axe（wcag2a／2aa／21aa）1440 與 390 都 0 項。
- **stack e2e**（rebase 到 `8dbc2085` 後重跑：`npm run test:website` 111 檔 1355 項全過；`npm run e2e:build`＋a11y、hydration、editor-live-preview、media、anniversary-toggle 56 項全過）：`anniversary-toggle.spec.ts` 加上關於頁檢查，關掉 30 週年時沿革尾端沒有連結、打開後出現。
- **沒跑**：iOS 實機。

## 2026-10-31 前台 QA 修正：30 週年開場的焦點與配樂、預約頁黏底列與大字級（`feature/qa-fixes-c05-c06-c09-c14-20261031`）

前一輪前台 QA（15 項 medium 逐項複驗，編號 C05、C06、C09、C14）裡的四個小改動，使用者要先修。其餘複驗項（C02 焦點環、C07 環境頁、C12 換頁空白、C13 頁首大字級、C10／C11）沒動。

- **C05 `/anniversary` 開場 dialog 沒限制焦點**：`aria-modal="true"` 在 Chrome 不限制鍵盤焦點，Tab 會跑進被影片遮住的頁首、頁尾與內文，焦點環看不見，還會捲動頁面、Enter 直接換頁。`AnniversaryIntro.vue` 的 `onKey` 加 `trapTab`：開場期間（`state !== 'off'`）Tab／Shift+Tab 在開場自己的按鈕首尾轉圈，焦點已跑出去時下一次 Tab 拉回來。Esc 仍只在播放中略過。
- **C06 開聲音後略過，配樂還播 25 秒**：`leave(skipped)` 的尾巴等待沒看 `skipped`，`finish()` 也沒暫停影片。現在略過／Esc 當下 `muted = true`（iOS 不吃 `volume`，所以用靜音不用淡出），尾巴只留給自然播完；`finish()` 一律 `pause()`。獨立審查另外找到的兩個邊角一併收掉：離場／展開那一秒多按鈕看不見但鍵盤按得到，`toggleSound`、`playBlocked` 在 `state !== 'play'` 時直接略過（否則按「開聲音」會把聲音叫回來）；影片還在等網路時按略過，`pause()` 讓 `play()` 以 `AbortError` 結束，不再當成「被瀏覽器擋下」而疊出大播放鈕，`replay()` 開頭也清掉 `blocked`。
- **C09 `/visit` 手機黏底列蓋住聚焦的校區卡與撥號連結**：radio 撐滿整張卡，鍵盤聚焦（`:focus-visible`）時 radio 與撥號連結加 `scroll-margin-bottom` 讓出黏底列高度；只掛在 `:focus-visible` 是因為滑鼠、觸控點卡片也會讓 radio 取得焦點，那時不該把頁面捲走。label 另外留一份，給第二步按「選擇校園」回第一步時 `VisitForm.focusPicker` 的 `scrollIntoView` 用（獨立審查發現這條路徑原本仍被蓋 79px）。黏底列高度用 `--visit-next-h` 隨字級與安全區估算，rem 每多 1px 加 6px（320 寬按鈕文字會折成兩行，150% 為 127px、200% 為 151px；360 寬 150% 為 91px）。
- **C14 `/visit` 選校卡 150% 字級被裁切**：手機與橫拿手機的細條卡改 `min-height:96px`、文字流內排版（原本寫死 `height:96px` 加絕對定位置中）。100% 字級卡高、校名與膠囊位置不變（96／6／90）。
- **驗證**（本機 `nuxt dev` fixture 模式＋Playwright Chromium，booking-config 用 `route.fulfill` 模擬正式站的 paused 回應）：
  - C05：1440 與 390，Tab×7、Shift+Tab×4、失焦後 Tab／Shift+Tab 共 13 個停點全部在開場按鈕內；Esc 收場後 Tab 正常回到頁面（「重看開場影片」）。
  - C06：1440、390 × 按鈕、Esc 共四組，略過後立刻 `muted`、約 1.4 秒後 `paused`、`ended` 為 false；自然播完開著聲音仍播到 30 秒尾巴才收；重看（有聲）再略過同樣停掉。
  - C09：320×568、390×844（100%）、360×640、320×568（150%）四組，Tab 走完與方向鍵選卡，正式站基準被黏底列蓋住最高 100%，修後聚焦的元素（radio 整張卡或撥號連結本身）全為 0%；滑鼠點五張卡頁面都沒捲（390×844、320×568 各五次，改成只掛 `:focus-visible` 之前會捲 11–72px）；點電話膠囊不選卡；`focusPicker`（`/visit/chongde`、`/international`、`/renwu` 按步驟列「選擇校園」）在 390×844、320×568（100%）與 320×568（150%）共 9 組，8 組完全沒被蓋，320×568＠150% 的仁武校（最後一張）仍被蓋 1px，原因沒查。
  - C14：100%、112%、125%、150%、175%、200% 都沒有被切（360 寬卡高 96／102／108／120／133／145；320 寬地址折行，150% 約 127px）。
  - `npm --prefix web run typecheck` 通過（只有既有的 MediaImage 重複匯入警告）；`npm run test:website` 111 檔 1344 項全過；`mobile-ux-20261012.spec.ts`、`news-visit-polish-20261013.spec.ts` 兩處鎖死的舊寫法已改成新寫法，新增 `qa-fixes-20261031.spec.ts`；`npm run e2e:build` 後 `npm run test:e2e` 34 過、6 跳過（依視口設計），stack e2e（a11y、keyboard、hydration、booking-flow、booking-modes、visit-family-page、anniversary-toggle）61 項全過。
- **沒驗證**：真人聽音訊（headless 只能讀 `muted`／`paused`／`currentTime`）、Safari／iOS 實機、螢幕閱讀器朗讀、瀏覽器字級 175%、200% 的鍵盤聚焦（只量了黏底列高度 139、151px，`--visit-next-h` 加 16px 間距涵蓋得到，沒有逐一跑 Tab）。

## 2026-10-30 關於頁再一輪細修：全人教育手機間距、沿革卡紙對齊與重複字（`feature/about-polish-20261030`）

使用者要「繼續優化 /about」。用 Playwright 量正式站（release `8f64a667`）1440、1024、768、390、352 五個寬度，只修量得到的三處；排法、動態、文案都不動。

- **全人教育 900px 以下的多餘間距**：同日微調把文字欄改成 `display:contents` 排順序後，格線的欄距（390 寬 32px、768 寬 46px）加在每一行之間，編號到標題 48–62px、標題到介紹 50–64px（別章是 16、18px）。色帶裡的格線欄距歸零，同家長章的做法。
- **手機沿革卡紙左緣不齊**：700px 以下的 `.abh-tl li .abh-card{justify-self:start}` 權重低於桌機的 `li:nth-child(odd) .abh-card{justify-self:end}`，第 1、3、5 張卡紙比第 2、4 張右移 16px。單數列改明寫 `:nth-child(odd)`。
- **沿革卡紙拿掉年份貼紙與校名**：旁邊的字已經有「1997 民國 86 年／義華校 三民區」，手機上下疊時同一個年份、校名在 200px 內各出現兩次。卡紙只留照片（卡紙色、微斜、捲到時站起來都照舊）；分校停用時仍是留白卡紙。
- **頁高**：390 寬 9.3 → 8.8 個畫面、1440 寬 6.6 → 6.4 個畫面。
- **驗證**：`npm --prefix web run typecheck` 通過（只有既有的 MediaImage 重複匯入警告）；`npm run test:website` 110 檔 1332 項全過（`about-render.spec.ts` 的年份斷言改看沿革文字）；後台 `aboutPage.test.ts` 20 項過；fixture dev server 量五個寬度：四章編號到標題都是 16px、標題到下一段 18–24px，手機五張卡紙左緣都在 54px，沒有橫向捲動。
- **沒跑**：stack e2e、iOS 實機。

## 2026-10-30 常春藤環境頁換成木頭積木版（`feature/env-blocks-20261030`）

使用者看過四個風格比稿（`design/environment-style-directions-20261030/`，Desktop 工作區，不進版控）後選 D 木頭積木，並要求校園環境與幼兒餐點照 A 用圓點串起來、照片不放說明或註解（D2）。規則見 DESIGN.md 最上面一節。

- **版面**：照片裝在積木形狀裡、每塊積木有同色深一階的側面；首屏彩虹疊疊樂裝照片、四塊積木目次；01 幾何愛心與五種形狀的照顧照片；02 六個空間左右交錯、圓點小路從一張照片接到下一張；03 一天五餐改成水平時間軸＋幾何小圖示；04 方形積木分頁；結尾三塊積木連結。沒有任何紋理。
- **拿掉**：Rough.js 手繪層、GSAP 小腳印與曬衣繩、蠟筆塗鴉與校舍塗色（三支 utils、塗鴉測試、塗色遮罩與腳本）；照片圖說、便條、小腳印與選校提示、校園探索說明句。
- **後台**：常春藤環境頁不再列官網不顯示的七欄（資料保留）；照片說明與裁切預覽改成積木形狀；空間照片開放焦點；時段說明改成時間軸。
- **字型**：沿用圓體；依新版用字重量 `environment-font-chars.json` 並重切分片。
- **驗證**：`npm --prefix web run typecheck` 通過；web 單元測試 110 檔 1332 項、後台 167 檔 3218 項全過；fixture dev server 截 1440／1150／1024／768／390／360 無橫向溢出、大標每行一行；`scripts/page-copy-stress.cjs /environment` 欄位塞滿上限五種寬度無裁切溢出；impeccable 只剩刻意的錯位陰影；本機 stack（`npm run e2e:build`＋`test:e2e:stack`，測試庫 `ivy_website_e2e_envblocks_test`）156 項全過。沒驗：Safari／iOS 實機。

## 2026-10-30 關於頁 UI/UX 微調：結尾接其他頁、平板沿革維持交錯、手機全人教育改順序（未 commit）

使用者要「優化 /about 的 UI/UX」。先用 Playwright 看正式站五個寬度（1440、1024、768、390、320），H 版整體沒問題，只修看得到的幾處；排法與動態都不動。

- **結尾加「還可以看看這幾頁」**：家長章之後原本直接接頁尾，沒有下一步。比照環境頁，放三個連結（常春藤環境、特色教學、入學資訊），用首屏索引同一套書籤樣式（書籤裡放箭頭）；**不放預約**（10-02 裁定，預約入口只有頁首金色鈕）。
- **沿革 701–900px 維持中軸線左右交錯**：原本 900px 以下就改單欄，768 平板右邊整片空白、五站拉到約 2,400px；兩欄在 701px 還放得下 300px 卡紙，單欄改在 700px 以下。768 的頁高 8,112 → 7,429。
- **全人教育手機版**：原本標題 → 兩份清單（直排 12 列）→ 出處 → 連結 → 六圈，連結被夾在中間、六圈離標題很遠。改成標題 → 介紹 → 六圈 → 兩份清單並排 → 出處 → 連結收尾（`.abh-whole-text{display:contents}` 排 order）。清單兩欄到 360px 為止。
- **360px 以下**：章節索引兩欄時「我們的期許」「1997 到 2021」拆行，改一欄（同特色教學頁）；清單同時改一欄。
- **家長怎麼說**：選中的那一句改森林綠（原本只有 10px 的點變實心，看不出選了哪一句）。
- **鍵盤**：章節索引與結尾連結的 focus-visible 跟 hover 一樣加底線。
- **驗證**：
  - `npm --prefix web run typecheck` 通過（只有既有的 MediaImage 重複匯入警告）。
  - `npm run test:website` 111 檔 1349 項全過。
  - fixture dev server 跑 Playwright 截 1440、1024、840、768、701、390、320：沒有橫向捲動、沒有 console 錯誤。
  - axe（WCAG 2.1 AA）桌機 1440 與手機 390 都 0 項違規（拿掉 Nuxt 開發工具的節點後量）；Tab 鍵能走到章節索引四個連結與結尾三個連結。
  - 截圖在本機 scratchpad，不進版控。
- **沒做、給業主看**：首屏大標「從一間幼兒園，長成五所校園。」緊接第一章章名「近三十年，長出五所校園。」，兩句意思重複；兩個都是後台欄位，要改請在後台改章名。
- **沒跑**：stack e2e、iOS 實機。

## 2026-10-30 關於頁換版：H「原版風格×四季結構」（`feature/about-h-20261030`）

使用者看過 A–H 比稿（`design/about-new-directions-20261030/`，Desktop 工作區，不進版控）後選 H 第三版：正式站的卡紙風格，加上四季藝術的章節結構，排法跟其他分頁對齊。這版取代桌機立體書與手機卡紙疊，規則見 DESIGN.md 最上面一節。

- **版面**：
  - 首屏：左大標、右兩張卡紙照片，下面一排四章索引。
  - 01 一路走來：章名旁紀念章；中軸線左右交錯的沿革，卡紙捲到時站起來。
  - 02 全人教育：薄荷色帶，兩份清單＋六圈。
  - 03 我們的期許：蠟筆「」＋孩子的蠟筆畫。
  - 04 家長怎麼說：標題「孩子的進步，家長看得見。」；左邊清單、右邊影片卡紙。
  - 五所校園結尾拿掉。桌機手機同一套，900px 以下單欄。
- **拿掉**：`AboutSheets.vue`、`AboutMedal.vue`、`utils/about-popup.ts`、`utils/about-sheets.ts`、`about-sheets.css`，以及 web 的 `motion` 依賴（`package-lock.json` 只刪不增）。
- **一起改**：
  - `AboutCrayon.vue` 的塗上／長出條件。
  - `ABOUT_HERO_SIZES`（右欄照片變大，桌機 800px → 940px）。
  - 後台 `aboutPageDraft.ts` 裁切比例的註解。
  - `scripts/page-copy-stress.cjs` 的 /about 選擇器。
  - 首頁五校 `?campus=` 的註解與測試改看頁首選單。
- **測試**：
  - 刪 `about-sheets.spec.ts`、`about-voices-swap.spec.ts`（換片動畫已拿掉）。
  - 改寫 `about.spec.ts`、`about-crayon.spec.ts`、`about-render.spec.ts`、`about-voices*.spec.ts`，以及 `mobile-ux-*`、`web-ux-20261029`、`page-hero`、後台 `aboutPage.test.ts` 裡講舊版的斷言。
- **驗證**：
  - `npm --prefix web run typecheck` 通過。
  - `npm run test:website` 111 檔 1349 項全過。
  - 後台 `aboutPage.test.ts`＋`previewProtocol.test.ts` 54 項全過。
  - fixture dev server 跑 Playwright，看了 1440×900、901×900、390×844 與減少動態：
    - 沒有橫向捲動，沒有 console 錯誤或 hydration 警告。
    - 卡紙站起來、紀念章、蠟筆畫、六圈都會播；減少動態時是完成圖。
    - axe（WCAG 2.1 AA）只剩 Nuxt 開發工具自己的標籤。
  - 截圖在本機 `output/about-h-20261030/`。
  - stack（production build＋真後端）跑了會載 /about 的四支：a11y、hydration、editor-live-preview、media。第一次 a11y 抓到仁武橘色卡紙的校名對比 3.95:1，卡紙說明字改 `--ink` 後全過（a11y＋hydration 40 項）。
  - 沒跑：其他 stack spec、`page-copy-stress.cjs`、iOS 實機。

## 2026-10-30 環境頁校園環境換四張有孩子的照片（`feature/env-photos3-20261030`）

使用者要環境頁「找更好的照片素材」。從義華校 NAS 與園方雲端挑候選（對照板在本機 `output/environment-photo-candidates-20261030/`，不進版控），使用者選了下面四張；套房式衛廁選擇保留現況。檔名（代號）不變，正式站後台這幾個位置沒有換過照片，部署後直接生效。

- **遊樂區大圖** `env-space-playground`：義華開學日，孩子在遊戲區跑跳、溜滑梯（NAS 2026-08-03 開學日 5D4A9613）。溜滑梯在畫面右側，便條「溜滑梯」從左下移到右下（`environment.css` 的 `.renv-note.is-slide`，手機一起改）。
- **多樣操作教具** `env-space-materials`：女孩專心組彩色積木（NAS 2025-09-17 才藝課照片 5D4A0987；和特色教學「五件事」的操作教材照是同一場）。928×693 → 1600×1067。
- **戶外廣場（明華校）** `env-space-plaza`：明華外師戶外課，女孩在噴水池前的廣場上跑（雲端「20260123 外師戶外課」2026戶外外師課-9254，裁掉左邊入鏡的大人）。舊照是空廣場，而且和第四章明華校園探索用同一張。
- **安全角落設計** `env-space-corner`：幼兒在球池大笑，牆面貼滿彩色厚軟墊（NAS 2024-02-16 牡丹班新生照片 IMG_5248）。900×675 → 1600×1067。
- 母檔一律 1600×1067 WebP，不帶 EXIF（NAS 原檔有 GPS）；`scripts/optimize-site-images.py --only` 重產響應式圖檔並刪掉舊雜湊檔。便條文字都照用，`SPACES[].to` 與遊樂區便條的箭頭重新對位，替代文字跟著新照片改寫。
- **沒換**：照顧大圖（鈴鼓）、健康把關、定時消毒、乾淨溫馨的教室——兩邊素材庫都沒有更好的畫面，要園方補拍。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 1385 全過（環境頁兩份渲染快照只差這四張的尺寸、雜湊、替代文字與箭頭座標）；fixture dev server 用 Playwright 截桌機 1440／手機 390，箭頭都指在溜滑梯、積木、跑步的女孩、軟墊牆上。

## 2026-10-30 前台拿掉沒有意義或重複的字（`feature/web-copy-distill-20261030`）

使用者要「把沒有意義或是多餘的文字拿掉，版面乾淨一點」。逐頁抓正式站實際顯示的字（桌機 1440、手機 390）後刪四類：把下面清單先念一遍的引言、講頁面本身的話（「整理在同一頁」）、跟中文重複的英文小字、操作說明與只是口號的圖說。規則見 DESIGN.md 最上面一節。

- **首頁**：SINCE 1997、關於區照片圖說、孩子的一天 A DAY AT IVY 與影片角落 LITTLE MOMENTS, BIG GROWTH.、分校資訊 Campuses 與 YIHUA CAMPUS；孩子的一天底部只留作息提醒（背景影片出處影片角落已寫）。
- **關於**：首屏圖說（和首頁大標同一句）、第一章引言改短（首屏已講教育理念與獨一無二的童年）、第四章「點一句話，右頁就換成…」、結尾「三民、左營…拉一條書籤…」。
- **特色教學**：首屏眉標、引言、署名；章節英文眉標（Four years 等）與編號後的短線；班別英文（BABY class、K1–K3）；課程方向、美術館、五件事三段引言；統整課程「完整豐富的統整課程。」；三行署名。
- **常春藤環境**：首屏眉標、引言、署名；目次標題「這一頁有四件事，看完打個勾」（改 `aria-label`）；保育、空間兩段引言；小腳印與選校手寫提示；餐點第二句與五餐底下的一句話；第四章「挑一所學校…」；結尾標題改「還可以看看這幾頁」。
- **入學資訊**：首屏眉標、引言；分班「輸入寶貝生日…」改成只寫分屆規則（操作提示留在答案欄）、民國西元說明（表格標題已寫）；新生準備與退費的操作說明。
- **最新消息**：眉標與引言（麵包屑與大標都是「最新消息」）。**預約參觀**：導言、照片圖說、選校說明、第二步說明、場次說明、所選校區英文名。**404**：「可以從下面的校區找起…」。
- 頁首、頁尾、首屏主標與副標、拍立得內容、校園探索各景說明沒動。
- **後台可改的欄位**走 `publicCopy`（`web/app/utils/public-copy.ts` 的 `withoutRepeatedCopy`）：原文一字不差才換成空字串（＝不顯示）或縮短，園方改過的照園方的；fixture 與後台預設仍是原文。元件寫死的字直接刪，對應的死 CSS 一起刪。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 113 檔 1385 項全過（改了 5 支測試的期望、環境頁兩份渲染快照）；本機 dev server 接正式站公開 API，Playwright 截桌機 1440／手機 390，六頁手機無橫向溢出。

## 2026-10-30 環境頁照顧三張、義華校園探索兩張換成義華 NAS 照片（`feature/yihua-nas-photos2-20261030`）

接著上一段，同一個義華校 NAS 素材庫，換掉戴口罩的疫情期照片與 960px 的舊官網照片。檔名（代號）不變。

- **環境頁・五件照顧的小事**（母檔 1961×934 → 1600×1200，與框同為 4:3，位置一律置中）：
  - 均衡飲食 `env-care-meal`：男孩拿湯匙從紅色碗裡舀飯（2024-09-12）。
  - 衣物保暖 `env-care-clothes`：穿淺藍羽絨外套的女孩（2025-12-10 穿衣服早會）。
  - 情緒安撫 `env-care-comfort`：老師抱著眼眶泛紅的新生（2024-08-01 新生）。
- **義華校園探索**（環境頁第四章，正式站後台的場景圖代號就是 `campus`／`classroom`，換檔即生效；960×600 → 1600×1000）：
  - 戶外廣場 `campus`：孩子在廣場騎滑板車、三輪車（2025-09-09）。
  - 共創教室 `classroom`：美術課，孩子圍著桌子捏黏土（2025-09-17）。
- **沒換**：健康把關、定時消毒、照顧大圖（鈴鼓便條對位）、綠色園藝——NAS 沒有對應場景；五件事靜心——NAS 找不到更好的。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 1385 全過（`tour-image.spec.ts` 尺寸、`environment-page-overlay.spec.ts` 替代文字、環境頁兩份渲染快照跟著改，快照差異只有這五張的尺寸、雜湊與替代文字）；後端 `test_media_slots.py`＋`test_content_rules.py` 34 過；fixture dev server Playwright 截桌機 1440／手機 390。

## 2026-10-30 特色教學換兩張、加兩張寬幅照片：義華校 NAS 素材庫（`feature/yihua-nas-photos-20261030`）

來源是義華校的 Synology NAS（`IVY Photos and Videos`，220 個資料夾、約 1.5 萬張，2024-01～2026-05），使用者開著讓我挑。

- **五件事・教具操作**（`cur-daily-materials`）：才藝課 3C3Q 積木，女孩趴在桌邊專心疊積木（原本 1000×625 → 1600×1000）。
- **五件事・美術創作**（`cur-daily-art`）：男孩拿剪刀剪紙（2024-09-12 作品課，同上 1600×1000）。
- **03 兒童美術館結尾**新增寬幅照片 `cur-floor-painting`：全校在廣場畫地板畫的空拍（2025-10-08）。
- **04 五件事結尾**新增寬幅照片 `cur-kite`：果嶺公園親子放風箏，女孩回頭笑、彩虹風箏在身後（2026-03-28）。
- 寬幅照片桌機 16:9、最寬 1000px 置中，手機 4:3；圖說「義華校全校在廣場一起畫地板畫」「義華校親子到果嶺公園放風箏」寫在元件裡，後台沒有對應欄位。
- 母檔不帶 EXIF（空拍原檔有 GPS），`optimize-site-images.py --only` 產衍生檔，舊雜湊檔刪除。
- **驗證**：`npm --prefix web run typecheck` 通過；`npm run test:website` 1383 項中 1 項失敗（清單測試要加兩張新圖），補上後 curriculum／media-slots 57 項全過；fixture dev server 上 Playwright 截桌機 1440／手機 390。

## 2026-10-30 特色教學再換兩張：統整課程、大肌肉時間（`feature/photo-refresh2-20261030`）

接著上一段，同一個雲端資料夾再換兩張。檔名不變，正式站沒有特色教學頁的後台內容，用內建照片，部署後直接生效。

- **統整課程**（`cur-integrated`）：幼幼班感統區，女孩手腳並用爬過彩虹拱橋（原檔名「大肌肉區域」）。母檔 1600×1200，桌機 4:5 位置 `40% 50%` → `36% 50%`。
- **五件事・大肌肉時間**（`cur-daily-motor`）：足球賽兩個孩子搶球。原本 1000×625，換成 1600×1000（8:5，不裁）。
- **署名**：五件事原本「照片與介紹：義華校」，照片不再全是義華，改成「介紹：義華校；照片：義華校與各校活動」（`public-copy.ts`）。
- 被取代的舊雜湊衍生檔刪除；分享圖不變。

## 2026-10-30 前台照片換成園方雲端的活動照（`feature/photo-refresh-20261030`）

從機構共用雲端「未分類素材區／照片」挑照片換掉解析度低、帶台標或借位的舊照，共 9 個位置。檔名（代號）不變；正式站後台這些位置都沒有設素材，部署後直接生效。規則見 DESIGN.md 最上面一節。

- **孩子的一天**：早安入園（感恩節兩個男孩牽手）、好奇探索（STEAM 紫高麗菜）、一起用餐（感恩節樹下吃點心）、安靜片刻（故事車，新代號 `day-rest`，不再借教室照）、午後玩耍（外師戶外課奔跑）、帶故事回家（爸爸吃早餐活動）。入學頁首圖與新生準備縮圖共用，替代文字與首圖圖說一起改。
- **特色教學**：多元文化（人造雪美語課）、課程活動（中都濕地戶外教學），4:5 位置重調。
- **關於頁後排小卡＋預約頁歡迎照**：濕地戶外教學孩子們指向前方（原檔 760px → 1600px）。
- **署名**：孩子的一天「照片：義華校日常」改「照片：各校日常」（`public-copy.ts`）。
- 母檔由原檔裁成 1600×1200 WebP（不帶 EXIF），`scripts/optimize-site-images.py --only …` 產衍生檔；被取代的舊雜湊檔刪除。`restore-day-photos.py` 加註不要再跑。
- **驗證**：`npm --prefix web run typecheck` 通過；web 單元 113 檔 1383 項全過（`overlay-baseline-20260925.json` 與署名測試跟著改）；admin 全套 3215 過、3 項 5 秒逾時（機器負載 20–80，失敗項目每次不同），逾時的 6 檔加「孩子的一天」相關 6 檔用 `--testTimeout=60000` 重跑 334 項全過；後端讀 web fixture 的 12 個檔（`test_media_slots.py`、`test_content_rules.py` 等）312 項全過；fixture 模式 dev server 上 Playwright 截桌機 1440／手機 390：拍立得、入學頁、特色教學、關於頁、預約頁。
- **沒換**：五校外觀、環境頁、創辦人照、影片封面、作品照、義華五件事（理由見 DESIGN.md）。

## 2026-10-30 首屏影片改成全明華 13 鏡（`feature/hero-minghua-more-20261030`）

使用者要「拿更多明華的素材為主」。比稿 C 全明華 13 鏡／D 全明華 10 鏡，選 C。細節、量測與重製指令在 `design/hero-mix-minghua-20261029/README.md`。

- **剪輯**：老師擁抱 → 盪架上的男孩 → 制服女孩大笑 → 圍著樂器大笑 → 舉手 → 圍看色盤 → 跪坐聽講 → 大笑 → 老師抱孩子 → 紫色手掌 → 抬頭大笑 → 踢足球 → 抱籃球，11.7 秒（原本 9.2 秒），不再用舊片。色調照明華原片，Chrome 實測對原片平均差 1.44/255。
- **封面與分享圖換成老師擁抱、三個孩子大笑那一格**；分享圖加了單張裁切位置（`OG_CENTERING`），孩子的臉不被切。替代文字改成「常春藤的老師抱住孩子們、大家笑成一團的校園影片畫面」。
- **檔案**：桌機 AV1 3.83 MB、H.264 6.23 MB；手機 AV1 1.52 MB、H.264 2.21 MB（約為原本的 1.1 倍）。
- **白字對比**：仍符合 AA，導覽 4.62（第二版 4.94、10-24 版 4.70），最差在踢足球那鏡；跪坐聽講往下放大裁切避開窗戶。
- **驗證**：`npm --prefix web run typecheck`、`npm run test:website`（1383 passed）、後端 `test_media_slots.py` 21 passed；fixture dev server 量白字對比。

## 2026-10-29 後端測試提速與不穩定測試修正（`feature/test-speed-fixes-20261029`）

全 repo 效能盤點（前台、後台、後端、CI）後，先做會出錯或白花時間的三項；其餘建議（字型分片、首頁主執行緒、後台統計頁拆 chunk 等）待使用者挑。只動測試與 CI，正式站程式不變。

- **預約 router 進路由快取**（`backend/tests/route_cache.py`）：快取只收 lifespan 是預設值的 router，但預約的 router 自己 include 了三個子 router，FastAPI 會把 lifespan 合併掉，型別檢查不過，27 條路由每次 `create_app` 都重建。快取命中時改照 `include_router` 收尾（併入啟動／關閉事件與 lifespan），不再看 lifespan 型別。本機 `create_app` 中位數 50.8 ms → 0.8 ms（各 30 次）。新增 `tests/test_route_cache.py`：第二個 app 除了 `create_app` 裡直接掛的 health，每條路由都要是快取來的。
- **不穩定的占有率測試**（`test_admissions_potential_api.py`）：「占有率不得出現在回應」原本拿 `str(share)[:6]` 比對整段 JSON 文字，CI run 40904623394 因 `'0.0112'` 剛好出現在時間戳記 `…20.011231Z` 失敗、部署等重跑。改成逐一比對回應裡的數值，真的洩漏照樣會擋。
- **CI 測試庫不驗密碼**（`.github/workflows/website.yml`）：後端三組與 E2E 的拋棄式 PostgreSQL 加 `POSTGRES_HOST_AUTH_METHOD: trust`。image 預設 TCP 走 scram-sha-256，每個測試至少開兩條新連線。本機改 pg_hba 對照被權限擋下，改看 CI。
- **CLAUDE.md**：`tests/e2e` 自 10-21 起已在 CI 的 E2E job 跑，更正原本「沒有在 CI 跑」。
- **CI 實測**（快取＋trust 合計，PR #56 run 40976101409）：後端三組 pytest 229／307／252 秒、最慢的 job 375 秒；main 前四次（40904623394、40900281892、40883612242、40883174308）每次最慢那組 pytest 440–524 秒、三組合計 1127–1369 秒、最慢的 job 515–578 秒，合計少約三到四成（只有一次樣本，runner 有快慢）。後端不再是部署前的關鍵路徑上唯一的長 job：Frontend (admin) 這次 383 秒，和後端最慢的一組差不多。
- **驗證**：本機 PostgreSQL 16（TCP、密碼驗證）後端全套 **4735 passed**（16 分 9 秒）；`python3 -m unittest discover -s deploy/tests` 25 項 OK；workflow YAML 解析正常。
- **沒做**：`.test_durations` 缺 1219 項，等 CI 新的每項時間穩定後再重產；`_clean_tables` 只在用到 app 的測試才清表、登入 fixture 改直接建 session 兩項提速另案。

## 2026-10-29 改回視覺方向 B 之前的版本（`revert/visual-b-20261029`）

視覺方向 B「兩個世界＋共用文具」（`3c93176a`，部署紀錄 `28fc62b3`）同日上線後，使用者要求先改回原本的版本。這次 revert 整個 `3c93176a`：web、admin、測試與 README／DESIGN 都回到 B 之前（和 `256d5cc1` 的 web、admin、tests 完全相同，也就是 `6d7b01e3` 已上線並通過 CI 的那一版）。

- B 的程式保留在提交 `3c93176a` 與分支 `feature/visual-b-20261029`；比稿在 `design/visual-direction-a-20261029/`（Desktop worktree，未進版控）。要重新上線就 revert 這次的 revert。
- 後台不列的六個欄位恢復顯示；資料一直都在，沒有 migration。

## 2026-10-29 前台 UI/UX 評析修正（`feature/web-ux-fixes-20261029`）

對正式站做 impeccable critique（Nielsen 26/40，P1 都在預約與找校區路徑），使用者挑 8 條先做。Email 必填、選填題搬位置、入學頁收尾沒做。

- **預約步驟進網址**：`pages/visit/index.vue`＋`[key].vue` 合成 `pages/visit/[[key]].vue`（`definePageMeta({ key: 'visit' })`，換網址不重掛）。下一步＝`/visit/<校>`、更換校區＝`/visit`，第幾步由網址決定（`VisitForm` 的 `routeCampus`）。上一頁回選校、重新整理留在第二步。頁內換步驟不讓路由捲到頁首，由 VisitForm 聚焦。送出成功後換網址會收起結果；同一校的「重新選擇場次」改成按鈕。
- **填到一半的資料暫存在分頁**：sessionStorage `ivy-visit-draft`（孩子、家長欄位、同一校的日期場次），重新整理或手機切 App 回來被重載都還在；預約成功立刻清掉，關掉分頁就沒了。校區只看網址。
- **來電校區卡片直接撥號**：暫停或來電的校區，選校卡的「來電洽詢」換成撥號膠囊（號碼取法同首頁五校卡 `campusVisitCta`）。連結在 label 裡，點它不會選到卡片。正式站四校是暫停，都會出現撥號。
- **選單五校改連結**：滑過、聚焦照舊預覽參觀專線，點下去到 `/?campus=<校>#campuses`。首頁章節攔截（`chapterForHref`）原本只看路徑與 hash，會把這種連結當同頁錨點、丟掉 campus；連結帶了不同 query 就不攔，交給瀏覽器整頁載入。沒有的社群帳號與電話不出現（原本寫「待提供」「待園方提供」）。
- **原型來源說明換成署名**：孩子的一天、特色教學（首屏、作品、五件事、理念）、環境頁首屏的「提案」「取自」說明，`publicCopy` 只換一字不差的原文，園方在後台改過的照園方的。
- **月曆錯誤只標一顆**：沒選日期送出時，只有鍵盤會停的那顆帶 `aria-invalid`，紅框畫在整個月曆外圍（outline，不位移）。預約頁與家長管理頁共用。
- **選好日期後把場次捲進畫面**：手機直拿點月曆下半的日子，第一個場次不在畫面內才捲（桌機兩欄不動，減少動態用瞬移）。
- **關於頁手機分頁字級**：12–13px（原本 390 寬 11.5px、320 寬 8.8px），拿掉左右內距；352px 以下五字章名平均折兩行。
- **預約頁 SEO**：維持 noindex（10-12 裁定），補描述、分享圖、canonical，標題尾巴改站名；`/visit/<校>` 標題帶校名、描述有地址電話（`visitSeo`）。
- **待園方**：後台「預約設定」四校的說明「線上預約即將開放，歡迎來電洽詢。」要改成不承諾時間的句子。
- **驗證**：`npm --prefix web run typecheck`；`npm run test:website`（113 檔、1383 passed）；`bash tests/stack/build.sh`；stack e2e 預約相關 7 支（booking-modes、booking-flow、keyboard、visit-expected-start、privacy-policy、admissions-flow、schedule-flow，32 passed）；公開站 e2e public-site、legacy-routes（1440，10 passed）；fixture dev server＋假 API 上用 Playwright 驗 390／1440 的流程（選校撥號、下一步網址、重新整理還原、上一頁／下一頁、更換校區、送出後上一頁、404、月曆、選單、關於頁 390／375／360／320）。

## 2026-10-29 首屏影片第二版：色調以明華原片為準（`feature/hero-minghua-tone-20261029`）

使用者看過同日上線的混剪後要求「以明華那支影片的色調為準，用明華校的原片」。細節、量測與重製指令在 `design/hero-mix-minghua-20261029/README.md` 的「調色」一節。

- **明華六鏡照原片**：不再套 10-24 的提亮調色，把原片在 Mac 瀏覽器上的樣子（10-25 實測的 `screen-17.cube`）燒進像素再標 sRGB。Chrome 實測對原片平均差 1.51/255（第一版 20.13，偏亮）。
- **舊兩鏡往明華拉**（`match.py`）：白平衡、黑位／中間調／高光三點、膚色彩度與色相；舊開場鏡頭的灰霧收掉（最暗 0.5% L* 18 → 8）。
- **整體比第一版暗約 10 L***（中間調），是明華原片本來的亮度。白字對比跟第一版相當（導覽 4.99 → 4.94，仍高於 10-24 的 4.70）。
- **封面跟著換**：開場鏡頭重調色，`hero-campus-restored-v1-still.webp`、衍生圖、分享圖都重做。
- **驗證**：`npm --prefix web run typecheck`、`npm run test:website`（112 檔、1366 passed）；fixture dev server 量白字對比。

## 2026-10-29 首屏影片換成舊片＋明華〈快樂城堡〉混剪（`feature/hero-mix-minghua-20261029`）

使用者給園方雲端「官網素材」資料夾，要求找適合的素材，並用〈明華寶貝的快樂城堡〉跟舊素材混剪放進首屏。比稿 A／B 選 B。細節、量測與重製指令在 `design/hero-mix-minghua-20261029/README.md`。

- **剪輯**：舊第 1 鏡 → 老師擁抱 → 舉手 → 圍看色盤 → 大笑 → 紫色手掌 → 抬頭大笑 → 舊第 3 鏡（一起跑），9.2 秒。新片是 2160×3840 直式成品，每鏡裁在校徽與燒入字幕之間，不補洞。
- **調色與標記**：跟 10-24 同一套（每鏡 LUT、BT.709／sRGB、AV1＋H.264）；第一鏡逐格相同，封面不換。檔案大小跟現行差不多（桌機 AV1 3.80 MB、手機 AV1 1.43 MB）。
- **白字對比**：fixture dev server 實際播放停格量，1440／1280／1024 與手機頁首都不低於正式站現行片（導覽 4.70 → 4.99）。
- **消息「一起跑向前」不變**：改讀新的 `campus-run`（10-24 舊首屏手機檔原樣複製），不跟著換成混剪。
- **素材盤點**：雲端「照片」資料夾是空的；〈2026 畢業典禮宣傳片〉是舞台燈光，不適合首屏。
- **驗證**：`npm --prefix web run typecheck`、`npm run test:website`（112 檔、1366 passed）。

## 2026-10-27 資安稽核修正（`fix/security-audit-20261027`）

對 origin/main `cba9f0a0` 做 8 面向資安稽核，每條由兩位複核者試著反駁。沒有高風險或中風險，確認的 4 條低風險、1 條複核意見分歧，連同前端依賴漏洞一起修。

- **公開點擊事件**：`campus_key` 限 32 字，不是五校代碼就直接 404、不查 DB（`operations/routes.py`）。原本送 NUL 會讓 DB 拒收回 500 並寫一段 traceback，而且這一步在限流之前。
- **素材上傳**：中介層放寬到約 155 MB 之前，除了 session 也檢查 `media.manage`，唯讀、接待帳號在讀本文前就回 403（`common/body_limit.py`）。
- **操作紀錄搜尋**：搜尋詞改放 `X-Ivy-Search` header（JSON 陣列，最多 30 個、每個 100 字），網址不再帶 `q`。10-22 改參觀案件與招生時漏了這頁。後端新增 `search_term_list`，查詢參數照收；兩個解析函式都改接 `RecursionError`，很深的巢狀 JSON 改回 422（原本是 500）。
- **家長改資料每案每日 10 次**：在案件列鎖內重數當天的 `details_updated`，比照改期（`workflow_service.update_details_by_parent`）。原本只在鎖外看一次，同時送出可以突破上限，每次改 Email 都會寄信到舊信箱。
- **登入時序**：密碼錯誤這一步補到至少 50 ms（`PASSWORD_FAILURE_MIN_SECONDS`）。只有存在的帳號會寫稽核並 commit，原本可以從回應時間猜出哪些 email 是員工帳號。
- **依賴**：
  - web：`nuxt` 4.5.2 → 4.6.2（刻意不用當天發布的 4.6.3）、`vue` → 3.5.44、override `undici` ^8.12.2 與 `serialize-javascript` ^7.1.3、`vitest` 3 → 4.1.12、`happy-dom` 20 → 21.0.4。
  - admin：`vite` → 8.3.5、`vitest` → 4.1.12。
  - 兩邊 `npm audit` 都是 0。本機 npm 10.9 解析會撞 arborist `edgesOut` 錯誤，lock 改用 `npx npm@11.6.2 install` 產生，CI 的 npm 10 `npm ci` 已驗證可以安裝。
- **web 的 vue 必須和 Nuxt 同版**：頂層 vue 停在 3.5.43 時，Nuxt 4.6.2 會另裝一份 3.5.44，Nitro 打包那一份時漏掉 `index.mjs`，正式建置的伺服器啟動就失敗。升 Nuxt 時要一起看 vue 有沒有變兩份。
- **router.options.ts**：照 Nuxt 4.6.2 改用 `getElementById(hash.slice(1))`（hash 不再當 CSS 選擇器），絆線測試的雜湊同步更新。
- **CI**：前端 job 加 `npm audit --omit=dev --audit-level=moderate`，比照後端 pip-audit，只檢查正式依賴。
- **驗證**：
  - 後端：全套 4731 passed、1 skipped。新測試 `test_security_audit_20261027.py` 在未修正的程式上 13 條紅。
  - web：typecheck、1365 passed、正式建置。admin：typecheck、全套、build。`contract:check` 一致。
  - stack e2e：整批 143 passed、13 failed，全在 load 18 的負載下逾時；失敗的 3 個 spec 單獨重跑 39 條全過。
  - 另有三位審查者從正確性、資安、回歸三個角度看過 diff。
- **沒驗證**：正式站部署後的實際行為（未推 main）。

## 2026-10-25 關於頁手機版改成卡紙疊起來（`feature/about-mobile-sheets-20261025`）

使用者看了手機三個新方向（比稿 `design/about-redesign-directions-20261025/`，Desktop 工作區）選 A「卡紙疊起來」並要求再優化，第二版拿掉加回的高雄地圖後實作。只改 900px 以下，桌機立體書不動。規則見 DESIGN.md 同名段落。

- **新的手機版**：`AboutSheets.vue`＋`about-sheets.css`＋`utils/about-sheets.ts`。一章一張卡紙照一般網頁往下讀，讀到底下一張滑上來疊住它；封面底下露出整疊的分頁（目次），讀進去後頂端一排資料夾分頁、目前那一章凸出來；紀念章在章名旁、讀到哪一校翻到哪一年；六圈、蠟筆房子、家長影片、五條書籤沿用。減少動態、沒有 JS 都是上下排開。
- **拿掉上翻畫冊**：`AboutFlipBook.vue`、`AboutFlipMap.vue`、`about-flipbook.css`、`utils/about-flipbook.ts`、`scripts/build-about-map.mjs`、`generated/about-map.ts`、`tests/about-flipbook.spec.ts`；`about-content.ts` 的 `FlipStop` 與地圖色一起拿掉。
- **頁長**：390×844 由約 13.3 個畫面變約 7.2 個（375×667 約 8.5）。
- **測試**：新增 `web/tests/about-sheets.spec.ts`（疊起來的計算、伺服器端輸出、分校停用、沒有影片、沒有 JS 的預設樣式、控制器）；`about.spec.ts`、`about-crayon.spec.ts`、`mobile-ux-20261002.spec.ts` 改成檢查卡紙疊；`scripts/page-copy-stress.cjs` 的手機規則改量卡紙疊。
- **驗證**：web `typecheck`、`test:website` 112 檔 1365 passed、`nuxt build` 成功；fixture dev server 與正式建置在 390×844、375×667、820×1180、1440×900 都沒有 console 錯誤、沒有橫向捲動；錨點（`#voices`、`#whole-child`、`#campuses`）、目次與分頁跳章、減少動態、平板轉向跨過 900px；axe 無違規（只有 Nuxt 開發工具自己的標籤）；`page-copy-stress.cjs /about` 兩種動態五種寬度都通過。
- **沒驗證**：iOS Safari／Android 實機（sticky＋clip-path＋svh 的組合）、stack e2e（`tests/stack`，推上 main 前要在本機跑）。

## 2026-10-25 孩子的一天影片補 sRGB 色彩標記（`feature/day-film-color-20261025`）

接著首屏影片的發現：「孩子的一天」背景影片也沒有色彩標記，Mac 上的 Chrome／Safari 播放時中間調被抬高、開播時比封面亮一截。細節與重製指令在 `design/day-film-color-20261025/README.md`，對照頁是同目錄 `index.html`。

- **螢幕上的樣子不變**：用 17³ 色票測試片實測 Chrome 與 WebKit 怎麼顯示沒標記的影片（`screen-17.cube`），把這個轉換燒進像素再標 BT.709＋sRGB。新檔 12 格螢幕實測與正式站平均差 1.6–2.0/255（壓縮雜訊），L50 53.9 → 54.0。只補標記不轉換的話會整段暗約 5 L*。
- **開播不再跳色**：封面改取新中間檔第 0 格，封面接第一格平均差 11.2 → 2.1/255；封面因此比舊的亮一點。
- **檔案**：桌機 9.64 MB（舊檔就是母帶 9.33 MB，重壓一次 CRF 22）、手機 7.30 MB（CRF 25，舊 7.49 MB）。`optimize-site-videos.py` 認得新母帶時直接採用壓好的手機檔。只動素材與腳本，`DayExperience.vue` 與疊層 CSS 沒改。
- **驗證**：web `typecheck`、`test:website` 1361 passed；後端 `test_media_slots.py` 21 passed。fixture dev server：Chrome 桌機、WebKit 桌機、Chrome 手機模擬都載入新檔、淡入、沒有 console 錯誤；同一格整頁截圖與正式站平均差 0.89/255（Chrome 桌機）。
- **沒驗證**：iOS／Android 實機、Firefox、Windows。

## 2026-10-25 前台優化複查（`feature/web-perf-20261025`）

使用者問「怎麼優化前台」，複查 10-21 盤點剩下的項目並重量正式站，照建議做 1–3、評估 4–5。

- **首頁手機版 landmark 重複**：`HomeStories.vue` 根節點由 `section` 改 `div`，外層 `NewsDialog` 的 section 已經叫「最新消息」（axe `landmark-unique`，10-24 新退步）。
- **台北日期不用 Intl 時區**：新增 `utils/taipei-date.ts`（固定 UTC+8，台灣沒有日光節約時間），`taipeiYmd`／`taipeiToday`／`taipeiDate` 改用它。新分頁第一次建 `Asia/Taipei` 格式器 31–56 ms（CPU 4×），首頁、入學頁、環境頁 hydration 都會呼叫；`visitDateLabel` 要中文星期，仍用 Intl。
- **消息檢視器「看完整消息」焦點框**：字幕區在深色漸層上，改米白（原 leaf 約 2.6:1）。
- **首頁最新消息只有一則時被拆成兩欄**：`.is-news-only .hn-feed`（兩欄）排在 `.hn-feed.is-single` 後面、同權重，單則主圖只剩約 235px（正式站現在就是這樣）；調換順序後單欄最寬 560px。主圖 `sizes` 改跟版面走（單則 560px；兩欄 760px 以下滿版、1100px 以下約半版、再寬 610px，有活動欄 420px）。
- **`styles.css` 原型時期的 1150 斷點移除**：只剩頁尾欄距有作用，改到 1100（和 `.container` 同一個斷點）；6 頁 × 7 寬度逐元素比 computed style，只有 1101–1150px 的頁尾欄距 40→60px。
- **評估後不採用**：首屏以下章節與頁尾 `content-visibility:auto`、首頁 `NewsDialog`／`CampusBoard` lazy hydration。理由與數字見 DESIGN.md「主執行緒長任務」。10-24 量到的手機長任務是本機負載 12–17 灌出來的：負載 3 時正式站首頁 TBT 約 155 ms、環境頁約 100 ms、入學頁約 70 ms（CPU 4×），首次繪製前沒有超過 50 ms 的任務。
- 測試：`web/tests/taipei-date.spec.ts`（換日、換月、換年、閏日與一年內每小時都和 Intl 一致）。

## 2026-10-24 首屏影片第二版調色、色彩標記與 AV1（`feature/hero-video-polish-20261024`）

使用者要求優化首屏影片的調色、畫質與其他呈現。細節、量測與重製指令在 `design/hero-video-polish-20261024/README.md`，前後對照頁是同目錄 `index.html`。

- **調色**（`grade.py`，每鏡一個 3D LUT，取代 10-20 的 soft-light）：每鏡白平衡（拿掉背景偏綠的灰）、收長鏡頭黑位、中間調提亮但暗部維持原片深度、亮部收肩、低彩度補一點、螢光粉紅收一點、膚色不補。12 幀螢幕實測最暗 0.5% 的 L* 25.7 → 8.6，L50 71.7 → 71.8（跟正式站螢幕上一樣亮）。
- **色彩標記**：舊檔沒有標記，macOS 的 Chrome（硬體解碼）與 Safari 播放時中間調被抬高約 11/255（Chrome 還多轉一次色域），影片一開始播就比封面亮一截、蒙一層灰（正式站封面接第一格平均差 10–13/255）。新檔標 BT.709 原色／矩陣＋sRGB 轉換函數，兩邊實測與原值差 ≤1/255，封面接第一格 1.7–2.7/255。
- **畫質**：調色後去掉原片散景裡的壓縮方塊（`deband`，不動髮絲）；新增 AV1 10-bit（桌機 3.91 MB、手機 1.53 MB，比 H.264 小 28–29%，VMAF 同級），瀏覽器回報能順播才用、觸控裝置要硬體解碼，失敗自動換 H.264（`media-policy.ts` 的 `preferAv1`／`heroAv1Verdict`）。H.264 桌機 5.77 MB、手機 2.22 MB（比舊檔大 3–6%）。
- **播放呈現**：第一格真的開始播才淡入 0.6 秒（減少動態時不過場），解碼前不再閃黑框，iOS 低耗電模式擋自動播放時維持封面；加 `disablepictureinpicture`、`disableremoteplayback`。封面與消息「一起跑向前」封面改從調色中間檔第 0、12 格產生。
- **白字對比**（遮罩不動，交付檔螢幕實測 12 幀＋封面）：1440 導覽 4.76 → 4.71、1280 內文 5.17 → 5.36、390 導覽 4.66 → 4.71，其餘相差 ≤.03，全部 ≥4.5。
- **驗證**（Node 22.23.2）：web `typecheck` 通過、`test:website` 111 檔 1361 passed（新增 AV1 選檔三項）；後端 `test_media_slots.py` 21 passed（獨立測試庫）。fixture dev server 以 Playwright 驗：Chrome 桌機播 AV1、Chrome 手機模擬與 WebKit 播 H.264、AV1 回 404 時換 H.264 續播，都有淡入、沒有 console 錯誤。
- **沒驗證**：iOS／Android 實機、Firefox、Windows 的色彩處理。

## 2026-10-24 後台 30 週年開關（`feature/anniversary-toggle`）

使用者要在後台用一個按鈕開關 30 週年內容（進站布幕與 30 週年分頁）。

- **開關放在後台「網站標題與電話」（`/admin/content/site-meta`）的「30 週年」段落**，跟搜尋引擎收錄一樣**發布後生效**；側欄搜尋「30 週年」「週年」「布幕」都找得到。欄位是 `site_meta.anniversary_enabled`，預設開，舊版本沒有這個欄位＝開，不需要 migration。
- **關閉時官網**：首頁不放進站布幕（連 bootstrap script 都不輸出，`entrance-engine` 不下載引擎，首屏影片直接播）、`/anniversary` 回 404、主選單與頁尾拿掉連到 `/anniversary` 的連結（`content-overlay.ts`，內建或後台設定的都算）、sitemap 與 llms.txt 不列 30 週年。開著時官網輸出跟加開關前逐欄相同（只在關閉時寫 `siteMeta.anniversaryEnabled=false`）。
- 測試：`web/tests/anniversary.spec.ts`、`backend/tests/test_content_rules.py`、`admin/src/__tests__/siteMetaSeo.test.ts`；端到端 `tests/stack/anniversary-toggle.spec.ts`（後台按開關發布 → 官網 404、沒布幕、沒連結 → 打開再發布回來，結束時一定打開）。

## 2026-10-24 首屏調色：中性遮罩＋實心品牌金（`feature/hero-color-20261024`）

使用者要求首屏調色。比稿（直接疊在正式站上截圖）A 中性遮罩＋實心金／B 暖棕遮罩／C 暖棕＋象牙白字＋影片暖調，選 A。影片與封面不動。

- **遮罩**：首屏影片上的墨綠遮罩疊在封面粉紅上衣上會混成灰紫，改成中性暖灰 `--ivy-hero-scrim-rgb: 28 26 24`（新 token，`tokens.css` 第 9 節，亮度與舊色相同、三層透明度不動）；首屏白字陰影一起改用它。
- **「新發現」色塊**：拿掉整組 `opacity:.75`，改不透明品牌金。原本桌機壓在遮罩上變土黃、手機在米白上偏淡。
- **驗證**：12 幀＋封面在本機 fixture dev server 量 1440／1280／1024／390，白字對比與改前相差 ≤.04；「新發現」桌機 4.13→6.58、手機 7.52→6.58。web `typecheck` 通過、`test:website` 111 檔 1357 passed（合併 main 後；`hero-brush-20260930.spec.ts` 改鎖不透明）。沒驗證：Safari／iOS 實機。

## 2026-10-24 手機首頁最新消息沒有消息時改回限動樣式（`feature/news-stories-follow-20261024`）

同日上線的「正式站不放內建示意消息」讓正式站手機版只剩一排活動影片卡、下面接五校粉專清單（校區圈與活動、消息卡因為沒有消息都不見了）。使用者要「改回類似限動那樣」，選擇不放回示意消息、把粉專也做成限動。

- **校區圈回來**：「全部」（從第一支活動影片開始看）＋有 Facebook 粉專的校區；校區圈是連到該校粉專的外部連結（另開分頁，小字「粉專 ↗」）。
- **直式卡**：活動影片後面接五校粉專卡（校舍照、「粉絲專頁」膠囊、Facebook 圖示、行政區與校名），同一列左右滑。拿掉下方的粉專清單。有消息時版面完全不變。
- 篩選有粉專的校區抽成 `campusFacebookPages`（`utils/news-content.ts`），桌機與 /news 的 `NewsFollowCampuses` 共用。
- **驗證**（Node 22.22.0）：web `typecheck` 通過、`test:website` 111 檔 1357 passed（新增 `campusFacebookPages` 一項）。dev server（fixture，暫時把消息與活動清空、驗完已還原）Playwright 390×844：校區圈 6 個、直式卡 5 影片＋5 粉專、連結與 aria-label 正確、沒有橫向捲動、點「全部」打開動態檢視、沒有 hydration 警告（console 只有沒起後端的 502）；還原 fixture 後有消息時校區圈與卡片照舊。沒驗證：iOS 實機、axe。

## 2026-10-24 官網質感審查：五校參觀入口與示意消息（`feature/trust-polish-20261024`）

對正式站做兩路獨立評估（設計審查 Nielsen 26/40、impeccable 偵測器＋量測腳本），使用者選「先修可信度、已定案項目出比稿讓業主選、範圍全部」，並要求先部署改好的部分；開場布幕與孩子的一天的比稿另一個提交，留在分支等業主選。

- **首頁五校卡的參觀入口照各校參觀方式**：原本五校一律「預約參觀Ｘ校」連到預約頁，但正式站只有義華開放線上選場次，明華、崇德、國際、仁武點進第二步才看到「線上預約即將開放，歡迎來電洽詢」。現在區塊離視窗 800px 內才在瀏覽器讀五校預約設定（與預約頁選校卡共用快取），暫停或來電的校區改成「致電Ｘ校預約參觀」（`tel:`），按鈕下方放園方在預約設定寫的說明；LINE／外部網站照設定；讀到之前、讀取失敗或沒有電話時照舊連預約頁。判斷在 `utils/booking-action.ts` 的 `campusVisitCta`。
- **正式站不再沿用內建示意消息**：後台沒發布全站消息時，正式站原本拿 fixture 的 6 則消息與 3 場活動標「示意內容」，首頁停在「設計示意｜消息與活動日期均為範例…」這行接頁尾。改由 `publishedContent` 拿掉（`withoutSampleNews`）；各校自己發布的消息照常，後台明確發布、填了示意說明的全站消息也照舊標示（園方的選擇，後台欄位說明不變）。示意單篇頁隨之 404（原本就 noindex）。fixture 模式（本機、e2e）不變。
- **沒有消息時指向各校粉專**：首頁（桌機）與 /news 的「目前沒有新的消息」改成各校 Facebook 粉專清單（`NewsFollowCampuses.vue`，只列有粉專的校，只看一校時只列那一校）；手機首頁保留活動影片列，下面接粉專清單，沒有消息時不顯示「所有最新消息」。桌機紙頁仍一整屏高（轉場要蓋滿），空狀態內容垂直置中。依 09-16、10-17 裁定這一區不放參觀入口。
- **/about 手機地圖授權署名不疊半透明**：`rgb(var(--ink)/.55)` 改實色 `--muted`。字級留 9px：放大到 12px 會壓到右下的「義華」，要先改 `scripts/build-about-map.mjs` 的標籤位置。

## 2026-10-22 資安稽核 8 條修正（`fix/security-audit-20261022`）

對 origin/main `131368ce` 做 10 面向資安盤查＋每條兩位複核，沒有嚴重、高或中風險，8 條低風險全部修掉。這一版還沒 commit、沒推 main。

- **分校操作紀錄不再帶出招生統計數字**：分校帳號（`booking.read`＋校區）看操作紀錄時，排除只有總管理者做得到的在籍清冊匯入／清除、歷年註冊匯入、未預繳名單匯出（`audit_service.STATS_ONLY_ACTIONS`），列表、搜尋與操作者下拉都一樣。
- **家長自己改 Email 會通知舊信箱**：新的 outbox 種類 `parent_email_changed`，寄到舊信箱，不稱呼姓名、不附連結、不寫新信箱，只說哪一校哪一場、不是本人請來電。只改大小寫不寄；後台改 Email 維持不通知舊信箱（更正打錯的信箱）。舊信箱只在這種信的 payload 裡，寄出、略過（沒設寄信、超過 24 小時）就拿掉，案件匿名化時也清。
- **後台入口的百分比編碼網址也套後台 CSP**：`/%61dmin/` 會被 nitro 靜態處理器解碼後送出後台入口，標頭判斷改看解碼後的路徑。
- **招生訪視匿名化清「家長介紹」**：表單請人員填介紹人姓名，屬第三人個資、統計沒用到；篩選選項不列已匿名化訪視的家長介紹（來源照列）。之前已匿名化的列由 **data migration `c3f1a9d27b54`** 一次補清（version 加一，不依賴保存政策設定）。規格 11 同步改。
- **後台搜尋字不進網址**：參觀案件列表／件數／匯出、招生訪視明細／匯出的搜尋字（招生另含家長介紹、來源備註）改放 `X-Ivy-Search` header（百分比編碼的 JSON，後端 `common/search_header.py`；查詢參數照收）。參觀案件列表的搜尋字記在瀏覽歷程的 state、網址只寫不含內容的 `search=1`（返回、重新整理都還在；點側欄「參觀案件」照樣清掉搜尋；舊網址的 `?q=` 讀回後拿掉），案件頁「下一筆」也從 state 帶；⌘ 開新分頁拿不到搜尋字時（list 帶 `searched=1`）改走預設佇列，不拿少了搜尋的清單冒充。搜尋 header 含控制字元回 422。參觀案件匯出改用 API 下載（原本 `window.open` 匯出網址），檔名 `參觀案件-<校區>-<日期>.csv`。
- **公開 `/api/website/v1/health` 只回 `status`、`environment`、`fixture_enabled`**：背景工作與轉檔迴圈的狀態改在後台「系統狀態」看（`docs/website-admin/operations.md` 已改）。**部署後的線上檢查不能再從 health 看 `last_failed_steps`**，要登入後台系統狀態頁。
- **列表頁碼加上限**：參觀案件、招生訪視、追蹤、未預繳名單的 `page` 比照素材列表 `le=100_000`，超大頁碼回 422，不再 500。
- **還原腳本**：資料庫名稱本身要含 `test`（原本整串 DSN 含 test 就過），拒絕含 `=`、空白或 URI 的庫名（`psql -d` 會展開成連線字串），目標要是沒有資料表的空庫；`psql` 加 `ON_ERROR_STOP=1 --single-transaction`，出錯整批回滾。文件的還原範例改成先 `createdb`。
- 修正後另跑一輪獨立複核（4 區塊＋每條驗證），確認的 9 條（已寄出通知重新認領被標 skipped、新分頁搜尋遺失、側欄連結重複導覽、header 控制字元、舊列家長介紹要靠 migration、來源選項被誤排除、還原範例必失敗、庫名展開繞過、cli 提示）都已修並補測試。
- **migration `c3f1a9d27b54` 會改寫正式資料**（清已匿名化訪視的家長介紹）：上線前照部署備份閘門先備份正式 DB。沒有新環境變數；契約已重產（`X-Ivy-Search` header、`page` 上限）。
## 2026-10-22 全系統 bug 稽核：七條修正（`fix/bug-audit-20261022`）

對 origin/main `131368ce` 分 14 區塊（後端 7、後台 4、官網 2、前後端契約 1）找 bug，每條再交兩位獨立複核（反駁、重現推演）：回報 7 條、7 條都成立，沒有權限繞過或資料毀損。這一版還沒部署、沒推 main。

- **相機／手機的多圖 JPEG 上傳被拒**（`media/validation.py`）：帶 MPF 預覽圖的 .jpg 被 Pillow 認成 MPO，回「不支援的圖片格式：MPO」。改當 JPEG 收；去除拍攝資訊本來就會拿掉 MPF 與附帶影像，存下的是單頁 JPEG。
- **停班停課與改期同時進行會死結**（`booking/closure_service.py`）：停課先鎖場次、通知時才鎖預約，改期是先鎖預約再鎖場次。要寄通知時改成先依 id 鎖當天預約，再交給 `add_exception` 鎖場次。
- **退回與立即發布同時進行，被退回的版本照樣上線**（`content/routes.py`）：發布原本在拿站台鎖前讀版本，沿用舊的待審狀態，還把版本改回 approved。改成先拿站台鎖、再鎖住重讀版本（與審核同順序）。
- **預約全程不在前景時換校區，舊校數字套上新校名**（`JourneyTab.vue`）：不在前景時也作廢進行中的請求。
- **「解除綁定並登出」確認框說 Google 會用 Email 自動綁回**（`UserActions.vue`）：10-06 起不比對 Email，改成兩者都要本人到「我的帳號」重新綁定、沒有密碼先幫他重設。
- **案件頁首「已到預定聯絡時間」不隨時間更新**（`useVisitCase.ts`）：改用 30 秒時鐘。
- **草稿預覽讀內容失敗卡在「正在確認管理身分…」**（`web/app/pages/preview.vue`）：改顯示讀取失敗、請重新整理；即時模式不送 ready，後台照原路徑退回上次儲存的草稿。
- **驗證**（Node 22.23.2；獨立測試庫，用完已刪）：每條新回歸測試都先把修正改回原樣確認紅燈（兩條並發測試各連跑 3 次穩定紅／綠）。後端全套 pytest 4681 passed、1 skipped（12 分 8 秒）；admin vitest 167 檔 3213 passed、1 skipped，`typecheck` 通過；web `typecheck` 通過、`test:website` 111 檔 1345 passed。沒有動到 API 或型別契約。沒驗證：真瀏覽器操作、真實相機 MPO 檔（測試用 Pillow 合成）。

## 2026-10-21 後台資料匯入：在籍清冊＋歷年註冊（`feature/admin-data-import-20261021`）

區域分析的「在籍學生」和招生潛力的「市佔率」各靠一份園方檔案，原本都要在 Mac 上跑指令、再設法在正式站跑匯入，五校裡只有義華匯過。業主 10-21 核可（規格 `docs/specs/2026-10-21-admin-data-import-design.md`，歷年註冊選做法 C，門牌 CSV 不在範圍內）：改成總管理者自己在後台上傳，CLI 留作備用。這一版還沒部署、沒推 main。

- **後台多一個子分頁「資料匯入」**（招生統計 → `sub=imports`，只有總管理者）：用頁首校區下拉選學校，上下兩個區塊「在籍清冊」「歷年註冊」，各自顯示這校目前匯入的是哪一份、什麼時候匯的，選檔後頁面自動預覽（沒有另外的預覽按鈕），按「確認匯入」才整校取代並寫操作紀錄。在籍另有「清除這校在籍資料」（這校已有在籍資料才會出現，再確認一次，真的刪到資料才寫操作紀錄）；歷年沒有清除，資料不對就匯入正確的檔蓋過去。
- **選錯校的防呆**：校區來自頁首下拉、會跨頁帶著，選錯會整校蓋掉別校，而 90% 門檻擋不住（他校學生也住高雄）。所以預覽與確認對話框都用大字寫「匯入到：〇〇校」；在籍預覽旁顯示檔案上的園所名稱供核對，並和這校目前的清冊日期、人數並列；歷年把兩邊都有、註冊人數不同的學期並列，新檔缺少的學期要多勾「我知道這些學期會被刪掉」才能確認；統計表看不懂時顯示遮罩後的表頭，可複製給開發者核對。
- **在籍清冊：姓名與生日不離開瀏覽器**：瀏覽器讀檔、算班別，只送「班別＋地址」（一次最多 2000 位、地址最長 120 字）；地址只在選檔後自動預覽的那一次送到伺服器，和正式站使用中的門牌比對，比對完就丟，不進資料庫、日誌、操作紀錄與錯誤回應；伺服器只存小數 3 位的點、區、里與比對等級。「確認匯入」送回預覽回來的去識別資料。這推翻 10-15 的「地址不離開 Mac」，範圍只限地址會經過伺服器。有點比例不到 90% 不能從頁面匯入（CLI 的 `--allow-low-hit` 仍是備用），預覽到確認之間門牌換版則回 409、要重新預覽。
- **歷年註冊：備註列的幼生姓名不離開瀏覽器**：瀏覽器用 SheetJS 讀 `.xls`，每張表只擷取表名、第 2、3 列表頭與年級列的數字（年級列裡的非數字文字換成固定記號），備註列不擷取。後端把 `history/workbook.py` 拆成不依賴 xlrd 的格子表解析層（`history/grid.py`，正式站可以 import）和留在 extract 群組的 xlrd 轉接層，兩條路徑解析結果相同，CLI 輸出不變，xlrd 沒有進正式依賴。
- **SheetJS 0.20.3 放進 repo**：npm 上的 0.18.5 有 CVE-2023-30533、CVE-2024-22363，修正版只在 SheetJS 自己的 CDN，所以官方 tarball 放在 `admin/vendor/xlsx-0.20.3.tgz`（來源與雜湊見 `admin/vendor/README.md`），`admin/package.json` 用 `file:` 指向它，`deploy/web.Dockerfile` 在 `npm ci` 前先 `COPY admin/vendor`。只能用套件入口 `xlsx.mjs`（實測 `dist/xlsx.mini.min.js` 讀不了 XLS、`dist/xlsx.core.min.js` 在 Node 載入失敗）；動態載入，只有在歷年註冊選了統計表檔時才下載，其他後台頁面的 bundle 不變。
- **新端點**都在 `/api/website/v1/admin/admissions/imports/...`：`status`、`enrolled/preview`、`enrolled/apply`、`DELETE enrolled`、`history/preview`、`history/apply`；同招生統計的 `admissions.stats`＋校區檢查，招生開關關閉時不掛路由（404）；預覽不寫資料庫，這組路由的 422 不回傳輸入值（預設會帶 `input`，也就是地址）；操作紀錄 metadata 只放人數、日期與版本。沒有新 migration、新環境變數與後端依賴；`body_limit.py` 與 `web/shared/request-guard.ts` 的 1 MB 上限沒動。
- **CLI 不變**：`enrolled-match`、`enrolled-import`、`enrollment-history-extract`、`enrollment-history-import` 的參數與輸出都沒變（`match_roster` 變成吃 `(班別, 地址)` 核心的薄包裝）；`deploy/README.md` 的「在籍學生匯入」「歷年註冊匯入」兩節改成後台上傳為主、CLI 列為「備用（本機指令）」。
- **驗證**（Node 22.23.2；獨立測試庫 `ivy_website_test_import1021`；以下是最終審查修正後 `3d9a3477` 的結果）：
  - 後端全套 pytest 4677 passed、1 skipped（12 分 31 秒）。
  - admin `typecheck` 通過；vitest 第一次全套有 4 個失敗（沒記下名稱），之後連跑三次都是 167 檔 3210 passed、1 skipped。`build` 後 SheetJS 是獨立的 492 kB chunk（gzip 160 kB），主 chunk 111 kB。
  - web `typecheck` 通過、`test:website` 111 檔 1344 passed；`contract:check` 一致；`deploy/tests` 通過。
  - 真檔核對（只由主 session 在本機做，只印數字）：義華統計表經瀏覽器擷取再交伺服器解析，和 CLI 結果相同（132 列、3 則警告，送出約 36 KB）；義華清冊的瀏覽器解析和後端解析一致（192 位、列印日期、班別分布、地址集合都相同），送出的本文只有地址與班別（約 13 KB），清冊沒有空白地址。
  - 沒驗證：正式站門牌下的真清冊預覽（部署後由業主上傳）、Docker 實際建置、真瀏覽器操作（畫面截圖用的是假 API 與合成檔）。

## 2026-10-21 前台效能與畫面掃描：前五條修正（`fix/web-audit-20261021`）

對正式站 11 頁做效能（手機 Slow 4G＋CPU 4×、桌機不限速）與畫面巡檢，加上 origin/main 原始碼審查，每條發現再交給反駁者複核：成立 23 條、推翻 11 條。這次先修影響最大、工作量小的五條，其餘列在使用者手上的報告裡待挑。

- **three 又被 prefetch 到每一頁（回歸）**：10-20 布幕引擎與日常紙張改從 `app/utils/three-lite.ts` 具名匯入後，共用 chunk 在 manifest 的 `src` 變成 `utils/three-lite.ts`，`build:manifest` 只比對 `node_modules/three/` 而漏掉，正式站首頁以外每頁都多 prefetch 108 KB（br）。規則補上 three-lite；本機 production build 實測 8 頁 SSR HTML 都不再有這支 prefetch，/news、/visit、/about 全程不抓，首頁仍在布幕／紙張需要時載入。
- **米白膠囊的焦點框看不見**：`.header-pill :focus-visible` 原本是 `--paper`，10-20 膠囊改米白底後對比 1:1。改用膠囊字色 `--pill-fg`（深綠）；/about 桌機與手機收合後 Tab 進膠囊，外框實測 3px 深綠。
- **加入行事曆選單只靠換底色表示焦點**（#eff1e6 對 #fffdf6 只有 1.12:1，高對比模式完全看不到）：補 2px 主綠內框，forced-colors 用 `Highlight`。
- **/visit 的 LCP 圖（第一張校區照）以 Low 優先序排隊**：第一張加 `fetchpriority="high"`，網址帶校區（直接進第二步）時不給。CDP 實測 initialPriority 由 Low 變 High。
- **/anniversary 開場影片沒有連線閘門**（手機 6 MB、桌機 12 MB）：首屏前的閘門比照 `heroMayAutoplay`，省流量、2G／3G、downlink 低於 `HERO_MIN_DOWNLINK_MBPS` 就不自動播，訪客仍可按「重看開場影片」。實測 downlink 1.6 與 saveData 時不播、不下載 mp4，downlink 10 照常播。
- **驗證**（Node 22.23.2）：web `typecheck` 通過、`test:website` 110 檔 1339 passed；新增 `web/tests/web-audit-20261021.spec.ts`（10 條，manifest 規則改回舊版時會紅）。

## 2026-10-21 維護一批：web 依賴、預約小修、寄信規則、公開站 e2e 進 CI（`fix/maint-tests-20261021`）

使用者盤點後要求「先做這些」：依賴、測試債、延後的小 bug。三條分支（後台、web＋後端、測試）各自從 main 開，最後併在這裡。

- **web 依賴**：`overrides` 加 `@nuxt/devtools` 3.4.3（已不帶 `simple-git`）與 `@vitejs/devtools` ^0.7.1（devtools 的 optional peer；不釘住 npm 10 會在重新解析時 `edgesOut` 當掉），lockfile 用 npm 10.9.8 產生，連帶 vite 8.3.4、launch-editor 2.14.2。`npm audit --omit=dev` 16 項（2 critical）→ 11 項（0 critical）。剩下的 `braces`（連帶 micromatch、fast-glob、globby）與 `node-forge`（連帶 listhen、nitropack、`@nuxt/cli`、nuxt）上游沒有修正版。正式映像只複製 `web/.output`，`.output/server/node_modules` 沒有任何一個漏洞套件，全部只在開發與建置工具鏈。試過直接覆寫 `simple-git` ^4：`npm ci` 過，但 postinstall 的 `nuxt prepare` 報 `does not provide an export named 'default'`，會讓 Docker 建置失敗，沒採用。
- **官網預約表單**：送出回 422 時焦點移到第一個 `aria-invalid` 欄位（等 fieldset 解除停用後才聚焦，找不到可聚焦欄位才退回頂端摘要），前端驗證與 422 共用 `focusFirstInvalidField`。Email 說明的 `aria-describedby`、複製修改連結失敗提示在 main 已有，沒動。
- **後端寄信**：outbox 背景寄信在正式環境也只認 SMTP（原本沒設 SMTP、有 sink 資料夾時會把家長信寫成檔案並算已寄出）；`email_adapter.deployment_email_adapter` 成為 outbox、重設密碼、系統狀態測試信三處共用的規則，沒有管道時照舊走「未配置」，不是啟動驗證。分校停用（`campuses.active=false`）後取消信不附重新預約網址，改用信件既有的「歡迎來電洽詢」。更正 `booking/access_routes.py` 一段「沒設 SMTP 之後仍會寄出」的註解（實際會標 skipped、不補寄）。
- **後台**：招生統計「五校比較」在 1280 寬框內橫捲 16–21px：只對這張表把欄內距 12→10px（1280／1366／1440 實測框內不捲）；比率是兩位數／兩位數時 1280 仍會捲約 40px，要根治得改欄位或讓分數換行，沒做。總覽今天的參觀狀態用字改用案件列表的 `VISIT_PHASE_LABELS`（畫面不變）。出生走勢拿掉沒有樣式的 `.birth-series__period`、補 CSV 匯出失敗測試，`villageTable.test.ts` 欄數改成具名推導；`_birth_total` 與 `query_trends` 的 `total` 合成 `_month_total`。接待月曆快速切月份的競態防護原本就在（`requests.isCurrent`），補一條測試。
- **記錄過但現況已不存在**：預約全程手機 390 溢出（實測 390／360／320 都在框內橫捲）；authGuard 遇 `other-user` 自動換帳號（10-12、10-13 已修）；「預約正常」依參觀時間排序（「接下來」頁籤已送 `visit_asc`）；`admissions-follow-up` 台北 00–01 點必紅（`tests/stack/db.ts` 已把下限設成台北今天 00:00）。
- **tests/e2e**：原本接在開發中的服務上跑、沒有任何 workflow 執行，發布與預覽兩支還會在本機開發庫建帳號。改成和 stack 同一套 `start-api.sh`／`start-web.sh`，用自己的庫名與埠號（`tests/e2e/e2e-env.ts`：`ivy_website_e2e_public_test`、8720／3720），只看伺服器行為的 6 支只在 1440 跑；CI 的 E2E job 在 stack 之後接著跑 `npm run test:e2e`（E2E 不擋部署，部署時間不變）。`release-freshness` 和「站內換頁不重抓已發布內容」並不矛盾：它是先整頁開 `/visit` 再點回首頁，標題與說明改成這個口徑。`public-site` 的 sitemap 斷言從 404 改成空 urlset（09-25 `c5e1b24d` 起的行為）。
- **CI 抓到的兩項**：`test_parent_visit_reminder.py` 原本 monkeypatch `maintenance.get_email_adapter`，改走共用規則後要 patch `deployment_email_adapter`。`tests/stack/schedule-flow.spec.ts` 有既有競態：後台「儲存並開放」先存場次（摘要就出現），「開放線上預約」是接著另送的請求，測試看到摘要就開官網，慢的 runner 會讀到暫停；改成等「已開放線上預約」提示。
- **清理**：關掉 10-19 比稿留下的 8811、8813 http.server 與 3161 nuxt dev；移除已上線的 `about-crayon-20261019`、`visit-slot-usage-20261013` worktree（沒有其他 worktree 連著它們的 node_modules／.venv）；刪掉 153 個已併入 main 的本機分支。
- **驗證**（Node 22.23.2、npm 10.9.8、本機 PostgreSQL）：本機 stack e2e **155 passed**（6.9 分鐘，含 `exports.spec` 的下載檔名，用 Google Chrome）；`npm run test:e2e` 34 passed、6 skipped（各視口不適用的項目）；`npm run e2e:build` 成功。web：乾淨 `npm ci`（npm 10）、`typecheck`、production `nuxt build`、`nuxt dev` 啟動到 DevTools v3.4.3，相關單元測試檔全過。admin：`typecheck`，相關的 7 個測試檔全過。後端：相關的 10 個測試檔全過。`feature/maint-20261021` 的 CI（run 39534217609，`359e4530`）Frontend web／admin、Backend 三組全套、E2E（stack＋公開站四視口）全部 success。
- **待決定**：五校比較在資料變大時仍會橫捲；`login?reason=other-user|session-changed` 重新整理後要不要一律不自動 restore；`CampusStatusCard`／`bookingReadiness` 的「已確認、還沒參觀」要不要改「預約正常」；BirthSeries 與 `.stats-bar` 要不要抽共用長條元件；vitest 4 主版升級（dev 依賴的 2 個 critical）。

## 2026-10-21 Pillow 13、certifi 解除 CI 依賴稽核（`fix/deps-audit-20261021`）

10-20 的 11 項修正（#49，`2480f516`）推上 main 後，Backend 第 1 組的 `pip-audit` 擋下部署：`pillow` 12.3.0 有 8 個公告（修正版 13.0.0）、`certifi` 2026.7.22 有 1 個（修正版 2026.10.19），所以那 11 項還沒上正式站。`backend/pyproject.toml` 的 Pillow 約束從 `>=12.3,<13` 放寬成 `>=13.0,<14`，`uv lock --upgrade-package pillow --upgrade-package certifi` 只動這兩個套件。

- **驗證**：本機用 CI 同版 `uvx pip-audit@2.10.1` 掃 `uv export --no-dev` 的清單，0 項。`backend/app/media/` 用到的 Pillow API（`Image.open(formats=…)`、`Image.Exif`、`ImageOps.exif_transpose`、`getexif`、`MAX_IMAGE_PIXELS`、`DecompressionBombError`）在 13.0.0 下照常運作：15 個素材相關測試檔加上 `-W error::DeprecationWarning:PIL`，202 passed、1 skipped（本機 ffmpeg 沒有 zscale 的 HDR 測試，原本就 skip）。後端全套交給 `feature/` 分支的 CI。

## 2026-10-20 全專案 bug 與資安掃描：11 項修正（`feature/security-audit-fixes`）

使用者要求「掃描專案的 bugs 以及資安」並全部處理。對 `95542b5` 分四路唯讀盤查（後端資安、後端正確性、web／admin、相依套件與部署）：沒有可直接利用的 Critical／High 漏洞，git 歷史（shallow，50 個 commit）沒有外洩密鑰，`pip-audit` 執行期套件 0 項。修正如下，每項都補了「修正前失敗、修正後通過」的回歸測試（切片測試只寫在後端與 web）。

- **招生**：提早到場清掉未來場次、事後才補建的招生訪視，參觀日期改用最後一筆 `completed` 歷程的台北日期，不再是補建當天（`admissions/booking_link.py`）。`tour_guide_user_id` 只接受這個校區啟用中的帳號，別校或停用帳號一律回 `TOUR_GUIDE_INVALID`，不回對方的顯示名稱（`admissions/records.py`）。
- **預約**：人工補登連點兩次、剛好搶最後一個名額時，拿到時段鎖後再查一次重播，回原收據而不是 `SLOT_FULL`（`booking/service.py`）。停課通知發連結前先鎖案件列重讀狀態，同時被家長取消的案件不再拿到新的修改連結（`booking/closure_service.py`）。
- **排程發布**：一筆排程丟出非預期例外時回滾、標成 failed（`UNEXPECTED_ERROR`，照常通知排程的人），後面到期的排程照樣發布，不會每輪卡在第一筆（`content/publish_jobs.py`）。
- **素材**：檔名超過 255 字截斷（保留副檔名），不再 500（`media/service.py`）。
- **帳號**：CSRF token 改用 `hmac.compare_digest`。用重設連結設定新密碼時，比照停權一併解除 LINE／Google 綁定，稽核多記 `line_unlinked`／`google_unlinked`（後台自己改密碼不動綁定）。
- **部署**：`deploy/api-start.py` 要求 `WEBSITE_ENVIRONMENT` 必須是 `production`（原本只檢查有沒有設，誤設 development 會少 Secure cookie、開 `/docs`）。
- **web**：分校社群連結（FB／LINE／IG／YouTube）在 overlay 套 `safeWebUrl`，即時預覽的草稿不經後端驗證，`javascript:` 不會被綁進 href。
- **相依套件**：web 以 `overrides` 拉高 `shell-quote` 1.12.0（Critical）、`source-map-js` 1.2.2、`serialize-javascript` 7.1.2；admin `npm audit fix` 後 0 項。內建 npm 10.9.4 的 `npm audit fix`／`npm update` 會在 peer set 當掉（`edgesOut`），npm 11 產生的 lockfile 又讓 npm 10 的 `npm ci` 報缺 `unplugin@3.4.0`，所以只用 npm 10 能處理的末端套件 overrides。**仍未修**：`simple-git`（Critical，`@nuxt/devtools` 3.4.2 帶進來，3.4.4 已拿掉，但升 devtools 會碰上同一個 npm 10 錯誤）、`braces`、`node-forge`（上游沒有修正版）；三者都只在 `nuxt dev`／建置時用，正式映像只複製 `.output`。
- **沒做**：公開頁 CSP 沒有 `script-src`、後台與公開站同源（`web/server/utils/security-headers.ts` 註解已記）。要改成後台與 API 換獨立子網域，或公開站改用 nonce CSP，牽涉 Railway 網域與全站 inline script，另案處理。限流信任 `x-website-client-ip`，api 服務要維持沒有公開網域。
- **驗證**（Node 22.22、npm 10.9.4、本機 PostgreSQL 16）：後端全套 **4530 passed**；新增的 7 個回歸測試在舊程式碼上都失敗。web `typecheck` 通過、`test:unit` 108 檔 1321 passed、`nuxt build` 成功；`deploy/tests` 22 passed；`contract:check` 一致（重設密碼的說明文字改了，契約重新產生）。admin `typecheck` 通過，`test:unit` 3098 passed，但 `admissionsView.test.ts` 的 (h) 偶爾超過 5 秒上限：新 lockfile 連跑三次有兩次逾時（5.09–5.2 秒）、一次全過，main 的 lockfile 跑一次全過。這項在迴圈裡掛載整個招生頁 7 次，本來就貼著上限，判斷是時間抖動、不是這次的改動；PR CI 的 admin job 是綠的。PR #49 CI 七項全綠（正式部署 skipped）。

## 2026-10-20 手機孩子的一天：拍立得換成 WebGL 紙那一刻不再跳（`feature/day-print-mobile-20261020`）

使用者反映手機上「常春藤的一天」卡片渲染怪怪的。手機的 WebGL 紙要等停下滑動、卡片已經在畫面上才接手（桌機在卡片進畫面前就換好，所以只有手機看得到），換手那一刻有兩個跳動：

- **字距縮窄**：canvas 不吃 CSS `letter-spacing`，小標（.08em）、標題（.02em）、時間戳（.06em）整排一下變窄。`utils/paperPrints.ts` 讀 computed 字距、新增 `fillSpaced`：支援 `ctx.letterSpacing` 就直接設，不支援的瀏覽器逐字畫。
- **紙色變暗變黃**：主光偏暖（`0xfff4e0`）＋環境光 1.35，平放時紙面 247,237,217 → 234,219,193。主光改白光、環境光補到「環境＋主光 × 平放 N·L ＝ π」，平放就是貼圖原色（實測 245,236,216）；翻面、掀角時照樣有明暗。
- **驗證**（Node 22，dev server fixture 模式、Playwright Chromium＋SwiftShader，390×844 觸控與 1440×900）：換手前後截圖比對字距一致、紙色差 1–2；手機與桌機翻面正常、無 pageerror；web `typecheck` 通過；web 全套 109 檔 1328 passed（rebase 到 main `1f00cc2` 後重跑；新增 `tests/day-print-swap-20261020.spec.ts` 5 支）。
- **未驗證**：真機 iPhone／Android（尤其 Safari 是否支援 `ctx.letterSpacing`，不支援時走逐字畫）。
## 2026-10-20 效能與維護整理（`feature/optimization-20261020`）

使用者要求盤點「哪裡可以優化」後全部處理。分官網、後台、後端／CI 三塊，各自先驗證盤點說法再動手；行為與畫面不變。

- **官網**：週年素材、有雜湊的字型 CSS 改一年 `immutable`（`*-OFL.txt` 維持 30 天）；與 `optimized/` 位元相同的影片母帶、投影原圖移到 `web/media-src/`（`.output/public` 139 → 120 MB，`assets/hero-campus.mp4` 等字串仍是查找鍵）；three.js 改從 `utils/three-lite.ts` 具名匯入（chunk 737 → 538 KB，gzip 184 → 132 KB）；品牌字預載改 woff2（三檔共 15.9 → 12.1 KB）；預約表單與 `useCampusBooking` 共用場次設定快取；`HomeStoryViewer` 影片顯示控制鈕時不再 `aria-hidden`；環境頁 20 個 oklch 移進 `tokens.css`（`--ivy-env-*`）。
- **後台**：稽核與漏斗標籤拆成 `api/auditLabels.ts`、`api/analyticsLabels.ts`（首屏 labels chunk 47.7 → 34.4 KB）；Element Plus 改只載用到的 51 個元件樣式（入口 CSS 397 → 244 KB，24 頁桌機＋23 頁手機截圖相同，`elementPlusStyles.test.ts` 擋漏載）；三個對話框改延後載入；`useDebouncedFn` 取代五處手寫防抖；修跨年後場次日期少顯示年份；`RecordsTab.vue` 1117 → 954 行、`ContentEditor.vue` 1147 → 807 行；21 個以日期／輪次命名的測試檔併回功能測試（逐檔測試數相同）。
- **後端／部署／CI**：migration `111d9d36cda7` 加兩個索引（案件歷程 `(visit_request_id, event_type, created_at)`、outbox `(status, next_attempt_at)`，只加不刪，**合進 main 會自動套到正式 DB**）；outbox 每輪改成清空或用完 30 秒預算（原本一輪 10 筆）；即將參觀提醒一輪只查一次；漏斗看板只取卡片欄位、追蹤統計三個 COUNT 合一；里界 GeoJSON 只解析一次並在啟動時預熱；API 映像建置時預編 bytecode、不再帶 `backend/tests`；CI 的 ffmpeg 改用快取的 .deb；`booking/routes.py` 拆成四個模組（1812 → 339 行）、`admissions/schemas.py` 拆成套件（OpenAPI 不變）。
- **未做**：手機影片縮到 720p（DESIGN.md 定案保留 1440×810、首屏影片今天剛定案；試轉 day-mobile 7.5 → 1.8 MB、hero-mobile 2.2 → 0.9 MB，待業主決定）；後台登入徽章圖重壓（已接近最佳）；`geo/sync.py` 拆檔（約 70 處測試替換模組屬性，拆了會讓 patch 失效）；共用 csv mock（`vi.mock` 每檔各自 hoist）；BuildKit 快取掛載（不確定 Railway 支援）。
- **驗證**（Node 22）：web `typecheck` 通過、108 檔 1323 passed，首頁與 /environment 1440／390 截圖前後零像素差；admin `typecheck` 通過、164 檔 3102 passed／1 skipped，`build` 通過；`contract:check` 一致；`deploy/tests` OK；後端全套 4,532 passed；stack e2e 148 passed、1 failed、6 未跑（`exports.spec.ts` 訪視明細下載檔名是 `download`，同一份測試換成改版前的後台 build 一樣失敗，是本機用 Playwright Chromium 頂替 Google Chrome 的差異；後面 6 項是同檔序列測試沒跑到）。e2e 抓到 `/visit` hydration mismatch（預約設定快取把 SSR 的 null 當成沒讀過），已修正並重跑通過。migration upgrade → downgrade → upgrade 通過，`test_schema_drift.py` 比對模型與 DB 無差異。**未驗證**：Docker 映像實際建置（拉 base image 被 Docker Hub 429）、CI 工作流程實跑、Safari／iOS、上述 7 項匯出 e2e（待 CI 的 Google Chrome）。

## 2026-10-20 官網調亮第一層：孩子的一天、頁尾、膠囊、薄荷色帶（`feature/brighten-20261020`）

使用者覺得諾貝爾幼兒園官網比較明亮，看過比對與模擬後要求調亮。這次只拿掉不需要的暗面、版面不動；首屏影片調色另外上線（見同日「首屏影片調亮」一節），配色加入鮮豔色未做。規則與數字見 DESIGN.md「官網調亮第一層」。

- **孩子的一天**：整段墨綠紗減到大約一半；開場大標那一屏另疊一層補回舊的深度、跟著大標淡掉；底部說明字的帶加深補回。第一版只留上下緣，使用者覺得太亮，收回約一半。
- **頁尾**：深森林綠＋白字 → 淡綠底＋品牌深綠字。**浮動膠囊**：墨綠毛玻璃 → 米白毛玻璃＋深綠字。**薄荷色帶**提高彩度（首頁理念區、/about、預約頁）。
- **驗證**（Node 22，從 main `87ec0d95` 開發、rebase 到 `8f5a7a0c` 後重跑 web 驗證）：web `typecheck` 通過；web 全套 108 檔 1321 passed；e2e 公開站 6 支打 dev server 54 passed、8 failed（`public-site.spec.ts` 的 booking-config 與 robots/sitemap 兩項 × 4 個寬度，要後端與正式索引設定，未改動的 dev server 上同樣失敗）；背景影片上的字新版對比都不低於舊版（圖說與桌機眉標由未達變通過）；首頁平均 L* 桌機 61.3 → 69.0、手機 62.4 → 74.5。
- **已知問題（沿用舊版、只略改善）**：開場大標與手機金色眉標用最亮像素量不到門檻。

## 2026-10-20 招生潛力第二、三波：每年還能多招幾位的三個來源（`feature/admissions-potential2-20261020`）

接第一波的市佔率，「招生潛力與市佔率」分頁加上使用者要的第二個數字：**每年還能多招幾位**，拆成附近園所停辦釋出、現有的里還沒招到、新建案搬進來三個來源，各給低／中／高，旁邊寫「目前空位 N 位」，走勢圖標出 3 公里內的停辦。只看需求面、不受空位限制（使用者 10-20）；這個放寬只限本分頁。規格 `docs/specs/2026-10-20-admissions-potential-share-design.md`（§11 是第二、三波實作紀錄，含九條計畫裁定與執行期裁定的代價），計畫 `docs/superpowers/plans/2026-10-20-admissions-potential-share-wave23.md`；設計規則記在 DESIGN.md「招生統計：招生潛力與市佔率」。

- 資料：停辦回補檔換成 `kindergarten-closures-20261020.csv`（94 筆：停辦 62、改名 32，全部有離開日，窗口從 2025-06 延伸到 2022-08，多了名稱、核定、座標、類型），取代 10-15 的 47 筆檔；每輪幼兒園同步把檔裡的停辦補寫成事件（資料表沒有的園所補一列停辦），異動事件保留期 24 → 72 個月。產生腳本 `backend/scripts/build_kindergarten_closures.py` 重寫（每月樣本＋離開區間逐版掃描、`--merge`、`--cache`）。**沒有新 migration、沒有新依賴、沒有新環境變數。**
- 計算：新模組 `backend/app/admissions/potential.py`，參數全在檔頭常數、畫面「怎麼算」照列。來源一照報告 A-07 全式（核定 × 實收率 × (1 − 畢業比例) × 承接率 × 距離係數 × 價格係數）按學年窗口加總；來源二是 Poisson 距離模型加經驗貝氏收縮，區間用以里為單位的自助法；來源三是一年內交屋的在建預售案 × 每百戶孩子數 × 距離帶占有率。來源二只回距離帶彙總、不回逐里數字。
- API：`GET /admin/admissions/potential` 多回 `potential`（三個來源、總數、空位、3 公里內停辦事件），權限仍是 `admissions.stats`（只有總管理者）。後台：兩張大數字卡並排、三個來源表（區間條、可展開怎麼算）、走勢圖停辦三角形；手機兩張卡上下排。
- **驗證**：真資料——回補 94 筆；真回補檔 3 公里內 2022-10 起停辦 **11 所、核定 1,578 席，和報告 B-04 完全一致**；來源一在本機驗證庫（沒有收費資料，價格係數全為 1）低／中／高 **5.3／19.0／55.3**，114 學年窗口 44.1 位和童年綠地實際轉來約 42 位相近；回測愛爾蘭 8.9、童年綠地 31.5。後端全套 4,518 passed／1 skipped；admin 184 檔 3,098 passed／1 skipped，`typecheck`、`contract:check` 通過；stack e2e 全套 155 項（園所變化的斷言改依回補檔算預期後，重跑結果由主 session 補）。桌機與手機截圖：待主 session 補。
- **未驗證**：來源二、三的真資料數字（本機沒有義華在籍清冊與完整預售座標，只用合成資料測，部署後在正式站對報告的 1.2／5.2／11.3 與 1.0／1.6／2.5）、正式站、真實後台登入畫面。已知限制：來源一是過去平均，數字（中 19、高 55）比報告 A-07 的前瞻估計高很多；已停辦園所多半沒有收費資料、價格係數取 1；沒有連鎖折扣，數字偏高。**尚未 push、尚未部署**；部署與部署後檢查在 `deploy/README.md`「招生潛力第二、三波」。

## 2026-10-20 首屏影片調亮（`feature/hero-brighten-20261020`）

使用者要求首屏影片調亮一點。從園方原片重做首屏影片，沿用 09-23 平順版的七鏡頭與畫質處理，在壓縮前加一道調色：亮度走白色 soft-light 曲線（強度 .6，中間調拉亮、亮部與黑位不動）、色度 ×1.06。首屏封面與消息「一起跑向前」封面套同一條曲線。遮罩、版面、文案、播放規則都沒改。`scripts/optimize-site-videos.py` 改指向 `design/hero-video-grade-20261020/`，重產影片與封面的雜湊網址，刪掉舊的 `hero-desktop-7dd03551eb53`／`hero-mobile-ba791e4aa97c` 與封面舊衍生圖。檔案：桌機 5.67 → 5.43 MB、手機 2.26 → 2.15 MB。

驗證：12 幀＋封面依 CSS 遮罩離線合成量白字對比，最差值 1280 寬大標 4.86、內文 5.50、1024 寬導覽 4.86、手機導覽 4.67（原本 4.66），新爆白 0%；照片區 L* 57.7 → 68.2。Chrome 1440／1280／1024／390 截圖版面相同、照片區 L* 54.1 → 64.4，桌機與手機都播到新檔；封面接影片第一幀色差 1.6/255。Node 22 `nuxt typecheck` 通過、web vitest 108 檔 1321 項通過。比較過 CSS `brightness()`（亮部爆白）與疊白色 soft-light 混合層（封面載入前出現灰白、iOS 不可靠），都不採用，見 DESIGN.md。Safari／iOS 實機未驗證；凍結 vanilla 原型未改。

## 2026-10-20 資安與 bug 稽核 14 條修正（`fix/audit-fixes-20261020`）

使用者要求「檢查資安以及 bugs」：對 origin/main `817d516d` 快照做 11 個面向的盤查，每條發現由兩位獨立複核者嘗試推翻，保留 14 條（無高風險可直接利用的漏洞；權限與跨校隔離、前端注入、部署設定三個面向沒有發現），使用者要求全部處理。

- **預約與通知**：停課日的預約成功／已變更信改寫成停課內容（不再寫照常參觀與修改期限），停課前就排著的同案信由停課通知取代；寄信當下已過線上修改期限時不寫已過的期限、改請來電；重新產生家長連結／重寄確認信在鎖內重讀場次；最遠開放超過 60 天的校區，官網、家長改期、後台補登與改期都讀得到 61 天以後的場次（前端查到一年後、伺服器截到該校開放範圍）；「場次使用情況」只記從今天查到開放範圍最後一天的查詢，另加全站每分鐘、每來源每日、全站每日上限。
- **認證、招生、個資清理**：解除綁定與停權鎖住帳號列再讀；已退出的訪視不能釋放保留座位；手動新增招生訪視支援 `Idempotency-Key`（重送回原紀錄）；立即清理帶確認時的政策版本，不一致回 409；里界調整合併組的參觀率只除半徑內組員、總結句寫明合併進來的半徑外里數、里卡片距離修正。
- **素材**：`media_variants.size_bytes`（migration `a6c2e9f4b8d1`，接 `b8e2d6a4f931`，只加欄位、不回填），配額把衍生檔算進去，背景轉檔在配額鎖內重算；HDR 轉色調逾時不再退回不轉色調重跑。
- **官網**：首頁動態換活動時重新產生 .ics（NewsDialog 同型一併修）；idempotency key 在沒有 `crypto.randomUUID` 的瀏覽器退回 `getRandomValues`。
- **驗證**（Node 22，分支從 main `252585e2`）：後端全套 4062 passed／1 skipped；admin 全套 181 檔 3002 passed、`typecheck` 通過、build 通過；web 全套 108 檔 1321 passed、`typecheck` 與 build 通過；契約重產後一致；`deploy/check_schema.py` 通過、`deploy/tests` 22 項 OK；stack e2e 155 passed。
- **待決定**：既有衍生檔 `size_bytes` 要不要回填（目前已上線影片的衍生檔仍不計入配額）；背景轉檔超配額時上傳要不要直接回 409；招生聯絡紀錄 `POST /contact-notes` 也沒有 idempotency；清理只綁版本、沒綁筆數；合併組列的 2–5 歲含半徑外組員、參觀率分母只算半徑內；舊瀏覽器（iOS 15.0–15.3）整站支援要另訂 browserslist。**尚未 commit、尚未 push、尚未部署。**

## 2026-10-20 招生統計新增「招生潛力與市佔率」第一波：歷年註冊與 3 公里市佔率（`feature/admissions-potential-20261020`）

使用者看完整合判讀報告後，要後台自己算出「3 公里內的 2–5 歲孩子有幾成在義華」並看逐年走勢，不必每次重寫報告。規格 `docs/specs/2026-10-20-admissions-potential-share-design.md`（§10 是第一波實作紀錄），計畫 `docs/superpowers/plans/2026-10-20-admissions-potential-share-wave1.md`；分三波，這是第一波，**只有市佔率、沒有任何推估**。設計規則（口徑、只給總部、這次對「不做預測」的放寬只限本分頁）記在 DESIGN.md「招生統計：招生潛力與市佔率」。

- 後端：新表 `campus_term_enrollment`、`geo_village_ages_september`、`geo_elementary_grade1`（migration `76c4bf84b907`，接 `a6c2e9f4b8d1`，只新增表與放寬約束）；新 CLI `enrollment-history-extract`（本機用 xlrd 讀園方目標執行統計表 xls，只讀年級列，備註列不讀不存不印，輸出只有數字的 JSON）與 `enrollment-history-import`（正式站整批取代，多一個欄位整份拒絕）；`geo-sync` 多 `--september-file`（每年九月底各里人口，107 年起，舊三民／鳳山里代碼寫入時換成現行代碼）與 `--elementary-file`（教育部國小一年級人數，107 學年起，檔名 `NNN_basec.csv`），打包（種類 `september`、`elementary`）與自動同步都接上；`GET /admin/admissions/potential`（`admissions.stats`，只有總管理者）回傳歷年市佔率與國小對帳（`app/admissions/share.py`）。
- 後台：招生統計新子分頁「招生潛力與市佔率」（`sub=potential`）：大數字卡、手寫 SVG 走勢折線、可收合的各學年數字（可匯出 CSV）、國小對帳一行；手機（≤720px）卡片滿版、表改 2×2 小卡。
- **驗證**（Node 22）：真檔（本機，原始 xls 只由主 session 讀，不進 repo、不交給 subagent）33 張表表頭全部認得、132 列，104～115 學年秋季註冊和報告 I-9 §7 完全一致，3 條總人數警告；匯入 107～115 九月底人口後，115 學年分母 9,788（3 公里內 98 里，與報告一致），107～114 學年和報告分母差 −0.05%～−0.11%，市佔率到小數第二位與報告一致（只有 110 學年 1.32% 對 1.31%）；國小對帳 29 所、各學年比值 0.921～0.982、最新 0.937，未超過 0.05 不提醒。各任務的單項測試與逐任務審查都通過。後端全套 4,258 passed、1 skipped（總審查修正前跑的）；admin 單元 179 檔 3,027 passed、1 skipped；`typecheck`、`contract:check` 通過；桌機 1440×900、手機 390×844 截圖無 console error、無橫向捲動（`output/potential-wave1/`，未進 repo）。總審查後修正：走勢從 107 學年起、切校區不殘留、錯誤訊息不印多餘欄位名、九月檔先驗證。
- **未驗證**：正式站、Railway 連不連得到 `stats.moe.gov.tw`（第一次匯入建議走打包）、真實後台登入畫面。**10-20 已部署 main `4c90ef58`（run 39374305069），義華歷年註冊、九月底人口與國小已匯入，正式站畫面數字和本機驗證一致。** 部署後的人工步驟（歷年註冊 extract／import、九月底人口與國小的打包匯入）在 `deploy/README.md`。

## 2026-10-20 附近幼兒園加近 3 年裁罰與最近一次評鑑（`feature/admissions-data-20261020`）

使用者要把「附近同業比較」留下的 C 案做出來：附近幼兒園清單不只有「有裁罰紀錄」旗標，要看得到近 3 年裁罰件數、處分與違規內容、最近一次評鑑結果。規格 `docs/specs/2026-10-20-peer-penalties-evaluations-design.md`（§8 實作紀錄），部署與手動退路在 `deploy/README.md`「公開地理資料同步 → 幼兒園裁罰與評鑑」。

- 後端：新表 `geo_kindergarten_penalties`、`geo_kindergarten_evaluations`（migration `b8e2d6a4f931`，另把 `geo_dataset_status.dataset` 欄放寬到 32 字）；裁罰每 7 天讀 kiang 一所一檔（GitHub API 被限流時退回已知園所名稱逐一試），**「負責人／行為人：姓名」只取標籤轉成對象類別，姓名不進資料庫、API、日誌**；評鑑每 30 天走教保資訊網公開搜尋（ASP.NET 表單，約 69 頁，只用 id 白名單讀評鑑表三欄），**伺服器沒送中繼憑證，改帶 certifi 加隨程式提交的 TWCA 中繼憑證，不關閉憑證驗證**；整表替換、殘缺門檻與時間／大小上限；`fetch_geo_bundle.py --kindergarten-only` 與 `geo-sync --kindergarten-…-file`／`--bundle` 是手動退路；附近幼兒園端點每所多裁罰與評鑑摘要，新端點 `GET /admin/admissions/area/kindergartens/{source_id}/records`。
- 後台：列上「近 3 年裁罰 N 件」（只有 3 年前的寫淡色「3 年前有裁罰」）、最近一次評鑑小字、展開讀明細（裁罰對象只寫「園方受罰」「教保人員個人受罰」），清單下方加資料來源與人名不顯示的說明。
- **驗證**（Node 22）：真檔 238 檔 571 筆 0 筆略過，534 列、對到園所 441 列／194 所；教保資訊網對真站一次 GET 加一次 POST（第 1 頁：10 所、共 689 所、69 頁），內附中繼憑證驗證通過；後端單一次執行 1,445 passed（`test_geo_*.py` 全部、區域分析相關 `test_admissions_*`、系統狀態、權限表；不是後端全套）；後台全套 177 檔 2,988 passed，`typecheck` 通過；契約一致。
- **未驗證**：正式站、評鑑換頁（第 2 頁起沒有對真站試）、GitHub API 對 Railway 出口 IP 會不會限流、真資料畫面、stack e2e。**尚未部署、尚未 push。**

## 2026-10-20 招生區域加預售建案、預約設定的校區代號含控制字元不再 500（`feature/admissions-data-20261020`）

使用者要讓分校提早知道哪些里兩三年後會有一批新住戶：區域分析加內政部「預售屋建案備查」資料。規格 `docs/specs/2026-10-20-admissions-presale-design.md`（§8 實作紀錄），部署與手動匯入步驟在 `deploy/README.md`「公開地理資料同步 → 預售建案」。

- 後端：新表 `geo_presale_buildcases`、`geo_parcel_points`（migration `a3d7f1c9b5e2`）；容錯解析單檔（銷售期間含換行與逗號）、不讀起造人；在建／已登記／不明狀態與預計交屋粗估；先用地號座標點入里界、再用坐落街道比對門牌；每 30 天同步、內容沒變只記確認；`trends` 多每里在建戶數，新端點 `GET /admin/admissions/area/presale`；`fetch_presale_parcels.py` 本機查地號座標（正式站不連國土測繪中心），打包與 CLI 多兩種資料。
- 後台：「各里」表多「在建預售（戶）」欄與總結句、地圖多「在建預售」著色與建案點、完整表格多「預售建案」分頁（手機卡片、可匯出 CSV）、里卡片多一列。
- 另修：`GET/PATCH /admin/booking-config/{campus_key}`、`/readiness`、`POST /admin/slots` 的校區代號含 `%00` 回 404、`GET /admin/slots?campus_key=` 回 422（原本 500）。
- **驗證**（Node 22）：後端單一次執行 1265 passed（`test_geo_*.py`、區域分析相關 `test_admissions_*`、`test_admin_bug_audit_20261006.py`、系統狀態、權限表、稽核涵蓋、預約 readiness；不是後端全套）；後台全套 176 檔 2974 passed，`typecheck` 通過；契約一致。真檔解析 661 案 0 失敗；真門牌＋真檔本機示範庫加 Playwright 1440／390 看過畫面。
- **未驗證**：正式站、真實向國土測繪中心查地號、地號座標補上後的命中率、Safari／iOS 實機。**尚未部署、尚未 push。**

## 2026-10-19 關於頁手機版改成上翻畫冊（`feature/about-mobile-flipbook-20261019`）

使用者覺得 /about 手機版「看起來怪怪的」（桌機立體書在手機被拆成上下兩張紙），比稿 `design/about-mobile-directions-20261019/`（Desktop 工作區）選 A「上翻畫冊」，第二版把五校改成高雄立體地圖後做進 `web/`。規則見 DESIGN.md 同日一節。只動 900px 以下，桌機立體書不變。

- 手機整本換成頂端線圈裝訂的畫冊，往下捲一頁往上掀；第一章一頁一校，照片卡紙站在高雄立體地圖上，地圖一校一校長出來、虛線把五校依序連起來；封底書籤加各校小照片。放不下（小手機、橫拿）就上下排開。
- 新增 `AboutFlipBook.vue`、`AboutFlipMap.vue`、`about-flipbook.css`、`utils/about-flipbook.ts`、`utils/about-content.ts`（桌機與手機共用常數）、`scripts/build-about-map.mjs`（產生 `generated/about-map.ts`）、`tests/about-flipbook.spec.ts`（16 項）；`AboutContent.vue` 包一層 `.abk`、立體書動畫只在寬螢幕建立、蠟筆濾鏡移到 main 底下、拿掉右頁接縫紀念章；`about.css` 拿掉舊手機規則；`AboutCrayon.vue` 加畫冊的塗上／長出規則；`page-copy-stress.cjs` 加畫冊欄位；改 `about.spec.ts`、`about-crayon.spec.ts`、`mobile-ux-20261002.spec.ts` 的手機斷言。
- **驗證**（Node 22，分支從 main `89b0f65b` 開）：web `typecheck` 通過、單元測試 106 檔 1313 passed（新增 `about-flipbook.spec.ts` 16 項）；`nuxt build` 通過（postcss 的 Lexical 警告是首屏 hero 既有的）。dev server 與 build 產物（fixture）Playwright：430×932、390×844、375×812、375×667、360×740、820×1180 整本釘住翻頁，320×568、844×390 退回上下排開；1024、1440 桌機立體書照舊（`is-live`）、畫冊隱藏；各尺寸沒有橫向捲動。減少動態上下排開、`/about#voices` 翻到家長頁、平板 820↔1180 轉向互相拆建、手機首屏 CLS 0、axe（`main`，390 與 1440）0 項、Tab 每一步焦點都在最上面那頁看得到、換家長與播放影片正常、dev console 沒有錯誤與 hydration 警告。`page-copy-stress.cjs /about`（減少動態、`STRESS_MOTION=1`）全部通過，後台欄位填到上限時 390、820 仍釘住。
- **未驗證**：Safari／iOS 實機（3D 翻頁、`backface-visibility`、`scroll-snap` 與 sticky、`svh`）、Firefox；stack e2e（`tests/stack` 掃 `/about`）沒在本機跑。

## 2026-10-19 常春藤環境頁加蠟筆塗鴉（`feature/environment-doodles-20261019`）

使用者要 /environment 多一點童趣，比稿 `design/environment-playful-directions-20261019/`（Desktop 工作區）選 A「蠟筆塗鴉」、優化第二版後做進 `web/`。規則見 DESIGN.md 同日一節。

- 孩子在聯絡簿空白處畫的太陽、小鳥、彩虹、風箏、泡泡、兔子、香蕉蘋果、手印，捲到才一筆一筆畫出來，點了會動一下；第四章選到的學校把校舍塗上顏色。03 太陽弧上的太陽改塗橘黃。
- 新增 `web/app/utils/environment-doodles.ts`、`scripts/environment-tour-paint.py`（產 `web/public/assets/tour-paint-<校>(-roof).png` 十張）、`web/tests/environment-doodles.spec.ts`（10 項）；`EnvironmentContent.vue` 加空的塗鴉位置與動態載入；`environment.css` 加 `--renv-sun`、`--renv-crayon-*` 與位置；`rough-sketch.ts` 太陽改色；`environment-redraw.spec.ts` 加一項（手繪層之後建、預覽換內容跟著 refresh、卸載拆掉）；`environment-render.spec.ts` 的 `<main>` 基準多了塗鴉的空位置（可見文字基準不變）。
- **驗證**（Node 22，分支從 main `52e99730` 開）：web `typecheck` 通過、單元測試 105 檔 1297 passed。dev server（fixture）Playwright：1440／390／減少動態 9 個塗鴉都畫出、沒有 console 錯誤與 hydration 警告、塗鴉不可聚焦；小鳥的腳與曬衣繩高度差 1px（改寬到 1024 後也一樣）；方向鍵換過五所都塗上顏色；9 個塗鴉都點得到。效能數字見 DESIGN.md。mock 階段另看過 1024、820、360 寬不壓字。
- **未驗證**：Safari、Firefox、iOS 實機（SVG 濾鏡、CSS `mask`）；`nuxt build`；stack e2e（`tests/stack` 的 a11y、keyboard、hydration 掃 `/environment`）沒在本機跑。

## 2026-10-19 關於頁第三章改成孩子的蠟筆畫（`feature/about-crayon-20261019`）

使用者要 /about 第三章「我們的期許」多一點繪本感，比稿 `design/about-hope-picturebook-directions-20261019/`（Desktop 工作區）選 B。規則見 DESIGN.md 同日一節。

- 書頁上印著孩子畫的天空色帶、角落的太陽、草地（跨過書脊），房子和兩棵樹是剪下來的圖畫紙卡紙，照片用紙膠帶貼在窗上，引言「」是蠟筆畫的；翻開時色帶與草地一筆筆塗上，房子站好後藤蔓和煙畫出來。
- 新增 `scripts/about-crayon/build.mjs`（產生 `web/app/generated/about-crayon.ts`）、`AboutCrayon.vue`；拿掉向量紙房子、樹、草坡與常春藤 SVG 的模板與樣式；`about-popup.ts` 翻開時加 `is-opened`。
- **驗證**（Node 22，分支從 main `88bfd614` 開）：web `typecheck` 通過、單元測試 104 檔 1286 passed（新增 `tests/about-crayon.spec.ts` 14 項；改 `about.spec.ts` 括號、`mobile-ux-20261002.spec.ts` 舞台高度兩條斷言）；admin `aboutPage.test.ts` 20 passed。dev server（fixture）Playwright 1440×900、1366×650、1024×768、768×1024、390×844 看圖（捲動翻頁、卡紙站起、藤蔓與煙）；沒有 JS 與減少動態都是完成圖；axe（`#hope`，1440／390）沒有問題、dev console 沒有 hydration 警告；手機 CPU 降速 4 倍動畫期間 p95 16.7ms。
- **未驗證**：Safari、Firefox、iOS 實機（SVG 濾鏡與 CSS 遮罩括號）；`nuxt build`；stack e2e（`tests/stack` 的 a11y、hydration 掃 `/about`）沒在本機跑。

## 2026-10-19 入學頁拿掉訂位金 5,000 元（`fix/admission-deposit-20261019`）

使用者要求拿掉 `/admission` 入學流程第 3 格「保留名額」的「預先繳交訂位金 5,000 元，即可確定保留名額。」。10-16 招生判讀已查到這個金額超過《高雄市教保服務機構收退費辦法》第 8 條（114-04-29 修正）私立園每學期預收 1,500 元的上限，10-19 正式站仍顯示。入學頁線上讀 fixture（後台入學資訊頁從沒發布），所以改 fixture。

- 第 3 格改成「跟園所確認，就幫寶貝留下名額。」：不寫金額，也不另外寫辦理程序；長度控制在桌機與手機 390 都一行放得下（先試的「跟園所確認後，就幫寶貝把名額留下來。」會把「留下來」斷成兩行）。
- 同步 `web/tests/fixtures/overlay-initial-content.json`、`overlay-baseline-20260925.json`。全 repo 已沒有「訂位金」。
- **驗證**（Node 22，分支從 main `7efc441a` 開）：web `typecheck` 通過、單元測試 103 檔 1272 passed；後端 `test_admission_content.py` 16 passed（獨立測試庫 `ivy_website_test_deposit1019`，先 `alembic upgrade head`）；dev server（fixture）1440／390 Playwright：第 3 格新字一行、頁面「訂位金」0 次、沒有 page error。
- **沒有改**：第 1 格「以電話或親友介紹，確認名額並預約參觀時間。」和線上預約矛盾，仍等園方確認流程文字。

## 2026-10-17 首頁近期活動與最新消息改版：桌機方向 1、手機方向 3（`feature/news-next-20261017`）

使用者看了比稿 `design/news-directions-20261017/`（在 Desktop 工作區）後選「桌機方向 1、手機方向 3」，並拿掉這一區所有參觀入口。規則與細節見 DESIGN.md 同日一節。

- **桌機**：下一個活動放大（倒數、加入行事曆：Google 或 .ics），其他活動可展開；沒有活動時左欄不出現、消息整寬。消息不再自動輪播，一則大圖＋三列，可依校區篩（view transition），只看一校而不夠時補「其他校區最近」。
- **手機**：活動、消息、活動影片排成一列直式卡，取代活動影片色帶；點開是限時動態式的全螢幕檢視（進度條、點按換則、按住暫停、下拖關閉、暫停鈕）。
- **也改了**：拿掉英文眉標；`--ivy-news-muted` 調深到 5.2:1；後台「首頁最多輪播幾則」改「首頁最多放幾則」等文案；刪掉輪播、活動影片色帶的元件與測試。
- **驗證**（Node 22，分支從 main `60a9684c` 開，**未 commit、未 push、未部署**）：
  - web `typecheck` 通過、單元測試 103 檔 1272 passed（新增 `tests/news-home.spec.ts` 17 項：校區篩選、補其他校區、倒數、星期、Google 日曆 UTC 換算、.ics 跳脫與全天、動態排序與校區圈）；`nuxt build` 成功（3 個 postcss 警告是既有的首屏 calc，與這次無關）。
  - admin `typecheck` 通過、單元測試 168 檔 2704 passed、1 skipped。
  - dev server（fixture）Playwright：e2e `home-stories.spec.ts` 在 desktop-1440、mobile-390 三項通過（其餘為另一尺寸的 skip）；`nuxt-rendering.spec.ts` 通過；`public-site.spec.ts` 4 項失敗是 dev 模式沒有後端 booking-config 與索引開關，與這次無關。
  - 人工看圖 1920／1440／1024／390：桌機活動卡頂端對齊照片、篩選轉場、加入行事曆選單位置、展開其他活動；手機卡片列、校區圈、動態檢視（照片、活動、YouTube 原地播放）、Esc 關閉後焦點回卡片、看完最後一則關閉後不會被補發的 click 重開。fixture 是示意內容，非示意狀態（倒數、時間地點、行事曆）是暫時改 fixture 驗完再還原。
  - axe（`#latest-news`）：桌機、手機、動態檢視都沒有問題（修掉一個 landmark-unique）；dev console 沒有 hydration 警告。
- **未驗證**：Safari、Firefox、iOS 實機；正式站資料（正式站示意說明欄仍有值，上線後照樣顯示「示意」與「日期未定」，清空後台示意說明欄才會出現倒數與加入行事曆）；stack e2e（`tests/stack` 的 a11y、hydration 掃 `/`）沒在本機跑。

## 2026-10-17 入學頁拿掉過時的補助券（`fix/admission-subsidy-20261017`）

使用者回報 `/admission`「收退費辦法」的補助有錯誤或過時的內容。正式站後台的入學資訊頁從沒發布過（`/public/site` 沒有 `admission_content`），線上讀的是 `web/server/data/site-fixture.json`，所以改 fixture，不是改後台。

- **拿掉三張補助券**（`subsidies` 清空，頁面本來就會在沒有補助時隱藏「政府補助」）：
  - 「教育部補助 15,000 元／學期・大班學費」：這是 110 學年以前私幼 5 歲免學費的舊制。111 學年（2022-08）起，私幼 5 歲至入國小前改發「就學補助」，比照育兒津貼每月 5,000／6,000／7,000 元（教育部作業要點、高雄市教育局業務概況）。
  - 「高雄市政府補助（符合資格者）5,000 元／學期・中班、小班、幼幼班學費」：高雄市教育局現行補助裡沒有這一項。
  - 「中央或高雄市政府補助 3,000 元／月・2–5 歲特殊家庭」：現行對應的是高雄市「兒童托育津貼」，只有市府發，而且限低收入戶、單親、發展遲緩、身心障礙、原住民等七類身分；券上寫的「中央或」「2–5 歲」都不對。
- **收退費說明**拿掉「補助款皆待政府撥款到園後再轉發家長，開學後會協助辦理」：育兒津貼與就學補助是家長向戶籍地申請，不經過園所。保留「收退費依『高雄市教保服務機構收退費辦法』辦理」（現行法規，114-04-29 修正）。
- **保留**：私立幼兒園育兒津貼表（第 1／2／3 胎以上每月 5,000／6,000／7,000 元，不含公立、準公共、非營利）金額與現行一致。
- 測試資料同步：`web/tests/fixtures/overlay-initial-content.json`、`overlay-baseline-20260925.json` 換成新文案；`backend/tests/test_admission_content.py` 的「補助金額空白要擋」改成自己帶一筆補助，不再依賴 fixture 有補助券。
- **驗證**（Node 22、本機 PostgreSQL、獨立測試庫 `ivy_website_admsub_test`，分支從 main `9db0fe48` 開）：讀 fixture 的後端測試（`test_admission_content.py` 和其他讀 fixture、初始化內容的檔案）272 passed；web `typecheck` 通過、單元測試 103 檔 1258 passed；dev server（fixture）1440／390 截 `#fees`：0 張補助券、育兒津貼表與退費規定照常排版、沒有橫向捲動、沒有 console 錯誤。
- **沒有改**：後台的補助欄位與官網補助券元件都留著。但正式站後台的入學資訊頁是空表單（從沒建立內容），在後台只填補助就發布，會用這份不完整的內容蓋掉整頁；要改走後台，得先把整頁內容匯進後台。在那之前，入學頁文案照樣改 fixture。

## 2026-10-15 預約表單預計入學時間、預約案件排除標記（`feature/admin-wave3-20261015`）

後台功能第 3 波（規格 `docs/specs/2026-10-15-visit-expected-start-design.md`、`docs/specs/2026-10-15-visit-exclusion-design.md`，計畫 `docs/superpowers/plans/2026-10-15-admin-wave3-start-exclusion.md`）。

- **預計入學時間**：官網預約表單多一題選填單選（盡快、接下來四個學期的開學月份、還不確定），家長管理頁與後台都能改，到場建招生訪視時帶進入學學期。migration `b7e3c1a9d5f2`（加可空欄位，不改既有資料）。
- **排除標記**：總管理者與校區管理者可以把測試或重複的預約案件標為排除，不再算進總覽、參觀預約的結果與班別、預約全程、場次使用情況與提醒（預約流程、每日變化、依來源、預約鈕點擊讀去識別事件，扣不掉）；不釋出名額；列表可隱藏。migration `d4a8f2c6e913`。
- **使用者 10-16 確認**：總覽「本週五校」的已約／可約不扣排除的案件（排除規格 §3.3）。
- **正式站要做的事**：已發布的隱私權政策要請園方在後台補「預計入學時間」一項（後台草稿已補）。
- **驗證**（2026-10-16，Node 22、本機 PostgreSQL、獨立測試庫 `ivy_website_wave3_1015_test`／`_e2e_test`，分支從 main `c4524ed5` 開、併入 main 到 `f80c304c`，**未 push、未部署**）：
  - 最終修正後在 `707951e2`：後端全套 3736 passed、1 skipped（6 分 14 秒）；admin 168 檔 2704 passed、1 skipped；web 103 檔 1258 passed；admin、web `typecheck` 通過；`export_openapi.py --check`、`check-contract-types.mjs` 一致；`npm run e2e:build` 後 stack 全套 151 passed（含 `visit-expected-start.spec.ts`、`visit-exclusion.spec.ts`，視覺基準「案件明細」在 1% 門檻內，不用更新）。最終修正前在 `a4cf4060` 也全套跑過一輪（後端 3733、admin 2696、web 1256、stack 151，全綠）。之後的 `a2db0f98`（排除鎖內重讀拿掉 `slot_id`、一條焦點測試改成實際斷言）重跑 `test_visit_exclusion*.py` 54 passed、`visitExclusion.test.ts` 24 passed、admin `typecheck` 通過。
  - 人工看圖（`output/playwright/visit-expected-start-*.png`、`output/playwright/wave3-exclusion/*.png`，不進版控）：表單的預計入學時間膠囊在 1440／390 都整齊、不橫向捲動；排除對話框、名額提示、已排除橫幅、右欄最下方的入口（手機排在最後）、列表「已排除・重複」標籤與「隱藏已排除」、統計的「另有 N 筆已排除」都正常。
  - 鍵盤：預計入學時間按 Space 選取／再按取消，在 Chromium 與 WebKit 實測；Firefox 沒實測（`@keyup.space.prevent` 是依 Gecko 行為加的防禦）。
- **未驗證／沒做**：沒有登入正式後台看畫面；正式資料上沒有實際排除過；家長只改預計入學時間也會寄「預約已變更」信（和改其他欄位一致，使用者可推翻）。

## 2026-10-16 區域分析改成地圖工作台（`feature/area-workbench-20261016`）

區域分析 10-08 上線後陸續加了招生機會、里的變化、托嬰、園所異動、出生、新屋、學區、在籍學生、同業收費，每次都往頁面底部接一塊；10-16 在正式站量到整頁約 6,000px。使用者從三個方向選了 B「地圖工作台」：地圖上方一列決定看什麼，右欄跟著換成該模式的排行，點任何一個里右欄顯示這個里的全部數字，完整表格收進地圖下方的分頁。規則見 DESIGN.md「招生統計：區域分析地圖工作台」，規格 `docs/specs/2026-10-16-admissions-area-workbench-design.md`，計畫 `docs/superpowers/plans/2026-10-16-admissions-area-workbench.md`。

- **後台**（純前端，後端、API、資料表、契約都沒動）：工具列「看什麼」七項（在籍學生、2–5 歲孩子、孩子增減、新屋交屋、參觀、招生機會、同業）與「範圍」1／3／6 公里；有在籍清冊的校預設在籍學生，沒有的預設 2–5 歲孩子。工作台是 620px 地圖＋380px 右欄（排行、里卡片、同業清單），點里不再開 popup、改選取並畫 `--ink` 外框。「完整表格」六個分頁：各里（招生機會＋里的變化＋在籍合成一張）、國小學區、在籍學生、同業收費、出生走勢、參觀來源。頁首狀態列與摘要搬到頁尾。模式、選取的里、表格分頁寫進網址（`map`、`village`、`table`），換校區或學年學期清掉 `village`。招生機會模式在附近參觀不到 10 位時停用並寫原因。手機：看什麼橫捲、地圖半個螢幕＋「移動地圖」、選了里卡片出現在地圖下方並捲到標題。
- **測試**：新增與改寫單元測試（`villageFacts`、`areaPane`、`villageTable`、`areaView`、`admissionsStatsView` 等）；stack e2e `tests/stack/admissions-area.spec.ts` 改成新版面的選擇器，新增四則（點里＋重新整理還原＋外框＋幼兒園點仍可點、排行 `panTo`＋分頁網址＋各里表點里名＋換校區清 `village`、頁長 ≤ 1,800px、390px 卡片位置），Axe 加掃右欄、里卡片、工具列與完整表格。
- **驗證**（2026-10-17，Node 22、本機 PostgreSQL，**未 push、未部署**）：admin typecheck 0 錯誤；admin 單元測試 172／173 檔、2846 passed、1 skipped，唯一失敗是 `admissionsView` (h) 的 5 秒逾時（機器 load 30–80，和基準 `d196036b` 交替比較耗時無差異），單獨重跑通過（`de9c15a1`）；官網單元測試 101 檔、1229 passed（`7f51d3d6`）；整套 stack e2e 151 passed、8.0 分鐘（`0ec7bb42`，之後只改 e2e 與文件）；區域分析 stack e2e `tests/stack/admissions-area.spec.ts` 21 passed、2.1 分鐘（`de9c15a1`）。最終審查的修正（單欄點地圖捲到卡片、同業清單保留搜尋字、畫布名稱與停用原因的讀屏文字、e2e 加掃工具列與完整表格）之後只重跑了相關單元測試與 typecheck；admin 全套與 stack 待主控在最終版本再跑。
- **未驗證**：沒有登入正式後台看畫面（正式站的在籍學生住處不拍、不進測試，截圖只拍 stack 測試庫，存 `output/playwright/area-workbench-*.png`，不進版控）；頁長 1,800px 是種子資料的回歸防線，不代表正式站實際高度。

## 2026-10-16 密碼雜湊改直接用 bcrypt、九月的日期紀錄移到 docs/changelog（`feature/passlib-docs-20261016`）

優化盤點第三批。

- **passlib → bcrypt**：passlib 1.7.4 已停止維護，又把 bcrypt 卡在 4.0。`app/auth/service.py` 改用同介面的 `_BcryptContext`，bcrypt 升到 5.0.0（用 CI 同版 uv 0.8.22 重產 lock，只動這兩個套件）。既有雜湊格式相同：新測試 `tests/test_password_hashing.py` 用換掉前以 passlib 實際產生的 `$2b$04`、`$2b$12`、`$2a$04` 雜湊驗證。72 bytes 以上的舊密碼照 passlib 的做法截斷（bcrypt 5 本身會丟例外）；認不得的雜湊改成驗證失敗而不是 500。
- **文件封存**：README.md 的 2026-09 日期段落（206 段）移到 `docs/changelog/README-2026-09.md`（README 687→329 KB），deploy/README.md 的 2026-09 部署紀錄（60 段）移到 `docs/changelog/deploy-2026-09.md`（414→261 KB）。參考章節與原型說明留在原檔，原位置留指標；逐行比對內容守恆。CLAUDE.md 檔案地圖寫下每月封存的做法。DESIGN.md 是依主題的定案規則，沒有拆。
- **驗證**（本機，**未 push、未部署**）：後端全套 3579 passed、1 skipped（獨立測試庫 `ivy_website_passlib1016_test`）；`deploy/tests` 22 項通過。沒有改 web、admin、API 契約。

## 2026-10-16 清掉 web 的死 CSS 與比稿殘留（`feature/web-deadcode-20261016`）

優化盤點第二批。全域 CSS（tokens／styles／studio／typography）因為 `inlineStyles` 會內嵌進每一頁，線上每頁 HTML 帶 162–169 KB 的 CSS，佔六成。

- **判斷方式**：postcss 解析每條選擇器，class 在 `web/app`、`server`、`shared`（不含純註解行）找不到、也不是 `` `前綴-${}` ``／`'前綴-' +` 動態組出來的，或依賴程式從不設的屬性（`data-pill`、`data-peek`、`[data-seam="1"]`），才算不可能匹配；`:is`／`:where`／`:has` 有一個分支可能就保留，`:not` 不算。只出現在 `classList.contains` 的 `hero-quiet` 手動判定。
- **刪掉的**：`studio.css` 85.2→70.4 KB（八種膠囊擺法、捲動收起、seam=1、relay 研究面板、hero-quiet、選單 beside／above、舊分校頁線稿與聯絡區、舊新聞清單），`styles.css` 56.9→38.6 KB（原型時期 hero、新聞格、表單面板、舊 e3 五校底板卡），`typography.css` 少 0.4 KB；整個沒載入的 `admission.css`（30 KB）；只剩測試在用的 `pageHeroImage`、沒有呼叫端的 `campusHeroAttrs`；web 沒用到的 `@nuxt/test-utils`、`@vue/test-utils`；後台 Vite 範本殘留的兩個 SVG。
- **效果**：production build 每頁內嵌 CSS 少約 31 KB（`/` 169→138 KB、`/about` 164→133 KB），gzip 後每頁 HTML 少約 6 KB。
- **畫面沒變的證據**：dev server（fixture）1440／1024／390、10 頁、首屏＋捲動＋選單打開共 75 個狀態，抓每個元素含 `::before`／`::after` 的 computed style，main 與這版同時開兩個 server 交錯各跑兩次：排除自訂屬性列舉順序（Chrome 每次不同）、`blob:` 網址、兩邊埠號與路徑後 0 個屬性不同。
- **驗證**（Node 22，**未 push、未部署**）：web vitest 101 檔 1227 passed（少的 2 項是測死碼的）、web／admin typecheck 0 錯、admin vitest 165 檔 2599 passed／1 skipped、`nuxt build` 成功。build 的 `[vite:css][postcss] Lexical error`（studio.css 巢狀 `calc(clamp())`）main 本來就有。沒有跑 stack e2e。
- **沒做**：只看 class 與屬性；元素選擇器、`@keyframes` 是否還有人用沒有清。分析與比對腳本留在 session scratchpad，沒進 repo。

## 2026-10-16 招生統計抽成獨立側欄頁、只給總管理者（`feature/admissions-stats-page-20261016`）

使用者要把招生入學的「統計分析」分頁（`/admissions?tab=stats`）抽成獨立的側欄項目，並且只有最高權限看得到；確認過分校管理者、接待會連未預繳名單一起看不到。規則見 DESIGN.md「後台：招生統計抽成獨立頁、只給總管理者」。

- **後台**：側欄「參觀預約」組、「招生入學」之後新增「招生統計」（`/admin/admissions-stats`，限總管理者、招生開關關閉時不列出）。新頁 `AdmissionsStatsView` 頁首同招生入學，九個子分頁（`StatsTab`）原封不動；「查看明細」push 到招生入學的訪視明細，上一頁回到統計。招生入學只剩漏斗看板、訪視明細；舊連結 `?tab=stats` 總管理者轉到新頁、其他人退回漏斗看板。兩頁共用的頁首抽成 `AdmissionsFilterBar`、開關判定抽成 `useAdmissionsAvailability`，`useAdmissionsFilters(page)` 依頁面讀寫自己的網址參數。系統狀態「看區域分析」、成效統計說明、漏斗看板口徑說明改指招生統計。
- **後端**：新 capability `admissions.stats`（只給 `super_admin`），統計用的 18 支 API（招生統計、五校比較、區域分析整組、預約全程、未預繳名單與匯出、參觀預約統計四支）改用它，其他角色 403；`analytics.read` 已無路由使用、刪除。漏斗看板、訪視明細的 API 不變。沒有 migration；契約只有 docstring 變（已重新產生）。
- **驗證**（2026-10-16，Node 22、本機 PostgreSQL、獨立測試庫 `ivy_website_admstats1016_test`／`_e2e_test`，從 main `c4524ed5` 開，**未 commit、未 push、未部署**）：
  - 後端全套 3568 passed、1 skipped、0 failed（7 分 47 秒）；權限相關 14 個測試檔的期望值改成「總管理者 200、其他角色 403」，原本的期間、學年邊界、不含個資等斷言保留。
  - admin `vue-tsc` 通過；admin 全套 166 個檔案 2634 passed、1 skipped（`--testTimeout=60000`，機器負載高）；統計頁的網址同步、子分頁、查看明細、舊連結轉址、側欄與路由權限搬到新檔 `admissionsStatsView.test.ts`。
  - `export_openapi.py --check` 與 `check-contract-types.mjs` 一致。
  - stack 全套重新 build 後 147 passed、0 failed（含視覺基準）；新頁 1440／390 截圖人工看過（`output/playwright/admissions-stats-*.png`，不進版控）。
  - web 沒有改動，沒跑 web 測試。
- **未驗證**：沒有登入正式後台看畫面。

## 2026-10-15 招生歷程兩種事件＋退出原因分類（`feature/admin-wave2-20261015`）

後台第 2 波（10-15 盤點選定的六項之二、三）。招生歷程多記「修改招生資料」（只記欄位名）與「排下次聯絡」（只記從追蹤直接改的），兩者都是官網專用、不轉給園務；退預繳、退註冊改成必選八項退出原因分類、說明選填，舊資料歸「未分類」並可補分類，訪視明細可依分類篩選與匯出，統計分析「未預繳與退出原因」多一張退出原因分佈。規則見 DESIGN.md「招生入學：招生歷程兩種事件與退出原因分類」，計畫 `docs/superpowers/plans/2026-10-15-admin-wave2-history-withdraw.md`，兩份規格的 §7 列實作與規格的差異。

- **資料**：一支 migration `5c8e1f3a9d27`（接在附近同業比較的 `f2b8c4d1e7a9` 後面；`recruitment_visits.withdraw_reason_category`，只加可空欄位與兩條 CHECK，不改既有資料，不需先備份）；歷程事件不動資料表。
- **轉移契約**：`website_only.event_types` 多兩種；`columns.withdraw_reason` 改成「分類：說明」（匿名化後是分類本身）；延伸檔多 `withdraw_reason_category`；歷程 metadata 表補上園務 `withdrawn`／`revert_converted` 的 `deleted_student_id`（`contracts/ivy-recruitment/README.md` 第 6、20 點與歷程 metadata 一節）。
- **不做**：記欄位前後值、自動歸類、預測、「其他」選項、園務端改動。
- **驗證**（2026-10-16，Node 22、本機 PostgreSQL、獨立測試庫；程式在 `ffc7eaf7`，**未 push、未部署**）：以下是各 Task 實作時的單檔結果。
  - 後端：歷程事件 `test_admissions_history_events.py` 加預約同步 1 條，12 passed；歷程相關指定檔 150、契約／保存／學期 41、其餘招生 169 passed；schema 與 geo 48、契約 7 passed，測試庫 `alembic upgrade`、`downgrade -1`、再 `upgrade` 來回成功（單一 head `5c8e1f3a9d27`）；退出分類 API 與相關檔 163、再加相鄰 76 passed；篩選、CSV、統計、匯出、匿名化 94 passed，相鄰 114、引用統計與匯出的 115 passed。
  - 契約：`export_openapi.py --check` 與 `check-contract-types.mjs` 一致；`check_ivy_recruitment_contract.py` 與園務一致（對齊 `dfd230c3`）。
  - admin：歷程中文與變更行 80 passed（另 19）；退出對話框、補分類、明細顯示 217 passed（另 47）；篩選與統計表 246 passed；`vue-tsc` 無錯誤。
  - 全套驗證：合併 `origin/main` `e420e9f2`（附近同業比較；migration `5c8e1f3a9d27` 改接 `f2b8c4d1e7a9`，測試庫重建）後在 `1577276a`：後端全套 3480 passed、1 skipped、0 failed（21.5 分鐘）；admin 全套 164 個檔案 2595 passed、1 skipped（`--testTimeout=60000`，機器負載高）；admin、web `typecheck` 通過；`export_openapi.py --check`、`check-contract-types.mjs`、`check_ivy_recruitment_contract.py`（對齊 `dfd230c3`）一致；stack 全套重新 build 後 145 passed、0 failed（5.6 分鐘），含 `admissions-withdraw.spec.ts`（退出選分類、歷程、明細篩選、統計表、桌機與 390px 不溢出）與更新後的 `exports.spec.ts`（38 欄）。合併前在 `ffc7eaf7`／`49dae8e7`／`dd527c7c` 也各跑過一輪（後端 3349 passed＋1 個 PostgreSQL 連線數滿的環境錯誤、單檔重跑通過；admin 2556 passed；stack 143 passed）。
  - 再合併已上線的第 1 波（`4f1e0603`）與 small-fixes（`2d56b439`）、第 1 波部署紀錄（`b20ef763`）後：在 `26fd6f4a` 後端全套 3566 passed、admin 全套 165 個檔案 2617 passed、stack 全套 146 passed；在 `068ee7a0` 後端全套 3567 passed、1 skipped、0 failed（21.4 分鐘），admin 全套 165 個檔案 2623 passed、1 skipped（`--testTimeout=60000`），admin、web `typecheck` 通過，契約檢查一致，stack 全套重新 build 後 147 passed、0 failed（5.6 分鐘）。
  - 再合併 ci-speed（`702e5178`，測試準備改成路由只建一次、清表改 DELETE）後在 `bafcf434`：後端全套 3568 passed、1 skipped、0 failed（5.6 分鐘），stack 全套重新 build 後 147 passed、0 failed；admin 這次沒有被 main 動到，沿用 `068ee7a0` 的 2623 passed。
- **未驗證／沒做**：沒有登入正式後台看畫面；沒有部署、沒有 push；桌機篩選列與 390px 版面由 stack e2e 量過不溢出並截圖人工看過（`output/playwright/withdraw-*.png`，不進版控）。

## 2026-10-16 後端測試提速、後台場次 N+1、文件更正（`feature/ci-speed-20261016`）

使用者要盤點「還有哪裡可以優化」，同意先做 CI 提速＋小修正＋文件更正。從 push 到部署約 18–21 分鐘，關鍵路徑是 Backend 最慢那一組 pytest（12.5–15 分鐘）。

- **測試準備**（`backend/tests/conftest.py`、新增 `backend/tests/route_cache.py`）：本機抽 92 項實測，準備階段佔 74%（平均 394 ms，本體 141 ms）。原因是每個測試都 `create_app` 一次，FastAPI 把 850 條路由重建一遍（約 130 ms，幾乎都是 pydantic 驗證器），以及 TRUNCATE 56 張表（44 ms）。改成路由只建一次、之後的 app 重用（`dependency_overrides` 對共用路由無效，app fixture 收尾會檢查）；清表改從 `Base.metadata` 取名單，superuser 時用 `session_replication_role=replica` 的 DELETE（1.4 ms），否則照舊 TRUNCATE。同一批 92 項改前 36–40 秒、改後 16–19 秒。
- **連線外洩**：提速後全套第一次跑出 35 個 `TooManyConnectionsError`。conftest 從來沒有 dispose 每個測試的 engine，連線原本靠 GC 回收 app 才關；建 app 變快、垃圾變少後 GC 跑得少，舊連線累積。`tests/test_admissions_*.py` 548 項的連線峰值：main 11、提速未 dispose 51、加 dispose 後 3。
- **`.test_durations`**：舊檔是 10-05 的 1532 項（缺 65 個檔），CI 三組實跑 853／637／760 秒。重產後 3448 筆，pytest-split 預估三組平均。
- **後台場次列表 N+1**：`GET /admin/slots` 原本每個場次各查一次已占名額，改用公開查詢已在用的 `count_booked_by_slot`；新測試確認 1 個與 6 個場次的查詢數相同（修正前 5 對 10）。
- **CI**：同一個分支的 push 與 PR 改成同一個 concurrency 群組（分支名），後到的取消先到的；來源分支叫 `main` 的 PR（例如 fork）改用 PR 編號，不會和正式部署同組。
- **文件**：`docs/website-admin/operations.md`（逾期提醒、承辦人、舊狀態、停用分校回 404 的頁面）、`deploy/README.md`（家長自選場次已部署）、`deploy/CICD.md`（e2e 不擋部署、smoke 不檢查五校頁）、`CLAUDE.md`（README 長度、待追蹤分頁與 inquiry 已拿掉、stack e2e 與 durations 指令）等仍把已拿掉的功能寫成現況的地方。
- **驗證**（Node 22、本機 PostgreSQL 14、獨立測試庫 `ivy_website_cispeed1016_test`，**未 push、未部署**）：後端全套 3447 passed、1 skipped，本機單一程序 5 分 9 秒。沒改 API 契約、web、admin，沒跑前端與 stack e2e。CI 上實際省多少要等推上去看三組 pytest 的時間。
- **沒做、待使用者決定**：e2e 要不要擋部署；repo 是公開的（私有化會讓 Actions 計費、runner 降到 2 vCPU）；沒有前端呼叫的端點（招生 follow-ups、使用者 scope、校區清單、名額規劃兩支）要不要刪；`tests/e2e`（`playwright.config.ts`）沒有任何 workflow 在跑、還在打已 301 的 `/campuses/*`。

## 2026-10-16 延後小問題一批修正＋文件校正（`fix/small-fixes-20261016`）

使用者 10-16 要盤點「還有什麼可以做」後說「先做你可以做的」。從各次紀錄的「延後」清單挑出在 main（`263fea2a`）上仍存在、不需要業主決定的幾條，各自先寫失敗測試再改。規則寫進 DESIGN.md「招生入學：預約全程漏斗」與「參觀場次」兩節。

- **預約全程**：今天稍晚的場次被取消、還沒到參觀時間的不進批次（`journey.py`）；摘要句在來源不是全部時寫「（只看官網預約／後台補登）」；涵蓋說明補「預約案件已刪除」；匯出 CSV 時漏斗比率拆成指標、比率、分子、分母四欄，各段天數的中位數寫數字；離開預約全程後頁面收回篩選或換校區，不在背景重讀（`JourneyTab` 的 `active`）。
- **參觀場次**：改每週場次後停用的場次（`closed_source='rule'`）不再畫成紅色「停止申請」，當天清單寫「不在開放規則內」；已在接待月曆時網址換校（上一頁、帶 `?campus=` 的連結），場次卡有沒存的修改要先問，選擇留下就不換校。
- **官網預約完成頁**：重送同一筆時拿不到修改連結（`manage_path` 為 null），說明不再叫家長看「下方的連結」，沒寄信時改寫「請直接聯絡園所」。
- **驗收 A23**：`tests/stack/hydration.spec.ts` 加斷言：8 個公開頁 hydrate 時都沒有在瀏覽器再讀 `/api/published-site`，另一則反向對照證明監聽抓得到；A23 改通過。`usePublishedSite.ts` 的註解原寫「換頁重新讀」，和實測（同 key 沿用、0 次請求）不符，已更正。
- **文件校正**：`acceptance.md` 七個段落標題與一句寫「尚未部署」的已補部署 commit（都有 `deploy/README.md` 紀錄）；「招生開關在正式站仍關閉」更正為 10-04 實測已開；`deploy/README.md`「家長自選場次（未部署，草稿）」補註 10-01 已上線。
- **沒做、待決定**：加開一場不檢查和既有場次重疊（後端只擋同一開始時間；要擋重疊、只提醒還是不管，需要業主決定）；「重寄確認信」在寄信設定還沒讀到時仍顯示（讀到 SMTP 沒設就會隱藏；讀取失敗時不保證，是原設計的取捨）；結果頁 `visitResultKind` 把 completed／no_show 也當已取消（只有重送才看得到，實際幾乎碰不到）。
- **驗證**（2026-10-16，Node 22、本機 PostgreSQL、獨立測試庫 `ivy_website_smallfix_test`）：先看到新測試失敗再改。後端 `test_admissions_journey.py`、`test_admissions_journey_calc.py`、`test_analytics_booking_outcomes.py` 53 passed（期間其他 session 的測試把 PostgreSQL 連線佔滿，偶爾有一則 setup `TooManyConnectionsError`，重跑通過）；admin `vue-tsc` 通過、vitest 164 檔 2570 passed、1 skipped、7 則 5 秒逾時（系統負載 52–59；逾時的都不是這次新增或改到的測試，負載降下來後那五個檔單獨重跑全過）；web `nuxt typecheck` 通過、vitest 101 檔 1229 passed；`npm run e2e:build` 後 stack（`E2E_DB_NAME=ivy_website_smallfix_e2e_test`）hydration、admissions-journey、slot-usage、visit-schedule、schedule-flow、booking-flow 通過（hydration 改完反向對照後單獨重跑 10 passed）。API 形狀沒變，沒跑契約檢查。未驗：後端全套、stack 全套、瀏覽器目視。未 commit、未 push。

## 2026-10-15 後台第 1 波：系統狀態頁＋家長參觀提醒信（`feature/admin-wave1-20261015`）

10-15 後台功能盤點選出的六項之第 1 波。規則見 DESIGN.md「後台：系統狀態頁」「預約：參觀前 24 小時家長提醒信」；規格 `docs/specs/2026-10-15-admin-system-status-design.md`、`docs/specs/2026-10-15-parent-visit-reminder-design.md`（各自 §7 列與規格的差異）；計畫 `docs/superpowers/plans/2026-10-15-admin-wave1-status-reminder.md`。

- **系統狀態頁**（只有總管理者）：寄信、LINE 推播、Turnstile、Google／LINE 登入、素材儲存、招生與同步開關、個資自動清理有沒有設；維護排程、轉檔、公開資料同步是否在跑；各項公開資料的版本與是否過期（門牌 35 天）；寄送與排程發布失敗筆數。可寄測試信給自己；營運總覽在有「要注意」時多一行。自動同步沒開時，非門牌資料的過期只算資訊。
- **家長參觀提醒信**：參觀前 24 小時寄 Email；期限內附修改連結，過了請家長來電；改期、停課、取消、匿名化後不寄。正式站設好寄信之前一律 skipped。
- **資料**：不新增 migration、不新增環境變數；`/health` 不變。
- **已知限制**：參觀改期後又改回原場次，不會再寄第二封提醒；提醒到點時當天是停課日會照樣排入、寄送時 skipped，園方之後（24 小時內）取消停課，家長不會再收到提醒；背景迴圈狀態只反映回應請求的那個程序（正式站目前單一副本）。
- **驗證**（Node 22、PostgreSQL 獨立測試庫；程式碼從 `d5e79924` 起至 `fa2b49cc`；**未 push、未部署**）：
  - 後端單檔：`test_system_status.py` 在 Task 1 時 35 passed，Task 2 加上權限、測試信與總覽後，與 `test_permission_table.py`、`test_dashboard_today_board.py`、`test_operations.py`、`test_audit_coverage.py`、`test_audit_actions.py` 合跑 94 passed；`test_parent_visit_reminder.py` 27 passed，與提醒、寄信、維護排程相關檔合跑 81 passed。
  - admin 單檔：`systemStatus.test.ts` 22 passed、`labelCoverage.test.ts` 15 passed；`typecheck` 無錯誤；契約檢查（`export_openapi.py --check` 加 `check-contract-types.mjs`）一致。
  - stack：`system-status.spec.ts` 1 passed（連 setup 共 2 passed）；1440 與 390 截圖看過，四區載入、手機無橫向溢出。
  - 全套驗證：後端全套 3220 passed、1 skipped、0 failed（25.5 分鐘，在 `fa2b49cc`）；最終審查修正（`1e65245b`..`4ee1612e`）後重跑 `test_system_status.py` 59 passed；admin 全套在 `4ee1612e` 162 個檔案 2528 passed、1 skipped（其中 5 個檔案因機器負載 worker 啟動逾時，單獨重跑 20 passed）；admin、web `typecheck` 與兩項契約檢查通過；stack 全套在 `4ee1612e` 重新 build 後 141 passed、0 failed（5.4 分鐘）。
  - 合併 `origin/main` `9dbf413f`（在籍學生分布與區域分析修正，只有 README.md 衝突，新 migration `f2a7c1e9d4b3`）後，在 `2133b463`：契約重新產生與合併結果一致；後端受影響的 21 個檔案（系統狀態、維護排程、提醒、家長信、權限表與所有用到 `app.cli` 的測試）517 passed；admin `typecheck` 通過、相關 7 個檔案 273 passed。合併後沒有再跑三套全套。
  - 再合併 `origin/main` `54031d7c`（幼兒園名單改版，只有 README.md 衝突、沒有新 migration、`DATASETS` 不變）後，在 `425a490c`：契約檢查一致；後端受影響的 23 個檔案（加上公開資料同步與幼兒園名單相關測試）647 passed；admin `typecheck` 通過、相關 4 個檔案 181 passed。
  - 再合併 `origin/main` `e420e9f2`／`263fea2a`（附近同業比較，`DATASETS` 多 `kindergarten_fees`，系統狀態頁補中文「幼兒園收費」，週期沿用預設 30 天＝同步程式的 `FEES_REFRESH_AFTER`；新 migration `f2b8c4d1e7a9`）後，在 `4205463d` 重跑三套全套：後端 3518 passed、1 skipped，另 14 個 error 全是 PostgreSQL「too many clients」（同時間別的 session 在用本機 PG），所在 12 個檔案單獨重跑 247 passed；admin 全套 165 個檔案 2593 passed、1 skipped（`--testTimeout=60000`）；admin、web `typecheck` 通過；契約檢查一致；stack 全套重新 build 後 145 passed、0 failed（6.8 分鐘）。
  - **未驗證／沒做**：沒有登入正式後台看過系統狀態頁；正式站寄信（SMTP）是否已設未確認，測試信沒有對真的 SMTP 按過；提醒信沒有真的寄出過（只在測試用的 recording adapter 驗內容與寄送流程）；手機版沒量測試信結果段落展開後的寬度。

## 2026-10-16 區域分析：附近同業收費（`feature/peer-fees-20261015`）

使用者 10-15 要區域分析「撈更多資料去比對」，目的選附近同業比較（範圍 B：收費落點＋空間服務＋托嬰月費）、口徑選「只和私立一般比」。規格 `docs/specs/2026-10-15-peer-comparison-design.md`、計畫 `docs/superpowers/plans/2026-10-15-peer-comparison.md`。

- **畫面**：區域分析在地圖下方（在籍學生之後、招生機會之前）多「附近同業收費」：選 2–5 歲，看本校全日班一學期公告收費在半徑內**私立一般**園所裡的中位數、範圍、排名、落點條與逐項對照；準公共、公立、非營利只列公告收費當背景，註明家長另有政府補助、這是公告收費不是家長實付，不試算家長實付。各所收費表與逐項表可匯出 CSV（檔名帶年齡，未知金額留空不寫 0）。
- **附近清單**：附近幼兒園列尾改成該年齡的學期公告收費（不再顯示 kiang 估計的月費），展開看每位幼生室內／戶外面積、幼童專用車、兼辦國小課後、逐項收費與交通費原文；附近托嬰加月費、評鑑等級、準公共，摘要對照本校 2 歲班月均。
- **資料**：kiang 整理的教保資訊網收費檔（**目前 114 學年**：115 學年在驗證碼後面，不繞過）與社家署托嬰逐所明細，都在 kiang.github.io。背景同步在幼兒園／托嬰名單更新後接著抓，從沒匯入過時第一輪就抓；殘缺、下載錯誤太多、學年倒退都不換版。同業分組用收費學年的準公共期間。migration `f2b8c4d1e7a9`（接在在籍學生 `f2a7c1e9d4b3` 之後）只新增。上線與驗收見 `deploy/README.md`「幼兒園收費與托嬰明細」。
- **真實資料閘門**（2026-10-16 本機完整網路同步）：收費 114 學年 603 所、托嬰明細 152 所全抓到。義華 3 公里私立一般 23 所、19 所有收費，3 歲中位數 75,270 元（40,200–114,600），本校 89,750 元第 8 高；2 歲中位數 83,000、本校 105,950 第 4 高；準公共 25 所中位數 63,190；五校都對到本校、本機構都排除在同業之外。
- **驗證**（Node 22、本機 PostgreSQL，HEAD `db80b1f5`，**未 push、未部署**）：後端全套 3446 passed、1 skipped（獨立測試庫 `ivy_website_peerfees_test`）；後台全套 2571 passed、1 skipped，typecheck 零錯誤；契約 `--check` 兩項一致；alembic 單一 head；stack e2e 整套 144 passed（`ivy_website_peerfees_e2e_test`）。
- **合併注意**：`feature/admin-wave2-20261015` 的 migration 也接在 `f2a7c1e9d4b3`，後上 main 的那支要改 `down_revision`；`feature/admin-wave1-20261015` 系統狀態頁的資料種類中文名要補「幼兒園收費」（`kindergarten_fees`）。

## 2026-10-15 幼兒園營業中改以教育部名單判斷（`fix/kindergarten-registry-20261015`）

使用者問區域分析「附近園所的變化」會不會出現最近停業的園所（三民區的愛爾蘭、童年綠地）。查證發現 kiang `preschools.json` 的 `is_active` 一旦是 1 就不會變回 0，高雄有 47 所已不在教育部名單仍標營業中，幼兒園停辦因此從沒記過。規格 `docs/specs/2026-10-15-kindergarten-registry-design.md`。

- **判斷**：同步多抓 kiang `docs/data/高雄市.csv`（教育部名單），（立案文號、名稱）在名單上才算營業中；抓不到或格式不對，幼兒園整輪不換版。
- **改名**：同地址、同設立日的另一筆在名單上＝改名或換承辦，只下架、不記停辦。
- **回補**：`backend/app/admissions/geo_data/kindergarten-closures-20261015.csv`（`scripts/build_kindergarten_closures.py` 從名單歷史算出，47 筆）：有離開日的停辦 16 所（其中近 12 個月 14 所）寫在實際離開名單那天；2025-06 前就離開名單、沒有日期的停辦 17 所只下架；改名或換承辦 14 筆（13 筆有離開日、近 12 個月 9 筆，日期只是紀錄）也只下架、不寫事件。腳本由新到舊逐版掃描名單歷史，不用二分搜尋（歷史有殘缺版本，有些改名是 2025-06 之後才出現在名單、之後又離開）。這份檔**同步每一輪都會讀，不要刪**。（2026-10-20 起由 `kindergarten-closures-20261020.csv` 取代並已移除，見頂部「招生潛力第二、三波」一段。）
- **畫面**：版面不變；「附近幼兒園」清單與數字少掉幽靈園所（各校見下表）；變化區塊小字改成只說類型變動與托嬰從哪天起記錄。
- **各校影響**（以 2026-10-15 為基準）：離線用 2026-10-15 的 kiang `preschools.json` 與教育部名單，以各校校址（門牌座標）算直線距離；「少」指 kiang 標營業中、但不在名單的園所數（高雄全市 736 → 689，少 47）。右欄是 3 公里內、會出現在「附近園所的變化」的近 12 個月停辦（來自回補檔，離開日 2025-10-16 之後；喬美等改名的不出現）。

  | 校 | 1 km | 3 km | 6 km | 3 km 內會出現的近 12 個月停辦 |
  |---|---|---|---|---|
  | 義華 | 2 | 9 | 18 | 聖愛、童年綠地、理幼、愛爾蘭 |
  | 明華 | 1 | 5 | 16 | 聖愛、一二三 |
  | 崇德 | 0 | 3 | 12 | 一二三 |
  | 國際 | 1 | 9 | 18 | 聖愛、童年綠地、理幼、愛爾蘭 |
  | 仁武 | 0 | 2 | 12 | 無 |

  近 12 個月視窗會隨日期往後走：2026-10-23 起理幼、一二三（2025-10-22 離開名單）掉出視窗，3 公里內的近 12 個月停辦變成義華、國際 3 所、明華 1 所、崇德 0 所。

- **上線**：不新增 migration；推 main 後下一輪幼兒園同步（每 7 天）自動套用。要立刻生效得手動 `geo-sync --force`（會連門牌一起強制重抓，Railway 連不到高雄市資料平台時門牌 failed、結束碼 1，幼兒園照樣更新）。**`--force` 會同時略過 80% 殘缺護欄**，跑之前先確認名單筆數正常（`curl -s 'https://kiang.github.io/ap.ece.moe.edu.tw/data/%E9%AB%98%E9%9B%84%E5%B8%82.csv' | wc -l` 約 690 行，含標頭）：名單歷史出現過只有一半的殘缺版本（2025-07-09 只有 351 列）。
- **轉換輪的預期值**（上線後第一輪幼兒園同步；回補檔 47 筆，以 2026-10-15 的檔為準）：Railway api 日誌（背景同步迴圈才印 INFO，手動 `geo-sync` 不印）會有一行「幼兒園資料已更新：689 所，略過 … 筆、名單有但沒有座標 … 筆；停辦事件 16、依回補檔下架 33、改名下架 14、重新營業 0、類型變動 0」。
  - 營業中約 **689**（10-15 的名單 689 所，之後名單有增減就跟著變）。
  - 停辦事件＝回補檔有日期的停辦 **16**（日期介於 2025-08-22 與 2026-10-13），另加 10-15 之後才離開名單的（沒在回補檔裡，日期記同步當天）。
  - 依回補檔下架＝回補檔 `closed` 列數 **33**（含 17 筆沒日期、只下架不寫事件的）。
  - 改名下架＝回補檔 `renamed` 列數 **14**，另加規則（同地址、同設立日）認出的新改名。
  - 重新營業、類型變動不在這次改版的預期內，通常是 0；不是 0 就逐筆看。
  - 查資料庫（Railway Postgres 的 Database 分頁）：`select change, occurred_on, count(*) from geo_provider_events where provider = 'kindergarten' group by 1, 2 order by 2;` 與 `select count(*) from geo_kindergartens where is_active;`。
- **驗證**（2026-10-16，Node 22、本機 PostgreSQL；程式在 `94379745`，之後的總審查修正見本段最後一條；**未 push、未部署**）：
  - 後端全套 3180 passed、1 skipped、0 failed（32 分 57 秒，獨立測試庫 `ivy_website_kgreg1015_test`）。
  - admin 全套 161 檔：一次跑 143 檔通過，18 檔 71 個失敗，其中 70 個是 5 秒逾時、1 個是 `openRequestsUx` 的計數斷言（當時機器 load average 36–48，被其他 session 壓著）。這 18 檔加 `--testTimeout=60000` 重跑 428 passed。admin `typecheck` 無錯誤。
  - stack：只跑 `tests/stack/admissions-area.spec.ts`（含成對匯入與新的小字）13 passed（1.5 分，自訂 `E2E_DB_NAME`、埠 8751／3751）；沒跑 stack 整套。
  - 回補檔用 `scripts/build_kindergarten_closures.py` 實跑產生（10-15 名單 689 所、回補 47 筆），近 12 個月停辦 14 所與規格附錄 A 一致；改名或換承辦近 12 個月 9 筆（5 組）見規格附錄 A 末段。
  - API 與契約沒變，沒跑契約產生。repo 沒有 ruff 設定、CI 也不跑；改動檔案裡新增的提示（UP017、I001 之類）與既有寫法同類，沒有處理。
  - 沒有登入正式後台看畫面；正式站要等推 main 後下一輪幼兒園同步才生效。
  - 總審查修正（2026-10-16）：`scripts/build_kindergarten_closures.py` 改成由新到舊逐版掃描；重跑（kiang head `b9188e98e7`、187 版，約 2 分 20 秒）後 33 筆停辦的 `source_id`、`left_on` 與舊檔逐筆相同，改名 14 筆裡 7 筆補上日期（陽光沐夏 2025-09-12、八方 2025-09-17、中芸辦理 2025-12-31、中芸國小代管與王公國小代管 2026-01-19、碩苗代管 2026-01-31、林園郵局 2026-07-23），並用另一支獨立的逐版線性掃描對過 47 筆全部一致。同批改日誌文字、缺檔改丟 `BackfillFormatError`、文件數字。跑了 `tests/test_geo_closure_backfill.py` 25 passed、`tests/test_geo_providers.py` 44 passed、`tests/test_geo_sync.py` 72 passed、admin `nearbyProviders.test.ts` 17 passed；上面的後端全套、admin 全套與 stack 數字是這次修正前的，沒有重跑（這次動到的是回補檔 `renamed` 列的日期，同步不讀）。
  - 合併 `origin/main` `9dbf413f`（在籍學生分布、區域分析驗證後的修正；只有 README.md 衝突）後，在 `51bd6710` 重跑：後端全套 3316 passed、1 skipped、0 failed（20.9 分，測試庫升到 `f2a7c1e9d4b3`）；admin 全套 161 個檔案、2532 passed、1 skipped；admin `typecheck` 無錯誤；重新 `e2e:build` 後 stack `admissions-area.spec.ts` 15 passed。

## 2026-10-15 在籍學生分布（`feature/enrolled-map-20261015`）

招生區域分析的地圖多一個「在籍學生」模式：每位在籍學生一個點（座標取整約 100 m，同一格合併），可依班別篩選（幼幼班、小班、中班、大班；115 學年，以 9/1 足歲為基準），地圖下方有距離分布與里排行兩張表（可匯出 CSV，內容只有聚合數字）。規格 `docs/specs/2026-10-15-admissions-enrolled-map-design.md`，匯入步驟見 `deploy/README.md`「在籍學生匯入」。

- **資料**：清冊地址只在本機比對（`enrolled-match`），正式站只匯入去識別 JSON（`enrolled-import`：pydantic `extra="forbid"`、區與里白名單、座標最多 3 位小數且在高雄市範圍框內）。只存班別、區、里、比對等級、原因與取整座標；migration `f2a7c1e9d4b3` 只新增兩張表，不需備份。教保資訊網匯出的地址多半沒寫行政區：用里名或路名在門牌表找候選區，有點的候選之間，精確門牌只在不比最近的候選遠超過 1 公里時才優先；清冊常見的異體字（徳→德）只在清冊比對時對應成門牌表用字。
- **權限**：`admissions.read` 加校區範圍（總部、該校 `campus_admin`、`reception`）；`editor`、`readonly` 回 403。
- **限制**：快照固定在比對時的門牌版本（圖例寫出清冊日期與門牌版本；正式站門牌換版後再匯入，指令會印出提醒）；錯字或門牌表沒有的號碼不做模糊比對，列在「沒有點」；資料讀取中不顯示骨架，沒匯入的校會先出現再收合；目前只匯了義華。
- **不做**：後台上傳、門牌換版後自動重比、其他四校（有檔案再用同一流程）、熱力圖與聚合群集。
- **驗證**（Node 22、PostgreSQL、本機 Chrome；2026-10-15／16；程式碼在 `4f4e26dd`，`origin/main` 仍是 `aae0debc`；**未 push、未部署**）：
  - 後端全套 3235 passed、1 skipped、0 failed（26.7 分鐘，獨立測試庫）。
  - admin 全套 161 個檔案、2530 passed、1 skipped、0 failed；admin `typecheck` 無錯誤；契約檢查一致（在 worktree 自己的 venv 跑 `npm run contract:check`）；web `typecheck` 無錯誤、`test:website` 1228 passed（在 `5d02f2f8` 跑，之後 web 沒有變動）；alembic 單一 head `f2a7c1e9d4b3`。
  - 完整 stack 套件（在 `4f4e26dd` 重新 build）142 passed、0 failed（8.6 分鐘），含本案 2 個案例（點與合併格、班別篩選、圖例、距離分布、沒匯入的校按鈕停用、axe、390px 不橫向溢出）。
  - 真實清冊本機比對（主 session 執行，清冊與比對結果不進 repo）：192 位，有點 180 位（93.8%），其中推定（多區同名取近、里名對不上）29 位；沒有點 12 位（只對到里 1、只對到區 7、外縣市 1、對不到 3）。本機用真底圖截 1440／390 畫面人工看過，截圖未提交。
  - 各任務與整支分支都經過獨立審查；審查中修掉的實質問題：報告遮罩對沒有路街的地址會印出棟樓、輸出列序可能對回清冊、規格與測資帶有真清冊衍生的例子、兩則地圖測試拿掉實作也會過、換半徑後幼兒園點蓋過學生點、同名路遠處精確門牌勝過近處門牌（與整數公里分桶的邊界問題）、比對錯誤可能帶出 SQL 參數、匯入缺區里白名單、圖例沒寫門牌版本。
  - 合併 `origin/main` `1ca98981`（區域分析驗證後的修正，只有 README.md 衝突）後，在 `42984079` 重跑：後端全套 3256 passed、1 skipped、0 failed（20.7 分鐘）；admin 全套 161 個檔案、2531 passed、1 skipped；admin 與 web `typecheck` 無錯誤；契約檢查一致；完整 stack 套件（重新 build）142 passed、0 failed（6.8 分鐘）。
  - **沒做**：沒有登入正式後台看畫面；未部署（正式站匯入步驟見 `deploy/README.md`「在籍學生匯入」，匯入後要刪掉 volume 上的 JSON）。

## 2026-10-15 區域分析驗證後的修正：國小學區整里／部分、招生機會沒填地址（`fix/area-data-fixes-20261015`）

義華正式站的區域分析逐項對原始公開資料重算過，數字全部吻合（門牌、87 所幼兒園、18 所托嬰、98 個里的人口與變化、出生走勢、新屋交屋、可能範圍）；只有下面的標記與文案要修。

- **國小學區整里／部分**（`backend/scripts/build_school_districts.py` 重轉 `school-districts-115.csv`，只有 `coverage` 欄改變）：轉換腳本只認「全里」，一覽表把整個里拆成幾段鄰寫的（灣中里鼎金國小「1-8、10-24、26 鄰」＋「9、25 鄰與民族國小自由學區」、只有一所學校的前峰里「1-34 鄰」）47 列被標成部分；另外自由學區那句的正規式會跨過「鄰」，「1-8鄰與忠孝國小自由學區」整段被當成整里，隆昌里兩所、興邦里瑞祥國小、西燕里安招國小 4 列反過來誤標整里。現在一所學校列的鄰涵蓋一覽表為這個里列出的所有鄰就算整里；光明里大東國小是一覽表跳號，用新的 overrides `full`。新增選用的 `--doorplates`，拿門牌的「鄰」核對整里／部分（只出報告），115-10 全部 302 個只寫鄰的（里、學校）只剩自助里一個例外（只有永清國小、一覽表寫到 23 鄰、門牌有 24 鄰，照整里）。義華「依國小學區」受影響的是大東、文山、新甲、鼎金、正興、獅湖、民族（例：新甲「8 里＋部分 2 里」→「9＋1」）；孩子數、淨增、參觀加總不變。
- **招生機會「沒對到里」**：`/area/opportunity` 多回 `no_address_visit`（`unplaced_visit` 裡沒填地址的），總結改寫「N 位沒填地址、M 位沒對到里」（義華 3 位都是沒填地址，原本寫成沒對到里）；有參觀但參觀率四捨五入是 0.0%（1 ÷ 9,788）時寫「參觀率不到 0.1%」。距離分布註腳補上「沒填地址」。
- **新屋 63 筆只到區**：是 10-14 跨區界道修正前存的比對（七賢一路 61–95 號，門牌在新興區順昌里、3 公里外）。同日使用者用 `--new-homes-file` 重匯 114S4–115S3 四季（不需要這個分支），正式站 `unplaced` 63 → 0、3 公里內 1,524／469 筆不變，經過見 `deploy/README.md`。
- **驗證**（Node 22、PostgreSQL、本機 Chrome；2026-10-15，從 `origin/main` `aae0debc` 開）：
  - 學區：用 115 學年一覽表 PDF（sha256 與 `geo_data/README.md` 記的相同）重轉，舊腳本先重產出與 repo 完全相同的檔；新腳本只改 51 列 `coverage`、學校檔不變；另用獨立的門牌稽核腳本逐列複查，沒有「鄰都涵蓋卻標部分」的列。
  - 後端全套 3158 passed、1 skipped、0 failed（19.3 分，獨立測試庫）；admin 全套 161 個檔案、2507 passed、1 skipped；admin `typecheck` 無錯誤；`npm run contract:generate`／`contract:check` 一致（worktree 自己的 venv）；本案沒有 migration。
  - stack `admissions-area.spec.ts` 13 passed；1440px 截圖裡招生機會寫「參觀 2 位（參觀率不到 0.1%）…另有 1 位沒對到里」（那筆是臺南地址，有填地址）、距離分布註腳已含「沒填地址」。
  - 沒驗：正式站畫面（要部署後登入看）；web `typecheck` 沒跑（沒改 web）。

## 2026-10-15 預約全程漏斗與退出時點（`feature/booking-journey-20261015`）

招生判讀四個子專案的第四個（最後一個）。統計分析多一個子分頁「預約全程」：官網預約與後台補登的同一批預約案件，從預約、到場、有招生訪視、預繳、註冊各階段的人數與比率（附分子分母），各段花多久（預約提前量、參觀到預繳、預繳到註冊、預繳到退出，中位數與筆數），以及家庭離開的時點（取消距參觀日幾天、沒來、時間已過未標記、已到場但沒有訪視、參觀後未預繳的觀察中／逾期／冷名單、預繳後退出）。規格 `docs/specs/2026-10-15-booking-journey-design.md`（§8 列與規格的差異），規則見 DESIGN.md「招生入學：預約全程漏斗與退出時點」。

- **資料**：讀取時彙整，不新增 migration、不改資料表；時間取自預約事件（提早到場的到場日、是否改期過）、招生事件（`deposit_added` 的預繳日）與既有欄位（場次日期、取消、註冊、退出）。唯讀，不寫稽核。
- **涵蓋**：只含有預約案件的家庭；沒有預約案件的訪視、已到場但沒有訪視、預定參觀日算不出來的案件各自列筆數，不估算。招生功能關閉期間到場、事後沒補建的案件會讓漏斗後半段偏低。
- **權限**：`admissions.read` 加校區範圍；editor、readonly 看不到這一頁（10-13「參觀預約」搬走後留下的入口問題不能由這頁補回）。
- **限制**：預繳日取最後一次標記，補登或事後標記會讓天數偏長；退註冊時後台會清掉註冊日（funnel 轉換），所以退註冊的家庭不進「預繳到註冊」天數，列在不納入筆數；若要含退註冊者，須改讀 `converted` 事件日（規格變更，待業主決定）。單位是預約案件，不是家庭：取消或沒來後重新預約的家庭會有兩筆案件（舊案留在取消／沒來）；不另做重新預約的去重或統計（超出規格，待業主決定）。手機 390px 時漏斗「比率」欄與離開表「時點」欄要在表格框內橫向捲動；自訂區間尚未選日期時網址帶空的 `jf`／`jt`，重新整理後退回預設 90 天。沒有登入正式後台看過畫面，也沒查過正式資料的連結率。
- **不做**：預測與評分、退出原因統計（自由文字、無代碼）、首次聯絡延遲、跨校合併、補欄位。
- **驗證**（Node 22、PostgreSQL、本機 Chromium；2026-10-15；程式碼與測試在 `6e040835`，`origin/main` 仍是 `7ae6de45`；**未 push、未部署**）：
  - 後端全套 3136 passed、1 skipped、0 failed（21.7 分鐘，獨立測試庫）。全套跑在 `975bad7a`，其後 `backend/app` 與契約沒有變動，只改了兩個預約全程測試檔；那兩檔在 `6e040835` 另跑 44 passed；`ruff` 無錯誤。
  - admin 全套 161 個檔案、2506 passed、1 skipped、0 failed；admin 與 web `typecheck` 無錯誤；契約檢查（不經 `uv run` 的 `export_openapi.py --check` 加 `check-contract-types.mjs`）一致；本案沒有 migration，alembic 仍是單一 head `c6a9e3f15d27`。
  - 完整 stack 套件（`6e040835` 重新 build）140 passed、0 failed（5.4 分鐘），含本案 2 個案例（1440／390：漏斗、離開、取消時點、各段天數、涵蓋說明、axe、不橫向溢出）；與 `admissions-area.spec.ts` 同一次執行時涵蓋說明改用「同校既有訪視數」的相對基準。390px 截圖人工看過：頁面不橫向溢出，但漏斗「比率」欄與離開表「時點」欄要在表格框內橫向捲動才看得完（沿用統計表既有窄版行為）。
  - 各任務與整支分支都經過獨立審查；審查中修掉的實質問題：涵蓋說明與來源篩選的關係沒有測試釘住、取消時點「不納入」的筆數沒有顯示、匯出 CSV 檔名帶入學學年學期、窄螢幕自訂區間日期選單可能溢出、e2e 被 `admissions-area.spec.ts` 在同校留下的訪視弄紅（改相對基準）、退註冊家庭的說明寫錯且測試資料是不可能出現的形狀、「單位是預約案件」沒說明、切子分頁時背景重複讀取、規格狀態過時。
  - **沒做**：沒有登入正式後台看實際畫面；沒有查正式資料裡招生訪視連到預約的比例，所以漏斗後半段的數字在正式資料上是否可信未驗證；未部署。

## 2026-10-14 多年出生數走勢（`feature/birth-series-20261014`）

招生判讀四個子專案的第三個。「商圈出生趨勢」的主體（近 12 個月出生、前一年同月份比）早已在「里的變化」A 段上線，這次補它缺的兩件事。規格 `docs/specs/2026-10-14-birth-series-design.md`，規則見 DESIGN.md「招生入學：多年出生數走勢」。

- **補缺月**：出生改抓戶政 ODRP061（取代 ODRP010，逐里數字相同），補上 113-10、113-11、114-01，前一年同月份比滿 12 個月。111-03 兩個資料集都查無，永久缺月。
- **多年走勢**：區域分析「里的變化」多一塊「近幾年的出生數」：本校半徑每 12 個月一期、最多 6 期（109-10 起），每期出生數與和前一期的增減（只比兩期都有的月份），缺月寫出來；只描述、不預測。
- **同步**：出生表留 72 個月（其餘 25 個月）；預估約 50 個請求（5～8 分鐘、約 55 MB），正式站還沒實測；沒到頭隔天續補。沒有 migration。
- **小半徑**：前一期可比出生不到 20 位不給百分比，所以 1 公里半徑原本顯示的「比前一年同期少 N%」可能變成不顯示；3 公里以上通常不受影響。
- **不做**：預測、里層級走勢、依性別拆開、估算缺月、更早的年份、公開官網顯示。
- **驗證**（Node 22、PostgreSQL、本機 Chromium；2026-10-14／15；已併入 main `c13f2c88`〔里的變化 B2〕，程式碼在 merge commit `2054facd`，其後只有文件 commit）：
  - 後端全套 3093 passed、1 skipped、0 failed（18 分鐘，獨立測試庫）。
  - admin 全套 159 個檔案、2468 passed、1 skipped、0 failed；admin 與 web `typecheck` 無錯誤；契約檢查（不經 `uv run` 的 `export_openapi.py --check` 加 `check-contract-types.mjs`）一致；alembic 單一 head `c6a9e3f15d27`（本案沒有 migration）。
  - 完整 stack 套件（合併後重新 build）138 passed、0 failed（5.3 分鐘），含 `tests/stack/admissions-area.spec.ts` 新增的 2 個案例（6 期、缺月註明、增減只比兩期都有的月份、位置、axe、1440／390 不橫向溢出）；截圖 1440／390 人工看過。
  - 各任務、整支分支與整合 main 都經過獨立審查；審查中修掉的實質問題：手機版欄位對不齊、期間標籤在手機換行時拆開「9／月」、桌機版留白過大、兩個會空轉的位置斷言、三個門檻缺邊界測試、把預估寫成事實的文件、文件與 main 的實測紀錄矛盾。
  - **沒做**：沒有在正式站實跑 72 個月回補（請求數、時間、用量是預估；正式站目前出生表 21 個月）；沒有登入正式後台看實際畫面；部署後第一輪的結果要看 `geo_dataset_status`（見 `deploy/README.md`）。

## 2026-10-14 招生區域：里的變化 B2 段（新屋交屋上畫面）與跨區界道比對（`feature/village-new-homes-b2-20261014`）

規格 `docs/specs/2026-10-14-admissions-village-trends-design.md` §12 的 B2，實作與規格的差異見該檔 §18，規則見 DESIGN.md「招生入學：里的變化」。三個 commit，**未 push、未部署**。

- **閘門**：台灣網路實測命中率（門牌 115-10 全量 775,772 筆＋115S3 季檔）：到里 98.9%（3,805 筆裡 exact 3,765），過 90%；補下面的跨區界道後 99.9%（exact 3,801，只剩 4 筆只到區）。結果寫回規格 §2.2。
- **跨區界道比對**（獨立一個 commit）：實價登錄寫「苓雅區七賢一路 61–95 號」，門牌表整條七賢一路登在新興區，所以 31 筆新成屋（八季共 63 筆）只到區。地址的區在門牌表完全沒有這條街路段、整個門牌表只有一個別的區有，才改用那個區比對，回傳的區也跟著門牌表走；同名街路段（中山路）不猜。**已存的新成屋與訪視要等下一次門牌換版才會重比**（部署注意見 `deploy/README.md`）。
- **B2 本體**：`/area/trends` 多 `sources.new_homes`、`villages[].new_homes`／`new_homes_latest`、`baseline.new_homes*`；後台「里的變化」表多「近 4 季新屋」欄（CSV 多「最近一季新屋」）、總結多一句、地圖第五種著色「新屋交屋」。新屋交屋不等於已入住、也不等於有孩子，說明寫在表格底下。沒有 migration。
- **合併組在地圖上依各里自己的筆數上色**（和規格 §5.6 的刻意差異，獨立一個 commit，要照規格不上色就整個還原）：真資料 6 公里內新屋交屋最多的兩團（左營區 17 個里 871 筆、仁武區八卦里＋八德里 639 筆）都是合併組，不上色地圖會是空白。API 多回 `new_homes_by_code`。
- **驗證**（Node 22、PostgreSQL、本機 Chrome；2026-10-14，數字註明跑在哪個 commit）：
  - 真資料（本機示範庫：門牌 115-10 全量、`fetch_geo_bundle.py` 打包檔、kiang 幼兒園）：八季 26,035 筆，到里 25,972、只到區 63；義華 1／3／6 公里近 4 季新屋交屋 352／1,524／6,944 筆，沒對到里 0／0／1 筆；七賢一路 364 筆全對到里。Playwright 1440／390（3 與 6 公里）截圖人工看過：表格、總結、地圖與圖例，沒有橫向溢出、沒有 console 錯誤；6 公里時合併組也有顏色。
  - 後端（最終程式 `69cca639`）：geo、招生、稽核、權限相關 1232 passed（`tests/test_geo_*.py`、`test_admissions_*.py`、`test_audit_actions.py`、`test_audit_coverage.py`、`test_permission_table.py`；10 分 56 秒，獨立測試庫）。**不是後端全套**。
  - 後台（Node 22、`--testTimeout=60000`）：全套 157 檔、2456 passed、1 skipped，`typecheck` 無錯誤。第一次用預設 Node 25＋5 秒逾時有 71 個失敗（逾時與 `localStorage` 環境問題，都不在區域分析），改 Node 22 後整套重跑全過。
  - 契約：`contract:generate`；`export_openapi.py --check` 與 `check-contract-types.mjs` 一致。
  - **沒跑**：web、Playwright e2e／stack 套件、正式站。

## 2026-10-14 托嬰中心與園所異動（`feature/provider-changes-20261014`）

招生判讀四個子專案的第二個（前一個是場次使用情況）。規格 `docs/specs/2026-10-14-provider-changes-design.md`，規則見 DESIGN.md「招生入學：托嬰中心與園所異動」。

- **托嬰名單**：kiang 每天整理的衛福部社家署公開資料（`babycare.json`，高雄 160 筆、營業 151），併進公開資料同步（表 `geo_babycare`）。後台區域分析的「附近幼兒園」卡片頂端可切到「托嬰中心」，列出半徑內的托嬰中心與托育家園（核定、實際收托、距離），地圖多一個預設不勾的菱形圖層。
- **園所異動**：幼兒園與托嬰的同步從「刪光重寫」改成依 `source_id` 比對，停辦的標 `is_active` 假、列留著，新設、停辦、類型變動記在 `geo_provider_events`；卡片下方新增「附近園所的變化」（近 12 個月）。新設的幼兒園看設立日，上線第一輪同步後就有；停辦與類型變動從基準日（第一次用新程式同步成功的日子）才開始累積，畫面會寫「從 N 月 N 日起記錄」。
- **頻率**：幼兒園與托嬰改成每 7 天看一次來源（門牌、人口維持 30 天）。
- **防誤報**：8 月學年更替不產生假的類型變動；準公共期間續約或換期間（舊列與新列都是私立、兩邊都有期間字串）不算類型變動——否則續約那一輪（高雄 268 所的期間是「113-115」）三公里內會冒一串假異動，取捨與限制見規格 P7；停辦後 30 天內又出現視為來源漏收；新名單營業中數量少於上次 80% 不換版（`geo-sync --force` 略過）。
- **migration** `c6a9e3f15d27`（接在 main「里的變化」的 `e4f1a8c6b203` 之後）：新增 `geo_babycare`、`geo_provider_events`，`geo_kindergartens` 加設立日、`geo_dataset_status` 加基準日並多收 `babycare`；不改既有資料，不需要部署前備份。
- **不做**：核定人數與月費估算的異動、托嬰分配到里、收托比例與趨勢、預測、點變化列定位地圖、匯出 CSV。一年下來單一校 3 公里內新設或停辦大約各 0～1 件，所以變化區塊多數時候是空的。
- **驗證**（Node 22、PostgreSQL、本機 Chromium；2026-10-14，最後一次是併入 main `1cddfc3a` 之後；數字註明跑在哪個 commit）：
  - 後端全套（合併 commit `fc404ff7`）3067 passed、1 skipped、0 failed（24 分鐘，獨立測試庫）；之後只改兩個測試檔與文件，改過的 `test_geo_babycare_sync.py`、`test_geo_loop.py` 單獨跑 68 passed。
  - admin 全套（同上）157 個檔案：第一次 151 個檔通過、6 個檔共 11 個案例因高負載逾時（`Test timed out in 5000ms`，沒有斷言錯誤），那 6 個檔改 `--testTimeout=60000` 重跑 182 passed；admin 與 web `typecheck` 無錯誤；`contract:check`（不經 `uv run` 的等價指令：`export_openapi.py --check` ＋ `check-contract-types.mjs`）一致。
  - 完整 stack 套件（合併後重新 build）：整套 130 passed、6 個逾時（27.7 分鐘，當時 load 約 16、別的專案同時在跑 pytest／vitest；合併前同一套 136 passed 只要 5.3 分鐘）。逾時的 6 個（後台橫向溢出 ×2、素材影片、素材照片、重設密碼、場次）第一次單獨重跑 5 個通過、`media.spec` 仍失敗（公開首頁 10 秒內沒換上新照片）；`media.spec` 單獨跑 5.0 秒通過，同一組 5 個檔在較低負載下再跑 14 passed。本分支沒有改 `web/`、`backend/app/content`、`backend/app/media`，判斷為負載造成的時序問題，**但沒有在乾淨負載下把整套 136 個一次跑完**。
  - 截圖 1440／390 人工看過（合併後）：切換鈕在卡片頂端、「附近園所的變化」在正下方、下接「里的變化」與依小學區等表；手機切到托嬰後地圖出現菱形、圖例分組、無橫向溢出。fixture 沒有「孩子增減」資料，所以托嬰菱形與減少色（同為玫瑰色相）疊在一起的畫面沒有實際看到；整合審查用色彩計算判斷不混淆（菱形有白邊、畫在里界之上，OKLab ΔE 約 0.18），亮度對比約 1.9:1，醒目度是弱點。
  - 各 task、最後整支分支與整合都經過獨立審查；審查過程發現並修掉的實質問題：設立日年份極大時整批解析失敗、重新營業的幼兒園不比類型、準公共續約會冒一整批假的類型變動、切到托嬰後換校區地圖圖層沒跟著開、兩邊都沒記錄時畫面先說沒有變化。
  - **沒做**：沒有在正式站與真實資料上驗證；沒有登入正式後台看實際畫面；部署後第一輪同步的結果要看 `geo_dataset_status`（見 `deploy/README.md`）。
- **併入 main 的「里的變化」**（PR #40／#43／#44／#45，用 merge、不改寫既有 commit）：migration 改接 `e4f1a8c6b203`，`ck_geo_dataset_status_dataset` 取聯集（main 的八種再加 `babycare`）；同步（各自成敗、各自的時間上限）、CLI 參數與輸出、背景迴圈摘要（改成看全部種類）、後台區域分析（地圖「孩子增減」著色＋托嬰圖層、右欄切換名單＋附近園所的變化、里的變化與國小學區表）兩邊都留；契約重新產生。合併後跑過：geo 與招生區域相關後端測試 933 passed，權限表、稽核、招生契約、schema guard 21 passed；測試庫重建後 `alembic upgrade head`、`downgrade e4f1a8c6b203`、再 `upgrade head` 與 `deploy/check_schema.py` 都過；admin 區域分析相關 8 個檔 240 passed、`typecheck` 無錯誤；根目錄 `contract:check` 一致。合併後的全套驗證結果見上方「驗證」。

## 2026-10-14 招生區域：里的變化 B1 段（新成屋同步與門牌比對；`feature/admissions-new-homes-20261014`，疊在 D 段 PR #44 上）

照規格 §12 做 B1：只做同步與比對，**API 與畫面都不加**（業主確認命中率量完前不上畫面）。B2（`new_homes` 欄位、「近 4 季新屋」欄、「新屋交屋」著色）要先在台灣網路跑命中率報告、到里 ≥ 90% 才做。**未部署**，要等 A、C、D 段先合併。

- **資料**：內政部實價登錄高雄市買賣季檔（`https://plvr.land.moi.gov.tw/DownloadSeason?season=115S3&fileName=e_lvr_land_a.csv`，一季約 3.5 MB）併進公開資料同步，留最新季往回 8 季。季別或檔案不存在時來源回 HTTP 200 的錯誤頁，當成那一季還沒出；約一成請求被 reset，沿用 C 段的重試。
- **新成屋（V7）**：交易標的含建物、主要用途含住、建築完成年月在登記期間迄日的月份往前 12 個月內，含預售屋交屋。115S2 2,892 筆、115S3 3,805 筆，和規格實測相同。
- **比對**：沿用門牌比對（`matcher.locate_parsed`，從 `locate` 拆出），只存門牌鍵與比對結果，不存地址原文、價格、面積。門牌尚未匯入時是 pending；同步結束時，比對時門牌月份和使用中不同的列整批重比。migration `e4f1a8c6b203` 只新增 `geo_new_home_sales`、放寬一個約束。
- **順手修**：`address.py` 讀「２號之１三樓」會丟掉之號（阿拉伯數字之號接中文數字樓層），家長地址也受益。
- **CLI 與工具**：
  - `geo-sync --new-homes-file 115S3_e_lvr_land_a.csv [--new-homes-season 115S3]`。
  - 打包檔帶 8 季。
  - `geo_match_report.py --new-homes <檔> --season 115S3` 量到里（exact＋nearby＋street）的比例，門檻 90%。
- **真資料實測**：本機用 CLI 匯入 113S4～115S3 8 季共 26,035 筆、3,413 個門牌鍵，約 34 秒，表約 5 MB。本機只有 73 筆門牌樣本，比對幾乎都只到區，不代表命中率。
- **驗證**：
  - `test_geo_new_homes.py`（季別、V7 篩選與邊界、錯誤頁、回補 8 季、較新季覆蓋、reset 重試、中途失敗、比對各等級與 pending、門牌換版重比、檔案、CLI、打包）。
  - `test_geo_address.py` 加「號之１三樓」。
  - `test_geo_sync.py` 的假網站補上所得、新成屋來源。
  - geo 相關測試共 179 過。
- **未驗證**：命中率（雲端與正式站都連不到 `data.kcg.gov.tw` 下載門牌）；正式站能不能連 `plvr.land.moi.gov.tw`。

## 2026-10-14 招生區域：里的變化 D 段（國小學區；`feature/admissions-school-districts-20261014`，疊在 C 段 PR #43 上）

照規格 §12 的順序接著做 D 段。業主 10-14 確認用 115 學年版上線（V10）。**未部署**，要等 A、C 段先合併；D 段沒有 migration、沒有同步。

- **資料**：教育局「115 學年度國民小學學區劃分一覽表」PDF 用 `scripts/build_school_districts.py`（pdfplumber 只在腳本用，`uv run --with pdfplumber==0.11.4`）轉成隨程式提交的兩個 CSV：1,120 個（里、學校），893 個里全有學校；241 個學校單位（含 3 所分校），學校代碼取教育部國民小學名錄。人工處理的 34 列寫在 `school-districts-115-overrides.csv`、逐列有原因（改名改制、員工子女條件、里寫錯區、漏標自由學區、115-07 新設的 13 個里沿用調整前的里）。步驟與換學年的指令在 `backend/app/admissions/geo_data/README.md`。
- **計算**（`/area/trends`）：每列多 `schools`（對到的國小，部分鄰、自由學區另標）；另回 `schools[]`「依國小學區」——學區碰到半徑內任一個里的國小，每所合計整個學區（含半徑外的里）的 2–5 歲、這一年淨增（只加算得出的里）、參觀人數（母體同招生機會）與參觀率。`opportunity._visits_by_village` 改名 `visits_by_village` 共用。
- **後台**：「里的變化」表最後多一欄「國小學區」（「光武國小（部分）、陽明國小（部分）」）；下面新增「依國小學區」表（校名前加區、學區里數「4 里＋部分 6 里」、備註寫空間充裕／總量管制／大學區，先列 10 列、可匯出 CSV）。
- **真資料實測**：義華 1／3／6 公里碰到 5／29／77 所國小，查詢 223／143／206 ms；1440／390 截圖沒有水平溢出。
- **驗證**：`test_school_districts.py`（守門＋轉換腳本的文字解析，23 項）、`test_admissions_trends.py` 加學區（與招生機會共 46 過）；後台 typecheck、vitest 區域分析相關 5 檔 155 過；`npm run contract:generate`。

## 2026-10-14 招生區域：里的變化 C 段（各里所得；`feature/admissions-village-income-20261014`，疊在 A 段 PR #40 上）

使用者 10-14 交代「完成 A 後直接繼續」，照規格 §12 的順序做 C 段（A → C → D → B1 → B2）。規格 `docs/specs/2026-10-14-admissions-village-trends-design.md` §2.3、§3.3、§4.4、§5.8；業主 10-14 確認「所得要放」，只當背景（V9）。**未部署**，要等 A 段先合併。

- **資料**：財政部財政資訊中心「綜稅綜合所得總額各縣市鄉鎮村里統計分析表-高雄市」，最新 112 年度（約 90 KB）。併進公開資料同步：每 30 天讀一次 data.gov.tw 資料集 17971 找新年度，讀不到時直接試財政資訊中心的下一個年度（404＝還沒出）。`www.fia.gov.tw` 實測約一半的請求被 reset，下載連線失敗時間隔 2、4、8 秒重試。只存最新一個年度、對得到里界的里（112 年度 879 個，115-07 調整前的 11 個舊里略過）。migration `d8b3f6a2c914` 只新增 `geo_village_income`、放寬一個約束。
- **CLI 與打包**：`geo-sync --income-file 112_165-E.csv [--income-year 112]`（比使用中舊的年度要 `--force`，同一年度可重匯）；`scripts/fetch_geo_bundle.py` 的 zip 也帶所得。
- **畫面**：「里的變化」表最後多一欄「所得中位數」（「45.8 萬」），不著色、不排序、不進總結；里界在所得年度之後調整過（看遷入遷出表存著的月份）的里加「*」，里界調整合併的列不列（中位數不能相加）。說明照引財政資訊中心的顯名與附註「不宜逕作為衡量所得差距之參據」。CSV 拆成「所得中位數（千元）」「所得年度」「界線在所得年度後調整」三欄。
- **真資料實測**：本機匯入 112 年度後，義華 1 公里 12 個里都有所得、3 公里 98 列有 97 列（另一列是合併組）、6 公里 341 列有 338 列，三民區灣愛里標「*」；查詢 211 ms。109～112 年度四個檔解析都過（109 年度欄名「鄉鎮市區」、110 年度起誤標「縣市別」）。
- **驗證**：後端 geo、里的變化、schema、CLI、打包相關測試 127 過（新增 `test_geo_income.py` 35 項）；後台 typecheck、vitest 區域分析相關 5 檔 149 過；`npm run contract:generate`。全套結果見下方 PR 的紀錄。
- **未驗證**：正式站（Railway）能不能連 data.gov.tw 與 www.fia.gov.tw。

## 2026-10-14 招生區域：里的變化 A 段（出生、遷入遷出、孩子增減；`feature/admissions-village-trends-20261014`，PR #40）

使用者問「還有什麼公開資料可以串來提升招生判讀」，選了出生、遷入遷出、新成屋、所得、國小學區五項，業主確認口徑（孩子 2–5 歲、所得要放、學區用 115 學年版、新成屋量完命中率前不上畫面）後開工。規格 `docs/specs/2026-10-14-admissions-village-trends-design.md`，這次做 A 段；新成屋、所得、學區（B–D 段）另做。**未部署**。

- **資料**：內政部戶政司 ODRP010（各里出生）、ODRP011（遷入遷出）併進公開資料同步，各留 25 個月；人口同步順便存年齡歷史並補抓一年前的月份。migration `c5e9a1f3b7d2` 只新增三張表、放寬一個約束。ris.gov.tw 請求之間隔 3 秒（實測連抓會被擋）。出生 API 實際缺 113-10、113-11、114-01。
- **計算**（`app/admissions/trends.py`、`GET /admin/admissions/area/trends`）：這一年淨增＝本月 2–5 歲減一年前 1–4 歲；近 12 個月出生（半徑合計和前一年同月份比）；全年齡淨遷入（含同區換址）。115-07 高雄改里界（890→893 里），調整過的里同區合併成一列。
- **後台**：區域分析地圖第四種著色「孩子增減」（玫瑰色是減少，token `--area-down-1`／`-2`），招生機會下面新增「里的變化」表（可匯出 CSV）。
- **正式站連不到來源時**：`scripts/fetch_geo_bundle.py` 在台灣的電腦打包、`geo-sync --bundle` 一次匯入；步驟在 `deploy/README.md`「公開地理資料同步」。
- **真資料實測**：打包 3 分 10 秒、48 個檔、2.4 MB；義華 3 公里 98 個里、2–5 歲 9,788 位、這一年淨減 41 位，本揚里 +36，出生比前一年同 9 個月少 20.7%；仁武八卦里、八德里合併成一列。
- **驗證**：後端全套 2,707 過（合併 main 前，36 分鐘）；合併 main 後再跑 geo、里的變化、招生機會、權限表、契約 598 過；後台 typecheck、vitest 156 檔 2,377 過（合併 main 後）；`npm run contract:check`、`deploy/tests` 過；migration upgrade／downgrade／upgrade 與 `deploy/check_schema.py` 過；本機 API＋後台 dev server 用 Playwright 截 1440／390，兩種寬度沒有水平溢出。
- **未驗證**：正式站（Railway）能不能連 ris.gov.tw；真實後台資料（有參觀紀錄的校區）下的畫面。

## 2026-10-13 深度掃描 14 項（`fix/security-scan-20261013`）

Codex 對 `8c4ec20a` 做深度掃描（3 項 medium、11 項 low）。每項先對照現行程式確認成立再修。第 1、2、3、5、6、7、8、10、11 項的新測試用真並發（兩個連線、鎖住其中一個，不 mock 資料庫），都先退回修正確認會失敗、修好後轉綠；第 9、12、13 項是純函式與 MockTransport 測試。第 4 項（家長異動期限在案件鎖外檢查）已在 `fix/booking-stale-read-20261013` 修過、驗證過，那份修正與 `test_booking_stale_reads.py` 原樣帶進這個分支，沒有重做。第 14 項是政策取捨，沒有改程式。

- **預約家長連結與 session（第 1、5、7、10、11 項）**
  - 寄信 worker 讀案件時拿 `FOR SHARE`（`notifications/service.py`）：Email 與「目前有效連結」是同一個世代，信組好才放鎖再寄。後台更正 Email、換發連結都先拿同一列的 `FOR UPDATE`，所以舊信箱最多收到更正時已撤銷的舊連結。
  - 家長取消、改資料、改期在案件鎖內重驗 session（`access_service.parent_session_active`）；`revoke-access` 路由也先鎖案件列，撤銷才和卡在鎖上的家長異動序列化。
  - 家長自己更正 Email：舊連結與其他 session 作廢、換發新連結寄到新信箱；家長正在用的 session 留著（`keep_session_id`）。後台更正與家長更正共用 `_reset_access_after_email_change`。
  - 後台更正或清空 Email 時**無條件**撤銷案件所有連結與 session，不再看「有沒有有效連結」：連結已到期、兩小時的 session 還活著時，舊收件人原本仍讀得到更正後的資料。新 session 的效期也不超過來源連結的到期時間。
  - 送單重播的 `original_manage_path` 改成一次查出所有 token 再判斷，不再「先數筆數、再另查最新那條」。
- **登入憑證（第 2、3 項）**：`service.lock_user_for_session` 鎖帳號列後重驗帳號啟用與 session 有效。本人改密碼另外比對「驗證時的密碼雜湊」，被重設蓋過回 401／409（`CREDENTIALS_CHANGED`）；Google／LINE 綁定 callback 等鎖期間 session 被撤銷就拒絕新增 `google_sub`／`line_sub`。
- **保存政策（第 8 項）**：`retention_service.anonymize` 先鎖案件列、整列重讀，補填的 Email、孩子姓名、生日一併清除；每次清理順手補清「已標記匿名化卻還有個資」的舊案；清理筆數改算實際匿名化的。
- **備份與還原（第 9 項）**：新 `app/libpq.py` 把連線字串轉成 libpq 設定。`ssl`／`sslmode`、CA、客戶端憑證與密碼只走環境變數（不進命令列、不印出），認得的才轉、不認得的參數拒絕執行；DSN 的 TLS 要求蓋過行程環境裡較弱的設定。
- **公開資料同步（第 12、13 項）**：搜尋頁／資料集頁 2 MB、幼兒園名單 64 MB、人口每頁 32 MB、門牌 CSV 400 MB（以解壓縮後計，無 Content-Length 的串流也擋）；單行 64K 字元；匯入門牌總列數 150 萬（正常約 76 萬）；每種資料各有同步時間上限（45／10／30 分鐘），逾時取消並清掉半套批次。
- **後台草稿（第 6 項）**：草稿的主人也記在 sessionStorage（`claimVisitNoteDrafts`），逾時後重新整理、`previousUserId` 沒了，另一位登入時照樣清掉前一位的草稿；同一個人登回來保留。
- **沒改：第 14 項**（內容編輯可直接改已發布素材的替代文字與裁切）。現行行為有測試與後台操作畫面支持（`test_media_slots.py` 斷言 metadata 變動「本文要立刻換」），規格第 4 節卻寫「編輯不直接影響官網」「內容編輯只能送審」，兩者矛盾，等業主決定。
- 新測試：`test_booking_access_races.py`、`test_auth_credential_races.py`、`test_retention_races.py`、`test_libpq_dsn.py`、`test_geo_limits.py`，另在 `test_google_oauth.py`、`test_line_oauth.py`、`authGuardSwitchUser.test.ts` 各補案例。
- **部署後補修（10-14）**：main CI 的 stack e2e 有 1 條失敗——`editor-live-preview.spec.ts` 的資安測試要求 `sessionStorage` 全空，第 6 項新增的 `ivy-visit-note-draft-owner`（只存登入者編號）讓它多一個 key。斷言改成排除這個 key；本機重建 stack 後單跑該條通過。應用程式碼沒動。

## 2026-10-14 參觀場次：國定假日匯入、停班停課；操作紀錄搜尋、站內通知翻頁（`feature/holiday-closure-20261014`）

使用者從功能盤點裡選了這兩項，說「先做這些」。規格 `docs/specs/2026-10-14-holiday-closure-design.md`，規則見 DESIGN.md 最上方一節，操作步驟見 `docs/website-admin/operations.md`「國定假日與停班停課」。

- **匯入國定假日**（參觀場次 →「匯入國定假日」）：
  - 從政府資料開放平台下載人事行政總處的「行政機關辦公日曆表」（今年或明年）；連不到時上傳同一份 CSV。
  - 預覽每一天（可取消勾選）、選校區、先試算再套用。
  - 星期一到五的假日一律成為休假日；週末節日只在那校有週末場次時才建；已是休假日的不動；補行上班的週六不加開。
  - 解析器在 114（Big5 更新版）、115、116 年的真實檔案上驗過；本機實際從平台下載 116 年版，義華建了 17 天、略過 7 個週末節日。
- **停班停課**（參觀場次 →「停班停課」）：
  - 選日期（今天到 60 天內）、校區（可複選）、原因（會寫進給家長的信），先試算再確認。
  - 那天變成休假日、場次全部關閉；已約的預約不取消。
  - 有 Email 的家長收到停課通知（附修改連結），同一筆同一天只寄一次；沒有 Email 的照舊在「待人工處理」由櫃台來電。正式站沒設寄信時不排信。
  - 休假日還有已約的家長時，月曆那天的面板多一顆「寄停課通知（N 組）」。
- **停課日家長不受線上修改期限限制**：期限是讓園方來得及反應的，停課日沒有意義。家長頁寫「園方這天停課…請選擇新的時間，或取消這次預約」、狀態寫「這天停課」，不給「加入行事曆」。月曆上一般的「整天休假」也適用。
- **待人工處理**：改看「那天有沒有休假」。先「停止申請」、之後整天休假的場次（關閉來源仍是 manual），已約的家長原本不會列進來，現在會。
- **操作紀錄**：
  - 多「操作者」篩選（這個範圍出現過的人，含「系統」）。
  - 搜尋改由後端比對全部紀錄，不再只搜已載入的；後台把中文名稱展開成代碼一起送，清單與匯出用同一組條件。
- **站內通知**：
  - 「載入更早的通知」（游標翻頁），「未讀」頁籤由後端篩。
  - 頁籤數字是範圍內的真實總數；拿掉「只列出最新的 100 則」。
- **API**：
  - 新增 `POST /admin/holiday-calendar/fetch|parse|apply`、`POST /admin/visit-closures`、`GET /admin/audit-log/actors`、`GET /admin/notifications/counts`。
  - `GET /admin/audit-log` 多 `actor`、`q`；`GET /admin/notifications` 多 `before`、`before_id`、`unread_only`、`limit`（回應仍是陣列）；`ParentVisitRequestOut` 多 `day_closed`。
  - 新的家長信種類 `parent_visit_day_closed`、歷程 `closure_notice`、操作紀錄 `visit_exception.import_holidays`、`visit_closure.create`。
  - **沒有 migration**。
- **驗證**（Node 22.22、PostgreSQL 16、本機 Chromium）：
  - 後端全套分 3 組平行跑（各自的測試庫）：2680 passed、1 failed。失敗的是 `test_media_job_loop.py::test_stop_terminates_running_ffmpeg_and_requeues_job`（「停止要在 4 秒內完成」的計時斷言，三組同時跑 CPU 滿載），和本次無關，單獨重跑 9 passed。
  - 新增的後端測試：`test_holiday_calendar.py` 24、`test_visit_closure.py` 10、`test_audit_search_and_inbox_paging.py` 8。
  - admin vitest（`--maxWorkers=2`，同 CI）156 檔 2354 passed、1 skipped；web vitest 101 檔 1226 passed。
  - admin `vue-tsc -b --noEmit`、web `nuxt typecheck`、admin build、`contract:check` 都通過。
  - 解析器以 114（Big5 更新版）、115、116 年的真實檔案驗過；本機實際從開放平台下載 116 年版。
  - 本機 stack（API＋後台 dev＋官網 dev）上用 Playwright 跑桌機 1440、手機 390，都沒有水平溢出：
    - 停班停課：試算顯示 6 組（4 位寄信、2 位要來電），送出後寄出 4 封。
    - 那天面板的「寄停課通知」：4 位之前寄過、不重寄。
    - 匯入國定假日：義華新增 17 天、略過 7 個週末節日。
    - 操作紀錄：搜尋「停班」找到那一筆；操作者篩選正常。
    - 站內通知：130 則翻頁到 130、未讀頁籤 86。
    - 家長頁：把期限設成 14 天，停課日仍可改場次與取消，不顯示期限也沒有加入行事曆。
- **未驗證**：
  - 正式站（Railway）連不連得到 data.gov.tw／dgpa.gov.tw（連不到就用上傳）。
  - 真的寄出的停課信：本機沒有 SMTP，只驗了排信、信件內容與連結。
  - Safari／iOS 實機。

## 2026-10-14 全專案 bug 盤點與兩條修正（`feature/fix-entrance-publish-lock-20261014`）

使用者要「看看專案有沒有 bugs」：官網、後台、API 分五塊逐檔審查，每條候選都追到實際呼叫路徑再判斷。沒有高嚴重度問題；修了影響最大的兩條，其餘低嚴重度的列在下面待排。

- **首頁開場簾幕蓋住整頁 5.5 秒**：先進內頁（例如從搜尋結果進 `/admission`）、再點頁首校徽或麵包屑回首頁，整頁被靜態布幕圖蓋住 5.5 秒、開場也不播，點擊還會穿過去點到看不見的頁面。原因是站內換頁時 unhead 會在 `EntranceCurtain` 掛載、判斷完不播之後才重新插入 head 的 bootstrap，它又把 `data-ivy-entrance` 設成 pending。bootstrap 改成只有 SSR 解析中的那一份（`document.readyState==='loading'`）能啟動（`web/app/utils/entrance-policy.ts`）。
- **排程發布與退回審核互等成死結**：排程到期時先鎖排程列再等站台鎖，退回是站台 → 這一版 → 取消這一版的排程，順序相反。被中止的若是審核者，拿到 500 而退回的內容照樣上線；若是排程，這一輪其餘到期的排程整批延後。排程改成先拿站台鎖再鎖排程列（`backend/app/content/publish_jobs.py`），其他碰排程列的路徑（取消、標成已處理）都只鎖排程列，不會因此多出新的死結。
- **驗證**（Node 22.22、本機 PostgreSQL 16、Chromium headless）：
  - 修正前全套：web typecheck 通過、vitest 1225 過；admin typecheck 通過、vitest 2341 過 1 略過；後端 pytest 2640 過；`contract:check` 一致；部署腳本 22 過。
  - 修正後：web vitest 1227 過（新增 readyState 兩例）、typecheck 通過；後端新增 `test_reject_and_due_schedule_concurrently_does_not_deadlock`，用舊程式跑會 `DeadlockDetectedError`、修正後連跑 5 次都過；內容／排程／維護相關 236 項通過。
  - dev server（fixture）上實測 1440 與 390：首次進首頁布幕照常播；`/admission` 點校徽回首頁不再出現蓋層。
- **其餘已確認、未修**（低嚴重度，待排）：
  - 家長點管理連結與園方取消／改期同時發生可能死結，一邊 500、資料不壞（`booking/access_service.py` `exchange_token` 先鎖 token 再插 session；結案、改期先鎖案件再改 token）。
  - 「重新產生連結」「重寄確認信」用取鎖前讀到的場次算效期（`booking/access_routes.py`；`lock_status` 只重讀 status、slot_id），10-13 修過 `update_details_by_staff` 的同類問題，這兩支漏了。
  - 連結已過期後園方改期，變更信沒有管理連結（`extend_token_expiry` 只延長有效的連結，不補發）。
  - 30 週年蛋糕：權限視窗開著時離開頁面再按允許，麥克風一直開到重新整理（`anniversary/cake.ts` `startMic` await 後沒檢查已銷毀）。
  - 後台三處把部署中 502 的 HTML 原文跳給員工看（`ParentAccessLinkPanel.vue`、`PublishHistoryView.vue`、`mediaUpload.ts` 沒看 `err.json`）。
  - 後台聯絡紀錄、追蹤對話框的「取消」繞過放棄確認（`ContactLogDialog.vue`、`FollowUpDialog.vue`）。
  - 頁首「內容通知未讀」在發布紀錄頁標成已讀後最多 30 秒不更新。
  - 最早四支 migration 的 downgrade 沒刪 enum 型別，downgrade 後再 upgrade 會失敗（正式站不會自動 downgrade）。
  - `/anniversary` 的開場 head 腳本是同一種寫法；從內頁站內換頁進去實測開場照常播，沒有重現，未改。

## 2026-10-13 全站精修：以國際設計獎的完成度逐頁檢查（`claude/award-polish-20261013`，PR #37）

使用者要「以 awwwards、webby、FWA 得獎的程度為目標，自我檢查、反覆提升到達標」。只改 `web/`，已定案的方向不動，只修執行瑕疵；規則與待決定事項見 DESIGN.md 最上方一節。

- **檢查方式**：正式建置（fixture）上跑自動稽核（320–1920 八種寬度的水平溢出、標題孤字、圖片解析度、Tab 焦點可見、console、關掉 JS 內容可見、Lighthouse 手機），再逐頁人工檢查 1440／1024／768／390／320 與 hover、減少動態；每項先在靜止狀態重現，修完同視窗截圖對照。
- **全站**：選取色與原生控制改品牌色。
- **30 週年**：開場飛進相框改用 transform＋clip-path，CLS 0.39 → 0.000（Lighthouse 手機 53 → 72）；1100 以下紙偶不再壓在年份上、手機不被切邊、走在卡片前；慶祝後蛋糕底邊不再卡彩紙；結尾 30 的接點與收筆；地圖地名描邊；320 的計數列、作品標籤、蠟筆、工具列；燈箱照原比例。
- **特色教學**：水彩顏料色回到色票（原本 8 位元 canvas 疊低透明度造成偏色）；課程方向、五件事平板不再留半列空白；美術館改兩排沿中線掛；首屏上緣切線、提醒字壓色、1024 手被裁掉。
- **入學**：壓章途中捲動時章裡的字卡在縮小狀態；補助券存根數字直排；平板橢圓章壓日期、補助券縮在左邊；320 簽證欄內文太窄；退費條文斷字；三處清單間距從沒生效（`.ap ol` 重設權重較高）。
- **關於**：手機第四章大卡蓋住家長名字；901–1010 章節標題孤字；紀念章停在兩站之間會側立；沿革列顏色走錯（oklch 短色相）；全人六圈標籤重疊；房子樹木浮在山坡上。
- **常春藤環境**：換校區分頁時相框縮在左上角（桌機 10 次 8 次）；愛心與「4」看不出填色；色紙上的小字對比；平板曬衣繩說明黏在一起、便條壓封面或編號；手機底紙被視窗切平；首屏大標 901–1150 孤字。
- **首頁**：桌機「孩子的一天」圖說與暫停鍵壓在拍立得上；拍立得與背景片露出半截台標；拍立得背面橫線穿過字；影片上小字對比；消息兩欄標題不齊；社群連結孤行。
- **最新消息、預約、404**：校區篩選列出別校的示意消息；預約校卡地址壓在白色招牌上（1:1 → ≥5.7:1）；預約內容內縮 16px；讀不到參觀方式／沒有場次時按鈕主次顛倒；選校卡照片在桌機與平板發糊；消息標題手機斷詞。
- **驗證**（Node 22.22，本機 Chromium headless）：
  - web typecheck 通過；web vitest 100 檔 1207 過（開始時 97 檔 1157，新增 `award-polish-20261013`、`news-visit-polish-20261013`、`home-polish-20261013` 與各頁回歸測試）。
  - 最終建置稽核：320／390／768／1024／1440／1920 十個頁面沒有水平溢出、沒有標題孤字（入學補助券直排存根是偵測誤判）；Tab 巡過全站每個可聚焦元素都有可見焦點；Lighthouse 手機無障礙全頁 100、最佳做法 100（預約頁 96，維持原狀）。
  - 效能同機 A/B（原本 `8c4ec20` 對最終建置，各 2–3 次）：環境 57–64 對 60–64、特色教學 74–76 對 75–77、首頁 34 對 35，沒有退步；30 週年 53 → 72。
  - PR #37 每批推上去 CI（web、admin、後端三組、stack e2e）全綠。
- **未驗證**：Safari／iOS 實機、真機 GPU 下的首頁開場效能；headless Chromium 播不了 H.264，首頁與 30 週年影片相關的檢查用 ffmpeg 抽幀與海報代替。
- **待業主確認**：特色教學頁水彩顏色變柔和（色票本來的樣子）；其餘待決定事項列在 DESIGN.md。

## 2026-10-13 審查四條修正（招生機會缺人口／舊月份人口檔、預約取鎖後重讀場次）

來源是外部審查回報的四條，先用真 PostgreSQL 重現，再修。

- **招生機會：人口批次只缺一個里**：「附近」改成只看里界重心距離（規格 O2），不看人口表。過去缺的那個里（距校約 287 m）被當成半徑外，20 筆參觀算成「3 公里外」。回應新增 `no_population_villages[]`（區、里、代碼、距離、參觀數），總結小字與地圖彈出框寫明「這個里沒有人口資料」。加總式 `baseline.visit + outside_visit + Σ no_population_villages.visit + unplaced_visit` 等於統計頁的總參觀。
- **人口檔倒退**：`--population-file` 匯入比使用中更舊的月份時，當驗證不過（`failed`＋`last_error`，保留 `synced_at`／`checked_at`，CLI 會印出原因）；真的要退回舊月份加 `--force`。網路來源連 `--force` 也不降版。門牌檔案匯入本來就不擋舊版（檔案可指定月份），兩者不同：人口月份取自資料本身。
- **預約：改期與改 Email 交錯**：`update_details_by_staff` 取鎖時補重讀 `slot_id`，新連結的效期與要不要補發才照改期後的場次算（原本拿舊場次，效期只剩 14 天，原場次已開始時只撤銷不補發）。
- **預約：交錯改期後家長仍能操作**：家長取消／改資料／再改期，期限檢查原本在取鎖之前；現在取鎖後重讀場次再判斷，園方剛把預約改到 24 小時內時回 409 `CHANGE_DEADLINE_PASSED`。改期與改資料保留鎖外早期檢查（期限過了仍優先於限流 429），並在限流檢查之後補一次鎖內檢查：限流器用自己的連線池，不能握著案件鎖等它。
- **測試**：預約兩條用真並發重現（另一交易持鎖改期未 commit，請求卡在鎖上，之後才 commit），見 `backend/tests/test_booking_stale_reads.py`。驗證結果與 CI 見 `deploy/README.md` 同名段落。

## 2026-10-13 場次使用情況（`feature/visit-slot-usage-20261013`）

使用者要「更多可以做招生判讀的資料」，四項裡的第一項。規格 `docs/specs/2026-10-13-visit-slot-usage-design.md`，規則見 DESIGN.md「參觀場次：場次使用情況」。

- **記錄**：公開 `GET /public/slots` 在 `purpose=new_booking` 時記一次「最早能約哪天」（五個區間），只存每日彙總 `slot_lookup_daily`；新預約表單帶這個參數，改期管理頁不帶。不改公開頁外觀。
- **回推**：各時段（星期×起訖）過去 4／12／26 週的場次數、總名額、已約、填滿率、額滿場次，判讀「常額滿／很少人約／還不判斷」。
- **畫面**：參觀場次頁多「場次使用情況」頁籤（`?tab=usage`）。
- **migration**：`b4d7e1a92c58` 只新增表，不需備份閘門。
- **驗證**：
  - stack e2e（Node 22、專屬庫與 port；`npm run e2e:build` 後 `playwright test -c playwright.stack.config.ts tests/stack/slot-usage.spec.ts tests/stack/a11y.spec.ts tests/stack/schedule-flow.spec.ts`）36 個全過，含新增的 `slot-usage.spec.ts` 4 個（1440／390 頁籤不橫向溢出、頁籤進網址、分校管理者）與 a11y 掃描 `/admin/visit-calendar?campus=yihua&tab=usage`。
  - `slot-usage.spec.ts` 單獨跑 4 個過；請求不帶 `purpose=new_booking` 時，1440／390 兩個案例失敗（總結句不出現）。分校管理者案例含單校標籤、無校區下拉與跨校 API 404 的斷言。
  - 有表格的畫面另以測試庫的過去場次與預約檢查（三個時段，常額滿／很少人約／還不判斷各一）：axe 0 個違規（1440、390），頁面不橫向溢出；390 的表格在表內橫向捲動（時段欄固定，判讀欄要往右捲）。
  - 最終程式碼（含最終審查後的修正 commit「fix: 場次使用情況最終審查修正」）：
    - 後端全套 2626 passed、1 skipped（約 37 分鐘）。這輪跑在「test(e2e): 分校管理者那條補上…」那個 commit，也就是最終審查修正之前；修正涉及的 schema、lookup、usage 三個測試檔另在修正後跑 51 passed，ruff 通過。
    - admin vitest 全套：機器負載約 16–21 時有 35、36 個逾時失敗（`STACK_TRACE_ERROR`），分散在 13–16 個與本次無關的檔案。這些檔案逾時放寬到 60 秒、單程序重跑 392 passed、1 skipped、0 failed。本次新增的 `slotUsage.test.ts`（33 個）在全套中全過。
    - web vitest 98 個檔案、1162 passed；admin、web typecheck 通過；`contract:check` 一致。
    - stack e2e 三支（`slot-usage`、`a11y`、`schedule-flow`）在最終程式碼重新 build 後再跑一次，36 passed。
  - 重新對齊 main（效能第五輪合併後的 `72d0f933`；無新 migration、之後 main 只多一個部署紀錄 commit、只有 README／DESIGN 文字衝突）後：
    - 完整 stack 套件 134 passed、0 failed（約 9.7 分鐘，含 `slot-usage.spec.ts` 4 個與 a11y 的 `tab=usage`）。
    - 後端相關檔（場次三個、`test_geo_sync`、`test_admissions_area`、`test_admissions_estimation`）191 passed；admin 的 `slotUsage`、`areaMap` 等相關檔 116 passed、web 的 `slot-lookup-purpose`、`gzip-boundaries` 70 passed；admin、web typecheck 與 `contract:check` 通過。
    - 後端全套未在對齊後重跑：main 新增的變更只動 `estimation.py`、`geo/sync.py`，與本分支沒有重疊檔案。

## 2026-10-13 效能第五輪：後台按需載入與地圖換色、代理壓縮 JSON、後端事件迴圈（`feature/perf-20261013`）

使用者要「優化專案的效能」。官網、後台、後端分三路盤點，每一項先量再決定做不做；外觀不變。規則與「量過不改」的清單寫在 DESIGN.md 最上方一節。量測在本機 stack（真 API＋隔離測試庫＋production build），腳本放在 session 暫存，不進版控。

- **後端**
  - 可能範圍（`estimation.rate_range`）加 `lru_cache`。一次區域分析要算幾百個里，同一次請求的 prior 相同；300 次呼叫只有 21 種組合，107 ms → 8 ms。這段原本全在 event loop 上，而正式站 API 只有一個 worker。
  - 門牌同步：下載中的 CSV 收滿 5,000 行交給執行緒解析（本機檔案本來就這樣做）。幼兒園名單的 JSON 解析與篩選也丟執行緒。
    - 20 萬行實測：event loop 延遲 p99 101 → 11 ms；總耗時多約 10%。
    - 全市約 129 萬行，原本每月同步時會斷斷續續卡住官網的預約與內容請求約一分鐘。
    - `test_download_cut_off_midway_keeps_active_version` 把分塊調成 3 行，維持「斷線前已寫進半個批次」的情境。
- **官網代理**：JSON 回應對收 gzip 的客戶端壓縮（`createJsonGzip`）。
  - 1 KB 以下、HEAD、304、非 JSON 不動；CSV 匯出與素材照舊串流；里界 GeoJSON 照舊走依 ETag 快取的那支。
  - 訪視明細一頁 50 筆（測試資料）72 KB → 3.8 KB。
  - `gzip-boundaries.spec.ts` 原本「其他路徑不壓縮」那組改成新的行為，另補分塊傳輸、422、小檔、不收 gzip、304、非 JSON、HEAD、斷線 502、不快取、壓縮失敗退回原樣。
- **官網**
  - `/about` 的 motion 改在 `.then` 裡解構，打包才 tree-shake 得掉：chunk 135 → 69 KB（brotli 40 → 22 KB）。回傳型別要標 `AboutPopupDeps`，讓 TS 推導整個 motion 的型別會使 `server/api/public-site.get.ts` 跳 TS2321。
  - SSR HTML 壓縮改用非同步 zlib，brotli／gzip 移到 libuv 執行緒。
- **後台**
  - 總覽：招生資料表單（RecordDialog 連同日期、下拉元件）改成確認標記到場那一刻才下載。總覽在入口之外的 JS（gzip）70 → 12 KB。
  - 招生入學：訪視明細、統計分析兩個分頁另切 chunk，預設的漏斗看板在入口之外 166 → 101 KB（gzip）。
  - 新 `composables/lazyComponent.ts`：載入失敗比照換頁，整頁重載一次。`reloadAfterChunkError` 搬到 `router/chunkReload.ts`，`router/index.ts` 照舊匯出。
  - RecordDialog 的 open watcher 改成 immediate（掛上時已打開也帶入資料）。
  - rolldown `codeSplitting.groups`：Vue／Vue Router／Pinia 一個 chunk、`src/api/labels.ts` 一個 chunk。改標籤只讓 17 KB（gzip）的 labels 失效，不再連 Vue 一起重抓；入口總量不變（167 KB gzip）。
  - 區域分析地圖：資料重讀、換半徑、換著色只換 893 個里圖形的 class，不重建圖層。
    - 真 Leaflet、4 倍 CPU 降速，切換著色 360–750 ms → 56–96 ms；三種模式的著色分布與改前相同。
    - 里界換了、手機／桌機版面切換才重建。
- **量過、不改**（詳見 DESIGN.md）：
  - 每頁重複的阻塞樣式表：限速手機換成空檔，LCP /about 2380 vs 2408 ms、首頁 1584 vs 1576 ms，誤差內。
  - 字型其餘分片樣式表降優先權：LCP 不變。
  - 站內換頁不會重抓 `/api/published-site`。
  - 消息進度條每 50 ms 更新：profile 看不到成本。
  - 校區座標快取、招生機會預先篩里、頁首徽章輕量端點：差距在 10 ms 內。
- **驗證**（本機 Node 22.22、PostgreSQL 16）：
  - web：`nuxt typecheck` 通過；vitest 97 檔 1170 項通過；production build 通過。
  - admin：`vue-tsc -b` 通過；vitest 154 檔 2306 過、1 略過；build 通過。
  - backend：改到的測試（estimation、deposit_pace 49 項；geo sync／kindergartens／doorplates／loop／population 235 項）通過；全套 2578 passed（獨立測試庫，41 分鐘）。
  - stack e2e（本機沒有 Google Chrome，用 `/opt/pw-browsers/chromium`；暫用設定放 `output/`，不進版控）：
    - 全套 122 過、1 敗、6 未執行。失敗的是 `exports.spec` 的訪視明細下載：Chromium 給的檔名是 `download`，和 10-13 招生機會地圖那輪記錄的一樣。後台的 CSV 下載是瀏覽器端 Blob＋`a.download`，檔名由前端決定、和代理無關；檔名之前的 BOM、CRLF 檢查都通過。同一檔是 serial，後面 6 支跟著沒跑。
    - 總覽改成「到場成功後才掛表單」之後重 build，補跑 `visit-complete-early`、`roles`、`keyboard`、`sidebar-collapse`、`admissions-area`、`admissions-flow`：29 過。`exports.spec` 其餘會下載的 4 支同樣卡在 Chromium 檔名；兩支版面測試通過。
    - CI（Google Chrome）的 E2E 全綠，含 `exports.spec`。
  - `contract:check` 一致（沒有 API 變更）。
  - 瀏覽器實測（本機 Chromium）：
    - `/about` 新舊兩版捲過整頁，動畫中間狀態與最終狀態相同、沒有錯誤。
    - 後台總覽、招生入學三個分頁、區域分析地圖依序打開，各自只在需要時下載對應 chunk、沒有錯誤。
    - SSR HTML 的 br／gzip／不壓三種回應解開後與原文相同。
- **未驗證**：Safari／iOS 實機；正式站（Railway）上的實際延遲；真實家長資料的 JSON 壓縮比（測試資料重複度高，壓縮比偏樂觀）。

## 2026-10-13 招生機會地圖（`claude/amazing-cannon-0cqnpc`）

使用者要「令人驚艷、不是 AI」的功能，從四個方案選了招生機會地圖。重開區域分析 10-08 延後的「人口與機會判讀」（飽和度仍不做）。規格 `docs/specs/2026-10-13-admissions-opportunity-design.md`，規則見 DESIGN.md 最上方一節。

- **資料**：內政部戶政司 ODRP014 各里單一年齡人口，每月一版。
  - 併進既有的公開資料同步，成為第三種資料 `population`；新表 `geo_village_population`。
  - migration `f3c8a2d47b19` 只新增表，並把 `geo_dataset_status` 的 dataset 約束放寬成多收 `population`，不改資料。
  - 115 年 9 月版高雄市 893 里的代碼與名稱，和里界檔 100% 對得上。
  - 驗證不過就不換版：月份不一致、數字不是整數、少於 850 里、代碼重複。
  - 下載帶 `COUNTY=高雄市`：一頁、約 4.4MB。解析時就只留高雄的列與 0–6 歲欄位，真實 115-09 資料本機解析峰值約 22MB、0.4 秒（第一版抓全國四頁、整頁解析，峰值約 117MB）。
  - CLI `geo-sync` 新增 `--population-file`（可給多頁），正式站連不到內政部時用。
- **API**：`GET /admin/admissions/area/opportunity`。
  - 參數：校區、入學學年學期、半徑 1／3／6 公里。
  - 回應：本校半徑內各里的 2–5 歲孩子數、0–1 歲孩子數、參觀率、照附近應有的參觀人數與判讀。
  - 判讀：Poisson 單尾檢定 p ≤ 0.10，判「明顯偏少／差不多／比附近多」；附近參觀不到 10 位不判斷。
  - `/area` 的 `data_status` 多帶人口月份。
- **後台**（招生入學 → 統計分析 → 區域分析）：
  - 地圖圖例上方三段切換「參觀人數／2–5 歲孩子／招生機會」。
  - 招生機會模式：明顯偏少用新 token `--area-chance`（玫瑰色）。
  - 地圖下新增「招生機會（本校 N 公里內）」：一句總結（幾個里、多少孩子、參觀率、明顯偏少的里合計少了約幾位），加上各里排行。
  - 排行先列 10 個里，可展開全部，CSV 一律匯出全部。`StatsDimensionTable` 因此多了 `intro` 插槽與 `collapsedRows`。
  - 狀態列多一段「各里人口 115 年 9 月」。
- **驗證**（Node 22.22、本機 PostgreSQL 16；測試庫 `ivy_website_opportunity_test`）：
  - 後端新測試：招生機會 API 19、人口解析與同步 28、Poisson 4（含參數化共 7）。既有的 geo／area 測試同時跑過。
  - 後端全套 2561 passed（約 40 分鐘）。這輪跑在「只抓高雄、解析時就篩」那次修改之前；修改後，改到的 geo、area、estimation、opportunity 測試另跑 241 passed。
  - admin：vitest 2291 passed、1 skipped、1 failed。失敗的 `ux20260928F`（日期字串「9月29日 星期二」多一個空格）在改動前的 `a5d790c` 也一樣失敗：這台機器的 Node 是 22.22，`.nvmrc` 指定 22.23，兩者的 ICU 日期格式不同，和本次無關。
  - admin typecheck 通過；web typecheck 通過、unit 1152 passed。
  - `contract:check` 一致；deploy tests 22 OK。
  - stack e2e `admissions-area` 9 passed，含新加的兩支。本機沒有 Google Chrome，用 `/opt/pw-browsers/chromium` 跑（暫用設定放在 `output/`，不進版控）。
  - stack e2e 全套 119 passed、2 failed，兩支都和本次無關：
    - `roles.spec` 接待人員那支：整套連跑時撞到「這個網路近一小時送出的預約次數過多」限流，單獨重跑會過。
    - `exports.spec` 訪視明細下載：Chromium 給的檔名是 `download`，單獨跑也一樣。本次沒動明細匯出的程式與 API，推測是 Chromium 與 Chrome 的下載差異，以 CI 的 Chrome 結果為準。
  - 截圖在 `output/playwright/admissions-opportunity-*.png`（gitignore）。另用攔截 API 的方式，看過有判讀結果時的地圖配色與表格。
  - 合入 origin/main `00428c2`（PR #33）之後重跑：
    - 後端 geo 與招生測試 876 passed，alembic 單一 head `f3c8a2d47b19`。
    - admin vitest 2304 passed、1 skipped，typecheck 通過。上面那支 ICU 日期測試已由 main 的 `046eb85` 修好。
    - web typecheck 通過、unit 1157 passed；`contract:check` 一致。
    - stack `admissions-area`、`admissions-flow`、`booking-stats`、`roles` 共 20 passed。
- **未驗證**：
  - 正式站能不能連到內政部 API：門牌那邊被擋過境外 IP，連不到時照 `deploy/README.md` 的手動退路匯入。
  - 真實參觀資料下的判讀分布：正式站目前是測試資料，多半會寫「附近參觀還不到 10 位，先不判斷」。
  - 沒有在正式站登入實測；Safari／iOS 實機。
- **上線**：10-13 由 PR #34 併入 main（`58ec755`），main run 38352283382 全綠並部署到正式站，migration `f3c8a2d47b19` 隨 API 啟動套用。正式站各里人口有沒有自動抓到還沒確認，紀錄與查法見 `deploy/README.md` 10-13「招生機會地圖」。

## 2026-10-13 10-12～10-13 改動審查出的一批 bug（`claude/affectionate-maxwell-uten3y`，PR #33）

審查 `c91d939..60332d8` 找到的問題一次修掉。（同一輪找到的 `about-voices-preview.spec.ts` 偶發失敗，main 已在 `a5d790c` 另外修好，以 main 的版本為準。）

- **後台改 Email 時舊家長連結作廢**：補登或送單時 Email 打錯，連結已寄到陌生人信箱；改正後那條連結仍看得到電話、孩子資料，也能取消或改期。原本的 Email 有值又被改掉時：會寄變更信就換發新連結（新信箱收到的是新的），否則只撤銷，園方要給家長時在「家長管理連結」重新產生。原本沒有 Email 的不動。規格 `docs/specs/2026-10-12-admin-batch-design.md` 3.1 第 7 點補記；回應多 `access_link_reset`（契約已重產，沒有 migration）。
- **標記已到場**：建立招生訪視前在鎖內重讀家長資料，同事同時改好電話時不再用舊值建。
- **消息活動時間**：不再收全形數字與結尾換行（`0645aad` 漏的 `_TIME_RE`）。
- **招生地址解析**：「12之3之4號」不再被當成 3 之 4 號；「100巷，5號」「100巷(近公園)5號」這種巷弄後夾字的不再對到街上同號的別戶（巷弄讀前面乾淨的編號，號不拿去比對）。門牌來源一頁沒檔案、一頁 HTTP 錯誤時說「找不到下載檔」。
- **後台登入**：別的分頁換了帳號後在這頁按登出，再按上一頁不會變成對方（`9ac5fbf` 只擋了被動登出）；被迫登出後換另一個人登入，不帶上一位沒送出的聯絡紀錄草稿與頁首數字。
- **後台表單**：改家長電話認得 en dash 等連字號（同後端與官網表單）；存檔後快照用後端存下的內容，不再因為去掉前後空白一直顯示「1 處修改」；機構社群發布摘要分得出「沿用官網內建」與「不顯示」，恢復內建不寫成「刪除」；社群網址與主選單外部連結先擋看不見的字元、主機前的 `@`、主機裡的 `%`。
- **後台側欄與總覽**：圖示欄最上面按 ↑ 回到搜尋鈕；總覽日期不隨瀏覽器（ICU 版本）多一個空白。
- **官網預覽**：最新消息預覽點校區篩選不再丟掉預覽參數，近期活動跟著預覽日期；關於頁換片動畫播到一半影片被刪少時，預覽不再整頁畫不出來。
- 驗證：
  - 合入 main 之後：admin vitest 154 檔 2279 過、typecheck 過；web vitest 97 檔 1157 過、typecheck 過；`contract:check` 一致。
  - 後端改到的測試檔（預約修改、消息、地址、門牌同步、比對）本機 PostgreSQL 全過；新加的測試拿掉修正會失敗。

## 2026-10-13 參觀預約統計搬到招生入學（`feature/booking-stats-move-20261013`，10-13 已部署 main `a5d790cf`）

使用者要把成效統計的「各校預約」與「預約孩子的班別」整合到招生入學的統計分析，成效統計只留官網瀏覽與速度。規則寫在 DESIGN.md 最上方一節。

- **招生入學 → 統計分析 → 參觀預約**（`?tab=stats&sub=booking`，最後一個子分頁）：五校比較、預約結果、預約流程、每日變化、預約孩子的班別、依來源、預約鈕點擊都搬過來，口徑與 API 不變。校區跟頁首；入學學年學期在這個子分頁停用，期間在子分頁裡選。
- **成效統計**只剩官網瀏覽與速度，沒有頁籤。
- 參觀預約的 CSV 檔名改 `招生統計-參觀預約-…`。
- 新元件 `admin/src/components/analytics/BookingStatsPane.vue`（從 AnalyticsView 搬出），`StatsTab` 讓參觀預約不受招生統計讀取狀態影響。
- 連帶影響：editor、readonly 帳號看不到參觀預約的數字（招生入學沒開給這兩種角色）；招生開關關閉時也看不到。
- 測試：單元測試改測新元件；stack e2e 新增 `booking-stats.spec.ts`（1440／390 面板、停用條件、分校管理者、成效統計只剩瀏覽），鍵盤溢出與 axe 清單加上新子分頁與 `/analytics`。

## 2026-10-13 後台側欄可以收合（`feature/admin-layout-20261013`）

使用者在 MacBook Air（螢幕 1470px）看正式後台，右邊被切掉一截。查證不是版面問題：同一頁 1568px 寬也沒有橫向捲動（`scrollWidth`＝`clientWidth`），是 Chrome 視窗比螢幕寬約 100px，右側跑出螢幕外。把視窗調回螢幕大小就好（選單「視窗 → 填滿」或按住 Option 點綠色按鈕），程式沒改。

同一輪使用者要側欄可以收合，做法比照園務系統：

- 收合鈕在品牌列右邊。按了收成 64px 圖示欄，再按展開。
- 收合狀態記在瀏覽器裡（`ivy-admin-sidebar-collapsed`）。
- 圖示欄不畫分組標題，所有項目都列出來，分組之間用細線隔開。
- 名稱用浮動提示顯示，滑鼠滑過或鍵盤停到都會出現。連結裡仍保留名稱給報讀器。
- 搜尋框換成搜尋鈕。按它或 ⌘K 會先展開側欄，再把焦點放進搜尋框。
- 帳號區只留頭像與登出。
- 手機抽屜不變。
- 驗證：
  - admin vitest 154 檔 2261 過，typecheck／build 過。
  - stack 共 48 條全過：新的 `sidebar-collapse.spec.ts`，加上 a11y、keyboard、roles、visual。後台 4 張視覺基準已更新（品牌列多了收合鈕）。

## 2026-10-12 後台與官網內容一批補強（`feature/admin-batch-20261012`）

使用者從 10-12 盤點挑出第 2、4、5、6、7、8 項，加上收尾技術債。規格 `docs/specs/2026-10-12-admin-batch-design.md`，計畫 `docs/superpowers/plans/2026-10-12-admin-batch.md`，分 A–D 四階段，每階段跑完整閘門。已合入 origin/main `fb34d3a1`。

- **LINE 通知**：案件連結加 `?openExternalBrowser=1`，在 LINE 裡點開改用手機預設瀏覽器（Google 登入不再被擋）。Email 不變。
- **預約明細「修改」家長資料**（稱呼、手機、Email、孩子姓名與生日）：
  - 與家長修改連結共用版本號，兩邊同時改，後送的一方 409。
  - 歷程與稽核只記欄位名。Email 改成新值、案件仍是預約成立且場次未開始時，才寄變更通知到新信箱。
  - 招生訪視那欄若還是當初帶過去的值，就一起改；招生端另外改過的不動，並提示。已註冊且年級鎖定的不改年級。
- **「時間已過、還沒標記」可以一次勾多筆標記沒來。**
- **聯絡片語**：總管理者在「系統 › 聯絡片語」維護一份，五校共用。案件明細與招生記錄聯絡的輸入框上方點一下帶入，手機一列橫向捲動。新表 `contact_phrase_sets`（migration `ad783510900a` 只新增表與 6 句預設，不需先備份）。
- **全站設定**：
  - 加「各頁搜尋與分享」：入學、關於、特色教學、環境、消息、30 週年、隱私權七頁的搜尋標題、描述、分享圖。舊的入學頁兩欄退役，由 public_view 與存檔前驗證自動搬進新結構，正式站已發布的值不會不見。
  - 加「機構社群」清單：只收 https，官網再驗一次。
- **家長分享影片**改由各校「五校介紹」管理（最多 4 支，留空沿用內建、清空就不放）。關於頁改成五校輪流取。
- **常春藤環境頁前三章開放編輯**：
  - 新 kind `environment_page`，文字與照片可改；便條位置、太陽弧、結尾三張卡、餐點書連結留在程式。上限用 `page-copy-stress.cjs /environment` 實測，首屏大標每行 9 字、第四章標題每行 10 字。
  - 圓體 700／800 補常用字分片：800 只補前 3,000 字，全補 16.8 MB 超過 15 MB。字型目錄 8.2 → 14 MB。後台環境頁欄位提示「這幾個字會用系統字顯示」。
- **即時預覽補洞**：
  - 校園探索有預覽欄，會切到該校分頁。
  - 消息列表頁、關於頁的家長怎麼說可預覽。
  - 環境頁預覽換內容後會重畫手繪線條。
- **收尾**：
  - 拿掉 `?copy=` 比稿參數、官網與後端沒人讀的欄位（`indexing_enabled`、`hero_focus` 等）。
  - 內容 fixture 只留 `web/server/data/site-fixture.json`。`api.Dockerfile` 改複製這份到原路徑；CD 快照拿掉 `content/`。初始化從 17 筆變 22 筆，多四校的校園探索與環境頁。
  - 兩支跨日會紅的測試修好。
  - 別的分頁換了帳號時不再自動以新帳號登回原頁，按上一頁也一樣。
  - 預覽標頭路徑不分大小寫。
  - 列表裡提早完成的案件寫「提早到場」，並依到場日分組。
  - 驗收表與頁首收合說明已更新。
- **招生區域分析延後項目全數處理**（`docs/superpowers/plans/2026-10-08-admissions-area-followups.md` 逐條標註），依 D0 裁定不做的除外：
  - 地址解析：認得中文數字的號、之號與巷，例如二十之一號、一百零八巷。
  - 匯入：欄寬與座標不合的列略過並計數。
  - 比對與同步：nearby 改用索引，轉址只跟 https，年度頁出錯退回前一年。`_exclusive` 在取消時也會釋放鎖。
  - 里界 GeoJSON 由官網代理 gzip，約 600 KB → 130 KB。
  - 後台：999 m 顯示錯誤、地圖監聽沒解除、無障礙標籤等一併修好。
- **驗證**（10-13 最後一輪，HEAD `b68628fb`＋本段）：
  - 後端全套 2503 passed、1 skipped。
  - web unit 1152 passed、admin unit 2250 passed／1 skipped，兩邊 typecheck 通過。
  - contract:check、deploy tests 通過。
  - stack e2e 全套 117 passed，案件明細畫面基準已更新：多了片語與「修改」。
  - 整支分支審查找到 1 Important、8 Minor，都已修並補測試。
- **未驗證**：
  - 沒有在正式站登入實測。
  - LINE 外開瀏覽器沒有在真的 LINE 裡點過。
  - 兩分頁換帳號只有單元測試。
  - 正式站 Railway 上殘留的 `WEBSITE_INDEXING_ENABLED` 不擋啟動，可自行刪除。

## 2026-10-12 手機版體驗第四輪（`claude/mobile-experience-optimization-899zoz`，PR #32）

使用者要「優化手機版的體驗」。在 fixture dev server 上用 Playwright 分四區審查：預約流程、內容頁、首頁、30 週年／消息／全站。視口是 390×844、360×780、320×568、844×390，另加 Safari 實際可視高度 375×553、375×667、390×664。每區由一個唯讀審查者實測回報，再逐項重量後修正。只改 `web/`，規則見 DESIGN.md「手機版第四輪審查」。改版前快照在 `versions/before-mobile-r4-20261012-075312/`。

- **預約參觀**
  - 第一步：iPhone Safari 可視高度上，第一屏原本一張選校卡都看不到。手機黏底列只留按鈕，矮螢幕收迎賓區。375×667、390×664 變成一張完整卡；375×553 露出第一張的校名、地址與「可線上預約」。
  - 橫拿：選校卡改細條（下一步 y 1442→1081），月曆與場次上下排。
  - 送出失敗：焦點留在送出鈕，不再往上跳 1800px 以上；提示帶電話。
  - 讀場次留月曆高度：慢網路下版面位移 0.148→0。
  - 320 寬送出摘要不撐出欄外。
  - Email 錯誤字不再寫「確認信會寄到這裡」。
  - 完成頁：修改連結移到填寫內容前面（手機 y 1256→928）；複製失敗時提示並印出網址。
  - 家長修改頁：輸入框 35→54px、觸控 Enter 跳下一欄；320 寬改場次月曆格 31→33px。
- **內容頁**
  - 入學：「查寶貝讀哪一班」落在生日欄。320×568、844×390 原本選完生日答案在畫面外，現在在 247–316／271–312。「學年度」10→12px。
  - 關於：結尾校名緞帶原本都連到首頁的義華，改成點哪校就是哪校。
  - 關於、特色教學、環境、入學、30 週年內文 `text-wrap:pretty`。
  - 特色教學章節索引觸控不留 hover。
- **首頁**
  - 頁尾「五所校園」與緞帶連到 `#campuses`：一般動態下原本標題落在 −193 到 −456，看不到分頁和照片。現在標題在膠囊下方 y=77（橫拿 115，減少動態 174）。
  - 拍立得背面孤字：DOM 用 `text-wrap:pretty`，WebGL 貼圖用 `utils/cjkWrap.ts`。
  - 暫停圓鈕被卡片蓋到時沉到卡片下面。
  - 橫拿五校照片收高。
- **30 週年**
  - 五校卡電話與「地圖 ↗」可點範圍：外觀 17–19px，點擊區補到約 44px。
  - 總覽地圖校名 11→12px、年份 9→11px，補點擊範圍。
  - 非建校年份 2.7→5.9:1；開場按鈕 3.1→6.8:1。
  - 畫紙不比視窗高（橫拿原本 488px／390）；橫拿計數列不黏頂。
  - 從預約鈕離開再返回、直接開 `#anni-cake`，都落在對的段落。原本落在頁尾，或錨點在視窗下方 1739px。
  - 作品燈箱點背景關閉；開場深色蓋層 5 秒保險。
- **404 與全站**
  - 404 五校校名改成連到該校預約頁；橫拿時標題與按鈕回到第一屏。
  - 錯誤頁補 theme-color。
  - SPA 換頁加讀屏播報（NuxtRouteAnnouncer）。
  - 手機選單卡標出目前頁。
- **驗證**（Node 22）
  - `npm --prefix web run typecheck` exit 0。
  - web vitest 86 檔 974 項全過，新增 `tests/mobile-ux-20261012.spec.ts` 40 項。
  - Playwright（fixture＋攔截 API）逐項重量，數字如上。截圖在 `output/playwright/mobile-r4/`（gitignore）。
  - PR #32 第一個 commit 的 CI 綠。
- **沒做**
  - 選單與頁尾主連結改 NuxtLink：會跳過首頁簾幕補捲與特色教學水彩進場，整頁載入只多 50–200ms。
  - 拍立得橫拿縮寬：背面內文只會更高。
  - 其餘列在 DESIGN.md 同節「待業主決定」。
- **未驗證**
  - iOS Safari、LINE 內建瀏覽器實機：`type=date`、實際工具列高度、剪貼簿、`text-wrap:pretty`（iOS 26 起）。
  - 真實 API 延遲；正式站。
  - stack e2e 沒在本機跑。
  - 開場布幕與 H.264 影片：這台 Chromium 不支援，用 VP9 替身。

## 2026-10-12 招生統計：預繳速度與可能範圍（`feature/admissions-deposit-pace-20261012`，10-12 已部署 main `ee62f74b`）

使用者問招生判讀可以再加什麼演算法，選了「預繳速度」與「可能範圍」兩項。規則見 DESIGN.md「招生統計：預繳速度與可能範圍」，規格 `docs/specs/2026-10-12-admissions-deposit-pace-design.md`，計畫 `docs/superpowers/plans/2026-10-12-admissions-deposit-pace.md`。

- **警示**：「本月漏斗轉換下滑」改成「本月預繳比過去慢」、「來源結構失衡」也改看預繳速度：依過去的速度算到今天應有幾筆預繳，實際明顯偏少才報，月初與新來源不再誤報。來源失衡只和同一個 90 天窗口內的其他來源比。
- **統計總覽**：新增「預繳速度」卡（參觀後第 7／14／30／60／90 天累積預繳率）；月比卡多一行應有／實際預繳數。
- **可能範圍**：班別、來源、接待、區域、五校比較的預繳率旁加「可能範圍」（Beta 收縮 80%），CSV 拆下限、上限兩欄。
- **後端**：新增 `admissions/estimation.py`（純標準函式庫）、`admissions/deposit_pace.py`；沒有 migration。
- **口徑**：預繳時間取最後一筆 `deposit_added`（台北日期），之後退出的也算預繳過，補登舊訪視會讓天數偏長；可能範圍的事前平均用全體 (預繳+1)/(參觀+2)。
- **版面**：區域分析三張表的欄寬下限改成 36rem（多了「可能範圍」欄後，1440 時里排行實測 562px，兩欄並排會擠出表框），1440 改成一欄一張表。五校比較在 1280 有資料時要在框內橫捲約 16px，1440 放得下。
- **驗證**（Node 22；後端測試庫 `ivy_website_pace1012_test`、stack 庫 `ivy_website_pace1012_e2e_test`、埠 8796／3796，皆為本機結果）：後端全套 pytest 2012 passed／1 skipped；`contract:check` 一致；admin typecheck、vitest 145 檔 1977 passed／1 skipped、build；web nuxt typecheck、單元測試 934 passed；stack `admissions-flow`＋`admissions-area`＋`exports` 15 passed（含 1440／390 頁面不橫向溢出、預繳速度卡「目前 1 位」）。欄寬改 36rem 後重跑 `areaTab` 單元測試與 `admissions-area` stack，並實量 1440／1280 三張表都不需框內橫捲。預繳速度卡「資料夠」的狀態沒有真實資料，用攔截回應的方式截圖確認 1440／390 版面。
- **合入 origin/main 後重跑**（2026-10-12，合入區域分析後續 `cb26e52b`；README 兩段都留，契約重產後與自動合併一致）：`contract:check` 一致；admin typecheck、build，vitest 全套兩次各有 1／3 個 5 秒逾時（`admissionsView`、`admissionsRecords`，本分支沒改；機器負載 28），單獨重跑 63 passed；web typecheck、單元測試 934 passed；後端全套 2012 passed／2 failed／1 skipped，失敗的 `test_media_job_loop`、`test_media_jobs` 是共用媒體暫存目錄多出檔案（跑到一半筆電睡眠），單獨重跑 47 passed；stack 三支 14 passed。
- **未驗證**：正式站（目前是測試資料，卡片會先顯示「還不到 10 位」、兩個警示暫時不判斷）；真實資料下的誤報率（規格 §15：p ≤ 0.10，完全正常的月份或來源約一成會被報）。

## 2026-10-12 區域分析打開就定位在分校、文案與手機表格小修（`feature/admissions-area-locate-20261012`，10-12 已部署 main `cb26e52b`；正式站連不到高雄市資料平台，門牌 10-12 改以檔案匯入）

使用者看正式站義華的區域分析，要求「優化區域分析、自動把園方地址轉座標、打開時直接定位在分校」，範圍選「定位＋延後清單小修」。規則見 DESIGN.md「招生入學：區域分析」、規格 6.4／9.2／9.3／9.5 的 2026-10-12 段。

- **正式站現況**（10-12 用使用者已登入的瀏覽器看）：門牌與幼兒園公開資料從沒匯入（`WEBSITE_GEO_AUTO_SYNC` 沒開），本校沒座標，地圖框住整個高雄＝嘉義到台東。校址轉座標本來就是自動的（已發布校址在本機比對門牌），卡在資料沒匯入。Postgres volume 1133MB／50GB，開同步的空間條件已滿足。**開同步要使用者在 Railway api 設 `WEBSITE_GEO_AUTO_SYNC=true`**（步驟見 deploy/README.md「公開地理資料同步」）。
- **校址轉座標**：以 115 年 10 月真實門牌（775,772 列）比對，五校已發布校址全部 `exact`。外部地址服務都不採用：國土測繪 API `PERMISSION DENIED`（要申請）、OSM Nominatim 五校都查不到、Google 付費、TGOS 要金鑰。
- **後端**：`campus` 多 `district`（校址文字解析出的行政區，不需要門牌），區域與附近幼兒園兩支 API 都帶；契約重產。沒有 migration。
- **地圖**：視野剛好框住目前的半徑圈（四邊留 24px），換 1／3／6 公里跟著縮放；本校沒座標時框住校址所在的區，連區都不知道才看整個高雄；圖例下寫「本校位置未標示（門牌資料尚未匯入），地圖先顯示三民區。」。
- **文案**：狀態列「門牌資料 115 年 10 月版・幼兒園名單 10/12 更新」；沒匯入時「門牌資料尚未匯入，家長地址暫時對不到里、算不出距離；匯入後自動補上。」；幼兒園清單「幼兒園名單尚未匯入。」。
- **手機表格**（延後清單 C12）：行政區／里排行在 ≤720px 不多「查看明細」那一欄（原本在最右邊只露幾 px），改成 sticky 名稱欄本身是連結（讀屏名稱同按鈕）；連結用原生 button，避免 `el-button` 把每列撐高。
- **驗證**（Node 22，皆本機；機器同時有其他 session 跑測試，磁碟 I/O 滿載）：後端受影響子集（`test_geo_*`、`test_admissions_*`、`test_display_names`、`test_csv_export`、`test_logging_config`）577 passed、1 error——fixture 的 TRUNCATE 在高負載下 statement timeout，單獨重跑那個檔 27 項全過；**後端全套沒跑完**（高負載下每分鐘 2 項，中止），交給 CI。後台 vitest 145 檔 1975 passed／1 skipped，唯一失敗是 `admissionsRecords.test.ts` 一項 5 秒逾時，單獨重跑 38 項全過；`vue-tsc -b` 通過；`contract:check` 一致；stack `admissions-area.spec.ts` 4 項全過（庫 `ivy_website_arealocate1012_e2e_test`、埠 8761／3761）。真底圖目視：專用庫匯入真實門牌與幼兒園＋24 筆示範訪視，1440／390 截圖、切子分頁再切回、換 1／3／6 公里、沒門牌時框住三民區、手機點里名跳明細帶 `area`，console 沒有錯誤。
- **沒做**：里界 GeoJSON 壓縮——正式站實測 605KB 未壓縮，但後端加 gzip 沒用（web 同源代理的上游 fetch 會解壓），要在代理那層做、會影響所有 API，另開一件。

## 2026-10-12 參觀案件可以提早完成參觀（`feature/visit-complete-early-20261012`，10-12 已部署 main `f09ad269`）

使用者要一顆鈕，讓比預約早來的家長也能標記已到場；看完設計選「照設計做」。規則見 DESIGN.md「提早完成參觀」。

- **後台**：案件頁首（明細與右側預覽）在場次還沒開始時多一顆淺色「家長提早到了」，按下先確認、寫出原本約的時間；之後的流程（建立招生訪視、接著開招生資料表單）同「家長到了」。提示改成「場次開始後才能標記未到場…」。時間線把提早的到場寫成「提早標記已到場」，操作紀錄新增同名動作。
- **API**：新增 `POST /admin/visit-requests/{id}/complete-early`（`booking.handle`）。約今天的保留場次；約之後日子的不再掛場次、釋出那一場的名額，招生訪視參觀日期是今天，原場次留在歷程。場次已開始才按就是一般的標記已到場。`/complete` 照舊要等場次開始。沒有 migration。
- **驗證**（Node 22；後端測試庫 `ivy_website_test_early1012`、stack 庫 `ivy_website_e2e_early1012_test`、埠 8751／3751）：後端全套 pytest 1704 passed、1 skipped（新檔 `test_visit_complete_early.py` 8 項）；後台 typecheck 通過，vitest 全套 1862 passed、2 failed（`admissionsRecords.test.ts` 兩項在全套負載下逾時，單獨重跑連同相關 4 檔 88 項全過）；`contract:check` 一致；官網 typecheck、`test:website` 933 passed；stack e2e 新增 `visit-complete-early.spec.ts`（桌機流程含名額釋出、手機 390 按鈕 44px 不橫捲）通過，`visual` 案件明細基準因頁首多一顆按鈕重拍（差異 6%，只有頁首按鈕與提示、下方內容下移）。
- **未驗證**：正式站；iOS Safari 實機；跨午夜或場次剛開始那一刻按下（後端以鎖內判斷為準，有測試）。

## 2026-10-08 招生入學區域分析（`feature/admissions-area-20261008`，10-12 已部署 main `c7cbe1bc`；自動同步仍關）

使用者要求把園務「統計分析 → 區域分析」搬一部分過來。**使用者 10-08 裁定**：做里別來源統計、里界地圖、附近幼兒園、來源距離分布；精度到里即可、**不做地址分析同意勾選**（所以家長地址不送任何外部服務）、園所只用公開資料、地圖用 Leaflet＋國土測繪底圖。規格 `docs/specs/2026-10-08-admissions-area-design.md`，計畫 `docs/superpowers/plans/2026-10-08-admissions-area*.md`，規則見 DESIGN.md「招生入學：區域分析」，轉移契約記在 `contracts/ivy-recruitment/README.md` 第 18 點。

- **後端**：新子套件 `backend/app/admissions/geo/`——地址解析（全形／之號／樓層／舊高雄縣／缺區／外縣市）、TWD97→WGS84 轉換（不加依賴）、門牌 CSV 串流匯入（分批 COPY、批次標記、成功才切換）、幼兒園 JSON 匯入、五級比對（exact／nearby／street／district／unlocated，另有 pending）與校區座標；migration `e7a1c4d9b2f6` 新增 `geo_doorplates`、`geo_kindergartens`、`geo_dataset_status`、`recruitment_visit_geo` 四張表（`recruitment_visits` 不改結構，`district` 改由伺服器依地址填寫）；訪視建立與改地址時同交易比對，匿名化清掉里與距離、保留 `district`；同步由獨立背景迴圈（`workers/geo_loop.py`）與 CLI `python -m app.cli geo-sync` 兩條路，共用 session 級 advisory lock（搶不到就不跑）；新 API `GET /admin/admissions/area`、`/area/kindergartens`、`/area/boundaries`（ETag）；訪視明細新增 `district`／`village`／`geo=no_village` 篩選與 `geo` 回傳欄位；里界 GeoJSON（893 里，約 600KB）隨程式提交。契約重產（`contracts/openapi.json`、`website-api.d.ts`）。
- **後台**：統計分析新增「區域分析」子分頁（狀態列、地圖、附近幼兒園、行政區／里／距離三張表；行政區表與里表每列有「查看明細」）；訪視明細可依區域篩選（網址 `area`）、展開列顯示比對結果；`StatsDimensionTable` 新增可選的按鈕欄；後台 CSP 放行 `https://wmts.nlsc.gov.tw` 圖磚。Leaflet 1.9.4 只在地圖 chunk 動態載入。
- **口徑裁定**：統計以「有地址」為母數（`totals` 另有 `no_address`、`anonymized`）；本校位置未定位時所有訪視的距離一律歸「無距離」；鄰近比對同單雙號優先、號碼差 30 以內；距離分布表沒有「查看明細」。
- **部署注意**：`WEBSITE_GEO_AUTO_SYNC` 所有環境預設關閉；開啟前確認 Railway PG 剩餘空間 ≥ 500MB（門牌一版含索引約 185MB，換版時新舊並存約 370MB）。關著時區域分析顯示「門牌資料尚未匯入」。開啟步驟與手動退路寫在 `deploy/README.md`「公開地理資料同步（招生區域分析）」。本校改址後，已存的距離要等下一次同步（或手動跑 `geo-sync`）才重算。
- **驗證**（Node 22；後端用獨立測試庫 `ivy_website_area1008_test`，皆為本機結果）：A 階段閘 `test_geo_*`＋`test_csv_export` 238 passed、既有六個檔 109 passed、migration 升降升來回；完整 115 年 10 月門牌（775,772 列，略過 544 列）＋kiang 734 所高雄市營業中幼兒園地址比對：exact 708、nearby 11、street 2、district 13，精確＋鄰近 98.0%（門檻 95%），門牌表含索引 185MB。B 階段閘 後端全套 1929 passed、1 skipped，`npm run contract:check` 通過。C 階段：C8 完成時 admin 全套單元測試 1889 passed（其中一個既有的通知逾時測試在機器卡頓時失敗、單獨重跑通過）；stack e2e `admissions-area.spec.ts`＋`admissions-flow.spec.ts` 7 passed（其中 1440／390 兩條會輸出截圖供目視，斷言本身是頁面不橫向溢出、地圖里界路徑存在、沒有失敗提示，390 另斷言地圖 `touch-action`）。**最終整合驗證**（C12，同一台本機、Node 22）：`npm --prefix admin run build` 後 Leaflet 與圖磚網址只在另切的 chunk——`AreaMap-*.js`（7.8KB，與其 css）＋`leaflet-src-*.js`（148.7KB）；含 `wmts.nlsc.gov.tw` 的只有 `AreaMap-*.js`，`index-*.js` 不含，`index.html` 的 modulepreload 也沒有，`AdmissionsView-*.js` 只以動態 `import()` 引用 AreaMap。`npm --prefix admin run typecheck` 結束碼 0；admin 全套單元測試 142 檔、1900 passed、1 skipped（`editorSectionFields.test.ts` 的 `it.runIf` 條件式跳過，非本功能新增）；web 全套單元測試 85 檔、932 passed；`npm run contract:check` 通過（OpenAPI 與型別都一致）。stack e2e（`npm run e2e:build` 後分三次跑，獨立測試庫 `ivy_website_area1008_e2e_test`、埠 8781／3781，跑完已刪庫）：`admissions-area.spec.ts` 4 passed（含 setup）、`admissions-flow.spec.ts` 4 passed、`a11y.spec.ts` 28 passed（含 `/admin/admissions?tab=stats`，多一個子分頁沒有帶進 axe serious／critical 違規）。目視（`output/playwright/admissions-area-1440.png`、`-390.png`，另用臨時量測 spec 取數字，已刪、未提交）：1440 地圖在左（663px）、附近幼兒園清單在右，行政區表與里表同一列各 550px、「查看明細」欄完整在框內，距離分布表在下一列；左營區新上里上最深色；本校金色星號與 3 公里虛線圓看得到；狀態列與圖例沒被截斷。390 地圖約半個螢幕高、右下「移動地圖」鈕，清單在地圖下方，頁首篩選收成摘要鈕；頁面不橫向溢出：`documentElement.scrollWidth`＝`clientWidth`＝390（`body` 也是 390），沒有未被裁切的溢出元素——先前量到的 425 是 Leaflet 內部 SVG（427px、右緣 408px），被 `overflow:hidden` 的 `.leaflet-container` 裁掉，不會讓頁面橫捲。本機構金色（`oklch(0.88 0.14 92)`）與四種園所類型色相比，最接近的是準公共橘，OKLab 距離約 0.28（亮度差 0.26），比公立與私立兩色彼此的 0.13 大；本機構標記另有較大的圓、深金外框與星號，截圖上分得出來。跑 e2e 期間本機進了 Maintenance Sleep（`pmset -g log` 有 66 秒到 17 分鐘不等的睡眠），a11y 重跑四次各有一項剛好跨在睡眠上而逾時（`/admin/visit-requests`、`/admin/visit-requests/{visit}`、`/admin/admissions?tab=records`、`/admin/users`，每次不同頁），另有一次 API 啟動逾時；重跑單項通過，改用 `caffeinate -dimsu` 包住整個 spec 後 28 項一次全過。
- **合入 origin/main 後重跑**（2026-10-12，合入後台工程清理 `41345e1a`；本機結果）：migration `e7a1c4d9b2f6` 改接 `a9e11038c869`，`alembic heads` 單一、降級再升級成功；後端全套 1964 passed／1 skipped；admin 1960 passed／1 skipped；web 934 passed；`contract:check`、admin typecheck 通過；stack e2e **完整套件 107 passed**（專屬庫與 port，含視覺基準與 a11y）。
- **未驗證／未做**：沒有用過真實家長地址（手填錯字與寫法的比對率未知，只有幼兒園地址的 98.0%）；自動找最新月份的頁面解析只用存下來的頁面樣本測過，沒有對線上資料平台實跑同步；Railway PG 剩餘空間未確認、同步在正式環境從未跑過；e2e 的底圖圖磚被攔成透明圖，真底圖與 CSP 放行只在單元測試確認，選做的本機 dev server 真底圖目視沒做、也沒在部署環境看過；沒有手機實機操作；stack e2e 只重跑 `admissions-area`、`admissions-flow`、`a11y` 三個 spec，其餘 spec（含 `visual` 基準）沒重跑；截圖範圍內沒有私立類型的園所，私立色只從圖例與 token 確認、沒在地圖點上目視；目視發現兩處版面觀察、沒改程式：390 的里排行要在框內橫捲後才看得到「查看明細」（按鈕左緣 367px、表框右緣 374px，初始只露 7px，不像行政區表露出一截提示可橫捲），1440 里排行表比行政區排行表低約 23px（里表多一行說明）且距離分布表右側留白；併入園務時 `district` 的口徑要擇一（官網從地址文字解析、只認高雄市 38 區、外縣市留空，園務由 regex 切出「○○區」）。不做人口、飽和度、機會判讀與各校 3／6 km 競爭環。

## 2026-10-08 後台工程清理：刪殘留功能與資料表、素材分頁、一次標完已讀、補三種預約方式 e2e（`chore/admin-cleanup-20261008`，10-09 已部署 main `9e89b8ff`；使用者裁定這次不備份）

使用者 10-08 看完後台盤點，要求先做「工程清理」這一批（預約表單加「預計入學時間」「目前就托狀況」延後），並**裁定連資料表與 FAQ 資料一起刪**。規則見 DESIGN.md「後台工程清理（2026-10-08）」。

- **全部標記已讀一次標完**：新增 `POST /admin/notifications/read-all`（選填 `campus_key`），一條 UPDATE 標完範圍內資料庫裡全部未讀（不只畫面上的 100 則），通知頁改用它；權限同單筆（`booking.manage`），不寫稽核。原本的 `/admin/my-notifications/read-all` 是另一張表（內容審核通知），沒動。
- **刪掉沒人呼叫的 API**：`POST /admin/visit-schedule/{campus}/generate`、`GET /admin/visit-requests/group-counts`、`GET /admin/content-kinds`、`GET／PATCH /admin/site-settings`（連同 `site_settings` 表與 `site_settings.manage` 權限；migration `304dd12e96bc`）。
- **刪掉家長改期申請的殘留**：後台核准／退回 API、通知頁「待核准的改期申請」、總覽待辦與頁首連結、明細的「待核准」階段、`ParentVisitRequestOut.reschedule_pending`、`reschedule_requests` 表（migration `e48a3ccedcd8`）。公開的 `reschedule-request` 仍回 410。
- **刪掉 FAQ 內容類型**：`shared_faq`、`campus_faq` 的註冊、欄位規則、`initialize-content`（現在建立 17 筆）、fixture；資料 migration `a9e11038c869` 依外鍵順序清掉 FAQ 的內容、版本、發布紀錄列、排程、素材引用與通知（`site_releases` 保留）。原本若只刪程式不刪資料，整站還原與排程發布會丟 `CONTENT_KIND_UNKNOWN`。
- **預約文案與五校介紹的舊欄位**：預約文案的 `consent_text`、`banner_*` 三欄與五校介紹的 `intro`、`description`、`fb_note` 改成 `Field(default="", exclude=True)`：舊版本照常可讀可還原、新存的版本不帶、公開輸出剔除（已發布的舊版本也是）、後台載入時丟掉；版本紀錄比對兩邊都先 normalize，不再把它們列成「還原後會改回」。沒有 migration。
- **素材列表在資料庫分頁**：`GET /admin/media` 改回 `{items, total, state_total, page, page_size, tags}`，篩選（校區、種類、標籤、關鍵字、排除失敗）改在資料庫做；中文標籤用 jsonb 比對。素材庫每頁 60 張（頁碼）、選圖器每次 40 張（「載入更多」、關鍵字後端搜尋）；官網草稿預覽逐頁讀完全部素材（某一頁讀不到時保留讀到的頁）。
- **三種預約方式有瀏覽器 e2e**：`tests/stack/booking-modes.spec.ts` 把國際校依序切成 LINE／電話／外部網站，驗聯絡區、主鈕文字與連結、沒有表單、選校清單標籤，最後還原（原本是 paused 且說明為空，還原時補上官網預設的暫停說明句，因為 API 規定 paused 一定要有說明）。驗收 A06／A16 改通過。
- **匯出小修**：stack 測試改用語意定位與共用常數、公式開頭規則對齊後端、跨午夜不再紅；每日數字表頭寫明是什麼次數（畫面與 CSV）；操作紀錄搜尋欄標籤與 `role="status"`；比率空白、伺服器匯出、`taipeiToday` 各收成一份；招生兩支匯出先組好 CSV 再寫稽核；三支匯出 OpenAPI 宣告 `text/csv`；授權說明寫明含地址與父母職業。
- **案件列表與即時預覽的已知限制**：長名字換行時行首不再出現「・」；⌘／Ctrl／中鍵點列空白處開新分頁；家庭階段沒有招生寫入權限時不留空的主動作區；預覽欄高改用實際量到的頂欄、動作列與版面位置（不再被動作列蓋住、捲到底不鑽進頂欄）；讀官網版失敗先等 1.5 秒重試一次；隱私權政策等沒有 id 的段落刪中間一段時，其他段不再被標成不同（依唯一標題對齊）。
- **文件更正**：`operations.md` 的登入稽核、家長通知、背景轉檔、產生時段；驗收表 A01／A04／A05／A06／A13／A16／A25 與「仍未做」清單；DESIGN.md 的改期申請、`group-counts`、通知頁區塊；`deploy/README.md` 與 `page_schemas.py` 的義華年份（業主 10-03 已裁定 1997）；隱私權政策初稿「申請改期」改「改期」（已存的草稿要在後台自己改）。

**上線前（push main＝正式部署，先問使用者）**：
1. 三支 migration 會刪表、刪資料，依 `deploy/CICD.md` 第 68 行**部署前先手動備份正式 DB**（PITR 未開；做法同 `deploy/README.md` 先前在 Postgres volume `ivy-website-backups/` 留 custom-format dump 並用 `pg_restore --list` 核對；`railway ssh` 由本人執行）。
2. 先查正式庫有沒有還沒處理的改期申請，不是 0 筆就先請園方聯絡家長：`SELECT rr.id, vr.campus_key FROM reschedule_requests rr JOIN visit_requests vr ON vr.id = rr.visit_request_id WHERE rr.status = 'pending' AND vr.status = 'confirmed';`
3. **舊映像不能直接回退**（不認得新 revision、FAQ 資料也回不來）：要回退先用新映像跑 `alembic downgrade c4e8a2f61b97`（重建兩張空表），再切舊映像。
4. API 先換新、web 還沒換的幾分鐘，開著的舊後台分頁在素材庫與通知頁會出錯，上線後請同仁重新整理後台。

- **驗證**（Node 22；後端測試庫 `ivy_website_cleanup1008_full_test`）：後端全套 pytest 1695 passed、1 skipped、1 failed（`test_admissions_follow_up_schema` 把 head 寫死成 `c4e8a2f61b97`，補上新三支後該檔 8 passed）；之後只動了素材列表 `page` 上限，`test_media_list_paging` 12 passed。`deploy/check_schema.py` 通過、`deploy/tests` 20 項 OK、`contract:check` 一致。admin typecheck、vitest 138 檔 1854 passed／1 skipped、build 通過（之後改版本紀錄 normalize，相關 10 檔 149 passed＋typecheck）。web typecheck、vitest 85 檔 933 passed、build 通過。admin 改完版本紀錄後再跑全套 138 檔 1855 passed／1 skipped。stack e2e 全套 104 項 103 passed（4.9 分），唯一失敗是 `admissions-follow-up.spec.ts`「甲到期」預期「今天」得到「逾 1 天」：跑在台北 00:12，是這支 spec 既有的台北 00–01 點時間相依（這輪沒動它）；台北 01:08 單獨重跑 `admissions-follow-up.spec.ts`：2 passed。
- **未驗證／未做**：正式站資料（是否有 FAQ 列、未處理的改期申請）；iOS Safari 與實機；預約表單兩題（延後）。已知小限制：最新 100 則都已讀但更早還有未讀時「全部標記已讀」按鈕是停用的；段落對齊在「前面新增一段＋同時改了後面那段的標題」時會配錯（只影響差異摘要）；預覽欄在很矮的視窗仍可能被動作列蓋到一點（`min-height:420px`）。

## 2026-10-07 公開資料不再帶出維護備註 `_todo`、更正兩處分校頁過時文件（`fix/public-todo-strip-20261007`，10-07 已部署 main `471966fc`）

審查舊分支 `feature/website-admin`（落後 main 814 個 commit，三個程式 commit 都是 main 上 `26eb29d7`／`fb74e5ce`／`503ec361` 的舊版）時，查到 main 本身有三處殘留。

- **`_todo` 外洩**：fixture 的 `_todo`（維護者的待辦與來源備註，含 repo 內部路徑 `design/hero-video-restoration-20260922/build.py`）原本會經 `publicCopy` 進 `/api/published-site` 與每頁 SSR payload，共 8 處（`home.hero`、`dayExperience.moments[3]`、五校、`siteMeta.headerPhone`）。`withoutRetiredFields`（`web/app/utils/public-copy.ts`）現在遞迴拿掉任何層級的 `_todo`；fixture 本身不動，後端初始化內容仍讀得到。測試 `web/tests/public-copy.spec.ts` 走正式路徑 `publishedContent`，先確認紅燈再轉綠。
- **`CLAUDE.md`**：「分校內頁才有地圖」「分校頁與預約頁在 900px 以下也收」改成現況（分校頁已拿掉、`/campuses/**` 301 回首頁）。
- **`docs/website-admin/seo-performance.md`**：Google 商家網站連結不再指示設成 `/campuses/<key>`，改先指首頁；`/visit/<key>` 是 noindex，要不要改指預約頁由園方決定。
- 未處理：`docs/website-admin/acceptance.md` A21／A22 的通過證據仍引用已刪除的分校頁測試，要不要補註留給負責驗收紀錄的人。

## 2026-10-06 後台匯出擴充（`feature/admin-exports-20261006`，10-07 已部署 main `6408063d`）

使用者要求：後台除了參觀案件，招生明細、統計、操作紀錄、成效統計也要能匯出。**使用者 10-06 裁定**：招生訪視明細與未預繳名單開放含個資匯出（取代招生規格 3.2「任何含個資的匯出」不做）、沿用「匯出個資」授權 `booking.export`、操作紀錄匯出不另寫稽核。規則見 DESIGN.md「後台匯出擴充（2026-10-06）」。

- **招生訪視明細**（後端產生）：「匯出 CSV」照目前畫面的全部篩選（含追蹤、負責人，不只本頁）；37 欄，欄位同現在的畫面（含來源分類、帶參觀老師、娃娃車、負責人；地址分析同意不進）。**含孩子姓名、電話、地址等個資**：要 `admissions.read`＋校區範圍＋「匯出個資」授權，**每次寫一筆稽核**（`recruitment_visit.export`，只記套用了哪些篩選），上限 1 萬筆（超過回「請縮小篩選範圍」，不截斷）。
- **未預繳名單**（後端產生）：統計分析「未預繳原因」下方名單的「匯出 CSV」，13 欄；授權、稽核（`recruitment_visit.export_no_deposit`）、上限同訪視明細。
- **招生統計表**（前端組、去識別）：統計分頁每張表（含五校比較、月度明細）有「匯出 CSV」；比率沒有值寫空白、計數缺值寫 0；沒有資料的表不顯示按鈕。
- **操作紀錄**：新增「期間」篩選（台北日期、含頭尾、不能選未來日期）；「匯出 CSV」照目前校區、期間、搜尋與「不列登入登出」逐頁讀完（每次 500 筆），超過 5,000 筆不產生檔案、提示縮短期間。人人有「裝置」欄，**只有總部多一欄「IP」**。匯出本身不另寫稽核（紀錄不含家長個資）。
- **成效統計**：五校比較、依來源、預約鈕點擊、預約孩子的班別、每日數字（每日變化與每日瀏覽各一）、網頁速度各有「匯出 CSV」，比率沒有分母寫空白。各頁瀏覽排行清單也有（欄名「頁面」「瀏覽次數」，檔名寫「官網全站」）。預約流程、預約結果統計格不是表格，不匯出。
- **民國月份寫成「115年09月」**：Excel 開 CSV 會把「115.10」當數字轉成 115.1，月份就錯了；畫面仍是 115.09。適用統計表與兩份名單的「月份」欄。
- **共用**：`backend/app/common/csv_export.py`（`safe_cell`、`filename_part`、`csv_attachment`、`roc_month_csv`、`BOM`；參觀案件匯出也改用，輸出不變、仍是串流）與 `admin/src/utils/csv.ts`（`buildCsv`、`downloadCsv`、`downloadServerCsv`、`rocMonthCsv`）；兩邊的公式注入防護同一條規則。新增兩個稽核動作與 13 個 metadata 鍵的中文，`labelCoverage.test.ts` 會讀後端原始碼比對；契約新增兩個匯出端點與操作紀錄的 `created_from`／`created_to`／`limit`。
- **版面**：390px 下訪視明細標題列不再被匯出鈕擠成直排、操作紀錄的期間選擇器不超出篩選卡片（≤720px 的 CSS）；最終審查另抓到 901～1030px（側欄還在、面板只剩約 600px）標題會被擠成兩行，標題列的 `flex-wrap` 改成所有寬度都開、h2 不縮不換行。未預繳名單的匯出鈕旁補「匯出範圍：目前篩選的全部結果（不只本頁）」（`useId()`＋`aria-describedby`）。stack 測試量外框鎖住 960／905／1030、1440、390。
- **最終審查後的修正波**：原始碼裡所有實體 BOM（U+FEFF）改成跳脫寫法（admin `CSV_BOM`、兩個前端測試、後端 `test_visit_attention_export`／`test_display_names`），守門測試改成掃整個原始碼（後端 glob `app`／`tests` 的 `.py`、admin 新增 `noLiteralBom.test.ts` 掃 `src` 的 `.ts`／`.vue`）；成效統計「各頁瀏覽」補匯出；招生統計表匯出失敗補 `notifyError`；後端補「游標＋日期範圍＋limit」合併翻頁測試；訪視明細標題列 901～1030px 修正與未預繳範圍說明（見「版面」）。
- **驗證**（Node 22；單檔結果見下、全套於 2026-10-07 由 controller 跑完回填；後端測試庫 `ivy_website_exports1006_test`）：單檔：後端 `test_csv_export` 33、`test_admissions_download` 28、`test_admissions_booking_link` 14、`test_admissions_stats` 34、`test_operations` 20、`test_audit_client_info` 11、`test_visit_attention_export` 6、`test_security_hardening` 20 passed；admin vitest `csvUtil`＋`statsDimensionCsv`＋`statsTab`＋`compareTable` 67、`admissionsDownload` 10、`auditExport` 18、`analyticsExport` 17（連同 9 個既有相關檔共 10 檔 97）、`labelCoverage`＋`admissionsDownloadLabels` 17 passed，`vue-tsc` 0 錯誤，`contract:check` 一致；stack `exports.spec.ts`（`E2E_DB_NAME=ivy_website_exports1006_e2e_test`、埠 8741／3741）7 passed，真瀏覽器下載、檢查 BOM、CRLF、欄數、公式注入、權限與 1440／390 版面。修正波後的單檔：後端 `test_csv_export`（含 glob 守門）、`test_operations`（含合併翻頁 4 項）、`test_visit_attention_export`、`test_display_names` 共 90 passed；admin vitest `noLiteralBom` 1、`csvUtil` 24、`statsDimensionCsv` 7、`analyticsExport` 19、`admissionsDownload` 11、`auditExport` 18，連同 `traffic`、`noDepositList`、`statsTab`、`compareTable`、`crossUx20261002`、`labelCoverage`、`admissionsDownloadLabels` 共 13 檔 164 passed，`vue-tsc` 0 錯誤；stack `exports.spec.ts` 8 passed（新增 960／905／1030px 版面項）。**全套閘門（2026-10-07）**：後端 pytest 全套 1672 passed、1 skipped（9 分 30 秒）；後台 vitest 全套 117 檔 1470 項全過、`npm run typecheck` 無錯誤；`npm run contract:check` 一致；web 全套 80 檔 829 項全過；stack e2e 全套 81 項全過（2.8 分鐘）。明細在 `docs/website-admin/acceptance.md` 的「後台匯出擴充」。
- **未驗證／未做**：Safari／iOS 實機下載與 Excel 實機開檔；正式資料量（接近 1 萬筆）的匯出時間與記憶體；成效統計各按鈕（含各頁瀏覽）的版面只有單元測試、沒目視；操作紀錄 5,000 筆上限數的是 API 回傳筆數、不是搜尋後的筆數。不做 Excel（.xlsx）。

## 2026-10-06 參觀案件明細時間線（C）與案件列表行程清單（B）（`feature/admin-visit-ux-20261006`，10-07 已部署 main `6408063d`）

使用者看完後台結構層比稿（`design/admin-ux-directions-20261006/`）選 C 與 B，先 C 後 B。規則見 DESIGN.md「案件明細：一條時間線＋一個主動作」「參觀案件：照參觀日排的行程清單」，計畫 `docs/superpowers/plans/2026-10-06-admin-visit-ux.md`，驗收列見 `docs/website-admin/acceptance.md` 同名一節。

- **案件明細（C）**：`VisitDetailView` 拆成 `components/visit/` 的 `VisitCaseHero`、`VisitPrimaryAction`、`VisitCaseTimeline`、`VisitCaseFacts`、`VisitCaseSettings`、`VisitCaseDialogs`，資料層與動作抽到 `composables/useVisitCase.ts`（明細與列表預覽共用）。頁首寫「家長・孩子」與「還有 3 天／結束了 2 小時」（只對預約正常的案件寫、結束後暖黃），依階段只給一顆實心主鈕（家長到了／核准改期／填招生資料／建立招生訪視或重新載入／重新預約），撥號是頁首的文字鈕、桌機也有；聯絡紀錄與案件歷程合成一條時間線、輸入框固定在最上（家庭版面再併入參觀後聯絡與招生事件）；家長資料壓成一張兩欄表（孩子一行寫「姓名，生日」，補登只有生日也列出來）；改場次、家長管理連結收成設定列，取消預約在最底；兩欄 `1fr＋360px`，1100px 以下一欄（頁首 →（家庭：處理區）→ 招生資料 → 時間線 → 家長資料 → 設定列）。承辦人沒有出現（10-06 已拿掉）。
- **參觀案件列表（B）**：頁籤改成接待語意的接下來／時間已過／已到場／已取消／全部（保留第五個「全部」，舊連結與跨狀態搜尋要有落點；網址仍用 `group`，舊連結照對照表落點，預設是接下來）；預設依參觀時間排序並分成「今天／明天／本週／之後」等日期組（台北日期、週一開始，跨年的日期寫年份）；一列是時間＋接待狀態、家長・孩子、校區、電話與動作，列內有淺色「到了／沒來」，已到場的列有「填招生資料」（直接開表單，不帶「已標記已到場」那句；還沒有招生訪視的舊案改為打開案件、頁首有「建立招生訪視」，已匿名化的不開表單）；開著過台北午夜自動重讀；1280 以上點一列在右側開預覽（和明細同一組元件、按鈕一律淺色、時間線只列最新 3 筆、取消在最底），「下一筆」沿這一頁往下。預覽的選取在使用者換頁籤、篩選、搜尋、翻頁時清掉（有打一半的紀錄先問），處理案件造成的重讀則保留；列表列上處理了預覽那一筆，預覽跟著重讀。清單容器 640px 以下（1280 開預覽時約 540px）電話移到家長名字下面，長名字不從中間斷開。手機批次勾選框是 44px 觸控範圍，也不擠掉主連結。
- **後端**：`GET /admin/visit-requests` 加 `view=upcoming|past|arrived|cancelled`（接待頁籤，`status_groups.view_condition`）與 `order=visit_asc|visit_desc`（依場次日期與開始時間，沒有場次排最後），新增 `GET /admin/visit-requests/view-counts`（回 `upcoming`＝接下來件數、`past_unmarked`＝時間已過還沒標記的件數）；匯出與稽核 metadata 一併帶 `view`；舊 `group`、`group-counts` 語意不變。**沒有 migration**（`378f4dbd..HEAD` 的 diff 沒有 `backend/alembic` 檔案），`contracts/openapi.json` 與產生的型別已重新產生。
- **重構順帶**：列表與明細共用的規則只留一份：`opensForm`（標記到場後要不要開招生資料表單）在 `useVisitCase`，`followUpTracked`／`followUpDue` 與台北日期、相對時間、日期分組在 `utils/visitSchedule.ts`，`formatWeekday` 搬進該檔、`labels.ts` re-export。
- **驗證（逐 task，到 HEAD `0e169831`）**：admin vitest 逐檔前景跑，新增或改過的測試檔結果 visitCase 9、visitCaseHero 4、visitCaseTimeline 8、visitCaseLayout 10、visitPrimaryAction 22、visitTimeline 4、visitSchedule 40、visitScheduleList 21、visitListQuery 26、visitPreviewPanel 19、visitGroups 11、visitRequestsBatch 7、listUx 4，其餘掛載明細與列表的既有測試檔（每個 task 約 20–30 檔）逐檔全過；`vue-tsc -b --noEmit` 每個 task 後都無輸出。後端 `test_visit_views.py` 8 passed，相鄰的 13 個後端測試檔逐檔 passed，ruff check 通過，`contract:generate`／`contract:check` 一致（Task 6）。stack（拋棄式庫）：Task 10 修正輪整套 81 passed（2.8 分），其中 a11y 28（含開著預覽面板的 axe）、visual 5（共五張基準，含 setup 一項才是回報的「6 passed」）、新 `visit-schedule.spec.ts` 6（含 1280、1440 預覽面板區塊不被壓扁、捲到最底看得到取消預約）；`visual.spec.ts` 五張基準裡只重拍 `visit-detail` 一張，其餘四張沒變。1280／1440／1100／390 截圖在 `output/admin-visit-ux-20261006/`（gitignored）。
- **最終審查修正波（`c4fcace9` 之後）**：列表「填招生資料」遇到還沒有招生訪視的舊案不再是死路（打開案件，頁首有「建立招生訪視」），已匿名化的不開表單；手機批次勾選框回到 44×44 觸控範圍；個資保存政策頁的「參觀案件」連結改 `/visit-requests?open=1`（預設的「接下來」看不到逾期未結案的預約）；後端補「接下來以台北日期切、不是 UTC 日期」的測試（`test_visit_views.py` 9 passed）；stack spec 衛生（截圖前等動畫、共用 `expectNoHorizontalOverflow`、1100 一欄補「時間線在家長資料上面」、`searchVisitList` 比對 `q` 的值、列的電話縮排改吃時間欄變數）。逐檔 vitest 14 檔 265 項、`vue-tsc` 無輸出、stack 的 visit-schedule／a11y／visual 38 passed（含 setup）與 booking-flow 8 passed。
- **全套閘門結果**：HEAD `0e169831` 上 admin vitest 119 檔 1546 項、後端 pytest 1614 passed 1 skipped（9 分 20 秒）、`contract:check` 一致、stack 81 passed；最終版本 HEAD `3a12f82d` 上 admin vitest 119 檔 1552 項、後端 pytest 1615 passed 1 skipped（10 分 00 秒）、`contract:check` 一致、e2e:build 成功、stack 81 passed（3.1 分鐘）、alembic heads 單一 `c4e8a2f61b97` 無新 migration。
- **沒做／未驗證**：mock 的「修改資料」連結與「兄姊」「（中班）」（後台沒有改家長資料的 API、資料裡也沒有這些欄位）、常駐複製家長連結（網址只在產生當下顯示，資料庫只存 hash）；iOS Safari 與 Android 實機、正式站、真資料量下的跨頁分組（只有單元測試與小量 fixture）、真的開著跨過台北午夜（只有 fake timer 測試）。已知小瑕疵（審查時列為不阻擋）：1440＋批次勾選＋預覽時長名字換行後第二行以「・」開頭；家庭階段帳號沒有 `admissions.write` 時頁首主動作區是空的。待使用者確認：第五個頁籤「全部」。

## 2026-10-06 內容編輯三欄＋即時預覽（方向 D，`feature/admin-editor-preview-20261006`，10-07 已部署 main `6408063d`）

使用者看完後台結構層比稿（`design/admin-ux-directions-20261006/`，A–E）選了 D（`d-editor.html`），並同意改官網的 `/preview`。計畫 `docs/superpowers/plans/2026-10-06-admin-editor-preview.md`，規則見 DESIGN.md「官網後台內容編輯：三欄＋即時預覽」，驗收見 `docs/website-admin/acceptance.md`「內容編輯三欄＋即時預覽」。

- **版面**（`ContentEditor.vue`）：1280 以上、後台與官網同源、這種內容有預覽頁時，改成左段落目錄（152px、黏住）、中表單（420–560px，沒有目錄時 440–640px）、右官網預覽（至少 320px、黏住，高度扣掉黏底動作列）。目錄一律移到左側（原本 1280 以上在表單右側），和官網不同的段落旁邊打一個小點（報讀「（和官網不同）」）。五校介紹新增「基本資料／封面照片與建築線稿／社群」三段目錄；最新消息、孩子的一天、關於、特色教學、入學、隱私權政策各段落都標了它編輯哪些欄位。1280 以下與校園探索（寬版編輯器）沒有預覽欄，維持原版面與「存草稿並預覽 ↗」。
- **動作列與發布**：動作列直接寫「草稿有 N 處修改：欄位A、欄位B」（和官網目前那一版比，最多列 4 個，其餘「…」），所以載入時就先讀一次官網那一版當基準；還在讀時不寫和官網比的結果（沒修改顯示原本說明、有修改只寫「有未儲存的修改。」，不閃「沒有修改」→「N 處」）。從沒發布過依角色寫「還沒發布過，發布後／送審核准後家長才會看到這份內容。」；讀不到官網版退回「改了 N 個欄位：…」（和上次儲存比）。發布確認框只寫欄位名（「和官網目前的內容相比，會更新 2 個欄位：A、B。發布後家長立刻看到。」），不再列改前→改後；核准並發布照舊列完整差異；讀不到官網版時退回舊差異框。
- **即時預覽（後台）**：右欄是同源 iframe `/preview?embed=1&live=1&page=…`（`sandbox="allow-scripts allow-same-origin"`），上方切預覽哪裡（對照表 `previewTargets.ts`）與桌機／手機（預設手機，記在這台瀏覽器；桌機的虛擬視窗高度最多 900）。`useLivePreview.ts` 等預覽頁回 ready 後，把還沒存的表單 debounce 300ms 以 postMessage 傳進去（協定 v1，`previewProtocol.ts`），預覽接上（live）之後換預覽分頁只送訊息、不重新載入；還沒接上時換分頁照舊換網址。預覽以「最後一次載入完成的校區」為準：有未存修改換校、「放棄修改？」確認框還開著時，不會把上一校的內容標成下一校。狀態字：「正在載入預覽…」「預覽的是還沒存的修改」「預覽的是上次儲存的草稿」（20 秒沒回；從沒存過寫「預覽的是官網目前的內容」）「草稿太大，預覽沒有更新」「預覽畫不出這個修改」，沒登入蓋一層「重新載入預覽」。
- **官網（`web/`）**：`app/utils/preview-live.ts`（訊息格式與驗證）、`preview-highlight.ts`（用改到的文字找位置框起來，回報 `applied.hit` ∈ `text｜block｜none｜failed`；只捲預覽視窗，頂端留白用頁首實際高度，固定頁首與 fixed 目標不捲、sticky 的區塊照捲；框整塊時頁首底下要露出 min(區塊高, 可用視窗高的一半) 才算看得到，只露幾 px 會捲）、`pages/preview.vue` 即時模式（點連結不換頁，路由守衛也擋掉官網元件自己的 `navigateTo`，離不開 `/preview`；首頁五校「預約參觀」的 `onBookingClick` 尊重前面 handler 的 `preventDefault`，公開站行為不變）。即時預覽裡首頁五校會暫停自動輪播，切到被改的那一校後不會自己轉走。後台 CSP 明寫 `frame-src 'self'`；`/preview` 維持 `frame-ancestors 'self'`、`X-Frame-Options: SAMEORIGIN`、no-store、noindex。草稿不進網址、storage、cookie、快取、SSR、telemetry。沒動 backend、contracts、API。
- **驗證**（Node 22.23.2）：逐 Task 都先寫失敗測試再實作，審查後的修正輪也補測試。最終閘門（HEAD b9529dcd）：admin vitest 120 檔 1530 項（1 skipped）、web typecheck 0 WARN 與 test 85 檔 930 項、contract:check 一致、stack 87 passed（編輯器即時預覽、內容流、隱私、無障礙、鍵盤、角色、視覺基準）。五校介紹基準已更新。逐項驗收見 acceptance.md。
- **限制**：本機 `npm run dev`（後台 5173、官網 3000 不同源）看不到預覽欄，要看用 `npm run e2e:build` 的同源建置；「改哪格亮哪格」對圖片、焦點、經過轉換的文字只框整塊；官網版讀取失敗不重試（動作列退回和上次儲存比）；桌機預覽縮到約三成看不清字（預設手機）；頁面沒捲動時預覽欄下緣被黏底動作列蓋 30–105px、捲到底時頂端被頂欄蓋約 24px；隱私權政策刪掉中間一段時，後面各段會被標成「和官網不同」（用序號比對）；五校介紹沒有「預約頁」預覽分頁（`/preview?page=visit` 只畫個資說明，沒有預約表單）。
- **未驗證**：Safari／iOS 實機、正式站（同源 iframe、CSP `frame-src` 與 Railway 上的實際行為）、手機頁首選單展開時的框選（只有單元測試）、草稿太大與 20 秒逾時的真瀏覽器路徑（只有 jsdom）。
- **待使用者確認**：發布要不要完全不跳確認框（計畫預設：保留、只寫改了哪些欄位）。合併與部署等指示。

## 2026-10-06 成效統計 UI/UX：三個頁籤、五校表置頂、說明收合（`feature/analytics-ux-20261006`，10-06 已部署 main `3d50e0a1`）

使用者指著正式站 `/admin/analytics` 說「幫我優化這塊的 ui/ux」。沿用 10-06 結構層比稿的 E 方向（`design/admin-ux-directions-20261006/e-analytics.html`）實作，規則見 DESIGN.md「成效統計：三個頁籤與兩欄格線」。

- **頁面**（`AnalyticsView.vue`）：寬度從 720px 放到 1200px；分成「各校預約／官網瀏覽與速度／預約孩子的班別」三個頁籤（`?tab=` 進網址，左右鍵可切）。校區、期間、重新整理只選一次放在頁籤右邊，瀏覽頁籤因後端只接受 7～90 天仍自己選期間。預約頁籤是 3:2 格線：五校比較橫跨整列，左欄預約結果、每日變化，右欄預約流程、依來源、預約鈕點擊；1400px 以下左右等寬，1100px 以下一欄。
- **五校比較**（`BookingOutcomesSection.vue`）改成自己的表：拿掉「預約方式」「取消原因」兩欄（方式寫在校名下面的小字，取消原因看選定校區），到場率畫小條、「樣本較少」改成比率下方小字、「現在」兩欄表頭兩行；有案件權限時這兩欄的數字直接連到該校的案件列表。預約結果 6 格縮成 4 格，「還沒到參觀日」「參觀時間過了還沒標記」併成一句。
- **說明收合**：新元件 `AnalyticsExplainer.vue`（`<details>`「這些數字怎麼算」），五段算法說明與排除規則都收進去；`AnalyticsMeta` 的期間／單位／更新一行保留。瀏覽頁籤拆成瀏覽次數（加「平均每天」）、各頁瀏覽與網頁速度三張面板並排。
- **驗證**（Node 22.23.2）：admin vitest 110 檔 1377 項全過（改 `analyticsFunnel`、`analyticsOutcomes`、`traffic` 三個測試檔對新 DOM 的斷言）、`vue-tsc -b`、`vite build` 通過。本機 stack（測試庫 `ivy_website_analyticsux_test`、API 8751、vite 5351，已關、已刪）用 `output/analytics-ux/seed.cjs` 灌兩校 18 筆案件、點擊與瀏覽，在 390／1280／1440 三個頁籤：橫向溢出 0、axe（WCAG 2.1 A／AA）serious／critical 0、鍵盤右鍵切頁籤焦點跟著走。截圖在 `design/admin-ux-directions-20261006/shots/after-e/`。
- **沒做**：匯出 CSV（mock 有、目前沒有匯出 API）；班別頁籤只換說明收合與寬度上限。未驗證：正式站。

## 2026-10-06 招生：未預繳口徑對齊、逾期看參觀日、拿掉待追蹤分頁（`feature/admissions-nodeposit-20261006`，10-06 已部署 main `0ae1f089`）

使用者問招生入學的「尚未預繳」在什麼情況下會出現。說明後，使用者要求處理兩個落差（訪視明細「預繳：否」和統計對不上、逾期從建檔時間起算），並指著 `/admin/admissions?tab=followups` 說「待追蹤 幫我拿掉」（範圍確認為只拿這個分頁）。規則見 DESIGN.md「招生：未預繳口徑對齊、逾期看參觀日、拿掉待追蹤分頁」。

- **後端**：訪視明細的 `has_deposit=false` 排除已退出的訪視（`records.py`），和統計的未預繳同一批。未預繳的逾 14 天、冷名單（90 天）從 `created_at` 改看 `visit_date`，用台北日期算（`stats.py` 的 `_visit_cutoff`，統計摘要、積壓警示、未預繳明細共用）。積壓警示文案改「參觀超過 14 天仍未預繳…」。API 形狀沒變，`contracts/` 不用重新產生；`contracts/ivy-recruitment/README.md` 補「和園務不同」第 16、17 點。沒有 migration。
- **後台**：拿掉招生入學的「待追蹤」分頁（`FollowUpsTab.vue` 刪除）和分頁標籤上的到期數字。舊連結 `tab=followups` 退回漏斗看板，`fu`、`owner` 從網址清掉。頁首學年學期不再因分頁停用。總覽的「參觀後該聯絡的家長」任務卡也拿掉。`getFollowUps` 等死碼一起刪。記錄聯絡、排下次聯絡的成功訊息不再提「待追蹤」。統計「未預繳原因」下方的說明改成「逾 14 天待追、冷名單＝參觀滿 14、90 天仍未預繳」。後端的 follow-ups API 與總覽鍵保留。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_nodeposit1006_test`，跑完已刪）：
  - 後端：新增 `test_has_deposit_false_excludes_withdrawn`（用 API 做出退預繳、退註冊）、`test_no_deposit_cutoff_uses_taipei_date`（台北午夜前後）。未預繳的合成資料改成建檔時間和參觀日刻意對不上（補登、很早建檔），逾期與冷名單的邊界改成「剛好滿 N 天／差 1 天」。改程式前 6 項失敗，改完通過。整套 pytest 1599 passed、1 skipped。`contract:check` 一致。
  - 後台：拿掉待追蹤分頁的測試改成驗「沒有這個分頁、舊連結退回看板」和「總覽不列任務卡」；`vue-tsc -b` 通過。整套 vitest 在負載 40–90（別的 session 在跑）時有 2 項 5 秒逾時，都在 `admissionsRecords.test.ts`，單獨重跑 34 項全過；其餘 107 檔通過。
  - 官網：829 項與 typecheck 通過（沒有改官網）。
  - stack e2e（`E2E_DB_NAME=ivy_website_nodeposit1006_e2e_test`、埠 8796／3796，跑完已刪庫）：`admissions-follow-up.spec.ts` 改成在預約明細排下次聯絡、記錄聯絡，到期後在訪視明細用「追蹤：已到期」找到那一筆；`admissions-flow`（三個分頁截圖）、`a11y`（拿掉兩個待追蹤網址）、`visit-family-page` 一起跑，共 31 項，第一次有 1 項失敗（下拉的佔位文字擋住點擊，改成點外框），重跑通過。整套 stack 沒跑。
  - 未驗證：正式站實際操作。

## 2026-10-06 總覽改成「今天的行程板」（`design/admin-mockup-20261006`，10-06 已部署 main `8bac33d4`）

使用者看完後台結構層比稿（`design/admin-ux-directions-20261006/`，A–E 五方向）選了 A。規則見 DESIGN.md「官網後台總覽：今天的行程板」。

- **後台**（`DashboardView.vue` 重排）：頁面主體是「今天的參觀」，上午／下午分組，一列一組家庭（時間、家長・孩子、校區、電話連結），場次開始後列內「到了／沒來」，已到場、未到場的整天留在名單上寫狀態；標題旁一句摘要「義華 3 組、明華 1 組，2 組結束了還沒標記」取代原本「今日參觀／到期待追蹤」兩格大數字。右欄「本週五校」小表（已預約、還可約、未開放的給「開放」入口、自選場次的連到該校月曆）取代「校區尚未開放預約」提醒卡（舊版 API 沒有本週表時卡片照舊）。「要處理」改成一列一件（數字、標題、查看），說明段落只留在有子清單或要講後果的項目；常用工作縮成一列文字連結（有案件處理權的人第一個是「補登案件」）。主按鈕、我承辦的案件、30 秒時鐘與換日重讀、背景重讀都不變。
- **後端**（`dashboard_service.py`）：`today_visit_list` 改列今天已確認、已到場、未到場的案件，每筆多 `child_name`、`phone`、`status`（沒有案件讀取權的角色照舊拿空名單）；`today_visits` 跟著算整天。新增 `week_campuses`：今天起七天各校 `booked`（占名額的案件，和月曆已排數一致）、`open`（只有自選場次的校有數字）、`mode`。回傳仍是 dict，OpenAPI 不變。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_mockup1006_unit_test`）：後端新增 `test_dashboard_today_board.py`，碰到總覽 API 的 14 個測試檔 194 passed；`ruff check` 過；`contract:check` 一致。後台新增 `dashboardBoard20261006.test.ts`（摘要句、分組、已到場列、本週表與入口、舊版 API 退回、要處理一列一件、空狀態），更新 6 個舊測試檔對兩格大數字、捲動連結、引導語、待辦可及名稱的斷言；整套 vitest 109 檔 1378 項、`vue-tsc -b` 通過。本機 stack（`ivy_website_board1006_test`、埠 8781／5381，已關、已刪）灌今天已結束／已到場／進行中／稍後四組，總管理者與櫃台在 1440／1280／390 截圖，axe（WCAG 2.1 A／AA）四組 0 項。
- 沒做：B–E 方向（案件列表行程清單、明細時間線、編輯三欄預覽、統計頁籤）等使用者再挑；「第二次來看」標記（mock 有、資料沒有）。
## 2026-10-06 參觀案件拿掉承辦人（`feature/remove-assignee-20261006`，10-06 已部署 main `7706a7a6`）

使用者指著預約明細右側的「承辦人：未指派」說「可以幫我把承辦人這個邏輯拿掉嗎」。規則見 DESIGN.md「參觀案件拿掉承辦人」。

- **後台**：預約明細的承辦人選單與家庭版面「預約承辦」小字、案件列表的承辦人欄／篩選／手機卡片「承辦：」、接待月曆的「承辦：」（只留「電話補登」這類來源）、總覽「我承辦的案件」與「承辦人已停用」待辦、停用帳號的未結案件數提醒都拿掉；`useVisitStaff` 拿掉 `assignableFor`。舊歷程與操作紀錄的承辦人標籤保留。
- **後端**：刪 `PATCH /admin/visit-requests/{id}/assignee`、清單／匯出的 `assignee` 篩選、總覽 `my_open_cases`／`inactive_assignee_open_cases`；明細與月曆不再回 `assigned_staff_id`；補登不再自動指派；招生負責人改成標記到場的人。**資料表欄位保留、沒有 migration**。契約已重新產生。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_test_noassignee`）：
  - 後端：改寫 `test_visit_manual_and_assign`（新增「承辦人已拿掉」回歸測試）、`test_edit_versions`（版本鎖改用下次聯絡）、`test_admissions_follow_up`（負責人＝標記的人，舊承辦人不看）、`test_reception_handling`，刪 `test_dashboard_my_cases.py`；全套 1591 過、1 略過。
  - 後台：`uxRound8Cases` 改成拿掉後的回歸測試（舊書籤不送 assignee、總覽沒有兩區、停用帳號不查件數），其餘 fixture 拿掉欄位；vitest 108 檔 1367 項全過、`vue-tsc -b` 通過；`contract:check` 通過；官網 829 項通過。
  - stack e2e（`E2E_DB_NAME=ivy_website_e2e_noassignee_test`、埠 8752／3752，跑完已刪庫）：整套 76 項全過。`visit-detail` 基準圖差異低於 1% 門檻原本會照舊通過，改用 `--update-snapshots=all` 重拍成沒有承辦人的版本。1440／390 截圖在 `output/playwright/remove-assignee-20261006/`。
  - 未驗證：正式站登入後實際操作。
- **補修**（`169dac9e`）：案件頁「下一筆」沿用列表條件的 `LIST_KEYS` 漏了 `assignee`，清掉並在 `adminBugAudit20261006.test.ts` 補一項（先紅後綠）。

## 2026-10-06 招生來源分類收斂成六項（`feature/source-category-choices-20261006`，10-06 已部署 main `0909491c`）

使用者：「訪視紀錄的來源分類幫我收斂選項」，選「六項、只改畫面」。規則見 DESIGN.md「來源分類收斂」。

- **後台**：新增 `admin/src/admissions/sourceCategories.ts`。訪視表單的來源分類下拉只列六項短標籤（在校生弟妹、畢業生弟妹、家長介紹／社區招生、自報生（廣告、鄰居、網路、活動）、邀約來園、舊生復學）；在校兄姊二人均分、邀約來園——原本招生人、到家中收預繳不再列出，舊資料選過的照樣顯示園務原文，編輯時附在下拉最後。明細展開列與預約明細家庭頁改用同一份文字。沒有後端、契約、migration 變動，資料仍是園務九類代碼。
- **驗證**（Node 22.23.2）：新增 `admissionsSourceCategories.test.ts` 6 項（先紅後綠：代碼對後端 `constants.py`、文字、下拉附加不列的代碼、表單新增／編輯、家庭頁顯示）；`admissionsRecordDialog`、`admissionsRecords`、`familyAdmissionsData` 各改一行預期文字。vitest 全套 109 檔 1374 項全過（另一個 session 同時跑 pytest，用 2 worker、逾時 20 秒）、`vue-tsc -b`、`vite build` 通過。
- **未驗證**：沒在 dev server 上用瀏覽器實際點下拉（單元測試掛的是真的 Element Plus 元件）。

## 2026-10-06 訪視紀錄表單：四區展開、帶參觀老師多位、家長介紹（`feature/record-dialog-20261006`，10-06 已部署 main `ee086b4d`）

使用者：「聯絡與來源這邊不要折疊、預繳狀態也不要折疊，然後幫我優化 UI/UX」，接著「帶參觀老師可能有多人；介紹者改成家長介紹（這個學童可能是其他家長介紹來的）」，並裁定統計的接待人員改看帶參觀老師。規則見 DESIGN.md「訪視紀錄表單：四區展開、帶參觀老師多位、家長介紹」。

- **後台表單**（`RecordDialog`，看板新增、明細編輯、標記到場後、家庭頁共用）：拿掉摺疊，四區都直接展開（區塊標題＋分隔線，拿掉「已填 N 項」）；入學學期移到生日旁、聯絡人與電話移到「聯絡與來源」、來源分類｜家長介紹同列、來源備註整列；電話範例改成 placeholder；預繳狀態用階段標籤、說明縮成一句、原因說明選了原因才出現；新增時游標停在幼生姓名。帶參觀老師改成標籤式多選（可打新名字、本校填過的老師當建議），存回 `tour_guide_name` 用「、」串起來，超過 50 字不能存。「介紹者」全後台改叫「家長介紹」（明細篩選與展開列、未預繳名單、家庭頁、操作紀錄欄名）。
- **後端**：`constants.split_tour_guides`（「、」「，」「,」「／」「/」都當分隔、去重複）；選項 `tour_guides` 逐位計數；統計 `by_referrer`／`referrer_source_cross` 改成 `by_tour_guide`／`tour_guide_source_cross`，依帶參觀老師分組、多位時每位各算一次。`contracts/` 重新產生。沒有 migration、不加欄位；匯出回園務不動。
- **後台統計**：接待人員表、接待人員 × 年級、接待人員 × 來源（原「介紹者 × 來源」）改讀新鍵，表下寫口徑。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_recdlg1006_test`）：
  - 後端：新增 `split_tour_guides` 10 組、多位老師統計、選項逐位計數測試；整套 pytest 1609 passed、1 skipped。`contract:check` 一致。
  - 後台：`admissionsRecordDialog.test.ts` 新增多位老師（拆分、去重、送出串接）、超過 50 字、四區展開與欄位位置、游標、舊分隔符不誤送、原因說明出現時機；更新統計、明細、未預繳、家庭頁、稽核修正的舊文字斷言。整套 vitest 108 檔 1373 項、`vue-tsc -b` 通過。
  - stack e2e（`E2E_DB_NAME=ivy_website_recdlg1006_e2e_test`、埠 8796／3796，跑完已刪庫）：`admissions-flow.spec.ts` 改成在表單加兩位帶參觀老師並用 API 核對「、」串接。整套第一次 75 過、1 敗：新斷言用 `fill()` 填標籤欄，`fill()` 不會打開選單、第一次 Enter 只打開選單；臨時 spec 在真瀏覽器確認聚焦後打字＋Enter、連加兩位、Esc 只關選單、點欄位再打都正常後，改成逐字輸入並等選項出現再按 Enter，`admissions-flow`／`admissions-follow-up`／`visit-family-page` 6 項全過（沒改程式，其餘 75 項沿用第一次的結果）。
  - 畫面：臨時 spec 在 1440／390 截新增與編輯表單改版前後（`output/playwright/record-dialog/before|after/`，臨時檔已刪）。
  - 未驗證：正式站實際操作。

## 2026-10-06 Google 登入改成在「我的帳號」綁定（`fix/google-self-link-20261006`，10-06 已部署 main `4437174d`）

使用者針對稽核修正「刻意沒改」的「Google 登入時用 Email 自動綁定既有帳號」說「幫我做這個」。規則見 DESIGN.md「Google 登入改成在『我的帳號』綁定」；設定見 `deploy/google-oauth.md`。正式站這時 Google 登入沒開（`/auth/providers` 回 `google:false`），沒有人受影響。

- **後端**：Google 登入只認已綁定的 `sub`，沒綁定一律拒絕（稽核原因 `not_linked`），不再用 Email 比對或自動綁定；授權範圍只剩 `openid`。新增 `POST /auth/google/link`（要登入、CSRF、重新驗證；已綁定 409、沒開 404），callback 依握手的 `mode` 分登入與綁定，綁定結果回 `/admin/account?google_link=…`；綁定要落在發起的同一位、仍啟用的 session 上，同一個 Google 帳號只能綁一個後台帳號。綁定失敗不寫登入失敗稽核。`contracts/` 重新產生（多 `GoogleLinkStart`）。沒有 migration。
- **後台**：「我的帳號」Google 卡片加「綁定 Google」（比照 LINE，含重新驗證與結果提示），解除綁定的說明改成要再綁定才能用；登入頁未綁定時說明到「我的帳號」綁定，入口旁提示改成 Google、LINE 都要先綁定；稽核原因 `not_linked` 改成 Google／LINE 共用說法，舊原因代碼保留標籤。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_googlelink1006_test`）：
  - 後端：`test_google_oauth.py` 改成先綁好再登入、拿掉 Email 相關案例，新增「同 Email 的 Gmail／Workspace 都不會自動綁定」、從「我的帳號」綁定後登入（後台 Email 與 Google 不同也能綁）、綁定要登入＋CSRF＋重新驗證、已綁定 409／沒開 404、綁定失敗回帳號頁（已被別人綁、取消、登出、換人、網路）、綁定握手不能重放，共 51 項（先紅後綠）。整套 pytest 1598 passed、1 skipped。`contract:check` 一致。
  - 後台：新增 `googleSelfLink.test.ts` 12 項（先紅後綠），更新 `googleLogin`、`permissionsUx` 的舊文案斷言；`vue-tsc -b` 通過。整套 vitest 第一次在負載 41（別的 session 在跑瀏覽器）時 76 項 5 秒逾時，單獨重跑那幾檔全過；改單一 fork、逾時 20 秒重跑整套 107 檔 1360 項全過。
  - 官網：829 項與 typecheck 通過。
  - stack e2e（`E2E_DB_NAME=ivy_website_e2e_googlelink1006_test`、埠 8726／3726，跑完已刪庫）：整套 76 項全過。另用臨時設定（假 Google client 打開 Google 登入）在 1440／390 截「我的帳號」的「綁定 Google」與登入頁未綁定提示，在 `output/playwright/google-self-link-20261006/`，臨時檔已刪。
  - 未驗證：真的 Google 往返（正式站 Google 登入沒開，也還沒有 Google Cloud 的正式 client）。

## 2026-10-06 標記已到場後接著填招生資料（`feature/arrival-admissions-form-20261006`，10-06 已部署 main `d4d8a08c`）

使用者：「家長已到場後會需要填招生資料，這邊的表單可以幫我跳出來嗎」。規則見 DESIGN.md「標記已到場後接著填招生資料」。

- **後台**：案件列表與總覽的「到了」、預約明細的「標記已到場」，確認後接著打開招生入學的訪視表單（`RecordDialog` 編輯模式，預約資料已帶入），上方寫「已標記 ○○ 已到場」，取消鈕叫「之後再填」。只在招生入學開著、帳號有 `admissions.write` 時跳；批次標記不跳。新增 `composables/useArrivalAdmissionsForm.ts`；`RecordDialog` 多 `lead`、`cancelText` 兩個選填 props，標題接上 `titleId`（對話框原本沒有無障礙名稱）。沒有後端、契約、migration 變動。
- **驗證**（Node 22.23.2）：
  - 後台：新增 `arrivalAdmissionsForm.test.ts` 8 項（先紅後綠：列表打開表單與帶入、存檔只送改過的欄位、之後再填、查不到訪視的警告、沒權限或招生沒開不跳、總覽、明細存檔更新家庭版面、明細沒權限不跳）；`admissionsVisitDetail.test.ts` 確認文字跟著改。vitest 107 檔全過、`vue-tsc -b` 通過。
  - stack e2e（`E2E_DB_NAME=ivy_website_arrivalform1006_e2e_test`、埠 8794／3794，跑完已刪庫）：`admissions-flow.spec.ts` 改成按到了之後在表單填帶參觀老師並存檔、再用 API 核對；它和 `admissions-follow-up`、`visit-family-page` 共 6 項全過，整套 stack 沒跑。另用臨時 spec 在 1440／390（櫃台帳號）與明細頁截圖目視確認，截圖在 `output/playwright/arrival-form/`，臨時 spec 已刪。
  - 未驗證：正式站實際點一次。

## 2026-10-06 預約方式拿掉 inquiry（`feature/no-inquiry-20261006`，10-06 已部署，隨 main `d4d8a08c` 上線）

接「拿掉舊狀態程式」：使用者問 inquiry 是什麼，聽完說明後裁定拿掉。規則見 DESIGN.md「拿掉舊狀態程式」。

- **後端**：刪 `BookingMode.INQUIRY`、`PATCH /admin/booking-config` 的 `BOOKING_MODE_RETIRED`（送 inquiry 改由 schema 回 422）、公開預約設定「inquiry 改顯示暫停」、readiness 的 inquiry 鍵；`contracts/` 重新產生（`BookingMode` 少一個值）。
- **migration `c4e8a2f61b97`**（down `a3c7e9d1f5b2`：同日另一個 session 的操作紀錄 IP 與裝置先進 main，改接在它後面）：殘留的 INQUIRY 列切成 PAUSED（沒有暫停說明時補「線上預約即將開放，歡迎來電洽詢。」、version 加一），再改名舊型別、建新 `booking_mode`、欄位轉過去、刪舊型別。downgrade 把 INQUIRY 加回原位置，切掉的列不還原。正式站五校 10-01 起都不是 inquiry。
- **後台**：「線上表單（已停用）」標籤保留給操作紀錄；測試改用其他預約方式。
- **驗證**（Node 22.23.2）：
  - 後端：整套 pytest 1581 passed、1 skipped（9 分 20 秒，獨立測試庫 `ivy_website_test_noinquiry`，跑完已刪）；`test_inquiry_mode_no_longer_exists`（PATCH 422、資料庫型別只剩五個值）；本機測試庫 downgrade／upgrade 各一次，降級後塞一筆 INQUIRY 再升級會變成 PAUSED、補暫停說明、version 加一。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 105 檔 1327 項全過。
  - 官網：typecheck 通過；`test:website` 80 檔 829 項全過。
  - stack e2e（`E2E_DB_NAME=ivy_website_noinquiry1006_e2e_test`、埠 8794／3794，跑完已刪庫）：整套 75 項全過。

## 2026-10-06 操作紀錄多記 IP 與裝置（`feature/audit-ip-device-20261006`，10-06 已部署 main `bb10a5b4`）

使用者：「操作紀錄可以多更多資訊嗎，像是 IP、裝置」。裁定（見 DESIGN.md「操作紀錄記 IP 與裝置」）：裝置看得到操作紀錄的人都看得到，IP 只給總部；跟著紀錄永久保存。

- **後端**：新增 `app/common/client_info.py`（ASGI middleware＋contextvar，寫法同 request_id）：IP 只採信官網代理帶的 `x-website-client-ip`（沒有或不是 IP 記 NULL，不退回代理內網位址；IPv6 是代理聚合的 /64），User-Agent 去控制字元、截 512 字。`audit_service.log_action` 自動帶入，88 處呼叫都沒改；背景工作、CLI 兩欄 NULL。`GET /admin/audit-log` 多回 `ip_address`（非 `audit.read_all` 一律 null）、`user_agent`。`contracts/` 重新產生。
- **資料**：migration `a3c7e9d1f5b2`（接 `e870893fac95`；原本接 `d65fa082ff87`，第二版拿掉舊欄位先上 main 後改接）在 `audit_log_entries` 加 `ip_address` String(64)、`user_agent` String(512)，可為 NULL、不回填；只改目錄、不重寫資料表，部署前不用備份。
- **後台**：操作紀錄「操作者」下面多一行「iPhone・LINE・203.0.113.9」（手機版接在時間・操作者後面），完整 UA 放 title；搜尋也找得到 IP 與裝置。UA 解析在 `admin/src/utils/userAgent.ts`，不加套件；iPadOS Safari 會被認成 Mac。改版前的紀錄不多那一行。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_auditip_test`）：
  - 後端：新增 `test_audit_client_info.py` 11 項（代理 IP／IPv6／逗號／非 IP／沒帶 header、前一個請求不外漏、UA 截斷與控制字元、背景工作、只有總部看得到 IP）；`test_admissions_follow_up_schema.py` 的 head 改成 `a3c7e9d1f5b2`。整套 pytest 1554 passed、1 skipped，另有 1 failed（寫死舊 head，開跑後才改）與 4 個 setup error（同時有另外兩個 session 在跑整套 pytest）；這 5 項與相關 7 檔（75 項）重跑全過。alembic upgrade → downgrade → upgrade 通過。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 102 檔 1300 項全過（新增 `auditClientInfo.test.ts`）。
  - 官網：typecheck 通過；`test:website` 80 檔 829 項全過。
  - stack e2e（`E2E_DB_NAME=ivy_website_auditip_e2e_test`、埠 8793／3793，跑完已刪庫）：新增 `audit-client-info.spec.ts`（iPhone LINE UA＋`X-Forwarded-For` 經官網代理登入，桌機與手機版都顯示「iPhone・LINE・203.0.113.50」）與 `roles.spec.ts` 全過；整套 stack 沒跑。桌機 1440、手機 390 截圖目視確認。
  - 未驗證：正式站 Railway edge 實際帶進來的 IP（要部署後登入看一筆）。

## 2026-10-06 後台 bug 稽核修正（`fix/admin-bug-audit-20261006`，10-06 已部署 main `1c9d3e19`）

使用者要求「看看後台有沒有 bugs」，對 origin/main `d70bce03` 的 `admin/`、`backend/` 分六塊審查、逐條讀碼或用測試確認，裁定全部修正。沒有高嚴重度（名額超賣、重複建案、越權讀他校、登入繞過都沒找到）。規則見 DESIGN.md「後台 bug 稽核修正」。舊預約流程（new／contacting／pending_confirmation）的問題不在內，同日另一個 session 在刪那些程式。

- **中嚴重度（8 條）**：被退回的內容版本能靠排程上線（上線後還標著已退回）；內容頁發布或還原中切校區，舊校回應蓋掉新校（最壞把義華內容存成明華草稿）；案件頁背景重讀不同步「下次聯絡」，送聯絡紀錄會蓋回同事的設定；「加開一場」連點建出重複場次；接待能先取消退出再刪曾註冊的訪視、能直接改已註冊訪視的入學學期；別的分頁重新登入後舊分頁登出永遠 403；衝突後重讀失敗修改無聲遺失；家長改資料與園方承辦人／下次聯絡共用版本互相誤報 409。
- **低嚴重度**：發布與審核的鎖順序（同時發布可能死結）、同時核准／退回互相覆蓋、直接發布待審版不通知送審人、第一次發布兩個請求撞主鍵；家長改期每日上限同時送出可繞過、重送原始送單請求拿到重新產生後的新連結、休假日鎖場次沒排序、不存在的校區與控制字元回 500；本人解除 LINE／Google 不登出其他裝置、帳號管理寫入不用重新驗證、登入途中被重設密碼 session 仍存活、校區代號打錯回 500、`WEBSITE_ADMIN_ORIGIN` 帶結尾斜線全部寫入 403；LINE 推播家長稱呼可夾網址、補寄已過場次的預約成功信；失敗影片不計配額、上傳出錯留孤兒檔；後台月曆休假日、補登場次、「用在哪裡」、LINE 群組、待追蹤 409、歷程抽屜換筆等舊回應覆蓋，非 JSON 錯誤原文外露，案件「下一筆」漏未結案條件，退回版仍可按發布、已上線仍可送審，校園探索場景索引、存檔錯誤跳錯欄、隱私權政策初稿、素材庫預選無權校區與按鈕連按，發布衝突後還原不清衝突狀態。
- **API 契約**：帳號管理六個請求多選填 `current_password`（`contracts/` 重新產生）；新錯誤代碼 `CONTENT_REVISION_REJECTED`（排程）、`RECRUITMENT_ENROLLED_TERM_LOCKED`、`RECRUITMENT_SEAT_TERM_LOCKED`、`SLOT_DUPLICATE`。家長管理頁 `version` 改成家長資料自己的版本，形狀不變、官網不用改。沒有 migration。
- **刻意沒改（待業主）**：Google 用 Email 自動綁定、內容編輯可直接改線上素材說明與焦點、匿名化保留來源備註。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_audit1006_test`）：
  - 後端：新增 `tests/test_admin_bug_audit_20261006.py` 35 項（先紅後綠；競態用延遲或第二條連線重現，LINE 登入鎖與提交失敗清檔是拿掉修正確認會紅）。整套 pytest 第一次 1509 passed、1 skipped、1 error（`too many clients`，同時有別的 session 在跑 pytest），中斷後剩下的 5 檔補跑 70 項全過。
  - 後台：新增四個測試檔 48 項（先紅後綠）；`ux20260928D` 的編輯器替身補 `saving`／`publishing`；vitest 105 檔 1330 項全過，`vue-tsc -b` 通過。
  - 官網：typecheck 通過；`test:website` 80 檔 829 項全過。`contract:check` 一致。
  - stack e2e（`E2E_DB_NAME=ivy_website_e2e_audit1006_test`、埠 8716／3716，跑完已刪庫）：既有 75 項全過。另用臨時 spec 在 1440／390 走過登入超過 10 分鐘建帳號要輸入密碼（打錯留在對話框、打對建立成功）、已註冊訪視編輯表單鎖住學年學期、被退回的內容停用發布與排程，截圖在 `output/playwright/admin-bug-audit-20261006/`，臨時 spec 已刪。
  - 合併 main（舊狀態程式第一、二版，migration 到 `e870893fac95`）後重跑：pytest 1582 passed、1 skipped；後台 vitest 105 檔 1327 項、`vue-tsc -b`；官網 829 項與 typecheck；`contract:check` 一致；stack 74 過、`media.spec` 失敗——單獨跑也失敗，查出是 spec 時序：「發布到官網」在儲存處理中就停用，斷言提早通過、API 讀到舊版（輪詢 18 ms 後就有照片）。改成輪詢 API 直到新版寫入，單獨重跑通過；這也是 09-27 起「media 整套間歇失敗」的原因。
  - 未驗證：正式站實際點一次、Safari／iOS 實機；兩個人真的同時操作的競態只在測試裡用延遲重現。

## 2026-10-06 拿掉舊狀態程式，第二版（`feature/visit-legacy-drop-20261006`，10-06 已部署 main `5fb9edbb`）

第一版已上線（`0c534043`）後才推。規則見 DESIGN.md「拿掉舊狀態程式」。

- **migration `e870893fac95`**（down `d65fa082ff87`）：drop `visit_requests.hold_expires_at`（含索引）、`booking_configs.slots_auto_confirm`；加 CHECK `ck_visit_requests_status`、`ck_visit_requests_confirmed_slot`。downgrade 加回欄位（空值／false）、拿掉約束，資料不還原。本機測試庫降級再升級各跑一次通過。
- **成效統計**：拿掉 `unscheduled`（已確認、沒有場次），API 與後台一起，`contracts/` 重新產生。
- **測試**：新增 `test_visit_status_constraints.py`（舊狀態、已確認無場次被擋；已取消可以沒場次；兩個欄位不在了）；刪兩支要寫入舊狀態的歷史 migration 測試與 `c7d2e9f4a1b8` 切換預約方式的兩條；`analytics_fixtures.add_case` 的已確認案件自動帶場次。
- **驗證**（Node 22.23.2）：
  - 後端：整套 pytest 1544 passed、1 skipped，另有 1 failed、2 errors（`test_media_jobs` 租約、`test_session_schedule` 補場次、`test_security_hardening` 素材鍵；當時另一個 session 的 vitest 把負載拉到 31），這三檔負載降下後重跑 63 項全過；成效統計與招生追蹤 63 項全過。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；`analyticsOutcomes.test.ts` 12 項通過（全套沒重跑：另一個 session 正在跑 vitest，這次後台只拿掉一行統計）。
  - stack e2e（`E2E_DB_NAME=ivy_website_legacydrop1006_e2e_test`、埠 8793／3793，從零跑到 `e870893fac95`，跑完已刪庫）：整套 75 項全過。
  - 未驗證：正式庫上 CHECK 建立（第一版已清過資料，理應沒有違反的列）。

## 2026-10-06 拿掉舊狀態程式，第一版（`feature/visit-legacy-cleanup-20261006`，10-06 已部署 main `0c534043`）

使用者：「把剩下的舊狀態程式也一起清掉」。規則見 DESIGN.md「拿掉舊狀態程式」；依 CICD.md 先停用、再移除，欄位與狀態約束在第二版。

- **後端**：`VisitRequestStatus` 只剩 confirmed／completed／no_show／cancelled；補登先 `slot_service.lock_for_staff_booking` 再直接建 confirmed（歷程只有一筆 created 帶場次）；刪 `confirm_with_slot`、`expire_holds`、`/confirm` 與 `/contacting` 端點、占位名額規則、定期工作的釋放占位、「新需求未處理」「占位快到期」提醒；`OPEN_STATUSES` 只剩 confirmed（列表、停用分校、保存政策共用）；`BookingImpactOut`、明細與家長端拿掉舊欄位；ORM 不再對應 `hold_expires_at`、`slots_auto_confirm`。`contracts/` 重新產生。
- **後台**：明細拿掉排入場次、確認占位與確認期限；「下一筆」只剩待標記到場與到期追蹤；取消一律「取消預約」；停用分校、切換預約方式不再列舊狀態件數；通知種類拿掉「待園方確認」。歷程、操作紀錄、舊通知需要的舊標籤保留。
- **官網**：家長管理頁只剩四種狀態文案。
- **資料**：migration `d65fa082ff87` 再刪一次舊狀態與「已確認卻沒有場次」的案件、舊流程通知未寄或失敗的標 skipped；downgrade 不還原。
- **沒做**：`inquiry` 預約方式（改公開預約設定端點被 auto 模式擋下，待使用者決定）；欄位 drop 與 CHECK 在第二版。
- **驗證**（Node 22.23.2）：
  - 後端：整套 pytest 1549 passed、1 skipped（8 分 39 秒，獨立測試庫 `ivy_website_test_legacy`）；新增 `test_retire_legacy_visit_flow_migration.py`、補登直接成立與 409 不建案；被拿掉的流程（`/confirm`、`/contacting`、`expire_holds`、逾期提醒、impact 舊欄位）改成斷言已不存在；`legacy_request` 不再預設 new，confirmed 自動帶固定時段的場次（改固定後用到它的 17 檔 206 項重跑全過）。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 101 檔 1279 項全過。
  - 官網：typecheck 通過；`test:website` 80 檔 829 項全過。
  - stack e2e（`E2E_DB_NAME=ivy_website_legacy1006_e2e_test`、埠 8792／3792，跑完已刪庫）：整套 75 項全過。
  - 未驗證：正式庫 migration 實際刪除與標 skipped 的筆數、登入正式後台實際點一次。

## 2026-10-05 預約明細當家庭頁（`feature/visit-family-page-20261005`，10-06 已部署 main `9299bd7f`）

- 已到場、有招生訪視的預約明細改成家庭版面：招生資料、參觀前後合併的聯絡紀錄與歷程、記錄聯絡／排下次聯絡／移到…／招生負責人都在同一頁。
- 招生入學的看板、訪視明細、待追蹤點有預約的家庭會開預約明細；手動新增的仍開歷程抽屜。
- 後端看板卡片與待追蹤列多回 `visit_request_id`；沒有 migration。規格 `docs/specs/2026-10-05-visit-family-page-design.md`。

## 2026-10-05 招生訪視照園方紙本補欄位、官網得知管道加兩項（`feature/admissions-paper-fields-20261005`，10-05 已部署 main `9ab739ae`）

使用者拿帶參觀老師填的紙本「幼兒基本資料＋參觀紀錄」逐欄對照，裁定補三類。規則見 DESIGN.md「招生訪視照紙本補欄位」。

- **後台招生表單**：放回來源分類（園務九類）、帶參觀老師（只打名字，建議清單是本校填過的名字）、搭娃娃車；新增英文名字、父親職業、母親職業。「幼生來源」改叫「來源備註」。基本資料改成兩兩一列。明細表格不加欄，新欄位放進展開列（手機「其他資料」），關鍵字搜得到英文名。
- **記錄聯絡**：方式加「再參觀」。
- **官網預約**：「如何知道常春藤」加「哥哥姊姊讀過或正在讀」（`sibling`）、「傳單／DM」（`flyer`）；後端匯出、預約轉招生的來源文字、後台、成效統計排序一起改。
- **後端**：migration `3fe1cfb2dbf7`（接 `1e5612e187ff`，合併 main 時從 `4373bcc82d9d` 改接）在 `recruitment_visits` 加 `english_name`、`father_occupation`、`mother_occupation`（可空、50 字），重建 `ck_recruitment_contact_logs_channel` 放行 `revisit`；只加欄位、放寬約束，不改既有資料，部署前不用備份。`GET /options` 多 `tour_guides`。匿名化清三個新欄位；轉移契約放 `extensions`（`contracts/ivy-recruitment/README.md`）。`contracts/` 重新產生。
- **不收**：公司（紙本其實是公司電話，使用者裁定先不用）、父母姓名與各自電話、性別、預繳金額、接送雙程單程、健康與家庭狀況。
- **驗證**（Node 22.23.2，獨立測試庫 `ivy_website_paperfields1005_test`）：
  - 後端：整套 pytest 1534 passed、1 skipped、2 failed——兩項都在 `test_media_jobs.py`（比對 `/tmp/ivy-website-test-media` 的檔案數，同時有別的 session 在跑 pytest、共用該資料夾），等它跑完單獨重跑整檔 38 項全過。新增：紙本欄位新增／清空／長度、英文名搜尋、`tour_guides` 建議、再參觀（含資料庫 CHECK）、匿名化清三欄、契約延伸欄位、migration 接點與升級不改資料；`alembic downgrade -1` 再 `upgrade head` 通過。
  - 後台：`vue-tsc -b` 通過；vitest 94 檔全過（新增新增／編輯只送改過的欄位、帶參觀老師建議、展開列六欄）。`labelCoverage` 的 `ReferralSource` 解析改成可跨行。
  - 官網：typecheck 通過；`test:website` 80 檔 829 項全過。`contract:check` 一致。
  - stack e2e（`E2E_DB_NAME=ivy_website_paperfields1005_e2e_test`、埠 8793／3793，跑完已刪庫）：整套 74 項全過。另用臨時 spec 走過新增訪視填全部新欄位 → API 核對 → 記錄聯絡選再參觀 → 展開列 → 再開編輯帶回原值；官網六個選項順序、勾兄姊＋傳單送出後 `referral_sources == ["sibling", "flyer"]`；1440／390 截圖不橫向溢出（`output/playwright/paper-fields/`，臨時 spec 已刪）。
  - 未驗證：登入正式後台實際點一次、Safari／iOS 實機。

## 2026-10-05 校園探索改由總部帳號直接控制（`feature/admin-no-campus-tour-20261005`，10-05 已部署 main `4f9de0b6`）

使用者先說正式站 `/admin/content/campus-tour?campus=yihua`「可以先拿掉了」，接著改口：常春藤環境頁「五所校園」的照片「由總部帳號直接控制」，「總部帳號」裁定為總管理者＋有「全站共用內容」授權的人。規則見 DESIGN.md「校園探索改由總部管理」。

- **後端**：`ContentKindConfig.hq_managed`（`campus_tour`）＋`managed_as_shared()`；編輯／發布／核准／送審通知、讀取、發布紀錄、素材「用在哪裡」、總覽的待發布・缺素材・排程失敗・待審核都比照共用內容。沒有 migration，API 形狀不變。
- **後台**：側欄「校園探索」從「各校」移到「全站與素材」並限總部（路由守衛跟著擋）；編輯頁五校都能切換，別校素材只挑跨校共用；素材用途對沒權限的人寫「由總部管理」；發布後「查看官網」改開 `/environment#campuses`、預覽改開 `/preview?page=environment`。
- **官網**：環境頁第四章不變；草稿預覽新增 `?page=environment`。
- **驗證**（Node 22.23.2）：
  - 後端：rebase 到 main `8b0efde2` 後整套 pytest 1538 passed、1 skipped（9 分 46 秒，獨立測試庫 `ivy_website_hqtour_test`，跑完已刪庫）。新增 `test_campus_tour_hq.py` 6 項（分校帳號連本校都不能改但讀得到、總管理者五校都能發布、有授權的分校管理者能改別校並在發布紀錄看到、授權的內容編輯送審後只有共用發布者能審、總覽提醒、素材用途標題與 can_edit），把 `hq_managed` 關掉時 5 項全紅；`test_media_library.py` 兩項原本拿校園探索當分校內容的例子，改用各校消息。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 95 檔 1209 項全過（新增 `campusTourHq.test.ts`；側欄限總部、總覽與素材用途的連結跟著改）。
  - 官網：`nuxt typecheck` 通過、web 單元測試 80 檔 829 項全過（預覽頁接受 `page=environment`）。
  - stack e2e（`E2E_DB_NAME=ivy_website_hqtour_e2e_test`、埠 8796／3796，跑完已刪庫）：rebase 前後各跑一次整套，都是 74 項全過。另用臨時 spec 在真後端點過：總管理者側欄「全站與素材」有校園探索、切到明華可編輯、桌機 1440 與手機 390 不橫向溢出；義華分校管理者側欄沒有、直接開網址回總覽；`/preview?page=environment` 五校分頁、場景照片載入（截圖在 `output/playwright/hq-tour/`，臨時 spec 已刪）。
  - 未驗證：登入正式後台實際點一次、有授權但非總管理者的真帳號。

## 2026-10-05 參觀案件拿掉「待處理」，舊案刪除（`feature/visit-no-pending-20261005`，10-05 已部署 main `8b0efde2`）

使用者指著正式站 `/admin/visit-requests?group=pending` 說「把這個狀態拿掉，現在都是有預約時間的參觀」，舊案裁定直接刪除。規則見 DESIGN.md「拿掉「待處理」」。

- **後台**：案件列表分組剩預約正常／時間已過／已取消（`?group=pending` 與舊 `?status=new|contacting|pending_confirmation` 落到全部），列表不再顯示確認期限；側欄「參觀案件」不再掛數字（`NavItem.badge` 拿掉）；總覽摘要固定兩格、拿掉「場次預約等園方確認」「新的參觀需求還沒聯絡」兩個待辦；成效統計拿掉「舊資料的待處理」。
- **後端**：`status_groups` 拿掉 `pending`，還沒結案的依場次分組、沒有場次算預約正常（每筆剛好一組）；`group` 參數不收 `pending`；`pending_kinds` 剩兩種；成效統計拿掉 `pending`／`legacy_pending`；`/admin/dashboard` 拿掉 `new_requests`、`awaiting_confirmation`、`next_hold_expires_at`；`contracts/` 重新產生。
- **資料**：migration `1e5612e187ff` 刪掉 new／contacting／pending_confirmation 的案件（連帶 CASCADE 的聯絡紀錄、歷程、outbox、家長連結、改期申請）與指向它們的站內通知；downgrade 不還原。正式站義華只有 1 筆（09-24 測試案），其他四校以 migration 實際刪除數為準；使用者確認正式庫的預約資料都是測試資料、可以刪，這次部署不另外備份。
- **沒動**：資料庫七種狀態、後端舊狀態流程與提醒、案件明細的舊狀態分支、各校預約方式的影響數字、官網家長管理頁文案。
- **驗證**（Node 22.23.2）：
  - 後端：整套 pytest 1532 passed、1 skipped（8 分 57 秒，獨立測試庫 `ivy_website_test_nopending`）；新增 `test_delete_legacy_pending_migration.py`（只刪三種舊狀態、CASCADE、related_request_id 變 NULL、只刪指到舊案的站內通知）、`group=pending` 回 422；拿掉總覽舊計數的測試。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 94 檔 1203 項全過（另一次整套有 2 項 `admissionsRecords` 逾時，當時負載 91，單獨重跑 33 項全過）。15 個測試檔改成驗證「已經沒有了」：頁籤只有四個、舊網址落到全部、側欄沒有數字、總覽固定兩格、成效統計沒有舊資料。
  - 官網：typecheck 通過；`test:website` 80 檔 829 項全過。
  - stack e2e（`E2E_DB_NAME=ivy_website_nopending1005_e2e_test`、埠 8791／3791，跑完已刪庫）：整套 74 項＋臨時截圖 spec 2 項全過；`visual.spec` 拿掉已不存在的 `.sidebar__badge` 遮罩。臨時 spec 拍 1440／390：`?group=pending` 落到全部、四個頁籤、側欄無數字、總覽兩格、手機不橫向溢出（截圖在 `output/playwright/no-pending/`，spec 已刪）。
  - 未驗證：正式庫 migration 實際刪除筆數（其他四校）、登入正式後台實際點一次。

## 2026-10-05 後台招生入學拿掉「官網預約」分頁，批次標記到場搬到案件列表（`feature/admissions-no-arrivals-20261005`，10-05 已部署 main `51332515`）

使用者指著正式站 `/admin/admissions?campus=yihua&tab=arrivals` 問用途，評估後覺得和案件列表重複，裁定「拿掉分頁，批次標記搬到案件列表」「後端 API 一起刪」。規則見 DESIGN.md「拿掉官網預約分頁」。

- **後台**：招生入學拿掉「官網預約」分頁與 `ArrivalsTab.vue`、`getArrivals`；舊連結 `tab=arrivals` 退回漏斗看板。案件列表勾「只看尚未確認到場」時（要 `booking.handle`）多出勾選欄（桌機表格、手機卡片）與「N 位標記已到場」，逐筆呼叫 `/complete`、失敗逐筆列原因；邏輯放在 `composables/visitAttendance.ts`。漏斗看板全空時，查案件列表有沒有尚未確認到場的，有才提示，「去標記到場」連到這個篩選（不寫人數）。訪視明細、統計的空狀態文案改指向參觀案件。
- **後端**：刪 `GET /admin/admissions/arrivals`、`booking_link.arrivals()`、`ArrivalsOut`／`ArrivalRowOut`，`contracts/` 重新產生；補建端點 `POST /admin/admissions/from-visit-request/{id}`（預約明細的「建立招生訪視」）保留。沒有 migration，部署前不用備份。
- **部署前**：「已到場但沒有招生訪視」的清單跟著分頁一起沒了。正式站這個分頁如果還有下半部，先補建完再部署；之後漏掉的從預約明細單筆補。
- **驗證**（Node 22.23.2）：
  - 後端：整套 pytest 1531 passed、1 skipped（8 分 43 秒，獨立測試庫 `ivy_website_noarrivals1005_test`）；arrivals 的兩項測試刪除，權限測試改為只測補建，開關關閉測試改為開啟後從補建端點補。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 94 檔 1203 項全過。新增 `visitRequestsBatch.test.ts` 6 項（只有篩選時才有勾選、批次確認與部分失敗、招生關閉不提訪視、手機卡片勾選、點勾選格不開案件、唯讀帳號沒有）；看板提示改測連結與查詢條件、沒有 `booking.read` 不查。
  - stack e2e（`E2E_DB_NAME=ivy_website_noarrivals1005_e2e_test`、埠 8783／3783）：整套 74 項全過。`admissions-flow` 改為看板提示「去標記到場」→ 案件列表按「到了」；`admissions-follow-up` 的批次標記改在案件列表；a11y 改掃案件列表的 `group=past&status=confirmed`；截圖改漏斗看板、待追蹤、訪視明細、統計分析四頁加五校比較。
  - 另用臨時 spec 拍 1440／390：案件列表勾兩筆後批次鈕、勾選欄、手機卡片勾選框不橫向溢出；看板提示與連結（截圖在 `output/playwright/no-arrivals/`，臨時 spec 已刪）。
  - 未驗證：登入正式後台實際點一次、Safari／iOS 實機。

## 2026-10-05 後台招生入學拿掉「名額規劃」（`feature/admissions-no-intake-20261005`，10-05 隨 main `51332515` 部署）

使用者指著正式站 `/admin/admissions?campus=yihua&tab=intake` 說「這個功能幫我拿掉」，範圍裁定為「分頁＋相關畫面，後端不動」。規則見 DESIGN.md「拿掉名額規劃」。

- **後台**：拿掉「名額規劃」分頁與 `IntakePlanTab.vue`、`getIntakePlan`／`saveIntakeTargets`；舊連結 `tab=intake` 退回漏斗看板。五校比較不列計畫名額、名額剩餘；保留座位不再跳「超過計畫名額」、對話框與標記註冊、刪除確認不再提名額規劃。
- **不動**：後端名額 API、`grade_intake_targets` 表、`/compare` 回應欄位、轉移契約；沒有 migration，部署前不用備份。和園務分歧（園務有名額規劃），併入時再決定。
- **驗證**（Node 22.23.2）：
  - 後台：`vue-tsc -b` 通過；vitest 94 檔 1217 項全過（`admissionsIntake.test.ts` 改名 `admissionsSeat.test.ts`，只留保留座位；新增舊連結 `tab=intake` 退回看板、`capacity_warning` 不再提示兩項）。
  - `contract:check` 一致（API 沒動）。
  - stack e2e（`E2E_DB_NAME=ivy_website_nointake1005_e2e_test`、埠 8761／3761，跑完已刪庫）：碰到招生頁的四支 `admissions-flow`、`a11y`、`keyboard`、`admissions-follow-up` 共 41 項全過；招生流程拿掉「名額規劃已註冊」那一步，截圖改四個分頁加五校比較。看過 1440 截圖：分頁列沒有名額規劃，五校比較沒有名額兩欄。
  - 未驗證：整套 stack（沒碰招生以外的畫面）、登入正式後台實際點一次。

## 2026-10-05 通知顯示家長稱呼、點開就算已讀（`feature/admin-notify-names-20261005`，10-05 已部署 main `982af30d`）

站內通知頁上線後，使用者對兩個待裁定項目回覆：「點進案件時要不要自動標記已讀：要」「通知要不要顯示家長姓名：要，LINE 的通知也要出現」。規則見 DESIGN.md「通知顯示家長稱呼、點開就算已讀」。

- **後端**：`GET /admin/notifications` 與 `GET /admin/notification-outbox` 多回 `parent_name`（讀取時 join 案件，匿名化後為 null，不寫進 payload）；LINE 推播文字在校區後面加「家長：○○」（推播當下讀案件）。寄給園方的 Email 不變（照舊姓氏＋稱謂）。`contracts/` 重新產生。
- **後台**：通知標題後面接家長稱呼，寄送失敗清單也列出家長；點通知列打開案件時在背景標成已讀（權限照舊 booking.manage，櫃台點開不改），送不成功變回未讀。
- **待園方**：隱私權政策第 6 段要補 LINE（家長稱呼會推到 LINE 群組）。
- **驗證**（Node 22.23.2）：
  - 後端：整套 pytest 1533 passed、1 skipped（9 分 40 秒，獨立測試庫）；通知相關新增／改寫 5 項（站內通知與寄送失敗清單回 `parent_name`、匿名化後為 null 且不在 payload；LINE 推播有「家長：陳媽媽」不帶電話；案件匿名化後推播不帶家長；`line_text` 空白稱呼不出那一行）。`contract:check` 一致。
  - 後台：`vue-tsc -b` 通過；vitest 93 檔 1168 項全過。新增 3 項（家長稱呼、點開標記已讀與失敗復原、櫃台點開不標記），換回 main 版通知頁時前兩項會失敗。
  - 拋棄式測試庫 Playwright：校區管理者點開一則未讀，回到清單重新讀取後未讀 3→2；櫃台點開沒有送出標記、未讀不變；桌機與手機家長稱呼接在標題同一行。
  - stack e2e：75 項 74 過，失敗的是已知間歇的 `media.spec`（`home_about` 的 `payload.photo` 讀回 undefined），單獨重跑 3 項全過。API 準備階段同樣用暫時本機設定把等待放寬到 10 分鐘（沒有進版控）。
  - 合併 main（招生入學、側欄，沒動後端與契約）後：`vue-tsc -b`、`contract:check` 通過；vitest 94 檔 1228 項，8 項在 load 90 時 5 秒逾時（招生入學、內容編輯），負載降下來後單獨重跑 103 項全過；stack e2e 75 項全過。
  - 未驗證：真的 LINE 群組推播（測試用假 LINE 伺服器）、Safari／iOS 實機。

## 2026-10-05 招生入學 UI/UX：轉預繳不用回看板、手機可現場確認到場、數字口徑寫清楚（`feature/admissions-ux-20261005`，10-05 已部署 main `6e0fdf8`）

使用者要「看看招生入學這整個區塊怎麼優化 UI/UX」：對 origin/main 用拋棄式測試庫灌擬真資料（義華 25 筆、追蹤到期、名額超額、待確認到場），桌機 1440／手機 390 拍 56 張，評 25/40（第九輪全後台是 28）。使用者四個方向都選、裁定只做不和園務分歧的改法、手機做待追蹤／官網預約／明細三頁。規則見 DESIGN.md「招生入學 UI/UX」。

- **換階段的入口**：訪視明細每列「標記預繳」／「標記註冊」、歷程抽屜「移到…」，和看板共用確認框；確認鍵寫動作、退出標題寫來源、開啟後焦點進第一個欄位。看板加姓名搜尋。
- **打電話**：記錄聯絡抬頭帶家長、撥號、上次聯絡內容，停用時寫缺什麼；歷程抽屜摘要加聯絡人與電話。
- **手機**：頁首三個篩選收成一顆摘要鈕；官網預約、訪視明細改卡片（到了／沒來各半寬 44px）；明細卡片從約 1284px 提到約 397px。
- **官網預約跟上第九輪**：plain「到了／沒來」與案件列表同一個確認框（寫家長與場次）、參觀人數欄只在舊資料出現、日期今年省略年份；`formatSlotWhen` 的結束時間改選填。
- **減噪**：明細預設 9 欄（加階段、下次聯絡、負責人），其他收進展開列，篩選收進「更多篩選」＋標籤，1280／1440 都不橫捲；待追蹤 1280 不橫捲、「記錄聯絡」改 plain；待追蹤與官網預約停用學年學期並寫明；卡片學期 tag 改中性、hover 有回饋、「移到…」滑鼠裝置 hover 才出現。
- **數字口徑**：看板比率附分子分母與口徑說明（名稱與公式照園務）；統計參考月份移進總覽、四張卡下寫口徑、當月掛「進行中」、月比寫「個百分點」；名額在面板內切學期、合計補超額說明；未預繳明細的開關改成有字的勾選。
- **全站**：列表淺色主色鈕字色加深（約 4.45→5.4:1）；招生入學檔案的錯誤提示全改走 `notify.ts`，守門測試拿掉招生例外。
- **刻意沒改（會和園務分歧）**：比率改名或拿掉、「退費率」、預設分頁改待追蹤、退出欄改色、統計總覽合併重複區塊、月初不上紅。
- **驗證**（Node 22.23.2）：
  - admin：vitest 93 檔 1211 項通過、`vue-tsc -b` 通過、`vite build` 通過（e2e build）；合併 main（站內通知頁、側欄）後重跑 vitest、typecheck、stack 全套。
  - stack e2e（`E2E_DB_NAME=ivy_website_admux1005_e2e_test`、埠 8797／3797）：整套 75 項全過，含招生六個分頁的 axe、鍵盤、招生流程、參觀後追蹤、視覺基準。
  - 拋棄式測試庫畫面（Playwright，寫入請求全攔截）：明細與待追蹤表格 1280 寬 962/962、1440 寬 1122/1122 不橫捲；手機觸控裝置「移到…」顯示；記錄聯絡抬頭與上次內容、抽屜移到…、名額學期切換、統計參考月份位置逐張看過。
  - 沒動後端與 API 型別，沒跑 pytest、`contract:check`、`test:website`；未驗證 Safari／iOS 實機、正式站。

## 2026-10-05 官網後台側欄：標題分兩層、列高收緊、捲動提示、⌘K 搜尋（`feature/admin-sidebar-20261005`，10-05 已部署 main `0f68dd1`）

使用者附正式站側欄截圖要「優化側欄的 UI/UX」。從 origin/main `23c6aa2` 開 worktree，拋棄式測試庫（`ivy_website_sidebar1005_test`，API 8761、admin 5311）拍桌機 1440／1280、手機 390 前後對照。規則見 DESIGN.md「官網後台側欄：層級、尺寸與鍵盤」。

- **層級**：第一層（參觀預約／官網內容／系統）統一成小字灰色標題、只用間距分開；第二層子組（首頁／各校／全站與素材）改成像一列選單，箭頭占圖示欄、子項目縮排並有一條細線，三種標題不再長得一樣，左緣對齊。
- **尺寸與捲動**：桌機列高 40→36px（手機維持 44），總管理者全展開 1482→1311px；選單上下緣加捲動陰影（純 CSS），看得出上面／下面還有項目。
- **圖示**：實心的 HomeFilled／Grid／TrendCharts／List 換成線條的 House／Film／PieChart／Memo；更改密碼鑰匙改鎖頭。
- **搜尋與鍵盤**：⌘K／Ctrl+K 跳到搜尋框（框內有提示）；搜尋時先標出 Enter 會開的那一筆；Esc 清除搜尋字；↓↑ 在搜尋框與選單間移動。收起但目前頁面在裡面的分組，標題用選取色。焦點框改往內縮，不再被捲動區裁掉。
- **驗證**（Node 22.23.2）：
  - admin：`vue-tsc -b` 與 `vite build` 通過；vitest 全套 93 檔 1158 過、4 項逾時（招生紀錄、案件列表，load average 33 時 5 秒逾時，單獨重跑兩檔 42 項全過，與側欄無關）；新增 `sidebarNav20261005.test.ts` 9 項（換回 main 的元件跑是 7 紅 2 綠，綠的兩項是「對話框開著／手機抽屜不搶 ⌘K」的反向檢查）；改完後掛到側欄或 nav.ts 的 22 檔 305 項再跑全過。`npx impeccable detect` 側欄 0 筆。
  - stack e2e（`E2E_DB_NAME=ivy_website_sidebar_e2e_test`、埠 8763／3763）：visual、keyboard、roles、a11y 共 46 項全過。視覺基準重拍 4 張後台頁（`--update-snapshots=all`；預設模式只會重寫超過 1% 的五校介紹，其他三張差異在門檻內但圖上仍是舊側欄），登入頁沒變；重拍後再跑 visual 6/6 過。
  - 拋棄式測試庫 Playwright 實按（桌機 1440）：⌘K 聚焦搜尋框、↓ 到營運總覽、再 ↓ 到參觀預約、↑↑ 回搜尋框；搜「素材」標出素材庫、Esc 清空、Enter 到 /media 且搜尋字清掉；更改密碼對話框開著時 ⌘K 焦點不動；收起目前所在的「全站與素材」後標題變選取色。console 無錯誤。
  - 沒動後端與 API 型別，沒跑 pytest 與 `contract:check`；未驗證 Safari／iOS 實機、Windows 的 Ctrl+K、正式站。

## 2026-10-05 官網後台站內通知頁 UI/UX（`feature/admin-notifications-20261005`，10-05 已部署 main `75caffa`）

使用者要「優化 /admin/notifications 的 UI/UX」。用拋棄式測試庫灌三校的預約、改期、取消、提醒、寄送失敗與一筆舊的改期申請，桌機 1440／1280、手機 390 各以總管理者、單校管理者、櫃台三種帳號看過。規則見 DESIGN.md「官網後台站內通知頁」。

- **版面順序**：待核准的改期申請 → 寄送失敗 → 通知清單。原本校區選單與「只看未讀」放在整頁最上面，看起來管整頁，實際只管最下面的清單；現在校區、「全部／未讀」頁籤（同案件列表的樣式）、全部標記已讀、重新整理都在清單自己的頂列。頁首不再有整排篩選卡與摘要列。
- **通知清單**：表格改成一則一列，依「今天／昨天／10/03（週五）」分組、列上只寫時間；種類有圖示色調（新預約綠、改期藍、即將參觀暖黃、逾期紅、取消灰）；整列點了就開案件，拿掉每列重複的「查看案件」。日期一律省略今年的年份。手機每則從約 215px 降到約 90px（灌的 16 則＋3 則失敗＋1 則改期，整頁 10580→6516px），標記已讀在手機只留 44px 打勾圖示。
- **單校帳號**：不出現校區選單（原本是一整張只有「校區 義華」的卡），寄送失敗與改期申請不列校區欄，通知副行不寫校名。
- **頁籤與校區寫進網址**（`?unread=1&campus=`）：點進案件再返回會回到剛才的未讀清單。
- **切回分頁超過 60 秒在背景更新**（同案件列表），不閃骨架；讀取中改骨架，讀取失敗在清單裡給重新載入。
- **全後台**：淺色主色鈕（「到了」「核准」「全部重新寄送」「複製密碼」等）的字改深一階，原本 4.4:1 被 axe 判對比不足；頁籤樣式從案件列表搬到 `style.css` 共用。
- **刻意沒改**：點進案件自動標記已讀（已讀是同校共用狀態，要業主決定）、通知顯示家長姓名（第七輪待裁定）、通知種類篩選。
- **驗證**（Node 22.23.2）：
  - admin：`vue-tsc -b`、`vite build` 通過；vitest 93 檔 1165 項，整套跑兩次各有 1–2 項是機器高負載（load 20–48）時的 5 秒逾時（招生紀錄 2 項、案件列表電話搜尋 1 項），單獨重跑都過；其餘全過。`notificationsUx.test.ts` 新增／改寫 8 項（日期分組、種類色調、網址保留頁籤與校區、單校不列校區、背景重讀、整列連結），換回舊版通知頁時這 8 項都會失敗；`permissionsUx`、`ux20261005` 各 1 項照新結構改寫。
  - 拋棄式測試庫（`ivy_website_notif1005_test`、API 8763、admin vite 5323）Playwright 實際操作 12 項：未讀頁籤 16→8、點通知進案件、返回仍在未讀（`?unread=1`）、單則標記已讀 8→7、全部校區「全部標記已讀」先確認、切義華只剩義華、鍵盤焦點框、讀取中骨架、讀取失敗、單校帳號無校區選單與校區欄、櫃台無標記鈕、手機標記鈕 44×44。
  - axe（WCAG 2.1 A／AA）：總管理者桌機、手機與櫃台手機都是 0 個違規（改之前「核准」「全部重新寄送」淺色鈕對比不足）。案件列表頁籤搬 CSS 後計算樣式不變（桌機 34px、手機 44px）。
  - stack e2e（`E2E_DB_NAME=ivy_website_notif_e2e_test`、埠 8771／3771）：75 項全過，含視覺基準 6 張與 a11y（淺色主色鈕變色沒有讓基準超過門檻）。第一次跑時機器負載 20 以上，API 準備的 `initialize-content` 超過 180 秒被砍；用暫時的本機設定把等待放寬到 10 分鐘重跑才起來（設定檔沒有進版控）。
  - 沒動後端與 API 型別，沒跑 pytest 與 `contract:check`；未驗證 Safari／iOS 實機。

## 2026-10-05 官網後台第九輪 UI/UX：接待少點幾下、說明收起來、字級 token（`feature/admin-ux9-20261005`，10-05 已部署 main `5404854`）

使用者要「看看後台 UI/UX 還有哪裡可以優化，先給方向」：對 origin/main 用拋棄式測試庫灌資料，桌機 1440、手機 390 各拍 31 頁，加自動偵測與歷輪定案對照，評 28/40（09-29 是 26/40），給了四個方向；使用者說「都幫我處理」。規則見 DESIGN.md「官網後台第九輪 UX」。

- **接待**：案件列表與總覽「今天的參觀」名單，場次開始後直接有「到了／沒來」（先確認，寫出家長與場次；招生入學開著時講明會建立招生訪視）。案件明細的改期一律先收成連結、說明改白話；手機明細改成撥號 → 處理 → 聯絡紀錄 → 家長資料（聯絡紀錄從約 1300px 提到約 650px）。
- **篩選**：桌機也收進「更多篩選」，已套用的條件列成可以逐一拿掉的標籤（從總覽點進來也看得到套了什麼）；分頁數字改中性灰（只有舊需求「待處理」暖黃）；面板標題寫目前看哪一組；1280 寬表格原本橫捲 30px，收欄寬後不捲、參觀時間不折行。
- **減噪**：天天用的 8 個頁面頁首說明只留一句，其餘收進「說明」展開；明細不再固定列出官網已不問的參觀人數／想了解的事／同意紀錄（有值的舊資料照列）；總覽「新需求待聯絡」「待園方確認」有數字才出現（第七輪待裁定，使用者交由我決定）；招生看板拿掉和欄標題重複的數字列，欄標題對齊。
- **內容編輯**：有修改時狀態列給「存草稿並預覽 ↗」（點擊當下開分頁、存好才換成預覽頁，存不成功就關掉）。寬螢幕右側嵌即時預覽要動 web 的 `/preview`，這輪沒做。
- **視覺系統**：字級收成 `style.css` 十級 token（12–28，285 處 px 換掉；11→12、17→18、26→24），彩色側條（招生卡片、月曆有預約的色塊）改細框或拿掉，統計長條拿掉 `transition: width`；`ux20261005.test.ts` 守門。使用者列表的「停用帳號」「解除綁定並登出」收進每列「更多」，發布紀錄的「整站還原到這次」改成靠右灰色文字鈕；場次頁「自己設定」按鈕對齊。
- **刻意沒改**：案件明細「頂欄＋返回連結＋家長姓名」三層（返回連結帶著列表篩選，拿掉反而難用）；各校預約方式頁一次看五校狀態（不在這輪四個方向內）。
- **驗證**（Node 22.23.2）：
  - admin：`vue-tsc -b` 與 `vite build` 通過；vitest 93 檔 1160 項通過（新增 `ux20261005.test.ts` 29 項，含字級、側條、layout 動畫三條守門；9 項舊測試照新規則改寫）。`npx impeccable detect admin/src` 從 6 筆降到 2 筆，剩下兩筆是評析時判定的誤報（章節導覽灰軌、用邊框畫的展開三角形）。
  - stack e2e（`E2E_DB_NAME=ivy_website_ux9_e2e_test`、埠 8797／3797）：整套 71 過 2 敗，敗的是視覺基準「案件明細」（預期中的改動）與它連帶的「各校預約方式」（worker 重啟後 `beforeAll` 用同一個識別碼重送預約被擋）。重拍 `visit-detail`、`users` 兩張基準（舊的案件明細基準本來就過時：側欄還寫「分校頁」、有 10-03 已拿掉的參觀人數），再跑 `visual` 6 項全過；a11y（axe）、鍵盤、角色、接待、招生流程都過。
  - 拋棄式測試庫實際操作（Playwright，桌機 1440／1280、手機 390 櫃台帳號）：列表 3 列「到了／沒來」、按下確認後剩 2 列；1280 寬表格不再橫捲、參觀時間不折行；手機明細聯絡紀錄在 653px、家長資料在 901px；手機套用篩選時搜尋框維持 218px；「存草稿並預覽」點擊當下開分頁並導到預覽網址。
  - 沒動後端與 API 型別，沒跑 pytest 與 `contract:check`；未驗證 Safari／iOS 實機、正式站。

## 2026-10-05 效能第四輪：官網字型與圖片、後台按需引入、後端熱路徑、CI 平行（`feature/perf-20261005`，10-05 已部署 main `bcf6005`）

使用者問「專案在效能上有哪裡可以優化」，看完盤點後說「都幫我處理」。規則見 DESIGN.md「效能第四輪」；量測腳本與數字在 `output/playwright/perf-audit-20261005/`（擋非 GET，不寫正式站統計）。

- **官網字型**：LINE Seed 分片改依各頁用字分組（`scripts/page-font-chars.cjs` 從正式站收集 → `scripts/subset-critical-fonts.py` 的 `cluster()`）。每頁 LINE Seed 下載量（同一份用字）：首頁 184→50 KB、/about 387→48、/curriculum 417→59、/admission 336→60、/anniversary 525→72、/news 254→39、/visit 171→36。
- **官網圖片**：響應式圖片預設補 1600w（30 張，`--only` 更新）；預約頁校區卡在 DPR ≥ 2.5 手機挑 800w；30 週年時間軸貼圖改成線頭快走到才逐張載（桌機前 6 秒圖片 2680→1528 KB）；刪 9 支沒被引用的舊雜湊影片（約 28 MB），影片產生器之後自己清。
- **後台**：Element Plus 元件 JS 改按需引入（`unplugin-vue-components`，只解析 Element Plus、不產生 d.ts，型別狀態與原本相同）。入口 JS 849→159 KB（brotli 218→約 49 KB）。**樣式維持整包、在 `style.css` 之前載入**：先試過連樣式一起按需（CSS brotli 42→8.6 KB），元件 CSS 跟著各頁 chunk 晚到、同權重蓋掉 `style.css` 的覆寫，stack 視覺基準三頁差 2–4%（表格列高、輸入框邊框），改回後 CSS 檔與正式站同一個雜湊。
- **後端**：`/public/site` 程序內快取（讀取時用 release／停用分校／台北日期＋素材指紋判斷，命中只付兩個輕量查詢，本文與 ETag 逐位元組相同）；telemetry 與公開點擊的限流檢查合成一個交易（原本 4 個）；`GET /public/booking-config/{campus}` 改唯讀；預約 CSV 匯出改串流（REPEATABLE READ 快照，稽核筆數＝輸出筆數）；migration `4373bcc82d9d` 補預約案件、時段、稽核紀錄的索引（只建索引、不改資料）。
- **CI**：後端 pytest 用 pytest-split 依 `backend/.test_durations` 分 3 組平行；uv 改 `astral-sh/setup-uv`（v10.2.0，以 `backend/uv.lock` 快取）。
- **刻意沒改**：根層 `/assets/*` 維持一天快取（9 月有 5 批同檔名換圖）；站內換頁不會重抓 `/api/published-site`（線上實測，盤點時誤判）。
- **本機 A/B**（origin/main 與本分支各一份 production build，都讀正式站已發布內容；手機 1.6 Mbps／150 ms／CPU 4×、DPR3）：

  | 頁面 | LCP（前→後） | 總傳輸（前→後） |
  |---|---|---|
  | / | 1.70→1.60 s | 761→627 KB |
  | /about | 3.58→2.64 s | 1168→796 KB |
  | /curriculum | 2.67→2.48 s | 844→486 KB |
  | /environment | 3.73→2.57 s | 1388→1130 KB |
  | /admission | 2.36→2.17 s | 838→562 KB |
  | /visit | 5.42→3.40 s | 1203→670 KB |
  | /anniversary | 3.59→3.43 s | 1229→779 KB |
  | /news | 0.72→0.69 s | 684→468 KB |

  CLS 都是 0；本機沒有 edge 往返，LCP 絕對值比線上低，看相對差。
- **驗證**（Node 22.23.2）：
  - web：`nuxt typecheck` 通過；vitest 80 檔 829 項通過（`title-fonts.spec.ts` 新增每頁分片在 inline、每頁 100 KB 預算）。新舊兩版 8 頁 × 桌機／手機截圖逐像素比對，只有每次隨機的水彩暈染不同。30 週年頁桌機（WebGL）從頭捲到結尾：五張卡立起、校徽印進 0，與 origin/main 相同。
  - admin：`vue-tsc -b` 與 `vite build` 通過；vitest 92 檔 1131 項通過。
  - backend（獨立測試庫）：全套 1531 passed、1 skipped（本機沒有 zscale 的 HLG 測試），9 分鐘；`--store-durations` 產生 `.test_durations` 後第 2、3 組單獨跑也全過（各約 2.8 分鐘，沒有順序相依）。migration upgrade／downgrade／upgrade 與 `deploy/check_schema.py` 通過；`npm run contract:check` 一致。
  - stack e2e（`E2E_DB_NAME=ivy_website_perf1005_e2e_test`、埠 8795／3795）：74 過 1 敗，敗的是既有間歇的 `media.spec`（讀後台 API 的 `payload.photo` 時存檔還沒完成，在檢查官網之前），單獨連跑 3 次都過（含發布後官網出現新圖）。`visual.spec` 與 origin/main 對照組同條件都 6 項全過。
  - 未驗證：Safari／iOS 實機、正式站、CI 上三組平行實際耗時（本機估各約 3 分鐘）。

## 2026-10-05 官網公開輸出再拿掉原型預約示範資料（`feature/booking-demo-fields-20261005`，10-05 已部署 main `7d132eb`）

使用者看完 10-04 的回報後說「booking.fields 也幫我清掉」。盤點 `booking` 時發現同一個物件裡另外三個欄位官網也沒讀，而且是原型的示範文字，一併拿掉：

- **拿掉**（`web/app/utils/public-copy.ts` 的 `RETIRED.booking`）：`fields`（原型表單欄位清單，含已拿掉的「想先了解的事」與 `demo-consent` 同意勾選）、`demoNote`（「這是官網互動提案，請使用測試資料。資料不會送出或儲存…」）、`steps`（含「示範完成，尚未送出預約。」）、`isDemo`。這四個在正式站每一頁的 HTML 都看得到。
- **型別**：`BookingContent` 只剩 `privacyNotice`、`ctaLabel`、`ctaLabelEn`，刪除 `BookingField`。`VisitForm` 雖然收 `booking` prop 但沒讀任何欄位（家長看到的隱私說明走後端 `/booking` API），不動。
- **不動**：兩份 fixture（後端也不讀這四個欄位，只是原型抽取時原樣留下）、後端、後台、API 契約。

**驗證**（Node 22.23.2）：
- 先在 `web/tests/public-copy.spec.ts` 加斷言（公開輸出不含「這是官網互動提案」「示範完成，尚未送出預約」「demo-consent」，`booking` 只剩 `ctaLabel`、`ctaLabelEn`），在未修改版確認紅燈再改。
- web：`nuxt typecheck` 通過（沒有 WARN）；vitest 80 檔 817 項通過。
- stack e2e（`npm run e2e:build` 後整套，`E2E_DB_NAME=ivy_website_bookingdemo_e2e_test`、埠 8782／3782）：75 項全過。
- 未驗證：Safari／iOS 實機、正式站。

## 2026-10-04 30 週年分頁 v2：孩子畫的高雄地圖、畫進 0 的結尾、30 支蠟筆蠟燭（`feature/anniversary-v2-20261004`）

使用者要「依對我的了解自己找主題，優化 /anniversary 除了 30 週年影片的內容，盡量展示前端能力」。規則見 DESIGN.md「30 週年分頁 v2」，規格 `docs/superpowers/specs/2026-10-04-anniversary-v2-design.md`。

- **正式站實測到的問題**：2006–2019、2022–2027 時間軸右側約兩個畫面高只有年份；蠟筆線停在左下角，跟影片結尾「孩子跳進 0 變成校徽」沒接上；2027 顯示「第 31 年」。
- **新增**：時間軸旁黏住的「孩子畫的高雄地圖」（真實區界、湖、河與五校門牌座標，跟著年份長出校園與路線）；結尾線畫成 30、孩子跳進 0、校徽印在 0 裡；「幫常春藤吹蠟燭」（按住、劃過、麥克風三種吹法，Web Audio 音樂盒生日快樂歌）；畫板復原／重播／分享與蠟筆沙沙聲；拼圖格子彈簧。2027 改寫「滿 30 年」。
- **資安標頭**：`/anniversary` 文件改 `microphone=(self)`，其他頁不變（`tests/security-headers.spec.ts`）。
- **拿掉開發輔助用字**（使用者看完預覽後要求）：首屏海報說明、各段操作說明、「畫紙準備中」、蠟燭狀態字與麥克風說明、地圖「位置依門牌估算」；地圖只留授權要求的署名，蠟燭剩幾支只在吹到一半時出現。之後 `test:website` 78 檔 793 項、typecheck 通過，Playwright 1440／390 無 console 錯誤、無橫向捲動。
- **rebase 到 main `5f6a0e8` 之後重驗**：web typecheck 通過、`test:website` 78 檔 789 項（main 的分校頁清理刪了幾項自己的測試）、`nuxt build` 通過；production server：`/anniversary` 是 `microphone=(self)`、`/` 與 `/about` 仍是 `microphone=()`，1440／390 開場→略過→整頁往下往回捲無 console 錯誤、無橫向捲動，按住吹氣時「還有 N 支」從 28 數到 1。沒跑 stack e2e（沒有任何 e2e 涵蓋這頁或資安標頭，這次也沒動後端、後台、預約）。
- **地圖資料**：`node scripts/build-anniversary-map.mjs [--fetch]` 產生 `web/app/utils/anniversary/map-data.ts`。
- **驗證**（Node 22）：
  - `test:website` 78 檔 792 項全過（新增 `anniversary-v2.spec.ts` 20 項：地圖資料與年份→地圖、結尾路徑與版面、蠟燭風場、吹氣判斷、生日快樂歌音高、禁用字與 tokens；`security-headers.spec.ts` 加麥克風標頭）；web typecheck 通過；`nuxt build` 通過（兩則 postcss Lexical 警告是首頁 hero 既有的）。
  - production server（fixture）：`/anniversary` 200、`Permissions-Policy` 為 `microphone=(self)`，`/about` 仍是 `microphone=()`；HTML gzip 66.5KB（地圖靜態線條改成掛上後才輸出，原本 72.9KB）。
  - Playwright：1440×900、1366×650、1280×800、1100×800、768×1024、390×844 往下往回捲、減少動態、第一次進站開場自動播放→略過→飛進海報，都沒有 console 錯誤、沒有橫向捲動；axe（wcag2a/aa、best-practice）桌機與手機 0 項。
  - 蠟燭：滑鼠劃過、按住按鈕吹熄、再點一次；麥克風用 Chrome 假裝置餵自製 WAV——寬頻氣流聲約 1 秒吹熄 30 支、吹完自動關麥克風，同樣響的純音不會熄；從別頁站內換頁進來時按麥克風會重新載入 `/anniversary#anni-cake` 一次。
  - 畫板：畫三筆→⌘Z／Ctrl+Z 各復原一筆→重播→存圖與分享按鈕。
  - 未驗證：真人對手機麥克風吹氣（iOS Safari／Android Chrome）、實機 Safari 的 `<use>` 與 container query、聲音實際聽感、stack e2e。

## 2026-10-04 資安掃描複核：15 項中 13 項 main 已修，補 3 處（`fix/security-scan-20261004`，10-05 隨 main `ba32b9b` 部署）

使用者交來 Codex Security 掃描報告（15 項：中 7、低 8）。報告掃的是 `feature/website-admin` 的 `d11d7e79`，落後 `origin/main` 655 個 commit；逐條對 main `15001574` 複核：

- **main 已修（13 項）**：官網代理本文上限與串流上傳（#1 #2 #5，`web/server/routes/api/website/v1/[...].ts` 先驗 Content-Length、chunked 回 411）；訪客 IP 從 X-Forwarded-For 右邊取（#4，`web/shared/request-guard.ts`）；API 解析前限本文、素材上傳先驗 session（#7，`backend/app/common/body_limit.py`）；素材改 FileResponse／串流供檔（#3 #15）；帳號鎖在驗密碼之前（#6）；儀表板通知失敗數依校區（#8）；素材解碼丟 thread 且限 2 件（#10）；到期占位不計名額（#11）；`hide_parameters`（#12 的綁定參數部分）；換發 session 鎖 token 列（#13）；匿名化清聯絡紀錄並回補舊案、年齡與聯絡時段已是選項代碼（#14 的主要部分）。
- **這次補的 3 處**：
  - #12 殘留：asyncpg 例外字串帶 PostgreSQL 的 `DETAIL`（違反 NOT NULL／CHECK 時整列內容、唯一鍵衝突的鍵值），`hide_parameters` 管不到。`backend/app/logging_config.py` 新增 `RedactDatabaseErrorDetail`，掛在 root 與 uvicorn 的 handler 上，格式化堆疊時遮掉 DETAIL 與參數編碼錯誤裡的值；例外類別、錯誤本文、約束與資料表名稱照留。
  - #14 殘留：已匿名化的案件仍可新增聯絡紀錄（要等下一輪清理才補清）。改回 409 `VISIT_REQUEST_ANONYMIZED`；`lock_editable` 在列鎖內重讀 `anonymized_at`，與清理互斥。
  - #9：`design/entrance-curtain-a-velvet-20260922/render-posters.cjs` 本機靜態伺服器用 `startsWith(root)` 判斷，`%2e%2e%2f` 可讀到同前綴兄弟目錄。改用 `path.relative` 判斷、錯誤編碼回 403；不加 realpath 檢查（本機 worktree 常把 `web/node_modules` symlink 到別處）。
- 沒有 migration、API 契約不變（`export_openapi.py --check` 一致）、後台與官網前端沒改。
- 沒處理：`versions/before-seo-performance-20260921-203736` 快照裡的舊代理（#5 附帶，快照不部署、不修改）。
- **驗證**（本機 PostgreSQL，獨立測試庫 `ivy_website_test_secscan`）：
  - 先寫測試、在未修正版確認紅燈再修：`test_retention_policy.py::test_anonymized_case_rejects_new_contact_notes`（原本 201）；`test_secfix_platform.py` 新增 3 項（NOT NULL 違規的 `Failing row contains (…)` 原本整段進日誌、參數編碼錯誤、`configure_logging` 掛到 root 與 uvicorn handler）。
  - 後端全套 1392 passed（機器同時有別的 session 跑測試，耗時 1 小時 41 分）；`export_openapi.py --check` 一致。
  - 以 uvicorn 的 `LOGGING_CONFIG` 加 `configure_logging()` 實際記一筆，`uvicorn.error` 與 `app.*` 輸出都不含原值。
  - `render-posters.cjs`：`node --check` 通過；`resolveInRoot` 對 `%2e%2e%2f<同前綴兄弟目錄>`、`..%2f`、`%00`、錯誤編碼都回 null（舊版放行兄弟目錄），`poster.html` 與 `web/node_modules/three` 照常解析。沒有實際重產海報。
  - 未驗證：web／admin（沒改）、stack e2e、正式站。

## 2026-10-04 後台拿掉官網已不顯示的舊欄位：首屏小標、校園探索熱點（`feature/admin-legacy-fields-20261004`，10-05 已部署 main `5f6a0e8`）

使用者：「後台現在有舊的設計的欄位，可以幫我處理掉嗎」。10-03 的 `83ed17db` 已拿掉常見問題兩頁、分校頁預約橫幅與五校介紹的簡介／詳細介紹／首屏焦點；正式後台只剩兩處「官網不顯示、後台還能編」：首頁大圖標語的「標語上方的小標」（09-30 首屏改版拿掉）與校園探索的熱點（分校頁 10-03 拿掉，環境頁只用場景照片、名稱、說明）。範圍經使用者選定：後台＋後端規則＋官網死碼，後端 schema 舊欄位與已存資料不動。

- **後台**：「首頁大圖標語」拿掉小標欄位；「校園探索」拿掉圖釘、點照片加熱點、拖曳／方向鍵／座標、熱點名稱／說明／提問、上下移與「熱點待複核」，只留場景名稱、照片、說明與場景排序，預覽改成跟環境頁一樣原比例整張顯示（不再是 8:5 拉滿）。舊值（小標、舊場景的熱點）照原樣存回。素材庫替換對話框拿掉「熱點要重新複核」警告；刪掉沒人用的字數提示（小標、熱點說明、分校頁介紹、FAQ、預約橫幅）與 `bannerTitlePreview`／`BANNER_DEFAULTS`、沒人用的 `--on-photo-border`／`--on-photo-shadow`。順手修：「新增場景」按鈕原本夾在 `role="tablist"` 裡（axe critical `aria-required-children`，main 就有），移到 tablist 外。
- **後端**：`HomeHeroPayload.eyebrow` 改選填（預設空字串）；`TourScenePayload.spots` 改選填（0–8 個，舊熱點照原規則驗證）；拿掉 `_mark_tour_spots_for_review`（換照片自動標待複核）與 `_tour_publish_blocker`，上線前存下、標成待複核的草稿也能直接發布。`spots_reviewed` 欄位保留只為舊版本可讀。沒有 migration、不改已存資料；契約只有一行說明文字（已 `contract:generate`）。
- **官網**：刪掉沒人引用的 `CampusTour.vue`、`CampusFaq.vue`、`CampusTestimonials.vue` 與它們的全站 CSS（`styles.css`／`performance.css` 約 8.8KB）；`content-overlay.ts` 拿掉常見問題合併（`mergeCampusFaq`）與沒人讀的欄位轉換（小標、五校區塊說明、出處說明、分校簡介／詳細介紹／臉書備註／首屏焦點、同意文字、預約橫幅、熱點），草稿預覽不再抓 `campus_faq`／`shared_faq`。公開輸出（`public-copy.ts` 的 `withoutRetiredFields`）拿掉這些舊欄位，頁面資料不再帶原型的示範同意文字與常見問題；整份內容 JSON 少約 15.6KB（39.5%，未壓縮）。`site-fixture.json` 不動（後端初始化內容要讀）。
- **DESIGN.md**：「後台欄位要對得上官網」補 10-04；「校園探索後台畫布 8:5」「校園探索照片一定要 8:5」標作廢。

**驗證**（Node 22.23.2；本機 PostgreSQL，獨立測試庫 `ivy_website_legacyfields_test`）：
- 後端：先改 `test_content_rules.py`（沒有熱點的場景可存可發、換照片不擋發布、待複核舊草稿可發、首屏不帶小標可存），在未修正版確認 4 項紅燈再修；整套 pytest 1391 passed。
- admin：vue-tsc 通過；vitest 88 檔 1078 項通過（tablist 修正後再跑校園探索相關 7 檔 150 項通過）。
- web：`nuxt typecheck` 通過；vitest 77 檔 767 項通過（基準比對 `overlay-baseline-20260925.json` 改成先拿掉舊欄位再比，檔案本身沒動）。
- `npm run contract:check` 一致。
- 實機（`tests/stack/start-api.sh` 起拋棄式 API＋admin vite＋nuxt dev live 模式，Playwright 桌機 1440×900、手機 390×844）：兩頁都沒有熱點與小標；把義華舊場景標成待複核、再新增一個場景後發布回 200，新場景 `spots: []`、舊場景 3 個熱點照原樣保留；小標存檔後原值保留。axe：兩頁剩 moderate `heading-order`（後台共通），沒有 serious／critical。`/`、`/environment`、`/visit`、`/about` SSR 200，新場景有渲染，HTML 裡沒有 `spots`、`faq`、`fbNote`、`heroPhotoPos`、原型示範文字。
- stack e2e（`npm run e2e:build` 後整套，`E2E_DB_NAME=ivy_website_legacyfields_e2e_test`、埠 8781／3781）：72 項 71 過；`media.spec.ts`「素材庫上傳照片…發布到官網」失敗（`home_about` 的 `payload.photo` 讀回不符），單獨重跑一次仍失敗、第二次通過，是 main 既有的間歇問題（這次沒動 home_about 與素材選取）。
- 未驗證：Safari／iOS 實機、正式站。

**合併注意**：未合併的 `feature/page-cms-20261004`（`content-overlay.ts` 的 `ContentOverlay` 介面與 campus_profile 附近、`overlay-baseline` JSON、`labels.ts`）與 `feature/media-jobs-20261003`（`content-overlay.ts` 首屏與孩子的一天段落、`MediaSlotField`）改到相鄰段落，後合併的一方會有小衝突。

## 2026-10-04 素材背景轉檔（`feature/media-jobs-20261003`，10-05 已部署 main `11ccc8e`）

影片上傳改成背景轉檔（poster＋桌機／手機 H.264），官網改播轉檔版本；圖片多中圖。規則見 DESIGN.md「素材背景轉檔」。已 merge origin/main `d559cae6`。

- **後端**：新表 `media_jobs`（migration `e5b9c3a7d214`，接在參觀後追蹤的 `b8e3f1a6c4d7` 之後，只新增表與 enum 值）、`app/media/jobs.py`、`app/workers/media_loop.py`、`POST /admin/media/{id}/retry`、指令 `transcode-media-videos [--apply]`；`WEBSITE_MEDIA_VIDEO_PROCESSING`（正式站預設 background）。health 的 `media_jobs.enabled` 看迴圈是否還在跑。
- **後台**：素材庫、選影片、影片版位、上傳清單、替換流程顯示轉檔狀態；處理中可「編輯」，失敗只有「重新處理」。
- **官網**：`slotVideoSrc` 依桌機／手機選轉檔版本，沒有就用原檔；處理中的影片草稿預覽退回內建影片。
- **和計畫不同的地方**：已是可直接播的 H.264 且轉檔版本不小於原檔 90% 時沿用原檔、不寫衍生檔；回補候選排除已有 done 工作與超過 10 分鐘的影片，沒有 `--force`，之後改參數要手動清 `media_jobs`；停機時先放回工作、再中止執行中的 ffmpeg，抽 poster 的 ffmpeg／ffprobe 仍不可中止（最多約 30／15 秒）。
- **已知限制**：inline 模式（本機開發、測試、`import-site-assets`）在呼叫端交易內等 ffmpeg，長影片可能撞 idle_in_transaction 300 秒，正式站全新匯入長影片要先改設 background；`regenerate-media-variants --apply` 因「缺中圖」會把每張圖的縮圖／中圖／大圖全部重產，全站圖片網址會換一次（瀏覽器與 CDN 快取失效一次）；桌機五欄網格的失敗卡片，動作列排成兩行。
- **驗證**（2026-10-04，HEAD `096be30c`）：alembic merge 後只有一個 head `e5b9c3a7d214`，downgrade -1／upgrade 成功；後端 pytest 全套（獨立測試庫）1432 passed、1 skipped（HLG 整合測試，本機 ffmpeg 沒有 zscale）、484 秒；`npm --prefix web run typecheck` 通過、`npm run test:website` 75 檔 757 項全過；`npm --prefix admin run typecheck` 通過、`npm --prefix admin run test:unit` 88 檔 1065 項全過；`npm run contract:check` 一致；stack e2e（`E2E_DB_NAME=ivy_website_mediajobs_e2e_test E2E_API_PORT=8751 E2E_WEB_PORT=3751`）70 passed（2.8 分），含新的 `media-video.spec.ts`。畫面檢查（Playwright 1440×900、390×844）：上傳→處理中→約 4.5 秒自動變可用；首屏影片版位選處理中影片→說明→自動更新；失敗→「重新處理」→轉好；兩種寬度沒有橫向溢出。
- **轉檔成本**（本機 Apple 8 核，轉檔限 2 執行緒，`/usr/bin/time -l`）：孩子的一天桌機母帶（25 秒、1280×720、24fps）→ 桌機版 10.1 秒、峰值記憶體約 235 MB、CPU 約 1.8 核、輸出 7.8 MB；手機版 8.3 秒、約 237 MB、4.8 MB；合成 4K60 6 秒來源 → 桌機版 3.0 秒、約 524 MB。Railway api 容器若只有 2 vCPU，轉檔期間 API 只分到很少 CPU（已 nice 10）；記憶體要拿正式站方案上限來判斷。
- **未驗證**：正式站 ffmpeg 有沒有 zscale（HLG 整合測試本機 skip，push 後要確認 CI 是 pass 不是 skip）、Railway api 記憶體與 `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`、iOS Safari 實機播放轉檔版本、HDR 實片轉色調畫質、正式站回補。
- **需要使用者決定**：(1) 轉檔參數（預設 CRF 20／26、長邊 1920、30fps、不帶聲音、上限 10 分鐘）；(2) Railway api 容器記憶體與 CPU 夠不夠，不夠就升級方案或另開 worker 服務（付費，需本人同意）；(3) 失敗影片不計配額（預設接受）；(4) 正式站回補何時跑，指令見 `deploy/README.md`「素材背景轉檔上線步驟」，由本人執行。

## 2026-10-04 關於常春藤頁開放後台編輯（`feature/page-cms-20261004`，階段 B，10-05 已部署 main `11ccc8e`）

接在階段 A（特色教學頁）之後，同一個分支。

- **後台**：「全站與素材 → 關於常春藤頁」可改首屏、四個章名、一路走來（含沿革五站的年份與說明）、全人教育、我們的期許、結尾，以及三張照片；不開放六大領域與核心素養、家長怎麼說、卡紙位置與顏色、目次標題、紀念章樣式。內容種類 `about_page`，草稿預覽 `?page=about`。
- **官網**：`/about` 讀已發布內容，沒發布過就顯示改版前的內建內容。沿革年份可改，民國年自動換算；`/about` 的搜尋標題、描述與首頁 JSON-LD 的創立年份讀沿革第一站，預設 1997 時輸出不變。30 週年頁與 `llms.txt` 的 1997 仍寫死。
- **規則**：字數兩層（後端硬上限、後台建議值）；一路走來標題逐行上限第一行 6、第二三行 7（避開紀念章）；沿革年份要由早到晚，後台即時紅字提醒；細節見 `DESIGN.md` 最上方「關於常春藤頁」。
- **驗證**（2026-10-04，HEAD `70eb1991`，已合併 origin/main `eab7df4f`）：
  - 後端全套（獨立測試庫）1425 passed（機器負載高，16 分）。
  - 官網 `npm --prefix web run typecheck` 通過；`npm run test:website` 78 檔 792 項全過（`web/vitest.config.ts` 加了 plugin-vue 與 `~` 別名，給 AboutContent 的 SSR 渲染測試用；plugin-vue 是 Nuxt 的間接依賴，沒寫進 package.json）。
  - 後台 `npm --prefix admin run typecheck` 通過；`npm --prefix admin run test:unit` 在另一個 session 跑 ivy-backend 全套、load average 15–40 時，每次有 10–23 項 5 秒逾時，失敗的檔每次不同，單獨重跑通過；加 `--testTimeout=20000` 全套 90 檔 1100 項全過；中等負載下新測試最慢約 1.9 秒（既有 cmsUx 約 2.0 秒）。
  - `npm run contract:check` 一致。
  - 畫面零差異：`/about` 與 `/curriculum` 的 SSR `<main>` 和改版前比對為空；stack 起 API 跑 `initialize-content`（後台已發布路徑）後，兩頁的 `<main>`（去掉 scoped hash）與內建內容相同。
  - 版面硬上限：`node scripts/page-copy-stress.cjs /about` 在 390／820／901／1024／1440 通過，含「一路走來標題 vs 紀念章」重疊檢查。
  - stack e2e（`E2E_DB_NAME=ivy_website_pagecms_e2e_test E2E_API_PORT=8761 E2E_WEB_PORT=3761`）71 passed（3.3 分），hydration 與 axe 檢查新加入 `/about`，都通過；visual 基準沒有更新。
- **未驗證**：實機 iOS／Android、正式站；後台草稿預覽 `/preview?page=about` 只有單元測試，沒在瀏覽器登入後打開看過；後台換照片後在已發布頁面的實際裁切只有單元測試。

## 2026-10-04 特色教學頁開放後台編輯（`feature/page-cms-20261004`，階段 A，10-05 已部署 main `11ccc8e`）

使用者 2026-10-03 裁定文字與照片都開放；章節數量與版面結構固定。

- **後台**：「全站與素材 → 特色教學頁」可改所有段落文字與首屏、年段、課程方向、兒童美術館作品、五件事的照片；清單項目數固定，不能新增、刪除、排序；不開放英文小字、章節編號、年段名稱與年齡、顏料與版面。內容種類 `curriculum_page`，草稿預覽 `?page=curriculum`。
- **官網**：`/curriculum` 讀已發布內容，沒發布過就顯示改版前的內建內容，照片留空也用內建圖。
- **規則**：字數兩層（後端硬上限擋存檔、後台建議值提醒）；品德培養的引言上限 10、說明 20；後台選了照片沒設焦點時官網置中；教學理念超字數時 422 指到第幾項。細節見 `DESIGN.md` 最上方。
- **驗證**（2026-10-04，HEAD `53d1890a`，已合併 origin/main `d559cae6`）：
  - 後端全套（獨立測試庫）1397 passed、1 failed：`test_content_publishing_workflow.py::test_seed_from_fixture_refuses_to_overwrite_and_validates` 因初始化多了特色教學頁而 `assert 19 == 18`，`53d1890` 已修，該檔 19 passed。
  - 官網 `npm --prefix web run typecheck` 通過；`npm run test:website` 76 檔 766 項全過。
  - 後台 `npm --prefix admin run typecheck` 通過；`npm --prefix admin run test:unit` 89 檔 1078 項全過。
  - `npm run contract:check` 一致（payload 是 dict，契約沒變）。
  - 畫面零差異：`scripts/page-ssr-snapshot.cjs` 改版前後 `/curriculum` SSR `<main>` diff 為空；stack 起 API 跑 `initialize-content`（後台已發布路徑）後，`/curriculum` 的 `<main>`（去掉 scoped hash）與內建內容相同。截圖兩次連抓像素就不同（動態、影片幀），只當人工參考。
  - 版面硬上限：`node scripts/page-copy-stress.cjs /curriculum` 在 390／820／1024／1440 全過。
  - stack e2e（`E2E_DB_NAME=ivy_website_pagecms_e2e_test E2E_API_PORT=8761 E2E_WEB_PORT=3761`）69 passed（2.6 分），visual 基準沒有更新。
- **未驗證**：實機 iOS／Android、正式站；「後台已發布且換了照片」的頁面上，沒設焦點時置中只有單元測試，沒在瀏覽器實測；`/about` 見上方階段 B 段落。
- **分支與合併**：已合併 origin/main `d559cae6`（重設密碼連結）。與 `feature/media-jobs-20261003`（背景轉檔）合併時 `web/app/utils/media-image.ts`、`content-overlay.ts`、`admin/src/api/labels.ts` 可自動合併，後合併者重跑 `contract:generate`；`backend/tests/test_content_initialize.py` 的初始化筆數與 `web/tests/fixtures/overlay-baseline-20260925.json` 之後新增初始化 kind 的分支都會撞到。

## 2026-10-04 參觀後追蹤：參觀案件與招生入學接成一條流程（`feature/admissions-follow-up-20261004`，10-04 已部署 main `bd22112`）

使用者要「家長完成參觀後可以有後續追蹤，參觀完成後案件自動導入招生入學，形成一整個流程」。規格 `docs/specs/2026-10-04-admissions-follow-up-design.md`（F-Q1 使用者回「不一定會聯絡」→ 不自動排第一次聯絡；附錄 A 是招生規格 Q1 的隱私權政策與保存天數擬稿）；規則見 DESIGN.md「招生入學」的「參觀後追蹤」。

- **後端**：migration `b8e3f1a6c4d7`（`recruitment_visits` 加 `follow_up_at`、`follow_up_owner_id`、`last_contacted_at` 與 CHECK；新表 `recruitment_contact_logs`；只新增、不改資料）。新模組 `admissions/follow_up.py`；新 API `/follow-ups`、`/records/{id}/contact-logs`、`/records/{id}/follow-up`、`/staff`；`/records` 加 `follow_up`、`owner` 篩選；到場建檔帶負責人（承辦人 → 標記的人）與預約上還沒到的下次聯絡；註冊、退出清掉下次聯絡；保存政策清聯絡內容；預約聯絡紀錄對已到場、已取消不再收下次聯絡（`FOLLOW_UP_NOT_TRACKED`）；總覽加 `admissions_follow_up_due`。匯出多 `recruitment_contact_logs` 延伸檔與 extensions 追蹤欄位（契約 README 記去向）。
- **後台**：招生入學「待追蹤」分頁（已到期／7 天內／未排定、負責人，網址 `fu`、`owner`）；記錄聯絡與改期對話框；歷程抽屜合併參觀前紀錄、招生事件、參觀後聯絡；看板卡片與訪視明細的下次聯絡；官網預約勾選多筆一次標記已到場；預約明細「參觀後追蹤」區塊；總覽待辦「參觀後該聯絡的家長」。
- **驗證**（Node 22.22；本機 PostgreSQL 16，測試庫 `ivy_website_test_followup`）：
  - 後端：新增 `test_admissions_follow_up.py`、`test_admissions_follow_up_schema.py` 共 25 項全過；整套 pytest 第一輪只有 `test_admissions_funnel.py::test_board_groups_cards_by_stage_and_term` 失敗（看板卡片多了 `follow_up_at`，已更新期望，該檔 29 項全過）；修正後第二輪整套 **1388 passed**（14 分 44 秒）；migration 升級、降一版、再升級都成功，`alembic heads` 只有一個。
  - `npm run contract:generate`、`contract:check` 一致；`python3 -m unittest discover -s deploy/tests` 20 項 OK。
  - admin：typecheck 通過、build 成功；vitest 1078 項通過、1 項失敗（`ux20260928F.test.ts` 午夜換日的日期多一個空格，沒改過的 HEAD 一樣失敗，是這台容器 Node 22.22 的 ICU 格式，不是本次改動）。新增 `admissionsFollowUp.test.ts` 21 項。
  - stack e2e（這個容器沒有 Google Chrome，用預裝 Chromium 以本機設定覆寫 `channel`，不進 repo）：`admissions-flow`、`admissions-follow-up`、`a11y`（含待追蹤分頁兩個網址）、`keyboard`、`roles` 共 44 項全過；截圖 `output/playwright/admissions-followups-*.png`、`admissions-contact-dialog-1440.png`。
  - 未驗證：stack e2e 全套、web（本次沒動）、Safari／iOS 實機、正式庫 migration。

## 2026-10-04 官網預約成功只通知園方一則（`fix/booking-notify-once-20261004`，10-04 已部署 main `bdab2ec`）

使用者回報：官網預約成功後，校區 LINE 群組同時收到「新的參觀需求」與「參觀預約已確認」兩則。原因是自選場次（09-30）把送單改成一律預約成立時，沿用了舊「自動確認模式」的寫法：`submit_visit_request` 先排 `visit_request_created`、再排 `visit_request_confirmed`，原本只有自動確認的校才會排第二則，改版後條件被拿掉，每筆都排兩則（LINE、站內通知、園方 Email 都是兩份）。這是 10-01 起列為待裁定的「送單兩則通知」，使用者 10-04 裁定合併。

- **後端**：送單只排 `visit_request_created`，標題由「新的參觀需求」改「新的參觀預約」（案件頁的用語是「排了場次的才叫預約」）。`visit_request_confirmed` 只留給園方確認補登的案件。成效統計的 `request_created`／`visit_confirmed` 兩個事件照記，不受影響。
- **後台**：`NOTIFICATION_KIND_LABELS` 同步改字；舊的站內通知紀錄（同一個 kind）也會顯示新標題。逾期提醒「新的參觀需求超過 24 小時尚未處理」、總覽「新的參觀需求還沒聯絡」講的是還沒排場次的案件，不改。
- **契約**：只有通知 schema 說明文字一行，已 `npm run contract:generate`。
- 沒有 migration。已在 outbox 裡排隊、還沒送出的 `visit_request_confirmed` 會照舊送出（只影響部署當下那幾分鐘的預約）。
- **驗證**（Node 22）：先把 `test_line_notifications.py::test_outbox_pushes_to_campus_group_once` 改成「只推一則、標題是新的參觀預約」，在未修正版上確認紅燈（推了 2 則）再修；把「兩則」寫死的 6 個測試檔改成一則。後端全套 1363 passed（獨立測試庫 `ivy_website_test_notifyonce`）；admin typecheck、vitest 87 檔 1056 項（`--maxWorkers=2`）；`contract:check` 一致。web 沒有改。未驗證：正式站真實 LINE 群組實收。

## 2026-10-04 預約頁背景大字不再被選校區蓋掉（`fix/visit-ghost-fit-20261004`，10-04 已部署 main `503ec36`）

使用者回報 `/visit` 背景大字「參觀」被切掉。原因是 10-02 收短迎賓區後，大字仍是固定字級（`clamp(142px,14vw,208px)`、手機 30vw），而且掛在整個 `.visit-page` 上，第二行落到下方 `.visit-content`，被它的底色蓋掉。10-03 `feature/website-admin` 上的 `cb9bc89` 是在收短前的版面把色帶撐高，跟 10-02 的裁定衝突，所以沒有併進 main。規則見 DESIGN.md「預約頁 UI／UX 優化（2026-10-02）」的迎賓區收短。

- **修法**：`VisitForm.vue` 把 `.visit-ghost` 移進 `<header class="visit-welcome">`。`visit-booking.css` 的 `.visit-ghost` 改成 `inset:0`＋`container-type:size`，`span` 字級取 `min(var(--visit-ghost-size),100cqh / 2.08)`，em 字距改寫在 `span`；手機改設 `--visit-ghost-size:30vw`。不支援 cqh 的瀏覽器退回原字級。
- **驗證**（Node 22）：
  - 新增 `web/tests/visit-ghost-20261004.spec.ts`（2 項，修改前紅燈）；`test:website` 77 檔 771 項全過；web typecheck 通過，沒有 WARN。
  - dev server（fixture）＋Playwright 量「參觀」的行框底與內容區上緣，涵蓋 1920×1080、1440×900、1280×720、1000×800、1024×768、961×700、960×900、768×1024、720×450、390×844、375×667、320×568。修改前有 9 組被蓋 15–241px，修改後 12 組都是 0，也沒有水平溢出。字級變化：1440 從 202 變 195px、1280×720 從 179 變 130px、1000 從 142 變 120px、390 從 117 變 101px；960 以下單欄維持原尺寸。
  - 未驗證：Safari／Firefox 實機、stack e2e。

## 2026-10-04 30 週年改成正式分頁：進主選單、頁尾、sitemap（`feature/anniversary-nav-20261004`，10-04 已部署 main `f935801`）

使用者看完不公開上線的 `/anniversary` 後說「幫我做成一個分頁沒關係」。規則見 DESIGN.md「30 週年分頁」。

- **入口**：fixture 主選單第五項「30 週年 / Anniversary」、頁尾連結（`web/server/data/site-fixture.json`；後台 `DEFAULT_PRIMARY_NAV`／`DEFAULT_FOOTER_LINKS` 同步）。正式站後台沒存過這兩個欄位，部署後直接生效。
- **SEO**：`anniversarySeo`（canonical、麵包屑、分享圖沿用首頁）、`sitemapXml`、`llmsTxt`；頁面改走 `usePageSeo`，拿掉頁面自己的 noindex（收錄照全站設定）。
- **統計**：`contentPages`、後端 telemetry `page` 列舉、`CTA_ENTRIES`（後端、web、後台標籤）加 `anniversary`；`<main data-cta-entry="anniversary">`；`npm run contract:generate` 重產契約。都是字串欄位，不需要 migration。
- **頁首**：五項在 1101–1126px 預約鈕超出視窗，1101–1180px 選單間距 32→20px。
- **驗證**（Node 22）：web `test:website` 76 檔 769 項（`media-slots` 基準快照加兩筆、`environment.spec` 選單斷言、`anniversary.spec` 改測正式分頁）、web typecheck；admin typecheck、vitest 87 檔 1056 項（`--maxWorkers=2`；同時開 dev server 跑時，案件／篩選類有 1–6 項計時偶發，還原成 main 也會發生）；後端 `test_traffic`／`test_analytics_funnel`／`test_site_structure_content` 79 項（獨立測試庫 `ivy_website_test_anninav`，跑完刪除）；`contract:check` 一致。dev server（fixture）＋Playwright：頁首 1920／1440／1366／1280／1200／1101–1180 每幾 px／1100／1024／1000／960／920／901 都一列、不重疊、沒有橫向捲動；桌機膠囊與手機選單面板第 05 項「30 週年」、頁尾有連結。

## 2026-10-04 30 週年分頁 `/anniversary`（`feature/anniversary-page-20261004`，10-04 已部署 main `9068de8`，不公開、不進導覽）

使用者要「依對我的了解自己找主題，做一個 30 週年分頁，盡量展示前端能力，並用《手牽手，走到 30》那支 30 秒影片當進入分頁的開場」。主題定為「孩子畫出的 30」：延續影片的米白水彩紙、綠色蠟筆與立體書卡片。規則見 DESIGN.md「30 週年分頁」。

- **頁面**：`pages/anniversary.vue`（noindex、不進 sitemap 與主選單）＋`AnniversaryContent.vue`＋`AnniversaryIntro.vue`；樣式 `assets/css/anniversary.css`（只用 tokens）；程式 `utils/anniversary/*`；頁首膠囊加 `/anniversary`。
  - 開場：第一次進站自動靜音播放（桌機橫式、手機直式各一支），可開聲音、略過；29.0 秒那一格整個畫面飛進首屏右邊的海報相框（FLIP）。
  - 1997 到 2027：往下捲蠟筆線跟著畫、紙偶在線頭走、翻牌年份與校園數；五校在成立那年像立體書立起，鉛筆線沿測地時間描出、再暈水彩（共用一個 WebGL2 畫到各自的 canvas），可翻面看校舍照片，附地址電話與各校 `BookingCta`；終點把 30 週年校徽印上去。
  - 孩子的作品拼成的 30：沿用特色教學頁的 8 件作品與替代文字，品牌字「30」切格拼圖，縮圖與格子互相亮起，點開燈箱。
  - 換你畫一個 30：WebGL2 蠟筆畫板（一筆用 MAX 混合、放開才依紙紋沉積），品牌五色加深綠、影片同一組「30」虛線導引，存成圖片只在使用者裝置。
- **素材**：`scripts/build-anniversary-media.py` 從展示作輸出（repo 外 `output/ivy-30th-20261003/`）壓影片、抽海報、複製素材場，檔名帶雜湊，產生 `utils/anniversary/media.ts`。影片桌機 11.6MB（1080p 3Mbps）、手機 6.0MB（720×1280）；其餘素材合計約 0.6MB。
- **驗證**（Node 22）：
  - `test:website` 76 檔 768 項全過（rebase 到 main `fb3757c` 後）（新增 `anniversary.spec.ts` 15 項：沿革和 /about 一字不差、作品和特色教學頁一致、禁用字、noindex、素材檔存在、拼圖相鄰不重複、導引幾何）、web typecheck 通過。
  - dev server（fixture）＋Playwright：1440×900 與 390×844 開場自動播放→略過→飛進相框對齊海報、時間軸六個位置、拼圖亮起與燈箱、畫板換色／關導引／存圖、重看開場（展開後有聲播放）、減少動態（不播開場、整頁直接畫完、年份照樣跟捲動）；console 無錯誤。
  - 未驗證：stack e2e、實機 iOS／Android 與 Safari、真人聽開場配樂。
- **業主裁定（10-04）**：先以不公開方式上線（noindex、不進選單與 sitemap）；30 週年校徽同意用在這頁。

## 2026-10-04 後台重設密碼改成寄連結（`feature/admin-password-reset-20261003`，10-04 已部署 main `d559cae`）

使用者 10-03 裁定：只做「總管理者寄重設連結」，登入頁不開放自助忘記密碼。本分支接在後台第八輪 UX 之後開發，期間已把含第一波（UX8＋成效統計）的 origin/main 合入。

- **後台**：「使用者」→「重設密碼」對話框多一種方式「寄重設連結到 <Email>」，「寄重設連結」選項永遠顯示：有寄信且帳號啟用時預設選它；沒設定寄信或目標帳號已停用時是停用狀態並附說明，只能「直接設定新密碼」（原本的做法，保留）。寄出後顯示寄到哪裡、幾點前有效。停用帳號點舊連結會看到「帳號已停用」。新頁 `/admin/reset-password` 不用登入，同事在這裡設定新密碼，完成後回登入頁。
- **API**：`POST /admin/users/{id}/password-reset-link`、`POST /auth/password-reset/verify`、`POST /auth/password-reset/complete`；`/auth/me` 的 `features.password_reset_email`。新表 `password_reset_tokens`（migration `d2b7f4c9e1a3`，只新增表）。
- **規則**：連結 30 分鐘、用一次，寄新的舊的就失效，DB 只存雜湊。信同步寄出，失敗就作廢連結、當場說明原因。設好新密碼後登出所有裝置、解除密碼登入暫停。停用帳號、本人改密碼、總管理者直接設新密碼也會作廢還沒用的連結；直接設新密碼也改成會解除密碼登入暫停（行為改變）。「保留直接設定新密碼」與「直接設定新密碼也會解除密碼登入暫停」兩點是使用者 2026-10-04 確認的。
- **驗證**（Node 22，2026-10-04，HEAD `abd244d`）：後端 pytest 全套 1363 passed；admin typecheck 無錯誤、vitest 1054 passed／2 failed（`admissionsRecords.test.ts` 兩項 5 秒逾時，單獨重跑 24 passed，本分支未動招生）；web typecheck 無錯誤、`npm run test:website` 753 passed；`contract:check` 一致；stack e2e 全套 69 passed（含新的 `password-reset.spec.ts`）。alembic 只有一個 head `d2b7f4c9e1a3`。
- **上線前**：正式站要有 `WEBSITE_SMTP_*` 與 `WEBSITE_ADMIN_ORIGIN`，才能寄重設連結（沒設時該選項停用並說明）。「直接設定新密碼也會解除密碼登入暫停」不論有沒有設定寄信，部署後就生效。push main＝正式部署，由使用者決定。

## 2026-10-04 官網後台第八輪 UX（`feature/admin-ux8-20261003`，10-04 已部署 main `b4bb570`）

09-28 稽核「還沒處理、需要決定的」表格裡使用者選的六項。錯誤定位（哪一則哪一欄）10-02 第七輪已做，這輪不動。規則見 DESIGN.md 同名段落。

- **長編輯頁段落目錄**：首頁消息、各校消息、入學資訊、孩子的一天、隱私權政策。1280 以上在表單右側黏住，較窄時是表單上方一排膠囊。
- **選圖統一**：`MediaFieldCard`（外觀）＋ `MediaSlotField`／`MediaRefField`（資料）。消息封面、內文圖片、分享圖、校園探索都改用；消息封面與內文圖片一樣必填、沒有「移除照片」（後端規定每則消息一定要有照片）。素材不是 ready 時標「處理中」「失敗」，並預留 `status` prop 與 `#status` slot 給背景轉檔計畫。
- **兩人同時處理同一案**：頁首「最後處理：誰・何時・做了什麼」；狀態轉換被擋時重讀並寫出現在的狀態；切回分頁超過 30 秒自動更新、同事剛改過就提示。後端錯誤訊息改寫中文狀態名。案件明細切回分頁重讀時，`focus` 與 `visibilitychange` 連續觸發只重讀一次；只有同事在重讀前之後真的有新動作才點名「某某剛剛…」，變動來自家長或系統時寫「這筆案件剛有更新，畫面已重新整理。」；靜默重讀失敗不蓋掉畫面與草稿，只提示「無法更新案件，畫面可能不是最新。」。
- **我承辦的案件**：總覽列最多 5 筆＋查看全部（不算待辦）；承辦人帳號已停用、還沒結案的算待辦（校區管理者以上）。列表加「只看未結案」與承辦人「承辦人已停用」。停用帳號時若對方還有未結案件，提醒件數。
- **登入逾時**：對話框有「在新分頁打開登入頁」；新分頁登入同一個帳號後這頁自動接續（仍要再按一次儲存），登入的是別的帳號就不接續。登入滿 12 小時前 15 分鐘提醒先儲存。自動接續先比對帳號、相同才寫入身分與 CSRF token；別的帳號在新分頁登入時，這一頁什麼都不寫入，繼續等原帳號登入。

**後端與契約**：`InvalidTransition` 訊息中文化；案件清單、分組計數、匯出加 `open=true`、`assignee=inactive`；`/admin/dashboard` 加 `my_open_cases`、`inactive_assignee_open_cases`；`/auth/me` 加 `session_max_expires_at`。沒有 migration。已跑 `npm run contract:check`。

**驗證**：Node 22，HEAD 6f41e38：後端 pytest 1299 passed；admin typecheck 0 error、vitest 79 檔 990 passed、build 成功；web typecheck 0 error、單元 75 檔 748 passed；`contract:check` 一致；stack e2e keyboard 10 passed、整套 68 passed（截圖基準沒變）。畫面量測（`output/ux8/`）：首頁消息、隱私權政策、分享圖、總覽在 1440／1280／390 都不橫向溢出；1280 與 1366 寬、隱私權政策填 60 字小標時表單仍是 720px、目錄在右側黏住；390 寬目錄是可橫捲的膠囊列、頁面不溢出；手機選圖按鈕 44px；點目錄會把焦點移到該段標題。

**未驗證**：Safari／iOS 實機；LINE 內建瀏覽器的 BroadcastChannel；兩個分頁真的換帳號登入的實機流程（只有單元測試）；總覽「我承辦的案件」與案件明細「最後處理」只有單元測試，沒有截圖。已知限制：沒有未儲存修改的分頁，在別的分頁換成另一個帳號登入後，會直接以那個帳號的身分回到原頁，登入頁的說明不會出現（和 main 原本閒置延長會切換帳號的行為相同）。

- **待使用者確認**：沒有承辦權限的唯讀角色看不到「我承辦的案件」（目前：要有案件讀取權限才顯示）；停用帳號不自動清掉承辦人（目前：只提示件數）；登入滿 12 小時前 15 分鐘提醒。

## 2026-10-04 成效統計補強：預約結果、五校比較、每日趨勢與班別（`feature/admin-analytics-phase1-20261003`，10-04 已部署 main `b4bb570`）

依 `docs/analysis/2026-09-30-enrollment-analytics-report.md` 階段 1；計畫 `docs/superpowers/plans/2026-10-03-admin-analytics-phase1.md`。規則見 DESIGN.md「成效統計補強」。

- **後端**：`GET /admin/analytics/booking-outcomes`（同批案件的結果、到場率、未到率、取消率、現在待處理三種，只列授權校區）、`/event-trend`（每日事件，台北日期）、`/class-distribution`（生日換算班別）；funnel 與 traffic 帶 `as_of`。待處理三種集中到 `booking/pending_kinds.py`，總覽與案件列表共用。不新增資料表、沒有 migration。
- **後台**：`components/analytics/` 新增五個元件；官網瀏覽加每日趨勢與 09/30 標記。三個新面板換期間／校區時，標題與說明列標的是「目前畫面上這批資料」的期間與校區；重抓中舊數字變淡、重抓失敗只顯示錯誤，不留舊數字。
- **驗證**（Node 22，HEAD 3f0fb96）：後端 pytest 1328 passed；admin typecheck 0 error、vitest 80 檔 994 passed、build 成功；web typecheck 0 error、單元 75 檔 748 passed；`contract:check` 一致；stack e2e keyboard 10 passed（含 `/analytics` 390／1440 不溢出），整套 66 passed／2 failed——`a11y.spec` 的入學 arrivals 頁在整套時 axe 逾時（單獨重跑通過），`media.spec` 是 main 既有的間歇失敗（測試在存檔完成前讀 API，本分支沒動到相關程式）。截圖 `output/playwright/analytics-{1440,390}.png`：兩寬度都不溢出，五校比較表在框內橫捲，09/30 標記線看得到。未驗證：Safari／iOS 實機、正式站資料、期間拉到一年時手機直條的實際觀感（只有單元測試與程式審查）。
- **未做**：統計匯出（匯出擴充計畫）、測試案件人工排除（要 migration）、UTM（階段 3）。
- **待使用者確認**：到場率分母（目前：已到場＋未到場，時間已過還沒標記的另列）、班別預設學年（目前學年）、班別含已取消（目前含）。

## 2026-10-03 關於頁第一章：紀念章取代「拉拉看」（`feature/about-medal-20261003`，未部署）

使用者要拿掉第一章右頁的拉鍊時間軸、改用紀念章，比過點擊版與捲動版後選「章名旁＋連續轉」。10-04 使用者發現捲動時只剩反面、想保留正面，比過四種後選**正反交替**（像硬幣，2001／2020 落在米白正面）。規則見 DESIGN.md「關於頁第一章：紀念章取代『拉拉看』」。

- **官網**：新元件 `AboutMedal.vue`（CSS 3D，不載 three）；`AboutContent.vue` 拿掉紙條、第一章外包 `.abk-track`；`about-popup.ts` 的紙條段改成紀念章捲動（`medalTurn`／`medalFaces`／`medalShown`／`medalPinTop`），翻頁進度改量軌道；`about.css` 拿掉紙槽樣式、加紀念章位置與釘住規則。面圖 `web/public/assets/about-medal/`（大校徽、米白正面帶字、墨綠反面三張共 63KB，`scripts/about-medal/build.py` 產生）；翻面順序是 `medalSequence()`。
- **驗證**（Node 22）：
  - `npm --prefix web run typecheck` 0 錯 0 警告；`test:website` 75 檔 753 項（`about.spec.ts` 換成紀念章 10 項，拿掉紙條 4 項與 `mobile-ux-20261002` 的拉拉看字色 1 項）。
  - dev server（fixture）＋Playwright：1440×900 釘住（pin top 52）、1440×780 往上推 8px 釘住、1366×650 不釘（經過時走完五站）、390×844 與 375×667 釘右頁；各捲動點紀念章站數、正反面、卡紙 `--up`、沿革上色一致，往回捲倒著翻；都沒有橫向捲動、沒有 pageerror。減少動態：不釘、卡紙全站、紀念章停在校徽。10-04 正反交替後同一組尺寸重跑一次，並截六步確認米白正面的字在圓心內。
  - 未驗證：`nuxt build`／stack e2e、實機 iOS Safari 的 sticky 與網址列收合、Android。

## 2026-10-03 404 頁加立體書校徽（`feature/404-crest-popup-20261003`，未部署）

使用者要把 logo 做成 3D；比過全站右下角浮動三方向後，改成嵌在分頁某一段，選「404 × 立體書」先做。規則見 DESIGN.md「404 頁加立體書校徽」。

- **官網**：新元件 `CrestPopup.vue`＋`utils/crest-popup.ts`，`error.vue` 只在 404 放；503 不變。純 CSS 3D，不載 three.js；五張紙片 WebP 共 54KB（`scripts/build-crest-popup.py` 產生）。
- **驗證**（Node 22）：
  - `test:website` 76 檔 764 項（新增 `crest-popup.spec.ts` 10 項）、web typecheck 通過。
  - dev server（fixture）＋Playwright：1440／1320／1319／1200／1180／1179／900／390 都不壓字、不橫向捲動；游標靠近會轉、離開後停穩；點擊 5 段動畫跑完歸零；減少動態 0 個動畫；手機點擊可用。
  - 另開後端連不上的 dev server 打出 503：標題「網站暫時無法顯示」、沒有立體書。
  - 未驗證：`nuxt build`／stack e2e、實機 iOS／Android。

## 2026-10-03 關於頁第一章五校卡紙改成一樣大（`feature/about-equal-cards-20261003`）

使用者要求 /about「一路走來」右頁的五校照片「五間都是一樣的比例」。

- **`AboutContent.vue` 的 `STAGE`**：前排國際、仁武從寬 42% 改成和後排一樣 31%，並移到後排兩道縫的正下方（x 17.25／51.75%）；後排 y 50／56／50% → 46／52／46%，收掉卡紙變小後多出來的排間空白。CSS、動畫、左頁沿革都沒動。規則寫在 DESIGN.md 同日一節。

**驗證**（Node 22）：`npm --prefix web run typecheck` 通過；`npm run test:website` 75 檔 754 測試通過。Playwright（fixture dev server、減少動態）量 1440×900、1280×720、768×1024、844×390、390×844、320×640：五張照片框同寬同高（1440 寬約 146×111），卡紙都在舞台內；後排卡紙底到前排年份標籤 53／55／10／10／17／33px，舞台底到紙槽 19–24px。不減少動態時桌機與 390 手機紙條示範跑完五張 `--up` 都是 1、沒有 pageerror。

## 2026-10-03 「孩子的一天」拍立得捲動時不再飄動（`feature/polaroid-no-scroll-wind-20261003`）

使用者要求：拍立得不要捲動時的動畫，保留相紙的感覺；翻面提示已有 F 第一張翻開進場，不需要捲動起風。

- **拿掉**：捲動時右下角被風掀起、整張順風微擺。`DayMomentCard.vue` 不再訂閱捲動，`cornerWind.ts` 只留翻面起手與進場輕掀，`styles.css` 拿掉 `--sway`；WebGL 版折線固定 45°。
- **保留**：點下去翻面時角先捲起、顯影後輕掀一次、F 第一張翻開進場、游標傾斜、顯影。
- **驗證**（Node 22）：web typecheck 通過；`test:website` 743 項通過（`corner-wind.spec.ts` 改寫成守「捲動不動」與起手／輕掀）；dev server Playwright 桌機 1440、手機 390 快速上下捲約 180 格取樣，掀角 0 格、微擺 0 格、傾角固定，F 與點擊翻面照常、無 page error。

## 2026-10-03 後台拿掉官網已沒有頁面顯示的編輯頁（`feature/remove-campus-editors`）

接續「拿掉分校資訊頁」：公開站沒有顯示的地方，後台就不留編輯入口。

- **拿掉**：「各校常見問題」「共用常見問題」編輯頁（舊網址轉到五校介紹）、「預約文案」裡的分校頁預約橫幅欄位、「五校介紹」的一句話簡介／詳細介紹／分校頁首屏焦點；web 的草稿預覽不再附橫幅例子，刪除 `CampusVisitBanner`、`campus-banner.ts`。
- **保留**：「五校介紹」的校名、地址、電話、社群、封面（首頁五校卡、選單、頁尾與預約頁在用）；「校園探索」（常春藤環境頁在用，說明改成環境頁）。側欄分組「分校頁」改名「各校」。
- **不動後端**：campus_faq、shared_faq 等內容種類與已存資料、API 契約都沒改，沒有 migration；之後要找回只要補回後台頁面。
- **未處理**：web 的 `CampusFaq`、`CampusTestimonials`、`CampusTour` 元件目前沒有使用者；後台流量圖表仍保留歷史的分校頁入口名稱。

**驗證**（Node 22）：admin vue-tsc、vitest 75 檔 946 項；web typecheck、vitest 749 項。stack content-flow 改用「地址」欄位並以 `/api/public-site` 驗證，尚未在本機跑 stack。

## 2026-10-03 CI 加速：測試的 bcrypt 降到 rounds 4、只改文件的提交不跑 CI（`feature/ci-speed-20261003`）

使用者問：為什麼每次部署都要那麼久。

- **根因**：部署要等 Backend job，job 裡的 `pytest -q` 在 CI 上約 22.7 分鐘；其中一半花在 bcrypt（建帳號＋登入的 fixture 走正式的 rounds 12，全套 2060 次）。另外最近 25 次 main push 有 14 次是部署紀錄／文件提交，每次都完整測試＋重新部署，main 的 run 又依序排隊，緊接著推的紀錄提交會讓下一次部署多排 20–28 分鐘（最長一次總共 56 分鐘）。
- **測試**：`backend/tests/conftest.py` 把 `_pwd_context` 降到 rounds 4，查無帳號用的假雜湊跟著重算；正式環境不變。
- **workflow**：PR 與 push 加 `paths-ignore`（`**.md`、`docs/**`、`design/**`、`versions/**`），整次變更都只有文件時不跑 CI、不部署。說明補在 `deploy/CICD.md`。

**驗證**（本機、獨立測試庫）：
- 對照實驗：origin/main 全套 1021 秒 → 只降 rounds 450 秒（-56%），失敗清單相同。
- 同時段 A／B 交替（認證、招生紀錄等 4 檔 115 項）：修改後 33／37／37 秒三輪全過，rounds 12 是 141／128 秒；bcrypt 耗時 0.7 秒對 94 秒。
- 本分支全套 1293 項通過（`test_referral_text_matches_admin_labels` 首輪因 sparse checkout 沒抽 `admin/` 讀不到檔，補抽後通過）；當時機器 load 11–12，總時間不具比較性。
- workflow YAML 用 PyYAML 解析確認觸發條件；`paths-ignore` 的實際效果要推上 GitHub 後才看得到。

## 2026-10-03 官網預約拿掉「參觀人數」「想先了解的事」，得知管道改四選項（`feature/visit-no-party-size-20261003`）

使用者要求：/visit 表單拿掉參觀人數；接著也拿掉整個「想先了解的事」欄位；「如何知道常春藤幼兒園？」改成只問來源追蹤看不到的管道，留四個。

- **得知管道**：官網選項改為親友介紹（`friends_family`）、住附近／路過看到（`nearby`）、網路上看到（`online`）、其他（`other`）。媽媽社團、LINE 群組的口碑算親友介紹；網路細節之後由自建來源歸因補（後台目前沒有 referrer／UTM 紀錄）。舊代碼 facebook／google_reviews／parent_community 後端照收，後台、匯出、成效統計照樣顯示舊案件。「親友介紹」不改名：預約轉招生紀錄時來源存文字，改名會讓招生統計拆成兩列。上限從 5 改為代碼總數 7。契約重新產生。

- **官網**：預約表單拿掉人數下拉，送出列與完成頁也不再顯示人數，送單不帶 `party_size`；家長修改頁不能再改人數（舊案件有填的照樣顯示）。
- **後端**：拿掉官網送單「必須有人數」的 422（`PartySizeRequired`）；欄位維持選填 1–10，給更新前快取的舊頁面與後台補登用。
- **想先了解的事**：表單拿掉「其他想告訴我們的事」摺疊區（只裝這一格），送單不帶 `questions`；家長修改頁不能再改（舊案件有填的照樣顯示）。得知管道下方補 32px 間距給送出列。後端 `questions` 本來就選填，未動。
- **後台**：個資說明預設文字拿掉參觀人數與想先了解的事，並把過時的「Email（選填）」改掉。後台補登、案件明細、匯出的人數欄位保留（舊案件與補登仍會有）。

**驗證**（Node 22）：
- web typecheck、vitest 740 項；`contract:check` 一致；admin vue-tsc 通過。
- backend pytest 1262 passed，2 failed（`test_secfix_media` 的 Pillow 版本與 S3，借用的 venv 較舊、缺 `boto3`，與本次無關；`test_media_s3.py` 因此略過收集）。
- dev server＋攔截 API 的 Playwright：桌機 1440、手機 390 選場次後直接接孩子資料，送單不帶 `party_size`，可走到預約成功；拿掉想先了解的事後重跑，送單欄位只剩校區、版本、家長、手機、孩子、Email、得知管道、場次。
- admin vitest 951/952：`ux20260928E`「刪除場景後選旁邊那一個」間歇失敗（單檔重跑一紅一綠，與本次無關）。
- 未驗證：stack e2e（`tests/stack` 已同步拿掉選人數步驟，未實跑）。

## 2026-10-03 隱私權政策頁（`feature/privacy-policy-20261003`，未部署）

使用者決定官網改用 cookie 做行銷分析（自建歸因＋GA4＋廣告像素）、不做 cookie 橫幅；拆三部分，本段是第 1 部分：後台可編輯的隱私權政策。

- **後端**：新共用內容 `privacy_policy`（標題、最後更新日期、1–20 段）；含「【待確認」或沒填日期不能發布；沒有 migration。
- **後台**：「全站與素材 → 隱私權政策」編輯頁，第一次打開帶入初稿（12 段，9 處【待確認】、8 項事項待園方補）。
- **官網**：`/privacy` 頁（目錄、條列、https 連結，不用 `v-html`；未發布 404）、頁尾連結取代個資使用說明按鈕、預約表單對話框加完整政策連結、草稿預覽 `?page=privacy`、sitemap。
- **文件**：`docs/website-admin/seo-performance.md` 的統計儲存說明改成現況。
- **驗證**：stack e2e `privacy-policy` ＋ `keyboard` 15 項全過（含 1440／390 截圖不溢出、axe 無 serious／critical）；整套 stack 73 項，72 過，`media.spec.ts` 整套跑時間歇失敗、單獨重跑通過；`contract:check`、admin／web typecheck 通過；admin 單元 957 項、`test:website` 761 項通過（admin 單元連跑曾兩次各 1 項間歇失敗，第三次全過）；`admin build` 成功；後端整套 pytest 由主控另跑。

## 2026-10-03 拿掉各校分校資訊頁（`feature/remove-campus-pages`）

使用者裁定：不需要「首頁 / 五所校園 / 義華校」這種各校分校資訊頁；指向分校頁的連結、校區常見問題、各校結構化資料都拿掉。首頁五校輪播保留（照片、地址、電話、社群還在），只是不再連到內頁。

- **web**：刪除 `pages/campuses/[key].vue` 與 `CampusPageMain.vue`；`/campuses`、`/campuses/**` 301 轉回首頁；舊 hash `#/<校>` 轉到 `/#campuses`。輪播照片與校名、頁尾與錯誤頁校名改為不可點；選單「找到你的校園」改按鈕（只切換電話與社群）；預約頁拿掉「認識某某校」；預約管理頁改成直接撥各校電話；關於頁時間軸的校名改純文字、緞帶書籤改連到 `/#campuses`；環境頁拿掉「到某某校頁」。
- **SEO**：`pageSeo` 只輸出機構與網站，不再輸出各校 Preschool、FAQPage、麵包屑；sitemap 與 llms.txt 不列分校頁與校區常見問答；草稿預覽不再有 `?page=campus`。
- **後台**：校區內容發布後「查看官網」改開 `/#campuses`，預覽改開首頁預覽；共用常見問題沒有公開頁面，預覽連結隱藏。
- **腳本與 CI**：`deploy/railway_ci.py` 的 smoke、`audit-public-site.mjs`、`check-public-seo.mjs`、`first-screen-chars.cjs`（含產生的 json）不再檢查分校頁；check-public-seo 改驗 `/campuses/*` 為 301。
- **未處理**：後台的分校簡介、常見問題、環境導覽、預約橫幅文案仍可編輯，但公開站已沒有頁面顯示；`CampusTour`、`CampusFaq`、`CampusTestimonials` 等元件目前沒有使用者。

**驗證**（Node 22）：web typecheck、web vitest 74 檔 734 項、admin vue-tsc 通過；admin vitest 全套有 3 項在整套並行時偶發失敗、單獨跑 33 項全過；dev server（fixture）`/campuses/*` 301、首頁與內頁無 `/campuses` 連結、無 Preschool 結構化資料，桌機輪播與選單截圖確認。**未跑** stack／e2e。

## 2026-10-02 後台補登也拿掉同意勾選（`feature/manual-no-consent-20261002`）

使用者追加：補登時「已向家長說明，並取得同意留存聯絡資料」也拿掉。

- **後台**：補登對話框拿掉勾選，送出鈕只看必填欄位；送 `consent_given: false`。案件明細的同意紀錄寫「補登不需勾選同意」。「個資與搜尋設定」頁改寫「官網預約與後台補登都不用勾選同意」。
- **後端**：`_VisitRequestFields.consent_given` 預設 false，拿掉 `_require_consent`。補登沒勾時不記同意時間。
- **契約**：重新產生（`VisitRequestManualCreate` 說明與預設值）。

**驗證**（Node 22，已合併 main 的後台第七輪 UX 後重跑）：
- backend pytest 全套 1270 passed；`contract:check` 一致。
- admin typecheck、vitest 74 檔 952 項；web vitest 741 項。
- stack e2e 整套 68 項全過。
- 未驗證：線上補登（要後台登入），只在單元測試與 stack 驗過。

## 2026-10-02 官網後台第七輪 UI／UX（`feature/admin-ux-20261002`）

使用者要「優化後台整體的 UI/UX」。在拋棄式測試庫灌了示範資料（兩校場次、14 筆不同狀態的預約、三種角色、草稿與送審），把 30 個路由在 1440×900、390×844 兩種尺寸截圖，分五個面向稽核，每條發現都由另一個 agent 試著推翻，最後確認 47 條（駁回 6 條）。規則與理由見 DESIGN.md 同日段落。

**改了什麼**：
- **接待**：
  - 參觀開始後，處理區以「標記已到場／未到場」為主。
  - 狀態用詞全後台統一（預約正常、已到場、場次）。
  - 時間已過還沒標記到場的用暖黃，並能單獨篩出。
  - 改期、補登的場次選擇改善。
  - 拿掉已廢除的「方便接電話時段」。
  - 沒設定寄信時，不再承諾「會寄確認信」。
  - 月曆上同一天的多個場次分得出來，已結束的場次對比達 AA；手機電話連結 44px。
- **總覽**：
  - 「今日參觀」改成捲到今天的名單，名單上標出進行中、已結束。
  - 待辦新增「參觀時間過了，還沒標記到場」。
  - 常用工作去掉重複項，標題層級修正。
  - 側欄的「總覽」不再有空的收合標題。
- **內容編輯**：存檔錯誤定位到欄位、長清單可收合、移除前確認、版本衝突時保留自己的修改、可以「儲存草稿後離開」、分校基本資料空白不能發布（後端擋）、原型文字提示、過時說明更正。
- **設定與紀錄**：
  - 操作紀錄可以載入更早的紀錄、可以排除登入登出、可以點進案件，手機改精簡列。
  - 站內通知每列顯示參觀日期與場次。
  - CSV 匯出改 BOM、中文欄名、台北時間，手機號碼保留前導 0。
  - 停用分校、預約方式、LINE 步驟、成效漏斗、素材備註的說明更正。
- **跨頁**：錯誤提示統一用 `notifyError`（8 秒、可關閉）；危險確認框一律用紅色確定鈕、不自動聚焦；數字欄在手機隱藏微調鈕；文字連結加底線。

**後端與契約**：
- `/admin/dashboard` 加 `awaiting_attendance`。
- `/admin/audit-log` 加 `before`／`before_id` 游標與 `exclude_login`，並回 `target_exists`。
- `/admin/notifications` 改成具型別的 schema，加 `slot`。
- CSV 匯出欄名改中文（新檔 `backend/app/booking/export_labels.py`）。
- 分校基本資料發布前檢查必填。
- 沒有 migration。已跑 `npm run contract:check`。

**驗證**：`npm --prefix admin run typecheck` 通過；admin `vitest run` 73 檔、942 項全過；後端全套 `pytest` 1270 passed（獨立測試庫 `ivy_website_adminux_test`）；`npm run contract:check` 一致。`web/` 沒有改，沒跑 web typecheck。畫面用 Playwright 在本機 dev server 看過總覽（桌機、手機）、案件明細（已到場、時間已過待標記）、待標記篩選列表（手機）、站內通知、操作紀錄。

**待裁定**：總覽固定為 0 的兩格、送單兩則通知、通知是否顯示家長姓名、整站還原要不要用危險色。另外，CSV 改成中文欄名之後，若有外部流程讀英文欄名要先確認。

## 2026-10-02 官網預約拿掉同意勾選、手機場次卡一張一列（`feature/no-consent-20261002`）

業主裁定：正式站同意文字「送出需求後，仍須由園方確認參觀時間」和自選場次矛盾，**整段拿掉、不用勾選**。規則見 DESIGN.md 同日段落。

- **官網**：預約表單拿掉同意勾選框與同意版本邏輯（`utils/visit-consent.ts` 刪除）。有個資使用說明時仍保留「閱讀個資使用說明」。後台草稿預覽改成只預覽個資說明。手機場次卡一張一列。
- **後端**：
  - 公開送單不再要求勾選、不比對版本。
  - readiness、公開設定、總覽都不再因「沒發布同意文字」擋表單或列待辦。
  - 個資說明改成直接讀已發布預約文案，不綁同意文字；`consent_text` 改選填、不擋發布。
  - 補登仍要人員勾選。
- **後台**：拿掉「同意條款文字」欄位與總覽待辦；官網新案的同意紀錄寫「官網預約不需勾選同意」。
- **契約**：重新產生 `contracts/openapi.json`、`website-api.d.ts`。公開設定少了 `consent_revision_id`／`consent_text`，readiness 少了 `consent`，公開送單的 `consent_given` 預設 false。
- **stack 測試**：送單 helper 不帶同意欄位。原本「電話填錯直接點同意框」的位移回歸，改點同樣在電話下方的「親友介紹」勾選框。

**驗證**（Node 22）：
- backend pytest 全套（獨立測試庫 `ivy_website_test_noconsent`）1262 passed。
- `npm run contract:check` 一致。
- admin typecheck、vitest 69 檔 896 項；web typecheck、vitest 74 檔 730 項。
- stack e2e 整套 68 項全過；送出區分隔線修正後重 build，預約相關 5 支 spec 48 項全過。
- dev server＋假 API 390 寬：表單沒有同意勾選，不勾也能送出、結果頁「預約成功」；送單 body 不含 `consent_given`／`consent_revision_id`。場次卡一欄。
- 未驗證：iPhone Safari 實機。

## 2026-10-02 關於常春藤頁精修＋「家長怎麼說」（`feature/about-refine-20261002`）

使用者要「優化 /about 的 UI/UX、做精緻一點，先給 mock-up」，看過 `design/about-refine-mockup-20261002/` 後要「多加內容」，選了「家長怎麼說」，再說「先這樣實作」。J 立體書與 A2 六圈不換，規則與理由見 DESIGN.md 同日段落。

**改了什麼**（只動 `web/`：`AboutContent.vue`、`AboutWholePerson.vue`、`about.css`、`utils/about-popup.ts`、`tests/about.spec.ts`）：
- 首屏一屏放得下整本書、拿掉頁首下的米白縫；右頁兩張卡紙前後站；左頁下半放目次。
- 章名改中文（第一章～第四章）；右頁背面是章節封面，翻頁有背光與左頁影子；書脊改窄折痕；頁緣厚度跟著讀到哪裡變。
- 卡紙平躺時只看得到色紙；紙條改成有年份與校名的紙槽，左頁沿革跟著上色；鍵盤連按不再少走一站。
- 全人教育：領域圓點與六圈同色，滑過時那一圈亮。
- 我們的期許：引言側條改括號；紙房子加瓦片、煙囪、門把與沿牆長出來的常春藤。
- **新增第四章「家長怎麼說」**：讀各校後台的家長分享影片（目前義華 4 支），換人時卡紙倒下再站起來，按播放才載入 YouTube。
- 結尾五校書籤改成書底垂下的緞帶（含行政區），國際校的薄荷色看得見、手機一排五條。
- 首屏照片 alt 改「孩子們笑著圍在創辦人身邊」（使用者確認照片裡是創辦人）。

**驗證**（Node 22，dev server＋fixture）：
- `npm --prefix web run typecheck` 通過；`npm run test:website` 74 檔 743 項通過（`about.spec.ts` 新增 11 項）。
- Playwright 1440×900、390×844（DPR 2）與減少動態：四章翻開、卡紙站好、紙槽到第 5 站且左頁同步、常春藤長好、目次與頁碼 1–10 正確；第四章點第二位後清單與大卡紙、後排小卡正確，手機自動捲到影片，按播放插入 `youtube-nocookie.com/embed/U5kRPt7By90`；紙條 Home → →→ 停在 2005 崇德校；沒有 console error／page error、沒有水平溢出。
- 320／390／600／768／844×390／1280×720／1440×900 量卡紙都在舞台內；1440×900 首屏跨頁底 863px。
- axe（WCAG 2.1 AA，`#main`）1440、390 都沒有違規。
- 未驗證：iPhone Safari／Android 實機的 3D 翻頁與 `backface-visibility`；production build 的 LCP（首屏多一張 lazy 小圖）。
## 2026-10-02 招生入學後續修正（`feature/admissions-followups-20261002`，已部署：推送 `ac79a03`，隨 main `a2ed829` 上線）

招生入學併入 main 後使用者選定的五項後續修正，在同一分支完成（尚未部署）：

- **頁首學年選項放寬、統計子分頁寫進網址（X2a，e572fb3）**：頁首學年選項改為 [3,2,1,0,-1,-2]；統計分頁的子分頁用網址參數 `sub`（只在 `tab=stats` 且非總覽時寫入），重新整理或分享連結會停在同一個子分頁；網址帶 `sub=compare` 但只看得到一校時退回總覽。
- **名額規劃「計畫名額」欄加寬（X2a，7053d5f）**：欄寬 `min-width` 改 152，390px 輸入框不再被截成「..」。
- **功能開關關閉時側欄不顯示招生入學（X2b，b246839）**：`/auth/me` 與登入回應新增 `features.admissions`（取 `WEBSITE_ADMISSIONS_ENABLED`）；後台 auth store 存下（讀不到當關閉），側欄與側欄搜尋用 `canListNavItem` 過濾 `feature: 'admissions'` 的項目。路由守衛不擋，直接輸入網址仍看到「招生入學尚未啟用」。
- **五校比較件數跟頁首學期（X2b，978004f）**：`GET /admin/admissions/compare` 的 `semester` 改選填，沒帶＝件數算整學年（和總覽對得起來），名額剩餘用名額規劃的上學期；回應新增 `seat_semester`，表格上方依回應組說明句（例如「件數為 115 學年整學年；名額剩餘為 115 上學期（同名額規劃）。」）。

驗證（實際跑過）：

- 後端單檔 `pytest -q tests/test_auth_scope.py`（14 通過）、`tests/test_admissions_stats.py`（22 通過）。
- `npm run contract:check` 一致；`npm --prefix admin run typecheck` 無錯誤；`npm --prefix admin run test:unit -- --maxWorkers=2` 69 檔／897 測試全過。
- X2a 的 e2e:build＋admissions-flow 4 項通過、390／1440 截圖已檢視（見 X2a 報告）。

## 2026-10-02 預約頁 UI／UX 優化（`feature/visit-ux-20261002`）

使用者要「優化預約分頁（/visit）的 UI/UX」。先在正式站截 1440×900、390×844 兩種尺寸的選校、表單、聯絡方式三種畫面（沒有送出），再在本機用假 API 改版。規則與理由見 DESIGN.md 同日段落。

**改了什麼**（只動 `web/` 與 stack 測試，沒有後端與 migration）：
- **預約日期改月曆**（新元件 `VisitDatePicker.vue`、`utils/visit-month.ts`）：原本義華一次列 41 個日期的原生下拉。現在一次一個月，只有開放的日子能點，格內寫當天幾場；桌機月曆與當天場次並排。
- **參觀人數**移到「參觀安排」。
- **送出前確認**：送出鈕「送出參觀需求」改「確認預約」，旁邊寫出校區、日期、場次、人數。
- **Email 說明**：正式站沒開寄信（`parent_email_enabled: false`），原本卻寫「確認信與修改連結會寄到這裡」，現在依設定切換。
- **選校卡**標出「可線上預約」「來電洽詢」；所選校不開放線上預約時，步驟第二格寫「參觀方式」。
- **迎賓區收短**：1440×900、1280×720 的第一屏都看得到步驟列與選校卡上緣（原本整屏都是迎賓區）。
- 眉標「VISIT IVY」改「預約校園參觀」。
- 手機「下一步」黏在畫面底部。
- 結果頁標題下直接寫參觀時間與地址。
- `/visit/manage` 改場次也從「列出全部場次的下拉」換成同一個月曆＋當天場次。
- stack 測試：`tests/stack/pages.ts` 加 `pickVisitDate`／`pickVisitDay`（會自動翻月），`booking-flow`、`schedule-flow` 改用它與「確認預約」。

**待園方**：正式站同意文字「送出需求後，仍須由園方確認參觀時間」與自選場次矛盾，要在後台「預約文案」發布新版。

**驗證**（Node 22，已合併 main 的招生入學之後重跑）：
- `npm --prefix web run typecheck` 通過；`npm run test:website` 74 檔 732 項通過（新增 `visit-month.spec.ts`、`visit-ux-20261002.spec.ts`）。
- stack e2e 整套（production build＋真後端＋獨立測試庫 `ivy_website_e2e_visitux_test`）68 項全過。第一次整套是 67 過、1 敗：main 新加的 `admissions-flow.spec` 還用日期下拉，改用 `pickVisitDay` 後重跑全過。
- dev server＋假 API，1440×900／1280×720／390×844 走完選校 → 選日期場次 → 送出 → 結果頁，以及管理頁改場次：
  - 未選日期就送出，焦點到月曆第一個開放日並顯示錯誤；管理頁沒選日／沒選場次分別提示並聚焦。
  - 方向鍵換日會跳過沒開放的日子；翻月到最後一個有場次的月份為止。
  - 320／390 沒有橫向溢出；axe 只有 Nuxt devtools 工具列本身的問題；沒有 hydration 警告。
  - 選校卡標示讀進來前後 CLS 相同（0.0173，來自 dev 模式頁首）。
- 未驗證：iPhone Safari／Android 實機。

## 2026-10-02 招生入學模組（`feature/admissions-20261001`，階段 A–C 完成，2026-10-02 已部署 `2eafc1b`，功能開關關閉）

比照園務系統「招生入學」，在官網後台加參觀後的招生追蹤：已訪視 → 已預繳 → 已註冊 ｜ 退預繳／退註冊、名額規劃、統計分析與五校比較。三張表沿用園務名稱（`recruitment_visits`、`recruitment_event_log`、`grade_intake_targets`），併入園務時可整批轉移。規格 `docs/specs/2026-09-30-website-admissions-design.md`（第 17 節是計畫回寫對照），計畫 `docs/superpowers/plans/2026-10-01-admissions*.md`，規則見 DESIGN.md「招生入學（2026-10-01）」。分支疊在家長自選場次改版（`feature/parent-self-booking-20260930`）上。功能開關 `WEBSITE_ADMISSIONS_ENABLED` 預設關。

- **後端（階段 A）**：migration `4a7e2c9d1b63`（接 `c7d2e9f4a1b8`，三張新表＋`retention_policies.admissions_days`，只新增、不改寫既有資料）；訪視 CRUD、狀態轉換（不允許的 422、版本衝突 409）、保留座位與名額；預約標記「已到場」時在同一個交易建立招生訪視，時間已過還沒確認的預約列成待辦；保存政策新類別（預設不自動清理）；轉移契約 `contracts/ivy-recruitment/`、匯出程式與契約測試。
- **後台（階段 B）**：「招生入學」頁五個分頁（漏斗看板、訪視明細、名額規劃、官網預約、統計分析），篩選與分頁同步網址；看板可拖曳，也能用卡片選單「移到…」；預約明細的「標記已到場」加確認框並連到招生訪視；保存政策頁多「招生訪視」天數。
- **統計與驗收（階段 C）**：移植園務 `_query_stats`（KPI、四個比率、月度、年度、班別、來源、接待、未預繳原因、主管決策摘要、月比、警示、行動入口）與五校比較（`GET /compare` 回 `{as_of, school_year, semester, rows}`）；分母 0 回 `null`、畫面寫「—」；「未預繳原因」列未預繳明細（`/no-deposit-records`，含孩子姓名，不含電話、地址、生日）。stack e2e 跑通「家長自選場次 → 時間過後出現在官網預約 → 已到場 → 看板 → 預繳 → 註冊 → 名額已註冊 → 統計」；1440／390 截圖 12 張在 `output/playwright/admissions-*-{1440,390}.png`。
- **X1（B 留下的小項）**：testkit 預設 options 與 button 型別、轉換權限表測試改讀後端 `funnel.py`、訪視明細第 2 頁以後空狀態、保存政策「啟用後才有資料」。
- **C5 的 stack 調整**：招生流程的家長 context 帶獨立來源 IP，避開「每來源每校每小時 5 筆」的上限；「各校預約方式」截圖隱藏順序相依的通知鈕並重拍基準（含招生入學側欄）。
- 刻意與園務不同、併入時要決定的：`contracts/ivy-recruitment/README.md` 的差異清單（分母 0、月比、同票排序、來源不合併、警示指向、未預繳名單的排序與欄位、唯一幼生對匿名化的列以列 id 計等）。

驗證（實際跑過，log 在 `output/admissions-c6/`）：
- backend pytest 全套（`ivy_website_test_admissions`，先 `alembic upgrade head`）：**1 failed, 1261 passed, 163 warnings in 951.68s (0:15:51)**。唯一失敗 `tests/test_booking_consent_readiness.py::test_dashboard_lists_slots_campuses_without_openings` 是 main 既有、與招生無關的日期相依問題（2026-10-02 週五：規則 weekday=5、`max_advance_days=1`，存規則時場次同步補出明天週六的場次，未套 `min_lead_hours`；預約模組的場次同步程式與 `origin/main` 相同），本階段沒有修。
- `npm run contract:check`：契約型別與 openapi.json 一致。
- admin typecheck 與 build 通過；admin vitest：Test Files  68 passed (68)、Tests  884 passed (884)。
- web vitest（`npm run test:website`）：Test Files  70 passed (70)、Tests  707 passed (707)。
- production build 的 stack e2e 全套（`E2E_DB_NAME=ivy_website_e2e_test_admissions`）：68 passed (2.5m)；第一次整套是 64 passed (2.6m)、2 failed（roles 429、visual 各校預約方式），C5 修正後重跑全過。

**未驗證**：Safari／iOS 實機；看板的原生拖曳只在單元測試以事件模擬（e2e 走「移到…」）；正式庫 migration 與真實資料量下的統計速度。**已知小瑕疵**：390px 名額規劃「計畫名額」欄的輸入框被欄寬截出省略號（`IntakePlanTab.vue`，頁面不溢出）。**上線前必須裁定**規格 Q1（預約同意書是否涵蓋參觀後的招生聯繫與紀錄、招生訪視保存天數），在那之前只在本機與測試環境使用。上線步驟在 `deploy/README.md`「招生入學（A／B／C 完成，仍未部署）」。

## 2026-10-02 手機版第三輪審查修正（`feature/mobile-ux-20261002`，已部署 `f520031`）

使用者要「看看手機版還能怎麼優化」。

**審查範圍**：
- 唯讀審查 12 頁 × 390×844／360×780／320×568／844×390，在 dev server 上以 fixture 模式跑 Chromium。
- 另用 production build 在 390 寬、9 Mbps、CPU 4 倍降速下量載入。
- 09-29 第二輪已修或列為待決定的項目不重複列。
- 每項發現都由我重測確認後才改。只改 `web/`；規則見 DESIGN.md 同日段落。

**修正**：
- **首頁 CLS**：拍立得的 WebGL 畫布（`paperPrints.ts`）原本先停在靜態位置，場景建好才移到 -70px，被算成版面位移。改成插入前就放在最終位置。
  - 捲完首頁：390 寬 0.2947 → 0.0000，1440 寬 → 0.0001。
  - 後台「網頁速度」的 CLS 也來自這裡。
- **關於頁立體書**：寬 490–900px（橫拿手機、平板直拿）時，卡紙比固定高度的舞台還高，往上壓到左頁文字與「往下捲」連結。實測疊到的高度：
  - 844×390：首屏 174px、紙房子 143px。
  - 900 寬：首屏 203px。
  - 改法：舞台最寬 480px 置中，高度下限依舞台寬（`cqw`）長。320–430 寬數字與原本相同，桌機不變。
- **對比**：
  - 環境頁還沒到的餐點原本整列淡化，12px 小字只剩 2.97:1；改成只淡化手寫大標（仍有 4.9:1）。
  - 關於頁「拉拉看」紙條白字壓橘底 2.89:1，改用 `--ink`（5.22:1），同 10-01 書籤的做法。
- **點擊範圍**：`/news`、`/news/<id>` 麵包屑「首頁」從 28×44 補到 44×44（同 10-01 `.breadcrumb` 的做法）。
- **入學頁**：320 寬「每天穿什麼」的印章 64px 擠進 56px 欄、壓進鄰欄；360 以下印章最寬等於欄寬。
- 新增 `web/tests/mobile-ux-20261002.spec.ts`（6 項）。改前快照 `versions/before-mobile-ux-20261002-082818/`。

**沒改、待決定或之後處理**：見 DESIGN.md 同日段落最後的清單。包括：
- 國際校書籤與桌面同色（1.00:1）。
- 拍立得時間戳在亮照片上的對比。
- 內頁主執行緒長任務（環境頁 4.7 秒、首頁／教學／入學約 3.2–3.4 秒，CPU 4 倍降速）。
- 內頁字型分片 330–470 KB。

**驗證**（Node 22）：
- `npm --prefix web run typecheck` 通過；`npm run test:website` 71 檔 699 項通過；fixture 模式 `nuxt build` 通過。
- 在 production build 上：
  - 10 頁 × 320／360／390／844×390／1440 全部捲完，沒有水平溢出、沒有 page error。
  - 關於頁三個舞台在 320–1024 共 8 種寬度實測，卡紙都不再超出舞台。
  - 入學頁 320／360／390 印章都在欄內。
- 未驗證：iPhone Safari／Android 實機。

## 2026-10-02 分校分頁線稿不再露出方塊底（`feature/mobile-ux-20261002`，已部署 `f520031`）

使用者反映首頁「分校資訊」五校按鈕有方塊底圖。線稿原圖是米白紙底（約 250,248,242），靠 CSS `grayscale(1) brightness(.72) contrast(3.2)`＋`mix-blend-mode:multiply` 融掉。iPhone（WebKit）只要把圖或它的祖先移到獨立合成層，multiply 就碰不到底色，整塊紙底露出來。09-24 `0620470` 修過轉場那一段，但之後加的換校描線遮罩、環境頁選中時轉動的分頁，仍會觸發同樣狀況。改 SVG `filter:url()` 也不行：Safari 在合成層上不套參照濾鏡。

- **墨線版素材**：`scripts/optimize-site-images.py` 從五校線稿另產 `campus-line-art-<校>-ink`，黑線、透明底，濃淡放在 alpha。
  - 曲線同 CSS：v＝clamp(2.304Y − 1.1)，alpha＝1 − v。疊在任何底色上的結果都是底色 × v，和 multiply 相同，但不用混合模式。
  - 每個尺寸縮圖後才套曲線（160／240／360／480／720w）。alpha 用有損 q70：和無損最多差 5/255，240w 約 5.5 KB，和原線稿相當。
- **用到的地方**：首頁分校分頁、常春藤環境頁五校分頁、預約結果都改用墨線版，拿掉 filter＋multiply。
  - 共用 `media-image.ts` 的 `lineArtInkImage()`。
  - 後台換過線稿（`lineArtMedia`）時沒有墨線版，照舊用原圖並掛 `is-blend`。
  - 淡彩速寫改從 manifest 取原線稿，不再讀分頁鈕的 srcset。
  - 淡彩層（只在 hover 裝置）仍是 multiply。
  - 桌機 hover 未選中分頁時，線條不再額外加深一級（brightness .72→.68），只保留不透明度變 1。
- 新增 `web/tests/campus-line-ink.spec.ts`（4 項）。改前快照 `versions/before-campus-tab-ink-20261002-072912/`。

驗證（Node 22）：
- `npm --prefix web run typecheck` 通過；`npm run test:website` 70 檔 693 項通過；fixture 模式 `nuxt build` 通過。
- Chromium 逐像素比對新舊做法（五校 × 48–220px × DPR 1–3 × 不透明度 .55–1）：平均差 1.9/255。較大的差異只出現在 DPR3 的 170／220px：原線稿 800×533 與 3:2 有些微比例差，造成 2px 垂直位移，肉眼看不出。
- dev server 實頁前後截圖：首頁 390／320、環境頁 390，平均差 0.4–0.6/255。
- 手機 390 實測：分頁載 240w 墨線版；淡彩速寫照舊載原線稿 480w；四張預覽卡畫成線稿；手動換校接手上色；無 console 錯誤。
- 未驗證：iPhone Safari 實機（本機只有 Chromium）。

## 2026-10-02 SEO／GEO 結構化資料補強（`feature/seo-geo-structured-data`，未部署）

- **web**（`web/app/utils/seo.ts`，只用已發布內容，不杜撰）：
  - 分校 `Preschool` 地址拆出 `addressRegion`（高雄市）與 `addressLocality`（行政區），地址與區名對不上就不拆；後台有填 Google 地圖網址時輸出 `hasMap`。
  - 分校 `sameAs` 只列該校自己的社群（目前只有義華）；沿用機構粉專的四校不列，不拿義華代填。
  - 首頁 `EducationalOrganization` 補 `logo`、`alternateName`（英文名）、`foundingDate`（1997，同關於頁）、全站 `socialLinks` 當 `sameAs`。
  - `NewsArticle` 補 `author`，`publisher` 帶 logo。
  - `llms.txt` 逐條列出各校常見問答（與分校頁 FAQPage 同一份）。
- **刻意不做**：經緯度、營業時間、評分（沒有已發布資料）；sitemap `lastmod`（維持既有「不虛構 lastmod」規則）；AI 爬蟲個別放行（`User-agent: *` 已放行）。
- **前提**：正式站 `NUXT_PUBLIC_INDEXING_ENABLED=false`，開放索引前以上都不會被搜尋引擎看到。
- **驗證**（Node 22.22.0）：web typecheck 0 錯誤；`npm --prefix web run test:unit` 69 檔 692 項通過（新增 3 項）。

## 2026-10-01 品質檢查與招生分析報告的後續修正（`fix/report-followups-20261001`，已部署 `6b76f11`）

- **文件**：
  - `docs/analysis/2026-09-30-award-quality-report.md`：官網品質自我檢查，依線上 `b216133` 更新。截圖與數據在 `docs/analysis/assets/2026-09-30-award-quality/`。
  - `docs/analysis/2026-09-30-enrollment-analytics-report.md`：招生分析只留階段 1、3，原階段 2 改由入學規格處理。交接檔是 `docs/handoff/2026-09-30-claude-enrollment-analytics.md`。
  - 唯讀檢查腳本 `scripts/audit-public-site.mjs`：擋下所有非 GET 請求。
  - 入學規格 `docs/specs/2026-09-30-website-admissions-design.md` 沒有一起提交，由 `feature/admissions-20261001` 提交；在那之前，報告裡指向它的連結會是斷的。
- **web**（品質報告 E1、E3）：
  - 關於頁五校書籤的字色改成 `--ink`，仁武從 3.96:1 提高到 5.22:1。
  - 關於頁行內校區連結、麵包屑「首頁」用透明偽元素把點擊範圍補到 44px，外觀不變。
- **admin**（招生報告 2.3 節）：
  - 流量面板說明改成「2026/09/30 起也計入內頁」，並提醒跨過這天的期間不能直接比較。
  - 成效漏斗的期間碰到 2026/10/01 以後，就不計官網確認率：自選場次送出即確認，這個比率必為 100%。
- **規則**：寫在 DESIGN.md 同日段落。
- **驗證**（Node 22.23.2）：

  | 項目 | 結果 |
  |---|---|
  | web typecheck | 0 錯誤 |
  | `npm run test:website` | 69 檔 689 項通過 |
  | admin typecheck | 0 錯誤 |
  | admin vitest | 54 檔 700 項通過（新增 1 項 10/01 確認率測試，另外 2 項改用 9 月區間） |
  | admin build | 成功 |

  本機 fixture 用 Playwright 在 390 與 1440 寬量測，修改前後對照：

  | 項目 | 修改前 | 修改後 |
  |---|---|---|
  | 仁武書籤對比 | 3.96:1 | 5.22:1 |
  | 校區連結可點範圍 | 70×32 | 70×44 |
  | 麵包屑「首頁」可點範圍 | 24×44 | 44×44 |

  分校頁「五所校園」的點擊不受影響。

## 2026-10-01 已完成改動併入 main（`merge/all-20261001`）

使用者要求把所有已完成的改動併入 main；家長自選場次一起上線，並裁定正式庫現有的預約資料都是測試資料、不必先備份。

- 基底：本機 `main` `2b05446`，已含全人教育 A2（`f718281`，web 已先單獨部署）與分校首次線稿（`099f03a`）。`03fc267`（09-24 舊的影片畫質提交）由那次合併以 ours 保留歷史，樹不變。
- 併入 `merge/branches-20260930b` 還沒上 main 的兩個提交：`8187ccf`（CI 後端 job 逾時放寬到 30 分）、`bad55bb`（09-30 下午部署紀錄）。
- 併入 `feature/parent-self-booking-20260930`（`0be93ea`，35 個提交，A–D 四階段）。
- 衝突只有 README／deploy/README 的日期段落，兩邊都保留。兩邊都改到的程式檔只有 `web/tests/fixtures/overlay-baseline-20260925.json`（首屏標點／預約 FAQ 文案）與 `web/tests/ux-critique-20260929.spec.ts`（首屏／預約結果圖示），區塊不重疊。
- 契約重產無差異；alembic 單一 head `c7d2e9f4a1b8`。這個 migration 會改寫資料：已有每週規則的 inquiry 校切成 slots，其餘切成 paused（各校到後台「參觀場次」設好後再開放）。
- 沒併：30 週年比稿（PR #12 draft，待業主拍板）、Renovate（PR #1）、`feature/admin-seo-analytics-retention-20260925`（WIP）、Desktop 工作目錄的未提交修改（LINE／Google 登入的舊稿，正式版已在 main；分析報告與招生入學規格草稿）。

驗證（Node 22.23.2）：backend pytest 1090 項（獨立測試庫；第一次在高負載下跑到 99% 後卡住、被 40 分鐘上限中止，重跑 13 分鐘全過）、schema guard、`deploy/tests` 20 項、`contract:check`；web typecheck（0 警告）、vitest 69 檔 689 項；admin typecheck、vitest 54 檔 699 項；production build 的 stack e2e 60 項（2.6 分）。

## 2026-10-01 分校資訊首次從線稿進場（未部署）

`CampusBoard.vue` 的預設中央校與左右預覽一起預畫線稿，首次露出後接續水彩上色、暈開成照片，移除「彩色 → 線稿 → 彩色」的順序。SSR 即標記首張等待狀態，素材載入與動畫期間暫停輪播計時；素材失敗、減少動態、強制色彩及無 JavaScript 保留照片 fallback。手動切換、自動輪播節奏沿用既有設定。

修正位於獨立 worktree `/private/tmp/ivy-campus-first-sketch-20261001`，基底為 `origin/main` 的 `392a41c`；原 Desktop 工作目錄的未提交修改保持不動。

驗證：Node 22，`npm --prefix web run typecheck` 通過；`npm run test:website` 65 檔 668 項通過；Playwright Chrome 桌機 1440×900、手機 390×844、線稿延遲下載、減少動態、強制色彩、無 JavaScript、線稿下載失敗共 7 種情境通過。桌機／手機逐幀確認首次上色前沒有彩色照片閃現，回捲不重播、手動切換正常，無水平溢出或 runtime error。截圖與狀態紀錄在 `output/playwright/campus-first-sketch/`；未測 Safari／iOS 實機，未 push 或部署。

合併驗證：修正提交 `099f03a`，整合本機 `main` 的全人教育 A2 後，typecheck 與 65 檔 665 項測試通過（A2 已移除原轉盤的 3 項測試）。

## 2026-10-01 全人教育右側採用 A2（`feature/whole-person-a2-20261001`，已部署 web）

依使用者指定，只替換 `/about#whole-child` 右側紙轉盤；左頁內容、DOM、列表、來源、連結、尺寸與元素位置保持。新增 `AboutWholePerson.vue`，六個透明圓聚合成全人，8.6 秒播放一次，依最新要求移除下方操作鈕，保留離開視窗暫停；減少動態、強制色彩和無 JS 顯示完成圖。移除原轉盤的樣式、事件、角度工具與 3 項專屬測試。

- 基底：最新取得的 `origin/main` `392a41c`；隔離工作目錄 `/private/tmp/ivy-website-whole-person-a2-20261001`。本機 fixture 預覽 `http://127.0.0.1:3931/about#whole-child`，未連正式 API、未修改 CMS。
- 驗證：Node 22.23.2 typecheck 成功；`npm run test:website` 65 檔 665 項全過（修改前 668 項，差額是已移除的轉盤測試）。Playwright 1440／1024／768／390／320px 左頁 DOM、所有元素尺寸與相對位置一致，無橫向溢出；移除按鈕後已重新驗證桌機與手機自動播放、離屏暫停與續播、減少動態、無 JS，無 page error。未驗 Safari／iOS 實機。
- 本機修改前快照 `versions/before-whole-person-a2-20261001/`（不納入提交）；截圖、左頁基準、檢查腳本與結果 `output/playwright/whole-person-a2/`。已依最新要求只部署 web（`f24d6e9b-cf09-4e5c-9fd6-7e4ecd88fe69`，SUCCESS），線上 release 與桌機手機驗證完成；本次提交保存已上線的六檔差異與紀錄，未 push。API／DB 部署不變，詳細紀錄見 `deploy/README.md`。

## 更早的日期紀錄（2026-09）

2026-09 的 206 段日期紀錄在 [docs/changelog/README-2026-09.md](docs/changelog/README-2026-09.md)。之後每到新的月份，把上個月的段落移到 `docs/changelog/README-YYYY-MM.md`。下面是原型時期的說明。

## 版控

本專案使用 Git，主分支為 `main`。程式碼、素材、設計文件與 `design/` 提案均納入版控；`versions/` 保留導入 Git 前的歷史快照，之後的修改以 commit 記錄。

`preview.html` 是供直接開啟的單檔交付版，也納入版控。修改網站原始檔後，請重新打包，並把原始檔與單檔版一起提交：

```sh
node --check app.js
python3 package_preview.py
git status --short
git diff --stat
git add <本次修改的檔案> preview.html
git diff --cached --stat
git commit -m "說明本次修改"
```

`git add` 中的 `<本次修改的檔案>` 請替換為實際路徑。可用 `git log --oneline` 查看版本紀錄；開新工作前可用 `git switch -c feat/功能名稱` 建立分支。

`.gitignore` 排除本機工具設定、瀏覽器紀錄、`output/` 畫面記錄、快取與環境私密設定。初始設定為本機版控；遠端位置可用 `git remote -v` 查看。

## 已製作

- 左上完整原始 logo、右上預約入口、手機導覽。
- 影片封面、品牌介紹、孩子的一天、分校資訊、A 版近期活動與最新消息，接續頁尾。
- 影片首屏與淡綠品牌區之間的捲動揭幕；原生 CSS 動畫優先，未支援時使用 JavaScript 備援。首屏完全離開時暫停影片，回來時保留使用者的播放／暫停選擇。
- 義華、明華、崇德、國際、仁武各自的介紹頁、官方照片、地址電話、Google 地圖連結。
- 獨立預約頁，先選校、再填寫聯絡資料；從校區進入會自動帶入該校。
- 表單驗證、返回修改、更換校區、示範結果；不發送請求、不存入 localStorage。
- 照片放大，鍵盤 Esc 關閉後將焦點還給原按鈕。

## 待補內容與限制

- 使用者尚無影片。目前呈現義華校照片，並標示「影片封面示意」。不顯示假的播放按鈕。
- 要換影片：將影片放在 assets/，把 app.js 頂部 `HERO_VIDEO_SRC` 設成例如 `assets/campus-film.mp4`。已有靜音、暫停／播放、載入失敗封面，以及減少動態偏好處理。實際影片與各裝置播放相容性需在素材提供後再驗收。
- 五校基本地址、電話、外觀照片取自官方；各校詳細課程、招生名額、收費、參觀時段仍待園方提供。沒有把義華課程或照片當成其他校區資訊。
- 首頁品牌標語是設計提案文案，正式使用前請園方確認。
- 預約只顯示測試結果，不寄信、不連資料庫、不建立實際預約。
- 已於瀏覽器桌面、平板、手機尺寸驗證；尚未於實體 iPhone / Android 做裝置驗收。

## 來源

- 使用者提供：原 prototype `/Users/yilunwu/Downloads/preview.html`、完整常春藤 logo 圖片。
- 常春藤義華校：https://www.ivykids.tw/ （首頁生活照片、教育理念、活動與校園環境）
- 常春藤機構：https://www.ivykidschool.com/ （五校地址電話、明華／崇德／國際／仁武照片）
- 首頁影片呈現參考：https://seasonarts.org/ ，沒有使用其影片或品牌素材。
- 下載照片已轉為 WebP，照片來源見 assets/sources.json。

## 驗證記錄

- JavaScript 語法檢查通過。
- 首頁 375 / 390 / 768 / 1024 / 1440px 無水平溢出。
- 375 / 768 / 1440px 校區頁、選校頁、填表頁無水平溢出。
- 五校路由、各校圖片、各校自動帶入預約入口通過。
- 選校→填表→預覽→修改→更換校區流程通過。
- 無效輸入阻擋、手機空格與連字號正規化、離開後資料清除通過。
- 手機選單展開／關閉、相簿 Esc 關閉／焦點恢復通過。
- 操作檢查中未發現 JavaScript runtime error。

畫面記錄位於 output/playwright/。修改可維護版後，執行 `python3 package_preview.py` 重新產生單檔版本。

## 新增：孩子的一天

首頁「校園生活」現在會進入六片刻的互動故事。直達連結：`#/home/life`。
- 六階段：早安入園、好奇探索、一起用餐、安靜片刻、午後玩耍、帶故事回家。
- 2026-09-18 關於常春藤與孩子的一天之間加了第二道區塊簾幕：往下捲時關於區塊停住並由下往上被擦掉，露出孩子的一天（與首屏 → 關於同一種切換）。
- 2026-09-18 改為拍立得顯影版（`design/day-timeline-directions/` 比稿的 Q 版）：固定影片背景、sticky 大字「常春藤的一天」隨相片靠近淡成底紋、六張隨捲動顯影的相片，點相片或按鈕翻到背面看故事與家長提問。時刻改用官網一日流程。備份 `versions/before-day-polaroid-20260918-160145/`。
- 2026-09-16 曾為橫向文字分頁與開放式圖文雙欄（已被上一項取代）。
- 方向鍵與 Home / End 可切換分頁，Tab 進入故事內容。
- 用餐／午休使用義華教室照片作空間參考並標示待補；日常文字為情境提案，不代表已核定作息。
- 新版的照片及標題起點保持穩定；問答展開不會拉長照片。手機文字分頁可橫向滑動，選取項目會保持可見。
- 2026-09-16 驗證：320／375／390／768／1024／1440px 無橫向溢出，六個片刻面板高度差為 0；問答展開照片尺寸不變，所有主要控制項至少 44px。Home／End、方向鍵、Tab、最後一段返回早安入園正常，`preview.html` 同步重新打包。
- 改版前單檔保存在 `versions/before-day-experience.html`。
- 本次文字分頁改版前備份：`versions/before-day-editorial-20260916-104150/`。

## 字型方向提案

三個方向並排的設計畫布已儲存為私密連結，見 `design/font-directions/README.md`（含連結、子集化字型與產生器）。園方選定後再把字型接進站內。

「關於常春藤」區塊（2026-09-15）：三個方向的畫布在 `design/believe-directions/`（含連結與產生器），採用左文右圖版並已實作進首頁；未採用的方向保留在畫布第二頁。

園方於 2026-09-10 選定方向 B：標題改用 LINE Seed TW（Bold 700、hero 800），字型子集放在 `assets/fonts/`（含說明與重新產生指令），頁尾註明字型來源；`package_preview.py` 會把字型內嵌進單檔版。

## 五校介紹加地圖與社群（2026-09-15，已採用方向 B）

首頁五校卡片與各校「交通與聯絡」頁加入 Google 地圖、LINE 官方帳號、Facebook。三個呈現方向的比較頁仍留在 `design/campus-directions/`（A 地圖清單／B 卡片加地圖抽屜／C 校區分頁）供參考；使用者選定 **B 卡片加地圖抽屜**，已實作進站：

- 首頁五校卡片新增電話下方一列：LINE、Facebook 圓形圖示 + 地圖按鈕；按地圖，卡片下方展開抽屜（免金鑰的 Google 地圖單點嵌入、LINE／Facebook 大按鈕、預約入口）。桌機預設展開義華校；手機需要點擊才展開，且會插在被點的卡片正下方。
- 各校內頁「交通與聯絡」（`#/校區/contact`）從純文字連結改為內嵌 Google 地圖 + LINE／Facebook 按鈕。
- 地圖 iframe 進到視口附近才載入（IntersectionObserver + `data-src`），避免 Google 的 embed 搶走頁面焦點與捲動位置。
- **資料缺口**：只查到義華校的 LINE（`lin.ee/gwl8fnA`）與粉絲專頁（`facebook.com/ivy.kids.fb`）；明華、崇德、國際、仁武的 LINE 官方帳號與各校粉專未查到，畫面上 LINE 以虛線「帳號待補」呈現、Facebook 暫時指向常春藤機構粉專（`facebook.com/ivykid`），不冒用義華帳號。**請園方提供四校的 LINE 與粉專連結，補進 `app.js` 的 `campuses` 物件（`line`／`facebook`／`fbNote`）。**
- Google 地圖目前是免金鑰的單點嵌入，一次只顯示一所；若要五校同框，需園方用 Google「我的地圖」建圖或申請 Maps API 金鑰（見 `design/campus-directions/README.md`）。

## 五校入口重排（2026-09-16）

依設計回饋把首頁「五校介紹」從五張聯絡資料卡改成真正的校園入口；mock-up 畫布 https://claude.ai/artifact/8PpG9rz5rc5UV1VaHfoGas ，工作檔在 `design/campus-entry-mockup/`。

- 五校同寬入口只留照片（4:3、逐張決定裁切位置）＋校名＋地區，整塊是一個連結；地址、電話、社群圓鈕、地圖按鈕、短橫線全部移除，校名不加箭頭。
- 下方常駐「校區位置與聯絡資訊」：校區 tab（滑鼠、方向鍵、點地圖圖釘都能切換）、地址電話、「預約參觀Ｘ校」主鈕、LINE／Facebook 文字連結、五校位置示意地圖（選校放大該校圖釘），右上角「規劃路線」開 Google 導航。沒有收合／展開列，也沒有關閉叉叉。
- 社群圖示重做：36px 細框圓徽章＋標題＋小字說明，取代原本的彩色圓鈕與大膠囊；各校內頁「交通與聯絡」同步換用。
- 首頁的 Google 地圖 iframe 改為 SVG 示意圖（座標來源 `design/campus-directions/`，只留視窗內 14 區，約 10KB）；各校內頁仍保留 Google 單點嵌入。
- 驗證：1440px 無水平溢出、tab／方向鍵／圖釘切換與路線連結同步、無主控台錯誤；`preview.html` 已重新打包。改前快照 `versions/before-campus-directory-20260916-140939/`。規則寫在 DESIGN.md「五校入口重排」。

## 五校分區輪播上站（2026-09-16 下午）

使用者在畫布 https://claude.ai/artifact/8PpG9rz5rc5UV1VaHfoGas 第三頁先選 A3，再改為 **A2 版面＋單一長橢圓軌道**（15:34 定案），並指定照片多些圓角；已照最終版改進首頁，取代中午上站的五校目錄版。

- 標題與引言置中；「← 選校軌道 →」置中：五校在同一條淡灰米底的長橢圓軌道裡，選中的是實心綠膠囊；不分地區（15:38 拿掉地區小標與分組線）。
- 左大照片（4:3、24px 圓角、逐校裁切）＋校區介紹句；右欄先 240px 示意地圖（16px 圓角），再校名地區、地址電話、「預約參觀Ｘ校」主鈕與「認識Ｘ校」校區頁入口、LINE／Facebook 徽章。手機軌道滿版，上一／下一校改到照片圖說列右側。
- 切換：軌道 tab 鍵盤操作、上一／下一校首尾循環、點地圖圖釘；照片預載後 200ms 淡入淡出，減少動態直接換，手動切換時 aria-live 播報目前校區。每 6 秒自動循環五校，依使用者要求移除暫停／播放鈕。滑鼠停留、鍵盤焦點位於區塊內、觸控按住、離開可視範圍或背景分頁時暫停；結束操作後重新計滿 6 秒繼續。減少動態效果時不自動播放。
- 打包器改為替換 `photoSrc` 單一定義；`preview.html` 已重打包，照片、字型皆內嵌。
- 驗證：1440px 與 390px 無水平溢出、無主控台錯誤；tab／方向鍵／上一下一校／圖釘切換後照片、介紹、資訊、地圖、路線、播報全部同步。改前快照 `versions/before-campus-carousel-20260916-152420/`（目錄版）與 `versions/before-campus-a2-20260916-153422/`（A3 版）；規則在 DESIGN.md「五校分區輪播」。

## 最新消息 A 版（2026-09-16）

- 已套用到首頁 `#/home/latest-news`，位置在分校資訊後，接續頁尾；導覽列與頁尾均有最新消息入口。
- 桌面左側三個活動日期卡、右側三則圖文消息；手機改為上下排列，消息使用縮圖加標題。配色、字型與間距延續選定的 A 版。
- 點擊消息或活動會開啟詳情；「所有活動／所有最新消息」提供完整範例清單，可返回清單、Escape 關閉並還原焦點。切換路由時視窗會關閉。
- 消息、日期、活動皆為示意；既有校園圖像不代表該則消息實拍。正式資料待園方提供，沒有報名送出或後端串接。
- `app.js` 的 `homepageNews` 集中管理資料、版面與視窗；`studio.css` 的 `.home-news` / `.hn-*` 為專用樣式。圖片透過 `photoSrc` 內嵌，`preview.html` 已同步打包。
- 五方向比較仍保留於 `design/news-directions/`，首頁情境模式可繼續比較其他方向。
- 驗證：首頁與單檔版各 7 種寬度（1440、1100、1024、901、768、390、375px）皆無水平溢出、破圖或 JavaScript 例外；詳情、返回清單、Escape 焦點、路由往返均通過，單檔版無本機 assets 請求。實際截圖：`output/playwright/home-news-a-{desktop,mobile,context}.png`。

## 首頁收尾調整（2026-09-16）

依園方要求，首頁暫時移除 FAQ 與底部「親自走一趟」預約橫幅，最新消息後直接接頁尾；導覽列的「參觀須知」與頁尾的「常見問題」連結同步移除。頁首預約參觀、預約表單及各分校頁面保留原有功能。`preview.html` 已同步更新。

## 關於常春藤 B2（2026-09-17 定案）

首頁 `#/home/about` 已套用 `design/b-layout-extensions/b2.html` 的錯落雙照片版：保留 SINCE 1997、主標與加長的單段介紹，移除內容上方重複的「關於常春藤」小標。淡綠底上的裝飾大字改為「關於／常春藤」。

背景在導覽列下方固定，文字與照片跟隨頁面捲動；離開此區才一起帶走背景。依園方追加要求，內容上方再留 `32svh`（180–360px）背景，1440×900 時增加 288px；手機使用 `24svh`（160–240px）。既有首屏揭幕效果保留，單檔 `preview.html` 已同步。

驗證：Chromium 100% 視窗尺寸 1920×1080、1440×900、1280×650、1024×768、901×700、768×1024、390×844、375×667、320×568、720×450 無水平溢出、破圖或 JavaScript 例外。捲動 120px 時，背景大字位移 0、主標位移 -120px。原生及模擬不支援 scroll timeline 的 fallback、減少動態、導覽與校區連結往返皆通過；減少動態停用揭幕及背景固定，內容仍完整可讀。Hero 內容高於視窗時維持既有正常閱讀模式。Safari／Firefox 尚未實機驗證。

截圖位於 `output/playwright/home-belief-b2/`。整合前備份：`/private/tmp/ivy-before-belief-b2-20260917-105629/`。

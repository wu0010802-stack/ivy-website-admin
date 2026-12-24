# CLAUDE.md — 常春藤官網

本檔是本 repo 對所有 AI agent（Claude Code、Codex 等）的**單一權威規則**；`AGENTS.md` 只是指向這裡的入口。全域規則（語言、模型調度、安全）另見 `~/.claude/CLAUDE.md`，本檔只寫這個 repo 才有的事。文件互相矛盾時：**有日期的較新業主裁定 ＞ 本檔 ＞ DESIGN.md／README ＞ 舊的 design/、versions/ 工作檔**。

## 這個 repo 是什麼

高雄常春藤幼兒園（常春藤教育機構，五校：義華、明華、崇德、國際、仁武）的正式官網與後台，已上線：官網 `https://www.ivykidschool.com`、後台 `https://admin.ivykidschool.com/admin/`。

- `web/` 公開官網（Nuxt SSR）、`admin/` 後台 SPA、`backend/` API，部署在 Railway。根目錄的 vanilla 原型 2026-09-19 起凍結（`63a0c05`），設計迭代一律在 `web/`，不回寫根目錄。
- **與園務系統三個 repo（ivy-backend／ivy-frontend／ivyManageSystem）無程式關聯**，接到任務先確認不是要動那三個；五個 campus key **不是** tenant_id。
- **這個 repo 是公開的**：金鑰、個資、正式站營運數字、還沒修好的弱點都不寫進版控文件、commit 或 PR。

## 開工前先確認基準

1. `git fetch` 後以 **`origin/main`** 為準。本機有多個 worktree，`feature/website-admin` 那個落後 main 兩千多個 commit，在那裡讀到的程式與文件多半過期；查現況用 `git show origin/main:<路徑>`、`git grep <字> origin/main`。
2. 新工作從 `origin/main` 開分支（`feature/**` 一 push 就跑 CI，其他名稱要開 PR 才跑）；要並行就開 worktree（慣例放 `output/worktrees/`）。常有其他 session 同時在做，別人的 worktree、測試庫、程序都不要動，要清先問。
3. `git status --short`：未提交的修改**全部視為使用者工作**。不 reset／checkout 還原／stash／clean，不 `git add .`、`-A`、`commit -a`。

## 品牌與經營目標

目標使用者是正在找幼兒園的高雄家長，**多半用手機**。原則與反參考見 `PRODUCT.md`，Logo、色彩、用語見 `docs/brand/brand-guidelines.md`（字型與預約用語以本檔為準）。

- **定位**：高質感、國際化、專業、溫暖，有教育機構的信任感與歷史底蘊。「國際化」指完成度比照國際一流教育機構，不是多放英文；中文閱讀優先，英文只當輔助。
- **真實優先**：用五校真實的校園照片與事實；沒有資料就留空或先問，不編數字、評價、師資，也不拿別校或義華的資料代填。新放的圖不拿 AI 產圖當真實校園照片。
- **避免制式 AI 網站感與過度童趣**：不用 Cormorant 斜體、粗明體配英文標語、寬字距眉標、細紋或雜訊紙紋。官網上不出現操作說明、製作過程、狀態這類開發輔助字。
- **經營目標**：品牌信任感、預約參觀轉換率、自然搜尋與在地 SEO、效能與可維護性、搜尋引擎與 AI 搜尋讀得懂。互相衝突時（例如動態效果拖慢手機首屏）說明取捨再決定，不默默犧牲其中一項。
- 要新的視覺方向時，**先問使用者不喜歡哪裡、想要什麼感覺**，不直接連做多版 mock；否決過的方向不再提（先查 `DESIGN.md`）。

## 架構：要跨檔才看得懂的部分

- **請求路徑**：瀏覽器只打 web 的同源代理 `/api/website/v1/**`（`web/server/routes/api/website/v1/[...].ts`）→ api；api 沒有公開網域。後台 build 後併進 web 的 `/admin/`。
- **內容路徑**：`web/server/data/site-fixture.json` 打底 → 後台發布的 release（`/api/website/v1/public/site`）覆蓋同種類的內容 → `web/app/utils/public-copy.ts` → 頁面。內容種類登記在 `backend/app/content/registry.py`。
- **型別路徑**：FastAPI → `contracts/openapi.json` → `contracts/generated/`，`admin/` 的型別取自這裡，不手寫。
- **後端**：`backend/app/main.py` 的 `create_app()` 掛各模組路由；定期工作（排程發布、通知 outbox、素材清理、個資保存清理等）由 `backend/app/workers/maintenance.py` 在 API 內執行，production 每 60 秒。
- **技術棧已定案**，不重開選型（背景在 `docs/analysis/2026-09-19-frontend-stack-assessment.md`）：Nuxt 4＋Vue 3＋TS；Vue 3＋Pinia＋Element Plus＋Vite；FastAPI **0.136.1 釘版**＋SQLAlchemy 2.0＋Alembic＋PostgreSQL。

## 檔案地圖

| 路徑 | 角色 | 動它前要知道 |
|---|---|---|
| `web/app/assets/css/` | `tokens.css` 顏色、`typography.css` 字級、`studio.css` 主題／頁首／膠囊／斷點 | container 斷點以 `studio.css` 開頭的 1100px 為準 |
| `contracts/` | OpenAPI、狀態機清單、產生的 TS 型別 | 改 API 或狀態機登記表後 `npm run contract:generate`；CI 跑 `contract:check` |
| `docs/state-machines/` | 狀態圖、轉移表與做法 | 動到任何狀態前先讀；`domain.md` 自動產生，不手改 |
| `deploy/` | Dockerfile、CI 腳本、`CICD.md`、部署紀錄 `README.md` | 正式站變數與上線步驟在 `deploy/README.md` |
| `docs/website-admin/` | 後台啟動方式、驗收表、維運手冊 | 改後端前先讀 `operations.md`「不可違反的規則」（其中「slots 預設人工確認」已被自選場次取代，以本檔「預約」為準） |
| `docs/specs/`、`docs/superpowers/plans/`、`docs/handoff/` | 各功能規格、計畫與執行提示 | 追溯決策時讀 |
| `DESIGN.md` | 設計規則與每輪定案／否決紀錄 | 改版前先讀相關章節；同一頁有多段時以日期較新的為準 |
| `README.md` | 日期 changelog，新的在最上面 | 換月時把上個月的段落（含 `deploy/README.md`）移到 `docs/changelog/`，連結補 `../../` |
| `design/`、`versions/` | 比稿工作檔、改版前快照 | 只供追溯，**不要把舊方案套回主站** |
| `output/`、`.playwright-*`、`.impeccable/`、`.codex/` | 本機截圖、worktree 與工具狀態，已 gitignore | 暫存物放這裡，不散在根目錄 |
| `index.html` `styles.css` `studio.css` `app.js` `assets/` `preview.html` | 凍結的原型與離線單檔 | 不修改；真的要動見檔尾「凍結原型」 |

## 常用指令

Node 用 `.nvmrc` 的版本（22.x），系統預設版本可能不同；後端用 `uv`（Python 3.12）。repo 沒有 lint script，也不要自行整批格式化。

| 目的 | 指令 |
|---|---|
| 官網預覽（不開後端） | `NUXT_WEBSITE_ENV=development NUXT_PUBLIC_CONTENT_MODE=fixture npm --prefix web run dev`（隱私權政策只在後台，此模式 `/privacy` 是 404） |
| 後台、API 啟動 | 見 `docs/website-admin/README.md` |
| 型別檢查 | `npm --prefix web run typecheck`、`npm --prefix admin run typecheck` |
| 前端單元測試 | `npm --prefix web run test:unit`（同 `npm run test:website`）、`npm --prefix admin run test:unit` |
| 只跑一檔 | `npm --prefix web run test:unit -- tests/seo.spec.ts`；分片加 `--shard=1/2 --maxWorkers=2` |
| 後端測試 | `cd backend && WEBSITE_TEST_DATABASE_URL=postgresql+asyncpg://localhost/<測試庫> uv run --frozen pytest`；單項接 `tests/test_x.py::test_y` |
| 契約 | `npm run contract:generate`、`npm run contract:check` |
| 端到端 | 先 `npm run e2e:build`，再 `npm run test:e2e`（公開站四視口）、`npm run test:e2e:stack`（全站）；環境頁另有 `npm run test:e2e:environment` |
| 部署腳本測試 | `python3 -m unittest discover -s deploy/tests` |
| SEO 檢查（唯讀） | `node scripts/check-public-seo.mjs https://www.ivykidschool.com`（最新消息關閉時會停在 `/news: canonical`，屬預期，但後面的項目就沒驗到） |
| 版面位移 | `E2E_BASE_URL=<網址> node scripts/check-layout-stability.mjs` |

- **測試庫**：每個 session 自己 `createdb` 一個名稱含 `test` 的庫，先 `alembic upgrade head`（需 `WEBSITE_ENVIRONMENT=test` 與 DATABASE_URL／SESSION_SECRET）；共用會互相清表。端到端測試每次都會刪掉重建自己的庫。
- **後端測試寫法**：conftest 的 app 共用同一批路由（`backend/tests/route_cache.py`），要用 `dependency_overrides` 時改用 `uncached_create_app`；新增很多測試後用 `--store-durations` 重產 `backend/.test_durations`，CI 分組才會平均。
- **機器只有 8GB RAM**：同時只跑一組重型測試或轉檔。負載高時後台測試會大量逾時（上限 5 秒），每次壞的項目不同、也沒有斷言錯誤；先看 `uptime`，等負載降下來單獨重跑那一檔，並對照 `main` 的 CI，同一項重複失敗或有斷言錯誤才當成真的壞。
- **沙箱裡會假紅**：不能開本機連線埠（`listen EPERM`）、連不到 PostgreSQL、uv 快取不可寫，都是環境限制，到沙箱外重跑。

## 每次改版必做的流程

1. 照「開工前先確認基準」。大改前要留得回去的版本：從乾淨分支改，git 就能回溯；在有未提交修改的工作區大改，先快照到 `versions/before-<主題>-$(date +%Y%m%d-%H%M%S)/`。
2. 改完依範圍驗證：
   - 官網：`web` 型別檢查＋單元測試；後台：`admin` 型別檢查＋單元測試。
   - 後端：相關 pytest，影響面大時跑全套；動到 API、型別或狀態機再跑 `contract:check`。
   - 改 `site-fixture.json`：連同後端讀它的測試一起跑（`git grep -l site-fixture.json -- backend/tests`）。
3. **畫面或互動有改，一定要開真的瀏覽器看**，不能只靠單元測試：桌機 1440 與手機 390 必看，版面大改再加 1024、375；看截圖，確認主控台沒有錯誤、沒有水平溢出、鍵盤可操作、減少動態時正常，預約入口仍可點。動到預約流程要在本機從選校走到「預約成功」；**不在正式站送測試預約**。
4. 記錄：README 頂部加日期段落；定案或否決的規則寫進 DESIGN.md 對應章節；比稿參數（`?xxx=`）定案後從程式移除。
5. 未經要求不 commit。使用者要求時用 Conventional Commit、繁體中文。

## 內容改哪裡才會生效

- **正式站發布過的內容種類，改 fixture 不會生效**，要在後台改；沒發布過的種類直接吃 fixture 或內建值，部署後就上線。動手前先查 `GET /api/website/v1/public/site` 的 `content` 有哪些鍵。2026-12-22 時還沒發布過的是 `admission_content`、`curriculum_page`、`environment_page`、`home_news`。
- 不替使用者在正式站後台發布或改內容，除非他明確要求。
- fixture 裡的維護備註欄位要列進 `public-copy.ts` 的 `withoutRetiredFields`，免得送到瀏覽器。
- 分頁開關（最新消息、入學資訊、30 週年頁、開放收錄）由使用者在後台切。關閉時 `/news` 轉回首頁、`/anniversary` 是 404，**不是 bug，不要自己打開**。
- 五校的 LINE、FB、IG 以後台為準，fixture 不完整；缺的留空，**不能拿義華的代填**。

## 設計硬規則（細節與理由在 DESIGN.md）

- 官網顏色唯一來源是 `web/app/assets/css/tokens.css`，後台是 `admin/src/style.css` 的 `:root`；遮罩、文字、錯誤、時間軸都走 token，元件裡不寫色碼、rgba 或 oklch 字面值。字級用 `typography.css` 的 token。
- **字型**：官網標題全站 LINE Seed TW 700，800 只給少數重點字；內文、按鈕、表單用系統字，日期與英文用 Source Sans 3。明體、圓體已退場，不加回來（`web/tests/site-structure.spec.ts` 會擋）。標題大字不放逗號、句號（`plainTitleLine`）。
- **字型檔**：`web/` 是完整 LINE Seed TW，切成 unicode-range 分片，一般中文不缺字；首屏的 Bold、ExtraBold critical 會預載。頁首品牌字是獨立小子集，補字要另切新檔、不動既有檔，`.woff` 與 `.woff2` 一起換並改 `?v=`。重切指令見 `web/public/assets/fonts/README.md`。`halt`／`palt` 對子集無效，標點收緊只能用負邊距。
- hero 遮罩對比要對**實際照片像素**量，桌機與手機分開量；手機首屏不做滿版壓字。
- 頁首貼視窗右緣的做法是 `.header-top` 滿版＋補 gutter，包在 `@media(min-width:901px)`；**禁止**用 `.header-book` 負邊距（自訂屬性裡的 % 在使用端解析）。
- 膠囊內任何 `span` 規則要明寫 `width/height/background`，否則被站內選擇器壓成白條。
- 觸控範圍至少 44px、鍵盤可操作、支援減少動態。
- 圖示只用 Phosphor Regular，官網 sprite 在 `web/app/components/IconSprite.vue`；英文只留 `lang="en"` 副標與外部連結 ↗。
- 已否決、勿再主動提：孩子的一天大標鏤空／白框、logo 雙濾鏡疊圖去背、拍立得捲動時的動態（起風掀角、順風微擺）、預約頁顯示剩餘場數或組數、`<title>` 加「高雄」。
- `ui-ux-pro-max` 之類的通用 UI 套件對本案不適用（會撞 PRODUCT.md 的反參考）。

## 預約與追蹤：改版時最容易弄壞

**預約**
- 官網只有自選場次，**送出成功即「預約成功」**；案件狀態只有已確認、已取消、未到場、已完成。Email 選填，確認信與修改連結只寄給有留 Email 的家長。
- 各校可選場次、改用電話或暫停，由後台決定，用 `GET /api/website/v1/public/booking-config/<campus key>` 查，不寫死在前端。
- 表單草稿含家長與孩子資料，只放 sessionStorage、預約成功就清掉；個資不寫進 localStorage 或網址。
- idempotency、最後名額並發要用真 PostgreSQL 驗證；通知在交易提交後才外發；點 LINE、電話不算預約。逐條見 `docs/handoff/2026-09-19-claude-website-admin.md`「預約不可違反的規則」與 `docs/specs/2026-09-30-parent-self-booking-design.md`。

**追蹤**
- 搬動或重寫區塊時，保留 `data-track-section`、`data-track-action`、`data-cta-entry`。新增區塊代碼要在 `admin/src/api/engagement.ts` 補中文名；`data-cta-entry` 是白名單，`web/app/utils/cta-analytics.ts` 與 `backend/app/operations/models.py` 要一致。
- GA4、Meta、OpenAI、LINE 的轉換事件只在伺服器回 `confirmed` 時送一次，參數只帶校區與入口，**不帶個資**。`/visit/manage`、`/admin`、`/preview` 完全不送；尊重 DNT／GPC。
- 第三方腳本等整頁載入後才載，不用 GTM。新增外部網域要改 `web/server/utils/security-headers.ts` 的 CSP；新增 inline script 要放 `web/app/utils/inline-scripts.ts` 並登記雜湊，否則正式站會被擋。
- 廣告來源靠 `ivy_src` cookie（`web/shared/attribution-cookie.ts`、`backend/app/booking/attribution.py`），改網址、轉址或表單時要確認來源還帶得到。
- 新增追蹤或收集新資料前，先確認隱私權政策有寫到。
- 上線檢查不要污染統計：只發 GET，並擋掉統計與第三方請求；`ivy_staff=1` cookie 只擋第一方統計，不擋 GA 與 Pixel。

## SEO 與 AI 搜尋

- 每個公開頁都要有自己的標題、描述、canonical、SSR 出來的 `<h1>` 與一份 JSON-LD（`web/app/utils/seo.ts`、`usePageSeo`）；內容要在 SSR 的 HTML 裡，不能只靠前端載入。
- 結構化資料、`llms.txt`、sitemap **只寫頁面上看得到、已發布的事實**；不編經緯度、營業時間、收費、評分，不放隱藏關鍵字。
- 兩個名字各有用途：「常春藤教育機構」是機構名與 `og:site_name`，「常春藤幼兒園」是 `<title>` 結尾與別名；要改時同步 `admin/src/composables/pageSeoDefaults.ts`。
- 在地 SEO 靠各校預約頁 `/visit/<校>`、各校地址電話的 Preschool 資料與 Google 商家檔案，不靠標題塞地名。
- 常見問題只有一份來源 `web/app/utils/admission-faq.ts`，頁面、結構化資料與 `llms.txt` 共用。
- 改或刪網址要補 301（`web/server/utils/site-redirects.ts`）並更新 sitemap；分校頁已拿掉，`/campuses/**` 301 回首頁。

## 效能與瀏覽器相容

- 目標：LCP ≤ 2.5 秒、INP ≤ 200ms、CLS ≤ 0.1，以手機為準。
- 照片用 `<ResponsivePicture>`；新圖只跑 `python3 scripts/optimize-site-images.py --only <代號>`，不整份重跑。不要再跑 `scripts/restore-day-photos.py`。`three` 之類的大套件不進首屏。
- 要支援 iOS 15／Safari 15.4：`color-mix`、`@container`、`subgrid`、`overflow: clip` 要補 `@supports not` 後備，不用 lookbehind 正規式（`web/tests/legacy-safari-20261113.spec.ts` 會擋）。
- 白底圖不要靠 `mix-blend-mode: multiply` 去底。

## 後端規則

- 權限一律走 `backend/app/auth/permissions.py` 的 capability 表與 `campus_scope`／`covers_campus`，不在路由寫 `role != SUPER_ADMIN`（`tests/test_permission_table.py` 會擋）。
- 狀態機登記在 `backend/app/state_machines.py`：加狀態、加轉移、或讓新的檔案寫 `status`／`review_status`，先改登記表再 `npm run contract:generate`（`tests/test_state_machines.py` 會擋）。前端新流程用單一具名狀態、不堆布林。
- 後台寫入端點都要留稽核（`tests/test_audit_coverage.py` 會擋），新的稽核鍵在 `admin/src/api/auditLabels.ts` 補中文。
- 「今天」「已過期」用營運時區 Asia/Taipei；限流計數存在 PostgreSQL，不放 process 記憶體。
- 招生入學比照園務招生：預約標記「已到場」在同一交易建立招生訪視；比率分母 0 回 `null`（畫面「—」）。與園務刻意不同之處在 `contracts/ivy-recruitment/README.md`，開關與開啟條件在 `deploy/README.md`「招生入學」。
- 官網用獨立 DB，不連 `ivymanagement`（`backend/app/config.py` 會拒絕啟動）。

## 部署

- **push 或合併進 `main`＝CI 通過後直接部署正式站，沒有 staging**（`.github/workflows/website.yml`）。未經使用者明確要求不 push、不合併。前後端檢查會擋部署，**E2E 不會擋**，紅了要自己看。只改 `*.md`、`docs/`、`design/`、`versions/` 不會跑 CI，也不部署。
- **migration 在 API 啟動時自動套到正式 DB**：要和上一版程式相容、90 秒內跑完；刪除或改寫既有資料的，合併前先手動備份正式 DB。失敗會讓 API 起不來。規則見 `deploy/CICD.md`。
- 不擅自改 Railway 變數、不發真實通知、不建付費服務；金鑰由使用者自己設定。互相依賴的變數一次設齊，分次改會造成停機。
- 部署後確認 `/release.json` 的 `base_commit`、首頁、`/api/website/v1/health` 與後台登入頁，再到 `deploy/README.md` 頂部補紀錄。

## 現況容易搞錯的事（2026-12-22 核對）

- 「孩子的一天」是背景影片（760px 分界切桌／手機檔）＋可翻面拍立得，不是分頁。
- 首頁五校是墨綠底板卡；網站內沒有嵌入地圖，地址連到 Google 地圖另開分頁。
- 頁首預約鈕全站一種：金色滿高色塊，手機退回膠囊；預約頁本身不放。
- 頁首捲過 40px 收成深綠膠囊：`SiteHeader.vue` 的 `PILL_PAGES` 任何寬度都收，其他頁只在 900px 以下收。
- `/about` 桌機手機是**同一份 DOM**（`AboutContent.vue`），現行版是 11-12 的「紅磚上的常春藤」；DESIGN.md 裡翻頁、畫冊、卡紙疊的舊章節不再適用。章節 id `story`、`whole-child`、`hope`、`voices` 不改（目次與後台預覽會用）。
- 30 週年頁（`/anniversary`）首屏是紀念影片的放映區（`AnniversaryFilm.vue`）：按了才播、播放時整頁關燈、直拿播直式版；舊的 30 秒開場動畫與 `AnniversaryIntro.vue` 已拿掉。影片、預告、封面由 `scripts/build-anniversary-film.py` 產生到 `web/public/assets/anniversary-film/`（單檔 < 50 MB），時間軸的素材另由 `build-anniversary-media.py` 產生到 `assets/anniversary/`，兩個資料夾不要混。影片的製作程式在 `design/anniversary-film-*`，成品不進版控。
- `web/` 的預約表單會真的送出（`POST /api/website/v1/public/visit-requests`）；凍結原型的表單只是示範。

## 驗證工具的本機繞法

- chrome-devtools MCP 的 `resize_page` 無效，用 `emulate` 指定 viewport（`1440x900x2`、`390x844x3,mobile,touch`）；手機截圖逾時就改跑 Playwright。
- 臨時 Playwright 腳本直接 `require('playwright')`＋`chromium.launch({channel:'chrome'})`，放 `output/playwright/`。
- ffmpeg 沒有 libwebp：先抽 PNG 再用 PIL 轉 WebP。
- 對比度不要在瀏覽器 seek 影片取樣，改 ffmpeg 抽幀後離線算。
- `npx impeccable detect --json <url>` 可用；`impeccable live` 這版跑不起來。
- 雲端容器跑 e2e 前先 `export LANG=C.UTF-8 LC_ALL=C.UTF-8`，否則中文下載檔名會變 `download`；PostgreSQL 要自己 `service postgresql start`，密碼用 `PGUSER`／`PGPASSWORD` 傳給 `start-api.sh`。

## 凍結原型（只有真的要動根目錄原型才看）

- 改完跑 `node --check app.js` → `python3 package_preview.py`，並連同 `preview.html`（刻意進版控）一起提交。預覽用 `python3 -m http.server 8765 --bind 127.0.0.1`，結束 `pkill -f "http.server 8765"`。
- `app.js` 壓成單行函式、無分節註解；切片刪除前**先印出行號範圍再刪**（曾兩次多刪共用宣告）。
- `package_preview.py` 靠**精確字串比對**替換（`photoSrc`、`DAY_FILM`／`DAY_FILM_MOBILE`、`url(assets/fonts/*.woff)`），對不上會 `assert` 失敗；要改這些寫法、格式化、或新增 CSS／字型檔，先改打包器。只內嵌 `day-film-mobile.mp4`，兩個常數共用同一份 data URI。
- 原型的 LINE Seed 是 737 字子集，不再補字。

## 委派與回報

- 唯讀盤點用 `scout` subagent；比稿類任務常同時開多個 `?param=` 方向，記得在定案後清掉。
- 回報只給結論、`檔案:行號`、實際跑過的指令與結果、未驗證項；沒看到成功輸出不宣稱通過。
- 不可逆或對外的動作（發布、刪對話、rotate token）先講不做。

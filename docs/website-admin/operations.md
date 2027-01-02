# 官網後台維運手冊

## 資料庫

- 開發：`ivy_website_dev`；測試：`ivy_website_test`（本機 PostgreSQL 14.15）。
- Migration：`cd backend && uv run alembic upgrade head`（需先設定 `WEBSITE_DATABASE_URL`/`WEBSITE_TEST_DATABASE_URL`/`WEBSITE_SESSION_SECRET`/`WEBSITE_ENVIRONMENT`）。

## 定期工作（排程發布、逾期占位、通知、清限流計數）

2026-09-24 起由 **API 程序自己定期執行**（`app/workers/maintenance.py`）：production
預設每 60 秒一輪，本機與測試預設關閉。`WEBSITE_BACKGROUND_JOBS_INTERVAL_SECONDS`
可覆寫（0＝關閉，否則 10–3600 秒）。

**2026-10-22 起公開的 `/api/website/v1/health` 只回 `status`、`environment`、`fixture_enabled`**
（部署 smoke 用）：它沒有驗證、經官網同源代理對所有人公開，原本帶的 `background_jobs`、
`media_jobs`（失敗步驟、最後成功時間）會讓外人輪詢得知哪個定期工作正在失敗（資安稽核）。
背景工作狀態改在後台「系統 → 系統狀態」（總管理者，`GET /admin/system-status`）看：
定期工作的 `running`、`last_completed_at`、`last_clean_at`（最近一次每一步都成功）、`failed_steps`、`stalled`，
轉檔迴圈的 `loop_running`、`last_processed_at`；同頁另有寄信與推播等設定是否已設、公開資料是否過期、
寄送與排程發布失敗筆數，以及寄測試信給自己（2026-10-15）；2026-12-22 起也有粉專貼文與廣告名單同步
（連續 3 小時／30 分鐘沒有成功、從來沒成功過、或 Facebook 授權 14 天內到期算要注意）。`last_completed_at` 只代表「有跑完一輪」，
步驟失敗也會更新，要看 `failed_steps` 是否為空；失敗步驟也會在 log 記一行 WARNING。

同一時間全域只會跑一輪（PostgreSQL advisory lock），多個 worker／副本或同時手動
執行 CLI 都不會重複處理。手動補跑或本機測試：

```bash
export WEBSITE_NOTIFICATION_EMAIL_SINK_DIR=./var/mail-sink   # 本機/測試用；沒設定時 email 管道略過、站內通知照寫
uv run python -m app.cli process-notifications
```

真實寄信（2026-09-24 起）：設定 SMTP 就會改用 SMTP，不再寫 sink 檔。

```bash
export WEBSITE_SMTP_HOST=smtp.example.org
export WEBSITE_SMTP_PORT=587                 # ssl 通常是 465
export WEBSITE_SMTP_SECURITY=starttls        # starttls｜ssl｜none（production 不允許 none）
export WEBSITE_SMTP_USERNAME=...             # 需要登入才設
export WEBSITE_SMTP_PASSWORD=...             # 放部署平台的 secret，不要寫進 repo
export WEBSITE_SMTP_FROM='常春藤官網 <noreply@example.org>'   # 設了 HOST 就必填
```

或改用 Resend（2026-11-11 起；走 HTTPS API，部署平台擋 SMTP 連接埠時用這個）。和 SMTP 只能擇一，兩個同時設會在啟動時報錯：

```bash
export WEBSITE_RESEND_API_KEY=...            # 放部署平台的 secret；建議用只有寄信權限、限定該網域的金鑰
export WEBSITE_RESEND_FROM='常春藤幼兒園 <noreply@send.example.org>'   # 網域要先在 Resend 驗證過
```

每一輪依序做五件事，一步失敗不擋後面的步驟：到期的**排程發布**（每筆自己一個交易，失敗或「官網已經是更新版本」寫在排程上、後台看得到原因）→ 產生**提醒**（員工的即將參觀提醒、家長參觀提醒，見下）→ 釋放逾期占位 → 處理 outbox（站內通知＋LINE＋寄信）→ 刪除過期的限流計數。

寄信未設定（沒有 SMTP、沒有 Resend，也沒有 sink）時，outbox 照常處理、只寫站內通知，email 管道略過；不會把訊息留著等日後設好寄信再一次寄出一堆舊通知；超過 24 小時才輪到的訊息也只寫站內通知、不寄信。寄信（SMTP 與 Resend 都是）在背景 thread 執行，不會卡住 API 的請求。

LINE 群組推播：設定 `WEBSITE_LINE_MESSAGING_CHANNEL_SECRET`／`WEBSITE_LINE_MESSAGING_ACCESS_TOKEN` 後，每則通知會先推到該校在後台「LINE 通知」頁指定的群組，再寄 email。沒指定群組、或官方帳號已被移出群組的校區直接略過。LINE 推播失敗（月額度用完、token 失效、bot 被移出群組、逾時）不會擋住 email：信照寄，整筆再以失敗重試，重試時只補推 LINE（2026-09-29 起；之前 LINE 一失敗 email 就一封都不寄）。啟用步驟見 `deploy/README.md`「LINE 群組推播」。2026-11-16 起群組訊息是卡片（附「開啟案件」按鈕）；家長可以選擇用 LINE 收自己的預約通知（後台「LINE 通知 → 家長 LINE 通知」每校打開），額度用到八成會在系統狀態列為要注意，見 `docs/specs/2026-11-16-line-integrations-design.md`。2026-11-25 起沒留 Email、也沒綁 LINE 的家長可以改用 LINE 通知型訊息（用手機號碼送，預設關閉），開通、驗收、回退與疑難排解見 `docs/website-admin/line-pnp-runbook.md`。

失敗的通知會在 `outbox_messages` 表留下 `status=failed`、`error_code`，可在 admin「站內通知」頁面看到對應的站內通知已產生（一般的案件狀態通知跟寄信是分開的：站內通知一定會建立，寄信才會重試/失敗）。**例外是提醒類通知**（`visit_upcoming`／`visit_request_overdue`）：寄送當下會重新判斷是否仍然成立（改期、取消、已處理、占位已換過或過期），不成立就整筆標成 `status=skipped`，連站內通知都不會建立——這是刻意設計，避免園方在後台看到「參觀已改期／已取消」但通知還說「即將參觀」的過期訊息。那天停課、家長還沒改約的即將參觀提醒仍會寄信與推 LINE 群組，標題改成「停課，尚未改約」，但同樣不建立站內通知；請看案件列表的「待人工處理」（總覽也有筆數）。

### 通知重新寄送（2026-09-25）

寄送失敗的通知（`status=failed`）可以在後台「站內通知 → 寄送失敗」區塊逐則或全部重新寄送（需 `booking.handle`），只補沒送到的管道與收件人，不會重複站內通知或重推 LINE；也可以用 CLI：

```bash
python -m app.cli requeue-notifications [--campus <key>] [--dry-run]
```

人工重新排入的通知不受「超過 24 小時不推播寄信」限制。

### 提醒（2026-09-25）

定期工作每一輪會依下列閾值產生提醒（以 `outbox_messages.dedupe_key` 去重，同一情境只送一次）：

- **即將參觀**（`visit_upcoming`）：已確認的參觀開始前 24 小時內提醒一次；改期後依新時段重新判斷；確認時就已在 24 小時內的不再另外提醒。
- ~~**逾期未處理**（`visit_request_overdue`）~~：舊流程（新需求待處理、待確認占位）的提醒，2026-10-06 隨舊狀態一起拿掉（`backend/app/notifications/reminders.py` 開頭說明）；案件一建立就是已確認，沒有「待處理」可逾期。

- **家長參觀提醒**（`parent_visit_reminder`，2026-10-15）：同一個到點判斷（開始前 24 小時），只排有 Email 的已確認案件；只寄 Email 給家長，期限內附修改連結、過了請家長來電；寄出前再判斷一次，改期、停課、取消、匿名化都不寄。正式站設好 SMTP 之前一律 skipped；上線後第一輪會替接下來 24 小時內的參觀補排。規則見 DESIGN.md「預約：參觀前 24 小時家長提醒信」。

員工的即將參觀提醒只送給園方（站內通知、LINE 群組、有 `booking.handle` 的人員 Email），不會通知家長；現行的兩種提醒（員工的即將參觀提醒、家長參觀提醒）裡只有後者寄給家長。上面的「逾期未處理」提醒已隨舊狀態在 2026-10-06 停用，不會再產生。

## 備份與還原

```bash
# 備份（對隔離開發/測試庫皆可；會拒絕連 ivymanagement）
cd backend
uv run python scripts/backup_website.py ./var/backups

# 還原（只能在 WEBSITE_ENVIRONMENT=test 執行，目標 DSN 必須通過 Settings 的隔離檢查，
# 資料庫名稱本身要含 test，而且要是剛 createdb 的空庫——備份是 plain pg_dump，
# 2026-10-22 起整批包在一個交易、出錯就停並回滾，灌進已有 schema 的庫會整批失敗）
createdb ivy_website_test_restore
WEBSITE_ENVIRONMENT=test WEBSITE_TEST_DATABASE_URL=postgresql+asyncpg://localhost/ivy_website_test_restore \
  uv run python scripts/restore_website.py ./var/backups/website-db-<timestamp>.sql
```

連線字串裡的 TLS 要求（`ssl`／`sslmode`、`sslrootcert`、`sslcert`、`sslkey`、`sslcrl`）與密碼會轉成 libpq 環境變數交給 `pg_dump`／`psql`，不進命令列（`app/libpq.py`）；不認得的參數（可能是安全設定）會拒絕備份或還原，不會默默丟掉。asyncpg 專用的快取調校參數（`statement_cache_size` 等）會略過。

已對隔離測試 DB + 測試媒體目錄實際演練過（見 `docs/website-admin/acceptance.md` Task 10 小結），備份產出一份 `pg_dump` SQL 與媒體 tarball，還原後 schema 與資料皆正確。**還原前務必確認目標是隔離測試環境，指令本身會拒絕在非 test 環境執行，但仍建議操作前再次手動確認 DSN。**

## 保存政策 / 資料清理（2026-09-26 改為後台可設定並持久化）

政策存在單列表 `retention_policies`，後台「個資與搜尋設定 → 個資保存政策」（2026-09-29 前叫「全站設定」）可調整，三個天數各自 30–3650 天、預設都是 365：

- `cancelled_days`：用於已取消與未到場案件。
- `completed_days`：用於已完成案件。
- `open_overdue_days`：未結案（新需求／聯絡中／待確認／已確認）案件超過這個天數只會**提醒**（`open_overdue_count`），不會被清理——未結案的案件一律不清。

結案時間＝`COALESCE(取消時間, 歷程裡完成/未到場的最新時間, 建立時間)`，不是加新欄位，靠歷程與既有欄位算出來。

- `GET`／`PUT /admin/site-policies/retention`：讀取／更新三個天數與 `auto_run_enabled`（是否讓定期工作每天自動清理一次），回傳試算筆數與 `real_run_allowed`。
- `POST /admin/retention/dry-run`、`POST /admin/retention/run`：依目前政策天數試算／執行（不再收 `older_than_days` 參數）；`run` 一樣預設回 403（`RETENTION_REAL_RUN_DISABLED`），需設定 `WEBSITE_RETENTION_ALLOW_REAL_RUN=true`。
- 定期工作要**兩個開關都打開**才會自動清理：部署變數 `WEBSITE_RETENTION_ALLOW_REAL_RUN=true`，以及後台政策頁的「自動清理」；任一沒開就什麼都不做。每個台北日期最多執行一次。
- `GET /admin/retention-runs`：清理紀錄（人工／排程觸發、天數、各類別筆數、`open_overdue_count`，不存案件 id）。只有真正執行才會留紀錄，dry-run 不留。
- 清理只會把 `parent_name`/`phone`/`questions` 改成匿名化文字，不動狀態、時段、預約設定，也不影響已經產生的 analytics 統計數字；同時會清掉案件歷程裡的自由文字原因。

**上線後要做**（需使用者處理）：到後台確認三個天數是否要維持 365；要開自動清理，除了後台開關，還要在 Railway api 服務設定 `WEBSITE_RETENTION_ALLOW_REAL_RUN=true`。

## 權限（2026-09-25 起：處理案件與設定分開、個資匯出逐人授權）

角色的能力表在 `backend/app/auth/permissions.py`，後台按鈕一律讀 `usePermissions()`／`effective_capabilities`（見下），不要在頁面裡另外寫角色判斷。

- **`booking.handle`**（總管理者、分校管理者、**接待人員**）：處理參觀案件——聯絡紀錄、人工補登、取消、未到場、完成（含家長提早到）、後台改期、修改家長資料、產生／撤銷家長管理連結。（站內通知標為已讀要 `booking.manage`，接待人員不行。）案件畫面把人員 id 翻成名字的同事清單（`/admin/visit-staff`）也列有這個能力的人。案件狀態只剩已確認、已取消、未到場、已完成（2026-10-06 起；舊的轉聯絡中、待確認已刪除）。
- **`booking.manage`**（總管理者、分校管理者）：預約設定、時段新增／容量調整／關閉、每週規則、休假日——接待人員看得到時段但不能新增或關閉。（承辦人與指派 2026-10-06 拿掉，資料表欄位保留、沒有畫面。）
- **`booking.export`**（個資匯出，逐人授權）：不是角色自動有，而是總管理者到「使用者 → 角色與校區」逐人勾選「可以匯出負責校區的家長個資（CSV）」，可授予分校管理者或櫃台；總管理者永遠可以匯出。`GRANTABLE_CAPABILITIES`（`backend/app/auth/models.py`）定義哪個角色可以被授予哪個 capability；改角色時系統會自動清掉新角色不適用的授權。
- **`content.shared`**（全站共用內容，逐人授權）：總管理者可以授予分校管理者或內容編輯編輯首頁／頁尾／網站設定等共用內容；內容編輯有授權也只能送審，發布仍要分校管理者或總管理者。
- **`content.release_restore`**（全站一鍵還原）：限總管理者。

後台每個按鈕、輸入框是否顯示／可用，一律依 `UserOut.effective_capabilities`（角色＋逐人授權算出的實際權限）判斷，不會出現「按了才 403」的情況；接待人員看不到時段新增／關閉、預約設定與每週規則，改成唯讀說明。

## 稽核紀錄（2026-09-25／26 大幅擴大範圍）

`GET /admin/audit-log?campus_key=` 現在涵蓋所有後台與登入相關的寫入端點，包含：預約設定（`booking_config.update`）、內容發布／還原／送審／核准／退回／排程（`content.publish`、`content.publish_scheduled`、`content.submit_review`、`content.approve`、`content.reject`、`content.schedule`、`content.schedule_cancel`、`content.restore`、`release.restore`）、使用者（建立、停權、角色與校區、重設/變更密碼）、時段（`visit_slot.create`／`update`）、案件狀態轉換（`confirm`／`contacting`／`cancel`／`no_show`／`complete`／`reschedule`／`add_contact_note`／`approve_reschedule`／`reject_reschedule`）、家長管理連結（產生／撤銷）、素材（上傳、更新、替換、封存、還原、清理、批次替換引用、匯入既有素材）、通知重新寄送、Google 登入成功／失敗與解除綁定、個資保存政策更新等，總共約 30 種動作。

`metadata` 欄位過濾掉 `phone`/`parent_name`/`password`/`email`/`questions` 等欄位，不會把個資寫進稽核紀錄；家長姓名、搜尋字、Google sub 等一律不記或只記代碼。`backend/tests/test_audit_coverage.py` 會靜態掃描所有 `/admin`、`/auth` 寫入端點往下追三層呼叫，沒有寫稽核就讓測試失敗（例外需求要明列理由，例如登入登出、存草稿、標記已讀、dry-run）——新增任何寫入端點請先確認這個測試會不會擋下。中文標籤（`admin/src/api/labels.ts`）也有 `labelCoverage.test.ts` 靜態比對後端的稽核動作／通知 kind／原因代碼，缺中文會讓 admin 測試失敗。

## 共用型別契約

```bash
npm run contract:generate   # 匯出 backend OpenAPI → contracts/openapi.json，產生 contracts/generated/website-api.d.ts
npm run contract:check      # CI 用；非零 exit code 代表契約與型別有 drift
```

## 完整測試

```bash
export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"
cd backend && env -i PATH="$PATH" HOME="$HOME" uv run pytest -q   # 106 passed
cd web && npm run typecheck && npm run test:unit && npm run build
cd admin && npm run typecheck && npm run build
npm run contract:check
npm run test:e2e   # 公開站四視口 Playwright（先 npm run e2e:build；自己起 API 與測試庫，見 tests/e2e/e2e-env.ts）
```

`env -i PATH="$PATH" HOME="$HOME"` 是為了避免本機殼層已 `source` 過 `.env.example` 之類的環境變數污染測試（曾經因為 `WEBSITE_ENABLE_FIXTURE=true` 殘留在環境裡，導致 3 個無關測試假失敗）。

## 不可違反的規則（2026-09-22 缺陷修復後確立）

改這些地方之前先讀這一節；每一條都對應一個實際重現過、已寫成迴歸測試的缺陷（`backend/tests/test_bugfix_regressions.py`、`admin/src/__tests__/bugfixRegressions.test.ts`）。

- **email 一律小寫存、小寫比對**。新增任何寫入 `users.email` 的路徑時要沿用 `UserCreateRequest` 的正規化；DB 端有 `uq_users_email_lower` 兜底。登入查詢不可用 `scalar_one_or_none()`。
- **共用資源（`campus_key IS NULL`）的寫入一律限 `super_admin`**。`require_scope(..., campus_keys=None)` 對非 super_admin 是「不檢查」而不是「拒絕」——這是 media 那個跨校破壞缺陷的根因。media 用 `_require_media_manage`、content 用 `_require_shared_or_scope`，新模組要照做。
- **素材是否「使用中」要看目前生效的 release，不能只看 `media_usages`**。後者每次存草稿都整批重建，只反映最新草稿。
- **刪除順序一律「先 DB、commit 之後才動磁碟」**。反過來會在交易回滾時留下「DB 有記錄、磁碟沒檔案」的破圖。
- **家長安全連結不是一次性，但必須可撤銷**（規格 6.4）。案件進終態（取消／完成／未到場／占位逾期）時一律呼叫 `access_service.revoke_access_for_visit_request`。家長端回應只能用 `ParentVisitRequestOut`（遮罩手機），不可回後台的 `VisitRequestDetailOut`。
- **`slots` 模式預設人工確認**（規格 197）。送出是 `pending_confirmation`（占名額、24 小時占位），只有 `slots_auto_confirm` 打開才直接 `confirmed`。任何回給家長的文案都要依實際 status，不可從 mode 推斷成「預約成立」。
- **公開查詢與公開送單共用同一份時段可訂判斷**（`slot_service.is_publicly_bookable`，規格 404：server 是唯一判斷來源）。
- **限流不可只綁來源 IP**。公開 API 全部經 web 代理進來，`request.client.host` 恆為代理位址；主要限流鍵要用業務值（手機、email），來源桶只當次要防線。詳見 `deploy/README.md`。
- **冪等重播不計入限流**。重播不建立新案件，算進去會讓正常的逾時重送被擋成 429。
- **會被綁進 `href` 的欄位用允許清單，不是黑名單**。瀏覽器會忽略 scheme 裡的 TAB／換行／控制字元，`java<TAB>script:` 可以繞過前綴比對。純文字欄位才用 `_reject_unsafe_scheme`。
- **「今天」「已過期」一律用 `app.common.timezones` 的營運時區（Asia/Taipei）**，不可直接拿 UTC 的日界線比對 `slot_date`。
- **樂觀鎖要配列鎖**。只比 Python 物件上的版本號，兩個人同時存檔會各自通過檢查。
- **逾期占位、排程發布、通知都靠定期工作**：API 內建（見「定期工作」）；如果把 `WEBSITE_BACKGROUND_JOBS_INTERVAL_SECONDS` 設成 0，就要另外排程呼叫 `python -m app.cli process-notifications`。容量計算本身已排除到期占位，所以名額不會卡住，但案件狀態、排程發布與通知都不會動。

## 素材儲存

`WEBSITE_MEDIA_STORAGE=local`（預設）存 `WEBSITE_MEDIA_ROOT`；`s3` 存 S3 相容物件儲存（Cloudflare R2、AWS S3…），設定與從 volume 搬遷的步驟見 `deploy/README.md`「素材改存 S3」。兩種儲存的讀檔都經 API 串流並支援 Range。本機可用 `uv run python -m app.cli media-copy-to-s3 --dry-run` 預覽搬遷。

上傳只接受 JPG、PNG、WebP、MP4（2026-09-25 起不再收 GIF；既有 GIF 素材照常可用），大小上限 `WEBSITE_MEDIA_MAX_IMAGE_MB`（預設 15）／`WEBSITE_MEDIA_MAX_VIDEO_MB`（預設 150），可一次選多個檔案（同時最多傳兩個）。

### 素材封存與清理（2026-09-25 起：刪除不再立即硬刪檔）

- 素材庫分「素材 / 已封存 / 待清理」三個分頁。**刪除只是標記待清理**（`deleted_at`），檔案不會立刻消失，`WEBSITE_MEDIA_PURGE_DELAY_DAYS`（預設 7）天後才由定期工作真的刪檔（`purge_media` 步驟，鎖列、commit 後才動磁碟，刪前重查有沒有又被引用）；期間可以在「待清理」分頁復原。
- 任何一版內容（草稿、官網現在的版本、已排程、**還可以還原的舊版本**）在用的素材不能刪除，只能「封存」（`archive`／`unarchive`，隱藏在選圖器但不刪檔）；「用在哪裡」（`GET /admin/media/{id}/usages`）列出引用它的內容、版本與欄位位置。
- 替換素材（上傳新檔取代舊檔）會依「用在哪裡」的清單，為每個受影響的內容項各存一份新草稿，**不會自動發布**；（2026-10-04 起校園探索沒有熱點，換照片後不用再複核。）
- 影片會記錄時長、寬高與上傳者；圖片除縮圖外，原圖長邊超過 1600 會多存一份大圖，官網與後台都改讀衍生檔（縮圖／大圖／poster），不再載原檔。

## 重設密碼連結（2026-10-04）

- 誰能寄：總管理者，在「使用者」→「重設密碼」→「寄重設連結」。不能寄給自己（自己的密碼到「我的帳號」改）。
- 對方沒收到：請他看垃圾郵件；可以再寄，同一個帳號 15 分鐘最多 3 封，再寄會讓前一封失效。到「操作紀錄」查「重設密碼連結沒有寄出」可以看到失敗原因。
- 寄出不會停掉原本的密碼。帳號疑似被盜要立刻踢人，用「停用」或「解除綁定並登出」。
- 設好新密碼後對方所有裝置登出，密碼錯太多次的登入暫停也一併解除。
- 本機開發要在 API 設 `WEBSITE_ADMIN_ORIGIN` 與 `WEBSITE_NOTIFICATION_EMAIL_SINK_DIR`，「寄重設連結」才能選（沒設時該選項停用並附說明）；信寫在 sink 資料夾。

## 影片轉檔（2026-10-04）

- 開關：`WEBSITE_MEDIA_VIDEO_PROCESSING=background|inline`（正式站預設 background；本機開發、測試與 `import-site-assets` 是 inline）、`WEBSITE_MEDIA_JOBS_POLL_SECONDS`（預設 5）。
- 後台「系統狀態」的轉檔項目（2026-10-22 起公開 health 不再帶）：`loop_running` 看背景迴圈是否還在跑（儲存體設定錯時迴圈會結束，變 `false`），`last_processed_at` 看最近一次結果、`failed_assets` 看處理失敗的素材數。
- 卡住時：`media_jobs` 表看 `status='running'` 的 `leased_until`；程序重啟後最多 120 秒會被接手，中斷 3 次標失敗。
- 轉檔限 2 執行緒（nice 10），一次只轉一支。影片上限 10 分鐘，超過的上傳當下就擋。已是可直接播的 H.264 且轉檔結果不小於原檔 90% 的，不寫衍生檔，官網照播原檔。
- 停機：先把執行中的工作放回佇列，再中止 ffmpeg；抽 poster 的 ffmpeg／ffprobe 不可中止，最多約 30／15 秒。Railway 的 `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` 若是 0，每次部署碰上轉檔都算一次嘗試（最多 3 次）。
- 既有影片補轉檔：`python -m app.cli transcode-media-videos`（dry-run）→ `--apply`（排入背景）。排除已有 done 工作與超過 10 分鐘的影片；沒有 `--force`，之後改轉檔參數要手動清 `media_jobs` 才會重列。
- 既有圖片補中圖：`python -m app.cli regenerate-media-variants`（dry-run）→ `--apply`。會把每張圖的縮圖／中圖／大圖全部重產，全站圖片網址換一次。
- 既有圖片補大圖（2026-11-09 起長邊 481–1600 的圖片也要有同尺寸的 WebP 大圖，官網才不會直接送 PNG 等原檔）：同一支指令，dry-run 會列為「缺大圖」，`--apply` 補上。
- inline 模式在呼叫端交易內等 ffmpeg，長影片可能撞 idle_in_transaction 300 秒；正式站全新匯入長影片（`import-site-assets`）要先改設 background。

## 國定假日與停班停課（2026-10-14）

- **每年一次匯入國定假日**：人事行政總處通常 6 月公布隔年的辦公日曆。到「參觀場次」→「匯入國定假日」，確認年份（上半年預設今年、下半年預設明年）、按「從政府資料開放平台下載」，確認清單（可以取消勾選照常開放的日子）與校區；週末節日也會建休假，2027-01-01 以前匯入過、又要開週末場次的學校請再匯入一次，看試算數字後按「套用」。管多校的人可以一次勾全部校區。
- **連不到開放平台時**：到政府資料開放平台搜尋「行政機關辦公日曆表」，下載那一年的 CSV（**不是**「Google行事曆專用」那份），在同一個對話框按「上傳 CSV」。
- **年中有更新版**（例如 114 年 10 月公布的「(1141020更新)」）：重新下載套用即可，已經是休假日的日子不會重建、原因不會被蓋掉，只會補上新增的假日。
- **颱風或臨時停課**：「參觀場次」→「停班停課」，選日期、校區、原因（會寫進給家長的信），先看試算再按「確認停課」。已約的預約不會被取消：有 Email 的家長收到附修改連結的停課通知，可以自己改約或取消（停課日不受線上修改期限限制）；沒有 Email 的列在「參觀案件」→「待人工處理」，由櫃台來電。正式站沒設寄信時不會寄任何信，全部要來電。
- **之後再補寄**：月曆點那一天，面板上的「寄停課通知（N 組）」。已經寄過的不會重寄。
- **停課取消了**：月曆點那一天按「取消休假」，場次重新開放；還沒寄出的停課通知寄送前會發現那天已不是休假日，自動略過。已經寄出的信收不回，確認框會列出收過停課消息的家長與電話，請逐一來電說明照常參觀。同一天之後又要停課，再按一次「停班停課」就好：那封被略過（或寄送失敗）的通知會重新寄，已經收到過的家長不會重寄。
- 操作紀錄：「匯入國定假日」「停班停課」每校各一筆，細節寫建了幾天、寄給幾位、幾位要來電。

## 每月填廣告花費（2026-11-16）

- **誰、何時**：總管理者，每月初把上個月各平台的花費填進招生統計 → 廣告成效 → 「其他平台花費（每月手填）」→ 新增（月份、平台、新台幣金額、備註）。同月同平台再填會覆蓋；可編輯、刪除。Google 由 GA4 自動讀，不用填。
- **平台**：ChatGPT、Meta、LINE、其他網路廣告、離線花費。「離線花費」指不在網路上的招生花費（例如傳單、海報、活動攤位），不對應任何官網進站，所以只列出花費，官網記不到它帶來的預約，不算成本。
- **沒填的呈現**：有預約但整段期間都沒填，花費顯示「未填」、成本欄「—」；只缺部分月份就照已填的加總並註「缺 N 個月」。
- **Meta 廣告網址**：之後投 Meta 廣告時，廣告網址要帶 `utm_medium=paid&utm_source=facebook` 才算得進來；只有 `fbclid` 會被當成一般 Facebook 分享。2027-01-01 起 `utm_medium` 也認 `cpm`、`paid-social` 這類寫法，`utm_source` 也認 `an`、`msg`、`th`（廣告聯播網、Messenger、Threads）；`utm_source=google` 加付費的 `utm_medium` 算 Google 廣告。

## Meta 名單型廣告的「廣告名單」（2026-11-26）

規格：`docs/specs/2026-11-26-meta-lead-inbox-design.md`。

- **做什麼**：家長在 Facebook／Instagram 的即時表單送出後，後端每分鐘拉進後台「參觀預約 → 廣告名單」，並推一則「有 N 筆新名單」到該校 LINE 群組（只有校名與筆數，不含家長個資）。櫃檯打電話確認後按「轉成參觀案件」，走原本的補登（要選場次）；規格 6.2 不得自動建案，名單本身不占名額。打不通、重複的按「略過」。
- **啟用**（使用者在 Railway 設）：沿用 `WEBSITE_FACEBOOK_ACCESS_TOKEN`、`WEBSITE_FACEBOOK_PAGES`，另設 `WEBSITE_META_LEADS_ENABLED=true`。選填 `WEBSITE_META_LEADS_SYNC_SECONDS`（預設 60）、`WEBSITE_META_LEADS_RETENTION_DAYS`（預設 90）。token 要再有 `leads_retrieval`、`pages_manage_ads`；粉專若在「潛在顧客存取權管理員」限制了存取，要把產生 token 的人或系統使用者加進去。
- **其他校要接（2026-11-26）**：五校粉專由不同 FB 帳號管理，各校放自己的 `WEBSITE_FACEBOOK_<校>_ACCESS_TOKEN`（沒放的沿用共用那把），並用 `WEBSITE_META_LEADS_PAGES` 列出要拉名單的校區（有設就以它為準，不影響粉專貼文同步用的 `WEBSITE_FACEBOOK_PAGES`）。步驟見 `deploy/README.md`「Meta 名單型廣告」。
- **同步失敗**：頁面上顯示步驟與 Meta 錯誤代碼。「讀取即時表單」或「讀取名單」HTTP 403／code 200、code 10 多半是權杖少了上面兩個權限；code 190 是權杖過期。換好 token 後按「立即同步」。連續 30 分鐘不成功時，系統狀態與營運總覽會列「要注意」；授權到期前 14 天在系統狀態「粉專貼文同步」那一列提醒（義華 2027-02-24 到期，步驟見 `deploy/README.md`「各校 Facebook 粉專貼文同步」A 段，權限要含 `leads_retrieval`、`pages_manage_ads`）。
- **個資**：轉成案件時名單上的姓名、電話、作答立刻清掉（資料在案件裡，跟著案件的保存政策走）；沒轉的名單收到 90 天後自動刪除。
- **回傳 Meta**：轉成的案件在「標記已到場」「已預繳」時，若設了 `WEBSITE_META_PIXEL_ID`、`WEBSITE_META_CAPI_TOKEN`，會以 CRM 名單事件格式送 Meta 名單編號（不送姓名電話），之後可在 Meta 事件管理工具設定「轉換名單最佳化」。
- **各活動的花費與成效（2026-11-29）**：「招生統計 → 廣告成效」的「Meta 活動」每小時從廣告帳號抓各行銷活動的花費、曝光、名單數，接上這些名單轉成的案件、到場、預繳。要另一把有 `ads_read` 的用戶權杖（`WEBSITE_META_ADS_ACCESS_TOKEN`，授權約 90 天要重做一次，畫面會提醒）與 `WEBSITE_META_AD_ACCOUNTS`；設了之後 Meta 花費不用再每月手填。讀取失敗寫步驟與代碼：code 190 是權杖到期，照 `deploy/README.md`「Meta 廣告活動的花費與成效」重新產生。

## Google 商家檔案與搜尋需求（2026-11-25）

- **在哪裡看**：商家檔案在成效統計 →「怎麼來、怎麼逛」（Google 搜尋下面），按月、不隨頁首期間變動；搜尋需求在招生統計 → 廣告成效最下面。都只有總管理者看得到。啟用步驟見 `deploy/README.md`「Google 商家檔案與 Keyword Planner」。
- **維護關鍵字**：在「搜尋需求」輸入家長可能搜尋的字（「三民區 幼兒園」「左營 幼稚園 推薦」），最多 50 個、每個最多 10 個詞；不分大小寫不能重複。新加的一小時內會抓到最近 48 個月，畫面顯示最近 12 個月。可以在 Keyword Planner 設定好之前先加。
- **怎麼讀**：「量太少」是 Google 那個月沒給數字（不是 0）；「—」是 Google 還沒有那個月的資料。地區可切高雄市、三民區、左營區；鳥松區、仁武區 Google 沒有區的層級。商家檔案的搜尋字詞次數少時 Google 只說「少於 N」。
- **同步失敗**：畫面寫原因與建議。最常見是「以 refresh token 取得 Google 權杖（HTTP 400）」：授權被撤銷，或 OAuth 同意畫面還在「測試」狀態（7 天就過期）——重新授權、換掉 Railway 的 refresh token。HTTP 403 是 API 還沒核准（商家檔案）或存取等級不到 Basic（Keyword Planner）。

## 到期表（2027-01-01 整理）

做完就把日期改成下一次的。日期以右欄的文件為準。

| 到期日 | 項目 | 到期後會怎樣 | 要做什麼 | 出處 |
|---|---|---|---|---|
| 2027-02-24 | 義華 Facebook 粉專授權（資料存取，約 90 天一次） | 粉專貼文與廣告名單停止更新 | 2027-02-10 前由本人重新產生權杖並換掉變數，權限含 `leads_retrieval`、`pages_manage_ads` | `deploy/README.md`「各校 Facebook 粉專貼文同步」A 段 |
| 2027-02-27 | Meta 廣告帳號授權（`ads_read`，資料存取，約 90 天一次） | 廣告成效的 Meta 花費停止更新 | 和上一項一起重做 | `deploy/README.md`「Meta 廣告活動的花費與成效」 |
| 2027-03-22 | 後端套件公告放行（Pillow，CVE-2026-137940） | 仍沒有修正版的話，CI 會擋住所有 PR 與部署 | 3 月中查有沒有新版；有就升級並拿掉放行，沒有就重新評估再決定 | `.github/workflows/website.yml`、README 2026-12 段落 |
| 2027-04-30 | Node 22 停止維護 | 網站照常，但不再有安全修正 | 4 月前排 Node 24 升級：`.nvmrc`、`deploy/web.Dockerfile`、CI | Node.js 官方時程 |
| 2027-08-01 前 | 換學年 | 編班停在舊學年 | 排編班結轉；學區對照檔換成新學年 | README、`backend/app/admissions/geo/school_districts.py` |
| 2027-10-30 | 網域 `ivykidschool.com` | 官網與信箱失效 | 2027-09 前轉入 Cloudflare Registrar（Wix 會在到期前 30 天自動續約，避免重複付錢） | `migration-checklist.md` |
| 2027-11 | Google Ads API v26 停用 | 搜尋需求停止更新 | 之前把 `WEBSITE_GOOGLE_ADS_API_VERSION` 改成新版 | `deploy/README.md` |

`www.ivykidschool.com` 的憑證由 Railway 自動續，不用處理。

## 已知限制（誠實列出，2026-09-25／26 更新）

- `web/` 已改用完整 LINE Seed TW（見 `web/public/assets/fonts/README.md`），CMS 開放編輯標題不再受子集缺字限制。**品牌名稱與 Logo 仍在後台鎖定不可改**，但理由已不是字型子集，而是 2026-09-19 的業主品牌核可（「網站標題與電話」頁有說明）。
- 時段規則現在會自動往後延展：定期工作每天依每週規則把時段補到「最遠開放天數」，跳過休假日與已開始的場次，冪等、不動已存在或手動調整過的時段；改規則或最遠開放天數後約一分鐘內就會補；要整天停開請設休假日。（「依規則產生時段」手動補範圍的 API 2026-10-08 刪除，後台早已沒有那顆按鈕。）
- 稽核紀錄已涵蓋幾乎所有管理操作（見上「稽核紀錄」），並有靜態測試擋漏寫。
- 影片上傳後在背景轉檔（`app/media/jobs.py`，見上「影片轉檔」）：處理失敗的影片保留原檔，**不計入校區素材空間**（使用者接受），重新處理也不檢查配額；刪除後照一般刪除流程清理。ffmpeg 與 API 同一個容器、同一個程序，轉檔期間 API 會分到較少 CPU；容器資源是否足夠待上線後看 Railway metrics。
- 規格 190 的 `age`／`preferred_time` 已改存固定代碼（2026-09-24，migration `a9c4e2f7d316` 轉換既有資料）。API 仍接受舊版官網送的中文標籤並換成代碼；冪等 hash 用中文標籤計算，跨版本重送不會誤判成 409。
- 公開端點限流的來源桶依賴 web 代理帶上的 `x-website-client-ip`（`web/server/routes/api/website/v1/[...].ts` 已設定並顯式覆寫）。若日後把 api 直接暴露到公網，必須先拿掉 `WEBSITE_TRUSTED_CLIENT_IP_HEADER`，否則這個 header 可被偽造。
- 共用內容（首頁、頁尾、網站設定、共用素材）預設只有總管理者能改；總管理者可以對分校管理者或內容編輯授予「全站共用內容」（`content.shared`）。內容編輯有授權也只能送審；有授權的分校管理者可以發布與審核共用內容。**個資匯出已改為逐人授權**（見上「權限」一節），不再是依角色自動給。
- 分校停用現在是**官網整校下架**（2026-09-25 起）：該校預約頁（`/visit/<校>`）回 404（分校頁 2026-10-03 已拿掉，`/campuses/**` 一律 301 回首頁）、首頁五校區塊／頁尾／選單／sitemap 不列、公開時段查詢回空清單、只適用該校的全站消息不輸出；重新啟用後恢復，草稿預覽照常可看。
- 重設密碼（2026-10-04）：有設定 SMTP 與 `WEBSITE_ADMIN_ORIGIN` 時，總管理者在「使用者」頁寄重設連結（30 分鐘、用一次），對方自己設定新密碼；「寄重設連結」選項永遠顯示，沒設定或目標帳號已停用時為停用狀態並附說明，只能直接設新密碼、自行告知。直接設新密碼會一併解除密碼登入暫停，不論有沒有設定寄信，部署後就生效。登入頁不提供自助忘記密碼（使用者裁定）。
- 登入稽核：帳密、Google、LINE 的成功與失敗都有寫（`user.login_password`／`_failed`、`user.login_google`／`_failed`、`user.login_line`／`_failed`，見 `backend/app/auth/`）；日常登入在操作紀錄預設不顯示（`ROUTINE_LOGIN_ACTIONS`）。
- 家長通知只有 Email：預約成功、已變更（含園方改期）、已取消三種信（`backend/app/notifications/parent_email.py`），家長沒填 Email 或正式站沒設 SMTP 時不寄。家長「申請改期、等園方核准」的流程 2026-09-30 停用，2026-10-08 連同後台核准／退回與 `reschedule_requests` 表一起刪掉。
- 背景轉檔已做（見上「影片轉檔」）。

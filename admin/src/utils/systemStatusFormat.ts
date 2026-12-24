// 系統狀態頁的文字（2026-10-15 規格 docs/specs/2026-10-15-admin-system-status-design.md §3.3）。
// 後端只回 key、level 與結構化的 detail（鍵見 backend/app/operations/system_status.py），文案都在這裡；
// systemStatus.test.ts 會比對後端的步驟名、公開資料清單與列 key，新增了沒補中文會失敗。
import { formatDate, formatDateTime } from '../api/labels'
import type { SystemStatusItem } from '../api/types'

export type StatusLevel = SystemStatusItem['level']
export type StatusSection = 'services' | 'background' | 'datasets' | 'notifications'
type Detail = Record<string, unknown>

export interface StatusTagText { text: string; type: 'success' | 'danger' | 'warning' | 'info' }

export const ITEM_LABELS: Record<string, string> = {
  smtp: '寄信',
  line_messaging: 'LINE 官方帳號',
  web_push: '手機推播',
  turnstile: '機器人驗證（Turnstile）',
  google_login: 'Google 登入',
  line_login: 'LINE 登入',
  media_storage: '素材儲存',
  admissions: '招生入學',
  geo_auto_sync: '公開資料自動同步',
  retention_auto_run: '個資自動清理',
  maintenance: '維護排程',
  media_jobs: '影片轉檔',
  geo_sync_loop: '公開資料同步程式',
  facebook_sync: '粉專貼文同步',
  meta_leads_sync: '廣告名單同步',
  error_reports: '錯誤回報',
  failed_outbox: '通知寄送失敗',
  failed_publish_jobs: '排程發布失敗',
}

// 與 backend/app/admissions/geo/models.py 的 DATASETS 同一組（campuses 是內部指紋，不列）。
export const DATASET_LABELS: Record<string, string> = {
  doorplates: '門牌',
  kindergartens: '幼兒園名單',
  babycare: '托嬰名單',
  population: '各里人口',
  births: '各里出生數',
  migration: '各里遷入遷出',
  income: '村里所得',
  new_homes: '新成屋交屋',
  kindergarten_fees: '幼兒園收費',
  presale_buildcases: '預售建案',
  kindergarten_penalties: '幼兒園裁罰',
  kindergarten_evaluations: '幼兒園評鑑',
  elementary: '國小一年級人數',
  marriages: '各里結婚',
}

// 與 backend/app/workers/maintenance.py 的 failed_steps 同一組。
export const STEP_LABELS: Record<string, string> = {
  publish_jobs: '排程發布',
  extend_slots: '依規則補場次',
  reminders: '參觀提醒',
  outbox: '寄送通知',
  rate_limits: '清除限流計數',
  ad_conversions: '回傳廣告平台（到場、預繳）',
  // 成效統計補強（2026-11-20）。
  stats_health: '官網統計異常提醒（總部 LINE 群組）',
  line_reports: '週報與月報（總部 LINE 群組）',
  line_rich_menus: '圖文選單換上與換回（已預約的家長）',
  monthly_rollup: '成效統計每月彙總',
  purge_media: '清除待刪素材',
  audit_client_info: '清除操作紀錄的舊 IP 與裝置',
  stale_auth: '清除失效的登入與重設連結',
  // Meta 廣告名單（2026-11-26）：沒轉成案件、收到超過保存天數的名單。
  meta_leads: '清除過期的 Meta 廣告名單',
  retention: '個資保存清理',
  digest: 'LINE 群組每日摘要',
}

// 後端實際只會回後六種；not_configured 走 409 EMAIL_NOT_CONFIGURED，這裡留著當防呆，兩邊同一句。
export const TEST_EMAIL_ERROR_TEXT: Record<string, string> = {
  not_configured: '還沒設定寄信',
  auth_failed: '寄信伺服器帳號或密碼錯誤',
  connect_failed: '連不上寄信伺服器，請檢查主機、port 或加密設定',
  rejected: '寄信伺服器拒收（寄件或收件地址被擋）',
  quota: '寄信服務的額度用完了，或寄得太快，請晚點再試',
  timeout: '寄信伺服器太久沒有回應',
  other: '寄信伺服器回了其他錯誤',
}

const SECURITY_LABELS: Record<string, string> = { starttls: 'STARTTLS', ssl: 'SSL', none: '不加密' }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const count = (value: unknown): number => (typeof value === 'number' ? value : 0)
const when = (value: unknown): string => formatDateTime(typeof value === 'string' ? value : null)

// 頁首「資料時間 HH:MM」：台北時間，只有時分（hourCycle h23：午夜寫 00:05 不是 24:05）。
const clockFormatter = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Taipei' })
export function formatClock(value: string | null | undefined): string {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? clockFormatter.format(date) : '—'
}

export function itemLabel(item: SystemStatusItem, section: StatusSection): string {
  return (section === 'datasets' ? DATASET_LABELS[item.key] : ITEM_LABELS[item.key]) ?? item.key
}

// 後端 geo/sync.py 的 _error_text：自己的中文訊息照寫，httpx 與其他例外只留類別名稱。
// 類別名稱園方看不懂（2026-12-22）：連線問題換成白話，其他的說清楚要找誰、把代碼留給技術人員。
const UNREACHABLE = /(Connect|Read|Write|Pool)(Timeout|Error)$|(RemoteProtocol|Proxy)Error$/
function syncReason(error: unknown): string {
  const raw = text(error)
  if (UNREACHABLE.test(raw)) return '連不上資料來源的網站，或對方太久沒有回應'
  const http = raw.match(/HTTP (\d{3})$/)
  if (http) return `資料來源網站回應錯誤（${http[1]}）`
  const code = raw.match(/^下載或匯入失敗：(\w+)$/)
  return code ? `資料處理時出錯，請技術人員查看（${code[1]}）` : raw
}

function describeDataset(item: SystemStatusItem, d: Detail): string {
  // 正式站自動下載連不到門牌來源（計畫裁定 P4）：過期或失敗都請人手動匯入。
  if (item.key === 'doorplates' && item.level === 'attention') return '門牌超過 35 天沒換版，或自動下載失敗：請到電腦上用匯入指令更新門牌（每月一次）'
  if (!d.imported) return d.error ? `還沒匯入成功：${syncReason(d.error)}` : '尚未匯入'
  if (d.error) return `最近一次同步失敗：${syncReason(d.error)}`
  // auto_sync_off：這一列的更新不由自動同步負責（後端只在已匯入的非門牌列帶 true），過期只是資訊。
  if (d.stale) return `超過 ${count(d.stale_days)} 天沒有更新${d.auto_sync_off ? '（自動同步沒開，資料不會自己更新）' : ''}`
  const version = text(d.label) ? `版本 ${text(d.label)}・` : ''
  const checked = d.checked_at ? `・最後確認 ${when(d.checked_at)}` : ''
  return `${version}更新於 ${when(d.synced_at)}${checked}`
}

function describeMaintenance(item: SystemStatusItem, d: Detail): string {
  if (item.level === 'off') return '這個環境不跑背景排程'
  if (!d.running) return '背景排程沒有在跑'
  const steps = Array.isArray(d.failed_steps) ? (d.failed_steps as string[]).map((step) => STEP_LABELS[step] ?? step) : []
  const parts: string[] = []
  if (d.stalled) {
    parts.push(d.last_completed_at
      ? `超過 ${count(d.stale_minutes)} 分鐘沒有跑完一輪（上次 ${when(d.last_completed_at)}）`
      : `啟動超過 ${count(d.stale_minutes)} 分鐘還沒有跑完一輪`)
  }
  if (steps.length) parts.push(`最近一輪失敗的步驟：${steps.join('、')}`)
  if (parts.length) return parts.join('；')
  return d.last_completed_at ? `上次跑完 ${when(d.last_completed_at)}` : '剛啟動，還沒有跑完第一輪'
}

function describeMedia(d: Detail): string {
  if (d.mode === 'inline') return '影片在上傳時直接處理，沒有背景佇列'
  if (!d.loop_running) return '轉檔背景程式沒有在跑，新上傳的影片會一直停在處理中'
  const queue = `待處理 ${count(d.pending)}・處理中 ${count(d.running)}`
  return count(d.failed_assets) ? `${count(d.failed_assets)} 個素材處理失敗（${queue}）` : queue
}

function describeGeoLoop(item: SystemStatusItem, d: Detail): string {
  if (item.level === 'off') return '沒有開啟自動同步'
  if (!d.running) return '公開資料同步程式沒有在跑'
  if (d.stalled) {
    return d.last_run_at
      ? `超過 ${count(d.stale_hours)} 小時沒有同步（上次 ${when(d.last_run_at)}）`
      : `啟動超過 ${count(d.stale_hours)} 小時還沒有同步`
  }
  return d.last_run_at ? `上次同步 ${when(d.last_run_at)}` : '剛啟動，還沒有跑完第一輪'
}

const span = (minutes: number): string => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} 小時` : `${minutes} 分鐘`)

const names = (value: unknown): string => (Array.isArray(value) ? (value as string[]).join('、') : '')

function syncProblems(d: Detail): string[] {
  const failed = names(d.failed_campuses)
  const never = names(d.never_synced)
  return [
    failed && `${failed}超過 ${span(count(d.stale_minutes))}沒有同步成功`,
    never && `${never}還沒有同步成功過`,
  ].filter(Boolean)
}

const lastSynced = (d: Detail): string => (d.last_success_at ? `上次同步 ${when(d.last_success_at)}` : '剛啟動，還沒有跑完第一輪')

// 後端 system_status.py _access_detail 的一組：同一天到期、停掉的東西也相同的校區。
interface AccessGroup { campuses: string[]; expires_at: string; expired: boolean; days_left: number; posts: boolean; leads: boolean }

function describeAccess(group: AccessGroup): string {
  const what = group.posts && group.leads ? '貼文和廣告名單都不會' : group.leads ? '廣告名單不會' : '貼文不會'
  const whose = `${group.campuses.join('、')}的 Facebook 授權`
  const day = formatDate(group.expires_at)
  if (group.expired) return `${whose}已在 ${day} 到期，${what}再更新，請重新授權一次`
  return `${whose} ${day} 到期（${group.days_left > 0 ? `剩 ${group.days_left} 天` : '今天'}），到期後${what}再更新，請重新授權一次`
}

// 粉專貼文同步（2026-12-22）：貼文和廣告名單用同一把 Facebook 授權，到期前 14 天在這一列提醒（門檻與天數由後端算）。
function describeFacebookSync(item: SystemStatusItem, d: Detail): string {
  if (item.level === 'off') return '沒有設定粉專，不會同步貼文'
  if (!d.running) return '粉專貼文同步程式沒有在跑'
  const expiring = Array.isArray(d.access_expiring) ? (d.access_expiring as AccessGroup[]) : []
  const unknown = names(d.access_unknown)
  const notes = [
    // 有校區快到期時不再寫最早的到期日，下面已經逐校列出。
    !expiring.length && d.access_expires_at ? `Facebook 授權到 ${formatDate(text(d.access_expires_at))}` : '',
    unknown && `查不到${unknown}的 Facebook 授權到期日`,
  ].filter(Boolean)
  const problems = [...syncProblems(d), ...expiring.map(describeAccess)]
  return problems.length ? [...problems, ...notes].join('；') : [lastSynced(d), ...notes].join('・')
}

function describeLeadsSync(item: SystemStatusItem, d: Detail): string {
  if (item.level === 'off') return '沒有開啟廣告名單同步'
  if (!d.running) return '廣告名單同步程式沒有在跑'
  const problems = syncProblems(d)
  return problems.length ? `${problems.join('；')}，新的廣告名單進不來` : lastSynced(d)
}

/** 同步出問題時才連過去：那兩頁看得到步驟與 Meta 錯誤代碼。只有授權快到期時那兩頁一切正常，連過去會找不到問題。 */
const syncBroken = (item: SystemStatusItem, d: Detail): boolean => item.level === 'attention' && (!d.running || syncProblems(d).length > 0)

// LINE 官方帳號（2026-11-16）：有設帳號時 detail.accounts 列出每個帳號本月用了幾則；用到八成或查不到額度算要注意。
function describeLine(d: Detail): string {
  const base = d.configured ? '已設定，參觀通知會推到各校的 LINE 群組' : '園方群組推播未設定'
  const accounts = Array.isArray(d.accounts) ? (d.accounts as Detail[]) : []
  if (!accounts.length) return d.configured ? base : '未設定，參觀通知不會推到 LINE 群組'
  const parts = accounts.map((account) => {
    const name = text(account.name) || (account.key === 'main' ? '園方群組推播帳號' : text(account.key))
    if (account.error_status !== null && account.error_status !== undefined) {
      return `${name}查不到額度${account.error_status === 401 ? '（金鑰可能已失效）' : ''}`
    }
    if (account.limit === null || account.limit === undefined) return `${name}本月 ${count(account.used)} 則`
    const ratio = count(account.limit) ? count(account.used) / count(account.limit) : 0
    return `${name}本月 ${count(account.used)}／${count(account.limit)} 則${ratio >= 0.8 ? '（快用完）' : ''}`
  })
  return `${base}；${parts.join('、')}`
}

export function describeItem(item: SystemStatusItem, section: StatusSection): string {
  const d = (item.detail ?? {}) as Detail
  if (section === 'datasets') return describeDataset(item, d)
  switch (item.key) {
    case 'smtp':
      // 經 Resend 的 HTTPS API 寄（2026-11-11）：沒有主機與 port。
      if (item.level === 'ok' && d.provider === 'resend') return `寄件地址 ${text(d.sender) || '（未設定）'}，經 Resend 寄出`
      if (item.level === 'ok') return `寄件地址 ${text(d.sender) || '（未設定）'}，主機 ${text(d.host)}:${count(d.port)}（${SECURITY_LABELS[text(d.security)] ?? text(d.security)}）`
      if (d.sink) return '寫入本機資料夾（測試用）'
      return '還沒設定寄信：家長確認信、參觀提醒、停課通知與重設密碼連結都寄不出去'
    case 'line_messaging':
      return describeLine(d)
    case 'web_push':
      return d.configured
        ? `已設定，目前 ${count(d.devices)} 台裝置開啟通知`
        : '未設定金鑰，新預約與網站錯誤不會推到手機'
    case 'turnstile':
      return d.configured ? '已設定，官網預約表單會做機器人驗證' : '未設定，官網預約表單沒有機器人驗證（送單次數上限照常）'
    case 'google_login':
    case 'line_login':
      return d.configured ? '已設定，同仁可以在「我的帳號」綁定後用它登入' : '未設定，登入頁不會出現這個選項'
    case 'media_storage':
      return d.storage === 's3' ? '素材存在 S3 相容的物件儲存' : '素材存在主機的磁碟（只能跑一個 API 副本）'
    case 'admissions':
      return d.enabled ? '開啟' : '關閉：後台沒有招生入學，標記到場也不會建立招生訪視'
    case 'geo_auto_sync':
      return d.enabled ? '開啟：每天檢查一次公開資料有沒有新版' : '關閉：公開資料只能手動匯入'
    case 'retention_auto_run':
      if (item.level === 'info') return '開啟：每天依個資保存政策清理一次'
      return d.env_allowed ? '關閉：「個資與搜尋設定」沒有開啟每日自動清理' : '關閉：部署設定不允許真的清理'
    case 'maintenance':
      return describeMaintenance(item, d)
    case 'media_jobs':
      return describeMedia(d)
    case 'geo_sync_loop':
      return describeGeoLoop(item, d)
    case 'facebook_sync':
      return describeFacebookSync(item, d)
    case 'meta_leads_sync':
      return describeLeadsSync(item, d)
    case 'error_reports':
      return count(d.open_last_24h) ? `過去 24 小時有 ${count(d.open_last_24h)} 種錯誤` : '過去 24 小時沒有未處理的錯誤'
    case 'failed_outbox':
      // retrying（2026-12-22）：寄信或 LINE 服務暫時有問題，試過 5 次以上、還會再自動試（最長約 10 小時）。
      return [
        count(d.count) ? `${count(d.count)} 則通知自動重試後仍沒有送出` : '',
        count(d.retrying) ? `${count(d.retrying)} 則寄信或 LINE 服務暫時有問題，還在自動重試` : '',
      ].filter(Boolean).join('；') || '沒有寄送失敗的通知'
    case 'failed_publish_jobs':
      return count(d.count) ? `${count(d.count)} 項排程發布時間到了沒有執行` : '沒有沒執行的排程發布'
    default:
      return ''
  }
}

/** 寄送失敗、排程發布失敗：後端不列入「要注意」（總覽另外有一行），但在這一頁一樣是要去處理的事。 */
export function needsAction(item: SystemStatusItem, section: StatusSection): boolean {
  return item.level === 'attention' || (section === 'notifications' && count((item.detail as Detail | null)?.count) > 0)
}

/** 標籤寫這一列實際的狀態（2026-12-22）：原本 info 一律寫「資訊」，一頁十幾個，連有通知沒送出去也是，看不出哪一列要動手。
 *  沒有狀態可寫的（素材存在哪裡）回 null，不放標籤。 */
export function statusTag(item: SystemStatusItem, section: StatusSection): StatusTagText | null {
  const d = (item.detail ?? {}) as Detail
  if (item.level === 'ok') return { text: '正常', type: 'success' }
  if (item.level === 'attention') return { text: '要注意', type: 'danger' }
  if (item.level === 'off') return { text: '關閉', type: 'info' }
  if (section === 'notifications') return needsAction(item, section) ? { text: '待處理', type: 'warning' } : { text: '重試中', type: 'info' }
  if (section === 'datasets') return { text: d.imported ? '沒有更新' : '尚未匯入', type: 'info' }
  if (d.sink) return { text: '測試用', type: 'info' }
  if (d.configured === false) return { text: '未設定', type: 'info' }
  // 個資自動清理是 info 時就是開著（關著是 off）。
  return d.enabled || item.key === 'retention_auto_run' ? { text: '開啟', type: 'info' } : null
}

/** 標籤已經寫了「關閉」「未設定」，說明就從後面接著寫；整句只有那幾個字時回空字串，不放說明。 */
export function describeAfterTag(item: SystemStatusItem, section: StatusSection): string {
  const body = describeItem(item, section)
  const tag = statusTag(item, section)?.text
  if (!tag || !body.startsWith(tag)) return body
  const rest = body.slice(tag.length)
  return !rest || /^[：，]/.test(rest) ? rest.slice(1) : body
}

export function itemLink(item: SystemStatusItem, section: StatusSection): { to: string; label: string } | null {
  const d = (item.detail ?? {}) as Detail
  if (section === 'datasets') return item.level === 'attention' ? { to: '/admissions-stats?sub=area', label: '看區域分析' } : null
  switch (item.key) {
    case 'line_messaging':
      return { to: '/line-notifications', label: '前往 LINE 通知' }
    case 'web_push':
      return d.configured ? { to: '/account', label: '前往我的帳號開啟' } : null
    case 'retention_auto_run':
      return { to: '/policies', label: '前往個資與搜尋設定' }
    case 'media_jobs':
      return count(d.failed_assets) ? { to: '/media', label: '前往素材庫' } : null
    case 'facebook_sync':
      return syncBroken(item, d) ? { to: '/content/facebook-posts', label: '看 Facebook 貼文' } : null
    case 'meta_leads_sync':
      return syncBroken(item, d) ? { to: '/meta-leads', label: '看廣告名單' } : null
    case 'error_reports':
      return count(d.open_last_24h) ? { to: '/system-status#errors', label: '看錯誤' } : null
    case 'failed_outbox':
      return count(d.count) || count(d.retrying) ? { to: '/notifications', label: '重新寄送' } : null
    case 'failed_publish_jobs':
      return count(d.count) ? { to: '/releases?tab=schedules', label: '查看排程' } : null
    default:
      return null
  }
}

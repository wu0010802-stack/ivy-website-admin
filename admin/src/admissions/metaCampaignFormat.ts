// Meta 廣告活動（2026-11-29，docs/specs/2026-11-29-meta-ad-campaigns-design.md）的顯示規則。
import { formatShortDateTime } from '../api/labels'
import type { MetaAdAccount, MetaCampaign } from '../api/types'

/** YYYY-MM-DD →「11/27」；不是今年的帶年份「2025/11/27」。 */
export function dayText(day: string, today: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  const short = `${month}/${date}`
  return day.slice(0, 4) === today.slice(0, 4) ? short : `${year}/${short}`
}

/** 活動的期間：進行中寫「11/27 起」（Meta 排了結束日就加「預計到 12/19」），結束的寫「9/10～9/20」。 */
export function periodText(campaign: Pick<MetaCampaign, 'active' | 'started_on' | 'ended_on' | 'scheduled_end_on'>, today: string): string {
  if (!campaign.started_on) return campaign.active ? '還沒開始投放' : ''
  const start = dayText(campaign.started_on, today)
  if (campaign.active) {
    const until = campaign.scheduled_end_on && campaign.scheduled_end_on >= today ? `，預計到 ${dayText(campaign.scheduled_end_on, today)}` : ''
    return `${start} 起${until}`
  }
  if (!campaign.ended_on || campaign.ended_on === campaign.started_on) return start
  return `${start}～${dayText(campaign.ended_on, today)}`
}

// Meta 的 effective_status。排程跑完的活動在 Meta 上仍是 ACTIVE，所以「進行中」看後端算好的 active，不看這個字。
const STOPPED_LABELS: Record<string, string> = {
  PAUSED: '已暫停',
  CAMPAIGN_PAUSED: '已暫停',
  ADSET_PAUSED: '已暫停',
  PENDING_REVIEW: '審核中',
  IN_PROCESS: '處理中',
  DISAPPROVED: '未通過審核',
  WITH_ISSUES: '有問題待處理',
  PENDING_BILLING_INFO: '付款資料待補',
}

export function statusText(campaign: Pick<MetaCampaign, 'active' | 'status'>): string {
  if (campaign.active) return '進行中'
  return (campaign.status && STOPPED_LABELS[campaign.status]) || '已結束'
}

/** 沒有表單的活動（貼文加強推廣之類）：Meta 沒回報名單、後台也沒有轉成的案件，成果欄寫破折號，不寫 0。 */
export function hasLeads(campaign: Pick<MetaCampaign, 'leads' | 'converted'>): boolean {
  return campaign.leads > 0 || campaign.converted > 0
}

const DAY_MS = 86_400_000
/** 授權到期前幾天開始提醒（要本人登入 Meta 重新授權）。 */
export const TOKEN_WARN_DAYS = 14

type TokenDates = Pick<MetaAdAccount, 'token_expires_at' | 'token_data_access_expires_at'>

/** 授權快到期或已過期的提醒；還早、或兩個日期都沒有（系統用戶權杖）回空字串。
 *  看兩個日期裡早的那個：延長過的用戶權杖本身不會到期，但產生它的帳號 90 天沒重新授權，
 *  「資料存取」就到期，到時一樣讀不到（2026-11-29 實測義華這把是這種）。 */
export function tokenNotice(accounts: readonly TokenDates[], now: number = Date.now()): string {
  const dates = accounts
    .flatMap((account) => [account.token_expires_at, account.token_data_access_expires_at])
    .filter((value): value is string => !!value)
  if (!dates.length) return ''
  const soonest = dates.reduce((a, b) => (new Date(a).getTime() <= new Date(b).getTime() ? a : b))
  const left = new Date(soonest).getTime() - now
  if (left <= 0) return `Meta 的授權已在 ${formatShortDateTime(soonest)} 到期，花費不會再更新；要重新授權一次。`
  if (left > TOKEN_WARN_DAYS * DAY_MS) return ''
  return `Meta 的授權 ${formatShortDateTime(soonest)} 到期（剩 ${Math.max(1, Math.ceil(left / DAY_MS))} 天），到期後花費不會再更新；要重新授權一次。`
}

/** 最近一次成功更新的時間（多個廣告帳號取最舊的那個：最保守）。 */
export function lastSyncedAt(accounts: readonly Pick<MetaAdAccount, 'last_success_at'>[]): string | null {
  const times = accounts.map((account) => account.last_success_at)
  if (!times.length || times.some((value) => !value)) return null
  return (times as string[]).reduce((a, b) => (new Date(a).getTime() <= new Date(b).getTime() ? a : b))
}

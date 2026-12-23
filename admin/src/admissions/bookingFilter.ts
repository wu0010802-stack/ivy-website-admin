// 「預約成效」的期間（2026-12-23）：寫在網址，重新整理、上一頁、貼給同事都是同一段期間。原本只是畫面狀態，
// 重新整理就跳回「開站至今」。預設不變、不寫進網址。
export type BookingPeriod = 'all' | '30' | '90' | 'year' | 'custom'
export interface BookingFilter {
  period: BookingPeriod
  /** 只在 period=custom 有意義（YYYY-MM-DD，台北日）；還沒選好是空字串。 */
  from: string
  to: string
}

export const DEFAULT_BOOKING_FILTER: BookingFilter = { period: 'all', from: '', to: '' }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
/** 真的有這一天才算：2026-13-45 送出去後端會整頁退回來。 */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const day = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value)
}

/** 網址 → 期間：bp 期間、bf／bt 自訂起訖；認不得的值退回預設。 */
export function parseBookingQuery(query: Record<string, unknown>): BookingFilter {
  const period = text(query.bp)
  if (period === '30' || period === '90' || period === 'year') return { period, from: '', to: '' }
  const [from, to] = [text(query.bf), text(query.bt)]
  return period === 'custom' && isDay(from) && isDay(to) ? { period, from, to } : { ...DEFAULT_BOOKING_FILTER }
}

/** 期間 → 網址參數：預設值不寫；自訂區間選好兩頭才寫。 */
export function bookingQuery(filter: BookingFilter): Record<string, string> {
  if (filter.period === 'all') return {}
  if (filter.period !== 'custom') return { bp: filter.period }
  return filter.from && filter.to ? { bp: 'custom', bf: filter.from, bt: filter.to } : {}
}

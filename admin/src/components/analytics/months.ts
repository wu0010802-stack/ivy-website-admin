import { monthLabel, type MonthlyItem } from '../../api/analyticsMore'

// 每月比較的算法（2026-12-23）：本月只算到昨天、起算的第一個月從月中開始，天數不同，總數不能直接比。

/** 這個月有幾天的紀錄；沒有就是 0。 */
export function coveredDays(item: Pick<MonthlyItem, 'first_day' | 'last_day'>): number {
  if (!item.first_day || !item.last_day) return 0
  return Math.round((Date.parse(`${item.last_day}T00:00:00Z`) - Date.parse(`${item.first_day}T00:00:00Z`)) / 86_400_000) + 1
}

/** 平均每天；沒有天數或沒有數字是 null。 */
export function perDay(item: Pick<MonthlyItem, 'first_day' | 'last_day'>, value: number | null | undefined): number | null {
  const days = coveredDays(item)
  return days && value != null ? value / days : null
}

/** 不到這麼多天的月份先不比：月初兩三天剛好是假日，平均會差很多。 */
const MIN_DAYS = 7
const SAME_WITHIN = 5

export interface MonthTrend {
  /** 「12 月（到 12/22）」 */
  month: string
  before: string
  sessions: number
  change: string
  /** 平均每週幾筆線上預約；沒有權限是 null。 */
  bookings: number | null
  bookingsBefore: number | null
}

/** 最近一個夠 7 天的月份，和它前一個夠 7 天的月份比；湊不到兩個月是 null。months 新的在前。 */
export function monthTrend(months: readonly MonthlyItem[]): MonthTrend | null {
  const [now, before] = months.filter((item) => item.sessions && coveredDays(item) >= MIN_DAYS)
  if (!now || !before) return null
  const sameYear = now.month.slice(0, 4) === before.month.slice(0, 4)
  const name = (month: string) => (sameYear ? `${Number(month.slice(5))} 月` : monthLabel(month))
  const sessions = perDay(now, now.sessions)!
  const change = Math.round(((sessions - perDay(before, before.sessions)!) / perDay(before, before.sessions)!) * 100)
  const weekly = (item: MonthlyItem) => {
    const daily = perDay(item, item.bookings)
    return daily === null ? null : daily * 7
  }
  return {
    month: `${name(now.month)}${now.complete ? '' : `（到 ${now.last_day!.slice(5).replace('-', '/')}）`}`,
    before: name(before.month),
    sessions,
    change: Math.abs(change) < SAME_WITHIN ? `和 ${name(before.month)}差不多` : `比 ${name(before.month)}${change > 0 ? '多' : '少'} ${Math.abs(change)}%`,
    bookings: weekly(now),
    bookingsBefore: weekly(before),
  }
}

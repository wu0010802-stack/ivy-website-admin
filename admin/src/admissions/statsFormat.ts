import { GRADES } from './constants'

// 統計分頁的顯示格式。後端比率已算到小數一位，分母 0 回 null（規格 9.2，刻意與園務回 0 不同）：
// 畫面一律寫「—」，不寫 0，避免把「沒有資料」看成「轉換率零」。
export const NO_VALUE = '—'

export type StatsTarget = 'records' | 'nodeposit' | 'source'

export interface StatsColumn {
  key: string
  label: string
  /** text：原文；count：整數；rate：百分比（null 寫「—」）；bar：整數＋CSS 長條；range：可能範圍「29–64%」（2026-10-12），CSV 拆下限、上限兩欄；
   *  split：呼叫端給的「A / B」字串在畫面上拆成兩行（B 在上、A 小字在下），CSV 仍是原字串（接待人員 × 年級，2026-11-20）。 */
  kind?: 'text' | 'count' | 'rate' | 'bar' | 'range' | 'split'
  /** range 欄專用：這個範圍是哪一欄比率的（例如 visit_to_deposit_rate）。有給就在文字旁畫區間條：色條是範圍、點是實際值、
   *  虛線是表格的 average（2026-11-20）。只看「63–80%」兩個數字比不出寬窄，筆數少的範圍有多寬要畫出來才看得到。 */
  rangeOf?: string
  /** 手機橫捲時固定在左側的欄。 */
  sticky?: boolean
  /** bar 欄長條以這個值為 100%；沒設就以該欄目前最大值為 100%（比大小用）。數值本身就是比例的欄（填滿率 0–100）要設，不然最高那列永遠是滿的。 */
  barMax?: number
  /** 匯出 CSV 時的寫法：roc-month 把「115.09」寫成「115年09月」（Excel 會把 115.10 轉成數字）；畫面不變。 */
  csv?: 'roc-month'
}

export function formatRate(value: number | null | undefined): string {
  return value === null || value === undefined ? NO_VALUE : `${value.toFixed(1)}%`
}

export type RateRange = { low: number; high: number }

/** 後端的 visit_to_deposit_range：{low, high}（百分比、小數一位）或 null。 */
export function toRange(value: unknown): RateRange | null {
  if (value === null || typeof value !== 'object') return null
  const { low, high } = value as Record<string, unknown>
  return typeof low === 'number' && typeof high === 'number' ? { low, high } : null
}

/** 可能範圍（2026-10-12 規格 §10.2）：畫面寫整數「29–64%」，小數只會讓人以為很精確；沒有值寫「—」。 */
export function formatRange(range: RateRange | null | undefined): string {
  return range ? `${Math.round(range.low)}–${Math.round(range.high)}%` : NO_VALUE
}

/** 匯出 CSV 的比率格（統計表、五校比較、成效統計共用這一條）：有值寫「66.7%」，label 有給就寫 label
 *  （五校比較要連分子分母「66.7%（2/3）」）；沒有值（null、undefined）寫空白，不寫「—」：Excel 會把「—」
 *  當文字，算平均時出錯。 */
export function rateCsvCell(value: number | null | undefined, label?: string): string {
  return value === null || value === undefined ? '' : (label ?? formatRate(value))
}

/** 前端自己算的比率，只給後端沒有提供的組合（接待人員 × 年級的格子、各月各年級的合計）；後端已有的比率一律直接讀，不要重算。
 *  一位小數、分母 0 為 null。剛好在中間的（9/16＝56.25%）和後端一樣取偶數（56.2），同一個比率在兩張表上才不會差 0.1。 */
export function ratio(num: number, den: number): number | null {
  if (!den) return null
  // 先乘 100 再乘 10，和後端先取百分比的那一步同樣的誤差：23/80 直接乘 1000 會剛好落在中間，進成 28.8（後端 28.7）。
  const tenths = (num / den) * 100 * 10
  const rounded = Math.round(tenths)
  return (tenths % 1 === 0.5 && rounded % 2 ? rounded - 1 : rounded) / 10
}

/** 不到這麼多位的比率字色較淡、不上紅綠：差一兩位就差很多（統計表、月比變化）。 */
export const SMALL_SAMPLE = 10

/** 月比的百分點，寫「個百分點」和後端警示一致（園務寫「pt」，白話化不影響數值）。 */
export function formatPoints(value: number | null | undefined): string {
  if (value === null || value === undefined) return NO_VALUE
  return `${value > 0 ? '+' : ''}${value.toFixed(1)} 個百分點`
}

export type Trend = 'up' | 'down' | 'flat' | 'none'
export const TREND_MARK: Record<Trend, string> = { up: '▲', down: '▼', flat: '–', none: '' }

/** 月比顯示：符號＋百分點；沒有值（none）不放符號，只寫「—」；沒有變化寫「持平」（「– 0.0 個百分點」像負值，2026-11-20）。 */
export function trendLabel(delta: number | null | undefined): string {
  const trend = trendOf(delta)
  if (trend === 'flat') return '持平'
  return `${TREND_MARK[trend]} ${formatPoints(delta)}`.trim()
}

export function trendOf(value: number | null | undefined): Trend {
  if (value === null || value === undefined) return 'none'
  if (value > 0) return 'up'
  return value < 0 ? 'down' : 'flat'
}

export type RateLevel = 'high' | 'mid' | 'low' | 'none'

/** 園務 RecruitmentDecisionSummary 的上色門檻。 */
export function rateLevel(value: number | null | undefined): RateLevel {
  if (value === null || value === undefined) return 'none'
  if (value >= 60) return 'high'
  return value >= 30 ? 'mid' : 'low'
}

/** CSS 長條寬度：該欄最大值為 100%。 */
export function barWidth(value: number, max: number): string {
  if (!max || value <= 0) return '0%'
  return `${Math.min(100, Math.round((value / max) * 100))}%`
}

const ALERT_LEVEL_LABELS: Record<string, string> = { danger: '高', warning: '中', info: '低' }
export function alertLevelLabel(level: string): string {
  return ALERT_LEVEL_LABELS[level] ?? '提示'
}

const PRIORITY_LABELS: Record<string, string> = { high: '高', medium: '中', low: '低' }
export function priorityLabel(priority: string | null | undefined): string {
  return (priority && PRIORITY_LABELS[priority]) || NO_VALUE
}

/** 年級欄：四個年級固定順序在前，後端回來的其他標籤（「未滿 2 歲」「未填寫」）有出現才加，沒填的最後；「合計」另外處理。 */
export function gradeColumns(labels: Iterable<string>): string[] {
  const fixed: readonly string[] = GRADES
  const extra = [...new Set(labels)].filter((label) => !fixed.includes(label) && label !== '合計')
    .sort((a, b) => Number(a === '未填寫') - Number(b === '未填寫') || a.localeCompare(b))
  return [...fixed, ...extra]
}

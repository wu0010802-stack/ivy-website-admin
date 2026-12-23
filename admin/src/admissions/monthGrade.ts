import type { AdmissionsMonthGradeRow } from '../api/types'
import { GRADES } from './constants'

// 各月各年級的參觀、預繳、註冊（2026-12-23）：園方每半年自己在 Excel 做的那張表。
// happened＝那個月發生的（這個月收到幾位預繳，不管什麼時候來參觀）；cohort＝那個月參觀的孩子現在有幾位預繳、註冊。
// 兩種都對，問的是不同的事；只有 cohort 的預繳率有意義（happened 的分子分母不是同一批人）。
export type MonthGradeMode = 'happened' | 'cohort'
export const MODE_LABELS: Record<MonthGradeMode, string> = { happened: '那個月發生的', cohort: '那個月參觀的孩子' }
/** 檔名與「各校一起匯出」用：打開檔案時已經看不到畫面上切在哪一種。 */
export const MODE_FILE_LABELS: Record<MonthGradeMode, string> = { happened: '依發生月份', cohort: '依參觀月份' }

export const UNFILLED_GRADE = '未填寫'
const TOTAL = '合計'

export interface Cell { visit: number; deposit: number; enrolled: number }
const empty = (): Cell => ({ visit: 0, deposit: 0, enrolled: 0 })

export interface MonthGradeTable {
  /** 「合計」在最前面，再來四個年級、未滿 2 歲、未填寫（有才列）。 */
  groups: string[]
  rows: { month: string; cells: Record<string, Cell> }[]
  /** 各月相加。 */
  total: Record<string, Cell>
}

const shift = (month: string, delta: number): string => {
  const [year = 0, at = 1] = month.split('.').map(Number)
  const index = year * 12 + at - 1 + delta
  return `${Math.floor(index / 12)}.${String((index % 12) + 1).padStart(2, '0')}`
}
/** 從第一個月到最後一個月，中間一件事都沒發生的月份也列（寫 0，不是消失）。民國三位數年，字串順序就是時間順序。 */
export function fillMonths(months: readonly string[]): string[] {
  const sorted = [...new Set(months)].sort()
  const [first, last] = [sorted[0], sorted.at(-1)]
  if (!first || !last) return []
  const out: string[] = []
  // 日期打錯年份的一筆不要拉出好幾百列空的。
  for (let month = first; month <= last && out.length < 120; month = shift(month, 1)) out.push(month)
  return out.at(-1) === last ? out : sorted
}

/** 月度的一列一列補上沒有人參觀的月份：計數 0、比率沒有值（分母 0）。圖上的線在那裡斷開，不是直接連過去。 */
export function withEmptyMonths<Row extends { month: string }>(rows: readonly Row[], emptyRow: (month: string) => Row): Row[] {
  const known = new Map(rows.map((row) => [row.month, row]))
  return fillMonths([...known.keys()]).map((month) => known.get(month) ?? emptyRow(month))
}

/** months 有給就照那幾個月列（各校一起匯出時，每一校都列同樣的月份）。 */
export function monthGradeTable(rows: readonly AdmissionsMonthGradeRow[], mode: MonthGradeMode, months?: readonly string[]): MonthGradeTable {
  const cellOf = (row: AdmissionsMonthGradeRow): Cell =>
    mode === 'cohort' ? { visit: row.visit, deposit: row.deposit, enrolled: row.enrolled } : { visit: row.visit, deposit: row.deposit_received, enrolled: row.enrolled_received }
  const used = rows.map((row) => ({ month: row.month, group: row.grade ?? UNFILLED_GRADE, cell: cellOf(row) }))
    .filter(({ cell }) => cell.visit || cell.deposit || cell.enrolled)
  const extra = [...new Set(used.map((item) => item.group))].filter((group) => !(GRADES as readonly string[]).includes(group))
    .sort((a, b) => Number(a === UNFILLED_GRADE) - Number(b === UNFILLED_GRADE))
  const groups = [TOTAL, ...GRADES, ...extra]
  const blank = () => Object.fromEntries(groups.map((group) => [group, empty()])) as Record<string, Cell>
  const add = (into: Cell, cell: Cell) => {
    into.visit += cell.visit
    into.deposit += cell.deposit
    into.enrolled += cell.enrolled
  }
  const byMonth = new Map(fillMonths(months ?? used.map((item) => item.month)).map((month) => [month, blank()]))
  const total = blank()
  for (const { month, group, cell } of used) {
    const cells = byMonth.get(month)!
    for (const target of [cells, total]) {
      add(target[group]!, cell)
      add(target[TOTAL]!, cell)
    }
  }
  return { groups, rows: [...byMonth].map(([month, cells]) => ({ month, cells })), total }
}

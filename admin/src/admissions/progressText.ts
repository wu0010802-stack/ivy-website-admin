import type { RouteLocationRaw } from 'vue-router'
import type { AdmissionsProgress, ProgressChange, ProgressMonth, ProgressTerm } from '../api/types'
import { awaitingAttendanceLink } from '../composables/visitAttendance'
import { currentTerm, rocMonth, shortDate, termLabel } from './academic'
import { MISSING_LABELS, type MissingField } from './missing'
import { NO_VALUE } from './statsFormat'

// 招生進度（2026-12-23 規格 docs/specs/2026-12-23-admissions-progress-design.md §3）的文字與判斷，不碰畫面。
// 變多變少一律寫差幾位，不寫百分比：一個月十幾、二十幾位，差兩三位換成百分比會看起來很嚴重。

export type ProgressRecent = AdmissionsProgress['recent']
type TermKey = { school_year: number | null; semester: number | null }

export const termName = (term: TermKey): string => (term.school_year === null ? '沒填入學學期' : termLabel(term.school_year, term.semester))

/** 「比前 30 天多 5 位」「和前 30 天一樣」；兩段不能比（才剛開始記）時是空字串。 */
export function changeText(change: ProgressChange, recent: Pick<ProgressRecent, 'days' | 'comparable'>): string {
  if (!recent.comparable) return ''
  const diff = change.current - change.previous
  return diff === 0 ? `和前 ${recent.days} 天一樣` : `比前 ${recent.days} 天${diff > 0 ? '多' : '少'} ${Math.abs(diff)} 位`
}

export interface LedePart { text: string; strong?: boolean }
export type Lede = LedePart[][]

/** 開頭那一句話，拆成幾塊（一塊裡不換行）：最近好不好 → 主要在招的學期招到哪裡。 */
export function ledeOf(data: AdmissionsProgress): Lede {
  const { recent } = data
  const lede: Lede = []
  const visits = recent.visits.current
  const change = changeText(recent.visits, recent)
  if (visits) {
    lede.push([{ text: `近 ${recent.days} 天參觀 ` }, { text: String(visits), strong: true }, { text: ` 位${change ? '，' : '；'}` }])
    if (change) lede.push([{ text: `${change}；` }])
  } else {
    lede.push([{ text: `近 ${recent.days} 天還沒有人來參觀${change && recent.visits.previous ? '，' : '；'}` }])
    if (change && recent.visits.previous) lede.push([{ text: `前 ${recent.days} 天有 ${recent.visits.previous} 位；` }])
  }
  lede.push([{ text: '收到 ' }, { text: String(recent.deposits.current), strong: true }, { text: ' 位預繳。' }])
  const term = mainTermOf(data)
  if (!term) return lede
  const gap = term.seats?.gap ?? null
  lede.push([{ text: `${termName(term)}入學的目前預繳 ` }, { text: String(term.deposits), strong: true }, { text: ` 位${gap === null ? '。' : '，'}` }])
  if (gap !== null) {
    if (gap < 0) lede.push([{ text: '離目標還差 ' }, { text: String(-gap), strong: true }, { text: ' 位。' }])
    else lede.push([{ text: gap === 0 ? '剛好達到目標。' : `已經比目標多 ${gap} 位。` }])
  }
  return lede
}

export function mainTermOf(data: AdmissionsProgress): ProgressTerm | null {
  const { school_year: year, semester } = data.main_term
  return data.terms.find((term) => term.school_year === year && term.semester === semester) ?? null
}

/** 「還差 56」「剛好」「多 3」；沒有目標可以比是 null。 */
export function gapText(gap: number | null | undefined): string | null {
  if (gap === null || gap === undefined) return null
  if (gap === 0) return '剛好'
  return gap < 0 ? `還差 ${-gap}` : `多 ${gap}`
}

// ---- 要處理的 ----
// 只列處理了就會消失的事（同成效統計總覽）：看完不能做什麼的，不放進清單。

export interface TodoLink { label: string; to: RouteLocationRaw }
export interface Todo { key: string; fact: string; advice: string; links: TodoLink[] }
export interface TodoContext { campus: string; canOpenCases: boolean; canOpenRecords: boolean }

/** 訪視明細的連結都帶 sy=all：這一頁不分入學學期，點過去才是同一批。 */
export const recordsLink = (campus: string, query: Record<string, string>): RouteLocationRaw => ({ path: '/admissions', query: { campus, sy: 'all', tab: 'records', ...query } })
export const rosterLink = (campus: string, schoolYear: number): RouteLocationRaw => ({ path: '/admissions', query: { campus, sy: String(schoolYear), tab: 'roster' } })
const stats = (campus: string, query: Record<string, string>): RouteLocationRaw => ({ path: '/admissions-stats', query: { campus, ...query } })
export const contactLink = (campus: string): RouteLocationRaw => stats(campus, { sub: 'nodeposit' })

/** 「有些訪視資料還沒填」那一條的順序；註冊狀態、已預繳該聯絡的各自是一件事，另外列。 */
const FIELD_ORDER: readonly MissingField[] = ['guide', 'category', 'reason', 'term', 'grade', 'withdraw_reason']

export function todosOf(data: AdmissionsProgress, context: TodoContext): Todo[] {
  const { campus } = context
  const list: Todo[] = []
  if (data.unmarked) {
    list.push({
      key: 'unmarked',
      fact: `${data.unmarked} 筆預約過了參觀時間，還沒標記到場`,
      advice: '標記「已到場」才會變成招生訪視，算進這一頁。',
      links: context.canOpenCases ? [{ label: '去標記', to: awaitingAttendanceLink(campus) }] : [],
    })
  }
  const { contact } = data
  if (contact.total) {
    const day = (iso: string | null) => (iso ? shortDate(iso, data.recent.date_to) : '')
    // never 不寫「還沒聯絡」：聯絡過、預繳後又取消的也在裡面，要重新聯絡。
    const parts = [
      contact.due ? `約好的時間到了 ${contact.due} 位（最早 ${day(contact.due_since)}）` : '',
      contact.never ? `參觀後還沒排聯絡時間 ${contact.never} 位（最早 ${day(contact.never_since)} 參觀）` : '',
    ].filter(Boolean)
    list.push({ key: 'contact', fact: `${contact.total} 位家長該聯絡了`, advice: `${parts.join('、')}。`, links: [{ label: '看名單', to: contactLink(campus) }] })
  }
  // 已預繳的不在「還沒預繳的家長」名單上：約好哪天來辦註冊、到了沒聯絡，只有這裡看得到。
  if (data.missing.follow_up) {
    list.push({
      key: 'follow-up',
      fact: `${data.missing.follow_up} 位已預繳的家長，約好聯絡的時間到了`,
      advice: '還沒註冊的孩子，記錄聯絡、排好下次之後就會從這裡消失。',
      links: context.canOpenRecords ? [{ label: '看是哪幾位', to: recordsLink(campus, { miss: 'follow_up' }) }] : [],
    })
  }
  if (data.missing.enroll) {
    list.push({
      key: 'enroll',
      fact: `${data.missing.enroll} 位預繳的孩子，入學學期已經開始還沒註冊`,
      advice: '入園了就標記註冊，不來了就退預繳，改期就改入學學期。',
      links: context.canOpenRecords ? [{ label: '看是哪幾位', to: recordsLink(campus, { miss: 'enroll' }) }] : [],
    })
  }
  if (data.roster_stale) {
    list.push({
      key: 'roster',
      fact: `編班表還有 ${data.roster_stale} 位已經退預繳的孩子`,
      advice: `離目標還差幾位會少算這 ${data.roster_stale} 位，到編班表確認後就會對。`,
      links: context.canOpenRecords ? [{ label: '看編班與缺額', to: rosterLink(campus, rosterYear(data)) }] : [],
    })
  }
  const target = unsetTarget(data)
  if (target) {
    list.push({
      key: 'target',
      fact: `還沒設 ${termName(target)}的招生目標`,
      advice: '四個年級都設了，這裡才算得出離目標還差幾位。',
      links: context.canOpenRecords ? [{ label: '去設目標', to: rosterLink(campus, rosterYear(data)) }] : [],
    })
  }
  const gaps = FIELD_ORDER.filter((field) => data.missing[field] > 0)
  if (gaps.length) {
    list.push({
      key: 'missing',
      fact: '有些訪視資料還沒填',
      advice: data.missing.term
        ? '沒填的在各張統計表裡只會列成「未填寫」；沒填入學學期的，選哪一個學年都不會算到。'
        : '沒填的在各張統計表裡只會列成「未填寫」。',
      links: context.canOpenRecords
        ? gaps.map((field) => ({ label: `${MISSING_LABELS[field]} ${data.missing[field]}`, to: recordsLink(campus, { miss: field }) }))
        : [],
    })
  }
  return list
}

/** 編班與缺額要停在哪一學年：一律是現在這一學年（後端算離目標也用這一頁）。下一個 8 月入學的缺額在它的下半，
 *  照直覺選 116 會看到 117 的；不能從主要在招的學期推，那個不一定是 8 月（115 下學期會推成 114）。 */
export function rosterYear(data: { recent: Pick<ProgressRecent, 'date_to'> }): number {
  return currentTerm(data.recent.date_to).schoolYear
}

/** 有在用編班表、下一個 8 月卻沒設齊目標的學期。 */
function unsetTarget(data: AdmissionsProgress): ProgressTerm | null {
  return data.terms.find((term) => term.semester === 1 && !term.ended && term.seats && term.seats.gap === null) ?? null
}

// ---- 每個月參觀的孩子，現在到哪一步 ----

export type StatusKey = 'enrolled' | 'deposited' | 'open' | 'none'
export const STATUS_KEYS: readonly StatusKey[] = ['enrolled', 'deposited', 'open', 'none']
/** 「已預繳還沒註冊」要寫全：旁邊的表上「預繳」含已註冊的，兩個數字不一樣。 */
export const STATUS_LABELS: Record<StatusKey, string> = { enrolled: '已註冊', deposited: '已預繳還沒註冊', open: '還在考慮', none: '沒有繼續' }

type Counts = Pick<ProgressMonth, 'visits' | 'deposits' | 'enrolled' | 'withdrawn' | 'open' | 'dropped' | 'passed'>
/** 後端的六種狀態合成四段：沒有繼續＝退出、不用再追、入學時間已過。四段加起來剛好是參觀數。 */
export function statusCounts(row: Counts): Record<StatusKey, number> {
  return { enrolled: row.enrolled, deposited: row.deposits - row.enrolled, open: row.open, none: row.withdrawn + row.dropped + row.passed }
}

/** 沒有「參觀後幾天內預繳」可以寫的月份：最後來的人還沒滿那麼多天是「還沒滿」；更早的月份是沒有算得出來的
 *  （沒有人參觀，或整個月都是事後補登的），寫「—」。 */
export function noEarlyText(month: string, days: number, today: string): string {
  const [year = 0, at = 1] = month.split('.').map(Number)
  const lastDay = Date.UTC(year + 1911, at, 0)
  return Date.parse(`${today}T00:00:00Z`) - lastDay < days * 86_400_000 ? '還沒滿' : NO_VALUE
}

export interface MonthColumn {
  month: string
  label: string
  /** 第一根與每年 1 月寫年份。 */
  year: string
  /** 這個月還沒過完。 */
  current: boolean
  counts: Record<StatusKey, number>
  row: ProgressMonth
}
export function monthColumns(months: readonly ProgressMonth[], today: string): MonthColumn[] {
  const thisMonth = rocMonth(today)
  return months.map((row, index) => {
    const [year = '', month = ''] = row.month.split('.')
    return {
      month: row.month,
      label: String(Number(month)),
      year: index === 0 || month === '01' ? `${year}年` : '',
      current: row.month === thisMonth,
      counts: statusCounts(row),
      row,
    }
  })
}

import type { NoDepositRecord } from '../api/types'
import { taipeiToday } from './academic'

// 參觀過、還沒預繳的家長現在是哪一種（2026-12-23）。分法在後端 backend/app/admissions/waiting.py，
// 這裡只管怎麼說；CSV 的「現在」欄用同一組字（admissionsDownloadLabels.test.ts 比對 download.py WAITING_LABELS）。
export type WaitingState = NonNullable<NoDepositRecord['state']>
/** 名單的分頁：contact＝該聯絡的，是「還在考慮」裡約好的時間到了、或一直沒聯絡的。 */
export type NoDepositState = 'contact' | WaitingState

export const WAITING_LABELS: Record<WaitingState, string> = {
  open: '還在考慮',
  dropped: '不用再追',
  passed: '入學時間已過',
}
/** 加上「該聯絡的」（還在考慮裡面的一部分）：名單分頁與操作紀錄用。 */
export const WAITING_STATE_LABELS: Record<NoDepositState, string> = { contact: '該聯絡的', ...WAITING_LABELS }

export interface StateTab { key: NoDepositState | 'all'; label: string; help: string }
export const NO_DEPOSIT_TABS: readonly StateTab[] = [
  { key: 'contact', label: WAITING_STATE_LABELS.contact, help: '約好的時間到了，或參觀滿 3 天還沒排聯絡時間；取消預繳後還沒重新聯絡的也算。' },
  { key: 'open', label: WAITING_LABELS.open, help: '排了下次聯絡，或還沒聯絡而入學時間還來得及；取消預繳的也回到這裡。' },
  { key: 'dropped', label: WAITING_LABELS.dropped, help: '老師最後一次選了「不用再追」，或同一個孩子另一次參觀已經預繳。' },
  { key: 'passed', label: WAITING_LABELS.passed, help: '一次都沒聯絡過，想入學的學期開始滿 90 天、參觀也滿 90 天。' },
  { key: 'all', label: '全部', help: '參觀過、還沒預繳，也沒有退出的。' },
]
export const DEFAULT_NO_DEPOSIT_TAB: StateTab['key'] = 'contact'

export function isNoDepositTab(value: unknown): value is StateTab['key'] {
  return NO_DEPOSIT_TABS.some((tab) => tab.key === value)
}

const DAY = 86_400_000
/** 參觀幾天了（台北日期）：「今天」「昨天」「12 天前」；日期打成未來的照寫日期差。 */
export function daysAgoText(day: string, today: string = taipeiToday()): string {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY)
  if (days === 0) return '今天'
  if (days === 1) return '昨天'
  return days > 0 ? `${days} 天前` : `${-days} 天後`
}

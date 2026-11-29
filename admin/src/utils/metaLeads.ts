// 廣告名單（Meta 名單型廣告）畫面上的文字整理：題目標籤、時間寫法。
import { formatShortDateTime } from '../api/labels'
import { formatRelativeTime } from './errorReportFormat'

/** 題目當標籤用：去掉結尾的問號、冒號與空白（「孩子目前幾歲？」→「孩子目前幾歲」）。
 *  後面接冒號或排成兩欄時才不會出現「？：」。整題只有標點時照原樣回傳。 */
export function questionLabel(question: string): string {
  const text = question.trim()
  return text.replace(/[\s?？:：]+$/u, '') || text
}

const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' })

/** 今天（台北）的只寫幾點（20:42），其他天寫日期（11/28 00:43，跨年帶年份）。 */
export function shortWhen(value: string | null | undefined, now: number = Date.now()): string {
  const text = formatShortDateTime(value)
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return text
  return dayFormatter.format(date) === dayFormatter.format(new Date(now)) ? text.slice(-5) : text
}

/** 名單送出多久了：「25 分鐘前送出・20:18」「2 天前送出・11/28 00:43」。
 *  先寫等了多久（決定先聯絡誰），再寫時間點（半夜填的不要一早就打）。超過 30 天只寫日期。 */
export function submittedLabel(value: string, now: number = Date.now()): string {
  const relative = formatRelativeTime(value, now)
  return relative === '剛剛' || relative.endsWith('前') ? `${relative}送出・${shortWhen(value, now)}` : `${relative} 送出`
}

// 日期欄打字時認得民國年（2026-12-22）：園方的紙本寫 111/05/03，日期欄只認西元，直接打會存成西元 111 年。
// 三位數的年份一律是民國，換成西元；連著打的 1110503、20220503 也認得。
const halfWidth = (text: string) => text.replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
const PATTERNS = [/^(\d{3,4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})日?$/, /^(\d{3,4})(\d{2})(\d{2})$/]

/** 打的字換成 YYYY-MM-DD；認不得、或沒有那一天（2/30）就回 null。 */
export function typedDate(text: string): string | null {
  const typed = halfWidth(text).replace(/\s/g, '').replace(/^民國/, '')
  const match = PATTERNS.map((pattern) => pattern.exec(typed)).find(Boolean)
  if (!match) return null
  const year = Number(match[1]) + (match[1]!.length === 3 ? 1911 : 0)
  const day = `${year}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`
  const date = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : null
}

/**
 * 頁尾版權開頭是「© 年份」時，顯示換成今年（台北）：年份存在後台文字裡，跨年不會自己更新。
 * 只認開頭單獨一個年份；年份區間（© 1997–2026）與其他寫法照後台原文。
 */
export function copyrightThisYear(text: string, year: number): string {
  return text.replace(/^(\s*©\s*)\d{4}(?!\d|\s*[-‐-―−－~～〜至到])/u, `$1${year}`)
}

// 這台裝置記住的預約（2026-11-16，docs/specs/2026-11-16-cookie-features-design.md §3）。
// 後端發的 cookie：正式站 __Host-ivy_visit_remember（host_cookies 加前綴），其他環境 ivy_visit_remember。

export const VISIT_REMEMBERED_HINT = 'visit-remembered-hint'
const COOKIE = /(?:^|;\s*)(?:__Host-)?ivy_visit_remember=[^;]/

// 這個分頁剛預約成功（2026-12-24）：按上一頁時，沒有往返快取的瀏覽器（App 內建瀏覽器、分頁被回收）會拿預約「之前」
// 下載的 HTML，伺服器當時看不到 cookie，前端就不查、家長以為沒約成。只記有沒有，不放任何預約內容。
const BOOKED_KEY = 'ivy-visit-booked'

export function markBookedInTab() {
  try { sessionStorage.setItem(BOOKED_KEY, '1') } catch {}
}
export function clearBookedInTab() {
  try { sessionStorage.removeItem(BOOKED_KEY) } catch {}
}
export function bookedInTab(): boolean {
  try { return sessionStorage.getItem(BOOKED_KEY) === '1' } catch { return false }
}

export function hasRememberedVisitCookie(header: string | undefined | null): boolean {
  return COOKIE.test(header ?? '')
}

// 同一校的 LINE 官方帳號存在兩處：五校介紹（社群連結）與預約方式（LINE 預約）。兩頁互相提醒填的是不是同一個。
import { api } from '../api/client'
import type { BookingConfigOut, ContentItemOut } from '../api/types'

/** 比對用：網址大小寫只有主機不分，代碼有分；忽略結尾斜線。 */
export function lineAccountKey(url: string): string {
  return url.trim().replace(/^https?:\/\/[^/]+/i, (host) => host.toLowerCase().replace(/^http:/, 'https:')).replace(/\/+$/, '')
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** 讀不到（沒有權限、還沒有內容）回空字串：只是少一句提醒。 */
export async function loadProfileLine(campusKey: string): Promise<string> {
  try {
    const item = await api.get<ContentItemOut>(`/admin/content-items/campus_profile?campus_key=${encodeURIComponent(campusKey)}`)
    return text(item?.latest_revision?.payload?.line)
  } catch {
    return ''
  }
}

export async function loadBookingLine(campusKey: string): Promise<{ url: string; inUse: boolean }> {
  try {
    const config = await api.get<BookingConfigOut>(`/admin/booking-config/${encodeURIComponent(campusKey)}`)
    return { url: text(config?.line_url), inUse: config?.mode === 'line' }
  } catch {
    return { url: '', inUse: false }
  }
}

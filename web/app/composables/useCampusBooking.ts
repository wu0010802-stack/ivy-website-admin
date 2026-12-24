import type { BookingConfig } from '~/utils/booking-action'
import type { components } from '../../../contracts/generated/website-api'
import { privacyNotice } from '../utils/privacy-notice'

// 欄位照契約產生的型別（2026-12-24）：原本自己抄一份，漏了 line_liff_enabled 也沒有錯誤。後來才加的欄位標成可能沒有，
// 舊版 API（部署中的空檔）不會回。parent_change_deadline_hours 等契約重產後會併進產生的型別。
type Generated = components['schemas']['PublicBookingConfigOut']
type LaterFields = 'privacy_notice' | 'turnstile_site_key' | 'parent_email_enabled' | 'line_notify_enabled' | 'line_pnp_enabled' | 'line_liff_enabled'
type PublicBookingConfigResponse = Omit<Generated, LaterFields | 'parent_change_deadline_hours'> & Partial<Pick<Generated, LaterFields>> & {
  parent_change_deadline_hours?: number | null
}

// 選校頁（VisitForm 的選校卡）一次讀五校、選定後 useCampusBooking 再讀所選那校：兩邊共用
// nuxtApp.payload.data 的同一個 key，選校時不再重抓（2026-10-20）。快取只在讀到後 5 分鐘內有效，
// 手動 refresh（重試、送出時 BOOKING_CONFIG_CHANGED）一律重抓；版本仍由送出時的 config_version 把關。
const FRESH_MS = 5 * 60_000
// 弱訊號時不讓家長一直停在「正在確認參觀方式」（2026-12-22，$fetch 預設沒有逾時）：逾時走既有的錯誤畫面與重新載入鈕。
const FETCH_TIMEOUT_MS = 8_000
// 伺服器端渲染最多等這麼久：API 卡住時先把頁面送出去，瀏覽器接手後 VisitForm 會自己重讀。要用 useAsyncData 的 timeout，
// Nitro 的內部請求不理會 $fetch 的中止訊號。
const SSR_TIMEOUT_MS = 2_500
const fetchedAt = new WeakMap<object, number>()
const inflight = new Map<string, Promise<BookingConfig>>()

export const bookingConfigKey = (campusKey: string | null) => `booking-config-${campusKey ?? 'none'}`

type NuxtAppLike = { isHydrating?: boolean; payload: { data: Record<string, unknown> } }

/** 已讀過而且還新鮮的設定；沒有就回 undefined。hydration 時原樣沿用 SSR payload（比照 Nuxt 預設）：
 * 沒選校時 SSR 存的是 null，回 undefined 會讓瀏覽器重抓、首幀和伺服器不一致（hydration mismatch）。 */
export function cachedCampusBooking(nuxtApp: NuxtAppLike, key: string): BookingConfig | null | undefined {
  const cached = nuxtApp.payload.data[key] as BookingConfig | null | undefined
  if (nuxtApp.isHydrating) return cached
  const at = cached ? fetchedAt.get(cached) : undefined
  return cached && at !== undefined && Date.now() - at < FRESH_MS ? cached : undefined
}

/** 打 API 讀一校設定；同一校同時只發一個請求。失敗照樣丟出（呼叫端決定要顯示錯誤或略過）。 */
export function fetchCampusBooking(campusKey: string): Promise<BookingConfig> {
  const running = inflight.get(campusKey)
  if (running) return running
  const request = (async () => {
    // 交給 useAsyncData 的 error 保存失敗狀態；不能把連線失敗偽裝成
    // 園方設定的 paused。呼叫端可提供 refresh，也不沿用失效設定送單。
    const response = await $fetch<PublicBookingConfigResponse>(
      `/api/website/v1/public/booking-config/${campusKey}`,
      // 不自動重試：$fetch 對 GET 預設會再試一次，等待就變兩倍；畫面上有重新載入的按鈕。
      import.meta.server ? { retry: 0 } : { retry: 0, timeout: FETCH_TIMEOUT_MS }
    )
    const config: BookingConfig = {
      mode: response.mode,
      version: response.version,
      message: response.message,
      line_url: response.line_url,
      phone: response.phone,
      external_url: response.external_url,
      privacy_notice: privacyNotice(response.privacy_notice?.title, response.privacy_notice?.sections),
      // 有值時表單要先通過 Turnstile 才能送出（沒設定的部署維持原樣）。
      turnstile_site_key: response.turnstile_site_key || null,
      // 結果頁依此決定能不能說「確認信已寄出」；舊版 API 沒有這個欄位就當沒開。
      parent_email_enabled: response.parent_email_enabled ?? false,
      // 舊版 API 沒有這個欄位就當沒開。
      line_notify_enabled: response.line_notify_enabled ?? false,
      line_pnp_enabled: response.line_pnp_enabled ?? false,
      line_liff_enabled: response.line_liff_enabled ?? false,
      parent_change_deadline_hours: response.parent_change_deadline_hours ?? null
    }
    fetchedAt.set(config, Date.now())
    return config
  })()
  // 只在瀏覽器合併同時發出的請求：伺服器端模組狀態是所有請求共用的，不能跨請求沿用。
  if (import.meta.client) {
    inflight.set(campusKey, request)
    void request.finally(() => inflight.delete(campusKey)).catch(() => {})
  }
  return request
}

/** 選校卡用：先看快取，沒有才讀，讀到的放進同一個 key，之後選這校就不再重抓。 */
export async function loadCampusBooking(nuxtApp: NuxtAppLike, campusKey: string): Promise<BookingConfig> {
  const key = bookingConfigKey(campusKey)
  const cached = cachedCampusBooking(nuxtApp, key)
  if (cached) return cached
  const config = await fetchCampusBooking(campusKey)
  // 所選校區的 useAsyncData 可能同時讀到更新的一份，已有新鮮值就不蓋掉。
  if (!cachedCampusBooking(nuxtApp, key)) nuxtApp.payload.data[key] = config
  return config
}

/**
 * 即時讀某校目前的預約設定。校區切換時 useAsyncData 的 key 會跟著
 * 變，Nuxt 會自動取消上一個還在飛行中的請求，不會有「切校後舊校的
 * 回應晚到蓋掉新校資料」的問題。
 */
export function useCampusBooking(campusKey: Ref<string | null> | string | null) {
  const key = computed(() => (typeof campusKey === 'string' ? campusKey : campusKey?.value ?? null))

  return useAsyncData<BookingConfig | null>(
    () => bookingConfigKey(key.value),
    async () => (key.value ? fetchCampusBooking(key.value) : null),
    {
      watch: [key],
      ...(import.meta.server ? { timeout: SSR_TIMEOUT_MS } : {}),
      // 選校卡讀過的設定（loadCampusBooking）直接沿用；手動 refresh 一律重抓。
      getCachedData: (cacheKey, nuxtApp, ctx) =>
        ctx.cause === 'refresh:manual' || ctx.cause === 'refresh:hook' ? undefined : cachedCampusBooking(nuxtApp, cacheKey)
    }
  )
}

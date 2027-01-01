import type { PublishedSite } from '~/utils/published-content'

export function usePublishedSite() {
  // SSR payload 與 hydrate 共用一份 release，瀏覽器接手時不再讀（stack hydration.spec 驗）。站內 NuxtLink
  // 換頁同 key 沿用資料，DESIGN「效能第四輪」與 10-16 stack 實測都是 0 次請求。
  // 不要 watch 網址重抓（2026-12-22 拿掉）：/visit 與 /visit/<校> 是同一個不重掛的頁面元件，每次選校都會重抓整份內容，
  // 那一刻斷線或部署中，Nuxt 會把 data 清成 undefined，整頁（頁首、表單、頁尾）變空白，網路恢復也不會回來。
  // 伺服器端不自動重試（2027-01-01）：loadPublishedSite 已經等到上限才失敗，再試一次只是讓訪客多等一輪。
  return useAsyncData<PublishedSite>('published-site', () => $fetch<PublishedSite>('/api/published-site', { retry: import.meta.server ? 0 : undefined }))
}

/**
 * 頁面元件呼叫 `usePublishedSite()` 後接這支：有錯就丟出對應狀態碼的
 * fatal error（Nuxt 顯示錯誤頁、SSR 回真的 503/其他狀態碼），不是安靜
 * 吃掉錯誤繼續渲染一個看起來正常但內容是假的頁面。
 */
export function assertPublishedSite(error: Ref<unknown>): void {
  if (!error.value) return
  const nuxtError = error.value as { statusCode?: number; statusMessage?: string }
  throw createError({
    statusCode: nuxtError.statusCode ?? 503,
    statusMessage: nuxtError.statusMessage ?? '網站內容服務暫時無法使用',
    fatal: true
  })
}

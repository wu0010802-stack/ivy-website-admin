import { publicCopy } from '../../app/utils/public-copy'
import fixture from '../data/site-fixture.json'
import type { SiteContent } from '../../app/types/site-content'
import { publishedContent, type LivePublicSite, type PublishedSite } from '../../app/utils/published-content'

// 已發布內容的短暫快取（稽核 public-site-no-cache）。每個 SSR 頁面與每次
// 前端換頁都會讀一次；沒有快取時，每個請求都讓 API 重組整份網站內容。
// 這裡在 web 程序記憶體保留最近一份：TTL 內直接用；過期後帶 If-None-Match
// 重新驗證，API 回 304 就沿用。發布後最多晚 TTL 秒出現在官網。
// 只放「已發布」內容：草稿預覽（/preview）走 /api/site-fixture 與後台 API，
// 不經過這裡；API 的 /public/site 也不看 cookie，所有訪客拿到的內容相同。
export const PUBLISHED_SITE_TTL_MS = 3000

// 向 API 取已發布內容的上限。API 卡住（連線池吃緊、部署重啟中）時，SSR 不能
// 跟著無限期等下去。
const FETCH_TIMEOUT_MS = 8000

// 手上有上一份成功內容時，一次重新驗證最多讓訪客等這麼久，超過就先回上一份、更新留在背景跑完
// （2026-12-22）。API 接了連線卻不回應（資料庫等鎖、連線池滿）時，原本每個請求都要等滿 8 秒才退回。
// 不改成一律先回上一份：API 正常時約 100ms 內就驗證完，編輯剛發布的內容要立刻看得到。
export const STALE_AFTER_MS = 800

// 沒有上一份內容、又剛等到逾時：這段時間內直接回失敗（2027-01-01）。錯誤頁自己也會讀一次內容，
// 不擋的話訪客要再等滿 8 秒才看得到各校電話。很快就失敗的（後端重啟中拒絕連線）不算，下一次照樣立刻重試。
const TIMEOUT_COOLDOWN_MS = 3000
const SLOW_FAILURE_MS = 2000

interface CachedSite {
  base: string
  etag: string | null
  site: PublishedSite
  checkedAt: number
}

// 最後一次成功組好的內容，同時是上面的短快取與失敗時的退路：API 部署重啟
// （掛 volume 會先停舊容器）、暫時連不上、逾時或回 5xx 時退回這一份，訪客
// 看到的是上一版官網而不是 503。只存在這個程序的記憶體：web 重啟後第一次
// 請求仍須 API 可用。
let cached: CachedSite | null = null
let timedOut: { base: string; at: number } | null = null
let inflight: { base: string; promise: Promise<PublishedSite>; startedAt: number } | null = null

/** 測試用：清掉快取與進行中的請求。 */
export function resetPublishedSiteCache(): void {
  cached = null
  inflight = null
  timedOut = null
}

async function fetchPublishedSite(base: string): Promise<PublishedSite> {
  const previous = cached?.base === base ? cached : null
  const headers: Record<string, string> = { accept: 'application/json' }
  if (previous?.etag) headers['if-none-match'] = previous.etag
  const response = await fetch(`${base}/api/website/v1/public/site`, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (response.status === 304 && previous) {
    previous.checkedAt = Date.now()
    return previous.site
  }
  if (!response.ok) throw new Error(`public site responded ${response.status}`)
  const site = publishedContent(fixture as unknown as SiteContent, await response.json() as LivePublicSite)
  cached = { base, etag: response.headers.get('etag'), site, checkedAt: Date.now() }
  return site
}

export async function loadPublishedSite(config: { websiteEnv: string; websiteApiInternalBase: string; public: { contentMode: string } }): Promise<PublishedSite> {
  if (config.public.contentMode === 'fixture') {
    if (config.websiteEnv === 'production') throw createError({ statusCode: 503, statusMessage: '正式環境禁止示範內容' })
    return { schemaVersion: fixture.schemaVersion, releaseId: 'fixture-1', content: publicCopy(fixture as unknown as SiteContent) }
  }
  const base = config.websiteApiInternalBase
  if (cached?.base === base && Date.now() - cached.checkedAt < PUBLISHED_SITE_TTL_MS) return cached.site
  if (cached?.base !== base && timedOut?.base === base && Date.now() - timedOut.at < TIMEOUT_COOLDOWN_MS) {
    throw createError({ statusCode: 503, statusMessage: '網站內容服務暫時無法使用' })
  }
  // 同時進來的請求共用同一次讀取，過期瞬間不會一起打 API。
  if (inflight?.base !== base) {
    const startedAt = Date.now()
    const promise = fetchPublishedSite(base).catch((error: unknown) => {
      if (Date.now() - startedAt >= SLOW_FAILURE_MS) timedOut = { base, at: Date.now() }
      throw error
    }).finally(() => {
      if (inflight?.promise === promise) inflight = null
    })
    inflight = { base, promise, startedAt }
  }
  try {
    if (cached?.base !== base) return await inflight.promise
    return await staleAfter(inflight.promise, inflight.startedAt + STALE_AFTER_MS - Date.now(), cached.site)
  } catch (error) {
    // 失敗不刷新快取時間：下一個請求照樣向 API 重讀，API 一恢復就換回新內容。
    const lastGood = cached?.base === base ? cached.site : null
    if (lastGood) {
      console.warn(`[published-site] 內容服務暫時無法使用，改用上一份成功內容（release ${lastGood.releaseId}）`, describe(error))
      return lastGood
    }
    console.error('[published-site] 內容服務暫時無法使用，也沒有可退回的內容', describe(error))
    throw createError({ statusCode: 503, statusMessage: '網站內容服務暫時無法使用' })
  }
}

/** 在 ms 內等到新內容就用新的，等不到先回 stale。新內容照樣在背景讀完、寫進快取；背景失敗由 race 接住，不會變成未處理的例外。 */
async function staleAfter(fresh: Promise<PublishedSite>, ms: number, stale: PublishedSite): Promise<PublishedSite> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<PublishedSite>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[published-site] 內容服務回應太慢，先用上一份成功內容（release ${stale.releaseId}）`)
      resolve(stale)
    }, Math.max(0, ms))
  })
  try {
    return await Promise.race([fresh, waited])
  } finally {
    clearTimeout(timer)
  }
}

function describe(error: unknown): string {
  if (error && typeof error === 'object') {
    const { statusCode, message } = error as { statusCode?: number; message?: string }
    return [statusCode, message].filter(Boolean).join(' ')
  }
  return String(error)
}

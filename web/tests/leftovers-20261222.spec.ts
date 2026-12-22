// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '../server/data/site-fixture.json'
import firstScreen from '../app/generated/first-screen-chars.json'
import { FALLBACK_CAMPUSES } from '../app/utils/fallback-campuses'
import { BASELINE_SAMPLE } from '../app/utils/paperPrints'
import { useDraftPreview } from '../app/composables/useDraftPreview'
import {
  apiTimeoutSeconds, BOOKING_READ_TIMEOUT_SECONDS, BOOKING_SUBMIT_TIMEOUT_SECONDS, DEFAULT_API_PROXY_TIMEOUT_SECONDS
} from '../server/utils/api-proxy'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('錯誤頁在讀不到內容時仍有五校電話', () => {
  it('隨程式發布的校名與電話和內建內容一致', () => {
    expect(FALLBACK_CAMPUSES.map(({ key, name, district, phone }) => ({ key, name, district, phone }))).toEqual(
      fixture.campuses.map(({ key, name, district, phone }) => ({ key, name, district, phone }))
    )
  })
  it('讀不到內容時才用那一份，校名不連到同樣打不開的預約頁', () => {
    const page = read('../app/error.vue')
    expect(page).toContain('content.value?.campuses?.length ? content.value.campuses : FALLBACK_CAMPUSES')
    expect(page).toContain('<NuxtLink v-if="content" class="error-campus-name"')
  })
})

describe('家長預約的請求不等 120 秒', () => {
  it.each([
    ['GET', '/public/booking-config/yihua', BOOKING_READ_TIMEOUT_SECONDS],
    ['GET', '/public/slots', BOOKING_READ_TIMEOUT_SECONDS],
    ['POST', '/public/visit-requests', BOOKING_SUBMIT_TIMEOUT_SECONDS],
    ['GET', '/public/visit-requests', DEFAULT_API_PROXY_TIMEOUT_SECONDS],
    ['GET', '/admin/visit-requests', DEFAULT_API_PROXY_TIMEOUT_SECONDS],
    ['POST', '/admin/media', DEFAULT_API_PROXY_TIMEOUT_SECONDS],
    ['GET', '/admin/slots', DEFAULT_API_PROXY_TIMEOUT_SECONDS]
  ])('%s %s 等 %s 秒', (method, path, seconds) => {
    expect(apiTimeoutSeconds(method, path, 120)).toBe(seconds)
  })
  it('設定值更短時照設定；設定值不合理時退回預設', () => {
    expect(apiTimeoutSeconds('GET', '/public/slots', 3)).toBe(3)
    expect(apiTimeoutSeconds('GET', '/admin/slots', Number.NaN)).toBe(DEFAULT_API_PROXY_TIMEOUT_SECONDS)
  })
  it('兩支讀取都關掉自動重試：$fetch 對 504 會再等一次', () => {
    for (const path of ['../app/composables/useCampusBooking.ts', '../app/components/VisitForm.vue']) expect(read(path)).toContain('retry: 0')
  })
})

it('後台有內容雜湊的檔案長期快取，後台的 HTML 沒有', () => {
  const config = read('../nuxt.config.ts')
  expect(config).toContain("'/admin/assets/**': { headers: { 'cache-control': 'public, max-age=31536000, immutable' } }")
  expect(config).not.toMatch(/'\/admin\/\*\*'/)
})

it('量字高的參考字在首屏字型裡，不會為了它多下載一片字型', () => {
  expect(firstScreen.union).toContain(BASELINE_SAMPLE)
})

it('頁首的連結與按鈕抵銷 scroll-padding：鍵盤聚焦時整頁不會被捲回頂端', () => {
  const css = read('../app/assets/css/studio.css')
  expect(css).toContain('scroll-padding-top:var(--header-scroll-pad)')
  expect(css).toMatch(/\.header :is\(a,button,\[tabindex\]\)\{scroll-margin-top:calc\(-1 \* var\(--header-scroll-pad\)\)\}/)
})

describe('草稿預覽的請求一起發', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('內建內容還沒回來，共用內容與素材已經在路上', async () => {
    const asked: string[] = []
    let release = () => {}
    const fixtureReady = new Promise<void>((resolve) => { release = resolve })
    vi.stubGlobal('$fetch', vi.fn(async (url: string) => {
      asked.push(url)
      if (url.endsWith('/auth/me')) return { user: { id: 'u', role: 'super_admin', is_active: true, campus_keys: [] } }
      if (url === '/api/site-fixture') { await fixtureReady; return structuredClone(fixture) }
      if (url.includes('/admin/media?')) return { items: [], total: 0 }
      throw new Error('404')
    }))
    const pending = useDraftPreview()
    await vi.waitFor(() => expect(asked).toContain('/api/site-fixture'))
    expect(asked.some((url) => url.includes('/admin/content-items/site_footer'))).toBe(true)
    expect(asked.some((url) => url.includes('/admin/media?'))).toBe(true)
    release()
    expect((await pending).authorized).toBe(true)
  })
})

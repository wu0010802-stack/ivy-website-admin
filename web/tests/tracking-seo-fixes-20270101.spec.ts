// @vitest-environment happy-dom
import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { createApp, eventHandler, getRequestHeader, sendRedirect, setResponseHeader, toNodeListener, type H3Event } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from '../server/data/site-fixture.json'
import { ATTRIBUTION_COOKIE, decodeAttribution, encodeAttribution, type AttributionCookie } from '../shared/attribution-cookie'
import { adPlatformOf, classifySource } from '../shared/engagement-source'
import { analyticsPageLocation, type AnalyticsIds } from '../shared/third-party-analytics'
import type { SiteContent } from '../app/types/site-content'
import { applyContentOverlay, type ContentOverlay } from '../app/utils/content-overlay'
import { aboutSeo, ogImagePath, pageSeo, shareImageSize, visitSeo } from '../app/utils/seo'
import { createThirdPartyAnalytics, reportBookingLead } from '../app/utils/third-party-analytics'

// 2027-01-01 全站稽核：來源、廣告代碼、轉換去重、轉址與分享圖。

const servers: Server[] = []
async function listen(handler: (event: H3Event) => unknown): Promise<string> {
  const app = createApp()
  app.use(handler as (event: H3Event) => void)
  app.use(eventHandler(() => 'page'))
  const server = createServer(toNodeListener(app))
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
}
/** happy-dom 的 fetch 會擋跨來源與部分標頭，伺服器測試直接用 node:http。 */
async function get(url: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined> }> {
  const { request } = await import('node:http')
  return await new Promise((resolve, reject) => {
    request(url, { headers }, (res) => { res.resume(); res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers })) }).on('error', reject).end()
  })
}
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.doUnmock('../server/utils/published-site')
  vi.resetModules()
  vi.useRealTimers()
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()) })))
})

describe('進站來源 cookie（server/middleware/01.attribution.ts）', () => {
  async function serve() {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { telemetryEnabled: true } }))
    const { default: middleware } = await import('../server/middleware/01.attribution')
    return listen(middleware as (event: H3Event) => unknown)
  }
  const read = (res: { headers: Record<string, string | string[] | undefined> }) => {
    const line = [res.headers['set-cookie'] ?? []].flat().find((value) => value.startsWith(`${ATTRIBUTION_COOKIE}=`))
    return line ? decodeAttribution(line.slice(ATTRIBUTION_COOKIE.length + 1).split(';')[0]) : null
  }
  const DOC = { 'sec-fetch-dest': 'document', accept: 'text/html' }

  it('瀏覽器預抓的頁面也帶來源：訪客點進來時不會再打一次伺服器', async () => {
    const base = await serve()
    const res = await get(`${base}/visit/yihua?gclid=G1&utm_campaign=winter`, { ...DOC, 'sec-purpose': 'prefetch', referer: 'https://www.google.com/' })
    expect(read(res)?.f).toMatchObject({ s: 'ads', p: 'google', c: 'winter' })
    expect(read(await get(`${base}/`, { ...DOC, 'sec-purpose': 'prefetch;anonymous-client-ip', referer: 'https://www.google.com/' }))?.f.s).toBe('search')
  })

  it('預先渲染（網址列打到一半）不寫；DNT／GPC 的預抓也不寫', async () => {
    const base = await serve()
    expect(read(await get(`${base}/`, { ...DOC, 'sec-purpose': 'prefetch;prerender' }))).toBeNull()
    expect(read(await get(`${base}/`, { ...DOC, 'sec-purpose': 'prefetch', dnt: '1' }))).toBeNull()
    expect(read(await get(`${base}/`, { ...DOC, 'sec-purpose': 'prefetch', 'sec-gpc': '1' }))).toBeNull()
  })

  const AD: AttributionCookie = { v: 1, i: 'AAAAAAAAAAAAAAAAAAAAAA', f: { s: 'ads', p: 'meta', c: 'winter', d: '2026-12-31' }, l: { s: 'ads', p: 'meta', c: 'winter', d: '2026-12-31' } }
  const FB = 'Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/500.0]'

  it('在 App 內建瀏覽器跨日從站內頁換頁：最近來源仍是原本的廣告，期限照樣延長', async () => {
    const base = await serve()
    const cookie = `${ATTRIBUTION_COOKIE}=${encodeAttribution(AD)}`
    for (const ua of [FB, 'Mozilla/5.0 (iPhone) Line/14.0.0']) {
      const res = await get(`${base}/about`, { ...DOC, cookie, 'user-agent': ua, referer: `${base}/` })
      expect(read(res)).toEqual(AD)
      expect(String(res.headers['set-cookie'])).toMatch(/Max-Age=7776000/)
    }
  })

  it('站內來源但網址帶廣告參數：照常更新；沒有來源網址的新進站也照常更新', async () => {
    const base = await serve()
    const cookie = `${ATTRIBUTION_COOKIE}=${encodeAttribution(AD)}`
    expect(read(await get(`${base}/about?gclid=x`, { ...DOC, cookie, 'user-agent': FB, referer: `${base}/` }))?.l).toMatchObject({ s: 'ads', p: 'google' })
    expect(read(await get(`${base}/about`, { ...DOC, cookie, 'user-agent': FB }))?.l?.s).toBe('facebook')
  })

  it('還沒有來源 cookie 時的站內換頁，App 內建瀏覽器照舊認得出來', async () => {
    const base = await serve()
    expect(read(await get(`${base}/about`, { ...DOC, 'user-agent': FB, referer: `${base}/` }))?.f.s).toBe('facebook')
  })
})

describe('廣告參數的寫法', () => {
  it.each([
    ['?gad_source=1', 'google'], ['?gad_campaignid=22334455', 'google'],
    ['?utm_source=google&utm_medium=cpc', 'google'], ['?utm_source=Google&utm_medium=paid_search', 'google'],
    ['?utm_source=facebook&utm_medium=paid-social', 'meta'], ['?utm_source=ig&utm_medium=cpm', 'meta'],
    ['?utm_source=an&utm_medium=paid', 'meta'], ['?utm_source=msg&utm_medium=paid', 'meta'], ['?utm_source=th&utm_medium=cpm', 'meta'],
    ['?utm_source=thinktank&utm_medium=cpc', 'other'], ['?utm_source=bing&utm_medium=cpc', 'other'],
    ['?utm_source=google&utm_medium=organic', undefined], ['?utm_source=facebook&utm_medium=social', undefined], ['?utm_source=an', undefined]
  ])('adPlatformOf(%s) = %s', (search, platform) => {
    expect(adPlatformOf(search)).toBe(platform)
    expect(classifySource('', search, 'https://www.ivykidschool.com') === 'ads').toBe(platform !== undefined)
  })

  it('GA4 的網址保留 gad_source、gad_campaignid，相似的鍵不夾帶', () => {
    const base = 'https://www.ivykidschool.com'
    expect(analyticsPageLocation(`${base}/visit/renwu?gad_source=1&gad_campaignid=22&token=x&gbraid=G`)).toBe(`${base}/visit/renwu?gad_source=1&gad_campaignid=22&gbraid=G`)
    expect(analyticsPageLocation(`${base}/?gad_email=a&gad_sourcex=1`)).toBe(`${base}/`)
  })
})

describe('第三方腳本延後載入時留住點擊代碼', () => {
  const IDS: AnalyticsIds = { gaMeasurementId: null, metaPixelId: '1234567890123456', openaiPixelId: 'PIXELPIXEL', lineTagId: null }
  type Tagged = Window & Record<string, unknown>
  const win = window as unknown as Tagged
  /** 用公開網域的假 window／document：cookie 依瀏覽器規則，頂層網域（com）寫不進去。 */
  function setup(path: string, referrer = '', jar: Record<string, string> = {}) {
    const writes: string[] = []
    const url = new URL(path, 'https://www.ivykidschool.com')
    const doc = {
      referrer,
      get cookie() { return Object.entries(jar).map(([key, value]) => `${key}=${value}`).join('; ') },
      set cookie(line: string) {
        writes.push(line)
        if (/domain=\.?com(?:;|$)/i.test(line)) return
        const [pair = ''] = line.split(';')
        jar[pair.slice(0, pair.indexOf('='))] = pair.slice(pair.indexOf('=') + 1)
      },
      createElement: () => ({ addEventListener: () => {}, remove: () => {} }),
      head: { appendChild: () => {} }
    } as unknown as Document
    const fake = { location: url, document: doc } as unknown as Window
    const analytics = createThirdPartyAnalytics(IDS, fake as never, doc, () => {})
    analytics.pageView(url.href, url.pathname, '')
    const calls = (name: string) => [...((fake as unknown as Record<string, { q?: ArrayLike<unknown>[] }>)[name]?.q ?? [])].map((entry) => Array.from(entry))
    return { jar, writes, calls }
  }

  it('進站當下就照 Meta 的格式寫 _fbc、把 oppref 寫進 SDK 會讀的 cookie，掛在主網域', () => {
    const { jar, writes, calls } = setup('/?fbclid=IwAR_x-1&oppref=opp_1&parent=Alice')
    expect(jar._fbc).toMatch(/^fb\.1\.\d{13}\.IwAR_x-1$/)
    expect(jar.__oppref).toBe('opp_1')
    for (const line of writes.filter((value) => !/domain=\.?com;/i.test(value))) expect(line).toMatch(/domain=\.ivykidschool\.com/i)
    expect(JSON.stringify(writes)).not.toContain('Alice')
    expect(calls('oaiq')).toContainEqual(['init', { pixelId: 'PIXELPIXEL', oppref: 'opp_1' }])
  })

  it('同一個 fbclid 已經記過就不動（保留第一次點擊的時間）', () => {
    const jar = { _fbc: 'fb.1.1794787200000.IwAR_x-1' }
    expect(setup('/?fbclid=IwAR_x-1', '', jar).jar._fbc).toBe('fb.1.1794787200000.IwAR_x-1')
    expect(setup('/?fbclid=IwAR_new', '', jar).jar._fbc).toMatch(/IwAR_new$/)
  })

  it('還沒可互動就整頁換頁：從站內上一頁的網址補回；站外來源的參數不看', () => {
    const back = setup('/visit', 'https://www.ivykidschool.com/?oppref=opp_2&fbclid=FB2')
    expect(back.jar.__oppref).toBe('opp_2')
    expect(back.jar._fbc).toMatch(/\.FB2$/)
    expect(setup('/visit', 'https://evil.example/?oppref=opp_3&fbclid=FB3').jar).toEqual({})
  })

  it('沒有代碼、格式怪、或不送事件的頁面都不寫', () => {
    expect(setup('/').jar).toEqual({})
    expect(setup('/?fbclid=a%3Bb').jar).toEqual({})
    expect(setup('/visit/manage?fbclid=FB1&oppref=o').jar).toEqual({})
  })

  describe('同一筆預約只回報一次', () => {
    const RECEIPT = '4b0c8a52-1f0e-4f43-9d4f-1d3a6e7c2b10'
    let gtag: ReturnType<typeof vi.fn>, fbq: ReturnType<typeof vi.fn>, oaiq: ReturnType<typeof vi.fn>, lt: ReturnType<typeof vi.fn>
    beforeEach(() => {
      localStorage.clear()
      history.replaceState(null, '', '/visit/yihua')
      win.gtag = gtag = vi.fn(); win.fbq = fbq = vi.fn(); win.oaiq = oaiq = vi.fn(); win._lt = lt = vi.fn()
    })
    afterEach(() => { for (const key of ['gtag', 'fbq', 'oaiq', '_lt']) delete win[key]; localStorage.clear() })

    it('三家帶同一個由收據算出、還原不回去的識別碼', async () => {
      await reportBookingLead('yihua', 'visit_page', RECEIPT)
      const id = (gtag.mock.calls[0]![2] as { transaction_id: string }).transaction_id
      expect(id).toMatch(/^[0-9a-f]{32}$/)
      expect(fbq.mock.calls).toEqual([['track', 'Lead', { campus_key: 'yihua', entry: 'visit_page' }, { eventID: id }]])
      expect(oaiq.mock.calls).toEqual([['measure', 'appointment_scheduled', { type: 'customer_action' }, { event_id: id }]])
      expect(lt).toHaveBeenCalledTimes(1)
      const sent = JSON.stringify([gtag.mock.calls, fbq.mock.calls, oaiq.mock.calls, lt.mock.calls, { ...localStorage }])
      expect(sent).not.toContain(RECEIPT)
      expect(sent).not.toContain(RECEIPT.replaceAll('-', ''))
    })

    it('同一個瀏覽器已經回報過同一筆就不再送，另一筆照送', async () => {
      await reportBookingLead('yihua', 'visit_page', RECEIPT)
      await reportBookingLead('yihua', 'visit_page', RECEIPT)
      expect([gtag, fbq, oaiq, lt].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1, 1])
      await reportBookingLead('yihua', 'visit_page', '00000000-1f0e-4f43-9d4f-1d3a6e7c2b10')
      expect(fbq).toHaveBeenCalledTimes(2)
    })

    it('沒有載入任何一家（DNT／GPC、沒設 ID）時瀏覽器不留紀錄；存不了紀錄時照樣送', async () => {
      for (const key of ['gtag', 'fbq', 'oaiq', '_lt']) delete win[key]
      await reportBookingLead('yihua', 'visit_page', RECEIPT)
      expect(localStorage.length).toBe(0)
      win.fbq = fbq
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
      await reportBookingLead('yihua', 'visit_page', RECEIPT)
      expect(fbq).toHaveBeenCalledTimes(1)
      vi.restoreAllMocks()
    })
  })
})

describe('讀不到官網內容時不讓訪客一直等', () => {
  const config = { websiteEnv: 'production', websiteApiInternalBase: 'http://api.test', public: { contentMode: 'live' } }
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('createError', (value: object) => Object.assign(new Error('unavailable'), value))
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'))
  })
  afterEach(() => vi.restoreAllMocks())

  it('剛等到逾時：幾秒內的下一次（錯誤頁）直接回失敗，過了再試就恢復', async () => {
    const { loadPublishedSite } = await import('../server/utils/published-site')
    const fetchMock = vi.fn().mockImplementationOnce(async () => { vi.setSystemTime(Date.now() + 8000); throw new DOMException('timeout', 'TimeoutError') })
      .mockImplementation(async () => new Response(JSON.stringify({ release_id: 'v1', schema_version: '1', content: {} })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadPublishedSite(config)).rejects.toMatchObject({ statusCode: 503 })
    await expect(loadPublishedSite(config)).rejects.toMatchObject({ statusCode: 503 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 3000)
    expect((await loadPublishedSite(config)).releaseId).toBe('v1')
  })

  it('很快就失敗（後端重啟中拒絕連線）：下一次照樣立刻重試', async () => {
    const { loadPublishedSite } = await import('../server/utils/published-site')
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockImplementation(async () => new Response(JSON.stringify({ release_id: 'v1', schema_version: '1', content: {} })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadPublishedSite(config)).rejects.toMatchObject({ statusCode: 503 })
    expect((await loadPublishedSite(config)).releaseId).toBe('v1')
  })

  it('伺服器端讀內容不自動重試', () => {
    expect(readFileSync('app/composables/usePublishedSite.ts', 'utf8')).toContain('retry: import.meta.server ? 0 : undefined')
  })
})

describe('舊站「活動分享」網址', () => {
  async function serve(newsEnabled: boolean | undefined) {
    vi.stubGlobal('defineEventHandler', eventHandler)
    vi.stubGlobal('getRequestHeader', getRequestHeader)
    vi.stubGlobal('setResponseHeader', setResponseHeader)
    vi.stubGlobal('sendRedirect', sendRedirect)
    vi.stubGlobal('useRuntimeConfig', () => ({ redirectHosts: 'ivykidschool.com', public: { siteOrigin: 'https://www.ivykidschool.com' } }))
    vi.doMock('../server/utils/published-site', () => ({ loadPublishedSite: async () => ({ content: { siteMeta: { newsEnabled } } }) }))
    const { default: middleware } = await import('../server/middleware/00.site-redirects')
    return listen(middleware as (event: H3Event) => unknown)
  }
  const path = `${encodeURI('/活動分享')}?utm_source=fb`

  it('最新消息關閉時一次轉到首頁的孩子的一天（302、不給快取），開著照舊 301', async () => {
    const off = await serve(false)
    const moved = await get(`${off}${path}`)
    expect([moved.status, moved.headers.location, moved.headers['cache-control']]).toEqual([302, '/?utm_source=fb#life', 'no-cache, max-age=0'])
    expect((await get(`${off}${path}`, { host: 'ivykidschool.com' })).headers.location).toBe('https://www.ivykidschool.com/?utm_source=fb#life')
    vi.resetModules()
    const on = await get(`${await serve(undefined)}${path}`)
    expect([on.status, on.headers.location]).toEqual([301, '/news?utm_source=fb'])
  })
})

describe('分享圖標出寬高', () => {
  const site = fixture as unknown as SiteContent
  const SHARE = 'e919be7f-1316-4dd7-8983-9932803a10ec'
  const info = { id: SHARE, kind: 'image' as const, content_type: 'image/jpeg', width: 1600, height: 900, alt_text: '', focus_x: null, focus_y: null, variants: [{ kind: 'large' as const, width: 1200, height: 675, version: 'v' }] }

  it('內建分享圖是 1200×630（實際檔案尺寸）', () => {
    expect(shareImageSize(site, pageSeo(site, '').imagePath)).toEqual({ width: 1200, height: 630 })
    for (const campus of site.campuses) {
      expect(shareImageSize(site, visitSeo(site, '', campus).imagePath)).toEqual({ width: 1200, height: 630 })
      const jpg = readFileSync(`public${ogImagePath(campus.image)}`)
      const sof = jpg.findIndex((byte, i) => byte === 0xff && [0xc0, 0xc2].includes(jpg[i + 1]!) && jpg[i + 3] === 17)
      expect([jpg.readUInt16BE(sof + 7), jpg.readUInt16BE(sof + 5)]).toEqual([1200, 630])
    }
  })

  it('後台選的素材用素材的尺寸，沒有尺寸資料就不標', () => {
    const meta = { title: 't', description: 'd', header_phone_number: '1', header_phone_note: '', share_image: '', page_seo: { about: { share_image: SHARE } } }
    const withInfo = applyContentOverlay(site, { site_meta: meta } as unknown as ContentOverlay, { [SHARE]: info })
    expect(shareImageSize(withInfo, aboutSeo(withInfo, '').imagePath)).toEqual({ width: 1600, height: 900 })
    const without = applyContentOverlay(site, { site_meta: meta } as unknown as ContentOverlay, {})
    expect(shareImageSize(without, aboutSeo(without, '').imagePath)).toBeUndefined()
  })

  it('換過封面的校區用送出那一版的尺寸，不是原檔', () => {
    const campus = { ...site.campuses[0]!, imageMedia: { src: '/m/large', width: 3000, height: 2000, candidates: [{ src: '/m/thumb', width: 480 }, { src: '/m/large', width: 1600 }], position: null, alt: '' } }
    const changed = { ...site, campuses: [campus] }
    expect(shareImageSize(changed, visitSeo(changed, '', campus).imagePath)).toEqual({ width: 1600, height: 1067 })
  })

  it('兩個出 meta 的地方都有輸出寬高', () => {
    for (const file of ['app/composables/usePageSeo.ts', 'app/pages/visit/[[key]].vue']) {
      const source = readFileSync(file, 'utf8')
      expect(source).toMatch(/ogImageWidth: \(\) =>/)
      expect(source).toMatch(/ogImageHeight: \(\) =>/)
    }
  })
})

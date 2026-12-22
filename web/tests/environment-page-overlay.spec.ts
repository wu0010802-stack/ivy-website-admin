// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import fixture from '../server/data/site-fixture.json'
import type { EnvironmentPageContent, SiteContent } from '../app/types/site-content'
import { applyContentOverlay, type LiveEnvironmentPage } from '../app/utils/content-overlay'
import { environmentHeroPreloads, environmentHeroSources, type MediaInfoMap } from '../app/utils/media-image'
import { ENVIRONMENT_HERO_ARCH_IMAGE, ENVIRONMENT_HERO_IMAGE, environmentHeroImage, environmentHeroWideImage } from '../app/utils/responsive-image'
import { PAGE_COUNTS } from '../app/utils/page-content'
import EnvironmentContent from '../app/components/EnvironmentContent.vue'
import ResponsivePicture from '../app/components/ResponsivePicture.vue'

// 環境頁前三章的後台內容（environment_page）：後台存的 payload 經 applyContentOverlay 套到內容，
// 形狀不符整份退回內建；再用伺服器渲染 EnvironmentContent 看照片與文字真的換了。
// Nuxt 的自動匯入在單元測試裡沒有，這裡補上；捲動敘事只在瀏覽器掛載後才載入。
vi.stubGlobal('computed', computed)
vi.stubGlobal('ref', ref)
vi.stubGlobal('watch', watch)
vi.stubGlobal('nextTick', nextTick)
vi.stubGlobal('onMounted', onMounted)
vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
vi.stubGlobal('useHead', vi.fn())
// 短說明的斷詞結果放在 useState（EnvironmentContent.vue 的 Phrases），單元測試裡用一般的 ref 代替
vi.stubGlobal('useState', <T>(_key: string, init: () => T) => ref(init()))
// 第四章先開哪一校讀網址 ?campus= 與記住的校區（cookie）：這裡一律從第一校開始
vi.stubGlobal('useRoute', () => ({ path: '/environment', query: {} }))
vi.stubGlobal('useRememberedCampus', () => ({ recall: () => null, remember: () => {} }))

const site = fixture as unknown as SiteContent
const HERO = '3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c'
const CARE = '4a3d2b0f-9c8e-4d7f-8b2c-3e4f5a6b7c8d'
const SPACE = '5b4e3c1a-0d9f-4e80-9c3d-4f5a6b7c8d9e'
const info = (id: string, overrides: Record<string, unknown> = {}) => ({
  id, kind: 'image', content_type: 'image/webp', width: 1600, height: 1200, alt_text: '素材庫說明', focus_x: 30, focus_y: 40, variants: [], ...overrides
})
const media = {
  [HERO]: info(HERO, { width: 2400, height: 1200, alt_text: '素材庫的首屏說明', focus_x: null, focus_y: null }),
  [CARE]: info(CARE),
  [SPACE]: info(SPACE, { alt_text: '素材庫的空間說明', focus_x: 70, focus_y: 20 })
} as unknown as MediaInfoMap

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
/** fixture 的 camelCase → 後端實際送來的形狀：頂層與 spaces 的 campusLabel 轉 snake_case，照片版位是 null、說明是空字串。 */
function livePayload(): LiveEnvironmentPage {
  const e = structuredClone(site.environmentPage)
  const live = Object.fromEntries(Object.entries(e).map(([key, value]) => [snake(key), value])) as unknown as LiveEnvironmentPage
  live.spaces = e.spaces.map(({ campusLabel, ...rest }) => ({ ...rest, campus_label: campusLabel, photo: null, photo_alt: '' }))
  live.care_items = e.careItems.map((item) => ({ ...item, photo: null, photo_alt: '' }))
  live.feature = { ...e.feature, photo: null, photo_alt: '' }
  return { ...live, hero_photo: null, hero_photo_alt: '', care_photo: null, care_photo_alt: '' }
}
const overlay = (live: LiveEnvironmentPage, mediaInfo: MediaInfoMap = {}): EnvironmentPageContent =>
  applyContentOverlay(site, { environment_page: live }, mediaInfo).environmentPage

const NuxtLink = defineComponent({
  props: { to: { type: String, required: true } },
  setup: (props, { slots }) => () => h('a', { href: props.to }, slots.default?.())
})
async function render(page: EnvironmentPageContent): Promise<string> {
  const app = createSSRApp({ render: () => h(EnvironmentContent as Component, { campuses: site.campuses, page }) })
  app.component('NuxtLink', NuxtLink)
  app.component('ResponsivePicture', ResponsivePicture)
  return renderToString(app)
}
const img = (html: string, alt: string) => html.match(new RegExp(`<img[^>]*alt="${alt}"[^>]*>`))?.[0] ?? ''

describe('常春藤環境頁的後台內容', () => {
  it('固定項目數和後端一致', () => {
    expect(PAGE_COUNTS.environment).toEqual({ chapterNames: 4, hearts: 5, careItems: 5, spaces: 6, meals: 5 })
    expect(site.environmentPage.careItems).toHaveLength(5)
    expect(site.environmentPage.meals).toHaveLength(5)
  })

  it('後端實際送來的形狀（照片 null、說明空字串）和內建一字不差：官網內容完全不變，沒有任何照片', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const next = overlay(livePayload())
    expect(error).not.toHaveBeenCalled()
    expect(next).toEqual(site.environmentPage)
    expect([next.heroPhoto, next.carePhoto, next.feature.photo, ...next.careItems.map((x) => x.photo), ...next.spaces.map((x) => x.photo)].every((x) => x === undefined)).toBe(true)
    error.mockRestore()
  })

  it('正常的草稿整份取代：標題、便條、校名、餐點、第四章段落都換成後台的', () => {
    const live = livePayload()
    live.hero_title = '孩子的每一天，\n都在這裡開心長大。'
    live.hero_highlight = '開心'
    live.hearts = ['愛心', '細心', '耐心', '貼心', '真心']
    live.care_photo_note = '三角鐵'
    live.feature.title = '在遊戲裡，\n快樂長大。'
    live.spaces[0]!.campus_label = '義華校'
    live.spaces[2]!.campus_label = ''
    live.meals[4]!.time = '16:00'
    live.meals[4]!.name = '下午點心'
    live.tour_text = '後台改過的第四章說明。'
    live.chapter_names = ['保育', '環境', '餐點', '校園']
    const next = overlay(live)
    expect(next.heroTitle).toBe('孩子的每一天，\n都在這裡開心長大。')
    expect(next.heroHighlight).toBe('開心')
    expect(next.hearts[4]).toBe('真心')
    expect(next.carePhotoNote).toBe('三角鐵')
    expect(next.feature.title).toBe('在遊戲裡，\n快樂長大。')
    expect(next.spaces.map((x) => x.campusLabel)).toEqual(['義華校', '', '', '', '', ''])
    expect(next.meals[4]).toMatchObject({ time: '16:00', name: '下午點心' })
    expect(next.tourText).toBe('後台改過的第四章說明。')
    expect(next.chapterNames).toEqual(['保育', '環境', '餐點', '校園'])
    // 沒改的欄位照後台送來的值
    expect(next.careItems).toEqual(site.environmentPage.careItems)
    expect(next.mealsText).toBe(site.environmentPage.mealsText)
  })

  it('舊版內容沒有選填欄位（大標螢光、校名）：當作空字串，不退回內建', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const live = livePayload()
    delete live.hero_highlight
    delete live.spaces[2]!.campus_label
    const next = overlay(live)
    expect(error).not.toHaveBeenCalled()
    expect(next.heroHighlight).toBe('')
    expect(next.spaces[2]!.campusLabel).toBe('')
    error.mockRestore()
  })

  it('照片是素材：用素材網址與焦點，說明後台優先、沒填用素材庫的', () => {
    const live = livePayload()
    live.hero_photo = { media_id: HERO }
    live.hero_photo_alt = '後台寫的首屏說明'
    live.care_photo = { media_id: CARE }
    live.feature.photo = { media_id: CARE }
    live.care_items[1]!.photo = { media_id: CARE, focus_x: 10, focus_y: 90 }
    live.spaces[3]!.photo = { media_id: SPACE }
    const next = overlay(live, media)
    expect(next.heroPhoto?.src).toBe(`/api/website/v1/public/media/${HERO}/file`)
    expect(next.heroPhotoAlt).toBe('後台寫的首屏說明')
    expect(next.carePhoto?.position).toBe('30% 40%')
    expect(next.carePhotoAlt).toBe('素材庫說明')
    expect(next.feature.photo?.src).toContain(CARE)
    expect(next.careItems[1]!.photo?.position).toBe('10% 90%')
    expect(next.careItems[0]!.photo).toBeUndefined()
    expect(next.spaces[3]!.photo?.position).toBe('70% 20%')
    expect(next.spaces[3]!.photoAlt).toBe('素材庫的空間說明')
    expect(next.spaces[2]!.photo).toBeUndefined()
  })

  it('形狀不符（少一張卡、多一個餐點、欄位型別不對…）：整份退回內建，不丟錯、不半套', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const mutations: ((live: any) => void)[] = [
      (live) => { live.care_items.pop() },
      (live) => { live.care_items.push(live.care_items[0]) },
      (live) => { live.spaces.pop() },
      (live) => { live.meals.push({ ...live.meals[4], time: '17:00' }) },
      (live) => { live.meals.pop() },
      (live) => { live.hearts.pop() },
      (live) => { live.chapter_names.pop() },
      (live) => { live.meals[3].time = null }, // 型別不對仍退回（時間格式與先後不檢查，見下一個測試）
      (live) => { delete live.hero_title },
      (live) => { live.tour_hint = 7 },
      (live) => { live.hearts[0] = null },
      (live) => { live.chapter_names[1] = 3 },
      (live) => { delete live.feature },
      (live) => { live.feature.note = null },
      (live) => { live.care_items[2] = null },
      (live) => { delete live.care_items[0].title },
      (live) => { live.spaces[4].note = 5 },
      (live) => { delete live.meals[1].text },
      (live) => { live.care_items = 'abcde' }
    ]
    for (const mutate of mutations) {
      const live = livePayload()
      live.hero_title = '會被退回的標題' // 形狀不符時連同這個正常的修改一起退回
      mutate(live)
      expect(() => applyContentOverlay(site, { environment_page: live })).not.toThrow()
      expect(applyContentOverlay(site, { environment_page: live }).environmentPage).toEqual(site.environmentPage)
    }
    expect(error).toHaveBeenCalledTimes(mutations.length * 2)
    error.mockRestore()
  })

  it('餐點時間倒序、同時間、格式不對、空字串：照樣顯示，不退回內建（時間規則由後端擋存檔，即時預覽打到一半不要整份消失）', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const cases: [string, (live: LiveEnvironmentPage) => void, string[]][] = [
      ['倒序', (live) => { live.meals[2]!.time = '09:00' }, ['08:30', '10:00', '09:00', '12:00', '15:30']],
      ['同時間', (live) => { live.meals[1]!.time = live.meals[0]!.time }, ['08:30', '08:30', '11:40', '12:00', '15:30']],
      ['不是 HH:MM', (live) => { live.meals[0]!.time = '8:30' }, ['8:30', '10:00', '11:40', '12:00', '15:30']],
      ['超出 24 小時', (live) => { live.meals[0]!.time = '25:00' }, ['25:00', '10:00', '11:40', '12:00', '15:30']],
      ['空字串', (live) => { live.meals[3]!.time = '' }, ['08:30', '10:00', '11:40', '', '15:30']]
    ]
    for (const [label, mutate, times] of cases) {
      const live = livePayload()
      live.hero_title = '預覽打到一半的標題'
      mutate(live)
      const next = overlay(live)
      expect(next.heroTitle, label).toBe('預覽打到一半的標題')
      expect(next.meals.map((m) => m.time), label).toEqual(times)
    }
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('餐點時間空字串的預覽也畫得出來（SSR）', async () => {
    const live = livePayload()
    live.meals[1]!.time = ''
    live.meals[2]!.time = ''
    live.meals[1]!.name = '時間還沒填的餐點'
    const html = await render(overlay(live))
    expect(html).toContain('時間還沒填的餐點')
    expect(html).toContain('<time class="renv-day-t" lang="en"></time>')
  })

  it('預覽時 SSR 渲染的是整份取代後的內容', async () => {
    const live = livePayload()
    live.hero_title = '歡迎來到\n我們的環境。'
    live.hero_highlight = '環境'
    live.meals[1]!.name = '水果'
    live.meals[1]!.time = '10:30'
    live.spaces[0]!.campus_label = '義華校'
    live.hero_notice = '   '.trim()
    const html = await render(overlay(live))
    expect(html).toContain('歡迎來到')
    expect(html).toMatch(/我們的<mark class="renv-mark">環境<\/mark><\/span>/)
    expect(html).not.toContain('孩子的每一天')
    expect(html).toContain('10:30')
    expect(html.match(/<p class="renv-stop-campus">[^<]+<\/p>/g)).toEqual(['<p class="renv-stop-campus">義華校</p>'])
    // 大標沒有螢光字、提醒留空：不畫螢光、不畫提醒
    live.hero_highlight = ''
    const plain = await render(overlay(live))
    expect(plain).not.toContain('renv-mark')
    expect(plain).not.toContain('renv-notice')
  })
})

describe('環境頁照片：沒選用內建圖與位置，選了用素材網址與焦點', () => {
  it('沒選：內建靜態圖與 pos（照片 alt 也是內建的）', async () => {
    const html = await render(overlay(livePayload(), media))
    const health = img(html, '穿著小醫師白袍的孩子，拿額溫槍幫同學量額溫')
    expect(health).toContain('/assets/responsive/env-care-health')
    // 五件照顧的小事照片裝在窗裡，內建位置跟著形狀調（第一張拱形）。
    // 2026-11-13 母檔重裁成 4:5、拱框看到的那一段落在正中，位置從 33% 改成 50%（取景不變）
    expect(health).toContain('object-position:50% 50%')
    expect(img(html, '孩子在戶外廣場笑著往前跑，頭髮被風吹了起來')).toContain('/assets/')
    expect(img(html, '戴著聖誕帽的孩子握著小木槌，專心敲著桌上的彩色木樁')).toContain('env-care-teacher')
    expect(html).not.toContain('/api/website/v1/public/media/')
  })

  it('選了：素材網址、素材焦點、後台的說明（沒填用素材庫的）', async () => {
    const live = livePayload()
    live.hero_photo = { media_id: HERO }
    live.care_photo = { media_id: CARE }
    live.care_photo_alt = '後台寫的保育照片說明'
    live.feature.photo = { media_id: CARE }
    live.care_items[0]!.photo = { media_id: CARE, focus_x: 10, focus_y: 90 }
    live.spaces[1]!.photo = { media_id: SPACE }
    const html = await render(overlay(live, media))
    const care0 = img(html, '素材庫說明')
    expect(care0).toContain(`/api/website/v1/public/media/${CARE}/file`)
    expect(html).toContain('object-position:10% 90%')
    expect(img(html, '後台寫的保育照片說明')).toContain(`/media/${CARE}/file`)
    expect(img(html, '素材庫的空間說明')).toContain(`/media/${SPACE}/file`)
    expect(img(html, '素材庫的空間說明')).toContain('object-position:70% 20%')
    // 內建的第一張照顧卡被換掉了，第二張還是內建圖與 pos
    expect(html).not.toContain('穿著小醫師白袍的孩子，拿額溫槍幫同學量額溫')
    expect(img(html, '男孩拿著湯匙，從紅色碗裡舀飯吃')).toContain('object-position:58% 30%')
    // 首屏換了照片：內建首屏圖不再出現
    // 內建照片（橫幅原圖，以及 2026-11-13 起官網實際載入的那張裁好的直幅）都不再出現
    expect(html).not.toContain(`/assets/${ENVIRONMENT_HERO_IMAGE}.webp`)
    expect(html).not.toContain(`/assets/${ENVIRONMENT_HERO_ARCH_IMAGE}.webp`)
    expect(img(html, '素材庫的首屏說明')).toContain(`/media/${HERO}/file`)
    // 素材沒設焦點：置中，不沿用內建首屏圖的 CSS 位置
    expect(img(html, '素材庫的首屏說明')).toContain('object-position:50% 50%')
  })

  it('首屏照片：頁面 <picture> 與 preload 共用 environmentHeroSources；沒換是內建兩張（桌機橫幅＋手機直幅），換了只有一張、依寬高比重算 sizes', () => {
    expect(environmentHeroSources(site.environmentPage)).toEqual({ img: environmentHeroImage(), wide: environmentHeroWideImage() })
    expect(environmentHeroPreloads(site.environmentPage).map((link) => link.media)).toEqual(['(min-width: 901px)', '(max-width: 900px)'])
    const next = overlay({ ...livePayload(), hero_photo: { media_id: HERO } }, media)
    const sources = environmentHeroSources(next)
    // 後台照片只有一張：不給帶 media 的橫幅來源，同一個 <img> 的 sizes 先列大畫面、再列拱窗
    expect(sources.wide).toBeUndefined()
    expect(sources.img.src).toBe(`/api/website/v1/public/media/${HERO}/file`)
    expect(sources.img.width).toBe(2400)
    const variants = [{ kind: 'thumbnail', width: 480, height: 240 }, { kind: 'large', width: 1600, height: 800 }]
    // 2400×1200（2:1）：大畫面的框最瘦 2.15:1，照片比它瘦 → 倍率 1；拱窗最瘦 0.7:1，照窗高畫滿 → 2 ÷ 0.7 = 2.86 倍
    const wide = overlay({ ...livePayload(), hero_photo: { media_id: HERO } }, { ...media, [HERO]: info(HERO, { width: 2400, height: 1200, variants }) } as unknown as MediaInfoMap)
    expect(environmentHeroSources(wide).img.sizes).toBe('(min-width: 1348px) 1176px, (min-width: 901px) calc((89vw - 24px) * 1), (max-width: 500px) calc((100vw - 60px) * 2.86), 1258px')
    const links = environmentHeroPreloads(wide)
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ rel: 'preload', as: 'image', imagesizes: environmentHeroSources(wide).img.sizes, fetchpriority: 'high' })
    expect('media' in links[0]!).toBe(false)
    // 3600×1200 的全景（3:1）比大畫面的框還寬：照框高畫滿，3 ÷ 2.15 = 1.4 倍
    const pano = overlay({ ...livePayload(), hero_photo: { media_id: HERO } }, { ...media, [HERO]: info(HERO, { width: 3600, height: 1200, variants }) } as unknown as MediaInfoMap)
    expect(environmentHeroSources(pano).img.sizes).toBe('(min-width: 1348px) 1646px, (min-width: 901px) calc((89vw - 24px) * 1.4), (max-width: 500px) calc((100vw - 60px) * 4.29), 1888px')
    // 直幅 1200×1600（0.75:1）：大畫面不放大；拱窗只比最瘦的窗寬一點（0.75 ÷ 0.7 = 1.07）
    const tall = overlay({ ...livePayload(), hero_photo: { media_id: CARE } }, { ...media, [CARE]: info(CARE, { width: 1200, height: 1600, variants: [{ kind: 'thumbnail', width: 360, height: 480 }, { kind: 'large', width: 900, height: 1200 }] }) } as unknown as MediaInfoMap)
    expect(environmentHeroSources(tall).img.sizes).toBe('(min-width: 1348px) 1176px, (min-width: 901px) calc((89vw - 24px) * 1), (max-width: 500px) calc((100vw - 60px) * 1.07), 471px')
  })
})

// @vitest-environment happy-dom
// 2027-01-01 首頁與共用頁首頁尾：選過學校就停播、記住的校全站共用、滑過不蓋掉點選、跨年年份、焦點回得去前面章節、列印。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import { createApp, defineComponent, h, nextTick, ref, type App, type Component, type Ref } from 'vue'
import { ModuleKind, transpileModule } from 'typescript'
import { START_LOCATION } from 'vue-router'
import fixture from '../server/data/site-fixture.json'
import type { SiteContent } from '../app/types/site-content'
import { publicCopy } from '../app/utils/public-copy'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const site = fixture as unknown as SiteContent
let app: App | null = null
let observers: { callback: IntersectionObserverCallback, options?: IntersectionObserverInit }[] = []
let state: Map<string, Ref<unknown>>
let cookie: Ref<unknown>
let route: { path: string, query: Record<string, string> }
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }

function mount(render: () => ReturnType<typeof h>) {
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp({ render })
  app.component('NuxtLink', defineComponent({ props: { to: null }, setup: (props, { slots }) => () => h('a', { href: props.to }, slots.default?.()) }))
  app.component('ResponsivePicture', defineComponent({ setup: () => () => h('img') }))
  app.component('HomeEventCalendar', defineComponent({ setup: () => () => h('span') }))
  app.component('HomeStories', defineComponent({ setup: () => () => h('i') }))
  app.component('ClientOnly', defineComponent({ setup: (_, { slots }) => () => slots.default?.() }))
  app.mount(host)
  return host
}

beforeEach(async () => {
  vi.resetModules()
  observers = []
  state = new Map()
  cookie = ref<unknown>(undefined)
  route = { path: '/', query: {} }
  for (const name of ['computed', 'ref', 'shallowRef', 'watch', 'nextTick', 'onMounted', 'onUnmounted', 'onBeforeUnmount'] as const) vi.stubGlobal(name, Vue[name])
  vi.stubGlobal('useCookie', () => cookie)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!state.has(key)) state.set(key, ref(init()))
    return state.get(key)
  })
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useNuxtApp', () => ({ hook: () => () => {} }))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 901px)', addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) { observers.push({ callback, options }) }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const { useRememberedCampus } = await import('../app/composables/useRememberedCampus')
  vi.stubGlobal('useRememberedCampus', useRememberedCampus)
})
afterEach(() => {
  app?.unmount()
  app = null
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-ivy-motion')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('../app/utils/campusSketch')
  vi.doUnmock('../app/composables/useCampusBooking')
})

describe('五校輪播：選過學校就停在那一校', () => {
  async function mountBoard(line: () => Promise<boolean> = async () => true) {
    vi.doMock('../app/utils/campusSketch', async (importOriginal) => ({
      ...await importOriginal<typeof import('../app/utils/campusSketch')>(),
      prepareSketch() {}, keepSketches() {}, releaseSketches() {}, paintSketchStill: line,
      developSketch: () => ({ done: Promise.resolve(), cancel() {} })
    }))
    vi.doMock('../app/composables/useCampusBooking', () => ({ loadCampusBooking: async () => { throw new Error('offline') } }))
    const { default: CampusBoard } = await import('../app/components/CampusBoard.vue')
    const host = mount(() => h(CampusBoard as Component, { board: site.home.campusBoard, campuses: site.campuses }))
    await flush()
    return host
  }
  const playback = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('.campus-playback')!
  const label = (host: HTMLElement) => playback(host).getAttribute('aria-label')
  const campus = (host: HTMLElement) => host.querySelector<HTMLElement>('#campuses')!.dataset.campus

  it('沒選過照常輪播；點分頁後停播，播放鈕可以恢復', async () => {
    const host = await mountBoard()
    expect(label(host)).toBe('暫停分校自動播放')
    host.querySelector<HTMLButtonElement>('#campus-tab-minghua')!.click()
    await flush()
    expect([campus(host), label(host)]).toEqual(['minghua', '開始分校自動播放'])
    playback(host).click()
    await flush()
    expect(label(host)).toBe('暫停分校自動播放')
  })
  it('滑動換校也停播', async () => {
    const host = await mountBoard()
    const viewport = host.querySelector('.gallery-viewport')!
    for (const [type, clientX] of [['pointerdown', 200], ['pointermove', 120], ['pointerup', 100]] as const) {
      viewport.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 2, isPrimary: true, clientX, clientY: 200 }))
    }
    await flush()
    expect(label(host)).toBe('開始分校自動播放')
  })
  it('上次記住的校：一進來就停在那一校', async () => {
    cookie.value = 'chongde'
    const host = await mountBoard()
    expect([campus(host), label(host)]).toEqual(['chongde', '開始分校自動播放'])
  })
  it('在頁首選單選校（同一份記住的校）：這裡跟著換過去並停播', async () => {
    const host = await mountBoard()
    useRememberedCampus().remember('renwu', site.campuses.map((c) => c.key))
    await flush()
    expect([campus(host), label(host)]).toEqual(['renwu', '開始分校自動播放'])
  })
  it('畫面停在別校時（網址指定、按過播放），在選單再選一次記住的那一校也會換回去', async () => {
    cookie.value = 'renwu'
    route.query = { campus: 'minghua' }
    const host = await mountBoard()
    expect(campus(host)).toBe('minghua')
    useRememberedCampus().remember('renwu', site.campuses.map((c) => c.key))
    await flush()
    expect([campus(host), label(host)]).toEqual(['renwu', '開始分校自動播放'])
  })
  it('照片載好、線稿一直沒來：再等 1.5 秒就露出照片', async () => {
    vi.useFakeTimers()
    const host = await mountBoard(() => new Promise(() => {}))
    const card = host.querySelector<HTMLElement>('.photo-card.is-current')!
    Object.defineProperty(card.querySelector('img')!, 'complete', { configurable: true, value: true })
    observers.find((o) => o.options?.rootMargin === '800px 0px')!.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    await flush()
    await vi.advanceTimersByTimeAsync(1400)
    expect(card.hasAttribute('data-initial-sketch')).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(card.hasAttribute('data-initial-sketch')).toBe(false)
  })
  it('程式沒啟動時樣式自己露出照片；300 以下播放鈕換行，圓點仍是 44px', () => {
    const board = read('../app/components/CampusBoard.vue')
    expect(board).toContain('.photo-card[data-initial-sketch=""] img{animation:campus-photo-late')
    expect(board).toMatch(/@media\(max-width:296px\)\{\.playback-controls\{flex-wrap:wrap/)
    expect(board).toContain('.page-dot{min-width:44px}')
  })
})

describe('頁首', () => {
  async function mountHeader(content: SiteContent = site) {
    const { default: SiteHeader } = await import('../app/components/SiteHeader.vue')
    const host = mount(() => h(SiteHeader as Component, { content }))
    await flush()
    return host
  }
  const note = (host: HTMLElement) => host.querySelector('.menu-phone small')!.textContent
  const button = (host: HTMLElement, i: number) => host.querySelectorAll<HTMLButtonElement>('#menu-campuses button')[i]!
  const hover = (el: HTMLElement) => el.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))

  it('別處選了校，選單的參觀專線立刻跟著換；/preview 只換畫面、不寫 cookie', async () => {
    const host = await mountHeader()
    expect(note(host)).toBe('義華校參觀專線')
    useRememberedCampus().remember('renwu', site.campuses.map((c) => c.key))
    await nextTick()
    expect(note(host)).toBe('仁武校參觀專線')
    expect(cookie.value).toBe('renwu')
    route.path = '/preview'
    useRememberedCampus().remember('minghua', site.campuses.map((c) => c.key))
    await nextTick()
    expect(note(host)).toBe('明華校參觀專線')
    expect(cookie.value).toBe('renwu')
  })
  it('滑過會換校，點選之後滑過不再蓋掉', async () => {
    const host = await mountHeader()
    hover(button(host, 1))
    await nextTick()
    expect(note(host)).toBe('明華校參觀專線')
    button(host, 4).click()
    hover(button(host, 3))
    await nextTick()
    expect(note(host)).toBe('仁武校參觀專線')
  })
  it('膠囊選單鈕的可及名稱以看得到的「選單 Menu」開頭', async () => {
    const host = await mountHeader()
    expect(host.querySelector('#pill-menu-toggle')!.getAttribute('aria-label')).toBe('選單 Menu，開啟導覽選單')
    expect(host.querySelector('#menu-toggle')!.getAttribute('aria-label')).toBe('開啟導覽選單')
  })
  it('超過 5 項又放不下才收進選單；5 項以內不量、不收', async () => {
    route.path = '/environment'
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(970)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(901)
    const five = site.siteMeta.primaryNav.slice(0, 5)
    const withNav = (primaryNav: typeof five) => ({ ...site, siteMeta: { ...site.siteMeta, primaryNav } })
    const collapsed = (host: HTMLElement) => host.querySelector('.header')!.classList.contains('is-nav-collapsed')
    expect(collapsed(await mountHeader(withNav(five)))).toBe(false)
    app!.unmount()
    const host = await mountHeader(withNav([...five, { label: '最新消息', labelEn: 'News', href: '/news' }]))
    expect(collapsed(host)).toBe(true)
    expect(host.querySelector('#menu-toggle')!.getAttribute('aria-controls')).toBe('menu-panel')
  })
  it('預約頁任何寬度都不放「預約參觀」', () => {
    const css = read('../app/assets/css/studio.css')
    expect(css).toMatch(/\n\.header\.is-booking :is\(\.header-book,\.pill-book\) \{display:none\}/)
  })
})

describe('頁尾', () => {
  it('版權開頭的「© 年份」換成今年；區間與其他寫法照舊', async () => {
    const { copyrightThisYear } = await import('../app/utils/copyright')
    expect(copyrightThisYear('© 2026 常春藤教育機構', 2027)).toBe('© 2027 常春藤教育機構')
    expect(copyrightThisYear('©2026', 2028)).toBe('©2028')
    for (const text of ['© 1997–2026 常春藤', '© 1997 - 2026', '© 2026至今', '常春藤 © 2026', '© 常春藤', '© 20261', '']) expect(copyrightThisYear(text, 2027)).toBe(text)
  })
  async function mountFooter(path: string) {
    route.path = path
    const { default: SiteFooter } = await import('../app/components/SiteFooter.vue')
    const main = document.createElement('main')
    main.id = 'main'
    main.tabIndex = -1
    document.body.append(main)
    return mount(() => h(SiteFooter as Component, { content: { ...site, privacyPolicy: { title: '隱私權政策' } } }))
  }
  const click = (el: Element, detail: number) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }
  it('點連到目前這一頁的連結回到頂端，鍵盤觸發時焦點一起移走；連到別頁照常', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    let host = await mountFooter('/')
    expect(click(host.querySelector('.footer-name')!, 1)).toBe(true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    expect(document.activeElement?.id).not.toBe('main')
    click(host.querySelector('.footer-name')!, 0)
    expect(document.activeElement?.id).toBe('main')
    scrollTo.mockClear()
    click(host.querySelector('.footer-privacy-link')!, 1)
    expect(scrollTo).not.toHaveBeenCalled()
    app!.unmount()
    host = await mountFooter('/privacy')
    click(host.querySelector('.footer-privacy-link')!, 1)
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })
})

describe('跨年', () => {
  it('首頁內文的年數由今年算，和關於頁同一支；園方改寫的不動', async () => {
    const { homeAboutBody } = await import('../app/utils/about-content')
    const body = publicCopy(site).home.about.bodyText
    expect(homeAboutBody(body, 2026)).toBe(body)
    expect(homeAboutBody(body, 2027)).toContain('五所幼兒園。三十年來，孩子')
    expect(homeAboutBody(body, 2028)).toContain('三十多年來，孩子')
    expect(homeAboutBody('近三十年來，我們…', 2030)).toBe('近三十年來，我們…')
    expect(read('../app/components/AboutSection.vue')).toContain('homeAboutBody(props.about.bodyText')
  })
  it('消息日期和今天不同年才加年份，首頁與動態檢視共用', async () => {
    const { monthDay } = await import('../app/utils/news-home')
    expect(monthDay('2026-10-30', '2026-12-31')).toBe('10 月 30 日')
    expect(monthDay('2026-10-30', '2027-01-01')).toBe('2026 年 10 月 30 日')
    for (const file of ['NewsDialog', 'HomeStoryViewer']) expect(read(`../app/components/${file}.vue`)).not.toContain('const monthDay')
  })
})

describe('「所有活動」對話框', () => {
  it('進活動焦點移到標題，回清單移回剛才那一項', async () => {
    const event = (id: string, date: string) => ({ id, date, month: 'FEB', campus: '全校', title: `活動 ${id}`, description: '說明' })
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
    const { default: NewsDialog } = await import('../app/components/NewsDialog.vue')
    const host = mount(() => h(NewsDialog as Component, { today: '2027-01-01', campuses: site.campuses, news: { ...site.news, sampleNote: '', articles: [], events: [event('a', '2027-02-01'), event('b', '2027-02-02')] } }))
    await flush()
    host.querySelector<HTMLButtonElement>('.hn-head .hn-more')!.click()
    await flush()
    host.querySelectorAll<HTMLButtonElement>('.hn-event')[1]!.click()
    await flush()
    expect(document.activeElement?.id).toBe('home-news-dialog-title')
    expect(document.activeElement?.textContent).toBe('活動 b')
    host.querySelector<HTMLButtonElement>('.hn-back')!.click()
    await flush()
    expect(document.activeElement?.textContent).toContain('活動 b')
    expect(document.activeElement?.className).toBe('hn-event')
  })
})

describe('簾幕擦完的章節', () => {
  let y = 0
  const frames = async () => { for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0)) }
  async function mountCurtain() {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0))
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } })
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 })
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y })
    document.body.innerHTML = '<div id="root"><div id="track"><section id="panel"><button id="inside"></button></section></div></div>'
    const q = (id: string) => document.getElementById(id)!
    // track 頂 1000、panel 高 2000、視窗 800：2200 開始擦、2800 擦完；黏住時 panel 頂在 -1200
    const panelTop = () => (y <= 2200 ? 1000 - y : -1200)
    q('panel').getBoundingClientRect = () => ({ top: panelTop(), height: 2000 }) as DOMRect
    q('track').getBoundingClientRect = () => ({ top: 1000 - y, height: 2600 }) as DOMRect
    q('inside').getBoundingClientRect = () => ({ top: panelTop() + 900, bottom: panelTop() + 1000, height: 100 }) as DOMRect
    q('inside').matches = ((s: string) => s === ':focus-visible') as never
    window.scrollTo = ((_x: number, top: number) => { y = top }) as typeof window.scrollTo
    const { useCurtain } = await import('../app/composables/useCurtain')
    app = createApp(defineComponent({ setup() { useCurtain(ref(q('root')), ref(q('track')), ref(q('panel')), 'day'); return () => null } }))
    app.mount(document.createElement('div'))
    return q
  }
  it('只做記號、不設 inert，讀屏與 Shift+Tab 回得去；焦點進來時捲回看得到的位置', async () => {
    y = 2900
    const q = await mountCurtain()
    expect(q('panel').inert).toBeFalsy()
    expect(q('panel').dataset.curtain).toBe('closed')
    q('inside').focus()
    await frames()
    // 按鈕在文件 1900–2000，置中 → 1550
    expect(y).toBe(1550)
    window.dispatchEvent(new Event('scroll'))
    await frames()
    expect(q('panel').dataset.curtain).toBe('open')
  })
  it('還沒開始擦的章節，焦點不另外捲', async () => {
    y = 1500
    const q = await mountCurtain()
    q('inside').focus()
    await frames()
    expect(y).toBe(1500)
  })
  it('背景影片看同一個記號停播；首屏也不設 inert', () => {
    const day = read('../app/components/DayExperience.vue')
    expect(day).toContain("dataset.curtain === 'closed'")
    expect(day).toContain("attributeFilter: ['data-curtain']")
    expect(read('../app/composables/useHomeReveal.ts')).not.toContain('setInert(hero.value')
  })
})

describe('返回預約頁（router.options.ts）', () => {
  it('等場次讀完才還原捲動位置', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0))
    const to = { path: '/visit/yihua', hash: '', fullPath: '/visit/yihua', meta: {} }
    vi.stubGlobal('useNuxtApp', () => ({ hooks: { hookOnce: (_: string, run: () => void) => run() } }))
    vi.stubGlobal('useRouter', () => ({ options: {}, currentRoute: { value: to } }))
    const code = transpileModule(read('../app/router.options.ts'), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText
    const module = { exports: {} as { default: { scrollBehavior: (...args: unknown[]) => Promise<unknown> } } }
    new Function('exports', 'require', code)(module.exports, (id: string) => id === 'vue-router' ? { START_LOCATION } : { isChangingPage: () => true })
    document.body.innerHTML = '<p class="visit-slots-loading"></p>'
    let done: unknown = null
    void module.exports.default.scrollBehavior(to, { path: '/', hash: '', fullPath: '/', meta: {} }, { left: 0, top: 1145 }).then((value) => { done = value })
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(done).toBeNull()
    document.body.innerHTML = ''
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(done).toEqual({ left: 0, top: 1145 })
  })
})

describe('字放大與列印（studio.css）', () => {
  const css = read('../app/assets/css/studio.css')
  it('手機大標可以在「常春藤」與「的一天」之間換行；選單五校放不下就換列', () => {
    expect(css).toContain('[data-seam="2"] .day-intro .day-title {grid-row:2;white-space:normal}')
    expect(css).toMatch(/#menu-campuses \{display:flex;flex-wrap:wrap/)
    expect(css).toContain('min-width:max-content;')
    expect(css).toContain('.belief-main h2>span {display:inline-block}')
  })
  it('列印：頁首不固定、膠囊不印、拍立得只印正面', () => {
    const print = css.slice(css.lastIndexOf('@media print {'))
    expect(print).toMatch(/body \.header\.header \{position:static!important/)
    expect(print).toMatch(/\.header-pill,\.menu-panel/)
    expect(print).toMatch(/:is\(\.print-back,[^}]*\{display:none!important\}/)
  })
})

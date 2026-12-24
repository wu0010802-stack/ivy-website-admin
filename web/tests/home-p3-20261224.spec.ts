// @vitest-environment happy-dom
// 2026-12-24 首頁 P3：章節錨點與歷程、鍵盤焦點被簾幕蓋住、首屏影片、五校卡高度、Safari 線稿。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, onBeforeUnmount, onMounted, onUnmounted, ref, type App } from 'vue'
import { ModuleKind, transpileModule } from 'typescript'
import { START_LOCATION } from 'vue-router'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
let app: App | null = null
const mountWith = (setup: () => void) => {
  app = createApp(defineComponent({ setup() { setup(); return () => null } }))
  app.mount(document.createElement('div'))
}
let scrollY = 0
const scrolls: number[] = []
let navigation = 'navigate'
let readyState = 'complete'
const frame = () => new Promise((resolve) => setTimeout(resolve, 0))
const frames = async (n: number) => { for (let i = 0; i < n; i++) await frame() }

beforeEach(() => {
  vi.resetModules()
  scrollY = 0
  scrolls.length = 0
  navigation = 'navigate'
  readyState = 'complete'
  for (const [name, value] of Object.entries({ onMounted, onBeforeUnmount, onUnmounted })) vi.stubGlobal(name, value)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => [{ type: navigation }] as never)
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => readyState })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } })
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 390 })
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 844 })
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY })
  window.scrollTo = ((_x: number, y: number) => { scrollY = y; scrolls.push(y) }) as typeof window.scrollTo
  history.replaceState(null, '', '/')
})
afterEach(() => {
  app?.unmount()
  app = null
  document.body.innerHTML = ''
  delete (document as { readyState?: unknown }).readyState
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('首頁章節錨點', () => {
  // track 底緣在文件 2560px：視窗高 844 時擦完的位置是 1716
  const REVEALED = 1716
  const push = vi.fn(async (to: { hash: string, state: object }) => { history.pushState(to.state, '', to.hash) })
  async function mountHome({ hydrating = false } = {}) {
    push.mockClear()
    vi.stubGlobal('useRouter', () => ({ push, currentRoute: { value: { query: { campus: 'yihua' } } } }))
    vi.stubGlobal('useNuxtApp', () => ({ isHydrating: hydrating }))
    document.body.innerHTML = `<div class="belief-reveal" data-motion="on"><div class="belief-reveal-track"></div><section id="life"></section></div>
      <footer><a href="/#life">孩子的一天</a></footer>`
    document.querySelector<HTMLElement>('.belief-reveal-track')!.getBoundingClientRect = () => ({ bottom: 2560 - scrollY }) as DOMRect
    // sticky 章節從下面往上捲時量到釘住後的位置
    document.getElementById('life')!.scrollIntoView = () => { scrollY = 1875 }
    const { useChapterAnchors } = await import('../app/composables/useChapterAnchors')
    mountWith(() => useChapterAnchors(ref([{ id: 'life', after: '.belief-reveal-track', pinned: true }])))
  }
  const click = () => document.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

  it('#life 登記成 pinned：從頁尾往上捲也停在簾幕剛擦完，不捲過頭', async () => {
    expect(read('../app/pages/index.vue')).toContain("{ id: content.dayExperience.sectionId, after: '.belief-reveal-track', pinned: true }")
    await mountHome()
    scrollY = 6848
    click()
    await frames(2)
    expect(scrollY).toBe(REVEALED)
  })
  it('換 hash 走 router（上一頁才還原得了位置），保留 query、標記位置由這裡捲；已經在同一個 hash 就只捲', async () => {
    await mountHome()
    click()
    await frames(2)
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]![0]).toEqual({ query: { campus: 'yihua' }, hash: '#life', state: { chapterScroll: true } })
    scrollY = 5000
    click()
    await frames(2)
    expect(push).toHaveBeenCalledTimes(1)
    expect(scrollY).toBe(REVEALED)
  })
  it('手機收起網址列後 innerHeight 變高，仍以簾幕的基準高度算', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    await mountHome()
    click()
    await frames(2)
    expect(scrollY).toBe(REVEALED)
  })
  it('帶 hash 進站：載完前被瀏覽器拉回錨點，load 之後補回來', async () => {
    history.replaceState(null, '', '/#life')
    readyState = 'interactive'
    await mountHome({ hydrating: true })
    await frames(8)
    expect(scrollY).toBe(REVEALED)
    scrollY = 1264
    readyState = 'complete'
    window.dispatchEvent(new Event('load'))
    await frames(8)
    expect(scrollY).toBe(REVEALED)
  })
  it('站內換過頁（scrollRestoration 是 manual）時，離開前把位置記進 history.state；auto 交給瀏覽器不寫', async () => {
    await mountHome()
    scrollY = 3500
    history.replaceState({ position: 2 }, '', '/')
    Object.defineProperty(history, 'scrollRestoration', { configurable: true, writable: true, value: 'auto' })
    window.dispatchEvent(new Event('beforeunload'))
    expect(history.state).toEqual({ position: 2 })
    history.scrollRestoration = 'manual'
    window.dispatchEvent(new Event('beforeunload'))
    expect(history.state).toMatchObject({ position: 2, scroll: { top: 3500 } })
    delete (history as { scrollRestoration?: unknown }).scrollRestoration
  })
  it('讀者在載完前已經自己捲過就不搶', async () => {
    history.replaceState(null, '', '/#life')
    readyState = 'interactive'
    await mountHome({ hydrating: true })
    await frames(8)
    window.dispatchEvent(new Event('wheel'))
    scrollY = 3000
    window.dispatchEvent(new Event('load'))
    await frames(8)
    expect(scrollY).toBe(3000)
  })
})

describe('同一頁錨點的還原（router.options.ts）', () => {
  const home = (hash = '') => ({ path: '/', hash, fullPath: `/${hash}`, meta: {} })
  async function behave(to: object, from: object, saved: object | null = null) {
    vi.stubGlobal('useNuxtApp', () => ({ hooks: {} }))
    vi.stubGlobal('useRouter', () => ({ options: {}, currentRoute: { value: to } }))
    // #app/… 只有 Nuxt 解析得到，不能直接 import：轉成 CommonJS 執行，相依由這裡給
    const code = transpileModule(read('../app/router.options.ts'), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText
    const module = { exports: {} as { default: { scrollBehavior: (...args: unknown[]) => Promise<unknown> } } }
    new Function('exports', 'require', code)(module.exports, (id: string) => id === 'vue-router' ? { START_LOCATION } : { isChangingPage: () => false })
    return module.exports.default.scrollBehavior(to, from, saved)
  }
  it('首頁帶 hash 重新整理：交給瀏覽器還原；第一次進站才捲到錨點', async () => {
    navigation = 'reload'
    expect(await behave(home('#life'), START_LOCATION)).toBe(false)
    // 站內換過頁的歷程瀏覽器不還原：用離開時存的位置
    expect(await behave(home('#life'), START_LOCATION, { left: 0, top: 3500 })).toEqual({ left: 0, top: 3500 })
    expect(await behave(home(), START_LOCATION)).toBe(false)
    navigation = 'navigate'
    expect(await behave(home('#life'), START_LOCATION)).toMatchObject({ el: '#life' })
  })
  it('上一頁／下一頁有存位置就用它；章節連結不由路由捲；其他錨點照舊', async () => {
    const saved = { left: 0, top: 6848 }
    expect(await behave(home(), home('#life'), saved)).toEqual(saved)
    expect(await behave(home('#life'), home(), saved)).toEqual(saved)
    expect(await behave(home('#main'), home())).toMatchObject({ el: '#main' })
    history.replaceState({ chapterScroll: true }, '', '/#life')
    expect(await behave(home('#life'), home())).toBe(false)
  })
})

describe('鍵盤焦點落在還沒擦掉的簾幕後面', () => {
  async function mountCurtain(top: number, visible = true) {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    document.body.innerHTML = '<div class="day-reveal"><div class="day-reveal-track"><section class="day"><button id="inside"></button></section></div><button id="tab"></button></div>'
    const q = (s: string) => document.querySelector<HTMLElement>(s)!
    // own 2000、screen 844、track 2600：start = 1000 + 2000 - 844 = 2156，擦完在 2756
    q('.day').getBoundingClientRect = () => ({ height: 2000 }) as DOMRect
    q('.day-reveal-track').getBoundingClientRect = () => ({ top: 1000 - scrollY, height: 2600 }) as DOMRect
    q('#tab').getBoundingClientRect = () => ({ top }) as DOMRect
    for (const id of ['#tab', '#inside']) q(id).matches = ((s: string) => s === ':focus-visible' && visible) as never
    const { useCurtain } = await import('../app/composables/useCurtain')
    mountWith(() => useCurtain(ref(q('.day-reveal')), ref(q('.day-reveal-track')), ref(q('.day')), 'day'))
    scrollY = 2306 // 擦掉四分之一：畫面 633px 以上還被蓋住
    return q
  }
  it('捲到簾幕擦完的位置', async () => {
    const q = await mountCurtain(600)
    q('#tab').focus()
    await frames(3)
    expect(scrolls).toEqual([2756])
  })
  it('已經露出來、滑鼠點擊的焦點、簾幕自己裡面的焦點都不動', async () => {
    let q = await mountCurtain(752)
    q('#tab').focus()
    q('#inside').focus()
    await frames(3)
    app!.unmount()
    q = await mountCurtain(600, false)
    q('#tab').focus()
    await frames(3)
    expect(scrolls).toEqual([])
  })
})

describe('Safari 沒有 ctx.filter 時自己算線稿濾鏡', () => {
  it('grayscale(1) brightness(.8) contrast(2.4)：米白紙底變全白、線條壓黑；淡彩層只提彩度', async () => {
    const { filterPixels } = await import('../app/utils/campusSketch')
    const line = Uint8ClampedArray.from([247, 243, 232, 255, 60, 60, 60, 255, 150, 150, 150, 200])
    filterPixels(line, 'grayscale(1) brightness(.8) contrast(2.4)')
    // (150 × .8 − 127.5) × 2.4 ＋ 127.5 ＝ 109.5
    expect([...line]).toEqual([255, 255, 255, 255, 0, 0, 0, 255, 110, 110, 110, 200])
    const colour = Uint8ClampedArray.from([255, 255, 255, 255, 200, 100, 100, 255])
    filterPixels(colour, 'saturate(1.2)')
    expect([...colour.slice(0, 4)]).toEqual([255, 255, 255, 255])
    expect(colour[4]).toBeGreaterThan(200)
    expect(colour[5]).toBeLessThan(100)
  })
})

describe('首屏影片與五校卡', () => {
  it('首屏的 IntersectionObserver 取最後一筆（同一批會有好幾筆）', () => {
    const hero = read('../app/components/HeroVideo.vue')
    expect(hero).toContain('onScreen = entries.at(-1)?.isIntersecting ?? true')
    expect(hero).not.toContain('entries[0]')
  })
  const board = read('../app/components/CampusBoard.vue')
  it('橫拿收高度的規則在寬 700 以下也要成立：寫在蓋掉它的那條之後', () => {
    const narrow = board.slice(board.indexOf('@media(max-width:700px){'), board.indexOf('@media(max-width:360px){'))
    const base = narrow.indexOf('.gallery-track{height:calc(var(--card-width) / 1.5)}')
    const landscape = narrow.indexOf('@media(max-height:500px) and (orientation:landscape){.gallery-track{height:min(calc(var(--card-width) / 1.5),calc(100svh - 120px))}}')
    expect(base).toBeGreaterThan(-1)
    expect(landscape).toBeGreaterThan(base)
  })
  it('換校時資訊欄高度不變：其他校的說明與社群用看不見的內容撐位，讀屏讀不到', () => {
    expect(board).toContain('v-for="note in reservedNotes" :key="note" class="booking-note is-reserve" aria-hidden="true"')
    expect(board).toContain('v-if="reservedSocials.length" class="social-row is-reserve" aria-hidden="true"')
    expect(board).toContain('.booking-note.is-reserve{display:block;visibility:hidden}')
    expect(board).toContain('.social-row.is-reserve{visibility:hidden;pointer-events:none}')
  })
})

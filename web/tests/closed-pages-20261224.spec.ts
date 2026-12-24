// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type App, type Component } from 'vue'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import fixture from '../server/data/site-fixture.json'

// 2026-12-24 第二輪稽核：正式站目前關著的兩塊（最新消息、30 週年頁）打開前要修好的項目。
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
const settle = () => new Promise((r) => setTimeout(r, 0))
const autoImports = { ref, shallowRef, computed, watch, nextTick, onMounted, onBeforeUnmount }
const stub = (tag: string) => defineComponent({ inheritAttrs: true, setup: (_p, { slots }) => () => h(tag, slots.default?.()) })

let app: App | null = null
let frames = new Map<number, FrameRequestCallback>()
let frameId = 0
const clock = { now: 1000 }
const runFrame = (dt = 16) => {
  clock.now += dt
  const due = [...frames.values()]
  frames.clear()
  for (const cb of due) cb(clock.now)
}
class FakeObserver {
  targets: Element[] = []
  gone = false
  constructor(public cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) {}
  observe(el: Element) { this.targets.push(el) }
  unobserve() {}
  disconnect() { this.gone = true }
}
let ios: FakeObserver[] = []
let ros: FakeObserver[] = []
/** 減少動態的開關：頁面開著時也能切 */
let motion: { matches: boolean; listeners: Set<() => void>; set(on: boolean): void }

beforeEach(() => {
  vi.resetModules()
  frames = new Map(); frameId = 0; clock.now = 1000; ios = []; ros = []
  motion = { matches: false, listeners: new Set(), set(on) { this.matches = on; for (const fn of [...this.listeners]) fn() } }
  for (const [k, v] of Object.entries(autoImports)) vi.stubGlobal(k, v)
  vi.stubGlobal('matchMedia', (q: string) => {
    if (!q.includes('reduced-motion')) return { matches: false, addEventListener() {}, removeEventListener() {} }
    return { get matches() { return motion.matches }, addEventListener: (_: string, fn: () => void) => motion.listeners.add(fn), removeEventListener: (_: string, fn: () => void) => motion.listeners.delete(fn) }
  })
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  vi.stubGlobal('IntersectionObserver', class extends FakeObserver { constructor(cb: FakeObserver['cb']) { super(cb); ios.push(this) } })
  vi.stubGlobal('ResizeObserver', class extends FakeObserver { constructor(cb: FakeObserver['cb']) { super(cb); ros.push(this) } })
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
})
afterEach(() => {
  app?.unmount(); app = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.doUnmock('../app/utils/anniversary/track')
  vi.doUnmock('../app/utils/anniversary/crayonPad')
  vi.doUnmock('../app/utils/anniversary/mosaic')
  document.body.innerHTML = ''
})

describe('手機動態檢視（HomeStoryViewer）', () => {
  interface FakeAnim { frames: Keyframe[]; opts: KeyframeAnimationOptions; paused: boolean; cancelled: boolean; onfinish: (() => void) | null; pause(): void; play(): void; cancel(): void }
  let anims: FakeAnim[] = []
  let playResult: () => Promise<void> = () => Promise.resolve()
  const article = (id: string, category = '') => ({ id, title: `消息${id}`, category, date: '2026-10-30', campus: '義華校', campusKeys: ['yihua'], image: 'a.webp', alt: '', description: '內文' })
  const news = (id: string, category = '') => ({ id: `news-${id}`, kind: 'news', article: article(id, category) })
  const film = (id: string, extra: object = { type: 'file', src: '/a.mp4', start: 3, end: 13 }) => ({ id: `film-${id}`, kind: 'film', film: { title: `影片${id}`, poster: '/p.webp', ...extra } })
  const live = () => anims.filter((a) => !a.cancelled)

  async function mountViewer() {
    anims = []
    playResult = () => Promise.resolve()
    Element.prototype.animate = function (f: unknown, o: unknown) {
      const a: FakeAnim = { frames: f as Keyframe[], opts: o as KeyframeAnimationOptions, paused: false, cancelled: false, onfinish: null, pause() { this.paused = true }, play() { this.paused = false }, cancel() { this.cancelled = true } }
      anims.push(a)
      return a as unknown as Animation
    } as Element['animate']
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => playResult())
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    HTMLElement.prototype.setPointerCapture = () => {}
    const { default: Viewer } = await import('../app/components/HomeStoryViewer.vue')
    const seen: string[] = []
    const viewer = ref<{ open: (list: unknown[], i: number, source: HTMLElement | null) => void } | null>(null)
    const host = document.createElement('div')
    document.body.append(host)
    app = createApp({ render: () => h(Viewer as Component, { ref: viewer, campuses: [], today: '2026-12-24', sampleNote: '', cardFor: () => null, onSeen: (id: string) => seen.push(id) }) })
    app.component('ResponsivePicture', stub('img'))
    app.component('NuxtLink', defineComponent({ props: ['to'], setup: (p, { slots }) => () => h('a', { href: p.to as string }, slots.default?.()) }))
    app.component('HomeEventCalendar', stub('div'))
    app.config.warnHandler = () => {}
    app.mount(host)
    const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
    const count = () => $('.sr-only[aria-live]').textContent
    const touch = (type: string, pointerId: number, x = 300, isPrimary = pointerId === 1) => $('.hsv-frame').dispatchEvent(new PointerEvent(type, { pointerId, isPrimary, clientX: x, clientY: 300, bubbles: true, button: 0 }))
    return { viewer: viewer.value!, seen, $, count, touch }
  }

  it('沒有分類時日期前面沒有「・」，校名下面也沒有空的一行；有分類照舊', async () => {
    const t = await mountViewer()
    t.viewer.open([news('1'), news('2', '分校消息')], 0, null)
    await nextTick()
    expect(t.$('.hsv-caption small').textContent).toBe('10 月 30 日')
    expect(document.querySelector('.hsv-who small')).toBeNull()
    t.$('.hsv').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(t.$('.hsv-caption small').textContent).toBe('分校消息・10 月 30 日')
    expect(t.$('.hsv-who small').textContent).toBe('分校消息')
  })

  it('影片載不到：改用固定秒數倒數、數完換下一則；單純還沒載到不算', async () => {
    const t = await mountViewer()
    t.viewer.open([film('a'), news('1')], 0, null)
    await flush()
    runFrame(); runFrame(5000)
    expect(live()).toHaveLength(0)
    t.$('video').dispatchEvent(new Event('error'))
    expect(live()).toHaveLength(1)
    expect(live()[0]!.opts.duration).toBe(6500)
    live()[0]!.onfinish!()
    await flush()
    expect(t.count()).toContain('第 2 則')
  })

  it('瀏覽器不讓影片自動播：一樣改倒數；自己按暫停打斷的（AbortError）不算', async () => {
    const t = await mountViewer()
    t.viewer.open([film('a'), news('1')], 0, null)
    await flush()
    playResult = () => Promise.reject(new DOMException('x', 'AbortError'))
    t.$('video').dispatchEvent(new Event('loadedmetadata'))
    await flush()
    expect(live()).toHaveLength(0)
    playResult = () => Promise.reject(new DOMException('x', 'NotAllowedError'))
    const pause = t.$<HTMLButtonElement>('button[aria-label="暫停"]')
    pause.click(); await nextTick(); pause.click(); await flush()
    expect(live()).toHaveLength(1)
    expect(live()[0]!.paused).toBe(false)
  })

  it('換則時有焦點的連結被移除：焦點回到暫停鈕，方向鍵與空白鍵繼續有用', async () => {
    const t = await mountViewer()
    t.viewer.open([news('1'), film('a', { type: 'youtube', youtubeId: 'x' })], 0, null)
    await flush()
    t.$('.hsv-btn').focus()
    live()[0]!.onfinish!()
    await flush()
    expect(t.count()).toContain('第 2 則')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('暫停')
    // 按 YouTube 播放鈕，鈕換成播放器：同一件事
    t.$('.hsv-ytplay').focus()
    t.$('.hsv-ytplay').click()
    await flush()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('暫停')
  })

  it('放大動畫還沒完就關掉：動畫結束後不起錶，不會在背景換則、標成看過', async () => {
    const t = await mountViewer()
    let finish = () => {}
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: (update: () => void) => { void update(); return { finished: new Promise<void>((r) => { finish = r }) } } })
    try {
      const source = document.createElement('button')
      document.body.append(source)
      t.viewer.open([news('1'), news('2')], 0, source)
      await flush()
      t.$('.hsv').dispatchEvent(new Event('cancel', { cancelable: true }))
      expect(t.$<HTMLDialogElement>('.hsv').open).toBe(false)
      finish()
      await flush()
      expect(live()).toHaveLength(0)
      expect(t.seen).toEqual(['news-1'])
    } finally { Reflect.deleteProperty(document, 'startViewTransition') }
  })

  it('兩指同時點：第二指不算，換下一則後照常計時、不會卡在暫停', async () => {
    const t = await mountViewer()
    t.viewer.open([news('1'), news('2'), news('3')], 0, null)
    await flush()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    t.touch('pointerdown', 1); t.touch('pointerdown', 2)
    t.touch('pointerup', 1); t.touch('pointerup', 2)
    await flush()
    vi.advanceTimersByTime(1000)
    await flush()
    expect(t.count()).toContain('第 2 則')
    expect(live().at(-1)!.paused).toBe(false)
    t.touch('pointerdown', 1); t.touch('pointerup', 1)
    await flush()
    expect(t.count()).toContain('第 3 則')
  })

  it('上方漸層：校名列的高度內，純白底也壓到 4.5:1；活動紙底的焦點框用深綠', () => {
    const css = read('../app/components/HomeStoryViewer.vue')
    const stops = /linear-gradient\(to bottom, rgb\(var\(--ivy-news-backdrop-rgb\) \/ (\.\d+)\), rgb\(var\(--ivy-news-backdrop-rgb\) \/ (\.\d+)\) calc\((\d+)px/.exec(css)!
    const [r, g, b] = /--ivy-news-backdrop-rgb: (\d+) (\d+) (\d+)/.exec(read('../app/assets/css/tokens.css'))!.slice(1).map(Number) as [number, number, number]
    const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
    for (const alpha of [Number(stops[1]), Number(stops[2])]) {
      const mix = (v: number) => lin(255 * (1 - alpha) + v * alpha)
      expect(1.05 / (0.2126 * mix(r) + 0.7152 * mix(g) + 0.0722 * mix(b) + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
    // 校名列：top 22 ＋ 按鈕高 44
    expect(Number(stops[3])).toBeGreaterThanOrEqual(66)
    expect(css).toContain('.hsv-frame.is-paper .hsv-icon:focus-visible { outline-color: var(--ivy-news-green); box-shadow: none; }')
  })
})

describe('首頁消息的樣式', () => {
  it('桌機與手機卡片：分類是空的就不輸出那一格', () => {
    const news = read('../app/components/NewsDialog.vue')
    expect(news).not.toMatch(/<span>\{\{ (?:item|feed\.lead)\.category \}\}<\/span>/)
    expect(news.match(/<span v-if="(?:item|feed\.lead)\.category">/g)).toHaveLength(3)
    expect(read('../app/components/HomeStories.vue')).toContain('<small v-if="story.article.category">')
  })
  it('水彩暈開期間消息不拆成獨立圖層', () => {
    expect(read('../app/components/NewsDialog.vue')).toContain('.curriculum-enter .hn-feed, .curriculum-enter .hn-feed * { view-transition-name: none !important; }')
  })
  it('五校底部的停留距離在掛載前就預留，數值和掛載後同一組；強制色彩歸零、減少動態不預留', () => {
    const perf = read('../app/assets/css/performance.css')
    const live = [...read('../app/components/HomeNewsTransition.vue').matchAll(/:deep\(\.campus-panorama\) \{ padding-bottom: calc\((\d+px) \+ (\d+svh)\)/g)].map((m) => [m[1], m[2]])
    const reserved = [...perf.matchAll(/\.news-transition:not\(\[data-news-motion\]\) \.campus-panorama \{\s+padding-bottom: calc\((\d+px) \+ var\(--news-dwell, (\d+svh)\)\)/g)].map((m) => [m[1], m[2]])
    expect(live).toHaveLength(2)
    expect(reserved).toEqual(live)
    expect(perf).toMatch(/@media \(forced-colors: active\) \{\s+\[data-ivy-motion\] \.news-transition \{ --news-dwell: 0px; \}/)
    // 歸零後剩下的就是五校區塊平常的底部留白，桌機、手機都不多不少
    const board = read('../app/components/CampusBoard.vue')
    expect(board).toContain(`.campus-panorama.campus-gallery{padding:64px 0 ${reserved[0]![0]}}`)
    expect(board).toContain(`padding:38px 0 ${reserved[1]![0]}}`)
    const reducedBlock = perf.indexOf('@media (prefers-reduced-motion: no-preference) {')
    expect(perf.indexOf('--news-dwell')).toBeGreaterThan(reducedBlock)
  })
})

// ── 30 週年：假的 2D／WebGL ──
interface Call { op: string; args: unknown[] }
let calls = new WeakMap<object, Call[]>()
let contexts = new Map<HTMLCanvasElement, { type: string; ctx: object }>()
let noWebGL = false
let failImages: RegExp | null = null
let fetched: string[] = []
const opsOf = (c: HTMLCanvasElement) => calls.get(contexts.get(c)!.ctx) ?? []
const uName = (c: Call) => (c.args[0] as { name?: string } | null)?.name

function installCanvas() {
  calls = new WeakMap(); contexts = new Map(); noWebGL = false; failImages = null; fetched = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, type: string) {
    if (type === 'webgl2' && noWebGL) return null
    const had = contexts.get(this)
    if (had) return had.ctx
    const log: Call[] = []
    const state = { lost: false, fill: '' }
    const own: Record<string | symbol, unknown> = {
      canvas: this, state,
      isContextLost: () => state.lost,
      getShaderParameter: () => !state.lost, getProgramParameter: () => !state.lost, getExtension: () => null,
      getUniformLocation: (_p: unknown, name: string) => ({ name }),
      // 讀回的顏色就是 fillStyle（只認 rgb(r g b)）
      getImageData: (_x: number, _y: number, w: number, hh: number) => ({ data: new Uint8ClampedArray(w * hh * 4).fill(Number(/^rgb\((\d+)/.exec(state.fill)?.[1] ?? 9)) }),
      measureText: () => ({ width: 100 }), createRadialGradient: () => ({ addColorStop() {} })
    }
    const ctx = new Proxy(own, {
      get: (t, k) => {
        if (k in t) return t[k]
        if (typeof k !== 'string') return undefined
        if (/^[A-Z][A-Z0-9_]*$/.test(k)) return k
        return (...args: unknown[]) => { log.push({ op: k, args }); return k.startsWith('create') ? {} : undefined }
      },
      set: (_t, k, v) => { if (k === 'fillStyle') state.fill = String(v); return true }
    })
    calls.set(ctx, log)
    contexts.set(this, { type, ctx })
    return ctx
  } as never)
  vi.stubGlobal('getComputedStyle', () => ({ color: 'rgb(9, 9, 9)', getPropertyValue: (n: string) => (n.endsWith('-rgb') ? '1 2 3' : 'rgb(4 5 6)') }))
  vi.stubGlobal('Image', class {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 1200
    naturalHeight = 800
    set src(v: string) { fetched.push(v); queueMicrotask(() => (failImages?.test(v) ? this.onerror?.() : this.onload?.())) }
  })
  vi.stubGlobal('createImageBitmap', undefined)
}
const loseContext = (canvas: HTMLCanvasElement) => {
  ;(contexts.get(canvas)!.ctx as { state: { lost: boolean } }).state.lost = true
  const e = new Event('webglcontextlost', { cancelable: true })
  canvas.dispatchEvent(e)
  return e
}
const offscreenGL = () => [...contexts].find(([c, v]) => v.type === 'webgl2' && !c.isConnected)![0]

describe('30 週年畫板（crayonPad）', () => {
  beforeEach(installCanvas)
  async function mountPad(opts: object = {}) {
    const box = document.createElement('div')
    const canvas = document.createElement('canvas')
    canvas.setPointerCapture = () => {}
    box.append(canvas)
    document.body.append(box)
    Object.defineProperty(box, 'clientWidth', { value: 800 })
    Object.defineProperty(box, 'clientHeight', { value: 500 })
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 500, width: 800, height: 500 }) as DOMRect
    const { mountCrayonPad } = await import('../app/utils/anniversary/crayonPad')
    const counts: number[] = []
    const pad = (await mountCrayonPad(canvas, { color: 'rgb(1 1 1)', guide: true, onStrokes: (n) => counts.push(n), ...opts }))!
    const ev = (type: string, pointerId: number, x: number, y: number) => canvas.dispatchEvent(new PointerEvent(type, { pointerId, clientX: x, clientY: y, button: 0 }))
    const line = (y: number, id = 1) => { ev('pointerdown', id, 100, y); ev('pointermove', id, 300, y); ev('pointerup', id, 300, y) }
    const colors = () => opsOf(canvas).filter((c) => c.op === 'uniform3fv' && uName(c) === 'uColor').map((c) => c.args[1])
    return { pad, canvas, counts, ev, line, colors }
  }

  it('第二指碰到畫紙不收：只有一筆，頂點都在第一指那條線上，起筆的手指放開才結束', async () => {
    const t = await mountPad()
    t.ev('pointerdown', 1, 100, 100)
    t.ev('pointerdown', 2, 700, 400)
    t.ev('pointermove', 2, 710, 410)
    t.ev('pointermove', 1, 200, 100)
    t.ev('pointerup', 2, 710, 410)
    expect(t.counts).toEqual([])
    t.ev('pointerup', 1, 200, 100)
    expect(t.counts).toEqual([1])
    const xs = opsOf(t.canvas).filter((c) => c.op === 'bufferData' && (c.args[1] as Float32Array).length % 7 === 0).flatMap((c) => [...(c.args[1] as Float32Array)].filter((_, i) => i % 7 === 0))
    expect(Math.max(...xs)).toBeLessThan(260)
    t.pad.destroy()
  })

  it('重播途中換蠟筆：重播用每一筆自己的顏色，之後畫的是新選的那支', async () => {
    const t = await mountPad()
    t.line(100)
    const done = t.pad.replay()
    runFrame(100)
    t.pad.setColor('rgb(2 2 2)')
    const from = t.colors().length
    for (let i = 0; i < 80 && frames.size; i++) runFrame(100)
    await done
    const rgb = (v: number) => String([v / 255, v / 255, v / 255])
    expect(new Set(t.colors().slice(from).map(String))).toEqual(new Set([rgb(1)]))
    t.line(200)
    expect(String(t.colors().at(-1))).toBe(rgb(2))
    t.pad.destroy()
  })

  it('WebGL 被收走：停用並通知；還回來就照記錄重畫、重新可用', async () => {
    const lost: boolean[] = []
    const t = await mountPad({ onLost: (v: boolean) => lost.push(v) })
    t.line(100); t.line(200)
    // 不擋預設行為，瀏覽器就不會再還回來
    expect(loseContext(t.canvas).defaultPrevented).toBe(true)
    expect(lost).toEqual([true])
    t.line(300)
    expect(t.counts).toEqual([1, 2])
    expect(await t.pad.saveBlob()).toBeNull()
    ;(contexts.get(t.canvas)!.ctx as unknown as { state: { lost: boolean } }).state.lost = false
    const from = t.colors().length
    t.canvas.dispatchEvent(new Event('webglcontextrestored'))
    await settle()
    expect(lost).toEqual([true, false])
    expect(t.colors().length - from).toBe(2)
    t.line(300)
    expect(t.counts).toEqual([1, 2, 3])
    t.pad.destroy()
  })
})

describe('30 週年時間軸（track）', () => {
  beforeEach(installCanvas)
  let scroll = 0
  const TRACK_HTML = `<main class="anni"><div class="anni-track">
      <div class="anni-rail"><canvas class="anni-ink"></canvas><canvas class="anni-kids"></canvas></div>
      <ol class="anni-years">
        <li data-year="1997"><span class="anni-year">1997</span><article class="anni-campus" data-campus="yihua"><div class="anni-card" data-state="flat"><canvas class="anni-card-canvas"></canvas></div></article></li>
        <li data-year="2010"><span class="anni-year">2010</span><article class="anni-campus" data-campus="minghua"><div class="anni-card" data-state="flat"><canvas class="anni-card-canvas"></canvas></div></article></li>
        <li data-year="2027"><span class="anni-year">2027</span></li>
      </ol></div>
      <section class="anni-finale"><div class="anni-finale-box"><canvas class="anni-finale-ink"></canvas><canvas class="anni-finale-kids"></canvas><canvas class="anni-crest-canvas"></canvas></div></section></main>`
  async function mountTrackAt(opts: { reduce?: boolean; detachFirst?: boolean } = {}) {
    document.body.innerHTML = TRACK_HTML
    const $ = (s: string) => document.querySelector<HTMLElement>(s)!
    const track = $('.anni-track'), finale = $('.anni-finale')
    const cards = [...document.querySelectorAll<HTMLElement>('.anni-campus')]
    const geo = new Map<Element, [number, number]>([[track, [1000, 4000]], [$('.anni-rail'), [1000, 4000]], [cards[0]!, [1100, 400]], [cards[1]!, [2600, 400]], [finale, [5200, 2000]]])
    document.querySelectorAll('.anni-year').forEach((el, i) => geo.set(el, [[1020, 2500, 4900][i]!, 20]))
    scroll = 0
    vi.stubGlobal('scrollY', 0); vi.stubGlobal('innerHeight', 800); vi.stubGlobal('devicePixelRatio', 1)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [top, hh] = geo.get(this) ?? [0, 0]
      return { top: top - scroll, bottom: top + hh - scroll, left: 0, right: 100, width: 100, height: hh } as DOMRect
    })
    const size = (el: Element, prop: string, v: number) => Object.defineProperty(el, prop, { configurable: true, value: v })
    size(track, 'offsetHeight', 4000); size($('.anni-rail'), 'offsetWidth', 150); size(finale, 'offsetHeight', 2000)
    size($('.anni-finale-box'), 'clientWidth', 1100); size($('.anni-finale-box'), 'clientHeight', 900)
    document.querySelectorAll('.anni-card-canvas').forEach((c) => { size(c, 'offsetWidth', 356); size(c, 'offsetHeight', 238) })
    const { mountTrack } = await import('../app/utils/anniversary/track')
    const years: number[] = []
    const mounting = mountTrack(track, { reduce: opts.reduce ?? false, onYear: (y) => years.push(y) })
    if (opts.detachFirst) document.body.innerHTML = ''
    const dispose = await mounting
    if (!opts.detachFirst && !opts.reduce) ios.at(-1)!.cb([{ target: track, isIntersecting: true }])
    await settle()
    const scrollTo = async (y: number) => { scroll = y; vi.stubGlobal('scrollY', y); window.dispatchEvent(new Event('scroll')); await settle() }
    return { dispose, scrollTo, years, finale, card: (i: number) => cards[i]!.querySelector<HTMLElement>('.anni-card')! }
  }
  const idleFrames = () => { for (let i = 0; i < 400 && frames.size; i++) runFrame(); return frames.size }

  it('紙偶圖載不到：不畫孩子，線、卡片、年份照常', async () => {
    failImages = /kids-/
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = await mountTrackAt()
    expect(log).toHaveBeenCalled()
    await t.scrollTo(3000)
    for (let i = 0; i < 5; i++) runFrame()
    expect([t.card(0).dataset.state, t.card(1).dataset.state]).toEqual(['pop', 'pop'])
    expect(t.years.at(-1)).toBeGreaterThanOrEqual(2010)
    expect(document.querySelector<HTMLElement>('.anni-kids')!.style.display).toBe('none')
    t.dispose()
  })

  it.each([['沒有 WebGL2', true, null], ['卡片貼圖載不到', false, /fields-/]] as const)('%s：卡片用靜態圖，停住之後不再重畫', async (_name, none, fail) => {
    noWebGL = none; failImages = fail
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = await mountTrackAt()
    await t.scrollTo(700)
    expect(idleFrames()).toBe(0)
    expect(t.card(0).dataset.fallback).toBe('')
    t.dispose()
  })

  it('WebGL 被收走：畫好的留著，之後的改靜態圖；改尺寸要重畫時畫好的也換成靜態圖', async () => {
    const t = await mountTrackAt()
    await t.scrollTo(700)
    expect(idleFrames()).toBe(0)
    loseContext(offscreenGL())
    expect(t.card(0).dataset.fallback).toBeUndefined()
    expect(t.card(1).dataset.fallback).toBe('')
    expect(t.finale.classList.contains('is-fallback')).toBe(true)
    ros.at(-1)!.cb([])
    expect(idleFrames()).toBe(0)
    expect(t.card(0).dataset.fallback).toBe('')
    t.dispose()
  })

  it('還在載紙偶就離開這一頁：什麼都不掛，也不下載卡片素材', async () => {
    const add = vi.spyOn(window, 'addEventListener')
    const t = await mountTrackAt({ detachFirst: true })
    expect(add.mock.calls.filter((c) => c[0] === 'scroll')).toEqual([])
    expect(ros).toHaveLength(0)
    expect(fetched.filter((u) => /campus-line-art|fields-|projection/.test(u))).toEqual([])
    t.dispose()
  })
})

describe('30 週年蛋糕：中途切換減少動態', () => {
  beforeEach(installCanvas)
  it('打開：停下來不再每幀重畫，蠟燭仍點著；關掉：繼續閃', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const stage = document.createElement('div')
    stage.innerHTML = '<svg class="anni-cake-art"></svg><canvas class="anni-cake-fx"></canvas>'
    document.body.append(stage)
    const { mountCake } = await import('../app/utils/anniversary/cake')
    const lit: number[] = []
    const ctl = await mountCake(stage, { reduce: false, colors: ['rgb(1 1 1)'], onChange: (n) => lit.push(n), onAllOut: () => {} })
    ios.at(-1)!.cb([{ target: stage, isIntersecting: true }])
    for (let i = 0; i < 10; i++) { vi.advanceTimersByTime(42); runFrame() }
    expect(lit.at(-1)).toBeLessThan(30)
    ctl.setReduce(true)
    for (let i = 0; i < 5; i++) runFrame()
    expect(frames.size).toBe(0)
    expect(lit.at(-1)).toBe(30)
    ctl.setReduce(false)
    for (let i = 0; i < 5; i++) runFrame()
    expect(frames.size).toBe(1)
    ctl.destroy()
  })
})

describe('30 週年頁（AnniversaryContent）', () => {
  const campuses = (fixture as unknown as { campuses: Array<{ key: string }> }).campuses
  const components = () => ({
    AnniversaryFilm: stub('div'), AnniversaryMapSprite: stub('div'), AnniversaryCake: stub('div'), AnniversarySoundToggle: stub('div'), BookingCta: stub('a'),
    AnniversaryMap: defineComponent({ setup: (_p, { expose }) => { expose({ setYear() {} }); return () => h('div') } }),
    ClientOnly: stub('div'), NuxtLink: stub('a'), ResponsivePicture: stub('img')
  })
  async function create(ssr = false, list = campuses) {
    const { default: Content } = await import('../app/components/AnniversaryContent.vue')
    const a = (ssr ? createSSRApp : createApp)({ render: () => h(Content as Component, { campuses: list }) })
    for (const [k, v] of Object.entries(components())) a.component(k, v)
    a.config.warnHandler = () => {}
    return a
  }
  const text = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '')
  /** 掛上元件；時間軸、拼圖、畫板換成假的，各自的觀察者由測試觸發 */
  async function mountPage() {
    app = await create()
    const host = document.createElement('div')
    document.body.append(host)
    app.mount(host)
    await nextTick()
    const near = (selector: string) => { const el = document.querySelector(selector)!; ios.filter((io) => !io.gone && io.targets.includes(el)).forEach((io) => io.cb([{ target: el, isIntersecting: true }])) }
    return { near, $: <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)! }
  }
  const mockTrack = (mountTrack: (...a: unknown[]) => Promise<() => void>) => vi.doMock('../app/utils/anniversary/track', () => ({ mountTrack }))

  it('「現在有幾所」跟著啟用中的分校；五校都在時和原本一字不差，沿革不變', async () => {
    const all = text(await renderToString(await create(true)))
    expect(all).toContain('1997 年，第一間常春藤在高雄三民區義華路成立，到 2027 年滿 30 年。現在高雄有五所常春藤：義華、明華、崇德、國際、仁武。')
    expect(all).toContain('從義華的第一間，到現在高雄的五所校園。')
    const four = text(await renderToString(await create(true, campuses.filter((c) => c.key !== 'chongde'))))
    expect(four).toContain('現在高雄有四所常春藤：義華、明華、國際、仁武。')
    expect(four).toContain('到現在高雄的四所校園。')
    expect(four).toContain('第五所校園，')
  })

  it('蠟筆顏色是一組原生單選；翻面鈕、麥克風的名稱會變，不再另標 aria-pressed，放映區也不標', async () => {
    const html = await renderToString(await create(true))
    const radios = html.match(/<input type="radio"[^>]*>/g)!
    expect(radios).toHaveLength(6)
    expect(new Set(radios.map((r) => /name="([^"]+)"/.exec(r)![1]))).toEqual(new Set(['anni-crayon']))
    expect(radios.filter((r) => / checked/.test(r))).toHaveLength(1)
    expect(html).not.toContain('role="radio"')
    expect(/<button[^>]*class="text-link"[^>]*>/.exec(html)![0]).not.toContain('aria-pressed')
    // 30 秒開場動畫（AnniversaryIntro.vue）換成首屏的放映區
    expect(read('../app/components/AnniversaryFilm.vue')).not.toContain('aria-pressed')
    expect(read('../app/components/AnniversaryCake.vue')).not.toContain(":aria-pressed=\"mic === 'on'\"")
  })

  it('時間軸還在載入就離開：晚到的清理函式照樣執行', async () => {
    let done!: (off: () => void) => void
    const mountTrack = vi.fn(() => new Promise<() => void>((r) => { done = r }))
    mockTrack(mountTrack)
    const t = await mountPage()
    t.near('.anni-track')
    await vi.waitFor(() => expect(mountTrack).toHaveBeenCalled())
    app!.unmount(); app = null
    const off = vi.fn()
    done(off)
    await flush()
    expect(off).toHaveBeenCalledTimes(1)
    expect(motion.listeners.size).toBe(0)
  })

  it('時間軸載不到：回到靜態的樣子，卡片立著、年份停在 2027', async () => {
    mockTrack(() => Promise.reject(new Error('x')))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = await mountPage()
    t.near('.anni-track')
    await vi.waitFor(() => expect(t.$('.anni-card').dataset.state).toBe('up'))
    await nextTick()
    expect([...document.querySelectorAll<HTMLElement>('.anni-card')].every((c) => c.dataset.state === 'up')).toBe(true)
    expect(t.$('.anni').classList.contains('is-live')).toBe(false)
    expect(t.$('.anni-flap').textContent).toBe('2027')
  })

  it('頁面開著時才打開減少動態：時間軸先收掉再用靜態版重掛', async () => {
    const offs: number[] = []
    const mountTrack = vi.fn(async (_el: unknown, _opts: unknown) => { const n = mountTrack.mock.calls.length; return () => { offs.push(n) } })
    mockTrack(mountTrack as never)
    const t = await mountPage()
    motion.set(true); motion.set(false)
    expect(mountTrack).not.toHaveBeenCalled()
    t.near('.anni-track')
    await vi.waitFor(() => expect(mountTrack).toHaveBeenCalledTimes(1))
    await flush()
    motion.set(true)
    await vi.waitFor(() => expect(mountTrack).toHaveBeenCalledTimes(2))
    await flush()
    expect(mountTrack.mock.calls.map((c) => (c[1] as { reduce: boolean }).reduce)).toEqual([false, true])
    expect(offs).toEqual([1])
    app!.unmount(); app = null
    expect(offs).toEqual([1, 2])
  })

  it('畫板：存圖後又畫一筆，下載連結收起來；不能用時寫明原因', async () => {
    let opts!: { onStrokes: (n: number) => void; onLost: (v: boolean) => void }
    vi.doMock('../app/utils/anniversary/crayonPad', () => ({ mountCrayonPad: async (_c: unknown, o: typeof opts) => { opts = o; return { save: async () => 'blob:x', saveBlob: async () => null, setColor() {}, destroy() {} } } }))
    const t = await mountPage()
    t.near('.anni-pad-canvas')
    const save = () => [...document.querySelectorAll<HTMLButtonElement>('.anni-draw-tools button')].find((b) => b.textContent === '存成圖片')!
    await vi.waitFor(() => expect(save().disabled).toBe(false))
    opts.onStrokes(1)
    save().click()
    await vi.waitFor(() => expect(t.$('.anni-draw-note').textContent).toContain('點這裡下載'))
    opts.onStrokes(2)
    await nextTick()
    expect(t.$('.anni-draw-note a')).toBeNull()
    opts.onLost(true)
    await nextTick()
    expect(save().disabled).toBe(true)
    expect(t.$('.anni-draw-note').textContent).toContain('請重新整理頁面')
    opts.onLost(false)
    await nextTick()
    expect(save().disabled).toBe(false)
    expect(t.$('.anni-draw-note').textContent!.trim()).toBe('')
  })

  it('1101–1400 寬：建校年份收窄右側空隙，左緣不超出視窗（實際位置另用瀏覽器量）', () => {
    expect(read('../app/assets/css/anniversary.css')).toMatch(/@media \(min-width: 1101px\) and \(max-width: 1400px\) \{\s+\.anni-years > li\.is-campus > \.anni-year \{ padding-right: 9px; \}/)
  })
})

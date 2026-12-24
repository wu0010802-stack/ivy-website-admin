// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, nextTick, onBeforeUnmount, onMounted, ref, watch, type App, type Component } from 'vue'

// 30 週年頁首屏的放映區掛起來實際操作：無聲預告跟著「減少動態」、捲走就暫停（規則見 DESIGN.md 2026-12-24 第二輪稽核）。
type Entry = { isIntersecting: boolean; intersectionRatio: number }
let app: App | null = null
let observe: (entries: Entry[]) => void = () => {}
let motion: { matches: boolean; listeners: Set<() => void>; set(on: boolean): void }
let pause: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  motion = { matches: false, listeners: new Set(), set(on) { this.matches = on; for (const fn of [...this.listeners]) fn() } }
  for (const [k, v] of Object.entries({ ref, computed, watch, nextTick, onMounted, onBeforeUnmount })) vi.stubGlobal(k, v)
  vi.stubGlobal('matchMedia', (q: string) => q.includes('reduced-motion')
    ? { get matches() { return motion.matches }, addEventListener: (_: string, fn: () => void) => motion.listeners.add(fn), removeEventListener: (_: string, fn: () => void) => motion.listeners.delete(fn) }
    : { matches: false, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof observe) { observe = cb } observe() {} disconnect() {} })
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete')
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.doMock('../app/utils/anniversary/film-ambient', () => ({ createAmbient: () => ({ start() {}, stop() {}, snap() {} }) }))
})
afterEach(() => {
  app?.unmount(); app = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.doUnmock('../app/utils/anniversary/film-ambient')
  document.body.innerHTML = ''
})

async function mountFilm() {
  const { default: Film } = await import('../app/components/AnniversaryFilm.vue')
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp(Film as Component)
  app.config.warnHandler = () => {}
  app.mount(host)
  await nextTick()
  return { teaser: () => document.querySelector<HTMLVideoElement>('.anni-film-teaser'), video: document.querySelector<HTMLVideoElement>('.anni-film-video')! }
}
const idle = async () => { vi.advanceTimersByTime(700); await nextTick() }

describe('30 週年放映區：無聲預告跟著「減少動態」', () => {
  it('閒下來才放；頁面開著時打開減少動態就停掉、留下封面，關掉再放回來', async () => {
    const t = await mountFilm()
    expect(t.teaser()).toBeNull()
    await idle()
    expect(t.teaser()).not.toBeNull()
    motion.set(true)
    await nextTick()
    expect(t.teaser()).toBeNull()
    expect(document.querySelector('.anni-film-cover img')).not.toBeNull()
    motion.set(false)
    await nextTick()
    expect(t.teaser()).not.toBeNull()
  })

  it('一開始就偏好減少動態：不放；離開這一頁時監聽收乾淨', async () => {
    motion.matches = true
    const t = await mountFilm()
    await idle()
    expect(t.teaser()).toBeNull()
    expect(motion.listeners.size).toBe(1)
    app!.unmount(); app = null
    expect(motion.listeners.size).toBe(0)
  })

  it('正片已經開始：切換減少動態不會把預告放回來，也不動正片', async () => {
    const t = await mountFilm()
    await idle()
    document.querySelector<HTMLElement>('.anni-film-cover')!.click()
    await nextTick()
    pause.mockClear()
    motion.set(true); motion.set(false)
    await nextTick()
    expect(t.teaser()).toBeNull()
    expect(pause).not.toHaveBeenCalled()
  })
})

describe('30 週年放映區：捲走就暫停', () => {
  it('快速來回捲，同一批有好幾筆時看最後一筆：回到畫面裡就不暫停，真的捲走才暫停', async () => {
    const t = await mountFilm()
    document.querySelector<HTMLElement>('.anni-film-cover')!.click()
    t.video.dispatchEvent(new Event('play'))
    await nextTick()
    pause.mockClear()
    observe([{ isIntersecting: false, intersectionRatio: 0 }, { isIntersecting: true, intersectionRatio: 0.9 }])
    expect(pause).not.toHaveBeenCalled()
    observe([{ isIntersecting: true, intersectionRatio: 0.9 }, { isIntersecting: false, intersectionRatio: 0 }])
    expect(pause).toHaveBeenCalledTimes(1)
  })
})

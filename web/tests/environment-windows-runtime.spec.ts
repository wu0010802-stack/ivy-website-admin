// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEnvironmentWindows, MOTION_QUERY, PIN_QUERY, type EnvironmentWindows } from '../app/utils/environment-windows'

// 真正建立模組、派發 scroll / media change / resize；只替沒有 layout 的 DOM 提供幾何量測。
// 完整瀏覽器落點與導航由 tests/e2e/environment-windows.spec.ts 驗證。
let instance: EnvironmentWindows | undefined
let root: HTMLElement
let y: number
let frames: Map<number, FrameRequestCallback>
let now: number
let media: Map<string, MediaQueryList>

function flush() {
  const pending = [...frames.values()]
  frames.clear()
  now += 16.67
  pending.forEach(callback => callback(now))
}
function change(query: string, matches: boolean) {
  Object.assign(media.get(query)!, { matches })
  media.get(query)!.dispatchEvent(new Event('change'))
}

beforeEach(async () => {
  y = 0
  now = 0
  frames = new Map()
  media = new Map()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++id, callback); return id })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  vi.stubGlobal('innerHeight', 900)
  vi.stubGlobal('innerWidth', 1440)
  vi.stubGlobal('CSS', { supports: () => true })
  vi.stubGlobal('ResizeObserver', undefined)
  vi.stubGlobal('matchMedia', (query: string) => {
    if (!media.has(query)) media.set(query, Object.assign(new EventTarget(), { matches: query === PIN_QUERY || query === MOTION_QUERY, media: query }) as MediaQueryList)
    return media.get(query)!
  })
  document.body.innerHTML = `<header class="header"></header><main class="renv">
    <section class="renv-hero"><div class="renv-hero-stage"><div class="renv-hero-txt"><div class="renv-hero-txt-in"><h1 class="renv-h-title" style="font-size:80px"><span class="renv-h-line">孩子</span></h1></div></div></div></section>
    <section class="renv-hearts"><div class="renv-hwin"><div class="renv-hwin-ph"></div></div><svg class="renv-hlids"><g class="renv-lid"></g></svg><ul class="renv-hnames"></ul></section>
    <section class="renv-stops-sec"><div class="renv-stops-stage"><div class="renv-stops-in"><div class="renv-stop" data-sh="rect"><figure class="renv-win renv-door"></figure></div><div class="renv-stop" data-sh="circle"><figure class="renv-win renv-door"></figure></div><button class="renv-sn"></button><button class="renv-sn"></button></div></div></section>
    <div class="renv-day-tl"><div class="renv-day-i"></div></div>
  </main>`
  root = document.querySelector('main')!
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function () {
    if (this.classList.contains('header')) return 93
    if (this.classList.contains('renv-hero')) return 1752
    if (this.classList.contains('renv-stops-sec')) return 2112
    return 807
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    const top = this.classList.contains('renv-hero') ? 93 : 3000
    return { x: 0, y: top - y, top: top - y, bottom: top - y + 500, left: 0, right: 1200, width: 1200, height: 500, toJSON() {} }
  })
  instance = createEnvironmentWindows(root)
  await Promise.resolve()
  flush()
})

afterEach(() => {
  instance?.destroy()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('環境頁捲動模組執行時', () => {
  it('同一幀先量完再寫，首屏只量一次、畫一次，不重新讀高度', () => {
    const order: string[] = []
    const hero = root.querySelector<HTMLElement>('.renv-hero')!
    const stage = root.querySelector<HTMLElement>('.renv-hero-stage')!
    const rect = vi.mocked(hero.getBoundingClientRect).getMockImplementation()!
    const read = vi.fn(() => { order.push('read'); return rect.call(hero) })
    Object.defineProperty(hero, 'getBoundingClientRect', { configurable: true, value: read })
    const height = vi.spyOn(hero, 'offsetHeight', 'get').mockClear()
    const set = stage.style.setProperty.bind(stage.style)
    const writes = vi.spyOn(stage.style, 'setProperty').mockImplementation((name, value, priority) => { order.push('write'); set(name, value, priority) })
    y = 700
    window.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('scroll'))
    expect(frames.size).toBe(1)
    flush()
    expect(read).toHaveBeenCalledTimes(1)
    expect(height).not.toHaveBeenCalled()
    expect(order[0]).toBe('read')
    expect(order.lastIndexOf('read')).toBeLessThan(order.indexOf('write'))
    expect(writes.mock.calls.filter(([key]) => key === '--qt')).toHaveLength(1)
    expect(writes.mock.calls.filter(([key]) => key === '--q').length).toBeLessThanOrEqual(1)
    for (let i = 0; i < 150; i++) flush()
    expect(Number(stage.style.getPropertyValue('--q'))).toBeLessThan(0.03)
    expect(frames.size).toBe(0)
  })

  it('減少動態會開啟所有窗，重新啟用可再捲動；preview 不釘住', () => {
    change(MOTION_QUERY, false)
    expect(document.documentElement.classList.contains('renv-pin')).toBe(false)
    expect(root.querySelector('.is-shut')).toBeNull()
    expect(root.querySelector<HTMLElement>('.renv-hero-stage')!.style.getPropertyValue('--q')).toBe('')
    change(MOTION_QUERY, true)
    expect(document.documentElement.classList.contains('renv-pin')).toBe(true)
    instance!.destroy()
    instance = createEnvironmentWindows(root, { pin: false })
    expect(document.documentElement.classList.contains('renv-pin')).toBe(false)
    expect(document.documentElement.classList.contains('renv-fx')).toBe(true)
  })

  it('換校重播後立刻離頁會取消兩層動畫排程，清除 SVG 與全域狀態', () => {
    instance!.replay(root)
    expect(frames.size).toBeGreaterThan(0)
    flush() // 第一層已執行，第二層仍在等
    instance!.destroy()
    expect(frames.size).toBe(0)
    expect(document.documentElement.className).not.toMatch(/renv-(pin|fx)/)
    expect(root.querySelector('.is-shut')).toBeNull()
    expect(root.querySelector('.renv-lid')!.hasAttribute('transform')).toBe(false)
    expect(root.querySelector('.renv-hlids')!.hasAttribute('viewBox')).toBe(false)
    window.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    instance!.replay(root)
    expect(frames.size).toBe(0)
  })

  // 2026-12-22：腳本晚到（慢網路）、訪客已經往下捲時，加上釘住的高度會把正在看的章節推走 945–1695px（正式站實測）。
  // 釘住後 .renv-hearts 往下移 945px，模擬首屏多出來的高度。
  function startScrolled(navigationType?: string, sectionTop = -100) {
    instance!.destroy()
    const grown = 945
    const base = vi.mocked(Element.prototype.getBoundingClientRect).getMockImplementation()!
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      const rect = base.call(this)
      if (!this.classList.contains('renv-hearts') || !document.documentElement.classList.contains('renv-pin')) return rect
      return { ...rect, y: rect.y + grown, top: rect.top + grown, bottom: rect.bottom + grown }
    })
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue((navigationType ? [{ type: navigationType }] : []) as unknown as PerformanceEntryList)
    const scrollBy = vi.fn()
    vi.stubGlobal('scrollBy', scrollBy)
    root.querySelector('.renv-stops-sec')!.remove() // 只留首屏與五顆心，錨點一定是五顆心那一章
    y = 3000 - sectionTop // .renv-hearts 在 3000（判斷線在真頁面是 scroll-padding-top，happy-dom 沒有樣式、是 0）
    instance = createEnvironmentWindows(root)
    return { scrollBy, grown }
  }

  it('一般進站、腳本晚到而訪客已經往下捲：加上釘住的高度後把正在看的章節放回原位', () => {
    const { scrollBy, grown } = startScrolled('navigate')
    expect(scrollBy).toHaveBeenCalledTimes(1)
    expect(scrollBy).toHaveBeenCalledWith({ top: grown, behavior: 'instant' })
  })

  // 0.4：WebKit 整數捲動的小數誤差（2026-11-20 #meals 被推走 751px）；120：剛捲進下一章，上一塊只剩一條邊。
  it.each([0.4, 120])('章節頂端還在頁首線下面 %spx：畫面大半是這一章，一樣放回原位', (sectionTop) => {
    const { scrollBy, grown } = startScrolled('navigate', sectionTop)
    expect(scrollBy).toHaveBeenCalledWith({ top: grown, behavior: 'instant' })
  })

  it.each(['reload', 'back_forward'])('%s 的位置交給 Router 還原，這裡不補', (type) => {
    expect(startScrolled(type).scrollBy).not.toHaveBeenCalled()
  })

  it('還在首屏時不補位置', () => {
    instance!.destroy()
    const scrollBy = vi.fn()
    vi.stubGlobal('scrollBy', scrollBy)
    y = 0
    instance = createEnvironmentWindows(root)
    expect(scrollBy).not.toHaveBeenCalled()
  })

  // 2026-12-24：六個空間釘住時是一段長距離、不釘住時是清單，平板轉方向要停在同一站（原本照區塊上緣還原，差兩三千 px）。
  it('在六個空間裡轉平板方向：捲到同一站，轉回來也還是那一站', () => {
    instance!.destroy()
    const pinned = () => document.documentElement.classList.contains('renv-pin')
    // 頁首 93、釘住區段 2112 高、舞台 807：共 1305 的行程，兩站各一半；清單裡每站 300 高、一站接一站
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      const stop = [...root.querySelectorAll('.renv-stop')].indexOf(this)
      const top = this.classList.contains('renv-hero') ? 93 : this.classList.contains('renv-hearts') ? 2000 : stop > 0 && !pinned() ? 3300 : 3000
      const height = this.classList.contains('renv-stops-sec') ? 2112 : 300
      return { x: 0, y: top - y, top: top - y, bottom: top - y + height, left: 0, right: 1200, width: 1200, height, toJSON() {} }
    })
    const scrollTo = vi.fn((options: ScrollToOptions) => { y = options.top!; vi.stubGlobal('scrollY', y) })
    vi.stubGlobal('scrollTo', scrollTo)
    vi.stubGlobal('scrollBy', vi.fn())
    y = 3000 - 93 + 1305 * 0.75 // 第 2 站正中間
    vi.stubGlobal('scrollY', y)
    instance = createEnvironmentWindows(root)
    change(PIN_QUERY, false)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 3300 - (93 + (807 - 300) / 2), behavior: 'instant' })
    change(PIN_QUERY, true)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 3000 - 93 + 1305 * 0.75, behavior: 'instant' })
    expect(scrollBy).not.toHaveBeenCalled()
  })
})

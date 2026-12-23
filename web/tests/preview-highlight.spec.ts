// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activatePreviewBlock,
  CAROUSEL_PLAYBACK_BUTTON,
  CAROUSEL_PLAYING_LABEL,
  findProbeElement,
  highlightPreview,
  PREVIEW_HIT_CLASS,
  pausePreviewCarousel,
  previewTopInset,
  revealInFrame
} from '../app/utils/preview-highlight'
import type { LiveFocus } from '../app/utils/preview-live'

// 2026-10-06 方向 D：「改哪格亮哪格」用改到的那段文字在區塊裡找位置；happy-dom 量不到版面，
// 「畫得出來」改用 hidden 屬性判斷。
const rendered = (el: Element) => !el.closest('[hidden]')
const focus = (overrides: Partial<LiveFocus> = {}): LiveFocus => ({ block: 'site-footer', campusKey: null, probe: null, mark: true, ...overrides })
const originalIntoView = Element.prototype.scrollIntoView
// 播放鈕的 class（CAROUSEL_PLAYBACK_BUTTON 是「#campuses .campus-playback」）：假播放鈕與守門測試都從常數拆，不另寫一份字串。
const PLAYBACK_CLASS = CAROUSEL_PLAYBACK_BUTTON.split(' ').pop()!.slice(1)
const PAUSED_LABEL = '開始分校自動播放'

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  Element.prototype.scrollIntoView = originalIntoView
})

describe('findProbeElement', () => {
  it('找含這段文字、最深的元素；空白差異不算', () => {
    document.body.innerHTML = '<footer class="footer"><div><p>常春藤  教育機構</p><ul><li>義華校 <a>07-392-8366</a></li></ul></div></footer>'
    const root = document.querySelector('footer')!
    expect(findProbeElement(root, '07-392-8366', rendered)?.tagName).toBe('A')
    expect(findProbeElement(root, '常春藤 教育機構', rendered)?.tagName).toBe('P')
    expect(findProbeElement(root, '不存在的字', rendered)).toBeNull()
    expect(findProbeElement(root, '常', rendered)).toBeNull()
  })

  // 2026-12-22：官網標題會拿掉「，。」（plainTitleLine），後台送來的仍是原文，兩邊都忽略才對得到。
  it('標題的「，。」官網拿掉了也找得到；內文留著標點照樣對得到', () => {
    document.body.innerHTML = '<main id="main"><h2>吃得安心 長得健康</h2><p>每天現煮，五穀雜糧輪流上桌。</p></main>'
    const root = document.querySelector('main')!
    expect(findProbeElement(root, '吃得安心，長得健康。', rendered)?.tagName).toBe('H2')
    expect(findProbeElement(root, '每天現煮，五穀雜糧輪流上桌。', rendered)?.tagName).toBe('P')
  })

  it('標題拆成兩個 span、中間有換行縮排也找得到，框的是整個標題', () => {
    document.body.innerHTML = '<main id="main"><h2><span>在這裡</span>\n  <span>慢慢長大</span></h2><p>內文</p></main>'
    expect(findProbeElement(document.querySelector('main')!, '在這裡，慢慢長大', rendered)?.tagName).toBe('H2')
  })

  // 2026-12-23：兩行標題以前只拿第一行去找，短短的第一行常先出現在別段文字裡（首屏介紹的「近三十年來」、章名「五件事」），會框錯地方。
  it('兩行標題用整段找：前面的介紹、章名剛好含第一行也不會框錯', () => {
    document.body.innerHTML = `<main id="main">
      <p class="lede">近三十年來，我們守著同一份理念。</p><a class="chapter">五件事</a>
      <h2 class="story"><span>近三十年</span><span>長出五所校園</span></h2>
      <h2 class="daily"><span>五件事</span><span>陪孩子慢慢練習</span></h2></main>`
    const root = document.querySelector('main')!
    expect(findProbeElement(root, '近三十年，\n長出五所校園。', rendered)?.className).toBe('story')
    expect(findProbeElement(root, '五件事，\n陪孩子慢慢練習。', rendered)?.className).toBe('daily')
  })

  it('整段剛好就是這段文字的優先，不選前面只是剛好含著它的', () => {
    document.body.innerHTML = '<main id="main"><h1>從一間幼兒園 長成五所校園</h1><section><h2>五所校園</h2></section></main>'
    expect(findProbeElement(document.querySelector('main')!, '五所校園', rendered)?.tagName).toBe('H2')
  })

  it('整段找不到（官網把各行分開放）就退回第一行；整段只對得到最外層也一樣', () => {
    document.body.innerHTML = '<main id="main"><p class="one">第一段文字</p><div><p>別的</p></div><p class="two">第二段文字</p></main>'
    const root = document.querySelector('main')!
    expect(findProbeElement(root, '第一段文字\n第二段文字', rendered)?.className).toBe('one')
    document.body.innerHTML = '<main id="main"><p class="one">第一段文字</p><p class="two">第二段文字</p></main>'
    expect(findProbeElement(document.querySelector('main')!, '第一段文字\n第二段文字', rendered)?.className).toBe('one')
  })

  it('去掉標點與空白後不到兩個字：不找，免得短字亂框', () => {
    document.body.innerHTML = '<main id="main"><h2>畫，</h2></main>'
    const root = document.querySelector('main')!
    expect(findProbeElement(root, '畫，', rendered)).toBeNull()
    expect(findProbeElement(root, '， 。', rendered)).toBeNull()
  })

  it('隱藏的副本不算，找畫得出來的那份', () => {
    document.body.innerHTML = '<footer class="footer"><p class="mobile" hidden>新標語</p><p class="desktop">新標語</p></footer>'
    expect(findProbeElement(document.querySelector('footer')!, '新標語', rendered)?.className).toBe('desktop')
  })

  it('不往 script、style、noscript 裡找', () => {
    document.body.innerHTML = '<footer class="footer"><noscript>新標語</noscript><p>新標語</p></footer>'
    expect(findProbeElement(document.querySelector('footer')!, '新標語', rendered)?.tagName).toBe('P')
  })
})

describe('activatePreviewBlock', () => {
  it('首頁五校：改的那一校還不是目前那張時點它的分頁', () => {
    document.body.innerHTML = '<section id="campuses"><button id="campus-tab-yihua" aria-selected="true"></button><button id="campus-tab-minghua" aria-selected="false"></button></section>'
    const click = vi.fn()
    document.getElementById('campus-tab-minghua')!.addEventListener('click', click)
    expect(activatePreviewBlock(document, focus({ block: 'home-campuses', campusKey: 'yihua' }))).toBe(false)
    expect(activatePreviewBlock(document, focus({ block: 'home-campuses', campusKey: 'minghua' }))).toBe(true)
    expect(click).toHaveBeenCalledOnce()
    expect(activatePreviewBlock(document, focus({ block: 'site-footer', campusKey: 'minghua' }))).toBe(false)
  })

  it('環境頁五所校園：改的那一校還不是目前那張時點 tour-tab- 分頁；已選就不點；沒指定校不點', () => {
    document.body.innerHTML = '<section id="campuses" class="renv-tour"><button id="tour-tab-yihua" aria-selected="true"></button><button id="tour-tab-minghua" aria-selected="false"></button></section>'
    const click = vi.fn()
    document.getElementById('tour-tab-minghua')!.addEventListener('click', click)
    expect(activatePreviewBlock(document, focus({ block: 'environment-tour', campusKey: 'yihua' }))).toBe(false)
    expect(activatePreviewBlock(document, focus({ block: 'environment-tour', campusKey: null }))).toBe(false)
    expect(click).not.toHaveBeenCalled()
    expect(activatePreviewBlock(document, focus({ block: 'environment-tour', campusKey: 'minghua' }))).toBe(true)
    expect(click).toHaveBeenCalledOnce()
    // 這一校沒有場景（環境頁沒有它的分頁）：沒東西可點，不丟錯
    expect(activatePreviewBlock(document, focus({ block: 'environment-tour', campusKey: 'renwu' }))).toBe(false)
  })

  it('環境頁沒有輪播播放鈕：切分頁照樣能用，不會去按別的東西', () => {
    document.body.innerHTML = '<section id="campuses"><button id="tour-tab-minghua" aria-selected="false"></button></section>'
    expect(activatePreviewBlock(document, focus({ block: 'environment-tour', campusKey: 'minghua' }))).toBe(true)
  })
})

// 2026-10-07 controller 裁定：即時預覽暫停首頁五校輪播，切到被改的那一校後不會自己轉走。
// 這裡用最小的假播放鈕學 CampusBoard：點一下在「暫停分校自動播放」與「開始分校自動播放」之間切換。
describe('即時預覽暫停首頁五校輪播', () => {
  function board(playing: boolean, selected = 'yihua') {
    document.body.innerHTML = `<section id="campuses">
      <button id="campus-tab-yihua" aria-selected="${selected === 'yihua'}"></button>
      <button id="campus-tab-minghua" aria-selected="${selected === 'minghua'}"></button>
      <button class="${PLAYBACK_CLASS}" aria-label="${playing ? CAROUSEL_PLAYING_LABEL : PAUSED_LABEL}"></button>
    </section>`
    const button = document.querySelector<HTMLElement>(CAROUSEL_PLAYBACK_BUTTON)!
    const toggled = vi.fn(() => {
      const isPlaying = button.getAttribute('aria-label') === CAROUSEL_PLAYING_LABEL
      button.setAttribute('aria-label', isPlaying ? PAUSED_LABEL : CAROUSEL_PLAYING_LABEL)
    })
    button.addEventListener('click', toggled)
    return { button, toggled }
  }

  it('正在自動播放就按暫停；重複呼叫不會又按回播放', () => {
    const { button, toggled } = board(true)
    expect(pausePreviewCarousel(document)).toBe(true)
    expect(button.getAttribute('aria-label')).toBe(PAUSED_LABEL)
    expect(pausePreviewCarousel(document)).toBe(false)
    expect(pausePreviewCarousel(document)).toBe(false)
    expect(toggled).toHaveBeenCalledOnce()
  })

  it('本來就暫停（或減少動態還沒開始播）不動；沒有播放鈕也不丟錯', () => {
    const { toggled } = board(false)
    expect(pausePreviewCarousel(document)).toBe(false)
    expect(toggled).not.toHaveBeenCalled()
    document.body.innerHTML = '<section id="campuses"></section>'
    expect(pausePreviewCarousel(document)).toBe(false)
    document.body.innerHTML = ''
    expect(pausePreviewCarousel(document)).toBe(false)
  })

  it('只認首頁五校裡的播放鈕，別處同名的鈕不碰', () => {
    document.body.innerHTML = `<button class="${PLAYBACK_CLASS}" aria-label="${CAROUSEL_PLAYING_LABEL}"></button><section id="campuses"></section>`
    const click = vi.fn()
    document.querySelector(`.${PLAYBACK_CLASS}`)!.addEventListener('click', click)
    expect(pausePreviewCarousel(document)).toBe(false)
    expect(click).not.toHaveBeenCalled()
  })

  it('切到改的那一校時一起暫停；已經是那一校（不用切）也要暫停，免得框選捲進視窗後被輪播換走', () => {
    const { button } = board(true, 'yihua')
    expect(activatePreviewBlock(document, focus({ block: 'home-campuses', campusKey: 'yihua' }))).toBe(false)
    expect(button.getAttribute('aria-label')).toBe(PAUSED_LABEL)
    const second = board(true, 'yihua')
    const tab = vi.fn()
    document.getElementById('campus-tab-minghua')!.addEventListener('click', tab)
    expect(activatePreviewBlock(document, focus({ block: 'home-campuses', campusKey: 'minghua' }))).toBe(true)
    expect(tab).toHaveBeenCalledOnce()
    expect(second.button.getAttribute('aria-label')).toBe(PAUSED_LABEL)
  })

  it('改的是五校區塊本身（沒指定校）也暫停；其他區塊不碰輪播', () => {
    const { button, toggled } = board(true)
    expect(activatePreviewBlock(document, focus({ block: 'home-campuses', campusKey: null }))).toBe(false)
    expect(button.getAttribute('aria-label')).toBe(PAUSED_LABEL)
    const other = board(true)
    expect(activatePreviewBlock(document, focus({ block: 'site-footer', campusKey: 'minghua' }))).toBe(false)
    expect(activatePreviewBlock(document, focus({ block: 'home-news' }))).toBe(false)
    expect(other.toggled).not.toHaveBeenCalled()
    expect(toggled).toHaveBeenCalledOnce()
  })

  it('和官網五校元件的標記對得上（改了 CampusBoard.vue 的播放鈕或分頁，這裡要跟著改）', () => {
    const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../app/components/CampusBoard.vue'), 'utf8')
    expect(source).toContain('id="campuses"')
    expect(source).toMatch(new RegExp(`class="${PLAYBACK_CLASS}[ "]`))
    expect(source).toContain(`:aria-label="canAuto ? '${CAROUSEL_PLAYING_LABEL}' : '${PAUSED_LABEL}'"`)
    expect(source).toContain(':id="`campus-tab-${campus.key}`"')
    expect(source).toContain(':aria-selected="i === index"')
  })
})

describe('和官網環境頁的標記對得上（改了 EnvironmentContent.vue 的分頁或章節，這裡要跟著改）', () => {
  it('第四章是 section.renv-tour，分頁按鈕 id 是 tour-tab-、選中狀態寫在 aria-selected', () => {
    const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../app/components/EnvironmentContent.vue'), 'utf8')
    expect(source).toMatch(/<section[^>]*class="renv-section renv-tour"/)
    expect(source).toContain(':id="`tour-tab-${tour.campus.key}`"')
    expect(source).toContain(':aria-selected="tour.campus.key === activeKey"')
  })
})

describe('highlightPreview', () => {
  function stubView(scrollY = 0, innerHeight = 800) {
    const scrollTo = vi.fn()
    vi.spyOn(window, 'scrollTo').mockImplementation(scrollTo as never)
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true })
    Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true })
    return scrollTo
  }

  it('找到文字框那一格；找不到框整塊；只留一個框', () => {
    document.body.innerHTML = '<footer class="footer"><p>舊標語</p><p>新標語</p></footer>'
    stubView()
    expect(highlightPreview(document, focus({ probe: '新標語' }), { isRendered: rendered })).toBe('text')
    expect(document.querySelectorAll(`.${PREVIEW_HIT_CLASS}`)).toHaveLength(1)
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)!.textContent).toBe('新標語')
    expect(highlightPreview(document, focus({ probe: '沒有這段' }), { isRendered: rendered })).toBe('block')
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)!.tagName).toBe('FOOTER')
    expect(document.querySelectorAll(`.${PREVIEW_HIT_CLASS}`)).toHaveLength(1)
  })

  it('mark=false 或整頁區塊找不到文字：不框', () => {
    document.body.innerHTML = '<main id="main"><p>入學流程</p></main><footer class="footer"><p>標語</p></footer>'
    stubView()
    expect(highlightPreview(document, focus({ mark: false, probe: '標語' }), { isRendered: rendered })).toBe('none')
    expect(highlightPreview(document, focus({ block: 'page-top', probe: '沒有這段' }), { isRendered: rendered })).toBe('none')
    expect(highlightPreview(document, focus({ block: 'page-top', probe: '入學流程' }), { isRendered: rendered })).toBe('text')
    expect(highlightPreview(document, focus({ block: 'visit-booking' }), { isRendered: rendered })).toBe('none')
  })

  it('關於頁家長怎麼說（#voices）：框整塊；這一校沒有影片、整章不存在時回 none，不丟錯、不框', () => {
    document.body.innerHTML = '<main id="main"><section id="voices"><q>老師把孩子放第一</q></section></main>'
    stubView()
    expect(highlightPreview(document, focus({ block: 'about-voices' }), { isRendered: rendered })).toBe('block')
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)!.id).toBe('voices')
    expect(highlightPreview(document, focus({ block: 'about-voices', probe: '老師把孩子放第一' }), { isRendered: rendered })).toBe('text')
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)!.tagName).toBe('Q')

    document.body.innerHTML = '<main id="main"><section id="story"><p>一路走來</p></section></main>'
    expect(() => highlightPreview(document, focus({ block: 'about-voices' }), { isRendered: rendered })).not.toThrow()
    expect(highlightPreview(document, focus({ block: 'about-voices' }), { isRendered: rendered })).toBe('none')
    expect(highlightPreview(document, focus({ block: 'about-voices', probe: '老師把孩子放第一' }), { isRendered: rendered })).toBe('none')
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)).toBeNull()
  })

  it('整頁區塊（page-top）：文字只落在 #main 本身（沒有更深的元素）時不框整個 #main、不回報 text', () => {
    // 'ab' 跨兩個子元素，沒有任何一個子元素單獨含有 → 最深只到 #main。
    document.body.innerHTML = '<main id="main"><span>a</span><span>b</span></main>'
    stubView()
    expect(highlightPreview(document, focus({ block: 'page-top', probe: 'ab' }), { isRendered: rendered })).toBe('none')
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)).toBeNull()
    // 一般區塊（outline: true）命中自己時照舊：是 text，框那一塊。
    document.body.innerHTML = '<footer class="footer"><span>a</span><span>b</span></footer>'
    expect(highlightPreview(document, focus({ block: 'site-footer', probe: 'ab' }), { isRendered: rendered })).toBe('text')
    expect(document.querySelector(`.${PREVIEW_HIT_CLASS}`)!.tagName).toBe('FOOTER')
  })

  it('只捲預覽頁自己的視窗（scrollTo），不用 scrollIntoView（會連外層後台頁一起捲）', () => {
    document.body.innerHTML = '<footer class="footer"><p>新標語</p></footer>'
    const scrollTo = stubView(100, 800)
    const intoView = vi.fn()
    Element.prototype.scrollIntoView = intoView
    const p = document.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue({ top: 1200, bottom: 1230, height: 30, left: 0, right: 0, width: 0, x: 0, y: 1200, toJSON: () => ({}) } as DOMRect)
    revealInFrame(document, p, 'center', true)
    expect(intoView).not.toHaveBeenCalled()
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 1200 - 385, behavior: 'auto' })
  })

  it('框選一格時的捲動：減少動態用 auto，否則 smooth', () => {
    document.body.innerHTML = '<footer class="footer"><p>新標語</p></footer>'
    const scrollTo = stubView(0, 800)
    vi.spyOn(document.querySelector('p')!, 'getBoundingClientRect').mockReturnValue({ top: 1500, bottom: 1530, height: 30, left: 0, right: 0, width: 0, x: 0, y: 1500, toJSON: () => ({}) } as DOMRect)
    expect(highlightPreview(document, focus({ probe: '新標語' }), { isRendered: rendered, reduceMotion: true })).toBe('text')
    expect(highlightPreview(document, focus({ probe: '新標語' }), { isRendered: rendered })).toBe('text')
    expect(scrollTo.mock.calls.map(([options]) => options.behavior)).toEqual(['auto', 'smooth'])
  })

  it('沒指定減少動態時看系統設定：開了就 auto、沒開才 smooth；指定的優先', () => {
    document.body.innerHTML = '<footer class="footer"><p>新標語</p></footer>'
    const p = document.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue({ top: 1500, bottom: 1530, height: 30, left: 0, right: 0, width: 0, x: 0, y: 1500, toJSON: () => ({}) } as DOMRect)
    const scrollTo = stubView(0, 800)
    const matchMedia = vi.spyOn(window, 'matchMedia')
    matchMedia.mockImplementation(((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' })) as never)
    revealInFrame(document, p, 'center')
    matchMedia.mockImplementation((() => ({ matches: false })) as never)
    revealInFrame(document, p, 'center')
    revealInFrame(document, p, 'center', true)
    expect(scrollTo.mock.calls.map(([options]) => options.behavior)).toEqual(['auto', 'smooth', 'auto'])
    // 視窗沒有 matchMedia（脫離的文件）也不丟錯。
    const own = { innerHeight: 800, scrollY: 0, scrollTo: vi.fn() }
    expect(() => revealInFrame({ defaultView: own } as unknown as Document, p, 'center')).not.toThrow()
    expect(own.scrollTo).toHaveBeenCalledWith({ top: 1500 - 385, behavior: 'smooth' })
  })

  it('只動這份文件自己的視窗，不碰 window 與外層頁；也不搶焦點', () => {
    document.body.innerHTML = '<footer class="footer"><input id="field"><p>新標語</p></footer>'
    const globalScroll = stubView()
    const own = { innerHeight: 800, scrollY: 0, scrollTo: vi.fn() }
    const frameDoc = { defaultView: own } as unknown as Document
    const p = document.querySelector('p')!
    const focused = vi.spyOn(HTMLElement.prototype, 'focus')
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue({ top: 1500, bottom: 1530, height: 30, left: 0, right: 0, width: 0, x: 0, y: 1500, toJSON: () => ({}) } as DOMRect)
    revealInFrame(frameDoc, p, 'center', false)
    expect(own.scrollTo).toHaveBeenCalledWith({ top: 1500 - 385, behavior: 'smooth' })
    expect(globalScroll).not.toHaveBeenCalled()
    highlightPreview(document, focus({ probe: '新標語' }), { isRendered: rendered })
    expect(focused).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(p)
  })

  it('沒有視窗（文件已脫離）時不丟錯', () => {
    document.body.innerHTML = '<footer class="footer"><p>新標語</p></footer>'
    expect(() => revealInFrame({ defaultView: null } as unknown as Document, document.querySelector('p')!, 'center', false)).not.toThrow()
  })

  it('已經看得到就不捲', () => {
    document.body.innerHTML = '<footer class="footer"><p>新標語</p></footer>'
    const scrollTo = stubView(0, 800)
    const p = document.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue({ top: 300, bottom: 330, height: 30, left: 0, right: 0, width: 0, x: 0, y: 300, toJSON: () => ({}) } as DOMRect)
    revealInFrame(document, p, 'center', false)
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

// 2026-10-07 fix round：預覽頁頁首固定在上方，高度手機約 78、桌機約 92；頂端留白改用實際量到的頁首高度，
// 目標本身固定／黏住（或在固定的頁首裡）就不捲。原本寫死 88：手機 78px 的頁首永遠被當成「看不到」，改一次捲一格。
describe('頂端留白用預覽頁頁首的實際高度', () => {
  const rect = (top: number, bottom: number) =>
    ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

  /** 假的版面：happy-dom 量不到，由測試指定每個元素的 position 與 rect。 */
  function layout(positions: Record<string, string>, scrollY = 100, innerHeight = 800) {
    const scrollTo = vi.fn()
    vi.spyOn(window, 'scrollTo').mockImplementation(scrollTo as never)
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true })
    Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true })
    vi.spyOn(window, 'getComputedStyle').mockImplementation(((el: Element) => ({
      position: positions[el.tagName.toLowerCase()] ?? positions[`.${el.className}`] ?? 'static'
    })) as never)
    return scrollTo
  }

  it('頁首固定、手機高 78：位移用 78（不是 88）', () => {
    document.body.innerHTML = '<header class="header"></header><main id="main"><p>內文</p></main>'
    const scrollTo = layout({ header: 'fixed' })
    vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, 78))
    expect(previewTopInset(document)).toBe(78)
    const p = document.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(1200, 1230))
    revealInFrame(document, p, 'start', true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 1200 - 78, behavior: 'auto' })
    // 置中時頂端留白也取實際高度（比垂直置中的位置小時才用得到）：框很高的元素。
    scrollTo.mockClear()
    const tall = document.createElement('section')
    document.querySelector('main')!.appendChild(tall)
    vi.spyOn(tall, 'getBoundingClientRect').mockReturnValue(rect(1200, 1900))
    revealInFrame(document, tall, 'center', true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 1200 - 78, behavior: 'auto' })
  })

  it('桌機頁首高 92：位移用 92；已經在頁首底下看得到的不捲', () => {
    document.body.innerHTML = '<header class="header"></header><main id="main"><p>內文</p></main>'
    const scrollTo = layout({ header: 'sticky' })
    vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, 92))
    const p = document.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(1200, 1230))
    revealInFrame(document, p, 'start', true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 1200 - 92, behavior: 'auto' })
    scrollTo.mockClear()
    // 整塊（30px）完整在頁首 78 底下：用實際高度 78 算看得到，不捲；寫死 88 的話頂端 80 會被當成被頁首蓋住。
    document.body.innerHTML = '<header class="header"></header><main id="main"><p>內文</p></main>'
    vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, 78))
    const q = document.querySelector('p')!
    vi.spyOn(q, 'getBoundingClientRect').mockReturnValue(rect(80, 110))
    revealInFrame(document, q, 'start', true)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  // 2026-10-07 最終審查 I2：框整塊（start）的「看得到」門檻 = 看得到的高度 ≥ min(區塊高, (視窗高 − 頁首高) ÷ 2)。
  // 原本只要露 1px 就算看得到，手機預覽打開「關於常春藤」時 .home-belief 只露 21px、停在首屏。
  describe('框整塊的看得到門檻', () => {
    const setup = (header = 78) => {
      document.body.innerHTML = '<header class="header"></header><main id="main"><section class="home-belief"></section></main>'
      const scrollTo = layout({ header: 'fixed' }, 0, 629)
      vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, header))
      return { scrollTo, block: document.querySelector('.home-belief')! }
    }

    it('只露 21px（手機預覽剛連上「關於常春藤」）：要捲到頁首底下', () => {
      const { scrollTo, block } = setup()
      vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(rect(608, 1400))
      revealInFrame(document, block, 'start', true)
      expect(scrollTo).toHaveBeenCalledWith({ top: 0 + 608 - 78, behavior: 'auto' })
    })

    it('露出的高度到可用視窗的一半（(629 − 78) ÷ 2 = 275.5）才算看得到；差 1px 就捲', () => {
      const { scrollTo, block } = setup()
      const blockRect = vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(rect(353, 1400))
      revealInFrame(document, block, 'start', true)
      expect(scrollTo).not.toHaveBeenCalled()
      blockRect.mockReturnValue(rect(354, 1400))
      revealInFrame(document, block, 'start', true)
      expect(scrollTo).toHaveBeenCalledTimes(1)
    })

    it('比視窗高的區塊捲到頁首底下之後仍算看得到：連續打字不會來回跳；小區塊整塊在視窗裡也不捲', () => {
      const { scrollTo, block } = setup()
      const blockRect = vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(rect(78, 1400))
      revealInFrame(document, block, 'start', true)
      // 使用者自己又往下捲了一段（頂端已經在頁首之上）：視窗裡還是整片區塊。
      blockRect.mockReturnValue(rect(-300, 1100))
      revealInFrame(document, block, 'start', true)
      // 區塊比一半可用視窗矮：整塊露出就算。
      blockRect.mockReturnValue(rect(300, 400))
      revealInFrame(document, block, 'start', true)
      expect(scrollTo).not.toHaveBeenCalled()
    })

    it('區塊在視窗上方或下方完全看不到、或只有底緣在頁首底下一點點：都捲', () => {
      const { scrollTo, block } = setup()
      const blockRect = vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(rect(-900, -100))
      revealInFrame(document, block, 'start', true)
      blockRect.mockReturnValue(rect(-700, 84))
      revealInFrame(document, block, 'start', true)
      blockRect.mockReturnValue(rect(700, 1100))
      revealInFrame(document, block, 'start', true)
      expect(scrollTo).toHaveBeenCalledTimes(3)
    })
  })

  it('目標在固定的頁首裡（或本身是 fixed）：不捲，但照樣框起來並回報', () => {
    document.body.innerHTML = '<header class="header"><a class="phone">07-392-8366</a></header><main id="main"></main>'
    const scrollTo = layout({ header: 'fixed' })
    const header = document.querySelector('header')!
    const phone = document.querySelector('a')!
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(0, 78))
    vi.spyOn(phone, 'getBoundingClientRect').mockReturnValue(rect(10, 40))
    revealInFrame(document, phone, 'start', true)
    revealInFrame(document, phone, 'center', true)
    revealInFrame(document, header, 'start', true)
    expect(scrollTo).not.toHaveBeenCalled()
    // 經過 highlightPreview：整塊與文字都框得到，只是不捲。
    expect(highlightPreview(document, focus({ block: 'site-header', probe: null }), { isRendered: rendered })).toBe('block')
    expect(header.classList.contains(PREVIEW_HIT_CLASS)).toBe(true)
    expect(highlightPreview(document, focus({ block: 'site-header', probe: '07-392-8366' }), { isRendered: rendered })).toBe('text')
    expect(phone.classList.contains(PREVIEW_HIT_CLASS)).toBe(true)
    expect(scrollTo).not.toHaveBeenCalled()
    // 本身是 fixed 的元素（頁首以外）也一樣。
    document.body.innerHTML = '<header class="header"></header><div class="pinned"></div>'
    const pinnedScroll = layout({ header: 'fixed', '.pinned': 'fixed' })
    const pinned = document.querySelector('.pinned')!
    vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, 78))
    vi.spyOn(pinned, 'getBoundingClientRect').mockReturnValue(rect(0, 30))
    revealInFrame(document, pinned, 'start', true)
    expect(pinnedScroll).not.toHaveBeenCalled()
  })

  it('sticky 的區塊根（動態開啟時的 .home-belief、.day-experience、.studio-hero）不算釘住：還沒黏住時照常捲過去，黏住且看得到時才不捲', () => {
    document.body.innerHTML = '<header class="header"></header><main id="main"><section class="day-experience"><p>孩子的一天</p></section></main>'
    const scrollTo = layout({ header: 'fixed', '.day-experience': 'sticky' })
    vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, 78))
    const block = document.querySelector('.day-experience')!
    const text = document.querySelector('p')!
    // 還沒捲到它的 reveal 容器：sticky 元素在文件流裡的位置離視窗很遠，要捲過去（開頭對齊頁首底下）。
    const blockRect = vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(rect(2400, 3300))
    revealInFrame(document, block, 'start', true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 2400 - 78, behavior: 'auto' })
    // 框的是它裡面的文字：一樣照常捲（置中）。
    scrollTo.mockClear()
    vi.spyOn(text, 'getBoundingClientRect').mockReturnValue(rect(2600, 2630))
    revealInFrame(document, text, 'center', true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 2600 - 385, behavior: 'auto' })
    // 黏住（stuck）時 rect 就在視窗裡、頁首底下：看得到，不捲。
    scrollTo.mockClear()
    blockRect.mockReturnValue(rect(78, 878))
    revealInFrame(document, block, 'start', true)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('頁首不是固定的、找不到頁首、量出來不合理：退回 88，一般元素照常捲', () => {
    const p = () => document.querySelector('p')!
    // 頁首沒有固定：它會跟著捲走，高度不是永久的留白。
    document.body.innerHTML = '<header class="header"></header><main id="main"><p>內文</p></main>'
    let scrollTo = layout({ header: 'static' })
    vi.spyOn(document.querySelector('header')!, 'getBoundingClientRect').mockReturnValue(rect(0, 60))
    expect(previewTopInset(document)).toBe(88)
    vi.spyOn(p(), 'getBoundingClientRect').mockReturnValue(rect(1200, 1230))
    revealInFrame(document, p(), 'start', true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 1200 - 88, behavior: 'auto' })
    // 沒有頁首（例如整頁都沒畫出頁首）。
    document.body.innerHTML = '<main id="main"><p>內文</p></main>'
    scrollTo = layout({})
    expect(previewTopInset(document)).toBe(88)
    // 手機選單展開時頁首蓋滿視窗（高 > 視窗一半）、或量到 0／NaN：不當成頁首高度。
    document.body.innerHTML = '<header class="header"></header>'
    layout({ header: 'fixed' })
    const header = document.querySelector('header')!
    const measure = vi.spyOn(header, 'getBoundingClientRect')
    for (const bottom of [800, 401, 0, -5, Number.NaN]) {
      measure.mockReturnValue(rect(0, bottom))
      expect(previewTopInset(document)).toBe(88)
    }
    measure.mockReturnValue(rect(0, 400))
    expect(previewTopInset(document)).toBe(400)
  })

  it('脫離的文件（沒有 querySelector、getComputedStyle）不丟錯，退回 88', () => {
    document.body.innerHTML = '<main id="main"><p>內文</p></main>'
    const own = { innerHeight: 800, scrollY: 0, scrollTo: vi.fn() }
    const frameDoc = { defaultView: own } as unknown as Document
    expect(previewTopInset(frameDoc)).toBe(88)
    const p = document.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(1200, 1230))
    expect(() => revealInFrame(frameDoc, p, 'start', true)).not.toThrow()
    expect(own.scrollTo).toHaveBeenCalledWith({ top: 1200 - 88, behavior: 'auto' })
  })
})

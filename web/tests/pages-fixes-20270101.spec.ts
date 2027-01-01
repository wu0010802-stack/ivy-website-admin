// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderToString } from '@vue/server-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, createSSRApp, defineComponent, h, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, reactive, ref, shallowRef, watch, type App, type Component } from 'vue'
import fixture from '../server/data/site-fixture.json'
import type { SiteContent } from '../app/types/site-content'
import { typeBirthNumber } from '../app/utils/admission-classes'
import { campusVisitCta, resolveBookingAction } from '../app/utils/booking-action'
import { previewFrameSrc, previewNewsQuery } from '../app/utils/draft-preview'
import { telHref } from '../app/utils/tel-href'

// 2027-01-01 全站查錯後的內容頁修正。
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const site = fixture as unknown as SiteContent
for (const [name, value] of Object.entries({ computed, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, ref, shallowRef, watch })) vi.stubGlobal(name, value)

let app: App | null = null
let host: HTMLElement
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => { app?.unmount(); app = null; document.body.innerHTML = ''; vi.restoreAllMocks() })

const NuxtLink = defineComponent({ props: ['to'], setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : '' }, slots.default?.()) })

describe('電話連結（utils/tel-href.ts）', () => {
  it.each([
    ['07-375-7081', 'tel:073757081'],
    ['(07) 375-7081', 'tel:073757081'],
    ['０７－３７５－７０８１', 'tel:073757081'],
    ['+886 7 375 7081', 'tel:+88673757081'],
    ['07-375-7081 轉 12', 'tel:073757081,12'],
    ['07-375-7081 分機１２', 'tel:073757081,12'],
    ['07-375-7081(分機 12)', 'tel:073757081,12'],
    ['07-375-7081#12', 'tel:073757081,12'],
    ['請洽 07-375-7081', 'tel:073757081'],
    ['07-375-7081、0912-000-000', 'tel:073757081'],
    ['07-375-7081 0912-000-000', 'tel:073757081'],
    ['07-375-7081\n07-375-7082', 'tel:073757081'],
    ['07-375-7081 (12)', 'tel:073757081'],
    ['0912 000 000', 'tel:0912000000'],
    ['02 2345 6789', 'tel:0223456789'],
    ['+886-(0)7-375-7081', 'tel:+88673757081'],
    ['請洽園所', undefined],
    ['分機 12', undefined],
    ['', undefined],
    [null, undefined]
  ])('%s → %s', (phone, href) => {
    expect(telHref(phone)).toBe(href)
  })

  it('來電預約：連結只留數字、畫面照後台填的原字；填的不是號碼就改用五校介紹的電話', () => {
    const campus = { key: 'renwu', name: '仁武校', phone: '07-375-7081' }
    const config = (phone: string) => resolveBookingAction('renwu', { mode: 'phone', version: 1, phone })
    expect(config('07-375-7081 轉 12')).toMatchObject({ href: 'tel:073757081,12', phone: '07-375-7081 轉 12' })
    expect(campusVisitCta(campus, config('07-375-7081 轉 12'))).toMatchObject({ href: 'tel:073757081,12', phone: '07-375-7081 轉 12' })
    expect(config('請洽園所').href).toBeNull()
    expect(campusVisitCta(campus, config('請洽園所'))).toMatchObject({ href: 'tel:073757081', phone: '07-375-7081' })
    expect(campusVisitCta({ ...campus, phone: '請洽園所' }, config('請洽園所')).kind).toBe('visit')
  })

  it('全站沒有自己組 tel: 的地方', () => {
    for (const file of ['components/SiteHeader.vue', 'components/SiteFooter.vue', 'components/CampusBoard.vue', 'components/VisitForm.vue', 'components/AboutContent.vue', 'components/AdmissionContent.vue', 'components/AnniversaryContent.vue', 'pages/visit/manage.vue', 'error.vue', 'utils/booking-action.ts']) {
      expect(read(`../app/${file}`), file).not.toMatch(/`tel:\$\{/)
      expect(read(`../app/${file}`), file).toContain('telHref(')
    }
  })
})

describe('入學頁的生日、勾選與問答（AdmissionContent.vue）', () => {
  async function create(ssr: boolean) {
    const { default: Content } = await import('../app/components/AdmissionContent.vue')
    const a = (ssr ? createSSRApp : createApp)({ render: () => h(Content as Component, { admission: site.admission, campuses: site.campuses }) })
    a.component('NuxtLink', NuxtLink)
    a.component('PassportStamp', defineComponent({ props: ['text'], render() { return h('i', { class: 'stamp' }, this.text) } }))
    a.component('ResponsivePicture', defineComponent({ render: () => h('img') }))
    return a
  }
  const select = (part: string) => host.querySelector<HTMLSelectElement>(`#birthday-${part}`)!
  const type = async (part: string, text: string) => {
    for (const key of text) { select(part).dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true })); await nextTick() }
  }

  it('程式接手前選好的生日、勾的必備品、開合的問答都留著，接手時也沒有對不起來的警告', async () => {
    host.innerHTML = await renderToString(await create(true))
    const year = [...select('year').options].map((option) => Number(option.value)).filter(Boolean)[5]!
    select('year').value = String(year)
    select('month').value = '5'
    select('day').value = '10'
    const box = host.querySelector<HTMLInputElement>('.ap-bring input')!
    box.checked = true
    const folds = [...host.querySelectorAll<HTMLDetailsElement>('.ap-faq details')]
    const before = folds.map((details) => details.open)
    folds.forEach((details) => { details.open = !details.open })
    app = await create(true)
    const warn = vi.fn()
    app.config.warnHandler = warn
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    app.mount(host)
    await nextTick()
    await nextTick()
    expect([select('year').value, select('month').value, select('day').value]).toEqual([String(year), '5', '10'])
    expect(host.querySelector('.ap-answer')!.classList.contains('empty')).toBe(false)
    expect(box.checked).toBe(true)
    expect(host.querySelector('.ap-bring .stamp')?.textContent).toBe('已備')
    expect(folds.map((details) => details.open)).toEqual(before.map((open) => !open))
    // 問答的 open 是家長自己改的，開發版會提醒屬性不同；節點與文字不能對不起來
    expect([...warn.mock.calls, ...error.mock.calls].map(([message]) => String(message).slice(0, 80)).filter((message) => /Hydration (node|children|text)/.test(message))).toEqual([])
  })

  it('什麼都沒動就接手：三格空白、沒有答案，問答維持預設', async () => {
    host.innerHTML = await renderToString(await create(true))
    // 正式建置的 HTML 會在「年／月／日」標 selected，測試編譯的版本沒有，這裡補上
    for (const part of ['year', 'month', 'day']) select(part).selectedIndex = 0
    const before = [...host.querySelectorAll<HTMLDetailsElement>('.ap-faq details')].map((details) => details.open)
    app = await create(true)
    app.mount(host)
    await nextTick()
    expect(host.querySelector('.ap-answer')!.classList.contains('empty')).toBe(true)
    expect([...host.querySelectorAll<HTMLDetailsElement>('.ap-faq details')].map((details) => details.open)).toEqual(before)
  })

  it('鍵盤打數字：民國年、西元年、月、日都選得到，包含重複的數字', async () => {
    app = await create(false)
    app.config.warnHandler = () => {}
    app.mount(host)
    await nextTick()
    // 年份清單每年往後移，用清單裡的年份測，另外固定測純函式的 111
    for (const year of [...select('year').options].map((option) => Number(option.value)).filter(Boolean)) {
      await type('year', String(year - 1911))
      expect(select('year').value).toBe(String(year))
      select('month').dispatchEvent(new KeyboardEvent('keydown', { key: '1', cancelable: true }))
      await type('year', String(year))
      expect(select('year').value).toBe(String(year))
      select('month').dispatchEvent(new KeyboardEvent('keydown', { key: '1', cancelable: true }))
    }
    await type('month', '2')
    await type('day', '1')
    await type('month', '11')
    expect(select('month').value).toBe('11')
    await type('day', '22')
    expect(select('day').value).toBe('22')
    const other = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true })
    select('day').dispatchEvent(other)
    expect(other.defaultPrevented).toBe(false)
  })

  it('打到一半不先跳年份；接不下去就從這個字重來；月份補 0 也認得', () => {
    const years = [2023, 2022, 2021].map((value) => ({ value, keys: [String(value - 1911), String(value)] }))
    const months = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, keys: [String(i + 1), String(i + 1).padStart(2, '0')] }))
    const run = (options: typeof years, text: string) => [...text].reduce((state, digit) => typeBirthNumber(state.typed, digit, options), { typed: '', value: null as number | null })
    expect(run(years, '11')).toEqual({ typed: '11', value: null })
    expect(run(years, '111').value).toBe(2022)
    expect(run(years, '2022').value).toBe(2022)
    expect(run(years, '111112').value).toBe(2023)
    expect(run(months, '11').value).toBe(11)
    expect(run(months, '05').value).toBe(5)
    expect(run(months, '19').value).toBe(9)
  })
})

describe('年齡說明寫明 9 月 1 日當天算在內', () => {
  it('入學頁與特色教學頁同一種寫法', () => {
    for (const file of ['AdmissionContent', 'CurriculumContent']) {
      const source = read(`../app/components/${file}.vue`)
      expect(source).toContain('當年 9 月 1 日（含）以前滿')
      expect(source).not.toContain('9 月 1 日前滿')
    }
  })
})

describe('列印與對比（版面另用瀏覽器輸出 PDF 看）', () => {
  const printRules = (file: string) => read(`../app/assets/css/${file}.css`).split('@media print').slice(1).join('')
  it('還沒捲到的內容在列印時都顯示，固定的頁首不印', () => {
    expect(printRules('curriculum')).toMatch(/\[data-reveal\]:not\(\.is-in\) \{ opacity: 1; transform: none; \}/)
    expect(printRules('curriculum')).toContain('.cur-frame.has-mask { --bloom: 468%; transition: none; }')
    expect(printRules('about')).toContain('.abh [data-rise=wait]{opacity:1;transform:none}')
    expect(printRules('about')).toContain('.abh [data-draw=wait] .abh-sketch-ink{clip-path:none}')
    expect(printRules('environment')).toContain('.renv-door .renv-ph')
    for (const [file, main] of [['curriculum', 'cur'], ['about', 'abh'], ['environment', 'renv']] as const) expect(printRules(file)).toMatch(new RegExp(`\\.header:has\\(~ main\\.${main}\\)\\)? ?\\{ ?display: ?none`))
  })

  it('環境頁六個切換圖形：未選的顏色對底色至少 3:1，強制色彩看得到', () => {
    const css = read('../app/assets/css/environment.css')
    expect(css).toMatch(/\.renv-sn i\{[^}]*background:rgb\(var\(--ink\) \/ \.55\)/)
    const forced = css.slice(css.indexOf('@media (forced-colors:active)'))
    expect(forced).toContain('.renv-sn i{forced-color-adjust:none;background:CanvasText}')
    expect(forced).toContain('.renv-sn[aria-current="true"] i{background:Highlight}')
  })

  it('預約頁的說明照後台的分行顯示', () => {
    const css = read('../app/assets/css/visit-booking.css')
    expect(css).toMatch(/\.visit-config-note \{[^}]*white-space:pre-line/)
    expect(css).toMatch(/\.visit-contact-step \.visit-status \{[^}]*white-space:pre-line/)
  })
})

describe('30 週年吹蠟燭的焦點（AnniversaryCake.vue）', () => {
  let opts: { onAllOut: () => void, onChange: (n: number) => void }
  const ctl = { setHold: vi.fn(), relightAll: vi.fn(), setReduce() {}, destroy() {}, startMic: async () => 'on', stopMic() {} }
  async function mount() {
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private cb: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.cb([{ isIntersecting: true }]) }
      disconnect() {}
    })
    vi.doMock('../app/utils/anniversary/cake', () => ({ mountCake: async (_el: unknown, o: typeof opts) => { opts = o; return ctl } }))
    vi.doMock('../app/utils/anniversary/sound', () => ({ birthdaySong() {}, stopSong() {} }))
    const { default: Cake } = await import('../app/components/AnniversaryCake.vue')
    app = createApp(Cake as Component, { colors: [] })
    app.component('AnniversarySoundToggle', defineComponent({ render: () => h('button', '開聲音') }))
    app.mount(host)
    await vi.waitFor(() => expect(blow().disabled).toBe(false))
  }
  const blow = () => host.querySelector<HTMLButtonElement>('.anni-blow')!
  const relight = () => host.querySelector<HTMLButtonElement>('.anni-relight')
  const key = (type: string, repeat = false) => {
    const event = new KeyboardEvent(type, { key: ' ', repeat, cancelable: true, bubbles: true })
    ;(document.activeElement ?? document.body).dispatchEvent(event)
    return event
  }

  it('按住空白鍵吹熄：還按著時按鍵一路攔住、焦點不掉；放開後移到「再點一次蠟燭」，再點燃後接回來', async () => {
    await mount()
    blow().focus()
    key('keydown')
    opts.onAllOut()
    await nextTick()
    expect(document.activeElement).toBe(blow())
    expect(blow().disabled).toBe(false)
    expect(blow().getAttribute('aria-disabled')).toBe('true')
    expect(key('keydown', true).defaultPrevented).toBe(true)
    key('keyup')
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(relight())
    relight()!.click()
    await nextTick()
    await nextTick()
    expect(relight()).toBeNull()
    expect(document.activeElement).toBe(blow())
  })

  it('吹熄時焦點在別處就不搶；全部吹熄後再按「按住吹氣」不會吹', async () => {
    await mount()
    const elsewhere = document.createElement('button')
    document.body.append(elsewhere)
    elsewhere.focus()
    opts.onAllOut()
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(elsewhere)
    ctl.setHold.mockClear()
    blow().dispatchEvent(new Event('pointerdown', { cancelable: true }))
    expect(ctl.setHold).not.toHaveBeenCalled()
  })

  it('麥克風按鈕旁說明聲音怎麼處理，並掛在按鈕的說明上', async () => {
    await mount()
    const mic = [...host.querySelectorAll('button')].find((button) => button.textContent === '用麥克風吹')!
    expect(document.getElementById(mic.getAttribute('aria-describedby')!)!.textContent).toBe('聲音只在您的手機或電腦上判斷，不會錄音或上傳。')
  })

  it('全部吹熄後「按住吹氣」看起來也是停用的', () => {
    expect(read('../app/components/AnniversaryCake.vue')).toContain(".anni-blow[aria-disabled='true'] { cursor: not-allowed; opacity: .5; }")
  })

  it('單欄時畫紙緊接在蠟筆後面，工具按鈕排到畫紙後面', () => {
    const css = read('../app/assets/css/anniversary.css')
    const narrow = css.slice(css.indexOf('@media (max-width: 900px)'), css.indexOf('@media (max-width: 760px)'))
    expect(narrow).toContain('.anni-draw-copy { display: contents; container-type: normal; }')
    expect(narrow).toContain('.anni-draw-tools, .anni-draw-note { order: 1; }')
  })
})

describe('草稿預覽的單篇消息與頁首', () => {
  it('消息連結換成同一份草稿的預覽，日期與寬度照留；其他連結不動', () => {
    const query = { page: 'home', date: '2026-10-01', viewport: 'desktop' }
    expect(previewNewsQuery('/news/yihua%3Aopen-day', '', query)).toMatchObject({ page: 'news', article: 'yihua:open-day', date: '2026-10-01', viewport: 'desktop' })
    expect(previewNewsQuery('/news', '?campus=yihua', { page: 'news', article: 'a' })).toMatchObject({ page: 'news', article: undefined, campus: 'yihua' })
    for (const path of ['/', '/visit', '/newsletter', '/preview']) expect(previewNewsQuery(path, '', query)).toBeNull()
    expect(new URL(previewFrameSrc({ page: 'news', article: 'yihua:a', viewport: 'mobile' }), 'https://x.test').searchParams.get('article')).toBe('yihua:a')
  })

  const query = reactive<Record<string, string | undefined>>({})
  const push = vi.fn(async (to: { query: Record<string, string | undefined> }) => {
    for (const k of Object.keys(query)) delete query[k]
    Object.assign(query, Object.fromEntries(Object.entries(to.query).filter(([, v]) => v !== undefined)))
  })
  async function mountPreview(start: Record<string, string>) {
    for (const k of Object.keys(query)) delete query[k]
    Object.assign(query, start)
    vi.stubGlobal('useRoute', () => ({ query }))
    vi.stubGlobal('useRouter', () => ({ replace: vi.fn(), push }))
    vi.stubGlobal('definePageMeta', () => {})
    vi.stubGlobal('useHead', () => {})
    vi.stubGlobal('onBeforeRouteLeave', () => {})
    vi.stubGlobal('useDraftPreview', async () => ({ authorized: true, campusKeys: [], render: () => ({ content: site, hiddenNews: [] }) }))
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { default: Preview } = await import('../app/pages/preview.vue')
    app = createApp(Preview as never)
    app.config.warnHandler = () => {}
    const list = defineComponent({ props: ['news'], render() { return h('main', { class: 'list' }, this.news.articles.map((a: { id: string }) => h('a', { href: `/news/${encodeURIComponent(a.id)}` }, a.id))) } })
    const article = defineComponent({ props: ['article'], render() { return h('main', { class: 'article' }, [this.article.title, h('a', { href: '/news' }, '回消息列表')]) } })
    app.component('NewsIndexContent', list)
    app.component('NewsArticleContent', article)
    for (const name of ['SiteHeader', 'SiteFooter']) app.component(name, defineComponent({ render: () => h('div') }))
    app.component('NuxtLink', NuxtLink)
    app.mount(host)
    await vi.waitFor(() => expect(host.querySelector('main:not(.preview-notice)')).not.toBeNull())
  }
  const click = async (selector: string) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    host.querySelector(selector)!.dispatchEvent(event)
    await nextTick()
    await nextTick()
    return event
  }

  it('點一則看到那一則的草稿、不離開預覽；回列表也留在預覽', async () => {
    await mountPreview({ page: 'news', date: '2026-10-01' })
    expect((await click('.list a')).defaultPrevented).toBe(true)
    expect(host.querySelector('.article')!.textContent).toContain(site.news.articles[0]!.title)
    expect(query).toMatchObject({ page: 'news', date: '2026-10-01', article: site.news.articles[0]!.id })
    await click('.article a')
    expect(host.querySelector('.list')).not.toBeNull()
  })

  it('那一天不會顯示的消息寫明原因，不是空白', async () => {
    await mountPreview({ page: 'news', article: 'nope' })
    expect(host.querySelector('#main')!.textContent).toContain('不會顯示這則消息')
  })

  it('頁首讓到預覽列底下，環境頁的舞台一起讓', () => {
    const source = read('../app/pages/preview.vue')
    expect(source).toMatch(/\.preview-shell :deep\(\.header\) \{\s*top: var\(--preview-banner\);/)
    expect(source).toContain('--renv-hh: calc(93px + var(--preview-banner));')
    const css = read('../app/assets/css/environment.css')
    for (const height of ['93px', '81px', '79px']) expect(css).toContain(`--renv-hh:${height}`)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, type LocationQueryRaw } from 'vue-router'
import { createPinia } from 'pinia'
import { api } from '../api/client'
import type { Role } from '../api/types'
import { useAuthStore } from '../stores/auth'
import AnalyticsView from '../views/AnalyticsView.vue'
import { ANALYTICS_SECTIONS, STATS_START } from '../components/analytics/filters'
import { useAnalyticsResource } from '../components/analytics/requests'
import { testUser } from './fixtures'

// 成效統計：分成幾類（2026-11-12；2026-12-23 第一類改成總覽）、整頁共用一組期間與裝置，三個選擇都寫在網址。
// 各面板自己讀資料（analyticsOverview、engagement、traffic、analyticsMore…），這裡換成只顯示收到的 props 的替身。
const wrappers: VueWrapper[] = []
afterEach(() => { while (wrappers.length) wrappers.pop()!.unmount() })

/** 替身：畫出代號與收到的 props；給 title 就連那張表的標題一起畫（目次、深連結要找得到）。 */
const stub = (name: string, code: string, title = '') => defineComponent({
  name,
  props: { days: Number, active: { type: Boolean, default: undefined }, device: String, view: String, deviceFiltered: { type: Boolean, default: undefined }, range: Object, periodLabel: String, refreshToken: Number },
  emits: ['updating'],
  setup: (props) => () => h('section', {
    class: 'panel',
    'data-stub': code,
    'data-days': props.days,
    'data-active': props.active === undefined ? undefined : String(props.active),
    'data-device': props.device,
    'data-view': props.view,
    'data-device-filtered': props.deviceFiltered === undefined ? undefined : String(props.deviceFiltered),
    'data-from': (props.range as { from: string } | undefined)?.from,
    'data-period': props.periodLabel,
    'data-token': props.refreshToken,
  }, title ? [h('h2', { id: title }, title)] : []),
})
const STUBS = {
  OverviewPanel: stub('OverviewPanel', 'overview'),
  ContentInterestPanel: stub('ContentInterestPanel', 'interest', 'interest-sources-title'),
  SearchInsightsPanel: stub('SearchInsightsPanel', 'search'),
  BusinessProfilePanel: stub('BusinessProfilePanel', 'gbp'),
  LineInsightsPanel: stub('LineInsightsPanel', 'line'),
  BookingAttributionPanel: stub('BookingAttributionPanel', 'attribution'),
  ContactHoursPanel: stub('ContactHoursPanel', 'contact-hours'),
  MonthlyPanel: stub('MonthlyPanel', 'monthly'),
  SiteSummary: stub('SiteSummary', 'site-summary'),
  SpeedPanel: stub('SpeedPanel', 'speed', 'speed-title'),
  CruxPanel: stub('CruxPanel', 'crux'),
  NotFoundPanel: stub('NotFoundPanel', 'not-found', 'not-found-title'),
  CrawlerPanel: stub('CrawlerPanel', 'crawlers'),
  StatsHealthBanner: stub('StatsHealthBanner', 'health'),
}

async function mountView(query: LocationQueryRaw = {}, role: Role = 'super_admin', { hash = '', stubs = {} as Record<string, unknown> } = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/analytics', component: AnalyticsView }] })
  await router.push({ path: '/analytics', query, hash })
  await router.isReady()
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser(role, { campus_keys: role === 'super_admin' ? [] : ['yihua'] })
  const wrapper = mount(AnalyticsView, { attachTo: document.body, global: { plugins: [router, ElementPlus, pinia], stubs: { ...STUBS, ...stubs } as never } })
  wrappers.push(wrapper)
  await flushPromises()
  const panel = (code: string) => wrapper.find(`[data-stub="${code}"]`)
  const shown = (code: string) => panel(code).exists() && panel(code).isVisible()
  const tabs = () => wrapper.findAll('.status-tab')
  const pressed = () => tabs().filter((tab) => tab.attributes('aria-pressed') === 'true').map((tab) => tab.text())
  const open = async (label: string) => {
    await tabs().find((tab) => tab.text() === label)!.trigger('click')
    await flushPromises()
  }
  const status = () => wrapper.get('.analytics__bar [role="status"]').text()
  return { wrapper, router, panel, shown, tabs, pressed, open, status }
}

describe('成效統計的分類與條件', () => {
  it('六類寫成家長會問的問題；打開先看總覽、近 28 天', async () => {
    const { wrapper, panel, shown, tabs, pressed } = await mountView()
    expect(tabs().map((tab) => tab.text())).toEqual(['總覽', '看了什麼', '怎麼來、怎麼逛', '走到預約', '每月比較', '網站狀況'])
    expect(pressed()).toEqual(['總覽'])
    expect(wrapper.get('.status-tabs').attributes('role')).toBe('group')
    expect(shown('overview')).toBe(true)
    expect(panel('overview').attributes('data-days')).toBe('28')
    expect(wrapper.get('.el-radio-button.is-active').text()).toBe('近 28 天')
    // 總覽是全部裝置的數字，不放裝置選單。
    expect(wrapper.find('[data-test="analytics-device"]').exists()).toBe(false)
    expect(shown('health')).toBe(true)
  })

  // 2026-12-23：原本打開頁面就把五類、三十幾張表全部畫出來；現在第一次切到才掛上，之後留著，切回來不用再等。
  it('其他分類第一次打開才掛上，之後留著只切換顯示', async () => {
    const { panel, shown, open } = await mountView()
    for (const code of ['interest', 'search', 'contact-hours', 'monthly', 'speed', 'not-found']) expect(panel(code).exists(), code).toBe(false)
    await open('網站狀況')
    expect(['site-summary', 'speed', 'crux', 'not-found', 'crawlers'].filter(shown)).toHaveLength(5)
    expect(shown('overview')).toBe(false)
    await open('總覽')
    expect(shown('overview')).toBe(true)
    expect(panel('speed').exists()).toBe(true)
    expect(shown('speed')).toBe(false)
    expect(panel('speed').attributes('data-active')).toBe('false')
  })

  it('每一類放哪些面板', async () => {
    const where: Record<string, string[]> = {
      content: ['interest'], journey: ['interest', 'search', 'gbp', 'line'], convert: ['interest', 'attribution', 'contact-hours'],
      monthly: ['monthly'], site: ['site-summary', 'speed', 'crux', 'not-found', 'crawlers'],
    }
    const all = ['overview', ...new Set(Object.values(where).flat())]
    for (const [tab, codes] of Object.entries(where)) {
      const { shown } = await mountView({ tab })
      expect(all.filter(shown).sort(), tab).toEqual([...codes].sort())
    }
  })

  it('每月比較一欄就是一個月：不放期間與裝置', async () => {
    const { wrapper, panel, pressed } = await mountView({ tab: 'monthly' })
    expect(pressed()).toEqual(['每月比較'])
    expect(panel('monthly').attributes('data-active')).toBe('true')
    expect(wrapper.find('.analytics__filters').exists()).toBe(false)
  })

  // 2026-12-16：裝置篩選只套用在官網造訪的表；同一分頁不分裝置的兩張表要知道上面選了單一裝置，自己寫出來。
  it('「走到預約」選了只看手機時，網站來源與電話 LINE 時段兩張表收到 deviceFiltered', async () => {
    const all = await mountView({ tab: 'convert' })
    expect(all.panel('attribution').attributes('data-device-filtered')).toBe('false')
    expect(all.panel('contact-hours').attributes('data-device-filtered')).toBe('false')
    const mobile = await mountView({ tab: 'convert', device: 'mobile' })
    expect(mobile.panel('attribution').attributes('data-device-filtered')).toBe('true')
    expect(mobile.panel('contact-hours').attributes('data-device-filtered')).toBe('true')
  })

  it('2026-11-20：「走到預約」的網站來源和整頁同一段期間（不早於起算日），日期用斜線', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T04:00:00Z'))
    try {
      const panel = (await mountView({ tab: 'convert' })).panel('attribution')
      expect(panel.attributes('data-from')).toBe(STATS_START)
      expect(panel.attributes('data-period')).toBe('2026/11/13–2026/11/20')
      const week = (await mountView({ tab: 'convert', days: '7' })).panel('attribution')
      expect(week.attributes('data-period')).toBe('2026/11/14–2026/11/20')
    } finally {
      vi.useRealTimers()
    }
  })

  it('換分類寫進網址，中間三類共用同一個內容興趣面板', async () => {
    const { wrapper, router, panel, shown, pressed, open } = await mountView()
    await open('看了什麼')
    expect(router.currentRoute.value.query).toEqual({ tab: 'content' })
    expect(pressed()).toEqual(['看了什麼'])
    expect(shown('overview')).toBe(false)
    expect(shown('interest')).toBe(true)
    expect(panel('interest').attributes('data-view')).toBe('content')
    expect(wrapper.find('[data-test="analytics-device"]').exists()).toBe(true)
    await open('走到預約')
    expect(panel('interest').attributes('data-view')).toBe('convert')
    // 看別的分類時停在上一次看的那一類，不跟著重排。
    await open('網站狀況')
    expect(panel('interest').attributes('data-view')).toBe('convert')
    // 回到預設那一類時網址不留參數。
    await open('總覽')
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('網址帶分類、期間與裝置時照著開', async () => {
    const { panel, pressed, open } = await mountView({ tab: 'journey', days: '7', device: 'mobile' })
    expect(pressed()).toEqual(['怎麼來、怎麼逛'])
    expect(panel('interest').attributes()).toMatchObject({ 'data-view': 'journey', 'data-days': '7', 'data-device': 'mobile' })
    await open('總覽')
    expect(panel('overview').attributes('data-days')).toBe('7')
  })

  it('舊連結的 ?tab=booking、?tab=traffic 與不接受的期間回到預設', async () => {
    for (const tab of ['booking', 'traffic']) {
      const { panel, shown, pressed } = await mountView({ tab, days: '30', device: 'tablet' })
      expect(pressed()).toEqual(['總覽'])
      expect(shown('overview')).toBe(true)
      expect(panel('overview').attributes('data-days')).toBe('28')
    }
  })

  it('期間整頁只有一組：換了每一類一起換', async () => {
    const { wrapper, router, panel, open } = await mountView({ tab: 'site' })
    await open('看了什麼')
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 90)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'content', days: '90' })
    for (const code of ['interest', 'speed', 'not-found', 'crawlers']) expect(panel(code).attributes('data-days'), code).toBe('90')
    wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 'desktop')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'content', days: '90', device: 'desktop' })
    expect(panel('interest').attributes('data-device')).toBe('desktop')
  })

  it('目前這一類重新讀取時寫「更新中…」，沒在看的那一類不提示', async () => {
    const { wrapper, status, open } = await mountView()
    await open('看了什麼')
    const updating = async (name: keyof typeof STUBS, value: boolean) => {
      wrapper.findComponent(STUBS[name]).vm.$emit('updating', value)
      await flushPromises()
    }
    expect(status()).toBe('')
    await updating('OverviewPanel', true)
    expect(status()).toBe('')
    await updating('ContentInterestPanel', true)
    expect(status()).toBe('更新中…')
    await updating('ContentInterestPanel', false)
    expect(status()).toBe('')
    await open('總覽')
    expect(status()).toBe('更新中…')
    // Google 搜尋在「怎麼來、怎麼逛」才算。
    await open('怎麼來、怎麼逛')
    expect(status()).toBe('')
    await updating('SearchInsightsPanel', true)
    expect(status()).toBe('更新中…')
    await open('走到預約')
    expect(status()).toBe('')
  })

  it('Google 搜尋、Chrome 真實使用者只有切到那一類才叫它們讀', async () => {
    const { panel, shown, open } = await mountView({ tab: 'site' })
    expect(panel('crux').attributes('data-active')).toBe('true')
    await open('怎麼來、怎麼逛')
    expect(panel('crux').attributes('data-active')).toBe('false')
    expect(panel('search').attributes('data-active')).toBe('true')
    await open('看了什麼')
    expect(shown('search')).toBe(false)
    expect(panel('search').attributes('data-active')).toBe('false')
  })

  // 2026-11-12 QA M3：這幾支 API 要 admissions.stats_site（只有總管理者有），其他角色一律 403，
  // 面板會永遠停在「請重新載入」。沒有這個權限就不放面板。
  it.each(['campus_admin', 'editor', 'reception', 'readonly'] as const)('%s 看不到 Google、LINE 的外部數據面板', async (role) => {
    const { panel, shown, open } = await mountView({}, role)
    expect(shown('overview')).toBe(true)
    await open('網站狀況')
    expect(shown('speed')).toBe(true)
    await open('怎麼來、怎麼逛')
    expect(shown('interest')).toBe(true)
    await open('走到預約')
    for (const code of ['crux', 'search', 'gbp', 'line', 'attribution']) expect(panel(code).exists(), code).toBe(false)
  })

  it('Google 搜尋跟著整頁的期間；Chrome 真實使用者是 28 天滾動，不吃期間', async () => {
    const { wrapper, panel, open } = await mountView({ tab: 'site' })
    await open('怎麼來、怎麼逛')
    expect(panel('search').attributes('data-days')).toBe('28')
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 7)
    await flushPromises()
    expect(panel('search').attributes('data-days')).toBe('7')
    expect(panel('crux').attributes('data-days')).toBeUndefined()
  })
})

describe('同一份資料整頁只讀一次（2026-12-23）', () => {
  const Reader = (name: string) => defineComponent({
    name,
    props: { days: Number },
    setup(props) {
      const { data } = useAnalyticsResource<{ n: number }>(() => `/admin/analytics/engagement?days=${props.days}`)
      return () => h('div', { 'data-reader': name }, String(data.value?.n ?? ''))
    },
  })

  it('總覽與別的分類要同一份時不再打一次；離開超過十分鐘再切回來整批重讀', async () => {
    let n = 0
    const get = vi.spyOn(api, 'get').mockImplementation((() => Promise.resolve({ n: ++n })) as never)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T01:00:00Z'))
    try {
      const { wrapper, open } = await mountView({}, 'super_admin', { stubs: { OverviewPanel: Reader('overview'), ContentInterestPanel: Reader('interest') } })
      expect(get).toHaveBeenCalledTimes(1)
      await open('看了什麼')
      expect(wrapper.get('[data-reader="interest"]').text()).toBe('1')
      expect(get).toHaveBeenCalledTimes(1)

      const comeBack = async () => {
        document.dispatchEvent(new Event('visibilitychange'))
        await flushPromises()
      }
      vi.setSystemTime(new Date('2026-12-23T01:09:00Z'))
      await comeBack()
      expect(get).toHaveBeenCalledTimes(1)
      vi.setSystemTime(new Date('2026-12-23T01:11:00Z'))
      await comeBack()
      // 兩個面板都換成新的，還是只打一次。
      expect(get).toHaveBeenCalledTimes(2)
      expect(wrapper.findAll('[data-reader]').map((reader) => reader.text())).toEqual(['2', '2'])
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })
})

describe('隔天切回來（2026-12-23）', () => {
  it('整批重讀時，「網站來源」的日期也換到今天、跟著重讀', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ n: 1 } as never)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T01:00:00Z'))
    const Reads = defineComponent({
      name: 'ContactHoursPanel',
      setup() { useAnalyticsResource(() => '/admin/analytics/contact-hours?days=28'); return () => h('div') },
    })
    try {
      const { panel } = await mountView({ tab: 'convert' }, 'super_admin', { stubs: { ContactHoursPanel: Reads } })
      expect(panel('attribution').attributes('data-period')).toBe('2026/11/26–2026/12/23')
      const token = panel('attribution').attributes('data-token')
      vi.setSystemTime(new Date('2026-12-24T01:00:00Z'))
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      expect(panel('attribution').attributes('data-period')).toBe('2026/11/27–2026/12/24')
      expect(panel('attribution').attributes('data-token')).not.toBe(token)
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })
})

describe('從總覽直接到某一張表（2026-12-23）', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('網址帶那張表：切到那一類、捲過去、焦點在標題，並讓那張表亮一下', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { wrapper, router, pressed } = await mountView()
    await router.push({ path: '/analytics', query: { tab: 'site' }, hash: '#not-found-title' })
    await flushPromises()
    expect(pressed()).toEqual(['網站狀況'])
    expect(scrollTo).toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('not-found-title')
    expect(wrapper.get('[data-stub="not-found"]').classes()).toContain('is-arrived')
    expect(wrapper.get('[data-test="analytics-toc"] [aria-current="location"]').text()).toBe('找不到的網址')
  })

  it('同事貼的網址直接打開也會到那一張；這一類沒有的表不理', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    await mountView({ tab: 'journey' }, 'super_admin', { hash: '#interest-sources-title' })
    expect(document.activeElement?.id).toBe('interest-sources-title')
    wrappers.pop()!.unmount()
    ;(document.activeElement as HTMLElement | null)?.blur()
    await mountView({ tab: 'site' }, 'super_admin', { hash: '#interest-sources-title' })
    expect(document.activeElement?.id).not.toBe('interest-sources-title')
  })

  it('再換分類或期間時，網址上那張表的 # 拿掉', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { router, open } = await mountView({ tab: 'site' }, 'super_admin', { hash: '#not-found-title' })
    await open('走到預約')
    expect(router.currentRoute.value.fullPath).toBe('/analytics?tab=convert')
  })
})

describe('2026-11-26 第五輪：類內目次、換分類回到開頭', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('條件列第二行是這一類的目次，換分類跟著換；總覽沒有', async () => {
    const { wrapper, open } = await mountView()
    const toc = () => wrapper.findComponent({ name: 'AnalyticsToc' })
    expect(wrapper.get('.analytics__bar [data-test="analytics-toc"]').isVisible()).toBe(false)
    await open('怎麼來、怎麼逛')
    expect(wrapper.get('.analytics__bar [data-test="analytics-toc"]').isVisible()).toBe(true)
    expect(toc().props('sections')).toEqual(ANALYTICS_SECTIONS.journey)
    await open('每月比較')
    expect(toc().props('sections')).toEqual(ANALYTICS_SECTIONS.monthly)
  })

  it('在頁面中段換分類：捲回這一類的開頭（停在頁首下面、留平常的間距）', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { wrapper, open } = await mountView({ tab: 'journey' })
    // 已經捲了 3,000px：這一類的開頭在視窗上方 2,500px。
    Object.defineProperty(window, 'scrollY', { value: 3000, configurable: true })
    vi.spyOn(wrapper.get('.analytics__start').element, 'getBoundingClientRect').mockReturnValue({ top: -2500 } as DOMRect)
    await open('走到預約')
    // 測試環境沒有樣式（條件列不黏）：線在頁首 64px 底下，再留 20px。3000 − 2500 − 20 − 64。
    expect(scrollTo).toHaveBeenCalledWith({ top: 416 })
  })

  it('還在頁面最上面時換分類不捲動', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { open } = await mountView()
    await open('看了什麼')
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

// 2026-12-23：手機上條件列太高、不黏住；捲過去之後換成 48px 的一條，三個都能直接換。
describe('手機捲過條件列之後的那一條', () => {
  type Watcher = { callback: IntersectionObserverCallback; target: Element | null }
  const watchers: Watcher[] = []
  function narrow(matches: boolean) {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches && query.includes('900px'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.stubGlobal('IntersectionObserver', class {
      watcher: Watcher
      constructor(callback: IntersectionObserverCallback) {
        this.watcher = { callback, target: null }
        watchers.push(this.watcher)
      }
      observe(target: Element) { this.watcher.target = target }
      disconnect() {}
      unobserve() {}
    })
  }
  const passBar = async (passed: boolean) => {
    const watcher = watchers.find((item) => item.target?.classList.contains('analytics__row'))!
    watcher.callback([{ isIntersecting: !passed, boundingClientRect: { top: passed ? -200 : 80 } } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)
    await flushPromises()
  }
  afterEach(() => {
    watchers.length = 0
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('條件列還看得到時不出現；捲過去才出現，選分類、表、期間都有作用', async () => {
    narrow(true)
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { wrapper, router, pressed } = await mountView({ tab: 'site' })
    const bar = () => wrapper.find('[data-test="analytics-compact"]')
    expect(bar().exists()).toBe(false)
    await passBar(true)
    const select = (name: string) => bar().get<HTMLSelectElement>(`[data-test="analytics-compact-${name}"]`)
    expect(select('tab').findAll('option').map((option) => option.text())).toEqual(['總覽', '看了什麼', '怎麼來、怎麼逛', '走到預約', '每月比較', '網站狀況'])
    expect(select('tab').element.value).toBe('site')
    expect(select('days').element.value).toBe('28')
    // 只列畫面上真的有的表。
    expect(select('section').findAll('option:not([disabled])').map((option) => option.text())).toEqual(['網頁速度', '找不到的網址'])
    await select('section').setValue('not-found-title')
    await flushPromises()
    expect(scrollTo).toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('not-found-title')
    expect(select('section').element.value).toBe('not-found-title')
    await select('days').setValue('7')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'site', days: '7' })
    await select('tab').setValue('monthly')
    await flushPromises()
    expect(pressed()).toEqual(['每月比較'])
    expect(bar().find('[data-test="analytics-compact-days"]').exists()).toBe(false)
    await passBar(false)
    expect(bar().exists()).toBe(false)
  })

  it('桌機條件列本來就黏著，不出現這一條', async () => {
    narrow(false)
    const { wrapper } = await mountView({ tab: 'site' })
    await passBar(true)
    expect(wrapper.find('[data-test="analytics-compact"]').exists()).toBe(false)
  })
})

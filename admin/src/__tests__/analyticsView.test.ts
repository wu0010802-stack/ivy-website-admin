import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, type LocationQueryRaw } from 'vue-router'
import { createPinia } from 'pinia'
import type { Role } from '../api/types'
import { useAuthStore } from '../stores/auth'
import AnalyticsView from '../views/AnalyticsView.vue'
import { ANALYTICS_SECTIONS, STATS_START } from '../components/analytics/filters'
import { testUser } from './fixtures'

// 成效統計（2026-11-12）：18 張表分成四類、整頁共用一組期間與裝置，三個選擇都寫在網址。
// 兩個面板各自讀資料（traffic.test.ts、engagement.test.ts），這裡換成只顯示收到的 props 的替身。
const wrappers: VueWrapper[] = []
afterEach(() => { while (wrappers.length) wrappers.pop()!.unmount() })

const TrafficStub = defineComponent({
  name: 'SiteTrafficPanel',
  props: { days: Number },
  emits: ['updating'],
  setup: (props) => () => h('div', { 'data-stub': 'traffic', 'data-days': props.days }),
})
const InterestStub = defineComponent({
  name: 'ContentInterestPanel',
  props: { days: Number, device: String, view: String },
  emits: ['updating'],
  setup: (props) => () => h('div', { 'data-stub': 'interest', 'data-days': props.days, 'data-device': props.device, 'data-view': props.view }),
})

const CruxStub = defineComponent({
  name: 'CruxPanel',
  props: { active: Boolean },
  setup: (props) => () => h('div', { 'data-stub': 'crux', 'data-active': String(props.active) }),
})
const SearchStub = defineComponent({
  name: 'SearchInsightsPanel',
  props: { days: Number, active: Boolean },
  emits: ['updating'],
  setup: (props) => () => h('div', { 'data-stub': 'search', 'data-days': props.days, 'data-active': String(props.active) }),
})

const AttributionStub = defineComponent({
  name: 'BookingAttributionPanel',
  props: { range: Object, periodLabel: String, deviceFiltered: Boolean },
  setup: (props) => () => h('div', { 'data-stub': 'attribution', 'data-from': (props.range as { from: string } | undefined)?.from, 'data-period': props.periodLabel, 'data-device-filtered': String(props.deviceFiltered) }),
})

// 2026-11-20 新增的面板：這裡只看分類切換，各面板自己的測試在 analyticsMore.test.ts。
const simpleStub = (name: string, stub: string) => defineComponent({
  name,
  props: { days: Number, active: Boolean, deviceFiltered: Boolean },
  setup: (props) => () => h('div', { 'data-stub': stub, 'data-active': String(props.active), 'data-device-filtered': String(props.deviceFiltered) }),
})
const MORE_STUBS = {
  StatsHealthBanner: simpleStub('StatsHealthBanner', 'health'),
  MonthlyPanel: simpleStub('MonthlyPanel', 'monthly'),
  NotFoundPanel: simpleStub('NotFoundPanel', 'not-found'),
  CrawlerPanel: simpleStub('CrawlerPanel', 'crawlers'),
  ContactHoursPanel: simpleStub('ContactHoursPanel', 'contact-hours'),
}

async function mountView(query: LocationQueryRaw = {}, role: Role = 'super_admin') {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/analytics', component: AnalyticsView }] })
  await router.push({ path: '/analytics', query })
  await router.isReady()
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser(role, { campus_keys: role === 'super_admin' ? [] : ['yihua'] })
  const wrapper = mount(AnalyticsView, {
    attachTo: document.body,
    global: {
      plugins: [router, ElementPlus, pinia],
      stubs: { SiteTrafficPanel: TrafficStub, ContentInterestPanel: InterestStub, CruxPanel: CruxStub, SearchInsightsPanel: SearchStub, BookingAttributionPanel: AttributionStub, ...MORE_STUBS },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  const traffic = () => wrapper.find('[data-stub="traffic"]')
  const interest = () => wrapper.find('[data-stub="interest"]')
  const crux = () => wrapper.find('[data-stub="crux"]')
  const search = () => wrapper.find('[data-stub="search"]')
  const tabs = () => wrapper.findAll('.status-tab')
  const pressed = () => tabs().filter((tab) => tab.attributes('aria-pressed') === 'true').map((tab) => tab.text())
  return { wrapper, router, traffic, interest, crux, search, tabs, pressed }
}

describe('成效統計的分類與條件', () => {
  it('2026-11-20：每月比較自己一類，不放期間與裝置；404 與爬蟲在瀏覽與速度、電話與 LINE 時段在走到預約', async () => {
    const { wrapper, traffic, interest, pressed } = await mountView({ tab: 'monthly' })
    expect(pressed()).toEqual(['每月比較'])
    expect(wrapper.get('[data-stub="monthly"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-stub="monthly"]').attributes('data-active')).toBe('true')
    expect(traffic().isVisible()).toBe(false)
    expect(interest().isVisible()).toBe(false)
    expect(wrapper.find('.analytics__filters').exists()).toBe(false)
    expect(wrapper.find('[data-stub="health"]').exists()).toBe(true)
    const first = await mountView()
    expect(first.wrapper.get('[data-stub="not-found"]').isVisible()).toBe(true)
    expect(first.wrapper.get('[data-stub="crawlers"]').isVisible()).toBe(true)
    expect(first.wrapper.get('[data-stub="contact-hours"]').isVisible()).toBe(false)
    const convert = await mountView({ tab: 'convert' })
    expect(convert.wrapper.get('[data-stub="contact-hours"]').isVisible()).toBe(true)
    expect(convert.wrapper.get('[data-stub="not-found"]').isVisible()).toBe(false)
  })

  // 2026-12-16：裝置篩選只套用在官網造訪的表；同一分頁不分裝置的兩張表要知道上面選了單一裝置，自己寫出來。
  it('「走到預約」選了只看手機時，網站來源與電話 LINE 時段兩張表收到 deviceFiltered', async () => {
    const all = (await mountView({ tab: 'convert' })).wrapper
    expect(all.get('[data-stub="attribution"]').attributes('data-device-filtered')).toBe('false')
    expect(all.get('[data-stub="contact-hours"]').attributes('data-device-filtered')).toBe('false')
    const mobile = (await mountView({ tab: 'convert', device: 'mobile' })).wrapper
    expect(mobile.get('[data-stub="attribution"]').attributes('data-device-filtered')).toBe('true')
    expect(mobile.get('[data-stub="contact-hours"]').attributes('data-device-filtered')).toBe('true')
  })

  it('2026-11-20：「走到預約」的網站來源和整頁同一段期間（不早於起算日），日期用斜線', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T04:00:00Z'))
    try {
      const { wrapper } = await mountView({ tab: 'convert' })
      const panel = wrapper.get('[data-stub="attribution"]')
      expect(panel.attributes('data-from')).toBe(STATS_START)
      expect(panel.attributes('data-period')).toBe('2026/11/13–2026/11/20')
      const week = (await mountView({ tab: 'convert', days: '7' })).wrapper.get('[data-stub="attribution"]')
      expect(week.attributes('data-period')).toBe('2026/11/14–2026/11/20')
    } finally {
      vi.useRealTimers()
    }
  })

  it('四類寫成家長會問的問題，預設在「瀏覽與速度」、近 28 天', async () => {
    const { wrapper, traffic, interest, tabs, pressed } = await mountView()
    expect(tabs().map((tab) => tab.text())).toEqual(['瀏覽與速度', '看了什麼', '怎麼來、怎麼逛', '走到預約', '每月比較'])
    expect(pressed()).toEqual(['瀏覽與速度'])
    expect(wrapper.find('.status-tabs').attributes('role')).toBe('group')
    expect(traffic().isVisible()).toBe(true)
    expect(traffic().attributes('data-days')).toBe('28')
    // 內容興趣先讀好、只是不顯示：切過去不用再等。
    expect(interest().exists()).toBe(true)
    expect(interest().isVisible()).toBe(false)
    expect(wrapper.find('.el-radio-button.is-active').text()).toBe('近 28 天')
    // 瀏覽與速度自己有手機、電腦兩欄，不放裝置選單。
    expect(wrapper.find('[data-test="analytics-device"]').exists()).toBe(false)
  })

  it('換分類寫進網址，後三類共用同一個內容興趣面板', async () => {
    const { wrapper, router, traffic, interest, tabs, pressed } = await mountView()
    await tabs()[1]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'content' })
    expect(pressed()).toEqual(['看了什麼'])
    expect(traffic().isVisible()).toBe(false)
    expect(interest().isVisible()).toBe(true)
    expect(interest().attributes('data-view')).toBe('content')
    expect(wrapper.find('[data-test="analytics-device"]').exists()).toBe(true)
    await tabs()[3]!.trigger('click')
    await flushPromises()
    expect(interest().attributes('data-view')).toBe('convert')
    // 回到預設那一類時網址不留參數。
    await tabs()[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('網址帶分類、期間與裝置時照著開', async () => {
    const { traffic, interest, pressed } = await mountView({ tab: 'journey', days: '7', device: 'mobile' })
    expect(pressed()).toEqual(['怎麼來、怎麼逛'])
    expect(interest().attributes()).toMatchObject({ 'data-view': 'journey', 'data-days': '7', 'data-device': 'mobile' })
    expect(traffic().attributes('data-days')).toBe('7')
  })

  it('舊連結的 ?tab=booking 與不接受的期間回到預設', async () => {
    const { traffic, pressed } = await mountView({ tab: 'booking', days: '30', device: 'tablet' })
    expect(pressed()).toEqual(['瀏覽與速度'])
    expect(traffic().isVisible()).toBe(true)
    expect(traffic().attributes('data-days')).toBe('28')
  })

  it('期間整頁只有一組：換了兩個面板一起換', async () => {
    const { wrapper, router, traffic, interest } = await mountView({ tab: 'content' })
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 90)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'content', days: '90' })
    expect(traffic().attributes('data-days')).toBe('90')
    expect(interest().attributes('data-days')).toBe('90')
    wrapper.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 'desktop')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'content', days: '90', device: 'desktop' })
    expect(interest().attributes('data-device')).toBe('desktop')
  })

  it('目前這一類重新讀取時寫「更新中…」', async () => {
    const { wrapper } = await mountView({ tab: 'content' })
    const status = () => wrapper.find('.analytics__bar [role="status"]').text()
    expect(status()).toBe('')
    // 沒在看的那一類在更新不用提示。
    wrapper.findComponent(TrafficStub).vm.$emit('updating', true)
    await flushPromises()
    expect(status()).toBe('')
    wrapper.findComponent(InterestStub).vm.$emit('updating', true)
    await flushPromises()
    expect(status()).toBe('更新中…')
    wrapper.findComponent(InterestStub).vm.$emit('updating', false)
    await flushPromises()
    expect(status()).toBe('')
  })
  it('Chrome 真實使用者在「瀏覽與速度」、Google 搜尋在「怎麼來、怎麼逛」，只有切到那一類才叫它們讀', async () => {
    const { router, crux, search, tabs } = await mountView()
    expect(crux().isVisible()).toBe(true)
    expect(crux().attributes('data-active')).toBe('true')
    expect(search().isVisible()).toBe(false)
    expect(search().attributes('data-active')).toBe('false')

    await tabs()[2]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'journey' })
    expect(crux().isVisible()).toBe(false)
    expect(crux().attributes('data-active')).toBe('false')
    expect(search().isVisible()).toBe(true)
    expect(search().attributes('data-active')).toBe('true')

    // 其他兩類兩個都不顯示。
    await tabs()[1]!.trigger('click')
    await flushPromises()
    expect(crux().isVisible()).toBe(false)
    expect(search().isVisible()).toBe(false)
  })

  // 2026-11-12 QA M3：這兩支 API 要 admissions.stats（只有總管理者有），其他角色一律 403，
  // 面板會永遠停在紅色的「請重新載入」。沒有這個權限就不放面板。
  it.each(['campus_admin', 'editor', 'reception', 'readonly'] as const)('%s 看不到 Chrome 真實使用者與 Google 搜尋兩個面板', async (role) => {
    const { crux, search, traffic, interest, tabs } = await mountView({}, role)
    expect(traffic().exists()).toBe(true)
    expect(interest().exists()).toBe(true)
    expect(crux().exists()).toBe(false)
    expect(search().exists()).toBe(false)
    await tabs()[2]!.trigger('click')
    await flushPromises()
    expect(crux().exists()).toBe(false)
    expect(search().exists()).toBe(false)
  })

  it('Google 搜尋跟著整頁的期間；Chrome 真實使用者是 28 天滾動，不吃期間', async () => {
    const { wrapper, search } = await mountView({ tab: 'journey' })
    expect(search().attributes('data-days')).toBe('28')
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 7)
    await flushPromises()
    expect(search().attributes('data-days')).toBe('7')
    expect(wrapper.findComponent(CruxStub).props()).toEqual({ active: false })
  })

  it('「更新中…」依目前這一類看：Google 搜尋在「怎麼來、怎麼逛」才算', async () => {
    const { wrapper } = await mountView({ tab: 'journey' })
    const status = () => wrapper.find('.analytics__bar [role="status"]').text()
    wrapper.findComponent(SearchStub).vm.$emit('updating', true)
    await flushPromises()
    expect(status()).toBe('更新中…')
    wrapper.findComponent(SearchStub).vm.$emit('updating', false)
    await flushPromises()
    expect(status()).toBe('')
    // 在別的分類，Google 搜尋在背景更新不用提示。
    const other = await mountView({ tab: 'content' })
    other.wrapper.findComponent(SearchStub).vm.$emit('updating', true)
    await flushPromises()
    expect(other.wrapper.find('.analytics__bar [role="status"]').text()).toBe('')
  })
})

describe('2026-11-26 第五輪：類內目次、換分類回到開頭', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('條件列第二行是這一類的目次，換分類跟著換', async () => {
    const { wrapper, tabs } = await mountView()
    const toc = () => wrapper.findComponent({ name: 'AnalyticsToc' })
    expect(wrapper.find('.analytics__bar [data-test="analytics-toc"]').exists()).toBe(true)
    expect(toc().props('sections')).toEqual(ANALYTICS_SECTIONS.traffic)
    await tabs()[2]!.trigger('click')
    await flushPromises()
    expect(toc().props('sections')).toEqual(ANALYTICS_SECTIONS.journey)
    await tabs()[4]!.trigger('click')
    await flushPromises()
    expect(toc().props('sections')).toEqual(ANALYTICS_SECTIONS.monthly)
  })

  it('頁首說明只留一句；「每月比較」與招生統計的指引收在「說明」裡', async () => {
    const { wrapper } = await mountView()
    const lead = wrapper.get('.page-header__lead').text()
    expect(lead).toContain('官網有多少人看、看了什麼、從哪裡來、有沒有走到預約；全站五校合計。')
    expect(lead).not.toContain('每月比較')
    expect(wrapper.get('.page-header__more').text()).toContain('「每月比較」可以和去年同月比')
    expect(wrapper.get('.page-header__more').text()).toContain('招生統計 → 參觀預約')
  })

  it('在頁面中段換分類：捲回這一類的開頭（停在頁首下面、留平常的間距）', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { wrapper, tabs } = await mountView({ tab: 'journey' })
    // 已經捲了 3,000px：這一類的開頭在視窗上方 2,500px。
    Object.defineProperty(window, 'scrollY', { value: 3000, configurable: true })
    vi.spyOn(wrapper.get('.analytics__start').element, 'getBoundingClientRect').mockReturnValue({ top: -2500 } as DOMRect)
    await tabs()[3]!.trigger('click')
    await flushPromises()
    // 測試環境沒有樣式（條件列不黏）：線在頁首 64px 底下，再留 20px。3000 − 2500 − 20 − 64。
    expect(scrollTo).toHaveBeenCalledWith({ top: 416 })
  })

  it('還在頁面最上面時換分類不捲動', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { tabs } = await mountView()
    await tabs()[1]!.trigger('click')
    await flushPromises()
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

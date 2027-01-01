import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import BookingStatsPane from '../components/analytics/BookingStatsPane.vue'
import AnalyticsView from '../views/AnalyticsView.vue'
import { api } from '../api/client'
import { CAMPUS_KEYS, type AnalyticsFunnelOut } from '../api/types'
import { useAuthStore } from '../stores/auth'
import { taipeiToday } from '../admissions/academic'
import { testUser } from './fixtures'

const wrappers: VueWrapper[] = []
afterEach(() => { wrappers.forEach(wrapper => wrapper.unmount()); wrappers.length = 0; vi.restoreAllMocks(); vi.useRealTimers() })

const outcome = (created: number, confirmed: number, completed: number, cancelled: number) => ({
  request_created: created, visit_confirmed: confirmed, visit_completed: completed, visit_cancelled: cancelled,
})
const clicks = (form: number, line = 0, phone = 0, external = 0) => ({
  booking_cta_clicked: form, cta_click_line: line, cta_click_phone: phone, cta_click_external: external,
})

const funnel: AnalyticsFunnelOut = {
  as_of: '2026-10-03T06:05:00Z',
  campus_key: 'yihua',
  date_from: null,
  date_to: null,
  counts: { ...outcome(10, 6, 4, 3), ...clicks(20, 5, 2, 0) },
  cancelled_by_reason: { parent: 1, staff: 1, hold_expired: 1 },
  by_source: [
    { source: 'unknown', counts: outcome(2, 0, 0, 0) },
    { source: 'phone', counts: outcome(0, 2, 1, 1) },
    { source: 'web', counts: outcome(8, 4, 3, 2) },
  ],
  by_referral: [
    { referral: 'facebook', counts: outcome(5, 3, 2, 1) },
    { referral: 'none', counts: outcome(3, 1, 1, 1) },
  ],
  clicks_by_entry: [
    { entry: 'campus_hero', counts: clicks(12, 1) },
    { entry: 'home_campus_board', counts: clicks(8, 4, 2) },
  ],
  unassigned_clicks: clicks(7),
}

async function setup(data: AnalyticsFunnelOut = funnel) {
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser('super_admin', { id: 'local-test', email: 'test@example.invalid' })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push('/admissions-stats?sub=booking')
  await router.isReady()
  const get = vi.spyOn(api, 'get').mockResolvedValue(data as never)
  const wrapper = mount(BookingStatsPane, {
    props: { campusKey: 'yihua', campusKeys: CAMPUS_KEYS },
    global: {
      plugins: [pinia, router, ElementPlus],
      stubs: { BookingOutcomesSection: true, EventTrendPanel: true, ClassDistributionPanel: true, BookingAttributionPanel: true },
      provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, get }
}

describe('期間由頁面放在網址（2026-12-23）', () => {
  it('帶進來的期間直接用；改了往上交回，不自己記一份', async () => {
    const { wrapper, get } = await setup()
    const sent = () => new URLSearchParams(String(get.mock.calls.at(-1)![0]).split('?')[1])
    expect(sent().has('from')).toBe(false)
    await wrapper.setProps({ filter: { period: 'custom', from: '2026-07-01', to: '2026-09-30' } })
    await flushPromises()
    expect([sent().get('from'), sent().get('to')]).toEqual(['2026-07-01', '2026-09-30'])
    const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.attributes('aria-label') === '期間' || item.props('ariaLabel') === '期間')!
    expect(select.props('modelValue')).toBe('custom')
    select.vm.$emit('update:modelValue', '30')
    expect(wrapper.emitted('update:filter')!.at(-1)).toEqual([{ period: '30', from: '2026-07-01', to: '2026-09-30' }])
  })
})

// 自訂區間：先把期間選單切到「自訂區間」，再選日期。
async function pickRange(wrapper: VueWrapper, from: string, to: string) {
  const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.attributes('aria-label') === '期間' || item.props('ariaLabel') === '期間')!
  select.vm.$emit('update:modelValue', 'custom')
  await flushPromises()
  wrapper.findComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', [from, to])
  await flushPromises()
}

describe('參觀預約統計（原成效統計各校預約）：期間、取消與來源維度', () => {
  it('預約結果面板拿到目前的校區與期間；看得到兩校以上才畫五校比較', async () => {
    const { wrapper } = await setup()
    const section = wrapper.findComponent({ name: 'BookingOutcomesSection' })
    expect(section.exists()).toBe(true)
    expect(section.props()).toMatchObject({ campusKey: 'yihua', range: null, periodLabel: '開站至今', showCompare: true })
  })

  // 2026-12-16：預約流程是事件次數，排除不掉測試或重複的預約，取消只寫次數；取消率看「預約結果」（同一批案件）。
  it('預設看開站至今，列出取消數與取消原因，不算取消率', async () => {
    const { wrapper, get } = await setup()
    expect(get).toHaveBeenCalledWith('/admin/analytics/funnel?campus_key=yihua')
    const rows = wrapper.findAll('.funnel__row').map((row) => row.text())
    expect(rows[3]).toContain('已取消')
    expect(rows[3]).toContain('3')
    // 電話補登的取消另外寫件數。
    expect(rows[3]).not.toContain('取消率')
    expect(rows[3]).toContain('另有後台補登 1 筆')
    const explainer = wrapper.findAll('.explainer').find((note) => note.text().includes('依事件發生的日期'))!
    expect(explainer.text()).toContain('取消率看「預約結果」')
    expect(wrapper.text()).toContain('家長自行取消 1・園方取消 1・待確認逾期 1')
    expect(wrapper.find('.analytics__section-title').text()).toBe('參觀預約（開站至今）')
  })

  it('確認率只算官網表單的需求，補登另外寫；比例不會超過 100%（2026/10/01 以前的期間）', async () => {
    const { wrapper } = await setup({
      ...funnel,
      counts: { ...outcome(2, 5, 6, 3) },
      by_source: [
        { source: 'web', counts: outcome(2, 2, 3, 3) },
        { source: 'phone', counts: outcome(0, 2, 2, 0) },
        { source: 'line', counts: outcome(0, 1, 1, 0) },
      ],
    })
    await pickRange(wrapper, '2026-09-01', '2026-09-30')
    const rows = wrapper.findAll('.funnel__row').map((row) => row.text())
    expect(rows[1]).toContain('官網需求的 100%')
    expect(rows[1]).toContain('另有後台補登 3 筆')
    // 完成比確認多、官網的取消比送出多（含更早送出的需求）：不給比例。
    expect(rows[2]).toContain('含之前確認的預約，不計比例')
    expect(rows[3]).not.toContain('%')
    const percents = [...wrapper.text().matchAll(/(\d+)%/g)].map((match) => Number(match[1]))
    expect(percents.every((value) => value <= 100)).toBe(true)
    const bySource = wrapper.findAll('.analytics__table')[0]!.findAll('tbody tr').map((row) => row.text())
    expect(bySource[0]).toContain('官網表單')
    expect(bySource[0]).not.toContain('%')
  })

  it('補登在條上畫成淡色一段，深色段和「已送出需求」同口徑，漏斗不會看起來倒過來', async () => {
    const { wrapper } = await setup({
      ...funnel,
      counts: { ...outcome(7, 9, 0, 0) },
      by_source: [
        { source: 'web', counts: outcome(7, 7, 0, 0) },
        { source: 'phone', counts: outcome(0, 1, 0, 0) },
        { source: 'line', counts: outcome(0, 1, 0, 0) },
      ],
    })
    const rows = wrapper.findAll('.funnel__row')
    expect(rows[0]!.text()).toContain('只算家長在官網填表')
    const width = (el: { attributes: (name: string) => string | undefined }) => Number(/width:\s*([\d.]+)%/.exec(el.attributes('style') ?? '')![1])
    const created = rows[0]!.findAll('.funnel__bar')
    const confirmed = rows[1]!.findAll('.funnel__bar')
    expect(created).toHaveLength(1)
    expect(confirmed).toHaveLength(2)
    // 官網段一樣長（7 ÷ 9），補登 2 筆是淡色段。
    expect(width(confirmed[0]!)).toBeCloseTo(width(created[0]!))
    expect(confirmed[1]!.classes()).toContain('funnel__bar--manual')
    expect(width(confirmed[1]!)).toBeCloseTo((2 / 9) * 100)
    expect(wrapper.text()).toContain('條上淡色的一段是後台補登')
  })

  it('沒有記錄來源的舊資料不算進官網比例也不算補登，另外寫件數；手機小卡寫取消次數', async () => {
    const { wrapper } = await setup({
      ...funnel,
      counts: { ...outcome(8, 7, 3, 3) },
      by_source: [
        { source: 'web', counts: outcome(8, 4, 3, 1) },
        { source: 'phone', counts: outcome(0, 1, 0, 0) },
        { source: 'unknown', counts: outcome(0, 2, 0, 2) },
      ],
    })
    await pickRange(wrapper, '2026-09-01', '2026-09-30')
    const rows = wrapper.findAll('.funnel__row').map((row) => row.text())
    // 確認 7 = 官網 4＋補登 1＋未記錄來源 2。
    expect(rows[1]).toContain('官網需求的 50%')
    expect(rows[1]).toContain('另有後台補登 1 筆')
    expect(rows[1]).toContain('另有未記錄來源 2 筆')
    expect(rows[3]).not.toContain('取消率')
    expect(rows[3]).not.toContain('後台補登')
    expect(rows[3]).toContain('另有未記錄來源 2 筆')
    const webCard = wrapper.findAll('.analytics__record').find((card) => card.text().includes('官網表單'))!
    expect(webCard.text()).toContain('取消1')
    expect(webCard.text()).not.toContain('取消率')
  })

  it('期間碰到 2026/10/01 以後就不計官網確認率（自選場次送出即確認），補登與未記錄來源照寫', async () => {
    const data = {
      ...funnel,
      counts: { ...outcome(8, 11, 3, 3) },
      by_source: [
        { source: 'web', counts: outcome(8, 8, 3, 1) },
        { source: 'phone', counts: outcome(0, 1, 0, 0) },
        { source: 'unknown', counts: outcome(0, 2, 0, 2) },
      ],
    }
    // 預設「開站至今」包含 10/01 以後。
    const { wrapper } = await setup(data)
    const confirmedRow = () => wrapper.findAll('.funnel__row').map((row) => row.text())[1]!
    expect(confirmedRow()).toContain('2026/10/01 起官網送出即預約成功，不計確認率')
    expect(confirmedRow()).not.toContain('官網需求的')
    expect(confirmedRow()).toContain('另有後台補登 1 筆')
    expect(confirmedRow()).toContain('另有未記錄來源 2 筆')
    // 口徑說明收在「這些數字怎麼算」裡（2026-10-06）。
    const periodNote = wrapper.findAll('.explainer').find((note) => note.text().includes('依事件發生的日期'))!
    expect(periodNote.text()).toContain('2026/10/01 起家長自選場次')
    // 取消只寫次數，不算取消率。
    expect(wrapper.findAll('.funnel__row')[3]!.text()).not.toContain('取消率')

    // 只要期間的結束日在 10/01 以後就不計；整段在 9 月則照舊。
    await pickRange(wrapper, '2026-09-20', '2026-10-01')
    expect(confirmedRow()).toContain('不計確認率')
    await pickRange(wrapper, '2026-09-01', '2026-09-30')
    expect(confirmedRow()).toContain('官網需求的 100%')
  })

  it('換條件時保留上一次的數字並寫「更新中…」，不整區換成骨架', async () => {
    const { wrapper, get } = await setup()
    let resolve!: (value: unknown) => void
    get.mockImplementationOnce(() => new Promise((r) => { resolve = r }) as never)
    await wrapper.findAll('button').find((button) => button.text() === '重新整理')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.el-skeleton').exists()).toBe(false)
    expect(wrapper.findAll('.funnel__row')).toHaveLength(4)
    expect(wrapper.find('.funnel-panel').classes()).toContain('is-updating')
    expect(wrapper.text()).toContain('更新中…')
    resolve(funnel)
    await flushPromises()
    expect(wrapper.text()).not.toContain('更新中…')
  })

  it('重新整理遞增 refreshToken，三個面板一起重抓，預約流程也重抓', async () => {
    const { wrapper, get } = await setup()
    const tokens = () => ['BookingOutcomesSection', 'EventTrendPanel', 'ClassDistributionPanel'].map((name) => wrapper.findComponent({ name }).props('refreshToken'))
    expect(tokens()).toEqual([0, 0, 0])
    const calls = get.mock.calls.length
    await wrapper.findAll('button').find((button) => button.text() === '重新整理')!.trigger('click')
    await flushPromises()
    expect(get.mock.calls.length).toBe(calls + 1)
    expect(tokens()).toEqual([1, 1, 1])
  })

  it('自訂區間未選完或超過上限時三個面板都不顯示', async () => {
    const { wrapper } = await setup()
    const names = ['BookingOutcomesSection', 'EventTrendPanel', 'ClassDistributionPanel']
    const shown = () => names.map((name) => wrapper.findComponent({ name }).exists())
    expect(shown()).toEqual([true, true, true])
    const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === '期間' || item.attributes('aria-label') === '期間')!
    select.vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    expect(shown()).toEqual([false, false, false])
    wrapper.findComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', ['2024-01-01', '2026-06-30'])
    await flushPromises()
    expect(shown()).toEqual([false, false, false])
  })

  it('預約流程讀取失敗時，每日變化與班別面板仍在', async () => {
    const { wrapper, get } = await setup()
    get.mockRejectedValueOnce(new Error('boom'))
    await wrapper.findAll('button').find((button) => button.text() === '重新整理')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.funnel').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'EventTrendPanel' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'ClassDistributionPanel' }).exists()).toBe(true)
  })

  it('自訂區間不能選未來日期，超過 400 天先在前端擋下', async () => {
    const { wrapper, get } = await setup()
    const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === '期間' || item.attributes('aria-label') === '期間')!
    select.vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    const picker = wrapper.findComponent({ name: 'ElDatePicker' })
    const disabled = picker.props('disabledDate') as (date: Date) => boolean
    const [y, m, d] = taipeiToday().split('-').map(Number)
    expect(disabled(new Date(y!, m! - 1, d!))).toBe(false)
    expect(disabled(new Date(y!, m! - 1, d! + 1))).toBe(true)
    const calls = get.mock.calls.length
    picker.vm.$emit('update:modelValue', ['2024-01-01', '2026-06-30'])
    await flushPromises()
    expect(get.mock.calls.length).toBe(calls)
    expect(wrapper.text()).toContain('自訂區間最長 400 天')
  })

  it('切換期間時送台北日期的 from／to', async () => {
    const { wrapper, get } = await setup()
    const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.attributes('aria-label') === '期間' || item.props('ariaLabel') === '期間')!
    select.vm.$emit('update:modelValue', '30')
    await flushPromises()
    const url = String(get.mock.calls.at(-1)![0])
    const today = taipeiToday()
    expect(url).toContain(`to=${today}`)
    const from = new URLSearchParams(url.split('?')[1]).get('from')!
    expect((Date.parse(today) - Date.parse(from)) / 86400000).toBe(29)

    select.vm.$emit('update:modelValue', 'year')
    await flushPromises()
    expect(String(get.mock.calls.at(-1)![0])).toContain(`from=${today.slice(0, 4)}-01-01`)

    // 自訂區間還沒選日期時不送請求。
    const calls = get.mock.calls.length
    select.vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    expect(get.mock.calls.length).toBe(calls)
    expect(wrapper.text()).toContain('請選擇開始與結束日期')
    wrapper.findComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', ['2026-03-01', '2026-06-30'])
    await flushPromises()
    expect(String(get.mock.calls.at(-1)![0])).toBe('/admin/analytics/funnel?campus_key=yihua&from=2026-03-01&to=2026-06-30')
  })

  it('依案件來源或「從哪裡知道我們」分組，舊資料排最後', async () => {
    const { wrapper } = await setup()
    const table = () => wrapper.findAll('.analytics__table')[0]!.findAll('tbody tr').map((row) => row.text())
    const bySource = table()
    expect(bySource[0]).toContain('官網表單')
    expect(bySource[0]).not.toContain('%') // 只寫次數，不算取消率
    expect(bySource[1]).toContain('電話')
    expect(bySource[2]).toContain('未記錄來源')

    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 'referral')
    await flushPromises()
    const byReferral = table()
    expect(byReferral[0]).toContain('Facebook')
    expect(byReferral[1]).toContain('未填寫')
    expect(wrapper.text()).toContain('各列加總可能大於總數')
  })

  it('預約鈕點擊含表單按鈕，依按鈕位置列出，並提示不分校的點擊', async () => {
    const { wrapper } = await setup()
    expect(wrapper.text()).toContain('預約表單')
    const entries = wrapper.findAll('.analytics__table')[1]!.findAll('tbody tr').map((row) => row.text())
    // 依點擊總數排序：首頁五校卡 14 次、分校頁首屏 13 次。
    expect(entries[0]).toContain('首頁五校卡')
    expect(entries[1]).toContain('分校頁首屏')
    expect(wrapper.text()).toContain('另有 7 次點擊沒有指定校區')
  })

  it('預約流程寫出單位與更新時間', async () => {
    const { wrapper } = await setup()
    const panel = wrapper.findAll('.panel').find((item) => item.text().includes('預約流程'))!
    expect(panel.text()).toContain('單位：事件次數（依發生日期）')
    // 期間與更新時間在分頁頂端寫一次（booking-meta），卡片的註腳只留單位。
    expect(panel.text()).not.toContain('10/03 14:05')
    expect(panel.text()).not.toContain('更新')
    expect(panel.find('.analytics-meta').text()).toBe('單位：事件次數（依發生日期）')
  })

  it('分頁頂端一行寫更新時間；「開站至今」選單上已經寫了不重複，有起訖日的期間才寫出日期；卡片註腳仍只留單位', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T12:00:00+08:00')) // 資料是 2026 年；跨年後時間會多寫年份
    const { wrapper } = await setup()
    const meta = wrapper.get('[data-test="booking-meta"]')
    expect(meta.findAll('span').map((item) => item.text())).toEqual(['更新 10/03 14:05'])

    await pickRange(wrapper, '2026-09-01', '2026-09-30')
    expect(wrapper.get('[data-test="booking-meta"]').findAll('span')[0]!.text()).toBe('期間 2026/09/01–2026/09/30')
    const panel = wrapper.findAll('.panel').find((item) => item.text().includes('預約流程'))!
    expect(panel.find('.analytics-meta').text()).toBe('單位：事件次數（依發生日期）')
  })
})

describe('2026-10-13 搬移：參觀預約到招生統計，成效統計只留官網瀏覽與速度', () => {
  it('校區跟招生入學的頁首（子分頁裡沒有校區選單）；換校區就重抓預約流程，各面板拿到新校區', async () => {
    const { wrapper, get } = await setup()
    expect(wrapper.text()).not.toContain('查看校區')
    expect(wrapper.findComponent({ name: 'CampusSelect' }).exists()).toBe(false)
    await wrapper.setProps({ campusKey: 'renwu' })
    await flushPromises()
    expect(String(get.mock.calls.at(-1)![0])).toBe('/admin/analytics/funnel?campus_key=renwu')
    for (const name of ['BookingOutcomesSection', 'EventTrendPanel', 'ClassDistributionPanel']) {
      expect(wrapper.findComponent({ name }).props('campusKey')).toBe('renwu')
    }
  })

  it('只看得到一校時不畫五校比較', async () => {
    const { wrapper } = await setup()
    await wrapper.setProps({ campusKeys: ['yihua'] })
    expect(wrapper.findComponent({ name: 'BookingOutcomesSection' }).props('showCompare')).toBe(false)
  })

  // 2026-11-12 起成效統計分幾類（analyticsView.test.ts）；這裡只守住 10-13 的搬移：沒有預約面板、不讀預約 API。
  it('成效統計沒有預約面板；舊連結 ?tab=booking 回到第一類「總覽」', async () => {
    const pinia = createPinia()
    useAuthStore(pinia).user = testUser('super_admin', { id: 'local-test', email: 'test@example.invalid' })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
    await router.push('/analytics?tab=booking')
    await router.isReady()
    const get = vi.spyOn(api, 'get').mockResolvedValue(funnel as never)
    const wrapper = mount(AnalyticsView, { global: { plugins: [pinia, router, ElementPlus], stubs: { OverviewPanel: true, StatsHealthBanner: true } } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.find('[role="tab"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'BookingStatsPane' }).exists()).toBe(false)
    expect(get).not.toHaveBeenCalled()
    expect(wrapper.find('.status-tab.is-active').text()).toBe('總覽')
    expect(wrapper.findComponent({ name: 'OverviewPanel' }).isVisible()).toBe(true)
  })
})

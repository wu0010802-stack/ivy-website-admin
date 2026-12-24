// 成效統計匯出（2026-10-03 計畫 Task 12，2026-10-06 依三頁籤改版後的畫面重做）：
// 畫面上每張表都有「匯出 CSV」，欄名同畫面；比率沒有值寫空白（畫面的「—」不進檔案）、計數缺值寫 0、
// 沒有資料的表不顯示按鈕；檔名是「成效統計-表名-範圍-期間-今天（台北）」。2026-10-13 起參觀預約的表
// 搬到招生入學 → 統計分析 → 參觀預約（2026-10-16 起是招生統計頁），檔名改「招生統計-參觀預約-表名-範圍-期間-今天」，官網瀏覽照舊。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import BookingStatsPane from '../components/analytics/BookingStatsPane.vue'
import BookingOutcomesSection from '../components/analytics/BookingOutcomesSection.vue'
import ClassDistributionPanel from '../components/analytics/ClassDistributionPanel.vue'
import BookingAttributionPanel from '../components/analytics/BookingAttributionPanel.vue'
import EventTrendPanel from '../components/analytics/EventTrendPanel.vue'
import OverviewPanel from '../components/analytics/OverviewPanel.vue'
import SpeedPanel from '../components/analytics/SpeedPanel.vue'
import { api } from '../api/client'
import { funnelSourceLabel } from '../api/analyticsLabels'
import {
  CAMPUS_KEYS,
  type AnalyticsFunnelOut, type BookingAttributionOut, type BookingOutcomesOut, type CampusOutcomeOut, type ClassDistributionOut, type EventTrendOut, type OutcomeCountsOut,
} from '../api/types'
import { taipeiToday } from '../admissions/academic'
import { notifyError } from '../composables/notify'
import { useAuthStore } from '../stores/auth'
import { CSV_BOM, downloadCsv } from '../utils/csv'
import { DAILY, analyticsReply, engagementSummary, trafficSummary, vital, type AnalyticsReplies } from './analyticsFixtures'
import { testUser } from './fixtures'

vi.mock('../utils/csv', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/csv')>()), downloadCsv: vi.fn() }))
vi.mock('../composables/notify', () => ({ notifyError: vi.fn(), notifyWarning: vi.fn() }))

const wrappers: VueWrapper[] = []
afterEach(() => {
  wrappers.forEach((wrapper) => wrapper.unmount())
  wrappers.length = 0
  vi.restoreAllMocks()
  vi.mocked(downloadCsv).mockReset()
  vi.mocked(notifyError).mockClear()
})

const today = taipeiToday()
// 最近一次下載：檔名＋拆成一列一列（含最後的空字串，CRLF 結尾）。
function lastDownload() {
  const [filename, csv] = vi.mocked(downloadCsv).mock.calls.at(-1)!
  return { filename, lines: csv.split('\r\n') }
}
const click = (wrapper: VueWrapper, test: string) => wrapper.get(`[data-test="${test}"]`).trigger('click')

const outcome = (created: number, confirmed: number, completed: number, cancelled: number) => ({
  request_created: created, visit_confirmed: confirmed, visit_completed: completed, visit_cancelled: cancelled,
})
const clicks = (form: number, line = 0, phone = 0, external = 0) => ({
  booking_cta_clicked: form, cta_click_line: line, cta_click_phone: phone, cta_click_external: external,
})

// ---- BookingStatsPane：依來源、預約鈕點擊（其餘面板照 analyticsFunnel.test.ts 全部 stub）----

const funnel: AnalyticsFunnelOut = {
  as_of: '2026-10-03T06:05:00Z',
  campus_key: 'yihua',
  date_from: null,
  date_to: null,
  counts: { ...outcome(7, 4, 2, 4), ...clicks(14, 5, 3, 0) },
  cancelled_by_reason: {},
  by_source: [
    { source: 'unknown', counts: outcome(2, 0, 0, 0) },
    { source: 'line', counts: outcome(1, 0, 0, 2) },
    { source: 'phone', counts: outcome(0, 1, 0, 0) },
    { source: 'web', counts: outcome(4, 3, 2, 1) },
  ],
  by_referral: [
    { referral: 'none', counts: outcome(3, 1, 1, 1) },
    { referral: 'facebook', counts: outcome(5, 3, 2, 0) },
  ],
  clicks_by_entry: [
    { entry: 'header', counts: clicks(2, 1) },
    { entry: 'campus_hero', counts: clicks(12, 1, 0, 3) },
  ],
  unassigned_clicks: {},
}

async function mountAnalytics(data: AnalyticsFunnelOut = funnel) {
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser('super_admin', { id: 'local-test', email: 'test@example.invalid' })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push('/admissions-stats?sub=booking')
  await router.isReady()
  // 後端把查詢的期間原樣寫回 date_from／date_to（沒選期間是 null）。
  vi.spyOn(api, 'get').mockImplementation((url) => {
    const query = new URL(String(url), 'http://localhost').searchParams
    return Promise.resolve({ ...data, date_from: query.get('from'), date_to: query.get('to') }) as Promise<never>
  })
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
  return wrapper
}

describe('參觀預約統計匯出：依來源與預約鈕點擊', () => {
  it('「案件來源」欄名同畫面，只寫次數、不算取消率', async () => {
    const wrapper = await mountAnalytics()
    await click(wrapper, 'analytics-csv-dimension')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-案件來源-義華-開站至今-${today}.csv`)
    expect(lines).toEqual([
      `${CSV_BOM}來源,送出,確認,完成,取消`,
      `${funnelSourceLabel('web')},4,3,2,1`,
      `${funnelSourceLabel('phone')},0,1,0,0`,
      `${funnelSourceLabel('line')},1,0,0,2`,
      '未記錄來源,2,0,0,0',
      '',
    ])
  })

  it('切到「從哪裡知道我們」匯出的是那一張表，欄名與檔名跟著換', async () => {
    const wrapper = await mountAnalytics()
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 'referral')
    await flushPromises()
    await click(wrapper, 'analytics-csv-dimension')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-從哪裡知道我們-義華-開站至今-${today}.csv`)
    expect(lines[0]).toBe(`${CSV_BOM}從哪裡知道,送出,確認,完成,取消`)
    expect(lines).toHaveLength(4) // 表頭＋兩列＋結尾換行
    expect(lines[1]!.endsWith(',5,3,2,0')).toBe(true)
    expect(lines[2]).toBe('未填寫,3,1,1,1')
  })

  it('選了近 30 天，檔名寫實際日期區間（斜線換成減號）', async () => {
    const wrapper = await mountAnalytics()
    const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === '期間' || item.attributes('aria-label') === '期間')!
    select.vm.$emit('update:modelValue', '30')
    await flushPromises()
    await click(wrapper, 'analytics-csv-entries')
    expect(lastDownload().filename).toMatch(new RegExp(`^招生統計-參觀預約-預約鈕點擊-義華-\\d{4}-\\d{2}-\\d{2}–${today}-${today}\\.csv$`))
  })

  it('「預約鈕點擊」欄名同畫面、照畫面的合計由多到少排', async () => {
    const wrapper = await mountAnalytics()
    await click(wrapper, 'analytics-csv-entries')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-預約鈕點擊-義華-開站至今-${today}.csv`)
    expect(lines).toEqual([
      `${CSV_BOM}按鈕位置,預約表單,LINE,電話,外部網站`,
      '分校頁首屏,12,1,0,3',
      '頁首預約鈕,2,1,0,0',
      '',
    ])
  })

  it('這段期間沒有資料的表不顯示匯出鈕', async () => {
    const wrapper = await mountAnalytics({ ...funnel, by_source: [], by_referral: [], clicks_by_entry: [] })
    expect(wrapper.find('[data-test="analytics-csv-dimension"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="analytics-csv-entries"]').exists()).toBe(false)
  })

  it('下載失敗用 notifyError 提示，不讓錯誤飛出去', async () => {
    const wrapper = await mountAnalytics()
    vi.mocked(downloadCsv).mockImplementationOnce(() => { throw new Error('blocked') })
    await click(wrapper, 'analytics-csv-dimension')
    expect(notifyError).toHaveBeenCalledWith('匯出失敗，請再試一次。')
  })
})

// ---- 五校比較（BookingOutcomesSection）----

const rate = (numerator: number, denominator: number) =>
  ({ value: denominator ? Math.round((numerator / denominator) * 1000) / 10 : null, numerator, denominator })

function counts(over: Partial<OutcomeCountsOut> = {}): OutcomeCountsOut {
  const base = {
    cases: 8, web_cases: 7, excluded_cases: 0, upcoming: 1, awaiting_attendance: 1, completed: 2, no_show: 1, cancelled: 2,
    cancelled_by_reason: { parent: 1, staff: 0, hold_expired: 0, unknown: 1 },
    ...over,
  }
  const marked = base.completed + base.no_show
  return { ...base, attendance_rate: rate(base.completed, marked), no_show_rate: rate(base.no_show, marked), cancel_rate: rate(base.cancelled, base.cases) }
}
const EMPTY = { cases: 0, web_cases: 0, upcoming: 0, awaiting_attendance: 0, completed: 0, no_show: 0, cancelled: 0,
  cancelled_by_reason: { parent: 0, staff: 0, hold_expired: 0, unknown: 0 } }
const outcomeRow = (campusKey: string, over: Partial<OutcomeCountsOut> = {}, mode: string | null = 'slots', active = true): CampusOutcomeOut =>
  ({ ...counts(over), campus_key: campusKey, active, booking_mode: mode, open_now: { awaiting_attendance: 2, follow_up_due: 3 } })
const outcomes = (campuses: CampusOutcomeOut[]): BookingOutcomesOut => ({
  as_of: '2026-10-03T06:05:00Z', date_from: null, date_to: null, unit: 'visit_request', campuses, totals: counts(),
  open_now_totals: { awaiting_attendance: 4, follow_up_due: 6 },
})

async function mountOutcomes(data: BookingOutcomesOut) {
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser('super_admin', { campus_keys: ['yihua', 'minghua'] })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push('/admissions-stats?sub=booking')
  await router.isReady()
  vi.spyOn(api, 'get').mockResolvedValue(data as never)
  const wrapper = mount(BookingOutcomesSection, {
    props: { range: null, campusKey: 'yihua', periodLabel: '開站至今', showCompare: true },
    global: { plugins: [pinia, router, ElementPlus] },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('參觀預約統計匯出：各校預約（2026-11-20 起原「五校比較」改名）', () => {
  it('欄名同畫面（「現在」標籤併進欄名）；比率沒有分母寫空白、停用的校區照畫面寫；最後一列是合計', async () => {
    const wrapper = await mountOutcomes(outcomes([
      outcomeRow('yihua'),
      outcomeRow('minghua', EMPTY, 'phone'),
      outcomeRow('chongde', {}, 'line', false),
    ]))
    await click(wrapper, 'analytics-csv-compare')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-各校預約-開站至今-${today}.csv`)
    expect(lines).toEqual([
      `${CSV_BOM}校區,預約方式,預約案件,已到場,未到場,到場率,已取消,取消率,待標記到場（現在）,參觀前到期待追蹤（現在）`,
      '義華,自選場次,8,2,1,66.7%,2,25.0%,2,3',
      '明華,電話洽詢,0,0,0,,0,,2,3',
      '崇德（已停用）,LINE 官方帳號,8,2,1,66.7%,2,25.0%,2,3',
      '合計,,8,2,1,66.7%,2,25.0%,4,6',
      '',
    ])
  })

  it('檔名用畫面上這批資料的期間，不是剛換的選擇', async () => {
    const wrapper = await mountOutcomes(outcomes([outcomeRow('yihua')]))
    await wrapper.setProps({ periodLabel: '2026/09/01–2026/09/30' }) // 還沒重抓完，畫面仍是舊資料
    await click(wrapper, 'analytics-csv-compare')
    expect(lastDownload().filename).toBe(`招生統計-參觀預約-各校預約-開站至今-${today}.csv`)
  })

  it('沒有任何校區的資料時不顯示匯出鈕', async () => {
    const wrapper = await mountOutcomes(outcomes([]))
    expect(wrapper.find('[data-test="analytics-csv-compare"]').exists()).toBe(false)
  })
})

// ---- 預約孩子的班別（StatsDimensionTable 已有匯出，只傳檔名）----

const dist = (over: Partial<ClassDistributionOut> = {}): ClassDistributionOut => ({
  as_of: '2026-10-03T06:05:00Z', campus_key: 'yihua', date_from: null, date_to: null, school_year: 115, unit: 'visit_request',
  total: 9, grades: [{ grade: '幼幼班', count: 2 }, { grade: '小班', count: 3 }, { grade: '中班', count: 1 }, { grade: '大班', count: 0 }],
  out_of_range: 1, unrecorded: 2, excluded_cases: 0, ...over,
})

async function mountClasses(data: ClassDistributionOut) {
  vi.spyOn(api, 'get').mockResolvedValue(data as never)
  const wrapper = mount(ClassDistributionPanel, { props: { campusKey: 'yihua', range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('參觀預約統計匯出：預約孩子的班別', () => {
  it('欄名與每一列（含「不在幼幼班～大班」「沒有生日資料」）同畫面', async () => {
    const wrapper = await mountClasses(dist())
    await click(wrapper, 'stats-csv')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-預約孩子的班別-義華-115學年度-開站至今-${today}.csv`)
    expect(lines).toEqual([
      `${CSV_BOM}班別,預約案件`, '幼幼班,2', '小班,3', '中班,1', '大班,0', '不在幼幼班～大班,1', '沒有生日資料,2', '',
    ])
  })

  it('沒有預約案件時畫面不畫表，也沒有匯出鈕', async () => {
    const wrapper = await mountClasses(dist({ total: 0, grades: [], out_of_range: 0, unrecorded: 0 }))
    expect(wrapper.find('[data-test="stats-csv"]').exists()).toBe(false)
  })
})

// ---- 網站來源（2026-11-16）----

const touchRate = (value: number | null, numerator: number, denominator: number) => ({ value, numerator, denominator })
const touchCounts = (cases: number, completed: number, noShow: number, deposited: number) => ({
  cases, completed, no_show: noShow, deposited,
  attendance_rate: touchRate(completed + noShow ? Math.round((completed / (completed + noShow)) * 1000) / 10 : null, completed, completed + noShow),
  deposit_rate: touchRate(completed ? Math.round((deposited / completed) * 1000) / 10 : null, deposited, completed),
})
const attribution = (over: Partial<BookingAttributionOut> = {}): BookingAttributionOut => ({
  as_of: '2026-11-16T06:05:00Z', date_from: null, date_to: null, touch: 'last',
  rows: [
    { source: 'ads', ...touchCounts(3, 2, 1, 1), campaigns: [{ campaign: 'chatgpt-five-campuses', ...touchCounts(2, 2, 0, 1) }] },
    { source: 'unrecorded', ...touchCounts(4, 1, 0, 0), campaigns: [] },
  ],
  totals: touchCounts(7, 3, 1, 1),
  delays: { same_day: 2, days_1_3: 1, days_4_7: 0, days_8_30: 0, days_31_plus: 0, unrecorded: 4 },
  median_days: 0,
  delay_rows: [{ source: 'facebook', cases: 3, same_day: 2, days_1_3: 1, days_4_7: 0, days_8_30: 0, days_31_plus: 0, median_days: 0 }],
  source_paths: [
    { first: 'facebook', last: 'ads', ...touchCounts(3, 2, 1, 1) },
    { first: 'unrecorded', last: 'unrecorded', ...touchCounts(4, 1, 0, 0) },
  ],
  referral_rows: [
    { referral: 'friends_family', cases: 2, sources: [{ source: 'facebook', cases: 2 }] },
    { referral: 'none', cases: 1, sources: [{ source: 'facebook', cases: 1 }] },
  ],
  remembered: { shown: 0, opened: 0, opened_without_email: 0, dismissed: 0, first_day: null },
  ...over,
})

describe('參觀預約統計：網站來源', () => {
  it('來源一列、活動代碼接在下面；匯出欄名與每一列同畫面；切「第一次進站」會重查', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(attribution() as never)
    const wrapper = mount(BookingAttributionPanel, { props: { campusKey: 'yihua', range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(get).toHaveBeenLastCalledWith('/admin/analytics/booking-attribution?campus_key=yihua&touch=last')
    expect(wrapper.text()).toContain('7 件官網預約中有 3 件記得到第一次進站的日期')
    expect(wrapper.text()).toContain('第一次來源 × 預約前最後外部來源')
    expect(wrapper.text()).not.toContain('這台裝置記住預約')
    await click(wrapper, 'stats-csv')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-網站來源-預約前最後來源-義華-開站至今-${today}.csv`)
    expect(lines).toEqual([
      `${CSV_BOM}來源,預約,已到場,未到場,到場率,預繳,預繳率`,
      '付費廣告,3,2,1,66.7%,1,50.0%',
      '付費廣告・chatgpt-five-campuses,2,2,0,100.0%,1,50.0%',
      '沒有記錄,4,1,0,100.0%,0,0.0%',
      '',
    ])
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 'first')
    await flushPromises()
    expect(get).toHaveBeenLastCalledWith('/admin/analytics/booking-attribution?campus_key=yihua&touch=first')
  })

  it('2026-11-19：組合帶到場預繳、天數依第一次來源、自填對照只列出現的來源、記住預約有次數才顯示', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(attribution({
      source_paths: [{ first: 'ads', last: 'search', ...touchCounts(2, 1, 0, 1) }, { first: 'direct', last: 'no_external', ...touchCounts(1, 0, 0, 0) }],
      remembered: { shown: 5, opened: 2, opened_without_email: 1, dismissed: 1, first_day: '2026-11-19' },
    }) as never)
    const wrapper = mount(BookingAttributionPanel, { props: { campusKey: 'yihua', range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.find('[data-test="attribution-ad-assists"]').text()).toContain('2 件')
    expect(wrapper.text()).toContain('之後只直接進站')
    const buttons = wrapper.findAll('[data-test="stats-csv"]')
    expect(buttons).toHaveLength(5)
    await buttons[1]!.trigger('click')
    expect(lastDownload().lines.slice(0, 2)).toEqual([
      `${CSV_BOM}第一次來源,預約前最後外部來源,預約,已到場,未到場,到場率,預繳,預繳率`,
      '付費廣告,搜尋引擎,2,1,0,100.0%,1,100.0%',
    ])
    await buttons[2]!.trigger('click')
    expect(lastDownload().lines.slice(0, 2)).toEqual([
      `${CSV_BOM}第一次來源,預約,當天,1–3 天,4–7 天,8–30 天,31 天以上,中位數`,
      'Facebook,3,2,1,0,0,0,0 天',
    ])
    await buttons[3]!.trigger('click')
    expect(lastDownload().lines.slice(0, 3)).toEqual([`${CSV_BOM}家長自填,預約,Facebook`, '親友介紹,2,2', '沒有勾,1,1'])
    await buttons[4]!.trigger('click')
    expect(lastDownload().lines[3]).toBe('按「修改或取消」的沒留 Email 家長,1')
  })

  // 2026-12-23：讀不到時留著上一次的數字，但換了校區就不能留——會被看成這一校的到場與預繳。
  it('讀不到：換期間或分法時留著並寫明是哪一種，換校區時不留上一校的數字', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(attribution() as never)
    const wrapper = mount(BookingAttributionPanel, { props: { campusKey: 'yihua', range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    get.mockRejectedValue(new Error('down'))
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 'first')
    await flushPromises()
    expect(wrapper.get('[data-test="load-failure"]').text()).toContain('讀不到網站來源。下面還是「預約前最後來源」開站至今的數字。')
    expect(wrapper.findAll('table').length).toBeGreaterThan(0)
    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    expect(wrapper.get('[data-test="load-failure"]').text()).toBe('讀不到網站來源。重新載入')
    expect(wrapper.findAll('table')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('義華校')
  })

  it('不指定校區時看授權校區合計：不帶 campus_key、檔名寫授權校區合計', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(attribution() as never)
    const wrapper = mount(BookingAttributionPanel, { props: { campusKey: null, range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(get).toHaveBeenLastCalledWith('/admin/analytics/booking-attribution?touch=last')
    expect(wrapper.text()).toContain('網站來源・授權校區合計')
    expect(wrapper.get('.analytics-meta').text()).not.toContain('不分裝置')
    await click(wrapper, 'stats-csv')
    expect(lastDownload().filename).toBe(`招生統計-參觀預約-網站來源-預約前最後來源-授權校區合計-開站至今-${today}.csv`)
  })

  // 2026-12-16：成效統計上面選了只看手機或電腦時，案件不分裝置要寫在涵蓋範圍。
  it('成效統計選了單一裝置時，涵蓋範圍寫「不分裝置」', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(attribution() as never)
    const wrapper = mount(BookingAttributionPanel, { props: { campusKey: null, range: null, periodLabel: '開站至今', deviceFiltered: true }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.get('.analytics-meta').text()).toContain('授權校區合計，不分裝置')
  })

  it('這段期間沒有官網預約時不畫表、沒有匯出鈕', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(attribution({ rows: [], totals: touchCounts(0, 0, 0, 0) }) as never)
    const wrapper = mount(BookingAttributionPanel, { props: { campusKey: 'yihua', range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.text()).toContain('這段期間沒有官網送出的預約')
    expect(wrapper.find('[data-test="stats-csv"]').exists()).toBe(false)
  })
})

// ---- 每日變化（DailyBars 的「每日數字」）----

const day = (date: string, over: Partial<EventTrendOut['days'][number]> = {}) =>
  ({ day: date, request_created: 0, visit_completed: 0, visit_cancelled: 0, clicks: 0, ...over })
const trend = (over: Partial<EventTrendOut> = {}): EventTrendOut => ({
  as_of: '2026-10-03T06:05:00Z', campus_key: 'yihua', date_from: '2026-09-30', date_to: '2026-10-02', truncated: false, unit: 'event',
  days: [day('2026-09-30', { request_created: 2, clicks: 1 }), day('2026-10-01', { request_created: 4, clicks: 8 }), day('2026-10-02')],
  ...over,
})

async function mountTrend(data: EventTrendOut) {
  vi.spyOn(api, 'get').mockResolvedValue(data as never)
  const wrapper = mount(EventTrendPanel, { props: { campusKey: 'yihua', range: null, periodLabel: '開站至今' }, global: { plugins: [ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('參觀預約統計匯出：每日變化', () => {
  it('匯出「每日數字」那張表：日期寫完整西元年、順序同畫面（新的在上），檔名寫項目與實際畫出的期間', async () => {
    const wrapper = await mountTrend(trend())
    await click(wrapper, 'daily-bars-csv')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-每日送出需求-義華-2026-09-30–2026-10-02-${today}.csv`)
    expect(lines).toEqual([`${CSV_BOM}日期,送出需求次數`, '2026/10/02,0', '2026/10/01,4', '2026/09/30,2', ''])
  })

  it('切到預約鈕點擊，匯出的是點擊數、檔名跟著換', async () => {
    const wrapper = await mountTrend(trend())
    wrapper.findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 'clicks')
    await flushPromises()
    await click(wrapper, 'daily-bars-csv')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`招生統計-參觀預約-每日預約鈕點擊-義華-2026-09-30–2026-10-02-${today}.csv`)
    expect(lines.slice(0, 4)).toEqual([`${CSV_BOM}日期,預約鈕點擊次數`, '2026/10/02,0', '2026/10/01,8', '2026/09/30,1'])
  })

  it('這段期間沒有資料時不顯示匯出鈕', async () => {
    const wrapper = await mountTrend(trend({ days: [] }))
    expect(wrapper.find('[data-test="daily-bars-csv"]').exists()).toBe(false)
  })
})

// ---- 總覽的每日數字與網頁速度（2026-12-23 起原「官網瀏覽與速度」拆成這兩處；各頁的匯出在 engagement.test.ts）----

async function mountOverview(replies: AnalyticsReplies = {}) {
  vi.spyOn(api, 'get').mockImplementation(analyticsReply(replies))
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push('/analytics')
  const wrapper = mount(OverviewPanel, { global: { plugins: [createPinia(), router, ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

async function mountSpeed(vitals = [vital('CLS', 'mobile', 0.02, 50), vital('LCP', 'mobile', 3200, 50, 'needs_improvement'), vital('LCP', 'desktop', 5100, 3, 'poor')]) {
  vi.spyOn(api, 'get').mockResolvedValue(trafficSummary({ vitals }) as never)
  const wrapper = mount(SpeedPanel, { global: { plugins: [ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('成效統計匯出：總覽的每日數字與網頁速度', () => {
  it('每日造訪：造訪、線上預約、瀏覽次數三欄，新的在上；全站合計所以檔名寫「官網全站」', async () => {
    const wrapper = await mountOverview()
    await click(wrapper, 'daily-bars-csv')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`成效統計-每日造訪-官網全站-2026-11-26–2026-12-23-${today}.csv`)
    expect(lines).toHaveLength(DAILY.length + 2)
    expect(lines.slice(0, 3)).toEqual([`${CSV_BOM}日期,造訪次數,線上預約,瀏覽次數`, '2026/12/23,9,1,27', '2026/12/22,13,0,39'])
    // 檔案每一列和畫面上「每日數字」的每一列一一對應。
    expect(wrapper.findAll('.daily-bars__table tbody tr')).toHaveLength(DAILY.length)
  })

  it('沒有預約權限、瀏覽次數讀不到：那兩欄不出現，不寫成 0', async () => {
    const wrapper = await mountOverview({
      engagement: (days) => engagementSummary({ days, campuses: engagementSummary().campuses.map((row) => ({ ...row, bookings: null })), daily: DAILY.map((item) => ({ ...item, bookings: null })) }),
      traffic: () => new Error('down'),
    })
    await click(wrapper, 'daily-bars-csv')
    expect(lastDownload().lines.slice(0, 2)).toEqual([`${CSV_BOM}日期,造訪次數`, '2026/12/23,9'])
  })

  it('匯出失敗用 notifyError 提示，不讓錯誤飛出去', async () => {
    const wrapper = await mountSpeed()
    vi.mocked(downloadCsv).mockImplementationOnce(() => { throw new Error('blocked') })
    await click(wrapper, 'analytics-csv-vitals')
    expect(notifyError).toHaveBeenCalledWith('匯出失敗，請再試一次。')
  })

  it('網頁速度：欄名同畫面，每格寫畫面上的數值、評等與量測次數；沒有資料的格子空白', async () => {
    const wrapper = await mountSpeed()
    await click(wrapper, 'analytics-csv-vitals')
    const { filename, lines } = lastDownload()
    expect(filename).toBe(`成效統計-網頁速度-官網全站-2026-11-26–2026-12-23-${today}.csv`)
    expect(lines).toEqual([
      `${CSV_BOM}項目,手機,電腦`,
      '主畫面出現,3.2 秒 需要改善 量測 50 次,5.1 秒 樣本太少 量測 3 次',
      '版面跳動,0.02 良好 量測 50 次,',
      '',
    ])
  })

  it('沒有速度資料時不顯示匯出鈕', async () => {
    expect((await mountSpeed([])).find('[data-test="analytics-csv-vitals"]').exists()).toBe(false)
  })
})

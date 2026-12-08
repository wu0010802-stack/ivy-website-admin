import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { ElSelect } from 'element-plus'
import StatsTab from '../components/admissions/StatsTab.vue'
import NoDepositList from '../components/admissions/NoDepositList.vue'
import type { AdmissionsStats } from '../api/types'
import { taipeiToday } from '../admissions/academic'
import { button, cleanup, deferred, emptyWithdrawReasons, mockGet, mountWith, openStatsSub, pathsTo, potentialData, queryOf, statsTabLabels, areaCompare } from './admissionsTestKit'

vi.mock('../components/admissions/area/AreaTab.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'AreaTab',
      props: ['campusKey', 'schoolYear', 'semester', 'csvName', 'emptyText', 'view'],
      emits: ['open-records', 'update:view', 'period'],
      setup: () => () => h('div', { class: 'area-tab-stub' }),
    }),
  }
})
vi.mock('../components/analytics/BookingStatsPane.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'BookingStatsPane',
      props: ['campusKey', 'campusKeys'],
      setup: () => () => h('div', { class: 'booking-stats-stub' }),
    }),
  }
})
vi.mock('../components/admissions/JourneyTab.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'JourneyTab',
      props: ['campusKey', 'filter'],
      emits: ['update:filter'],
      setup: () => () => h('div', { class: 'journey-tab-stub' }),
    }),
  }
})
vi.mock('../components/admissions/ads/AdsTab.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ name: 'AdsTab', props: ['active'], setup: () => () => h('div', { class: 'ads-tab-stub' }) }) }
})
vi.mock('../components/admissions/imports/ImportsTab.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ name: 'ImportsTab', props: ['campusKey', 'active'], setup: () => () => h('div', { class: 'imports-tab-stub' }) }) }
})
vi.mock('../utils/csv', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/csv')>()), downloadCsv: vi.fn() }))
import { downloadCsv } from '../utils/csv'

afterEach(cleanup)

type Rate = number | null
const snap = (visit: number, deposit: number, enrolled: number, transfer: number, pending: number, effective: number,
  v2d: Rate, v2e: Rate, d2e: Rate, e2e: Rate) => ({
  visit, deposit, enrolled, transfer_term: transfer, pending_deposit: pending, effective_deposit: effective,
  visit_to_deposit_rate: v2d, visit_to_enrolled_rate: v2e, deposit_to_enrolled_rate: d2e, effective_to_enrolled_rate: e2e,
})
const EMPTY = snap(0, 0, 0, 0, 0, 0, null, null, null, null)
const diff = (current: number, previous: number) => ({ current, previous, delta: current - previous })
const rateDiff = (current: Rate, previous: Rate, delta: Rate) => ({ current, previous, delta })

function stats(changes: Partial<AdmissionsStats> = {}): AdmissionsStats {
  return {
    as_of: '2026-10-01T04:00:00Z',
    filters: { campus_key: 'yihua', school_year: 115, semester: 1, reference_month: null },
    reference_month: '115.09',
    kpi: { ...snap(9, 5, 2, 1, 2, 4, 55.6, 22.2, 40, 50), unique_visit: 8, unique_deposit: 4 },
    decision_summary: {
      current_month: snap(5, 1, 0, 0, 1, 1, 20, 0, 0, 0), rolling_30d: snap(6, 2, 0, 1, 1, 1, 33.3, 0, 0, 0),
      rolling_90d: snap(7, 3, 1, 1, 1, 2, 42.9, 14.3, 33.3, 50), ytd: snap(8, 4, 1, 1, 2, 3, 50, 12.5, 25, 33.3),
    },
    funnel_snapshot: { visit: 5, deposit: 1, enrolled: 0, transfer_term: 0, effective_deposit: 1, pending_deposit: 1 },
    month_over_month: {
      current_month: '115.09', previous_month: '115.08',
      visit: diff(5, 3), deposit: diff(1, 3), enrolled: diff(0, 1), effective_deposit: diff(1, 2), pending_deposit: diff(1, 1),
      visit_to_deposit_rate: rateDiff(20, 100, -80), visit_to_enrolled_rate: rateDiff(0, 33.3, -33.3),
      deposit_to_enrolled_rate: rateDiff(0, 33.3, -33.3), effective_to_enrolled_rate: rateDiff(0, 50, -50),
    },
    alerts: [{
      code: 'FUNNEL_DROP', level: 'warning', title: '本月預繳比過去慢',
      message: '115.09 參觀的 15 位家長，依過去的預繳速度到今天應有約 6.0 筆預繳，實際預繳過 1 筆（含之後退出）。', target_tab: 'records', target_filter: { month: '115.09' },
    }],
    top_action_queue: [
      { code: 'FOLLOW_HIGH_POTENTIAL', title: '查看高風險未預繳', description: '目前有 2 筆高潛力名單逾期未追。',
        target_tab: 'nodeposit', target_filter: { priority: 'high', overdue_days: 14 } },
      { code: 'REVIEW_CURRENT_MONTH', title: '查看本月明細', description: '切換到 115.09 明細，檢查本月漏斗掉點。',
        target_tab: 'records', target_filter: { month: '115.09' } },
    ],
    monthly: [
      { month: '114.12', ...snap(1, 1, 1, 0, 0, 1, 100, 100, 100, 100) },
      { month: '115.08', ...snap(3, 3, 1, 1, 1, 2, 100, 33.3, 33.3, 50) },
      { month: '115.09', ...snap(5, 1, 0, 0, 1, 1, 20, 0, 0, 0) },
    ],
    by_year: [
      { year: '114', ...snap(1, 1, 1, 0, 0, 1, 100, 100, 100, 100) },
      { year: '115', ...snap(8, 4, 1, 1, 2, 3, 50, 12.5, 25, 33.3) },
    ],
    by_grade: [
      { grade: '小班', visit: 5, deposit: 3, enrolled: 1, visit_to_deposit_rate: 60, visit_to_enrolled_rate: 20, deposit_to_enrolled_rate: 33.3, visit_to_deposit_range: { low: 40, high: 72.4 } },
      { grade: '中班', visit: 2, deposit: 2, enrolled: 1, visit_to_deposit_rate: 100, visit_to_enrolled_rate: 50, deposit_to_enrolled_rate: 50, visit_to_deposit_range: { low: 44, high: 79.3 } },
      { grade: '幼幼班', visit: 1, deposit: 0, enrolled: 0, visit_to_deposit_rate: 0, visit_to_enrolled_rate: 0, deposit_to_enrolled_rate: null, visit_to_deposit_range: { low: 30.6, high: 68.6 } },
      { grade: '未填寫', visit: 1, deposit: 0, enrolled: 0, visit_to_deposit_rate: 0, visit_to_enrolled_rate: 0, deposit_to_enrolled_rate: null, visit_to_deposit_range: { low: 30.6, high: 68.6 } },
    ],
    month_grade: {
      '114.12': { 中班: 1, 合計: 1 },
      '115.08': { 小班: 2, 中班: 1, 合計: 3 },
      '115.09': { 小班: 3, 幼幼班: 1, 未填寫: 1, 合計: 5 },
    },
    by_source: [
      { source: 'Facebook', visit: 5, deposit: 4, visit_to_deposit_rate: 80, visit_to_deposit_range: { low: 46.9, high: 78.4 } },
      { source: '親友介紹', visit: 2, deposit: 1, visit_to_deposit_rate: 50, visit_to_deposit_range: { low: 35.5, high: 71.8 } },
      { source: 'Google 評論', visit: 1, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: { low: 30.6, high: 68.6 } },
      { source: '未填寫', visit: 1, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: { low: 30.6, high: 68.6 } },
    ],
    // 這批來源沒有相近寫法：合併後和原文一樣，只多空的 variants。
    by_source_merged: [
      { source: 'Facebook', visit: 5, deposit: 4, visit_to_deposit_rate: 80, visit_to_deposit_range: { low: 46.9, high: 78.4 }, variants: [] },
      { source: '親友介紹', visit: 2, deposit: 1, visit_to_deposit_rate: 50, visit_to_deposit_range: { low: 35.5, high: 71.8 }, variants: [] },
      { source: 'Google 評論', visit: 1, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: { low: 30.6, high: 68.6 }, variants: [] },
      { source: '未填寫', visit: 1, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: { low: 30.6, high: 68.6 }, variants: [] },
    ],
    top_source_names: ['Facebook', '親友介紹', 'Google 評論', '未填寫'],
    by_tour_guide: [
      { tour_guide: '林老師', visit: 5, deposit: 3, visit_to_deposit_rate: 60, visit_to_deposit_range: { low: 40, high: 72.4 }, by_grade: { 小班: { visit: 5, deposit: 3 } } },
      { tour_guide: '張老師', visit: 3, deposit: 2, visit_to_deposit_rate: 66.7, visit_to_deposit_range: { low: 39.7, high: 74.4 },
        by_grade: { 中班: { visit: 2, deposit: 2 }, 幼幼班: { visit: 1, deposit: 0 } } },
      { tour_guide: '未填寫', visit: 1, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: { low: 30.6, high: 68.6 }, by_grade: { 未填寫: { visit: 1, deposit: 0 } } },
    ],
    tour_guide_source_cross: {
      sources: ['Facebook', '親友介紹', 'Google 評論', '未填寫'],
      tour_guides: [
        { tour_guide: '林老師', sources: { Facebook: 4, 親友介紹: 1, 'Google 評論': 0, 未填寫: 0 }, total: 5 },
        { tour_guide: '張老師', sources: { Facebook: 1, 親友介紹: 1, 'Google 評論': 1, 未填寫: 0 }, total: 3 },
        { tour_guide: '未填寫', sources: { Facebook: 0, 親友介紹: 0, 'Google 評論': 0, 未填寫: 1 }, total: 1 },
      ],
    },
    no_deposit_reasons: [
      { reason: '時程未到／仍在觀望', count: 2, by_grade: { 小班: 1, 未填寫: 1 }, priority: 'high' },
      { reason: '未分類', count: 1, by_grade: { 幼幼班: 1 }, priority: null },
    ],
    no_deposit_total: 3,
    no_deposit_priority: { high: 2, medium: 0, low: 0, other: 1 },
    no_deposit_summary: { high_potential_count: 2, overdue_followup_count: 3, cold_count: 0, high_potential_backlog_count: 2 },
    withdraw_reasons: [
      { reason: '費用考量', deposited: 1, enrolled: 1, total: 2 },
      { reason: '搬家／距離因素', deposited: 0, enrolled: 0, total: 0 },
      { reason: '未分類', deposited: 1, enrolled: 0, total: 1 },
    ],
    withdraw_total: 3,
    deposit_timing: { status: 'insufficient', visits: 3, deposited: 0, missing_time: 6, min_events: 10, checkpoints: [], half_by_day: null },
    deposit_pace: { evaluable: false, reason: 'insufficient_baseline', month: '115.09', visits: 3, expected: null, observed: 0, slow: false },
    ...changes,
  }
}

function emptyStats(): AdmissionsStats {
  return stats({
    reference_month: null,
    kpi: { ...EMPTY, unique_visit: 0, unique_deposit: 0 },
    decision_summary: { current_month: EMPTY, rolling_30d: EMPTY, rolling_90d: EMPTY, ytd: EMPTY },
    funnel_snapshot: { visit: 0, deposit: 0, enrolled: 0, transfer_term: 0, effective_deposit: 0, pending_deposit: 0 },
    month_over_month: {
      current_month: null, previous_month: null,
      visit: diff(0, 0), deposit: diff(0, 0), enrolled: diff(0, 0), effective_deposit: diff(0, 0), pending_deposit: diff(0, 0),
      visit_to_deposit_rate: rateDiff(null, null, null), visit_to_enrolled_rate: rateDiff(null, null, null),
      deposit_to_enrolled_rate: rateDiff(null, null, null), effective_to_enrolled_rate: rateDiff(null, null, null),
    },
    alerts: [], top_action_queue: [], monthly: [], by_year: [], by_grade: [], month_grade: {}, by_source: [], by_source_merged: [],
    top_source_names: [], by_tour_guide: [], tour_guide_source_cross: { tour_guides: [], sources: [] }, no_deposit_reasons: [],
    no_deposit_total: 0, no_deposit_priority: { high: 0, medium: 0, low: 0, other: 0 },
    no_deposit_summary: { high_potential_count: 0, overdue_followup_count: 0, cold_count: 0, high_potential_backlog_count: 0 },
    withdraw_reasons: emptyWithdrawReasons(), withdraw_total: 0,
  })
}

const props = (changes: Record<string, unknown> = {}) => ({ campusKey: 'yihua', schoolYear: 115, semester: 1, campusKeys: ['yihua'], ...changes })
type Dom = Omit<DOMWrapper<Element>, 'exists'>
const cells = (row: Dom) => row.findAll('th, td').map((cell) => cell.text())
const block = (root: VueWrapper | Dom, title: string) =>
  root.findAll('.stats-block').find((section) => section.get('.stats-block__title').text() === title)!
const headers = (section: Dom) => section.findAll('thead th').map((th) => th.text())
const bodyRows = (section: Dom) => section.findAll('tbody tr').map(cells)
const activeTab = (wrapper: VueWrapper) => wrapper.get('.stats-tab[aria-selected="true"]').text()

const openSubTab = openStatsSub

describe('統計分頁：總覽', () => {
  it('依頁首校區與學期查詢；決策摘要四張卡、月比徽章、快照、月比、月度與年度表', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    expect(queryOf(pathsTo(get, '/admin/admissions/stats')[0]!).toString()).toBe('campus_key=yihua&school_year=115&semester=1')
    const overview = wrapper.get('#stats-pane-overview')
    expect(overview.get('.decision h3').text()).toBe('主管決策摘要')
    // 參考月份只在標題列一處：選單（沒選時 placeholder 寫「最新（115.09）」），不再另有一行文字。
    expect(overview.get('.decision__tools .stats-month-field').text()).toContain('參考月份')
    expect(overview.get('.decision__tools .stats-month').text()).toContain('最新（115.09）')
    expect(overview.find('.decision__tools > .hint').exists()).toBe(false)
    expect(overview.get('.decision__badge').text()).toBe('▼ 月比預繳率 -80.0 個百分點')
    expect(overview.findAll('.decision__card h4').map((n) => n.text())).toEqual(['本月', '近 30 天', '近 90 天', '年度累計'])
    expect(overview.findAll('.decision__visit').map((n) => n.text())).toEqual(['5 人次', '6 人次', '7 人次', '8 人次'])
    expect(overview.findAll('.decision__card')[2]!.text()).toContain('預繳率42.9%')
    expect(overview.findAll('.decision__foot').map((n) => n.text())[3]).toBe('預繳 4 · 註冊 1')
    // 本月漏斗快照：參觀 5 → 轉預繳 20.0% → 預繳 1 → 轉註冊 0.0% → 註冊 0；待轉換 1。
    expect(overview.get('.snapshot').text().replace(/\s+/g, '')).toBe('本月漏斗快照參觀5轉預繳20.0%預繳1轉註冊0.0%註冊0待轉換（預繳未註冊）1')
    expect(overview.get('.mom').text().replace(/\s+/g, '')).toContain('對比月份115.09/115.08')
    expect(headers(block(overview, '月度明細表'))).toEqual([
      '月份', '參觀人數', '預繳人數', '註冊人數', '轉其他學期', '有效預繳', '預繳未註冊', '參觀→預繳率', '參觀→註冊率', '排除轉期→註冊率',
    ])
    expect(bodyRows(block(overview, '月度明細表'))[1]).toEqual(['115.08', '3', '3', '1', '1', '2', '1', '100.0%', '33.3%', '50.0%'])
    expect(bodyRows(block(overview, '年度統計')).map((row) => row[0])).toEqual(['114年', '115年'])
    expect(overview.text()).toContain('有效預繳＝預繳且沒有轉其他學期')
  })

  it('比率是 null 就寫「—」，不寫 0', async () => {
    mockGet({
      '/admin/admissions/stats': stats({
        decision_summary: { ...stats().decision_summary, rolling_30d: EMPTY },
        month_over_month: { ...stats().month_over_month, visit_to_deposit_rate: rateDiff(20, null, null) },
      }),
    })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const rolling = wrapper.findAll('.decision__card')[1]!
    expect(rolling.text()).toContain('預繳率—')
    expect(rolling.text()).toContain('註冊率—')
    expect(rolling.text()).not.toContain('0.0%')
    expect(wrapper.get('.decision__badge').text()).toBe('月比預繳率 —')
  })

  it('月比沒有值：只寫「—」不加趨勢符號；有值時符號照舊', async () => {
    mockGet({
      '/admin/admissions/stats': stats({
        month_over_month: {
          ...stats().month_over_month,
          visit_to_deposit_rate: rateDiff(20, null, null), visit_to_enrolled_rate: rateDiff(0, 33.3, -33.3),
        },
      }),
    })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const badge = wrapper.get('.decision__badge').text()
    expect(badge).not.toContain('–')
    expect(badge).toContain('—')
    const [noValue, withValue] = wrapper.findAll('.mom__list dd').map((n) => n.text())
    expect(noValue).not.toContain('–')
    expect(noValue).toContain('—')
    expect(withValue).toBe('▼ -33.3 個百分點')
  })

  it('本月漏斗快照的轉換率與「本月」卡同一個值（讀後端，不自己五入）', async () => {
    const base = stats()
    mockGet({
      '/admin/admissions/stats': stats({
        decision_summary: { ...base.decision_summary, current_month: snap(16, 1, 0, 0, 1, 1, 6.2, 0, 0, 0) },
        funnel_snapshot: { visit: 16, deposit: 1, enrolled: 0, transfer_term: 0, effective_deposit: 1, pending_deposit: 1 },
      }),
    })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    expect(wrapper.findAll('.decision__card')[0]!.text()).toContain('預繳率6.2%')
    const snapshot = wrapper.get('.snapshot').text().replace(/\s+/g, '')
    expect(snapshot).toContain('轉預繳6.2%')
    expect(snapshot).not.toContain('6.3%')
  })

  it('說明各在用得到的地方：警示卡裡「警示怎麼比預繳速度」，有區間條的表上「怎麼看可能範圍」；頁面頂端不再有', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const overview = wrapper.get('#stats-pane-overview')
    const pace = overview.get('[data-test="pace-explainer"]')
    expect(pace.element.tagName).toBe('DETAILS')
    expect(pace.attributes('open')).toBeUndefined()
    expect(pace.get('summary').text()).toBe('警示怎麼比預繳速度')
    expect(pace.text()).toContain('依過去的速度，算到今天應該有幾筆預繳再比較')
    expect(overview.find('[data-test="stats-explainer"]').exists()).toBe(false)

    const grade = block(await openSubTab(wrapper, '班別分析'), '班別統計')
    const explainer = grade.get('[data-test="stats-explainer"]')
    expect(explainer.element.tagName).toBe('DETAILS')
    expect(explainer.attributes('open')).toBeUndefined()
    expect(explainer.get('summary').text()).toBe('怎麼看可能範圍')
    expect(explainer.text()).toContain('3 筆裡 3 筆不代表比較好')
  })

  it('警示與行動入口：統計內的跳子分頁，「訪視明細」交給頁面切分頁並帶月份', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const alert = wrapper.get('.alert-item')
    expect(alert.text().replace(/\s+/g, '')).toBe('中本月預繳比過去慢115.09參觀的15位家長，依過去的預繳速度到今天應有約6.0筆預繳，實際預繳過1筆（含之後退出）。')
    await alert.trigger('click')
    expect(wrapper.emitted('open-records')).toEqual([[{ month: '115.09' }]])

    await wrapper.findAll('.action-item')[0]!.trigger('click')
    await flushPromises()
    expect(activeTab(wrapper)).toBe('未預繳與退出原因')
  })
})

describe('統計分頁：子分頁由 sub 控制（X2a 3A）', () => {
  it('sub 決定現在的子分頁；點子分頁回報 update:sub，不自己改（父層放網址）', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'nodeposit' }) })
    expect(activeTab(wrapper)).toBe('未預繳與退出原因')
    const tab = wrapper.findAll('.stats-tab').find((item) => item.text() === '來源分析')!
    await tab.trigger('click')
    expect(wrapper.emitted('update:sub')).toEqual([['source']])
  })

  it('只看得到一校卻帶 sub=compare：退回總覽', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'compare' }) })
    expect(wrapper.emitted('update:sub')).toEqual([['overview']])
  })

  it('區域分析在接待之後、未預繳之前；sub=area 才掛，帶頁首條件、空狀態與匯出檔名；查看明細交給頁面', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'area' }) })
    expect(statsTabLabels(wrapper)).toEqual(['區域分析', '招生潛力與市佔率'])
    const tab = wrapper.findComponent({ name: 'AreaTab' })
    expect(tab.props()).toMatchObject({ campusKey: 'yihua', schoolYear: 115, semester: 1 })
    expect(tab.props('emptyText')).toContain('還沒有招生訪視')
    expect((tab.props('csvName') as (title: string) => string)('里排行')).toBe(`招生統計-里排行-義華-115 上學期-${taipeiToday()}.csv`)
    tab.vm.$emit('open-records', { area: '三民區' })
    expect(wrapper.emitted('open-records')).toEqual([[{ area: '三民區' }]])
  })

  it('區域分析的畫面狀態（模式、里、表格分頁）經 areaView 傳給 AreaTab 的 view，AreaTab 改了再往上傳；沒給就是預設', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const standalone = await mountWith(StatsTab, { props: props({ sub: 'area' }) })
    expect(standalone.wrapper.findComponent({ name: 'AreaTab' }).props('view')).toEqual({ map: null, village: '', table: 'village', year: null })
    cleanup()
    mockGet({ '/admin/admissions/stats': stats() })
    const areaView = { map: 'trend', village: '64000050015', table: 'school', year: null }
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'area', areaView }) })
    const tab = wrapper.findComponent({ name: 'AreaTab' })
    expect(tab.props('view')).toEqual(areaView)
    const next = { map: 'peers', village: '', table: 'village', year: null }
    tab.vm.$emit('update:view', next)
    expect(wrapper.emitted('update:areaView')).toEqual([[next]])
  })

  it('沒點開區域分析不掛（不讀區域 API）', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findComponent({ name: 'AreaTab' }).exists()).toBe(false)
  })
})

describe('統計分頁：參觀預約（2026-10-13 從成效統計搬來）', () => {
  it('排在五校比較之後、預約全程之前；sub=booking 才掛，拿頁首校區與看得到的校區；資料時間（.stats-asof）不顯示', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'booking', campusKeys: ['yihua', 'minghua'] }) })
    // 只列這一類（參觀預約）的分頁；分類列有四類，「資料匯入」另在分類旁。
    expect(statsTabLabels(wrapper)).toEqual(['預約成效', '預約全程'])
    expect(wrapper.findAll('.stats-nav__cats .status-tab').map((item) => item.text())).toEqual(['招生轉換', '參觀預約', '區域與市場', '五校與廣告'])
    expect(wrapper.get('.stats-nav__imports').text()).toBe('資料匯入')
    const pane = wrapper.findComponent({ name: 'BookingStatsPane' })
    expect(pane.props()).toMatchObject({ campusKey: 'yihua', campusKeys: ['yihua', 'minghua'] })
    expect(wrapper.find('.stats-asof').exists()).toBe(false)
    expect(wrapper.find('[data-test="stats-explainer"]').exists()).toBe(false)
  })

  it('沒點開參觀預約不掛；切回總覽時資料時間回來', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findComponent({ name: 'BookingStatsPane' }).exists()).toBe(false)
    expect(wrapper.find('.stats-asof').exists()).toBe(true)
    await openSubTab(wrapper, '預約成效')
    expect(wrapper.emitted('update:sub')?.at(-1)).toEqual(['booking'])
  })

  it('招生統計還在讀或讀失敗時，參觀預約照樣看得到；讀失敗時子分頁列也在，切得過去', async () => {
    const pending = deferred<AdmissionsStats>()
    mockGet({ '/admin/admissions/stats': () => pending.promise })
    const loading = await mountWith(StatsTab, { props: props({ sub: 'booking' }) })
    expect(loading.wrapper.findComponent({ name: 'BookingStatsPane' }).exists()).toBe(true)
    expect(loading.wrapper.find('.el-skeleton').exists()).toBe(false)
    cleanup()

    mockGet({ '/admin/admissions/stats': () => { throw new Error('network') } })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.get('.el-alert').text()).toContain('無法讀取統計資料，請重新載入。')
    expect(wrapper.findAll('.stats-nav__cats .status-tab').map((item) => item.text())).toContain('參觀預約')
    await openSubTab(wrapper, '預約成效')
    expect(wrapper.emitted('update:sub')?.at(-1)).toEqual(['booking'])
    await wrapper.setProps({ sub: 'booking' })
    await flushPromises()
    expect(wrapper.find('.el-alert').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'BookingStatsPane' }).exists()).toBe(true)
  })
})

describe('統計分頁：預約全程（2026-10-15）', () => {
  it('排在參觀預約之後；sub=journey 才掛，拿頁首校區與網址上的篩選；資料時間（.stats-asof）不顯示', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const filter = { period: '180', from: '', to: '', source: 'web' }
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'journey', journey: filter }) })
    expect(statsTabLabels(wrapper)).toEqual(['預約成效', '預約全程'])
    const pane = wrapper.findComponent({ name: 'JourneyTab' })
    expect(pane.props()).toMatchObject({ campusKey: 'yihua', filter })
    expect(wrapper.find('.stats-asof').exists()).toBe(false)
    expect(wrapper.find('[data-test="stats-explainer"]').exists()).toBe(false)
  })

  it('子分頁交回新篩選時往上交給頁面（update:journey）', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'journey' }) })
    const next = { period: 'custom', from: '2026-07-01', to: '2026-09-30', source: 'assisted' }
    wrapper.findComponent({ name: 'JourneyTab' }).vm.$emit('update:filter', next)
    await flushPromises()
    expect(wrapper.emitted('update:journey')?.at(-1)).toEqual([next])
  })

  it('沒點開預約全程不掛；點開寫 sub=journey', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findComponent({ name: 'JourneyTab' }).exists()).toBe(false)
    expect(wrapper.find('.stats-asof').exists()).toBe(true)
    await openSubTab(wrapper, '預約全程')
    expect(wrapper.emitted('update:sub')?.at(-1)).toEqual(['journey'])
  })

  it('招生統計還在讀或讀失敗時，預約全程照樣看得到、不等 /stats', async () => {
    const pending = deferred<AdmissionsStats>()
    const get = mockGet({ '/admin/admissions/stats': () => pending.promise })
    const loading = await mountWith(StatsTab, { props: props({ sub: 'journey' }) })
    expect(loading.wrapper.findComponent({ name: 'JourneyTab' }).exists()).toBe(true)
    expect(loading.wrapper.find('.el-skeleton').exists()).toBe(false)
    expect(pathsTo(get, '/admin/admissions/stats').length).toBeGreaterThan(0)
    cleanup()

    mockGet({ '/admin/admissions/stats': () => { throw new Error('network') } })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.get('.el-alert').text()).toContain('無法讀取統計資料，請重新載入。')
    await wrapper.setProps({ sub: 'journey' })
    await flushPromises()
    expect(wrapper.find('.el-alert').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'JourneyTab' }).exists()).toBe(true)
  })
})

describe('統計分頁：招生潛力與市佔率（2026-10-20）', () => {
  it('排在預約全程之後；sub=potential 才讀，拿頁首校區；資料時間（.stats-asof）不顯示', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats(), '/admin/admissions/potential': potentialData() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'potential' }) })
    expect(statsTabLabels(wrapper)).toEqual(['區域分析', '招生潛力與市佔率'])
    expect(wrapper.findComponent({ name: 'PotentialTab' }).props()).toMatchObject({ campusKey: 'yihua', active: true })
    expect(wrapper.get('.potential-card__value').text()).toBe('1.93%')
    expect(queryOf(pathsTo(get, '/admin/admissions/potential')[0]!).get('campus_key')).toBe('yihua')
    expect(wrapper.find('.stats-asof').exists()).toBe(false)
    expect(wrapper.find('[data-test="stats-explainer"]').exists()).toBe(false)
  })

  it('招生統計還在讀或讀失敗時，招生潛力與市佔率照樣看得到、不等 /stats', async () => {
    const pending = deferred<AdmissionsStats>()
    mockGet({ '/admin/admissions/stats': () => pending.promise, '/admin/admissions/potential': potentialData() })
    const loading = await mountWith(StatsTab, { props: props({ sub: 'potential' }) })
    expect(loading.wrapper.get('.potential-card__value').text()).toBe('1.93%')
    expect(loading.wrapper.find('.el-skeleton').exists()).toBe(false)
    cleanup()

    mockGet({ '/admin/admissions/stats': () => { throw new Error('network') }, '/admin/admissions/potential': potentialData() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'potential' }) })
    expect(wrapper.find('.inline-error').exists()).toBe(false)
    expect(wrapper.get('.potential-card__value').text()).toBe('1.93%')
  })

  it('沒點開不掛、不讀；點開寫 sub=potential；離開後回來不重讀', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats(), '/admin/admissions/potential': potentialData() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findComponent({ name: 'PotentialTab' }).exists()).toBe(false)
    expect(pathsTo(get, '/admin/admissions/potential')).toEqual([])
    await openSubTab(wrapper, '招生潛力與市佔率')
    expect(wrapper.emitted('update:sub')?.at(-1)).toEqual(['potential'])
    await wrapper.setProps({ sub: 'potential' })
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/potential')).toHaveLength(1)
    await wrapper.setProps({ sub: 'source' })
    await wrapper.setProps({ sub: 'potential' })
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/potential')).toHaveLength(1)
  })
})

describe('統計分頁：其他子分頁（表頭照園務原文）', () => {
  it('班別分析：班別統計與月份 × 班別', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '班別分析')

    expect(headers(block(pane, '班別統計'))).toEqual(['班別', '參觀人數', '預繳人數', '預繳率', '可能範圍'])
    expect(bodyRows(block(pane, '班別統計'))).toEqual([
      ['小班', '5', '3', '60.0%', '40–72%'], ['中班', '2', '2', '100.0%', '44–79%'],
      ['幼幼班', '1', '0', '0.0%', '31–69%'], ['未填寫', '1', '0', '0.0%', '31–69%'],
    ])
    expect(headers(block(pane, '月份 × 班別分布'))).toEqual(['月份', '幼幼班', '小班', '中班', '大班', '未填寫', '合計'])
    expect(bodyRows(block(pane, '月份 × 班別分布'))[2]).toEqual(['115.09', '1', '3', '0', '0', '1', '5'])
  })

  it('來源分析：排名明細有序號，依原文分組', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '來源分析')

    expect(headers(block(pane, '來源排名明細'))).toEqual(['#', '來源', '參觀人數', '預繳人數', '預繳率', '可能範圍'])
    expect(bodyRows(block(pane, '來源排名明細'))[0]).toEqual(['1', 'Facebook', '5', '4', '80.0%', '47–78%'])
    expect(pane.get('.stats-bar__fill').attributes('style')).toContain('width: 100%')
  })

  // 合併相近寫法（2026-11-20）：後端回 by_source_merged（筆數、預繳率、可能範圍都用合併後的筆數算），前端只切換顯示。
  const range = (low: number, high: number) => ({ low, high })
  const splitSources = {
    by_source: [
      { source: '親友介紹', visit: 41, deposit: 31, visit_to_deposit_rate: 75.6, visit_to_deposit_range: range(63, 80) },
      { source: 'Facebook', visit: 33, deposit: 18, visit_to_deposit_rate: 54.5, visit_to_deposit_range: range(45, 65) },
      { source: 'FB', visit: 9, deposit: 5, visit_to_deposit_rate: 55.6, visit_to_deposit_range: range(40, 70) },
      { source: '臉書', visit: 6, deposit: 3, visit_to_deposit_rate: 50, visit_to_deposit_range: range(37, 69) },
      { source: '未填寫', visit: 3, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: range(25, 60) },
    ],
    by_source_merged: [
      { source: 'Facebook', visit: 48, deposit: 26, visit_to_deposit_rate: 54.2, visit_to_deposit_range: range(46, 63), variants: ['FB', '臉書'] },
      { source: '親友介紹', visit: 41, deposit: 31, visit_to_deposit_rate: 75.6, visit_to_deposit_range: range(63, 80), variants: [] },
      { source: '未填寫', visit: 3, deposit: 0, visit_to_deposit_rate: 0, visit_to_deposit_range: range(25, 60), variants: [] },
    ],
  }

  it('來源分析「合併相近寫法」：預設關（原文分組）；打開改用後端合好的列，名稱下寫併進來的寫法，說明跟著換', async () => {
    mockGet({ '/admin/admissions/stats': stats(splitSources) })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '來源分析')
    const table = () => block(pane, '來源排名明細')
    const toggle = pane.get('[data-test="source-merge"]')

    expect(toggle.text()).toContain('合併相近寫法')
    expect(toggle.text()).toContain('有 2 個寫法可以併進別列')
    expect(bodyRows(table()).map((row) => row[1])).toEqual(['親友介紹', 'Facebook', 'FB', '臉書', '未填寫'])
    expect(table().text()).toContain('寫法不同會分開算')
    expect(table().find('.stats-table__note').exists()).toBe(false)

    await toggle.get('input').setValue(true)
    await flushPromises()
    // 數字是後端給的，不是前端把三列加起來再除。
    expect(bodyRows(table())).toEqual([
      ['1', 'Facebook含 FB、臉書', '48', '26', '54.2%', '46–63%'],
      ['2', '親友介紹', '41', '31', '75.6%', '63–80%'],
      ['', '未填寫', '3', '0', '0.0%', '25–60%'],
    ])
    expect(table().findAll('.stats-table__note').map((note) => note.text())).toEqual(['含 FB、臉書'])
    expect(table().text()).toContain('相近的寫法合成一列')
    expect(table().text()).not.toContain('寫法不同會分開算')

    await toggle.get('input').setValue(false)
    await flushPromises()
    expect(bodyRows(table())).toHaveLength(5)
  })

  it('來源分析「合併相近寫法」：沒有相近寫法時開關停用並寫明；沒有來源資料時不出現', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '來源分析')
    const toggle = pane.get('[data-test="source-merge"]')
    expect(toggle.text()).toContain('目前沒有相近的寫法')
    expect(toggle.get('input').attributes('disabled')).toBeDefined()
    cleanup()

    mockGet({ '/admin/admissions/stats': stats({ by_source: [], by_source_merged: [] }) })
    const empty = await mountWith(StatsTab, { props: props() })
    expect((await openSubTab(empty.wrapper, '來源分析')).find('[data-test="source-merge"]').exists()).toBe(false)
  })

  it('來源分析「合併相近寫法」的匯出：合併時檔名註明、多一欄「包含的寫法」；沒合併時照舊', async () => {
    mockGet({ '/admin/admissions/stats': stats(splitSources) })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '來源分析')
    const exportButton = () => block(pane, '來源排名明細').get('[data-test="stats-csv"]')

    await exportButton().trigger('click')
    const [plainName, plainCsv] = vi.mocked(downloadCsv).mock.calls.at(-1)!
    expect(plainName).toContain('來源排名明細-')
    expect(plainName).not.toContain('合併相近寫法')
    expect(String(plainCsv).split('\r\n')[0]).not.toContain('包含的寫法')

    await pane.get('[data-test="source-merge"] input').setValue(true)
    await flushPromises()
    await exportButton().trigger('click')
    const [mergedName, mergedCsv] = vi.mocked(downloadCsv).mock.calls.at(-1)!
    expect(mergedName).toContain('來源排名明細（合併相近寫法）-')
    const lines = String(mergedCsv).split('\r\n')
    expect(lines[0]).toContain('包含的寫法')
    expect(lines[1]).toContain('Facebook')
    expect(lines[1]).toContain('FB、臉書')
    vi.mocked(downloadCsv).mockClear()
  })

  it('接待分析：接待人員（帶參觀老師）統計、× 各年級、× 來源', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '接待分析')

    expect(bodyRows(block(pane, '接待人員統計'))[1]).toEqual(['張老師', '3', '2', '66.7%', '40–74%'])
    expect(pane.text()).toContain('依訪視表單的「帶參觀老師」計算，一筆有多位老師時每位各算一次。')
    expect(pane.text()).toContain('格內上面是預繳率，下面是參觀人數。')
    const split = block(pane, '接待人員 × 各年級預繳率').findAll('tbody tr')[1]!.findAll('.stats-table__split')[0]!
    expect(split.findAll('.num').map((n) => n.text())).toEqual(['0.0%', '1人'])
    expect(split.get('small').text()).toBe('1人')
    expect(headers(block(pane, '接待人員 × 各年級預繳率'))).toEqual(['接待人員', '幼幼班', '小班', '中班', '大班', '未填寫'])
    expect(bodyRows(block(pane, '接待人員 × 各年級預繳率'))[1]).toEqual(['張老師', '0.0%1人', '—', '100.0%2人', '—', '—'])
    expect(headers(block(pane, '接待人員 × 來源 交叉分析'))).toEqual(['接待人員', 'Facebook', '親友介紹', 'Google 評論', '未填寫', '合計'])
    expect(bodyRows(block(pane, '接待人員 × 來源 交叉分析'))[0]).toEqual(['林老師', '4', '1', '0', '0', '5'])
  })

  it('未預繳原因：三張數字卡、優先度分組、原因 × 年級（名單不在 StatsTab 本身，由 C3b 的 NoDepositList 負責）', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '未預繳與退出原因')

    expect(pane.findAll('.nodeposit-kpi').map((n) => n.text().replace(/\s+/g, ''))).toEqual(['高潛力未預繳2看名單', '逾14天待追3看名單', '冷名單0看名單'])
    expect(pane.get('.nodeposit-priority').text().replace(/\s+/g, '')).toBe('高潛力2・中潛力0・低潛力0・未歸類1（共3筆）')
    expect(headers(block(pane, '未預繳原因分佈'))).toEqual(['原因分類', '轉換潛力', '筆數', '幼幼班', '小班', '中班', '大班', '未填寫'])
    expect(bodyRows(block(pane, '未預繳原因分佈'))).toEqual([
      ['時程未到／仍在觀望', '高', '2', '0', '1', '0', '0', '1'],
      ['未分類', '—', '1', '1', '0', '0', '0', '0'],
    ])
    expect(pane.text()).toContain('已退預繳、退註冊的不算未預繳；逾 14 天待追、冷名單＝參觀滿 14、90 天仍未預繳。')
  })

  it('退出原因分佈：只列有筆數的原因，「查看明細」帶分類（未分類帶 unclassified）回訪視明細', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '未預繳與退出原因')
    const section = block(pane, '退出原因分佈')
    expect(headers(section)).toEqual(['原因', '退預繳', '退註冊', '合計', '操作'])
    expect(bodyRows(section).map((row) => row.slice(0, 4))).toEqual([['費用考量', '1', '1', '2'], ['未分類', '1', '0', '1']])
    expect(pane.text()).toContain('改版前退出、還沒補分類的歸「未分類」，可在訪視明細補上')
    await section.get('button[aria-label="查看明細：費用考量"]').trigger('click')
    await section.get('button[aria-label="查看明細：未分類"]').trigger('click')
    expect(wrapper.emitted('open-records')).toEqual([[{ withdraw: '費用考量' }], [{ withdraw: 'unclassified' }]])
  })

  it('退出原因分佈：全部 0 筆時顯示空狀態', async () => {
    mockGet({ '/admin/admissions/stats': emptyStats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '未預繳與退出原因')
    const section = block(pane, '退出原因分佈')
    expect(section.text()).toContain('此區間沒有退預繳或退註冊的訪視')
    expect(bodyRows(section)).toEqual([])
    expect(section.find('button[aria-label^="查看明細"]').exists()).toBe(false)
  })

  it('退出原因分佈：後端回的 9 列（含 0 筆）只有合計大於 0 的才顯示，有人退出時不出空狀態', async () => {
    const reasons = emptyWithdrawReasons().map((row) => (row.reason === '搬家／距離因素' ? { ...row, enrolled: 2, total: 2 } : row))
    mockGet({ '/admin/admissions/stats': { ...emptyStats(), withdraw_reasons: reasons, withdraw_total: 2 } })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const section = block(await openSubTab(wrapper, '未預繳與退出原因'), '退出原因分佈')
    expect(reasons).toHaveLength(9)
    expect(bodyRows(section).map((row) => row.slice(0, 4))).toEqual([['搬家／距離因素', '0', '2', '2']])
    expect(section.text()).not.toContain('此區間沒有退預繳或退註冊的訪視')
  })
})

describe('統計分頁：狀態', () => {
  it('無資料：寫出原因，不顯示假的 0；子分頁用園務的空狀態文案', async () => {
    mockGet({ '/admin/admissions/stats': emptyStats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const overview = wrapper.get('#stats-pane-overview')
    expect(overview.get('.stats-empty').text()).toBe('義華在 115 上學期還沒有招生訪視。新增訪視，或在參觀案件標記家長已到場後，這裡就會有統計。')
    expect(overview.get('.stats-empty').classes()).toContain('empty-note')
    expect(overview.find('.decision').exists()).toBe(false)
    expect(overview.text()).not.toContain('0.0%')
    expect((await openSubTab(wrapper, '班別分析')).text()).toContain('此區間尚無班別資料')
    expect((await openSubTab(wrapper, '來源分析')).text()).toContain('此區間尚無來源資料')
    expect((await openSubTab(wrapper, '接待分析')).text()).toContain('此區間尚無接待資料')
    expect((await openSubTab(wrapper, '未預繳與退出原因')).text()).toContain('此區間尚無未預繳資料')
  })

  it('沒選學年：寫「所有學年」', async () => {
    mockGet({ '/admin/admissions/stats': emptyStats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ schoolYear: null, semester: null }) })
    expect(wrapper.get('#stats-pane-overview .stats-empty').text()).toContain('義華在所有學年還沒有招生訪視。')
  })

  it('讀取失敗：顯示錯誤與重新載入，重試成功後恢復', async () => {
    let fail = true
    const get = mockGet({
      '/admin/admissions/stats': () => {
        if (fail) throw new Error('network')
        return stats()
      },
    })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    expect(wrapper.get('.el-alert').text()).toContain('無法讀取統計資料，請重新載入。')
    fail = false
    await button(wrapper, '重新載入')!.trigger('click')
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/stats')).toHaveLength(2)
    expect(wrapper.find('.el-alert').exists()).toBe(false)
    expect(wrapper.get('.decision__badge').text()).toBe('▼ 月比預繳率 -80.0 個百分點')
  })

  it('快速切換校區只顯示最後一次（明華先回、義華晚回也不會蓋掉）', async () => {
    const yihua = deferred<AdmissionsStats>()
    const minghua = deferred<AdmissionsStats>()
    mockGet({ '/admin/admissions/stats': (path: string) => (queryOf(path).get('campus_key') === 'yihua' ? yihua.promise : minghua.promise) })
    const { wrapper } = await mountWith(StatsTab, { props: props({ campusKeys: ['yihua', 'minghua'] }) })

    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    minghua.resolve(stats({ reference_month: '115.08', filters: { campus_key: 'minghua', school_year: 115, semester: 1, reference_month: null } }))
    await flushPromises()
    yihua.resolve(stats())
    await flushPromises()

    expect(wrapper.get('.decision__tools .stats-month').text()).toContain('最新（115.08）')
  })

  it('參考月份選單在總覽裡（只影響總覽）；總覽有口徑說明；參考月份是目前這個月時「本月」卡標「進行中」', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-20T09:00:00+08:00'))
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const overview = wrapper.get('#stats-pane-overview')
    expect(overview.find('[aria-label="參考月份"]').exists()).toBe(true)
    expect(wrapper.find('.stats-asof [aria-label="參考月份"]').exists()).toBe(false)
    expect(overview.get('.decision__basis').text()).toContain('本月依參觀月份；近 30／90 天依建檔時間')
    expect(overview.findAll('.decision__card h4')[0]!.text()).toContain('進行中')
    expect(overview.findAll('.decision__card h4')[1]!.text()).not.toContain('進行中')
  })

  it('參考月份：選項是有資料的月份（新到舊），選了就帶 reference_month；換校區回到最新月份', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ campusKeys: ['yihua', 'minghua'] }) })

    const select = wrapper.findComponent(ElSelect)
    expect(wrapper.findAll('.el-select-dropdown__item').map((item) => item.text())).toEqual(['115.09', '115.08', '114.12'])
    select.vm.$emit('update:modelValue', '115.08')
    await flushPromises()
    expect(queryOf(pathsTo(get, '/admin/admissions/stats').at(-1)!).get('reference_month')).toBe('115.08')

    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    const last = queryOf(pathsTo(get, '/admin/admissions/stats').at(-1)!)
    expect([last.get('campus_key'), last.get('reference_month')]).toEqual(['minghua', null])
  })
})

// ── C3b：未預繳明細掛進「未預繳與退出原因」 ──
const NO_DEPOSIT_PATH = '/admin/admissions/no-deposit-records'
const noDepositRecords = {
  total: 1, page: 1, page_size: 50,
  summary: { high_potential_count: 2, overdue_followup_count: 3, cold_count: 0 },
  records: [{
    id: '11111111-0000-4000-8000-000000000001', month: '115.09', seq_no: '3', child_name: '林小安', grade: '小班',
    no_deposit_reason: '時程未到／仍在觀望', no_deposit_reason_detail: null, source: 'Facebook', referrer: '林老師',
    parent_response: null, created_at: '2026-09-03T02:00:00Z', priority: 'high', cold: false,
  }],
}

describe('統計分頁：未預繳明細（C3b）', () => {
  it('打開「未預繳與退出原因」才掛 NoDepositList，帶頁首校區與學期；不再叫人到訪視明細篩；名單的「查看」交給頁面', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(pathsTo(get, NO_DEPOSIT_PATH)).toHaveLength(0)

    const pane = await openSubTab(wrapper, '未預繳與退出原因')
    expect(wrapper.findComponent(NoDepositList).props()).toEqual({ campusKey: 'yihua', schoolYear: 115, semester: 1, preset: null, overallTotal: 3 })
    expect(pathsTo(get, NO_DEPOSIT_PATH)).toHaveLength(1)
    expect(pane.text()).toContain('林小安')
    expect(pane.text()).not.toContain('名單請到「訪視明細」')

    await button(pane, '查看')!.trigger('click')
    expect(wrapper.emitted('open-records')).toEqual([[{ month: '115.09', open: '11111111-0000-4000-8000-000000000001' }]])
  })

  it('行動入口「查看高風險未預繳」把 target_filter 帶進名單（同園務 applyNoDepositFilter）', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    await wrapper.findAll('.action-item')[0]!.trigger('click')
    await flushPromises()

    expect(wrapper.findComponent(NoDepositList).props('preset')).toEqual({ priority: 'high', overdue_days: 14 })
    const query = queryOf(pathsTo(get, NO_DEPOSIT_PATH).at(-1)!)
    expect([query.get('priority'), query.get('overdue_days')]).toEqual(['high', '14'])
  })

  it('沒有未預繳的訪視：不掛名單、不讀名單', async () => {
    const get = mockGet({ '/admin/admissions/stats': emptyStats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const pane = await openSubTab(wrapper, '未預繳與退出原因')
    expect(pane.text()).toContain('此區間尚無未預繳資料')
    expect(wrapper.findComponent(NoDepositList).exists()).toBe(false)
    expect(pathsTo(get, NO_DEPOSIT_PATH)).toHaveLength(0)
  })
})

describe('統計表匯出 CSV（2026-10-03）', () => {
  const tables = (root: VueWrapper | Dom) => root.findAll('.stats-block').filter((section) => section.find('table').exists())
  const lastDownload = () => vi.mocked(downloadCsv).mock.calls.at(-1)!

  afterEach(() => vi.mocked(downloadCsv).mockClear())

  it('總覽與班別、來源、接待分析的每張表都能匯出，檔名含校區、學期與日期', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const overview = wrapper.get('#stats-pane-overview')
    expect(tables(overview).length).toBeGreaterThan(0)
    expect(tables(overview).every((section) => section.find('[data-test="stats-csv"]').exists())).toBe(true)
    for (const label of ['班別分析', '來源分析', '接待分析']) {
      const pane = await openSubTab(wrapper, label)
      expect(tables(pane).every((section) => section.find('[data-test="stats-csv"]').exists()), label).toBe(true)
    }
    await block(wrapper.get('#stats-pane-overview'), '月度明細表').get('[data-test="stats-csv"]').trigger('click')
    expect(lastDownload()[0]).toMatch(/^招生統計-月度明細表-義華-115 上學期-\d{4}-\d{2}-\d{2}\.csv$/)
  })

  it('十張統計表（總覽 2、班別 2、來源 1、接待 3、未預繳與退出原因 2）各用自己的表名當檔名', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const today = taipeiToday()
    const panes: [string, string[]][] = [
      ['總覽', ['月度明細表', '年度統計']],
      ['班別分析', ['班別統計', '月份 × 班別分布']],
      ['來源分析', ['來源排名明細']],
      ['接待分析', ['接待人員統計', '接待人員 × 各年級預繳率', '接待人員 × 來源 交叉分析']],
      ['未預繳與退出原因', ['未預繳原因分佈', '退出原因分佈']],
    ]
    for (const [label, titles] of panes) {
      const pane = await openSubTab(wrapper, label)
      for (const title of titles) {
        vi.mocked(downloadCsv).mockClear()
        await block(pane, title).get('[data-test="stats-csv"]').trigger('click')
        expect(lastDownload()[0], title).toBe(`招生統計-${title}-義華-115 上學期-${today}.csv`)
      }
    }
  })

  it('匯出內容同畫面：月度明細表的欄名一致，分母 0 的比率寫空白、不寫「—」，計數照寫', async () => {
    mockGet({ '/admin/admissions/stats': stats({ monthly: [{ month: '115.09', ...snap(0, 0, 0, 0, 0, 0, null, null, null, null) }, { month: '115.10', ...snap(4, 2, 1, 0, 1, 2, 50, 25, 50, 50) }] }) })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const section = block(wrapper.get('#stats-pane-overview'), '月度明細表')
    expect(section.text()).toContain('—')
    await section.get('[data-test="stats-csv"]').trigger('click')
    expect(lastDownload()[1].split('\r\n')).toEqual([
      `\uFEFF${headers(section).join(',')}`,
      '115年09月,0,0,0,0,0,0,,,',
      '115年10月,4,2,1,0,2,1,50.0%,25.0%,50.0%',
      '',
    ])
    // 畫面維持 115.09，只有匯出改寫（Excel 會把 115.10 轉成數字 115.1）。
    expect(bodyRows(section).map((row) => row[0])).toEqual(['115.09', '115.10'])
  })

  it('月份 × 班別分布的月份欄也寫「115年09月」，班別欄照寫計數', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const section = block(await openSubTab(wrapper, '班別分析'), '月份 × 班別分布')
    await section.get('[data-test="stats-csv"]').trigger('click')
    const lines = lastDownload()[1].split('\r\n')
    expect(lines[0]).toBe(`\uFEFF${headers(section).join(',')}`)
    expect(lines.slice(1).map((line) => line.split(',')[0])).toEqual(['114年12月', '115年08月', '115年09月', ''])
    expect(bodyRows(section).map((row) => row[0])).toEqual(['114.12', '115.08', '115.09'])
  })

  it('沒選學年：檔名寫「全部學年」', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ schoolYear: null, semester: null }) })
    await block(wrapper.get('#stats-pane-overview'), '年度統計').get('[data-test="stats-csv"]').trigger('click')
    expect(lastDownload()[0]).toBe(`招生統計-年度統計-義華-全部學年-${taipeiToday()}.csv`)
  })

  it('沒選學年但選了下學期：檔名寫「全部學年下學期」，不把只有下學期的數字寫成全部', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ schoolYear: null, semester: 2 }) })
    await block(wrapper.get('#stats-pane-overview'), '年度統計').get('[data-test="stats-csv"]').trigger('click')
    expect(lastDownload()[0]).toBe(`招生統計-年度統計-義華-全部學年下學期-${taipeiToday()}.csv`)
  })

  it('沒有資料的表不顯示匯出鈕', async () => {
    mockGet({ '/admin/admissions/stats': stats({ by_source: [], by_source_merged: [] }) })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '來源分析')
    expect(block(pane, '來源排名明細').find('[data-test="stats-csv"]').exists()).toBe(false)
  })
})

describe('統計總覽：預繳速度（2026-10-12）', () => {
  const okTiming = {
    status: 'ok' as const, visits: 30, deposited: 12, missing_time: 2, min_events: 10, half_by_day: 6,
    checkpoints: [
      { day: 7, cumulative_rate: 23.3, visits_reached: 30 },
      { day: 14, cumulative_rate: 40, visits_reached: 30 },
      { day: 30, cumulative_rate: 40, visits_reached: 30 },
      { day: 60, cumulative_rate: 40, visits_reached: 30 },
      { day: 90, cumulative_rate: null, visits_reached: 0 },
    ],
  }

  it('資料夠：五個觀察點、一半時間、補登與缺時間的註記', async () => {
    mockGet({ '/admin/admissions/stats': stats({ deposit_timing: okTiming }), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const card = wrapper.get('[data-test="deposit-timing"]')
    expect(card.get('h3').text()).toBe('預繳速度')
    const rows = card.findAll('.pace__row').map((row) => row.text().replace(/\s+/g, ''))
    expect(rows).toEqual([
      '第7天23.3%參觀滿7天：30位',
      '第14天40.0%參觀滿14天：30位',
      '第30天40.0%參觀滿30天：30位',
      '第60天40.0%參觀滿60天：30位',
      '第90天—還沒有家長參觀滿90天',
    ])
    expect(card.text()).toContain('到第 90 天會預繳的家長，一半在參觀後 6 天內就預繳了。')
    expect(card.text()).toContain('補登的訪視天數會偏長')
    expect(card.text()).toContain('另有 2 筆已預繳但沒有預繳紀錄時間，不列入。')
    expect(card.find('.pace__fill').attributes('style')).toContain('width: 58%')   // 23.3 ÷ 40
  })

  it('資料不夠：寫目前幾位，不畫觀察點', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })

    const card = wrapper.get('[data-test="deposit-timing"]')
    expect(card.text()).toContain('預繳過的家長還不到 10 位（目前 0 位），先不計算預繳速度。')
    expect(card.findAll('.pace__row')).toHaveLength(0)
    expect(card.text()).toContain('另有 6 筆已預繳但沒有預繳紀錄時間，不列入。')
  })

  it('月比卡：可判斷時寫應有與實際，偏慢用警示色；比較組不夠時寫原因；沒有參考月份不顯示', async () => {
    const slow = { evaluable: true, reason: null, month: '115.09', visits: 15, expected: 6, observed: 1, slow: true }
    mockGet({ '/admin/admissions/stats': stats({ deposit_pace: slow }), [NO_DEPOSIT_PATH]: noDepositRecords })
    const first = (await mountWith(StatsTab, { props: props() })).wrapper
    const line = first.get('[data-test="deposit-pace"]')
    expect(line.text()).toBe('依過去的預繳速度，到今天應有約 6.0 筆預繳，實際預繳過 1 筆（含之後退出）。')
    expect(line.classes()).toContain('mom__pace--slow')
    cleanup()

    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const second = (await mountWith(StatsTab, { props: props() })).wrapper
    expect(second.get('[data-test="deposit-pace"]').text()).toBe('其他月份的預繳還不到 10 筆，先不比較預繳速度。')
    cleanup()

    const none = { evaluable: false, reason: 'no_reference_month' as const, month: null, visits: 0, expected: null, observed: 0, slow: false }
    mockGet({ '/admin/admissions/stats': stats({ deposit_pace: none }), [NO_DEPOSIT_PATH]: noDepositRecords })
    const third = (await mountWith(StatsTab, { props: props() })).wrapper
    expect(third.find('[data-test="deposit-pace"]').exists()).toBe(false)
  })
})

describe('統計總覽（2026-11-20）：警示排序、月度走勢、合計主次', () => {
  const alert = (code: AdmissionsStats['alerts'][number]['code'], level: 'danger' | 'warning' | 'info', title: string): AdmissionsStats['alerts'][number] =>
    ({ code, level, title, message: `${title}的說明`, target_tab: 'records', target_filter: { month: '115.09' } })

  it('異常警示依嚴重度排：高（danger）→ 中（warning）→ 低（info）；同一級維持後端順序', async () => {
    mockGet({
      '/admin/admissions/stats': stats({
        alerts: [alert('FUNNEL_DROP', 'info', '提示甲'), alert('SOURCE_IMBALANCE', 'warning', '警示乙'), alert('HIGH_POTENTIAL_BACKLOG', 'danger', '危急丙')],
      }),
    })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findAll('.alert-item strong').map((item) => item.text())).toEqual(['危急丙', '警示乙', '提示甲'])
    expect(wrapper.findAll('.alert-item .el-tag').map((item) => item.text())).toEqual(['高', '中', '低'])
    cleanup()

    mockGet({
      '/admin/admissions/stats': stats({
        alerts: [alert('SOURCE_IMBALANCE', 'danger', '危急丁'), alert('FUNNEL_DROP', 'info', '提示戊'), alert('HIGH_POTENTIAL_BACKLOG', 'danger', '危急己')],
      }),
    })
    const same = (await mountWith(StatsTab, { props: props() })).wrapper
    expect(same.findAll('.alert-item strong').map((item) => item.text())).toEqual(['危急丁', '危急己', '提示戊'])
  })

  it('沒有警示：寫「目前沒有明顯異常」，說明（pace-explainer）仍在警示卡裡', async () => {
    mockGet({ '/admin/admissions/stats': stats({ alerts: [] }) })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.text()).toContain('目前沒有明顯異常')
    expect(wrapper.find('.alert-item').exists()).toBe(false)
    expect(wrapper.find('[data-test="pace-explainer"]').exists()).toBe(true)
  })

  it('月度走勢卡：月份多於一個才有；只有一個月就沒有', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const many = (await mountWith(StatsTab, { props: props() })).wrapper
    const card = many.get('[data-test="monthly-trend"]')
    expect(card.get('h3').text()).toBe('月度走勢')
    expect(card.find('figure.trend svg[role="img"]').exists()).toBe(true)
    cleanup()

    mockGet({ '/admin/admissions/stats': stats({ monthly: [{ month: '115.09', ...snap(5, 1, 0, 0, 1, 1, 20, 0, 0, 0) }] }) })
    const one = (await mountWith(StatsTab, { props: props() })).wrapper
    expect(one.find('[data-test="monthly-trend"]').exists()).toBe(false)
  })

  it('本範圍合計分主次：六個常看的在上，其餘口徑四項收在預設收起的「其他口徑」，有效預繳與排除轉期各多一句算法', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const main = wrapper.get('.kpi--main')
    expect(main.findAll('dt').map((item) => item.text())).toEqual(['參觀', '預繳', '註冊', '預繳未註冊', '參觀→預繳率', '參觀→註冊率'])
    expect(main.findAll('dd').map((item) => item.text().replace(/\s+/g, ''))).toEqual(['9唯一幼生8', '5唯一幼生4', '2', '2', '55.6%', '22.2%'])

    const more = wrapper.get('details.kpi-more')
    expect(more.attributes('open')).toBeUndefined()
    expect(more.get('summary').text()).toBe('其他口徑：轉其他學期、有效預繳、排除轉期')
    expect(more.findAll('dt').map((item) => item.text())).toEqual(['轉其他學期', '有效預繳', '預繳→註冊率', '排除轉期→註冊率'])
    expect(more.text()).toContain('預繳且沒有轉其他學期')
    expect(more.text()).toContain('註冊 ÷ 有效預繳')
  })

  it('月比變化：沒有變化寫「持平」，不寫「– 0.0 個百分點」', async () => {
    const base = stats()
    mockGet({ '/admin/admissions/stats': stats({ month_over_month: { ...base.month_over_month, visit_to_deposit_rate: rateDiff(20, 20, 0) } }) })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findAll('.mom__list dd')[0]!.text()).toBe('持平')
  })
})

describe('統計分頁：導覽（分類、分頁列、資料匯入）（2026-11-20）', () => {
  const catButtons = (wrapper: VueWrapper) => wrapper.findAll('.stats-nav__cats .status-tab')

  it('分類四類；選中的有 is-active 與 aria-pressed；分頁列只列這一類，選中的 aria-selected，並有 tablist 與 aria-label', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ campusKeys: ['yihua', 'minghua'] }) })

    expect(catButtons(wrapper).map((item) => item.text())).toEqual(['招生轉換', '參觀預約', '區域與市場', '五校與廣告'])
    expect(catButtons(wrapper).map((item) => item.attributes('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
    expect(catButtons(wrapper)[0]!.classes()).toContain('is-active')
    expect(catButtons(wrapper)[1]!.classes()).not.toContain('is-active')
    expect(statsTabLabels(wrapper)).toEqual(['總覽', '班別分析', '來源分析', '接待分析', '未預繳與退出原因'])
    const list = wrapper.get('.stats-tabs')
    expect(list.attributes('role')).toBe('tablist')
    expect(list.attributes('aria-label')).toBe('招生轉換的分頁')
    expect(wrapper.findAll('.stats-tab').map((tab) => [tab.attributes('role'), tab.attributes('aria-selected')])).toEqual([
      ['tab', 'true'], ['tab', 'false'], ['tab', 'false'], ['tab', 'false'], ['tab', 'false'],
    ])
    expect(wrapper.get('#stats-tab-overview').attributes('aria-controls')).toBe('stats-pane-overview')
    // 還沒開過的分頁沒有內容區：不寫 aria-controls（指到不存在的 id 是無效的 ARIA 值）；開過就有。
    expect(wrapper.find('#stats-pane-class').exists()).toBe(false)
    expect(wrapper.get('#stats-tab-class').attributes('aria-controls')).toBeUndefined()
    await wrapper.get('#stats-tab-class').trigger('click')
    await flushPromises()
    expect(wrapper.get('#stats-tab-class').attributes('aria-controls')).toBe('stats-pane-class')
    expect(wrapper.find('#stats-pane-class').exists()).toBe(true)
  })

  it('只看得到一校：沒有「五校與廣告」這一類', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(catButtons(wrapper).map((item) => item.text())).toEqual(['招生轉換', '參觀預約', '區域與市場'])
  })

  it('每一類的分頁：參觀預約＝預約成效、預約全程；區域與市場＝區域分析、招生潛力與市佔率；五校與廣告＝五校比較、廣告成效', async () => {
    mockGet({ '/admin/admissions/stats': stats(), '/admin/admissions/potential': potentialData(), '/admin/admissions/compare': { as_of: '2026-10-01T04:00:00Z', school_year: 115, semester: 1, seat_semester: 1, rows: [] }, '/admin/admissions/area/compare': areaCompare() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ campusKeys: ['yihua', 'minghua'] }) })
    const seen: Record<string, string[]> = {}
    for (const cat of ['參觀預約', '區域與市場', '五校與廣告']) {
      await catButtons(wrapper).find((item) => item.text() === cat)!.trigger('click')
      seen[cat] = statsTabLabels(wrapper)
    }
    expect(seen).toEqual({
      參觀預約: ['預約成效', '預約全程'], 區域與市場: ['區域分析', '招生潛力與市佔率'], 五校與廣告: ['五校比較', '廣告成效'],
    })
  })

  it('點分類＝切到那一類上次看的分頁（第一次是該類第一頁）；點目前這一類不動', async () => {
    mockGet({ '/admin/admissions/stats': stats(), '/admin/admissions/potential': potentialData(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const last = () => wrapper.emitted('update:sub')!.at(-1)

    await catButtons(wrapper).find((item) => item.text() === '區域與市場')!.trigger('click')
    expect(last()).toEqual(['area'])
    await wrapper.get('#stats-tab-potential').trigger('click')
    expect(last()).toEqual(['potential'])
    await catButtons(wrapper).find((item) => item.text() === '招生轉換')!.trigger('click')
    expect(last()).toEqual(['overview'])
    await wrapper.get('#stats-tab-nodeposit').trigger('click')
    await catButtons(wrapper).find((item) => item.text() === '區域與市場')!.trigger('click')
    expect(last()).toEqual(['potential'])
    await catButtons(wrapper).find((item) => item.text() === '招生轉換')!.trigger('click')
    expect(last()).toEqual(['nodeposit'])

    const count = wrapper.emitted('update:sub')!.length
    await catButtons(wrapper).find((item) => item.text() === '招生轉換')!.trigger('click')
    expect(wrapper.emitted('update:sub')).toHaveLength(count)
  })

  it('「資料匯入」是分類旁的按鈕、不在分頁列；點了 emit update:sub=imports，選中時 aria-pressed 且沒有分類被選中', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(statsTabLabels(wrapper)).not.toContain('資料匯入')
    const imports = wrapper.get('.stats-nav__imports')
    expect(imports.attributes('aria-pressed')).toBe('false')
    await imports.trigger('click')
    expect(wrapper.emitted('update:sub')!.at(-1)).toEqual(['imports'])
    expect(wrapper.get('.stats-nav__imports').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('.stats-nav__imports').classes()).toContain('is-active')
    expect(catButtons(wrapper).some((item) => item.classes().includes('is-active'))).toBe(false)
    expect(wrapper.find('.stats-tabs').exists()).toBe(false)
    expect(wrapper.find('#stats-pane-imports').exists()).toBe(true)
  })

  it('分頁列的鍵盤：右鍵下一頁、左鍵上一頁（頭尾循環）、Home 第一頁、End 最後一頁；焦點跟著選中的分頁', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const list = wrapper.get('.stats-tabs')
    const last = () => wrapper.emitted('update:sub')!.at(-1)![0]

    await list.trigger('keydown', { key: 'ArrowRight' })
    expect(last()).toBe('class')
    await list.trigger('keydown', { key: 'ArrowRight' })
    expect(last()).toBe('source')
    await list.trigger('keydown', { key: 'ArrowLeft' })
    expect(last()).toBe('class')
    await list.trigger('keydown', { key: 'End' })
    expect(last()).toBe('nodeposit')
    await list.trigger('keydown', { key: 'ArrowRight' })
    expect(last()).toBe('overview')
    await list.trigger('keydown', { key: 'ArrowLeft' })
    expect(last()).toBe('nodeposit')
    await list.trigger('keydown', { key: 'Home' })
    expect(last()).toBe('overview')
    const count = wrapper.emitted('update:sub')!.length
    await list.trigger('keydown', { key: 'a' })
    expect(wrapper.emitted('update:sub')).toHaveLength(count)
  })

  it('沒選中的分頁 tabindex=-1（只有選中的在 Tab 順序裡）', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.findAll('.stats-tab').map((tab) => tab.attributes('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1'])
  })

  it('內容區開過才掛（包含總覽、班別、來源、接待），之後用 v-show 切、不卸載', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.find('#stats-pane-overview').exists()).toBe(true)
    for (const sub of ['class', 'source', 'staff', 'nodeposit']) expect(wrapper.find(`#stats-pane-${sub}`).exists(), sub).toBe(false)

    await openSubTab(wrapper, '班別分析')
    expect(wrapper.find('#stats-pane-class').exists()).toBe(true)
    expect(wrapper.find('#stats-pane-source').exists()).toBe(false)
    expect(wrapper.get('#stats-pane-class').attributes('style') ?? '').not.toContain('display: none')
    expect(wrapper.get('#stats-pane-overview').attributes('style')).toContain('display: none')

    await openSubTab(wrapper, '來源分析')
    // 回頭看過的分頁還在（只是藏起來），不重掛。
    expect(wrapper.get('#stats-pane-class').attributes('style')).toContain('display: none')
    expect(wrapper.get('#stats-pane-class').attributes('role')).toBe('tabpanel')
    expect(wrapper.get('#stats-pane-class').attributes('aria-labelledby')).toBe('stats-tab-class')
  })

  it('資料時間（.stats-asof）只在吃招生統計的分頁、且 stats 讀到時出現；booking、journey、potential、imports、ads 都不出現', async () => {
    mockGet({ '/admin/admissions/stats': stats(), '/admin/admissions/potential': potentialData(), '/admin/admissions/compare': { as_of: '2026-10-01T04:00:00Z', school_year: 115, semester: 1, seat_semester: 1, rows: [] }, '/admin/admissions/area/compare': areaCompare() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ campusKeys: ['yihua', 'minghua'] }) })
    expect(wrapper.get('.stats-asof').text()).toMatch(/^資料時間\s+2026\/10\/01/)
    await openSubTab(wrapper, '班別分析')
    expect(wrapper.get('.stats-asof').text()).toMatch(/^資料時間\s+2026\/10\/01/)
    // 區域分析（2026-12-07）：人口是戶政司的月資料，頁首不寫打開頁面的時間；AreaTab 報了資料期別才寫那一句。
    await openSubTab(wrapper, '區域分析')
    expect(wrapper.find('.stats-asof').exists()).toBe(false)
    wrapper.findComponent({ name: 'AreaTab' }).vm.$emit('period', '各里人口 115 年 10 月・11 月的還沒公布（12/07 查過）')
    await nextTick()
    expect(wrapper.get('.stats-asof').text()).toBe('各里人口 115 年 10 月・11 月的還沒公布（12/07 查過）')
    // 回到吃招生統計的分頁：照舊是資料時間。
    await openSubTab(wrapper, '班別分析')
    expect(wrapper.get('.stats-asof').text()).toMatch(/^資料時間\s+2026\/10\/01/)
    for (const label of ['預約成效', '預約全程', '招生潛力與市佔率', '資料匯入', '廣告成效']) {
      await openSubTab(wrapper, label)
      expect(wrapper.find('.stats-asof').exists(), label).toBe(false)
    }
  })

  it('原本的「統計範圍」那一行（.stats-toolbar）與頁面頂端的說明沒有了', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    expect(wrapper.find('.stats-toolbar').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('統計範圍')
    expect(wrapper.find('.stats-subtabs').exists()).toBe(false)
  })

  it('#filters slot：頁首條件放在導覽列右邊', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith({
      components: { StatsTab },
      props: ['p'],
      template: '<StatsTab v-bind="p"><template #filters><span class="slot-probe">條件</span></template></StatsTab>',
    }, { props: { p: props() } })
    expect(wrapper.get('.stats-nav__filters .slot-probe').text()).toBe('條件')
  })
})

describe('統計分頁：未預繳數字卡與五校比較空狀態（2026-11-20）', () => {
  it('未預繳三張數字卡是按鈕：點了把 NoDepositList 的 preset 設成高潛力、逾 14 天、冷名單的篩選', async () => {
    const get = mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '未預繳與退出原因')
    const cards = pane.findAll('button.nodeposit-kpi')
    expect(cards).toHaveLength(3)
    expect(cards.map((item) => item.attributes('aria-label'))).toEqual(['高潛力未預繳 2 筆，看名單', '逾 14 天待追 3 筆，看名單', '冷名單 0 筆，看名單'])
    const preset = () => wrapper.findComponent(NoDepositList).props('preset')

    await cards[0]!.trigger('click')
    expect(preset()).toEqual({ priority: 'high' })
    await cards[1]!.trigger('click')
    expect(preset()).toEqual({ priority: 'all', overdue_days: 14 })
    await cards[2]!.trigger('click')
    expect(preset()).toEqual({ priority: 'all', cold_only: 1 })
    await flushPromises()
    expect(queryOf(pathsTo(get, NO_DEPOSIT_PATH).at(-1)!).get('cold_only')).toBe('true')
  })

  it('同一張數字卡連點兩次：第二次也重新套用（preset 每次是新物件）', async () => {
    mockGet({ '/admin/admissions/stats': stats(), [NO_DEPOSIT_PATH]: noDepositRecords })
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const pane = await openSubTab(wrapper, '未預繳與退出原因')
    await pane.findAll('button.nodeposit-kpi')[0]!.trigger('click')
    const first = wrapper.findComponent(NoDepositList).props('preset')
    await pane.findAll('button.nodeposit-kpi')[0]!.trigger('click')
    const second = wrapper.findComponent(NoDepositList).props('preset')
    expect(second).toEqual(first)
    expect(second).not.toBe(first)
  })

  it('五校比較：五校 visit 全是 0 不畫表，改寫一句；有一校有訪視就畫表', async () => {
    const compareRow = (campus_key: string, visit: number) => ({ campus_key, active: true, booking_mode: null, visit, deposit: 0, enrolled: 0, transfer_term: 0, pending_deposit: 0, effective_deposit: 0 })
    const rows = (visits: number[]) => visits.map((visit, index) => compareRow(['yihua', 'minghua', 'chongde', 'international', 'renwu'][index]!, visit))
    mockGet({ '/admin/admissions/stats': stats(), '/admin/admissions/compare': { as_of: '2026-10-01T04:00:00Z', school_year: 115, semester: 1, seat_semester: 1, rows: rows([0, 0, 0, 0, 0]) }, '/admin/admissions/area/compare': { radius_km: 3, rows: [] } })
    const empty = (await mountWith(StatsTab, { props: props({ campusKeys: ['yihua', 'minghua'] }) })).wrapper
    const pane = await openSubTab(empty, '五校比較')
    expect(pane.get('[data-test="compare-empty"]').text()).toContain('115 上學期五校都還沒有招生訪視')
    expect(pane.find('.compare-table').exists()).toBe(false)
  })
})


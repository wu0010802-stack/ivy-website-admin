import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import CompareTable from '../components/admissions/CompareTable.vue'
import StatsTab from '../components/admissions/StatsTab.vue'
// 靜態匯入讓 lazyComponent 的動態 import 直接命中快取。
import '../components/admissions/stats/ComparePane.vue'
import type { AdmissionsCompare, AdmissionsCompareRow, AdmissionsStats } from '../api/types'
import { areaCompare, button, cleanup, deferred, emptyWithdrawReasons, mockGet, mountWith, openStatsSub, pathsTo, progressCampusRow, progressCampuses } from './admissionsTestKit'

vi.mock('../utils/csv', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/csv')>()), downloadCsv: vi.fn() }))
import { downloadCsv } from '../utils/csv'

afterEach(cleanup)

// get() 回傳的型別不含 exists，沿用 statsTab.test.ts 的別名。
type Dom = Omit<DOMWrapper<Element>, 'exists'>

const ALL = ['yihua', 'minghua', 'chongde', 'international', 'renwu']
const rate = (value: number | null, numerator: number, denominator: number) => ({ value, numerator, denominator })
const NO_RATE = rate(null, 0, 0)

function row(campusKey: string, changes: Partial<AdmissionsCompareRow> = {}): AdmissionsCompareRow {
  return {
    campus_key: campusKey, visit: 0, deposit: 0, enrolled: 0, transfer_term: 0, effective_deposit: 0, effective_enrolled: 0, pending_deposit: 0,
    visit_to_deposit_rate: NO_RATE, visit_to_deposit_range: null, visit_to_enrolled_rate: NO_RATE, deposit_to_enrolled_rate: NO_RATE,
    effective_to_enrolled_rate: NO_RATE, target_seats: null, remaining_seats: null, grades_with_target: 0,
    matured: { days: 60, deposit_rate: NO_RATE, enrolled_rate: NO_RATE }, ...changes,
  }
}

// 義華、明華、仁武取自 C2 test_compare_rows_and_seats／test_compare_without_targets 的期望值；
// 崇德是超額：計畫 2，已保留 3。
const YIHUA = row('yihua', {
  visit: 4, deposit: 3, enrolled: 1, effective_deposit: 3, pending_deposit: 2,
  visit_to_deposit_rate: rate(75, 3, 4), visit_to_deposit_range: { low: 55.6, high: 85.8 }, visit_to_enrolled_rate: rate(25, 1, 4),
  deposit_to_enrolled_rate: rate(33.3, 1, 3), effective_to_enrolled_rate: rate(33.3, 1, 3),
  target_seats: 10, remaining_seats: 8, grades_with_target: 2,
})
const MINGHUA = row('minghua', {
  visit: 1, visit_to_deposit_rate: rate(0, 0, 1), visit_to_deposit_range: { low: 44.8, high: 81.2 }, visit_to_enrolled_rate: rate(0, 0, 1),
})
const CHONGDE = row('chongde', {
  visit: 3, deposit: 3, effective_deposit: 3, pending_deposit: 3,
  visit_to_deposit_rate: rate(100, 3, 3), visit_to_deposit_range: { low: 61.4, high: 90.4 }, visit_to_enrolled_rate: rate(0, 0, 3),
  deposit_to_enrolled_rate: rate(0, 0, 3), effective_to_enrolled_rate: rate(0, 0, 3),
  target_seats: 2, remaining_seats: -1, grades_with_target: 1,
})
const RENWU = row('renwu')

const compare = (rows: AdmissionsCompareRow[], schoolYear: number | null = 115, semester: number | null = 1): AdmissionsCompare => ({
  as_of: '2026-10-01T04:00:00Z', school_year: schoolYear, semester, seat_semester: semester ?? 1, rows,
})

const cells = (tr: Dom) => tr.findAll('th, td').map((cell) => cell.text())
const headers = (root: VueWrapper | Dom) => root.findAll('thead th').map((th) => th.text())
const bodyRows = (root: VueWrapper | Dom) => root.findAll('tbody tr').map(cells)
const tabTexts = (wrapper: VueWrapper) => wrapper.findAll('.stats-tabs .stats-tab').map((tab) => tab.text())
const catTexts = (wrapper: VueWrapper) => wrapper.findAll('.stats-nav__cats .status-tab').map((tab) => tab.text())
const statsProps = (changes: Record<string, unknown> = {}) => ({ campusKey: 'yihua', schoolYear: 115, semester: 1, campusKeys: ALL, ...changes })

// 統計本身不是這支測試的重點：一筆訪視的最小資料，讓子分頁出現。
function quietStats(): AdmissionsStats {
  const snap = {
    visit: 1, deposit: 0, enrolled: 0, transfer_term: 0, pending_deposit: 0, effective_deposit: 0, effective_enrolled: 0,
    visit_to_deposit_rate: 0, visit_to_enrolled_rate: 0, deposit_to_enrolled_rate: null, effective_to_enrolled_rate: null,
  }
  const diff = { current: 1, previous: 0, delta: 1 }
  const rateDiff = { current: null, previous: null, delta: null }
  return {
    as_of: '2026-10-01T04:00:00Z',
    filters: { campus_key: 'yihua', school_year: 115, semester: 1, reference_month: null },
    reference_month: '115.09',
    kpi: { ...snap, unique_visit: 1, unique_deposit: 0 },
    decision_summary: { current_month: snap, rolling_30d: snap, rolling_90d: snap, ytd: snap },
    funnel_snapshot: { visit: 1, deposit: 0, enrolled: 0, transfer_term: 0, effective_deposit: 0, pending_deposit: 0 },
    month_over_month: {
      current_month: '115.09', previous_month: '115.08', previous_until: '2026-09-01', previous_entered_later: 0, visit: diff, deposit: diff, enrolled: diff, effective_deposit: diff,
      pending_deposit: diff, visit_to_deposit_rate: rateDiff, visit_to_enrolled_rate: rateDiff,
      deposit_to_enrolled_rate: rateDiff, effective_to_enrolled_rate: rateDiff,
    },
    alerts: [], top_action_queue: [], monthly: [{ month: '115.09', ...snap }], by_year: [{ year: '115', ...snap }],
    by_grade: [], month_grade: {}, month_grade_rows: [], deposits_without_date: 0, enrollments_without_date: 0, without_term: 0,
    by_source: [], by_channel: [], by_source_category: [], top_source_names: [], by_tour_guide: [],
    tour_guide_source_cross: { tour_guides: [], sources: [] }, no_deposit_reasons: [], no_deposit_total: 0,
    no_deposit_priority: { high: 0, medium: 0, low: 0, other: 0 },
    no_deposit_summary: { high_potential_count: 0, overdue_followup_count: 0, cold_count: 0, high_potential_backlog_count: 0 },
    withdraw_reasons: emptyWithdrawReasons(), withdraw_total: 0,
    deposit_timing: { status: 'insufficient', visits: 1, deposited: 0, missing_time: 0, backfilled: 0, min_events: 10, checkpoints: [], half_by_day: null },
    deposit_pace: { evaluable: false, reason: 'insufficient_baseline', month: '115.09', visits: 1, expected: null, observed: 0, slow: false },
  }
}

const openCompare = (wrapper: VueWrapper) => openStatsSub(wrapper, '五校比較')

describe('五校比較表（規格 9.3）', () => {
  it('每校一列：招生案件數、比率寫分子分母；不顯示計畫名額與名額剩餘（名額規劃已拿掉）', async () => {
    const { wrapper } = await mountWith(CompareTable, { props: { rows: [YIHUA, MINGHUA, CHONGDE, RENWU], term: '115 上學期' } })

    expect(wrapper.get('.stats-block__title').text()).toBe('五校比較（115 上學期）')
    expect(wrapper.text()).toContain('數字是招生案件數')
    expect(wrapper.text()).toContain('不是跨校去重後的孩子數')
    expect(headers(wrapper)).toEqual([
      '校區', '參觀', '預繳', '註冊', '有效預繳', '預繳未註冊',
      '參觀→預繳率', '可能範圍', '參觀→註冊率', '預繳→註冊率', '排除轉期→註冊率',
    ])
    expect(bodyRows(wrapper)).toEqual([
      ['義華', '4', '3', '1', '3', '2', '75.0%（3/4）', '56–86%', '25.0%（1/4）', '33.3%（1/3）', '33.3%（1/3）'],
      ['明華', '1', '0', '0', '0', '0', '0.0%（0/1）', '45–81%', '0.0%（0/1）', '—（0/0）', '—（0/0）'],
      ['崇德', '3', '3', '0', '3', '3', '100.0%（3/3）', '61–90%', '0.0%（0/3）', '0.0%（0/3）', '0.0%（0/3）'],
      ['仁武', '0', '0', '0', '0', '0', '—（0/0）', '—', '—（0/0）', '—（0/0）', '—（0/0）'],
    ])
    expect(wrapper.text()).not.toContain('名額')
  })

  // 1280 螢幕側欄之外只剩 962px，十一欄的自然寬度約 980px：表框內會多出 16–21px 的橫捲。收緊內距的樣式（CompareTable.vue 的 .compare-table :deep）
  // 靠這個 class 掛上，jsdom 量不到版面，至少守住 class 沒被拿掉；實際寬度要在瀏覽器量（1280 寬、框內不出現橫向捲軸）。
  it('根元素帶 compare-table，表格內距樣式才套得到', async () => {
    const { wrapper } = await mountWith(CompareTable, { props: { rows: [YIHUA], term: '115 上學期' } })
    expect(wrapper.get('.stats-block').classes()).toContain('compare-table')
  })
})

describe('統計分頁的「五校比較」子分頁', () => {
  it('只看得到一個校區：沒有這個子分頁，也不讀 compare', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats() })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ campusKeys: ['yihua'] }) })

    expect(catTexts(wrapper)).toEqual(['招生轉換', '參觀預約', '區域與市場'])
    expect(wrapper.find('#stats-tab-compare').exists()).toBe(false)
    expect(wrapper.find('#stats-tab-ads').exists()).toBe(false)
    expect(pathsTo(get, '/admin/admissions/compare')).toEqual([])
  })

  it('多校：切到五校比較才讀，帶頁首的學年學期，依後端順序每校一列', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA, MINGHUA, CHONGDE, RENWU]) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    expect(catTexts(wrapper)).toEqual(['招生轉換', '參觀預約', '區域與市場', '五校與廣告'])
    expect(pathsTo(get, '/admin/admissions/compare')).toEqual([])

    const pane = await openCompare(wrapper)
    expect(tabTexts(wrapper)).toEqual(['五校比較', '廣告成效'])
    expect(pathsTo(get, '/admin/admissions/compare')).toEqual(['/admin/admissions/compare?school_year=115&semester=1'])
    expect(bodyRows(pane.get('.compare-table')).map((tr) => tr[0])).toEqual(['義華', '明華', '崇德', '仁武'])
  })

  it('頁首整學年：請求不帶 semester，標題寫整學年', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA], 115, null) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ semester: null }) })

    const pane = await openCompare(wrapper)
    expect(pathsTo(get, '/admin/admissions/compare').at(-1)).toBe('/admin/admissions/compare?school_year=115')
    expect(pane.get('.compare-table .stats-block__title').text()).toBe('五校比較（115 學年）')
  })

  it('頁首選下學期：請求帶 semester=2，標題寫下學期', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA], 115, 2) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ semester: 2 }) })

    const pane = await openCompare(wrapper)
    expect(pathsTo(get, '/admin/admissions/compare').at(-1)).toBe('/admin/admissions/compare?school_year=115&semester=2')
    expect(pane.get('.compare-table .stats-block__title').text()).toBe('五校比較（115 下學期）')
  })

  it('頁首沒選學年學期：算所有入學學年，請求不帶學年（2026-12-23 前會退回目前學年）；之後選了學年就重讀', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': (path: string) => compare([YIHUA], path.includes('school_year=116') ? 116 : null, null) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ schoolYear: null, semester: null }) })

    const pane = await openCompare(wrapper)
    expect(pathsTo(get, '/admin/admissions/compare').at(-1)).toBe('/admin/admissions/compare')
    expect(pane.get('.compare-table .stats-block__title').text()).toBe('五校比較（所有入學學年）')

    await wrapper.setProps({ schoolYear: 116 })
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/compare').at(-1)).toBe('/admin/admissions/compare?school_year=116')
    expect(pane.get('.compare-table .stats-block__title').text()).toBe('五校比較（116 學年）')
  })

  it('沒選學年只選了下學期：請求只帶 semester，標題寫所有學年的下學期', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA], null, 2) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ schoolYear: null, semester: 2 }) })

    const pane = await openCompare(wrapper)
    expect(pathsTo(get, '/admin/admissions/compare').at(-1)).toBe('/admin/admissions/compare?semester=2')
    expect(pane.get('.compare-table .stats-block__title').text()).toBe('五校比較（所有學年的下學期）')
  })

  it('在五校比較時換學期：重讀，舊學期的回應晚到也不會蓋掉', async () => {
    const first = deferred<AdmissionsCompare>()
    const second = deferred<AdmissionsCompare>()
    mockGet({
      '/admin/admissions/stats': quietStats(),
      '/admin/admissions/area/compare': areaCompare(),
      '/admin/admissions/compare': (path: string) => (path.endsWith('semester=1') ? first.promise : second.promise),
    })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    await openCompare(wrapper)

    await wrapper.setProps({ semester: 2 })
    await flushPromises()
    second.resolve(compare([row('yihua', { visit: 7 })], 115, 2))
    await flushPromises()
    first.resolve(compare([YIHUA]))
    await flushPromises()

    const pane = wrapper.get('#stats-pane-compare')
    expect(pane.get('.compare-table .stats-block__title').text()).toBe('五校比較（115 下學期）')
    expect(bodyRows(pane.get('.compare-table'))[0]![1]).toBe('7')
  })

  it('匯出 CSV：檔名用比較結果的學年學期與台北日期，欄名同畫面、比率寫分子分母', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-01T23:30:00+08:00'))
    mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA, MINGHUA, RENWU], 115, null) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ semester: null }) })
    const pane = await openCompare(wrapper)

    await pane.get('.compare-table [data-test="stats-csv"]').trigger('click')
    const [filename, csv] = vi.mocked(downloadCsv).mock.calls.at(-1)!
    expect(filename).toBe('招生統計-五校比較-115 學年-2026-10-01.csv')
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe('\uFEFF校區,參觀,預繳,註冊,有效預繳,預繳未註冊,參觀→預繳率,可能範圍下限,可能範圍上限,參觀→註冊率,預繳→註冊率,排除轉期→註冊率')
    expect(lines[1]).toBe('義華,4,3,1,3,2,75.0%（3/4）,55.6,85.8,25.0%（1/4）,33.3%（1/3）,33.3%（1/3）')
    // 比率沒有值（分母 0）寫空白，不把畫面的「—（0/0）」寫進 CSV；有值的仍帶分子分母。範圍沒有值也是兩格空白。
    expect(lines[2]).toBe('明華,1,0,0,0,0,0.0%（0/1）,44.8,81.2,0.0%（0/1）,,')
    expect(lines[3]).toBe('仁武,0,0,0,0,0,,,,,,')
    expect(lines.join('')).not.toContain('—')
    expect(pane.text()).toContain('—（0/0）')
    expect(lines).toHaveLength(5)
  })

  it('讀取失敗：顯示錯誤，按重新載入再讀一次', async () => {
    let fail = true
    const get = mockGet({
      '/admin/admissions/stats': quietStats(),
      '/admin/admissions/area/compare': areaCompare(),
      '/admin/admissions/compare': () => {
        if (fail) throw new Error('network')
        return compare([YIHUA])
      },
    })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)

    // 只有這張表讀不到：各校招生進度與周邊環境照常。
    expect(pane.get('.load-failure').text()).toContain('讀不到五校比較。')
    expect(pane.find('[data-test="campus-progress"]').exists()).toBe(true)
    expect(pane.find('.area-compare').exists()).toBe(true)
    fail = false
    await button(pane.get('.load-failure'), '重新載入')!.trigger('click')
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/compare')).toHaveLength(2)
    expect(pane.find('.load-failure').exists()).toBe(false)
    expect(bodyRows(pane.get('.compare-table'))[0]![0]).toBe('義華')
  })

  it('招生統計（單校）讀不到：五校比較照樣讀得到', async () => {
    mockGet({ '/admin/admissions/stats': () => { throw new Error('network') }, '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA]) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps({ sub: 'compare' }) })
    expect(bodyRows(wrapper.get('.compare-table'))[0]![0]).toBe('義華')
    expect(wrapper.find('.load-failure').exists()).toBe(false)
  })
})

describe('五校比較：各校招生進度與「同樣給 60 天」（2026-12-23）', () => {
  const matured = (visits: number, deposits: number, enrolled: number) => ({
    days: 60, deposit_rate: rate(visits ? Math.round((deposits / visits) * 1000) / 10 : null, deposits, visits), enrolled_rate: rate(visits ? Math.round((enrolled / visits) * 1000) / 10 : null, enrolled, visits),
  })

  it('最上面是各校招生進度：離目標、該聯絡、該標註冊；校名在這裡不是連結（周邊環境那張才是）', async () => {
    mockGet({
      '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA, MINGHUA]),
      '/admin/admissions/progress/campuses': progressCampuses([
        progressCampusRow('yihua', { visits: { current: 23, previous: 18 }, contact: 7, seats: { estimate: 144, target: 200, gap: -56, grades: [], next_tier: 'base', next_tier_short: 46 } }),
        progressCampusRow('minghua'),
      ]),
    })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)
    const table = pane.get('[data-test="campus-progress"]')
    expect(pane.get('.campuses__head h3').text()).toBe('各校招生進度')
    expect(bodyRows(table).map((tr) => tr[0])).toEqual(['義華', '明華'])
    expect(table.text()).toContain('還差 56')
    // 四張表由上到下：招生進度 → 同樣 60 天 → 件數與比率 → 周邊環境。
    const order = ['[data-test="campus-progress"]', '[data-test="matured"]', '.compare-table', '.area-compare'].map((selector) => pane.get(selector).element)
    for (let i = 1; i < order.length; i += 1) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('同樣給 60 天：不到 20 位的學校寫「先不比」，不畫比率', async () => {
    mockGet({
      '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(),
      '/admin/admissions/compare': compare([row('yihua', { visit: 40, matured: matured(30, 12, 6) }), row('minghua', { visit: 9, matured: matured(8, 8, 8) })]),
    })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = (await openCompare(wrapper)).get('[data-test="matured"]')
    expect(pane.get('h3').text()).toBe('同樣給 60 天，各校有多少家長預繳、註冊（115 上學期）')
    expect(headers(pane)).toEqual(['校區', '參觀滿 60 天', '60 天內預繳', '60 天內註冊'])
    expect(bodyRows(pane)).toEqual([['義華', '30 位', '40.0%12／30', '20.0%6／30'], ['明華', '8 位', '還不到 20 位，先不比']])
    // 補登的不列入，人數會比下面那張表少：要說，不然同一頁兩個數字對不上。
    expect(pane.get('.hint').text()).toContain('事後補登的不算')
  })
})

describe('五校比較：五校都沒有訪視', () => {
  it('五校 visit 全是 0 不畫整張 0 的表，改寫一句話；周邊環境表照常', async () => {
    const zero = (key: string) => ({ ...row(key), visit: 0, deposit: 0, enrolled: 0, effective_deposit: 0, pending_deposit: 0 })
    mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([zero('yihua'), zero('minghua')]) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)

    expect(pane.get('[data-test="compare-empty"]').text()).toContain('115 上學期五校都還沒有招生訪視')
    expect(pane.find('.compare-table').exists()).toBe(false)
    expect(pane.find('.area-compare').exists()).toBe(true)
  })

  it('只要有一校有訪視就畫表，不顯示空狀態', async () => {
    mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/area/compare': areaCompare(), '/admin/admissions/compare': compare([YIHUA, MINGHUA]) })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)

    expect(pane.find('[data-test="compare-empty"]').exists()).toBe(false)
    expect(pane.find('.compare-table').exists()).toBe(true)
  })
})

describe('五校比較的「周邊環境」表（2026-11-16）', () => {
  const AREA_COMPARE = '/admin/admissions/area/compare'
  const radiusInputs = (pane: Dom) => pane.get('[aria-label="範圍"]').findAll('input.el-radio-button__original-radio')
  const areaRows = (pane: Dom) => bodyRows(pane.get('.area-compare'))

  it('切到五校比較才讀（預設 3 公里），招生件數表下面多一張周邊環境表，不用學年學期', async () => {
    const get = mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/compare': compare([YIHUA]), [AREA_COMPARE]: areaCompare() })
    get.mockClear()
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    expect(pathsTo(get, AREA_COMPARE)).toEqual([])
    const pane = await openCompare(wrapper)
    expect(pathsTo(get, AREA_COMPARE)).toEqual(['/admin/admissions/area/compare?radius_km=3'])
    expect(pane.text()).toContain('周邊環境')
    expect(areaRows(pane)).toHaveLength(5)
    expect(areaRows(pane).map((tr) => tr[0]!.slice(0, 2))).toEqual(['義華', '明華', '崇德', '國際', '仁武'])
    expect(areaRows(pane)[3]![0]).toBe('國際（讀取失敗）')
    expect(pane.text()).toContain('人口為最新月份；收費為 3 歲、和私立一般園所比；幼兒園家數不含常春藤各校。')
  })

  it('切 1 公里重讀；晚到的舊回應丟掉', async () => {
    const slow = deferred<unknown>()
    const get = mockGet({
      '/admin/admissions/stats': quietStats(), '/admin/admissions/compare': compare([YIHUA]),
      [AREA_COMPARE]: (path: string) => (path.endsWith('radius_km=3') ? slow.promise : areaCompare({ radius_km: 1 })),
    })
    get.mockClear()
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)
    await radiusInputs(pane)[0]!.setValue()
    await flushPromises()
    expect(pathsTo(get, AREA_COMPARE)).toEqual(['/admin/admissions/area/compare?radius_km=3', '/admin/admissions/area/compare?radius_km=1'])
    expect(pane.get('.area-compare').text()).toContain('1 公里內')
    slow.resolve(areaCompare({ radius_km: 3 }))
    await flushPromises()
    expect(pane.get('.area-compare').text()).toContain('1 公里內')
  })

  it('周邊環境讀取失敗：招生件數表照常，周邊環境顯示錯誤與重新載入', async () => {
    const get = mockGet({
      '/admin/admissions/stats': quietStats(), '/admin/admissions/compare': compare([YIHUA, MINGHUA]),
      [AREA_COMPARE]: () => { throw new Error('boom') },
    })
    get.mockClear()
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)
    expect(bodyRows(pane.get('.compare-table')).map((tr) => tr[0])).toEqual(['義華', '明華'])
    expect(pane.find('.area-compare table').exists()).toBe(false)
    expect(pane.get('.area-compare .load-failure').text()).toContain('讀不到周邊環境。')
    get.mockClear()
    mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/compare': compare([YIHUA]), [AREA_COMPARE]: areaCompare() })
    await button(pane.get('.load-failure'), '重新載入')!.trigger('click')
    await flushPromises()
    expect(areaRows(pane)).toHaveLength(5)
  })

  it('點校區名：emit open-area 帶校區代碼', async () => {
    mockGet({ '/admin/admissions/stats': quietStats(), '/admin/admissions/compare': compare([YIHUA]), [AREA_COMPARE]: areaCompare() })
    const { wrapper } = await mountWith(StatsTab, { props: statsProps() })
    const pane = await openCompare(wrapper)
    await pane.findAll('.area-compare button.stats-table__name-link')[1]!.trigger('click')
    expect(wrapper.emitted('open-area')).toEqual([['minghua']])
  })
})

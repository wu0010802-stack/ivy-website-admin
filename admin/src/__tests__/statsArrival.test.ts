// 招生統計：從連結、警示、上一頁過來時停在哪裡、讀屏聽到什麼（2026-12-23）。
// 捲動的細節（跟著頁面長高對位、使用者一動就放手）在 useReturnScroll 自己的測試。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import StatsTab from '../components/admissions/StatsTab.vue'
import ComparePane from '../components/admissions/stats/ComparePane.vue'
import NoDepositList from '../components/admissions/NoDepositList.vue'
import '../components/analytics/BookingStatsPane.vue'
import { areaCompare, cleanup, deferred, mockGet, mountWith, pathsTo, progressCampuses, progressData } from './admissionsTestKit'

const scroll = { savedTop: vi.fn(() => 0), restore: vi.fn(), cancel: vi.fn() }
vi.mock('../composables/useReturnScroll', () => ({ useReturnScroll: () => scroll }))

const EMPTY_LIST = {
  total: 0, page: 1, page_size: 50, summary: { high_potential_count: 0, overdue_followup_count: 0, cold_count: 0 },
  states: { contact: 0, due: 0, never: 0, open: 0, dropped: 0, passed: 0 }, records: [],
}
const props = (changes: Record<string, unknown> = {}) => ({ campusKey: 'yihua', schoolYear: null, semester: null, campusKeys: ['yihua', 'minghua'], sub: 'progress', arrival: 0, ...changes })
const scrollTo = vi.fn()

beforeEach(() => {
  scroll.savedTop.mockReturnValue(0)
  vi.stubGlobal('scrollTo', scrollTo)
  vi.stubGlobal('scrollY', 1200)
  // 內容開頭在畫面上方 900px 處：已經捲過去了。
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: -900 } as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('換到另一頁、換了校區之後停在哪裡', () => {
  const routes = { '/admin/admissions/progress': progressData(), '/admin/admissions/progress/campuses': progressCampuses(), '/admin/admissions/no-deposit-records': EMPTY_LIST }

  it('按分頁：新分頁從開頭看起，不看瀏覽歷程記的位置', async () => {
    mockGet(routes)
    scroll.savedTop.mockReturnValue(700)
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    await wrapper.get('#stats-tab-nodeposit').trigger('click')
    await flushPromises()
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo.mock.calls[0]![0].top).toBeLessThan(1200)
    expect(scroll.restore).not.toHaveBeenCalled()
  })

  it('連結帶到另一校的同一頁：從開頭看起；上一頁：回到離開時的位置', async () => {
    mockGet(routes)
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    await wrapper.setProps({ campusKey: 'minghua', arrival: 1 })
    await flushPromises()
    expect(scrollTo).toHaveBeenCalledTimes(1)
    scrollTo.mockClear()
    scroll.savedTop.mockReturnValue(890)
    await wrapper.setProps({ campusKey: 'yihua', arrival: 2 })
    await flushPromises()
    expect(scroll.restore).toHaveBeenCalledWith(890)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('在這一頁換校區或學年（不是連結）：停在原處，兩校才好對著看', async () => {
    mockGet(routes)
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    expect(scrollTo).not.toHaveBeenCalled()
    expect(scroll.restore).not.toHaveBeenCalled()
  })
})

// 頁首底下黏著的那一塊（桌機是導覽列、900px 以下是 48px 的一條）會蓋住捲過去的東西；
// 區域分析在手機選里後，卡片標題曾整行被蓋住（2026-12-23）。
describe('捲過去、聚焦時讓開黏住的那一塊', () => {
  it('導覽列多高由頁面量，條件折行變高時跟著變', async () => {
    mockGet({ '/admin/admissions/progress': progressData(), '/admin/admissions/progress/campuses': progressCampuses() })
    const watched: { run: () => void; target?: Element }[] = []
    vi.stubGlobal('ResizeObserver', class {
      private entry: { run: () => void; target?: Element }
      constructor(callback: () => void) { watched.push(this.entry = { run: callback }) }
      observe(target: Element) { this.entry.target = target }
      unobserve() {}
      disconnect() { this.entry.target = undefined }
    })
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(157)
    const { wrapper } = await mountWith(StatsTab, { props: props() })
    const nav = watched.find((entry) => entry.target?.classList.contains('stats-nav'))!
    const root = wrapper.get('.stats').element as HTMLElement
    nav.run()
    expect(root.style.getPropertyValue('--stats-nav-h')).toBe('157px')
    height.mockReturnValue(104)
    nav.run()
    expect(root.style.getPropertyValue('--stats-nav-h')).toBe('104px')
    height.mockRestore()
    wrapper.unmount()
    expect(nav.target).toBeUndefined()
  })

  it('招生統計各頁要讓開多少都從 --stats-stuck 算，不寫死', () => {
    const files = import.meta.glob('../components/admissions/**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const margins = Object.entries(files).flatMap(([file, source]) => [...source.matchAll(/scroll-margin-top:\s*([^;]+);/g)].map((match) => `${file} ${match[1]}`))
    expect(margins.length).toBeGreaterThan(0)
    expect(margins.filter((item) => !item.includes('var(--stats-stuck'))).toEqual([])
    expect(files['../components/admissions/StatsTab.vue']).toMatch(/--stats-stuck: var\(--stats-nav-h, \d+px\);/)
  })
})

describe('讀屏與鍵盤', () => {
  it('招生統計還在讀：分頁不指到還沒畫出來的內容，骨架有角色與名稱；讀好才指過去', async () => {
    const slow = deferred<unknown>()
    mockGet({ '/admin/admissions/stats': slow.promise, '/admin/admissions/progress': progressData() })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'class' }) })
    expect(wrapper.get('#stats-tab-class').attributes('aria-controls')).toBeUndefined()
    expect(wrapper.get('.stats-skeleton').attributes()).toMatchObject({ role: 'status', 'aria-label': '正在讀取招生統計' })
    // 還沒打開過的也不寫。
    expect(wrapper.get('#stats-tab-progress').attributes('aria-controls')).toBeUndefined()
    for (const tab of wrapper.findAll('[role="tab"][aria-controls]')) expect(wrapper.find(`#${tab.attributes('aria-controls')}`).exists()).toBe(true)
  })

  it('名單自己讀，不等 /stats：打開就有內容，分頁指得過去', async () => {
    mockGet({ '/admin/admissions/stats': deferred<unknown>().promise, '/admin/admissions/no-deposit-records': EMPTY_LIST })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'nodeposit' }) })
    expect(wrapper.get('#stats-tab-nodeposit').attributes('aria-controls')).toBe('stats-pane-nodeposit')
    expect(wrapper.find('#stats-pane-nodeposit').exists()).toBe(true)
  })
})

describe('在名單裡記了聯絡', () => {
  it('五校比較的「該聯絡」也要重讀：切回去看到的不能還是記之前的', async () => {
    const get = mockGet({
      '/admin/admissions/progress/campuses': progressCampuses(), '/admin/admissions/area/compare': areaCompare(),
      '/admin/admissions/compare': { as_of: '2026-12-23T04:00:00Z', school_year: null, semester: null, seat_semester: 1, rows: [] },
      '/admin/admissions/no-deposit-records': EMPTY_LIST,
    })
    const { wrapper } = await mountWith(StatsTab, { props: props({ sub: 'compare' }) })
    expect(wrapper.findComponent(ComparePane).exists()).toBe(true)
    expect(pathsTo(get, '/admin/admissions/progress/campuses')).toHaveLength(1)
    await wrapper.setProps({ sub: 'nodeposit' })
    await flushPromises()
    wrapper.findComponent(NoDepositList).vm.$emit('changed')
    await flushPromises()
    await wrapper.setProps({ sub: 'compare' })
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/progress/campuses')).toHaveLength(2)
  })
})

// 招生入學與招生統計的日常使用（2026-12-22 盤點）：學年條件要看得出來、返回時篩選還在、
// 看板的提醒四個地方都有、按錯階段退得回來、對話框的按鈕不用捲到底才找得到。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory, RouterView, type Router } from 'vue-router'
import ElementPlus, { ElMessage } from 'element-plus'
import AdmissionsFilterBar from '../components/admissions/AdmissionsFilterBar.vue'
import ContactLogDialog from '../components/admissions/ContactLogDialog.vue'
import FunnelBoard from '../components/admissions/FunnelBoard.vue'
import RecordDialog from '../components/admissions/RecordDialog.vue'
import RecordsTab from '../components/admissions/RecordsTab.vue'
import StatsTab from '../components/admissions/StatsTab.vue'
import DepositList from '../components/admissions/roster/DepositList.vue'
import RosterTab from '../components/admissions/roster/RosterTab.vue'
import RosterTable from '../components/admissions/roster/RosterTable.vue'
import StudentDialog from '../components/admissions/roster/StudentDialog.vue'
import StudentMenu from '../components/admissions/roster/StudentMenu.vue'
import TransitionDialog from '../components/admissions/TransitionDialog.vue'
import AdmissionsStatsView from '../views/AdmissionsStatsView.vue'
import AdmissionsView from '../views/AdmissionsView.vue'
import { listRecords, recordsExport } from '../api/admissions'
import { SEARCH_HEADER } from '../api/searchHeader'
import type { AdmissionsStats } from '../api/types'
import { useAuthStore } from '../stores/auth'
import {
  board, bodyOf, button, card, cleanup, emptyWithdrawReasons, mockGet, mockPost, mountWith, pathsTo, queryOf, reception, superAdmin, visit, wrappers,
} from './admissionsTestKit'
import { klass, roster, student } from './rosterTestKit'

// 靜態匯入讓 lazyComponent 的動態 import 直接命中快取（同 admissionsView.test.ts）。
void RosterTab

const bodyText = () => document.body.textContent ?? ''
const bodyButton = (text: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>('button')].find((element) => element.textContent?.trim() === text)
const selectOf = (wrapper: VueWrapper, label: string) =>
  wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === label)!
const stubMedia = (matches: (query: string) => boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), media: query, addEventListener() {}, removeEventListener() {} }))
const recordsProps = (changes: Record<string, unknown> = {}) => ({ campusKey: 'yihua', schoolYear: 115, semester: null, month: '', visitRequestId: '', ...changes })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00+08:00'))
})
afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe('訪視明細：篩完是空的，要看得出還只看某一個學年', () => {
  // 接待問「今天有誰要聯絡」：追蹤選已到期是 0 筆，其實明年才入學的有 2 位。
  it('有篩選又選了學年：原句下面寫只看哪一學年，按「看所有學年」往上清掉學年', async () => {
    mockGet({ '/admin/admissions/records': [] })
    const { wrapper } = await mountWith(RecordsTab, { props: recordsProps() })
    expect(wrapper.text()).not.toContain('看所有學年')
    selectOf(wrapper, '追蹤狀態').vm.$emit('update:modelValue', 'due')
    await flushPromises()
    expect(wrapper.text()).toContain('目前篩選條件下沒有訪視紀錄。')
    expect(wrapper.text()).toContain('只看 115 學年入學的訪視。')
    await button(wrapper, '看所有學年')!.trigger('click')
    expect(wrapper.emitted('clear-term')).toHaveLength(1)
    // 其他篩選留著。
    expect(selectOf(wrapper, '追蹤狀態').props('modelValue')).toBe('due')
  })

  it('選了學期就寫到學期；沒選學年就不寫', async () => {
    mockGet({ '/admin/admissions/records': [] })
    const { wrapper } = await mountWith(RecordsTab, { props: recordsProps({ semester: 1, month: '115.09' }) })
    expect(wrapper.text()).toContain('只看 115 上學期入學的訪視。')
    await wrapper.setProps({ schoolYear: null, semester: null })
    await flushPromises()
    expect(wrapper.text()).toContain('目前篩選條件下沒有訪視紀錄。')
    expect(button(wrapper, '看所有學年')).toBeUndefined()
  })

  it('手機的卡片清單也一樣', async () => {
    stubMedia(() => true)
    mockGet({ '/admin/admissions/records': [] })
    const { wrapper } = await mountWith(RecordsTab, { props: recordsProps({ month: '115.09' }) })
    expect(wrapper.get('.records-cards-wrap').text()).toContain('只看 115 學年入學的訪視。')
    await button(wrapper, '看所有學年')!.trigger('click')
    expect(wrapper.emitted('clear-term')).toHaveLength(1)
  })

  it('搜尋框說得出可以打電話找', async () => {
    mockGet({ '/admin/admissions/records': [] })
    const { wrapper } = await mountWith(RecordsTab, { props: recordsProps() })
    expect(wrapper.get('input[aria-label="搜尋訪視"]').attributes('placeholder')).toBe('姓名、電話、地址或備註')
  })
})

describe('新增訪視存到別的學年：頁面跟著換過去', () => {
  it('訪視明細與看板都把目前看的學期交給表單；看板不限學年時實際只看目前學年', async () => {
    mockGet({ '/admin/admissions/records': [], '/admin/admissions/board': board() })
    const records = await mountWith(RecordsTab, { props: recordsProps({ semester: 1 }) })
    expect(records.wrapper.getComponent(RecordDialog).props('scope')).toEqual({ schoolYear: 115, semester: 1 })
    const funnel = await mountWith(FunnelBoard, { props: { campusKey: 'yihua', schoolYear: null, semester: null } })
    expect(funnel.wrapper.getComponent(RecordDialog).props('scope')).toEqual({ schoolYear: 115, semester: null })
  })

  it.each(['records', 'funnel'])('%s：表單要求改看 116 學年，頁首條件與網址換成 116', async (tab) => {
    mockGet({ '/admin/admissions/records': [], '/admin/admissions/board': board() })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: `/admissions?campus=yihua&sem=1${tab === 'records' ? '&tab=records' : ''}` })
    wrapper.getComponent(RecordDialog).vm.$emit('view-term', { schoolYear: 116, semester: 1 })
    await flushPromises()
    expect(router.currentRoute.value.query).toMatchObject({ campus: 'yihua', sy: '116', sem: '1' })
  })
})

// 看案件再返回，篩選要還在（條件裡有人名、電話，記在瀏覽歷程，不寫進網址）。
describe('訪視明細的篩選記在這一筆瀏覽歷程', () => {
  const Page = defineComponent({ template: '<div />' })

  async function mountPage(path?: string) {
    const pinia = createPinia()
    useAuthStore(pinia).user = superAdmin()
    if (path) window.history.replaceState(null, '', path)
    // 用 RouterView 掛：和正式的一樣，換頁時整頁卸載、返回時重新掛上。
    const router: Router = createRouter({
      history: createWebHistory(),
      routes: [{ path: '/admissions', component: AdmissionsView }, { path: '/:pathMatch(.*)*', component: Page }],
    })
    await router.push(window.location.pathname + window.location.search)
    const wrapper = mount(RouterView, { attachTo: document.body, global: { plugins: [pinia, router, ElementPlus] } } as never) as unknown as VueWrapper
    wrappers.push(wrapper)
    await flushPromises()
    return { router, page: wrapper }
  }
  const lastList = (get: ReturnType<typeof mockGet>) => queryOf(pathsTo(get, '/admin/admissions/records?').at(-1)!)
  const full = Array.from({ length: 50 }, (_, index) => visit({ id: `v-${index}`, child_name: `幼生${index}` }))

  it('看案件再返回：追蹤、負責人、搜尋字與頁碼都還在，第一次讀就帶著；網址沒有人名', async () => {
    const get = mockGet({ '/admin/admissions/records': full, '/admin/admissions/staff': [{ id: 'u-1', display_name: '林老師', email: 'a@ivy.example' }] })
    const { router, page: list } = await mountPage('/admissions?campus=yihua&tab=records')
    selectOf(list, '追蹤狀態').vm.$emit('update:modelValue', 'due')
    selectOf(list, '追蹤負責人').vm.$emit('update:modelValue', 'u-1')
    vi.useRealTimers()
    await list.get('input[aria-label="搜尋訪視"]').setValue('王媽媽')
    // 讀瀏覽器那一份：router 自己的副本要到換頁時才併入。
    await vi.waitFor(() => expect(JSON.stringify(window.history.state)).toContain('王媽媽'), { timeout: 8000 })
    await flushPromises()
    await button(list, '下一頁')!.trigger('click')
    await flushPromises()
    expect(lastList(get).get('page')).toBe('2')
    expect(decodeURIComponent(window.location.href)).not.toContain('王媽媽')

    await router.push('/visit-requests/abc')
    await flushPromises()
    expect(list.find('input[aria-label="搜尋訪視"]').exists()).toBe(false)
    get.mockClear()
    router.back()
    await vi.waitFor(() => expect(list.find('input[aria-label="搜尋訪視"]').exists()).toBe(true), { timeout: 8000 })
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/records?')).toHaveLength(1)
    expect(Object.fromEntries(lastList(get))).toMatchObject({ follow_up: 'due', owner: 'u-1', page: '2' })
    expect(selectOf(list, '追蹤狀態').props('modelValue')).toBe('due')
    expect((list.get('input[aria-label="搜尋訪視"]').element as HTMLInputElement).value).toBe('王媽媽')
  })

  it('切到別的分頁再切回來，照舊從沒有篩選開始', async () => {
    const get = mockGet({ '/admin/admissions/records': [], '/admin/admissions/board': board() })
    const { page: list } = await mountPage('/admissions?campus=yihua&tab=records')
    selectOf(list, '追蹤狀態').vm.$emit('update:modelValue', 'due')
    await flushPromises()
    list.findComponent({ name: 'ElTabs' }).vm.$emit('update:modelValue', 'funnel')
    await flushPromises()
    list.findComponent({ name: 'ElTabs' }).vm.$emit('update:modelValue', 'records')
    await flushPromises()
    expect(lastList(get).has('follow_up')).toBe(false)
    expect(selectOf(list, '追蹤狀態').props('modelValue')).toBe('')
  })

  it('換了校區才回來：負責人、來源、家長介紹是各校自己的，不帶過去；追蹤照帶', async () => {
    const get = mockGet({ '/admin/admissions/records': [] })
    window.history.replaceState({
      recordsFilters: { campus: 'renwu', followUp: 'due', owner: 'u-1', source: 'Facebook', referrer: '王媽媽', page: 3 },
    }, '', '/admissions?campus=yihua&tab=records')
    await mountPage()
    const query = Object.fromEntries(lastList(get))
    expect(query).toMatchObject({ campus_key: 'yihua', follow_up: 'due', page: '1' })
    for (const key of ['owner', 'source', 'referrer']) expect(query, key).not.toHaveProperty(key)
  })

  it('認不得的值當沒篩', async () => {
    const get = mockGet({ '/admin/admissions/records': [] })
    window.history.replaceState({
      recordsFilters: { campus: 'yihua', followUp: 'someday', grade: '研究所', deposit: 'maybe', reason: '不知道', page: 'x', q: 7 },
    }, '', '/admissions?campus=yihua&tab=records')
    await mountPage()
    const query = Object.fromEntries(lastList(get))
    expect(query).toMatchObject({ page: '1' })
    for (const key of ['follow_up', 'grade', 'has_deposit', 'no_deposit_reason']) expect(query, key).not.toHaveProperty(key)
  })
})

// 從手機通話紀錄、LINE 複製的號碼常帶國碼，換成國內寫法才查得到。其他照原字送：這裡也搜地址與備註，
// 門牌「100-1」去掉連字號就找不到了；電話的符號由後端去掉再比。
describe('訪視明細的搜尋字是電話', () => {
  const sentTerm = (headers: Record<string, string>) => JSON.parse(decodeURIComponent(headers[SEARCH_HEADER]!)).q

  it.each([
    ['+886 912 345 678', '0912345678'],
    ['886912345678', '0912345678'],
    ['0912-345-678', '0912-345-678'],
    ['100-1', '100-1'],
    ['建國路 12345', '建國路 12345'],
  ])('打「%s」，清單與匯出都查「%s」', async (typed, term) => {
    const get = mockGet({ '/admin/admissions/records': [] })
    await listRecords({ campus_key: 'yihua', q: typed, page: 1, page_size: 50 })
    expect(sentTerm((get.mock.calls.at(-1)![1] as { headers: Record<string, string> }).headers)).toBe(term)
    expect(sentTerm(recordsExport({ campus_key: 'yihua', q: typed }).headers)).toBe(term)
  })
})

describe('招生統計：數字只算某一個入學學年時要先說', () => {
  const EMPTY = {
    visit: 0, deposit: 0, enrolled: 0, transfer_term: 0, pending_deposit: 0, effective_deposit: 0,
    visit_to_deposit_rate: null, visit_to_enrolled_rate: null, deposit_to_enrolled_rate: null, effective_to_enrolled_rate: null,
  }
  const same = { current: null, previous: null, delta: null }
  const zero = { current: 0, previous: 0, delta: 0 }
  function stats(filters: Partial<AdmissionsStats['filters']> = {}): AdmissionsStats {
    return {
      as_of: '2026-12-22T02:00:00Z',
      filters: { campus_key: 'yihua', school_year: 115, semester: null, reference_month: null, ...filters },
      reference_month: '115.12',
      kpi: { ...EMPTY, visit: 3, unique_visit: 3, unique_deposit: 0 },
      decision_summary: { current_month: EMPTY, rolling_30d: EMPTY, rolling_90d: EMPTY, ytd: EMPTY },
      funnel_snapshot: { visit: 0, deposit: 0, enrolled: 0, pending_deposit: 0 },
      month_over_month: {
        current_month: '115.12', previous_month: '115.11', previous_until: '2026-11-22', previous_entered_later: 0, visit: zero, deposit: zero, enrolled: zero, effective_deposit: zero,
        visit_to_deposit_rate: same, visit_to_enrolled_rate: same, effective_to_enrolled_rate: same,
      },
      deposit_timing: { status: 'insufficient', min_events: 20, deposited: 0, missing_time: 0, half_by_day: null, checkpoints: [] },
      deposit_pace: { evaluable: false, reason: null, expected: null, observed: 0, slow: false },
      alerts: [], top_action_queue: [], monthly: [], by_year: [], by_grade: [], by_source: [], by_tour_guide: [], month_grade: {}, month_grade_rows: [], without_term: 0,
      no_deposit_priority: {}, no_deposit_reasons: [], no_deposit_summary: {}, no_deposit_total: 0, withdraw_reasons: emptyWithdrawReasons(),
    } as unknown as AdmissionsStats
  }
  const SCOPE = '[data-test="term-scope"]'
  const basis = (wrapper: VueWrapper) => wrapper.get(SCOPE)

  // 2026-12-23：這一句原本在四張卡下面，和下一句說明連在一起；移到數字上面，先看到才不會把一部分當成全部。
  // 後來統計的每一頁都有（statsTab.test.ts），所以由 StatsTab 寫，不在每月統計裡。
  it('四張卡上面寫只算入學 115 學年，按「看所有學年」交給頁面清掉；年度統計寫依哪一年加總', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const { wrapper } = await mountWith(StatsTab, { props: { campusKey: 'yihua', schoolYear: 115, semester: null, campusKeys: ['yihua'], sub: 'overview' } })
    expect(basis(wrapper).text()).toMatch(/^只算 115 學年入學的孩子。/)
    const order = basis(wrapper).element.compareDocumentPosition(wrapper.get('.decision__cards').element)
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(wrapper.text()).toContain('依參觀月份的民國年加總，不是入學學年。')
    await button(basis(wrapper), '看所有學年')!.trigger('click')
    expect(wrapper.emitted('clear-term')).toHaveLength(1)
  })

  it('選了學期寫到學期、只選學期也寫；看所有學年時不寫這一句', async () => {
    mockGet({ '/admin/admissions/stats': stats() })
    const tab = (schoolYear: number | null, semester: number | null) =>
      mountWith(StatsTab, { props: { campusKey: 'yihua', schoolYear, semester, campusKeys: ['yihua'], sub: 'overview' } })
    expect(basis((await tab(115, 1)).wrapper).text()).toMatch(/^只算 115 上學期入學的孩子。/)
    expect(basis((await tab(null, 2)).wrapper).text()).toMatch(/^只算下學期入學的孩子。/)
    const all = await tab(null, null)
    expect(all.wrapper.find(SCOPE).exists()).toBe(false)
    expect(button(all.wrapper, '看所有學年')).toBeUndefined()
  })

  it('從統計頁按下去：網址變成不限學年並重讀', async () => {
    const get = mockGet({ '/admin/admissions/stats': (path: string) => stats({ school_year: queryOf(path).has('school_year') ? 115 : null }) })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: '/admissions-stats?campus=yihua&sub=overview&sy=115' })
    await flushPromises()
    expect(wrapper.findComponent(StatsTab).exists()).toBe(true)
    await button(basis(wrapper), '看所有學年')!.trigger('click')
    await flushPromises()
    // 招生統計的預設就是所有學年，不寫進網址。
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'overview' })
    expect(queryOf(pathsTo(get, '/admin/admissions/stats').at(-1)!).has('school_year')).toBe(false)
  })
})

describe('頁首條件：欄名收起來時，學年自己講清楚是入學學年', () => {
  const bar = (changes: Record<string, unknown> = {}) => ({ campus: 'yihua', schoolYear: 115, semester: null, campusKeys: ['yihua', 'renwu'], defaultYear: 115, ...changes })
  const labels = (wrapper: VueWrapper) => selectOf(wrapper, '入學學年').findAllComponents({ name: 'ElOption' }).map((option) => option.props('label'))

  it('compact 的選項寫「入學 115 學年」；有欄名時照舊寫「115 學年」', async () => {
    const compact = await mountWith(AdmissionsFilterBar, { props: bar({ compact: true }) })
    expect(labels(compact.wrapper)).toContain('入學 115 學年')
    const plain = await mountWith(AdmissionsFilterBar, { props: bar() })
    expect(labels(plain.wrapper)).toContain('115 學年')
  })

  it('招生入學：寬畫面和分頁排同一列、收起欄名；1100px 以下維持分兩列、有欄名', async () => {
    mockGet({ '/admin/admissions/board': board() })
    const wide = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua' })
    const row = wide.wrapper.get('.admissions__bar')
    expect(row.find('.el-tabs').exists()).toBe(true)
    expect(row.getComponent(AdmissionsFilterBar).props('compact')).toBe(true)
    // 分頁在左、條件在右，Tab 鍵的順序也一樣。
    expect(row.element.querySelector('.el-tabs')!.compareDocumentPosition(row.element.querySelector('#admissions-filters')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    cleanup()
    stubMedia((query) => query.includes('1099'))
    mockGet({ '/admin/admissions/board': board() })
    const tablet = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua' })
    const filters = tablet.wrapper.getComponent(AdmissionsFilterBar)
    expect(filters.props('compact')).toBe(false)
    expect(tablet.wrapper.findAllComponents(AdmissionsFilterBar)).toHaveLength(1)
    expect(filters.get('#admissions-filters').element.compareDocumentPosition(tablet.wrapper.get('.el-tabs').element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })
})

describe('編班與缺額：招生看板改過的提醒，每個看得到名字的地方都有', () => {
  const REMOVED = '看板已退預繳'
  const pending = (changes: Record<string, unknown> = {}) =>
    student({ child_name: '甲', status: 'pending', grade: '大班', target_school_year: 115, target_semester: 1, deposit_date: '2026-12-22', board_notice: 'deposit_removed', ...changes })

  it('還沒編班、下學年欄都標出來；沒有提醒的不多字', async () => {
    const data = roster({ classes: [klass()], unassigned: [pending(), pending({ child_name: '乙', board_notice: null })], next_year: [pending({ child_name: '丙', board_notice: 'enrolled' })] })
    const { wrapper } = await mountWith(RosterTable, { props: { roster: data, canWrite: true } })
    const chips = wrapper.findAll('[data-roster-tray] .roster-chip')
    expect(chips[0]!.get('.roster-label').text()).toBe(REMOVED)
    expect(chips[1]!.find('.roster-label').exists()).toBe(false)
    expect(wrapper.get('td.roster-next .roster-label').text()).toBe('看板已註冊')
  })

  it('預繳名單標出來', async () => {
    const { wrapper } = await mountWith(DepositList, { props: { roster: roster({ unassigned: [pending()] }), canWrite: true } })
    expect(wrapper.get('.roster-stu .roster-label').text()).toBe(REMOVED)
  })

  it('點姓名開的選單，資訊區寫出來', async () => {
    const props = { student: pending(), classLabel: '未編班', classes: [], anchor: null, canMove: false }
    await mountWith(StudentMenu, { props })
    expect(document.body.querySelector('.roster-menu__info')!.textContent).toContain(REMOVED)
    cleanup()
    await mountWith(StudentMenu, { props: { ...props, student: pending({ board_notice: null }) } })
    expect(document.body.querySelector('.roster-menu__info')!.textContent).not.toContain('看板')
  })

  it('缺額那一列捲動時固定在表格下緣', async () => {
    const { wrapper } = await mountWith(RosterTable, { props: { roster: roster({ classes: [klass({ gap: -3 })] }), canWrite: true } })
    const row = wrapper.findAll('tfoot tr').find((item) => item.get('th').text() === '缺額')!
    expect(row.classes()).toContain('roster-row-gap')
  })
})

describe('階段按錯了：訪視明細就能退回上一步', () => {
  async function menu(wrapper: VueWrapper, id: string): Promise<HTMLElement[]> {
    await wrapper.get(`[data-more="${id}"]`).trigger('click')
    await vi.waitFor(() => expect(document.body.querySelector(`.records-more-menu--${id} .el-dropdown-menu__item`)).not.toBeNull())
    return [...document.body.querySelectorAll<HTMLElement>(`.records-more-menu--${id} .el-dropdown-menu__item`)]
  }
  const labels = (items: HTMLElement[]) => items.map((item) => item.textContent?.trim())
  const rows = [
    visit({ id: 'v-v' }),
    visit({ id: 'v-d', has_deposit: true, stage: 'deposited', version: 3 }),
    visit({ id: 'v-e', enrolled: true, enrolled_on: '2026-09-20', stage: 'enrolled' }),
  ]

  it('已預繳、已註冊的「更多」有退回上一步；已註冊要有註冊權限；已訪視沒有上一步', async () => {
    mockGet({ '/admin/admissions/records': rows })
    const desk = await mountWith(RecordsTab, { props: recordsProps(), user: reception() })
    expect(labels(await menu(desk.wrapper, 'v-v'))).not.toContain('退回上一步')
    expect(labels(await menu(desk.wrapper, 'v-d'))).toEqual(['編輯', '保留座位', '退回上一步', '退預繳', '刪除'])
    expect(labels(await menu(desk.wrapper, 'v-e'))).toEqual(['編輯'])
    cleanup()
    mockGet({ '/admin/admissions/records': rows })
    const boss = await mountWith(RecordsTab, { props: recordsProps() })
    expect(labels(await menu(boss.wrapper, 'v-e'))).toEqual(['編輯', '退回上一步', '退註冊', '刪除'])
  })

  it('已預繳退回已訪視：同一個確認框，送出後講清楚誰到了哪一階段', async () => {
    const success = vi.spyOn(ElMessage, 'success')
    mockGet({ '/admin/admissions/records': rows })
    const post = mockPost({ '/admin/admissions/records/v-d/transition': visit({ id: 'v-d', stage: 'visited' }) })
    const { wrapper } = await mountWith(RecordsTab, { props: recordsProps() })
    ;(await menu(wrapper, 'v-d')).find((item) => item.textContent?.trim() === '退回上一步')!.click()
    await flushPromises()
    expect(wrapper.getComponent(TransitionDialog).props('target')).toMatchObject({ from: 'deposited', to: 'visited' })
    expect(bodyText()).toContain('已預繳 → 已訪視')
    bodyButton('退回已訪視')!.click()
    await flushPromises()
    expect(bodyOf(post, '/admin/admissions/records/v-d/transition')).toMatchObject({ to_stage: 'visited', expected_version: 3 })
    expect(success).toHaveBeenCalledWith('王小安 已移到「已訪視」')
  })

  it('退預繳、退註冊寫成「已標記」', async () => {
    const success = vi.spyOn(ElMessage, 'success')
    mockPost({ '/admin/admissions/records/v-1/transition': visit({ stage: 'withdrawn' }) })
    const target = { card: card(), from: 'deposited', to: 'withdrawn' }
    const { wrapper } = await mountWith(TransitionDialog, { props: { modelValue: false, target } })
    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    selectOf(wrapper, '退出原因').vm.$emit('update:modelValue', '費用考量')
    await flushPromises()
    bodyButton('標記退預繳')!.click()
    await flushPromises()
    expect(success).toHaveBeenCalledWith('王小安 已標記退預繳')
  })

  it('退回已訪視的卡片不再寫保留座位（後端留著資料，只是現在沒有座位）', async () => {
    mockGet({
      '/admin/admissions/board': board({ visited: [card({ provisional_grade: '大班' })], deposited: [card({ id: 'v-2', provisional_grade: '中班' })] }),
    })
    const { wrapper } = await mountWith(FunnelBoard, { props: { campusKey: 'yihua', schoolYear: 115, semester: null } })
    expect(wrapper.get('.funnel-card[data-id="v-1"]').text()).not.toContain('保留')
    expect(wrapper.get('.funnel-card[data-id="v-2"]').text()).toContain('保留 中班')
  })

  it('已註冊的卡片寫註冊到哪個年級（標記註冊時一定會寫進同一欄）；退出後座位已釋出，不寫', async () => {
    mockGet({
      '/admin/admissions/board': board({
        enrolled: [card({ grade: '中班', provisional_grade: '小班' })],
        withdrawn: [card({ id: 'v-2', provisional_grade: '中班', withdrawn_from: 'deposited' })],
      }),
    })
    const { wrapper } = await mountWith(FunnelBoard, { props: { campusKey: 'yihua', schoolYear: 115, semester: null } })
    expect(wrapper.get('.funnel-card[data-id="v-1"]').text()).toContain('註冊 小班')
    expect(wrapper.get('.funnel-card[data-id="v-2"]').text()).not.toMatch(/保留|註冊 中班/)
  })
})

describe('對話框的按鈕不用捲到底才找得到', () => {
  it('記錄聯絡、編輯編班資料都不超過畫面高度：內容自己捲，按鈕留在下緣', async () => {
    mockGet({ '/admin/admissions/records/v-1/contact-logs': [] })
    const contact = await mountWith(ContactLogDialog, { props: { modelValue: false, target: { id: 'v-1', child_name: '王小安', version: 1, stage: 'visited' } } })
    await contact.wrapper.setProps({ modelValue: true })
    await mountWith(StudentDialog, { props: { modelValue: true, student: student(), schoolYear: 115 } })
    await flushPromises()
    for (const dialog of ['.contact-log-dialog', '.roster-dialog']) {
      expect(document.body.querySelector(dialog)!.classList, dialog).toContain('dialog-fit')
      expect(document.body.querySelector(`${dialog} .el-dialog__footer button`), dialog).not.toBeNull()
    }
  })
})

describe('招生頁還在確認有沒有啟用時', () => {
  it.each([['招生入學', AdmissionsView, '/admissions'], ['招生統計', AdmissionsStatsView, '/admissions-stats']])('%s 先畫骨架，不是一片空白', async (_name, view, path) => {
    mockGet({ '/admin/admissions/options': () => new Promise(() => {}) })
    const { wrapper } = await mountWith(view, { path })
    expect(wrapper.find('.el-skeleton').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('尚未啟用')
  })
})

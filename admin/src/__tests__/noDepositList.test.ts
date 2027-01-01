import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { ElPagination, ElSelect } from 'element-plus'
import NoDepositList from '../components/admissions/NoDepositList.vue'
import ContactLogDialog from '../components/admissions/ContactLogDialog.vue'
import type { NoDepositRecord, NoDepositRecords } from '../api/types'
import { GRADES, NO_DEPOSIT_REASONS } from '../admissions/constants'
import * as historyState from '../composables/historyState'
import { DEFAULT_NO_DEPOSIT_TAB, NO_DEPOSIT_TABS, WAITING_LABELS, daysAgoText, isNoDepositTab } from '../admissions/waiting'
import { admissionsViewer, button, cleanup, deferred, mockGet, mountWith, pathsTo, queryOf, reception, visit } from './admissionsTestKit'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  // 篩選記在瀏覽歷程：不清掉會帶到下一個測試。
  window.history.replaceState(null, '')
})

const PATH = '/admin/admissions/no-deposit-records'
const TODAY = '2026-12-23'
const atToday = () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T09:00:00+08:00`))
}

// 欄位與 C2b test_no_deposit_records_population_order_and_fields 的 N1（林小安）、N4（王小樹）、N5（周小宇）相同。
const record = (changes: Partial<NoDepositRecord> = {}): NoDepositRecord => ({
  id: '11111111-0000-4000-8000-000000000001', month: '115.09', seq_no: '2', child_name: '林小安', grade: '小班',
  no_deposit_reason: '時程未到／仍在觀望', no_deposit_reason_detail: '想等明年再決定', source: 'Facebook', referrer: '林老師',
  parent_response: '下週再電訪', created_at: '2026-09-11T04:00:00Z', priority: 'high', cold: false,
  visit_date: '2026-09-11', target_school_year: 116, target_semester: 1, follow_up_at: '2026-12-21T02:00:00Z', last_contacted_at: '2026-12-01T02:00:00Z',
  state: 'open', contact: 'due', anonymized: false, ...changes,
})
const LIN = record()
const WANG = record({
  id: '11111111-0000-4000-8000-000000000004', month: '115.12', seq_no: '5', child_name: '王小樹', grade: null,
  no_deposit_reason: null, no_deposit_reason_detail: null, source: null, referrer: null, parent_response: null,
  created_at: '2026-12-11T04:00:00Z', priority: null, visit_date: '2026-12-11', follow_up_at: null, last_contacted_at: null, contact: 'never',
})
const ZHOU = record({
  id: '11111111-0000-4000-8000-000000000005', month: '115.07', seq_no: '3', child_name: '周小宇',
  no_deposit_reason: '已有其他就學選項／比較他校', no_deposit_reason_detail: null, source: null, referrer: null,
  parent_response: null, created_at: '2026-07-03T04:00:00Z', priority: 'low', cold: true, visit_date: '2026-07-03',
  target_school_year: 115, follow_up_at: null, last_contacted_at: '2026-07-10T02:00:00Z', state: 'dropped', contact: null,
})

function result(records: NoDepositRecord[], total = records.length, states: Partial<NoDepositRecords['states']> = {}): NoDepositRecords {
  return {
    total, page: 1, page_size: 50,
    summary: { high_potential_count: 1, overdue_followup_count: 2, cold_count: 1 },
    states: { contact: 2, due: 1, never: 1, open: 9, dropped: 4, passed: 3, ...states },
    records,
  }
}

const props = (changes: Record<string, unknown> = {}) => ({ campusKey: 'yihua', schoolYear: 115, semester: 1, ...changes })
/** 分頁放在網址（父層）：改了就傳回來。 */
async function mountList(changes: Record<string, unknown> = {}, options: { user?: ReturnType<typeof reception> } = {}) {
  let wrapper: VueWrapper | undefined
  const mounted = await mountWith(NoDepositList, {
    props: { ...props(changes), 'onUpdate:tab': (tab: unknown) => { void wrapper?.setProps({ tab }) } }, ...options,
  })
  wrapper = mounted.wrapper
  return mounted
}
const lastQuery = (get: Parameters<typeof pathsTo>[0]) => queryOf(pathsTo(get, PATH).at(-1)!)
const cells = (row: DOMWrapper<Element>) => row.findAll('th, td').map((cell) => cell.text())
const selects = (wrapper: VueWrapper) => {
  const [priority, reason, grade, since] = wrapper.findAllComponents(ElSelect)
  return { priority: priority!, reason: reason!, grade: grade!, since: since! }
}
async function choose(select: ReturnType<typeof selects>['priority'], value: unknown) {
  select.vm.$emit('update:modelValue', value)
  await flushPromises()
}

describe('還沒預繳的家長：分成幾種（2026-12-23）', () => {
  it('預設「該聯絡的」；每一種寫幾位與怎麼分的，按了就換並回第 1 頁', async () => {
    const get = mockGet({ [PATH]: result([LIN, WANG], 120) })
    const { wrapper } = await mountList()

    expect(lastQuery(get).get('state')).toBe('contact')
    const tabs = wrapper.findAll('.nd-tabs button')
    // 全部＝還在考慮＋不用再追＋入學時間已過；「該聯絡的」是還在考慮裡面的，不另外加。
    expect(tabs.map((item) => item.text())).toEqual(['該聯絡的2', '還在考慮9', '不用再追4', '入學時間已過3', '全部16'])
    expect(tabs.map((item) => item.attributes('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false'])
    expect(wrapper.get('[data-test="nd-help"]').text()).toBe('約好的時間到了，或參觀滿 3 天還沒排聯絡時間；取消預繳後還沒重新聯絡的也算。潛力依未預繳原因自動分。')

    wrapper.findComponent(ElPagination).vm.$emit('current-change', 3)
    await flushPromises()
    expect(lastQuery(get).get('page')).toBe('3')
    await wrapper.get('[data-test="nd-tab-dropped"]').trigger('click')
    await flushPromises()
    expect([lastQuery(get).get('state'), lastQuery(get).get('page')]).toEqual(['dropped', '1'])
    expect(wrapper.get('[data-test="nd-help"]').text()).toContain('老師最後一次選了「不用再追」，或同一個孩子另一次參觀已經預繳。')
    await wrapper.get('[data-test="nd-tab-all"]').trigger('click')
    await flushPromises()
    expect(lastQuery(get).has('state')).toBe(false)
  })

  it('換一種時舊名單先留著、淡一點，讀好才換；數字不會先消失', async () => {
    const slow = deferred<NoDepositRecords>()
    mockGet({ [PATH]: (path: string) => (queryOf(path).get('state') === 'open' ? slow.promise : result([LIN])) })
    const { wrapper } = await mountList()
    await wrapper.get('[data-test="nd-tab-open"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.nd-scroll').classes()).toContain('is-updating')
    expect(wrapper.text()).toContain('林小安')
    expect(wrapper.get('[data-test="nd-tab-open"]').text()).toBe('還在考慮9')
    slow.resolve(result([WANG]))
    await flushPromises()
    expect(wrapper.get('.nd-scroll').classes()).not.toContain('is-updating')
    expect(wrapper.text()).not.toContain('林小安')
  })

  it('分法的名字與說明只有一份；認不得的值不當成分頁', () => {
    expect(NO_DEPOSIT_TABS.map((tab) => tab.key)).toEqual(['contact', 'open', 'dropped', 'passed', 'all'])
    expect(DEFAULT_NO_DEPOSIT_TAB).toBe('contact')
    expect(Object.values(WAITING_LABELS)).toEqual(['還在考慮', '不用再追', '入學時間已過'])
    expect([isNoDepositTab('open'), isNoDepositTab('deposited'), isNoDepositTab(null)]).toEqual([true, false, false])
  })

  it('daysAgoText：今天、昨天、幾天前；日期打成未來的也不寫負數', () => {
    expect(daysAgoText('2026-12-23', TODAY)).toBe('今天')
    expect(daysAgoText('2026-12-22', TODAY)).toBe('昨天')
    expect(daysAgoText('2026-11-23', TODAY)).toBe('30 天前')
    expect(daysAgoText('2026-12-25', TODAY)).toBe('2 天後')
    expect(daysAgoText('2025-12-23', TODAY)).toBe('365 天前')
  })
})

describe('還沒預繳的家長：表格', () => {
  it('一列寫參觀幾天了、上次與下次聯絡、潛力、原因；沒填的寫清楚，不留空白', async () => {
    atToday()
    mockGet({ [PATH]: result([LIN, WANG, ZHOU]) })
    const { wrapper } = await mountList()

    expect(wrapper.get('.nd-title').text()).toBe('還沒預繳的家長')
    expect(wrapper.findAll('thead th').map((th) => th.text())).toEqual(['孩子', '參觀', '上次聯絡', '下次聯絡', '潛力', '未預繳原因', '電訪回應', '操作'])
    const rows = wrapper.findAll('tbody tr')
    expect(cells(rows[0]!)).toEqual([
      '林小安小班・116上', '103 天前2026/09/11', '12/01', '逾 2 天', '高', '時程未到／仍在觀望想等明年再決定來源：Facebook・介紹：林老師', '下週再電訪', '記錄聯絡查看',
    ])
    expect(rows[0]!.find('.nd-due').exists()).toBe(true)
    expect(cells(rows[1]!)).toEqual(['王小樹116上', '12 天前2026/12/11', '還沒聯絡過', '未排定', '—', '未分類', '—', '記錄聯絡查看'])
    // 不用再追的寫是哪一種，不寫「未排定」（看起來像漏掉）。
    expect(cells(rows[2]!)[3]).toBe('不用再追')
    // 高潛力是好消息，不用警告的紅色。
    expect(rows[0]!.get('.el-tag').classes()).toContain('el-tag--primary')
    expect(rows[2]!.get('.el-tag').classes()).toContain('el-tag--info')
    expect(wrapper.find('.el-pagination').exists()).toBe(false)
  })

  it('同一個孩子另一次參觀已經預繳的：原本約的那一次不必再打，只寫「不用再追」，不寫「下次聯絡」、過了也不標紅', async () => {
    atToday()
    const paidElsewhere = record({ state: 'dropped', contact: null, follow_up_at: '2026-12-21T02:00:00Z' })
    mockGet({ [PATH]: result([paidElsewhere]) })
    const table = (await mountList()).wrapper
    const cell = table.get('tbody tr').findAll('td')[2]!
    expect(cell.text()).toBe('不用再追')
    expect([cell.find('.nd-due').exists(), cell.find('.nd-quiet').exists()]).toEqual([false, true])
    cleanup()
    atToday() // cleanup 會還原時間；跨年後「上次聯絡」會多寫年份
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }))
    mockGet({ [PATH]: result([paidElsewhere]) })
    const card = (await mountList()).wrapper.get('.nd-card')
    expect(card.findAll('p')[1]!.text()).toBe('上次聯絡 12/01・不用再追')
    expect(card.find('.nd-due').exists()).toBe(false)
  })

  it('印在 A4 上（紙也窄於 720px）：照樣是表格，不換成手機的卡片', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: !query.includes('screen'), media: query, addEventListener() {}, removeEventListener() {} }))
    mockGet({ [PATH]: result([LIN]) })
    const { wrapper } = await mountList()
    expect([wrapper.find('.nd-table').exists(), wrapper.find('.nd-card').exists()]).toEqual([true, false])
  })

  it('「查看」切到訪視明細並帶這筆的月份與 id（open），到了直接開這一筆', async () => {
    mockGet({ [PATH]: result([LIN, ZHOU]) })
    const { wrapper } = await mountList()

    const view = button(wrapper.findAll('tbody tr')[1]!, '查看')!
    expect(view.attributes('aria-label')).toBe('查看 周小宇 的訪視資料（115.07）')
    await view.trigger('click')
    expect(wrapper.emitted('open-records')).toEqual([[{ month: '115.07', open: ZHOU.id }]])
  })

  it('手機：一位一張卡，不出表格；同樣可以直接記錄聯絡、查看', async () => {
    atToday()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }))
    mockGet({ [PATH]: result([LIN, WANG]) })
    const { wrapper } = await mountList()
    expect(wrapper.find('table').exists()).toBe(false)
    const [first, second] = wrapper.findAll('.nd-card')
    expect(first!.get('.nd-card__top').text()).toBe('林小安小班・116上潛力高')
    expect(first!.findAll('p').map((line) => line.text())).toEqual([
      '103 天前參觀（2026/09/11）', '上次聯絡 12/01・下次聯絡 逾 2 天', '時程未到／仍在觀望：想等明年再決定', '電訪回應：下週再電訪',
    ])
    // 沒排下次、也沒聯絡過：只寫一句。
    expect(second!.findAll('p')[1]!.text()).toBe('還沒聯絡過')
    expect(first!.findAll('.nd-card__actions button').map((item) => item.text())).toEqual(['記錄聯絡', '查看資料'])
  })
})

describe('還沒預繳的家長：篩選', () => {
  it('原因、班別、潛力、參觀多久、換頁都帶進 query，改篩選回第 1 頁；清除篩選一次全清', async () => {
    const get = mockGet({ [PATH]: result([LIN], 120) })
    const { wrapper } = await mountList()

    expect(pathsTo(get, PATH)[0]).toBe(`${PATH}?campus_key=yihua&school_year=115&semester=1&state=contact&page=1&page_size=50`)
    const items = wrapper.findAll('.el-select-dropdown__item').map((item) => item.text())
    expect(items.slice(0, 4)).toEqual(['全部潛力', '高潛力', '中潛力', '低潛力'])
    // 還沒選原因的也篩得出來：原因分佈最多的常常是「未分類」。
    expect(items.slice(4, 13)).toEqual([...NO_DEPOSIT_REASONS, '未分類'])
    expect(items.slice(13, 17)).toEqual([...GRADES])
    expect(items.slice(17)).toEqual(['不限參觀多久', '參觀滿 14 天', '參觀滿 90 天（冷名單）'])
    expect(button(wrapper, '清除篩選')).toBeUndefined()

    // total 120 > 每頁 50 才有分頁；換頁帶 page。
    wrapper.findComponent(ElPagination).vm.$emit('current-change', 3)
    await flushPromises()
    expect(lastQuery(get).get('page')).toBe('3')

    await choose(selects(wrapper).reason, '費用考量')
    expect(Object.fromEntries(lastQuery(get))).toEqual({
      campus_key: 'yihua', school_year: '115', semester: '1', reason: '費用考量', state: 'contact', page: '1', page_size: '50',
    })
    await choose(selects(wrapper).grade, '小班')
    expect(lastQuery(get).get('grade')).toBe('小班')
    // 清除（clearable 送 undefined）就不帶。
    await choose(selects(wrapper).reason, undefined)
    expect(lastQuery(get).has('reason')).toBe(false)

    await choose(selects(wrapper).priority, 'high')
    await button(wrapper, '清除篩選')!.trigger('click')
    await flushPromises()
    expect(Object.fromEntries(lastQuery(get))).toEqual({ campus_key: 'yihua', school_year: '115', semester: '1', state: 'contact', page: '1', page_size: '50' })
  })

  it('參觀多久：滿 14 天帶 overdue_days=14、滿 90 天帶 cold_only=true，不限就不帶', async () => {
    const get = mockGet({ [PATH]: result([LIN]) })
    const { wrapper } = await mountList()
    await choose(selects(wrapper).since, '14')
    expect([lastQuery(get).get('overdue_days'), lastQuery(get).has('cold_only')]).toEqual(['14', false])
    await choose(selects(wrapper).since, '90')
    expect([lastQuery(get).has('overdue_days'), lastQuery(get).get('cold_only')]).toEqual([false, 'true'])
    await choose(selects(wrapper).since, 'any')
    expect([lastQuery(get).has('overdue_days'), lastQuery(get).has('cold_only')]).toEqual([false, false])
  })

  it('警示或行動入口帶的篩選（preset）：套上 priority 與 overdue_days，其餘回預設、回第 1 頁；從同一個入口再進來一次也重新套用', async () => {
    const get = mockGet({ [PATH]: result([LIN], 120) })
    const { wrapper } = await mountList({ preset: { priority: 'high', overdue_days: 14 } })

    expect(pathsTo(get, PATH)).toHaveLength(1)
    expect(Object.fromEntries(lastQuery(get))).toEqual({
      campus_key: 'yihua', school_year: '115', semester: '1', priority: 'high', overdue_days: '14', state: 'contact', page: '1', page_size: '50',
    })
    // 一打開就記進那一筆歷程：看完一筆按返回，警示帶來的條件才還在。
    expect((window.history.state as Record<string, unknown>).noDepositFilters).toMatchObject({ campus: 'yihua', priority: 'high', since: '14' })
    await choose(selects(wrapper).grade, '小班')
    wrapper.findComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    await wrapper.setProps({ arrival: 1, preset: { priority: 'high', overdue_days: 14 } })
    await flushPromises()
    // 同一個警示再點一次：條件沒變，但那是新的一筆歷程（空的），也要記。
    window.history.replaceState(null, '')
    await wrapper.setProps({ arrival: 2, preset: { priority: 'high', overdue_days: 14 } })
    await flushPromises()
    expect((window.history.state as Record<string, unknown>).noDepositFilters).toMatchObject({ priority: 'high', since: '14', grade: '' })
    expect(Object.fromEntries(lastQuery(get))).toEqual({
      campus_key: 'yihua', school_year: '115', semester: '1', priority: 'high', overdue_days: '14', state: 'contact', page: '1', page_size: '50',
    })
  })

  it('篩選與頁碼記在瀏覽歷程：看完一筆按返回還在；換了校區只留篩選，頁碼回第 1 頁', async () => {
    mockGet({ [PATH]: result([LIN], 120) })
    const first = await mountList()
    await choose(selects(first.wrapper).priority, 'high')
    first.wrapper.findComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    const state = window.history.state as Record<string, unknown>
    expect(state.noDepositFilters).toEqual({ campus: 'yihua', priority: 'high', since: 'any', reason: '', grade: '', page: 2 })
    cleanup()

    const again = mockGet({ [PATH]: result([LIN], 120) })
    const saved = { noDepositFilters: { campus: 'yihua', priority: 'high', since: '90', reason: '費用考量', grade: '小班', page: 2 } }
    const { wrapper } = await mountRestored(saved)
    expect(Object.fromEntries(lastQuery(again))).toMatchObject({ priority: 'high', cold_only: 'true', reason: '費用考量', grade: '小班', page: '2' })
    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    expect(Object.fromEntries(lastQuery(again))).toMatchObject({ campus_key: 'minghua', priority: 'high', page: '1' })
  })

  it('每次網址帶過來都照那一筆歷程記的：新點進來的沒有記，不能沿用上一次留下的篩選；上一頁回到剛才篩好的那一頁', async () => {
    const get = mockGet({ [PATH]: result([LIN], 120) })
    const entry: Record<string, unknown> = {}
    vi.spyOn(historyState, 'readHistoryState').mockImplementation((_router, key) => entry[key])
    const { wrapper } = await mountList({ arrival: 0 })
    await choose(selects(wrapper).priority, 'high')
    await choose(selects(wrapper).grade, '小班')
    wrapper.findComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    expect(Object.fromEntries(lastQuery(get))).toMatchObject({ priority: 'high', grade: '小班', page: '2' })

    // 從招生進度點「115 上學期 26 位」進來：換了分頁與學期，這一筆歷程什麼都沒記。
    get.mockClear()
    await wrapper.setProps({ arrival: 1, tab: 'open', schoolYear: 115, semester: 2 })
    await flushPromises()
    expect(pathsTo(get, PATH)).toHaveLength(1)
    expect(Object.fromEntries(lastQuery(get))).toEqual({ campus_key: 'yihua', school_year: '115', semester: '2', state: 'open', page: '1', page_size: '50' })
    expect(button(wrapper, '清除篩選')).toBeUndefined()

    // 上一頁：校區、分頁、篩選、頁碼一次換回來，只讀一次。
    get.mockClear()
    entry.noDepositFilters = { campus: 'yihua', priority: 'high', since: 'any', reason: '', grade: '小班', page: 2 }
    await wrapper.setProps({ arrival: 2, tab: 'contact', schoolYear: 115, semester: 1 })
    await flushPromises()
    expect(pathsTo(get, PATH)).toHaveLength(1)
    expect(Object.fromEntries(lastQuery(get))).toMatchObject({ priority: 'high', grade: '小班', state: 'contact', page: '2' })
  })

  it('沒打開的時候不讀；放超過十分鐘再切回來就重讀（名單開著過夜，隔天的「昨天」還是昨天）', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${TODAY}T09:00:00+08:00`))
    const get = mockGet({ [PATH]: result([LIN]) })
    const { wrapper } = await mountList({ active: false })
    expect(pathsTo(get, PATH)).toHaveLength(0)
    await wrapper.setProps({ active: true })
    await flushPromises()
    await wrapper.setProps({ active: false })
    await wrapper.setProps({ active: true })
    await flushPromises()
    expect(pathsTo(get, PATH)).toHaveLength(1)
    await wrapper.setProps({ active: false })
    vi.setSystemTime(new Date(`${TODAY}T09:11:00+08:00`))
    await wrapper.setProps({ active: true })
    await flushPromises()
    expect(pathsTo(get, PATH)).toHaveLength(2)
  })

  it('瀏覽歷程裡認不得的值退回預設，不會送出後端不收的篩選', async () => {
    const get = mockGet({ [PATH]: result([LIN]) })
    await mountRestored({ noDepositFilters: { campus: 'yihua', priority: 'urgent', since: '365', reason: '不想', grade: '研究所', page: -3 } })
    expect(Object.fromEntries(lastQuery(get))).toEqual({ campus_key: 'yihua', school_year: '115', semester: '1', state: 'contact', page: '1', page_size: '50' })
  })
})

/** 帶著上一次的瀏覽歷程打開（memory router 的 state 是空的，換成有內容的）。 */
async function mountRestored(state: Record<string, unknown>) {
  vi.spyOn(historyState, 'readHistoryState').mockImplementation((_router, key) => state[key])
  return mountList()
}

describe('還沒預繳的家長：直接記錄聯絡', () => {
  const RECORD = `/admin/admissions/records/${LIN.id}`
  const full = visit({ id: LIN.id, child_name: '林小安', phone: '0912345678', contact_name: '林媽媽', version: 7 })

  it('名單不帶電話：按了才讀那一筆，對話框裡有聯絡人與電話', async () => {
    const get = mockGet({ [PATH]: result([LIN]), [RECORD]: full, [`${RECORD}/contact-logs`]: [] })
    const { wrapper } = await mountList()
    expect(wrapper.text()).not.toContain('0912345678')
    expect(pathsTo(get, RECORD)).toHaveLength(0)
    await button(wrapper, '記錄聯絡')!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findComponent(ContactLogDialog).exists()).toBe(true))
    expect(wrapper.findComponent(ContactLogDialog).props()).toMatchObject({
      modelValue: true, target: { id: LIN.id, version: 7, child_name: '林小安', contact_name: '林媽媽', phone: '0912345678' },
    })
  })

  it('記下來之後：重讀名單（那一列離開）、通知父層重讀數字；最後一頁空了就退回前一頁', async () => {
    let done = false
    const get = mockGet({
      [PATH]: (path: string) => {
        if (!done) return result([LIN], 51)
        return queryOf(path).get('page') === '2' ? result([], 50, { contact: 1 }) : result([WANG], 50, { contact: 1 })
      },
      [RECORD]: full, [`${RECORD}/contact-logs`]: [],
    })
    const { wrapper } = await mountList()
    wrapper.findComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    await button(wrapper, '記錄聯絡')!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findComponent(ContactLogDialog).exists()).toBe(true))
    done = true
    wrapper.findComponent(ContactLogDialog).vm.$emit('saved', full, {})
    await flushPromises()
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(lastQuery(get).get('page')).toBe('1')
    expect(wrapper.text()).toContain('王小樹')
    expect(wrapper.get('[data-test="nd-tab-contact"]').text()).toBe('該聯絡的1')
  })

  it('鍵盤焦點：對話框打開前還給那顆按鈕（關掉就回到這一列）；記完那一列離開，接到補上來的下一位，都不捲動', async () => {
    const other = record({ id: '11111111-0000-4000-8000-000000000009', child_name: '陳小魚' })
    let rows = [LIN, WANG, other]
    mockGet({ [PATH]: () => result(rows), '/admin/admissions/records/': visit({ id: WANG.id, child_name: '王小樹' }) })
    const { wrapper } = await mountList()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    const logButton = (name: string) => wrapper.get(`button[aria-label="記錄聯絡：${name}"]`)
    await logButton('王小樹').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findComponent(ContactLogDialog).exists()).toBe(true))
    expect(focus.mock.contexts[0]).toBe(logButton('王小樹').element)
    expect(focus.mock.calls[0]).toEqual([{ preventScroll: true }])

    rows = [LIN, other]
    ;(document.activeElement as HTMLElement | null)?.blur()
    focus.mockClear()
    wrapper.findComponent(ContactLogDialog).vm.$emit('saved', visit({ id: WANG.id }), {})
    await flushPromises()
    expect(focus.mock.contexts.at(-1)).toBe(logButton('陳小魚').element)
    expect(focus.mock.calls.every(([options]) => options?.preventScroll)).toBe(true)
  })

  it('讀那一筆的時候換了校區：前一校那個孩子的對話框不會跳出來', async () => {
    const slow = deferred<typeof full>()
    mockGet({ [PATH]: result([LIN]), [RECORD]: slow.promise })
    const { wrapper } = await mountList()
    await button(wrapper, '記錄聯絡')!.trigger('click')
    await wrapper.setProps({ campusKey: 'minghua' })
    slow.resolve(full)
    await flushPromises()
    expect(document.body.querySelector('.el-dialog')).toBeNull()
    expect(wrapper.findComponent(ContactLogDialog).exists() && wrapper.findComponent(ContactLogDialog).props('modelValue')).toBe(false)
  })

  it('剛被別人改過（409）：重讀名單，對話框換成新版本、不關', async () => {
    let version = 7
    mockGet({ [PATH]: result([LIN]), [RECORD]: () => ({ ...full, version }), [`${RECORD}/contact-logs`]: [] })
    const { wrapper } = await mountList()
    await button(wrapper, '記錄聯絡')!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findComponent(ContactLogDialog).exists()).toBe(true))
    version = 8
    wrapper.findComponent(ContactLogDialog).vm.$emit('stale')
    await flushPromises()
    expect(wrapper.findComponent(ContactLogDialog).props()).toMatchObject({ modelValue: true, target: { version: 8 } })
  })

  it('讀不到那一筆：提示，不開空的對話框', async () => {
    mockGet({ [PATH]: result([LIN]), [RECORD]: () => { throw new Error('network') } })
    const { wrapper } = await mountList()
    await button(wrapper, '記錄聯絡')!.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('讀不到這位家長的資料，請重新整理名單再試一次。')
    expect(document.body.querySelector('.el-dialog')).toBeNull()
  })

  it('只能看的帳號、已匿名化的那一列沒有「記錄聯絡」', async () => {
    mockGet({ [PATH]: result([LIN]) })
    const viewer = await mountList({}, { user: admissionsViewer() })
    expect(button(viewer.wrapper, '記錄聯絡')).toBeUndefined()
    expect(button(viewer.wrapper, '查看')).toBeDefined()
    cleanup()
    mockGet({ [PATH]: result([record({ anonymized: true })]) })
    const { wrapper } = await mountList()
    expect(button(wrapper, '記錄聯絡')).toBeUndefined()
  })
})

describe('還沒預繳的家長：空狀態與讀取', () => {
  it('沒有該聯絡的：說清楚怎樣才算，還在考慮的有人就給一顆過去看', async () => {
    const get = mockGet({ [PATH]: (path: string) => (queryOf(path).get('state') === 'open' ? result([LIN]) : result([], 0, { contact: 0, open: 9 })) })
    const { wrapper } = await mountList()
    const empty = wrapper.get('[data-test="nd-empty"]')
    expect(empty.text()).toContain('現在沒有該聯絡的家長。')
    expect(empty.text()).toContain('約好的時間到了，或參觀滿 3 天還沒排聯絡時間；取消預繳後還沒重新聯絡的也算。')
    await button(empty, '看還在考慮的 9 位')!.trigger('click')
    await flushPromises()
    expect(lastQuery(get).get('state')).toBe('open')
    expect(wrapper.text()).toContain('林小安')
  })

  it('有篩選而沒有人：寫是條件的關係，給「清除篩選」；沒有人在這一種：寫哪一種', async () => {
    const get = mockGet({ [PATH]: result([], 0, { open: 0, dropped: 0 }) })
    const { wrapper } = await mountList({ tab: 'dropped' })
    expect(wrapper.get('[data-test="nd-empty"]').text()).toBe('沒有「不用再追」的家長。')
    await choose(selects(wrapper).priority, 'high')
    const empty = wrapper.get('[data-test="nd-empty"]')
    expect(empty.text()).toContain('這些條件下沒有符合的家長。')
    await button(empty, '清除篩選')!.trigger('click')
    await flushPromises()
    expect(lastQuery(get).has('priority')).toBe(false)
  })

  it('換校區讀取失敗：顯示錯誤、不留上一校名單，重新載入可恢復', async () => {
    let denied = true
    mockGet({
      [PATH]: (path: string) => {
        if (queryOf(path).get('campus_key') === 'minghua' && denied) throw new Error('403')
        return result([LIN])
      },
    })
    const { wrapper } = await mountList({}, { user: reception() })

    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    expect(wrapper.get('.load-failure').text()).toContain('讀不到還沒預繳的名單。')
    expect(wrapper.get('.load-failure').text()).not.toContain('下面還是')
    expect(wrapper.find('tbody tr').exists()).toBe(false)
    expect(wrapper.find('[data-test="nd-empty"]').exists()).toBe(false)

    denied = false
    await button(wrapper, '重新載入')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.load-failure').exists()).toBe(false)
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
  })

  it('只換條件卻讀不到：舊名單留著，寫一行「讀不到」', async () => {
    let fail = false
    mockGet({ [PATH]: () => { if (fail) throw new Error('network'); return result([LIN]) } })
    const { wrapper } = await mountList()
    fail = true
    await choose(selects(wrapper).priority, 'high')
    expect(wrapper.get('.load-failure').text()).toContain('下面還是剛才的')
    expect(wrapper.text()).toContain('林小安')
  })

  it('換了分頁卻讀不到：剛才那幾位不是這一類的，不留在新的分頁下面', async () => {
    let fail = false
    mockGet({ [PATH]: () => { if (fail) throw new Error('network'); return result([LIN]) } })
    const { wrapper } = await mountList()
    fail = true
    await wrapper.get('[data-test="nd-tab-dropped"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.load-failure').text()).not.toContain('下面還是')
    expect(wrapper.text()).not.toContain('林小安')
    expect(wrapper.find('[data-test="nd-empty"]').exists()).toBe(false)
  })

  it('快速切換校區只顯示最後一次（義華晚回也不會蓋掉明華）', async () => {
    const yihua = deferred<NoDepositRecords>()
    const minghua = deferred<NoDepositRecords>()
    mockGet({ [PATH]: (path: string) => (queryOf(path).get('campus_key') === 'yihua' ? yihua.promise : minghua.promise) })
    const { wrapper } = await mountList()
    expect(wrapper.emitted('ready')).toBeUndefined()

    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    minghua.resolve(result([record({ child_name: '楊小禾' })]))
    await flushPromises()
    yihua.resolve(result([LIN, ZHOU]))
    await flushPromises()

    expect(wrapper.findAll('tbody tr').map((row) => row.get('th').text())).toEqual(['楊小禾小班・116上'])
    expect(wrapper.emitted('ready')).toHaveLength(1)
  })
})

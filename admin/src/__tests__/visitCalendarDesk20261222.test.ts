// 參觀場次頁的櫃台動線（2026-12-22）：當天名單直接標「到了／沒來」與補登、選的日期記在網址、每天看的排在設定前面、
// 月曆只畫需要的週數，操作後鍵盤焦點不掉回頁首。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import VisitCalendarView from '../views/VisitCalendarView.vue'
import WeeklySessionsCard from '../components/sessions/WeeklySessionsCard.vue'
// 表單與補登對話框在頁面裡另切 chunk（lazyComponent）：先載入一次，測試裡的動態 import 才不會晚於 flushPromises。
import '../components/admissions/RecordDialog.vue'
import '../components/ManualVisitDialog.vue'
import { api, ApiError } from '../api/client'
import type { UserOut } from '../api/types'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'
import { button, campusAdmin, cleanup, mockGet, mockPost, pathsTo, reception, superAdmin, visit as record, VR_ID, VR_ID_2, wrappers } from './admissionsTestKit'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:30:00+08:00'))
  Element.prototype.scrollIntoView = () => {}
})
afterEach(cleanup)

const RULE = { weekday: 0, start_time: '10:00:00', end_time: '11:00:00', slot_minutes: 60, capacity: 2 }
const visitor = (id: string, parent_name: string, status = 'confirmed') => ({ id, status, parent_name, child_name: '小安', phone: '0911222333', source: 'web' })
const slot = (id: string, start: string, visits: unknown[], changes: Record<string, unknown> = {}) => ({
  id, campus_key: 'yihua', slot_date: '2026-12-22', start_time: `${start}:00`, end_time: `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}${start.slice(2)}:00`,
  capacity: 2, closed: false, closed_source: null, version: 1, booked_count: visits.length, visits, ...changes,
})
const morning = (status = 'confirmed') => slot('am', '10:00', [visitor(VR_ID, '黃志明', status)])
const afternoon = () => slot('pm', '16:00', [visitor(VR_ID_2, '林美玲')])
const schedule = (rules: unknown[]) => ({ campus_key: 'yihua', min_lead_hours: 24, max_advance_days: 60, rules, exceptions: [], version: 1 })

interface Options {
  user?: UserOut
  path?: string
  calendar?: () => unknown
  rules?: (path: string) => unknown[]
  exceptions?: () => unknown[]
  admissions?: boolean
  routes?: Record<string, unknown>
}
async function mountCalendar(options: Options = {}) {
  const get = mockGet({
    '/admin/visit-calendar': options.calendar ?? (() => [morning(), afternoon()]),
    '/admin/visit-schedule': (path: string) => ({ ...schedule(options.rules?.(path) ?? [RULE]), exceptions: options.exceptions?.() ?? [] }),
    '/admin/booking-config': { mode: 'slots', version: 1, parent_email_enabled: false },
    ...options.routes,
  })
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = options.user ?? reception()
  auth.features = { admissions: options.admissions ?? false, password_reset_email: false }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push(options.path ?? '/visit-calendar?campus=yihua')
  await router.isReady()
  const wrapper = mount(VisitCalendarView, {
    attachTo: document.body,
    global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
  } as never) as VueWrapper
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, router, get }
}
const family = (wrapper: VueWrapper, name: string) => wrapper.findAll('.calendar__visits li').find((li) => li.text().includes(name))!
const say = (answer: 'confirm' | 'cancel') =>
  answer === 'confirm' ? vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never) : vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
const before = (wrapper: VueWrapper, first: string, second: string) =>
  Boolean(wrapper.get(first).element.compareDocumentPosition(wrapper.get(second).element) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('當天名單：到了／沒來', () => {
  it('場次開始了才有按鈕，還沒開始的沒有', async () => {
    const { wrapper } = await mountCalendar()
    expect(family(wrapper, '黃志明').findAll('button').map((b) => b.text())).toEqual(['到了', '沒來'])
    expect(family(wrapper, '林美玲').findAll('button')).toHaveLength(0)
  })

  it('頁面一直開著：下一場開始後按鈕自己出現，不必重新整理', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date('2026-12-22T15:59:50+08:00'))
    const { wrapper } = await mountCalendar()
    expect(family(wrapper, '林美玲').findAll('button')).toHaveLength(0)
    vi.advanceTimersByTime(30_000)
    await flushPromises()
    expect(button(family(wrapper, '林美玲'), '到了')).toBeDefined()
  })

  it('只能看預約、不能處理案件的人沒有按鈕', async () => {
    const { wrapper } = await mountCalendar({ user: testUser('reception', { id: 'viewer', campus_keys: ['yihua'], effective_capabilities: ['booking.read'] }) })
    expect(wrapper.text()).toContain('黃志明')
    expect(family(wrapper, '黃志明').findAll('button')).toHaveLength(0)
  })

  it('按「到了」先問一次，寫出家長與場次；確認後標記並更新名單', async () => {
    let status = 'confirmed'
    const { wrapper, get } = await mountCalendar({ calendar: () => [morning(status)] })
    const confirm = say('confirm')
    const success = vi.spyOn(ElMessage, 'success')
    const post = mockPost({ [`/admin/visit-requests/${VR_ID}/complete`]: () => { status = 'completed'; return {} } })
    const reads = pathsTo(get, '/admin/visit-calendar').length

    await button(family(wrapper, '黃志明'), '到了')!.trigger('click')
    await flushPromises()

    expect(String(confirm.mock.calls[0]![0])).toMatch(/^黃志明（.*10:00/)
    expect(post).toHaveBeenCalledWith(`/admin/visit-requests/${VR_ID}/complete`)
    expect(success).toHaveBeenCalledWith('已標記 黃志明 已到場')
    expect(pathsTo(get, '/admin/visit-calendar')).toHaveLength(reads + 1)
    expect(family(wrapper, '黃志明').text()).toContain('已到場')
    expect(family(wrapper, '黃志明').findAll('button')).toHaveLength(0)
  })

  it('按「沒來」後選「先不要」：什麼都不送', async () => {
    const { wrapper } = await mountCalendar()
    say('cancel')
    const post = mockPost()
    await button(family(wrapper, '黃志明'), '沒來')!.trigger('click')
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
  })

  it('同事剛處理過同一筆：說名單已更新，並重讀', async () => {
    const { wrapper, get } = await mountCalendar()
    say('confirm')
    mockPost({ [`/admin/visit-requests/${VR_ID}/no-show`]: () => { throw new ApiError(409, { code: 'INVALID_TRANSITION' }) } })
    const reads = pathsTo(get, '/admin/visit-calendar').length
    await button(family(wrapper, '黃志明'), '沒來')!.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('黃志明 這筆剛被其他人處理過，名單已更新')
    expect(pathsTo(get, '/admin/visit-calendar')).toHaveLength(reads + 1)
  })

  it('招生入學開著：標記已到場後接著打開招生資料表單', async () => {
    const { wrapper } = await mountCalendar({
      user: superAdmin(), admissions: true,
      routes: { '/admin/admissions/records': [record({ id: 'v-1', visit_request_id: VR_ID, has_visit_request: true, child_name: '小安', contact_name: '黃志明' })] },
    })
    say('confirm')
    mockPost()
    await button(family(wrapper, '黃志明'), '到了')!.trigger('click')
    await flushPromises()
    expect(document.body.querySelector('.record-dialog')?.textContent).toContain('已標記 黃志明 已到場')
  })
})

describe('每週固定場次卡片的位置', () => {
  it('設過場次：每天看的月曆與名單在前，卡片在後', async () => {
    const { wrapper } = await mountCalendar({ user: campusAdmin() })
    expect(before(wrapper, '.calendar__grid', '.calendar__detail')).toBe(true)
    expect(before(wrapper, '.calendar__detail', '.sessions-card')).toBe(true)
  })

  it('還沒設過場次：卡片排最前面；存檔後留在原位，不會按了儲存就跳走', async () => {
    let rules: unknown[] = []
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: () => [], rules: () => rules })
    expect(before(wrapper, '.sessions-card', '.calendar__grid')).toBe(true)
    rules = [RULE]
    wrapper.findComponent(WeeklySessionsCard).vm.$emit('saved')
    await flushPromises()
    expect(before(wrapper, '.sessions-card', '.calendar__grid')).toBe(true)
  })

  it('換到另一校重新決定位置', async () => {
    const { wrapper, router } = await mountCalendar({ user: superAdmin(), rules: (path) => (path.endsWith('/yihua') ? [] : [RULE]) })
    expect(before(wrapper, '.sessions-card', '.calendar__grid')).toBe(true)
    await router.push('/visit-calendar?campus=minghua')
    await flushPromises()
    expect(before(wrapper, '.calendar__grid', '.sessions-card')).toBe(true)
  })

  it('官網不是自選場次：最上面就說家長看不到這些場次，不用捲到底；能改的人才有連結，換校重新算', async () => {
    const byCampus: Record<string, string> = { yihua: 'phone', minghua: 'slots' }
    const routes = { '/admin/booking-config': (path: string) => ({ mode: byCampus[path.split('/').pop()!], version: 1 }) }
    const { wrapper, router } = await mountCalendar({ user: superAdmin(), routes })
    const note = () => wrapper.find('.calendar__mode')
    expect(note().text()).toBe('官網目前是「電話洽詢」，家長看不到這些場次。到各校預約方式')
    expect(note().get('a').attributes('href')).toBe('/booking?campus=yihua')
    expect(before(wrapper, '.calendar__mode', '.calendar__grid')).toBe(true)
    // 只說一次：下面的卡片不再重複。
    expect(wrapper.get('.sessions-card').text()).not.toContain('家長看不到')
    await router.push('/visit-calendar?campus=minghua')
    await flushPromises()
    expect(note().exists()).toBe(false)

    const desk = await mountCalendar({ routes })
    expect(desk.wrapper.get('.calendar__mode').text()).toBe('官網目前是「電話洽詢」，家長看不到這些場次。')
  })

  it('月曆讀不到時卡片照樣在，還能看與修改每週場次', async () => {
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: () => { throw new Error('network') } })
    expect(wrapper.text()).toContain('無法讀取接待月曆，請重新載入。')
    expect(wrapper.find('.sessions-card').exists()).toBe(true)
  })
})

describe('月曆只畫該月需要的週數', () => {
  it.each([
    ['2027-02-10', 28, '2027-02-28'], // 二月一日剛好星期一
    ['2026-12-10', 35, '2027-01-03'],
    ['2027-05-10', 42, '2027-06-06'],
  ])('%s：%i 格，讀到 %s', async (day, cells, last) => {
    vi.setSystemTime(new Date(`${day}T10:00:00+08:00`))
    const { wrapper, get } = await mountCalendar({ calendar: () => [] })
    expect(wrapper.findAll('.calendar__day')).toHaveLength(cells)
    expect(pathsTo(get, '/admin/visit-calendar').at(-1)).toContain(`date_to=${last}`)
  })
})

const cell = (wrapper: VueWrapper, date: string) => wrapper.findAll('.calendar__day').find((day) => day.attributes('aria-label')?.startsWith(date))!
const panelTitle = (wrapper: VueWrapper) => wrapper.get('.calendar__detail h2').text()

describe('選的日期記在網址', () => {
  it('點一天就寫進網址，不堆歷史；點回今天就拿掉', async () => {
    const { wrapper, router } = await mountCalendar()
    const push = vi.spyOn(router, 'push')
    await cell(wrapper, '2026/12/29').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', day: '2026-12-29' })
    await cell(wrapper, '2026/12/22').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    expect(push).not.toHaveBeenCalled()
  })

  it('從案件返回（網址帶日期）：直接停在那一天與那個月', async () => {
    const { wrapper } = await mountCalendar({ path: '/visit-calendar?campus=yihua&day=2027-01-06' })
    expect(wrapper.get('.calendar__month').text()).toBe('2027 年 1 月')
    expect(panelTitle(wrapper)).toContain('2027/01/06')
    expect(cell(wrapper, '2027/01/06').classes()).toContain('is-selected')
  })

  it.each(['2026-13-40', 'tomorrow', '2026-02-30'])('網址的日期不對（%s）就當今天', async (day) => {
    const { wrapper } = await mountCalendar({ path: `/visit-calendar?campus=yihua&day=${day}` })
    expect(panelTitle(wrapper)).toContain('2026/12/22')
  })

  it('已經在這一頁時網址換了日期（例如點警示裡的日期）：跟著換過去', async () => {
    const { wrapper, router } = await mountCalendar()
    await router.push('/visit-calendar?campus=yihua&day=2027-01-06')
    await flushPromises()
    expect(panelTitle(wrapper)).toContain('2027/01/06')
    expect(wrapper.get('.calendar__month').text()).toBe('2027 年 1 月')
  })
})

describe('改完每週場次，警示裡的日期連結', () => {
  const kept = { removed: 0, closed: 0, reopened: 0, capacity_updated: 0, kept_booked: 1, kept_booked_dates: ['2026-12-28'] }
  async function linkedDay(headingTop: number) {
    const { wrapper, router } = await mountCalendar({ user: campusAdmin() })
    vi.spyOn(api, 'put').mockResolvedValue({ ...schedule([RULE]), slot_sync: kept } as never)
    await button(wrapper, '修改場次')!.trigger('click')
    await wrapper.get('.sessions-card__edit').trigger('submit')
    await flushPromises()
    const heading = wrapper.get('#day-panel-title').element as HTMLElement
    heading.getBoundingClientRect = () => ({ top: headingTop }) as DOMRect
    heading.scrollIntoView = vi.fn()
    await wrapper.get('.sessions-card__kept a').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.day).toBe('2026-12-28')
    return heading.scrollIntoView
  }
  it('名單在畫面外（一欄時排在卡片上面）：捲過去，不會看起來像沒反應', async () => {
    expect(await linkedDay(-600)).toHaveBeenCalled()
  })
  it('名單已經看得到（兩欄）：不捲', async () => {
    expect(await linkedDay(100)).not.toHaveBeenCalled()
  })
})

describe('點格子裡隔月的日期', () => {
  it('月曆留在原來的月份，名單換成那一天', async () => {
    const { wrapper } = await mountCalendar()
    await cell(wrapper, '2027/01/02').trigger('click')
    await flushPromises()
    expect(wrapper.get('.calendar__month').text()).toBe('2026 年 12 月')
    expect(panelTitle(wrapper)).toContain('2027/01/02')
  })

  it('換到別的月份選一號，換回本月選今天', async () => {
    const { wrapper } = await mountCalendar()
    await wrapper.get('[aria-label="下個月"]').trigger('click')
    await flushPromises()
    expect(panelTitle(wrapper)).toContain('2027/01/01')
    await wrapper.get('[aria-label="上個月"]').trigger('click')
    await flushPromises()
    expect(panelTitle(wrapper)).toContain('2026/12/22')
  })

  it('窄螢幕的「後一天」走出這個月的格子才換月', async () => {
    vi.setSystemTime(new Date('2027-01-31T09:00:00+08:00'))
    const { wrapper } = await mountCalendar({ calendar: () => [] })
    expect(wrapper.get('.calendar__month').text()).toBe('2027 年 1 月')
    await wrapper.get('[aria-label="後一天"]').trigger('click')
    await flushPromises()
    expect(panelTitle(wrapper)).toContain('2027/02/01')
    expect(wrapper.get('.calendar__month').text()).toBe('2027 年 2 月')
    await wrapper.get('[aria-label="前一天"]').trigger('click')
    await flushPromises()
    expect(panelTitle(wrapper)).toContain('2027/01/31')
  })
})

describe('從當天名單補登', () => {
  const bookButton = (wrapper: VueWrapper, time: string) => wrapper.find(`[aria-label="補登案件到${time}"]`)
  const free = (id: string, start: string, changes: Record<string, unknown> = {}) => ({
    id, slot_date: '2026-12-22', start_time: `${start}:00`, end_time: `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}${start.slice(2)}:00`, capacity: 2, closed: false, booked_count: 1, ...changes,
  })

  it('還沒開始、還有名額的場次才有；已開始、約滿、停止申請的沒有，只能看的人也沒有', async () => {
    const day = () => [
      morning(),
      slot('full', '13:00', [visitor('f1', '張一'), visitor('f2', '張二')]),
      slot('stopped', '14:30', [], { closed: true, closed_source: 'manual' }),
      afternoon(),
    ]
    const { wrapper } = await mountCalendar({ calendar: day })
    expect(wrapper.findAll('[aria-label^="補登案件到"]').map((b) => b.attributes('aria-label'))).toEqual(['補登案件到下午場 16:00'])
    const viewer = await mountCalendar({ calendar: day, user: testUser('reception', { id: 'viewer', campus_keys: ['yihua'], effective_capabilities: ['booking.read'] }) })
    expect(viewer.wrapper.findAll('[aria-label^="補登案件到"]')).toHaveLength(0)
  })

  it('打開時校區與場次都選好；建好後留在月曆，名單重讀', async () => {
    const { wrapper, router, get } = await mountCalendar({ routes: { '/admin/slots': [free('early', '15:00'), free('pm', '16:00')] } })
    await bookButton(wrapper, '下午場 16:00').trigger('click')
    await flushPromises()
    const dialog = document.body.querySelector('.manual-dialog')!
    expect(dialog.textContent).toContain('已選：2026/12/22（週二）16:00–17:00，剩 1 組')
    expect(dialog.textContent).toContain('還不能送出：還沒填家長稱呼、手機')

    const type = async (placeholder: string, value: string) => {
      const input = dialog.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!
      input.value = value
      input.dispatchEvent(new Event('input'))
      await flushPromises()
    }
    await type('例如：王媽媽', '何媽媽')
    await type('0912345678', '0912333444')
    const post = mockPost({ '/admin/visit-requests': { id: 'new-1', campus_key: 'yihua', slot: free('pm', '16:00') } })
    const reads = pathsTo(get, '/admin/visit-calendar').length
    const submit = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === '補登案件')!
    submit.click()
    await flushPromises()
    expect(post.mock.calls[0]![1]).toMatchObject({ campus_key: 'yihua', slot_id: 'pm', parent_name: '何媽媽' })
    expect(pathsTo(get, '/admin/visit-calendar')).toHaveLength(reads + 1)
    expect(router.currentRoute.value.path).toBe('/visit-calendar')
  })
})

describe('沒有場次的日子', () => {
  it('場次還沒讀到：說正在讀取，不說這天沒有場次，也還不能加開；換月份時一樣', async () => {
    const waiting: ((rows: unknown[]) => void)[] = []
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: () => new Promise((resolve) => waiting.push(resolve)) })
    const detail = () => wrapper.get('.calendar__detail').text()
    expect(detail()).toContain('正在讀取場次…')
    expect(detail()).not.toContain('這天沒有場次')
    expect(detail()).not.toContain('加開一場')
    waiting.shift()!([morning()])
    await flushPromises()
    expect(detail()).toContain('黃志明')
    expect(detail()).toContain('加開一場')

    await wrapper.get('[aria-label="下個月"]').trigger('click')
    expect(detail()).toContain('正在讀取場次…')
    waiting.shift()!([])
    await flushPromises()
    expect(detail()).toContain('這天沒有場次')
  })

  it('超過開放期限、那個星期有固定場次：說還沒開放與目前開放到哪天', async () => {
    // 60 天後是 2027/02/20；規則是每週一。
    const { wrapper } = await mountCalendar({ path: '/visit-calendar?campus=yihua&day=2027-02-22' })
    expect(wrapper.get('.day-panel__empty').text()).toBe('這天的場次還沒開放，目前開放到 2027/02/20。')
  })
  it('那個星期本來就沒有固定場次，或還在開放期限內：照樣說這天沒有場次', async () => {
    const tuesday = await mountCalendar({ path: '/visit-calendar?campus=yihua&day=2027-02-23' })
    expect(tuesday.wrapper.get('.day-panel__empty').text()).toBe('這天沒有場次。')
    const inside = await mountCalendar({ path: '/visit-calendar?campus=yihua&day=2027-02-15' })
    expect(inside.wrapper.get('.day-panel__empty').text()).toBe('這天沒有場次。')
  })
})

describe('加開一場', () => {
  const startShown = (wrapper: VueWrapper) => wrapper.findAllComponents({ name: 'ElSelect' }).find((s) => s.attributes('aria-label') === '加開場次時間' || s.props('ariaLabel') === '加開場次時間')!.props('modelValue')

  it('預設第一個不和當天場次重疊的時間；欄名與每場多久看得到', async () => {
    const day = () => [slot('a', '10:00', [], { slot_date: '2026-12-29' }), slot('b', '11:00', [], { slot_date: '2026-12-29', start_time: '11:30:00', end_time: '12:30:00' })]
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: day, path: '/visit-calendar?campus=yihua&day=2026-12-29' })
    await button(wrapper, '＋加開一場')!.trigger('click')
    // 10:00–11:00 有場次；11:00 會撞到 11:30；12:30 起才放得下 60 分鐘。
    expect(startShown(wrapper)).toBe('12:30')
    const form = wrapper.get('form.day-panel__add').text()
    for (const label of ['時間', '組數', '每場 60 分鐘']) expect(form).toContain(label)
  })

  it('改規則後停用的舊場次不佔時間', async () => {
    const day = () => [slot('old', '10:00', [], { slot_date: '2026-12-29', closed: true, closed_source: 'rule' })]
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: day, path: '/visit-calendar?campus=yihua&day=2026-12-29' })
    await button(wrapper, '＋加開一場')!.trigger('click')
    expect(startShown(wrapper)).toBe('10:00')
  })
})

describe('操作後鍵盤焦點接到換上來的按鈕', () => {
  const focused = () => (document.activeElement as HTMLElement | null)?.textContent?.trim()

  it('停止申請 → 恢復開放 → 停止申請', async () => {
    let closed = false
    const day = () => [slot('pm', '16:00', [], { closed, closed_source: closed ? 'manual' : null })]
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: day })
    vi.spyOn(api, 'patch').mockImplementation(async () => { closed = !closed; return {} as never })
    for (const [press, next] of [['停止申請', '恢復開放'], ['恢復開放', '停止申請']] as const) {
      const pressed = button(wrapper, press)!
      ;(pressed.element as HTMLElement).focus()
      await pressed.trigger('click')
      await flushPromises()
      expect(focused()).toBe(next)
    }
  })

  it('加開：打開表單焦點進表單，取消後回到「＋加開一場」', async () => {
    const { wrapper } = await mountCalendar({ user: campusAdmin() })
    const open = button(wrapper, '＋加開一場')!
    ;(open.element as HTMLElement).focus()
    await open.trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('form.day-panel__add').element)
    await button(wrapper.find('form.day-panel__add'), '取消')!.trigger('click')
    await flushPromises()
    expect(focused()).toBe('＋加開一場')
  })

  it('重讀期間人已經移到別的地方：不搶焦點', async () => {
    let closed = false
    const { wrapper } = await mountCalendar({ user: campusAdmin(), calendar: () => [slot('pm', '16:00', [], { closed, closed_source: closed ? 'manual' : null })] })
    vi.spyOn(api, 'patch').mockImplementation(async () => { closed = true; (cell(wrapper, '2026/12/29').element as HTMLElement).focus(); return {} as never })
    await button(wrapper, '停止申請')!.trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(cell(wrapper, '2026/12/29').element)
  })
})

describe('設休假、取消休假送出之後', () => {
  const holidayDay = { user: campusAdmin(), path: '/visit-calendar?campus=yihua&day=2026-12-29' }

  it('到名單重讀回來為止按鈕轉圈、不能再按一次', async () => {
    let exceptions: unknown[] = []
    const { wrapper } = await mountCalendar({ ...holidayDay, calendar: () => [], exceptions: () => exceptions })
    vi.spyOn(ElMessageBox, 'prompt').mockResolvedValue({ value: '研習', action: 'confirm' } as never)
    let done!: () => void
    const post = vi.spyOn(api, 'post').mockImplementation(() => new Promise((resolve) => {
      done = () => { exceptions = [{ id: 'e1', exception_date: '2026-12-29', reason: '研習' }]; resolve({ id: 'e1' } as never) }
    }))
    await button(wrapper, '整天休假')!.trigger('click')
    await flushPromises()
    expect(button(wrapper, '整天休假')!.attributes('disabled')).toBeDefined()
    done()
    await flushPromises()
    expect(post).toHaveBeenCalledOnce()
    expect(button(wrapper, '整天休假')).toBeUndefined()
    expect(button(wrapper, '取消休假')!.attributes('disabled')).toBeUndefined()
  })

  it('沒做成：按鈕恢復，可以再按', async () => {
    const { wrapper } = await mountCalendar({ ...holidayDay, calendar: () => [] })
    vi.spyOn(ElMessageBox, 'prompt').mockResolvedValue({ value: '', action: 'confirm' } as never)
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(500, null))
    await button(wrapper, '整天休假')!.trigger('click')
    await flushPromises()
    expect(button(wrapper, '整天休假')!.attributes('disabled')).toBeUndefined()
  })
})

describe('只用鍵盤看月曆', () => {
  const press = async (key: string, options: Record<string, unknown> = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    document.activeElement!.dispatchEvent(event)
    await flushPromises()
    return event
  }
  const focusedDay = () => document.activeElement?.getAttribute('aria-label')?.slice(0, 10)

  it('整個月曆只有選的那一天能 Tab 到；方向鍵換日期，名單跟著換、焦點留在新的那一天', async () => {
    const { wrapper } = await mountCalendar()
    const stops = () => wrapper.findAll('.calendar__day').filter((day) => day.attributes('tabindex') === '0').map((day) => day.attributes('aria-label')!.slice(0, 10))
    expect(stops()).toEqual(['2026/12/22'])
    ;(cell(wrapper, '2026/12/22').element as HTMLElement).focus()
    for (const [key, day] of [['ArrowRight', '2026/12/23'], ['ArrowDown', '2026/12/30'], ['ArrowLeft', '2026/12/29'], ['ArrowUp', '2026/12/22']] as const) {
      expect((await press(key)).defaultPrevented, key).toBe(true)
      expect(focusedDay(), key).toBe(day)
      expect(panelTitle(wrapper), key).toContain(day)
      expect(stops(), key).toEqual([day])
    }
  })

  it('Home／End 到那一週的星期一與星期日；PageUp／PageDown 換月，沒有 31 號就停在月底', async () => {
    const { wrapper } = await mountCalendar({ path: '/visit-calendar?campus=yihua&day=2026-12-31' })
    ;(cell(wrapper, '2026/12/31').element as HTMLElement).focus()
    await press('Home')
    expect(focusedDay()).toBe('2026/12/28')
    await press('End')
    expect(focusedDay()).toBe('2027/01/03')
    await press('ArrowLeft'); await press('ArrowLeft'); await press('ArrowLeft')
    expect(focusedDay()).toBe('2026/12/31')
    await press('PageUp')
    expect(focusedDay()).toBe('2026/11/30')
    expect(wrapper.get('.calendar__month').text()).toBe('2026 年 11 月')
    await press('PageDown')
    expect(focusedDay()).toBe('2026/12/30')
    expect(wrapper.get('.calendar__month').text()).toBe('2026 年 12 月')
  })

  it('加了 ⌘／Ctrl／Alt 的方向鍵留給瀏覽器（例如上一頁）', async () => {
    const { wrapper } = await mountCalendar()
    ;(cell(wrapper, '2026/12/22').element as HTMLElement).focus()
    for (const modifier of ['metaKey', 'ctrlKey', 'altKey']) {
      expect((await press('ArrowLeft', { [modifier]: true })).defaultPrevented, modifier).toBe(false)
    }
    expect(panelTitle(wrapper)).toContain('2026/12/22')
  })
})

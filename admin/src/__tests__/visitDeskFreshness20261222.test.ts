// 2026-12-22 全站檢查：櫃台整天開著的兩個畫面。
// 接待月曆：切回分頁不重讀、過了午夜「今天」不換；案件明細：每次都先等 62 天的場次，那支失敗就整頁看不到案件。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import VisitCalendarView from '../views/VisitCalendarView.vue'
import VisitDetailView from '../views/VisitDetailView.vue'
import { api } from '../api/client'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'
import { button, cleanup, deferred, mockGet, reception } from './admissionsTestKit'
import { caseRoutes, futureSlot, mountRoutes, visitCase } from './visitCaseKit'

const wrappers: VueWrapper[] = []
afterEach(() => {
  wrappers.forEach((w) => w.unmount())
  wrappers.length = 0
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('接待月曆：切回分頁時更新', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-05T09:00:00+08:00'))
  })
  const slot = (visits: unknown[] = [], extra: Record<string, unknown> = {}) => ({
    id: 's1', campus_key: 'yihua', slot_date: '2026-10-05', start_time: '16:00:00', end_time: '17:00:00',
    capacity: 2, closed: false, closed_source: null, version: 1, booked_count: visits.length, visits, ...extra,
  })
  const visit = (id: string, parent_name: string) => ({ id, status: 'confirmed', parent_name, child_name: null, phone: '0911222333', source: 'web' })

  async function mountCalendar(calendar: () => unknown) {
    const get = vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
      if (path.startsWith('/admin/visit-calendar')) return (await calendar()) as never
      if (path.startsWith('/admin/visit-schedule')) return { campus_key: 'yihua', min_lead_hours: 24, max_advance_days: 60, rules: [], exceptions: [], version: 1 } as never
      if (path.startsWith('/admin/booking-config')) return { mode: 'slots', version: 1, parent_email_enabled: false } as never
      return [] as never
    })
    const pinia = createPinia()
    useAuthStore(pinia).user = testUser('campus_admin', { id: 'ca', email: 'ca@example.invalid', campus_keys: ['yihua'] })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
    await router.push('/visit-calendar?campus=yihua')
    await router.isReady()
    const wrapper = mount(VisitCalendarView, {
      global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
      attachTo: document.body,
    })
    wrappers.push(wrapper)
    await flushPromises()
    const reads = () => get.mock.calls.filter(([path]) => String(path).startsWith('/admin/visit-calendar')).length
    return { wrapper, get, reads }
  }
  const comeBack = async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
  }
  const todayCell = (wrapper: VueWrapper) => wrapper.findAll('.calendar__day').find((day) => day.classes('is-today'))?.attributes('aria-label') ?? ''

  it('超過 60 秒才重讀，看得到新的預約；60 秒內不重讀', async () => {
    let booked: unknown[] = []
    const { wrapper, reads } = await mountCalendar(() => [slot(booked)])
    expect(reads()).toBe(1)
    booked = [visit('v1', '新來的家長')]

    vi.setSystemTime(new Date('2026-10-05T09:00:30+08:00'))
    await comeBack()
    expect(reads()).toBe(1)

    vi.setSystemTime(new Date('2026-10-05T09:01:05+08:00'))
    await comeBack()
    expect(reads()).toBe(2)
    expect(wrapper.get('.calendar__detail').text()).toContain('新來的家長')
  })

  it('重讀失敗：保留原本的畫面與當天面板並提醒，不換成錯誤畫面', async () => {
    let fails = false
    const { wrapper } = await mountCalendar(() => {
      if (fails) throw new Error('network')
      return [slot([visit('v1', '王小明')])]
    })
    fails = true
    vi.setSystemTime(new Date('2026-10-05T09:05:00+08:00'))
    await comeBack()
    expect(wrapper.get('.calendar__detail').text()).toContain('王小明')
    expect(button(wrapper, '重新載入')).toBeUndefined()
    expect(document.body.textContent).toContain('無法更新接待月曆，畫面可能不是最新。')
  })

  it('過了午夜：「今天」換到新的一天，還停在舊今天的當天面板跟著換', async () => {
    const { wrapper } = await mountCalendar(() => [slot()])
    expect(todayCell(wrapper)).toMatch(/^2026\/10\/05/)
    vi.setSystemTime(new Date('2026-10-06T08:30:00+08:00'))
    await comeBack()
    expect(todayCell(wrapper)).toMatch(/^2026\/10\/06/)
    expect(wrapper.get('.calendar__detail').text()).toContain('2026/10/06')
  })

  it('跨月換日：月曆翻到新的月份並重讀', async () => {
    vi.setSystemTime(new Date('2026-10-31T18:00:00+08:00'))
    const { wrapper, get } = await mountCalendar(() => [])
    vi.setSystemTime(new Date('2026-11-01T08:00:00+08:00'))
    await comeBack()
    expect(wrapper.get('.calendar__month').text()).toContain('11')
    expect(String(get.mock.calls.filter(([path]) => String(path).startsWith('/admin/visit-calendar')).at(-1)![0])).toContain('date_to=2026-12-06')
  })

  it('正在看別天的人不會被帶走；離開頁面後不再重讀', async () => {
    const { wrapper, reads } = await mountCalendar(() => [slot()])
    await wrapper.findAll('.calendar__day').find((day) => (day.attributes('aria-label') ?? '').startsWith('2026/10/15'))!.trigger('click')
    vi.setSystemTime(new Date('2026-10-06T08:30:00+08:00'))
    await comeBack()
    expect(wrapper.get('.calendar__detail').text()).toContain('2026/10/15')
    const before = reads()
    wrapper.unmount()
    wrappers.length = 0
    vi.setSystemTime(new Date('2026-10-06T10:30:00+08:00'))
    await comeBack()
    expect(reads()).toBe(before)
  })
})

describe('案件明細：改期的場次展開才讀', () => {
  const openSlot = { ...futureSlot, id: 's2', campus_key: 'yihua', slot_date: '2099-10-02', capacity: 3, booked_count: 0, closed: false }
  const slotReads = (get: ReturnType<typeof mockGet>) => get.mock.calls.filter(([path]) => String(path).startsWith('/admin/slots')).length
  const open = () => mountRoutes('/visit-requests/case-a', { detail: VisitDetailView }, { user: reception() })

  it('打開案件不讀場次；展開改期才讀，讀的時候寫「正在讀取場次」', async () => {
    const slots = deferred<unknown[]>()
    const get = mockGet({ ...caseRoutes(visitCase()), '/admin/slots': () => slots.promise })
    const { wrapper } = await open()
    expect(wrapper.text()).toContain('林小姐')
    expect(slotReads(get)).toBe(0)

    await button(wrapper, '改到其他場次…')!.trigger('click')
    await flushPromises()
    expect(slotReads(get)).toBe(1)
    expect(wrapper.get('.reschedule').text()).toContain('正在讀取場次…')
    expect(wrapper.get('.reschedule').text()).not.toContain('沒有其他可用場次')
    expect(document.activeElement?.classList.contains('reschedule__title')).toBe(true)

    slots.resolve([openSlot])
    await flushPromises()
    expect(wrapper.get('.reschedule').text()).not.toContain('正在讀取場次…')
    expect(document.activeElement?.tagName).toBe('INPUT')
  })

  it('讀不到場次：案件照常看得到，表單裡可以重新讀取', async () => {
    let fails = true
    const get = mockGet({ ...caseRoutes(visitCase()), '/admin/slots': () => { if (fails) throw new Error('network'); return [openSlot] } })
    const { wrapper } = await open()
    await button(wrapper, '改到其他場次…')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('林小姐')
    expect(wrapper.text()).not.toContain('無法讀取案件')
    expect(wrapper.get('.reschedule').text()).toContain('讀不到場次。')
    expect(wrapper.get('.reschedule').text()).not.toContain('沒有其他可用場次')

    fails = false
    await button(wrapper, '重新讀取')!.trigger('click')
    await flushPromises()
    expect(slotReads(get)).toBe(2)
    expect(wrapper.get('.reschedule').text()).not.toContain('讀不到場次。')
    // 「重新讀取」那顆鈕消失後，焦點移到時段選單，不會掉回頁面最上面。
    expect(document.activeElement?.tagName).toBe('INPUT')
  })
})

// 2026-12-22 側欄找人：字太短、查詢中、0 筆、讀不到、還有更多，各說各的；查詢中先按 Enter 也算數。
// 換頁後目前這一項要看得到，但不能跟使用者自己捲的打架。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import AdminSidebar from '../components/AdminSidebar.vue'
import { api, ApiError } from '../api/client'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'

const wrappers: VueWrapper[] = []
beforeEach(() => {
  localStorage.clear()
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.closest('[style*="display: none"]') ? [] : [{}]) as unknown as DOMRectList
  })
})
afterEach(() => {
  wrappers.forEach(wrapper => wrapper.unmount())
  wrappers.length = 0
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function mountSidebar(role: Parameters<typeof testUser>[0] = 'super_admin', path = '/') {
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = testUser(role, { campus_keys: role === 'super_admin' ? [] : ['yihua'] })
  auth.features = { password_reset_email: false, admissions: true }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push(path)
  await router.isReady()
  const global = { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } }
  const wrapper = mount(AdminSidebar, { global, attachTo: document.body })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, router }
}

const visitRow = (id: string, status = 'confirmed') => ({ id, parent_name: '王媽媽', child_name: '小明', campus_key: 'yihua', status, slot: { id: 's', slot_date: '2026-12-03', start_time: '10:00', end_time: '11:00' } })
const recordRow = (id: string, changes: Record<string, unknown> = {}) => ({ id, child_name: '王小明', contact_name: '王媽媽', campus_key: 'yihua', month: '115.11', visit_date: '2026-11-20', ...changes })
const isVisits = (path: string) => path.startsWith('/admin/visit-requests?')
const isRecords = (path: string) => path.startsWith('/admin/admissions/records?')
type Reply = unknown[] | Error
function mockPeople(replies: { visits?: Reply; records?: Reply }) {
  return vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
    const reply = isVisits(path) ? replies.visits : isRecords(path) && path.includes('campus_key=yihua') ? replies.records : []
    if (reply instanceof Error) throw reply
    return (reply ?? []) as never
  })
}
const searchInput = (wrapper: VueWrapper) => wrapper.get('input[aria-label="搜尋後台功能"]')
async function settle(ms = 400) {
  await vi.advanceTimersByTimeAsync(ms)
  await flushPromises()
}

describe('側欄找人：每一種狀態說清楚', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('只打一個字：說找家長要打幾個字；看不到案件的角色不提找家長', async () => {
    mockPeople({})
    const { wrapper } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('陳')
    await settle()
    expect(wrapper.get('.sidebar__empty').text()).toContain('找不到符合的功能。找家長請打兩個字以上的姓名，或電話 4 碼以上。')

    const editor = await mountSidebar('editor')
    await searchInput(editor.wrapper).setValue('陳')
    await settle()
    expect(editor.wrapper.get('.sidebar__empty').text()).toContain('找不到符合的功能')
    expect(editor.wrapper.get('.sidebar__empty').text()).not.toContain('家長')
  })

  it('查詢中只寫正在找，不先說找不到；查完真的 0 筆才說，並提示換個方式找', async () => {
    mockPeople({})
    const { wrapper } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('王小明')
    expect(wrapper.get('.sidebar__nav').text()).toBe('正在找符合的家長與孩子…')
    await settle()
    expect(wrapper.get('.sidebar__nav').text()).not.toContain('正在找')
    expect(wrapper.get('.sidebar__empty').text()).toContain('找不到符合的功能、案件或招生紀錄。可以改打孩子姓名或電話再找一次。')
  })

  it('讀不到時照實說、不寫找不到；可以再試一次', async () => {
    const get = mockPeople({ visits: new ApiError(502, null), records: new ApiError(502, null) })
    const { wrapper } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('王小')
    await settle()
    expect(wrapper.get('.sidebar__nav').text()).toContain('現在讀不到參觀案件與招生紀錄，請稍後再試。')
    expect(wrapper.get('.sidebar__nav').text()).not.toContain('找不到')

    get.mockImplementation(async (path: string) => (isVisits(path) ? [visitRow('v1')] : []) as never)
    await wrapper.findAll('.sidebar__nav button').find(button => button.text() === '再試一次')!.trigger('click')
    await settle()
    expect(wrapper.findAll('.sidebar__person')).toHaveLength(1)
    expect(wrapper.get('.sidebar__nav').text()).not.toContain('讀不到')
  })

  it('只有一邊讀不到：查到的照列，另一邊也要說；招生紀錄沒權限（403）略過、不算讀不到', async () => {
    const get = mockPeople({ visits: new TypeError('Failed to fetch'), records: [recordRow('r1')] })
    const { wrapper } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('王小')
    await settle()
    expect(wrapper.findAll('.sidebar__person')).toHaveLength(1)
    expect(wrapper.get('.sidebar__nav').text()).toContain('現在讀不到參觀案件，請稍後再試。')

    get.mockImplementation(async (path: string) => {
      if (isRecords(path)) throw new ApiError(403, '沒有權限')
      return [] as never
    })
    await searchInput(wrapper).setValue('王小明')
    await settle()
    expect(wrapper.get('.sidebar__nav').text()).not.toContain('讀不到')
    expect(wrapper.get('.sidebar__empty').text()).toContain('找不到符合的功能、案件或招生紀錄')
  })

  it('還有更多時在那一組下面說只列了幾筆；多要的那一筆不列出來', async () => {
    const get = mockPeople({ visits: ['a', 'b', 'c', 'd', 'e', 'f'].map(id => visitRow(id)), records: ['1', '2', '3'].map(id => recordRow(id)) })
    const { wrapper } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('0912')
    await settle()
    const paths = get.mock.calls.map(([path]) => String(path))
    expect(paths.find(isVisits)).toContain('page_size=6')
    expect(paths.find(isRecords)).toContain('page_size=6')
    const [visits, records] = wrapper.findAll('.sidebar__people')
    expect(visits!.findAll('.sidebar__person')).toHaveLength(5)
    expect(visits!.text()).toContain('只列最近 5 筆，多打幾個字會更準')
    expect(records!.findAll('.sidebar__person')).toHaveLength(3)
    expect(records!.text()).not.toContain('只列')
  })
})

describe('負責好幾校時的招生紀錄', () => {
  beforeEach(() => { vi.useFakeTimers() })
  it('各校合起來依參觀日新到舊，列出來的才真的是最近的 5 筆', async () => {
    const dates: Record<string, string[]> = {
      yihua: ['2026-10-03', '2026-10-02', '2026-10-01'],
      minghua: ['2026-09-03', '2026-09-02'],
      renwu: ['2026-12-20', '2026-12-19', '2026-12-18', '2026-12-17'],
    }
    vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
      const campus = isRecords(path) ? new URL(path, 'http://x').searchParams.get('campus_key')! : ''
      return (dates[campus] ?? []).map(day => recordRow(`${campus} ${day}`, { campus_key: campus, visit_date: day, child_name: day })) as never
    })
    const { wrapper } = await mountSidebar('super_admin')
    await searchInput(wrapper).setValue('王小明')
    await settle()
    const people = wrapper.get('.sidebar__people')
    expect(people.findAll('.sidebar__person').map(person => person.text().slice(0, 10))).toEqual(['2026-12-20', '2026-12-19', '2026-12-18', '2026-12-17', '2026-10-03'])
    expect(people.text()).toContain('只列最近 5 筆')
  })
})

describe('查詢中先按 Enter', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('剛好一筆就直接開', async () => {
    mockPeople({ visits: [visitRow('v1')] })
    const { wrapper, router } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('王小明')
    await searchInput(wrapper).trigger('keydown.enter')
    expect(router.currentRoute.value.path).toBe('/')
    await settle()
    expect(router.currentRoute.value.path).toBe('/visit-requests/v1')
  })

  it('好幾筆就把焦點移到第一筆，由人自己選', async () => {
    mockPeople({ visits: [visitRow('v1'), visitRow('v2')] })
    const { wrapper, router } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('王小明')
    await searchInput(wrapper).trigger('keydown.enter')
    await settle()
    expect(router.currentRoute.value.path).toBe('/')
    expect(document.activeElement?.getAttribute('href')).toBe('/visit-requests/v1')
  })

  it('只查到一筆、但另一邊讀不到：不替人打開，停在那一筆', async () => {
    mockPeople({ visits: new ApiError(502, null), records: [recordRow('r1')] })
    const { wrapper, router } = await mountSidebar('reception')
    await searchInput(wrapper).setValue('王小明')
    await searchInput(wrapper).trigger('keydown.enter')
    await settle()
    expect(router.currentRoute.value.path).toBe('/')
    expect(document.activeElement?.classList.contains('sidebar__person')).toBe(true)
  })

  it('按完又改字、離開搜尋框，或是注音選字的 Enter，都不算', async () => {
    mockPeople({ visits: [visitRow('v1')] })
    const { wrapper, router } = await mountSidebar('reception')
    const input = searchInput(wrapper)
    await input.setValue('王小')
    await input.trigger('keydown.enter')
    await input.setValue('王小明')
    await settle()
    expect(router.currentRoute.value.path).toBe('/')

    await input.setValue('王小華')
    await input.trigger('keydown.enter')
    await input.trigger('blur')
    await settle()
    expect(router.currentRoute.value.path).toBe('/')

    await input.setValue('王小美')
    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
    await settle()
    expect(router.currentRoute.value.path).toBe('/')
    expect(wrapper.findAll('.sidebar__person')).toHaveLength(1)
  })
})

describe('換頁後目前這一項看得到', () => {
  // 選單可視範圍 100–500；每一項高 40、照選單順序往下排，跟著 scrollTop 移動。
  function layout() {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 200, width: 200, x: 0, y: top, toJSON() {} }) as DOMRect
      if (this.classList.contains('sidebar__nav')) return rect(100, 400)
      const nav = this.closest('.sidebar__nav')
      if (!nav || !this.classList.contains('sidebar__link')) return rect(0, 0)
      return rect(100 + [...nav.querySelectorAll('.sidebar__link')].indexOf(this) * 40 - nav.scrollTop, 40)
    })
  }

  it('在可視範圍外就只捲選單、停在中間；已經看得到就不動，使用者自己捲的不拉回', async () => {
    vi.spyOn(api, 'get').mockResolvedValue([] as never)
    const { wrapper, router } = await mountSidebar()
    layout()
    const nav = wrapper.get('.sidebar__nav').element
    await router.push('/line-notifications')
    await flushPromises()
    const active = wrapper.get('.sidebar__link.is-active').element.getBoundingClientRect()
    expect(nav.scrollTop).toBeGreaterThan(0)
    expect((active.top + active.bottom) / 2).toBe(300)

    nav.scrollTop = 0
    await wrapper.get('[aria-controls="nav-home"]').trigger('click')
    await flushPromises()
    expect(nav.scrollTop).toBe(0)

    await router.push('/visit-requests')
    await flushPromises()
    expect(nav.scrollTop).toBe(0)
  })

  it('打開選單（掛載）與收合切換後也一樣；量不到版面時不動', async () => {
    vi.spyOn(api, 'get').mockResolvedValue([] as never)
    const plain = await mountSidebar('super_admin', '/line-notifications')
    expect(plain.wrapper.get('.sidebar__nav').element.scrollTop).toBe(0)

    layout()
    const { wrapper } = await mountSidebar('super_admin', '/line-notifications')
    const nav = wrapper.get('.sidebar__nav').element
    expect(nav.scrollTop).toBeGreaterThan(0)
    nav.scrollTop = 0
    await wrapper.setProps({ collapsed: true })
    await flushPromises()
    expect(nav.scrollTop).toBeGreaterThan(0)
  })
})

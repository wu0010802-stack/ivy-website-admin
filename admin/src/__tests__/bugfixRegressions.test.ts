import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import CampusTourView from '../views/CampusTourView.vue'
import { ApiError, api, setUnauthorizedHandler } from '../api/client'
import { canSeeNavItem, landingPath, NAV_GROUPS, navItem } from '../router/nav'
import { redirectToLoginOnUnauthorized } from '../router/unauthorized'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'
import VisitDetailView from '../views/VisitDetailView.vue'
import VisitCalendarView from '../views/VisitCalendarView.vue'
import LineNotificationsView from '../views/LineNotificationsView.vue'
import DayPanel from '../components/sessions/DayPanel.vue'
import ManualVisitDialog from '../components/ManualVisitDialog.vue'
import { apiErrorMessage } from '../api/errors'
import type { LineSettingsOut } from '../api/types'
import { authGuard, routes } from '../router'
import { deferred } from './admissionsTestKit'

const wrappers: VueWrapper[] = []
afterEach(() => {
  wrappers.forEach(wrapper => wrapper.unmount())
  wrappers.length = 0
  vi.restoreAllMocks()
  setUnauthorizedHandler(null)
})

// ------------------------------------------------------------------ nav
describe('共用內容頁的角色限制', () => {
  // 後端 app/content/routes.py 的 _require_shared_or_scope 只允許
  // super_admin 編輯共用內容。側欄／路由不限制的話，分校管理者看得到、
  // 編得動，但按儲存永遠是 403。
  const SHARED = [
    'home-hero', 'home-about', 'home-campus-board', 'day-experience', 'home-news', 'admission-content',
    'booking-content', 'site-footer', 'site-meta', 'privacy-policy', 'curriculum-page', 'about-page',
    // 校園探索各校各一份，但 2026-10-05 起由總部管理（後端 hq_managed）。
    'campus-tour',
  ]

  it.each(SHARED)('%s 限定 super_admin', name => {
    expect(navItem(name)?.capability).toBe('content.shared')
  })

  it('分校自有內容不受限制，分校管理者仍要能編', () => {
    for (const name of ['campus-profile', 'campus-news']) {
      // 2026-09-24 起側欄依角色顯示：分校管理者與編輯一定要看得到分校內容，
      // 只處理案件的櫃台不需要。
      const item = navItem(name)!
      expect(item.capability).toBe('content.browse')
      for (const role of ['super_admin', 'campus_admin', 'editor'] as const) expect(canSeeNavItem(item, testUser(role))).toBe(true)
      expect(canSeeNavItem(item, testUser('reception'))).toBe(false)
    }
  })

  it('編輯與唯讀沒有營運總覽，登入後落在看得到的第一頁', () => {
    expect(landingPath(testUser('super_admin'))).toBe('/')
    expect(landingPath(testUser('reception'))).toBe('/')
    expect(landingPath(testUser('editor'))).toBe('/content/campus-profile')
    expect(landingPath(testUser('readonly'))).toBe('/content/campus-profile')
  })

  it('每個標了 roles 的項目都真的存在於側欄結構裡', () => {
    const named = NAV_GROUPS.flatMap(group => group.items).map(item => item.name)
    expect(new Set(named).size).toBe(named.length)
  })
})

// ------------------------------------------------------------------ 401
describe('全域 401 處理', () => {
  it('API 回 401 時清掉登入狀態並導回登入頁，帶上原本的路徑', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const authStore = useAuthStore(pinia)
    authStore.user = testUser('super_admin', { id: 'u1', email: 'admin@example.invalid', campus_keys: [] })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/login', name: 'login', component: defineComponent({ template: '<div />' }) },
        { path: '/:pathMatch(.*)*', name: 'any', component: defineComponent({ template: '<div />' }) },
      ],
    })
    await router.push('/media')
    await router.isReady()

    // 跟 main.ts 註冊的是同一個處理函式。
    setUnauthorizedHandler(redirectToLoginOnUnauthorized(router))

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: '未登入' }), { status: 401 }) as never,
    )

    await expect(api.get('/admin/media')).rejects.toBeInstanceOf(ApiError)
    await flushPromises()

    expect(authStore.user).toBeNull()
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/media')
  })

  it('登入端點自己回 401（帳密錯誤）不觸發導向', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: '帳號或密碼錯誤' }), { status: 401 }) as never,
    )
    await expect(api.post('/auth/login', { email: 'a@b.c', password: 'x' })).rejects.toBeInstanceOf(ApiError)
    expect(handler).not.toHaveBeenCalled()
  })
})

// --------------------------------------------------------------- 校園探索
describe('校園探索場景預設值', () => {
  async function setup() {
    const pinia = createPinia()
    useAuthStore(pinia).user = testUser('super_admin', { id: 'u1', email: 'admin@example.invalid', campus_keys: ['yihua'] })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }],
    })
    await router.push('/content/campus-tour')
    await router.isReady()
    const wrapper = mount(CampusTourView, {
      global: {
        plugins: [pinia, router, ElementPlus],
        provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) },
      },
    })
    wrappers.push(wrapper)
    await flushPromises()
    return wrapper
  }

  // 2026-10-04 熱點隨分校頁拿掉：後端改成選填，新場景不再帶預設熱點（存檔內容見 siteStructure）。
  it('新增場景後畫面上沒有熱點', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      id: 'c1', kind: 'campus_tour', campus_key: 'yihua', latest_version: 0,
      current_published_revision_id: null, latest_revision: null,
    } as never)
    const wrapper = await setup()
    const addButton = wrapper.findAll('button').find(item => item.text().includes('新增場景'))
    expect(addButton).toBeDefined()
    await addButton!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('場景 2 / 2')
    expect(wrapper.text()).not.toContain('熱點')
  })
})

// ---- 併自 adminBugAudit20261006.test.ts（2026-10-20 依功能整併測試檔）----
// 2026-10-06 後台 bug 稽核（前端）：預約與總覽（第 1–8 條）。
// 招生入學、內容編輯、素材與帳號管理另見 admissionsRecords／editVersionsUx／mediaLibrary.test.ts 裡併入的同一輪稽核。
describe('2026-10-06 後台 bug 稽核：預約與總覽（第 1–8 條）', () => {
  const wrappers: VueWrapper[] = []
  afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.unmount())
    wrappers.length = 0
    vi.restoreAllMocks()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  function makePinia() {
    const pinia = createPinia()
    useAuthStore(pinia).user = testUser('super_admin', { id: 'local-test', email: 'test@example.invalid', campus_keys: [] })
    return pinia
  }

  async function mountRouted(component: unknown, path: string, routePath = '/:pathMatch(.*)*') {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: routePath, component: component as never }] })
    await router.push(path)
    await router.isReady()
    const wrapper = mount(component as ReturnType<typeof defineComponent>, {
      attachTo: document.body,
      global: { plugins: [makePinia(), router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
    } as never)
    wrappers.push(wrapper)
    await flushPromises()
    return { wrapper, router }
  }

  const visitCase = (changes: Record<string, unknown> = {}) => ({
    id: 'case-a', campus_key: 'yihua', status: 'confirmed', parent_name: '王媽媽', phone: '0912345678', child_name: null,
    child_birthdate: null, email: null, referral_sources: [], age: null, preferred_time: null, questions: null, source: 'web',
    slot_id: null, slot: null, created_at: '2026-09-22T00:00:00Z',
    follow_up_at: '2099-01-01T02:00:00Z', version: 4, history: [], ...changes,
  })

  // ------------------------------------------------------------------ 1
  describe('1. 案件頁「下次聯絡」背景重讀後同步', () => {
    async function setup() {
      const start = Date.now()
      const now = vi.spyOn(Date, 'now').mockReturnValue(start)
      const server = { current: visitCase() }
      vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path === '/admin/visit-requests/case-a') return server.current as never
        return [] as never
      })
      const post = vi.spyOn(api, 'post').mockResolvedValue({} as never)
      const { wrapper } = await mountRouted(VisitDetailView, '/visit-requests/case-a', '/visit-requests/:id')
      const picker = () => wrapper.findComponent({ name: 'ElDatePicker' })
      // 切回分頁：距上次讀取超過 30 秒才靜默重讀。
      async function comeBack() {
        now.mockReturnValue(start + 31_000)
        window.dispatchEvent(new Event('focus'))
        await flushPromises()
      }
      async function addNote(text: string) {
        await wrapper.find('textarea').setValue(text)
        await wrapper.findAll('button').find((b) => b.text() === '新增紀錄')!.trigger('click')
        await flushPromises()
      }
      return { wrapper, server, post, picker, comeBack, addNote }
    }

    it('同事改了下次聯絡、選擇器沒動：重讀後跟著換成新值，寫紀錄不會把舊值蓋回去', async () => {
      const { server, post, picker, comeBack, addNote } = await setup()
      expect(picker().props('modelValue')).toBe('2099-01-01T10:00:00+08:00')
      server.current = visitCase({ follow_up_at: '2099-02-01T02:00:00Z', version: 5 })
      await comeBack()
      expect(picker().props('modelValue')).toBe('2099-02-01T10:00:00+08:00')
      await addNote('家長說月底再聯絡')
      expect(post).toHaveBeenCalledWith('/admin/visit-requests/case-a/contact-notes', { note: '家長說月底再聯絡' })
    })

    it('自己改過選擇器、同事也改了：保留自己的選擇，送出帶開始編輯時的版本，讓後端回 409', async () => {
      const { server, post, picker, comeBack, addNote } = await setup()
      picker().vm.$emit('update:modelValue', '2099-03-01T10:00:00+08:00')
      await flushPromises()
      server.current = visitCase({ follow_up_at: '2099-02-01T02:00:00Z', version: 5 })
      await comeBack()
      expect(picker().props('modelValue')).toBe('2099-03-01T10:00:00+08:00')
      await addNote('改到三月')
      expect(post).toHaveBeenCalledWith('/admin/visit-requests/case-a/contact-notes', {
        note: '改到三月', follow_up_at: '2099-03-01T10:00:00+08:00', expected_version: 4,
      })
    })

    it('自己改過選擇器、同事只改了別的（下次聯絡沒變）：送出帶新版本，不誤判衝突', async () => {
      const { server, post, picker, comeBack, addNote } = await setup()
      picker().vm.$emit('update:modelValue', '2099-03-01T10:00:00+08:00')
      await flushPromises()
      server.current = visitCase({ version: 5 })
      await comeBack()
      await addNote('改到三月')
      expect(post).toHaveBeenCalledWith('/admin/visit-requests/case-a/contact-notes', {
        note: '改到三月', follow_up_at: '2099-03-01T10:00:00+08:00', expected_version: 5,
      })
    })

    it('送出遇到版本衝突：重讀後以最新版本為準，確認後再送一次不會一直 409', async () => {
      const { server, post, picker, addNote } = await setup()
      picker().vm.$emit('update:modelValue', '2099-03-01T10:00:00+08:00')
      await flushPromises()
      server.current = visitCase({ follow_up_at: '2099-02-01T02:00:00Z', version: 5 })
      post.mockRejectedValueOnce(new ApiError(409, { code: 'VISIT_REQUEST_VERSION_CONFLICT', message: '衝突' }))
      await addNote('改到三月')
      await addNote('改到三月')
      expect(post).toHaveBeenLastCalledWith('/admin/visit-requests/case-a/contact-notes', {
        note: '改到三月', follow_up_at: '2099-03-01T10:00:00+08:00', expected_version: 5,
      })
    })
  })

  // ------------------------------------------------------------------ 2
  describe('2. 別的分頁重新登入後，舊分頁按登出', () => {
    function signedIn() {
      setActivePinia(createPinia())
      const auth = useAuthStore()
      auth.user = testUser('super_admin', { id: 'u1', email: 'a@ivy.example' })
      return auth
    }

    it('登出回 403 CSRF token 無效：當成 session 已換，清掉本地狀態，不丟錯', async () => {
      const auth = signedIn()
      vi.spyOn(api, 'post').mockRejectedValue(new ApiError(403, 'CSRF token 無效'))
      await expect(auth.logout()).resolves.toBe('session-changed')
      expect(auth.user).toBeNull()
    })

    it('其他 403 照舊丟錯，留在登入狀態讓人重試', async () => {
      const auth = signedIn()
      vi.spyOn(api, 'post').mockRejectedValue(new ApiError(403, '權限不足'))
      await expect(auth.logout()).rejects.toBeInstanceOf(ApiError)
      expect(auth.user).not.toBeNull()
    })

    it('router：導到登入頁並帶 reason=session-changed；那一次不拿 cookie 恢復別人的 session', async () => {
      const auth = signedIn()
      auth.logoutPending = true
      vi.spyOn(api, 'post').mockRejectedValue(new ApiError(403, 'CSRF token 無效'))
      const get = vi.spyOn(api, 'get').mockResolvedValue({} as never)
      const router = createRouter({ history: createMemoryHistory(), routes })
      expect(await authGuard(router.resolve('/login') as never)).toEqual({ name: 'login', query: { reason: 'session-changed' }, replace: true })
      expect(auth.user).toBeNull()
      expect(await authGuard(router.resolve('/login?reason=session-changed') as never)).toBe(true)
      expect(get).not.toHaveBeenCalled()
    })
  })

  // ------------------------------------------------------------------ 3
  describe('3. 「加開一場」防重複送出', () => {
    it('送出中再按一次不會再送；按鈕轉圈', async () => {
      const pending = deferred<unknown>()
      const post = vi.spyOn(api, 'post').mockReturnValue(pending.promise as never)
      const wrapper = mount(DayPanel, {
        props: { day: '2099-01-05', campusKey: 'yihua', slots: [], holiday: null, canManage: true },
        global: { plugins: [ElementPlus], stubs: { RouterLink: { template: '<a><slot /></a>' } } },
        attachTo: document.body,
      })
      wrappers.push(wrapper)
      await wrapper.findAll('button').find((b) => b.text() === '＋加開一場')!.trigger('click')
      const form = wrapper.get('form.day-panel__add')
      await form.trigger('submit')
      await form.trigger('submit')
      expect(post).toHaveBeenCalledTimes(1)
      const submit = wrapper.findAll('button').find((b) => b.text() === '加開')!
      expect(submit.classes()).toContain('is-loading')
      pending.resolve({})
      await flushPromises()
    })
  })

  // ------------------------------------------------------------------ 4
  describe('4. 接待月曆換校時休假日不被舊回應蓋掉', () => {
    it('義華的休假讀得慢、先換到明華：畫面只有明華的休假', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-09-24T09:00:00+08:00'))
      const slow = deferred<unknown>()
      vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path.startsWith('/admin/visit-schedule/yihua')) return slow.promise as never
        if (path.startsWith('/admin/visit-schedule/minghua')) return { exceptions: [{ id: 'm', exception_date: '2026-09-26', reason: '明華研習' }], rules: [] } as never
        if (path.startsWith('/admin/booking-config')) return {} as never
        return [] as never
      })
      const { wrapper } = await mountRouted(VisitCalendarView, '/visit-calendar?campus=yihua')
      wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'minghua')
      await flushPromises()
      slow.resolve({ exceptions: [{ id: 'y', exception_date: '2026-09-25', reason: '義華研習' }], rules: [] })
      await flushPromises()
      const holidayDays = wrapper.findAll('.calendar__day.is-holiday').map((cell) => cell.attributes('aria-label')?.slice(0, 10))
      expect(holidayDays).toEqual(['2026/09/26'])
    })

    it('9 月的場次讀得慢、先按「下個月」：畫面只有 10 月那次請求的場次', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-09-24T09:00:00+08:00'))
      const slow = deferred<unknown>()
      const slotOf = (id: string, day: string, parent: string) => ({
        id, campus_key: 'yihua', slot_date: day, start_time: '09:30:00', end_time: '10:30:00', capacity: 3, booked_count: 1, closed: false, version: 1,
        visits: [{ id: `v-${id}`, status: 'confirmed', parent_name: parent, child_name: null, phone: '0912345678', source: 'web' }],
      })
      const calendar: string[] = []
      vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path.startsWith('/admin/visit-calendar')) {
          calendar.push(path)
          // 9 月的格子從 8/31 起；10 月的格子從 9/28 起（兩次的 9/30 都在畫面上，才看得出誰蓋掉誰）。
          return (path.includes('date_from=2026-08-31') ? slow.promise : [slotOf('oct', '2026-10-14', '十月家長')]) as never
        }
        if (path.startsWith('/admin/visit-schedule/')) return { exceptions: [], rules: [] } as never
        if (path.startsWith('/admin/booking-config')) return {} as never
        return [] as never
      })
      const { wrapper } = await mountRouted(VisitCalendarView, '/visit-calendar?campus=yihua')
      await wrapper.get('button[aria-label="下個月"]').trigger('click')
      await flushPromises()
      expect(calendar).toHaveLength(2)
      slow.resolve([slotOf('sep', '2026-09-30', '九月家長')])
      await flushPromises()
      const label = (day: string) => wrapper.findAll('.calendar__day').find((cell) => cell.attributes('aria-label')?.startsWith(day))?.attributes('aria-label')
      expect(label('2026/10/14')).toContain('排入 1 組')
      expect(label('2026/09/30')).toContain('沒有排入的家長')
    })
  })

  // ------------------------------------------------------------------ 5
  describe('5. 補登對話框快速切校只列最後選的那一校場次', () => {
    it('義華的場次較晚回來也不會出現在明華的選單裡', async () => {
      const slow = deferred<unknown>()
      const slotOf = (id: string, campus: string, start: string) => ({ id, campus_key: campus, slot_date: '2099-10-02', start_time: `${start}:00`, end_time: `${start.slice(0, 2)}:59:00`, capacity: 3, booked_count: 0, closed: false })
      vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path.startsWith('/admin/booking-config/')) return {} as never
        if (path.includes('campus_key=yihua')) return slow.promise as never
        return [slotOf('m1', 'minghua', '14:00')] as never
      })
      const wrapper = mount(ManualVisitDialog, { props: { campusKeys: ['yihua', 'minghua'], defaultCampus: 'yihua', modelValue: false }, global: { plugins: [ElementPlus] }, attachTo: document.body })
      wrappers.push(wrapper)
      await wrapper.setProps({ modelValue: true })
      await flushPromises()
      wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'minghua')
      await flushPromises()
      slow.resolve([slotOf('y1', 'yihua', '09:00')])
      await flushPromises()
      const select = wrapper.findAllComponents({ name: 'ElSelect' }).find((s) => s.props('placeholder')?.startsWith('選擇場次'))!
      expect(select.findAllComponents({ name: 'ElOption' }).map((option) => option.props('value'))).toEqual(['m1'])
    })
  })

  // ------------------------------------------------------------------ 6
  describe('6. 案件頁「下一筆」照列表的「只看未結案」', () => {
    it('列表帶 open=true 時，下一筆的清單也帶 open=true', async () => {
      const get = vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path === '/admin/visit-requests/case-a') return visitCase() as never
        return [] as never
      })
      const list = new URLSearchParams({ campus_key: 'yihua', open: 'true' }).toString()
      await mountRouted(VisitDetailView, `/visit-requests/case-a?list=${encodeURIComponent(list)}`, '/visit-requests/:id')
      const listCall = get.mock.calls.map((call) => String(call[0])).find((path) => path.startsWith('/admin/visit-requests?'))!
      expect(new URLSearchParams(listCall.split('?')[1]).get('open')).toBe('true')
    })

    it('列表勾了「隱藏已排除」：下一筆的清單也帶 excluded=hide，不會跳到已排除的測試案件（2026-10-15）', async () => {
      const get = vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path === '/admin/visit-requests/case-a') return visitCase() as never
        return [] as never
      })
      const list = new URLSearchParams({ campus_key: 'yihua', view: 'past', excluded: 'hide' }).toString()
      await mountRouted(VisitDetailView, `/visit-requests/case-a?list=${encodeURIComponent(list)}`, '/visit-requests/:id')
      const listCall = get.mock.calls.map((call) => String(call[0])).find((path) => path.startsWith('/admin/visit-requests?'))!
      const sent = new URLSearchParams(listCall.split('?')[1])
      expect(sent.get('excluded')).toBe('hide')
      expect(sent.get('view')).toBe('past')
    })

    it('列表沒勾：下一筆的清單不帶 excluded', async () => {
      const get = vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path === '/admin/visit-requests/case-a') return visitCase() as never
        return [] as never
      })
      const list = new URLSearchParams({ campus_key: 'yihua', view: 'past' }).toString()
      await mountRouted(VisitDetailView, `/visit-requests/case-a?list=${encodeURIComponent(list)}`, '/visit-requests/:id')
      const listCall = get.mock.calls.map((call) => String(call[0])).find((path) => path.startsWith('/admin/visit-requests?'))!
      expect(new URLSearchParams(listCall.split('?')[1]).has('excluded')).toBe(false)
    })

    it('舊連結殘留的 assignee（承辦人 2026-10-06 拿掉）不再帶進下一筆的清單', async () => {
      const get = vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        if (path === '/admin/visit-requests/case-a') return visitCase() as never
        return [] as never
      })
      const list = new URLSearchParams({ campus_key: 'yihua', assignee: 'me', open: 'true' }).toString()
      await mountRouted(VisitDetailView, `/visit-requests/case-a?list=${encodeURIComponent(list)}`, '/visit-requests/:id')
      const listCall = get.mock.calls.map((call) => String(call[0])).find((path) => path.startsWith('/admin/visit-requests?'))!
      const sent = new URLSearchParams(listCall.split('?')[1])
      expect(sent.has('assignee')).toBe(false)
      expect(sent.get('open')).toBe('true')
    })
  })

  // ------------------------------------------------------------------ 7
  describe('7. 代理回的非 JSON 錯誤本文不直接顯示', () => {
    it('502 的 HTML／英文本文改用 fallback；後端 JSON 的字串 detail 照常顯示', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      fetchSpy.mockResolvedValueOnce(new Response('<html><body>502 Bad Gateway</body></html>', { status: 502 }) as never)
      const proxyError = await api.get('/admin/media').catch((err: unknown) => err)
      expect(apiErrorMessage(proxyError, '讀取失敗，請稍後再試')).toBe('讀取失敗，請稍後再試')

      fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ detail: '這個場次已經有人改過' }), { status: 409 }) as never)
      const backendError = await api.get('/admin/slots').catch((err: unknown) => err)
      expect(apiErrorMessage(backendError, '讀取失敗')).toBe('這個場次已經有人改過')
    })

    // 部署或重啟時官網代理自己回的錯誤（2026-12-22）：本文也是 JSON，原本直接跳出英文「Bad Gateway」「fetch failed」。
    it('官網代理連不到後端的 JSON 錯誤也用各頁自己的說法，送出與上傳都一樣', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const respond = (status: number, body: object) => fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }) as never)
      const proxied = { statusCode: 502, statusMessage: 'Bad Gateway', message: 'fetch failed' }

      respond(502, proxied)
      const posted = await api.post('/admin/visit-requests', {}).catch((err: unknown) => err)
      expect(apiErrorMessage(posted, '送出失敗')).toBe('送出失敗')
      respond(502, proxied)
      const uploaded = await api.upload('/admin/media', new FormData()).catch((err: unknown) => err)
      expect(apiErrorMessage(uploaded, '上傳失敗')).toBe('上傳失敗')
      // 有些頁面直接讀 detail.message，那裡也不能留英文。
      expect((uploaded as ApiError).detail).toEqual({})

      respond(500, { detail: { code: 'INTERNAL_ERROR', message: '系統錯誤', request_id: 'abcdef0123456789' } })
      const backend = await api.get('/admin/slots').catch((err: unknown) => err)
      expect(apiErrorMessage(backend, '讀取失敗')).toBe('系統錯誤（錯誤編號 abcdef01）')
    })
  })

  // ------------------------------------------------------------------ 8
  describe('8. LINE 通知兩校同時改群組', () => {
    const GROUP = `C${'a'.repeat(32)}`
    function settings(targets: LineSettingsOut['targets']): LineSettingsOut {
      return {
        enabled: true,
        webhook_url: 'https://ivy.example/api/website/v1/line/webhook',
        groups: [{ target_id: GROUP, source_type: 'group', name: '校務群', first_seen_at: '2026-09-24T01:00:00Z', last_seen_at: '2026-09-24T01:00:00Z', left_at: null, verified_at: '2026-09-24T01:05:00Z', kinds: ['visit_request_created', 'visit_request_confirmed', 'visit_request_rescheduled', 'visit_request_cancelled'], digest_enabled: true, mention_all_same_day: true, is_hq: false }],
        targets,
        accounts: [],
        parent_campuses: [],
      }
    }

    it('先送出的較晚回來也不會蓋掉另一校剛改好的群組：全部回來後重讀一次', async () => {
      const initial = settings([{ campus_key: 'yihua', campus_name: '義華校', target_id: GROUP }, { campus_key: 'minghua', campus_name: '明華校', target_id: null }])
      const final = settings([{ campus_key: 'yihua', campus_name: '義華校', target_id: null }, { campus_key: 'minghua', campus_name: '明華校', target_id: GROUP }])
      const get = vi.spyOn(api, 'get').mockResolvedValueOnce(initial as never).mockResolvedValue(final as never)
      const puts: Record<string, ReturnType<typeof deferred<unknown>>> = { yihua: deferred(), minghua: deferred() }
      vi.spyOn(api, 'put').mockImplementation(async (path: string) => puts[path.split('/').pop()!]!.promise as never)
      const { wrapper } = await mountRouted(LineNotificationsView, '/line-notifications')
      const selects = () => wrapper.findAll('.target-row').map((row) => row.findComponent({ name: 'ElSelect' }))
      selects()[0]!.vm.$emit('change', '')
      selects()[1]!.vm.$emit('change', GROUP)
      await flushPromises()
      // 明華先處理完；義華的回應是在明華生效前算的（明華還是不推播）。
      puts.minghua!.resolve(settings([{ campus_key: 'yihua', campus_name: '義華校', target_id: GROUP }, { campus_key: 'minghua', campus_name: '明華校', target_id: GROUP }]))
      await flushPromises()
      puts.yihua!.resolve(settings([{ campus_key: 'yihua', campus_name: '義華校', target_id: null }, { campus_key: 'minghua', campus_name: '明華校', target_id: null }]))
      await flushPromises()
      expect(selects().map((select) => select.props('modelValue'))).toEqual(['', GROUP])
      expect(get).toHaveBeenCalledTimes(2)
    })

    it('一次只改一校：直接用回應，不多讀一次', async () => {
      const initial = settings([{ campus_key: 'yihua', campus_name: '義華校', target_id: GROUP }, { campus_key: 'minghua', campus_name: '明華校', target_id: null }])
      const get = vi.spyOn(api, 'get').mockResolvedValue(initial as never)
      vi.spyOn(api, 'put').mockResolvedValue(settings([{ campus_key: 'yihua', campus_name: '義華校', target_id: GROUP }, { campus_key: 'minghua', campus_name: '明華校', target_id: GROUP }]) as never)
      const { wrapper } = await mountRouted(LineNotificationsView, '/line-notifications')
      wrapper.findAll('.target-row')[1]!.findComponent({ name: 'ElSelect' }).vm.$emit('change', GROUP)
      await flushPromises()
      expect(wrapper.findAll('.target-row').map((row) => row.findComponent({ name: 'ElSelect' }).props('modelValue'))).toEqual([GROUP, GROUP])
      expect(get).toHaveBeenCalledTimes(1)
    })
  })
})

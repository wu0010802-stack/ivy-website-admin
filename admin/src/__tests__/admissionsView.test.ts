import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import AdmissionsView from '../views/AdmissionsView.vue'
import RecordsTab from '../components/admissions/RecordsTab.vue'
import { routes } from '../router'
import { canSeeNavItem, NAV_GROUPS, navItem } from '../router/nav'
import { testUser } from './fixtures'
import { cleanup, mockGet, mountWith, options, pathsTo, VR_ID } from './admissionsTestKit'

// 統計分析 2026-10-16 抽成獨立的招生統計頁，相關測試在 admissionsStatsView.test.ts。

afterEach(cleanup)

// 2026-10-01（台北）＝115 學年上學期。
function freezeToday() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-01T09:00:00+08:00'))
}
// options 預設照常回資料（開關開啟）；漏斗看板與訪視明細讀不到資料就是空的。
const routesOn = {
  '/admin/admissions/options': options(),
  '/admin/admissions/records': [],
}
const tabTexts = (wrapper: VueWrapper) => wrapper.findAll('.el-tabs__item').map((tab) => tab.text().replace(/\s+/g, ''))

describe('側欄與路由', () => {
  it('「招生入學」在參觀預約組、參觀場次之後；總管理、分校管理、接待看得到，編輯與唯讀看不到', () => {
    const visits = NAV_GROUPS.find((group) => group.key === 'visits')!.items.map((item) => item.name)
    expect(visits.indexOf('admissions')).toBe(visits.indexOf('visit-calendar') + 1)
    const item = navItem('admissions')!
    expect(item).toMatchObject({ path: '/admissions', title: '招生入學', icon: 'PieChart' })
    for (const role of ['super_admin', 'campus_admin', 'reception'] as const) expect(canSeeNavItem(item, testUser(role))).toBe(true)
    for (const role of ['editor', 'readonly'] as const) expect(canSeeNavItem(item, testUser(role))).toBe(false)
    const children = routes.find((route) => route.path === '/')!.children!
    expect(children.find((route) => route.name === 'admissions')).toMatchObject({ path: 'admissions', meta: { title: '招生入學' } })
  })
})

describe('招生入學頁：篩選與分頁跟網址雙向同步（規格第 10 節）', () => {
  it('網址上的校區、學年、學期、分頁掛載時讀回來', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsView, { path: '/admissions?campus=renwu&sy=114&sem=2&tab=records' })
    expect(wrapper.find('.el-tabs__item.is-active').text()).toBe('訪視明細')
    expect(wrapper.findComponent(RecordsTab).props()).toMatchObject({ campusKey: 'renwu', schoolYear: 114, semester: 2 })
  })

  it('沒帶參數：第一個可見校區、目前學年、整學年、漏斗看板；改條件用 replace 寫回網址，不限學年寫成 sy=all', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions' })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    expect(wrapper.find('.el-tabs__item.is-active').text()).toBe('漏斗看板')
    const [, year, semester] = wrapper.findAllComponents({ name: 'ElSelect' })
    year!.vm.$emit('update:modelValue', undefined)
    semester!.vm.$emit('update:modelValue', 2)
    wrapper.findComponent({ name: 'ElTabs' }).vm.$emit('update:modelValue', 'records')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: 'all', sem: '2', tab: 'records' })
    expect(wrapper.findComponent(RecordsTab).props()).toMatchObject({ campusKey: 'yihua', schoolYear: null, semester: 2 })
  })

  it('網址被改（上一頁、從其他頁連進來）時畫面跟著換', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?tab=records' })
    await router.push('/admissions?campus=renwu&tab=records&sem=1')
    await flushPromises()
    expect(wrapper.findComponent(RecordsTab).props()).toMatchObject({ campusKey: 'renwu', semester: 1 })
  })

  it('F1：使用者主動換校會清掉 vr；從帶 campus＋vr 的網址進來時兩個都保留', async () => {
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: `/admissions?campus=yihua&tab=records&vr=${VR_ID}` })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records', vr: VR_ID })
    wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'renwu')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu', tab: 'records' })
  })

  it('F6a：民國月份只收三位數年份，99.09 被丟掉、115.09 保留', async () => {
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const bad = await mountWith(AdmissionsView, { path: '/admissions?tab=records&month=99.09' })
    expect(bad.router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records' })
    cleanup()
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const good = await mountWith(AdmissionsView, { path: '/admissions?tab=records&month=115.09' })
    expect(good.router.currentRoute.value.query).toMatchObject({ month: '115.09' })
  })

  it('看不到的校區、亂寫的學期與分頁一律退回預設', async () => {
    mockGet(routesOn)
    const user = testUser('campus_admin', { campus_keys: ['renwu'] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&sem=9&tab=hack', user })
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu' })
    expect(wrapper.find('.el-tabs__item.is-active').text()).toBe('漏斗看板')
  })

  it('名額規劃已拿掉：舊連結 tab=intake 退回漏斗看板，網址拿掉 tab，不讀名額', async () => {
    const get = mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=intake' })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    expect(wrapper.find('.el-tabs__item.is-active').text()).toBe('漏斗看板')
    expect(wrapper.text()).not.toContain('名額規劃')
    expect(pathsTo(get, '/admin/admissions/intake')).toEqual([])
  })

  it('統計分析已抽成招生統計頁：網址帶 tab=stats（看不到招生統計的人開舊連結）退回漏斗看板，子分頁的參數一起拿掉，不讀統計', async () => {
    const get = mockGet(routesOn)
    const user = testUser('campus_admin', { campus_keys: ['yihua'] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&sy=114&tab=stats&sub=journey&jp=180', user })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: '114' })
    expect(wrapper.find('.el-tabs__item.is-active').text()).toBe('漏斗看板')
    expect(wrapper.text()).not.toContain('統計分析')
    expect(pathsTo(get, '/admin/admissions/stats')).toEqual([])
    expect(pathsTo(get, '/admin/admissions/journey')).toEqual([])
  })
})

describe('官網預約分頁已拿掉（2026-10-05）', () => {
  it('分頁三個（待追蹤 2026-10-06 拿掉、統計分析 2026-10-16 抽成招生統計頁、2026-11-15 加編班與缺額）；舊連結 tab=arrivals 退回漏斗看板，網址拿掉 tab，不讀官網預約', async () => {
    const get = mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=arrivals' })
    expect(tabTexts(wrapper)).toEqual(['漏斗看板', '訪視明細', '編班與缺額Beta'])
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    expect(wrapper.find('.el-tabs__item.is-active').text()).toBe('漏斗看板')
    expect(pathsTo(get, '/admin/admissions/arrivals')).toEqual([])
  })

  it('沒有負責校區的帳號看到說明，不送任何招生請求', async () => {
    const get = mockGet({})
    const { wrapper } = await mountWith(AdmissionsView, { user: testUser('campus_admin', { campus_keys: [] }) })
    expect(wrapper.text()).toContain('你的帳號還沒有負責的校區')
    expect(pathsTo(get, '/admin/admissions')).toEqual([])
  })
})

describe('招生開關關閉（R1）', () => {
  it('options 回 404：顯示「招生入學尚未啟用」，沒有分頁，也沒有錯誤訊息', async () => {
    const { ApiError } = await import('../api/client')
    const get = mockGet({
      '/admin/admissions/options': () => { throw new ApiError(404, { code: 'NOT_FOUND' }) },
    })
    const { wrapper } = await mountWith(AdmissionsView)
    expect(wrapper.text()).toContain('招生入學尚未啟用')
    expect(wrapper.text()).toContain('開啟後這裡會出現漏斗看板與訪視明細。')
    expect(wrapper.findAll('.el-tabs__item')).toHaveLength(0)
    expect(pathsTo(get, '/admin/admissions/follow-ups')).toEqual([])
    expect(document.body.querySelector('.el-message')).toBeNull()
  })

  it('其他錯誤照常掛分頁', async () => {
    mockGet({
      '/admin/admissions/options': () => { throw new Error('boom') },
    })
    const { wrapper } = await mountWith(AdmissionsView)
    expect(wrapper.text()).not.toContain('招生入學尚未啟用')
    expect(wrapper.findAll('.el-tabs__item').length).toBeGreaterThan(0)
  })
})

describe('頁首學年選項與網址（X2a 1A）', () => {
  const yearLabels = (wrapper: VueWrapper) => {
    const select = wrapper.findAllComponents({ name: 'ElSelect' })[1]!
    return select.findAllComponents({ name: 'ElOption' }).map((option) => option.props('value'))
  }

  it('選項和新增／編輯表單一致：「所有入學學年」在最前面，再來目前學年 +3 到 −2；網址帶 sy=+3 能還原', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsView, { path: '/admissions?sy=118' })
    expect(yearLabels(wrapper)).toEqual(['all', 118, 117, 116, 115, 114, 113])
    const select = wrapper.findAllComponents({ name: 'ElSelect' })[1]!
    expect(select.props('modelValue')).toBe(118)
  })
})

describe('訪視明細的區域與退出原因篩選（統計的「查看明細」帶過來）', () => {
  it('(f) 手改成認不得的 area 不帶進明細、網址改回乾淨的', async () => {
    mockGet(routesOn)
    const bad = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=records&area=hack' })
    expect(bad.wrapper.findComponent(RecordsTab).props('area')).toBe('')
    expect(bad.router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records' })
  })

  // 一種網址一個測試：每次都要把整頁掛載一次，七種放在同一個測試裡，機器忙的時候會超過 5 秒上限。
  it.each(['三民區', '三民區/本揚里', 'no_village'])('(h) 訪視明細的 area 讀得回來並留在網址：%s', async (area) => {
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: `/admissions?campus=yihua&tab=records&area=${encodeURIComponent(area)}` })
    expect(wrapper.findComponent(RecordsTab).props('area')).toBe(area)
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records', area })
  })

  it.each(['a/b/c', '三民區/abc', '三民區/', '/本揚里'])('(h) 寫法不合的 area（多一層、里名不對、空段）被清掉：%s', async (area) => {
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: `/admissions?campus=yihua&tab=records&area=${encodeURIComponent(area)}` })
    expect(wrapper.findComponent(RecordsTab).props('area')).toBe('')
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records' })
  })

  it('(h2) 訪視明細按「不限區域」：網址拿掉 area、重讀的明細不再帶 district／village；按「不限這筆預約」只清 vr', async () => {
    const get = mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const { wrapper, router } = await mountWith(AdmissionsView, {
      path: `/admissions?campus=yihua&tab=records&area=${encodeURIComponent('三民區/本揚里')}&vr=${VR_ID}`,
    })
    const lastList = () => new URLSearchParams(pathsTo(get, '/admin/admissions/records?').at(-1)!.split('?')[1])
    expect(lastList().get('district')).toBe('三民區')
    expect(lastList().get('village')).toBe('本揚里')
    expect(router.currentRoute.value.query).toMatchObject({ area: '三民區/本揚里', vr: VR_ID })
    const clear = (label: string) => wrapper.findAll('.records__notice button').find((item) => item.text() === label)!
    await clear('不限區域').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.area).toBeUndefined()
    expect(router.currentRoute.value.query.vr).toBe(VR_ID)
    expect(wrapper.findComponent(RecordsTab).props('area')).toBe('')
    expect(lastList().has('district')).toBe(false)
    expect(lastList().has('village')).toBe(false)
    expect(lastList().get('visit_request_id')).toBe(VR_ID)
    await clear('不限這筆預約').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.vr).toBeUndefined()
    expect(lastList().has('visit_request_id')).toBe(false)
  })


  it('(i) area 只在訪視明細有意義：離開訪視明細就從網址拿掉；漏斗看板的網址帶 area 也被清掉', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=records&area=%E4%B8%89%E6%B0%91%E5%8D%80' })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records', area: '三民區' })
    wrapper.findComponent({ name: 'ElTabs' }).vm.$emit('update:modelValue', 'funnel')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    cleanup()
    mockGet(routesOn)
    const funnel = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&area=%E4%B8%89%E6%B0%91%E5%8D%80' })
    expect(funnel.router.currentRoute.value.query).toEqual({ campus: 'yihua' })
  })

  it('(i2) 訪視明細的 wr（退出原因）：八項與 unclassified 讀得回來；亂碼清掉；離開訪視明細拿掉；漏斗看板的網址帶 wr 也被清掉', async () => {
    for (const wr of ['費用考量', 'unclassified']) {
      mockGet(routesOn)
      const good = await mountWith(AdmissionsView, { path: `/admissions?campus=yihua&tab=records&wr=${encodeURIComponent(wr)}` })
      expect(good.wrapper.findComponent(RecordsTab).props('withdrawCategory')).toBe(wr)
      expect(good.router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records', wr })
      cleanup()
    }
    mockGet(routesOn)
    const bad = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=records&wr=hack' })
    expect(bad.wrapper.findComponent(RecordsTab).props('withdrawCategory')).toBe('')
    expect(bad.router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records' })
    cleanup()
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=records&wr=unclassified' })
    wrapper.findComponent({ name: 'ElTabs' }).vm.$emit('update:modelValue', 'funnel')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    cleanup()
    mockGet(routesOn)
    const funnel = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&wr=unclassified' })
    expect(funnel.router.currentRoute.value.query).toEqual({ campus: 'yihua' })
  })

  it('(i3) 招生進度連過來的 miss（待處理的）與 sy=all：讀得回來、留在網址；亂碼清掉；離開訪視明細拿掉 miss', async () => {
    const get = mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&sy=all&tab=records&miss=guide' })
    expect(wrapper.findComponent(RecordsTab).props()).toMatchObject({ missing: 'guide', schoolYear: null })
    const sent = new URLSearchParams(pathsTo(get, '/admin/admissions/records?').at(-1)!.split('?')[1])
    expect([sent.get('missing'), sent.has('target_school_year')]).toEqual(['guide', false])
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: 'all', tab: 'records', miss: 'guide' })
    wrapper.findComponent({ name: 'ElTabs' }).vm.$emit('update:modelValue', 'funnel')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: 'all' })
    cleanup()
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const bad = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=records&miss=phone' })
    expect(bad.wrapper.findComponent(RecordsTab).props('missing')).toBe('')
    expect(bad.router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records' })
  })

  it('(i4) 招生進度最上面的數字連過來的 recent（近 30 天的哪一種）：規則同 miss', async () => {
    const get = mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const { wrapper, router } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&sy=all&tab=records&recent=enrollments' })
    expect(wrapper.findComponent(RecordsTab).props()).toMatchObject({ recent: 'enrollments', schoolYear: null })
    expect(new URLSearchParams(pathsTo(get, '/admin/admissions/records?').at(-1)!.split('?')[1]).get('recent')).toBe('enrollments')
    wrapper.findComponent(RecordsTab).vm.$emit('update:recent', '')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: 'all', tab: 'records' })
    cleanup()
    mockGet({ ...routesOn, '/admin/admissions/records': [] })
    const bad = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&tab=records&recent=withdrawals' })
    expect(bad.router.currentRoute.value.query).toEqual({ campus: 'yihua', tab: 'records' })
  })
})

describe('頁首篩選的作用範圍與手機摘要', () => {
  it('手機：篩選收成一顆摘要鈕，點開才出現下拉', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    freezeToday()
    mockGet(routesOn)
    try {
      const { wrapper } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&sy=115' })
      const summary = wrapper.get('.admissions__summary')
      expect(summary.text()).toContain('義華・入學 115 學年・整學年')
      expect(summary.attributes('aria-expanded')).toBe('false')
      expect(wrapper.find('#admissions-filters').exists()).toBe(false)
      await summary.trigger('click')
      expect(summary.attributes('aria-expanded')).toBe('true')
      expect(wrapper.find('#admissions-filters').exists()).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('招生入學的分頁都依入學學年學期：兩個下拉不會停用', async () => {
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsView, { path: '/admissions?campus=yihua&sy=114&sem=2&tab=records' })
    const selects = ['入學學年', '入學學期'].map((label) => wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === label)!)
    // 2026-11-20 起篩選列沒有停用的狀態（招生統計改成不適用就不出現）：兩個下拉都在、都能用。
    expect(selects.map((item) => Boolean(item.props('disabled')))).toEqual([false, false])
    expect(wrapper.find('.admissions__scope-note').exists()).toBe(false)
  })
})

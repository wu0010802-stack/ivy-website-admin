// 招生統計（2026-10-16 業主裁定）：招生入學的「統計分析」分頁抽成獨立的側欄頁，只有總管理者看得到。
// 這裡測側欄與路由、舊連結轉址，以及頁面與 StatsTab 的接縫（原本在 admissionsView.test.ts 的統計部分搬過來）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type NavigationGuardWithThis } from 'vue-router'
import AdmissionsStatsView from '../views/AdmissionsStatsView.vue'
import StatsTab from '../components/admissions/StatsTab.vue'
// 靜態匯入讓 lazyComponent 的動態 import 直接命中快取（同 admissionsView.test.ts 的 RecordsTab）。
import '../components/admissions/JourneyTab.vue'
import '../components/admissions/ads/AdsTab.vue'
import '../components/admissions/area/AreaTab.vue'
import '../components/admissions/imports/ImportsTab.vue'
import '../components/admissions/potential/PotentialTab.vue'
import '../components/admissions/stats/ComparePane.vue'
import '../components/analytics/BookingStatsPane.vue'
import { STATS_SUBS } from '../admissions/useAdmissionsFilters'
import { authGuard, routes } from '../router'
import { canListNavItem, canOpenPath, canSeeNavItem, NAV_GROUPS, navItem, navItemMatchScore, normalizeSearch } from '../router/nav'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'
import { areaCompare, campusAdmin, cleanup, journeyData, mockGet, mountWith, options, pathsTo, potentialData, progressCampuses, progressData, queryOf, reception, superAdmin } from './admissionsTestKit'

// 區域分析自己讀五支資料，這裡只看它有沒有拿到條件。
vi.mock('../components/admissions/area/AreaTab.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    __esModule: true,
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
    __esModule: true,
    default: defineComponent({
      name: 'BookingStatsPane',
      props: ['campusKey', 'campusKeys', 'filter'],
      setup: () => () => h('div', { class: 'booking-stats-stub' }),
    }),
  }
})

afterEach(cleanup)

// 2026-10-01（台北）＝115 學年上學期。
function freezeToday() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-01T09:00:00+08:00'))
}
// options 預設照常回資料（開關開啟）；招生統計的讀取不在這裡驗，丟錯讓 StatsTab 停在錯誤狀態。
const routesOn = {
  '/admin/admissions/options': options(),
  '/admin/admissions/progress': progressData(),
  '/admin/admissions/progress/campuses': progressCampuses(),
  '/admin/admissions/no-deposit-records': { total: 0, page: 1, page_size: 50, summary: { high_potential_count: 0, overdue_followup_count: 0, cold_count: 0 }, states: { contact: 0, due: 0, never: 0, open: 0, dropped: 0, passed: 0 }, records: [] },
  '/admin/admissions/stats': () => {
    throw new Error('統計不在這支測試的範圍')
  },
}
const statsPath = (query = '') => `/admissions-stats${query ? `?${query}` : ''}`

describe('側欄與路由', () => {
  it('「招生統計」在參觀預約組、招生入學之後；只有總管理者看得到，招生開關關閉時不列出', () => {
    const visits = NAV_GROUPS.find((group) => group.key === 'visits')!.items.map((item) => item.name)
    expect(visits.indexOf('admissions-stats')).toBe(visits.indexOf('admissions') + 1)
    const item = navItem('admissions-stats')!
    expect(item).toMatchObject({ path: '/admissions-stats', title: '招生統計', icon: 'DataAnalysis', capability: 'admissions.stats', feature: 'admissions' })
    expect(canSeeNavItem(item, testUser('super_admin'))).toBe(true)
    for (const role of ['campus_admin', 'reception', 'editor', 'readonly'] as const) expect(canSeeNavItem(item, testUser(role))).toBe(false)
    expect(canListNavItem(item, superAdmin(), { admissions: true })).toBe(true)
    expect(canListNavItem(item, superAdmin(), { admissions: false })).toBe(false)
    expect(canOpenPath('/admissions-stats?sub=area', campusAdmin())).toBe(false)
    expect(canOpenPath('/admissions-stats?sub=area', superAdmin())).toBe(true)
    const children = routes.find((route) => route.path === '/')!.children!
    expect(children.find((route) => route.name === 'admissions-stats')).toMatchObject({
      path: 'admissions-stats', meta: { title: '招生統計', capability: 'admissions.stats' },
    })
  })

  it('側欄搜尋：統計的說法找到招生統計，不再找到招生入學；漏斗、預繳仍是招生入學', () => {
    const stats = navItem('admissions-stats')!
    const admissions = navItem('admissions')!
    for (const word of ['五校比較', '班別', '預約統計', '到場率', '區域分析', '統計分析', '離目標', '每月統計']) {
      expect(navItemMatchScore(stats, normalizeSearch(word)), word).toBeGreaterThan(0)
      expect(navItemMatchScore(admissions, normalizeSearch(word)), word).toBe(0)
    }
    // 「招生進度」和「招生入學」有兩個字一樣：招生統計要排在前面。
    expect(navItemMatchScore(stats, normalizeSearch('招生進度'))).toBeGreaterThan(navItemMatchScore(admissions, normalizeSearch('招生進度')))
    for (const word of ['漏斗', '預繳', '訪視明細']) expect(navItemMatchScore(admissions, normalizeSearch(word)), word).toBeGreaterThan(0)
  })

  it('直接開網址：非總管理者被導回起始頁並帶 denied，總管理者進得去', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    const target = router.resolve('/admissions-stats?campus=yihua&sub=area')
    setActivePinia(createPinia())
    for (const user of [campusAdmin(), reception()]) {
      useAuthStore().user = user
      expect(await authGuard(target as never)).toEqual({ path: '/', query: { denied: 'admissions-stats' } })
    }
    useAuthStore().user = superAdmin()
    expect(await authGuard(target as never)).toBe(true)
  })
})

describe('舊連結 /admissions?tab=stats', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  const record = routes.find((route) => route.path === '/')!.children!.find((route) => route.name === 'admissions')!
  const enter = (path: string) => (record.beforeEnter as NavigationGuardWithThis<undefined>).call(undefined, router.resolve(path) as never, router.resolve('/') as never, () => {})

  it('總管理者：轉到招生統計，校區、學年學期、子分頁與預約全程的條件都帶過去，tab 拿掉', () => {
    setActivePinia(createPinia())
    useAuthStore().user = superAdmin()
    expect(enter('/admissions?campus=renwu&sy=114&sem=2&tab=stats&sub=journey&jp=180')).toEqual({
      path: '/admissions-stats', query: { campus: 'renwu', sy: '114', sem: '2', sub: 'journey', jp: '180' }, replace: true,
    })
    expect(enter('/admissions?campus=yihua&tab=records')).toBe(true)
    expect(enter('/admissions')).toBe(true)
  })

  it('看不到招生統計的人照常進招生入學（tab=stats 在那裡退回漏斗看板）', () => {
    setActivePinia(createPinia())
    for (const user of [campusAdmin(), reception()]) {
      useAuthStore().user = user
      expect(enter('/admissions?campus=yihua&tab=stats&sub=area')).toBe(true)
    }
  })

  it('系統狀態「看區域分析」直接連招生統計的區域分析', async () => {
    const { itemLink } = await import('../utils/systemStatusFormat')
    const link = itemLink({ key: 'income', label: '', level: 'attention', detail: {} } as never, 'datasets')
    expect(link).toEqual({ to: '/admissions-stats?sub=area', label: '看區域分析' })
  })
})

describe('招生統計頁：篩選與子分頁跟網址雙向同步', () => {
  it('網址上的校區、學年、學期讀回來；StatsTab 拿到頁首的條件與看得到的校區（決定有沒有五校比較）', async () => {
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=renwu&sy=114&sem=2') })
    expect(wrapper.findComponent(StatsTab).props()).toEqual({
      campusKey: 'renwu', schoolYear: 114, semester: 2, sub: 'progress', campusKeys: ['yihua', 'minghua', 'chongde', 'international', 'renwu'],
      noDepositTab: 'contact', referenceMonth: '', booking: { period: 'all', from: '', to: '' },
      journey: { period: '90', from: '', to: '', source: 'all' },
      areaView: { map: null, village: '', table: 'village', year: null }, arrival: 0,
    })
    expect(wrapper.findAll('.admissions__tabs')).toHaveLength(0)
  })

  it('沒帶參數：第一個可見校區、招生進度、所有入學學年（2026-12-23）；改條件用 replace 寫回網址，沒有 tab', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath() })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    expect(wrapper.findComponent(StatsTab).props()).toMatchObject({ campusKey: 'yihua', schoolYear: null, semester: null, sub: 'progress' })
    await router.push(statsPath('campus=yihua&sub=class'))
    await flushPromises()
    const push = vi.spyOn(router, 'push')
    const [, year, semester] = wrapper.findAllComponents({ name: 'ElSelect' })
    // 沒選學年寫的是「所有入學學年」，不是空白；選了學年就把數字寫進網址（這一頁的預設是全部）。
    expect(year!.props('modelValue')).toBe('all')
    expect(year!.text()).toContain('所有入學學年')
    year!.vm.$emit('update:modelValue', 115)
    semester!.vm.$emit('update:modelValue', 2)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'class', sy: '115', sem: '2' })
    expect(wrapper.findComponent(StatsTab).props()).toMatchObject({ campusKey: 'yihua', schoolYear: 115, semester: 2 })
    wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'renwu')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu', sub: 'class', sy: '115', sem: '2' })
    year!.vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu', sub: 'class', sem: '2' })
    expect(push).not.toHaveBeenCalled()
  })

  it('舊連結的 sy=all 照樣是所有學年，寫回網址時拿掉（預設值不寫）', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=class&sy=all') })
    expect(wrapper.findComponent(StatsTab).props('schoolYear')).toBeNull()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'class' })
  })

  it('網址被改（上一頁、從其他頁連進來）時畫面跟著換', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath() })
    await router.push(statsPath('campus=renwu&sem=1&sub=source'))
    await flushPromises()
    expect(wrapper.findComponent(StatsTab).props()).toMatchObject({ campusKey: 'renwu', semester: 1, sub: 'source' })
  })

  it('招生入學的參數（tab、vr、month、area、wr）出現在網址上一律拿掉', async () => {
    mockGet(routesOn)
    const { router } = await mountWith(AdmissionsStatsView, {
      path: statsPath('campus=yihua&tab=records&vr=11111111-2222-4333-8444-555555555555&month=115.09&area=%E4%B8%89%E6%B0%91%E5%8D%80&wr=unclassified&sub=nodeposit'),
    })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'nodeposit' })
  })

  it('options 回 404：顯示「招生入學尚未啟用」，不掛統計、不讀統計', async () => {
    const { ApiError } = await import('../api/client')
    const get = mockGet({
      '/admin/admissions/options': () => { throw new ApiError(404, { code: 'NOT_FOUND' }) },
    })
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath() })
    expect(wrapper.text()).toContain('招生入學尚未啟用')
    expect(wrapper.text()).toContain('開啟後這裡會出現招生與參觀預約的統計。')
    expect(wrapper.findComponent(StatsTab).exists()).toBe(false)
    expect(pathsTo(get, '/admin/admissions/stats')).toEqual([])
  })
})

describe('「查看明細」到招生入學的訪視明細', () => {
  it('警示或行動入口要看某月明細：push 到招生入學、帶校區學年學期與 month', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sem=1&sub=nodeposit') })
    const push = vi.spyOn(router, 'push')
    wrapper.findComponent(StatsTab).vm.$emit('open-records', { month: '115.09' })
    await flushPromises()
    expect(push).toHaveBeenCalledWith({ path: '/admissions', query: { campus: 'yihua', sy: '114', sem: '1', tab: 'records', month: '115.09' } })
  })

  it('區域分析帶 area、退出原因分佈帶 wr；子分頁與預約全程的條件不帶過去', async () => {
    mockGet({ ...routesOn, '/admin/admissions/journey': journeyData() })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=area') })
    wrapper.findComponent(StatsTab).vm.$emit('open-records', { area: '三民區/本揚里' })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/admissions')
    // 兩頁的預設學年不同：到招生入學一定寫出 sy，筆數才和剛才看的一樣。
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: 'all', tab: 'records', area: '三民區/本揚里' })
    cleanup()
    mockGet(routesOn)
    const withdraw = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=nodeposit') })
    withdraw.wrapper.findComponent(StatsTab).vm.$emit('open-records', { withdraw: 'unclassified' })
    await flushPromises()
    expect(withdraw.router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: 'all', tab: 'records', wr: 'unclassified' })
  })

  it('上一頁回到離開時的子分頁；不在招生統計時不理會網址（招生入學的 tab 不會被讀成統計的條件）', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=nodeposit') })
    const replace = vi.spyOn(router, 'replace')
    wrapper.findComponent(StatsTab).vm.$emit('open-records', { month: '115.09' })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/admissions')
    expect(replace).not.toHaveBeenCalled()
    router.back()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/admissions-stats')
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'nodeposit' })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('nodeposit')
  })
})

describe('子分頁寫進網址（X2a 3A）', () => {
  it('(a) 網址 sub=nodeposit 掛載：子分頁是未預繳與退出原因', async () => {
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=nodeposit') })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('nodeposit')
  })

  it('(b) 切子分頁用 replace 寫 sub；切回招生進度不帶 sub，每月統計（原本的總覽）要寫', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua') })
    const push = vi.spyOn(router, 'push')
    const replace = vi.spyOn(router, 'replace')
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({ query: { campus: 'yihua', sub: 'source' } })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('source')
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'overview')
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({ query: { campus: 'yihua', sub: 'overview' } })
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'progress')
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({ query: { campus: 'yihua' } })
    expect(push).not.toHaveBeenCalled()
  })

  it('從警示、行動入口跳到另一個子分頁用 push：看完名單按上一頁回到剛才那一頁，不是離開招生統計', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=overview') })
    const push = vi.spyOn(router, 'push')
    const tab = wrapper.findComponent(StatsTab)
    tab.vm.$emit('jump', { sub: 'nodeposit', noDepositTab: 'open' })
    // 先推網址、畫面再換：離開那一刻的捲動位置才記得到（反過來會記成 0）。
    expect(tab.props('sub')).toBe('overview')
    await flushPromises()
    expect(tab.props()).toMatchObject({ sub: 'nodeposit', noDepositTab: 'open' })
    expect(push).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'nodeposit', nd: 'open' })
    // 只有那一次：之後改條件照舊用 replace。
    tab.vm.$emit('update:noDepositTab', 'dropped')
    await flushPromises()
    expect(push).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'nodeposit', nd: 'dropped' })
    router.back()
    await flushPromises()
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('overview')
  })

  it('nd（未預繳的哪一種）、rm（參考月份）、bp／bf／bt（預約成效的期間）讀得回來；離開那一頁或值不對就拿掉', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=nodeposit&nd=passed') })
    const tab = () => wrapper.findComponent(StatsTab)
    expect(tab().props('noDepositTab')).toBe('passed')
    tab().vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'source' })
    expect(tab().props('noDepositTab')).toBe('contact')

    await router.push(statsPath('campus=yihua&sub=overview&rm=115.08'))
    await flushPromises()
    expect(tab().props('referenceMonth')).toBe('115.08')
    // 換校區：另一校不一定有那個月，回到最新。
    wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'renwu')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu', sub: 'overview' })
    expect(tab().props('referenceMonth')).toBe('')

    await router.push(statsPath('campus=renwu&sub=booking&bp=custom&bf=2026-07-01&bt=2026-09-30'))
    await flushPromises()
    expect(tab().props('booking')).toEqual({ period: 'custom', from: '2026-07-01', to: '2026-09-30' })
    tab().vm.$emit('update:booking', { period: '30', from: '', to: '' })
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu', sub: 'booking', bp: '30' })

    await router.push(statsPath('campus=yihua&sub=nodeposit&nd=hack&rm=115.13&bp=30'))
    await flushPromises()
    expect(tab().props()).toMatchObject({ noDepositTab: 'contact', referenceMonth: '' })
    // 不在預約成效：期間不寫進網址，但不去動它（那一頁還掛著，換成預設會在背景白讀一輪）；從連結再進來照網址。
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'nodeposit' })
    expect(tab().props('booking')).toEqual({ period: '30', from: '', to: '' })
    await router.push(statsPath('campus=yihua&sub=booking&bp=custom&bf=2026-13-45&bt=2026-02-30'))
    await flushPromises()
    expect(tab().props('booking')).toEqual({ period: 'all', from: '', to: '' })
  })

  it('(d) 不合法的 sub 與只有一校時的 sub=compare 退回招生進度', async () => {
    mockGet(routesOn)
    const bad = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=hack') })
    expect(bad.wrapper.findComponent(StatsTab).props('sub')).toBe('progress')
    expect(bad.router.currentRoute.value.query).toEqual({ campus: 'yihua' })
    cleanup()
    // 招生統計只開給總管理者（五校）；五校比較只有一校時不出現是 StatsTab 自己的規則，這裡仍守住。
    mockGet(routesOn)
    const single = testUser('campus_admin', { campus_keys: ['renwu'] })
    const compare = await mountWith(AdmissionsStatsView, { path: statsPath('campus=renwu&sub=compare'), user: single })
    expect(compare.wrapper.findComponent(StatsTab).props('sub')).toBe('progress')
    expect(compare.router.currentRoute.value.query).toEqual({ campus: 'renwu' })
  })

  it('(g) 區域分析排在接待之後、未預繳之前；sub=area 跟其他子分頁一樣用 replace 寫進網址', async () => {
    expect(STATS_SUBS).toEqual(['progress', 'overview', 'class', 'source', 'staff', 'area', 'nodeposit', 'compare', 'booking', 'journey', 'potential', 'imports', 'ads'])
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua') })
    const replace = vi.spyOn(router, 'replace')
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'area')
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({ query: { campus: 'yihua', sub: 'area' } })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('area')
  })

  // 預約全程（2026-10-15）：jp／jf／jt／js 只在 sub=journey 有意義。
  it('(j) sub=journey 的期間與來源讀得回來、改了寫回網址；換到別的子分頁拿掉', async () => {
    freezeToday()
    mockGet({ ...routesOn, '/admin/admissions/journey': journeyData() })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=journey&jp=180&js=web') })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('journey')
    expect(wrapper.findComponent(StatsTab).props('journey')).toEqual({ period: '180', from: '', to: '', source: 'web' })
    const replace = vi.spyOn(router, 'replace')
    wrapper.findComponent(StatsTab).vm.$emit('update:journey', { period: 'custom', from: '2026-07-01', to: '2026-09-30', source: 'assisted' })
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({
      query: { campus: 'yihua', sub: 'journey', jp: 'custom', jf: '2026-07-01', jt: '2026-09-30', js: 'assisted' },
    })
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'source' })
  })

  it('(k) 別的子分頁網址上多出來的 jp／js 被忽略，也不寫回', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=source&jp=365&js=web') })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('source')
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'source' })
  })

  it('(l) 看過預約全程後換子分頁：預約全程不在背景重讀', async () => {
    freezeToday()
    const get = mockGet({ ...routesOn, '/admin/admissions/journey': journeyData() })
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=journey') })
    expect(pathsTo(get, '/admin/admissions/journey')).toHaveLength(1)
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'overview')
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/journey')).toHaveLength(1)
  })

  it('(m) 預約全程選了非預設期間後換子分頁：重設篩選不在背景重讀；回來才用預設篩選讀一次', async () => {
    freezeToday()
    const get = mockGet({ ...routesOn, '/admin/admissions/journey': journeyData() })
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=journey&jp=365&js=web') })
    expect(pathsTo(get, '/admin/admissions/journey')).toHaveLength(1)
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/journey')).toHaveLength(1)
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'journey')
    await flushPromises()
    const paths = pathsTo(get, '/admin/admissions/journey')
    expect(paths).toHaveLength(2)
    expect(Object.fromEntries(queryOf(paths[1]!))).toMatchObject({ source: 'all', from: '2026-07-04', to: '2026-10-01' })
  })

  it('五校周邊環境點校區名：切到那一校的區域分析（campus、sub=area 寫進網址）', async () => {
    mockGet({ ...routesOn, '/admin/admissions/compare': { as_of: '2026-10-01T04:00:00Z', school_year: 115, semester: 1, seat_semester: 1, rows: [] }, '/admin/admissions/area/compare': areaCompare() })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sub=compare') })
    const push = vi.spyOn(router, 'push')
    wrapper.findComponent(StatsTab).vm.$emit('open-area', 'minghua')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'minghua', sub: 'area' })
    expect(wrapper.findComponent(StatsTab).props()).toMatchObject({ sub: 'area', campusKey: 'minghua' })
    // 加一筆瀏覽歷程：按上一頁回到五校比較。
    expect(push).toHaveBeenCalledTimes(1)
  })

  // 區域分析工作台（2026-10-16）：map／village／table 只在 sub=area 有意義，寫法見 admissions/areaView.ts。
  it('(m) sub=area 的 map／village／table 讀得回來；StatsTab 改了用 replace 寫回；換子分頁拿掉', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, {
      path: statsPath('campus=yihua&sub=area&map=trend&village=64000050015&table=school'),
    })
    expect(wrapper.findComponent(StatsTab).props('areaView')).toEqual({ map: 'trend', village: '64000050015', table: 'school', year: null })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'area', map: 'trend', village: '64000050015', table: 'school' })
    const replace = vi.spyOn(router, 'replace')
    const push = vi.spyOn(router, 'push')
    wrapper.findComponent(StatsTab).vm.$emit('update:areaView', { map: 'peers', village: '', table: 'village', year: null })
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({ query: { campus: 'yihua', sub: 'area', map: 'peers' } })
    expect(wrapper.findComponent(StatsTab).props('areaView')).toEqual({ map: 'peers', village: '', table: 'village', year: null })
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'source' })
    expect(wrapper.findComponent(StatsTab).props('areaView')).toEqual({ map: null, village: '', table: 'village', year: null })
    expect(push).not.toHaveBeenCalled()
  })

  it('(n) 換校區、學年或學期：village 清掉，map 與 table 保留；網址讀回來的 village 不清', async () => {
    freezeToday()
    mockGet(routesOn)
    const areaUrl = statsPath('campus=yihua&sub=area&map=trend&table=fees&village=64000050015')
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: areaUrl })
    const replace = vi.spyOn(router, 'replace')
    const tab = () => wrapper.findComponent(StatsTab)
    const selected = () => tab().props('areaView')
    // 初次掛載讀到的 village 不會被清（換校區的清除只管畫面上的變更）
    expect(selected()).toEqual({ map: 'trend', village: '64000050015', table: 'fees', year: null })

    wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'renwu')
    await flushPromises()
    expect(replace).toHaveBeenLastCalledWith({ query: { campus: 'renwu', sub: 'area', map: 'trend', table: 'fees' } })
    expect(router.currentRoute.value.query).toEqual({ campus: 'renwu', sub: 'area', map: 'trend', table: 'fees' })
    expect(selected()).toEqual({ map: 'trend', village: '', table: 'fees', year: null })

    // 網址被改（上一頁、連結）帶著 village 回來：照讀，換校區也不會被清掉
    await router.push(areaUrl)
    await flushPromises()
    expect(tab().props('campusKey')).toBe('yihua')
    expect(selected()).toEqual({ map: 'trend', village: '64000050015', table: 'fees', year: null })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'area', map: 'trend', table: 'fees', village: '64000050015' })

    // 學年、學期同樣
    const [, year, semester] = wrapper.findAllComponents({ name: 'ElSelect' })
    year!.vm.$emit('update:modelValue', 114)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'area', map: 'trend', table: 'fees', sy: '114' })
    expect(selected()).toEqual({ map: 'trend', village: '', table: 'fees', year: null })
    await router.push(`${areaUrl}&sy=114`)
    await flushPromises()
    expect(selected()).toMatchObject({ village: '64000050015' })
    semester!.vm.$emit('update:modelValue', 2)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'area', map: 'trend', table: 'fees', sy: '114', sem: '2' })
    expect(selected()).toEqual({ map: 'trend', village: '', table: 'fees', year: null })
  })

  it('(o) 別的子分頁網址上多出來的 map／village／table 被忽略，也不寫回', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, {
      path: statsPath('campus=yihua&sub=source&map=trend&village=64000050015&table=school'),
    })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('source')
    expect(wrapper.findComponent(StatsTab).props('areaView')).toEqual({ map: null, village: '', table: 'village', year: null })
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sub: 'source' })
  })
})

describe('頁首篩選的作用範圍與手機摘要', () => {
  // 用不到的條件整個不出現（不是停用）：找不到就是 undefined。
  const has = (wrapper: Awaited<ReturnType<typeof mountWith>>['wrapper'], label: string) =>
    wrapper.findAllComponents({ name: 'ElSelect' }).some((item) => item.props('ariaLabel') === label)
  const shown = (wrapper: Awaited<ReturnType<typeof mountWith>>['wrapper']) => ({
    campus: wrapper.findComponent({ name: 'CampusSelect' }).exists(),
    year: has(wrapper, '入學學年'),
    semester: has(wrapper, '入學學期'),
  })

  it('參觀預約不分入學學年學期：學年學期兩個下拉整個不出現（沒有「不分」那句），校區還在；值保留，切回總覽回來', async () => {
    freezeToday()
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sem=2&sub=booking') })
    expect(shown(wrapper)).toEqual({ campus: true, year: false, semester: false })
    expect(wrapper.find('.admissions__scope-note').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('這個分頁不分入學學年學期')
    expect(wrapper.findComponent({ name: 'BookingStatsPane' }).props()).toMatchObject({ campusKey: 'yihua' })
    expect(router.currentRoute.value.query).toMatchObject({ sy: '114', sem: '2', sub: 'booking' })

    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'overview')
    await flushPromises()
    expect(shown(wrapper)).toEqual({ campus: true, year: true, semester: true })
    expect(wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === '入學學年')!.props('modelValue')).toBe(114)
    expect(router.currentRoute.value.query).toMatchObject({ sy: '114', sem: '2' })
  })

  it('預約全程同樣不分入學學年學期：兩個下拉不出現；切到別的子分頁回來', async () => {
    freezeToday()
    mockGet({ ...routesOn, '/admin/admissions/journey': journeyData() })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sem=2&sub=journey') })
    expect(shown(wrapper)).toEqual({ campus: true, year: false, semester: false })
    expect(wrapper.find('section[aria-label="預約全程"]').exists()).toBe(true)

    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(shown(wrapper)).toEqual({ campus: true, year: true, semester: true })
    expect(router.currentRoute.value.query).toMatchObject({ sy: '114', sem: '2', sub: 'source' })
  })

  // 招生潛力與市佔率（2026-10-20）：讀自己的 API，看所有學年；子分頁名 potential 只在網址的 sub 出現，沒有別的參數。
  it('招生潛力與市佔率不分入學學年學期：兩個下拉不出現；自己讀 /potential、不等招生統計；切到別的子分頁回來', async () => {
    freezeToday()
    const get = mockGet({ ...routesOn, '/admin/admissions/potential': potentialData() })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sem=2&sub=potential') })
    expect(wrapper.findComponent(StatsTab).props('sub')).toBe('potential')
    expect(shown(wrapper)).toEqual({ campus: true, year: false, semester: false })
    expect(wrapper.find('section[aria-label="招生潛力與市佔率"]').exists()).toBe(true)
    expect(wrapper.get('.potential-card__value').text()).toBe('1.93%')
    expect(pathsTo(get, '/admin/admissions/potential')).toHaveLength(1)
    expect(router.currentRoute.value.query).toEqual({ campus: 'yihua', sy: '114', sem: '2', sub: 'potential' })

    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'source')
    await flushPromises()
    expect(shown(wrapper)).toEqual({ campus: true, year: true, semester: true })
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'potential')
    await flushPromises()
    expect(pathsTo(get, '/admin/admissions/potential')).toHaveLength(1)
  })

  it('資料匯入也不分入學學年學期：學年學期不出現、校區在', async () => {
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sub=imports') })
    expect(shown(wrapper)).toEqual({ campus: true, year: false, semester: false })
  })

  it('各分頁看得到哪些條件：校區＋學年學期（招生轉換、區域分析）、只有學年學期（五校比較）、只有校區（預約、潛力）、都沒有（廣告成效）', async () => {
    freezeToday()
    mockGet({
      ...routesOn,
      '/admin/admissions/journey': journeyData(),
      '/admin/admissions/potential': potentialData(),
      '/admin/admissions/compare': { as_of: '2026-10-01T04:00:00Z', school_year: 114, semester: 2, seat_semester: 2, rows: [] },
      '/admin/admissions/area/compare': areaCompare(),
      '/admin/admissions/imports/status': { enrolled: null, history: null },
      '/admin/admissions/ad-roi': {
        as_of: '2026-10-01T10:00:00+08:00', touch: 'last', months: ['2026-10'],
        google: { configured: false, error: null, currency: null, time_zone: null, fetched_at: null, campaigns: [] },
        rows: [], pending: { upcoming: 0, awaiting_attendance: 0, considering: 0 }, by_campus: [],
      },
      '/admin/admissions/ad-spend': { entries: [] },
    })
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sem=2') })
    const expected: Record<string, { campus: boolean; year: boolean; semester: boolean }> = {
      progress: { campus: true, year: false, semester: false },
      overview: { campus: true, year: true, semester: true },
      class: { campus: true, year: true, semester: true },
      source: { campus: true, year: true, semester: true },
      staff: { campus: true, year: true, semester: true },
      nodeposit: { campus: true, year: true, semester: true },
      area: { campus: true, year: true, semester: true },
      compare: { campus: false, year: true, semester: true },
      booking: { campus: true, year: false, semester: false },
      journey: { campus: true, year: false, semester: false },
      potential: { campus: true, year: false, semester: false },
      imports: { campus: true, year: false, semester: false },
      ads: { campus: false, year: false, semester: false },
    }
    for (const [sub, want] of Object.entries(expected)) {
      wrapper.findComponent(StatsTab).vm.$emit('update:sub', sub)
      await flushPromises()
      expect(shown(wrapper), sub).toEqual(want)
    }
  })

  it('不顯示的條件值仍保留：booking 看不到學年學期、compare 看不到校區，切回去網址與畫面都還是原本的值', async () => {
    freezeToday()
    mockGet({ ...routesOn, '/admin/admissions/compare': { as_of: '2026-10-01T04:00:00Z', school_year: 114, semester: 2, seat_semester: 2, rows: [] }, '/admin/admissions/area/compare': areaCompare() })
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=renwu&sy=114&sem=2&sub=compare') })
    expect(wrapper.findComponent(StatsTab).props()).toMatchObject({ campusKey: 'renwu', schoolYear: 114, semester: 2 })
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'booking')
    await flushPromises()
    expect(wrapper.findComponent(StatsTab).props()).toMatchObject({ campusKey: 'renwu', schoolYear: 114, semester: 2 })
    expect(router.currentRoute.value.query).toMatchObject({ campus: 'renwu', sy: '114', sem: '2', sub: 'booking' })
    wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'staff')
    await flushPromises()
    expect(wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === '入學學期')!.props('modelValue')).toBe(2)
  })

  it('頁首沒有說明句；條件列放在 StatsTab 的導覽列裡（#filters）', async () => {
    mockGet(routesOn)
    const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua') })
    expect(wrapper.find('.page-header').exists()).toBe(false)
    expect(wrapper.get('.stats-nav__filters').find('#admissions-filters').exists()).toBe(true)
    expect(wrapper.get('#admissions-filters').classes()).toContain('admissions__filters--compact')
  })

  it('「查看」未預繳的一筆：open 帶進訪視明細的網址', async () => {
    mockGet(routesOn)
    const { wrapper, router } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua&sy=114&sem=1&sub=nodeposit') })
    wrapper.findComponent(StatsTab).vm.$emit('open-records', { month: '115.09', open: '11111111-0000-4000-8000-000000000001' })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/admissions')
    expect(router.currentRoute.value.query).toEqual({
      campus: 'yihua', sy: '114', sem: '1', tab: 'records', month: '115.09', open: '11111111-0000-4000-8000-000000000001',
    })
  })

  it('手機：只有校區一個條件的分頁（招生進度、預約成效）直接放選單；要選學年的才收成一顆摘要', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    freezeToday()
    mockGet(routesOn)
    try {
      const { wrapper } = await mountWith(AdmissionsStatsView, { path: statsPath('campus=yihua') })
      expect(wrapper.find('.admissions__summary').exists()).toBe(false)
      expect(shown(wrapper)).toEqual({ campus: true, year: false, semester: false })
      wrapper.findComponent(StatsTab).vm.$emit('update:sub', 'overview')
      await flushPromises()
      expect(wrapper.get('.admissions__summary-text').text()).toBe('義華・所有入學學年')
      expect(shown(wrapper)).toEqual({ campus: false, year: false, semester: false })
      await wrapper.get('.admissions__summary').trigger('click')
      wrapper.findAllComponents({ name: 'ElSelect' }).find((item) => item.props('ariaLabel') === '入學學年')!.vm.$emit('update:modelValue', 115)
      await flushPromises()
      expect(wrapper.get('.admissions__summary-text').text()).toBe('義華・入學 115 學年・整學年')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

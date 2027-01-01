import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { api } from '../api/client'
import OverviewPanel from '../components/analytics/OverviewPanel.vue'
import NotFoundPanel from '../components/analytics/NotFoundPanel.vue'
import SiteSummary from '../components/analytics/SiteSummary.vue'
import { provideAnalyticsRequests } from '../components/analytics/requests'
import { ANALYTICS_SECTIONS, ANALYTICS_TABS } from '../components/analytics/filters'
import {
  afterHoursShare, bookingsPerHundred, campusRows, improvements, periodPhrase, topSources, totalBookings, trendText, uncodedPosts, visitTrend,
  type OverviewFacts,
} from '../components/analytics/overview'
import { useAuthStore } from '../stores/auth'
import {
  DAILY, analyticsReply, contactHours, engagementSummary, notFoundSummary, trafficSummary, vital, type AnalyticsReplies,
} from './analyticsFixtures'
import { testUser } from './fixtures'

// 成效統計「總覽」（2026-12-23）：最近好不好 → 有沒有要處理的 → 從哪裡來、哪一校。
const wrappers: VueWrapper[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-23T04:05:00Z'))
})
afterEach(() => {
  while (wrappers.length) wrappers.pop()!.unmount()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const TODAY = '2026-12-23'

describe('總覽的算法', () => {
  it('紀錄滿所選天數寫「近 N 天」；還不滿就寫從哪天開始，不把 41 天寫成 90 天', () => {
    expect(periodPhrase({ days: 28, since: '2026-11-26', until: TODAY })).toBe('近 28 天')
    expect(periodPhrase({ days: 90, since: '2026-11-13', until: TODAY })).toBe('11/13 以來')
  })

  it('造訪和誰比：有完整的上一期比上一期；沒有就比最近一週和前一週（今天還沒過完不算）', () => {
    const previous = { visits: 0, sessions: 160, booked_sessions: 0, booked_rate: null, median_session_ms: 0, pages_per_session: null, bookings: 3 }
    expect(trendText(visitTrend(engagementSummary({ previous }), TODAY)!)).toBe('造訪比前 28 天多 25%')
    // 到昨天為止的 7 天是 91 次，再前 7 天 35 次；今天的 9 次不算進任何一週。
    expect(visitTrend(engagementSummary(), TODAY)).toEqual({ subject: '最近一週的造訪', base: '前一週', current: 91, previous: 35 })
  })

  it('次數太少或天數不夠就不比；差不到 5% 寫「差不多」', () => {
    expect(visitTrend(engagementSummary({ daily: DAILY.slice(-10) }), TODAY)).toBeNull()
    expect(visitTrend(engagementSummary({ daily: DAILY.map((item) => ({ ...item, sessions: 1 })) }), TODAY)).toBeNull()
    const trend = { subject: '造訪', base: '前 7 天', previous: 100 }
    expect(trendText({ ...trend, current: 104 })).toBe('造訪和前 7 天差不多')
    expect(trendText({ ...trend, current: 95 })).toBe('造訪比前 7 天少 5%')
  })

  it('線上預約是看得到的校區合計；一校都看不到是 null，不是 0', () => {
    expect(totalBookings(engagementSummary())).toBe(8)
    expect(totalBookings({ campuses: engagementSummary().campuses.map((row) => ({ ...row, bookings: null })) })).toBeNull()
    expect([bookingsPerHundred(8, 200), bookingsPerHundred(1, 400), bookingsPerHundred(0, 200), bookingsPerHundred(3, 0)])
      .toEqual(['每 100 次造訪約 4 筆', '每 100 次造訪不到 1 筆', '', ''])
  })

  it('來源由多到少列六個，其餘合成一列；只多一個就直接寫名字', () => {
    const rows = topSources(engagementSummary())
    expect(rows.map((row) => [row.name, row.sessions, row.booked])).toEqual([['直接進站', 100, 4], ['搜尋引擎', 60, 3], ['Facebook', 40, 0]])
    expect(rows[0]!.share).toBe(0.5)
    const many = ['direct', 'search', 'facebook', 'instagram', 'line', 'ads', 'ai', 'referral'].map((source, index) => ({ source, sessions: 40 - index, booked_sessions: 1, booked_rate: 0, phone_sessions: 0, line_sessions: 0 }))
    const top = topSources({ sources: many, totals: engagementSummary().totals })
    expect(top).toHaveLength(7)
    expect(top.at(-1)).toMatchObject({ key: 'rest', name: '其他 2 種', sessions: 34 + 33, booked: 2 })
    expect(topSources({ sources: many.slice(0, 7), totals: engagementSummary().totals }).at(-1)!.key).toBe('ai')
  })

  it('各校：沒有人看到場次的那一校寫「沒有開放場次」，不寫成沒人要約的 0', () => {
    const rows = campusRows(engagementSummary(), contactHours())
    expect(rows.map((row) => [row.label, row.visits, row.bookings, row.notOffered, row.contacts])).toEqual([
      ['義華校', 50, 8, false, 30],
      ['國際校', 12, 0, true, 10],
      // 看到過場次、只是沒人約：就是 0。
      ['仁武校', 8, 0, false, 0],
    ])
    expect(campusRows(engagementSummary(), null).map((row) => row.contacts)).toEqual([null, null, null])
  })

  it('上班時間以外的比例：不到 20 次先不算', () => {
    expect(afterHoursShare(contactHours())).toBe(0.75)
    expect(afterHoursShare(contactHours({ clicks: 19, office: 3 }))).toBeNull()
    expect(afterHoursShare(null)).toBeNull()
  })

  it('貼文帶來的造訪大半沒有代碼才提醒；代碼太多（後端只回 30 組）時算不出來，不提', () => {
    const facebook = (sessions: number) => ({ source: 'facebook', sessions, booked_sessions: 0, booked_rate: 0, phone_sessions: 0, line_sessions: 0 })
    expect(uncodedPosts({ sources: [facebook(100)], campaigns: engagementSummary().campaigns })).toEqual({ names: 'Facebook', sessions: 100, uncoded: 75 })
    expect(uncodedPosts({ sources: [facebook(40)], campaigns: engagementSummary().campaigns })).toBeNull()
    expect(uncodedPosts({ sources: [facebook(100)], campaigns: Array.from({ length: 30 }, () => engagementSummary().campaigns[0]!) })).toBeNull()
  })
})

describe('可以改善的地方', () => {
  const facts = (over: Partial<OverviewFacts> = {}): OverviewFacts => ({ engagement: engagementSummary(), traffic: trafficSummary(), notFound: notFoundSummary(), ...over })
  const empties = (rows: [string, number][], total: number) => engagementSummary({
    booking_form: { sessions: 70, no_slots_sessions: total, invalid_sessions: 0, steps: [] },
    campus_destinations: { tracked_visits: 70, first_day: null, rows: rows.map(([campus_key, empty]) => ({ campus_key, available: 1, empty, phone: 0, line: 0, booked: 0, contact_after_empty: 0 })) },
  })

  it('都正常時是空的；其他三份讀不到也不編東西出來', () => {
    expect(improvements(facts())).toEqual([])
    expect(improvements(facts({ traffic: null, notFound: null }))).toEqual([])
  })

  it('約不到：寫哪一校幾次，連到那一校的參觀場次；一兩次不列', () => {
    expect(improvements(facts({ engagement: empties([['renwu', 2]], 2) }))).toEqual([])
    const [item] = improvements(facts({ engagement: empties([['renwu', 17]], 17) }))
    expect(item).toMatchObject({ key: 'no-slots', title: '仁武校有 17 次造訪找不到可以約的場次', link: { label: '到仁武校的參觀場次', path: '/visit-calendar?campus=renwu' } })
    const [both] = improvements(facts({ engagement: empties([['yihua', 4], ['renwu', 9]], 12) }))
    expect(both!.title).toBe('有 12 次造訪找不到可以約的場次（仁武校 9、義華校 4）')
    expect(both!.link).toMatchObject({ path: '/visit-calendar?campus=renwu' })
  })

  it('官網自己的壞連結一次就列；外面的舊連結滿 10 次才列，兩種合成一件講', () => {
    const paths: OverviewFacts['notFound'] = {
      totals: [{ ref: 'internal', hits: 3 }, { ref: 'search', hits: 12 }, { ref: 'none', hits: 8 }, { ref: 'crawler', hits: 500 }],
      paths: [
        { path: '/gallery-1', hits: 300, visitor_hits: 20, last_day: TODAY, refs: [{ ref: 'search', hits: 12 }, { ref: 'none', hits: 8 }] },
        { path: '/visit/kaohsiung', hits: 3, visitor_hits: 3, last_day: TODAY, refs: [{ ref: 'internal', hits: 3 }] },
      ],
    }
    const [item] = improvements(facts({ notFound: paths }))
    expect(item!.title).toBe('官網自己的連結有 3 次點到不存在的網頁')
    expect(item!.advice).toBe('站內有壞掉的連結（/visit/kaohsiung），請協助維護官網的人修正。另外還有 20 次打開不存在的網址，多半是舊網站留下的連結，最多的是 /gallery-1（20 次）。')
    const old = { ...paths, totals: paths!.totals.filter((row) => row.ref !== 'internal') }
    expect(improvements(facts({ notFound: old }))[0]!.title).toBe('訪客打開不存在的網址 20 次')
    // 爬蟲抓到的不算，也不到 10 次。
    expect(improvements(facts({ notFound: { ...old, totals: [{ ref: 'search', hits: 9 }, { ref: 'crawler', hits: 500 }] } }))).toEqual([])
  })

  it('手機速度：先講最差的一項；電腦慢、量測太少都不列', () => {
    const slow = trafficSummary({ vitals: [vital('LCP', 'mobile', 2700, 300, 'needs_improvement'), vital('INP', 'mobile', 620, 300, 'poor')] })
    const [item] = improvements(facts({ traffic: slow }))
    expect(item!.title).toBe('手機上點了要等 620 毫秒才有反應')
    expect(item!.advice).toContain('另外還有 1 項也不到良好')
    const ignored = trafficSummary({ vitals: [vital('LCP', 'desktop', 9000, 300, 'poor'), vital('LCP', 'mobile', 9000, 5, 'poor')] })
    expect(improvements(facts({ traffic: ignored }))).toEqual([])
  })

  it('順序：約不到、點不到、開很慢，再來才是可以更好的', () => {
    const notFound = (ref: 'internal' | 'search') => notFoundSummary({ totals: [{ ref, hits: 40 }], paths: [{ path: '/x', hits: 40, visitor_hits: 40, last_day: TODAY, refs: [{ ref, hits: 40 }] }] })
    const speed = (rating: 'poor' | 'needs_improvement') => trafficSummary({ vitals: [vital('LCP', 'mobile', 4200, 300, rating)] })
    const keys = (over: Partial<OverviewFacts>) => improvements(facts({ engagement: empties([['yihua', 5]], 5), ...over })).map((item) => item.key)
    expect(keys({ notFound: notFound('internal'), traffic: speed('poor') })).toEqual(['no-slots', 'dead-links', 'speed'])
    expect(keys({ notFound: notFound('search'), traffic: speed('poor') })).toEqual(['no-slots', 'speed', 'dead-links'])
    expect(keys({ notFound: notFound('search'), traffic: speed('needs_improvement') })).toEqual(['no-slots', 'dead-links', 'speed'])
  })

  it('連到的每一張表都在那一類的目次裡', () => {
    const all = improvements(facts({
      engagement: empties([['yihua', 5]], 5),
      notFound: notFoundSummary({ totals: [{ ref: 'internal', hits: 1 }] }),
      traffic: trafficSummary({ vitals: [vital('LCP', 'mobile', 4200, 300, 'poor')] }),
    }))
    const places = all.flatMap((item) => ('place' in item.link ? [item.link.place] : []))
    expect(places).toHaveLength(2)
    for (const { tab, target } of places) expect(ANALYTICS_SECTIONS[tab].map((item) => item.target)).toContain(target)
  })
})

async function mountOverview(replies: AnalyticsReplies = {}, query: Record<string, string> = {}, { admissions = true } = {}) {
  const get = vi.spyOn(api, 'get').mockImplementation(analyticsReply(replies))
  const router = createRouter({ history: createMemoryHistory('/admin/'), routes: [{ path: '/:rest(.*)*', component: { template: '<div />' } }] })
  await router.push({ path: '/analytics', query })
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = testUser('super_admin')
  auth.features = { admissions, password_reset_email: false }
  const wrapper = mount(OverviewPanel, { attachTo: document.body, global: { plugins: [router, ElementPlus, pinia] } })
  wrappers.push(wrapper)
  await flushPromises()
  const lede = () => wrapper.get('[data-test="overview-lede"]').text().replace(/\s+/g, '')
  const figure = (key: string) => wrapper.get(`[data-test="overview-figure-${key}"]`)
  return { wrapper, router, get, lede, figure }
}

describe('總覽面板', () => {
  it('第一句話直接回答：多少造訪、多少線上預約、變多還是變少', async () => {
    const { wrapper, lede } = await mountOverview()
    expect(lede()).toBe('近28天有200次造訪、8筆線上預約；最近一週的造訪比前一週多160%。')
    // 每一塊自己不換行、標點跟著前一塊：窄的畫面不會把「；」排到行首。
    const chunks = wrapper.findAll('[data-test="overview-lede"] > span').map((chunk) => chunk.text())
    expect(chunks.every((chunk) => /[、；。]$/.test(chunk) && !/^[、；。]/.test(chunk))).toBe(true)
  })

  it('四個數字各自連到說明它的那張表，帶著期間、不帶裝置篩選；連到的表都存在', async () => {
    const { wrapper, router, figure } = await mountOverview({}, { days: '28', device: 'mobile' })
    expect(figure('sessions').text().replace(/\s+/g, '')).toBe('造訪200次共瀏覽1,234頁')
    expect(figure('visit').text().replace(/\s+/g, '')).toBe('進到預約頁70次35%的造訪')
    expect(figure('bookings').text().replace(/\s+/g, '')).toBe('線上預約8筆每100次造訪約4筆')
    expect(figure('contact').text().replace(/\s+/g, '')).toBe('按電話、LINE40次電話25、LINE1575%在上班時間以外')
    const links = wrapper.findAll('[data-test="overview-figures"] a').map((link) => router.resolve(link.attributes('href')!.replace('/admin', '')))
    for (const { query, hash } of links) {
      expect(query.device).toBeUndefined()
      expect(query.days).toBe('28')
      const tab = ANALYTICS_TABS.find((item) => item.key === query.tab)!
      expect(ANALYTICS_SECTIONS[tab.key].map((item) => `#${item.target}`)).toContain(hash)
    }
    expect(links.map((link) => link.query.tab)).toEqual(['journey', 'convert', 'convert', 'convert'])
  })

  it('有上一期時，造訪與線上預約旁邊寫前一段的數字', async () => {
    const previous = { visits: 0, sessions: 160, booked_sessions: 0, booked_rate: null, median_session_ms: 0, pages_per_session: null, bookings: 3 }
    const { figure, lede } = await mountOverview({ engagement: (days) => engagementSummary({ days, previous }) })
    expect(lede()).toContain('造訪比前28天多25%。')
    expect(figure('sessions').text()).toContain('前 28 天 160 次')
    expect(figure('bookings').text()).toContain('前 28 天 3 筆')
  })

  it('沒有預約權限：不出現線上預約，也不寫成 0', async () => {
    const { wrapper, lede } = await mountOverview({
      engagement: (days) => engagementSummary({ days, campuses: engagementSummary().campuses.map((row) => ({ ...row, bookings: null })), daily: DAILY.map((item) => ({ ...item, bookings: null })) }),
    })
    expect(lede()).toBe('近28天有200次造訪；最近一週的造訪比前一週多160%。')
    expect(wrapper.find('[data-test="overview-figure-bookings"]').exists()).toBe(false)
    expect(wrapper.find('.daily-bars__plot--second').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="overview-campuses"] thead th').map((th) => th.text())).toEqual(['校區', '進預約頁', '按電話、LINE'])
  })

  it('可以改善的地方：有事就一件一段、連到處理的地方；沒事寫看了哪些', async () => {
    const quiet = await mountOverview()
    expect(quiet.wrapper.get('[data-test="overview-fine"]').text()).toContain('這段期間沒有看到要處理的事。')
    expect(quiet.wrapper.get('[data-test="overview-fine"]').text()).toContain('家長有沒有場次可以約、官網有沒有壞掉或過時的網址、手機開得快不快')
    const { wrapper } = await mountOverview({ 'not-found': (days) => notFoundSummary({ days, totals: [{ ref: 'internal', hits: 3 }] }) }, { device: 'mobile' })
    const item = wrapper.get('[data-test="overview-todo-dead-links"]')
    expect(item.text()).toContain('官網自己的連結有 3 次點到不存在的網頁')
    expect(item.get('a').attributes('href')).toBe('/admin/analytics?tab=site#not-found-title')
  })

  it('各校的「到場與取消」連到招生統計；這個環境沒開招生入學時改連各校的興趣，不帶人去「尚未啟用」', async () => {
    const link = (wrapper: VueWrapper) => wrapper.get('[aria-labelledby="overview-campuses-title"] a')
    const on = link((await mountOverview()).wrapper)
    expect([on.text(), on.attributes('href')]).toEqual(['到場與取消', '/admin/admissions-stats?sub=booking'])
    const off = link((await mountOverview({}, {}, { admissions: false })).wrapper)
    expect([off.text(), off.attributes('href')]).toEqual(['各校的興趣', '/admin/analytics?tab=convert#interest-campuses-title'])
  })

  // 頁面開著過夜，隔天早上切回來重讀：昨天已經過完，今天才剛開始。
  it('資料換成隔天的：變多變少算到昨天為止，今天那一根畫淡', async () => {
    let until = '2026-12-23'
    const next = [...DAILY.slice(1), { day: '2026-12-24', visits: 1, sessions: 1, bookings: 0 }]
    const { wrapper, lede } = await mountOverview({
      engagement: (days) => engagementSummary(until === '2026-12-23' ? { days } : { days, since: '2026-11-27', until, daily: next }),
    })
    vi.setSystemTime(new Date('2026-12-24T01:00:00Z'))
    until = '2026-12-24'
    await wrapper.setProps({ days: 7 })
    await flushPromises()
    // 12/17–12/23 是 13×6＋9＝87 次；前一週 12/10–12/16 是 13＋5×6＝43 次。今天的 1 次不算。
    expect(lede()).toContain('最近一週的造訪比前一週多102%。')
    expect(wrapper.findAll('.daily-bars__table tbody tr')[0]!.text()).toContain('12/24今天，還沒過完')
    expect(wrapper.findAll('.daily-bars__table tbody tr')[1]!.text()).toContain('12/23週三')
  })

  it('一次造訪都沒有：說可能是統計沒收到，不畫空的圖、不說「沒有要處理的事」', async () => {
    const { wrapper, lede } = await mountOverview({
      engagement: (days) => engagementSummary({ days, totals: { ...engagementSummary().totals, sessions: 0, visits: 0 }, sources: [], daily: DAILY.map((item) => ({ ...item, sessions: 0 })) }),
    })
    expect(lede()).toBe('近28天還沒有造訪紀錄。')
    // 有人預約、造訪卻是 0：不是沒人來，是統計沒收到，直接講。
    expect(wrapper.get('[data-test="overview-nothing"]').text()).toBe('這段期間有 8 筆線上預約，造訪卻是 0，多半是統計沒有收到資料，請轉給協助維護官網的人確認。')
    expect(wrapper.find('[data-test="overview-fine"]').exists()).toBe(false)
    expect(wrapper.find('.daily-bars').exists()).toBe(false)
    expect(wrapper.find('[data-test="overview-sources"]').exists()).toBe(false)
    // 線上預約是另一套紀錄，有的話照寫：正好看得出是統計沒收到，不是沒人來。
    expect(wrapper.get('[data-test="overview-figure-bookings"]').text()).toContain('8')
  })

  it('第一次讀取四份都到齊才換掉骨架', async () => {
    let finish!: (value: unknown) => void
    const { wrapper } = await mountOverview({ 'contact-hours': () => new Promise((resolve) => { finish = resolve }) })
    expect(wrapper.find('[data-test="overview-skeleton"]').exists()).toBe(true)
    expect(wrapper.get('.overview').attributes('aria-busy')).toBe('true')
    finish(contactHours())
    await flushPromises()
    expect(wrapper.find('[data-test="overview-skeleton"]').exists()).toBe(false)
    expect(wrapper.get('.overview').attributes('aria-busy')).toBe('false')
  })

  it('有一份讀不到：其他照樣顯示，那一格寫「暫時讀不到」，可以只重讀那一份', async () => {
    let down = true
    const { wrapper, get, figure } = await mountOverview({ 'contact-hours': (days) => (down ? new Error('down') : contactHours({ days })) })
    expect(figure('contact').text()).toContain('—')
    expect(figure('contact').text()).toContain('暫時讀不到')
    expect(wrapper.findAll('[data-test="overview-campuses"] tbody tr')[0]!.findAll('td').at(-1)!.text()).toBe('—')
    const partial = wrapper.get('[data-test="overview-partial"]')
    down = false
    get.mockClear()
    await partial.get('button').trigger('click')
    await flushPromises()
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/admin/analytics/contact-hours?days=28'])
    expect(figure('contact').text()).toContain('40')
    expect(wrapper.find('[data-test="overview-partial"]').exists()).toBe(false)
  })

  // 換期間時四支 API 先後回來：不能出現「28 天的造訪配 7 天的電話」。
  it('換期間：四份都是同一段才一起換；造訪讀不到時整頁留在上一段，寫明是哪一段', async () => {
    let finish!: (value: unknown) => void
    const { wrapper, lede, figure } = await mountOverview({
      engagement: (days) => (days === 7 ? new Promise((resolve) => { finish = resolve }) : days === 90 ? new Error('down') : engagementSummary({ days })),
      'contact-hours': (days) => contactHours({ days, clicks: days === 28 ? 40 : 11 }),
    })
    await wrapper.setProps({ days: 7 })
    await flushPromises()
    expect(figure('contact').text()).toContain('40')
    expect(wrapper.get('.overview__view').classes()).toContain('is-updating')
    expect(wrapper.emitted('updating')!.at(-1)).toEqual([true])
    finish(engagementSummary({ days: 7, since: '2026-12-17', totals: { ...engagementSummary().totals, sessions: 87 } }))
    await flushPromises()
    expect(lede()).toContain('近7天有87次造訪')
    expect(figure('contact').text()).toContain('11')
    expect(wrapper.emitted('updating')!.at(-1)).toEqual([false])

    await wrapper.setProps({ days: 90 })
    await flushPromises()
    expect(wrapper.get('[data-test="load-failure"]').text()).toContain('讀不到近 90 天的造訪統計。下面還是近 7 天（2026/12/17–2026/12/23）的數字。')
    expect(lede()).toContain('近7天有87次造訪')
    expect(figure('contact').text()).toContain('11')
    // 其他三份是 90 天的、讀到了，但不拿來配 7 天的造訪，也不說「有幾項讀不到」。
    expect(wrapper.find('[data-test="overview-partial"]').exists()).toBe(false)
  })
})

describe('網站狀況開頭那一句', () => {
  async function mountSummary(replies: AnalyticsReplies = {}) {
    vi.spyOn(api, 'get').mockImplementation(analyticsReply(replies))
    const wrapper = mount(SiteSummary, { global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    return wrapper.get('[data-test="site-lede"]').text().replace(/\s+/g, '')
  }

  it('開得快不快、有沒有打不開的網址、搜尋引擎與 AI 有沒有來', async () => {
    expect(await mountSummary()).toBe('手機開官網，速度都良好；沒有訪客打開不存在的網址；搜尋引擎與AI來抓了762次。')
    expect(await mountSummary({
      traffic: (days) => trafficSummary({ days, vitals: [vital('LCP', 'mobile', 2700, 300, 'needs_improvement')] }),
      'not-found': (days) => notFoundSummary({ days, totals: [{ ref: 'search', hits: 12 }, { ref: 'crawler', hits: 400 }] }),
    })).toBe('手機開官網，主畫面出現2.7秒，還不到良好；訪客打開不存在的網址12次；搜尋引擎與AI來抓了762次。')
  })

  it('下面那張表按「重新載入」讀好了，這一句也跟著補上', async () => {
    let down = true
    const get = vi.spyOn(api, 'get').mockImplementation(analyticsReply({ 'not-found': (days) => (down ? new Error('down') : notFoundSummary({ days, totals: [{ ref: 'search', hits: 12 }] })) }))
    const Page = defineComponent({ setup: () => { provideAnalyticsRequests(); return () => h('div', [h(SiteSummary), h(NotFoundPanel, { days: 28 })]) } })
    const wrapper = mount(Page, { global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.get('[data-test="site-lede"]').text()).not.toContain('不存在的網址')
    down = false
    get.mockClear()
    await wrapper.get('[data-test="load-failure"] button').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="site-lede"]').text().replace(/\s+/g, '')).toContain('訪客打開不存在的網址12次')
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('讀不到的那一段不寫，標點照樣收在句尾', async () => {
    expect(await mountSummary({ crawlers: () => new Error('down') })).toBe('手機開官網，速度都良好；沒有訪客打開不存在的網址。')
  })
})

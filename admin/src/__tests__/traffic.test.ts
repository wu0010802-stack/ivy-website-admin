import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import SpeedPanel from '../components/analytics/SpeedPanel.vue'
import { api } from '../api/client'
import { MIN_VITAL_SAMPLES, formatVital, trafficPageLabel, vitalRating, vitalTable, type TrafficSummary } from '../api/traffic'
import { trafficSummary, vital } from './analyticsFixtures'

const wrappers: VueWrapper[] = []
afterEach(() => { wrappers.forEach(wrapper => wrapper.unmount()); wrappers.length = 0; vi.restoreAllMocks(); vi.useRealTimers() })

const traffic = (over: Partial<TrafficSummary> = {}) => trafficSummary({
  since: '2026-11-26', until: '2026-12-23',
  vitals: [vital('CLS', 'mobile', 0.02, 50), vital('LCP', 'mobile', 3200, 50, 'needs_improvement'), vital('LCP', 'desktop', 5100, 3, 'poor')],
  ...over,
})

describe('官網瀏覽與速度', () => {
  it('頁面名稱用園方看得懂的字', () => {
    expect(trafficPageLabel({ page: 'home', campus_key: null })).toBe('首頁')
    expect(trafficPageLabel({ page: 'campus', campus_key: 'renwu' })).toBe('仁武校介紹頁')
    expect(trafficPageLabel({ page: 'visit', campus_key: 'yihua' })).toBe('義華校預約頁')
    expect(trafficPageLabel({ page: 'visit', campus_key: null })).toBe('預約參觀（選校）')
    // 2026-09-30 起內頁也有瀏覽紀錄，不能被當成預約頁
    expect(trafficPageLabel({ page: 'about', campus_key: null })).toBe('關於常春藤')
    expect(trafficPageLabel({ page: 'curriculum', campus_key: null })).toBe('特色教學')
    expect(trafficPageLabel({ page: 'environment', campus_key: null })).toBe('常春藤環境')
    expect(trafficPageLabel({ page: 'admission', campus_key: null })).toBe('入學資訊')
    expect(trafficPageLabel({ page: 'news', campus_key: null })).toBe('最新消息')
    expect(trafficPageLabel({ page: 'anniversary', campus_key: null })).toBe('30 週年')
  })

  it('指標單位：LCP 秒、INP 毫秒、CLS 無單位', () => {
    expect(formatVital('LCP', 2345)).toBe('2.3 秒')
    expect(formatVital('INP', 187.6)).toBe('188 毫秒')
    expect(formatVital('CLS', 0.1234)).toBe('0.12')
  })

  it('量測次數太少不給評等；速度表一個指標一列、手機與電腦各一欄', () => {
    expect(vitalRating({ rating: 'poor', samples: MIN_VITAL_SAMPLES - 1 })).toBe('too_few')
    expect(vitalRating({ rating: 'poor', samples: MIN_VITAL_SAMPLES })).toBe('poor')
    const rows = vitalTable(traffic().vitals)
    expect(rows.map(row => row.metric)).toEqual(['LCP', 'CLS'])
    expect(rows[0]!.mobile?.p75).toBe(3200)
    expect(rows[0]!.desktop?.p75).toBe(5100)
    expect(rows[1]!.desktop).toBeNull()
  })
})

// 2026-12-23：瀏覽次數併進「總覽」（每日數字）與「看了什麼」（各頁），這個面板只剩網頁速度，在「網站狀況」。
describe('網頁速度面板', () => {
  async function mountPanel(data: TrafficSummary = traffic()) {
    const get = vi.spyOn(api, 'get').mockResolvedValue(data as never)
    const wrapper = mount(SpeedPanel, { global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    return { wrapper, get }
  }

  it('期間由頁首共用的那一組決定，面板自己不放選單；寫期間、單位與更新時間', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T12:00:00+08:00')) // 資料是 2026 年；跨年後時間會多寫年份
    const { wrapper, get } = await mountPanel()
    expect(get).toHaveBeenCalledWith('/admin/analytics/traffic?days=28')
    expect(wrapper.get('h2').text()).toContain('網頁速度')
    expect(wrapper.findComponent({ name: 'ElSelect' }).exists()).toBe(false)
    const meta = wrapper.get('.analytics-meta').text()
    expect(meta).toContain('期間 2026/11/26–2026/12/23')
    expect(meta).toContain('單位：每一次開啟網頁量到的速度')
    expect(meta).toContain('更新 12/23 12:05')
  })

  it('速度表用白話，不出現百分位與縮寫；次數太少標「樣本太少」', async () => {
    const { wrapper } = await mountPanel()
    const table = wrapper.get('.speed__table')
    const text = table.text()
    for (const jargon of ['p75', '百分位', 'LCP', 'INP', 'CLS']) expect(wrapper.text()).not.toContain(jargon)
    expect(table.findAll('tbody tr')).toHaveLength(2)
    expect(table.findAll('thead th').map(th => th.text())).toEqual(['項目', '手機', '電腦'])
    expect(text).toContain('需要改善')
    expect(text).toContain('樣本太少')
    expect(text).not.toContain('不佳')
    expect(text).toContain('量測 3 次')
    expect(table.get('tbody th').attributes('title')).toBe('LCP')
  })

  it('沒有速度資料時收成一列、只寫一句，不畫空表', async () => {
    const { wrapper } = await mountPanel(traffic({ vitals: [] }))
    expect(wrapper.get('.speed').classes()).toContain('is-empty')
    expect(wrapper.text()).toContain('這段期間還沒有速度資料。')
    expect(wrapper.find('.speed__table').exists()).toBe(false)
  })

  it('沒切到「網站狀況」不讀；切過來才讀', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(traffic() as never)
    const wrapper = mount(SpeedPanel, { props: { active: false }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(get).not.toHaveBeenCalled()
    await wrapper.setProps({ active: true })
    await flushPromises()
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('換期間時保留舊數字、整塊淡一點，並告訴頁首正在更新', async () => {
    const { wrapper, get } = await mountPanel()
    let resolve!: (value: unknown) => void
    get.mockImplementationOnce(() => new Promise(r => { resolve = r }) as never)
    await wrapper.setProps({ days: 7 })
    await flushPromises()
    expect(get).toHaveBeenLastCalledWith('/admin/analytics/traffic?days=7')
    expect(wrapper.find('.el-skeleton').exists()).toBe(false)
    expect(wrapper.get('.speed').classes()).toContain('is-updating')
    expect(wrapper.emitted('updating')!.at(-1)).toEqual([true])
    resolve(traffic({ days: 7, since: '2026-12-17' }))
    await flushPromises()
    expect(wrapper.get('.analytics-meta').text()).toContain('期間 2026/12/17–2026/12/23')
    expect(wrapper.get('.speed').classes()).not.toContain('is-updating')
    expect(wrapper.emitted('updating')!.at(-1)).toEqual([false])
  })

  it('換期間讀不到：上一段的數字留著，寫明下面還是哪一段，可以重新載入', async () => {
    const { wrapper, get } = await mountPanel()
    get.mockRejectedValueOnce(new Error('down'))
    await wrapper.setProps({ days: 7 })
    await flushPromises()
    expect(wrapper.get('[data-test="load-failure"]').text()).toContain('讀不到網頁速度。下面還是 2026/11/26–2026/12/23 的數字。')
    expect(wrapper.find('.speed__table').exists()).toBe(true)
    await wrapper.get('[data-test="load-failure"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="load-failure"]').exists()).toBe(false)
  })
})

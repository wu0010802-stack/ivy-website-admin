import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import AnalyticsMeta from '../components/analytics/AnalyticsMeta.vue'
import DailyBars from '../components/analytics/DailyBars.vue'

const wrappers: VueWrapper[] = []
afterEach(() => { wrappers.forEach((wrapper) => wrapper.unmount()); wrappers.length = 0; vi.useRealTimers() })

function mountBars(props: Record<string, unknown>) {
  const wrapper = mount(DailyBars, { props: { title: '每日瀏覽', unit: '次', valueLabel: '瀏覽次數', points: [], ...props }, global: { plugins: [ElementPlus] } })
  wrappers.push(wrapper)
  return wrapper
}

const readout = (wrapper: VueWrapper) => wrapper.get('[data-test="daily-bars-readout"]').text()
const chart = (wrapper: VueWrapper) => wrapper.get('.daily-bars__chart')
const spoken = (wrapper: VueWrapper) => chart(wrapper).attributes('aria-valuetext')
/** 每根下面的日期（不含星期）。 */
const dates = (wrapper: VueWrapper) => wrapper.findAll('.daily-bars__day').map((day) => day.text().replace(day.get('.daily-bars__weekday').text(), ''))

describe('每日直條', () => {
  const points = [{ day: '2026-09-28', value: 2 }, { day: '2026-09-29', value: 0 }, { day: '2026-09-30', value: 4 }]

  it('每天一根，高度以最多的那天為 100%；數字寫在每日數字表（新到舊）', () => {
    const wrapper = mountBars({ points })
    const fills = wrapper.findAll('.daily-bars__fill').map((fill) => fill.attributes('style'))
    expect(fills).toEqual(['height: 50%;', 'height: 0%;', 'height: 100%;'])
    const rows = wrapper.findAll('.daily-bars__table tbody tr').map((row) => row.text())
    expect(rows[0]).toContain('09/30')
    expect(rows[0]).toContain('4')
    expect(rows).toHaveLength(3)
  })

  it('每日數字表的第二欄表頭用呼叫端給的欄名；摘要、軸線的單位仍是「次」', () => {
    const wrapper = mountBars({ points, valueLabel: '預約鈕點擊次數' })
    expect(wrapper.findAll('.daily-bars__table thead th').map((th) => th.text())).toEqual(['日期', '預約鈕點擊次數'])
    // 2026-11-20：10 天以內每根直條上面直接寫數字、下面寫日期，不放只有起訖日的軸線。
    expect(wrapper.find('.daily-bars__axis').exists()).toBe(false)
    expect(wrapper.findAll('.daily-bars__value').map((value) => value.text())).toEqual(['2', '0', '4'])
    expect(dates(wrapper)).toEqual(['09/28', '09/29', '09/30'])
    // 2026-12-23：日期下面多一個星期幾，看得出是不是週末。
    expect(wrapper.findAll('.daily-bars__weekday').map((day) => day.text())).toEqual(['一', '二', '三'])
  })

  it('2026-11-20：日期拆成月與日，第一根與換月那一根標記要留月份（手機上其餘只寫日）；數字加千分位', () => {
    const cross = [{ day: '2026-10-30', value: 1200 }, { day: '2026-10-31', value: 3 }, { day: '2026-11-01', value: 5 }, { day: '2026-11-02', value: 0 }]
    const wrapper = mountBars({ points: cross })
    const days = wrapper.findAll('.daily-bars__day')
    expect(dates(wrapper)).toEqual(['10/30', '10/31', '11/01', '11/02'])
    expect(days.map((day) => day.classes().includes('is-month-start'))).toEqual([true, false, true, false])
    expect(days.map((day) => day.get('.daily-bars__month').text())).toEqual(['10/', '10/', '11/', '11/'])
    expect(wrapper.findAll('.daily-bars__value')[0]!.text()).toBe('1,200')
    expect(spoken(wrapper)).toContain('共 1,208 次')
    expect(wrapper.findAll('.daily-bars__table tbody tr').at(-1)!.text()).toContain('1,200')
  })

  it('超過 10 天放不下每根的數字：左邊寫刻度、下面一週一個日期，平均與最多的那天寫在標題旁邊', () => {
    const many = Array.from({ length: 28 }, (_, index) => ({ day: `2026-10-${String(index + 1).padStart(2, '0')}`, value: index === 3 ? 40 : 10 }))
    const wrapper = mountBars({ points: many, noun: '瀏覽' })
    expect(wrapper.find('.daily-bars__value').exists()).toBe(false)
    expect(readout(wrapper)).toBe('平均每天 11 次瀏覽，最多是 10/04（日）40 次')
    expect(wrapper.findAll('.daily-bars__tick').map((tick) => tick.text())).toEqual(['20', '40'])
    expect(wrapper.findAll('.daily-bars__date').map((tick) => tick.text())).toEqual(['10/01', '10/07', '10/14', '10/21', '10/28'])
  })

  // 手機寬度下兩個日期會疊在一起（「11/1311/18」）：靠太近的那一個標起來，窄的時候由樣式收掉。
  it('緊接在第一天後面的日期標成 is-tight；離得夠遠的不標', () => {
    const range = (length: number) => Array.from({ length }, (_, index) => ({ day: new Date(Date.UTC(2026, 10, 13 + index)).toISOString().slice(0, 10), value: 1 }))
    const labels = (length: number) => mountBars({ points: range(length) }).findAll('.daily-bars__date').map((tick) => `${tick.text()}${tick.classes().includes('is-tight') ? '!' : ''}`)
    expect(labels(41).slice(0, 3)).toEqual(['11/13', '11/18!', '11/25'])
    expect(labels(28).slice(0, 3)).toEqual(['11/13', '11/19', '11/26'])
  })

  it('讀屏摘要寫期間、合計與最多的那天', () => {
    const wrapper = mountBars({ points })
    expect(chart(wrapper).attributes()).toMatchObject({ role: 'slider', tabindex: '0', 'aria-label': '每日瀏覽，左右鍵看每一天', 'aria-valuemin': '1', 'aria-valuemax': '3' })
    expect(spoken(wrapper)).toBe('09/28–09/30 共 6 次，最多是 09/30 的 4 次')
    // 同一份內容給眼睛看的那一行，讀屏不用再念一次。
    expect(wrapper.get('[data-test="daily-bars-readout"]').attributes('aria-hidden')).toBe('true')
  })

  it('每天都是 0：不寫「最多是」', () => {
    const wrapper = mountBars({ points: points.map((point) => ({ ...point, value: 0 })), noun: '造訪' })
    expect(readout(wrapper)).toBe('每天都是 0 次造訪')
    expect(spoken(wrapper)).toBe('09/28–09/30 共 0 次造訪')
  })

  it('只畫期間內的口徑標記', () => {
    const wrapper = mountBars({
      points,
      markers: [{ day: '2026-09-30', label: '內頁也開始計入' }, { day: '2026-10-05', label: '不在期間內' }],
    })
    expect(wrapper.findAll('.daily-bars__col')[2]!.classes()).toContain('is-marked')
    expect(wrapper.text()).toContain('09/30 起：內頁也開始計入')
    expect(wrapper.text()).not.toContain('不在期間內')
  })

  it('長期間每一天都有一根直條，點數多時不留縫，有數字的日子標最小高度，口徑標記仍在', () => {
    const many = Array.from({ length: 400 }, (_, i) => {
      const date = new Date(Date.UTC(2025, 8, 1 + i)).toISOString().slice(0, 10)
      return { day: date, value: i === 399 ? 300 : i === 10 ? 1 : 0 }
    })
    const wrapper = mountBars({ points: many, markers: [{ day: many[200]!.day, label: '口徑改變' }] })
    expect(wrapper.findAll('.daily-bars__col')).toHaveLength(400)
    expect(chart(wrapper).classes()).toContain('is-dense')
    expect(chart(wrapper).attributes('style')).toContain('--n: 400')
    const fills = wrapper.findAll('.daily-bars__fill')
    expect(fills[10]!.attributes('style')).toContain('height: 0%')
    expect(fills[10]!.classes()).toContain('has-value')
    expect(fills[11]!.classes()).not.toContain('has-value')
    expect(wrapper.findAll('.daily-bars__col')[200]!.classes()).toContain('is-marked')
  })

  it('點數少時保留直條間的縫', () => {
    expect(chart(mountBars({ points })).classes()).not.toContain('is-dense')
  })

  it('沒有資料時寫出來，不畫空圖', () => {
    const wrapper = mountBars({ points: [] })
    expect(wrapper.text()).toContain('這段期間沒有資料。')
    expect(wrapper.find('.daily-bars__plot').exists()).toBe(false)
  })
})

// 2026-12-23：看某一天不用打開「每日數字」——滑鼠、手指、方向鍵都寫在標題旁邊同一個位置。
describe('每日直條：看某一天', () => {
  const points = Array.from({ length: 14 }, (_, index) => ({ day: `2026-12-${String(index + 10).padStart(2, '0')}`, value: index + 1 }))
  const bookings = { label: '線上預約', unit: '筆', values: points.map((_, index) => (index === 13 ? 2 : 0)), inChart: true }
  const views = { label: '瀏覽次數', unit: '次', values: points.map((point) => point.value * 3) }
  function mountToday(props: Record<string, unknown> = {}) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T04:00:00Z'))
    return mountBars({ points, noun: '造訪', series: [bookings, views], ...props })
  }
  const press = async (wrapper: VueWrapper, key: string) => chart(wrapper).trigger('keydown', { key })
  /** 圖寬 140px，一天 10px。 */
  async function point(wrapper: VueWrapper, type: string, clientX: number, pointerType = 'mouse') {
    vi.spyOn(wrapper.get('.daily-bars__plot').element, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 140 } as DOMRect)
    const event = Object.assign(new Event(type, { bubbles: true }), { clientX, pointerType })
    chart(wrapper).element.dispatchEvent(event)
    await wrapper.vm.$nextTick()
  }

  it('方向鍵一天一天走、PageUp 一週、Home／End 到頭尾、Esc 回到整段', async () => {
    const wrapper = mountToday()
    const overall = readout(wrapper)
    await press(wrapper, 'ArrowLeft')
    // 第一下先停在最近的那一天；今天還沒過完要說。
    expect(spoken(wrapper)).toBe('12/23（三），今天還沒過完，14 次造訪、2 筆線上預約')
    expect(readout(wrapper)).toBe('12/23（三）到現在14 次造訪2 筆線上預約')
    await press(wrapper, 'ArrowLeft')
    expect(spoken(wrapper)).toBe('12/22（二），13 次造訪、0 筆線上預約')
    expect(chart(wrapper).attributes('aria-valuenow')).toBe('13')
    await press(wrapper, 'PageUp')
    expect(spoken(wrapper)).toContain('12/15（二）')
    await press(wrapper, 'Home')
    expect(spoken(wrapper)).toContain('12/10（四）')
    await press(wrapper, 'ArrowLeft')
    expect(spoken(wrapper)).toContain('12/10（四）')
    await press(wrapper, 'End')
    expect(spoken(wrapper)).toContain('12/23（三）')
    await press(wrapper, 'Escape')
    expect(readout(wrapper)).toBe(overall)
  })

  it('滑鼠停在哪一天就寫哪一天，離開回到整段；手指放開後留著', async () => {
    const wrapper = mountToday()
    const overall = readout(wrapper)
    await point(wrapper, 'pointermove', 25)
    expect(readout(wrapper)).toBe('12/12（六）3 次造訪0 筆線上預約')
    expect(wrapper.get('.daily-bars').classes()).toContain('is-exploring')
    await point(wrapper, 'pointerleave', 25)
    expect(readout(wrapper)).toBe(overall)
    await point(wrapper, 'pointerdown', 139, 'touch')
    await point(wrapper, 'pointerleave', 139, 'touch')
    expect(readout(wrapper)).toContain('12/23（三）')
  })

  it('今天還沒過完：畫淡一點、不算進平均', () => {
    const wrapper = mountToday()
    expect(wrapper.findAll('.daily-bars__plot:not(.daily-bars__plot--second) .is-partial')).toHaveLength(1)
    // 13 個過完的日子是 1～13，平均 7；把今天的 14 算進去會變 7.5。
    expect(readout(wrapper)).toBe('平均每天 7 次造訪，最多是 12/23（三）14 次')
    expect(wrapper.get('.daily-bars__legend').text()).toBe('週六日今天還沒過完')
    expect(wrapper.findAll('.daily-bars__date').at(-1)!.text()).toBe('今天')
    expect(wrapper.findAll('.daily-bars__table tbody tr')[0]!.text()).toContain('今天，還沒過完')
  })

  // 頁面開著過夜、隔天重讀：最後一天才是今天，昨天已經過完了。
  it('資料換成隔天的之後，「今天」跟著換', async () => {
    const wrapper = mountToday()
    const partial = () => wrapper.findAll('.daily-bars__plot:not(.daily-bars__plot--second) .daily-bars__col').map((col, index) => (col.classes().includes('is-partial') ? index : -1)).filter((index) => index >= 0)
    expect(partial()).toEqual([13])
    vi.setSystemTime(new Date('2026-12-24T01:00:00Z'))
    await wrapper.setProps({ points: [...points.slice(1), { day: '2026-12-24', value: 2 }], series: [] })
    expect(partial()).toEqual([13])
    expect(wrapper.findAll('.daily-bars__table tbody tr')[0]!.text()).toContain('12/24今天，還沒過完')
    expect(wrapper.findAll('.daily-bars__table tbody tr')[1]!.text()).toContain('12/23週三')
  })

  it('第二種數字畫在自己的一格、各看各的高度；其他只進每日數字表', () => {
    const wrapper = mountToday()
    const second = wrapper.get('.daily-bars__plot--second')
    expect(second.findAll('.daily-bars__fill').at(-1)!.attributes('style')).toContain('height: 100%')
    expect(wrapper.findAll('.daily-bars__plot--second')).toHaveLength(1)
    expect(wrapper.findAll('.daily-bars__caption').map((item) => item.text())).toEqual(['造訪', '線上預約'])
    expect(wrapper.findAll('.daily-bars__table thead th').map((th) => th.text())).toEqual(['日期', '瀏覽次數', '線上預約', '瀏覽次數'])
    expect(wrapper.findAll('.daily-bars__table tbody tr')[0]!.findAll('td').map((td) => td.text())).toEqual(['14', '2', '42'])
  })

  it('不知道的（沒有權限）是「—」不是 0，也不多畫一格', () => {
    const wrapper = mountToday({ series: [{ ...bookings, values: points.map(() => null) }] })
    expect(wrapper.find('.daily-bars__plot--second').exists()).toBe(false)
    expect(wrapper.findAll('.daily-bars__table tbody tr')[0]!.findAll('td').at(-1)!.text()).toBe('—')
  })
})

describe('圖表說明列', () => {
  it('寫期間、單位、更新時間與涵蓋範圍', () => {
    const wrapper = mount(AnalyticsMeta, {
      props: { period: '2026/09/01–2026/09/30', unit: '預約案件數', asOf: '2026-10-03T06:05:00Z', coverage: '只算授權校區' },
    })
    wrappers.push(wrapper)
    const text = wrapper.text()
    expect(text).toContain('期間 2026/09/01–2026/09/30')
    expect(text).toContain('單位：預約案件數')
    expect(text).toContain('10/03 14:05')
    expect(text).toContain('只算授權校區')
  })
})

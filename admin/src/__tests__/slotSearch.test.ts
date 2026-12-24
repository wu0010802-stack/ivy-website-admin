// 參觀場次下拉的搜尋：櫃台照家長在電話裡講的打，就找得到場次。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import SlotSelect from '../components/visit/SlotSelect.vue'
import { slotMatcher } from '../utils/slotSearch'

// 2026-12-22 是星期二。
const TODAY = '2026-12-22'
const slot = (id: string, slot_date: string, start: string, changes: Record<string, unknown> = {}) => ({
  id, campus_key: 'yihua', slot_date, start_time: `${start}:00`, end_time: `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}${start.slice(2)}:00`, capacity: 2, booked_count: 0, closed: false, ...changes,
})
const SLOTS = [
  slot('wed23pm', '2026-12-23', '14:30'),
  slot('wed30am', '2026-12-30', '10:00'),
  slot('mon4am', '2027-01-04', '10:00'),
  slot('mon4pm', '2027-01-04', '14:30'),
  slot('thu14am', '2027-01-14', '09:30'),
]
const found = (query: string) => SLOTS.filter(slotMatcher(query, TODAY)).map((s) => s.id)

describe('場次搜尋', () => {
  it.each([
    ['1/4', ['mon4am', 'mon4pm']],
    ['01/04', ['mon4am', 'mon4pm']],
    ['１／４', ['mon4am', 'mon4pm']],
    ['1-4', ['mon4am', 'mon4pm']],
    ['1月4日', ['mon4am', 'mon4pm']],
    ['1月4號早上', ['mon4am']],
    ['2027/1/4 下午', ['mon4pm']],
    ['4號', ['mon4am', 'mon4pm']],
    ['12月', ['wed23pm', 'wed30am']],
    ['1230', ['wed30am']],
  ])('日期「%s」', (query, ids) => {
    expect(found(query)).toEqual(ids)
  })

  // 選項上寫的是「2027/01/04」：照著打的人打到一半，清單不能先變成空的，會以為一月還沒開場次。
  it.each(['2027', '2027/', '2027/0', '2027/01', '2027/01/', '2027/01/0', '2027年', '2027年1月', '1/0'])('照選項上的日期打到一半「%s」：一月的場次都在', (query) => {
    expect(found(query)).toEqual(['mon4am', 'mon4pm', 'thu14am'])
  })

  it('打 1/1 不會列出 1/14；那天沒有場次就是沒有', () => {
    expect(found('1/1')).toEqual([])
  })

  it.each([
    ['週三', ['wed23pm', 'wed30am']],
    ['禮拜三', ['wed23pm', 'wed30am']],
    ['這週三', ['wed23pm']],
    ['下週三', ['wed30am']],
    ['下周三上午', ['wed30am']],
    ['下下週一', ['mon4am', 'mon4pm']],
    ['下週', ['wed30am']],
    ['明天', ['wed23pm']],
    ['後天', []],
    ['這個月', ['wed23pm', 'wed30am']],
    ['下個月', ['mon4am', 'mon4pm', 'thu14am']],
    ['下個月四號', ['mon4am', 'mon4pm']],
    ['下個月14號', ['thu14am']],
  ])('星期與相對日子「%s」', (query, ids) => {
    expect(found(query)).toEqual(ids)
  })

  it.each([
    ['上午', ['wed30am', 'mon4am', 'thu14am']],
    ['下午', ['wed23pm', 'mon4pm']],
    ['10:00', ['wed30am', 'mon4am']],
    ['10點', ['wed30am', 'mon4am']],
    ['2點半', ['wed23pm', 'mon4pm']],
    ['2:30', ['wed23pm', 'mon4pm']],
    ['1430', ['wed23pm', 'mon4pm']],
    ['1/4 10點', ['mon4am']],
    ['1/14 9點半', ['thu14am']],
    ['10點 12/30', ['wed30am']],
    ['2點30', ['wed23pm', 'mon4pm']],
    ['10:00 1/4', ['mon4am']],
    ['1 月 4 號 上午', ['mon4am']],
  ])('時間「%s」', (query, ids) => {
    expect(found(query)).toEqual(ids)
  })

  // 注音打字時不會切到英數，家長講的「兩點」就打成「兩點」。
  it.each([
    ['下午兩點半', ['wed23pm', 'mon4pm']],
    ['兩點', ['wed23pm', 'mon4pm']],
    ['下週三十點', ['wed30am']],
    ['下週三上午十點', ['wed30am']],
    ['一月四號', ['mon4am', 'mon4pm']],
    ['一月十四號九點半', ['thu14am']],
    ['十二月三十號', ['wed30am']],
    ['十二月二十三', ['wed23pm']],
    ['三十號', ['wed30am']],
    ['十二月', ['wed23pm', 'wed30am']],
    ['週一十點', ['mon4am']],
    ['三點', []],
    ['兩點三十', ['wed23pm', 'mon4pm']],
    ['九點三十分', ['thu14am']],
    ['一月四 兩點半', ['mon4pm']],
    ['十點十二月三十號', ['wed30am']],
    ['1/4 兩點半', ['mon4pm']],
    ['1/4兩點', ['mon4pm']],
    ['1/14 九點半', ['thu14am']],
  ])('國字數字「%s」', (query, ids) => {
    expect(found(query)).toEqual(ids)
  })

  it('「2/10 兩點半」是 2 月 10 日，不會列出 2 月 1 日的場次', () => {
    const [feb1, feb10] = [slot('feb1', '2027-02-01', '14:30'), slot('feb10', '2027-02-10', '14:30')]
    expect([feb1, feb10].filter(slotMatcher('2/10 兩點半', TODAY))).toEqual([feb10])
  })

  it('沒打字全部列出；認不得的字照選項文字比對，還在打的日期也有結果', () => {
    expect(found('  ')).toHaveLength(SLOTS.length)
    expect(found('剩 2 組')).toHaveLength(SLOTS.length)
    expect(found('1/')).toEqual(['mon4am', 'mon4pm', 'thu14am'])
    expect(found('王小明')).toEqual([])
  })
})

describe('場次下拉', () => {
  const wrappers: VueWrapper[] = []
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T10:30:00+08:00'))
  })
  afterEach(() => {
    wrappers.forEach((w) => w.unmount())
    wrappers.length = 0
    vi.useRealTimers()
    document.body.innerHTML = ''
  })
  function mountSelect(all = SLOTS) {
    const wrapper = mount(SlotSelect as never, {
      props: { modelValue: '', slots: all.filter((s) => !s.closed && s.booked_count < s.capacity), all, placeholder: '選擇場次', label: '參觀場次' },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    } as never) as VueWrapper
    wrappers.push(wrapper)
    return wrapper
  }
  const select = (wrapper: VueWrapper) => wrapper.findComponent({ name: 'ElSelect' })
  const search = async (wrapper: VueWrapper, query: string) => {
    ;(select(wrapper).props('filterMethod') as (q: string) => void)(query)
    await flushPromises()
  }
  const options = (wrapper: VueWrapper) => wrapper.findAllComponents({ name: 'ElOption' }).map((o) => o.props('value'))

  it('打 1/4 只剩那一天的場次；關起選單再打開又是全部', async () => {
    const wrapper = mountSelect()
    await search(wrapper, '1/4')
    expect(options(wrapper)).toEqual(['mon4am', 'mon4pm'])
    select(wrapper).vm.$emit('visible-change', false)
    await flushPromises()
    expect(options(wrapper)).toHaveLength(SLOTS.length)
  })

  it('還沒選時提示可以打字找；不能選、還在讀取、沒有場次時只寫原本那句', async () => {
    const wrapper = mountSelect()
    const hint = () => select(wrapper).props('placeholder')
    expect(hint()).toBe('選擇場次，也可以打「週三下午」')
    await wrapper.setProps({ disabled: true } as never)
    expect(hint()).toBe('選擇場次')
    await wrapper.setProps({ disabled: false, loading: true } as never)
    expect(hint()).toBe('選擇場次')
    await wrapper.setProps({ loading: false, slots: [] } as never)
    expect(hint()).toBe('選擇場次')
  })

  it('找不到時說清楚：有開但額滿或停了，和根本沒有這場，寫法不同', async () => {
    const wrapper = mountSelect([...SLOTS, slot('full', '2026-12-31', '10:00', { booked_count: 2 })])
    await search(wrapper, '12/31')
    expect(select(wrapper).props('noDataText')).toBe('符合「12/31」的場次都額滿、停止申請或已經開始了')
    await search(wrapper, '1/1')
    expect(select(wrapper).props('noDataText')).toBe('沒有符合「1/1」的場次')
  })
})

// 招生統計在 900px 以下黏住的那一條（2026-12-23）：分頁、入學學年、校區都能直接換，用不到的條件不出現。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StatsCompactBar from '../components/admissions/stats/StatsCompactBar.vue'
import { STATS_GROUPS } from '../admissions/statsNav'
import { cleanup, mountWith } from './admissionsTestKit'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-23T12:00:00+08:00'))
})
afterEach(cleanup)

const props = (changes: Record<string, unknown> = {}) => ({
  sub: 'overview', groups: STATS_GROUPS, imports: true, campusKey: 'yihua', campusKeys: ['yihua', 'minghua'], schoolYear: null, ...changes,
})
const optionsOf = (wrapper: Awaited<ReturnType<typeof mountWith>>['wrapper'], name: string) =>
  wrapper.get(`[data-test="stats-compact-${name}"]`).findAll('option').map((option) => option.text())

describe('StatsCompactBar', () => {
  it('分頁照導覽的四類分組，資料匯入另成一組；選了交回分頁代碼', async () => {
    const { wrapper } = await mountWith(StatsCompactBar, { props: props() })
    const select = wrapper.get('[data-test="stats-compact-sub"]')
    expect(select.findAll('optgroup').map((group) => group.attributes('label'))).toEqual(['招生轉換', '參觀預約', '區域與市場', '五校與廣告', '工具'])
    expect((select.element as HTMLSelectElement).value).toBe('overview')
    await select.setValue('nodeposit')
    expect(wrapper.emitted('update:sub')).toEqual([['nodeposit']])
  })

  it('入學學年：所有學年是 null；這一頁不分學年（undefined）就不出現', async () => {
    const { wrapper } = await mountWith(StatsCompactBar, { props: props() })
    expect(optionsOf(wrapper, 'year')).toEqual(['所有學年', '118 學年', '117 學年', '116 學年', '115 學年', '114 學年', '113 學年'])
    await wrapper.get('[data-test="stats-compact-year"]').setValue('116')
    await wrapper.get('[data-test="stats-compact-year"]').setValue('all')
    expect(wrapper.emitted('update:schoolYear')).toEqual([[116], [null]])
    // 頁首另外選了學期：這裡不能改，但要寫出來，才不會以為看的是整學年。
    await wrapper.setProps({ schoolYear: 116, semester: 1 })
    expect(optionsOf(wrapper, 'year').slice(0, 4)).toEqual(['所有學年的上學期', '118 上學期', '117 上學期', '116 上學期'])
    expect((wrapper.get('[data-test="stats-compact-year"]').element as HTMLSelectElement).value).toBe('116')
    await wrapper.setProps({ schoolYear: undefined })
    expect(wrapper.find('[data-test="stats-compact-year"]').exists()).toBe(false)
  })

  it('校區：看得到兩校以上、這一頁也分校區才有', async () => {
    const { wrapper } = await mountWith(StatsCompactBar, { props: props() })
    expect(optionsOf(wrapper, 'campus')).toEqual(['義華', '明華'])
    await wrapper.get('[data-test="stats-compact-campus"]').setValue('minghua')
    expect(wrapper.emitted('update:campusKey')).toEqual([['minghua']])
    await wrapper.setProps({ campusKeys: ['yihua'] })
    expect(wrapper.find('[data-test="stats-compact-campus"]').exists()).toBe(false)
    await wrapper.setProps({ campusKeys: ['yihua', 'minghua'], campusKey: '' })
    expect(wrapper.find('[data-test="stats-compact-campus"]').exists()).toBe(false)
  })

  it('每個選單都有讀屏用的名稱', async () => {
    const { wrapper } = await mountWith(StatsCompactBar, { props: props() })
    expect(wrapper.findAll('label').map((label) => label.get('.visually-hidden').text())).toEqual(['要看哪一頁統計', '入學學年', '校區'])
  })
})

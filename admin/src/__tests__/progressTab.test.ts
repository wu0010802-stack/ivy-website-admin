// 招生進度（2026-12-23）：打開招生統計的第一頁。資料口徑在後端 test_admissions_progress.py，文字規則在 progressText.test.ts，
// 這裡測畫面：數字連到哪裡、學期與月份怎麼操作、讀不到時怎麼辦、只有一校時少了什麼。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import ProgressTab from '../components/admissions/progress/ProgressTab.vue'
import type { AdmissionsProgress } from '../api/types'
import { admissionsViewer, button, cleanup, deferred, mockGet, mountWith, pathsTo, progressCampusRow, progressCampuses, progressData, progressTerm, queryOf } from './admissionsTestKit'

vi.mock('../utils/csv', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/csv')>()), downloadCsv: vi.fn() }))
import { downloadCsv } from '../utils/csv'

const PROGRESS = '/admin/admissions/progress'
const CAMPUSES = `${PROGRESS}/campuses`
const ALL = ['yihua', 'minghua']

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-23T12:00:00+08:00'))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(downloadCsv).mockClear()
})

type Dom = Omit<DOMWrapper<Element>, 'exists'>
const cells = (row: Dom) => row.findAll('th, td').map((cell) => cell.text())
const href = (wrapper: VueWrapper | Dom, selector: string) => decodeURIComponent(wrapper.get(selector).attributes('href') ?? '')
const mountProgress = (data: AdmissionsProgress | (() => unknown) = progressData(), changes: Record<string, unknown> = {}, options: Record<string, unknown> = {}) => {
  const get = mockGet({ [PROGRESS]: data, [CAMPUSES]: progressCampuses() })
  return mountWith(ProgressTab, { props: { campusKey: 'yihua', campusKeys: ALL, active: true, ...changes }, ...options }).then((mounted) => ({ ...mounted, get }))
}
const lastDownload = () => vi.mocked(downloadCsv).mock.calls.at(-1)!

describe('招生進度：一句話與四個數字', () => {
  it('只帶校區去讀；四個數字各寫上一段與這個月到今天幾位，點了就是那幾位', async () => {
    const { wrapper, get } = await mountProgress(progressData({ contact: { total: 7, due: 4, due_since: '2026-12-02', never: 3, never_since: '2026-11-28' } }))
    expect(queryOf(pathsTo(get, `${PROGRESS}?`)[0]!).toString()).toBe('campus_key=yihua')
    expect(wrapper.get('[data-test="progress-lede"]').text().replace(/\s+/g, '')).toMatch(/^近30天參觀23位，比前30天多5位；收到12位預繳。/)
    const text = (key: string) => wrapper.get(`[data-test="progress-figure-${key}"]`).text().replace(/\s+/g, '')
    expect(text('visits')).toBe('參觀23位前30天18位12月到今天16位')
    // 這個月「收到」幾位看發生的那天（happened），不是這個月來參觀的人裡有幾位預繳。
    expect(text('deposits')).toBe('收到預繳12位前30天5位12月到今天10位另有1位退出')
    expect(text('enrollments')).toBe('完成註冊2位前30天4位12月到今天2位')
    // 還在考慮＝各學期相加，不限最近參觀的。
    expect(text('open')).toBe('還在考慮9位現在，不限哪天參觀7位該聯絡了')
    for (const event of ['visits', 'deposits', 'enrollments']) {
      expect(href(wrapper, `[data-test="progress-figure-${event}"]`)).toBe(`/admissions?campus=yihua&sy=all&tab=records&recent=${event}`)
    }
    expect(href(wrapper, '[data-test="progress-figure-open"]')).toBe('/admissions-stats?campus=yihua&sub=nodeposit&nd=open')
    expect(wrapper.text()).toContain('2026/11/24–2026/12/23')
  })

  it('沒有招生資料權限的人：三個數字連到各月各年級的統計表，不給點了會被擋的連結', async () => {
    const user = { ...admissionsViewer(), effective_capabilities: ['admissions.stats'] }
    const { wrapper } = await mountProgress(progressData(), {}, { user })
    expect(href(wrapper, '[data-test="progress-figure-deposits"]')).toBe('/admissions-stats?campus=yihua&sub=class')
  })

  it('才剛開始記（不能比）：不寫上一段；讀的時候照版面放骨架', async () => {
    const slow = deferred<AdmissionsProgress>()
    const { wrapper } = await mountProgress(() => slow.promise)
    expect(wrapper.find('[data-test="progress-skeleton"]').exists()).toBe(true)
    slow.resolve(progressData({ recent: { ...progressData().recent, comparable: false } }))
    await flushPromises()
    expect(wrapper.find('[data-test="progress-skeleton"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="progress-figures"]').text()).not.toContain('前 30 天')
  })

  it('還沒有招生訪視：說明怎樣才會有數字，不放一排 0；要處理的（例如還沒標記到場）照列', async () => {
    const { wrapper } = await mountProgress(progressData({ visits: 0, months: [], terms: [], unmarked: 4, last_year: null }))
    expect(wrapper.get('[data-test="progress-lede"]').text()).toBe('義華還沒有招生訪視。')
    expect(wrapper.text()).toContain('新增訪視，或在參觀案件標記家長已到場後，這裡就會有數字。')
    expect(wrapper.find('[data-test="progress-figures"]').exists()).toBe(false)
    expect(wrapper.find('figure.months').exists()).toBe(false)
    expect(wrapper.get('[data-test="progress-todo-unmarked"]').text()).toContain('4 筆預約過了參觀時間，還沒標記到場')
  })

  it('讀不到：寫哪一校讀不到，按重新載入恢復；換校區讀不到不留別校的數字', async () => {
    let fail = true
    const { wrapper } = await mountProgress(() => { if (fail) throw new Error('network'); return progressData() })
    expect(wrapper.get('.load-failure').text()).toContain('讀不到義華的招生進度。')
    fail = false
    await button(wrapper, '重新載入')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.load-failure').exists()).toBe(false)
    expect(wrapper.find('[data-test="progress-figures"]').exists()).toBe(true)
    fail = true
    await wrapper.setProps({ campusKey: 'minghua' })
    await flushPromises()
    expect(wrapper.find('[data-test="progress-figures"]').exists()).toBe(false)
    expect(wrapper.get('.load-failure').text()).toContain('讀不到明華的招生進度。')
  })
})

describe('招生進度：要處理的', () => {
  it('沒有事情：說現在沒有，也說看的是什麼（不是壞掉）', async () => {
    const { wrapper } = await mountProgress()
    expect(wrapper.find('[data-test="progress-todo"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="progress-fine"]').text()).toContain('現在沒有要處理的事。')
  })

  it('有事情：一件一項，連到能處理的地方；沒填的欄位一項一顆', async () => {
    const { wrapper } = await mountProgress(progressData({ unmarked: 2, missing: { term: 0, grade: 0, category: 4, guide: 9, reason: 0, enroll: 0, follow_up: 0, withdraw_reason: 0 } }))
    expect(wrapper.findAll('[data-test="progress-todo"] > li')).toHaveLength(2)
    expect(href(wrapper, '[data-test="progress-todo-unmarked"] a')).toMatch(/^\/visit-requests\?/)
    // 窄的畫面要處理的排在學期表上面：DOM 也照這個順序，鍵盤走的才和看到的一樣。
    const order = wrapper.get('[data-test="progress-todo"]').element.compareDocumentPosition(wrapper.get('[data-test="progress-terms"]').element)
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const chips = wrapper.findAll('[data-test="progress-todo-missing"] a')
    expect(chips.map((item) => item.text())).toEqual(['帶參觀老師 9', '來源分類 4'])
    expect(chips[0]!.attributes('href')).toContain('miss=guide')
  })

  it('沒有參觀案件權限的人：事情照寫，沒有「去標記」', async () => {
    const user = { ...admissionsViewer(), effective_capabilities: ['admissions.read', 'admissions.stats'] }
    const { wrapper } = await mountProgress(progressData({ unmarked: 2 }), {}, { user })
    expect(wrapper.get('[data-test="progress-todo-unmarked"]').text()).toContain('2 筆預約過了參觀時間')
    expect(wrapper.find('[data-test="progress-todo-unmarked"] a').exists()).toBe(false)
  })
})

describe('招生進度：各入學學期', () => {
  const table = (wrapper: VueWrapper) => wrapper.get('[data-test="progress-terms"]')
  const termRow = (wrapper: VueWrapper, name: string) => table(wrapper).findAll('tbody:not(.terms__grades) tr').find((row) => row.text().includes(name))!

  it('舊到新列還沒結束的學期；主要在招的那一學期展開各年級，離目標寫還差幾位與預估／目標', async () => {
    const { wrapper } = await mountProgress()
    expect(table(wrapper).findAll('.terms__name').map((item) => item.text())).toEqual(['115 上學期', '116 上學期'])
    expect(termRow(wrapper, '116 上學期').find('button').attributes('aria-expanded')).toBe('true')
    expect(termRow(wrapper, '115 上學期').find('button').attributes('aria-expanded')).toBe('false')
    expect(termRow(wrapper, '116 上學期').get('.terms__gap').text()).toContain('還差 56')
    expect(termRow(wrapper, '116 上學期').get('.terms__gap').text()).toContain('預估 144／目標 200')
    const grades = table(wrapper).findAll('.terms__grades')[1]!.findAll('tr').map((row) => cells(row).map((text) => text.replace(/\s+/g, '')))
    expect(grades[0]!.slice(1)).toEqual(['10', '4', '6', '0', '還差266／32'])
    expect(grades[2]!.at(-1)).toBe('剛好53／53')
    expect(grades[3]!.at(-1)).toBe('多353／50')
    // 未滿 2 歲照列，沒有目標就空著。
    expect(grades[4]![0]).toContain('未滿2歲')
    expect(grades[4]!.at(-1)).toBe('')
  })

  it('還在考慮的人數連到同一校、同一學期的名單；0 位不做成連結', async () => {
    const { wrapper } = await mountProgress(progressData({ terms: [progressTerm({ school_year: 115, semester: 1, visits: 3, deposits: 3 }), progressTerm({ visits: 5, open: 5 })] }))
    expect(href(termRow(wrapper, '116 上學期'), 'a')).toBe('/admissions-stats?campus=yihua&sub=nodeposit&nd=open&sy=116&sem=1')
    expect(termRow(wrapper, '115 上學期').find('a').exists()).toBe(false)
  })

  it('離目標那一欄不留空白：正在讀的學期寫已開學；沒填入學學期的給一顆去補；說清楚舊生先當成都會續讀', async () => {
    const terms = [...progressData().terms, progressTerm({ school_year: null, semester: null, starts_on: null, visits: 4, open: 4 })]
    const { wrapper } = await mountProgress(progressData({ terms }))
    expect(termRow(wrapper, '115 上學期').get('.terms__gap').text()).toBe('已開學')
    expect(href(termRow(wrapper, '沒填入學學期').get('.terms__gap'), 'a')).toBe('/admissions?campus=yihua&sy=all&tab=records&miss=term')
    expect(wrapper.text()).toContain('離目標先當舊生都會續讀，只扣掉編班表上標了「下學年不讀」的。')
    expect(wrapper.find('[data-test="progress-no-seats"]').exists()).toBe(false)
  })

  it('自己開關過的照自己的；已經結束的學期收在一顆按鈕後面', async () => {
    const { wrapper } = await mountProgress()
    await termRow(wrapper, '116 上學期').get('button').trigger('click')
    expect(termRow(wrapper, '116 上學期').get('button').attributes('aria-expanded')).toBe('false')
    const more = wrapper.get('.terms__more')
    expect(more.text()).toBe('看已經結束的 1 個學期')
    await more.trigger('click')
    expect(table(wrapper).findAll('.terms__name').map((item) => item.text())).toEqual(['114 下學期', '115 上學期', '116 上學期'])
    expect(termRow(wrapper, '116 上學期').get('button').attributes('aria-expanded')).toBe('false')
    expect(wrapper.get('.terms__more').text()).toBe('收起已經結束的學期')
  })

  it('沒填入學學期的自成一列、沒有名單連結；都沒用編班表就沒有「離目標」這一欄；有去年的統計就寫最後招到幾位', async () => {
    const { wrapper } = await mountProgress(progressData({
      terms: [progressTerm({ visits: 5, open: 5 }), progressTerm({ school_year: null, semester: null, starts_on: null, visits: 2, open: 2 })],
      last_year: { school_year: 115, semester: 1, visits: 120, deposits: 50, registered: 44, as_of: '2026-09-15' },
    }))
    expect(table(wrapper).findAll('thead th').map((th) => th.text())).toEqual(['入學學期', '參觀', '還在考慮', '預繳', '註冊'])
    expect(termRow(wrapper, '沒填入學學期').find('a').exists()).toBe(false)
    expect(wrapper.get('[data-test="progress-last-year"]').text()).toBe('上一屆（115 上學期）最後：參觀 120、預繳 50、註冊 44（園方統計表，算到 2026/09/15；和上面後台記錄的來源不同）。')
    // 說怎麼樣才會有「離目標」，連到編班與缺額的那一學年。
    expect(wrapper.get('[data-test="progress-no-seats"]').text()).toContain('這裡還沒有離目標還差幾位')
    expect(href(wrapper, '[data-test="progress-no-seats"] a')).toBe('/admissions?campus=yihua&sy=115&tab=roster')
  })
})

describe('招生進度：每個月參觀的孩子，現在到哪一步', () => {
  const readout = (wrapper: VueWrapper) => wrapper.get('[data-test="progress-months-readout"]').text().replace(/\s+/g, '')
  const legend = (wrapper: VueWrapper) => wrapper.findAll('.months__legend li').map((item) => item.text().replace(/\s+/g, ''))

  it('沒選月份時寫合計；左右鍵一個月一個月看，圖例跟著換數字，讀屏聽得到同一句；Esc 回到合計', async () => {
    const { wrapper } = await mountProgress()
    expect(readout(wrapper)).toBe('2個月參觀36位')
    expect(legend(wrapper)).toEqual(['已註冊3', '已預繳還沒註冊12', '還在考慮15', '沒有繼續6'])
    const chart = wrapper.get('.months__chart')
    await chart.trigger('keydown', { key: 'ArrowRight' })
    expect(readout(wrapper)).toBe('115年12月參觀16位還沒過完')
    expect(chart.attributes('aria-valuetext')).toBe('115 年 12 月，還沒過完，參觀 16 位，已註冊 0、已預繳還沒註冊 7、還在考慮 9、沒有繼續 0')
    await chart.trigger('keydown', { key: 'ArrowLeft' })
    expect(readout(wrapper)).toBe('115年11月參觀20位')
    expect(legend(wrapper)).toEqual(['已註冊3', '已預繳還沒註冊5', '還在考慮6', '沒有繼續6'])
    await chart.trigger('keydown', { key: 'ArrowLeft' })
    expect(chart.attributes('aria-valuenow')).toBe('1')
    await chart.trigger('keydown', { key: 'Escape' })
    expect(readout(wrapper)).toBe('2個月參觀36位')
  })

  it('每一根的高照參觀數、四段照人數；0 位的那一段不畫', async () => {
    const { wrapper } = await mountProgress()
    const bars = wrapper.findAll('.months__bar')
    expect(bars.map((bar) => bar.attributes('style'))).toEqual(['height: 100%;', 'height: 80%;'])
    expect(bars[0]!.findAll('.months__part').map((part) => [part.classes().at(-1), part.attributes('style')])).toEqual([
      ['is-none', 'flex-grow: 6;'], ['is-open', 'flex-grow: 6;'], ['is-deposited', 'flex-grow: 5;'], ['is-enrolled', 'flex-grow: 3;'],
    ])
    expect(bars[1]!.findAll('.months__part').map((part) => part.classes().at(-1))).toEqual(['is-open', 'is-deposited'])
  })

  it('每月數字的表新到舊；還沒滿 30 天的寫「還沒滿」，匯出留空白', async () => {
    const { wrapper } = await mountProgress()
    const rows = wrapper.findAll('.months__rows tbody tr').map(cells)
    expect(rows.map((row) => row[0])).toEqual(['115.12到今天', '115.11'])
    expect(rows[0]!.slice(1)).toEqual(['16', '0', '7', '9', '0', '還沒滿', '10', '2', '1'])
    expect(rows[1]!.slice(1)).toEqual(['20', '3', '5', '6', '6', '6／19', '5', '3', '0'])
    await wrapper.get('[data-test="progress-months-csv"]').trigger('click')
    const [name, text] = lastDownload()
    expect(name).toBe('招生統計-每月參觀與現況-義華-2026-12-23.csv')
    expect(text.split('\r\n').slice(0, 3)).toEqual([
      '\uFEFF參觀月份,參觀,已註冊,已預繳還沒註冊,還在考慮,沒有繼續,30 天內預繳,當月收到預繳,當月註冊,當月退出',
      '115年12月,16,0,7,9,0,,10,2,1', '115年11月,20,3,5,6,6,6,5,3,0',
    ])
  })
})

describe('招生進度：管道與各校', () => {
  it('管道占比用全部參觀的人當分母（可以複選，相加會超過 100%）', async () => {
    const { wrapper } = await mountProgress()
    const rows = wrapper.get('[data-test="progress-channels"]').findAll('tbody tr').map((row) => cells(row).filter(Boolean))
    expect(rows).toEqual([['網路上看到', '20', '40%', '8'], ['親友介紹', '15', '30%', '5'], ['未填寫', '20', '40%', '3']])
    expect(wrapper.text()).toContain('可以複選，占比相加會超過 100%。')
  })

  it('各校：目前這一校不做成連結，其他校按了換過去；沒用編班表、沒設目標各寫原因，不寫 0', async () => {
    const seats = { estimate: 144, target: 200, gap: -56, grades: [], next_tier: 'base' as const, next_tier_short: 46 }
    mockGet({
      [PROGRESS]: progressData(),
      [CAMPUSES]: progressCampuses([
        progressCampusRow('yihua', { visits: { current: 23, previous: 18 }, deposits: { current: 12, previous: 5 }, intake: { ...progressCampusRow('yihua').intake, visits: 18, deposits: 9 }, seats, contact: 7 }),
        progressCampusRow('minghua'), progressCampusRow('renwu', { seats: { ...seats, target: null, gap: null } }),
      ]),
    })
    const { wrapper } = await mountWith(ProgressTab, { props: { campusKey: 'yihua', campusKeys: ALL, active: true } })
    const rows = wrapper.get('[data-test="campus-progress"]').findAll('tbody tr')
    expect(rows.map(cells)).toEqual([['義華', '23', '12', '還差 56預繳 9', '7'], ['明華', '0', '0', '沒用編班表預繳 0', '0'], ['仁武', '0', '0', '沒設目標預繳 0', '0']])
    expect(rows[0]!.get('th').find('a').exists()).toBe(false)
    expect(rows[0]!.classes()).toContain('is-current')
    expect(href(rows[0]!, 'td a')).toBe('/admissions-stats?campus=yihua&sub=nodeposit')
    expect(href(rows[1]!, 'th a')).toBe('/admissions-stats?campus=minghua')
  })

  it('只看得到一校：不讀各校、沒有各校那一塊', async () => {
    const { wrapper, get } = await mountProgress(progressData(), { campusKeys: ['yihua'] })
    expect(pathsTo(get, CAMPUSES)).toEqual([])
    expect(wrapper.find('[data-test="campus-progress"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('五校比較')
  })

  it('各校讀不到：只有那一塊寫讀不到，其他照常', async () => {
    mockGet({ [PROGRESS]: progressData(), [CAMPUSES]: () => { throw new Error('network') } })
    const { wrapper } = await mountWith(ProgressTab, { props: { campusKey: 'yihua', campusKeys: ALL, active: true } })
    expect(wrapper.findAll('.load-failure')).toHaveLength(1)
    expect(wrapper.get('.load-failure').text()).toContain('讀不到各校的進度。')
    expect(wrapper.find('[data-test="progress-figures"]').exists()).toBe(true)
  })

  it('各校重讀失敗：剛才的數字留著，也說是剛才的', async () => {
    let fail = false
    mockGet({ [PROGRESS]: progressData(), [CAMPUSES]: () => { if (fail) throw new Error('network'); return progressCampuses() } })
    const { wrapper } = await mountWith(ProgressTab, { props: { campusKey: 'yihua', campusKeys: ALL, active: true } })
    fail = true
    ;(wrapper.vm as unknown as { invalidate: () => void }).invalidate()
    await flushPromises()
    expect(wrapper.get('.load-failure').text()).toContain('下面還是剛才的')
    expect(wrapper.find('[data-test="campus-progress"]').exists()).toBe(true)
  })
})

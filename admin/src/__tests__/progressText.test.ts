// 招生進度（2026-12-23）的文字與判斷：那一句話怎麼說、要處理的列哪些、每個月分成哪四段。
import { describe, expect, it } from 'vitest'
import { changeText, gapText, ledeOf, monthColumns, noEarlyText, rosterYear, statusCounts, termName, todosOf, type Lede } from '../admissions/progressText'
import type { AdmissionsProgress } from '../api/types'
import { progressData, progressTerm } from './admissionsTestKit'

const say = (lede: Lede) => lede.map((parts) => parts.map((part) => part.text).join('')).join('')
const recent = (changes: Partial<AdmissionsProgress['recent']> = {}) => ({ ...progressData().recent, ...changes })
const context = (changes = {}) => ({ campus: 'yihua', canOpenCases: true, canOpenRecords: true, ...changes })
const todos = (changes: Partial<AdmissionsProgress>, options = {}) => todosOf(progressData(changes), context(options))

describe('開頭那一句話', () => {
  it('最近參觀幾位、比上一段多或少幾位（不寫百分比），收到幾位預繳，主要在招的學期離目標還差幾位', () => {
    expect(say(ledeOf(progressData()))).toBe('近 30 天參觀 23 位，比前 30 天多 5 位；收到 12 位預繳。116 上學期入學的目前預繳 9 位，離目標還差 56 位。')
    expect(say(ledeOf(progressData({ recent: recent({ visits: { current: 13, previous: 18 } }) })))).toContain('參觀 13 位，比前 30 天少 5 位；')
    expect(say(ledeOf(progressData({ recent: recent({ visits: { current: 18, previous: 18 } }) })))).toContain('參觀 18 位，和前 30 天一樣；')
  })

  it('每一塊自己不換行：斷行只會斷在標點後面；粗體只給數字', () => {
    const lede = ledeOf(progressData())
    for (const parts of lede) expect(parts.map((part) => part.text).join('')).toMatch(/[，；。]$/)
    expect(lede.flat().filter((part) => part.strong).map((part) => part.text)).toEqual(['23', '12', '9', '56'])
  })

  it('才剛開始記、還不到兩段：不比，直接接下一句', () => {
    expect(say(ledeOf(progressData({ recent: recent({ comparable: false, visits: { current: 5, previous: 0 } }) })))).toMatch(/^近 30 天參觀 5 位；收到 12 位預繳。/)
    expect(changeText({ current: 5, previous: 0 }, { days: 30, comparable: false })).toBe('')
  })

  it('最近沒有人來：說沒有人，不寫「參觀 0 位」；上一段有人就寫有幾位', () => {
    expect(say(ledeOf(progressData({ recent: recent({ visits: { current: 0, previous: 4 } }) })))).toMatch(/^近 30 天還沒有人來參觀，前 30 天有 4 位；/)
    expect(say(ledeOf(progressData({ recent: recent({ visits: { current: 0, previous: 0 } }) })))).toMatch(/^近 30 天還沒有人來參觀；收到 /)
  })

  it('目標：剛好、超過各有說法；沒用編班表或沒設齊目標就不提離目標', () => {
    const main = (seats: ReturnType<typeof progressTerm>['seats']) => say(ledeOf(progressData({ terms: [progressTerm({ deposits: 9, seats })] })))
    const seats = progressData().terms[2]!.seats!
    expect(main({ ...seats, gap: 0 })).toMatch(/目前預繳 9 位，剛好達到目標。$/)
    expect(main({ ...seats, gap: 3 })).toMatch(/目前預繳 9 位，已經比目標多 3 位。$/)
    expect(main({ ...seats, gap: null, target: null })).toMatch(/目前預繳 9 位。$/)
    expect(main(null)).toMatch(/目前預繳 9 位。$/)
  })

  it('gapText、termName', () => {
    expect([gapText(-56), gapText(0), gapText(3), gapText(null), gapText(undefined)]).toEqual(['還差 56', '剛好', '多 3', null, null])
    expect(termName({ school_year: 116, semester: 1 })).toBe('116 上學期')
    expect(termName({ school_year: null, semester: null })).toBe('沒填入學學期')
  })
})

describe('要處理的：只列處理了就會消失的事', () => {
  it('都沒有：空的', () => {
    expect(todos({})).toEqual([])
  })

  it('依序是還沒標記到場、該聯絡、已預繳該聯絡、開學了還沒註冊、編班表沒跟上、沒設目標、沒填的資料', () => {
    const terms = progressData().terms.map((term) => (term.seats ? { ...term, seats: { ...term.seats, gap: null, target: null } } : term))
    const list = todos({
      unmarked: 3, roster_stale: 2, terms, contact: { total: 7, due: 4, due_since: '2026-12-02', never: 3, never_since: '2026-11-28' },
      missing: { term: 0, grade: 1, category: 4, guide: 9, reason: 0, enroll: 5, follow_up: 6, withdraw_reason: 2 },
    })
    expect(list.map((item) => item.key)).toEqual(['unmarked', 'contact', 'follow-up', 'enroll', 'roster', 'target', 'missing'])
    const [unmarked, contact, followUp, enroll, roster, target, missing] = list
    expect(unmarked!.fact).toBe('3 筆預約過了參觀時間，還沒標記到場')
    expect(contact!.fact).toBe('7 位家長該聯絡了')
    expect(contact!.advice).toBe('約好的時間到了 4 位（最早 12/02）、參觀後還沒排聯絡時間 3 位（最早 11/28 參觀）。')
    expect(contact!.links).toEqual([{ label: '看名單', to: { path: '/admissions-stats', query: { campus: 'yihua', sub: 'nodeposit' } } }])
    // 已預繳的不在上面那份名單裡，另外一條。
    expect(followUp!.fact).toBe('6 位已預繳的家長，約好聯絡的時間到了')
    expect(followUp!.links[0]!.to).toEqual({ path: '/admissions', query: { campus: 'yihua', sy: 'all', tab: 'records', miss: 'follow_up' } })
    // 點過去就是同一批：不分入學學期，帶要補哪一項。
    expect(enroll!.links[0]!.to).toEqual({ path: '/admissions', query: { campus: 'yihua', sy: 'all', tab: 'records', miss: 'enroll' } })
    expect(roster!.advice).toContain('會少算這 2 位')
    expect(target!.fact).toBe('還沒設 116 上學期的招生目標')
    expect(missing!.links.map((link) => link.label)).toEqual(['帶參觀老師 9', '來源分類 4', '班別 1', '退出原因 2'])
    expect(missing!.links.at(-1)!.to).toEqual({ path: '/admissions', query: { campus: 'yihua', sy: 'all', tab: 'records', miss: 'withdraw_reason' } })
    // 入學學期沒填的，影響和其他欄位不一樣：有才提。
    expect(missing!.advice).toBe('沒填的在各張統計表裡只會列成「未填寫」。')
    const [term] = todos({ missing: { term: 3, grade: 0, category: 0, guide: 0, reason: 0, enroll: 0, follow_up: 0, withdraw_reason: 0 } })
    expect(term!.advice).toContain('沒填入學學期的，選哪一個學年都不會算到')
  })

  it('只有一種該聯絡的，就只寫那一種', () => {
    const [due] = todos({ contact: { total: 2, due: 2, due_since: '2026-12-20', never: 0, never_since: null } })
    expect(due!.advice).toBe('約好的時間到了 2 位（最早 12/20）。')
    const [never] = todos({ contact: { total: 1, due: 0, due_since: null, never: 1, never_since: '2026-12-10' } })
    expect(never!.advice).toBe('參觀後還沒排聯絡時間 1 位（最早 12/10 參觀）。')
  })

  it('「最早」不是今年的寫年份：提早一年來看的，「12/20 參觀」會被讀成三天前', () => {
    const [item] = todos({ contact: { total: 2, due: 1, due_since: '2025-12-22', never: 1, never_since: '2025-12-20' } })
    expect(item!.advice).toBe('約好的時間到了 1 位（最早 2025/12/22）、參觀後還沒排聯絡時間 1 位（最早 2025/12/20 參觀）。')
  })

  it('打不開參觀案件或訪視明細的人：事情照寫，沒有點了會被擋的連結', () => {
    const list = todos({ unmarked: 1, missing: { term: 1, grade: 0, category: 0, guide: 0, reason: 0, enroll: 1, follow_up: 0, withdraw_reason: 0 } }, { canOpenCases: false, canOpenRecords: false })
    expect(list.map((item) => item.key)).toEqual(['unmarked', 'enroll', 'missing'])
    expect(list.flatMap((item) => item.links)).toEqual([])
  })

  it('下一個 8 月的缺額在編班頁「前一學年」那一頁：連結停在 115，照直覺選 116 會看到 117 的', () => {
    expect(rosterYear(progressData())).toBe(115)
    // 沒用編班表、主要在招的又不是下一個 8 月（115 下學期）：一樣是現在這一學年，不能推成已經結束的 114。
    const spring = { ...progressData(), terms: [], main_term: { school_year: 115, semester: 2 } }
    expect(rosterYear(spring)).toBe(115)
    const on = (date_to: string) => rosterYear({ recent: { date_to } })
    expect([on('2027-01-05'), on('2027-07-31'), on('2027-08-01')]).toEqual([115, 115, 116])
    const [roster] = todos({ roster_stale: 1 })
    expect(roster!.links[0]!.to).toEqual({ path: '/admissions', query: { campus: 'yihua', sy: '115', tab: 'roster' } })
  })
})

describe('每個月參觀的孩子分成四段', () => {
  it('四段加起來剛好是參觀數（一位孩子只在一段）', () => {
    for (const row of [...progressData().months, ...progressData().terms]) {
      expect(Object.values(statusCounts(row)).reduce((sum, value) => sum + value, 0), 'month' in row ? row.month : `${row.school_year}`).toBe(row.visits)
    }
    expect(statusCounts(progressData().months[0]!)).toEqual({ enrolled: 3, deposited: 5, open: 6, none: 6 })
  })

  it('沒有「30 天內預繳」的月份：最後來的人還沒滿 30 天寫「還沒滿」，更早的（沒有人來、整月都是補登的）寫「—」', () => {
    const text = (month: string, today = '2026-12-23') => noEarlyText(month, 30, today)
    expect([text('115.12'), text('115.11'), text('115.10')]).toEqual(['還沒滿', '還沒滿', '—'])
    // 11 月最後一天是 30 日：12-30 滿 30 天。
    expect([text('115.11', '2026-12-29'), text('115.11', '2026-12-30')]).toEqual(['還沒滿', '—'])
  })

  it('第一根與每年 1 月寫年份；只有這個月標「還沒過完」', () => {
    const base = progressData().months[0]!
    const columns = monthColumns(['115.11', '115.12', '116.01', '116.02'].map((month) => ({ ...base, month })), '2027-01-15')
    expect(columns.map((column) => [column.label, column.year, column.current])).toEqual([
      ['11', '115年', false], ['12', '', false], ['1', '116年', true], ['2', '', false],
    ])
  })
})

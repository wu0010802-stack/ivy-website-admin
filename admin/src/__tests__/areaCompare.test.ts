// 區域分析的同比環比與資料期別（2026-12-07）：里卡片每個數字下面的「比上月／比去年同月／比前一年／近 3 個月」小字、
// 半徑總結多出來的兩句、頁首把「資料時間（打開頁面的時刻）」換成各里人口實際的月份。
import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import VillageCard from '../components/admissions/area/VillageCard.vue'
import {
  changeText, flowCompareLines, populationPeriodText, stockCompareLines, trendsSummary,
} from '../components/admissions/area/areaFormat'
import { villageFacts, type FactRow, type FactsSources, type VillageFacts } from '../components/admissions/area/villageFacts'
import type { AdmissionsArea, AreaTrends } from '../api/types'
import {
  areaEnrolled, areaKindergartens, areaOpportunity, areaStats, areaTrends, noCompare, villageBoundaries,
} from './admissionsTestKit'

const MINUS = '−'
type Compare = AreaTrends['villages'][number]['compare']

const sources = (trends: AreaTrends): FactsSources => ({
  boundaries: villageBoundaries(),
  area: areaStats() as AdmissionsArea,
  opportunity: areaOpportunity(),
  opportunityFailed: false,
  trends,
  trendsFailed: false,
  enrolled: areaEnrolled(),
  enrolledFailed: false,
  kindergartens: areaKindergartens(),
  radiusKm: 3,
})
/** 本揚里（2–5 歲 317、0–1 歲 90、近 12 個月出生 36、淨遷入 −122）換上這份 compare。 */
const benyang = (compare: Partial<Compare>, changes: Partial<AreaTrends['villages'][number]> = {}): AreaTrends => {
  const trends = areaTrends()
  Object.assign(trends.villages[0]!, changes, { compare: { ...noCompare(), ...compare } })
  return trends
}
const lines = (facts: VillageFacts, label: string): string[] | undefined =>
  facts.kids.rows.find((row: FactRow) => row.label === label)?.compare

describe('差多少的寫法', () => {
  it('帶正負號；基期 20 以上才附百分比；一樣多寫 0', () => {
    expect(changeText(317, 301)).toBe('+16（+5.3%）')
    expect(changeText(36, 45)).toBe(`${MINUS}9（${MINUS}20.0%）`)
    expect(changeText(8, 11)).toBe(`${MINUS}3`) // 基期不到 20：比例會亂跳，只寫差幾位
    expect(changeText(20, 20)).toBe('0')
    expect(changeText(317, 301, { percent: false })).toBe('+16')
  })

  it('人數（2–5 歲、0–1 歲）：比上月只寫差幾位，比去年同月附百分比；沒得比的那句不出現', () => {
    expect(stockCompareLines(317, 319, 301)).toEqual([`比上月 ${MINUS}2`, '比去年同月 +16（+5.3%）'])
    expect(stockCompareLines(90, 90, 104)).toEqual(['和上月一樣', `比去年同月 ${MINUS}14（${MINUS}13.5%）`])
    expect(stockCompareLines(317, null, 317)).toEqual(['和去年同月一樣'])
    expect(stockCompareLines(317, null, null)).toEqual([])
    expect(stockCompareLines(null, 319, 301)).toEqual([])
  })

  it('流量（出生、結婚）：比前一年一句、近 3 個月一句', () => {
    expect(flowCompareLines(36, { prev_12m: 45, last_3m: 8, prev_3m: 11, year_ago_3m: 12 }, '位')).toEqual([
      `比前一年 ${MINUS}9（${MINUS}20.0%）`,
      `近 3 個月 8 位：比前 3 個月 ${MINUS}3・比去年同期 ${MINUS}4`,
    ])
    // 前一年沒得比（缺月或里界調整過）：只剩近 3 個月；近 3 個月只有自己時只寫數字。
    expect(flowCompareLines(36, { prev_12m: null, last_3m: 8, prev_3m: 8, year_ago_3m: null }, '位')).toEqual([
      '近 3 個月 8 位：和前 3 個月一樣',
    ])
    expect(flowCompareLines(36, { prev_12m: null, last_3m: 8, prev_3m: null, year_ago_3m: null }, '位')).toEqual(['近 3 個月 8 位'])
    expect(flowCompareLines(null, { prev_12m: 45, last_3m: null, prev_3m: null, year_ago_3m: null }, '位')).toEqual([])
  })

  it('淨遷入有正有負：數字帶正負號、不寫百分比', () => {
    expect(
      flowCompareLines(-122, { prev_12m: -150, last_3m: -20, prev_3m: -31, year_ago_3m: -25 }, '人', { signed: true }),
    ).toEqual(['比前一年 +28', `近 3 個月 ${MINUS}20 人：比前 3 個月 +11・比去年同期 +5`])
  })
})

describe('里卡片的同比環比', () => {
  it('2–5 歲、0–1 歲、出生、結婚、淨遷入各自帶比較的小字；原本的數值與小字不變', () => {
    const facts = villageFacts('64000050015', sources(benyang({
      children_month_ago: 319, children_year_ago: 301, infants_month_ago: 90, infants_year_ago: 104,
      births: { prev_12m: 45, last_3m: 8, prev_3m: 11, year_ago_3m: 12 },
      marriages: { prev_12m: 30, last_3m: 6, prev_3m: 6, year_ago_3m: null },
      migration: { prev_12m: -150, last_3m: -20, prev_3m: -31, year_ago_3m: -25 },
    }, { marriages_12m: 27 })))!
    expect(lines(facts, '2–5 歲')).toEqual([`比上月 ${MINUS}2`, '比去年同月 +16（+5.3%）'])
    expect(lines(facts, '0–1 歲')).toEqual(['和上月一樣', `比去年同月 ${MINUS}14（${MINUS}13.5%）`])
    expect(lines(facts, '近 12 個月出生')).toEqual([
      `比前一年 ${MINUS}9（${MINUS}20.0%）`, `近 3 個月 8 位：比前 3 個月 ${MINUS}3・比去年同期 ${MINUS}4`,
    ])
    expect(lines(facts, '近 12 個月結婚')).toEqual([`比前一年 ${MINUS}3（${MINUS}10.0%）`, '近 3 個月 6 對：和前 3 個月一樣'])
    expect(lines(facts, '近 12 個月淨遷入')).toEqual(['比前一年 +28', `近 3 個月 ${MINUS}20 人：比前 3 個月 +11・比去年同期 +5`])
    const kids = facts.kids.rows.find((row) => row.label === '這一年淨增')!
    expect([kids.value, kids.detail, kids.compare]).toEqual(['+36（+12.8%）', '增加多', undefined])
  })

  it('沒得比（compare 全是 null）：每一列都沒有比較的小字', () => {
    const facts = villageFacts('64000050015', sources(areaTrends()))!
    expect(facts.kids.rows.every((row) => row.compare === undefined)).toBe(true)
  })

  it('合併組的 0–1 歲：卡片寫的是半徑內組員的人數，和整組的比較對不上就不比；2–5 歲本來就是整組，照比', () => {
    const trends = areaTrends()
    const group = trends.villages.find((row) => row.merged)!
    group.compare = { ...noCompare(), children_month_ago: 580, children_year_ago: 560, infants_month_ago: 170, infants_year_ago: 160 }
    const facts = villageFacts('64000020015', sources(trends))!
    expect(facts.kids.rows.find((row) => row.label === '0–1 歲')!.value).toBe('60 位') // 整組是 175 位
    expect(lines(facts, '0–1 歲')).toBeUndefined()
    expect(lines(facts, '2–5 歲')).toEqual(['比上月 +3', '比去年同月 +23（+4.1%）'])
  })
})

describe('里卡片畫出比較的小字', () => {
  const wrappers: VueWrapper[] = []
  afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.unmount())
    wrappers.length = 0
  })

  it('每一句一行，排在數值與原本的小字下面', () => {
    const facts = villageFacts('64000050015', sources(benyang({ children_month_ago: 319, children_year_ago: 301 })))!
    const wrapper = mount(VillageCard, { props: { facts }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    const row = wrapper.findAll('.village-card__row').find((item) => item.get('dt').text() === '2–5 歲')!
    expect(row.get('.village-card__value').text()).toBe('317 位')
    expect(row.findAll('.village-card__compare').map((item) => item.text())).toEqual([`比上月 ${MINUS}2`, '比去年同月 +16（+5.3%）'])
    const other = wrapper.findAll('.village-card__row').find((item) => item.get('dt').text() === '所得中位數')!
    expect(other.findAll('.village-card__compare')).toHaveLength(0)
  })

  it('右欄很窄，長的一句只在「：」「・」後面換行：每一段各自包成不換行的一塊，整句文字不變', () => {
    const facts = villageFacts('64000050015', sources(benyang({ births: { prev_12m: 45, last_3m: 8, prev_3m: 11, year_ago_3m: 12 } })))!
    const wrapper = mount(VillageCard, { props: { facts }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    const row = wrapper.findAll('.village-card__row').find((item) => item.get('dt').text() === '近 12 個月出生')!
    const [yearLine, recentLine] = row.findAll('.village-card__compare')
    expect(yearLine!.findAll('.village-card__compare-part').map((item) => item.text())).toEqual([`比前一年 ${MINUS}9（${MINUS}20.0%）`])
    expect(recentLine!.findAll('.village-card__compare-part').map((item) => item.text())).toEqual([
      '近 3 個月 8 位：', `比前 3 個月 ${MINUS}3・`, `比去年同期 ${MINUS}4`,
    ])
    expect(recentLine!.text()).toBe(`近 3 個月 8 位：比前 3 個月 ${MINUS}3・比去年同期 ${MINUS}4`)
  })
})

describe('半徑總結的同比環比', () => {
  it('孩子那句後面多一句比上月與去年同月；出生多一句近 3 個月', () => {
    const base = areaTrends()
    const summary = trendsSummary(areaTrends({
      baseline: {
        ...base.baseline!,
        compare: {
          ...noCompare(), children_month_ago: 1412, children_year_ago: 1450,
          births: { prev_12m: 227, last_3m: 41, prev_3m: 47, year_ago_3m: 55 },
        },
      },
    }))!
    // 上一句比的是同一批孩子；這一句比的是 2–5 歲這個年齡層的人數，寫明「人數」免得兩個數字被當成同一件事。
    expect(summary.kids[1]).toBe(`2–5 歲的人數比上月 ${MINUS}12、比去年同月 ${MINUS}50（${MINUS}3.4%）。`)
    expect(summary.births[1]).toBe(`近 3 個月出生 41 位，比前 3 個月 ${MINUS}6（${MINUS}12.8%）、比去年同期 ${MINUS}14（${MINUS}25.5%）。`)
    expect(summary.lines).toContain(summary.kids[1])
    expect(summary.lines).toContain(summary.births[1])
  })

  it('沒得比就不多那兩句', () => {
    const summary = trendsSummary(areaTrends())!
    expect(summary.kids).toHaveLength(1)
    expect(summary.births).toHaveLength(1)
  })
})

describe('頁首的資料期別', () => {
  const NOW = new Date('2026-12-07T12:00:00Z')
  const status = (version: string | null, checked: string | null) => ({ population_version: version, population_checked_at: checked })

  it('已經是上個月的資料：最新一期', () => {
    expect(populationPeriodText(status('115-11', '2026-12-07T01:00:00Z'), NOW)).toBe('各里人口 115 年 11 月・最新一期')
  })

  it('上個月的還沒公布：寫哪個月還沒公布、哪一天查過', () => {
    expect(populationPeriodText(status('115-10', '2026-12-07T01:00:00Z'), NOW)).toBe('各里人口 115 年 10 月・11 月的還沒公布（12/07 查過）')
  })

  it('超過兩天沒查過來源：不說還沒公布，只寫上次查的日期', () => {
    expect(populationPeriodText(status('115-10', '2026-11-20T01:00:00Z'), NOW)).toBe('各里人口 115 年 10 月・上次查來源 11/20')
    expect(populationPeriodText(status('115-10', null), NOW)).toBe('各里人口 115 年 10 月')
  })

  it('月份照台北時間算，跨年也對', () => {
    // 台北 12/1 01:00（UTC 還在 11/30）：上個月是 11 月。
    expect(populationPeriodText(status('115-10', '2026-11-30T16:30:00Z'), new Date('2026-11-30T17:00:00Z')))
      .toBe('各里人口 115 年 10 月・11 月的還沒公布（12/01 查過）')
    expect(populationPeriodText(status('115-11', '2027-01-05T01:00:00Z'), new Date('2027-01-05T03:00:00Z')))
      .toBe('各里人口 115 年 11 月・12 月的還沒公布（01/05 查過）')
    expect(populationPeriodText(status('115-12', '2027-01-05T01:00:00Z'), new Date('2027-01-05T03:00:00Z')))
      .toBe('各里人口 115 年 12 月・最新一期')
  })

  it('落後不只一個月（匯入的是舊檔，或同步出過問題）：不指名哪個月還沒公布，只寫上次查的日期', () => {
    expect(populationPeriodText(status('115-09', '2026-12-07T01:00:00Z'), NOW)).toBe('各里人口 115 年 9 月・上次查來源 12/07')
  })

  it('還沒匯入', () => {
    expect(populationPeriodText(status(null, null), NOW)).toBe('各里人口尚未匯入')
  })
})

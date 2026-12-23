// 各月各年級的參觀、預繳、註冊（2026-12-23）：園方每半年自己在 Excel 做的那張表。
import { describe, expect, it } from 'vitest'
import { fillMonths, monthGradeTable, withEmptyMonths } from '../admissions/monthGrade'
import type { AdmissionsMonthGradeRow } from '../api/types'

const row = (month: string, grade: string | null, counts: Partial<AdmissionsMonthGradeRow> = {}): AdmissionsMonthGradeRow =>
  ({ month, grade, visit: 0, deposit: 0, enrolled: 0, deposit_received: 0, enrolled_received: 0, withdrawn: 0, ...counts })

describe('月份補齊', () => {
  it('中間沒有事情的月份也列；跨年照順序；重複與沒排序的輸入一樣', () => {
    expect(fillMonths(['115.02', '114.11', '115.02'])).toEqual(['114.11', '114.12', '115.01', '115.02'])
    expect(fillMonths([])).toEqual([])
    expect(fillMonths(['115.09'])).toEqual(['115.09'])
  })

  it('一筆年份打錯（差十年以上）：不補空的，只列有資料的，不會拉出幾百列', () => {
    expect(fillMonths(['015.03', '115.09', '115.11'])).toEqual(['015.03', '115.09', '115.11'])
  })

  it('withEmptyMonths：有資料的那一列原封不動，沒有的才用空列', () => {
    const rows = [{ month: '115.01', visit: 3 }, { month: '115.03', visit: 5 }]
    expect(withEmptyMonths(rows, (month) => ({ month, visit: 0 }))).toEqual([{ month: '115.01', visit: 3 }, { month: '115.02', visit: 0 }, { month: '115.03', visit: 5 }])
  })
})

describe('monthGradeTable', () => {
  const rows = [
    row('115.08', '小班', { visit: 4, deposit: 2, enrolled: 1 }),
    row('115.09', '小班', { visit: 2, deposit: 0, deposit_received: 2, enrolled_received: 1 }),
    row('115.09', '未滿 2 歲', { visit: 1 }),
    row('115.09', null, { visit: 1, deposit: 1, deposit_received: 1 }),
  ]

  it('合計在最前面，四個年級固定都有，未滿 2 歲與未填寫有才列、未填寫最後', () => {
    expect(monthGradeTable(rows, 'happened').groups).toEqual(['合計', '幼幼班', '小班', '中班', '大班', '未滿 2 歲', '未填寫'])
    expect(monthGradeTable([row('115.08', '小班', { visit: 1 })], 'happened').groups).toEqual(['合計', '幼幼班', '小班', '中班', '大班'])
  })

  it('指定月份：照那幾個月列，沒有資料的寫 0（各校一起匯出時每一校都列一樣的月份）', () => {
    const months = ['115.07', '115.08', '115.09', '115.10']
    expect(monthGradeTable(rows, 'happened', months).rows.map((item) => [item.month, item.cells.合計!.visit])).toEqual([['115.07', 0], ['115.08', 4], ['115.09', 4], ['115.10', 0]])
    const empty = monthGradeTable([], 'happened', months)
    expect(empty.rows.map((item) => item.month)).toEqual(months)
    expect(empty.total.合計).toEqual({ visit: 0, deposit: 0, enrolled: 0 })
  })

  it('那個月發生的：預繳算在收到的那個月；那個月參觀的孩子：算回參觀的那個月。兩種的參觀數一樣', () => {
    const happened = monthGradeTable(rows, 'happened')
    const cohort = monthGradeTable(rows, 'cohort')
    const of = (table: typeof happened, month: string) => table.rows.find((item) => item.month === month)!.cells['合計']
    expect([of(happened, '115.08'), of(happened, '115.09')]).toEqual([{ visit: 4, deposit: 0, enrolled: 0 }, { visit: 4, deposit: 3, enrolled: 1 }])
    expect([of(cohort, '115.08'), of(cohort, '115.09')]).toEqual([{ visit: 4, deposit: 2, enrolled: 1 }, { visit: 4, deposit: 1, enrolled: 0 }])
    expect(happened.total['合計']!.visit).toBe(cohort.total['合計']!.visit)
  })

  it('每一列、合計列：各年級加起來都等於「合計」', () => {
    for (const mode of ['happened', 'cohort'] as const) {
      const table = monthGradeTable(rows, mode)
      for (const cells of [...table.rows.map((item) => item.cells), table.total]) {
        for (const key of ['visit', 'deposit', 'enrolled'] as const) {
          const sum = table.groups.slice(1).reduce((total, group) => total + cells[group]![key], 0)
          expect(sum, `${mode} ${key}`).toBe(cells['合計']![key])
        }
      }
    }
  })

  it('只有退出的月份（三個數字都 0）不會自己撐出一列', () => {
    expect(monthGradeTable([row('115.08', '小班', { withdrawn: 2 })], 'happened').rows).toEqual([])
  })
})

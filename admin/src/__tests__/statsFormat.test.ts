import { describe, expect, it } from 'vitest'
import {
  alertLevelLabel, barWidth, formatPoints, formatRange, formatRate, gradeColumns, priorityLabel, rateCsvCell, rateLevel, ratio, toRange, trendLabel, trendOf, TREND_MARK,
} from '../admissions/statsFormat'

describe('統計顯示格式（規格 9.2：分母 0 是 null，畫面寫「—」不寫 0）', () => {
  it('比率', () => {
    expect(formatRate(null)).toBe('—')
    expect(formatRate(undefined)).toBe('—')
    expect(formatRate(0)).toBe('0.0%')
    expect(formatRate(55.6)).toBe('55.6%')
    expect(formatRate(100)).toBe('100.0%')
  })

  it('匯出 CSV 的比率格：有值同畫面、沒有值寫空白（不寫「—」）；label 有給就寫 label', () => {
    expect(rateCsvCell(55.6)).toBe('55.6%')
    expect(rateCsvCell(0)).toBe('0.0%')
    expect(rateCsvCell(null)).toBe('')
    expect(rateCsvCell(undefined)).toBe('')
    expect(rateCsvCell(75, '75.0%（3/4）')).toBe('75.0%（3/4）')
    // 沒有值時 label 不寫：畫面的「—（0/0）」不進檔案。
    expect(rateCsvCell(null, '—（0/0）')).toBe('')
  })

  it('前端自己算的比率（接待人員 × 年級）：一位小數、分母 0 為 null', () => {
    expect(ratio(2, 3)).toBe(66.7)
    expect(ratio(0, 4)).toBe(0)
    expect(ratio(1, 0)).toBeNull()
    // 剛好在中間的和後端（Python round）一樣取偶數：9/16＝56.25% 寫 56.2，3/16＝18.75% 寫 18.8；不在中間的照四捨五入。
    expect([ratio(9, 16), ratio(3, 16), ratio(1, 16), ratio(5, 16), ratio(1, 80)]).toEqual([56.2, 18.8, 6.2, 31.2, 1.2])
    expect([ratio(1, 6), ratio(5, 6), ratio(7, 9)]).toEqual([16.7, 83.3, 77.8])
    // 後端先取百分比再捨入，二進位的誤差也要一樣（Python round(23 / 80 * 100, 1) 是 28.7，不是 28.8）。
    expect([ratio(23, 80), ratio(49, 80), ratio(51, 80), ratio(69, 240)]).toEqual([28.7, 61.3, 63.7, 28.7])
  })

  it('月比百分點與方向', () => {
    expect(formatPoints(-80)).toBe('-80.0 個百分點')
    expect(formatPoints(3.25)).toBe('+3.3 個百分點')
    expect(formatPoints(0)).toBe('0.0 個百分點')
    expect(formatPoints(null)).toBe('—')
    expect([trendOf(2), trendOf(-0.1), trendOf(0), trendOf(null)]).toEqual(['up', 'down', 'flat', 'none'])
    expect(TREND_MARK.up + TREND_MARK.down + TREND_MARK.flat).toBe('▲▼–')
  })

  it('月比標籤：沒有變化寫「持平」（不寫「– 0.0 個百分點」）；有變化帶符號；沒有值只寫「—」', () => {
    expect(trendLabel(0)).toBe('持平')
    expect(trendLabel(-80)).toBe('▼ -80.0 個百分點')
    expect(trendLabel(3.25)).toBe('▲ +3.3 個百分點')
    expect(trendLabel(null)).toBe('—')
    expect(trendLabel(undefined)).toBe('—')
  })

  it('決策摘要上色門檻同園務：>= 60 高、>= 30 中、其餘低；沒有比率不上色', () => {
    expect([rateLevel(60), rateLevel(59.9), rateLevel(30), rateLevel(29.9), rateLevel(null)]).toEqual(['high', 'mid', 'mid', 'low', 'none'])
  })

  it('長條寬度：以該欄最大值為 100%，最大值 0 時都是 0%', () => {
    expect(barWidth(5, 5)).toBe('100%')
    expect(barWidth(1, 3)).toBe('33%')
    expect(barWidth(0, 3)).toBe('0%')
    expect(barWidth(2, 0)).toBe('0%')
  })

  it('警示等級與轉換潛力的中文（園務原文）', () => {
    expect([alertLevelLabel('danger'), alertLevelLabel('warning'), alertLevelLabel('info'), alertLevelLabel('other')]).toEqual(['高', '中', '低', '提示'])
    expect([priorityLabel('high'), priorityLabel('medium'), priorityLabel('low'), priorityLabel(null)]).toEqual(['高', '中', '低', '—'])
  })

  it('年級欄：四個年級固定在前，其他標籤（未填寫）有出現才加在後面，「合計」不算年級', () => {
    expect(gradeColumns(['小班', '合計'])).toEqual(['幼幼班', '小班', '中班', '大班'])
    expect(gradeColumns(['未填寫', '小班', '合計'])).toEqual(['幼幼班', '小班', '中班', '大班', '未填寫'])
  })
})

describe('可能範圍格式（2026-10-12）', () => {
  it('整數百分比、en dash；沒有值寫「—」', () => {
    expect(formatRange({ low: 28.8, high: 63.8 })).toBe('29–64%')
    expect(formatRange({ low: 0.4, high: 9.5 })).toBe('0–10%')
    expect(formatRange(null)).toBe('—')
    expect(formatRange(undefined)).toBe('—')
  })

  it('toRange 只認 {low, high} 數字物件', () => {
    expect(toRange({ low: 1, high: 2 })).toEqual({ low: 1, high: 2 })
    expect(toRange(null)).toBeNull()
    expect(toRange('29–64%')).toBeNull()
    expect(toRange({ low: '1', high: 2 })).toBeNull()
  })
})

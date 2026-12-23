import { describe, expect, it } from 'vitest'
import { dayAriaLabel, dayChips, daySeats, isDue, type CalendarSlot } from '../utils/calendarChips'

const NOW = new Date('2026-10-05T09:00:00+08:00').getTime()
const slot = (changes: Partial<CalendarSlot> = {}): CalendarSlot => ({
  id: 's1', campus_key: 'yihua', slot_date: '2026-10-06', start_time: '10:00:00', end_time: '11:00:00',
  capacity: 2, closed: false, closed_source: null, version: 1, booked_count: 0, visits: [], ...changes,
})
const visit = (id: string, parent_name: string, status = 'confirmed') =>
  ({ id, status, parent_name, child_name: null, phone: '0911222333', source: 'web' })

describe('月曆格子的色塊（參考義華行事曆）', () => {
  it('有預約：每位一塊，寫幾點與家長', () => {
    const chips = dayChips([slot({ booked_count: 1, visits: [visit('v1', '王小明')] })], NOW)
    expect(chips).toEqual([{ key: 'v1', kind: 'visit', text: '10:00 王小明', started: false, status: 'confirmed' }])
  })

  it('停止申請：紅色；已約的家長仍列出', () => {
    const chips = dayChips([slot({ closed: true, closed_source: 'manual', booked_count: 1, visits: [visit('v1', '王小明')] })], NOW)
    expect(chips.map(c => [c.kind, c.text])).toEqual([['visit', '10:00 王小明'], ['stopped', '10:00 停止']])
  })

  it('開放中沒人約：只寫幾點（可約幾組寫在日期旁邊）；休假日關閉的場次不另外畫', () => {
    expect(dayChips([slot({ start_time: '14:30:00', end_time: '15:30:00' })], NOW)).toEqual([{ key: 's1-open', kind: 'open', text: '14:30', started: false }])
    expect(dayChips([slot({ closed: true, closed_source: 'exception' })], NOW)).toEqual([])
  })

  it('已經開始的場次不再算可約，也不畫空場次', () => {
    const running = new Date('2026-10-06T10:20:00+08:00').getTime()
    expect(dayChips([slot()], running)).toEqual([])
    expect(daySeats([slot()], running)).toBe(0)
    expect(dayChips([slot({ booked_count: 1, visits: [visit('v1', '王小明', 'completed')] })], running)[0]!.started).toBe(true)
  })

  it('可約幾組算整天：有人約了、還有空位的場次也算；停止申請、已結束、約滿的不算', () => {
    const day = [
      slot({ id: 'a', start_time: '09:30:00', capacity: 3, booked_count: 1, visits: [visit('v1', '張雅婷')] }),
      slot({ id: 'b', start_time: '14:30:00', end_time: '15:30:00' }),
      slot({ id: 'c', start_time: '16:00:00', end_time: '17:00:00', closed: true, closed_source: 'manual' }),
      slot({ id: 'd', start_time: '17:00:00', end_time: '18:00:00', capacity: 1, booked_count: 1, visits: [visit('v2', '林美玲')] }),
    ]
    expect(daySeats(day, NOW)).toBe(4)
    expect(daySeats([slot({ slot_date: '2026-10-04' })], NOW)).toBe(0)
    expect(dayAriaLabel('2026-10-06', day, null, NOW)).toContain('可約 4 組')
  })

  it('同一天有幾場都照時間先後排，每塊寫自己的時間', () => {
    const chips = dayChips([
      slot({ id: 'a', start_time: '09:30:00', end_time: '10:30:00' }),
      slot({ id: 'b', start_time: '10:30:00', end_time: '11:30:00', booked_count: 1, visits: [visit('v1', '張雅婷')] }),
      slot({ id: 'c', start_time: '14:30:00', end_time: '15:30:00', closed: true, closed_source: 'manual' }),
    ], NOW)
    expect(chips.map(c => c.text)).toEqual(['09:30', '10:30 張雅婷', '14:30 停止'])
  })

  it('改每週場次後停用的場次（rule）不是園方停止申請：不畫紅色色塊、朗讀也不算停止申請', () => {
    expect(dayChips([slot({ closed: true, closed_source: 'rule' })], NOW)).toEqual([])
    expect(dayAriaLabel('2026-10-06', [slot({ closed: true, closed_source: 'rule' })], null, NOW)).not.toContain('停止申請')
    const chips = dayChips([slot({ id: 'a', start_time: '09:30:00', closed: true, closed_source: 'rule' }), slot({ id: 'b', start_time: '10:30:00', end_time: '11:30:00' })], NOW)
    expect(chips.map(c => c.text)).toEqual(['10:30'])
  })

  it('朗讀文字說出預約、停止申請與休假', () => {
    expect(dayAriaLabel('2026-10-06', [slot({ booked_count: 1, visits: [visit('v1', '王小明')] })], null, NOW)).toContain('排入 1 組，可約 1 組')
    expect(dayAriaLabel('2026-10-06', [slot({ closed: true, closed_source: 'manual' })], null, NOW)).toContain('1 場停止申請')
    expect(dayAriaLabel('2026-10-06', [], '教師研習', NOW)).toContain('休假：教師研習')
  })

  it('休假日關閉的場次仍有家長預約時，預約色塊照畫（待人工處理）', () => {
    const chips = dayChips([slot({ closed: true, closed_source: 'exception', booked_count: 1, visits: [visit('v1', '王小明')] })], NOW)
    expect(chips.map(c => [c.kind, c.text])).toEqual([['visit', '10:00 王小明']])
  })

  it('時間過了還沒標到了／沒來的家長算待確認，朗讀也講；還沒到、已到場、未到場的都不算', () => {
    const past = (status: string) => slot({ slot_date: '2026-10-04', booked_count: 1, visits: [visit('v1', '王小明', status)] })
    const due = (one: CalendarSlot) => dayChips([one], NOW).filter(isDue).length
    expect(due(past('confirmed'))).toBe(1)
    expect(due(past('completed'))).toBe(0)
    expect(due(past('no_show'))).toBe(0)
    expect(due(slot({ booked_count: 1, visits: [visit('v1', '王小明')] }))).toBe(0)
    // 和名單的標籤同一刻變：場次開始就是「尚未確認到場」，不等到結束。
    const running = new Date('2026-10-06T10:20:00+08:00').getTime()
    expect(dayChips([slot({ booked_count: 1, visits: [visit('v1', '王小明')] })], running).filter(isDue)).toHaveLength(1)
    expect(dayAriaLabel('2026-10-04', [past('confirmed')], null, NOW)).toContain('1 組尚未確認到場')
    expect(dayAriaLabel('2026-10-04', [past('completed')], null, NOW)).not.toContain('尚未確認')
  })
})

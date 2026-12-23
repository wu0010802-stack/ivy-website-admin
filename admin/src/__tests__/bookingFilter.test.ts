// 預約成效的期間寫在網址（2026-12-23）：重新整理、上一頁、貼給同事都是同一段。
import { describe, expect, it } from 'vitest'
import { DEFAULT_BOOKING_FILTER, bookingQuery, parseBookingQuery, type BookingFilter } from '../admissions/bookingFilter'

describe('預約成效的期間 ↔ 網址', () => {
  it('來回一樣；預設（開站至今）不寫', () => {
    const filters: BookingFilter[] = [
      DEFAULT_BOOKING_FILTER, { period: '30', from: '', to: '' }, { period: '90', from: '', to: '' }, { period: 'year', from: '', to: '' },
      { period: 'custom', from: '2026-07-01', to: '2026-09-30' },
    ]
    for (const filter of filters) expect(parseBookingQuery(bookingQuery(filter))).toEqual(filter)
    expect(bookingQuery(DEFAULT_BOOKING_FILTER)).toEqual({})
  })

  it('自訂區間還沒選好兩頭：不寫進網址；網址上只有一頭或格式不對：退回預設', () => {
    expect(bookingQuery({ period: 'custom', from: '2026-07-01', to: '' })).toEqual({})
    for (const query of [{ bp: 'custom', bf: '2026-07-01' }, { bp: 'custom', bf: '7/1', bt: '9/30' }, { bp: '365' }, { bp: ['30', '90'] },
      // 格式對、但沒有這一天：送出去後端會整頁退回來。
      { bp: 'custom', bf: '2026-13-45', bt: '2026-12-01' }, { bp: 'custom', bf: '2026-02-30', bt: '2026-12-01' }]) {
      expect(parseBookingQuery(query)).toEqual(DEFAULT_BOOKING_FILTER)
    }
  })
})

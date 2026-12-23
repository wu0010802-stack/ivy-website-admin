import { formatDate, formatTime, slotStarted } from '../api/labels'

export interface CalendarVisit { id: string; status: string; parent_name: string; child_name: string | null; phone: string; source: string; party_size?: number | null }
export interface CalendarSlot { id: string; campus_key: string; slot_date: string; start_time: string; end_time: string; capacity: number; closed: boolean; closed_source?: string | null; version: number; booked_count: number; visits: CalendarVisit[] }
export type ChipKind = 'visit' | 'stopped' | 'open'
export interface Chip { key: string; kind: ChipKind; text: string; started: boolean; status?: string }

// 只有園方手動關的才是「停止申請」：休假日關閉（exception）另有休假標示；改每週場次後停用、
// 因為有舊案件刪不掉的（rule）其實已經不是場次，不畫色塊、不算停止申請。舊資料沒有來源一律當手動。
const stoppedByStaff = (slot: CalendarSlot) => slot.closed && slot.closed_source !== 'exception' && slot.closed_source !== 'rule'

// 還能約幾組：開放中、還沒開始的場次剩下的名額（開始之後後端不再收人）。
const seatsLeft = (slot: CalendarSlot, now: number) => (slot.closed || slotStarted(slot, now) ? 0 : Math.max(slot.capacity - slot.booked_count, 0))
export const daySeats = (slots: readonly CalendarSlot[], now = Date.now()) => slots.reduce((sum, slot) => sum + seatsLeft(slot, now), 0)

// 時間到了、還沒標「到了／沒來」的家長（和名單、案件列表的「尚未確認到場」同一個判準：場次開始那一刻起算）。
export const isDue = (chip: Chip) => chip.kind === 'visit' && chip.started && chip.status === 'confirmed'

export function slotEnded(slot: CalendarSlot, now = Date.now()): boolean {
  return new Date(`${slot.slot_date}T${slot.end_time.slice(0, 8)}+08:00`).getTime() <= now
}

// 色塊寬度有限，留給家長的名字：前面只寫幾點。空場次只寫幾點，整天還能約幾組寫在日期旁邊（daySeats），
// 不然有一組約了的場次看不出還有沒有名額。
export function dayChips(slots: readonly CalendarSlot[], now = Date.now()): Chip[] {
  const chips: Chip[] = []
  for (const slot of [...slots].sort((a, b) => a.start_time.localeCompare(b.start_time))) {
    const started = slotStarted(slot, now)
    const time = formatTime(slot.start_time)
    // 休假日關閉的場次若還有家長預約（不會自動取消），預約色塊照畫，才看得出哪天要處理。
    for (const v of slot.visits) chips.push({ key: v.id, kind: 'visit', text: `${time} ${v.parent_name}`, started, status: v.status })
    if (stoppedByStaff(slot)) chips.push({ key: `${slot.id}-stopped`, kind: 'stopped', text: `${time} 停止`, started })
    else if (!slot.visits.length && seatsLeft(slot, now)) chips.push({ key: `${slot.id}-open`, kind: 'open', text: time, started })
  }
  return chips
}

export function dayAriaLabel(day: string, slots: readonly CalendarSlot[], holidayReason: string | null, now = Date.now()): string {
  const parts = [formatDate(day)]
  if (holidayReason !== null) parts.push(`休假：${holidayReason || '未填原因'}`)
  const booked = slots.reduce((sum, s) => sum + s.visits.length, 0)
  const seats = daySeats(slots, now)
  const stopped = slots.filter(stoppedByStaff).length
  parts.push(booked ? `排入 ${booked} 組` : '沒有排入的家長')
  if (seats) parts[parts.length - 1] += `，可約 ${seats} 組`
  if (stopped) parts.push(`${stopped} 場停止申請`)
  const due = dayChips(slots, now).filter(isDue).length
  if (due) parts.push(`${due} 組尚未確認到場`)
  return parts.join('，')
}

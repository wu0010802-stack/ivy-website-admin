import { ElMessageBox, type ElMessageBoxOptions } from 'element-plus'
import { api, ApiError } from '../api/client'
import { apiErrorCode, apiErrorMessage } from '../api/errors'
import { formatShortSlotWhen, formatSlotWhen, formatTime, slotStarted } from '../api/labels'

export type AttendanceKind = 'complete' | 'no_show'

interface AttendanceRow {
  status: string
  parent_name: string
  slot?: { slot_date: string; start_time: string; end_time?: string | null } | null
}

// 列表上直接標記到場（2026-10-05 第九輪）：參觀當天幾組家長陸續到，櫃台不必一筆筆點進明細。
// 只有「預約正常、場次已開始」的案件才出現（同明細「家長到了嗎？」的條件，後端也會擋）。
export function attendanceDue(row: AttendanceRow, now: number = Date.now()): boolean {
  return row.status === 'confirmed' && Boolean(row.slot) && slotStarted(row.slot!, now)
}

// 標記已到場的確認文字（招生入學開著時）：能改招生資料的人標記後接著打開招生資料表單
// （useArrivalAdmissionsForm），其他人之後在招生入學頁追蹤。明細頁同一組字。
export function arrivalAdmissionsNote(opensForm: boolean): string {
  return opensForm ? '會同時建立一筆招生訪視，接著打開招生資料表單。' : '會同時建立一筆招生訪視，之後在招生入學頁追蹤。'
}

// 家長提早到了的確認文字（2026-10-12）：約今天只是早到；約之後的日子，那一場的名額會釋出、
// 參觀日期記今天（後端 workflow_service.mark_completed 同一條規則）。today 是台北日期 YYYY-MM-DD。
export function earlyArrivalNote(
  slot: { slot_date: string; start_time: string; end_time?: string | null },
  today: string,
  withAdmissions: boolean,
  opensForm: boolean,
): string {
  const admissions = withAdmissions ? arrivalAdmissionsNote(opensForm) : ''
  if (slot.slot_date <= today) return `原本約今天 ${formatTime(slot.start_time)}，提早到了就先標記已到場。${admissions}`
  return `原本約 ${formatSlotWhen(slot)}。標記已到場後，那一場的名額會釋出給其他家長，參觀日期記為今天。${admissions}`
}

// 到了、沒來都不能改回（後端兩個都是終點狀態），確認框要寫出來（2026-12-22）。案件明細同一組字。
export const ARRIVAL_FINAL = '標記後不能改回。'
export const NO_SHOW_FINAL = '這筆案件會結案，不能改回。這一場的名額仍算已使用，不會再開放給別人。'

// 確認框共用：點遮罩不關。習慣連點兩下的人，第二下會落在剛蓋上來的遮罩上，框一閃就不見、什麼都沒標到。
export const ARRIVAL_BOX = { confirmButtonText: '標記已到場', cancelButtonText: '先不要', type: 'info', closeOnClickModal: false } as const
// 沒來會結案，確認鈕用危險色，焦點不先放在上面。
export const NO_SHOW_BOX = {
  confirmButtonText: '標記未到場', cancelButtonText: '先不要', type: 'warning', closeOnClickModal: false,
  confirmButtonClass: 'el-button--danger', autofocus: false,
} as const

async function confirmed(message: string, title: string, options: ElMessageBoxOptions): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, title, options)
    return true
  } catch {
    return false
  }
}

// 列表一列一列很密，兩種都先確認一次，寫出家長與場次，免得點到隔壁那列。
// 招生入學開著時，標記已到場會在同一個交易裡建立招生訪視（同明細的說法）。
export function confirmAttendance(kind: AttendanceKind, row: AttendanceRow, withAdmissions: boolean, opensForm = false): Promise<boolean> {
  const who = `${row.parent_name}（${formatShortSlotWhen(row.slot)}）`
  return kind === 'complete'
    ? confirmed(`${who}標記為已到場。${withAdmissions ? arrivalAdmissionsNote(opensForm) : ''}${ARRIVAL_FINAL}`, '標記已到場？', ARRIVAL_BOX)
    : confirmed(`${who}標記為未到場後，${NO_SHOW_FINAL}`, '標記為未到場？', NO_SHOW_BOX)
}

export function submitAttendance(id: string, kind: AttendanceKind): Promise<unknown> {
  return api.post(`/admin/visit-requests/${id}/${kind === 'complete' ? 'complete' : 'no-show'}`)
}

// 同事剛處理過同一筆：後端拒絕轉換（409 INVALID_TRANSITION），重讀後清單就是現在的狀態。
export function attendanceChanged(err: unknown): boolean {
  return (err instanceof ApiError && err.status === 409) || apiErrorCode(err) === 'INVALID_TRANSITION'
}

// ── 批次標記已到場／沒來（2026-10-04 參觀後追蹤規格 7.5；2026-10-05 從招生入學「官網預約」分頁搬到案件列表；2026-10-12 加批次沒來）──
// 一天的場次結束後，把來了的家長一次勾起來標記已到場，沒來的也可以勾起來一次標記沒來。
// 確認框列出姓名，勾錯一位當場看得出來（2026-12-22）；太多位只列前五位，框才不會比畫面高。
const NAMES_SHOWN = 5
function listNames(names: readonly string[]): string {
  return names.length > NAMES_SHOWN ? `${names.slice(0, NAMES_SHOWN).join('、')}等 ${names.length} 位` : names.join('、')
}

export function confirmBatchArrival(names: readonly string[], withAdmissions: boolean): Promise<boolean> {
  const admissions = withAdmissions ? `會同時建立 ${names.length} 筆招生訪視，之後在招生入學頁追蹤。` : ''
  return confirmed(`${listNames(names)}。${admissions}${ARRIVAL_FINAL}沒來的家長請另外勾選。`, `${names.length} 位標記已到場？`, ARRIVAL_BOX)
}

// 名額不會釋出，和單筆「沒來」（confirmAttendance）同一條規則。標題與確定鈕用批次列上那顆鈕的字「標記沒來」。
export function confirmBatchNoShow(names: readonly string[]): Promise<boolean> {
  return confirmed(
    `${listNames(names)}。會結案、停用家長的修改連結，不能改回；名額不會釋出。`, `${names.length} 位標記沒來？`,
    { ...NO_SHOW_BOX, confirmButtonText: '標記沒來' },
  )
}

export interface BatchFailure { id: string; name: string; reason: string }

export type BatchMarkKind = 'arrived' | 'no-show'

// 依序呼叫既有的 /complete 或 /no-show，每筆各自一個交易（與單筆相同），不另開批次端點；失敗的逐筆記下原因。
export async function markInOrder(
  rows: { id: string; parent_name: string }[],
  kind: BatchMarkKind,
  onProgress: (done: number) => void,
): Promise<{ succeeded: number; failures: BatchFailure[] }> {
  let succeeded = 0
  const failures: BatchFailure[] = []
  for (const [index, row] of rows.entries()) {
    try {
      await submitAttendance(row.id, kind === 'arrived' ? 'complete' : 'no_show')
      succeeded += 1
    } catch (err) {
      const reason = attendanceChanged(err) ? '狀態剛被其他人更新，請看最新的清單' : apiErrorMessage(err, '標記失敗')
      failures.push({ id: row.id, name: row.parent_name, reason })
    }
    onProgress(index + 1)
  }
  return { succeeded, failures }
}

export function markArrivedInOrder(
  rows: { id: string; parent_name: string }[],
  onProgress: (done: number) => void,
): Promise<{ succeeded: number; failures: BatchFailure[] }> {
  return markInOrder(rows, 'arrived', onProgress)
}

// 「場次已過、還沒標記到場」＝案件列表的 ?group=past&status=confirmed（後端 pending_kinds
// 的 awaiting_attendance，總覽卡片、成效統計同一個條件）。招生入學看板全空時用來提示。
// 已排除的測試／重複案件不算（excluded=hide，和總覽「待標記到場」一致，2026-10-15）。
export function awaitingAttendanceLink(campusKey: string) {
  return { path: '/visit-requests', query: { campus: campusKey, group: 'past', status: 'confirmed', excluded: 'hide' } }
}

export async function hasAwaitingAttendance(campusKey: string): Promise<boolean> {
  const params = new URLSearchParams({ campus_key: campusKey, group: 'past', status: 'confirmed', excluded: 'hide', page_size: '1' })
  const rows = await api.get<unknown[]>(`/admin/visit-requests?${params}`)
  return Array.isArray(rows) && rows.length > 0
}

import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { apiErrorMessage } from '../api/errors'
import { useAuthStore } from '../stores/auth'
import { notifyError } from './notify'
import { useArrivalAdmissionsForm } from './useArrivalAdmissionsForm'
import { attendanceChanged, confirmAttendance, submitAttendance, type AttendanceKind } from './visitAttendance'

interface AttendanceTarget {
  id: string
  campus_key: string
  parent_name: string
  status: string
  slot?: { slot_date: string; start_time: string; end_time?: string | null } | null
}

/**
 * 清單上的「到了／沒來」：參觀案件列表、總覽今天的名單、參觀場次當天的名單共用（2026-12-22 抽成一份）。
 * 先確認一次（寫出家長與場次）→ 送出 → 提示；招生入學開著、能改招生資料的人接著打開招生資料表單 → 呼叫端重讀自己的清單。
 * listName：同事剛處理過同一筆時，提示裡怎麼稱呼這份清單（「…，列表已更新」）。
 */
export function useAttendanceMarking(options: { listName: string; onSettled: (id: string) => unknown }) {
  const auth = useAuthStore()
  const arrival = useArrivalAdmissionsForm()
  const busyId = ref<string | null>(null)
  // 招生資料表單（連同日期、下拉元件約 55 KB gzip）另切 chunk：標記到場成功、真的要打開時才掛上，之後一直掛著
  // （RecordDialog 在打開的那一刻才把 record 帶進表單）。送出到場之前不掛：剛部署完 chunk 載入失敗會整頁重載，會打斷到場的請求。
  const formMounted = ref(false)

  async function mark(row: AttendanceTarget, kind: AttendanceKind): Promise<void> {
    // 招生入學開著時，標記已到場會同時建立招生訪視（後端看部署開關，不看個人權限）。
    const withAdmissions = kind === 'complete' && Boolean(auth.features.admissions)
    const opensForm = withAdmissions && arrival.opensForm.value
    if (busyId.value || !(await confirmAttendance(kind, row, withAdmissions, opensForm))) return
    busyId.value = row.id
    try {
      await submitAttendance(row.id, kind)
      // 表單上方會寫出已到場，不另跳成功訊息。
      if (opensForm) {
        formMounted.value = true
        void arrival.openFor(row)
      } else {
        ElMessage.success(kind === 'no_show' ? `已標記 ${row.parent_name} 未到場` : `已標記 ${row.parent_name} 已到場${withAdmissions ? '，招生訪視已建立' : ''}`)
      }
    } catch (err) {
      // 同事剛處理過同一筆（兩人都開著清單）：後端拒絕轉換，重讀後清單就是現在的狀態。
      notifyError(attendanceChanged(err) ? `${row.parent_name} 這筆剛被其他人處理過，${options.listName}已更新` : apiErrorMessage(err, '操作失敗'))
    } finally {
      busyId.value = null
      await options.onSettled(row.id)
    }
  }

  return { busyId, formMounted, mark, arrival }
}

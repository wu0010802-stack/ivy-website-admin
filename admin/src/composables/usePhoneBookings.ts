import { ref, watch, type Ref } from 'vue'
import { api } from '../api/client'
import { searchHeaders } from '../api/searchHeader'
import type { VisitRequestDetailOut } from '../api/types'
import { useRequestSequence } from './useRequestSequence'

const LIMIT = 3

/** 這支手機還沒到的預約，近的在前（2026-12-22）。家長在官網約過又打電話來，補登前先看得到，才不會同一家佔兩個名額。
 *  只提供資料、不擋：兄弟姊妹分開來、想再看一次都是正常的。號碼放 header、不進網址；查不到就當沒有。
 *  phone 傳整理好的 10 碼，還沒打完就傳空字串。 */
export function usePhoneBookings(phone: Ref<string>): Ref<VisitRequestDetailOut[]> {
  const bookings = ref<VisitRequestDetailOut[]>([])
  const requests = useRequestSequence()
  watch(phone, async (digits) => {
    const request = requests.begin()
    bookings.value = []
    if (!digits) return
    const params = new URLSearchParams({ group: 'upcoming', excluded: 'hide', order: 'visit_asc', page: '1', page_size: String(LIMIT) })
    try {
      const rows = await api.get<VisitRequestDetailOut[]>(`/admin/visit-requests?${params}`, { headers: searchHeaders({ q: digits }) })
      if (requests.isCurrent(request) && Array.isArray(rows)) bookings.value = rows.filter((row) => row.phone === digits && row.slot)
    } catch {
      // 查不到就不提示，不影響補登。
    }
  }, { immediate: true })
  return bookings
}

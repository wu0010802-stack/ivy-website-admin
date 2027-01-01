import { ref, shallowRef } from 'vue'
import type { components } from '../../../contracts/generated/website-api'
import { apiFieldErrors, slotsQueryWindow, taipeiDate, type VisitErrors } from '../utils/visit-form'
import { slotWhen } from '../utils/visit-session'
import { maskEmail } from '../utils/visit-result'
import { manageUnsettled, setManageUnsettled } from '../utils/parent-visit'

// link_reissued／link_emailed（2026-12-24）只有改資料的回應會是 true；契約重產後會併進產生的型別。
export type ParentVisit = components['schemas']['ParentVisitRequestOut'] & { link_reissued?: boolean; link_emailed?: boolean }
export type ParentDetailChanges = Partial<Pick<ParentVisit, 'parent_name' | 'phone' | 'email' | 'child_name' | 'child_birthdate' | 'expected_start'>>
export interface ParentVisitSlot { id: string; slot_date: string; start_time: string; end_time: string; remaining: number }
const base = '/api/website/v1/public/visit-manage'
const requestOptions = { credentials: 'same-origin', cache: 'no-store', retry: 0, timeout: 15000 } as const

function failureInfo(error: unknown) {
  const failure = error as { response?: { status?: number }; data?: { detail?: unknown } }
  const detail = failure?.data?.detail as { code?: string; message?: string } | undefined
  const status = failure?.response?.status
  // 沒收到回應（斷線、逾時）或伺服器暫時出錯：原封不動再按一次就好。
  return { status, repeatable: !status || status >= 500, code: detail?.code, message: detail?.message, detail: failure?.data?.detail }
}

export function useParentVisit() {
  const visit = shallowRef<ParentVisit | null>(null)
  const pending = ref(true)
  const busy = ref(false)
  const unavailable = ref(false)
  const error = ref('')
  const notice = ref('')
  // 可以原地再按一次的失敗（2026-12-22 DESIGN）：頁面把說明放在該面板的按鈕上方，畫面不跳走。
  const retryHint = ref('')
  const slots = ref<ParentVisitSlot[]>([])
  const slotsPending = ref(false)
  const slotsError = ref('')
  // 後端 422 依欄位位置對應回表單欄位（顯示自己的中文訊息，不用 Pydantic 的 msg）。
  const detailErrors = ref<VisitErrors>({})
  // 不放入 Nuxt payload、URL query 或瀏覽器儲存空間；暫時斷線仍可重試。
  let linkToken: string | null = null
  let disposed = false
  let loading = false
  let revision = 0
  let controller = new AbortController()

  // 讀不到預約了。withoutLink：一開始就沒帶連結、也沒有有效登入（直接打網址進來），不是「失效」，
  // 改用中性說明告訴家長連結從哪來（2026-09-29 評析：原本一進來就紅字寫已失效）。
  // unfinished：正在做的事因為登入失效沒有完成。notice 是「接下來怎麼辦」，這台裝置記得預約時頁面改放重新開啟的按鈕。
  function expire({ withoutLink = false, unfinished = '' } = {}) {
    linkToken = null
    visit.value = null
    slots.value = []
    unavailable.value = true
    error.value = ''
    notice.value = ''
    retryHint.value = ''
    if (manageUnsettled() === 'cancel') {
      // 取消成功會撤銷登入：上一次取消沒收到回應、現在又 401，多半就是已經取消了。
      error.value = '剛才取消預約時連線中斷，這筆預約很可能已經取消。'
      notice.value = '有留 Email 的話會收到取消通知信；也可以來電園所確認。'
    } else if (withoutLink) {
      notice.value = '這一頁要從園所傳給您的「管理參觀預約」連結開啟。還沒收到連結，或連結打不開，請直接聯絡園所。'
    } else if (unfinished) {
      error.value = `登入時間已到，${unfinished}沒有完成。`
      notice.value = '請用修改連結重新開啟再操作一次，或直接聯絡園所。'
    } else {
      error.value = '管理連結已失效或登入時間已到，請使用園所提供的有效連結，或聯絡園所重新取得。'
    }
  }

  async function reload() {
    if (disposed || loading || busy.value || unavailable.value) return
    loading = true
    const request = revision
    const usedLink = Boolean(linkToken)
    const firstLoad = !visit.value
    pending.value = true
    error.value = ''
    retryHint.value = ''
    // 換到登入以前就先記：等待中重新整理也會丟掉記憶體裡的連結。
    if (usedLink) setManageUnsettled('link')
    try {
      const record = linkToken
        ? await $fetch<ParentVisit>(`${base}/exchange`, { ...requestOptions, signal: controller.signal, method: 'POST', headers: { 'X-Ivy-Parent': '1' }, body: { token: linkToken } })
        : await $fetch<ParentVisit>(`${base}/me`, { ...requestOptions, signal: controller.signal })
      if (disposed || request !== revision) return
      linkToken = null
      setManageUnsettled(null)
      visit.value = record
      notice.value = ''
    } catch (cause) {
      if (disposed || request !== revision) return
      if (failureInfo(cause).status === 401) {
        if (usedLink) setManageUnsettled(null)
        expire({ withoutLink: !usedLink && firstLoad })
      } else {
        visit.value = null
        error.value = failureInfo(cause).status === 429
          ? '操作太頻繁，請稍候一分鐘再重新載入。'
          : '暫時無法讀取預約，請重新載入，或直接聯絡園所。'
      }
    } finally {
      if (!disposed && request === revision) { loading = false; pending.value = false }
    }
  }

  async function initialize(token?: string | null) {
    if (disposed) return
    revision++
    controller.abort()
    controller = new AbortController()
    loading = false
    busy.value = false
    slotsPending.value = false
    unavailable.value = false
    visit.value = null
    slots.value = []
    slotsError.value = ''
    notice.value = ''
    linkToken = token || null
    if (!linkToken && manageUnsettled() === 'link') {
      // 這台裝置可能還登入著上一筆：不讀它，免得家長改到另一筆預約。
      pending.value = false
      unavailable.value = true
      error.value = '剛才的修改連結沒有開成功，請重新點開那條連結。'
      notice.value = '還是打不開，請直接聯絡園所。'
      return
    }
    await reload()
  }

  async function loadSlots() {
    if (!visit.value?.can_reschedule || disposed || slotsPending.value) return
    slotsPending.value = true
    const request = revision
    slotsError.value = ''
    try {
      const result = await $fetch<ParentVisitSlot[]>('/api/website/v1/public/slots', {
        ...requestOptions,
        signal: controller.signal,
        query: { campus_key: visit.value.campus_key, ...slotsQueryWindow(taipeiDate()) }
      })
      if (disposed || unavailable.value || request !== revision) return
      slots.value = result.filter(slot => slot.remaining > 0 && slot.id !== visit.value?.slot?.id)
        .sort((a, b) => `${a.slot_date} ${a.start_time}`.localeCompare(`${b.slot_date} ${b.start_time}`))
    } catch {
      if (!disposed && request === revision) slotsError.value = '暫時無法讀取其他場次，請重新載入場次，或聯絡園所。'
    } finally {
      if (!disposed && request === revision) slotsPending.value = false
    }
  }

  // 案件可能已在別的分頁、另一位家長的手機或園方那邊變了：重讀這一筆。stop 表示不用再往下處理（已失效或
  // 已離開）；stale 是讀不到（斷線），畫面保留原本的內容。
  async function refreshVisit(request: number, unfinished: string): Promise<'fresh' | 'stale' | 'stop'> {
    try {
      const record = await $fetch<ParentVisit>(`${base}/me`, { ...requestOptions, signal: controller.signal })
      if (disposed || request !== revision) return 'stop'
      visit.value = record
      return 'fresh'
    } catch (refreshError) {
      if (disposed || request !== revision) return 'stop'
      if (failureInfo(refreshError).status === 401) { expire({ unfinished }); return 'stop' }
      return 'stale'
    }
  }

  async function operationFailed(cause: unknown, request: number, unfinished: string) {
    const { status, repeatable, code, message, detail } = failureInfo(cause)
    if (status === 401) { expire({ unfinished }); return }
    if (repeatable) { retryHint.value = '現在連不上，請直接再按一次。'; return }
    if (status === 422) {
      detailErrors.value = apiFieldErrors(detail)
      error.value = Object.keys(detailErrors.value).length ? '有幾個欄位需要修正，請看標示的地方。' : '資料格式有誤，請檢查後再送出。'
      return
    }
    if (code === 'PARENT_SESSION_CHANGED') {
      // 同一個瀏覽器的分頁共用登入：別的分頁開了另一筆預約的連結，這一頁顯示的已不是
      // 目前登入的那一筆，後端拒絕異動、兩筆都沒動。不自動換成另一筆，請家長重開連結。
      expire()
      error.value = '這個瀏覽器剛在其他分頁開啟了另一筆預約的管理連結，這一頁的預約沒有任何變更。要管理這一筆，請重新點開它的管理連結。'
      notice.value = ''
      return
    }
    if (code === 'VISIT_REQUEST_VERSION_CONFLICT') {
      if (await refreshVisit(request, unfinished) === 'stop') return
      error.value = '這筆預約剛被修改過，已重新載入最新資料，請再確認一次。'
      return
    }
    if (code === 'CHANGE_DEADLINE_PASSED' || code === 'INVALID_TRANSITION' || code === 'BOOKING_UNAVAILABLE') {
      // 截止時間／狀態／分校停用可能在頁面開啟後改變，更新可操作項目。
      try {
        const record = await $fetch<ParentVisit>(`${base}/me`, { ...requestOptions, signal: controller.signal })
        if (disposed || request !== revision) return
        visit.value = record
      } catch (refreshError) {
        if (disposed || request !== revision) return
        if (failureInfo(refreshError).status === 401) { expire({ unfinished }); return }
        visit.value = null
      }
      error.value = code === 'BOOKING_UNAVAILABLE' && message ? message : '目前已無法線上異動這筆預約，請直接聯絡園所。'
    } else if (code === 'SAME_SLOT') {
      // 別的分頁或園方已經改到這一場，這一頁還是舊的（2026-12-24）：重讀後講清楚，不能說「無法預約」叫家長另選。
      const refreshed = await refreshVisit(request, unfinished)
      if (refreshed === 'stop') return
      slots.value = []
      notice.value = refreshed === 'fresh' && visit.value?.slot
        ? `這筆預約已經在這個場次：${slotWhen(visit.value.slot)}。`
        : '這筆預約已經在您選的場次，請重新載入確認最新的參觀時間。'
    } else if (['SLOT_FULL', 'SLOT_CLOSED', 'SLOT_NOT_BOOKABLE', 'SLOT_NOT_FOUND'].includes(code || '')) {
      if (await refreshVisit(request, unfinished) === 'stop') return
      error.value = '選擇的場次已無法預約，請重新選擇其他場次。'
      await loadSlots()
    } else if (code === 'ALREADY_BOOKED') {
      // 同一支手機同一場次只能有一筆（2026-12-24 起改期、改電話也擋）：伺服器的說明分得出是哪一種。
      error.value = message || '這支手機在這個場次已經有另一筆預約，請直接聯絡園所。'
    } else if (status === 429) error.value = message || '操作太頻繁，請稍候一分鐘再試。'
    else error.value = '暫時無法完成操作，請重新載入確認最新狀態，或直接聯絡園所。'
  }

  async function cancelVisit() {
    if (!visit.value?.can_cancel || busy.value || pending.value || disposed) return
    busy.value = true
    const request = revision
    error.value = ''
    notice.value = ''
    retryHint.value = ''
    // 送出前就記：等待中離開或重新整理，也還知道有一次取消沒收到結果。
    const unsettled = manageUnsettled()
    setManageUnsettled('cancel')
    try {
      // 帶畫面上的案件：別的分頁換了登入的案件時，後端對不上就拒絕，不會取消到另一筆。
      const result = await $fetch<ParentVisit>(`${base}/cancel`, { ...requestOptions, signal: controller.signal, method: 'POST', headers: { 'X-Ivy-Parent': '1' }, body: { visit_request_id: visit.value.id } })
      if (disposed || request !== revision) return
      setManageUnsettled(null)
      // 取消會撤銷 session；保留回執，不立刻呼叫 /me 將成功畫面變成 401。
      visit.value = result
      slots.value = []
      // 停用的分校沒有預約頁，不叫家長「重新預約」。
      notice.value = result.campus_active === false
        ? '預約已取消，原時段已釋出。若想再次參觀，請直接聯絡園所。'
        : '預約已取消，原時段已釋出。若想再次參觀，請重新預約或聯絡園所。'
    } catch (cause) {
      if (!disposed && request === revision) {
        // 伺服器明確拒絕（4xx）就確定這次沒取消；401 還原成上一次的記號給 expire 判斷。
        const { status, repeatable } = failureInfo(cause)
        if (!repeatable) setManageUnsettled(status === 401 ? unsettled : null)
        await operationFailed(cause, request, '這次取消')
      }
    } finally {
      if (!disposed && request === revision) busy.value = false
    }
  }

  /** 回傳 true 表示可以收起改場次的表單：改好了，或這筆其實已經在那一場。 */
  async function reschedule(slotId: string): Promise<boolean> {
    if (!visit.value?.can_reschedule || !slotId || busy.value || pending.value || disposed) return false
    busy.value = true
    const request = revision
    error.value = ''
    notice.value = ''
    retryHint.value = ''
    try {
      const result = await $fetch<ParentVisit>(`${base}/reschedule`, { ...requestOptions, signal: controller.signal, method: 'POST', headers: { 'X-Ivy-Parent': '1' }, body: { visit_request_id: visit.value.id, slot_id: slotId } })
      if (disposed || request !== revision) return false
      setManageUnsettled(null)
      visit.value = result
      slots.value = []
      notice.value = result.slot ? `已改到 ${slotWhen(result.slot)}。` : '已更新參觀時間。'
      return true
    } catch (cause) {
      if (!disposed && request === revision) await operationFailed(cause, request, '這次改場次')
      return !disposed && request === revision && failureInfo(cause).code === 'SAME_SLOT' && Boolean(visit.value)
    } finally {
      if (!disposed && request === revision) busy.value = false
    }
  }

  async function updateDetails(changes: ParentDetailChanges): Promise<boolean> {
    if (!visit.value?.can_edit || busy.value || pending.value || disposed) return false
    if (!Object.keys(changes).length) { notice.value = '資料沒有變更。'; return true }
    busy.value = true
    const request = revision
    error.value = ''
    notice.value = ''
    retryHint.value = ''
    detailErrors.value = {}
    try {
      const result = await $fetch<ParentVisit>(`${base}/me`, { ...requestOptions, signal: controller.signal, method: 'PATCH', headers: { 'X-Ivy-Parent': '1' }, body: { visit_request_id: visit.value.id, expected_version: visit.value.version, ...changes } })
      if (disposed || request !== revision) return false
      setManageUnsettled(null)
      visit.value = result
      // 改掉收過修改連結的 Email（或電話）時舊連結作廢（防外流，2026-10-13 定案）：家長可能收藏了那條，要當場講（2026-12-24）。
      notice.value = !result.link_reissued
        ? '資料已更新。'
        : result.link_emailed && result.email
          ? `資料已更新。原本的修改連結已失效，新的連結會寄到 ${maskEmail(result.email)}。`
          : '資料已更新。原本的修改連結已失效，需要新的連結請聯絡園所。'
      return true
    } catch (cause) {
      if (!disposed && request === revision) await operationFailed(cause, request, '這次修改')
      return false
    } finally {
      if (!disposed && request === revision) busy.value = false
    }
  }

  /** 共用裝置用完：登出並忘記這台裝置記住的預約。回傳有沒有清掉。 */
  async function endSession(): Promise<boolean> {
    if (!visit.value || busy.value || pending.value || disposed) return false
    busy.value = true
    const request = revision
    error.value = ''
    notice.value = ''
    retryHint.value = ''
    try {
      await $fetch(`${base}/session`, { ...requestOptions, signal: controller.signal, method: 'DELETE', headers: { 'X-Ivy-Parent': '1' } })
      if (disposed || request !== revision) return false
      setManageUnsettled(null)
      visit.value = null
      slots.value = []
      unavailable.value = true
      notice.value = '已清除這台裝置的登入，預約仍然保留。之後要查看或修改，請用修改連結開啟，或聯絡園所。'
      return true
    } catch {
      if (!disposed && request === revision) retryHint.value = '現在清不掉，請直接再按一次。'
      return false
    } finally {
      if (!disposed && request === revision) busy.value = false
    }
  }

  function dispose() {
    disposed = true
    revision++
    controller.abort()
    linkToken = null
    visit.value = null
    slots.value = []
  }
  return { visit, pending, busy, unavailable, error, notice, retryHint, slots, slotsPending, slotsError, detailErrors, initialize, reload, loadSlots, cancelVisit, reschedule, updateDetails, endSession, dispose }
}

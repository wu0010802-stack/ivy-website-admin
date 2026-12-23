import { computed, ref, watch, type Ref } from 'vue'
import type { FollowUpScope, RecordFilters } from '../api/admissions'
import type { AdmissionsStaff } from '../api/types'
import { useDebouncedFn } from '../composables/useDebouncedFn'
import { areaApiParams, areaQuery, parseAreaQuery } from './areaFilter'
import { GRADES, NO_DEPOSIT_REASONS, withdrawFilterLabel } from './constants'
import { FOLLOW_UP_SCOPE_LABELS, ownerLabel } from './followUp'
import { MISSING_OPTIONS, isMissingField, type MissingField } from './missing'
import { RECENT_LABELS, isRecentEvent, type RecentEvent } from './recent'
import type { Semester } from './useAdmissionsFilters'

// 訪視明細（RecordsTab）的篩選（2026-10-20 從 RecordsTab.vue 抽出，行為不變）：分頁內的篩選、
// 送給列表與 CSV 匯出的同一組條件、收合後的已套用標籤與「清除篩選」。月份、vr、區域、退出原因
// 由頁面寫進網址，這裡只讀 props、改的時候交給 updates 往上通知。

/** RecordsTab 的 props 裡和篩選有關的部分。 */
export interface RecordsFilterProps {
  campusKey: string
  schoolYear: number | null
  semester: Semester | null
  month: string
  visitRequestId: string
  area?: string
  withdrawCategory?: string
  /** 待處理的是哪一項（網址 miss，2026-12-23 招生進度點過來）。 */
  missing?: MissingField | ''
  /** 近 30 天參觀、收到預繳或註冊的（網址 recent，同上）。 */
  recent?: RecentEvent | ''
}

/** 網址上的條件由頁面持有：改的時候往上通知（對應 RecordsTab 的 update:* 與 clear-term）。 */
export interface RecordsFilterUpdates {
  month: (value: string) => void
  visitRequestId: (value: string) => void
  area: (value: string) => void
  withdrawCategory: (value: string) => void
  missing: (value: MissingField | '') => void
  recent: (value: RecentEvent | '') => void
  clearTerm: () => void
}

export interface ActiveFilter { key: string; label: string; clear: () => void }

const DEPOSIT_LABELS: Record<string, string> = { yes: '是', no: '否' }
const knownDeposit = (value: string): string => (value in DEPOSIT_LABELS ? value : '')
const knownFollowUp = (value: string): FollowUpScope | '' => (value in FOLLOW_UP_SCOPE_LABELS ? value as FollowUpScope : '')
const OWNER_FILTER_LABELS: Record<string, string> = { me: '我負責的', none: '未指派' }

// 分頁內的篩選與頁碼記在這一筆瀏覽歷程（2026-12-22，見 composables/historyState.ts）：點進案件再返回、重新整理都還在。
export const RECORDS_STATE = 'recordsFilters'

/** 讀回記著的篩選，認不得的值當沒篩。來源、家長介紹、負責人是各校自己的，頁碼跟著名單走：校區不同就不帶。 */
function restore(saved: unknown, campusKey: string) {
  const state = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {}
  const text = (key: string): string => (typeof state[key] === 'string' ? state[key] as string : '')
  const oneOf = (key: string, allowed: readonly string[]): string => (allowed.includes(text(key)) ? text(key) : '')
  const sameCampus = state.campus === campusKey
  return {
    grade: oneOf('grade', GRADES),
    source: sameCampus ? text('source') : '',
    referrer: sameCampus ? text('referrer') : '',
    hasDeposit: knownDeposit(text('deposit')),
    noDepositReason: oneOf('reason', NO_DEPOSIT_REASONS),
    followUp: knownFollowUp(text('followUp')),
    owner: sameCampus ? text('owner') : '',
    q: text('q'),
    page: sameCampus && Number.isInteger(state.page) && (state.page as number) > 0 ? state.page as number : 1,
  }
}

export function useRecordsFilters(
  props: RecordsFilterProps,
  updates: RecordsFilterUpdates,
  options: { narrow: Ref<boolean>; staff: Ref<AdmissionsStaff[]>; saved?: unknown },
) {
  const { narrow, staff } = options
  const saved = restore(options.saved, props.campusKey)
  const grade = ref(saved.grade)
  const source = ref(saved.source)
  const referrer = ref(saved.referrer)
  const hasDeposit = ref(saved.hasDeposit)
  const noDepositReason = ref(saved.noDepositReason)
  // 參觀後追蹤（2026-10-04 規格 7.4）：追蹤狀態與負責人篩選。
  const followUp = ref<FollowUpScope | ''>(saved.followUp)
  const owner = ref(saved.owner)
  const search = ref(saved.q)
  const keyword = ref(saved.q)
  const page = ref(saved.page)
  const areaFilter = computed(() => parseAreaQuery(props.area))

  // 分頁內的篩選（不含頁首學年學期）：決定空狀態的說法。
  const filtered = computed(() =>
    Boolean(
      props.month || props.visitRequestId || areaFilter.value || grade.value || source.value || referrer.value || hasDeposit.value || noDepositReason.value
      || props.withdrawCategory || props.missing || props.recent || keyword.value || followUp.value || owner.value,
    ),
  )
  // 「清除篩選」連學年學期一起清（同園務），所以有選學年或學期也算有篩選。
  const hasFilters = computed(() => filtered.value || props.schoolYear !== null || props.semester !== null || Boolean(search.value))

  // 列表與 CSV 匯出送同一組篩選：畫面上篩好什麼，匯出的就是那一批（同參觀案件）。
  // 新增篩選只改這裡，兩邊才不會各寫一份而漏掉（追蹤、負責人就差點漏）。
  function currentFilters(): RecordFilters {
    return {
      campus_key: props.campusKey,
      month: props.month || null,
      grade: grade.value || null,
      target_school_year: props.schoolYear,
      target_semester: props.semester,
      source: source.value || null,
      referrer: referrer.value || null,
      has_deposit: hasDeposit.value === 'yes' ? true : hasDeposit.value === 'no' ? false : null,
      no_deposit_reason: noDepositReason.value || null,
      withdraw_reason_category: props.withdrawCategory || null,
      missing: props.missing || null,
      recent: props.recent || null,
      visit_request_id: props.visitRequestId || null,
      q: keyword.value || null,
      follow_up: followUp.value || null,
      owner: owner.value || null,
      ...areaApiParams(areaFilter.value),
    }
  }

  // 搜尋 300ms 防抖（同參觀案件列表）。
  const applySearch = useDebouncedFn((value: string) => {
    keyword.value = value.trim()
  }, 300)
  watch(search, (value) => applySearch(value))

  // 條件一變就回第一頁（RecordsTab 監聽這個鍵）。
  // 區域用解析後的篩選：網址手改成認不得的寫法（視同沒篩）不會被當成條件變動而重讀、把頁碼拉回第一頁。
  const filterKey = computed(() => JSON.stringify([
    props.campusKey, props.schoolYear, props.semester, props.month, props.visitRequestId, areaFilter.value ? areaQuery(areaFilter.value) : '',
    grade.value, source.value, referrer.value, hasDeposit.value, noDepositReason.value, props.withdrawCategory ?? '', props.missing ?? '',
    props.recent ?? '', keyword.value, followUp.value, owner.value,
  ]))

  // 寫進瀏覽歷程的內容；都是預設值就不寫。月份、區域、退出原因、vr 已經在網址上。
  const remembered = computed<Record<string, string | number> | undefined>(() => {
    const values = {
      grade: grade.value, source: source.value, referrer: referrer.value, deposit: hasDeposit.value, reason: noDepositReason.value,
      followUp: followUp.value, owner: owner.value, q: keyword.value, page: page.value > 1 ? page.value : '',
    }
    const used = Object.entries(values).filter(([, value]) => value !== '')
    return used.length ? { campus: props.campusKey, ...Object.fromEntries(used) } : undefined
  })

  function setMonth(value: string | null | undefined) {
    updates.month(value ?? '')
  }

  function setWithdrawCategory(value: string | null | undefined) {
    updates.withdrawCategory(value ?? '')
  }

  function setMissing(value: unknown) {
    updates.missing(isMissingField(value) ? value : '')
  }

  function setRecent(value: unknown) {
    updates.recent(isRecentEvent(value) ? value : '')
  }

  function clearFilters() {
    grade.value = ''
    source.value = ''
    referrer.value = ''
    hasDeposit.value = ''
    noDepositReason.value = ''
    followUp.value = ''
    owner.value = ''
    applySearch.cancel()
    search.value = ''
    keyword.value = ''
    updates.month('')
    updates.visitRequestId('')
    updates.area('')
    updates.withdrawCategory('')
    updates.missing('')
    updates.recent('')
    updates.clearTerm()
  }

  // ---- 常用篩選（2026-11-27）----
  // 存得起來的條件：分頁內的篩選加月份、區域、退出原因。不含搜尋字與「家長介紹」（都是人名或電話，
  // 不留在瀏覽器儲存空間）、不含 vr（某一筆預約）與頁首的學年學期（換學期後舊的條件才不會查不到東西）。
  const snapshot = computed<Record<string, string>>(() => {
    const out: Record<string, string> = {}
    const put = (key: string, value: string | undefined) => { if (value) out[key] = value }
    put('month', props.month)
    put('grade', grade.value)
    put('source', source.value)
    put('deposit', hasDeposit.value)
    put('reason', noDepositReason.value)
    put('followUp', followUp.value)
    put('owner', owner.value)
    put('area', areaFilter.value ? areaQuery(areaFilter.value) : '')
    put('withdraw', props.withdrawCategory)
    put('missing', props.missing)
    put('recent', props.recent)
    return out
  })
  function applySnapshot(view: Record<string, string>) {
    applySearch.cancel()
    search.value = ''
    keyword.value = ''
    referrer.value = ''
    grade.value = view.grade ?? ''
    source.value = view.source ?? ''
    hasDeposit.value = knownDeposit(view.deposit ?? '')
    noDepositReason.value = view.reason ?? ''
    followUp.value = knownFollowUp(view.followUp ?? '')
    // 常用篩選依帳號存、不分校區（2026-12-08 審查）：別校存的負責人不在這校名單裡，套了列表只會是空的。
    const savedOwner = view.owner ?? ''
    owner.value = savedOwner in OWNER_FILTER_LABELS || staff.value.some((person) => person.id === savedOwner) ? savedOwner : ''
    updates.visitRequestId('')
    updates.month(view.month ?? '')
    updates.area(view.area ?? '')
    updates.withdrawCategory(view.withdraw ?? '')
    setMissing(view.missing)
    setRecent(view.recent)
  }

  // ---- 篩選收合（2026-10-05，比照第九輪案件列表）----
  // 九個篩選攤開會把表格推到很下面：桌機常駐搜尋、月份、預繳、追蹤，其餘收進「更多篩選」；
  // 手機只常駐搜尋。收起時把收進去、已套用的條件列成可以逐一拿掉的標籤，展開時不重複列。
  const moreFiltersOpen = ref(false)
  const hiddenFilters = computed<ActiveFilter[]>(() => {
    const list: ActiveFilter[] = []
    if (narrow.value) {
      if (props.month) list.push({ key: 'month', label: `月份：${props.month}`, clear: () => setMonth('') })
      if (hasDeposit.value) list.push({ key: 'deposit', label: `預繳：${DEPOSIT_LABELS[hasDeposit.value] ?? hasDeposit.value}`, clear: () => { hasDeposit.value = '' } })
      if (followUp.value) list.push({ key: 'followUp', label: `追蹤：${FOLLOW_UP_SCOPE_LABELS[followUp.value]}`, clear: () => { followUp.value = '' } })
    }
    if (grade.value) list.push({ key: 'grade', label: `班別：${grade.value}`, clear: () => { grade.value = '' } })
    if (source.value) list.push({ key: 'source', label: `來源：${source.value}`, clear: () => { source.value = '' } })
    if (referrer.value) list.push({ key: 'referrer', label: `家長介紹：${referrer.value}`, clear: () => { referrer.value = '' } })
    if (noDepositReason.value) list.push({ key: 'reason', label: `未預繳原因：${noDepositReason.value}`, clear: () => { noDepositReason.value = '' } })
    if (props.withdrawCategory) list.push({ key: 'withdraw', label: `退出原因：${withdrawFilterLabel(props.withdrawCategory)}`, clear: () => setWithdrawCategory('') })
    if (props.missing) list.push({ key: 'missing', label: MISSING_OPTIONS[props.missing], clear: () => setMissing('') })
    if (props.recent) list.push({ key: 'recent', label: RECENT_LABELS[props.recent], clear: () => setRecent('') })
    if (owner.value) {
      const name = OWNER_FILTER_LABELS[owner.value] ?? ownerLabel(owner.value, staff.value)
      list.push({ key: 'owner', label: `負責人：${name}`, clear: () => { owner.value = '' } })
    }
    return list
  })
  const showChips = computed(() => !moreFiltersOpen.value && hiddenFilters.value.length > 0)

  return {
    grade, source, referrer, hasDeposit, noDepositReason, followUp, owner, search, keyword, page, remembered, areaFilter,
    filtered, hasFilters, currentFilters, filterKey, setMonth, setWithdrawCategory, setMissing, setRecent, clearFilters,
    moreFiltersOpen, hiddenFilters, showChips, snapshot, applySnapshot,
  }
}

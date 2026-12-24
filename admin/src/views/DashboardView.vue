<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { admissionsFilled } from '../admissions/family'
import { api } from '../api/client'
import type { RecruitmentVisit } from '../api/types'
import type { AttendanceKind } from '../composables/visitAttendance'
import { ARRIVAL_FORM_CANCEL_TEXT } from '../composables/useArrivalAdmissionsForm'
import { useAttendanceMarking } from '../composables/useAttendanceMarking'
import { lazyComponent } from '../composables/lazyComponent'
import { BOOKING_MODE_LABELS, CAMPUS_LABELS, attentionListPath, campusLabel, campusLabels, contentEditorPath, contentItemLabel, formatTime } from '../api/labels'
import { usePermissions } from '../composables/usePermissions'
import { canOpenPath } from '../router/nav'
import { useAuthStore } from '../stores/auth'
import { STALE_MS, useOpenRequestsStore } from '../stores/openRequests'
import { VISIT_PHASE_LABELS } from '../utils/visitSchedule'

interface TodayVisit {
  id: string
  parent_name: string
  campus_key: string
  start_time: string
  end_time: string
  // 2026-10-06 行程板：孩子、電話、狀態（已到場、未到場也留在名單）；舊版 API 沒有。
  child_name?: string | null
  phone?: string | null
  status?: string
  // 招生資料填過沒有；沒有招生訪視、招生沒開或看不到招生的人是 null。
  admissions_filled?: boolean | null
}

// 本週五校（今天起七天）：已預約幾組、還可約幾組（只有自選場次的校有數字）。
interface WeekCampus {
  campus_key: string
  mode: string
  booked: number
  open: number | null
}

// 最新一版還沒上官網的內容項（從未發布，或發布後又存了新草稿）。
interface PendingPublishItem {
  kind: string
  campus_key: string | null
  latest_version: number
  published_version: number | null
  updated_at: string | null
}

// 官網上或最新草稿引用的素材已被刪除（missing）或還沒處理好（not_ready）。
interface MediaIssue {
  kind: string
  campus_key: string | null
  missing: number
  not_ready: number
  /** 官網上的版本就有問題（家長看到破圖或備用圖）；否則只有草稿有問題 */
  live: boolean
}

// 排程到點沒有發布（檢查不過），而且之後還沒有人發布過這項內容。
interface FailedPublishJob {
  id: string
  kind: string
  campus_key: string | null
  revision_version: number
  publish_at: string
  error: string | null
}

interface DashboardSummary {
  today_visits: number
  today_visit_list?: TodayVisit[]
  // 已確認、場次時間已過、還沒標記到場（和案件列表「時間已過」裡的「尚未確認到場」同一批）。
  awaiting_attendance?: number
  my_unread_notifications?: number
  needs_attention?: number
  pending_follow_up: number
  pending_publish: number
  pending_publish_kinds?: string[]
  pending_publish_items?: PendingPublishItem[]
  content_media_issues?: MediaIssue[]
  failed_publish_jobs?: FailedPublishJob[]
  pending_review?: number
  campuses_without_active_booking: string[]
  // 開放家長選時段，但官網現在沒有任何可預約的場次（2026-09-25 起）。
  campuses_slots_without_openings?: string[]
  week_campuses?: WeekCampus[]
  // 系統狀態「要注意」的項數（2026-10-15）：只有總管理者有，其他人是 null。
  system_attention?: number | null
  // 開放線上表單，但「預約文案」沒有發布中的同意文字：官網對家長顯示暫停（2026-09-26 起）。
  failed_notifications: number
}

interface PendingReview { kind: string; campus_key: string | null; revision_id: string; submitted_by_email: string | null }
const reviews = ref<PendingReview[]>([])
// 待審清單讀不到時不能當成「沒有待審」：留一列提醒，也不能說「目前沒有待處理事項」。
const reviewsFailed = ref(false)
// 待審清單在彙總之後才背景讀：還沒回來、手上也沒有清單時算「還不知道」，
// 同樣不能先說「目前沒有待處理事項」再變成「內容等你審核」。
const reviewsLoading = ref(false)
let reviewsRequest = 0

const router = useRouter()
const authStore = useAuthStore()
const openRequests = useOpenRequestsStore()
const { can } = usePermissions()
const summary = ref<DashboardSummary | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
// 背景重讀（切回這個分頁、按「重新整理」）：畫面保留舊資料，不閃骨架。
const refreshing = ref(false)
const refreshFailed = ref(false)
const loadedAt = ref<number | null>(null)
// 30 秒走一次的時鐘：占位倒數與上方的日期跟著走，開著過夜也會換日。
const clockNow = ref(Date.now())

// 總覽上的連結只放點得進去的（第 27 條）：進不去的頁面會被導回總覽本身，
// 看起來像按了沒反應。櫃台進不了內容頁與「各校預約方式」，沒有「全站共用
// 內容」授權的分校管理者進不了共用內容頁。
const canOpen = (path: string) => canOpenPath(path, authStore.user)
// 時段、每週規則與預約方式由校區管理者設定（booking.manage），櫃台只能看。
const canManageBooking = computed(() => can('booking.manage'))
// 待發布、素材與排程這類內容提醒只給能編內容的人；每一列再看進不進得了編輯頁。
const canEditContent = computed(() => can('content.manage'))

// 彙總和側欄數字共用 store 的同一個請求（外殼換頁時可能已經在讀），
// 進一次總覽只打一次 /admin/dashboard。quiet：已經有資料時在背景重讀。
// fresh：剛標記到場之後，不沿用標記前就送出的請求。
async function load(options: { quiet?: boolean; fresh?: boolean } = {}) {
  const quiet = Boolean(options.quiet) && summary.value !== null
  if (quiet) {
    refreshing.value = true
  } else {
    loading.value = true
    error.value = null
  }
  try {
    summary.value = await openRequests.loadSummary<DashboardSummary>({ fresh: options.fresh })
    loadedAt.value = Date.now()
    clockNow.value = Date.now()
    error.value = null
    refreshFailed.value = false
    // 待審清單在背景補上，最急的參觀數字不用等它。
    void loadReviews()
  } catch {
    if (quiet) refreshFailed.value = true
    else error.value = '無法讀取總覽資料'
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

// 待審清單只列自己能發布的內容，沒有發布權的人不用讀。
async function loadReviews() {
  const request = ++reviewsRequest
  if (!((summary.value?.pending_review ?? 0) > 0 && can('content.publish'))) {
    reviews.value = []
    reviewsFailed.value = false
    reviewsLoading.value = false
    return
  }
  reviewsLoading.value = true
  try {
    const list = await api.get<PendingReview[]>('/admin/content-reviews')
    if (request !== reviewsRequest) return
    reviews.value = Array.isArray(list) ? list : []
    reviewsFailed.value = false
  } catch {
    if (request !== reviewsRequest) return
    reviews.value = []
    reviewsFailed.value = true
  } finally {
    if (request === reviewsRequest) reviewsLoading.value = false
  }
}
const reviewsUnknown = computed(() => reviewsLoading.value && reviews.value.length === 0)

// 不固定輪詢最重的彙總查詢：切回這個分頁或視窗時，距離上次讀取超過 30 秒才在背景重讀。
function onReturn() {
  if (document.visibilityState === 'hidden') return
  clockNow.value = Date.now()
  if (loading.value || refreshing.value || loadedAt.value === null) return
  if (Date.now() - loadedAt.value > STALE_MS) void load({ quiet: true })
}

// 開著過夜：日期換了，「今天的參觀」與各項件數也要換成新的一天，不能上面寫今天、
// 下面還是昨天的資料。每換一天只自動重讀一次（讀不到也不每 30 秒重試），不是輪詢；
// 分頁在背景時不讀，切回來由 onReturn 重讀。
let dayReloadedFor = ''
function tick() {
  clockNow.value = Date.now()
  if (document.visibilityState === 'hidden') return
  if (loadedAt.value === null || loading.value || refreshing.value) return
  const today = taipeiDay(clockNow.value)
  if (taipeiDay(loadedAt.value) === today || dayReloadedFor === today) return
  dayReloadedFor = today
  void load({ quiet: true })
}

let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  clock = setInterval(tick, 30_000)
  document.addEventListener('visibilitychange', onReturn)
  window.addEventListener('focus', onReturn)
})
onBeforeUnmount(() => {
  clearInterval(clock)
  document.removeEventListener('visibilitychange', onReturn)
  window.removeEventListener('focus', onReturn)
})

const TAIPEI = 'Asia/Taipei'
const todayFormatter = new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'long', timeZone: TAIPEI })
const clockFormatter = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TAIPEI })
const shortDateTimeFormatter = new Intl.DateTimeFormat('zh-TW', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TAIPEI,
})
const dayFormatter = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TAIPEI })
function taipeiDay(time: number): string {
  return dayFormatter.format(new Date(time))
}
// 「9月29日星期二」：日與星期之間有沒有空白隨瀏覽器（ICU 版本）而不同（Node 22.22 是「9月29日 星期二」），
// 同一個畫面在不同電腦長得不一樣，單元測試也跟著時過時不過。分隔用的空白一律拿掉（2026-10-13）。
const todayLabel = computed(() => todayFormatter.formatToParts(new Date(clockNow.value))
  .map((part) => (part.type === 'literal' ? part.value.replace(/\s+/g, '') : part.value))
  .join(''))
// 資料不是今天讀的（開著過夜、換日後重讀失敗）就連日期一起寫：「更新於 09/29 17:30」。
const updatedLabel = computed(() => {
  if (loadedAt.value === null) return ''
  const loaded = new Date(loadedAt.value)
  return taipeiDay(loadedAt.value) === taipeiDay(clockNow.value)
    ? clockFormatter.format(loaded)
    : shortDateTimeFormatter.format(loaded).replace(/\s+/g, ' ')
})
// 今天的參觀依狀態與現在時間標示：已到場、未到場直接看狀態（整天留在名單上）；還沒標記的
// 看場次時間——場次時間是台北的「HH:MM:SS」，跟台北現在的「HH:MM」比字串即可。
const nowClock = computed(() => clockFormatter.format(new Date(clockNow.value)))
type VisitPhase = 'done' | 'no_show' | 'ended' | 'ongoing' | ''
function visitPhase(visit: TodayVisit): VisitPhase {
  if (visit.status === 'completed') return 'done'
  if (visit.status === 'no_show') return 'no_show'
  const now = nowClock.value
  if (formatTime(visit.end_time) <= now) return 'ended'
  if (formatTime(visit.start_time) <= now) return 'ongoing'
  return ''
}
// 狀態用字（已到場、未到場、還沒標記、進行中）與案件列表共用 utils/visitSchedule.ts 的 VISIT_PHASE_LABELS，不在這裡另寫一份。
// 還沒標記到場的，場次開始後才給「到了／沒來」（同案件列表）。
const attendanceDue = (visit: TodayVisit) => visitPhase(visit) === 'ended' || visitPhase(visit) === 'ongoing'
// 上午／下午分組：12:00 以前算上午。
const todayGroups = computed(() => {
  const list = summary.value?.today_visit_list ?? []
  const groups = [
    { key: 'am', label: '上午', rows: list.filter((visit) => formatTime(visit.start_time) < '12:00') },
    { key: 'pm', label: '下午', rows: list.filter((visit) => formatTime(visit.start_time) >= '12:00') },
  ]
  return groups.filter((group) => group.rows.length > 0)
})
// 摘要句：「義華 2 組、明華 1 組，1 組結束了還沒標記」，只在有名單時寫（2026-11-26）：
// 沒有參觀、或沒有案件讀取權只拿到總數時，下面的空狀態已經寫了同一句，不重複。
// 「N 組結束了還沒標記」是要動手的那一段，另外加粗上色。
const todayList = computed(() => summary.value?.today_visit_list ?? [])
// 各校照固定的五校順序排（義華、明華、崇德、國際、仁武），不跟著今天誰先來變動；
// 兩校以上先寫總數「共 8 組：」（2026-11-26 第二輪）。
const CAMPUS_ORDER = Object.keys(CAMPUS_LABELS)
const campusRank = (key: string) => {
  const index = CAMPUS_ORDER.indexOf(key)
  return index < 0 ? CAMPUS_ORDER.length : index
}
const todayCampusCounts = computed(() => {
  const byCampus = new Map<string, number>()
  for (const visit of todayList.value) byCampus.set(visit.campus_key, (byCampus.get(visit.campus_key) ?? 0) + 1)
  return [...byCampus].sort((a, b) => campusRank(a[0]) - campusRank(b[0]))
})
const todayByCampus = computed(() => todayCampusCounts.value.map(([key, count]) => `${campusLabel(key)} ${count} 組`).join('、'))
const todayTotalLead = computed(() => (todayCampusCounts.value.length > 1 ? `共 ${todayList.value.length} 組：` : ''))
const todayUnmarked = computed(() => todayList.value.filter((visit) => visitPhase(visit) === 'ended').length)
// 「現在」線（2026-11-26）：畫在第一組還沒開始的參觀前面；前面要有已經開始的、後面要有還沒開始的，
// 線才有意義（全部還沒開始或全部開始了就不畫）。場次時間與現在都是台北的「HH:MM」，比字串即可。
const nowLineBefore = computed(() => {
  const list = todayList.value
  const next = list.findIndex((visit) => formatTime(visit.start_time) > nowClock.value)
  return next > 0 ? list[next]!.id : null
})

// 今天的名單直接標記到場（2026-10-05 第九輪）：場次開始後（進行中、已結束）才出現，同案件列表；
// 先確認一次，寫出家長與場次。標完就離開名單（後端只列還沒標記的），重讀彙總。
const canHandleVisits = computed(() => can('booking.handle'))
const RecordDialog = lazyComponent(() => import('../components/admissions/RecordDialog.vue'))
const { busyId: attendanceBusy, formMounted: arrivalFormMounted, mark, arrival } = useAttendanceMarking({ listName: '名單', onSettled: () => load({ quiet: true, fresh: true }) })
const { open: arrivalOpen, record: arrivalRecord, options: arrivalOptions, lead: arrivalLead } = arrival
// 剛標記到場打開的寫「之後再填」；從「填招生資料」打開的維持「取消」（同案件列表）。
const arrivalCancelText = computed(() => (arrivalLead.value ? ARRIVAL_FORM_CANCEL_TEXT : undefined))
// 標記到場時按了「之後再填」的，回到總覽要看得出是哪一位（2026-12-22）。
const showFill = (visit: TodayVisit) => arrival.opensForm.value && visit.status === 'completed' && visit.admissions_filled !== true
async function fillAdmissions(visit: TodayVisit) {
  arrivalFormMounted.value = true
  // 還沒有招生訪視（招生入學開著之前到場的）：打開案件，頁首就能建立。
  if ((await arrival.openFor(visit, { justArrived: false })) === 'missing') void router.push(`/visit-requests/${visit.id}`)
}
function onAdmissionsSaved(saved: RecruitmentVisit) {
  const visit = todayList.value.find((item) => item.id === saved.visit_request_id)
  if (visit) visit.admissions_filled = admissionsFilled(saved)
}
const markTodayAttendance = (visit: TodayVisit, kind: AttendanceKind) =>
  mark({ ...visit, status: 'confirmed', slot: { slot_date: taipeiDay(clockNow.value), start_time: visit.start_time, end_time: visit.end_time } }, kind)

// 草稿、排程這類清單只要知道哪一天幾點，不寫年份：「09/28 21:45」。
function shortDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : shortDateTimeFormatter.format(date).replace(/\s+/g, ' ')
}

// 給自己的內容通知（送審、核准或退回、排程沒有發布）還沒讀的則數：側欄不掛數字，改在總覽與頁首提醒。
const myNotices = computed(() => summary.value?.my_unread_notifications ?? 0)
// 關了時段、設了休假日或停用分校，但家長還要來的案件：不聯絡的話家長會照原時間到園。
const needsAttention = computed(() => summary.value?.needs_attention ?? 0)
const followUpDue = computed(() => summary.value?.pending_follow_up ?? 0)
const awaitingAttendance = computed(() => summary.value?.awaiting_attendance ?? 0)
// 主按鈕帶去最急的一批：場次關了家長還要來，再來是到期追蹤。按鈕上的字講的是
// 點進去那一批，數字也只算那一批，不把幾批加總之後只帶去其中一批。
const primary = computed(() => {
  // 待辦清單最上面那項：不聯絡的話家長會照原時間到園。
  if (needsAttention.value > 0) return { to: `${attentionListPath()}&excluded=hide`, label: '聯絡要改期的家長', count: needsAttention.value }
  if (followUpDue.value > 0) return { to: '/visit-requests?due=1&excluded=hide', label: '追蹤到期案件', count: followUpDue.value }
  return { to: '/visit-requests', label: '查看參觀案件', count: 0 }
})
const slotsWithoutOpenings = computed(() => summary.value?.campuses_slots_without_openings ?? [])
// 本週五校（2026-10-06）：有這張表就不再放「校區尚未開放預約」提醒卡，未開放的校在表裡給開放入口。
const weekCampuses = computed(() => summary.value?.week_campuses ?? [])
const campusesWithoutBooking = computed(() => (weekCampuses.value.length ? [] : summary.value?.campuses_without_active_booking ?? []))
function weekModeText(row: WeekCampus): string {
  if (row.mode === 'paused') return '未開放'
  return BOOKING_MODE_LABELS[row.mode]?.replace(/（.*）$/, '').replace(/官方帳號|洽詢|預約網站/, '') || row.mode
}
// 各校預約方式的入口字：暫停的校是「開放」；電話、LINE 這類已經開放、只是不是選場次的校，
// 原本也寫「開放」，像是還沒開（2026-11-26 改成「設定」）。
const weekBookingLinkText = (row: WeekCampus) => (row.mode === 'paused' ? '開放' : '設定')
const openableContent = <T extends { kind: string; campus_key: string | null }>(rows: T[] | undefined): T[] =>
  canEditContent.value ? (rows ?? []).filter((row) => canOpen(contentEditorPath(row.kind, row.campus_key))) : []
const pendingPublishItems = computed(() => openableContent(summary.value?.pending_publish_items))
const pendingPublishKinds = computed(() =>
  canEditContent.value ? (summary.value?.pending_publish_kinds ?? []).filter((kind) => canOpen(contentEditorPath(kind))) : [],
)
const pendingPublishCount = computed(() => {
  const s = summary.value
  if (!s || !canEditContent.value) return 0
  if (s.pending_publish_items) return pendingPublishItems.value.length
  // 舊版 API 只有種類或只有總數。
  return s.pending_publish_kinds ? pendingPublishKinds.value.length : s.pending_publish
})
const mediaIssues = computed(() => openableContent(summary.value?.content_media_issues))
// 草稿尚未公開是要處理裡最不急、也最容易變長的一項（每個內容項一列，後端依儲存時間新到舊排）。
// 超過 4 項時先列最近存的 3 項，其餘按「顯示全部」才展開（2026-11-26 第二輪）：
// 不然十幾列草稿會把系統提醒與本週五校推到兩三屏之外。只多 1 項時直接全列，不為了藏一列多一顆鈕。
const DRAFTS_SHOWN = 3
const draftsExpanded = ref(false)
const draftsCollapsible = computed(() => pendingPublishItems.value.length > DRAFTS_SHOWN + 1)
const shownPendingPublish = computed(() =>
  draftsCollapsible.value && !draftsExpanded.value ? pendingPublishItems.value.slice(0, DRAFTS_SHOWN) : pendingPublishItems.value,
)
const failedJobs = computed(() => openableContent(summary.value?.failed_publish_jobs))
const visibleReviews = computed(() => openableContent(reviews.value))

// 常用：一列文字連結（2026-10-06 行程板），只列點得進去的。櫃台常接電話或現場預約，
// 補登直接打開案件列表的對話框（new=1），關掉後停在「接下來」；參觀場次一頁同時是場次設定與接待月曆，只放一個入口。
const shortcuts = computed(() =>
  [
    ...(can('booking.handle') ? [{ to: '/visit-requests?group=upcoming&new=1', title: '補登案件' }] : []),
    { to: '/visit-calendar', title: canManageBooking.value ? '設定參觀場次' : '查看參觀場次' },
    { to: '/content/home-hero', title: '更新首頁文字' },
    { to: '/content/campus-profile', title: '修改各校資料' },
    { to: '/media', title: '上傳素材' },
    { to: '/users', title: '管理使用者' },
  ].filter((link) => canOpen(link.to)),
)

function mediaIssueText(issue: MediaIssue): string {
  const parts: string[] = []
  if (issue.missing) parts.push(`${issue.missing} 個已刪除`)
  if (issue.not_ready) parts.push(`${issue.not_ready} 個還沒處理好`)
  return `${issue.live ? '官網上' : '草稿'} ${parts.join('、')}`
}

// 不寫版本號（第四輪文案）：園方只要知道有沒有發布過、什麼時候存的。
function pendingPublishText(item: PendingPublishItem): string {
  const state = item.published_version === null ? '從未發布' : '有修改尚未發布'
  const saved = shortDateTime(item.updated_at)
  return saved ? `${state}・${saved} 儲存` : state
}

function failedJobText(job: FailedPublishJob): string {
  const when = shortDateTime(job.publish_at)
  return `${when ? `排定 ${when} 發布的草稿` : '排定發布的草稿'}沒有執行${job.error ? `：${job.error}` : ''}`
}

// 待辦整列是連結：報讀器只唸數字、標題與要去哪裡，說明段落放在描述裡。
function taskAria(key: string) {
  return {
    'aria-labelledby': `task-${key}-n task-${key}-t task-${key}-a`,
    'aria-describedby': `task-${key}-d`,
  }
}

const systemAttention = computed(() => summary.value?.system_attention ?? 0)

// 要處理分三組（2026-11-26）：參觀預約、官網內容、系統。總管理者同時看到好幾類時，
// 十來項混在一起分不出哪些是櫃台的事、哪些是內容的事；只有一組時不寫組名。
const visitTodo = computed(() => {
  const s = summary.value
  if (!s) return false
  return (
    needsAttention.value > 0 ||
    s.pending_follow_up > 0 ||
    awaitingAttendance.value > 0 ||
    campusesWithoutBooking.value.length > 0 ||
    slotsWithoutOpenings.value.length > 0
  )
})
const contentTodo = computed(() =>
  failedJobs.value.length > 0 ||
  reviewsFailed.value ||
  visibleReviews.value.length > 0 ||
  mediaIssues.value.length > 0 ||
  (myNotices.value > 0 && canOpen('/releases')) ||
  pendingPublishCount.value > 0,
)
const systemTodo = computed(() => systemAttention.value > 0 || (summary.value?.failed_notifications ?? 0) > 0)
const taskGroupLabels = computed(() => [visitTodo.value, contentTodo.value, systemTodo.value].filter(Boolean).length > 1)
const hasTodo = computed(() => visitTodo.value || contentTodo.value || systemTodo.value)
</script>

<template>
  <div class="page dashboard" :aria-busy="loading">
    <div class="dash__intro">
      <div>
        <div class="dash__head">
          <h2 id="today-title" ref="todayHeading" class="dash__title" tabindex="-1">今天的參觀</h2><span class="dash__date">{{ todayLabel }}</span>
          <!-- 更新時間與重新整理管的是整頁（今天的名單也會重讀），2026-11-26 從「要處理」標題列搬到日期旁。 -->
          <span v-if="summary && loadedAt !== null" class="dash__updated">
            <span class="hint" :class="{ 'is-failed': refreshFailed }">{{ refreshFailed ? `沒有更新成功，仍是 ${updatedLabel} 的資料` : `更新於 ${updatedLabel}` }}</span>
            <el-button link type="primary" size="small" :loading="refreshing" @click="load({ quiet: true })">重新整理</el-button>
          </span>
        </div>
        <p v-if="todayList.length" class="dash__sum">{{ todayTotalLead }}{{ todayByCampus }}<template v-if="todayUnmarked">，<strong class="dash__sum-alert">{{ todayUnmarked }} 組結束了還沒標記</strong></template></p>
      </div>
      <router-link class="dash__primary" :to="primary.to">{{ primary.label }}<span v-if="primary.count" class="dash__primary-count num">{{ primary.count }}<span class="visually-hidden"> 件</span></span> <span aria-hidden="true">→</span></router-link>
    </div>
    <el-alert v-if="error" type="error" :closable="false" show-icon :title="error">
      <el-button @click="load()">重新載入</el-button>
    </el-alert>
    <el-skeleton v-else-if="loading" animated :rows="6" />
    <div v-else-if="summary" class="dash__board">
      <div class="dash__main">
        <section class="dash__today" aria-labelledby="today-title">
          <ol v-if="todayList.length" class="panel today">
            <template v-for="group in todayGroups" :key="group.key">
              <li class="today__group" aria-hidden="true">{{ group.label }}</li>
              <template v-for="visit in group.rows" :key="visit.id">
                <li v-if="visit.id === nowLineBefore" class="today__now" aria-hidden="true"><span class="num">現在 {{ nowClock }}</span></li>
                <li class="today__row" :class="visitPhase(visit) && `is-${visitPhase(visit)}`">
                  <div class="today__time">
                    <time class="num">{{ formatTime(visit.start_time) }}</time>
                    <span v-if="visitPhase(visit)" class="today__phase">{{ VISIT_PHASE_LABELS[visitPhase(visit) as Exclude<VisitPhase, ''>] }}</span>
                  </div>
                  <div class="today__who">
                    <router-link class="today__name" :to="`/visit-requests/${visit.id}`">{{ visit.parent_name }}<template v-if="visit.child_name"><span aria-hidden="true">・</span><span class="today__child">{{ visit.child_name }}</span></template></router-link>
                    <div class="today__meta">
                      <span>{{ campusLabel(visit.campus_key) }}</span>
                      <a v-if="visit.phone" class="num" :href="`tel:${visit.phone}`">{{ visit.phone }}</a>
                    </div>
                  </div>
                  <!-- 按鈕不能包在連結裡：和連結並排在同一列。 -->
                  <span v-if="canHandleVisits && attendanceDue(visit)" class="today__attendance" role="group" :aria-label="`${visit.parent_name} 到了嗎？`">
                    <el-button size="small" type="primary" plain :loading="attendanceBusy === visit.id" :disabled="Boolean(attendanceBusy)" :aria-label="`標記 ${visit.parent_name} 已到場`" @click="markTodayAttendance(visit, 'complete')">到了</el-button>
                    <el-button size="small" :disabled="Boolean(attendanceBusy)" :aria-label="`標記 ${visit.parent_name} 未到場`" @click="markTodayAttendance(visit, 'no_show')">沒來</el-button>
                  </span>
                  <el-button v-else-if="showFill(visit)" class="today__fill" size="small" link type="primary" :aria-label="`填招生資料：${visit.parent_name}`" @click="fillAdmissions(visit)">填招生資料</el-button>
                </li>
              </template>
            </template>
          </ol>
          <p v-else-if="summary.today_visits > 0" class="panel today__empty">今天有 {{ summary.today_visits }} 組參觀。<router-link to="/visit-requests?group=upcoming&excluded=hide">查看案件</router-link></p>
          <p v-else class="panel today__empty">今天沒有參觀。<router-link to="/visit-requests?group=upcoming">查看接下來的案件</router-link></p>
        </section>
      </div>

      <!-- 要處理在本週五校前面（2026-11-26）：要動手的事先看，本週五校是參考用的小表。 -->
      <aside class="dash__rail" aria-label="要處理與本週名額">
        <section class="dash__tasks" aria-labelledby="tasks-title">
          <div class="panel__head"><h2 id="tasks-title">要處理</h2></div>
          <!-- 背景重讀（切回分頁也會發生）只把待辦區標成忙碌，不讓整頁暫時不唸。 -->
          <div class="panel dash__task-list" :class="{ 'is-refreshing': refreshing }" :aria-busy="refreshing">
            <div v-if="visitTodo" class="task-group" :role="taskGroupLabels ? 'group' : undefined" :aria-labelledby="taskGroupLabels ? 'task-group-visits' : undefined">
              <p v-if="taskGroupLabels" id="task-group-visits" class="task-group__label">參觀預約</p>
              <router-link v-if="needsAttention > 0" class="task task--urgent" :to="`${attentionListPath()}&excluded=hide`" v-bind="taskAria('attention')">
                <span id="task-attention-n" class="task__number">{{ needsAttention }}</span>
                <div><h3 id="task-attention-t">場次已關閉或分校停用，家長還要來</h3><p id="task-attention-d">請聯絡家長改期或取消，避免家長照原時間到園。</p><span id="task-attention-a" class="task__action">查看</span></div>
              </router-link>
              <router-link v-if="summary.pending_follow_up > 0" class="task" to="/visit-requests?due=1&excluded=hide" v-bind="taskAria('due')">
                <span id="task-due-n" class="task__number">{{ summary.pending_follow_up }}</span>
                <div><h3 id="task-due-t">到期待追蹤</h3><span id="task-due-d" class="visually-hidden">之前記下「下次聯絡」的案件到期了</span><span id="task-due-a" class="task__action">查看</span></div>
              </router-link>
              <router-link v-if="awaitingAttendance > 0" class="task" to="/visit-requests?group=past&status=confirmed&excluded=hide" v-bind="taskAria('arrival')">
                <span id="task-arrival-n" class="task__number">{{ awaitingAttendance }}</span>
                <div><h3 id="task-arrival-t">參觀時間過了，還沒標記到場</h3><span id="task-arrival-d" class="visually-hidden">沒標記的話，參觀預約統計的到場數字會偏低</span><span id="task-arrival-a" class="task__action">查看</span></div>
              </router-link>
              <router-link v-if="campusesWithoutBooking.length && canOpen('/booking')" class="task" to="/booking" v-bind="taskAria('booking')">
                <span id="task-booking-n" class="task__number">{{ campusesWithoutBooking.length }}</span>
                <div><h3 id="task-booking-t">校區尚未開放預約</h3><p id="task-booking-d">{{ campusLabels(campusesWithoutBooking) }}目前暫停或尚未設定預約方式，家長無法送出需求。</p><span id="task-booking-a" class="task__action">檢查各校預約方式</span></div>
              </router-link>
              <div v-else-if="campusesWithoutBooking.length" class="task">
                <span class="task__number">{{ campusesWithoutBooking.length }}</span>
                <div><h3>校區尚未開放預約</h3><p>{{ campusLabels(campusesWithoutBooking) }}目前暫停或尚未設定預約方式，家長無法從官網送出需求。預約方式由校區管理者設定。</p></div>
              </div>
              <router-link v-if="slotsWithoutOpenings.length" class="task" to="/visit-calendar" v-bind="taskAria('slots')">
                <span id="task-slots-n" class="task__number">{{ slotsWithoutOpenings.length }}</span>
                <div v-if="canManageBooking"><h3 id="task-slots-t">開放選場次，但沒有可預約的場次</h3><p id="task-slots-d">{{ campusLabels(slotsWithoutOpenings) }}官網顯示「目前沒有開放的參觀場次」，家長送不出預約。請新增場次或每週開放規則。</p><span id="task-slots-a" class="task__action">設定參觀場次</span></div>
                <div v-else><h3 id="task-slots-t">開放選場次，但沒有可預約的場次</h3><p id="task-slots-d">{{ campusLabels(slotsWithoutOpenings) }}官網顯示「目前沒有開放的參觀場次」，家長送不出預約。新增場次或每週開放規則由校區管理者處理。</p><span id="task-slots-a" class="task__action">查看參觀場次</span></div>
              </router-link>
            </div>
            <div v-if="contentTodo" class="task-group" :role="taskGroupLabels ? 'group' : undefined" :aria-labelledby="taskGroupLabels ? 'task-group-content' : undefined">
              <p v-if="taskGroupLabels" id="task-group-content" class="task-group__label">官網內容</p>
              <div v-if="failedJobs.length > 0" class="task task--urgent">
                <span class="task__number">{{ failedJobs.length }}</span>
                <div>
                  <h3>排程發布沒有執行</h3>
                  <p>時間到了但檢查沒通過，官網還是舊內容。修好後直接發布或重新排程；不發布就在編輯頁按「知道了」。</p>
                  <ul class="task__rows">
                    <li v-for="job in failedJobs" :key="job.id">
                      <router-link :to="contentEditorPath(job.kind, job.campus_key)">{{ contentItemLabel(job.kind, job.campus_key) }} <span aria-hidden="true">→</span></router-link>
                      <span>{{ failedJobText(job) }}</span>
                    </li>
                  </ul>
                  <router-link v-if="canOpen('/releases')" class="task__action" to="/releases?tab=schedules">查看全站排程 <span aria-hidden="true">→</span></router-link>
                </div>
              </div>
              <div v-if="reviewsFailed" class="task">
                <span class="task__number">{{ summary.pending_review }}</span>
                <div>
                  <h3>送審清單讀取失敗</h3>
                  <p>有內容送上來等審核，但清單沒有讀到，暫時列不出是哪幾項。</p>
                  <el-button class="task__retry" :loading="reviewsLoading" @click="loadReviews()">重新載入送審清單</el-button>
                </div>
              </div>
              <div v-if="visibleReviews.length > 0" class="task">
                <span class="task__number">{{ visibleReviews.length }}</span>
                <div>
                  <h3>內容等你審核</h3>
                  <span class="task__kinds">
                    <router-link v-for="r in visibleReviews" :key="r.revision_id" :to="contentEditorPath(r.kind, r.campus_key)">
                      {{ contentItemLabel(r.kind, r.campus_key) }} <span aria-hidden="true">→</span>
                    </router-link>
                  </span>
                </div>
              </div>
              <div v-if="mediaIssues.length > 0" class="task">
                <span class="task__number">{{ mediaIssues.length }}</span>
                <div>
                  <h3>內容缺少素材或素材還沒處理好</h3>
                  <ul class="task__rows">
                    <li v-for="issue in mediaIssues" :key="`${issue.kind}-${issue.campus_key ?? ''}`">
                      <router-link :to="contentEditorPath(issue.kind, issue.campus_key)">{{ contentItemLabel(issue.kind, issue.campus_key) }} <span aria-hidden="true">→</span></router-link>
                      <span :class="{ 'is-live': issue.live }">{{ mediaIssueText(issue) }}</span>
                    </li>
                  </ul>
                  <router-link v-if="canOpen('/media')" class="task__action" to="/media">查看素材庫 <span aria-hidden="true">→</span></router-link>
                </div>
              </div>
              <router-link v-if="myNotices > 0 && canOpen('/releases')" class="task" to="/releases" v-bind="taskAria('notices')">
                <span id="task-notices-n" class="task__number">{{ myNotices }}</span>
                <div><h3 id="task-notices-t">有內容通知還沒看</h3><span id="task-notices-d" class="visually-hidden">送審、核准或退回，以及排程沒有發布的通知</span><span id="task-notices-a" class="task__action">查看</span></div>
              </router-link>
              <div v-if="pendingPublishCount > 0" class="task">
                <span class="task__number">{{ pendingPublishCount }}</span>
                <div>
                  <h3>草稿尚未公開</h3>
                  <ul v-if="pendingPublishItems.length" id="task-drafts-rows" class="task__rows">
                    <li v-for="item in shownPendingPublish" :key="`${item.kind}-${item.campus_key ?? ''}`">
                      <router-link :to="contentEditorPath(item.kind, item.campus_key)">{{ contentItemLabel(item.kind, item.campus_key) }} <span aria-hidden="true">→</span></router-link>
                      <span>{{ pendingPublishText(item) }}</span>
                    </li>
                  </ul>
                  <!-- 舊版 API 只有種類（沒有逐項清單）才列種類；v-else 要緊接在清單後面（2026-12-08 審查）。 -->
                  <span v-else class="task__kinds">
                    <router-link v-for="kind in pendingPublishKinds" :key="kind" :to="contentEditorPath(kind)">
                      {{ contentItemLabel(kind) }} <span aria-hidden="true">→</span>
                    </router-link>
                  </span>
                  <el-button v-if="draftsCollapsible" class="task__more" link type="primary" size="small" :aria-expanded="draftsExpanded" aria-controls="task-drafts-rows" @click="draftsExpanded = !draftsExpanded">
                    {{ draftsExpanded ? `只列最近 ${DRAFTS_SHOWN} 項` : `顯示全部 ${pendingPublishItems.length} 項` }}
                  </el-button>
                </div>
              </div>
            </div>
            <div v-if="systemTodo" class="task-group" :role="taskGroupLabels ? 'group' : undefined" :aria-labelledby="taskGroupLabels ? 'task-group-system' : undefined">
              <p v-if="taskGroupLabels" id="task-group-system" class="task-group__label">系統</p>
              <router-link v-if="systemAttention > 0" class="task task--urgent" to="/system-status" v-bind="taskAria('system')">
                <span id="task-system-n" class="task__number">{{ systemAttention }}</span>
                <div><h3 id="task-system-t">系統狀態有 {{ systemAttention }} 項要注意</h3><span id="task-system-d" class="visually-hidden">寄信設定、背景排程、轉檔、公開資料、粉專與廣告名單同步，或 Facebook 授權需要處理</span><span id="task-system-a" class="task__action">查看</span></div>
              </router-link>
              <router-link v-if="summary.failed_notifications > 0" class="task" to="/notifications" v-bind="taskAria('notify')">
                <span id="task-notify-n" class="task__number">{{ summary.failed_notifications }}</span>
                <div><h3 id="task-notify-t">通知寄送失敗</h3><span id="task-notify-d" class="visually-hidden">自動重試後仍沒送出的 Email 或 LINE 通知</span><span id="task-notify-a" class="task__action">重新寄送</span></div>
              </router-link>
            </div>
            <p v-if="!hasTodo && reviewsUnknown" class="dash__checking">正在讀取送審清單…</p>
            <div v-else-if="!hasTodo" class="dash__clear"><h3>目前沒有待處理事項</h3></div>
          </div>
        </section>

        <section v-if="weekCampuses.length" class="panel dash__week" aria-labelledby="week-title">
          <div class="panel__head"><h2 id="week-title">{{ weekCampuses.length === Object.keys(CAMPUS_LABELS).length ? '本週五校' : '本週名額' }}</h2><span class="hint">今天起 7 天</span></div>
          <table>
            <thead><tr><th scope="col">校區</th><th scope="col">已預約</th><th scope="col">還可約</th><th scope="col"><span class="visually-hidden">前往</span></th></tr></thead>
            <tbody>
              <tr v-for="row in weekCampuses" :key="row.campus_key" :class="{ 'is-off': row.mode !== 'slots' }">
                <th scope="row">{{ campusLabel(row.campus_key) }}</th>
                <td class="num">{{ row.mode === 'slots' || row.booked ? row.booked : '—' }}</td>
                <!-- 自選場次但這 7 天已經沒有名額（2026-11-26）：0 用警示色，不必逐列比數字才看得出來。 -->
                <td :class="{ num: row.open !== null, 'is-short': row.mode === 'slots' && row.open === 0 }">{{ row.open !== null ? row.open : weekModeText(row) }}</td>
                <td>
                  <router-link v-if="row.mode === 'slots'" :to="`/visit-calendar?campus=${row.campus_key}`" :aria-label="`場次：${campusLabel(row.campus_key)}`">場次</router-link>
                  <router-link v-else-if="canOpen('/booking')" to="/booking">{{ weekBookingLinkText(row) }}</router-link>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </aside>

      <!-- 常用在桌機排在今天名單下面（2026-11-26）：原本在整張板子下面，要處理一長就被推出第一屏。
           DOM 仍在最後，鍵盤順序是名單 → 要處理 → 本週五校 → 常用；單欄時照 DOM 排在最下面。 -->
      <nav class="dash__links" aria-label="常用">
        <span class="hint">常用</span>
        <router-link v-for="link in shortcuts" :key="link.title" :to="link.to">{{ link.title }}</router-link>
      </nav>
    </div>
    <!-- 第一次標記到場後一直掛著：RecordDialog 在打開的那一刻（open 變 true，或掛上時已是 true）才把 record 帶進表單。 -->
    <RecordDialog
      v-if="arrivalFormMounted"
      v-model="arrivalOpen"
      mode="edit"
      :campus-key="arrivalRecord?.campus_key ?? ''"
      :record="arrivalRecord"
      :options="arrivalOptions"
      :lead="arrivalLead"
      :cancel-text="arrivalCancelText"
      @saved="onAdmissionsSaved"
    />
  </div>
</template>

<style scoped>
.dash__intro { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 20px; }
.dash__head { display: flex; align-items: baseline; gap: 4px 14px; flex-wrap: wrap; }
.dash__title { font-size: var(--text-3xl); outline: none; scroll-margin-top: calc(var(--top-h) + 16px); }
.dash__date { color: var(--ink-3); font-size: var(--text-base); }
.dash__sum { margin-top: 6px; color: var(--ink-2); }
/* inline-block：放不下時整段一起換行，不從「還／沒標記」中間折。 */
.dash__sum-alert { display: inline-block; color: var(--brand-gold-ink); font-weight: 600; }
.dash__primary { display: inline-flex; align-items: center; justify-content: center; gap: 20px; flex-shrink: 0; min-height: 44px; padding: 0 18px; border-radius: var(--radius); background: var(--el-color-primary); color: var(--surface); font-weight: 500; }
.dash__primary-count { min-width: 24px; margin-left: -12px; padding: 0 7px; border-radius: 999px; background: var(--surface); color: var(--el-color-primary); font-size: var(--text-sm); font-weight: 600; line-height: 22px; text-align: center; }
.dash__primary:hover { background: var(--el-color-primary-dark-2); text-decoration: none; }
/* 更新時間跟在日期後面，用細分隔點和日期分開。 */
.dash__updated { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
.dash__updated::before { content: '・'; content: '・' / ''; color: var(--line-strong); margin-right: 2px; }
.dash__updated .hint.is-failed { color: var(--el-color-warning-dark-2); }

/* 桌機兩欄：左欄今天的名單＋常用，右欄要處理與本週五校跨兩列。
   第二列用 1fr：右欄比左欄長時，多出來的高度給第二列的空白，常用仍緊接在名單下面。
   右欄隨頁寬在 340–400px 之間（2026-11-26 第二輪）：固定 340 時名單那欄留一大片白，
   要處理的標題卻常折成兩行、把動作擠到角落。 */
.dash__board { display: grid; grid-template-columns: minmax(0, 1fr) clamp(340px, 34%, 400px); grid-template-rows: auto 1fr; gap: 24px; align-items: start; }
.dash__main { grid-column: 1; grid-row: 1; display: grid; gap: 28px; min-width: 0; }
.dash__rail { grid-column: 2; grid-row: 1 / span 2; display: grid; gap: 24px; min-width: 0; }
.panel__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 20px; border-bottom: 1px solid var(--line); }
.panel__head h2 { font-size: var(--text-lg); }
.dash__tasks .panel__head { padding: 0 0 10px; border-bottom: 0; }

/* 今天的參觀：上午／下午分組，一列一組家庭，時間在左、到了／沒來在右。 */
.today { list-style: none; margin: 0; padding: 0; }
.today__group { padding: 8px 20px; font-size: var(--text-xs); font-weight: 600; color: var(--ink-3); background: var(--surface-2); border-top: 1px solid var(--line); }
.today__group:first-child { border-top: 0; border-radius: var(--radius-lg) var(--radius-lg) 0 0; }
.today__row { display: grid; grid-template-columns: 88px minmax(0, 1fr) auto; align-items: center; gap: 16px; padding: 14px 20px; border-top: 1px solid var(--line); }
.today__time time { display: block; font-size: var(--text-lg); font-weight: 600; }
.today__phase { display: block; font-size: var(--text-xs); color: var(--ink-3); }
.today__name { font-size: var(--text-md); font-weight: 600; color: var(--ink); }
.today__child { font-weight: 400; color: var(--ink-2); }
.today__meta { display: flex; flex-wrap: wrap; gap: 2px 12px; margin-top: 2px; font-size: var(--text-sm); color: var(--ink-2); }
.today__attendance { display: flex; flex-shrink: 0; gap: 6px; }
.today__attendance .el-button + .el-button { margin-left: 0; }
.today .is-ongoing { background: var(--el-color-success-light-9); }
.today .is-ongoing .today__phase { color: var(--status-live-ink); font-weight: 500; }
/* 結束了還沒標記：整列淡暖色底（同草稿／待注意的暖黃），一眼找到要按「到了／沒來」的列。 */
.today .is-ended { background: var(--el-color-warning-light-9); }
.today .is-ended .today__time time, .today .is-ended .today__phase { color: var(--brand-gold-ink); }
.today .is-ended .today__phase { font-weight: 500; }
/* 淡綠、淡暖底上的電話連結用深一階的操作色：預設的 --el-color-primary 壓在進行中的淡綠底只有 4.41:1
   （axe 實測，13px 的字要 4.5:1）。 */
.today .is-ongoing .today__meta a, .today .is-ended .today__meta a { color: var(--admin-accent-hover); }
.today .is-done .today__phase { color: var(--status-live-ink); }
.today .is-done .today__time time, .today .is-no_show .today__time time, .today .is-done .today__name, .today .is-no_show .today__name { color: var(--ink-3); }
/* 現在線：高度 0、不推動列，只在兩列之間畫一條操作色的線，左邊一顆「現在 14:20」。 */
.today__now { position: relative; height: 0; border-top: 2px solid var(--el-color-primary); z-index: 1; }
.today__now span { position: absolute; top: -11px; left: 12px; padding: 0 8px; border-radius: 999px; background: var(--el-color-primary); color: var(--surface); font-size: var(--text-xs); font-weight: 600; line-height: 20px; }
.today__now + .today__row { border-top: 0; }
.today__empty { margin: 0; padding: 20px; color: var(--ink-2); }
.today__empty a { margin-left: 8px; }

/* 本週五校：小表，數字靠右。 */
.dash__week table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
.dash__week th, .dash__week td { padding: 9px 20px; text-align: right; border-top: 1px solid var(--line); }
.dash__week thead th { border-top: 0; padding-top: 10px; padding-bottom: 6px; font-size: var(--text-xs); font-weight: 600; color: var(--ink-3); }
.dash__week th[scope="row"], .dash__week th:first-child { text-align: left; font-weight: 600; }
.dash__week th + th, .dash__week td + td { padding-left: 8px; }
.dash__week .is-off td { color: var(--ink-3); }
.dash__week td.is-short { color: var(--el-color-warning-dark-2); font-weight: 600; }

/* 要處理：分組（參觀預約、官網內容、系統），一列一件。
   第一行是數字、標題、動作（動作固定靠右）；說明與子清單在下面，和標題左緣對齊。 */
.task-group + .task-group { border-top: 1px solid var(--line); }
.task-group__label { padding: 10px 16px 0; font-size: var(--text-xs); font-weight: 600; color: var(--ink-3); }
.task { display: flex; gap: 12px; align-items: flex-start; padding: 12px 16px; color: var(--ink); }
.task + .task { border-top: 1px solid var(--line); }
.task-group__label + .task { padding-top: 8px; }
/* 標題一行約 20px，數字方塊 28px：下移 4px 讓標題和數字置中對齊。 */
.task > div { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 4px 12px; padding-top: 4px; }
.task > div > * { grid-column: 1 / -1; }
.task > div > h3 { grid-column: 1; grid-row: 1; }
.task > div > .task__action { grid-column: 2; grid-row: 1; justify-self: end; white-space: nowrap; }
a.task:hover { text-decoration: none; background: var(--surface-2); }
.task--urgent .task__number { background: var(--el-color-warning-light-9); color: var(--brand-gold-ink); }
.task__number { flex-shrink: 0; display: grid; place-items: center; min-width: 28px; height: 28px; padding: 0 6px; border-radius: var(--radius); background: var(--el-color-primary-light-9); color: var(--admin-accent-hover); font-weight: 600; font-size: var(--text-sm); }
.task h3 { font-size: var(--text-base); font-weight: 500; }
.task p { color: var(--ink-2); font-size: var(--text-sm); line-height: 1.6; max-width: 60ch; }
.task__action { color: var(--el-color-primary); font-weight: 500; font-size: var(--text-sm); }
.task__kinds { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 2px; }
.task__kinds a, .task__rows a { color: var(--el-color-primary); font-weight: 500; font-size: var(--text-sm); }
/* 子清單一項兩行：連結在上、狀態在下（2026-11-26 第二輪）。原本排同一行、放不下才折，
   同一張清單裡有的一行、有的兩行，看不出哪句狀態屬於哪一項。 */
.task__rows { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 6px; }
.task__rows li { display: grid; justify-items: start; }
.task__rows li > span { color: var(--ink-3); font-size: var(--text-sm); overflow-wrap: anywhere; min-width: 0; }
/* 「顯示全部 N 項」和上面的連結同一個字級與粗細，貼左、不留按鈕預設的高度。 */
.task__more.el-button { justify-self: start; height: auto; min-height: 24px; margin-top: 2px; padding: 0; font-size: var(--text-sm); font-weight: 500; }
.task__rows li > span.is-live { color: var(--el-color-danger); }
.task__retry { justify-self: start; margin-top: 4px; }
/* 背景重讀時保留舊資料，只淡一點表示正在更新。 */
.dash__task-list { transition: opacity 180ms var(--ease-out); }
.dash__task-list.is-refreshing { opacity: .6; }
.dash__clear { padding: 16px; color: var(--ink-3); }
.dash__clear h3 { font-size: var(--text-base); font-weight: 500; }
.dash__checking { padding: 16px; color: var(--ink-3); }

/* 常用：一列文字連結。 */
.dash__links { grid-column: 1; grid-row: 2; display: flex; flex-wrap: wrap; gap: 8px 20px; padding-top: 4px; }
.dash__links .hint { flex-basis: 100%; }
.dash__links a { font-weight: 500; }

@media (max-width: 1100px) {
  .dash__board { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; }
  .dash__main, .dash__rail, .dash__links { grid-column: auto; grid-row: auto; }
}
@media (max-width: 720px) {
  .dash__intro { flex-direction: column; gap: 14px; }
  .dash__primary { width: 100%; }
  .dash__title { font-size: var(--text-2xl); }
  /* 整列空白處都等同點家長名字（同案件列表）：名字只有一行字高，緊接著就是電話，手指偏一點就會撥出去。 */
  .today__row { position: relative; grid-template-columns: 72px minmax(0, 1fr); gap: 4px 12px; padding: 14px 16px; }
  .today__name::after { position: absolute; inset: 0; content: ''; }
  .today__meta a, .today__attendance, .today__fill.el-button { position: relative; z-index: 1; }
  /* 電話是 44px 高的點擊範圍，校區要和它置中對齊：原本校區貼上緣、電話在中間，看起來像錯開的兩行。 */
  .today__meta { align-items: center; margin-top: 0; }
  .today__meta a { display: inline-flex; align-items: center; min-height: 44px; }
  /* 有電話的列：44px 點擊範圍裡上下各有約 12px 空白，列自己的下留白收掉，才不會下面比上面空一截。 */
  .today__row:has(.today__meta a) { padding-bottom: 4px; }
  /* 手機：按鈕換到名字下面一整列，各占一半、44px 高。 */
  .today__attendance { grid-column: 1 / -1; }
  .today__attendance .el-button { flex: 1 1 0; min-height: 44px; }
  .today__row:has(.today__meta a) .today__attendance { margin-bottom: 10px; }
  .today__fill.el-button { grid-column: 2; justify-self: start; min-height: 44px; }
  .task { padding: 12px 14px; }
  .task-group__label { padding-inline: 14px; }
  /* inline-flex 會吃掉文字和箭頭之間的空白，用 gap 補回來（桌機是行內文字，空白還在）。 */
  .task__kinds a, .task__rows a, a.task__action { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; }
  /* 連結 44px 高、字在中間：狀態往上收，緊跟自己的連結，不會像下一項的開頭。 */
  .task__rows { gap: 2px; }
  .task__rows li > span { margin-top: -10px; }
  .task__more.el-button { min-height: 44px; margin-top: 0; }
  .dash__links a { display: inline-flex; align-items: center; min-height: 44px; }
  /* 「場次」連結的點擊範圍是整格、44px 高。 */
  .dash__week tbody th, .dash__week td { position: relative; padding-block: 13px; }
  .dash__week td a::before { position: absolute; inset: 0; content: ''; }
  /* 手機：更新時間自成一行，不要行首的分隔點。 */
  .dash__updated { flex-basis: 100%; }
  .dash__updated::before { display: none; }
  /* 44px 點擊範圍用負邊距收回去，這一行才不會比標題還高（上下都是不能點的文字，不會疊到別的按鈕）。 */
  .dash__updated .el-button { min-height: 44px; margin-block: -12px; }
  /* 標題列上的連結維持 44px 點擊範圍，但不撐高標題列，標題才和數字對齊。 */
  .task > div > a.task__action { margin-block: -12px; }
}
</style>

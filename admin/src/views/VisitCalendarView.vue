<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight } from '@element-plus/icons-vue'
import { api, ApiError } from '../api/client'
import { useAuthStore } from '../stores/auth'
import { usePermissions } from '../composables/usePermissions'
import { useCampusScope } from '../composables/useCampusScope'
import { useClock } from '../composables/useClock'
import { useRequestSequence } from '../composables/useRequestSequence'
import { notifyWarning } from '../composables/notify'
import { lazyComponent } from '../composables/lazyComponent'
import { ARRIVAL_FORM_CANCEL_TEXT } from '../composables/useArrivalAdmissionsForm'
import { useAttendanceMarking } from '../composables/useAttendanceMarking'
import type { AttendanceKind } from '../composables/visitAttendance'
import { taipeiToday } from '../admissions/academic'
import { taipeiDay } from '../utils/visitSchedule'
import PageHeader from '../components/PageHeader.vue'
import CampusSelect from '../components/CampusSelect.vue'
import WeeklySessionsCard from '../components/sessions/WeeklySessionsCard.vue'
import DayPanel from '../components/sessions/DayPanel.vue'
import SlotUsagePane from '../components/sessions/SlotUsagePane.vue'
import ClosureDialog from '../components/sessions/ClosureDialog.vue'
import HolidayImportDialog from '../components/sessions/HolidayImportDialog.vue'
import { BOOKING_MODE_LABELS, campusLabel } from '../api/labels'
import { dayAriaLabel, dayChips, daySeats, isDue, type CalendarSlot, type CalendarVisit } from '../utils/calendarChips'

// 參觀場次：在月曆上看每天排了誰，點一天看名單、標記到場、補登、停止／恢復某一場、設休假、加開；
// 每週固定場次在月曆下方設定。跟案件列表讀同一份資料（visit_slots＋visit_requests），按日期排開。
const RecordDialog = lazyComponent(() => import('../components/admissions/RecordDialog.vue'))
const ManualVisitDialog = lazyComponent(() => import('../components/ManualVisitDialog.vue'))

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const MAX_CHIPS = 3

const route = useRoute()
const router = useRouter()
const CALENDAR_PATH = route.path
const { visibleCampusKeys } = useCampusScope({ autoSelect: false })
const { can } = usePermissions()
const canManage = computed(() => can('booking.manage'))
const auth = useAuthStore()
const canConfigureBooking = computed(() => canManage.value && ['super_admin', 'campus_admin'].includes(auth.user?.role ?? ''))
// 從其他頁帶 ?campus=renwu 進來就直接看那一校；切校時寫回網址（replace，不堆歷史），
// 重新整理或從案件返回都還是同一校。只管一校的帳號不必選。
const campusFromQuery = (value: unknown): string =>
  typeof value === 'string' && visibleCampusKeys.value.includes(value) ? value : ''
// 一次看一個校區；沒指定時預設第一個可見校區。
const campusFilter = ref(campusFromQuery(route.query.campus) || visibleCampusKeys.value[0] || '')
const sessionsCard = ref<InstanceType<typeof WeeklySessionsCard> | null>(null)

// 頁籤（2026-10-13 場次使用情況）：預設接待月曆不帶網址；tab=usage 是場次使用情況。
// 校區選擇器在頁籤列旁（頁籤外），兩個頁籤共用；切頁籤用 replace 寫回網址，不堆歷史。
// 兩個頁籤的內容各放在自己的 el-tab-pane 裡（讀屏的 tab／tabpanel 才對得起來），並用 v-if 只在目前頁籤掛載：
// 月曆內容離開就卸載（每週場次卡片沒存的修改會丟，所以離開前要問）、使用情況只在這個頁籤才讀 API。
type VisitTab = 'calendar' | 'usage'
const tabFromQuery = (value: unknown): VisitTab => (value === 'usage' ? 'usage' : 'calendar')
const tab = ref<VisitTab>(tabFromQuery(route.query.tab))
// 離開接待月曆時，每週場次卡片有沒存的修改要先問（取消就留在原頁籤）。問要放在 el-tabs 的 before-leave：
// 它自己會先把點到的頁籤標成選取，只有 before-leave 回 false 才會退回，頁籤列與內容才不會不同步；方向鍵切換也走這裡。
// 程式改 tab（網址、「到接待月曆改規則」）時 el-tabs 是被 modelValue 帶著走，內容已經換了，這時 tab 已不是 calendar，不再問。
async function confirmLeaveCalendar(_next: string | number, current: string | number): Promise<boolean> {
  if (current !== 'calendar' || tab.value !== 'calendar') return true
  return (await sessionsCard.value?.confirmLeave()) !== false
}
const setTab = (name: string | number) => {
  tab.value = tabFromQuery(name)
}
watch(tab, value => {
  if (tabFromQuery(route.query.tab) === value) return
  const query = { ...route.query }
  if (value === 'usage') query.tab = 'usage'
  else delete query.tab
  void router.replace({ query })
})
watch(() => route.query.tab, value => {
  if (route.path !== CALENDAR_PATH) return
  const next = tabFromQuery(value)
  if (next !== tab.value) tab.value = next
})
const campusName = computed(() => campusLabel(campusFilter.value))

// 日期一律用 YYYY-MM-DD 字串與 UTC 正午的 Date 計算，避免時區讓格子錯一天。
function parse(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`)
}
function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}
function addDays(value: string, days: number): string {
  const d = parse(value)
  d.setUTCDate(d.getUTCDate() + days)
  return iso(d)
}

// 前後幾個月的同一天；那個月沒有這一天（31 號）就停在月底。
function addMonths(value: string, months: number): string {
  const [y, m, d] = value.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y!, m! + months, 0, 12)).getUTCDate()
  return iso(new Date(Date.UTC(y!, m! - 1 + months, Math.min(d!, lastDay), 12)))
}

// 星期一＝0（和每週規則的 weekday 同一套）。
const weekdayOf = (value: string) => (parse(value).getUTCDay() + 6) % 7

// 選的那一天記在網址（?day=2026-12-29，今天就不寫）：點家長進案件再返回、重新整理，都還停在那一天。
function dayFromQuery(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  const date = parse(value)
  // 2 月 30 日這種不存在的日期會被順延成別天，不收。
  return !Number.isNaN(date.getTime()) && iso(date) === value ? value : ''
}

const today = ref(taipeiToday())
const selectedDay = ref(dayFromQuery(route.query.day) || today.value)
const month = ref(selectedDay.value.slice(0, 7)) // YYYY-MM

const monthLabel = computed(() => {
  const [y, m] = month.value.split('-')
  return `${y} 年 ${Number(m)} 月`
})

// 月曆從該月第一天所在那週的星期一開始，只排到該月最後一天那一週（4–6 週），不多畫整列下個月的日期。
const gridDays = computed(() => {
  const first = `${month.value}-01`
  const [y, m] = month.value.split('-').map(Number)
  const weekday = weekdayOf(first)
  const daysInMonth = new Date(Date.UTC(y!, m!, 0, 12)).getUTCDate()
  const start = addDays(first, -weekday)
  return Array.from({ length: Math.ceil((weekday + daysInMonth) / 7) * 7 }, (_, i) => addDays(start, i))
})
// role=grid 的格子要包在 role=row 裡（axe aria-required-children／parent）；列用
// display: contents，版面仍是同一個 7 欄 grid。
const gridWeeks = computed(() => Array.from({ length: gridDays.value.length / 7 }, (_, i) => gridDays.value.slice(i * 7, i * 7 + 7)))

const slots = ref<CalendarSlot[]>([])
// 手上的場次是哪一校、哪一月的。和畫面上選的不同，就是還沒讀到：名單寫「正在讀取」，不能寫這天沒有場次，
// 不然邊接電話邊換月份的人會照著回答家長。加開、停止後的重讀不算，資料還是同一校同一月。
const loadedFor = ref('')
const showing = computed(() => `${campusFilter.value}|${month.value}`)
const loading = ref(false)
const error = ref<string | null>(null)
const requests = useRequestSequence()

type Holidays = Map<string, { id: string; reason: string | null }>
const holidays = ref<Holidays>(new Map())
// 固定場次有哪些星期、最多開放到幾天後：後端每天只往後排到「今天＋開放天數」。
const rules = ref<{ weekdays: Set<number>; advanceDays: number } | null>(null)
// 每週固定場次卡片的位置：每天要看的是月曆與名單，卡片放在月曆下方；這一校還沒設過場次時月曆是空的，卡片改放最前面。
// 每一校讀回來時決定一次（null＝還沒讀到，先不放卡片），之後存檔、重讀都留在原位，不會按了儲存卡片就跳走。
const rulesFirst = ref<boolean | null>(null)
// 官網目前是別種預約方式（電話、LINE、暫停）時，家長看不到這些場次。寫在月曆最上面；由每週固定場次卡片讀到後往上報。
const otherMode = ref('')
// 只讀不寫：由 load 確認還是最後一次請求才寫入，換校時先選的那一校較晚回來不會蓋掉。
// 「全部校區」沒有單一校的休假，回空的。讀不到就跟月曆一起算讀取失敗（2026-12-16）：原本靜靜回空的，
// 休假標示不見、當天面板還能加開或恢復，看起來像那天照常開放。
async function loadSchedule(campus: string): Promise<{ holidays: Holidays; rules: { weekdays: Set<number>; advanceDays: number } | null }> {
  if (!campus) return { holidays: new Map(), rules: null }
  const schedule = await api.get<{ rules?: { weekday: number }[]; max_advance_days?: number; exceptions: { id: string; exception_date: string; reason: string | null }[] }>(`/admin/visit-schedule/${campus}`)
  return {
    holidays: new Map(schedule.exceptions.map(e => [e.exception_date, { id: e.id, reason: e.reason }])),
    rules: { weekdays: new Set((schedule.rules ?? []).map(rule => rule.weekday)), advanceDays: schedule.max_advance_days ?? 0 },
  }
}

// 只有接待月曆頁籤才讀月曆與休假；使用情況頁籤背景不讀。在使用情況頁籤換校區、月份時先不讀，切回月曆時（下方 watch(tab)）一次讀最新的。
// quiet：切回分頁時的重讀。不蓋讀取遮罩；失敗時保留原畫面並提醒，不能收掉當天面板（正在填的「加開一場」會不見）。
let loadedAt = 0
// 切回分頁時 visibilitychange 與 focus 會連著來，靜默重讀進行中就不再發第二次。
let refreshing = false
async function load(options: { quiet?: boolean } = {}) {
  if (tab.value !== 'calendar') return
  const request = requests.begin()
  const wanted = showing.value
  if (!options.quiet) {
    loading.value = true
    error.value = null
  }
  try {
    const days = gridDays.value
    const params = new URLSearchParams({ date_from: days[0]!, date_to: days[days.length - 1]! })
    if (campusFilter.value) params.set('campus_key', campusFilter.value)
    const [result, schedule] = await Promise.all([api.get<CalendarSlot[]>(`/admin/visit-calendar?${params}`), loadSchedule(campusFilter.value)])
    if (requests.isCurrent(request)) {
      slots.value = result
      loadedFor.value = wanted
      holidays.value = schedule.holidays
      rules.value = schedule.rules
      rulesFirst.value ??= schedule.rules?.weekdays.size === 0
      loadedAt = Date.now()
    }
  } catch (err) {
    if (requests.isCurrent(request) && options.quiet) {
      notifyWarning('無法更新接待月曆，畫面可能不是最新。')
    } else if (requests.isCurrent(request)) {
      slots.value = []
      loadedFor.value = ''
      holidays.value = new Map()
      rules.value = null
      // 月曆讀不到時卡片照樣放出來：它自己讀場次設定，讀不到有自己的「重新載入」。
      rulesFirst.value ??= false
      error.value = err instanceof ApiError && err.status === 404 ? '你沒有這個校區的權限。' : '無法讀取接待月曆，請重新載入。'
    }
  } finally {
    if (requests.isCurrent(request)) loading.value = false
  }
}

// 換校區時先拿掉舊校的場次與休假（2026-12-22，#174）：不然新校讀回來之前，標題已是新校、月曆和當天名單卻還是舊校的。
// 換月份是同一校，原本的資料沒有錯，留著等新的。
watch([month, campusFilter], (_now, [, previousCampus]) => {
  if (campusFilter.value !== previousCampus) {
    slots.value = []
    loadedFor.value = ''
    holidays.value = new Map()
    rules.value = null
    rulesFirst.value = null
    otherMode.value = ''
  }
  void load()
})
watch(tab, value => {
  if (value === 'calendar') void load()
  else rulesFirst.value = null
})
watch(campusFilter, campus => {
  if ((route.query.campus ?? '') === campus) return
  const query = { ...route.query }
  if (campus) query.campus = campus
  else delete query.campus
  void router.replace({ query })
})
watch(() => route.query.campus, value => {
  if (route.path !== CALENDAR_PATH) return
  const campus = campusFromQuery(value)
  if (campus && campus !== campusFilter.value) campusFilter.value = campus
})
watch(selectedDay, day => {
  if (route.path !== CALENDAR_PATH || (dayFromQuery(route.query.day) || today.value) === day) return
  const query = { ...route.query }
  if (day === today.value) delete query.day
  else query.day = day
  void router.replace({ query })
})
// 已經在這一頁時網址換了日期（上一頁、每週固定場次卡片裡的日期連結）。
watch(() => route.query.day, value => {
  if (route.path !== CALENDAR_PATH) return
  const day = dayFromQuery(value) || today.value
  if (day !== selectedDay.value) showDay(day)
})
// 已經在這一頁時網址換校（上一頁、帶 ?campus= 的連結）：卡片換校會丟掉沒存的場次修改，先問；
// 選擇留下就取消這次換頁，網址與畫面都留在原校（同 useCampusContent）。從校區選單換的已經在 switchCampus 問過，
// 走到這裡時 campusFilter 已是新校，不會再問一次。
// 網址直接切到使用情況（瀏覽器上一頁／前進、帶 ?tab=usage 的連結）不會經過頁籤的 before-leave，月曆卸載同樣會丟掉卡片沒存的修改，
// 所以在這裡補問，取消就整次換頁作廢（頁籤與網址都留在月曆）。從頁籤點的已經在 before-leave 問過：tab 先變成 usage 才寫網址，
// 走到這裡時 tab 已不是 calendar，不會再問一次。換校與切頁籤同時發生也只問一次。
onBeforeRouteUpdate(async (to) => {
  if (to.path !== CALENDAR_PATH) return true
  const campus = campusFromQuery(to.query.campus)
  const changesCampus = Boolean(campus) && campus !== campusFilter.value
  const leavesCalendar = tab.value === 'calendar' && tabFromQuery(to.query.tab) === 'usage'
  if (!changesCampus && !leavesCalendar) return true
  return (await sessionsCard.value?.confirmLeave()) !== false
})
// 有沒存的場次修改時切換校區前先問（離開頁面的詢問由卡片自己的離頁保護處理）。
async function switchCampus(campus: string) {
  if ((await sessionsCard.value?.confirmLeave()) === false) return
  campusFilter.value = campus
}

// 櫃台常整天開著月曆（2026-12-22）：切回這個分頁或視窗時，距上次讀取超過 60 秒就靜靜重讀一次，新的預約、取消、改期才看得到
// （同參觀案件列表，不做定時輪詢）。過了午夜「今天」一起換，還停在舊的今天的人跟著換到新的今天；選了別天的不動。
const STALE_MS = 60_000
function refreshIfStale() {
  if (document.visibilityState === 'hidden') return
  const before = today.value
  today.value = taipeiToday()
  if (today.value !== before && selectedDay.value === before) {
    selectedDay.value = today.value
    // 換月由 watch(month) 重讀。
    if (month.value === before.slice(0, 7) && month.value !== today.value.slice(0, 7)) {
      month.value = today.value.slice(0, 7)
      return
    }
  }
  if (tab.value !== 'calendar' || refreshing || loading.value || error.value || Date.now() - loadedAt < STALE_MS) return
  refreshing = true
  void load({ quiet: true }).finally(() => { refreshing = false })
}
onMounted(() => {
  void load()
  document.addEventListener('visibilitychange', refreshIfStale)
  window.addEventListener('focus', refreshIfStale)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', refreshIfStale)
  window.removeEventListener('focus', refreshIfStale)
})

const slotsByDay = computed(() => {
  const map = new Map<string, CalendarSlot[]>()
  for (const slot of slots.value) {
    const list = map.get(slot.slot_date) ?? []
    list.push(slot)
    map.set(slot.slot_date, list)
  }
  return map
})

// 每一格要畫的東西一次算好。now 每 30 秒更新：場次一開始，色塊就換成「尚未確認到場」、不再算可約。
const now = useClock()
// 一直開在前景過了午夜也要換（2026-12-24）：和切回分頁走同一段，停在舊的今天才跟著換，選了別天的不動。
watch(() => taipeiDay(now.value), refreshIfStale)
const cells = computed(() => new Map(gridDays.value.map((day) => {
  const daySlots = slotsByDay.value.get(day) ?? []
  const chips = dayChips(daySlots, now.value)
  const visits = chips.filter(chip => chip.kind === 'visit').length
  const holiday = holidays.value.get(day)
  return [day, {
    chips: chips.slice(0, MAX_CHIPS),
    more: chips.length - MAX_CHIPS,
    visits,
    due: chips.some(isDue),
    seats: daySeats(daySlots, now.value),
    label: dayAriaLabel(day, daySlots, holiday ? holiday.reason ?? '' : null, now.value),
  }] as const
})))

// 點到的日子還在這幾列格子裡（月底看得到下個月頭幾天）就不換月，不然剛點的那一格會跑掉。
function showDay(day: string) {
  selectedDay.value = day
  if (!gridDays.value.includes(day)) month.value = day.slice(0, 7)
}

function shiftMonth(delta: number) {
  const [y, m] = month.value.split('-').map(Number)
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1, 12))
  month.value = iso(d).slice(0, 7)
  selectedDay.value = month.value === today.value.slice(0, 7) ? today.value : `${month.value}-01`
}

// 只用鍵盤時（2026-12-22）：整個月曆只占一次 Tab，方向鍵換日期、Home／End 到那一週的頭尾、PageUp／PageDown 換月，
// 旁邊的名單跟著換。原本 42 格都要逐一 Tab 過去，才走得到名單。
const DAY_KEYS: Record<string, (day: string) => string> = {
  ArrowLeft: day => addDays(day, -1),
  ArrowRight: day => addDays(day, 1),
  ArrowUp: day => addDays(day, -7),
  ArrowDown: day => addDays(day, 7),
  Home: day => addDays(day, -weekdayOf(day)),
  End: day => addDays(day, 6 - weekdayOf(day)),
  PageUp: day => addMonths(day, -1),
  PageDown: day => addMonths(day, 1),
}
const grid = ref<HTMLElement | null>(null)
async function moveDay(event: KeyboardEvent) {
  const move = DAY_KEYS[event.key]
  if (!move || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  event.preventDefault()
  const day = move(selectedDay.value)
  if (event.key.startsWith('Page')) month.value = day.slice(0, 7)
  showDay(day)
  await nextTick()
  grid.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
}

function goToday() {
  today.value = taipeiToday()
  month.value = today.value.slice(0, 7)
  selectedDay.value = today.value
}

// 當天名單放得下時在月曆右側、跟著捲動，點了日期不必捲；窄螢幕與手機在月曆下方：
// 點了日期若名單不在畫面裡，捲到名單標題，不然看起來像沒反應。名單標題在畫面上半多一點（手機上
// 只露出標題與第一個時段）也算看不到；已經看得到就不動，方便連續比較不同日期。
// 用鍵盤選日期（click 的 detail 為 0）不捲：焦點還在日期格上，捲走就看不到自己在哪。
const dayPanel = ref<{ $el: HTMLElement } | null>(null)
async function selectDay(day: string, event: MouseEvent) {
  showDay(day)
  if (event.detail !== 0) await revealPanel()
}
// 每週固定場次卡片裡的日期連結也走這裡：卡片在名單下面，點了要帶過去看。
async function revealPanel() {
  await nextTick()
  const heading = dayPanel.value?.$el?.querySelector('h2') as HTMLElement | null | undefined
  if (!heading) return
  const { top } = heading.getBoundingClientRect()
  if (top < 0 || top > window.innerHeight * 0.6) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    heading.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }
}

const selectedSlots = computed(() => slotsByDay.value.get(selectedDay.value) ?? [])
// 選的日子還沒排到（超過開放天數）、那個星期有固定場次：名單要說目前開放到哪天，不能寫「這天沒有場次」，
// 不然接電話的人會回答那天不能參觀。那個星期本來就沒開的，照樣是沒有場次。
const opensUntil = computed(() => {
  if (!rules.value?.advanceDays || !rules.value.weekdays.has(weekdayOf(selectedDay.value))) return null
  const until = addDays(today.value, rules.value.advanceDays)
  return selectedDay.value > until ? until : null
})

// 當天名單直接標記到場（2026-12-22）：和案件列表、總覽今天的名單同一套（場次開始後才出現、先確認一次）。
const canHandle = computed(() => can('booking.handle'))
const { busyId: attendanceBusy, formMounted: arrivalFormMounted, mark, arrival } = useAttendanceMarking({ listName: '名單', onSettled: () => load({ quiet: true }) })
const { open: arrivalOpen, record: arrivalRecord, options: arrivalOptions, lead: arrivalLead } = arrival
const markAttendance = (visit: CalendarVisit, slot: CalendarSlot, kind: AttendanceKind) => mark({ ...visit, campus_key: slot.campus_key, slot }, kind)

// 從當天名單補登（2026-12-22）：家長來電約這一天，場次已經看好了，補登時直接帶進去；建好留在月曆，接著看下一位。
const bookingOpen = ref(false)
const bookingSlotId = ref('')
function openBooking(slot: CalendarSlot) {
  bookingSlotId.value = slot.id
  bookingOpen.value = true
}

// 停班停課、匯入國定假日（2026-10-14）。從某一天的「寄停課通知」打開時日期與校區固定。
const closureOpen = ref(false)
const closureFixed = ref<{ date: string; campus: string; reason: string | null } | null>(null)
const holidayOpen = ref(false)
function openClosure() {
  closureFixed.value = null
  closureOpen.value = true
}
function openDayNotice() {
  closureFixed.value = { date: selectedDay.value, campus: campusFilter.value, reason: holidays.value.get(selectedDay.value)?.reason ?? null }
  closureOpen.value = true
}
</script>

<template>
  <div class="page">
    <PageHeader lead="月曆上點一天，看誰要來、調整那天的場次。" more="點月曆上的某一天，看得到那天有誰要來，可以標記到場、把來電的家長補登到那一場，也可以停止或恢復某一場、設休假、加開。每週固定的場次在月曆下方設定。「場次使用情況」看家長最早能約哪天、各時段坐了幾成。" />

    <div class="calendar__shell">
      <!-- 校區選擇器在 DOM 裡放在頁籤前面：el-tabs 的內容（面板）都在它自己的元素裡，選擇器放後面鍵盤要先走完整個面板才到。
           畫面上用 grid 把它排在頁籤列的右邊。 -->
      <CampusSelect class="calendar__campus" :model-value="campusFilter" :keys="visibleCampusKeys" @update:model-value="switchCampus" />
      <el-tabs :model-value="tab" class="calendar__tabs" :before-leave="confirmLeaveCalendar" @update:model-value="setTab">
        <el-tab-pane label="接待月曆" name="calendar" lazy>
          <template v-if="tab === 'calendar'">
            <!-- 鍵盤與讀屏的順序：月曆 → 當天名單 → 每週固定場次；寬螢幕名單排到右欄，順序不變。 -->
            <div class="calendar__area"><div class="calendar__board" :class="{ 'is-setup': rulesFirst }">
              <WeeklySessionsCard v-if="campusFilter && rulesFirst" ref="sessionsCard" class="calendar__rules" :campus-key="campusFilter" :can-manage="canManage" :can-configure-booking="canConfigureBooking" @saved="load()" @mode="otherMode = $event" @day-link="revealPanel" @import-holidays="holidayOpen = true" />
              <div class="calendar__main">
                <p v-if="otherMode" class="hint calendar__mode">官網目前是「{{ BOOKING_MODE_LABELS[otherMode] ?? otherMode }}」，家長看不到這些場次。<router-link v-if="canConfigureBooking" :to="`/booking?campus=${encodeURIComponent(campusFilter)}`">到各校預約方式</router-link></p>
                <div class="toolbar calendar__toolbar">
                  <div class="calendar__nav">
                    <el-button :icon="ArrowLeft" aria-label="上個月" @click="shiftMonth(-1)" />
                    <strong class="calendar__month" aria-live="polite">{{ monthLabel }}</strong>
                    <el-button :icon="ArrowRight" aria-label="下個月" @click="shiftMonth(1)" />
                    <el-button text @click="goToday">今天</el-button>
                  </div>
                  <div v-if="canManage && campusFilter" class="calendar__actions">
                    <el-button data-test="open-closure" @click="openClosure">停班停課</el-button>
                    <el-button data-test="open-holiday-import" @click="holidayOpen = true">匯入國定假日</el-button>
                  </div>
                </div>

                <el-alert v-if="error" type="error" :closable="false" show-icon :title="error" style="margin-bottom: 16px">
                  <el-button size="small" @click="load()">重新載入</el-button>
                </el-alert>

                <div class="panel calendar" :aria-busy="loading" v-loading="loading">
                  <div ref="grid" class="calendar__grid" role="grid" :aria-label="monthLabel" @keydown="moveDay">
                    <div class="calendar__row" role="row">
                      <div v-for="w in WEEKDAYS" :key="w" class="calendar__weekday" role="columnheader">{{ w }}</div>
                    </div>
                    <div v-for="(week, index) in gridWeeks" :key="index" class="calendar__row" role="row">
                      <button
                        v-for="day in week"
                        :key="day"
                        type="button"
                        role="gridcell"
                        class="calendar__day"
                        :class="{
                          'is-other': day.slice(0, 7) !== month,
                          'is-today': day === today,
                          'is-selected': day === selectedDay,
                          'is-holiday': holidays.has(day),
                          'has-seats': cells.get(day)!.seats > 0,
                        }"
                        :aria-selected="day === selectedDay"
                        :tabindex="day === selectedDay ? 0 : -1"
                        :aria-label="cells.get(day)!.label"
                        @click="selectDay(day, $event)"
                      >
                        <span class="calendar__head">
                          <span class="calendar__date num">{{ Number(day.slice(8)) }}</span>
                          <span v-if="holidays.has(day)" class="calendar__holiday">休假</span>
                          <span v-else-if="cells.get(day)!.seats" class="calendar__seats num">可約 {{ cells.get(day)!.seats }}</span>
                        </span>
                        <span v-for="chip in cells.get(day)!.chips" :key="chip.key" class="calendar__chip num" :data-kind="chip.kind" :data-status="chip.status" :class="{ 'is-due': isDue(chip) }">{{ chip.text }}</span>
                        <span v-if="cells.get(day)!.more > 0" class="calendar__more">＋{{ cells.get(day)!.more }}</span>
                        <span v-if="cells.get(day)!.visits" class="calendar__dot" :class="{ 'is-due': cells.get(day)!.due }" aria-hidden="true">{{ cells.get(day)!.visits }}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <!-- 格子的顏色與手機的數字點各代表什麼；色塊與格內共用同一組樣式。 -->
                <ul class="calendar__legend" aria-label="圖例">
                  <li><span class="calendar__swatch" data-kind="visit" aria-hidden="true" />有預約</li>
                  <li><span class="calendar__swatch" data-kind="due" aria-hidden="true" />尚未確認到場</li>
                  <li><span class="calendar__swatch" data-kind="done" aria-hidden="true" />已到場、未到場</li>
                  <li><span class="calendar__swatch" data-kind="stopped" aria-hidden="true" />停止申請</li>
                  <li><span class="calendar__swatch" data-kind="open" aria-hidden="true" />還可預約</li>
                  <li><span class="calendar__swatch is-holiday" aria-hidden="true" />休假</li>
                  <li class="calendar__legend-mobile"><span class="calendar__dot" aria-hidden="true">3</span>排入的組數</li>
                  <li class="calendar__legend-mobile"><span class="calendar__dot is-due" aria-hidden="true">3</span>有人尚未確認到場</li>
                  <li class="calendar__legend-mobile"><span class="calendar__legend-date num" aria-hidden="true">15</span>還有名額可約</li>
                </ul>
              </div>
              <!-- 讀取失敗時不給當天面板：場次與休假都不知道，停止、恢復、加開、設休假都可能做錯（2026-12-16）。 -->
              <DayPanel v-if="campusFilter && !error" ref="dayPanel" class="calendar__detail" :day="selectedDay" :campus-key="campusFilter" :slots="selectedSlots" :holiday="holidays.get(selectedDay) ?? null" :can-manage="canManage" :can-handle="canHandle" :attendance-busy="attendanceBusy" :opens-until="opensUntil" :pending="loadedFor !== showing" @changed="load()" @notify="openDayNotice" @attendance="markAttendance" @book="openBooking" @step="(days) => showDay(addDays(selectedDay, days))" />
              <WeeklySessionsCard v-if="campusFilter && rulesFirst === false" ref="sessionsCard" class="calendar__rules" :campus-key="campusFilter" :can-manage="canManage" :can-configure-booking="canConfigureBooking" @saved="load()" @mode="otherMode = $event" @day-link="revealPanel" @import-holidays="holidayOpen = true" />
            </div></div>
            <ClosureDialog v-if="canManage" v-model="closureOpen" :campus-keys="visibleCampusKeys" :default-campus="campusFilter" :fixed="closureFixed" @done="load()" />
            <HolidayImportDialog v-if="canManage" v-model="holidayOpen" :campus-keys="visibleCampusKeys" :default-campus="campusFilter" @done="load()" />
            <ManualVisitDialog v-if="canHandle && bookingSlotId" v-model="bookingOpen" :campus-keys="visibleCampusKeys" :default-campus="campusFilter" :default-slot-id="bookingSlotId" @created="load({ quiet: true })" />
            <!-- 第一次標記到場後一直掛著：RecordDialog 在打開的那一刻（open 變 true，或掛上時已是 true）才把 record 帶進表單。 -->
            <RecordDialog
              v-if="canHandle && arrivalFormMounted"
              v-model="arrivalOpen"
              mode="edit"
              :campus-key="arrivalRecord?.campus_key ?? ''"
              :record="arrivalRecord"
              :options="arrivalOptions"
              :lead="arrivalLead"
              :cancel-text="ARRIVAL_FORM_CANCEL_TEXT"
            />
          </template>
        </el-tab-pane>
        <el-tab-pane label="場次使用情況" name="usage" lazy>
          <SlotUsagePane v-if="tab === 'usage' && campusFilter" :campus-key="campusFilter" :campus-name="campusName" @go-calendar="tab = 'calendar'" />
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<style scoped>
.calendar__toolbar { justify-content: space-between; align-items: center; }
.calendar__mode { margin: 0 0 12px; }
/* 頁籤列在左、校區選擇器在右，面板在下一整列：el-tabs 本身不排版（display: contents），
   header 與 content 直接成為 .calendar__shell 這個 grid 的格子。列距就是原本頁籤列下方的 16px。 */
.calendar__shell { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 16px 12px; }
.calendar__campus { grid-column: 2; grid-row: 1; align-self: center; }
.calendar__campus.el-select { width: 160px; }
.calendar__tabs { display: contents; }
.calendar__tabs :deep(.el-tabs__header) { grid-column: 1; grid-row: 1; min-width: 0; margin-bottom: 0; }
/* el-tabs__content 預設 overflow: hidden，會把日期格的焦點框與陰影切掉；面板內容原本就在頁籤外，維持不裁切。 */
.calendar__tabs :deep(.el-tabs__content) { grid-column: 1 / -1; grid-row: 2; min-width: 0; overflow: visible; }
/* 放得下時（內容區 940px 以上，視窗 1280 展開側欄就有）當天名單放月曆右邊、跟著捲動，太長時自己捲；放不下就一欄往下排。
   看內容區寬度而不是視窗：側欄收合與否差 196px。第二列用 1fr：名單比月曆高時，多出來的高度給下面那一列，
   月曆與每週固定場次之間不會被撐開。 */
.calendar__area { container: calendar-area / inline-size; }
.calendar__board { display: grid; gap: 20px; }
.calendar__main { min-width: 0; }
/* 前後間距都由 .calendar__board 的 gap 給，拿掉 .panel + .panel 與卡片自己的外距。 */
.calendar__board > .panel { margin-block: 0; }
@container calendar-area (min-width: 940px) {
  .calendar__board { grid-template-columns: minmax(0, 1fr) clamp(320px, 34%, 360px); grid-template-rows: auto 1fr; column-gap: 16px; align-items: start; }
  .calendar__main, .calendar__rules { grid-column: 1; }
  .calendar__detail {
    grid-column: 2;
    grid-row: 1 / span 2;
    position: sticky;
    top: calc(var(--top-h) + 16px);
    max-height: calc(100vh - var(--top-h) - 32px);
    /* 不加 overscroll-behavior: contain：名單短的時候，滑鼠停在上面滾輪要能捲動整頁。 */
    overflow: auto;
  }
  /* 頁尾留白 48px，名單底下只留 16px：借用中間的 32px，捲到最底才不會被往上推到頁首後面。 */
  .calendar__board > .calendar__detail { margin-bottom: -32px; }
  .is-setup .calendar__rules { grid-column: 1 / -1; }
  .is-setup .calendar__main, .is-setup .calendar__detail { grid-row: 2; }
}
.calendar__legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 12px 0 0; padding: 0; list-style: none; color: var(--ink-2); font-size: var(--text-sm); }
.calendar__legend li { display: inline-flex; align-items: center; gap: 6px; }
/* 桌機看格內色塊，手機只剩數字點：兩邊各列自己看得到的那幾種。 */
.calendar__legend li.calendar__legend-mobile { display: none; }
.calendar__swatch { flex-shrink: 0; width: 20px; height: 14px; border-radius: 3px; }
.calendar__legend-date { font-size: var(--text-sm); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.calendar__nav { display: flex; align-items: center; gap: 8px; }
.calendar__actions { display: flex; flex-wrap: wrap; gap: 8px; }
.calendar__actions .el-button + .el-button { margin-left: 0; }
.calendar__nav .el-button + .el-button { margin-left: 0; }
.calendar__month { min-width: 8em; text-align: center; font-size: var(--text-lg); }
.calendar { overflow: hidden; container: calendar / inline-size; }
.calendar__grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.calendar__row { display: contents; }
.calendar__weekday {
  padding: 8px;
  font-size: var(--text-xs);
  color: var(--ink-3);
  text-align: center;
  border-bottom: 1px solid var(--line);
}
.calendar__day {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
  min-height: 80px;
  padding: 6px;
  border: 0;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.calendar__day:nth-child(7n + 7) { border-right: 0; }
.calendar__day:hover { background: var(--surface-3); }
.calendar__day:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.calendar__day.is-other { background: var(--surface-2); color: var(--ink-3); }
.calendar__day.is-selected { box-shadow: inset 0 0 0 2px var(--el-color-primary); }
.calendar__head { display: flex; align-items: center; justify-content: space-between; gap: 4px; min-height: 24px; }
.calendar__date { font-size: var(--text-sm); font-weight: 600; }
.calendar__seats { color: var(--ink-2); font-size: var(--text-xs); white-space: nowrap; }
.calendar__day.is-today .calendar__date {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--el-color-primary);
  color: var(--el-color-white);
}
.calendar__chip {
  overflow: hidden;
  padding: 1px 6px;
  border-radius: 4px;
  color: var(--ink);
  font-size: var(--text-xs);
  line-height: 1.5;
  white-space: nowrap;
  text-overflow: ellipsis;
}
/* 色塊：有預約是淡綠底＋綠色細框（2026-10-05 起不再用左側粗色條）；停止申請用紅底；
   還可預約只有灰框；已到場、未到場是灰底。都用同樣 1px 框，大小一致。圖例共用。 */
.calendar__chip, .calendar__swatch { border: 1px solid var(--el-color-success-light-5); background: var(--el-color-success-light-9); }
.calendar__chip[data-kind='stopped'], .calendar__swatch[data-kind='stopped'] { border-color: var(--el-color-danger); background: var(--el-color-danger); color: var(--surface); }
.calendar__chip[data-kind='open'], .calendar__swatch[data-kind='open'] { border-color: var(--line); background: transparent; color: var(--ink-3); }
/* 時間過了還沒標到了／沒來：暖黃＝待注意，和名單上「尚未確認到場」的標籤同一個顏色。 */
.calendar__chip.is-due, .calendar__swatch[data-kind='due'] { border-color: var(--el-color-warning-light-5); background: var(--el-color-warning-light-9); }
.calendar__chip[data-status='completed'], .calendar__chip[data-status='no_show'], .calendar__swatch[data-kind='done'] { border-color: var(--line-strong); background: var(--surface-3); color: var(--ink-3); }
/* 已結束的色塊不調淡：12px 小字一淡化就不到 4.5:1（DESIGN.md 規則）；已到場、未到場本來就是灰底。 */
.calendar__swatch.is-holiday { background: var(--surface-3); border-color: transparent; }
.calendar__day.is-holiday { background: var(--surface-3); }
.calendar__holiday { font-size: var(--text-xs); color: var(--ink-3); }
.calendar__more { font-size: var(--text-xs); color: var(--ink-3); }
.calendar__dot { display: none; }
/* 月曆右邊放了名單，格子變窄：縮內距，三個字的家長名字才放得下；差一兩像素時直接裁掉，不為了省略號少一個字。 */
@container calendar (max-width: 720px) {
  .calendar__day { padding: 5px 3px; }
  .calendar__chip { padding-inline: 3px; text-overflow: clip; }
}
@media (max-width: 720px) {
  /* 手機：校區選擇器獨佔頁籤列下面一整列（和其他頁面的 .toolbar 一樣滿寬），面板再往下。 */
  .calendar__shell { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
  .calendar__campus { grid-column: 1; grid-row: 2; }
  .calendar__campus.el-select { width: 100%; }
  .calendar__tabs :deep(.el-tabs__content) { grid-row: 3; margin-top: 8px; }
  .calendar__legend li { display: none; }
  .calendar__legend li.calendar__legend-mobile { display: inline-flex; }
  .calendar__day { min-height: 52px; align-items: center; padding: 4px 2px; }
  .calendar__head { min-height: 0; }
  .calendar__chip, .calendar__more, .calendar__holiday, .calendar__seats { display: none; }
  /* 底線＝桌機日期旁的「可約 N」：已關閉（含休假日）、已經開始的時段不算。 */
  .calendar__day.has-seats .calendar__date { text-decoration: underline; text-underline-offset: 3px; }
  .calendar__dot {
    display: inline-grid;
    place-items: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: 10px;
    background: var(--el-color-success);
    color: var(--el-color-white);
    font-size: var(--text-xs);
  }
  .calendar__dot.is-due { background: var(--el-color-warning-dark-2); }
}
</style>

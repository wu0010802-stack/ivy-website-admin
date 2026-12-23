<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'
import NoDepositList from './NoDepositList.vue'
import StatsDimensionTable from './StatsDimensionTable.vue'
import StatsOverview from './StatsOverview.vue'
import ProgressTab from './progress/ProgressTab.vue'
import MonthGradeTable from './stats/MonthGradeTable.vue'
import SourcePane from './stats/SourcePane.vue'
import StatsCompactBar from './stats/StatsCompactBar.vue'
import LoadFailure from '../analytics/LoadFailure.vue'
import { getStats } from '../../api/admissions'
import { campusLabel, formatDateTime } from '../../api/labels'
import type { AdmissionsStats } from '../../api/types'
import { taipeiToday, termLabel } from '../../admissions/academic'
import { DEFAULT_BOOKING_FILTER, type BookingFilter } from '../../admissions/bookingFilter'
import { SEMESTER_LABELS, UNCLASSIFIED_LABEL, UNCLASSIFIED_WITHDRAW } from '../../admissions/constants'
import { DEFAULT_AREA_VIEW, type AreaView } from '../../admissions/areaView'
import { DEFAULT_JOURNEY_FILTER, type JourneyFilter } from '../../admissions/journeyFormat'
import { NO_VALUE, formatRate, gradeColumns, priorityLabel, ratio, type StatsColumn, type StatsTarget } from '../../admissions/statsFormat'
import { STATS_GROUPS, STATS_SUB_LABELS, conditionsOf, groupOfSub, type StatsGroup, type StatsGroupKey } from '../../admissions/statsNav'
import { useStatsData } from '../../admissions/useStatsData'
import { DEFAULT_NO_DEPOSIT_TAB, isNoDepositTab, type StateTab } from '../../admissions/waiting'
import { lazyComponent } from '../../composables/lazyComponent'
import { useNarrowScreen } from '../../composables/useNarrowScreen'
import { usePermissions } from '../../composables/usePermissions'
import { useReturnScroll } from '../../composables/useReturnScroll'
import { DEFAULT_STATS_SUB, type StatsJump, type StatsSub } from '../../admissions/useAdmissionsFilters'
import { csvFilename } from '../../utils/csv'

// 招生統計（規格 9、10；2026-10-16 起是獨立的頁）。頁首的校區與入學學年學期由 AdmissionsStatsView 傳進來；這裡管導覽、
// 招生統計（/stats）的讀取與各分頁。2026-12-23 起打開先看「招生進度」（ProgressTab），原本的總覽改叫「每月統計」。
// 誰讀什麼：每月統計、班別、來源、接待、未預繳用 /stats，切到才讀；其餘分頁各讀各的，不等 /stats（讀失敗也不會互相拖累）。
// 換校區或學期先清空再讀（R15：不殘留別校的數字）；只換參考月份、或放太久切回來重讀，舊數字留著（useStatsData）。
// 警示與行動入口指到統計內的子分頁就請頁面跳過去（jump：瀏覽歷程加一筆，按上一頁回得來）；指到訪視明細也交給頁面（open-records）。
const props = defineProps<{
  campusKey: string
  schoolYear: number | null
  semester: number | null
  campusKeys: readonly string[]
  /** 網址帶過來幾次了（useAdmissionsFilters 的 arrivals）。 */
  arrival?: number
}>()
const emit = defineEmits<{
  'open-records': [filter: { month?: string; area?: string; withdraw?: string; open?: string }]
  'open-area': [campusKey: string]
  'clear-term': []
  /** 跳到另一個子分頁：頁面加一筆瀏覽歷程，畫面再跟著網址換。 */
  jump: [to: StatsJump]
  'update:campusKey': [value: string]
  'update:schoolYear': [value: number | null]
}>()

// 打開先看到的是招生進度：地圖、試算、匯入這些大的分頁切過去才下載。
const AreaTab = lazyComponent(() => import('./area/AreaTab.vue'))
const JourneyTab = lazyComponent(() => import('./JourneyTab.vue'))
const PotentialTab = lazyComponent(() => import('./potential/PotentialTab.vue'))
const ImportsTab = lazyComponent(() => import('./imports/ImportsTab.vue'))
const AdsTab = lazyComponent(() => import('./ads/AdsTab.vue'))
const ComparePane = lazyComponent(() => import('./stats/ComparePane.vue'))
const BookingStatsPane = lazyComponent(() => import('../analytics/BookingStatsPane.vue'))

// 統計表的匯出檔名：招生統計-表名-校區-學期-日期（沒選學年寫「全部學年」，只選學期就接上學期，
// 檔名才不會把只有上學期的數字寫成全部）。
const csvTerm = () => {
  if (props.schoolYear) return termLabel(props.schoolYear, props.semester)
  return props.semester === null ? '全部學年' : `全部學年${SEMESTER_LABELS[props.semester === 2 ? 2 : 1]}`
}
const csvName = (title: string) => csvFilename('招生統計', title, campusLabel(props.campusKey), csvTerm(), taipeiToday())

// 子分頁與各分頁自己的條件都由頁面放在網址（見 useAdmissionsFilters）；單獨掛載（測試）時沒有父層就用元件自己的值。
const sub = defineModel<StatsSub>('sub', { default: DEFAULT_STATS_SUB })
const noDepositTab = defineModel<StateTab['key']>('noDepositTab', { default: DEFAULT_NO_DEPOSIT_TAB })
/** 每月統計的參考月份（115.03）；空字串＝最新有資料的月份。 */
const referenceMonth = defineModel<string>('referenceMonth', { default: '' })
const booking = defineModel<BookingFilter>('booking', { default: () => ({ ...DEFAULT_BOOKING_FILTER }) })
const journey = defineModel<JourneyFilter>('journey', { default: () => ({ ...DEFAULT_JOURNEY_FILTER }) })
// 區域分析的地圖模式、選取的里與表格分頁（2026-10-16）。
const areaView = defineModel<AreaView>('areaView', { default: () => ({ ...DEFAULT_AREA_VIEW }) })
// 區域分析頁首的資料期別（AreaTab 讀到區域分析後報上來；重讀時是空字串）。
const areaPeriod = ref('')

// 導覽（2026-11-20）：上層四類、下層是該類的分頁（statsNav.ts），整塊黏在頁首下面；「資料匯入」在分類右邊另一顆。
// 分頁列自己畫、不用 el-tabs：el-tabs 只能把十二個分頁排成一排，而且分頁內容要留著（區域分析的地圖、各分頁自己
// 讀的資料），所以內容區是「開過才掛、之後用 v-show 切」。
const group = computed(() => groupOfSub(sub.value))
// 五校比較、廣告成效要看得到兩校以上才有；整類沒有分頁就不列。
// 2026-11-27 起招生統計可以授權給分校管理者（只看負責的校區）：廣告成效是全站數字（admissions.stats_site）、
// 資料匯入會整批改資料（admissions.imports），兩項仍只有總管理者有，沒有就不列入口。
const { can } = usePermissions()
const showCompare = computed(() => props.campusKeys.length > 1)
const canSeeAds = computed(() => showCompare.value && can('admissions.stats_site'))
const canImport = computed(() => can('admissions.imports'))
const visibleSubs = (item: StatsGroup) => item.subs.filter((key) => (key === 'ads' ? canSeeAds.value : key !== 'compare' || showCompare.value))
const groups = computed(() => STATS_GROUPS.filter((item) => visibleSubs(item).length > 0))
const tabs = computed(() => (group.value ? visibleSubs(group.value) : []))
const conditions = computed(() => conditionsOf(sub.value))
// 換分類時回到那一類上次看的分頁（第一次是那一類的第一頁）。
const lastSub = reactive<Partial<Record<StatsGroupKey, StatsSub>>>({})
function openGroup(item: StatsGroup) {
  if (item.key === group.value?.key) return
  const wanted = lastSub[item.key]
  setSub(wanted && visibleSubs(item).includes(wanted) ? wanted : visibleSubs(item)[0]!)
}
// 在這一頁按的換分頁（不是上一頁、下一頁）：從新分頁的開頭看起。
function setSub(value: StatsSub) {
  if (value === sub.value) return
  sub.value = value
  void settle()
}
const visited = reactive(new Set<StatsSub>())
/** 分頁內容畫出來了沒：每月統計、班別、來源、接待要等 /stats。還沒畫就不寫 aria-controls（指到不存在的 id 會被判成無效的 ARIA 值）。 */
const hasPane = (key: StatsSub) => visited.has(key) && (!STATS_SUBS.has(key) || key === 'nodeposit' || stats.value !== null)
const tablist = useTemplateRef<HTMLElement>('tablist')
watch(
  sub,
  (value) => {
    visited.add(value)
    const current = groupOfSub(value)
    if (current) lastSub[current.key] = value
    // 網址直接帶後段分頁、或手機上換分頁：分頁列捲到選中的那一頁（2026-11-06 QA）。
    void nextTick(() => {
      const tab = tablist.value?.querySelector<HTMLElement>('[aria-selected="true"]')
      if (typeof tab?.scrollIntoView === 'function') tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  },
  { immediate: true },
)
// 分頁列的鍵盤操作：左右鍵換分頁（焦點跟著走），Home／End 到頭尾。
function onTabKey(event: KeyboardEvent) {
  const list = tabs.value
  const index = list.indexOf(sub.value)
  const next =
    event.key === 'ArrowRight' ? list[(index + 1) % list.length]
    : event.key === 'ArrowLeft' ? list[(index - 1 + list.length) % list.length]
    : event.key === 'Home' ? list[0]
    : event.key === 'End' ? list.at(-1)
    : undefined
  if (!next) return
  event.preventDefault()
  setSub(next)
  void nextTick(() => tablist.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}

// ---- 換分頁從開頭看起；按上一頁回來的，回到剛才的位置（2026-12-23，同成效統計）----
// 原本停在同樣的捲動位置：未預繳名單捲到 2,000px 再按「參觀預約」，會落在新頁面的半路，標題與期間都看不到。
const root = useTemplateRef<HTMLElement>('root')
const nav = useTemplateRef<HTMLElement>('nav')
const start = useTemplateRef<HTMLElement>('start')
const START_GAP = 20
const COMPACT_H = 48
const narrow = useNarrowScreen('screen and (max-width: 900px)')
const topHeight = () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 64
/** 黏住的那一塊底緣離視窗頂端多遠：桌機是頁首＋導覽列，900px 以下是頁首＋那一條 48px（StatsCompactBar）。 */
const stickyLine = () => topHeight() + (narrow.value ? COMPACT_H : (nav.value?.offsetHeight ?? 0))
const returnScroll = useReturnScroll()
async function settle(savedTop = 0) {
  returnScroll.cancel()
  await nextTick()
  if (savedTop) {
    returnScroll.restore(savedTop)
    return
  }
  if (!start.value || window.scrollY <= 0) return
  const top = start.value.getBoundingClientRect().top - START_GAP
  const line = stickyLine()
  if (top < line) window.scrollTo({ top: Math.max(0, window.scrollY + top - line) })
}
// 連結（「各校」表上的校名也是，分頁沒變、換了學校）與警示是新的一筆，從開頭看起；上一頁、下一頁有記位置，回到那裡。
watch(() => props.arrival, () => { void settle(returnScroll.savedTop()) })

// 分類、條件、分頁那幾排整塊捲出畫面（900px 以下）才出現黏住的那一條；分頁列還看得到時同樣的東西不放兩份。
// 換分頁後停的位置（stickyLine）剛好露出分頁列，那時也不該有這一條，不然會蓋住新分頁的標題。
const passed = ref(false)
let watcher: IntersectionObserver | null = null
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !nav.value) return
  watcher = new IntersectionObserver(([entry]) => {
    if (entry) passed.value = !entry.isIntersecting && entry.boundingClientRect.top < 0
    // 多扣 8px：下緣剛好貼在頁首底線上也會被算成「看得到」。
  }, { rootMargin: `-${topHeight() + 8}px 0px 0px` })
  watcher.observe(nav.value)
})
// 導覽列多高由頁面量（內容區窄的時候條件會折到第二行，約 104 → 157px），寫成樣式變數給 --stats-stuck 用。
let navSize: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !nav.value) return
  navSize = new ResizeObserver(() => root.value?.style.setProperty('--stats-nav-h', `${nav.value?.offsetHeight ?? 0}px`))
  navSize.observe(nav.value)
})
onBeforeUnmount(() => {
  watcher?.disconnect()
  navSize?.disconnect()
})
const compact = computed(() => narrow.value && passed.value)

// ---- 招生統計（/stats）----
const STATS_SUBS = new Set<StatsSub>(['overview', 'class', 'source', 'staff', 'nodeposit'])
const usesStats = computed(() => STATS_SUBS.has(sub.value))
// 未預繳那一頁最前面的名單自己讀，不必等 /stats：/stats 還沒回來、讀不到，只影響名單下面那兩張表。
const waitsForStats = computed(() => usesStats.value && sub.value !== 'nodeposit')
const scope = () => (props.campusKey ? `${props.campusKey}|${props.schoolYear ?? ''}|${props.semester ?? ''}` : '')
const statsData = useStatsData<AdmissionsStats>({
  scope,
  detail: () => referenceMonth.value,
  active: () => usesStats.value,
  load: () => getStats({
    campus_key: props.campusKey, school_year: props.schoolYear, semester: props.semester, reference_month: referenceMonth.value || null,
  }),
})
const stats = computed(() => statsData.data.value)
const updating = statsData.updating
const progressUpdating = ref(false)

// 警示或行動入口指到「未預繳」時帶的 target_filter（priority、overdue_days），交給名單套用（同園務 applyNoDepositFilter）。
// 等網址換到那一頁才套（queuedPreset）：名單把篩選記在「目前這一筆」瀏覽歷程，太早套會記到離開的那一頁上，
// 看完一筆按返回篩選就不見了。只給那一次用，之後每次都照網址與歷程。
type Preset = Record<string, string | number>
const noDepositPreset = ref<Preset | null>(null)
let queuedPreset: Preset | null = null
watch(() => props.arrival, () => {
  noDepositPreset.value = queuedPreset
  queuedPreset = null
})
const noDepositReady = ref(false)

const hasData = computed(() => (stats.value?.kpi.visit ?? 0) > 0)
// 有資料的月份，新到舊（園務參考月份選單同一份來源）。
const monthOptions = computed(() => [...(stats.value?.monthly ?? [])].reverse().map((row) => row.month))

const scopeLabel = computed(() => {
  if (props.schoolYear === null) {
    return props.semester === null ? '所有學年' : `所有學年的${SEMESTER_LABELS[props.semester === 2 ? 2 : 1]}`
  }
  return termLabel(props.schoolYear, props.semester)
})
/** 選了入學學年或學期：這幾頁的數字只算那一部分，寫在最上面才不會把一部分當成全部；這一校沒填、所以算不到的也說出來。 */
const termScope = computed(() => {
  if (!usesStats.value || (props.schoolYear === null && props.semester === null)) return ''
  const missing = stats.value?.without_term ? `另有 ${stats.value.without_term} 筆沒填入學學期，不在裡面。` : ''
  return `只算${props.schoolYear === null ? '' : ' '}${scopeLabel.value.replace('所有學年的', '')}入學的孩子。${missing}`
})
const printTitle = computed(() => [
  STATS_SUB_LABELS[sub.value],
  conditions.value.campus ? campusLabel(props.campusKey) : '各校',
  conditions.value.term ? (props.schoolYear === null ? scopeLabel.value.replace('所有學年', '所有入學學年') : `入學 ${scopeLabel.value}`) : '',
  `${taipeiToday().replaceAll('-', '/')} 列印`,
].filter(Boolean).join('・'))
// 規格 10：沒有資料時寫原因，不顯示假的 0。
const emptyText = computed(() => {
  const where = props.schoolYear === null && props.semester === null ? '' : `在${props.schoolYear === null ? '' : ' '}${scopeLabel.value}`
  return `${campusLabel(props.campusKey)}${where}還沒有招生訪視。新增訪視，或在參觀案件標記家長已到場後，這裡就會有統計。`
})

function navigate(target: { tab: StatsTarget; filter: Record<string, string | number> }) {
  if (target.tab === 'records') {
    const month = target.filter.month
    if (typeof month === 'string' && month) emit('open-records', { month })
    return
  }
  if (target.tab !== 'nodeposit') {
    emit('jump', { sub: target.tab })
    return
  }
  const { state, ...filter } = target.filter
  queuedPreset = filter
  emit('jump', { sub: 'nodeposit', noDepositTab: isNoDepositTab(state) ? state : 'all' })
}

// 在名單裡記了聯絡：招生進度與五校比較的「該聯絡」、這裡的警示都要跟著變，回去看到的不能還是舊的。
const progressTab = useTemplateRef<{ invalidate: () => void }>('progressTab')
const comparePane = useTemplateRef<{ invalidate: () => void }>('comparePane')
function onContactLogged() {
  statsData.invalidate()
  progressTab.value?.invalidate()
  comparePane.value?.invalidate()
}

// 權限更新後只剩一校：子分頁消失，退回第一頁。網址帶 sub=compare／ads 但只看得到一校：掛載時也要退回。
watch(showCompare, (visible) => {
  if (!visible && (sub.value === 'compare' || sub.value === 'ads')) sub.value = DEFAULT_STATS_SUB
}, { immediate: true })
// 網址帶 sub=ads／imports 但沒有那項權限（被授權的分校管理者開了總管理者貼的連結）：同樣退回第一頁。
watch([canSeeAds, canImport], ([ads, imports]) => {
  if ((!ads && sub.value === 'ads') || (!imports && sub.value === 'imports')) sub.value = DEFAULT_STATS_SUB
}, { immediate: true })

// 後端把沒填班別、來源、帶參觀老師的歸在這個標籤：排序時固定排最後、字色淡一階，不混在有名字的列中間。
const UNFILLED_LABEL = '未填寫'
// 班別沒填、但入學那年 9/1 還不到 2 歲的（constants.py UNDERAGE_LABEL）：不是漏填。
const UNDERAGE_LABEL = '未滿 2 歲'

// 表頭照園務 Recruitment{Class,Source,Staff,NoDeposit}Tab 原文。
const GRADE_COLUMNS: StatsColumn[] = [
  { key: 'grade', label: '班別', sticky: true },
  { key: 'visit', label: '參觀人數', kind: 'bar' },
  { key: 'deposit', label: '預繳人數', kind: 'count' },
  { key: 'visit_to_deposit_rate', label: '預繳率', kind: 'rate' },
  { key: 'visit_to_deposit_range', label: '可能範圍', kind: 'range', rangeOf: 'visit_to_deposit_rate' },
]
// 接待人員＝帶參觀老師（2026-10-06 起，原本看介紹者欄；和園務分歧）。一筆有多位老師時每位各算一次。
const STAFF_COLUMNS: StatsColumn[] = [
  { key: 'tour_guide', label: '接待人員', sticky: true },
  { key: 'visit', label: '參觀人數', kind: 'bar' },
  { key: 'deposit', label: '預繳人數', kind: 'count' },
  { key: 'visit_to_deposit_rate', label: '預繳率', kind: 'rate' },
  { key: 'visit_to_deposit_range', label: '可能範圍', kind: 'range', rangeOf: 'visit_to_deposit_rate' },
]

// 動態欄的 key 加前綴（g: 年級、s: 管道），名稱字面上叫 total 也不會撞到。
const staffGradeLabels = computed(() => gradeColumns((stats.value?.by_tour_guide ?? []).flatMap((row) => Object.keys(row.by_grade))))
const staffGradeColumns = computed<StatsColumn[]>(() => [
  { key: 'tour_guide', label: '接待人員', sticky: true },
  ...staffGradeLabels.value.map((grade): StatsColumn => ({ key: `g:${grade}`, label: grade, kind: 'split' })),
])
// 園務 StaffTab：格內「{參觀}人 / {預繳率}」，沒有資料寫「—」。畫面上拆成兩行（上面預繳率、下面人數，kind: 'split'），
// 同一欄才比得出高低；匯出的 CSV 仍是這個字串。
const staffGradeRows = computed(() =>
  (stats.value?.by_tour_guide ?? []).map((row) => ({
    tour_guide: row.tour_guide,
    ...Object.fromEntries(
      staffGradeLabels.value.map((grade) => {
        const cell = row.by_grade[grade]
        return [`g:${grade}`, cell ? `${cell.visit}人 / ${formatRate(ratio(cell.deposit, cell.visit))}` : NO_VALUE]
      }),
    ),
  })),
)

const crossColumns = computed<StatsColumn[]>(() => [
  { key: 'tour_guide', label: '接待人員', sticky: true },
  ...(stats.value?.tour_guide_source_cross.sources ?? []).map((source): StatsColumn => ({ key: `s:${source}`, label: source, kind: 'count' })),
  { key: 'total', label: '合計', kind: 'count' },
])
const crossRows = computed(() =>
  (stats.value?.tour_guide_source_cross.tour_guides ?? []).map((row) => ({
    tour_guide: row.tour_guide,
    total: row.total,
    ...Object.fromEntries(Object.entries(row.sources).map(([source, count]) => [`s:${source}`, count])),
  })),
)

const noDepositLabels = computed(() =>
  gradeColumns((stats.value?.no_deposit_reasons ?? []).flatMap((row) => Object.keys(row.by_grade))),
)
const noDepositColumns = computed<StatsColumn[]>(() => [
  { key: 'reason', label: '原因分類', sticky: true },
  { key: 'priority', label: '轉換潛力' },
  { key: 'count', label: '筆數', kind: 'bar' },
  ...noDepositLabels.value.map((grade): StatsColumn => ({ key: `g:${grade}`, label: grade, kind: 'count' })),
])
const noDepositRows = computed(() =>
  (stats.value?.no_deposit_reasons ?? []).map((row) => ({
    reason: row.reason,
    priority: priorityLabel(row.priority),
    count: row.count,
    ...Object.fromEntries(noDepositLabels.value.map((grade) => [`g:${grade}`, row.by_grade[grade] ?? 0])),
  })),
)
const noDepositCaption = computed(() => {
  const value = stats.value
  if (!value?.no_deposit_total) return ''
  const { high, medium, low, other } = value.no_deposit_priority
  return `高潛力 ${high}・中潛力 ${medium}・低潛力 ${low}・未歸類 ${other}（共 ${value.no_deposit_total} 筆）；已退預繳、退註冊的不算。`
})

// 退出原因分佈（2026-10-15 規格 W6、W8）：後端回八項＋未分類（含 0 筆），畫面只列有筆數的。
const withdrawColumns: StatsColumn[] = [
  { key: 'reason', label: '原因', sticky: true },
  { key: 'deposited', label: '退預繳', kind: 'count' },
  { key: 'enrolled', label: '退註冊', kind: 'count' },
  { key: 'total', label: '合計', kind: 'bar' },
]
const withdrawRows = computed(() =>
  (stats.value?.withdraw_reasons ?? [])
    .filter((row) => row.total > 0)
    .map((row) => ({
      reason: row.reason,
      deposited: row.deposited,
      enrolled: row.enrolled,
      total: row.total,
      code: row.reason === UNCLASSIFIED_LABEL ? UNCLASSIFIED_WITHDRAW : row.reason,
    })),
)
function openWithdrawRecords(row: { code: string }) {
  emit('open-records', { withdraw: row.code })
}
</script>

<template>
  <section ref="root" class="stats" aria-label="統計分析">
    <div ref="nav" class="stats-nav">
      <div class="stats-nav__row">
        <div class="stats-nav__groups">
          <div class="status-tabs stats-nav__cats" role="group" aria-label="統計分類">
            <button
              v-for="item in groups"
              :key="item.key"
              type="button"
              class="status-tab"
              :class="{ 'is-active': item.key === group?.key }"
              :aria-pressed="item.key === group?.key"
              @click="openGroup(item)"
            >
              {{ item.label }}
            </button>
          </div>
          <button v-if="canImport" type="button" class="stats-nav__imports" :class="{ 'is-active': sub === 'imports' }" :aria-pressed="sub === 'imports'" @click="setSub('imports')">
            資料匯入
          </button>
        </div>
        <div class="stats-nav__filters">
          <slot name="filters" />
        </div>
      </div>
      <div v-if="tabs.length" class="stats-nav__row stats-nav__row--tabs">
        <div ref="tablist" class="stats-tabs" role="tablist" :aria-label="`${group?.label}的分頁`" @keydown="onTabKey">
          <button
            v-for="key in tabs"
            :id="`stats-tab-${key}`"
            :key="key"
            type="button"
            role="tab"
            class="stats-tab"
            :aria-selected="key === sub"
            :aria-controls="hasPane(key) ? `stats-pane-${key}` : undefined"
            :tabindex="key === sub ? 0 : -1"
            @click="setSub(key)"
          >
            {{ STATS_SUB_LABELS[key] }}
          </button>
        </div>
        <!-- 區域分析（2026-12-07）：人口、出生、遷入遷出是戶政司的月資料，寫「資料時間＝打開頁面的時刻」會被讀成剛更新過；
             改寫各里人口實際的月份（AreaTab 讀到後報上來）。 -->
        <template v-if="sub === 'area'">
          <p v-if="areaPeriod" class="hint stats-asof stats-asof--period num">{{ areaPeriod }}</p>
        </template>
        <p v-else-if="sub === 'progress' && progressUpdating" class="hint stats-asof" role="status">更新中…</p>
        <p v-else-if="usesStats && stats" class="hint stats-asof">
          <template v-if="updating">更新中…</template>
          <template v-else>資料時間 <time class="num">{{ formatDateTime(stats.as_of) }}</time></template>
        </p>
      </div>
    </div>
    <div class="stats-compact">
      <Transition name="stats-compact">
        <StatsCompactBar
          v-if="compact"
          :sub="sub"
          :groups="groups.map((item) => ({ label: item.label, subs: visibleSubs(item) }))"
          :imports="canImport"
          :campus-key="conditions.campus ? campusKey : ''"
          :campus-keys="campusKeys"
          :school-year="conditions.term ? schoolYear : undefined"
          :semester="semester"
          @update:sub="setSub"
          @update:campus-key="emit('update:campusKey', $event)"
          @update:school-year="emit('update:schoolYear', $event)"
        />
      </Transition>
    </div>
    <div ref="start" class="stats-start" aria-hidden="true" />
    <!-- 只有列印才看得到（statsPrint.css）：導覽列不印，紙上要看得出是哪一頁、哪一校。 -->
    <p class="stats-print">{{ printTitle }}</p>

    <div class="stats-panes">
      <p v-if="termScope" class="stats-scope" data-test="term-scope">{{ termScope }}<button type="button" class="stats-scope__all" @click="emit('clear-term')">看所有學年</button></p>
      <!-- 讀不到時舊數字留著（同一校同一學期的），寫一行；第一次就讀不到才只有這一行。 -->
      <LoadFailure
        v-if="waitsForStats && statsData.failed.value"
        class="stats-failure"
        message="讀不到招生統計。"
        :stale="stats ? '剛才' : ''"
        @retry="statsData.reload()"
      />
      <el-skeleton v-if="waitsForStats && !stats && !statsData.failed.value" animated class="stats-skeleton" role="status" aria-label="正在讀取招生統計">
        <template #template>
          <div v-for="n in 3" :key="n" class="stats-skeleton__block"><el-skeleton-item variant="h3" /><el-skeleton-item v-for="m in 5" :key="m" variant="text" /></div>
        </template>
      </el-skeleton>

      <div v-if="visited.has('progress')" v-show="sub === 'progress'" id="stats-pane-progress" role="tabpanel" aria-labelledby="stats-tab-progress" tabindex="0">
        <ProgressTab ref="progressTab" :campus-key="campusKey" :campus-keys="campusKeys" :active="sub === 'progress'" @updating="progressUpdating = $event" />
      </div>

      <div v-if="visited.has('overview') && stats" v-show="sub === 'overview'" id="stats-pane-overview" role="tabpanel" aria-labelledby="stats-tab-overview" tabindex="0" :class="{ 'is-updating': updating }">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.overview }}</h2>
        <StatsOverview v-if="hasData" :stats="stats" :csv-name="csvName" @navigate="navigate">
          <template #reference-month>
            <div class="stats-month-field">
              <span id="stats-month-label">參考月份</span>
              <!-- 不 teleport：選單留在元件裡，單元測試才找得到選項；外層沒有 overflow:hidden。 -->
              <el-select
                :model-value="referenceMonth || undefined"
                clearable
                size="small"
                :placeholder="`最新（${stats.reference_month ?? NO_VALUE}）`"
                aria-label="參考月份"
                class="stats-month"
                :teleported="false"
                @update:model-value="referenceMonth = $event || ''"
              >
                <el-option v-for="month in monthOptions" :key="month" :label="month" :value="month" />
              </el-select>
            </div>
          </template>
        </StatsOverview>
        <p v-else class="empty-note stats-empty">{{ emptyText }}</p>
      </div>

      <div v-if="visited.has('class') && stats" v-show="sub === 'class'" id="stats-pane-class" role="tabpanel" aria-labelledby="stats-tab-class" tabindex="0" class="stats-pane" :class="{ 'is-updating': updating }">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.class }}</h2>
        <StatsDimensionTable
          title="班別統計"
          :rows="stats.by_grade"
          :columns="GRADE_COLUMNS"
          row-key="grade"
          empty-text="此區間尚無班別資料"
          :export-filename="csvName('班別統計')"
          sortable
          compact
          sample-key="visit"
          :average="stats.kpi.visit_to_deposit_rate"
          :pin-last="UNFILLED_LABEL"
          :caption="stats.by_grade.some((row) => row.grade === UNDERAGE_LABEL) ? `「${UNDERAGE_LABEL}」是入學那年 9 月 1 日還不到 2 歲的孩子，滿 2 歲就能在學期中入學。` : ''"
        />
        <MonthGradeTable
          :rows="stats.month_grade_rows"
          :without-date="stats.deposits_without_date"
          :enrolled-without-date="stats.enrollments_without_date"
          :school-year="schoolYear"
          :semester="semester"
          :campus-keys="campusKeys"
          :csv-name="csvName"
          :all-campuses-name="(title) => csvFilename('招生統計', `各校${title}`, csvTerm(), taipeiToday())"
        />
      </div>

      <div v-if="visited.has('source') && stats" v-show="sub === 'source'" id="stats-pane-source" role="tabpanel" aria-labelledby="stats-tab-source" tabindex="0" :class="{ 'is-updating': updating }">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.source }}</h2>
        <SourcePane :stats="stats" :csv-name="csvName" />
      </div>

      <div v-if="visited.has('staff') && stats" v-show="sub === 'staff'" id="stats-pane-staff" role="tabpanel" aria-labelledby="stats-tab-staff" tabindex="0" class="stats-pane" :class="{ 'is-updating': updating }">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.staff }}</h2>
        <StatsDimensionTable
          title="接待人員統計"
          :export-filename="csvName('接待人員統計')"
          :rows="stats.by_tour_guide"
          :columns="STAFF_COLUMNS"
          row-key="tour_guide"
          empty-text="此區間尚無接待資料"
          caption="依訪視表單的「帶參觀老師」計算，一筆有多位老師時每位各算一次。差距多半還在可能範圍裡，也和分到哪些家庭有關，不適合拿來評比。"
          sortable
          compact
          sample-key="visit"
          :average="stats.kpi.visit_to_deposit_rate"
          :pin-last="UNFILLED_LABEL"
        />
        <StatsDimensionTable
          title="接待人員 × 各年級預繳率"
          :export-filename="csvName('接待人員 × 各年級預繳率')"
          :rows="staffGradeRows"
          :columns="staffGradeColumns"
          row-key="tour_guide"
          empty-text="此區間尚無接待資料"
          caption="格內上面是預繳率，下面是參觀人數；不到 10 位的比率字色較淡，差一兩位就差很多。"
          compact
          :pin-last="UNFILLED_LABEL"
        />
        <StatsDimensionTable
          v-if="crossRows.length"
          title="接待人員 × 來源 交叉分析"
          :export-filename="csvName('接待人員 × 來源 交叉分析')"
          :rows="crossRows"
          :columns="crossColumns"
          row-key="tour_guide"
          empty-text="此區間尚無接待資料"
          caption="來源可以複選，每個管道各算一次，相加會大於合計；合計是這位老師帶的參觀人數。"
          :pin-last="UNFILLED_LABEL"
        />
      </div>

      <div v-if="visited.has('area')" v-show="sub === 'area'" id="stats-pane-area" role="tabpanel" aria-labelledby="stats-tab-area" tabindex="0">
        <AreaTab
          v-model:view="areaView"
          :campus-key="campusKey"
          :school-year="schoolYear"
          :semester="semester"
          :csv-name="csvName"
          :empty-text="emptyText"
          @open-records="emit('open-records', $event)"
          @period="areaPeriod = $event"
        />
      </div>

      <div v-if="visited.has('nodeposit')" v-show="sub === 'nodeposit'" id="stats-pane-nodeposit" role="tabpanel" aria-labelledby="stats-tab-nodeposit" tabindex="0" class="stats-pane">
        <!-- 名單在最前面（2026-12-23）：這一頁要做的事是打電話，原因分佈是看完名單才看的。名單自己讀，不等 /stats。 -->
        <NoDepositList
          v-model:tab="noDepositTab"
          :campus-key="campusKey"
          :school-year="schoolYear"
          :semester="semester"
          :active="sub === 'nodeposit'"
          :arrival="arrival"
          :preset="noDepositPreset"
          @open-records="emit('open-records', $event)"
          @changed="onContactLogged"
          @ready="noDepositReady = true"
        />
        <!-- 等名單第一次讀好才接在下面：名單長短差很多，先畫會被往下推好幾個畫面。 -->
        <LoadFailure v-if="noDepositReady && statsData.failed.value" message="讀不到未預繳與退出的原因分佈。" :stale="stats ? '剛才' : ''" @retry="statsData.reload()" />
        <template v-if="stats && noDepositReady">
          <StatsDimensionTable
            title="未預繳原因分佈"
            :export-filename="csvName('未預繳原因分佈')"
            :rows="noDepositRows"
            :columns="noDepositColumns"
            row-key="reason"
            empty-text="此區間尚無未預繳資料"
            :caption="noDepositCaption"
          />
          <div>
            <StatsDimensionTable
              title="退出原因分佈"
              :export-filename="csvName('退出原因分佈')"
              :rows="withdrawRows"
              :columns="withdrawColumns"
              row-key="reason"
              empty-text="此區間沒有退預繳或退註冊的訪視"
              action-label="查看明細"
              compact
              @action="openWithdrawRecords"
            />
            <p class="hint stats-foot">沒有選分類的歸「未分類」，可在訪視明細補上。</p>
          </div>
        </template>
      </div>

      <div v-if="showCompare && visited.has('compare')" v-show="sub === 'compare'" id="stats-pane-compare" role="tabpanel" aria-labelledby="stats-tab-compare" tabindex="0">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.compare }}</h2>
        <ComparePane ref="comparePane" :campus-keys="campusKeys" :school-year="schoolYear" :semester="semester" :active="sub === 'compare'" @open-area="emit('open-area', $event)" />
      </div>

      <div v-if="visited.has('booking')" v-show="sub === 'booking'" id="stats-pane-booking" role="tabpanel" aria-labelledby="stats-tab-booking" tabindex="0">
        <BookingStatsPane v-model:filter="booking" :campus-key="campusKey" :campus-keys="campusKeys" />
      </div>

      <div v-if="visited.has('journey')" v-show="sub === 'journey'" id="stats-pane-journey" role="tabpanel" aria-labelledby="stats-tab-journey" tabindex="0">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.journey }}</h2>
        <JourneyTab v-model:filter="journey" :campus-key="campusKey" :active="sub === 'journey'" />
      </div>

      <div v-if="visited.has('potential')" v-show="sub === 'potential'" id="stats-pane-potential" role="tabpanel" aria-labelledby="stats-tab-potential" tabindex="0">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.potential }}</h2>
        <PotentialTab :campus-key="campusKey" :active="sub === 'potential'" />
      </div>

      <!-- 資料匯入不在分頁列（沒有對應的 tab），所以是一般的區塊、標題寫在裡面。 -->
      <section v-if="canImport && visited.has('imports')" v-show="sub === 'imports'" id="stats-pane-imports" aria-label="資料匯入">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.imports }}</h2>
        <ImportsTab :campus-key="campusKey" :active="sub === 'imports'" />
      </section>

      <div v-if="canSeeAds && visited.has('ads')" v-show="sub === 'ads'" id="stats-pane-ads" role="tabpanel" aria-labelledby="stats-tab-ads" tabindex="0">
        <h2 class="visually-hidden">{{ STATS_SUB_LABELS.ads }}</h2>
        <AdsTab :active="sub === 'ads'" />
      </div>
    </div>
  </section>
</template>

<style src="./stats/statsPrint.css"></style>
<style scoped>
/* --stats-stuck：黏在頁首下面的那一塊有多高。桌機是整條導覽列（上面量好的 --stats-nav-h），900px 以下是 48px 的那一條。
   這幾頁裡捲過去、聚焦時要讓開的高度都用它，不各自寫數字：區域分析在手機選里後，卡片標題曾整行被那一條蓋住（2026-12-23）。 */
.stats {
  --stats-stuck: var(--stats-nav-h, 116px);
  min-width: 0;
}

@media (max-width: 900px) {
  .stats {
    --stats-stuck: 48px;
  }
}

/* 導覽列黏在頁首下面：分類、頁首條件、分頁列同一塊，捲到頁面中段也換得了分頁。
   底色用 box-shadow 往右鋪滿（不影響版面寬度、不會多出橫向捲軸），clip-path 只留這一條的高度；
   左邊只鋪到內容區的邊（.main 的 28px 內距），不蓋到側欄。 */
.stats-nav {
  position: sticky;
  top: var(--top-h);
  z-index: 5;
  margin: -28px 0 20px;
  padding-top: 12px;
  background: var(--surface-2);
  box-shadow: 0 0 0 100vmax var(--surface-2);
  clip-path: inset(0 -100vmax 0 -28px);
}

.stats-nav__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
}

.stats-nav__row--tabs {
  flex-wrap: nowrap;
  margin-top: 8px;
  border-bottom: 1px solid var(--line);
}

.stats-nav__groups {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.stats-nav__cats {
  margin-bottom: 0;
}

/* 資料匯入是工具不是統計：樣子比分類輕一階（沒有外框），選中時同分類的選中色。 */
.stats-nav__imports {
  min-height: 34px;
  padding: 0 12px;
  border: 0;
  border-radius: calc(var(--radius) - 2px);
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  font-size: var(--text-base);
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms var(--ease-out), color 150ms var(--ease-out);
}

.stats-nav__imports:hover {
  background: var(--surface-3);
  color: var(--ink);
}

.stats-nav__imports.is-active {
  background: var(--el-color-primary-light-9);
  color: var(--admin-accent-hover);
  font-weight: 600;
}

.stats-nav__filters {
  min-width: 0;
}

.stats-tabs {
  display: flex;
  gap: 28px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.stats-tabs::-webkit-scrollbar {
  display: none;
}

.stats-tab {
  position: relative;
  flex: none;
  min-height: 40px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: var(--text-md);
  white-space: nowrap;
  cursor: pointer;
  transition: color 150ms var(--ease-out);
}

.stats-tab:hover {
  color: var(--admin-accent-hover);
}

.stats-tab[aria-selected='true'] {
  color: var(--admin-accent-hover);
  font-weight: 600;
}

.stats-tab[aria-selected='true']::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 2px;
  background: var(--admin-accent);
}

.stats-tab:focus-visible,
.stats-nav__imports:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: -2px;
  border-radius: 4px;
}

.stats-asof {
  flex: none;
  margin: 0;
  white-space: nowrap;
}

/* 招生轉換有六個分頁，約 1100px 以下再放資料時間，選中的最後一頁會被擠掉一半；區域分析只有兩個分頁，月份照寫。 */
@media (max-width: 1100px) {
  .stats-asof:not(.stats-asof--period) {
    display: none;
  }
}

/* 選了入學學年：範圍寫在數字上面。 */
.stats-scope {
  margin: 0 0 14px;
  color: var(--ink);
}

.stats-scope__all {
  margin: 0 12px 0 4px;
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--admin-accent-hover);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.stats-scope__all:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: 2px;
  border-radius: 4px;
}

/* 內容區橫向裁切：原本用 el-tabs 時，`.el-tabs__content` 自帶 overflow: hidden，區域分析有內容比容器寬
   10px（1440）／23px（390），一直是被它裁掉的；自己畫分頁後少了這層，整頁就多出橫向捲軸（2026-11-20 PR #125 的
   E2E「區域分析不橫向溢出」抓到）。用 clip 不用 hidden：不產生捲動容器，裡面的 sticky 與 scrollIntoView 照常；
   不支援 clip 的瀏覽器（Safari 15）退回 hidden。 */
.stats-panes {
  min-width: 0;
  overflow-x: hidden;
}

@supports (overflow-x: clip) {
  .stats-panes {
    overflow-x: clip;
  }
}

/* 分頁內容可以用鍵盤聚焦（tabpanel）：滑鼠點到不畫框，按 Tab 進來才有。 */
.stats-panes > [role='tabpanel']:focus {
  outline: none;
}

/* 往回按 Shift+Tab 時，焦點落在黏住的導覽列後面就看不到了（同成效統計）。 */
.stats-panes > [role='tabpanel'],
.stats-panes :deep(:focus-visible) {
  scroll-margin-top: calc(var(--top-h) + var(--stats-stuck) + 12px);
}

.stats-panes > [role='tabpanel']:focus-visible {
  outline: 2px solid var(--el-color-primary-light-5);
  outline-offset: -2px;
  border-radius: var(--radius);
}

.stats-month-field {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.stats-month {
  width: 150px;
}

.stats-pane {
  display: grid;
  gap: 24px;
  min-width: 0;
}

.stats-foot {
  margin-top: 6px;
}

.stats-failure {
  margin-bottom: 16px;
}

/* 換條件、放太久重讀：舊數字留著、淡一點，讀好才換。 */
.is-updating {
  opacity: 0.6;
  transition: opacity 180ms var(--ease-out);
}

/* 第一次讀：三塊灰的，位置大約就是等一下的表。 */
.stats-skeleton__block {
  display: grid;
  gap: 12px;
  min-height: 190px;
  margin-bottom: 20px;
  padding: 18px 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

/* 換分頁時用來量「這一頁從哪裡開始」的記號，不佔高度。 */
.stats-start {
  height: 0;
}

/* 比框寬、可以左右捲的表（都標了 role="region"）：還有東西的那一邊有一道淡淡的陰影，捲到底就不見（同成效統計）。
   原本只是整欄被切掉，看不出右邊還有。 */
.stats :deep([role='region'][tabindex='0']) {
  background:
    linear-gradient(to right, var(--surface) 40%, transparent) left / 32px 100%,
    linear-gradient(to left, var(--surface) 40%, transparent) right / 32px 100%,
    linear-gradient(to right, color-mix(in oklab, var(--ink) 16%, transparent), transparent) left / 10px 100%,
    linear-gradient(to left, color-mix(in oklab, var(--ink) 16%, transparent), transparent) right / 10px 100%;
  background-attachment: local, local, scroll, scroll;
  background-color: var(--surface);
  background-repeat: no-repeat;
}

/* 分段鈕選好就很少再動，不用實心藍搶過數字：和分類同一種選取樣子（同成效統計）。 */
.stats :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
  box-shadow: -1px 0 0 0 var(--el-color-primary-light-5);
  color: var(--admin-accent-hover);
  font-weight: 600;
}

.stats :deep(.el-radio-button:first-child .el-radio-button__original-radio:checked + .el-radio-button__inner) {
  box-shadow: none;
}

/* 900px 以下捲過導覽列之後黏住的那一條：外層不佔高度，出現時不會推動頁面；左右補到畫面邊。 */
.stats-compact {
  position: sticky;
  top: var(--top-h);
  z-index: 6;
  height: 0;
  margin-inline: -16px;
}

.stats-compact-enter-active,
.stats-compact-leave-active {
  transition: opacity 160ms var(--ease-out), transform 160ms var(--ease-out);
}

.stats-compact-enter-from,
.stats-compact-leave-to {
  opacity: 0;
  transform: translateY(-12px);
}

/* 900px 以下（側欄收成抽屜、頁首可能換行）整塊不黏：分類、條件、分頁加起來約 150px，黏住會佔掉手機四分之一個畫面。
   捲過去之後換成 48px 的一條（StatsCompactBar）。 */
@media (max-width: 900px) {
  .stats-nav {
    position: static;
    margin: 0 0 16px;
    padding-top: 0;
    box-shadow: none;
    clip-path: none;
  }

  .stats-nav__cats {
    flex-wrap: nowrap;
    max-width: 100%;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .stats-nav__filters {
    flex-basis: 100%;
  }

  .stats-asof {
    display: none;
  }

  .stats-tab {
    min-height: 44px;
  }
}

/* 手機：四類排成一列（原本第四類被切掉、資料匯入自己佔一行），資料匯入接在條件右邊。 */
@media (max-width: 720px) {
  .stats-nav__row:first-child {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
  }

  .stats-nav__groups {
    display: contents;
  }

  .stats-nav__cats {
    grid-column: 1 / -1;
    gap: 2px;
    overflow: visible;
  }

  .stats-nav__cats .status-tab {
    flex: 1 1 auto;
    justify-content: center;
    min-height: 44px;
    padding: 0 4px;
    font-size: var(--text-sm);
  }

  .stats-nav__filters {
    grid-column: 1;
    grid-row: 2;
  }

  .stats-nav__imports {
    grid-column: 2;
    grid-row: 2;
    align-self: start;
    min-height: 44px;
  }

  .stats-nav__filters :deep(.admissions__summary) {
    margin-bottom: 0;
  }
}
</style>

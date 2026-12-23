<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Download } from '@element-plus/icons-vue'
import { getNoDepositRecords, getRecord, noDepositExportPath, type NoDepositFilters } from '../../api/admissions'
import { campusLabel } from '../../api/labels'
import type { NoDepositRecord, NoDepositRecords, RecruitmentVisit } from '../../api/types'
import { taipeiToday, termLabel } from '../../admissions/academic'
import { GRADES, NO_DEPOSIT_REASONS, UNCLASSIFIED_LABEL } from '../../admissions/constants'
import { followUpText, isDue, lastContactText } from '../../admissions/followUp'
import { NO_VALUE, priorityLabel } from '../../admissions/statsFormat'
import { useStatsData } from '../../admissions/useStatsData'
import { DEFAULT_NO_DEPOSIT_TAB, NO_DEPOSIT_TABS, WAITING_LABELS, daysAgoText, type StateTab } from '../../admissions/waiting'
import { readHistoryState, writeHistoryState } from '../../composables/historyState'
import { lazyComponent } from '../../composables/lazyComponent'
import { notifyError } from '../../composables/notify'
import { PHONE_ON_SCREEN, useNarrowScreen } from '../../composables/useNarrowScreen'
import { usePermissions } from '../../composables/usePermissions'
import { useServerCsvExport } from '../../composables/useServerCsvExport'
import { csvFilename } from '../../utils/csv'
import LoadFailure from '../analytics/LoadFailure.vue'
import type { ContactTarget } from './ContactLogDialog.vue'

const ContactLogDialog = lazyComponent(() => import('./ContactLogDialog.vue'))

// 未預繳名單（園務 RecruitmentNoDepositTab 的「未預繳明細」；2026-10-01 使用者裁定統計頁要列名單）。
// 2026-12-23 改成「今天該打給誰」：原本只看參觀幾天了，一年前參觀、那一學期早就開學的也一直列著，看不出該打給誰，
// 要聯絡得到另一頁開編輯表單找電話，返回時篩選又全部歸零。現在：
// - 先分「該聯絡的／還在考慮／不用再追／入學時間已過／全部」（分法在後端 waiting.py），選哪一種放在網址（nd）。
// - 每一列寫參觀幾天了、上次與下次聯絡，直接按「記錄聯絡」（對話框裡有電話，手機可以直接撥）；記完那一列就離開清單。
// - 潛力、原因、班別、參觀多久這幾個篩選與頁碼記在瀏覽歷程（同訪視明細），看完一筆按返回還在。
// - 手機改成一位一張卡，不再左右捲十一欄。
type PriorityFilter = 'all' | 'high' | 'medium' | 'low'
type SinceFilter = 'any' | '14' | '90'
type Preset = Record<string, string | number>

const props = withDefaults(defineProps<{
  campusKey: string
  schoolYear: number | null
  semester: number | null
  /** 這一頁打開著：沒打開的時候不讀，放太久再切回來重讀。 */
  active?: boolean
  /** 網址帶過來幾次了（useAdmissionsFilters 的 arrivals）：每次都照那一筆歷程記的篩選，或警示指定的條件。 */
  arrival?: number
  /** 這一次是警示或行動入口指過來的：它的 target_filter（priority、overdue_days），同園務 applyNoDepositFilter。 */
  preset?: Preset | null
}>(), { active: true, arrival: 0, preset: null })
const tab = defineModel<StateTab['key']>('tab', { default: DEFAULT_NO_DEPOSIT_TAB })
const emit = defineEmits<{
  'open-records': [filter: { month: string; open: string }]
  /** 記錄了聯絡：招生進度、每月統計的數字要重讀。 */
  changed: []
  /** 讀到（或讀不到）第一份名單，高度不會再大變。 */
  ready: []
}>()

// 園務 RecruitmentStatsPanel 的 ndFilter.page_size。
const PAGE_SIZE = 50
const PRIORITY_OPTIONS: readonly { label: string; value: PriorityFilter }[] = [
  { label: '全部潛力', value: 'all' },
  { label: '高潛力', value: 'high' },
  { label: '中潛力', value: 'medium' },
  { label: '低潛力', value: 'low' },
]
// 園務的「逾 14 天待追」與「冷名單」：參觀滿 14、90 天。
const SINCE_OPTIONS: readonly { label: string; value: SinceFilter }[] = [
  { label: '不限參觀多久', value: 'any' },
  { label: '參觀滿 14 天', value: '14' },
  { label: '參觀滿 90 天（冷名單）', value: '90' },
]
/** 高潛力是好消息，不用警告的紅色：主色的標籤，中、低退後。 */
const PRIORITY_TAG_TYPES: Record<'high' | 'medium' | 'low', 'primary' | 'info'> = { high: 'primary', medium: 'info', low: 'info' }

const headingId = useId()
const exportScopeId = useId()
const router = useRouter()
const { can } = usePermissions()
// 含孩子姓名與電訪回應的名單：要「匯出個資」授權（後端另外擋，這裡只是不顯示按鈕）。
const canExport = computed(() => can('booking.export'))
const canWrite = computed(() => can('admissions.write'))
const narrow = useNarrowScreen(PHONE_ON_SCREEN)

// ---- 篩選：記在這一筆瀏覽歷程，看完一筆按返回還在 ----
const STATE_KEY = 'noDepositFilters'
/** 還沒選原因的（後端 stats.UNCLASSIFIED_REASON）：原因分佈最多的常常是這一列，要篩得出是哪幾位。 */
const REASON_OPTIONS: readonly string[] = [...NO_DEPOSIT_REASONS, UNCLASSIFIED_LABEL]
const isPriority = (value: unknown): value is PriorityFilter => PRIORITY_OPTIONS.some((option) => option.value === value)
const isSince = (value: unknown): value is SinceFilter => SINCE_OPTIONS.some((option) => option.value === value)
const priority = ref<PriorityFilter>('all')
const since = ref<SinceFilter>('any')
const reason = ref('')
const grade = ref('')
/** 頁碼只對「當時那一組條件」有意義：校區、學期、分頁或篩選一換就是第 1 頁，不必每個地方都記得歸零。 */
const conditions = computed(() => [props.campusKey, props.schoolYear, props.semester, tab.value, priority.value, since.value, reason.value, grade.value].join('|'))
const paged = shallowRef({ conditions: '', page: 1 })
const page = computed({
  get: () => (paged.value.conditions === conditions.value ? paged.value.page : 1),
  set: (value) => { paged.value = { conditions: conditions.value, page: value } },
})
const filtered = computed(() => priority.value !== 'all' || since.value !== 'any' || Boolean(reason.value) || Boolean(grade.value))
interface Filters { priority?: unknown; since?: unknown; reason?: unknown; grade?: unknown; page?: unknown }
/** 沒給、認不得的都是預設。 */
function setFilters(next: Filters) {
  priority.value = isPriority(next.priority) ? next.priority : 'all'
  since.value = isSince(next.since) ? next.since : 'any'
  reason.value = REASON_OPTIONS.find((item) => item === next.reason) ?? ''
  grade.value = GRADES.find((item) => item === next.grade) ?? ''
  page.value = Number.isInteger(next.page) && Number(next.page) > 0 ? Number(next.page) : 1
}
/** 都是預設值就不寫。 */
function remember() {
  writeHistoryState(STATE_KEY, filtered.value || page.value > 1
    ? { campus: props.campusKey, priority: priority.value, since: since.value, reason: reason.value, grade: grade.value, page: page.value }
    : undefined)
}
/** 網址帶過來的那一次：警示指過來的用它的條件（園務 applyNoDepositFilter），其他照那一筆歷程記的——
 *  上一頁回到剛才篩好的樣子；新點進來的沒有記，就是預設，不能沿用上一次留下的（點「56 位」只看到 14 位）。
 *  最後一定記一次：同一個警示點第二次，條件沒變但那是新的一筆歷程，看完一筆返回也要還在。 */
function arrive() {
  const { preset } = props
  if (preset) {
    setFilters({ priority: preset.priority, since: Number(preset.overdue_days) === 14 ? '14' : preset.cold_only ? '90' : 'any' })
  } else {
    const state = readHistoryState(router, STATE_KEY)
    const saved = state && typeof state === 'object' ? (state as Filters & { campus?: unknown }) : {}
    setFilters({ ...saved, page: saved.campus === props.campusKey ? saved.page : 1 })
  }
  remember()
}
arrive()
watch(() => props.arrival, arrive)
watch([priority, since, reason, grade, page, () => props.campusKey], remember, { flush: 'post' })

// 列表與 CSV 匯出送同一組篩選：畫面上篩好什麼，匯出的就是那一批。
function currentFilters(): NoDepositFilters {
  return {
    campus_key: props.campusKey,
    school_year: props.schoolYear,
    semester: props.semester,
    reason: reason.value || null,
    grade: grade.value || null,
    priority: priority.value === 'all' ? null : priority.value,
    overdue_days: since.value === '14' ? 14 : null,
    cold_only: since.value === '90' || null,
    state: tab.value === 'all' ? null : tab.value,
  }
}

// ---- 讀名單（useStatsData：換校區先清空、換篩選舊的留著、放太久切回來重讀）----
const list = useStatsData<NoDepositRecords & { tab: StateTab['key'] }>({
  scope: () => (props.campusKey ? `${props.campusKey}|${props.schoolYear ?? ''}|${props.semester ?? ''}` : ''),
  detail: () => `${conditions.value}|${page.value}`,
  active: () => props.active,
  load: async () => {
    const wanted = tab.value
    return { ...(await getNoDepositRecords({ ...currentFilters(), page: page.value, page_size: PAGE_SIZE })), tab: wanted }
  },
})
const { loading, failed } = list
/** 換了分頁卻讀不到：剛才那幾位不是這一類的，不能留在新的標題下面。 */
const records = computed(() => (failed.value && list.data.value?.tab !== tab.value ? [] : (list.data.value?.records ?? [])))
const states = computed(() => list.data.value?.states ?? null)
const total = computed(() => list.data.value?.total ?? 0)
watch(() => list.data.value !== null || failed.value, (settled) => { if (settled) emit('ready') })
// 最後一頁的最後一位剛記完聯絡、離開了清單：退回前一頁，不要停在空的那一頁。
watch(list.data, (value) => {
  if (value) page.value = Math.min(page.value, Math.max(1, Math.ceil(value.total / PAGE_SIZE)))
})

// CSV 由後端產生（含個資、寫稽核、有筆數上限）：失敗提示與防重按在 useServerCsvExport。
const { exporting, exportCsv } = useServerCsvExport(() => ({
  path: noDepositExportPath(currentFilters()),
  filename: csvFilename('未預繳名單', campusLabel(props.campusKey), taipeiToday()),
}))

function clearFilters() {
  setFilters({})
}
/** 換頁從名單開頭看起：按鈕在最下面，手機一頁五十張卡，停在原處看到的是最後幾位。 */
function setPage(value: number) {
  page.value = value
  root.value?.querySelector<HTMLElement>('[data-list]')?.focus({ preventScroll: true })
  tabs.value?.scrollIntoView?.({ block: 'start' })
}

// ---- 分頁 ----
const allCount = computed(() => (states.value ? states.value.open + states.value.dropped + states.value.passed : null))
const countOf = (key: StateTab['key']) => (key === 'all' ? allCount.value : (states.value?.[key] ?? null))
const current = computed(() => NO_DEPOSIT_TABS.find((item) => item.key === tab.value) ?? NO_DEPOSIT_TABS[0]!)
const emptyText = computed(() => {
  if (filtered.value) return '這些條件下沒有符合的家長。'
  if (tab.value === 'contact') return '現在沒有該聯絡的家長。'
  return tab.value === 'all' ? '沒有還沒預繳的家長。' : `沒有「${current.value.label}」的家長。`
})

// ---- 一列 ----
const orDash = (value: string | null | undefined) => value || NO_VALUE
const slashed = (day: string) => day.replaceAll('-', '/')
const who = (row: NoDepositRecord) => [row.grade, termLabel(row.target_school_year, row.target_semester, 'short')].filter(Boolean).join('・')
/** 下次聯絡：不用再追、入學時間已過的寫是哪一種，不寫「未排定」（看起來像漏掉）。 */
const nextText = (row: NoDepositRecord) => (row.state === 'open' ? followUpText(row.follow_up_at) : WAITING_LABELS[row.state])
/** 約好的時間到了。同一個孩子另一次參觀已經預繳的（不用再追），原本約的那一次不必再打，不標紅。 */
const overdue = (row: NoDepositRecord) => row.state === 'open' && isDue(row.follow_up_at)
const fromText = (row: NoDepositRecord) => [row.source ? `來源：${row.source}` : '', row.referrer ? `介紹：${row.referrer}` : ''].filter(Boolean).join('・')

function openRecords(row: NoDepositRecord) {
  emit('open-records', { month: row.month, open: row.id })
}

// ---- 記錄聯絡：名單不帶電話（後端刻意不回），按了才讀那一筆 ----
const contactOpen = ref(false)
const contactTarget = ref<ContactTarget | null>(null)
const opening = ref('')
const toTarget = (visit: RecruitmentVisit): ContactTarget => ({
  id: visit.id, version: visit.version, child_name: visit.child_name, stage: visit.stage, grade: visit.grade, contact_name: visit.contact_name, phone: visit.phone,
})
async function openContact(row: NoDepositRecord, event: MouseEvent) {
  if (opening.value) return
  const button = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  const campus = props.campusKey
  opening.value = row.id
  try {
    const target = toTarget(await getRecord(row.id))
    // 等的時候換了校區或分頁：別再跳出前一校那個孩子的對話框。
    if (campus !== props.campusKey || !props.active) return
    contactTarget.value = target
    opening.value = ''
    // 讀的時候按鈕是停用的，焦點已經掉了：還給它，對話框關掉時才回得到這一列。
    await nextTick()
    button?.focus({ preventScroll: true })
    contactOpen.value = true
  } catch {
    notifyError('讀不到這位家長的資料，請重新整理名單再試一次。')
  } finally {
    opening.value = ''
  }
}
const root = useTemplateRef<HTMLElement>('root')
const tabs = useTemplateRef<HTMLElement>('tabs')
/** 記完那一位就離開清單，原本的按鈕不在了：焦點放到補上來的那一位，接著打下一通；都沒有了就回到分頁。
 *  都不捲動：focus() 自己會捲，整頁會跳回最上面。 */
async function onSaved() {
  const at = records.value.findIndex((row) => row.id === contactTarget.value?.id)
  emit('changed')
  await list.reload()
  await nextTick()
  if (document.activeElement !== document.body) return
  const buttons = root.value?.querySelectorAll<HTMLElement>('[data-contact]') ?? []
  const next = buttons[Math.min(Math.max(at, 0), buttons.length - 1)] ?? tabs.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
  next?.focus({ preventScroll: true })
}
// 剛被別人改過：重讀名單，對話框換成新版本（內容保留，見 ContactLogDialog）。
async function onStale() {
  emit('changed')
  void list.reload()
  const id = contactTarget.value?.id
  if (!id || !contactOpen.value) return
  try {
    contactTarget.value = toTarget(await getRecord(id))
  } catch {
    contactOpen.value = false
  }
}
</script>

<template>
  <section ref="root" class="nd" :aria-labelledby="headingId">
    <div class="nd-head">
      <h2 :id="headingId" class="nd-title">還沒預繳的家長</h2>
      <!-- 名單有分頁，使用者容易以為只匯出看到的這一頁：寫明是目前篩選的全部結果，並接給按鈕讀屏。 -->
      <div v-if="canExport" class="nd-export">
        <span :id="exportScopeId" class="hint">匯出範圍：目前篩選的全部結果（不只本頁）</span>
        <el-button size="small" :icon="Download" :loading="exporting" :aria-describedby="exportScopeId" @click="exportCsv">匯出 CSV</el-button>
      </div>
    </div>

    <div ref="tabs" class="status-tabs nd-tabs" role="group" aria-label="現在是哪一種">
      <button v-for="item in NO_DEPOSIT_TABS" :key="item.key" type="button" class="status-tab" :class="{ 'is-active': item.key === tab }" :aria-pressed="item.key === tab" :data-test="`nd-tab-${item.key}`" @click="tab = item.key">
        {{ item.label }}<span v-if="countOf(item.key) !== null" class="status-tab__count num">{{ countOf(item.key) }}</span>
      </button>
    </div>
    <p class="hint nd-help" data-test="nd-help">{{ current.help }}潛力依未預繳原因自動分。</p>

    <div class="nd-filters">
      <!-- 選單都不 teleport：選項留在元件裡，單元測試才找得到。 -->
      <el-select v-model="priority" aria-label="轉換潛力" class="nd-priority" :teleported="false">
        <el-option v-for="option in PRIORITY_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
      </el-select>
      <el-select :model-value="reason || undefined" placeholder="全部未預繳原因" aria-label="篩選原因" clearable class="nd-reason" :teleported="false" @update:model-value="reason = $event ?? ''">
        <el-option v-for="item in REASON_OPTIONS" :key="item" :label="item" :value="item" />
      </el-select>
      <el-select :model-value="grade || undefined" placeholder="全部班別" aria-label="班別" clearable class="nd-grade" :teleported="false" @update:model-value="grade = $event ?? ''">
        <el-option v-for="item in GRADES" :key="item" :label="item" :value="item" />
      </el-select>
      <el-select v-model="since" aria-label="參觀多久了" class="nd-since" :teleported="false">
        <el-option v-for="option in SINCE_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
      </el-select>
      <el-button v-if="filtered" text @click="clearFilters">清除篩選</el-button>
    </div>

    <LoadFailure v-if="failed" message="讀不到還沒預繳的名單。" :stale="records.length ? '剛才' : ''" @retry="list.reload()" />
    <!-- 第一次讀：照名單的樣子留位置；之後換條件時舊的留著、淡一點。 -->
    <el-skeleton v-if="loading && !states" animated :rows="8" class="nd-skeleton" />
    <div v-else-if="!records.length && !failed" class="nd-empty" data-test="nd-empty">
      <p>{{ emptyText }}</p>
      <p v-if="!filtered && tab === 'contact'" class="hint">{{ current.help }}</p>
      <el-button v-if="filtered" size="small" @click="clearFilters">清除篩選</el-button>
      <el-button v-else-if="tab === 'contact' && states?.open" size="small" @click="tab = 'open'">看還在考慮的 {{ states.open }} 位</el-button>
    </div>
    <template v-else-if="records.length">
      <ul v-if="narrow" class="nd-cards" data-list tabindex="-1" :class="{ 'is-updating': loading }" data-test="nd-cards">
        <li v-for="row in records" :key="row.id" class="nd-card">
          <div class="nd-card__top">
            <strong>{{ row.child_name }}</strong><span v-if="who(row)" class="nd-quiet">{{ who(row) }}</span>
            <el-tag v-if="row.priority" :type="PRIORITY_TAG_TYPES[row.priority]" size="small" disable-transitions>潛力{{ priorityLabel(row.priority) }}</el-tag>
          </div>
          <p class="num">{{ daysAgoText(row.visit_date) }}參觀<span class="nd-quiet">（{{ slashed(row.visit_date) }}）</span></p>
          <p class="num"><template v-if="row.last_contacted_at">上次聯絡 {{ lastContactText(row.last_contacted_at) }}</template><template v-else>還沒聯絡過</template><template v-if="row.state !== 'open' || row.follow_up_at">・<span :class="{ 'nd-due': overdue(row) }">{{ row.state === 'open' ? '下次聯絡 ' : '' }}{{ nextText(row) }}</span></template></p>
          <p v-if="row.no_deposit_reason">{{ row.no_deposit_reason }}<span v-if="row.no_deposit_reason_detail" class="nd-quiet">：{{ row.no_deposit_reason_detail }}</span></p>
          <p v-if="row.parent_response" class="nd-quiet nd-clamp">電訪回應：{{ row.parent_response }}</p>
          <div class="nd-card__actions">
            <el-button v-if="canWrite && !row.anonymized" type="primary" data-contact :loading="opening === row.id" @click="openContact(row, $event)">記錄聯絡</el-button>
            <el-button :aria-label="`查看 ${row.child_name} 的訪視資料`" @click="openRecords(row)">查看資料</el-button>
          </div>
        </li>
      </ul>
      <div v-else class="nd-scroll" data-list :class="{ 'is-updating': loading }" role="region" tabindex="0" aria-label="還沒預繳的家長（可左右捲動）">
        <table class="nd-table">
          <thead>
            <tr>
              <th scope="col">孩子</th>
              <th scope="col">參觀</th>
              <th scope="col">上次聯絡</th>
              <th scope="col">下次聯絡</th>
              <th scope="col">潛力</th>
              <th scope="col">未預繳原因</th>
              <th scope="col">電訪回應</th>
              <th scope="col"><span class="visually-hidden">操作</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in records" :key="row.id">
              <th scope="row">{{ row.child_name }}<small v-if="who(row)">{{ who(row) }}</small></th>
              <td class="num">{{ daysAgoText(row.visit_date) }}<small>{{ slashed(row.visit_date) }}</small></td>
              <td class="num" :class="{ 'nd-quiet': !row.last_contacted_at }">{{ row.last_contacted_at ? lastContactText(row.last_contacted_at) : '還沒聯絡過' }}</td>
              <td class="num"><span :class="{ 'nd-due': overdue(row), 'nd-quiet': row.state !== 'open' || !row.follow_up_at }">{{ nextText(row) }}</span></td>
              <td><el-tag v-if="row.priority" :type="PRIORITY_TAG_TYPES[row.priority]" size="small" disable-transitions>{{ priorityLabel(row.priority) }}</el-tag><span v-else class="nd-quiet">{{ NO_VALUE }}</span></td>
              <td class="nd-long">{{ row.no_deposit_reason ?? '未分類' }}<small v-if="row.no_deposit_reason_detail">{{ row.no_deposit_reason_detail }}</small><small v-if="fromText(row)">{{ fromText(row) }}</small></td>
              <td class="nd-long"><span class="nd-clamp">{{ orDash(row.parent_response) }}</span></td>
              <td class="nd-actions">
                <el-button v-if="canWrite && !row.anonymized" link type="primary" data-contact :loading="opening === row.id" :aria-label="`記錄聯絡：${row.child_name}`" @click="openContact(row, $event)">記錄聯絡</el-button>
                <el-button link type="primary" :aria-label="`查看 ${row.child_name} 的訪視資料（${row.month}）`" @click="openRecords(row)">查看</el-button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <el-pagination v-if="total > PAGE_SIZE" class="nd-pagination" :current-page="page" :page-size="PAGE_SIZE" :total="total" layout="prev, pager, next" @current-change="setPage" />
    </template>

    <ContactLogDialog v-if="canWrite" v-model="contactOpen" :target="contactTarget" @saved="onSaved" @stale="onStale" />
  </section>
</template>

<style scoped>
.nd {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.nd-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
}

.nd-title {
  font-size: var(--text-lg);
}

.nd-export {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}

.nd-tabs {
  justify-self: start;
  max-width: 100%;
  margin-bottom: 0;
  scroll-margin-top: calc(var(--top-h) + var(--stats-stuck, 0px) + 12px);
}

.nd-help {
  margin: -2px 0 0;
}

.nd-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.nd-priority {
  width: 124px;
}

.nd-reason {
  width: 226px;
}

.nd-grade {
  width: 124px;
}

.nd-since {
  width: 206px;
}

/* 第一次讀的時候照十列名單留位置，讀好時下面的表不會往下推。 */
.nd-skeleton {
  min-height: 420px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.nd-empty {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 8px;
  min-height: 132px;
  padding: 20px 16px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius);
  color: var(--ink-2);
  text-align: center;
}

.nd-scroll {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.is-updating {
  opacity: 0.6;
  transition: opacity 180ms var(--ease-out);
}

.nd-table {
  width: 100%;
  border-collapse: collapse;
}

.nd-table th,
.nd-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: left;
  white-space: nowrap;
  vertical-align: top;
}

.nd-table thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.nd-table tbody th {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--surface);
  font-weight: 600;
  color: var(--ink);
}

/* 表頭跟著第一欄黏住，橫捲時欄名才對得上。 */
.nd-table thead th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
}

.nd-table tbody tr:last-child > * {
  border-bottom: 0;
}

.nd-table small {
  display: block;
  font-size: var(--text-sm);
  font-weight: 400;
  color: var(--ink-3);
}

/* 原因與電訪回應可能很長：換行，不把表格撐到無限寬。 */
.nd-table .nd-long {
  min-width: 180px;
  max-width: 300px;
  white-space: normal;
}

.nd-clamp {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

/* 操作固定在右緣：表格比框寬、要橫捲時也看得到。 */
.nd-table .nd-actions,
.nd-table thead th:last-child {
  position: sticky;
  right: 0;
  z-index: 1;
  background: var(--surface);
  box-shadow: inset 1px 0 0 var(--line);
}

.nd-table thead th:last-child {
  background: var(--surface-2);
}

.nd-quiet {
  color: var(--ink-3);
}

.nd-due {
  font-weight: 600;
  color: var(--el-color-danger);
}

.nd-pagination {
  justify-content: flex-end;
}

.nd-cards {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  outline: none;
  list-style: none;
}

.nd-card {
  display: grid;
  gap: 4px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  line-height: 1.55;
}

.nd-card__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  font-size: var(--text-lg);
}

.nd-card__top .nd-quiet {
  font-size: var(--text-base);
}

.nd-card__top .el-tag {
  margin-left: auto;
}

.nd-card__actions {
  display: flex;
  gap: 8px;
  margin-top: 6px;
}

.nd-card__actions .el-button {
  flex: 1;
  min-height: 44px;
  margin: 0;
}

@media (max-width: 720px) {
  .nd-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    justify-self: stretch;
  }

  .nd-tabs .status-tab {
    justify-content: center;
    min-height: 44px;
    padding: 0 6px;
  }

  .nd-filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .nd-filters .el-select {
    width: 100%;
  }

  .nd-filters :deep(.el-select__wrapper) {
    min-height: 44px;
  }

  /* 標題與匯出同一行；「匯出範圍」只留給讀屏（aria-describedby）。 */
  .nd-export .hint {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}
</style>

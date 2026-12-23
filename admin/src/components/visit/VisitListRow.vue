<script setup lang="ts">
import { computed } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import type { VisitRequestDetailOut } from '../../api/types'
import { VISIT_EXCLUDE_REASON_LABELS, campusLabel, contactTimeLabel, formatShortDateTime, formatTime, manualSourceLabel, visitDisplay } from '../../api/labels'
import { attendanceDue, type AttendanceKind } from '../../composables/visitAttendance'
import { followUpDue, shortDay, taipeiDay, VISIT_PHASE_LABELS, visitPhase } from '../../utils/visitSchedule'

// 行程清單的一列（2026-10-06 方向 B）：時間＋接待狀態、家長・孩子、校區、電話、快速動作。
// 「到了／沒來」「填招生資料」與電話不包在連結裡（第九輪）；點列的空白處等同點家長名字。
// previewable（1280 以上）：沒按修飾鍵的左鍵點擊開右側預覽，⌘／Ctrl／中鍵照常開新分頁（點列空白處也一樣）。
const props = defineProps<{
  row: VisitRequestDetailOut
  now: number
  to: RouteLocationRaw
  /** 今天／明天／昨天分組：時間欄只寫幾點 */
  dayOnly: boolean
  /** 照送出時間排（不分日期組）：寫「09/28 21:41 送出」 */
  showCreated: boolean
  multiCampus: boolean
  selected: boolean
  previewable: boolean
  canHandle: boolean
  canFillAdmissions: boolean
  batch: boolean
  checked: boolean
  busy: boolean
  locked: boolean
}>()
const emit = defineEmits<{ activate: []; attendance: [kind: AttendanceKind]; fill: []; toggle: [on: boolean] }>()

const router = useRouter()
const phase = computed(() => visitPhase(props.row, props.now))
const stateLabel = computed(() => (phase.value === 'cancelled' ? visitDisplay(props.row).sub || '已取消' : VISIT_PHASE_LABELS[phase.value]))
const showAttendance = computed(() => props.canHandle && attendanceDue(props.row, props.now))
// 填過的不再提醒（2026-12-22）：不然已到場的每一列都掛著同一顆鈕，分不出誰的還沒填。null＝還沒有招生訪視，點了會帶去建立。
const showFill = computed(() => props.canFillAdmissions && props.row.status === 'completed' && props.row.admissions_filled !== true)
const manualSource = computed(() => manualSourceLabel(props.row.source))
const followDue = computed(() => followUpDue(props.row, props.now))
// 提早到場、約之後日子的案件釋出了場次（沒有場次），列表的 visited_on 是到場當天：寫「提早到場」，不寫「沒有場次」。
const visitedEarlyOn = computed(() => (props.row.slot ? null : props.row.visited_on ?? null))
const timeMain = computed(() => {
  const slot = props.row.slot
  if (!slot) return visitedEarlyOn.value ? '提早到場' : '沒有場次'
  return props.dayOnly ? formatTime(slot.start_time) : shortDay(slot.slot_date, taipeiDay(props.now))
})
// 「12/24（週四）」放不下時只在括號前換行：日期與週幾各是一段（.visit-row__unit）。
const timeUnits = computed(() => timeMain.value.split(/(?=（)/))
const timeSub = computed(() => {
  const slot = props.row.slot
  // 今天／明天／昨天的組標題已經寫了日期，其餘的組才在第二行補到場日（同有場次的列）。
  if (!slot) return visitedEarlyOn.value && !props.dayOnly ? shortDay(visitedEarlyOn.value, taipeiDay(props.now)) : ''
  return !props.dayOnly ? `${formatTime(slot.start_time)}–${formatTime(slot.end_time)}` : ''
})

function onLinkClick(event: MouseEvent, navigate: (e?: MouseEvent) => unknown) {
  if (props.previewable && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    emit('activate')
    return
  }
  void navigate(event)
}

// 勾選框所在的格子（.visit-row__check）點歪了不算點進案件（原本表格勾選欄的規則）。
// 空白處的 ⌘／Ctrl 點擊與中鍵：連結本體由瀏覽器自己開新分頁，空白處沒有連結，要用同一列的網址補開，
// 不能走 activate（那會在同一個分頁開預覽或換頁）。
const OWN_TARGETS = 'a, button, input, label, .el-checkbox, .visit-row__check'
function openInNewTab() {
  window.open(router.resolve(props.to).href, '_blank', 'noopener')
}
function onRowClick(event: MouseEvent) {
  if ((event.target as HTMLElement).closest(OWN_TARGETS)) return
  if (event.metaKey || event.ctrlKey) {
    openInNewTab()
    return
  }
  emit('activate')
}
// 中鍵不會觸發 click，只有 auxclick。
function onRowAuxClick(event: MouseEvent) {
  if (event.button !== 1 || (event.target as HTMLElement).closest(OWN_TARGETS)) return
  event.preventDefault()
  openInNewTab()
}
</script>

<template>
  <li class="visit-row" :class="{ 'is-selected': selected, 'has-check': batch }" :data-phase="phase" @click="onRowClick" @auxclick="onRowAuxClick">
    <span v-if="batch" class="visit-row__check">
      <el-checkbox
        v-if="showAttendance"
        :model-value="checked"
        :disabled="locked"
        :aria-label="`勾選 ${row.parent_name}`"
        @update:model-value="(on: string | number | boolean) => emit('toggle', Boolean(on))"
      />
    </span>
    <router-link v-slot="{ href, navigate }" :to="to" custom>
      <a :href="href" class="visit-row__main" :aria-current="selected ? 'true' : undefined" @click="onLinkClick($event, navigate)">
        <span class="visit-row__time">
          <b class="num"><span v-for="unit in timeUnits" :key="unit" class="visit-row__unit">{{ unit }}</span></b>
          <small v-if="timeSub" class="num">{{ timeSub }}</small>
          <small v-if="stateLabel" class="visit-row__state" :data-phase="phase">{{ stateLabel }}</small>
        </span>
        <span class="visit-row__who">
          <!-- 「・」是 aria-hidden 的視覺分隔符，報讀改由隱藏的逗號斷句；桌機寬度換行時落在行首的「・」由 CSS 裁掉（見 .visit-row__name）。 -->
          <span class="visit-row__name"><span class="visit-row__flow"><b>{{ row.parent_name }}</b><span class="visually-hidden">，</span><span class="visit-row__child"><span class="visit-row__sep" aria-hidden="true">・</span>{{ row.child_name || '孩子姓名未填寫' }}</span></span></span>
          <span v-if="multiCampus || manualSource" class="visit-row__meta">
            <span v-if="multiCampus" class="visit-row__campus-inline">{{ campusLabel(row.campus_key) }}校{{ manualSource ? ' · ' : '' }}</span>{{ manualSource }}
          </span>
          <span v-if="row.excluded_at" class="visit-row__excluded">已排除・{{ VISIT_EXCLUDE_REASON_LABELS[row.exclude_reason ?? ''] ?? '其他' }}</span>
          <span v-if="row.follow_up_at" class="visit-row__follow num" :class="{ 'is-due': followDue }">{{ followDue ? '到期待追蹤' : '預定聯絡' }} <span class="visit-row__unit">{{ formatShortDateTime(row.follow_up_at) }}</span></span>
          <span v-if="row.preferred_time" class="visit-row__meta">方便接電話時段：{{ contactTimeLabel(row.preferred_time) }}</span>
          <span v-if="showCreated" class="visit-row__meta num">{{ formatShortDateTime(row.created_at) }} 送出</span>
        </span>
      </a>
    </router-link>
    <span v-if="multiCampus" class="visit-row__campus">{{ campusLabel(row.campus_key) }}</span>
    <a class="visit-row__phone num" :href="`tel:${row.phone}`">{{ row.phone }}</a>
    <span class="visit-row__acts">
      <span v-if="showAttendance" class="attendance-actions" role="group" :aria-label="`${row.parent_name} 到了嗎？`">
        <el-button size="small" type="primary" plain :loading="busy" :disabled="locked" :aria-label="`標記 ${row.parent_name} 已到場`" @click="emit('attendance', 'complete')">到了</el-button>
        <el-button size="small" :disabled="locked" :aria-label="`標記 ${row.parent_name} 未到場`" @click="emit('attendance', 'no_show')">沒來</el-button>
      </span>
      <el-button v-else-if="showFill" size="small" link type="primary" :aria-label="`填招生資料：${row.parent_name}`" @click="emit('fill')">填招生資料</el-button>
    </span>
  </li>
</template>

<style scoped>
.visit-row {
  /* 勾選欄寬與欄距綁成變數：手機版主連結的 flex-basis、電話的縮排都要算進它們，否則主連結被擠到下一行。
     時間欄寬與主連結內的欄距也是：電話縮排要對齊家長那一欄（＝時間欄＋欄距，再加勾選欄），改欄寬不必另找數字。 */
  --check-w: 28px;
  --gap-x: 16px;
  --time-w: 120px;
  --main-gap: 12px;

  /* 家長・孩子之間的「・」所占的寬：等於孩子名的 1em（孩子名用 --text-sm），裁掉行首分隔符的負邊距也吃它。 */
  --sep-w: var(--text-sm);

  display: flex;
  align-items: center;
  gap: 12px var(--gap-x);
  padding: 12px 18px;
  cursor: pointer;
}

.visit-row + .visit-row {
  border-top: 1px solid var(--line);
}

.visit-row:hover {
  background: var(--surface-2);
}

.visit-row.is-selected {
  background: var(--el-color-primary-light-9);
}

/* 選取列的底色是淺主色，預設連結色（accent-strong）在上面對比只有 4.43:1，要 4.5:1。 */
.visit-row.is-selected .visit-row__phone {
  color: var(--admin-accent-hover);
}

.visit-row__check {
  flex: none;
  width: var(--check-w);
}

.visit-row__main {
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: var(--time-w) minmax(0, 1fr);
  gap: var(--main-gap);
  min-width: 0;
  color: inherit;
  text-decoration: none;
}

.visit-row__main:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
  border-radius: 4px;
}

.visit-row__time {
  display: grid;
  align-content: start;
  gap: 2px;
}

.visit-row__time b {
  font-weight: 700;
}

/* 日期、週幾、時間各自不從中間折：放不下就整段到下一行。不能只靠 word-break: keep-all，
   Safari 會斷成「12/24（」「週四）」與「12/21 20:」「59」（2026-12-23）。 */
.visit-row__unit {
  display: inline-block;
  white-space: nowrap;
}

.visit-row__time small,
.visit-row__meta {
  font-size: var(--text-xs);
  color: var(--ink-3);
}

.visit-row__state[data-phase='ended'] {
  color: var(--brand-gold-ink);
  font-weight: 600;
}

.visit-row__state[data-phase='ongoing'] {
  color: var(--status-live-ink);
  font-weight: 600;
}

.visit-row__who {
  display: grid;
  align-content: start;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.visit-row__name b {
  font-weight: 600;
}

.visit-row__child {
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.visit-row__campus-inline {
  display: none;
}

/* 列 hover 的底色是 --surface-2，標籤用再深一階的 --surface-3 才不會在 hover 時消失。 */
.visit-row__excluded {
  align-self: flex-start;
  justify-self: start;
  padding: 0 6px;
  border-radius: 4px;
  font-size: var(--text-xs);
  color: var(--ink-2);
  background: var(--surface-3);
}

.visit-row__follow {
  font-size: var(--text-xs);
  color: var(--ink-2);
  word-break: keep-all;
}

.visit-row__follow.is-due {
  color: var(--brand-gold-ink);
  font-weight: 600;
}

.visit-row__campus {
  flex: none;
  width: 40px;
  color: var(--ink-2);
}

.visit-row__phone {
  flex: none;
  width: 112px;
  font-variant-numeric: tabular-nums;
}

.visit-row__acts {
  display: flex;
  flex: none;
  justify-content: flex-end;
  min-width: 112px;
}

.attendance-actions {
  display: flex;
  gap: 6px;
}

.attendance-actions .el-button + .el-button {
  margin-left: 0;
}

/* 右側預覽打開、清單變窄時（容器查詢，外層 .visit-list）：校區欄併進家長那一格。 */
@container visit-list (max-width: 640px) {
  .visit-row__campus {
    display: none;
  }

  .visit-row__campus-inline {
    display: inline;
  }
}

/* 中寬（1280、1366 寬開著右側預覽，清單只剩約 540、630px）：和寬版同一個排法，電話自成一欄、上下對齊。
   名字欄要放得下「家長・孩子」與「到期待追蹤」那一行：欄距、時間欄（12/23（週三）約 95px）、電話（一律 10 碼）、
   到了／沒來兩顆鈕都收到剛好。手機（720px 以下）有自己的卡片版面，這裡不管。 */
@media (min-width: 721px) {
  @container visit-list (max-width: 640px) {
    .visit-row {
      --gap-x: 12px;
      --time-w: 100px;
    }

    .visit-row__phone {
      width: 88px;
    }

    .visit-row__acts {
      min-width: 102px;
    }
  }
}

/* 桌機寬度、名字欄被擠窄時（預覽打開、勾選框、長名字），孩子名整段一起換行，不從中間斷開（「測／試寶貝」）。 */
@media (min-width: 721px) {
  /* 孩子名整段換行後，第二行不以「・」開頭：經典的行內清單分隔符作法。
     .visit-row__flow 整體往左縮 --sep-w、外層 overflow:hidden 裁掉左邊露出的那一截；每個項目自己留出 --sep-w
     （家長名與孩子名都用 padding-left，「・」絕對定位在孩子名自己的 padding 裡），所以第一行的家長名與換行後的孩子名
     都剛好從 0 開始，「・」只在同一行接在家長名後面時才在可見範圍內。家長名、孩子名都是 inline-block，
     padding 才會套到它們自己折行的每一行（名字長到單獨折行時，第二行不會被裁掉第一個字）。 */
  .visit-row__name {
    display: block;
    overflow: hidden;
  }

  .visit-row__flow {
    display: block;
    margin-left: calc(-1 * var(--sep-w));
  }

  .visit-row__name b {
    display: inline-block;
    padding-left: var(--sep-w);
  }

  .visit-row__child {
    position: relative;
    display: inline-block;
    padding-left: var(--sep-w);
  }

  .visit-row__sep {
    position: absolute;
    top: 0;
    left: 0;
    width: var(--sep-w);
    text-align: center;
  }
}

/* 手機卡片：時間欄 88px 不折行，電話、勾選框 44px 好點（10-05 定案的觸控規則），到了／沒來各占一半。
   電話在家長名那一行的右邊（2026-12-22）：原本自己一行，44px 的點擊高度在每一列留下兩塊空白，一頁只看得到四五組。 */
@media (max-width: 720px) {
  .visit-row {
    --check-w: 44px;
    --time-w: 88px;
    --gap-x: 12px;

    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 10px var(--gap-x);
    align-items: start;
    padding: 12px 14px;
  }

  .visit-row.has-check {
    grid-template-columns: var(--check-w) minmax(0, 1fr);
    row-gap: 0;
  }

  /* 整個 44×44 的格子都是勾選框的點擊範圍（el-checkbox 是 label，點哪裡都會勾），點到格子外才算點列。 */
  .visit-row__check {
    height: 44px;
  }

  .visit-row__check :deep(.el-checkbox) {
    justify-content: center;
    width: 100%;
    height: 100%;
    margin-right: 0;
  }

  .visit-row__campus {
    display: none;
  }

  .visit-row__campus-inline {
    display: inline;
  }

  /* 字在上緣（和家長名同一行），點擊範圍往下延伸到 44px。 */
  .visit-row__phone {
    display: inline-flex;
    align-items: flex-start;
    justify-self: start;
    width: auto;
    min-height: 44px;
    text-decoration: underline;
  }

  /* 「到期待追蹤 12/21 20:59」在 390 寬比名字欄多 8px：電話只佔第一行，借用欄距就排得下一行。 */
  .visit-row__follow {
    margin-right: calc(-1 * var(--gap-x));
  }

  /* 批次勾選時行首多了勾選欄，名字旁邊放不下電話：排到下一行，對齊家長那一欄。 */
  .visit-row.has-check .visit-row__phone {
    grid-column: 2;
    align-items: center;
    margin-left: calc(var(--time-w) + var(--main-gap));
  }

  .visit-row__acts {
    grid-column: 1 / -1;
    justify-content: stretch;
    min-width: 0;
  }

  /* 沒有按鈕的列（還沒到時間、已結案）不留空的一行。 */
  .visit-row__acts:empty {
    display: none;
  }

  .attendance-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    width: 100%;
  }

  .visit-row__acts .el-button {
    min-height: 44px;
  }
}
</style>

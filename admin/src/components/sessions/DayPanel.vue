<script setup lang="ts">
import { computed, h, nextTick, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeft, ArrowRight } from '@element-plus/icons-vue'
import { notifyError, notifyWarning } from '../../composables/notify'
import { takeFocus } from '../../composables/takeFocus'
import { useClock } from '../../composables/useClock'
import { api } from '../../api/client'
import { isVersionConflict, apiErrorMessage } from '../../api/errors'
import { formatDate, formatTime, formatWeekday, manualSourceLabel, slotClosedLabel, slotStarted, visitDisplay, visitDisplayStatus, type StatusMeta } from '../../api/labels'
import StatusTag from '../StatusTag.vue'
import { attendanceDue, type AttendanceKind } from '../../composables/visitAttendance'
import { slotEnded, type CalendarSlot, type CalendarVisit } from '../../utils/calendarChips'
import type { NotifiedVisitOut, VisitExceptionRemovedOut } from '../../api/types'
import { SESSION_STARTS, freeStart, sessionName } from '../../utils/sessions'

// canHandle：能處理案件的人（含接待）可以直接標「到了／沒來」、把家長補登到這天的場次；
// canManage：能改場次的人才有名額、停止申請、休假、加開。
const props = defineProps<{
  day: string
  campusKey: string
  slots: CalendarSlot[]
  holiday: { id: string; reason: string | null } | null
  canManage: boolean
  canHandle?: boolean
  /** 正在標記到場的案件：那一筆轉圈，其他筆先鎖住 */
  attendanceBusy?: string | null
  /** 這天的固定場次還沒排出來：目前開放到哪一天（YYYY-MM-DD） */
  opensUntil?: string | null
  /** 這一校這個月的場次還沒讀到 */
  pending?: boolean
}>()
// notify：休假日還有已約的家長，打開「寄停課通知」（接待月曆頁的停課對話框，日期與校區固定）。
// book：把家長補登到這一場；step：換到前一天／後一天（窄螢幕看不到旁邊的月曆時用）。
const emit = defineEmits<{
  changed: []
  notify: []
  attendance: [visit: CalendarVisit, slot: CalendarSlot, kind: AttendanceKind]
  book: [slot: CalendarSlot]
  step: [days: 1 | -1]
}>()

const NEW_SLOT_MINUTES = 60

const busyId = ref('')
// 設休假、取消休假送出後，到名單重讀回來為止：按鈕轉圈、不能再按一次。
const holidayBusy = ref(false)
const adding = ref(false)
// 加開送出中：連按或按 Enter 兩次不能建出兩場一樣的場次（後端另有重複場次的 409 SLOT_DUPLICATE）。
const addingBusy = ref(false)
const newSlot = ref({ start: '10:00', capacity: 1 })
// 場次一開始就出現「到了／沒來」、不能再補登，結束就寫「已結束」。
const now = useClock()
// 加開的開始時間：今天（台北時間）已經過去的不能選，後端也不收開始時間已過的場次。
const startOptions = computed(() => SESSION_STARTS.filter(t => !slotStarted({ slot_date: props.day, start_time: `${t}:00` }, now.value)))
const sorted = computed(() => [...props.slots].sort((a, b) => a.start_time.localeCompare(b.start_time)))
const bookedToday = computed(() => props.slots.reduce((sum, s) => sum + s.visits.filter(v => v.status === 'confirmed').length, 0))
const dayPast = computed(() => new Date(`${props.day}T23:59:59+08:00`).getTime() < now.value)
const canMark = (slot: CalendarSlot, visit: CalendarVisit) => props.canHandle && attendanceDue({ ...visit, slot }, now.value)
// 和補登、改期的場次選單同一個條件：停止申請、約滿、已經開始的場次後端都不收。
const canBook = (slot: CalendarSlot) => props.canHandle && !slot.closed && slot.booked_count < slot.capacity && !slotStarted(slot, now.value)

// 還不知道這天有沒有場次：不寫「沒有場次」，也先不給加開、休假。手上已經有這天的場次就照常顯示。
const unread = computed(() => props.pending && !props.slots.length)

const root = ref<HTMLElement | null>(null)
const find = (selector: string) => root.value?.querySelector(selector)

// 換一天：桌機的面板自己捲動，要從頭看；加開的表單是填給剛才那一天的，收起來。
watch(() => props.day, () => {
  now.value = Date.now()
  adding.value = false
  toCall.value = []
  if (root.value) root.value.scrollTop = 0
})

// 停止／恢復、設休假／取消休假做完，按下的那顆鈕要等名單重讀後才換成另一顆：先記下換上來的是哪一顆。
let handOver = ''
watch([() => props.slots, () => props.holiday], () => {
  holidayBusy.value = false
  if (!handOver) return
  takeFocus(find(handOver))
  handOver = ''
}, { flush: 'post' })
// 沒做成：名單不會重讀，焦點回到原本那顆。
async function actionFailed() {
  holidayBusy.value = false
  await nextTick()
  takeFocus(find(handOver))
  handOver = ''
}

// 狀態和案件列表、明細同一組詞：預約正常；場次開始後是「尚未確認到場」（暖黃）、
// 已到場、未到場。這裡已經按場次分好，不再重複寫「預約時間已過」。
function visitMeta(slot: CalendarSlot, status: string): StatusMeta {
  const shown = visitDisplay({ status, display_status: visitDisplayStatus(status, slot, now.value) })
  return { label: shown.sub || shown.label, tone: shown.tone }
}

// 場次標題下面那一行：約了幾組；關掉的場次寫為什麼關。
function slotSummary(slot: CalendarSlot): string {
  if (!slot.closed) return `已約 ${slot.booked_count}／${slot.capacity} 組`
  if (slot.closed_source === 'exception') return '休假'
  return slot.closed_source === 'rule' ? slotClosedLabel('rule') : '已停止申請'
}

function endTime(start: string, minutes: number) {
  const [h, m] = start.split(':').map(Number)
  const total = h! * 60 + m! + minutes
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}:00`
}

async function patchSlot(slot: CalendarSlot, body: { closed?: boolean; capacity?: number }, success: string) {
  busyId.value = slot.id
  handOver = `[data-slot="${slot.id}"] ${'capacity' in body ? '.day-panel__capacity input' : '[data-focus="toggle"]'}`
  let failed = false
  try {
    await api.patch(`/admin/slots/${slot.id}`, { ...body, expected_version: slot.version })
    ElMessage.success(success)
    emit('changed')
  } catch (err) {
    if (isVersionConflict(err)) { notifyWarning('這一場剛被其他人修改，已重新載入'); emit('changed') }
    else {
      failed = true
      notifyError(apiErrorMessage(err, '更新失敗，請稍後再試'))
    }
  } finally {
    busyId.value = ''
  }
  if (failed) await actionFailed()
}

function stop(slot: CalendarSlot) {
  const kept = slot.visits.filter(v => v.status === 'confirmed').length
  void patchSlot(slot, { closed: true }, kept ? `已停止申請，已約好的 ${kept} 組家長照常參觀` : '已停止申請')
}
function resume(slot: CalendarSlot) {
  void patchSlot(slot, { closed: false }, '已恢復開放')
}
function setCapacity(slot: CalendarSlot, capacity: number) {
  void patchSlot(slot, { capacity }, `名額改成 ${capacity} 組`)
}

async function setHoliday() {
  const warning = bookedToday.value ? `這天還有 ${bookedToday.value} 組家長預約，設為休假後不會自動取消。設好後可以按「寄停課通知」請家長自己改約，或逐筆改期、取消。` : '這天所有場次都會停止申請。'
  let reason = ''
  try {
    const answer = await ElMessageBox.prompt(`${warning}\n休假原因（選填）：`, `${formatDate(props.day)} 整天休假？`, { confirmButtonText: '設為休假', cancelButtonText: '先不要', inputPlaceholder: '例如：教師研習' })
    reason = (answer as { value?: string }).value?.trim() ?? ''
  } catch { return }
  handOver = '[data-test="day-closure-notify"], [data-focus="holiday"]'
  holidayBusy.value = true
  try {
    await api.post(`/admin/visit-schedule/${props.campusKey}/exceptions`, { exception_date: props.day, reason: reason || null })
    ElMessage.success('已設為休假')
    emit('changed')
  } catch (err) {
    notifyError(apiErrorMessage(err, '設定休假失敗'))
    await actionFailed()
  }
}

// 停課通知寄出後收不回，系統也不會再寄「照常參觀」：取消休假前先列出要去電的家長，取消後名單留在面板上照著打。
const toCall = ref<NotifiedVisitOut[]>([])
watch(() => props.campusKey, () => { toCall.value = [] })
const notifiedLine = (visit: NotifiedVisitOut) => [
  `${formatTime(visit.start_time)} ${visit.parent_name} `,
  h('a', { href: `tel:${visit.phone}`, class: 'num' }, visit.phone),
]
async function cancelHoliday() {
  if (!props.holiday || holidayBusy.value) return
  const { campusKey, holiday, day } = props
  const base = '取消休假後，這天的固定場次會重新開放。'
  holidayBusy.value = true
  const notified = await api.get<NotifiedVisitOut[]>(`/admin/visit-schedule/${campusKey}/exceptions/${holiday.id}/notified-visits`)
    .then((list) => (Array.isArray(list) ? list : []), () => null)
  holidayBusy.value = false
  // 讀取期間已換到別天或別校：這次不問。
  if (props.holiday?.id !== holiday.id || props.day !== day) return
  const message = notified === null
    ? `${base}讀不到哪些家長已收到停課通知；有寄過的話，取消後請逐一來電說明照常參觀。`
    : notified.length
      ? h('div', { class: 'publish-diff' }, [
          h('p', null, base),
          h('p', null, `這 ${notified.length} 組家長已收到停課通知，系統不會再寄信更正，請來電說明照常參觀：`),
          h('ul', { class: 'switch-impact' }, notified.map((visit) => h('li', { key: visit.id }, notifiedLine(visit)))),
        ])
      : base
  try {
    await ElMessageBox.confirm(message, '取消休假？', { confirmButtonText: '取消休假', cancelButtonText: '先不要' })
  } catch { return }
  handOver = '[data-focus="holiday"]'
  holidayBusy.value = true
  try {
    const result = await api.delete<VisitExceptionRemovedOut>(`/admin/visit-schedule/${campusKey}/exceptions/${holiday.id}`)
    if (props.day === day && props.campusKey === campusKey) toCall.value = result?.notified_visits ?? []
    ElMessage.success('已取消休假')
    emit('changed')
  } catch (err) {
    notifyError(apiErrorMessage(err, '取消休假失敗'))
    await actionFailed()
  }
}

// 預設帶第一個和當天場次不重疊的時間（從 10:00 往後找，再往前），直接按「加開」就成立；
// 改每週場次後停用的舊場次（rule）已經不是場次，不佔時間。整天都過了就留著，表單會改說明沒有時段可加開。
async function openAdd() {
  now.value = Date.now()
  const options = startOptions.value
  const taken = props.slots.filter(s => s.closed_source !== 'rule').map(s => ({ start: s.start_time, end: s.end_time }))
  newSlot.value.start = freeStart([...options.filter(t => t >= '10:00'), ...options.filter(t => t < '10:00')], NEW_SLOT_MINUTES, taken) ?? newSlot.value.start
  adding.value = true
  await nextTick()
  takeFocus(find('.day-panel__add'))
}
async function closeAdd() {
  adding.value = false
  await nextTick()
  takeFocus(find('[data-focus="add"]'))
}

async function addSlot() {
  if (addingBusy.value) return
  addingBusy.value = true
  let added = false
  try {
    await api.post(`/admin/slots?campus_key=${encodeURIComponent(props.campusKey)}`, {
      slot_date: props.day,
      start_time: `${newSlot.value.start}:00`,
      end_time: endTime(newSlot.value.start, NEW_SLOT_MINUTES),
      capacity: newSlot.value.capacity,
    })
    added = true
    ElMessage.success('已加開一場')
    emit('changed')
  } catch (err) {
    notifyError(apiErrorMessage(err, '加開失敗'))
  } finally {
    addingBusy.value = false
  }
  if (added) return closeAdd()
  await nextTick()
  takeFocus(find('.day-panel__add [type="submit"]'))
}
</script>

<template>
  <section ref="root" class="panel day-panel" aria-labelledby="day-panel-title">
    <div class="day-panel__head">
      <h2 id="day-panel-title">{{ formatDate(day) }}（{{ formatWeekday(day) }}）<span v-if="holiday" class="day-panel__holiday">休假：{{ holiday.reason || '未填原因' }}</span></h2>
      <!-- 名單在月曆下面時（窄螢幕）連看幾天不必捲回月曆；和月曆並排時直接點格子，不顯示。 -->
      <span class="day-panel__steps">
        <el-button :icon="ArrowLeft" aria-label="前一天" @click="emit('step', -1)" />
        <el-button :icon="ArrowRight" aria-label="後一天" @click="emit('step', 1)" />
      </span>
      <span v-if="canManage && !dayPast && holiday" class="day-panel__head-actions">
        <el-button v-if="bookedToday" type="primary" data-test="day-closure-notify" @click="emit('notify')">寄停課通知（{{ bookedToday }} 組）</el-button>
        <el-button data-focus="holiday" :loading="holidayBusy" @click="cancelHoliday">取消休假</el-button>
      </span>
    </div>
    <el-alert v-if="toCall.length && !holiday" type="warning" :closable="false" show-icon class="day-panel__call" :title="`已取消休假，請來電告訴這 ${toCall.length} 組家長照常參觀`" data-test="day-call-list">
      <ul><li v-for="visit in toCall" :key="visit.id">{{ formatTime(visit.start_time) }} {{ visit.parent_name }} <a class="num" :href="`tel:${visit.phone}`">{{ visit.phone }}</a></li></ul>
    </el-alert>
    <p v-if="unread" class="hint day-panel__empty" role="status">正在讀取場次…</p>
    <p v-else-if="!sorted.length && !holiday" class="hint day-panel__empty">{{ opensUntil ? `這天的場次還沒開放，目前開放到 ${formatDate(opensUntil)}。` : '這天沒有場次。' }}</p>
    <div v-for="slot in sorted" :key="slot.id" class="calendar__slot" :class="{ 'is-ended': slotEnded(slot, now) }" :data-slot="slot.id">
      <div class="calendar__slot-head">
        <div class="calendar__slot-title">
          <h3 class="num">{{ sessionName(slot.start_time) }}–{{ formatTime(slot.end_time) }}</h3>
          <span class="hint num"><template v-if="slotEnded(slot, now)">已結束 · </template>{{ slotSummary(slot) }}</span>
        </div>
        <div v-if="canManage && !slotEnded(slot, now)" class="day-panel__actions">
          <el-select v-if="!slot.closed" :model-value="slot.capacity" class="day-panel__capacity" :aria-label="`${sessionName(slot.start_time)}名額`" :disabled="busyId === slot.id" @update:model-value="(n: number) => setCapacity(slot, n)">
            <template #label>名額 {{ slot.capacity }}</template>
            <el-option v-for="n in Array.from({ length: 10 }, (_, i) => i + 1).filter(n => n >= slot.booked_count)" :key="n" :label="`${n} 組`" :value="n" />
          </el-select>
          <el-button v-if="!slot.closed" size="small" data-focus="toggle" :loading="busyId === slot.id" @click="stop(slot)">停止申請</el-button>
          <!-- 整天休假還在時不能單場恢復（後端也擋，SLOT_DAY_OFF）：休假前手動停的那場仍記成手動，要先取消休假。 -->
          <el-button v-else-if="slot.closed_source !== 'exception' && !holiday" size="small" data-focus="toggle" :loading="busyId === slot.id" @click="resume(slot)">恢復開放</el-button>
        </div>
      </div>
      <ul v-if="slot.visits.length" class="calendar__visits">
        <li v-for="v in slot.visits" :key="v.id">
          <router-link :to="`/visit-requests/${v.id}`" class="calendar__visit-name">{{ v.parent_name }}</router-link>
          <span class="muted calendar__visit-child">{{ v.child_name || '孩子姓名未填寫' }}<template v-if="v.party_size"> · {{ v.party_size }} 人參觀</template></span>
          <StatusTag :meta="visitMeta(slot, v.status)" size="small" />
          <a class="num calendar__visit-phone" :href="`tel:${v.phone}`">{{ v.phone }}</a>
          <!-- 官網送出的留空，欄位照樣占著，狀態標籤才會對齊。 -->
          <span class="muted calendar__visit-source">{{ manualSourceLabel(v.source) }}</span>
          <span v-if="canMark(slot, v)" class="calendar__attendance" role="group" :aria-label="`${v.parent_name} 到了嗎？`">
            <el-button size="small" type="primary" plain :loading="attendanceBusy === v.id" :disabled="Boolean(attendanceBusy)" :aria-label="`標記 ${v.parent_name} 已到場`" @click="emit('attendance', v, slot, 'complete')">到了</el-button>
            <el-button size="small" :disabled="Boolean(attendanceBusy)" :aria-label="`標記 ${v.parent_name} 未到場`" @click="emit('attendance', v, slot, 'no_show')">沒來</el-button>
          </span>
        </li>
      </ul>
      <!-- 家長來電約這一天：場次已經看好了，直接帶進補登，不必離開月曆再從一長串場次裡找。 -->
      <el-button v-if="canBook(slot)" class="day-panel__book" text type="primary" size="small" :aria-label="`補登案件到${sessionName(slot.start_time)}`" @click="emit('book', slot)">＋補登案件</el-button>
    </div>
    <div v-if="canManage && !dayPast && !holiday && !unread" class="day-panel__foot">
      <template v-if="!adding">
        <el-button text data-focus="add" @click="openAdd">＋加開一場</el-button>
        <el-button text data-focus="holiday" :loading="holidayBusy" @click="setHoliday">整天休假</el-button>
      </template>
      <p v-else-if="!startOptions.length" class="hint day-panel__no-start">今天已經沒有可以加開的時段。<el-button text size="small" @click="closeAdd">關閉</el-button></p>
      <form v-else class="day-panel__add" tabindex="-1" aria-label="加開一場" @submit.prevent="addSlot">
        <label class="day-panel__field"><span>時間</span>
          <el-select v-model="newSlot.start" class="day-panel__start" aria-label="加開場次時間" :disabled="addingBusy"><el-option v-for="t in startOptions" :key="t" :label="t" :value="t" /></el-select>
        </label>
        <label class="day-panel__field"><span>組數</span>
          <el-select v-model="newSlot.capacity" class="day-panel__groups" aria-label="加開場次組數" :disabled="addingBusy"><el-option v-for="n in 10" :key="n" :label="`${n} 組`" :value="n" /></el-select>
        </label>
        <span class="hint day-panel__length">每場 {{ NEW_SLOT_MINUTES }} 分鐘</span>
        <span class="day-panel__add-actions">
          <el-button :disabled="addingBusy" @click="closeAdd">取消</el-button>
          <el-button type="primary" native-type="submit" :loading="addingBusy" :disabled="addingBusy">加開</el-button>
        </span>
      </form>
    </div>
  </section>
</template>

<style scoped>
.day-panel__call { margin: 12px 16px; width: auto; }
.day-panel__call ul { margin: 4px 0 0; padding-left: 18px; }
.day-panel__call li { line-height: 1.8; overflow-wrap: anywhere; }
/* 一天一張面板，場次之間用線分開，不再一場一張卡。面板寬度差很多（桌機在月曆右側 360px、窄螢幕在月曆下方滿版），
   名單的排法看面板自己的寬度（容器查詢），不看視窗。 */
.day-panel { container: day-panel / inline-size; }
.day-panel__head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; background: var(--surface); }
.day-panel__head h2 { flex: 1; min-width: 0; font-size: var(--text-lg); }
.day-panel__holiday { margin-left: 8px; font-size: var(--text-base); color: var(--ink-3); }
.day-panel__steps { display: flex; gap: 8px; }
.day-panel__head-actions { display: flex; flex-wrap: wrap; flex-basis: 100%; gap: 8px; }
.day-panel__empty { margin: 0; padding: 0 16px 16px; }
.day-panel__actions { display: flex; gap: 8px; align-items: center; margin-left: auto; }
.day-panel__capacity { width: 92px; }
.day-panel__book { margin: 4px 0 -4px -8px; }
.day-panel__foot { display: flex; flex-wrap: wrap; justify-content: space-between; padding: 8px; border-top: 1px solid var(--line); }
.day-panel__no-start { margin: 0; padding: 0 8px; }
.day-panel__add { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; width: 100%; padding: 4px 8px; }
/* 打開時焦點先放在表單本身（報讀軟體念出「加開一場」），下一次 Tab 就是時間；容器不畫焦點框。 */
.day-panel__add:focus { outline: none; }
.day-panel__field { display: grid; gap: 4px; font-size: var(--text-sm); color: var(--ink-2); }
.day-panel__start { width: 110px; }
.day-panel__groups { width: 96px; }
.day-panel__length { line-height: var(--control-h); }
.day-panel__add-actions { display: flex; gap: 8px; margin-left: auto; }
/* 按鈕列一律用 gap 分開，拿掉 Element Plus 相鄰按鈕自帶的左外距。 */
.day-panel .el-button + .el-button { margin-left: 0; }
/* 點日期後捲到這裡，標題不要被黏在上方的頁首蓋住。 */
.day-panel h2 { scroll-margin-top: calc(var(--top-h) + 16px); }
.calendar__slot { padding: 12px 16px; border-top: 1px solid var(--line); }
.calendar__slot-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.calendar__slot h3 { font-size: var(--text-md); margin: 0; }
.calendar__visits { list-style: none; margin: 4px 0 0; padding: 0; }

/* 窄面板（預設）：每位家長兩行。上面是家長、孩子、狀態，下面是電話、來源、到了／沒來；電話與家長同一欄，逐筆對齊。 */
.calendar__visits li {
  display: grid;
  grid-template-columns: minmax(5.5em, auto) minmax(0, 1fr) auto;
  gap: 2px 12px;
  align-items: center;
  padding: 8px 0;
  font-size: var(--text-base);
}
.calendar__visits li + li { border-top: 1px solid var(--line); }
.calendar__visit-name { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.calendar__visit-child, .calendar__visit-source { min-width: 0; font-size: var(--text-sm); overflow-wrap: anywhere; }
.calendar__visits li > .el-tag { justify-self: end; }
.calendar__attendance { display: flex; gap: 6px; justify-self: end; }

/* 已結束的場次不整塊調淡（小字會掉到 4.5:1 以下，DESIGN.md 規則），只在標題旁寫「已結束」。 */

/* 和月曆並排時：面板自己捲動，日期標題黏在面板頂端，捲到第四場還知道在看哪一天；前後一天直接點格子。 */
@container calendar-area (min-width: 940px) {
  .day-panel__steps { display: none; }
  .day-panel__head { position: sticky; top: 0; z-index: 1; border-radius: var(--radius) var(--radius) 0 0; }
}

/* 寬面板（窄螢幕時在月曆下方滿版）：一位家長一行，各場次同一組欄寬才對得齊。 */
@container day-panel (min-width: 640px) {
  .calendar__visits li { grid-template-columns: minmax(6em, 1fr) minmax(6em, 1.4fr) 7em minmax(5em, 1fr) 7.5em 8em; }
  .calendar__visits li > .el-tag { grid-row: 1; grid-column: 5; justify-self: start; }
  .calendar__visit-phone { grid-row: 1; grid-column: 3; }
  .calendar__visit-source { grid-row: 1; grid-column: 4; }
  .calendar__attendance { grid-row: 1; grid-column: 6; }
}

/* 手機：場次標題與「已約幾組」一列，名額與停止申請固定放下一列，不和標題搶寬度。 */
@media (max-width: 720px) {
  .calendar__slot-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; flex-basis: 100%; }
  .day-panel__actions { margin-left: 0; }
}
/* 手指操作：點家長進案件、點電話撥號、標到場是這裡最主要的動作，都要有 44px。 */
@media (max-width: 720px), (pointer: coarse) {
  .calendar__visit-name, .calendar__visit-phone { display: inline-flex; align-items: center; min-height: 44px; justify-self: start; }
}
</style>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { notifyError, notifyWarning } from '../../composables/notify'
import { api, ApiError } from '../../api/client'
import { apiErrorMessage, isVersionConflict } from '../../api/errors'
import { useRequestSequence } from '../../composables/useRequestSequence'
import { asReadiness } from '../../composables/bookingReadiness'
import { confirmOpening } from '../../composables/openingChecks'
import { takeFocus } from '../../composables/takeFocus'
import { ADVANCE_OPTIONS, LEAD_OPTIONS, advanceLabel, leadLabel, slotSyncLines, type SlotSyncResult } from '../../api/labels'
import { useUnsavedChanges } from '../../composables/useUnsavedChanges'
import { COMMON_SESSIONS, SESSION_STARTS, WEEKDAY_NAMES, endOf, freeStart, rulesToSessions, sessionName, sessionProblems, sessionsToRules, slotDayLabel, weekdaySummary, type RuleRow, type Session } from '../../utils/sessions'

interface Schedule { campus_key: string; min_lead_hours: number; max_advance_days: number; rules: RuleRow[]; version: number; slot_sync?: Partial<SlotSyncResult> | null }
interface BookingConfig { mode: string; version: number; line_url?: string | null; phone?: string | null; external_url?: string | null; message?: string | null }
interface Reason { code: string; message: string }

const props = defineProps<{ campusKey: string; canManage: boolean; canConfigureBooking: boolean }>()
// mode：官網目前是自選場次以外的預約方式（空字串＝自選場次、還沒設場次或讀不到），由月曆頁寫在最上面；
// day-link：點了警示裡的日期，名單在卡片上面，請頁面把名單捲進畫面；
// import-holidays：開放前的確認框按了「匯入國定假日」，由頁面打開匯入對話框。
const emit = defineEmits<{ saved: []; mode: [mode: string]; 'day-link': []; 'import-holidays': [] }>()

const MINUTE_OPTIONS = [30, 45, 60, 90, 120]
const CAPACITY_OPTIONS = Array.from({ length: 10 }, (_, i) => i + 1)

const schedule = ref<Schedule | null>(null)
const bookingConfig = ref<BookingConfig | null>(null)
const loadError = ref('')
const editing = ref(false)
const saving = ref(false)
const sessions = ref<Session[]>([])
const leadHours = ref(24)
const advanceDays = ref(60)
const snapshot = ref('')
const notReady = ref<Reason[]>([])
const keptBooked = ref(0)
const keptDates = ref<string[]>([])
const root = ref<HTMLElement | null>(null)
const requests = useRequestSequence()

const savedSessions = computed(() => rulesToSessions(schedule.value?.rules ?? []))
const bookingPath = computed(() => `/booking?campus=${encodeURIComponent(props.campusKey)}`)
const uniformMinutes = computed(() => new Set(sessions.value.map(s => s.minutes)).size <= 1)
const problems = computed(() => sessionProblems(sessions.value))
const formState = () => JSON.stringify([sessions.value, leadHours.value, advanceDays.value])
const isDirty = computed(() => editing.value && formState() !== snapshot.value)
// 表單打開當下的內容。帶入常用場次時 snapshot 留空（還沒存，離開頁面要問）；但打開後什麼都沒改就按「取消」，不用問。
let opened = ''
// 官網目前是別種預約方式（電話、LINE、暫停）時家長看不到這些場次；讀不到預約方式就當不知道，不寫。
const otherMode = computed(() => (bookingConfig.value?.mode && bookingConfig.value.mode !== 'slots' ? bookingConfig.value.mode : ''))
const opensBooking = computed(() => props.canConfigureBooking && Boolean(otherMode.value))
watch(() => (savedSessions.value.length ? otherMode.value : ''), (mode) => emit('mode', mode), { immediate: true })
const { confirmLeave } = useUnsavedChanges(isDirty, saving)
defineExpose({ confirmLeave })

async function load() {
  const request = requests.begin()
  loadError.value = ''
  try {
    // 預約方式人人都讀（看得到預約的人就讀得到）：官網不是自選場次時，要說家長看不到。
    // 能改的人讀不到就整張重讀（存檔後要靠它決定要不要一起開放）；其他人只是少那句說明。
    const [loaded, config] = await Promise.all([
      api.get<Schedule>(`/admin/visit-schedule/${props.campusKey}`),
      api.get<BookingConfig>(`/admin/booking-config/${props.campusKey}`).catch((err: unknown) => {
        if (props.canConfigureBooking) throw err
        return null
      }),
    ])
    // 快速換校時，晚到的上一校回應不能蓋掉目前這一校（否則會把 A 校的規則存到 B 校）。
    if (!requests.isCurrent(request)) return
    schedule.value = loaded
    bookingConfig.value = config
  } catch {
    if (requests.isCurrent(request)) loadError.value = '讀不到這個校區的場次設定，請重新載入。'
  }
}
watch(() => props.campusKey, () => { editing.value = false; notReady.value = []; keptBooked.value = 0; keptDates.value = []; schedule.value = null; bookingConfig.value = null; void load() }, { immediate: true })

// 「修改場次」和表單互相替換：按下的那顆不見了，鍵盤焦點要接到換上來的那一個。
async function focusNext(selector: string) {
  await nextTick()
  takeFocus(root.value?.querySelector(selector))
}
function startEdit(preset?: readonly Session[]) {
  sessions.value = (preset ?? savedSessions.value).map(s => ({ ...s, weekdays: [...s.weekdays] }))
  leadHours.value = schedule.value?.min_lead_hours ?? 24
  advanceDays.value = schedule.value?.max_advance_days ?? 60
  opened = formState()
  snapshot.value = preset ? '' : opened
  notReady.value = []
  editing.value = true
  void focusNext('.sessions-card__edit')
}
async function cancelEdit() {
  if (formState() !== opened && !(await confirmLeave())) return
  editing.value = false
  await focusNext('[data-focus="edit"]')
}
// 新場次沿用上一場的星期、長度與組數，時間帶第一個不撞到的（下午先試 14:30），不會一加就跳「時間重疊」。
function addSession() {
  const last = sessions.value[sessions.value.length - 1]
  const minutes = last?.minutes ?? 60
  const weekdays = last ? [...last.weekdays] : [0, 1, 2, 3, 4]
  const taken = sessions.value.filter(s => s.weekdays.some(day => weekdays.includes(day))).map(s => ({ start: s.start, end: endOf(s) }))
  const start = freeStart(['10:00', '14:30', ...SESSION_STARTS.filter(t => t >= '09:00')], minutes, taken) ?? '10:00'
  sessions.value.push({ start, minutes, capacity: last?.capacity ?? 1, weekdays })
}
function toggleDay(session: Session, day: number) {
  session.weekdays = session.weekdays.includes(day) ? session.weekdays.filter(d => d !== day) : [...session.weekdays, day].sort((a, b) => a - b)
}
function setAllMinutes(minutes: number) {
  sessions.value.forEach(s => { s.minutes = minutes })
}
function timeOptions(current: string) {
  return SESSION_STARTS.includes(current) ? SESSION_STARTS : [...SESSION_STARTS, current].sort()
}

// 開放前要先讀假日與通知對象：讀取與確認期間再按一次不會開出第二個確認框。
let confirming = false
async function save(options: { open?: boolean } = {}) {
  if (!schedule.value || problems.value.length || saving.value || confirming) return
  const open = (options.open ?? true) && opensBooking.value
  if (open) {
    const campusKey = props.campusKey
    confirming = true
    const readiness = await api.get<unknown>(`/admin/booking-config/${campusKey}/readiness`).then(asReadiness, () => null)
    confirming = false
    if (props.campusKey !== campusKey || !editing.value) return
    const note = bookingConfig.value?.message?.trim()
    const choice = await confirmOpening(`家長從現在起可以在官網預約這些場次。${note ? `官網目前的說明「${note}」會一併拿掉；要另外寫說明，之後到「各校預約方式」填。` : ''}`, readiness, '儲存並開放線上預約？', { confirmButtonText: '儲存並開放', cancelButtonText: '先不要', type: 'info', customClass: 'publish-confirm' })
    if (choice === 'import') emit('import-holidays')
    if (choice !== 'confirm') return
  }
  saving.value = true
  let failed = false
  notReady.value = []
  keptBooked.value = 0
  keptDates.value = []
  try {
    const result = await api.put<Schedule>(`/admin/visit-schedule/${props.campusKey}`, {
      expected_version: schedule.value.version,
      min_lead_hours: leadHours.value,
      max_advance_days: advanceDays.value,
      rules: sessionsToRules(sessions.value),
    })
    schedule.value = result
    editing.value = false
    const lines = slotSyncLines(result.slot_sync)
    ElMessage.success(lines.length ? `已儲存，${lines.join('，')}` : '已儲存')
    keptBooked.value = result.slot_sync?.kept_booked ?? 0
    keptDates.value = result.slot_sync?.kept_booked_dates ?? []
    emit('saved')
    void focusNext('[data-focus="edit"]')
    if (open) await openBooking()
  } catch (err) {
    if (isVersionConflict(err)) {
      notifyWarning('場次剛被其他人修改，已重新載入最新設定')
      await load()
      startEdit()
    } else {
      failed = true
      notifyError(apiErrorMessage(err, '儲存失敗，請稍後再試'))
    }
  } finally {
    saving.value = false
  }
  // 儲存中按鈕停用過，焦點掉了：沒存成就回到「儲存」。
  if (failed) await focusNext('.sessions-card__actions [type="submit"]')
}

async function openBooking() {
  try {
    const config = await api.get<BookingConfig>(`/admin/booking-config/${props.campusKey}`)
    // 後端一律寫入這四個欄位，沒帶的會被清成空：聯絡方式把原值帶回去。
    // 說明不帶：那是給原本的方式寫的（「線上預約即將開放，歡迎來電洽詢」），開放後留著，家長會以為還不能約（2026-12-24）。
    bookingConfig.value = await api.patch<BookingConfig>(`/admin/booking-config/${props.campusKey}`, {
      expected_version: config.version,
      mode: 'slots',
      line_url: config.line_url ?? null,
      phone: config.phone ?? null,
      external_url: config.external_url ?? null,
      message: config.mode === 'slots' ? config.message ?? null : null,
    })
    ElMessage.success('已開放線上預約')
  } catch (err) {
    const detail = err instanceof ApiError ? (err.detail as { code?: string; reasons?: Reason[] } | null) : null
    notReady.value = detail?.code === 'BOOKING_MODE_NOT_READY' ? detail.reasons ?? [] : [{ code: 'UNKNOWN', message: '開放線上預約失敗，請到「各校預約方式」再試一次' }]
  }
}
</script>

<template>
  <section ref="root" class="panel sessions-card" aria-labelledby="sessions-card-title">
    <div class="panel__head">
      <h2 id="sessions-card-title">每週固定場次</h2>
      <el-button v-if="canManage && !editing && savedSessions.length" data-focus="edit" @click="startEdit()">修改場次</el-button>
    </div>
    <div class="panel__body">
      <el-alert v-if="loadError" type="error" :closable="false" show-icon :title="loadError"><el-button size="small" @click="load">重新載入</el-button></el-alert>

      <template v-else-if="!editing">
        <template v-if="savedSessions.length">
          <ul class="sessions-card__summary">
            <li v-for="s in savedSessions" :key="`${s.start}-${s.minutes}-${s.capacity}`">{{ sessionName(s.start) }}・每場 {{ s.capacity }} 組・{{ weekdaySummary(s.weekdays) }}</li>
          </ul>
          <p v-if="!otherMode" class="hint">家長最晚{{ leadLabel(schedule?.min_lead_hours ?? 24) }}預約，可預約 {{ advanceLabel(schedule?.max_advance_days ?? 60) }}的場次。</p>
        </template>
        <div v-else-if="schedule" class="sessions-card__empty">
          <p>還沒有固定場次。常用的是上午場 10:00、下午場 14:30，週一到週五，每場 1 組。</p>
          <!-- 兩顆並排在同一列：直排時 Element Plus 相鄰按鈕的左外距會讓第二顆往右縮一格。 -->
          <div v-if="canManage" class="sessions-card__empty-actions">
            <el-button type="primary" data-focus="edit" @click="startEdit(COMMON_SESSIONS)">套用常用場次</el-button>
            <el-button @click="startEdit([])">自己設定</el-button>
          </div>
          <p v-else class="hint">場次由校區管理者設定。</p>
        </div>
        <el-alert v-if="keptBooked" type="warning" :closable="false" show-icon :title="`${keptBooked} 場已有家長排入、但不在新規則內，仍會收新預約`">
          <p>要讓這幾場不再收新預約，請在月曆上點那一天，按該場的「停止申請」；已約好的家長照常參觀。</p>
          <p v-if="keptDates.length" class="sessions-card__kept"><router-link v-for="day in keptDates" :key="day" :to="{ path: '/visit-calendar', query: { campus: campusKey, day } }" @click.exact="emit('day-link')">{{ slotDayLabel(day) }}</router-link></p>
        </el-alert>
        <el-alert v-if="notReady.length" type="warning" :closable="false" show-icon title="場次已儲存，但還不能開放線上預約">
          <ul><li v-for="r in notReady" :key="r.code">{{ r.message }}</li></ul>
          <router-link :to="bookingPath">到各校預約方式查看 →</router-link>
        </el-alert>
      </template>

      <form v-else class="sessions-card__edit" tabindex="-1" aria-labelledby="sessions-card-title" @submit.prevent="save()">
        <div v-for="(s, index) in sessions" :key="index" class="session-row">
          <label class="session-row__field"><span>場次時間</span>
            <el-select v-model="s.start" class="session-row__time" :aria-label="`第 ${index + 1} 個場次的時間`">
              <el-option v-for="t in timeOptions(s.start)" :key="t" :label="t" :value="t" />
            </el-select>
            <span class="session-row__name">{{ sessionName(s.start).split(' ')[0] }}</span>
          </label>
          <label class="session-row__field"><span>每場組數</span>
            <el-select v-model="s.capacity" class="session-row__capacity" :aria-label="`第 ${index + 1} 個場次每場幾組`">
              <el-option v-for="n in (CAPACITY_OPTIONS.includes(s.capacity) ? CAPACITY_OPTIONS : [...CAPACITY_OPTIONS, s.capacity])" :key="n" :label="`${n} 組`" :value="n" />
            </el-select>
          </label>
          <div class="session-row__days" role="group" :aria-label="`第 ${index + 1} 個場次開放的星期`">
            <button v-for="(name, day) in WEEKDAY_NAMES" :key="day" type="button" class="day-toggle" :aria-pressed="s.weekdays.includes(day)" @click="toggleDay(s, day)">{{ name }}</button>
          </div>
          <label v-if="!uniformMinutes" class="session-row__field"><span>每場多久</span>
            <el-select v-model="s.minutes"><el-option v-for="m in MINUTE_OPTIONS" :key="m" :label="`${m} 分鐘`" :value="m" /></el-select>
          </label>
          <el-button text :aria-label="`刪除${sessionName(s.start)}`" @click="sessions.splice(index, 1)">刪除</el-button>
        </div>
        <el-button @click="addSession">＋新增場次</el-button>

        <details class="sessions-card__advanced">
          <summary>進階設定</summary>
          <label v-if="uniformMinutes && sessions.length"><span>每場參觀約多久</span>
            <el-select :model-value="sessions[0]!.minutes" @update:model-value="setAllMinutes"><el-option v-for="m in MINUTE_OPTIONS" :key="m" :label="`${m} 分鐘`" :value="m" /></el-select>
          </label>
          <label><span>家長最晚何時預約</span>
            <el-select v-model="leadHours"><el-option v-for="h in (LEAD_OPTIONS as readonly number[]).includes(leadHours) ? LEAD_OPTIONS : [...LEAD_OPTIONS, leadHours]" :key="h" :label="leadLabel(h)" :value="h" /></el-select>
          </label>
          <label><span>最多可預約多久以後</span>
            <el-select v-model="advanceDays"><el-option v-for="d in (ADVANCE_OPTIONS as readonly number[]).includes(advanceDays) ? ADVANCE_OPTIONS : [...ADVANCE_OPTIONS, advanceDays]" :key="d" :label="advanceLabel(d)" :value="d" /></el-select>
          </label>
        </details>

        <ul v-if="problems.length" class="sessions-card__problems" role="alert"><li v-for="p in problems" :key="p">{{ p }}</li></ul>
        <div class="sessions-card__actions">
          <el-button :disabled="saving" @click="cancelEdit">取消</el-button>
          <el-button type="primary" native-type="submit" :loading="saving" :disabled="Boolean(problems.length) || !sessions.length">{{ opensBooking ? '儲存並開放線上預約' : '儲存' }}</el-button>
          <el-button v-if="opensBooking" :loading="saving" :disabled="Boolean(problems.length) || !sessions.length" @click="save({ open: false })">只儲存場次</el-button>
          <span v-if="!canConfigureBooking" class="hint">要讓家長在官網預約，請校區管理者到「各校預約方式」開放。</span>
        </div>
      </form>
    </div>
  </section>
</template>

<style scoped>
.sessions-card { margin-bottom: 16px; }
.sessions-card__summary { margin: 0 0 8px; padding-left: 1.2em; }
.sessions-card__edit:focus { outline: none; }
.sessions-card__kept { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 4px; }
.sessions-card__empty { display: grid; gap: 8px; justify-items: start; }
.sessions-card__empty-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.sessions-card__empty-actions .el-button + .el-button { margin-left: 0; }
.session-row { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.session-row__field { display: grid; gap: 4px; }
.session-row__time { width: 110px; }
.session-row__capacity { width: 96px; }
.session-row__days { display: flex; gap: 4px; }
.day-toggle { min-width: 36px; min-height: 36px; border: 1px solid var(--line-strong); border-radius: 18px; background: var(--surface); color: var(--ink); }
.day-toggle[aria-pressed='true'] { background: var(--admin-accent); color: var(--surface); border-color: var(--admin-accent); }
.sessions-card__advanced { margin-top: 12px; }
.sessions-card__advanced label { display: grid; gap: 4px; margin-top: 8px; max-width: 240px; }
.sessions-card__problems { color: var(--el-color-danger); }
.sessions-card__actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.sessions-card__actions .el-button + .el-button { margin-left: 0; }
/* 手機：七顆星期鈕平分一列，每顆 44px 高。 */
@media (max-width: 720px), (pointer: coarse) {
  .day-toggle { min-height: 44px; border-radius: 22px; }
  .sessions-card__kept a { display: inline-flex; align-items: center; min-height: 44px; }
}
@media (max-width: 720px) {
  .session-row__days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); flex-basis: 100%; }
  .day-toggle { min-width: 0; padding: 0; }
}
</style>

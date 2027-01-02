<script setup lang="ts">
import { computed, h, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api, ApiError } from '../api/client'
import { apiErrorMessage } from '../api/errors'
import type { BookingConfigOut, BookingReadinessOut } from '../api/types'
import { contactPhoneError } from '../utils/contactPhone'
import { lineAccountKey, loadProfileLine } from '../composables/campusLine'
import { BOOKING_MODE_LABELS, campusLabel, configChangeLines, parentDeadlineLabel } from '../api/labels'
import { confirmOpening } from '../composables/openingChecks'
import { asReadiness, impactLines, modeLabel, modeReasons, reasonAction, type ModeReason } from '../composables/bookingReadiness'
import { useCampusScope } from '../composables/useCampusScope'
import { useAuthStore } from '../stores/auth'
import { usePermissions } from '../composables/usePermissions'
import PageHeader from '../components/PageHeader.vue'
import CampusSelect from '../components/CampusSelect.vue'
import { useUnsavedChanges } from '../composables/useUnsavedChanges'
import { useRequestSequence } from '../composables/useRequestSequence'
import CampusStatusCard from '../components/CampusStatusCard.vue'
import HolidayImportDialog from '../components/sessions/HolidayImportDialog.vue'

const { visibleCampusKeys, selected: selectedCampus } = useCampusScope()
// 停用／重新啟用分校（後端 campuses.activate）：看權限，不看角色。
const { can } = usePermissions()
const canActivateCampus = computed(() => can('campuses.activate'))
const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()
// 時段頁的「到各校預約方式」會帶 ?campus=…：直接編輯那一校。切校時寫回網址；
// 之後網址再換校（例如按上一頁）也照選單切校的規則走，和時段頁一致。
const campusFromQuery = (value: unknown): string => (typeof value === 'string' && visibleCampusKeys.value.includes(value) ? value : '')
const initialCampus = campusFromQuery(route.query.campus)
if (initialCampus) selectedCampus.value = initialCampus
function syncCampusQuery() {
  const key = selectedCampus.value
  if (key && route.query.campus !== key) void router.replace({ query: { ...route.query, campus: key } })
}
watch(selectedCampus, syncCampusQuery)
watch(() => route.query.campus, (value) => {
  const key = campusFromQuery(value)
  if (key && key !== selectedCampus.value) void switchCampus(key)
})
// 連到參觀場次一律帶目前校區，不會落在預設的第一校、在錯的校區新增場次。
const sessionsPath = computed(() => `/visit-calendar?campus=${encodeURIComponent(selectedCampus.value)}`)

// 分校啟用狀態（CampusStatusCard 讀到後回報；undefined＝還在讀、null＝讀不到）。
// 啟用中時「停用分校」放在表單下方、用分隔線隔開，不比日常要改的預約方式更顯眼；
// 已停用時卡片留在頁首，因為下面的設定要等重新啟用才生效。
const campusActive = ref<boolean | null | undefined>(undefined)
// 剛停用或重新啟用：卡片會換到另一個位置，讀到狀態後把焦點放回卡片的按鈕。
const statusJustChanged = ref(false)
// 分校狀態卡正在停用或重新啟用（讀件數、確認框、送出）：這段期間不換校，否則
// 確認框問的是原本那一校，送出時卡片的校區卻已經換成另一校。
const campusStatusBusy = ref(false)
watch(selectedCampus, () => {
  campusActive.value = undefined
  statusJustChanged.value = false
})

type Mode = BookingConfigOut['mode']

const config = ref<BookingConfigOut | null>(null)
// 要讀資料才知道的啟用條件（同意文字、場次）與切換前的影響範圍；讀不到時
// 只少了提前提示，存檔時後端仍會擋。
const readiness = ref<BookingReadinessOut | null>(null)
const loading = ref(false)
const form = ref({
  mode: 'paused' as Mode,
  line_url: '',
  phone: '',
  external_url: '',
  message: '',
  // 預設由園方確認；明確開啟後才允許送出即成立。
  // 家長線上取消／改期最晚到參觀前幾小時（規格 238，預設 24）。
  parent_change_deadline_hours: 24,
})
const snapshot = ref('')
const saving = ref(false)
const confirmingSwitch = ref(false)
const loadError = ref<string | null>(null)
const saveError = ref<string | null>(null)
const conflict = ref(false)
const requests = useRequestSequence()

const MODES: { value: Mode; label: string; help: string; disabled?: boolean }[] = [
  { value: 'slots', label: BOOKING_MODE_LABELS.slots!, help: '家長看得到你開放的場次，選好送出即預約成功，並拿到修改連結。場次在「參觀場次」設定。' },
  { value: 'line', label: BOOKING_MODE_LABELS.line!, help: '官網預約鈕直接開 LINE 官方帳號。' },
  { value: 'phone', label: BOOKING_MODE_LABELS.phone!, help: '官網只顯示電話，不提供表單。' },
  { value: 'external', label: BOOKING_MODE_LABELS.external!, help: '預約鈕連到外部系統，例如 Google 表單。' },
  { value: 'paused', label: BOOKING_MODE_LABELS.paused!, help: '官網顯示暫停說明，家長無法送出需求。' },
]

const isDirty = computed(() => Boolean(config.value && snapshot.value) && JSON.stringify(form.value) !== snapshot.value)
const { confirmLeave } = useUnsavedChanges(isDirty, saving)

async function switchCampus(next: string) {
  if (next === selectedCampus.value || confirmingSwitch.value) return
  if (saving.value || campusStatusBusy.value) {
    // 儲存中、停用或重新啟用分校進行中都不換校；網址已經換成別校時寫回目前這一校。
    syncCampusQuery()
    return
  }
  confirmingSwitch.value = true
  try {
    if (await confirmLeave()) selectedCampus.value = next
  } finally {
    confirmingSwitch.value = false
    syncCampusQuery()
  }
}

async function reloadLatest() {
  if (await confirmLeave()) await load(selectedCampus.value)
}

// 規格 L179：缺資料的方式在後台顯示不可啟用原因。每個選項下方列出，
// 目前選的方式有原因時不能儲存。
function reasonsFor(mode: Mode): ModeReason[] {
  // 不會沿用的說明當作沒填：改成暫停時重打同一句，後端一樣不收。
  const fields = droppedMessage.value ? { ...form.value, message: '' } : form.value
  return modeReasons(mode, fields, config.value?.mode ?? null, readiness.value)
}
function dataReasons(mode: Mode): ModeReason[] {
  return reasonsFor(mode).filter((reason) => reason.code !== 'FIELD')
}
const selectedReasons = computed(() => reasonsFor(form.value.mode))
// 原因後面接的處理連結；進不去那一頁的人改顯示要找誰處理。
const selectedReasonRows = computed(() =>
  selectedReasons.value.map((reason) => {
    const action = reasonAction(reason.code, authStore.user)
    return { ...reason, action: action && 'to' in action && action.to === '/visit-calendar' ? { ...action, to: sessionsPath.value } : action }
  }),
)

// 五種方式共用同一個說明欄。自選場次切進或切出時，原本的說明是替原本的方式寫的（例如開放後還寫「線上預約即將開放」），
// 沒改過就清掉；改回同一邊就放回來。後端也是同一條規則。
const messageCleared = ref(false)
const crossesSlots = (mode: Mode) => Boolean(config.value) && mode !== config.value!.mode && (mode === 'slots' || config.value!.mode === 'slots')
const savedMessage = computed(() => config.value?.message?.trim() ?? '')
watch(() => form.value.mode, (mode) => {
  if (!config.value) return
  if (crossesSlots(mode)) {
    if (!savedMessage.value || form.value.message.trim() !== savedMessage.value) return
    form.value.message = ''
    messageCleared.value = true
  } else if (messageCleared.value) {
    if (!form.value.message.trim()) form.value.message = config.value.message ?? ''
    messageCleared.value = false
  }
})
// 存檔後家長就看不到的那一句；重打一模一樣的也一樣會拿掉。
const droppedMessage = computed(() =>
  crossesSlots(form.value.mode) && ['', savedMessage.value].includes(form.value.message.trim()) ? savedMessage.value : '')
const modeChanged = computed(() => Boolean(config.value) && form.value.mode !== config.value!.mode)
// 這一頁任何欄位存檔都會讓預約設定的版本加一（含只改家長異動期限），正在
// 官網填表單的家長送出時會被請確認一次再送。只有收表單的方式才有人在填。
const formsInProgress = computed(() => config.value?.mode === 'slots')

// 數字框清空時是 null；送出 null 後端會當成「不改」，所以先擋下來。
const deadlineInvalid = computed(() => {
  const hours = form.value.parent_change_deadline_hours
  return !Number.isInteger(hours) || hours < 1 || hours > 336
})

// 連結會直接變成官網預約鈕的網址，後端只收 https:// 或 http:// 開頭的。常見的是
// 貼上「lin.ee/xxxx」少了開頭：在欄位旁先講清楚，不要按儲存才跳「更新失敗」。
function linkFormatError(value: string, example: string): string {
  const text = value.trim()
  return text && !/^https?:\/\//i.test(text) ? `連結要以 https:// 開頭，例如 ${example}` : ''
}
const lineUrlError = computed(() => linkFormatError(form.value.line_url, 'https://lin.ee/xxxx'))
const externalUrlError = computed(() => linkFormatError(form.value.external_url, 'https://forms.gle/xxxx'))
// 兩個連結都會一起送出，換了方式、欄位藏起來後格式不對一樣會被擋：兩格都檢查。
// 藏起來的那一格在儲存鈕旁講清楚是哪一格、要怎麼改，不讓錯誤指向看不到的欄位。
const phoneError = computed(() => contactPhoneError(form.value.phone, config.value?.phone))
const linkInvalid = computed(() => Boolean(lineUrlError.value || externalUrlError.value || phoneError.value))
const hiddenLinkError = computed(() => {
  const hidden = [
    form.value.mode !== 'line' && lineUrlError.value ? 'line' : '',
    form.value.mode !== 'external' && externalUrlError.value ? 'external' : '',
  ].filter(Boolean)
  const names = hidden.map((mode) => `「${BOOKING_MODE_LABELS[mode]}」`).join('與')
  return [
    hidden.length ? `先前在${names}填的連結要以 https:// 開頭，請切回該方式修正或清空後再儲存。` : '',
    form.value.mode !== 'phone' && phoneError.value ? `先前在「${BOOKING_MODE_LABELS.phone}」填的電話格式不對，請切回該方式修正或清空後再儲存。` : '',
  ].join('')
})

// 同一校的 LINE 存在兩處（這裡與「五校介紹」），官網會各放一顆：不是同一個帳號時先提醒。讀不到就不提。
const profileLine = ref('')
const otherProfileLine = computed(() =>
  form.value.line_url.trim() && profileLine.value && lineAccountKey(form.value.line_url) !== lineAccountKey(profileLine.value) ? profileLine.value : '')
watch(selectedCampus, async (key) => {
  profileLine.value = ''
  const line = key ? await loadProfileLine(key) : ''
  if (selectedCampus.value === key) profileLine.value = line
}, { immediate: true })

function applyConfig(saved: BookingConfigOut) {
  config.value = saved
  messageCleared.value = false
  form.value = {
    mode: saved.mode,
    line_url: saved.line_url ?? '',
    phone: saved.phone ?? '',
    external_url: saved.external_url ?? '',
    message: saved.message ?? '',
    parent_change_deadline_hours: saved.parent_change_deadline_hours ?? 24,
  }
  snapshot.value = JSON.stringify(form.value)
}

async function load(campusKey: string) {
  const request = requests.begin()
  if (!campusKey) return
  loading.value = true
  loadError.value = null
  saveError.value = null
  conflict.value = false
  config.value = null
  readiness.value = null
  try {
    const [result, ready] = await Promise.all([
      api.get<BookingConfigOut>(`/admin/booking-config/${campusKey}`),
      fetchReadiness(campusKey),
    ])
    if (!requests.isCurrent(request)) return
    readiness.value = ready
    applyConfig(result)
  } catch {
    if (requests.isCurrent(request)) loadError.value = '無法讀取預約設定，請重新載入。'
  } finally {
    if (requests.isCurrent(request)) loading.value = false
  }
}

async function fetchReadiness(campusKey: string): Promise<BookingReadinessOut | null> {
  try {
    return asReadiness(await api.get(`/admin/booking-config/${campusKey}/readiness`))
  } catch {
    return null
  }
}

watch(selectedCampus, (key) => load(key), { immediate: true })

// 規格 L181：切換方式立即生效，先顯示受影響範圍再確認。數字在按下儲存時
// 重讀，不用頁面載入時的舊值。
const holidayOpen = ref(false)
async function confirmModeSwitch(campusKey: string): Promise<'confirm' | 'cancel' | 'import'> {
  const fresh = await fetchReadiness(campusKey)
  if (fresh) readiness.value = fresh
  const saved = config.value!
  const to = form.value.mode
  const dropped = droppedMessage.value
  // 會拿掉的說明另外寫一句（整句列出），不和其他欄位擠在「一起修改」。
  const alsoChanged = configChangeLines(
    { line_url: saved.line_url, phone: saved.phone, external_url: saved.external_url, message: dropped ? null : saved.message },
    { line_url: form.value.line_url || null, phone: form.value.phone || null, external_url: form.value.external_url || null, message: dropped ? null : form.value.message || null },
  )
  const message = h('div', { class: 'publish-diff' }, [
    h('p', null, `${campusLabel(campusKey)}校官網的「預約參觀」會從「${modeLabel(saved.mode)}」改成「${modeLabel(to)}」，儲存後立即生效。`),
    h('ul', { class: 'switch-impact' }, impactLines(fresh?.impact, to, saved.mode).map((line, index) => h('li', { key: index }, line))),
    dropped ? h('p', null, `官網目前的說明「${dropped}」會一併拿掉。`) : null,
    alsoChanged.length ? h('p', { class: 'hint' }, `一起修改：${alsoChanged.join('；')}`) : null,
  ])
  return confirmOpening(message, to === 'slots' ? fresh : null, '切換預約方式？', {
    confirmButtonText: '切換預約方式',
    cancelButtonText: '先不要',
    type: 'warning',
    customClass: 'publish-confirm',
  })
}

async function save() {
  if (!config.value || selectedReasons.value.length || deadlineInvalid.value || linkInvalid.value || saving.value || loading.value || conflict.value || !isDirty.value) return
  const campusKey = selectedCampus.value
  saving.value = true
  saveError.value = null
  const choice = modeChanged.value ? await confirmModeSwitch(campusKey) : 'confirm'
  if (choice !== 'confirm') {
    saving.value = false
    holidayOpen.value = choice === 'import'
    return
  }
  try {
    const expectedVersion = config.value.version
    applyConfig(await api.patch<BookingConfigOut>(`/admin/booking-config/${campusKey}`, {
      expected_version: expectedVersion,
      mode: form.value.mode,
      line_url: form.value.line_url || null,
      phone: form.value.phone || null,
      external_url: form.value.external_url || null,
      message: form.value.message || null,
      parent_change_deadline_hours: form.value.parent_change_deadline_hours,
    }))
    ElMessage.success(`已更新${campusLabel(campusKey)}校的預約方式，官網立即生效`)
    readiness.value = (await fetchReadiness(campusKey)) ?? readiness.value
  } catch (err) {
    if (err instanceof ApiError) {
      const detail = err.detail as { code?: string; message?: string; reasons?: ModeReason[] } | string
      if (detail !== null && typeof detail === 'object' && detail.code === 'BOOKING_CONFIG_VERSION_CONFLICT') {
        conflict.value = true
        saveError.value = '設定已被其他人更新，你的修改仍保留在此頁。請先查看並載入最新設定，再重新編輯。'
      } else if (detail !== null && typeof detail === 'object' && detail.code === 'BOOKING_MODE_NOT_READY') {
        // 別人剛好改了同意文字或場次：重讀條件，原因也會列在選項下方。
        saveError.value = `還不能使用「${modeLabel(form.value.mode)}」：${(detail.reasons ?? []).map((r) => r.message).join('；') || detail.message}`
        readiness.value = (await fetchReadiness(campusKey)) ?? readiness.value
      } else {
        // 422 的格式錯誤是陣列（連結開頭、字數上限…）：換成中文原因，不是只說「請再試一次」。
        saveError.value = apiErrorMessage(err, '更新失敗，修改仍保留，請再試一次。')
      }
    } else {
      saveError.value = '更新失敗，修改仍保留，請再試一次。'
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="page page--narrow">
    <PageHeader lead="每一校在官網上「預約參觀」按下去會發生什麼事。這裡的設定不經過草稿，儲存後官網立即生效。" />

    <div class="toolbar filter-bar">
      <label class="filter-field"><span>編輯校區</span><CampusSelect :model-value="selectedCampus" :keys="visibleCampusKeys" :disabled="saving || confirmingSwitch || campusStatusBusy" @update:model-value="switchCampus" /></label>
      <span v-if="isDirty" class="dirty-note" role="status">有未儲存的修改</span>
    </div>

    <CampusStatusCard v-if="canActivateCampus && selectedCampus && campusActive === false" :campus-key="selectedCampus" :focus-on-load="statusJustChanged" @status="campusActive = $event" @changed="statusJustChanged = true" @busy="campusStatusBusy = $event" />

    <el-empty v-if="visibleCampusKeys.length === 0" description="你的帳號沒有可管理的校區" />
    <el-alert v-else-if="loadError" type="error" :closable="false" show-icon :title="loadError"><el-button @click="load(selectedCampus)">重新載入</el-button></el-alert>
    <el-skeleton v-else-if="loading" animated :rows="5" />

    <div v-else-if="config" class="panel booking-panel">
      <div class="panel__body">
        <el-alert v-if="saveError" class="inline-error" type="error" :closable="false" show-icon :title="saveError"><el-button v-if="conflict" @click="reloadLatest">載入最新設定</el-button></el-alert>
        <el-form label-position="top" :disabled="saving" :aria-busy="saving" @submit.prevent="save">
          <el-form-item label="預約方式">
            <el-radio-group v-model="form.mode" class="modes">
              <el-radio v-for="m in MODES" :key="m.value" :value="m.value" :disabled="m.disabled" class="modes__item">
                <span class="modes__label">{{ m.label }}<span v-if="m.value === config.mode" class="modes__current">目前使用中</span></span>
                <span class="modes__help">{{ m.help }}</span>
                <span v-if="m.value !== form.mode && dataReasons(m.value).length" class="modes__blocked">
                  不可啟用：{{ dataReasons(m.value).map((r) => r.message).join('；') }}
                </span>
              </el-radio>
            </el-radio-group>
          </el-form-item>

          <el-form-item v-if="form.mode === 'line'" label="LINE 官方帳號連結" required :error="lineUrlError">
            <el-input v-model="form.line_url" placeholder="https://lin.ee/…" inputmode="url" maxlength="500" autocomplete="off" />
            <p v-if="otherProfileLine" class="hint line-mismatch" role="status">和「五校介紹」的 LINE（{{ otherProfileLine }}）不同，官網會同時出現兩個 LINE。請先確認哪一個有人回覆，再把兩處改成同一個。</p>
          </el-form-item>
          <el-form-item v-if="form.mode === 'phone'" label="洽詢電話" required :error="phoneError">
            <el-input v-model="form.phone" placeholder="07-000-0000" inputmode="tel" maxlength="32" autocomplete="off" />
            <p class="hint">和「五校介紹」的參觀專線是同一支時，之後在那邊改號碼並發布，這裡會跟著換；填的是另一支就不會動，要在這裡改。</p>
          </el-form-item>
          <el-form-item v-if="form.mode === 'external'" label="外部預約網址" required :error="externalUrlError">
            <el-input v-model="form.external_url" placeholder="https://…" inputmode="url" maxlength="500" autocomplete="off" />
          </el-form-item>
          <p v-if="form.mode === 'slots'" class="hint booking-email-hint">
            {{ config.parent_email_enabled ? '確認信：已啟用。家長送出後會收到確認信與修改連結。' : '尚未設定寄信，家長只會在畫面上看到修改連結。' }}
            <router-link :to="sessionsPath">設定參觀場次</router-link>
          </p>
          <el-form-item label="家長線上修改期限">
            <div class="deadline">
              <span>參觀前</span>
              <el-input-number v-model="form.parent_change_deadline_hours" :min="1" :max="336" :step="1" step-strictly controls-position="right" aria-label="參觀前幾小時截止" class="deadline__input" />
              <span>小時截止</span>
            </div>
            <p class="hint">參觀前幾小時內，家長不能再線上改場次、修改資料或取消；最晚到{{ parentDeadlineLabel(form.parent_change_deadline_hours || 24) }}，之後頁面會請家長直接聯絡園所。<template v-if="form.mode !== 'slots'">改成其他預約方式後，已排定場次的家長仍照這個期限修改資料或取消，改時間要請家長來電。</template></p>
          </el-form-item>
          <el-form-item :label="form.mode === 'paused' ? '暫停說明' : '顯示給家長的說明（選填）'" :required="form.mode === 'paused'">
            <el-input v-model="form.message" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="500" show-word-limit :placeholder="form.mode === 'paused' ? '例如：暑假期間暫停參觀，9 月起恢復' : '顯示在預約鈕附近的一句提醒'" />
            <p v-if="droppedMessage" class="hint" role="status">原本的說明「{{ droppedMessage }}」是給「{{ modeLabel(config.mode) }}」寫的，不會沿用{{ form.mode === 'paused' ? '，請重新填寫' : '' }}。</p>
          </el-form-item>

          <div class="form-actions" :class="{ 'is-dirty': isDirty }">
            <div class="save-row">
              <el-button type="primary" :loading="saving" :disabled="!isDirty || selectedReasons.length > 0 || deadlineInvalid || linkInvalid || conflict" @click="save">
                儲存並套用到官網
              </el-button>
              <span class="live-note">沒有草稿階段，儲存後官網立即套用{{ modeChanged ? '；切換前會先列出影響範圍' : '' }}{{ formsInProgress ? '；正在官網填預約表的家長送出時，會被請確認一次再送（已填內容保留）' : '' }}。</span>
            </div>
            <div v-if="selectedReasons.length" class="blocked-reasons" role="status">
              <strong>還不能使用「{{ modeLabel(form.mode) }}」：</strong>
              <ul>
                <li v-for="reason in selectedReasonRows" :key="reason.code + reason.message">
                  {{ reason.message }}
                  <router-link v-if="reason.action && 'to' in reason.action" :to="reason.action.to">{{ reason.action.label }} →</router-link>
                  <span v-else-if="reason.action" class="blocked-reasons__note">{{ reason.action.note }}</span>
                </li>
              </ul>
            </div>
            <span v-else-if="deadlineInvalid" class="hint" style="color: var(--el-color-danger)">家長線上異動期限請填 1 到 336 小時</span>
            <span v-if="hiddenLinkError" class="hint" style="color: var(--el-color-danger)" role="status">{{ hiddenLinkError }}</span>
          </div>
        </el-form>
      </div>
    </div>

    <HolidayImportDialog v-if="selectedCampus" v-model="holidayOpen" :campus-keys="visibleCampusKeys" :default-campus="selectedCampus" />

    <!-- 影響整校的動作放在日常設定之後、用分隔線隔開（第四輪：破壞性動作不與主要動作相鄰）。 -->
    <!-- 狀態還在讀時不先擺一個沒有內容的標題與分隔線。 -->
    <section v-if="canActivateCampus && selectedCampus && campusActive !== false" class="campus-zone" :class="{ 'is-loading': campusActive === undefined }" aria-labelledby="campus-zone-title">
      <h2 v-if="campusActive !== undefined" id="campus-zone-title" class="campus-zone__title">分校狀態</h2>
      <CampusStatusCard :campus-key="selectedCampus" :focus-on-load="statusJustChanged" @status="campusActive = $event" @changed="statusJustChanged = true" @busy="campusStatusBusy = $event" />
    </section>
  </div>
</template>

<style scoped>
.booking-email-hint { margin: 0 0 16px; }
.line-mismatch { margin: 4px 0 0; color: var(--el-color-warning-dark-2); overflow-wrap: anywhere; }
.deadline { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.deadline__input { width: 120px; }
.modes {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  width: 100%;
}

.modes__item {
  height: auto;
  margin-right: 0;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  white-space: normal;
}

.modes__item.is-checked {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.modes__item :deep(.el-radio__label) {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 10px;
}

.modes__label {
  font-weight: 500;
  color: var(--ink);
}

.modes__help {
  font-size: var(--text-xs);
  color: var(--ink-3);
  line-height: 1.4;
}

.modes__current {
  margin-left: 8px;
  font-size: var(--text-xs);
  font-weight: 400;
  /* 選中的淺藍底上用深一階的操作色，--el-color-primary 只有 4.4:1。 */
  color: var(--admin-accent-hover);
}

.modes__blocked {
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--el-color-warning-dark-2);
}

.blocked-reasons {
  flex-basis: 100%;
  padding: 10px 12px;
  border: 1px solid var(--el-color-warning-light-5);
  border-radius: 8px;
  background: var(--el-color-warning-light-9);
  font-size: var(--text-sm);
  line-height: 1.6;
  color: var(--ink-2);
}

.blocked-reasons ul {
  margin: 4px 0 0;
  padding-left: 18px;
}

.blocked-reasons a,
.blocked-reasons__note {
  margin-left: 6px;
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}

/* 有修改時儲存列黏在畫面下緣（2026-12-22）：筆電上選完預約方式，儲存鈕還在下一屏，看不出要按。
   .panel 的 overflow: hidden 會自成捲動範圍、黏不住視窗，這張卡改成不裁切。手機的說明有四五行，黏著會占掉半個畫面，照舊接在後面。 */
@media (min-width: 721px) {
  .booking-panel { overflow: visible; }
  .booking-panel :deep(:focus-visible) { scroll-margin-bottom: 96px; }
  .form-actions.is-dirty {
    position: sticky;
    bottom: 0;
    z-index: 5;
    margin: 8px -24px -20px;
    padding: 12px 24px;
    border-top: 1px solid var(--line);
    border-radius: 0 0 var(--radius-lg) var(--radius-lg);
    background: var(--surface);
  }
}

.campus-zone {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--line-strong);
}

.campus-zone.is-loading { margin-top: 0; padding-top: 0; border-top: 0; }

.campus-zone__title {
  margin-bottom: 12px;
  font-size: var(--text-md);
}
@media(max-width:720px) {
  .modes__item { min-height:60px; padding:12px; }
  .modes__help { font-size:var(--text-base); line-height:1.6; }
}
</style>

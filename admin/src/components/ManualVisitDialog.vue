<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { notifyWarning } from '../composables/notify'
import { api, ApiError } from '../api/client'
import { apiErrorCode, apiErrorMessage } from '../api/errors'
import { emailError, normalizePhoneInput } from '../api/visitDetails'
import type { MetaLeadOut, VisitRequestDetailOut, VisitRequestManualCreate, VisitSlotOut } from '../api/types'
import { MANUAL_VISIT_SOURCES, PARTY_SIZE_OPTIONS, VISIT_SOURCE_LABELS, campusLabel, expectedStartStaffOptions, formatSlotWhen, slotStarted } from '../api/labels'
import { rocDate } from '../admissions/academic'
import { BIRTHDAY_PLACEHOLDER, birthdayDisabled, birthdayStart } from '../utils/birthday'
import { questionLabel } from '../utils/metaLeads'
import { staffSlotsRange, taipeiDay } from '../utils/visitSchedule'
import CampusSelect from './CampusSelect.vue'
import DateInput from './DateInput.vue'
import SlotSelect from './visit/SlotSelect.vue'
import { focusField } from '../composables/focusField'
import { usePhoneBookings } from '../composables/usePhoneBookings'
import { useRequestSequence } from '../composables/useRequestSequence'
import { useUnsavedChanges } from '../composables/useUnsavedChanges'

// 人工補登：家長打電話、傳 LINE、直接到園或從外部網站來的參觀需求。
// 一定要選場次（2026-09-30 家長自選場次裁定），送出即「預約正常」。
const props = defineProps<{
  campusKeys: readonly string[]
  defaultCampus?: string
  /** 從月曆某一場補登：場次讀回來就選好這一場（這時已經額滿或停止申請，就照常自己選） */
  defaultSlotId?: string
  /** 結案後重新預約：帶入舊案資料，新案會關聯舊案（跨校需總管理者） */
  relatedFrom?: VisitRequestDetailOut | null
  /** 從「廣告名單」轉成案件：帶入名單資料，送出時一起帶 meta_lead_id，校區鎖在名單所屬那一校 */
  metaLead?: MetaLeadOut | null
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ created: [request: VisitRequestDetailOut] }>()

type ManualSource = VisitRequestManualCreate['source']

// 負責兩校以上、又還沒選定哪一校時留空（2026-12-22）：先帶第一校的話，沒注意就會把家長排進別校。
const multiCampus = computed(() => props.campusKeys.length > 1)

function blank() {
  return {
    campus_key: props.defaultCampus || (multiCampus.value ? '' : props.campusKeys[0] ?? ''),
    source: 'phone' as ManualSource,
    parent_name: '',
    phone: '',
    child_name: '',
    child_birthdate: null as string | null,
    email: '',
    // 參觀人數 1–10；電話裡沒問到可以留空（明細顯示「未填寫」）。
    party_size: null as number | null,
    // 預計入學時間（2026-10-15，選填）：asap、unsure 或「民國學年-學期」；空字串是沒選，送出時換成 null。
    expected_start: '',
    questions: '',
    note: '',
    slot_id: '',
  }
}

const form = reactive(blank())
const slots = ref<VisitSlotOut[]>([])
const slotsLoading = ref(false)
const slotsError = ref(false)
// 快速切校時只採用最後一次讀取：先切走的那一校較晚回來，不能把別校的場次列進選單
// （選了會把家長排進別校的場次）。換校當下先清空，讀到之前選單沒有舊校的場次可選。
// 要宣告在 open 的 immediate watch 之前：對話框載入時已是打開的，watch 當下就會呼叫 loadSlots。
const slotRequests = useRequestSequence()
// 從月曆帶進來、還沒套用的那一場：只在打開後第一次讀到場次時選一次，之後選哪一場都由人決定。
let presetSlot = ''
// 該校有沒有設定寄信（預約設定 parent_email_enabled）；null＝讀不到（例如沒有權限）或還在讀。
const emailEnabled = ref<boolean | null>(null)
const submitting = ref(false)
const error = ref<string | null>(null)
// 打開當下的表單內容（重新預約會先帶入舊案資料）；和它不同就是有輸入，關閉前要先問。
const initial = ref('')
// 同一次補登共用同一把 key：網路逾時重按不會建出兩筆。重開對話框才換新的。
let idempotencyKey = ''

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// 聯絡紀錄的上限（後端 VisitRequestManualCreate.note max_length）。
const NOTE_MAX = 1000

// 廣告名單帶進聯絡紀錄的預填：表單名稱加每一題「題目：回答」（Email 已填進 Email 欄，不重複）。
// 題目結尾的問號先拿掉，不然會寫成「孩子目前幾歲？：3歲」。
// 作答很長時截到聯絡紀錄上限，不然送出會被後端擋下。
function metaLeadNote(lead: MetaLeadOut): string {
  const lines = [`Meta 廣告名單（表單：${lead.form_name ?? '未命名'}）`]
  for (const a of lead.answers) if (a.question !== 'email') lines.push(`${questionLabel(a.question)}：${a.answer}`)
  return lines.join('\n').slice(0, NOTE_MAX)
}

// 校區下拉：從廣告名單補登時只能是名單所屬那一校（後端另擋 META_LEAD_CAMPUS）。
const campusChoices = computed(() => (props.metaLead ? [props.metaLead.campus_key] : props.campusKeys))

// immediate：呼叫端另切 chunk（案件列表、案件頁），載入完成前就打開時，掛上當下 open 已是 true 也要帶入。
watch(open, (value) => {
  if (!value) return
  Object.assign(form, blank())
  const from = props.relatedFrom
  if (from) {
    form.campus_key = from.campus_key
    form.parent_name = from.parent_name
    form.phone = from.phone
    form.child_name = from.child_name ?? ''
    form.child_birthdate = from.child_birthdate ?? null
    form.email = from.email ?? ''
    form.party_size = from.party_size ?? null
    form.expected_start = from.expected_start ?? ''
  }
  const lead = props.metaLead
  if (lead) {
    form.campus_key = lead.campus_key
    form.parent_name = lead.parent_name ?? ''
    form.phone = lead.phone ?? ''
    form.email = lead.answers.find((a) => a.question === 'email')?.answer ?? ''
    form.note = metaLeadNote(lead)
  }
  initial.value = JSON.stringify(form)
  error.value = null
  idempotencyKey = newKey()
  presetSlot = props.defaultSlotId ?? ''
  void loadSlots()
  void loadEmailEnabled()
}, { immediate: true })

watch(() => form.campus_key, () => {
  form.slot_id = ''
  if (open.value) {
    void loadSlots()
    void loadEmailEnabled()
  }
})

async function loadEmailEnabled() {
  const campus = form.campus_key
  emailEnabled.value = null
  if (!campus) return
  try {
    const config = await api.get<{ parent_email_enabled?: boolean }>(`/admin/booking-config/${campus}`)
    if (form.campus_key === campus && typeof config?.parent_email_enabled === 'boolean') emailEnabled.value = config.parent_email_enabled
  } catch {
    emailEnabled.value = null
  }
}

// Email 欄的說明跟著寄信設定走：沒設定時不能說會寄信（DESIGN.md 2026-10-02）。
const emailHelp = computed(() => {
  if (emailEnabled.value === true) return '有填會寄確認信與修改連結給家長。'
  if (emailEnabled.value === false) return '尚未設定寄信。補登後請到案件頁產生家長管理連結，用簡訊或 LINE 交給家長。'
  return '設定寄信後會寄確認信與修改連結；沒設定時請到案件頁產生連結交給家長。'
})

// 選好後在選單下面整行寫出完整場次，選單收起來時被截斷也看得到。
const chosenSlot = computed(() => openSlots.value.find((s) => s.id === form.slot_id) ?? null)
// 預計入學時間的選項依台北今天算；重新預約帶入的舊值不在範圍內也列出來，不會被悄悄換掉。
const startOptions = computed(() => expectedStartStaffOptions(taipeiDay(Date.now()), form.expected_start))
const slotOptionLabel = (slot: VisitSlotOut) => `${formatSlotWhen(slot)}，剩 ${slot.capacity - slot.booked_count} 組`
// 負責兩校以上時，選好的場次與完成的訊息都帶校名。
const campusNote = computed(() => (multiCampus.value && form.campus_key ? `（${campusLabel(form.campus_key)}校）` : ''))

// 內容一改就換 key：改過的表單是新的一次送出，不能被當成重播而撞 409。
watch(form, () => { if (!submitting.value) idempotencyKey = newKey() }, { deep: true })

async function loadSlots() {
  const request = slotRequests.begin()
  slots.value = []
  // 還沒選校區就沒有東西要讀；前一次打開時讀到一半的那次不會再回來收尾，這裡要一起放掉。
  slotsLoading.value = Boolean(form.campus_key)
  slotsError.value = false
  if (!form.campus_key) return
  try {
    const params = new URLSearchParams({ campus_key: form.campus_key, ...staffSlotsRange() })
    const loaded = await api.get<VisitSlotOut[]>(`/admin/slots?${params}`)
    if (!slotRequests.isCurrent(request)) return
    slots.value = loaded
    // 剛才選的那一場已經額滿或停了（送出被擋下後重讀）：清掉重選，不然再按一次還是同樣的錯誤。
    if (form.slot_id && !openSlots.value.some((s) => s.id === form.slot_id)) form.slot_id = ''
    if (presetSlot && !form.slot_id && openSlots.value.some((s) => s.id === presetSlot)) {
      // 帶進來的不算使用者改過：關掉時不必再問要不要放棄。
      const untouched = !dirty.value
      form.slot_id = presetSlot
      if (untouched) initial.value = JSON.stringify(form)
    }
    presetSlot = ''
  } catch {
    if (!slotRequests.isCurrent(request)) return
    slots.value = []
    slotsError.value = true
  } finally {
    if (slotRequests.isCurrent(request)) slotsLoading.value = false
  }
}

// 和案件明細同一個規則：已經開始的場次不能再排人（後端也會拒絕），名額滿或關閉的也不列。
const openSlots = computed(() => slots.value.filter((s) => !s.closed && s.booked_count < s.capacity && !slotStarted(s)))
// 和「修改家長資料」、後端去掉同一組空白與連字號：從聊天軟體貼來的特殊連字號也收（2026-12-24）。
const phoneDigits = computed(() => normalizePhoneInput(form.phone))
const phoneValid = computed(() => /^09\d{8}$/.test(phoneDigits.value))
// Email 選填，有打才檢查（同「修改家長資料」）；打錯先寫在欄位下面，不等後端擋。
const emailProblem = computed(() => (form.email.trim() ? emailError(form.email.trim()) : ''))
// 同一支手機已經有預約：先寫出來；選到同一場時送出前再問一次，不擋。
const phoneBookings = usePhoneBookings(computed(() => (open.value && phoneValid.value ? phoneDigits.value : '')))
const bookedWho = (booking: VisitRequestDetailOut) => [multiCampus.value ? `${campusLabel(booking.campus_key)}校` : '', booking.parent_name].filter(Boolean).join('・')
const bookedSameSlot = computed(() => phoneBookings.value.find((booking) => booking.slot_id === form.slot_id))
const canSubmit = computed(
  () => Boolean(form.campus_key && form.parent_name.trim() && phoneValid.value && form.slot_id && !emailProblem.value),
)

// 送出鈕停用時說清楚還差什麼。2026-10-02 起補登不用勾選「已向家長說明並取得同意」。
const missing = computed(() => {
  const empty = [
    form.campus_key ? '' : '校區',
    form.parent_name.trim() ? '' : '家長稱呼',
    phoneDigits.value ? '' : '手機',
    form.slot_id ? '' : '參觀場次',
  ].filter(Boolean)
  return [
    empty.length ? `還沒填${empty.join('、')}` : '',
    phoneDigits.value && !phoneValid.value ? '手機號碼格式不對' : '',
    emailProblem.value ? 'Email 格式不對' : '',
  ].filter(Boolean).join('；')
})

const dirty = computed(() => open.value && JSON.stringify(form) !== initial.value)
// 按瀏覽器返回鍵、登入逾時也不能讓填到一半的內容不見（2026-12-24）：離頁先問，401 留在原頁等本人重新登入。
// 關掉之後（open 為 false）就不算，自己的「放棄填寫」問過不會再問一次。
useUnsavedChanges(dirty, computed(() => open.value && submitting.value))

// 邊講電話邊填，誤按 Esc、右上角 X 或「取消」不能讓整筆消失；送出中不能關。
async function beforeClose(done: () => void) {
  if (submitting.value) return
  if (!dirty.value) {
    done()
    return
  }
  try {
    await ElMessageBox.confirm('已經填的內容會清掉，下次打開要重新填。', props.relatedFrom ? '放棄這次重新預約？' : '放棄這筆補登？', {
      confirmButtonText: '放棄填寫',
      cancelButtonText: '先不要',
      type: 'warning',
      confirmButtonClass: 'el-button--danger',
      autofocus: false,
    })
  } catch {
    return
  }
  done()
}

function requestClose() {
  void beforeClose(() => { open.value = false })
}
// 去看已經有的那筆預約：這張表單就不填了，有打字照樣先問。
function leaveFor(navigate: () => unknown) {
  void beforeClose(() => {
    open.value = false
    void navigate()
  })
}

// 打開後游標停在第一個還沒填的必填欄位；重新預約、廣告名單已經帶入家長資料，就停在場次。
const parentInput = ref<{ focus: () => void } | null>(null)
const slotSelect = ref<{ focus: () => void } | null>(null)
const campusField = ref<HTMLElement | null>(null)
function focusFirst() {
  if (!form.campus_key) focusField(campusField.value?.querySelector('input'))
  else focusField(form.parent_name ? slotSelect.value : parentInput.value)
}

const META_LEAD_ERRORS: Record<string, string> = {
  META_LEAD_STATUS: '這筆廣告名單已經轉成案件了，請重新整理廣告名單',
  META_LEAD_CAMPUS: '這筆廣告名單不是這一校的，請在名單所屬的校區補登',
}

// 同一支手機、同一場已經有一筆：多半是重複補登，但也可能是另一個孩子，問過再送。
async function confirmSameSlot(booking: VisitRequestDetailOut): Promise<boolean> {
  try {
    await ElMessageBox.confirm(`${booking.parent_name}已經用這支手機約了這一場。再補登一筆會多佔一組名額。`, '還要再補登一筆？', {
      confirmButtonText: '仍要補登', cancelButtonText: '先不要', type: 'warning', closeOnClickModal: false,
    })
    return true
  } catch {
    return false
  }
}

async function submit() {
  if (!form.slot_id) {
    notifyWarning('請選擇參觀場次')
    return
  }
  if (!canSubmit.value || submitting.value) return
  if (bookedSameSlot.value && !(await confirmSameSlot(bookedSameSlot.value))) return
  submitting.value = true
  error.value = null
  const body: VisitRequestManualCreate = {
    campus_key: form.campus_key,
    source: form.source,
    parent_name: form.parent_name.trim(),
    phone: phoneDigits.value,
    child_name: form.child_name.trim() || null,
    child_birthdate: form.child_birthdate || null,
    email: form.email.trim() || null,
    // 家長自選場次之後不再問方便接電話時段（DESIGN.md 2026-09-30）；欄位仍在 API 上，一律不送值。
    preferred_time: null,
    party_size: form.party_size,
    expected_start: form.expected_start || null,
    questions: form.questions.trim() || null,
    note: form.note.trim() || null,
    slot_id: form.slot_id,
    // 2026-10-02 起補登不用勾選同意，明確送 false（案件明細寫「補登不需勾選同意」）。
    consent_given: false,
    related_request_id: props.relatedFrom?.id ?? null,
    ...(props.metaLead ? { meta_lead_id: props.metaLead.id } : {}),
  }
  try {
    const created = await api.post<VisitRequestDetailOut>('/admin/visit-requests', body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
    ElMessage.success(`已補登，參觀時間 ${formatSlotWhen(created.slot)}${campusNote.value}`)
    open.value = false
    emit('created', created)
  } catch (err) {
    error.value = apiErrorMessage(err, META_LEAD_ERRORS[apiErrorCode(err) ?? ''] ?? '補登失敗，請稍後再試')
    if (err instanceof ApiError && err.status === 409) void loadSlots()
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <!-- dialog-fit（style.css）：內容區自己捲動、送出列固定在對話框下緣，欄位再多也不用捲到最底才找得到。 -->
  <el-dialog
    v-model="open"
    class="manual-dialog dialog-fit"
    :title="relatedFrom ? '重新預約（另建新案）' : metaLead ? '廣告名單轉成參觀案件' : '補登參觀案件'"
    width="min(560px, calc(100vw - 32px))"
    top="5vh"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="beforeClose"
    destroy-on-close
    @opened="focusFirst"
  >
    <p class="hint manual__lead">{{ relatedFrom ? '舊案保持結案，新案會記下是從哪一筆重新預約。換到別校需要總管理者。' : metaLead ? '已帶入家長在 Meta 表單填的資料，選好參觀場次就能建立案件。建立後這筆名單會移到「已轉案件」，個資改在案件裡看。' : '家長打電話、傳 LINE 或直接到園詢問時，在這裡登錄，之後就跟官網送來的案件一起追蹤。' }}</p>

    <el-alert v-if="error" type="error" :closable="false" show-icon :title="error" class="manual__alert" />

    <el-form label-position="top" :disabled="submitting" @submit.prevent="submit">
      <el-form-item v-if="multiCampus" label="校區" required>
        <div ref="campusField" class="manual__campus"><CampusSelect v-model="form.campus_key" :keys="campusChoices" /></div>
      </el-form-item>
      <el-form-item label="家長從哪裡聯絡" required>
        <el-radio-group v-model="form.source" class="manual__sources">
          <el-radio-button v-for="s in MANUAL_VISIT_SOURCES" :key="s" :value="s">{{ VISIT_SOURCE_LABELS[s] }}</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <div class="manual__row">
        <el-form-item label="家長稱呼" required>
          <el-input ref="parentInput" v-model="form.parent_name" maxlength="64" placeholder="例如：王媽媽" />
        </el-form-item>
        <el-form-item label="手機" required :error="form.phone && !phoneValid ? '請輸入 09 開頭的 10 碼手機' : ''">
          <el-input v-model="form.phone" inputmode="tel" placeholder="0912345678" />
        </el-form-item>
        <!-- 報讀區一直留在頁面上，提示出現時才會念出來。 -->
        <div class="manual__booked" role="status">
          <el-alert v-for="booking in phoneBookings" :key="booking.id" type="warning" show-icon :closable="false">
            <template #title>
              這支手機已經預約 {{ formatSlotWhen(booking.slot) }}（{{ bookedWho(booking) }}）
              <router-link v-slot="{ href, navigate }" custom :to="`/visit-requests/${booking.id}`"><a :href="href" @click.exact.prevent="leaveFor(navigate)">看這筆預約</a></router-link>
            </template>
          </el-alert>
        </div>
      </div>

      <!-- 當場談好時間是送出前最重要的決定，排在必填欄位後面，選填的孩子資料再往下。 -->
      <el-form-item label="參觀場次" required>
        <SlotSelect ref="slotSelect" v-model="form.slot_id" :slots="openSlots" :all="slots" :loading="slotsLoading" :disabled="!form.campus_key" placeholder="選擇場次" label="參觀場次" />
        <span v-if="!form.campus_key" class="field-help">先選校區，再選那一校的場次。</span>
        <span v-else-if="slotsError" class="field-help">
          讀不到這個校區的場次。<el-button link type="primary" @click="loadSlots">重新讀取</el-button>
        </span>
        <span v-else-if="!slotsLoading && openSlots.length === 0" class="field-help">開放預約的期間內沒有可以排入的場次，請先到「參觀場次」開放場次。</span>
        <span v-else-if="chosenSlot" class="field-help">已選：{{ slotOptionLabel(chosenSlot) }}{{ campusNote }}。送出後案件直接成為「預約正常」。</span>
        <span v-else class="field-help">送出後案件直接成為「預約正常」。</span>
      </el-form-item>

      <div class="manual__row">
        <el-form-item label="孩子姓名">
          <el-input v-model="form.child_name" maxlength="64" />
        </el-form-item>
        <el-form-item label="孩子生日">
          <DateInput v-model="form.child_birthdate" :disabled-date="birthdayDisabled" :default-value="birthdayStart()" :placeholder="BIRTHDAY_PLACEHOLDER" />
          <span v-if="form.child_birthdate" class="field-help num">民國：{{ rocDate(form.child_birthdate) }}</span>
        </el-form-item>
      </div>

      <div class="manual__row">
        <el-form-item label="Email" :error="emailProblem">
          <el-input v-model="form.email" type="email" maxlength="254" />
          <span class="field-help">{{ emailHelp }}</span>
        </el-form-item>
        <el-form-item label="參觀人數">
          <el-select v-model="form.party_size" clearable placeholder="選填，含大人與孩子" style="width: 100%">
            <el-option v-for="size in PARTY_SIZE_OPTIONS" :key="size" :label="`${size} 位`" :value="size" />
          </el-select>
        </el-form-item>
      </div>

      <el-form-item label="預計入學時間">
        <el-select v-model="form.expected_start" clearable value-on-clear="" placeholder="選填，家長預計什麼時候入學" style="width: 100%">
          <el-option v-for="option in startOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </el-form-item>

      <el-form-item label="家長想了解的事">
        <el-input v-model="form.questions" type="textarea" maxlength="500" show-word-limit :autosize="{ minRows: 2, maxRows: 5 }" />
      </el-form-item>

      <el-form-item label="聯絡紀錄" class="manual__last">
        <el-input v-model="form.note" type="textarea" maxlength="1000" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="例如：家長來電，希望週六上午參觀" />
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="manual__footer">
        <div class="manual__submit">
          <p class="manual__missing" aria-live="polite">{{ missing ? `還不能送出：${missing}` : '' }}</p>
          <div class="manual__buttons">
            <el-button :disabled="submitting" @click="requestClose">取消</el-button>
            <el-button type="primary" :loading="submitting" :disabled="!canSubmit" @click="submit">
              補登案件
            </el-button>
          </div>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.manual__lead { margin: 0 0 16px; }
.manual__alert { margin-bottom: 16px; }
.manual__row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 16px; }
.manual__last { margin-bottom: 0; }
.manual__campus { width: 100%; }
/* 接在手機欄下面，整列寬：一行就寫得完哪一天、哪一位。 */
.manual__booked { grid-column: 1 / -1; display: grid; gap: 8px; }
.manual__booked:not(:empty) { margin: -8px 0 20px; }
.manual__footer { display: grid; gap: 10px; width: 100%; text-align: left; }
.manual__submit { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 12px; }
.manual__missing { flex: 1 1 200px; margin: 0; color: var(--ink-3); font-size: var(--text-sm); line-height: 1.5; text-wrap: pretty; }
/* 沒有要說的時候不占寬度，但仍留在頁面上：報讀區被 display: none 拿掉後再出現，報讀軟體常常不念。 */
.manual__missing:empty { flex-basis: 0; }
.manual__buttons { display: flex; gap: 8px; margin-left: auto; }
.manual__buttons .el-button + .el-button { margin-left: 0; }
@media (max-width: 560px) {
  .manual__row { grid-template-columns: minmax(0, 1fr); }
  /* 四個來源在窄螢幕排成兩欄，每顆都有完整框線，不會斷成殘缺的分段按鈕。Element Plus 用
     outline 畫分段框線，畫在按鈕外側會被對話框的捲動區切掉，這裡改回 border 畫在內側。 */
  .manual__sources { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; width: 100%; }
  .manual__sources :deep(.el-radio-button__inner) { width: 100%; justify-content: center; border: var(--el-border); outline: none; border-radius: var(--radius); }
  .manual__sources :deep(.el-radio-button.is-active .el-radio-button__inner) { box-shadow: none; }
  .manual__sources :deep(.el-radio-button__original-radio:focus-visible + .el-radio-button__inner) { outline: 2px solid var(--el-color-primary); outline-offset: -4px; }
}
@media (max-width: 720px) {
  .manual__missing { font-size: var(--text-base); }
}
</style>

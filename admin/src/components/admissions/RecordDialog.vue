<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox, type InputInstance } from 'element-plus'
import { notifyWarning } from '../../composables/notify'
import { createRecord, getRecord, updateRecord } from '../../api/admissions'
import { ApiError } from '../../api/client'
import { apiErrorCode, apiErrorMessage, isVersionConflict } from '../../api/errors'
import type { AdmissionsOptions, RecruitmentVisit, RecruitmentVisitCreate, RecruitmentVisitUpdate } from '../../api/types'
import { afterToday, currentTerm, gradeForBirthday, outsideRocRange, rocDate, rocMonth, schoolYearOptions, taipeiToday, termLabel } from '../../admissions/academic'
import {
  ANONYMIZED_CONFLICT_TEXT, GRADES, NO_DEPOSIT_REASONS, SEMESTER_LABELS, WITHDRAW_REASON_CATEGORIES, stageMeta, type Grade, type WithdrawReasonCategory,
} from '../../admissions/constants'
import { joinTourGuides, splitTourGuides, TOUR_GUIDE_MAX_LENGTH, TOUR_GUIDE_SEPARATOR } from '../../admissions/tourGuides'
import { sourceCategoryOptions } from '../../admissions/sourceCategories'
import type { Semester } from '../../admissions/useAdmissionsFilters'
import { focusField } from '../../composables/focusField'
import { useUnsavedChanges } from '../../composables/useUnsavedChanges'
import { BIRTHDAY_PLACEHOLDER, birthdayStart, visitBirthdayDisabled } from '../../utils/birthday'
import DateInput from '../DateInput.vue'

// 訪視表單（園務 RecruitmentRecordDialog，分區同園務：基本資料、聯絡與來源、預繳狀態、備註）。
// 官網第一版不放來源分類、帶參觀老師、娃娃車、地址分析同意（本檔調整第 10 條）；2026-10-05 照園方紙本
// 放回前三個（帶參觀老師只打名字、不選帳號），另加英文名字、父母職業（官網延伸，園務沒有）。
// 預繳、註冊、退出只能走狀態轉換（園務 stateLocked）；這些欄位一律不送，後端 extra="forbid"。
// 生日只有新增時必填：預約到場自動建立的訪視可能沒有生日，編輯時不擋（本檔調整第 17 條）。
// 標記已到場後接著打開時（2026-10-06，useArrivalAdmissionsForm）：lead 在表單上方寫出已到場，取消鈕改成「之後再填」。
// 2026-10-06 使用者裁定（和園務分歧）：四區一律展開、不摺疊；入學學期排在生日旁（適讀班級由兩者算出），
// 聯絡人與電話歸到「聯絡與來源」；帶參觀老師可以多位（tourGuides.ts）；介紹者改叫「家長介紹」。
const props = withDefaults(defineProps<{
  mode: 'add' | 'edit'
  campusKey: string
  record?: RecruitmentVisit | null
  options?: AdmissionsOptions | null
  lead?: string
  cancelText?: string
  /** 打開這張表單的頁面目前只看哪個入學學期；沒給就是不分。 */
  scope?: { schoolYear: number | null; semester: Semester | null } | null
}>(), { record: null, options: null, lead: '', cancelText: '取消', scope: null })
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [visit: RecruitmentVisit]; stale: []; 'view-term': [term: { schoolYear: number; semester: Semester | null }] }>()

// 年級與未預繳原因用列舉型別：後端 schema 若是 Literal，產生的 TS 型別就是字面值聯集。
type NoDepositReason = (typeof NO_DEPOSIT_REASONS)[number]
type SourceCategory = NonNullable<RecruitmentVisit['source_category']>

interface FormState {
  child_name: string
  english_name: string
  birthday: string | null
  contact_name: string
  phone: string
  visit_date: string | null
  tour_guides: string[]
  target_school_year: number | null
  target_semester: Semester | null
  rides_bus: boolean
  grade: Grade | null
  address: string
  father_occupation: string
  mother_occupation: string
  source_category: SourceCategory | null
  source: string
  referrer: string
  deposit_collector: string
  transfer_term: boolean
  no_deposit_reason: NoDepositReason | null
  no_deposit_reason_detail: string
  withdraw_reason_category: WithdrawReasonCategory | null
  notes: string
  parent_response: string
}

function blank(term?: { year: number | null; semester: Semester | null }): FormState {
  const now = currentTerm()
  return {
    child_name: '', english_name: '', birthday: null, contact_name: '', phone: '',
    // 園務：參觀日期預設今天（九成是當天登記）；入學學期預設當前學期，可改。
    visit_date: taipeiToday(), tour_guides: [],
    target_school_year: term ? term.year : now.schoolYear,
    target_semester: term ? term.semester : now.semester,
    rides_bus: false, grade: null, address: '', father_occupation: '', mother_occupation: '', source_category: null,
    source: '', referrer: '', deposit_collector: '', transfer_term: false,
    no_deposit_reason: null, no_deposit_reason_detail: '', withdraw_reason_category: null, notes: '', parent_response: '',
  }
}

function fromRecord(record: RecruitmentVisit): FormState {
  return {
    child_name: record.child_name,
    english_name: record.english_name ?? '',
    birthday: record.birthday ?? null,
    contact_name: record.contact_name ?? '',
    phone: record.phone ?? '',
    visit_date: record.visit_date,
    tour_guides: splitTourGuides(record.tour_guide_name),
    target_school_year: record.target_school_year ?? null,
    target_semester: record.target_semester === 1 || record.target_semester === 2 ? record.target_semester : null,
    rides_bus: record.rides_bus,
    grade: (record.grade as Grade | null | undefined) ?? null,
    address: record.address ?? '',
    father_occupation: record.father_occupation ?? '',
    mother_occupation: record.mother_occupation ?? '',
    source_category: record.source_category ?? null,
    source: record.source ?? '',
    referrer: record.referrer ?? '',
    deposit_collector: record.deposit_collector ?? '',
    transfer_term: record.transfer_term,
    no_deposit_reason: (record.no_deposit_reason as NoDepositReason | null | undefined) ?? null,
    no_deposit_reason_detail: record.no_deposit_reason_detail ?? '',
    withdraw_reason_category: (record.withdraw_reason_category as WithdrawReasonCategory | null | undefined) ?? null,
    notes: record.notes ?? '',
    parent_response: record.parent_response ?? '',
  }
}

const form = reactive<FormState>(blank())
const current = ref<RecruitmentVisit | null>(null)
const initial = ref('')
const autoGrade = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)
const childInput = ref<InputInstance>()

// 同一張新增表單共用同一把 key：已存好但回應遺失時重按儲存，後端回原本那筆、不多建一筆（同 ManualVisitDialog）。
let idempotencyKey = ''

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function reset(state: FormState) {
  Object.assign(form, state)
  initial.value = JSON.stringify(form)
  autoGrade.value = false
  error.value = null
}

// immediate：呼叫端可以等到要打開時才掛上（另切 chunk 的總覽），掛上時 open 已經是 true 也要帶入。
watch(open, (value) => {
  if (!value) return
  current.value = props.mode === 'edit' ? (props.record ?? null) : null
  reset(current.value ? fromRecord(current.value) : blank())
  idempotencyKey = newKey()
}, { immediate: true })

// 內容一改就換 key：改過的表單是另一次送出，不能被當成重送而撞 409。
watch(form, () => { if (!submitting.value) idempotencyKey = newKey() }, { deep: true })

// 新增時游標直接停在幼生姓名（多半邊講電話邊填）；編輯時不搶焦點。
function focusChild() {
  if (props.mode === 'add') void nextTick(() => focusField(childInput.value))
}

const hasDeposit = computed(() => Boolean(current.value?.has_deposit))
const defaultYear = currentTerm().schoolYear
// 園務表單的學年選項：今年 +3、+2、+1、今年、−1；編輯舊資料時把它原本的學年也放進來。
const yearChoices = computed(() => {
  const years = schoolYearOptions(defaultYear, [3, 2, 1, 0, -1])
  const own = form.target_school_year
  return own && !years.includes(own) ? [...years, own].sort((a, b) => b - a) : years
})

// 已註冊、保留座位的入學學期不能在表單裡改（2026-10-06 後端回 409 RECRUITMENT_ENROLLED_TERM_LOCKED／
// RECRUITMENT_SEAT_TERM_LOCKED）：要改得走取消註冊或保留座位調整，才會留下紀錄、座位也對得上。
// 已註冊又沒有保留年級時，適讀班級就是註冊的年級，一起鎖。
const termLock = computed<'enrolled' | 'seat' | null>(() => {
  const record = current.value
  if (props.mode !== 'edit' || !record) return null
  if (record.stage === 'enrolled') return 'enrolled'
  return record.provisional_grade ? 'seat' : null
})
const gradeLocked = computed(() => termLock.value === 'enrolled' && !current.value?.provisional_grade)
const TERM_LOCK_HELP = { enrolled: '已註冊，要改入學學期請先取消註冊。', seat: '已保留座位，要改學期請用保留座位調整。' } as const
// 家長預約時選了明年入學，帶進來就是明年：這時還寫「預設當前學期」，會被當成帶錯而改回今年。
const termHelp = computed(() => {
  if (termLock.value) return TERM_LOCK_HELP[termLock.value]
  const now = currentTerm()
  const differs = form.target_school_year !== now.schoolYear || form.target_semester !== now.semester
  return differs && current.value?.has_visit_request ? '和當前學期不同，家長預約時選的就不用改。' : '預設當前學期，可改。'
})

// 生日 × 入學學年自動判定適讀班級：只在班級空著、或上次是自動帶入時覆寫（園務 :405-422）。
// 班級鎖住時不動它（送出會被後端擋下）。
function autoFillGrade() {
  if (gradeLocked.value) return
  const grade = gradeForBirthday(form.birthday, form.target_school_year)
  if (!grade) return
  if (!form.grade || autoGrade.value) {
    form.grade = grade
    autoGrade.value = true
  }
}
function setBirthday(value: string | null | undefined) {
  form.birthday = value || null
  autoFillGrade()
}
function setYear(value: number | null | undefined) {
  form.target_school_year = value ?? null
  autoFillGrade()
}
function onGradeChange() {
  autoGrade.value = false
}

const visitDateHint = computed(() => (form.visit_date ? `民國：${rocDate(form.visit_date)}（月份：${rocMonth(form.visit_date)}）` : ''))
const birthdayHint = computed(() => (form.birthday ? `民國：${rocDate(form.birthday)}` : ''))

const missing = computed(() => [
  form.child_name.trim() ? '' : '幼生姓名',
  props.mode === 'add' && !form.birthday ? '生日' : '',
  form.visit_date ? '' : '參觀日期',
  form.target_school_year && form.target_semester ? '' : '入學學期',
].filter(Boolean))

// 帶參觀老師：標籤式多選，可直接打新名字；一次打好幾位（用「、」或逗號隔開）也拆成各自的標籤。
// 建議清單是本校填過的老師（後端已逐位拆開），再補上這筆已有、但不在清單裡的名字。
function setTourGuides(value: string[] | undefined) {
  form.tour_guides = splitTourGuides((value ?? []).join(TOUR_GUIDE_SEPARATOR))
}
const tourGuideChoices = computed(() => [
  ...(props.options?.tour_guides ?? []),
  ...form.tour_guides.filter((name) => !props.options?.tour_guides.includes(name)),
])
const tourGuidesTooLong = computed(() => (joinTourGuides(form.tour_guides)?.length ?? 0) > TOUR_GUIDE_MAX_LENGTH)

// 頁尾「還不能儲存」：缺必填，或帶參觀老師串起來超過欄位上限。
const blockers = computed(() => [
  missing.value.length ? `還沒填${missing.value.join('、')}` : '',
  tourGuidesTooLong.value ? `帶參觀老師合計超過 ${TOUR_GUIDE_MAX_LENGTH} 字` : '',
].filter(Boolean))

const sourceCategories = computed(() => sourceCategoryOptions([current.value?.source_category, form.source_category], props.options?.source_categories))
// 原因說明跟著未預繳原因出現；以前填過說明的照常顯示，才不會藏住舊資料。
const showReasonDetail = computed(() => Boolean(form.no_deposit_reason || form.no_deposit_reason_detail.trim()))
const stage = computed(() => stageMeta(current.value ?? { stage: 'visited' }))

const text = (value: string) => value.trim() || null

// 新增與編輯共用的欄位（不含狀態欄位）；編輯時拿原值也跑一次，比對出真的改過的欄位。
function payload(state: FormState) {
  return {
    child_name: state.child_name.trim(),
    english_name: text(state.english_name),
    birthday: state.birthday,
    contact_name: text(state.contact_name),
    phone: text(state.phone),
    visit_date: state.visit_date ?? '',
    tour_guide_name: joinTourGuides(state.tour_guides),
    target_school_year: state.target_school_year,
    target_semester: state.target_semester,
    rides_bus: state.rides_bus,
    grade: state.grade,
    address: text(state.address),
    father_occupation: text(state.father_occupation),
    mother_occupation: text(state.mother_occupation),
    source_category: state.source_category || null,
    source: text(state.source),
    referrer: text(state.referrer),
    transfer_term: state.transfer_term,
    no_deposit_reason: state.no_deposit_reason || null,
    no_deposit_reason_detail: text(state.no_deposit_reason_detail),
    notes: text(state.notes),
    parent_response: text(state.parent_response),
  }
}

function changes(record: RecruitmentVisit): Record<string, unknown> {
  const before: Record<string, unknown> = { ...payload(fromRecord(record)) }
  const after: Record<string, unknown> = { ...payload(form) }
  // 收預繳人員只在已預繳時可改；未預繳原因只在未預繳時顯示，已預繳就不動它。
  if (record.has_deposit) {
    before.deposit_collector = record.deposit_collector ?? null
    after.deposit_collector = text(form.deposit_collector)
    delete before.no_deposit_reason
    delete before.no_deposit_reason_detail
    delete after.no_deposit_reason
    delete after.no_deposit_reason_detail
  }
  // 退出原因分類只在已退出時能改（2026-10-15 規格 W7），不放進 payload()：新增訪視不收這欄。
  if (record.stage === 'withdrawn') {
    before.withdraw_reason_category = record.withdraw_reason_category ?? null
    after.withdraw_reason_category = form.withdraw_reason_category
  }
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => (before[key] ?? null) !== (value ?? null)))
}

// 這一頁多半只看一個入學學期（頁首的條件），存到別的學期的不會出現在清單裡：提示寫出姓名與學期，
// 並帶一個連結過去，才不會以為沒存到又建一次（2026-12-22）。
const savedText = (action: '新增' | '更新', record: RecruitmentVisit) =>
  `已${action} ${record.child_name}（入學 ${termLabel(record.target_school_year, record.target_semester)}）`
// 換到別的分頁時這個元件就卸載了，連結按了不會有反應：跟著收掉。
let linkToast: { close: () => void } | null = null
onBeforeUnmount(() => linkToast?.close())

function announceSaved(action: '新增' | '更新', record: RecruitmentVisit) {
  const { target_school_year: schoolYear, target_semester: semester } = record
  const text = savedText(action, record)
  const scope = props.scope
  const listed = !scope || ((scope.schoolYear === null || scope.schoolYear === schoolYear) && (scope.semester === null || scope.semester === semester))
  if (listed || !schoolYear) {
    ElMessage.success(text)
    return
  }
  const term = { schoolYear, semester: scope.semester === null ? null : semester as Semester }
  const toast = linkToast = ElMessage.success({
    message: h('span', [`${text}　`, h('a', {
      class: 'record-dialog-go',
      href: '#',
      onClick: (event: Event) => {
        event.preventDefault()
        toast.close()
        emit('view-term', term)
      },
    }, `改看 ${termLabel(term.schoolYear, term.semester)}`)]),
    duration: 6000,
  })
}

async function save(next = false) {
  if (blockers.value.length || submitting.value) return
  submitting.value = true
  error.value = null
  try {
    if (props.mode === 'add') {
      // missing 已擋下空值，這裡收窄型別（新增時這三欄必填，schema 可能不接受 null）。
      const body: RecruitmentVisitCreate = {
        ...payload(form), birthday: form.birthday!, target_school_year: form.target_school_year!, target_semester: form.target_semester!,
      }
      const created = await createRecord(props.campusKey, body, idempotencyKey)
      // 存好了：下一筆（儲存並新增下一筆）是新的送出。
      idempotencyKey = newKey()
      emit('saved', created)
      if (next) {
        // 儲存並新增下一筆：不關窗，換空白表單，沿用上一筆的入學學年學期（園務 FunnelAddVisit）。
        ElMessage.success(`${savedText('新增', created)}，可以繼續新增下一筆`)
        reset(blank({ year: form.target_school_year, semester: form.target_semester }))
        focusChild()
      } else {
        open.value = false
        announceSaved('新增', created)
      }
      return
    }
    const record = current.value
    if (!record) return
    const changed = changes(record)
    if (Object.keys(changed).length === 0) {
      open.value = false
      return
    }
    // 只送改過的欄位：後端以 model_fields_set 區分「沒送」與「清空」。
    const body = { ...changed, expected_version: record.version } as RecruitmentVisitUpdate
    const updated = await updateRecord(record.id, body)
    if ('target_school_year' in changed || 'target_semester' in changed) announceSaved('更新', updated)
    else ElMessage.success('更新成功')
    open.value = false
    emit('saved', updated)
  } catch (err) {
    if (props.mode === 'edit' && apiErrorCode(err) === 'RECRUITMENT_VISIT_ANONYMIZED') {
      // 已依保存政策匿名化：不能再改。關閉表單並通知列表重讀。
      notifyWarning(ANONYMIZED_CONFLICT_TEXT)
      emit('stale')
      open.value = false
    } else if (props.mode === 'edit' && err instanceof ApiError && err.status === 404) {
      // 別人剛把這筆刪掉：不顯示錯誤，關閉表單並通知列表重讀。
      notifyWarning('這筆招生訪視已被刪除，已重新載入')
      emit('stale')
      open.value = false
    } else if (isVersionConflict(err) && current.value) {
      notifyWarning('這筆招生訪視剛被其他人修改，已載入最新的內容；你的修改沒有儲存，請確認後再改')
      emit('stale')
      try {
        current.value = await getRecord(current.value.id)
        reset(fromRecord(current.value))
      } catch {
        open.value = false
      }
    } else {
      error.value = apiErrorMessage(err, '儲存失敗')
    }
  } finally {
    submitting.value = false
  }
}

const dirty = computed(() => open.value && JSON.stringify(form) !== initial.value)
// 返回鍵、登入逾時也先問或留在原頁（同 ManualVisitDialog，2026-12-24）。
useUnsavedChanges(dirty, computed(() => open.value && submitting.value))

// 邊講電話邊填，誤按 Esc、右上角 X 或「取消」不能讓整筆消失；送出中不能關（同 ManualVisitDialog）。
async function beforeClose(done: () => void) {
  if (submitting.value) return
  if (!dirty.value) {
    done()
    return
  }
  try {
    await ElMessageBox.confirm('已經填的內容會清掉。', props.mode === 'add' ? '放棄這筆訪視紀錄？' : '放棄這次修改？', {
      confirmButtonText: '放棄填寫',
      cancelButtonText: '先不要',
      type: 'warning',
    })
  } catch {
    return
  }
  done()
}

function requestClose() {
  void beforeClose(() => {
    open.value = false
  })
}

function disableVisitDate(date: Date): boolean {
  return outsideRocRange(date) || afterToday(date)
}

function suggest(list: readonly string[] | undefined) {
  return (query: string, callback: (items: { value: string }[]) => void) => {
    const keyword = query.trim()
    callback((list ?? []).filter((item) => !keyword || item.includes(keyword)).map((value) => ({ value })))
  }
}
</script>

<template>
  <el-dialog
    v-model="open"
    class="record-dialog dialog-fit"
    width="min(680px, calc(100vw - 32px))"
    top="5vh"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="beforeClose"
    destroy-on-close
    @opened="focusChild"
  >
    <!-- 標題接上 el-dialog 的 titleId：對話框的 aria-labelledby 指向它，才有無障礙名稱。 -->
    <template #header="{ titleId }">
      <div class="record-dialog__head">
        <h2 :id="titleId" class="record-dialog__title">{{ mode === 'add' ? '新增訪視紀錄' : '編輯訪視紀錄' }}</h2>
        <!-- 序號由後端依同校同月份配號，不是輸入欄（園務同樣只顯示）。 -->
        <span class="record-dialog__seq">{{ mode === 'add' ? '存檔後自動編號' : `序號 ${current?.seq_no || '—'}` }}</span>
      </div>
    </template>

    <p v-if="lead" class="record-dialog__context">{{ lead }}</p>
    <p class="hint record-dialog__lead">* 為必填，其餘可日後補。</p>
    <el-alert v-if="error" type="error" :closable="false" show-icon :title="error" class="record-dialog__alert" />

    <el-form label-position="top" :disabled="submitting" @submit.prevent>
      <!-- 四區一律展開（2026-10-06）：區塊標題＋分隔線，不再摺疊、不寫「已填 N 項」。 -->
      <section class="record-dialog__group">
        <h3 class="record-dialog__heading">基本資料</h3>
        <div class="record-dialog__row">
          <el-form-item label="幼生姓名" required>
            <el-input ref="childInput" v-model="form.child_name" maxlength="50" aria-label="幼生姓名" />
          </el-form-item>
          <el-form-item label="英文名字">
            <el-input v-model="form.english_name" maxlength="50" aria-label="英文名字" />
          </el-form-item>
        </div>
        <!-- 適讀班級由生日 × 入學學年算出：入學學期排在生日旁，依據和結果在一起。 -->
        <div class="record-dialog__row">
          <el-form-item label="生日" :required="mode === 'add'">
            <DateInput :model-value="form.birthday" :placeholder="BIRTHDAY_PLACEHOLDER" :disabled-date="visitBirthdayDisabled" :default-value="birthdayStart()" aria-label="生日" @update:model-value="setBirthday" />
            <span v-if="birthdayHint" class="field-help num">{{ birthdayHint }}</span>
          </el-form-item>
          <el-form-item label="入學學期" required>
            <div class="record-dialog__term">
              <el-select :model-value="form.target_school_year ?? undefined" placeholder="學年" aria-label="入學學年" :disabled="termLock !== null" @update:model-value="setYear">
                <el-option v-for="year in yearChoices" :key="year" :label="`${year} 學年`" :value="year" />
              </el-select>
              <el-radio-group v-model="form.target_semester" aria-label="入學學期" :disabled="termLock !== null">
                <el-radio-button :value="1">{{ SEMESTER_LABELS[1] }}</el-radio-button>
                <el-radio-button :value="2">{{ SEMESTER_LABELS[2] }}</el-radio-button>
              </el-radio-group>
            </div>
            <span class="field-help">{{ termHelp }}</span>
          </el-form-item>
        </div>
        <div class="record-dialog__row">
          <el-form-item label="適讀班級">
            <el-select v-model="form.grade" clearable placeholder="請選擇班別" aria-label="適讀班級" :disabled="gradeLocked" @change="onGradeChange">
              <el-option v-for="grade in GRADES" :key="grade" :label="grade" :value="grade" />
            </el-select>
            <span v-if="gradeLocked" class="field-help">已註冊，班級要先取消註冊才能改。</span>
            <span v-else-if="autoGrade" class="field-help record-dialog__auto">✓ 已依生日 × {{ form.target_school_year }} 學年自動判定，可手動修改</span>
          </el-form-item>
          <el-form-item label="搭娃娃車">
            <el-switch v-model="form.rides_bus" active-text="要搭" inactive-text="不搭" aria-label="搭娃娃車" />
          </el-form-item>
        </div>
        <div class="record-dialog__row">
          <el-form-item label="參觀日期" required>
            <DateInput v-model="form.visit_date" placeholder="選擇參觀日期（年月日）" :disabled-date="disableVisitDate" aria-label="參觀日期" />
            <span v-if="visitDateHint" class="field-help num">{{ visitDateHint }}</span>
          </el-form-item>
          <el-form-item label="帶參觀老師">
            <el-select
              :model-value="form.tour_guides"
              multiple
              filterable
              allow-create
              default-first-option
              :reserve-keyword="false"
              placeholder="打名字按 Enter，可加多位"
              no-data-text="打名字按 Enter 新增"
              aria-label="帶參觀老師"
              style="width: 100%"
              @update:model-value="setTourGuides"
            >
              <el-option v-for="name in tourGuideChoices" :key="name" :label="name" :value="name" />
            </el-select>
          </el-form-item>
        </div>
      </section>

      <section class="record-dialog__group">
        <h3 class="record-dialog__heading">聯絡與來源</h3>
        <div class="record-dialog__row">
          <el-form-item label="聯絡人姓名">
            <el-input v-model="form.contact_name" maxlength="50" placeholder="家長或主要照顧者" aria-label="聯絡人姓名" />
          </el-form-item>
          <el-form-item label="電話">
            <el-input v-model="form.phone" maxlength="100" inputmode="tel" placeholder="例：0912345678" aria-label="電話" />
          </el-form-item>
        </div>
        <el-form-item label="地址">
          <el-input v-model="form.address" maxlength="200" aria-label="地址" />
        </el-form-item>
        <div class="record-dialog__row">
          <el-form-item label="父親職業">
            <el-input v-model="form.father_occupation" maxlength="50" aria-label="父親職業" />
          </el-form-item>
          <el-form-item label="母親職業">
            <el-input v-model="form.mother_occupation" maxlength="50" aria-label="母親職業" />
          </el-form-item>
        </div>
        <div class="record-dialog__row">
          <el-form-item label="來源分類">
            <el-select v-model="form.source_category" clearable placeholder="請選擇來源分類" aria-label="來源分類" style="width: 100%">
              <el-option v-for="[value, label] in sourceCategories" :key="value" :label="label" :value="value" />
            </el-select>
          </el-form-item>
          <!-- 家長介紹（欄位仍是 referrer）：哪位家長介紹來的。2026-10-06 起統計的「接待人員」改看帶參觀老師，不看這欄。 -->
          <el-form-item label="家長介紹">
            <el-autocomplete v-model="form.referrer" :fetch-suggestions="suggest(options?.referrers)" maxlength="50" placeholder="哪位家長介紹來的，例如：王小美媽媽" aria-label="家長介紹" style="width: 100%" />
          </el-form-item>
        </div>
        <el-form-item label="來源備註">
          <el-autocomplete v-model="form.source" :fetch-suggestions="suggest(options?.sources)" maxlength="50" placeholder="例如：哥哥在本園就讀、朋友介紹、看到傳單" aria-label="來源備註" style="width: 100%" />
        </el-form-item>
      </section>

      <section class="record-dialog__group">
        <h3 class="record-dialog__heading">預繳狀態</h3>
        <p class="record-dialog__stage">
          目前階段<el-tag :type="stage.tone" size="small" effect="light" round>{{ stage.label }}</el-tag>
        </p>
        <p class="field-help record-dialog__locked">預繳、註冊、退出要用明細列的按鈕或看板拖曳，才會留下紀錄。</p>
        <div class="record-dialog__row">
          <el-form-item v-if="hasDeposit" label="收預繳人員">
            <el-input v-model="form.deposit_collector" maxlength="50" placeholder="預繳時填寫" aria-label="收預繳人員" />
          </el-form-item>
          <el-form-item v-else label="未預繳原因">
            <el-select v-model="form.no_deposit_reason" clearable placeholder="請選擇原因" aria-label="未預繳原因" style="width: 100%">
              <el-option v-for="reason in NO_DEPOSIT_REASONS" :key="reason" :label="reason" :value="reason" />
            </el-select>
          </el-form-item>
          <el-form-item label="轉其他學期">
            <el-switch v-model="form.transfer_term" active-text="是" inactive-text="否" aria-label="轉其他學期" />
          </el-form-item>
        </div>
        <el-form-item v-if="current?.stage === 'withdrawn'" label="退出原因分類">
          <el-select v-model="form.withdraw_reason_category" placeholder="請選擇退出原因" aria-label="退出原因分類" style="width: 100%">
            <el-option v-for="item in WITHDRAW_REASON_CATEGORIES" :key="item" :label="item" :value="item" />
          </el-select>
          <span v-if="current?.withdraw_reason" class="field-help">退出時的說明：{{ current.withdraw_reason }}</span>
        </el-form-item>
        <el-form-item v-if="!hasDeposit && showReasonDetail" label="原因說明">
          <el-input v-model="form.no_deposit_reason_detail" type="textarea" :rows="2" maxlength="2000" placeholder="詳細說明（選填）" aria-label="原因說明" />
        </el-form-item>
      </section>

      <section class="record-dialog__group">
        <h3 class="record-dialog__heading">備註</h3>
        <el-form-item label="備註">
          <el-input v-model="form.notes" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="2000" aria-label="備註" />
        </el-form-item>
        <el-form-item label="電訪回應" class="record-dialog__last">
          <el-input v-model="form.parent_response" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="2000" aria-label="電訪回應" />
        </el-form-item>
      </section>
    </el-form>

    <template #footer>
      <div class="record-dialog__footer">
        <p class="record-dialog__missing" aria-live="polite">{{ blockers.length ? `還不能儲存：${blockers.join('；')}` : '' }}</p>
        <div class="record-dialog__buttons">
          <el-button :disabled="submitting" @click="requestClose">{{ cancelText }}</el-button>
          <el-button v-if="mode === 'add'" :disabled="blockers.length > 0 || submitting" @click="save(true)">儲存並新增下一筆</el-button>
          <el-button type="primary" :loading="submitting" :disabled="blockers.length > 0" @click="save()">儲存</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.record-dialog__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.record-dialog__title {
  font-size: var(--text-xl);
}

.record-dialog__seq {
  padding: 2px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.record-dialog__context {
  margin: 0 0 6px;
  color: var(--ink);
}

.record-dialog__lead {
  margin: 0 0 12px;
}

.record-dialog__alert {
  margin-bottom: 16px;
}

.record-dialog__row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}

.record-dialog__term {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
}

.record-dialog__term .el-select {
  width: 120px;
}

.record-dialog__auto {
  color: var(--el-color-success);
}

/* 四區一律展開：區塊之間一條分隔線，標題比欄位標籤重一階。 */
.record-dialog__group + .record-dialog__group {
  margin-top: 6px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
}

.record-dialog__heading {
  margin: 0 0 14px;
  color: var(--ink);
  font-size: var(--text-lg);
  font-weight: 600;
}

.record-dialog__stage {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 4px;
  color: var(--ink-2);
}

.record-dialog__locked {
  margin: 0 0 14px;
}

.record-dialog__last {
  margin-bottom: 0;
}

.record-dialog__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 12px;
  width: 100%;
}

.record-dialog__missing {
  flex: 1 1 200px;
  margin: 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: left;
}

.record-dialog__missing:empty {
  flex-basis: 0;
}

.record-dialog__buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

.record-dialog__buttons .el-button + .el-button {
  margin-left: 0;
}

@media (max-width: 720px) {
  .record-dialog__row {
    grid-template-columns: minmax(0, 1fr);
  }

  .record-dialog__missing {
    font-size: var(--text-base);
  }
}
</style>

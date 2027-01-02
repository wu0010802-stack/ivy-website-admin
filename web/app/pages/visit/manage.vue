<script setup lang="ts">
import { useParentVisit } from '~/composables/useParentVisit'
import { changeDeadlineRule, earliestChildBirthdate, errorSummary, expectedStartOptions, expectedStartText, focusNextFieldOnEnter, taipeiDate, type VisitErrors, type VisitField } from '~/utils/visit-form'
import { slotRange, slotWhen } from '~/utils/visit-session'
import { shortDateLabel, slotCountsByDate } from '~/utils/visit-month'
import { editBaseFrom, editedChanges, rebaseEdit, validateEdit, type EditForm } from '~/utils/visit-edit'
import { manageUnsettled, parentVisitCampus } from '~/utils/parent-visit'
import { telHref } from '~/utils/tel-href'

const { data } = await usePublishedSite()
const route = useRoute()
const router = useRouter()
const {
  visit, pending, busy, unavailable, error, notice, retryHint, slots, slotsPending, slotsError, detailErrors,
  initialize, reload, loadSlots, cancelVisit, reschedule, updateDetails, endSession, dispose
} = useParentVisit()
// 沒有登入時，這台裝置有沒有記住預約（VisitRememberedNotice 查完才知道）。有就放重新開啟的按鈕，不叫家長找連結。
const remembered = ref<boolean | null>(null)
const ended = ref(false)
// 取消沒收到結果：取消成功會讓記住的預約一起失效，還查得到的那一筆就是沒取消成。
const cancelUnsettled = ref(false)
watch(unavailable, () => {
  remembered.value = null
  cancelUnsettled.value = manageUnsettled() === 'cancel'
})
const showCancel = ref(false)
const showReschedule = ref(false)
const showEdit = ref(false)
const selectedSlotId = ref('')
const slotError = ref('')
const feedback = ref<HTMLElement | null>(null)
const cancelPanel = ref<HTMLElement | null>(null)
const cancelSubmit = ref<HTMLButtonElement | null>(null)
const rescheduleSubmit = ref<HTMLButtonElement | null>(null)
const editSubmit = ref<HTMLButtonElement | null>(null)
const endButton = ref<HTMLButtonElement | null>(null)
const rescheduleForm = ref<HTMLFormElement | null>(null)
// 改場次和預約頁同一個月曆（2026-10-02 取代列出全部場次的下拉）：先選一天，再選當天的場次。
const selectedDate = ref('')
const slotCounts = computed(() => slotCountsByDate(slots.value))
const daySlots = computed(() => slots.value.filter(slot => slot.slot_date === selectedDate.value))
const selectedNewSlot = computed(() => slots.value.find(slot => slot.id === selectedSlotId.value))
// 停用的分校不在公開內容裡：校名、電話改用預約回應帶的，不改列其他校區。
const visitCampus = computed(() => parentVisitCampus(visit.value, data.value?.content.campuses))
// 預約成立才給「加入行事曆／導航」（規格 197）。地址只取公開中的分校資料；停用的分校沒有地址，就只給行事曆。
// 停課日（2026-10-14）：那天園方休假或停班停課，原本的參觀不會進行。沒有線上修改期限，
// 改寫「請選擇新的時間，或取消」；也不給「加入行事曆」（那個時間不會有參觀）。
const dayClosed = computed(() => visit.value?.status === 'confirmed' && Boolean(visit.value.day_closed))
const calendarCampus = computed(() => {
  if (visit.value?.status !== 'confirmed' || !visit.value.slot || !visitCampus.value?.name || dayClosed.value) return null
  const published = visitCampus.value.listed ? data.value?.content.campuses.find(campus => campus.key === visitCampus.value!.key) : undefined
  return { name: visitCampus.value.name, phone: visitCampus.value.phone, address: published?.address ?? null }
})
const statusLabels: Record<string, string> = {
  confirmed: '預約成功', cancelled: '預約已取消', completed: '已完成參觀', no_show: '未完成參觀'
}
// 停課日不寫「預約成功」：和下面的停課說明互相矛盾。
const statusLabel = computed(() => dayClosed.value ? '這天停課' : statusLabels[visit.value?.status || ''] || '請聯絡園所確認')
const deadlineLabel = computed(() => visit.value?.change_deadline
  ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(visit.value.change_deadline))
  : '')
// 期限依各校設定，文案不寫死小時數。
const deadlineRule = computed(() => changeDeadlineRule(visit.value?.change_deadline_hours))
// 面板實際顯示的條件。送出途中權限可能變了（例如送出改期時剛好過了異動截止），面板收起後
// 操作列要回來；原本操作列只看 showCancel／showReschedule，面板卻多看權限，兩邊都不顯示，
// 重新載入與返回都消失（2026-09-30 E2E）。
const cancelOpen = computed(() => showCancel.value && Boolean(visit.value?.can_cancel))
const rescheduleOpen = computed(() => showReschedule.value && Boolean(visit.value?.can_reschedule))
const editOpen = computed(() => showEdit.value && Boolean(visit.value?.can_edit))
const changeClosed = computed(() => visit.value && !visit.value.can_cancel && visit.value.status === 'confirmed')
const slotLabel = slotWhen
const campusPhone = computed(() => visitCampus.value?.phone || visit.value?.campus_phone || '')

useHead({
  title: '管理參觀預約｜常春藤幼兒園',
  meta: [{ name: 'robots', content: 'noindex, nofollow' }, { name: 'referrer', content: 'no-referrer' }]
})

let mounted = false
function consumeLink(initial = false) {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
  if (!initial && !token) return
  // fragment 只用來交換 HttpOnly session。用 router.replace 清掉：router 自己記著目前位置（含 token），
  // 只改瀏覽器網址的話，之後任何導覽寫進 history.state 的 back／current 還是帶著 token。
  // force：同一個分頁再開第二條連結（或改了 hash）時，router 記的位置還是上次清乾淨的那個，目標和它
  // 一模一樣；不加 force 會被當成重複導覽直接略過，還順便取消瀏覽器那次換 hash 的導覽——token 就留在
  // 網址列、history.state 與上一頁裡（2026-11-12 QA M6）。
  if (window.location.hash) void router.replace({ path: route.path, query: route.query, hash: '', force: true })
  showCancel.value = false
  showReschedule.value = false
  showEdit.value = false
  ended.value = false
  selectedDate.value = ''
  selectedSlotId.value = ''
  slotError.value = ''
  void initialize(token)
}
const onHashChange = () => consumeLink()
onMounted(() => {
  mounted = true
  window.addEventListener('hashchange', onHashChange)
  consumeLink(true)
})
watch(() => route.hash, () => { if (mounted) consumeLink() })
onBeforeUnmount(() => {
  mounted = false
  window.removeEventListener('hashchange', onHashChange)
  dispose()
})
watch(slots, () => {
  if (!slotCounts.value[selectedDate.value]) selectedDate.value = ''
  if (!slots.value.some(slot => slot.id === selectedSlotId.value)) selectedSlotId.value = ''
})
watch(selectedDate, () => { selectedSlotId.value = ''; slotError.value = '' })
const firstInput = (name: string) => rescheduleForm.value?.querySelector<HTMLInputElement>(`input[name="${name}"]`)

async function focusFeedback() {
  await nextTick()
  feedback.value?.focus()
}
// 按下去自己就消失的按鈕要把焦點交出去（2026-12-24），否則鍵盤與讀屏掉回網頁最外層、跳過剛回來的操作按鈕：
// 收起面板回到打開它的那顆，重新載入交給訊息區，重新載入場次交給月曆。
const actions = ref<HTMLElement | null>(null)
async function closePanel(panel: 'cancel' | 'reschedule' | 'edit') {
  retryHint.value = ''
  showCancel.value = false
  showReschedule.value = false
  showEdit.value = false
  await nextTick()
  const opener = actions.value?.querySelector<HTMLElement>(`[data-opens="${panel}"]`)
  if (opener) opener.focus()
  else await focusFeedback()
}
// 原封不動再按一次就好的失敗：說明在按鈕上方、焦點還給按鈕（送出中按鈕停用，焦點會掉），畫面不跳走。
async function settleAt(button: HTMLElement | null) {
  if (!retryHint.value) return focusFeedback()
  await nextTick()
  button?.focus({ preventScroll: true })
}
async function reloadVisit() {
  await reload()
  await focusFeedback()
}
async function reloadSlots() {
  await loadSlots()
  await nextTick()
  const next = firstInput('visitDate') ?? rescheduleForm.value?.querySelector<HTMLElement>('button:not(:disabled)')
  next?.focus()
}
async function openCancel() {
  retryHint.value = ''
  showCancel.value = true
  showReschedule.value = false
  showEdit.value = false
  await nextTick()
  cancelPanel.value?.focus()
}
async function confirmCancel() {
  await cancelVisit()
  // 沒取消成就留著面板；已經不能取消（成功、過了期限、登入失效）才收。
  if (!visit.value?.can_cancel) showCancel.value = false
  await settleAt(cancelSubmit.value)
}
async function forgotten() {
  remembered.value = false
  await focusFeedback()
}
async function endAndClear() {
  // 先標記：登出完成的那一刻不要再去查這台裝置記住的預約。
  ended.value = true
  ended.value = await endSession()
  await settleAt(endButton.value)
}
async function openReschedule() {
  retryHint.value = ''
  showReschedule.value = true
  showCancel.value = false
  showEdit.value = false
  await loadSlots()
  await nextTick()
  firstInput('visitDate')?.focus()
}
async function submitReschedule() {
  if (!selectedNewSlot.value) {
    slotError.value = selectedDate.value ? '請選擇這一天的場次。' : '請先在月曆選一天。'
    firstInput(selectedDate.value ? 'newSlotId' : 'visitDate')?.focus()
    return
  }
  slotError.value = ''
  const done = await reschedule(selectedSlotId.value)
  if (done) showReschedule.value = false
  await settleAt(rescheduleSubmit.value)
}

const editForm = reactive<EditForm>({ parentName: '', phone: '', email: '', childName: '', childBirthdate: '', expectedStart: '' })
// ref：預計入學時間的選項依它算，重開表單或版本衝突重載後換了底，選項要跟著更新。
const editBase = ref<EditForm>({ ...editForm })
const editErrors = ref<VisitErrors>({})
const editPanel = ref<HTMLElement | null>(null)
// 讀屏的錯誤清單只在按下儲存那一次念（同預約表單）；單欄的錯誤各欄自己有 aria-describedby。
const editSummary = ref('')
const editSummaries = ref(0)
async function showEditErrors() {
  editSummary.value = errorSummary(editErrors.value)
  editSummaries.value++
  await nextTick()
  editPanel.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
}
function clearEditError(field: VisitField) {
  if (!editErrors.value[field]) return
  delete editErrors.value[field]
  if (Object.keys(editErrors.value).length) return
  editSummary.value = ''
  // 後端擋下的欄位也都改過了：頁首「有幾個欄位需要修正」一起收掉。
  if (Object.keys(detailErrors.value).length) {
    detailErrors.value = {}
    error.value = ''
  }
}
// 預計入學時間的選項依今天重算；原值不在選項裡（送單後跨了學期）時保留顯示原值（規格 §3.2）。
const editStartChoices = computed(() => {
  const options = expectedStartOptions(taipeiDate())
  const current = editBase.value.expectedStart
  return current && !options.some(option => option.value === current) ? [{ value: current, label: expectedStartText(current) }, ...options] : options
})
// 滑鼠點已選的取消靠 @click；已勾選的 radio 按 Space 不會觸發 click，鍵盤靠 @keydown.space.prevent（同預約表單）。
// Gecko 在 keyup 才合成 click，所以 @keyup.space.prevent 也要掛（只擋預設行為、不呼叫 toggle，細節同預約表單）。
function toggleEditStart(value: string) {
  editForm.expectedStart = editForm.expectedStart === value ? '' : value
  clearEditError('expectedStart')
}

async function openEdit() {
  if (!visit.value) return
  editBase.value = editBaseFrom(visit.value)
  Object.assign(editForm, editBase.value)
  editErrors.value = {}
  editSummary.value = ''
  retryHint.value = ''
  showEdit.value = true
  showCancel.value = false
  showReschedule.value = false
  await nextTick()
  editPanel.value?.querySelector<HTMLElement>('input')?.focus()
}

async function submitEdit() {
  editErrors.value = validateEdit(visit.value!, editForm, editBase.value, taipeiDate())
  editSummary.value = ''
  if (Object.keys(editErrors.value).length) return showEditErrors()
  const versionBefore = visit.value?.version
  const done = await updateDetails(editedChanges(visit.value!, editForm, editBase.value))
  if (done) showEdit.value = false
  else if (Object.keys(detailErrors.value).length) {
    editErrors.value = { ...detailErrors.value }
    return showEditErrors()
  } else if (visit.value && visit.value.version !== versionBefore) {
    // 版本衝突：換成最新資料為底，保留家長自己改過的欄位，再次儲存不會把別人的修改改回去。
    const next = rebaseEdit(editForm, editBase.value, visit.value)
    editBase.value = next.base
    Object.assign(editForm, next.form)
  }
  await settleAt(editSubmit.value)
}
</script>

<template>
  <div>
    <SiteHeader v-if="data" :content="data.content" />
    <main id="main" class="parent-visit" tabindex="-1" data-cta-entry="visit_manage">
      <div class="parent-visit-shell">
        <NuxtLink class="text-link" to="/">回官網首頁</NuxtLink>
        <header class="parent-visit-heading">
          <p class="eyebrow">校園參觀</p>
          <h1>管理參觀預約</h1>
          <p>查看預約進度，或調整您的參觀安排。</p>
        </header>

        <p v-if="pending" class="parent-visit-card" role="status">正在讀取您的預約…</p>
        <div v-else class="parent-visit-card" :aria-busy="busy">
          <div ref="feedback" tabindex="-1">
            <p v-if="error" class="parent-visit-error" role="alert">{{ error }}</p>
            <p v-if="notice && (!unavailable || ended || remembered === false)" class="parent-visit-notice" role="status">{{ notice }}</p>
          </div>
          <div v-if="unavailable && !ended" class="parent-visit-reopen">
            <p v-if="remembered === null" role="status">正在讀取您的預約…</p>
            <p v-else-if="remembered" class="parent-visit-muted">{{ cancelUnsettled ? '如果下面就是這一筆，表示還沒有取消成功，請重新開啟再取消一次。' : '這台裝置記得您的預約，按下面的按鈕就能重新開啟。' }}</p>
            <VisitRememberedNotice @resolved="remembered = $event" @dismissed="forgotten" />
          </div>
          <template v-if="visit">
            <div class="parent-visit-summary">
              <h2>{{ visitCampus?.name || '參觀預約' }}</h2>
              <strong class="parent-visit-status">{{ statusLabel }}</strong>
            </div>
            <dl class="parent-visit-when">
              <div><dt>{{ visit.status === 'cancelled' ? '原參觀場次' : '參觀場次' }}</dt><dd>{{ visit.slot ? slotLabel(visit.slot) : '尚未排定，請聯絡園所' }}</dd></div>
            </dl>
            <p v-if="dayClosed" class="parent-visit-notice" role="status" data-test="day-closed">園方這天停課，原本的參觀無法進行。<template v-if="visit.can_reschedule">請選擇新的時間，或取消這次預約。</template></p>
            <p v-if="visitCampus?.paused" class="parent-visit-notice">
              {{ visitCampus.name || '這所分校' }}目前暫停開放，暫不受理線上預約與改期。<template v-if="visitCampus.phone">如需協助，請來電 <a :data-campus-key="visitCampus.key" :href="telHref(visitCampus.phone)">{{ visitCampus.phone }}</a>。</template><template v-else>如需協助，請直接聯絡園所。</template>
            </p>
            <p v-if="visit.can_edit && !visit.can_reschedule" class="parent-visit-muted">目前不開放線上改場次，要改時間請來電<template v-if="campusPhone"> <a :href="telHref(campusPhone)">{{ campusPhone }}</a></template><template v-else>聯絡園所</template>；資料修改與取消仍可在這裡進行。</p>
            <p v-if="changeClosed" class="parent-visit-muted">已超過線上修改時間{{ deadlineRule ? `（${deadlineRule}截止）` : '' }}。要更改請來電<template v-if="campusPhone"> <a :href="telHref(campusPhone)">{{ campusPhone }}</a></template><template v-else>聯絡園所</template>。</p>
            <p v-else-if="deadlineLabel && visit.can_cancel" class="parent-visit-muted">線上修改截止：{{ deadlineLabel }}（台灣時間）。</p>

            <div v-if="!cancelOpen && !rescheduleOpen && !editOpen" ref="actions" class="parent-visit-actions">
              <button v-if="visit.can_reschedule" type="button" data-opens="reschedule" class="button primary" :disabled="busy" @click="openReschedule">改場次</button>
              <button v-if="visit.can_edit" type="button" data-opens="edit" class="button outline" :disabled="busy" @click="openEdit">修改資料</button>
              <button v-if="visit.can_cancel" type="button" data-opens="cancel" class="button outline" :disabled="busy" @click="openCancel">取消預約</button>
              <button v-if="visit.status !== 'cancelled'" type="button" class="button outline" :disabled="busy" @click="reloadVisit">重新載入預約</button>
              <NuxtLink v-if="visit.status === 'cancelled' && visitCampus?.listed" class="button primary" :to="`/visit/${visit.campus_key}`">重新預約</NuxtLink>
            </div>

            <section v-if="cancelOpen" ref="cancelPanel" class="parent-visit-confirm" tabindex="-1" aria-labelledby="parent-cancel-title">
              <h3 id="parent-cancel-title">確定要取消這次預約嗎？</h3>
              <p>取消後這個場次會釋出給其他家長，這條連結也會失效。</p>
              <p v-if="retryHint" class="parent-visit-error parent-visit-retry" role="alert">{{ retryHint }}<template v-if="campusPhone">還是不行請來電 <a :href="telHref(campusPhone)">{{ campusPhone }}</a>。</template></p>
              <div class="parent-visit-actions">
                <button class="button outline" type="button" :disabled="busy" @click="closePanel('cancel')">保留預約</button>
                <button ref="cancelSubmit" class="button primary" type="button" :disabled="busy" @click="confirmCancel">{{ busy ? '正在取消…' : '確認取消預約' }}</button>
              </div>
            </section>

            <form v-if="rescheduleOpen" ref="rescheduleForm" class="parent-visit-confirm parent-visit-reschedule" novalidate @submit.prevent="submitReschedule">
              <h3>選擇新的場次</h3>
              <p>按下確認就會改好，原本的場次會釋出。</p>
              <p v-if="slotsPending" role="status">正在讀取其他場次…</p>
              <div v-else-if="slotsError">
                <p class="parent-visit-error" role="alert">{{ slotsError }}</p>
                <button type="button" class="button outline" :disabled="busy" @click="reloadSlots">重新載入場次</button>
              </div>
              <fieldset v-else-if="slots.length" class="parent-visit-pick" :disabled="busy">
                <VisitDatePicker v-model="selectedDate" :counts="slotCounts" :invalid="Boolean(slotError) && !selectedDate" describedby="parent-slot-error" />
                <fieldset v-if="selectedDate" class="parent-visit-slots" aria-describedby="parent-slot-error">
                  <legend>新的場次</legend>
                  <label v-for="slot in daySlots" :key="slot.id"><input v-model="selectedSlotId" type="radio" name="newSlotId" :value="slot.id" :aria-invalid="Boolean(slotError)" @change="slotError = ''"><span>{{ slotRange(slot) }}</span></label>
                </fieldset>
                <p v-if="selectedNewSlot" class="parent-visit-moving">改到 <strong><span>{{ shortDateLabel(selectedNewSlot.slot_date) }}</span> <span>{{ slotRange(selectedNewSlot) }}</span></strong></p>
                <p id="parent-slot-error" class="parent-visit-error" role="alert">{{ slotError }}</p>
              </fieldset>
              <p v-else role="status">目前沒有其他可選的場次，請直接聯絡園所。</p>
              <p v-if="retryHint" class="parent-visit-error parent-visit-retry" role="alert">{{ retryHint }}<template v-if="campusPhone">還是不行請來電 <a :href="telHref(campusPhone)">{{ campusPhone }}</a>。</template></p>
              <div class="parent-visit-actions">
                <button ref="rescheduleSubmit" class="button primary" type="submit" :disabled="busy || slotsPending || Boolean(slotsError) || !slots.length">{{ busy ? '正在改…' : '確認改到這個場次' }}</button>
                <button class="button outline" type="button" :disabled="busy" @click="closePanel('reschedule')">返回預約</button>
              </div>
            </form>

            <form v-if="editOpen" ref="editPanel" class="parent-visit-confirm parent-visit-edit" novalidate @submit.prevent="submitEdit" @keydown.enter="focusNextFieldOnEnter($event, editPanel)">
              <h3>修改預約資料</h3>
              <p v-if="editSummary" :key="editSummaries" class="sr-only" role="alert">{{ editSummary }}</p>
              <div class="parent-visit-fields">
                <label>家長稱呼<input v-model="editForm.parentName" autocomplete="name" maxlength="40" enterkeyhint="next" :aria-invalid="Boolean(editErrors.parentName)" aria-describedby="edit-parentName-error" @input="clearEditError('parentName')"></label>
                <p id="edit-parentName-error" class="parent-visit-error">{{ editErrors.parentName }}</p>
                <label>聯絡手機<input v-model="editForm.phone" type="tel" inputmode="tel" autocomplete="tel" enterkeyhint="next" :aria-invalid="Boolean(editErrors.phone)" aria-describedby="edit-phone-error" @input="clearEditError('phone')"></label>
                <p id="edit-phone-error" class="parent-visit-error">{{ editErrors.phone }}</p>
                <label>Email<input v-model="editForm.email" type="email" inputmode="email" autocomplete="email" maxlength="254" enterkeyhint="next" :aria-invalid="Boolean(editErrors.email)" aria-describedby="edit-email-error" @input="clearEditError('email')"></label>
                <p id="edit-email-error" class="parent-visit-error">{{ editErrors.email }}</p>
                <label>寶貝姓名<input v-model="editForm.childName" maxlength="64" enterkeyhint="next" :aria-invalid="Boolean(editErrors.childName)" aria-describedby="edit-childName-error" @input="clearEditError('childName')"></label>
                <p id="edit-childName-error" class="parent-visit-error">{{ editErrors.childName }}</p>
                <label>寶貝出生年月日<input v-model="editForm.childBirthdate" type="date" :min="earliestChildBirthdate(taipeiDate())" :max="taipeiDate()" :aria-invalid="Boolean(editErrors.childBirthdate)" aria-describedby="edit-childBirthdate-error" @input="clearEditError('childBirthdate')"></label>
                <p id="edit-childBirthdate-error" class="parent-visit-error">{{ editErrors.childBirthdate }}</p>
                <fieldset class="parent-visit-start" aria-describedby="edit-expectedStart-error"><legend>預計入學時間（選填）</legend><div><label v-for="option in editStartChoices" :key="option.value"><input type="radio" name="editExpectedStart" :value="option.value" :checked="editForm.expectedStart === option.value" @click="toggleEditStart(option.value)" @keydown.space.prevent="toggleEditStart(option.value)" @keyup.space.prevent><span>{{ option.label }}</span></label></div></fieldset>
                <p id="edit-expectedStart-error" class="parent-visit-error">{{ editErrors.expectedStart }}</p>
              </div>
              <p v-if="retryHint" class="parent-visit-error parent-visit-retry" role="alert">{{ retryHint }}<template v-if="campusPhone">還是不行請來電 <a :href="telHref(campusPhone)">{{ campusPhone }}</a>。</template></p>
              <div class="parent-visit-actions">
                <button ref="editSubmit" class="button primary" type="submit" :disabled="busy">{{ busy ? '正在儲存…' : '儲存修改' }}</button>
                <button class="button outline" type="button" :disabled="busy" @click="closePanel('edit')">返回預約</button>
              </div>
            </form>

            <VisitCalendarActions v-if="calendarCampus && visit.slot" :campus="calendarCampus" :slot="visit.slot" :uid="`visit-${visit.id}@ivy-website`" />
            <VisitLineNotify v-if="visit.status === 'confirmed' && !dayClosed" :key="visit.id" :visit-id="visit.id" check />
            <dl class="parent-visit-details">
              <div v-if="visit.party_size"><dt>參觀人數</dt><dd>{{ visit.party_size }} 位</dd></div>
              <div><dt>家長稱呼</dt><dd>{{ visit.parent_name }}</dd></div>
              <div><dt>聯絡手機</dt><dd>{{ visit.phone }}</dd></div>
              <div v-if="visit.email"><dt>Email</dt><dd>{{ visit.email }}</dd></div>
              <div v-if="visit.child_name"><dt>寶貝姓名</dt><dd>{{ visit.child_name }}</dd></div>
              <div v-if="visit.child_birthdate"><dt>出生年月日</dt><dd>{{ visit.child_birthdate }}</dd></div>
              <div v-if="visit.expected_start"><dt>預計入學</dt><dd>{{ expectedStartText(visit.expected_start) }}</dd></div>
              <div v-if="visit.questions"><dt>想了解的事</dt><dd>{{ visit.questions }}</dd></div>
            </dl>
            <div v-if="visit.status !== 'cancelled' && !cancelOpen && !rescheduleOpen && !editOpen" class="parent-visit-end">
              <p class="parent-visit-muted">在共用裝置上看完，可以清除登入。清除後這台裝置不會再記得這筆預約，要再開啟請用修改連結，或聯絡園所。</p>
              <p v-if="retryHint" class="parent-visit-error" role="alert">{{ retryHint }}</p>
              <button ref="endButton" type="button" class="parent-visit-end-button" :disabled="busy" @click="endAndClear">結束並清除這台裝置的登入</button>
            </div>
          </template>
          <div v-else-if="!unavailable" class="parent-visit-actions">
            <button class="button primary" type="button" @click="reloadVisit">重新載入預約</button>
          </div>
        </div>

        <aside class="parent-visit-contact" aria-labelledby="parent-contact-title">
          <h2 id="parent-contact-title">需要園所協助？</h2>
          <p>若連結失效，或需要其他協助，請直接與園所聯繫。</p>
          <div class="parent-visit-actions">
            <template v-if="visitCampus">
              <a v-if="telHref(visitCampus.phone)" class="text-link" :data-campus-key="visitCampus.key" :href="telHref(visitCampus.phone)">致電{{ visitCampus.name || '園所' }} {{ visitCampus.phone }}</a>
              <NuxtLink v-else class="text-link" to="/">返回官網查看園所聯絡方式</NuxtLink>
            </template>
            <template v-else>
              <a v-for="item in (data?.content.campuses || []).filter(c => telHref(c.phone))" :key="item.key" class="text-link" :href="telHref(item.phone)">致電{{ item.name }} {{ item.phone }}</a>
              <NuxtLink v-if="!data" class="text-link" to="/">返回官網查看園所聯絡方式</NuxtLink>
            </template>
          </div>
        </aside>
      </div>
    </main>
    <SiteFooter v-if="data" :content="data.content" />
  </div>
</template>

<style scoped>
/* 手機末行不留一個字（2026-12-24） */
.parent-visit :where(p, li, small) { text-wrap: pretty; }
.parent-visit { padding: 48px 0 80px; }
.parent-visit-shell { width: min(760px, calc(100% - 40px)); margin-inline: auto; }
.parent-visit h1, .parent-visit h2, .parent-visit h3 { font-family: var(--font); }
.parent-visit-heading { margin: 32px 0; }
.parent-visit-heading .eyebrow { margin-bottom: 8px; }
.parent-visit-heading h1 { font-size: clamp(1.7rem, 5vw, 2.5rem); margin-bottom: 12px; }
.parent-visit-heading > p:last-child, .parent-visit-muted { color: var(--muted); }
.parent-visit-card { padding: 32px; border: 1px solid var(--line); background: var(--white); border-radius: 12px; }
.parent-visit-summary { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; }
.parent-visit-summary h2 { font-size: 1.375rem; }
.parent-visit-status { color: var(--green); background: var(--cream); padding: 4px 12px; border-radius: 4px; }
.parent-visit-details { margin: 24px 0; }
.parent-visit-when { margin: 16px 0; }
.parent-visit-details > div, .parent-visit-when > div { display: grid; grid-template-columns: 90px minmax(0, 1fr); gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.parent-visit-when > div { border-bottom: 0; }
.parent-visit-details dt, .parent-visit-when dt { color: var(--muted); }
.parent-visit-details dd, .parent-visit-when dd { margin: 0; overflow-wrap: anywhere; }
/* 這台裝置記住的預約（VisitRememberedNotice）讀預約頁的 --visit-* 色票，管理頁不在 .visit-page 裡，這裡補上。 */
.parent-visit-reopen { --visit-ink: var(--green); --visit-muted: var(--muted); --visit-line: var(--line); --visit-soft: var(--cream); --visit-cta-bg: var(--green); --visit-cta-fg: var(--paper); --visit-cta-hover-bg: var(--deep); --visit-cta-hover-fg: var(--paper); }
.parent-visit-reopen > p { margin-bottom: 16px; }
.parent-visit-reopen > :last-child { margin-bottom: 0; }
.parent-visit-end p { margin-bottom: 8px; font-size: var(--fs-sm); }
.parent-visit-end-button { min-height: 44px; padding: 0; border: 0; background: none; color: var(--green); font: inherit; font-size: var(--fs-sm); text-align: start; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.parent-visit-end-button:disabled { cursor: wait; opacity: .6; }
.parent-visit-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
.parent-visit-error { color: var(--error); }
.parent-visit-error:not(:empty), .parent-visit-notice { margin-bottom: 20px; }
.parent-visit-notice { padding: 16px; background: var(--cream); color: var(--green); border: 1px solid var(--line); border-radius: 4px; }
.parent-visit-confirm .parent-visit-retry { margin: 20px 0 0; }
.parent-visit-notice a, .parent-visit-retry a { text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
.parent-visit-confirm { margin-top: 24px; padding-top: 24px; border-top: 1px solid var(--line); }
.parent-visit-confirm h3 { font-size: 1.2rem; margin-bottom: 12px; }
.parent-visit-confirm label { display: block; margin-top: 20px; }
/* 月曆（VisitDatePicker）讀預約頁的 --visit-* 色票；管理頁不在 .visit-page 裡，這裡補上。 */
.parent-visit-reschedule { --visit-ink: var(--green); --visit-muted: var(--muted); --visit-line: var(--line); --visit-surface: var(--white); --visit-soft: var(--cream); --visit-bg: var(--white); }
.parent-visit-pick { min-width: 0; margin: 20px 0 0; padding: 0; border: 0; }
.parent-visit-slots { min-width: 0; margin: 20px 0 0; padding: 0; border: 0; }
.parent-visit-slots legend { padding: 0; margin-bottom: 8px; font-weight: 600; }
.parent-visit-slots label { display: flex; align-items: center; gap: 12px; min-height: 56px; margin-top: 8px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 12px; cursor: pointer; }
.parent-visit-slots label:has(input:checked) { border-color: var(--green); background: var(--cream); box-shadow: inset 0 0 0 1px var(--green); }
.parent-visit-slots input { flex-shrink: 0; width: 18px; height: 18px; margin: 0; accent-color: var(--green); }
.parent-visit-moving { margin-top: 16px; color: var(--muted); }
.parent-visit-moving strong { color: var(--green); }
.parent-visit-moving strong span { white-space: nowrap; }
.parent-visit-confirm select { display: block; width: 100%; min-width: 0; min-height: 48px; margin: 8px 0; padding: 10px; border: 1px solid var(--line); background: var(--paper); color: var(--text); border-radius: 4px; }
.parent-visit-confirm select[aria-invalid="true"] { border-color: var(--error); }
.parent-visit-contact { margin-top: 32px; }
.parent-visit-contact h2 { font-size: 1.125rem; margin-bottom: 8px; }
.parent-visit-contact .parent-visit-actions { margin-top: 12px; }
@media (max-width: 480px) {
  .parent-visit { padding-top: 24px; }
  /* 改場次的月曆七欄：320 寬原本每格只剩 31px（預約頁同寬 38px），外框與卡片內距各收 4px（2026-10-12）。 */
  .parent-visit-shell { width: calc(100% - 32px); }
  .parent-visit-card { padding: 16px; }
  .parent-visit-details > div, .parent-visit-when > div { grid-template-columns: 1fr; gap: 4px; }
  .parent-visit-actions .button { width: 100%; padding-inline: 16px; }
}
.parent-visit-fields{display:grid;gap:4px}
.parent-visit-fields label{display:grid;gap:6px}
/* 修改資料的輸入框原本是瀏覽器預設（35px 高、灰色凹框），和預約表單同一套外觀與 54px 觸控高度（2026-10-12）。 */
.parent-visit-fields input{display:block;width:100%;min-width:0;min-height:54px;padding:12px 16px;font:400 var(--fs-md)/1.65 var(--font);border:1px solid color-mix(in oklch,var(--green) 72%,var(--white));border-radius:12px;background:var(--white);color:var(--text)}
/* 2026-11-17 iOS 原生日期欄會被強制成 content-box、比其他欄位寬並撐出右緣，拿掉原生外觀、日期靠左（同 visit-booking.css）。 */
.parent-visit-fields input[type=date]{-webkit-appearance:none;appearance:none}
.parent-visit-fields input[type=date]::-webkit-date-and-time-value{text-align:start}
.parent-visit-fields input:focus{border-color:var(--green)}
.parent-visit-fields input:focus-visible{outline:3px solid var(--leaf);outline-offset:2px}
.parent-visit-fields input[aria-invalid="true"]{border-color:var(--error)}
.parent-visit-fields .parent-visit-error:empty{display:none}
/* 2026-10-15 預計入學時間的單選膠囊：fieldset 在 .parent-visit-fields 裡，label（grid）、input（54px 高、全寬）都會被上面的規則套到，
   這幾條多一層 .parent-visit-start 把它們壓回膠囊與一般單選鈕；邊框用這頁的 --line，選中換 --green／--cream；
   上方間距 20px 同 .parent-visit-confirm label。 */
.parent-visit-fields .parent-visit-start{border:0;padding:0;margin:20px 0 0;min-width:0}
.parent-visit-fields .parent-visit-start legend{padding:0;margin-bottom:8px;font-weight:600}
.parent-visit-fields .parent-visit-start>div{display:flex;flex-wrap:wrap;gap:8px}
.parent-visit-fields .parent-visit-start label{display:flex;align-items:center;gap:8px;min-height:44px;margin:0;padding:6px 16px 6px 12px;border:1px solid var(--line);border-radius:999px;cursor:pointer}
.parent-visit-fields .parent-visit-start label:has(input:checked){border-color:var(--green);background:var(--cream)}
.parent-visit-fields .parent-visit-start input[type="radio"]{flex-shrink:0;display:inline-block;width:18px;min-width:0;height:18px;min-height:0;margin:0;padding:0;border:0;accent-color:var(--green)}
/* 舊版 Safari（iOS 15）的後備，2026-11-13：只在不支援的瀏覽器成立，其他瀏覽器畫面不變。說明見 styles.css 檔尾、tests/legacy-safari-20261113.spec.ts。 */
@supports not (color:color-mix(in oklch,red,blue)) { .parent-visit-fields input { border:1px solid var(--leaf); } }
</style>

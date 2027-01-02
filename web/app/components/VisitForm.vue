<script setup lang="ts">
import { onBeforeMount } from 'vue'
import type { BookingContent, Campus } from '~/types/site-content'
import { campusVisitCta, resolveBookingAction, type BookingAction, type BookingConfig } from '~/utils/booking-action'
import { campusMapUrl } from '~/utils/site-links'
import { loadCampusBooking } from '~/composables/useCampusBooking'
import { responsiveImage } from '~/utils/responsive-image'
import { lineArtBlends, lineArtInkImage, pickImage } from '~/utils/media-image'
import { apiFieldErrors, childBirthdateNote, earliestChildBirthdate, focusFirstInvalidField, focusNextFieldOnEnter, normalizeVisitEmail, normalizeVisitPhone, validateVisitContact, canChangeOnline, errorSummary, REFERRAL_OPTIONS, expectedStartOptions, taipeiDate, newBookingSlotsQuery, visitDateLabel, slotUnavailableMessage, type VisitErrors, type VisitField } from '~/utils/visit-form'
import { slotRange } from '~/utils/visit-session'
import { VISIT_REMEMBERED_HINT, bookedInTab, markBookedInTab } from '~/utils/visit-remembered'
import { readPrefilled, readPrefilledChoices } from '~/utils/prefilled-fields'
import { shortDateLabel, slotCountsByDate } from '~/utils/visit-month'
import { visitResultCopy, visitResultKind } from '~/utils/visit-result'
import { ctaEntryOf, reportBookingActionClick } from '~/utils/cta-analytics'
import { reportBookingLead } from '~/utils/third-party-analytics'
import { SLOTS_AVAILABLE } from '#shared/engagement'
import { BOOKED_ACTION, FORM_ACTIONS, trackEngagementAction } from '~/utils/engagement'
import { newIdempotencyKey, restoredIdempotencyKey } from '~/utils/idempotency-key'
import { formPrivacyEntry } from '~/utils/privacy-policy'
import { getLiffIdToken, liffAlignedPath, loadLiff, type LineNotifyInit } from '~/utils/line-liff'
import { punctuationBreaks } from '~/utils/phrase'
import { loadTurnstile, resetTurnstileLoader, serverMessage, TURNSTILE_SLOW_MS, type TurnstileApi } from '~/utils/turnstile'
import { telHref } from '~/utils/tel-href'

// 預約頁首圖已經自己包了 <picture>（橫拿手機換成 1×1 透明圖），所以不用 <ResponsivePicture>：
// AVIF 的 <source> 排在橫拿手機那個 media source 之後、<img> 之前，橫拿手機仍先命中透明圖。avifSrcset 不是 <img> 的屬性，要先拆出來。
const { avifSrcset: welcomeAvifSrcset, ...welcomePhoto } = responsiveImage('about-curious', '(max-width: 760px) 50vw, (max-width: 960px) calc(100vw - 64px), min(52vw, 710px)')

// 停用 JS 時（2026-11-12 QA L32）：場次要等瀏覽器載入後才查，SSR 出來的「正在讀取可預約場次」會永遠停在載入中。
// 這時改藏起它、顯示平常 hidden 的備援說明（請家長來電）——規則在 visit-booking.css 的 @media (scripting: none)。
// 不用 head 的 noscript 樣式：Chrome 實測（390／700 寬）月曆區塊在 container-type 底下，noscript 樣式把 [hidden] 備援說明
// 改成 display:block 後算得出 display:block 卻沒有版面框，備援說明有時整塊不出現；@media 從第一次算樣式就生效，不會。
// 不支援 scripting 媒體查詢的舊瀏覽器（Chrome 120、Safari 17、Firefox 113 以前）維持原狀。

const props = defineProps<{
  booking: BookingContent
  campuses: Campus[]
  /** 網址上的校區（/visit/<校>）；有值就是第二步，空字串是 /visit 選校（2026-10-29 步驟跟著網址走） */
  routeCampus?: string
  /** 隱私權政策已發布時由頁面傳 '/privacy'（沒發布傳 null） */
  policyPath?: string | null
}>()

const form = reactive({
  campus: props.routeCampus || '',
  parentName: '',
  phone: '',
  childName: '',
  childBirthdate: '',
  email: '',
  expectedStart: '',
  referralSources: [] as string[]
})

// 第幾步由網址決定（2026-10-29）：原本「下一步」只在元件裡切換，網址停在 /visit，重新整理回到第一步、
// 上一頁直接離開預約頁。現在下一步＝換到 /visit/<校>、更換校區＝回 /visit，頁面元件不重掛（pages/visit/[[key]].vue）。
const step = computed<1 | 2>(() => props.routeCampus ? 2 : 1)
const router = useRouter()
// 選校卡被點選就記住這一校（cookie ivy_campus）；流程不變，不自動選校。
const remembered = useRememberedCampus()
const rememberCampus = (key: string) => remembered.remember(key, props.campuses.map(campus => campus.key))
const stageRef = ref<HTMLElement | null>(null)
const titleRef = ref<HTMLElement | null>(null)
const asideRef = ref<HTMLElement | null>(null)
const pickerRef = ref<HTMLElement | null>(null)
const formRef = ref<HTMLFormElement | null>(null)
const errorRef = ref<HTMLElement | null>(null)
const resultRef = ref<HTMLElement | null>(null)
const fieldErrors = ref<VisitErrors>({})

const selectedCampusKey = computed(() => form.campus)
const { data: bookingConfig, pending: bookingPending, error: bookingError, refresh: refreshBookingConfig } = useCampusBooking(selectedCampusKey)
const action = computed(() => resolveBookingAction(form.campus || null, bookingConfig.value ?? null, Boolean(bookingError.value)))
const runtimeConfig = useRuntimeConfig()
// 聯絡步驟的主要按鈕（LINE／電話／外部網站）和 BookingCta 一樣自己回報
// 點擊並標 data-booking-cta：外部網站的網址全站點擊統計認不出來。
function trackContactAction(event: MouseEvent) {
  reportBookingActionClick(action.value.kind, form.campus || null, event.currentTarget as Element | null, runtimeConfig.public.telemetryEnabled)
}
// 2026-10-02 業主裁定官網預約不用勾選同意；預約文案發布了個資使用說明時，表單仍給閱讀入口。
const privacyNotice = computed(() => bookingConfig.value?.privacy_notice ?? null)
const privacyEntry = computed(() => formPrivacyEntry(Boolean(props.policyPath), Boolean(privacyNotice.value)))

// 機器人驗證（Cloudflare Turnstile，使用者 2026-09-29 裁定）：部署設定了
// site key，公開預約設定才會帶出來；沒有就完全不載入、表單維持原樣。token
// 只能用一次，送出失敗就重置元件，讓家長重新驗證後再送。
const turnstileSiteKey = computed(() => bookingConfig.value?.turnstile_site_key ?? null)
const turnstileRef = ref<HTMLElement | null>(null)
const turnstileToken = ref('')
// 驗證元件目前的狀態：載入中（或已顯示、等家長通過）、腳本載入失敗（或太久沒回應）、元件回報驗證失敗。
const turnstileState = ref<'waiting' | 'load-failed' | 'check-failed'>('waiting')
// 按了送出卻被機器人驗證擋下時的說明；下次按送出、換校區就清掉。
const turnstileBlocked = ref('')
// 每被擋一次加一，當說明那一段的 key：文字相同時也換成新的一段，讀屏才會再念一次。
const turnstileBlocks = ref(0)
const turnstileBoxRef = ref<HTMLElement | null>(null)
let turnstileApi: TurnstileApi | null = null
let turnstileWidgetId: string | null = null
let turnstileHost: HTMLElement | null = null
// 這一次載入與渲染：onMounted 與 watch 可能同時觸發、按「重新載入驗證」時上一次可能還沒結束，都只能渲染一次。
let turnstileMounting: { host: HTMLElement } | null = null
let turnstileActive = false
// 驗證約 1.5 MB，只看場次的家長用不到：等家長碰了表單、驗證框快進畫面或按了送出才載入；之後換校也照載。
const turnstileWanted = ref(false)
const TURNSTILE_NEAR = '300px 0px'
let turnstileNear: IntersectionObserver | null = null
function wantTurnstile() {
  turnstileWanted.value = true
  turnstileNear?.disconnect()
  turnstileNear = null
}
function watchTurnstileNear() {
  turnstileNear?.disconnect()
  turnstileNear = null
  const box = turnstileBoxRef.value
  if (!turnstileActive || !box || turnstileWanted.value) return
  if (typeof IntersectionObserver === 'undefined') { wantTurnstile(); return }
  turnstileNear = new IntersectionObserver((entries) => { if (entries.some(entry => entry.isIntersecting)) wantTurnstile() }, { rootMargin: TURNSTILE_NEAR })
  turnstileNear.observe(box)
}

function removeTurnstile() {
  if (turnstileApi && turnstileWidgetId) turnstileApi.remove(turnstileWidgetId)
  turnstileWidgetId = null
  turnstileHost = null
  turnstileMounting = null
  turnstileToken.value = ''
}

async function mountTurnstile() {
  const host = turnstileRef.value
  const sitekey = turnstileSiteKey.value
  if (!turnstileActive || !host || !sitekey) { removeTurnstile(); return }
  if (!turnstileWanted.value || turnstileHost === host || turnstileMounting?.host === host) return
  removeTurnstile()
  const mounting = turnstileMounting = { host }
  turnstileState.value = 'waiting'
  const slow = setTimeout(() => { if (turnstileMounting === mounting) turnstileState.value = 'load-failed' }, TURNSTILE_SLOW_MS)
  try {
    const api = await loadTurnstile()
    // 載入期間可能已換校、表單被收起或元件卸載。
    if (turnstileMounting !== mounting || !turnstileActive || turnstileRef.value !== host || turnstileSiteKey.value !== sitekey) return
    turnstileState.value = 'waiting'
    turnstileApi = api
    turnstileWidgetId = api.render(host, {
      sitekey,
      language: 'zh-tw',
      theme: 'light',
      size: 'flexible',
      callback: (token) => { turnstileToken.value = token; turnstileState.value = 'waiting' },
      'expired-callback': () => { turnstileToken.value = '' },
      'timeout-callback': () => { turnstileToken.value = '' },
      'error-callback': () => { turnstileToken.value = ''; turnstileState.value = 'check-failed' }
    }) ?? null
    turnstileHost = host
  } catch {
    if (turnstileMounting === mounting) turnstileState.value = 'load-failed'
  } finally {
    clearTimeout(slow)
    if (turnstileMounting === mounting) turnstileMounting = null
  }
}

function resetTurnstile() {
  turnstileToken.value = ''
  if (turnstileApi && turnstileWidgetId) turnstileApi.reset(turnstileWidgetId)
}

// 驗證框下面那一行（2026-12-22）。原本寫在表單最上方、畫面跟著跳上去，驗證框卻在兩千多 px 以下（390 寬實測）；
// 改成寫在驗證框與送出鈕之間、畫面不動。載入失敗馬上說；元件回報失敗時 Turnstile 會自己重試，等家長按送出才說。
const turnstileNotice = computed(() => {
  if (turnstileState.value === 'load-failed') return `機器人驗證載入失敗，請按「重新載入驗證」再試一次。${callFallback.value}`
  if (!turnstileBlocked.value) return ''
  if (turnstileToken.value) return '機器人驗證完成了，請再按一次「確認預約」。'
  if (turnstileState.value === 'check-failed') return `機器人驗證沒有成功，請按「重新載入驗證」再試一次。${callFallback.value}`
  return `${turnstileBlocked.value}${callFallback.value}`
})
const turnstileReloadable = computed(() => Boolean(turnstileNotice.value) && turnstileState.value !== 'waiting')
function reloadTurnstile() {
  removeTurnstile()
  resetTurnstileLoader()
  void mountTurnstile()
  // 按鈕按下就消失：焦點留在驗證區（沒有場次時送出鈕是停用的，接不住焦點）。
  turnstileBoxRef.value?.focus({ preventScroll: true })
}
async function blockOnTurnstile(message: string) {
  turnstileBlocked.value = message
  turnstileBlocks.value++
  await nextTick()
  submitButtonRef.value?.focus()
}

// 在 LINE 裡預約（2026-11-28，docs/specs/2026-11-28-line-apis-design.md §7.2）：掛載時在背景啟動 LIFF，不阻塞畫面。
// 沒設 LIFF ID 或不是 LINE App 內的瀏覽器就什麼都不做（不載 SDK）。liff.init() 的 Promise 完成前不能改網址：
// 這個元件唯一會改網址的是家長按「更換校區」（changeCampus），那裡會先等 liffReady（最多 3 秒）；完成後網址和路由不同
// （LIFF 第二次轉址沒有整頁重新載入）就用 replace 對齊，並去掉 liff.* 查詢參數。
const liffUsable = ref(false)
let liffReady: Promise<boolean> | null = null
const LIFF_WAIT_MS = 3000
async function startLiff() {
  liffReady = loadLiff(useRuntimeConfig().public.lineLiffId, navigator.userAgent)
  liffUsable.value = await liffReady
  if (!liffUsable.value) return
  const target = liffAlignedPath(window.location, router.currentRoute.value)
  if (target) await navigateTo(target, { replace: true })
}
// 最多等 3 秒讓 LIFF 初始化完成；回傳可不可用（沒啟動或逾時都當不可用）。
function liffSettled(): Promise<boolean> {
  if (!liffReady) return Promise.resolve(false)
  return Promise.race([liffReady, new Promise<boolean>(resolve => setTimeout(resolve, LIFF_WAIT_MS, false))])
}
// 送單前：逾時就不帶 token（預約照常成立，只是不綁 LINE）。
async function liffTokenForSubmit(): Promise<string | null> {
  return (await liffSettled()) ? getLiffIdToken() : null
}
onMounted(() => { void startLiff() })

onMounted(() => { turnstileActive = true; watchTurnstileNear(); void mountTurnstile() })
onBeforeUnmount(() => { turnstileActive = false; watchTurnstileNear(); removeTurnstile() })
watch(turnstileBoxRef, watchTurnstileNear, { flush: 'post' })
watch([turnstileRef, turnstileSiteKey, turnstileWanted], () => { void mountTurnstile() }, { flush: 'post' })

interface PublicVisitSlot { id: string; slot_date: string; start_time: string; end_time: string; remaining: number }
const availableSlots = ref<PublicVisitSlot[]>([])
// SSR 與 hydration 首幀共用載入狀態；掛載後才查場次，避免伺服器先
// 顯示「沒有場次」、瀏覽器卻先顯示載入中而造成節點不一致。
const slotsPending = ref(true)
const slotsError = ref('')
// 各校預約去向（2026-11-18）：這一校的場次讀取成功、畫面真的顯示了「有場次」或「沒有場次」才記。
const resolvedSlotsCampus = ref('')
const availableSlotsPanel = ref<HTMLElement | null>(null)
const emptySlotsPanel = ref<HTMLElement | null>(null)
const selectedVisitDate = ref('')
const selectedSlotId = ref('')
const submittedSlot = ref<PublicVisitSlot | null>(null)
// 送出當下的校區與預約設定：等回應的幾秒內家長可能按上一頁改選別校，結果頁、行事曆與轉換都要用送出的那一份。
const submittedCampus = ref<Campus | null>(null)
const submittedConfig = ref<BookingConfig | null>(null)
const today = ref(taipeiDate())
const birthdateNote = computed(() => childBirthdateNote(form.childBirthdate, today.value))
const expectedStartChoices = computed(() => expectedStartOptions(today.value))
// 預計入學時間是單選、選填：再點一次已選的那一個就取消（規格 X3）。已勾選的 radio 按 Space 不會觸發 click，
// 鍵盤要靠 radio 上另掛的 @keydown.space.prevent 才取消得掉（prevent 擋掉瀏覽器自己的 click，避免連觸發兩次）。
// Gecko 在 keyup 才合成 click，keydown 的 prevent 不一定擋得住（未選的會先選上、再被 click 取消），
// 所以 @keyup.space.prevent 也要掛，只擋預設行為、不呼叫 toggle（否則一次按鍵切換兩次）。
function toggleExpectedStart(value: string) {
  form.expectedStart = form.expectedStart === value ? '' : value
  clearFieldError('expectedStart')
}
const slotDates = computed(() => [...new Set(availableSlots.value.map(slot => slot.slot_date))].sort())
const slotCounts = computed(() => slotCountsByDate(availableSlots.value))
const daySlots = computed(() => availableSlots.value.filter(slot => slot.slot_date === selectedVisitDate.value))
const selectedSlot = computed(() => availableSlots.value.find(slot => slot.id === selectedSlotId.value))
const slotTime = (slot: PublicVisitSlot) => slotRange(slot)
let slotRequest = 0

// 填到一半的資料暫存在這個分頁（sessionStorage，2026-10-29）：手機切去別的 App 回來被瀏覽器重新載入、
// 或不小心重新整理，孩子與家長資料、選好的日期場次都還在。關掉分頁就沒了，預約成功立刻清掉。
// 校區看網址，不從暫存還原；日期場次只在同一校、而且重新讀到的場次裡還有時才放回去。
// 送出用的 key 也一起存（2026-11-12）：伺服器已經建好預約、回應卻在路上斷掉時，家長多半會重新整理再送一次；
// 沿用同一把 key，伺服器就回原本那張收據，不會約成兩筆。
const DRAFT_KEY = 'ivy-visit-draft'
type DraftFields = Omit<typeof form, 'campus'>
interface VisitDraft extends DraftFields { campus: string; visitDate: string; slotId: string; idempotencyKey: string }
let draftSlot: { campus: string; date: string; slotId: string } | null = null
let draftReady = false
// 剛送出成功的那份內容（2026-12-24）：之後按上一頁回選校，欄位還是同一份，不能又寫回暫存；家長真的改了欄位、
// 或另外選了日期要再約，才恢復存檔。只在記憶體裡。
let submittedFields: string | null = null
const fieldsSnapshot = () => JSON.stringify({ ...form, campus: '' })
function readDraft(): Partial<VisitDraft> | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null')
    return value && typeof value === 'object' ? value : null
  } catch { return null }
}
function saveDraft() {
  if (!draftReady || submitted.value) return
  if (submittedFields !== null) {
    if (!selectedVisitDate.value && submittedFields === fieldsSnapshot()) return
    submittedFields = null
  }
  // 場次還沒讀到（或讀取失敗）時，選好的日期場次還在 draftSlot 等著放回去：存檔要沿用它，不然還原文字欄位觸發的
  // 這次存檔會用空白蓋掉，再重新整理一次就不見了（2026-12-24）。換了校區就不沿用。
  const waiting = !selectedVisitDate.value && draftSlot?.campus === form.campus ? draftSlot : null
  const draft: VisitDraft = {
    ...form, referralSources: [...form.referralSources],
    visitDate: waiting?.date ?? selectedVisitDate.value, slotId: waiting?.slotId ?? selectedSlotId.value,
    idempotencyKey: idempotencyKey.value
  }
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)) } catch {}
}
function clearDraft() {
  try { sessionStorage.removeItem(DRAFT_KEY) } catch {}
}
function restoreDraft() {
  const draft = readDraft()
  if (draft) {
    for (const key of ['childName', 'childBirthdate', 'expectedStart', 'parentName', 'phone', 'email'] as const) {
      const value = draft[key]
      if (typeof value === 'string' && !form[key]) form[key] = value
    }
    if (Array.isArray(draft.referralSources) && !form.referralSources.length) {
      form.referralSources = draft.referralSources.filter((value): value is string => typeof value === 'string')
    }
    if (typeof draft.campus === 'string' && typeof draft.visitDate === 'string' && typeof draft.slotId === 'string' && draft.visitDate) {
      draftSlot = { campus: draft.campus, date: draft.visitDate, slotId: draft.slotId }
    }
    const savedKey = restoredIdempotencyKey(draft.idempotencyKey)
    if (savedKey) idempotencyKey.value = savedKey
  }
  draftReady = true
}
// 放回暫存的日期與場次：換日期會清掉場次（下面的 watch），所以先放日期、等 watch 跑完再放場次。
async function restoreDraftSlot(campusKey: string) {
  const saved = draftSlot
  draftSlot = null
  if (!saved || saved.campus !== campusKey || !slotDates.value.includes(saved.date)) return
  selectedVisitDate.value = saved.date
  await nextTick()
  if (availableSlots.value.some(slot => slot.id === saved.slotId && slot.slot_date === saved.date)) selectedSlotId.value = saved.slotId
}
// 程式接手前家長已經填的欄位：接手時會被空白的初始狀態蓋掉，先讀起來、掛載後放回去（比分頁暫存新，優先）。
let prefilled: Partial<DraftFields> = {}
onBeforeMount(() => {
  const value = (id: string) => readPrefilled(document.getElementById(id))
  prefilled = {
    childName: value('child-name'), childBirthdate: value('child-birthdate'), parentName: value('parent-name'),
    phone: value('parent-phone'), email: value('parent-email'),
    expectedStart: readPrefilledChoices('expectedStart')[0] ?? '', referralSources: readPrefilledChoices('referralSources')
  }
})
function restorePrefilled() {
  const { referralSources = [], ...texts } = prefilled
  for (const [key, value] of Object.entries(texts) as [keyof typeof texts, string][]) {
    if (value && !form[key]) form[key] = value
  }
  if (referralSources.length && !form.referralSources.length) form.referralSources = referralSources
  if (referralSources.length || Object.values(texts).some(Boolean)) wantTurnstile()
}
onMounted(() => { restorePrefilled(); restoreDraft() })

// $fetch 預設沒有逾時：訊號很弱（電梯、地下室）時畫面會一直停在「正在讀取…」「正在預約…」（2026-12-22）。逾時走既有的
// 失敗畫面，場次有「重新載入」；$fetch 對 GET 預設會自動再試一次，等待就變兩倍，所以關掉。送單的 key 不變，再按一次若前一次其實成功，伺服器回同一筆，不會約兩次。
const SLOTS_TIMEOUT_MS = 8_000
const SUBMIT_TIMEOUT_MS = 30_000
const REMEMBERED_TIMEOUT_MS = 3_000

async function loadSlots() {
  const request = ++slotRequest
  const campusKey = form.campus
  slotsError.value = ''
  resolvedSlotsCampus.value = ''
  if (action.value.kind !== 'form' || bookingConfig.value?.mode !== 'slots') {
    availableSlots.value = []
    slotsPending.value = false
    return
  }
  slotsPending.value = true
  today.value = taipeiDate()
  try {
    const slots = await $fetch<PublicVisitSlot[]>('/api/website/v1/public/slots', {
      query: newBookingSlotsQuery(campusKey, today.value),
      retry: 0,
      timeout: SLOTS_TIMEOUT_MS
    })
    if (request !== slotRequest) return
    availableSlots.value = slots.filter(slot => slot.remaining > 0).sort((a, b) => `${a.slot_date} ${a.start_time}`.localeCompare(`${b.slot_date} ${b.start_time}`))
    resolvedSlotsCampus.value = campusKey
    if (!slotDates.value.includes(selectedVisitDate.value)) selectedVisitDate.value = ''
    if (!availableSlots.value.some(slot => slot.id === selectedSlotId.value)) selectedSlotId.value = ''
    if (draftSlot) await restoreDraftSlot(campusKey)
  } catch {
    if (request !== slotRequest) return
    availableSlots.value = []
    selectedSlotId.value = ''
    slotsError.value = '場次暫時無法讀取，請重新載入，或直接聯絡園所。'
  } finally {
    if (request === slotRequest) slotsPending.value = false
  }
}

// 「重新載入場次」按下去自己就消失：讀完把焦點交給月曆，還是失敗就回到同一顆按鈕（2026-12-24）。
async function retrySlots() {
  await loadSlots()
  await nextTick()
  const next = availableSlotsPanel.value?.querySelector<HTMLElement>('input:not(:disabled)')
    ?? emptySlotsPanel.value?.querySelector<HTMLElement>('button')
    ?? emptySlotsPanel.value
  next?.focus()
}

let slotsMounted = false
onMounted(() => { slotsMounted = true; void loadSlots() })
watch([() => form.campus, () => bookingConfig.value?.mode], () => {
  if (slotsMounted) void loadSlots()
})
watch(selectedVisitDate, () => { selectedSlotId.value = ''; clearFieldError('visitDate'); clearFieldError('slotId') })
// 內容興趣統計：預約表單走到哪一步（匿名，只記走到了，不記填的內容）。還原填到一半的資料也算走到過。
watch(selectedVisitDate, (value) => { if (value) trackEngagementAction(FORM_ACTIONS.date) })
watch(selectedSlotId, (value) => { if (value) trackEngagementAction(FORM_ACTIONS.slot) })
watch(() => Boolean(form.parentName || form.childName || form.phone || form.email), (started) => { if (started) trackEngagementAction(FORM_ACTIONS.contact) })
// 只有 DOM 顯示這一校已成功讀取的場次結果才計入。讀取失敗、切校中的舊回應都不算無場次。
watch([availableSlotsPanel, emptySlotsPanel, resolvedSlotsCampus, () => props.routeCampus], ([available, empty, campus, routeCampus]) => {
  if (!campus || campus !== routeCampus) return
  if (available) trackEngagementAction(SLOTS_AVAILABLE, campus)
  if (empty) trackEngagementAction(FORM_ACTIONS.noSlots, campus)
}, { flush: 'post' })
onBeforeUnmount(() => { slotsMounted = false; slotRequest++ })

const submitted = ref(false)
const resultStatus = ref<string | null>(null)
const receiptId = ref('')
const managePath = ref<string | null>(null)
const linkCopied = ref(false)
// LINE 等內建瀏覽器可能不給寫剪貼簿：失敗時把完整網址印出來讓家長長按複製（2026-10-12）。
const linkCopyFailed = ref(false)
const manageUrl = computed(() => managePath.value && import.meta.client ? new URL(managePath.value, window.location.origin).href : '')
// 用 LINE 接收通知（2026-11-16）：按下去時用修改連結裡的 token 換家長 session。
const manageToken = computed(() => managePath.value ? new URLSearchParams(managePath.value.split('#')[1] ?? '').get('token') : null)
// 預約當下用 LIFF 綁了 LINE（2026-11-28）：回應的 line_notify；有它時待確認的預約也顯示「已用 LINE 接收通知」。
const lineNotifyResult = ref<LineNotifyInit | null>(null)
const resultKind = computed(() => visitResultKind(resultStatus.value))
const resultCopy = computed(() => visitResultCopy(resultKind.value, {
  emailEnabled: Boolean(submittedConfig.value?.parent_email_enabled),
  email: form.email,
  hasLink: Boolean(managePath.value),
  canChange: submittedCanChange.value
}))
// 這一場約好之後還能不能線上改（2026-12-24）：最短提前時間設得比修改期限短的學校，近的場次約好當下就只能來電改。
const deadlineHours = computed(() => bookingConfig.value?.parent_change_deadline_hours)
const selectedCanChange = computed(() => !selectedSlot.value || canChangeOnline(selectedSlot.value, deadlineHours.value))
const submittedCanChange = computed(() => !submittedSlot.value || canChangeOnline(submittedSlot.value, submittedConfig.value?.parent_change_deadline_hours))

async function copyManageLink() {
  if (!managePath.value) return
  try {
    await navigator.clipboard.writeText(manageUrl.value)
    linkCopied.value = true
    linkCopyFailed.value = false
  } catch {
    linkCopied.value = false
    linkCopyFailed.value = true
  }
}
function selectManageUrl(event: FocusEvent) {
  (event.target as HTMLInputElement).select()
}
const submitting = ref(false)
const submitError = ref<string | null>(null)
// 連線或伺服器失敗時，錯誤在表單頂端、送出鈕在一千多 px 以下：鈕旁再補一行（視覺用，
// 頂端的 role=alert 已經朗讀過）。只給「原封不動再按一次」就好的失敗，稍後再試、
// 其實已送出等情況不顯示。
const submitRetryHint = ref(false)
const submitButtonRef = ref<HTMLButtonElement | null>(null)
// 同一次填寫用同一個 idempotency key；重送（例如網路重試）會安全地
// 回到同一筆案件，不會建立第二筆。只有成功後才換新的 key。重新整理後從分頁暫存拿回同一把（restoreDraft）。
const idempotencyKey = ref(newIdempotencyKey())

const selectedCampus = computed(() => props.campuses.find((c) => c.key === form.campus))
// 側欄與結果頁顯示的校區：送出成功後是約好的那一校，不是目前網址選的。
const shownCampus = computed(() => submitted.value ? submittedCampus.value ?? undefined : selectedCampus.value)
// 這台裝置記住的預約（VisitRememberedNotice）用前台的校名，和選校卡一致。
const campusNameOf = (key: string) => props.campuses.find((c) => c.key === key)?.name
const rememberedHint = useState(VISIT_REMEMBERED_HINT, () => false)
interface RememberedVisit { campus_key: string; slot_date: string; start_time: string; end_time: string }
// 換 key 讓上方「您已預約…」重讀一次。
const rememberedNotice = ref(0)
// 這次預約成功後，這台裝置不再記得的前一筆（cookie 只存最新一筆）。
const replacedVisit = ref<RememberedVisit | null>(null)
async function readRememberedVisit(): Promise<RememberedVisit | null> {
  try {
    const visit = await $fetch<RememberedVisit | null>('/api/website/v1/public/visit-remembered?check=true', { headers: { 'X-Ivy-Parent': '1' }, retry: 0, timeout: REMEMBERED_TIMEOUT_MS })
    return visit && typeof visit.slot_date === 'string' ? visit : null
  } catch { return null }
}
const isSameVisit = (visit: RememberedVisit, campusKey: string, slot: PublicVisitSlot) =>
  visit.campus_key === campusKey && visit.slot_date === slot.slot_date && visit.start_time.slice(0, 5) === slot.start_time.slice(0, 5)
const replacedVisitNote = computed(() => {
  const visit = replacedVisit.value
  if (!visit) return null
  const campus = props.campuses.find(c => c.key === visit.campus_key)
  return {
    text: `這台裝置只會記住最新的一筆預約。先前約的${campus?.name ?? ''} ${shortDateLabel(visit.slot_date)} ${slotRange(visit)}，要改時間或取消請用當時存下的連結${submittedConfig.value?.parent_email_enabled ? '或確認信' : ''}；找不到的話，請來電 `,
    phone: campus?.phone || '園所'
  }
})
// 系統說先前已經約好時，教家長去哪裡改。前端不知道先前那筆有沒有留 Email，不能直接叫他找確認信。
async function earlierVisitHelp(campus: Campus, slot: PublicVisitSlot, emailEnabled: boolean) {
  const visit = await readRememberedVisit()
  if (visit && isSameVisit(visit, campus.key, slot) && form.campus === campus.key) {
    rememberedHint.value = true
    rememberedNotice.value++
    return `要改期或取消，請按上方的「修改或取消預約」。${callLine(campus)}`
  }
  return emailEnabled
    ? `要改期或取消：先前預約有留 Email 的話，請用確認信裡的連結；沒有的話，請直接聯絡園所。${callLine(campus)}`
    : `要改期或取消，請直接聯絡園所。${callLine(campus)}`
}
// 選校卡寫短地址（去掉「高雄市」）：第一步請家長「依生活圈與接送路線選擇」，只給區名比不出來（2026-09-29 評析）。
const shortAddress = (campus: Campus) => campus.address?.replace(/^高雄市/, '') || campus.district
// 送出失敗時的退路：直接打給所選校區。
const callLine = (campus: Campus | undefined) => campus?.phone ? `也可以直接致電${campus.name} ${campus.phone}。` : ''
const callFallback = computed(() => callLine(selectedCampus.value))
// 第一步是薄荷色帶的迎賓區＋照片卡選校；第二步與送出後收成一行頁名，左側改放所選校園。
const isPicking = computed(() => step.value === 1 && !submitted.value)
// 選好的校區不開放線上預約時，第二步是聯絡方式，不是表單。
const secondStepLabel = computed(() => selectedCampus.value && bookingConfig.value && action.value.kind !== 'form' ? '參觀方式' : '參觀資料')

// 選校卡標出各校的參觀方式（2026-10-02）：五校不一定都開放線上選場次，家長在比較校區時
// 就該知道，不必點進第二步才發現要來電。只在瀏覽器讀（SSR 與 hydration 首幀都是空的），
// 文字行先保留高度，讀到之後不推動版面；讀不到的校就不標。
// 讀到的設定放進 useCampusBooking 同一個快取 key（2026-10-20）：選定校區後第二步不再重抓同一校。
const campusActions = ref<Record<string, BookingAction>>({})
const nuxtApp = useNuxtApp()
let campusModesLoading = false
// 每次回到選校只補讀還沒有結果的學校（2026-12-24）：原本第一次讀不到（API 剛好重啟）就整個造訪都不再試。
async function loadCampusModes() {
  const missing = props.campuses.filter(campus => !campusActions.value[campus.key])
  if (campusModesLoading || !missing.length) return
  campusModesLoading = true
  const entries = await Promise.all(missing.map(async (campus) => {
    try {
      const config = await loadCampusBooking(nuxtApp, campus.key)
      return [campus.key, resolveBookingAction(campus.key, config)] as const
    } catch {
      return [campus.key, null] as const
    }
  }))
  campusActions.value = { ...campusActions.value, ...Object.fromEntries(entries.filter((entry): entry is readonly [string, BookingAction] => Boolean(entry[1]))) }
  campusModesLoading = false
}
onMounted(() => {
  watch(isPicking, (picking) => { if (picking) void loadCampusModes() }, { immediate: true })
})
function campusModeLabel(campus: Campus): string {
  const kind = campusActions.value[campus.key]?.kind
  if (kind === 'form') return '可線上預約'
  if (kind === 'line') return 'LINE 洽詢'
  if (kind === 'external') return '外部網站預約'
  if (kind === 'phone' || kind === 'paused') return campus.phone ? '來電洽詢' : ''
  return ''
}
const campusChoiceLabel = (campus: Campus) => [campus.name, campus.address || campus.district, campusModeLabel(campus)].filter(Boolean).join('，')
// 來電或暫停線上預約的校區，卡片上直接給撥號（2026-10-29）：原本要先選卡、按「下一步」才看到致電鈕，
// 正式站五校只有義華開放線上選場次。號碼的取法同首頁五校卡（campusVisitCta：預約設定的號碼優先，
// 沒有才用五校介紹的電話）。卡片本身照舊可以選、進第二步。LINE 與外部網站仍在第二步，說明文字放得下。
function campusCall(campus: Campus): { href: string; number: string } | null {
  const action = campusActions.value[campus.key]
  if (action?.kind !== 'phone' && action?.kind !== 'paused') return null
  const cta = campusVisitCta(campus, action)
  return cta.kind === 'phone' ? { href: cta.href, number: cta.phone! } : null
}
// 可線上預約的校區，卡片上也給撥號（2026-11-04 TA 檢視）：原本只有來電的四校卡片有電話，義華要選卡、
// 進第二步才看得到號碼。號碼用五校介紹的電話，排在「可線上預約」旁邊。
function onlineCall(campus: Campus): { href: string; number: string } | null {
  return campusActions.value[campus.key]?.kind === 'form' && telHref(campus.phone) ? { href: telHref(campus.phone)!, number: campus.phone } : null
}

// 送出列直接寫出這次要預約的日期與場次，按下前最後確認一次。
const bookingSummary = computed(() => selectedSlot.value
  ? [shortDateLabel(selectedSlot.value.slot_date), slotTime(selectedSlot.value)]
  : [])
// 線上 parent_email_enabled 為 false 時不會寄信：欄位說明不能承諾確認信。Email 選填（2026-11-13），兩句都以「有填的話」開頭。
// 這校開了 LINE 通知型訊息（2026-11-25）：沒填 Email 的家長會用手機號碼在 LINE 收到通知，送出前就要講。
// 不保證一定收到（家長的 LINE 要綁這支號碼、沒拒收），所以寫「綁定這支號碼的 LINE」。
const emailPnpHint = computed(() => {
  const base = bookingConfig.value?.parent_email_enabled
    ? '有填的話，確認信與修改連結會寄到這裡。'
    : '有填的話，園所可以用 Email 聯絡您；修改連結會顯示在預約完成頁。'
  return bookingConfig.value?.line_pnp_enabled
    ? `${base}沒填的話，預約確認、提醒與修改連結會用 LINE 通知型訊息傳到綁定這支手機號碼的 LINE。`
    : base
})
// 在 LINE 裡預約（2026-11-28）：這校開了 LIFF 而且 LIFF 可用，預約當下就綁 LINE，多一句說明。
const emailHint = computed(() => bookingConfig.value?.line_liff_enabled && liffUsable.value ? `${emailPnpHint.value}預約通知也會傳到您的 LINE。` : emailPnpHint.value)

async function focusStage() {
  await nextTick()
  stageRef.value?.focus({ preventScroll: true })
  // 960px 以下側欄收成表單上方一條：捲到側欄上面那行頁名（「預約校園參觀」，它和側欄都沒有 scroll-margin，
  // 只讓出 html 的 scroll-padding），頁名、所選校區與「更換校區」才不會卡在頁首膠囊底下；.visit-stage 的
  // scroll-margin 再疊上去會多捲一段、把側欄捲走。桌機兩欄照舊捲 stage。
  // 2026-10-13：原本捲到側欄本身，390 寬按「下一步」後頁名剛好一半壓在浮動膠囊底下。
  const target = !isPicking.value && asideRef.value && matchMedia('(max-width: 960px)').matches ? (titleRef.value ?? asideRef.value) : stageRef.value
  target?.scrollIntoView({ block: 'start', behavior: 'instant' })
}

// 伺服器渲染時剛好讀不到這一校的設定（API 部署或重啟的幾十秒）：Nuxt 接手時已有錯誤就不會重抓，畫面會一直停在
// 「暫時無法載入」。隔幾秒自己重讀，最多兩次；家長已按重新載入、換校或離開就不再試（2026-12-22）。
const BOOKING_RETRY_DELAYS = [2_000, 6_000]
let bookingRetryTimer: ReturnType<typeof setTimeout> | undefined
function scheduleBookingRetry(attempt = 0) {
  const delay = BOOKING_RETRY_DELAYS[attempt]
  clearTimeout(bookingRetryTimer)
  if (!bookingError.value || delay === undefined) return
  const campusKey = form.campus
  bookingRetryTimer = setTimeout(async () => {
    if (!bookingError.value || bookingPending.value || form.campus !== campusKey) return
    await refreshBookingConfig()
    scheduleBookingRetry(attempt + 1)
  }, delay)
}
onMounted(() => scheduleBookingRetry())
// 從選校進第二步才讀失敗的，也照樣隔幾秒重讀；每進一次第二步最多排一輪。
let retryOnEntry = false
watch([bookingPending, bookingError], ([pending, error]) => {
  if (!retryOnEntry || pending || !error) return
  retryOnEntry = false
  scheduleBookingRetry()
})
// 回選校再點同一校：校區沒變，不會自己重讀，上次的錯誤要在這裡重試。
async function retryFailedLoads() {
  if (bookingError.value) {
    clearTimeout(bookingRetryTimer)
    await refreshBookingConfig()
    await loadSlots()
  } else if (slotsError.value) await loadSlots()
}
onBeforeUnmount(() => clearTimeout(bookingRetryTimer))

async function retryBookingConfig() {
  clearTimeout(bookingRetryTimer)
  await refreshBookingConfig()
  await loadSlots()
  await focusStage()
}

// 進第二步＝換到 /visit/<校>；網址一變，下面的 watch 換校區、聚焦第二步。
// 2026-11-13 起選校卡本身就是連到 /visit/<校> 的 NuxtLink，點一下就進第二步（原本要先選卡、再按「下一步」），
// 所以這裡不再有進第二步的函式；同一個頁面元件換網址不重掛，填過的資料留著，沒開 JS 連結也走得到。

async function changeCampus() {
  if (submitting.value) return
  // liff.init() 完成前不能改網址（官方規則）；但同送單最多等 3 秒，初始化卡住時按鈕不能從此沒反應（2026-12-08 審查）。
  await liffSettled()
  await router.push('/visit')
}

async function focusPicker() {
  await focusStage()
  // 從第二步回來（更換校區、上一頁）：焦點回到剛才那所校園的卡片連結，鍵盤與讀屏接著往下比其他校。
  const last = form.campus ? pickerRef.value?.querySelector<HTMLElement>(`.visit-campus-link[data-key="${form.campus}"]`) : null
  last?.focus({ preventScroll: true })
  // 矮螢幕（320x568）捲到 stage 頂端後，剛才那張卡（例如第三張）還在畫面下方：補捲到看得見為止。
  last?.closest('.visit-campus-choice')?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}

// 送出成功後又換了網址（上一頁回選校、下一頁、更換校區）：收起結果、重新讀場次，填過的資料留著，
// 要再約另一校不必重打。暫存已在成功時清掉，這時再改欄位才會重新存。
function resetResult() {
  submitted.value = false
  resultStatus.value = null
  receiptId.value = ''
  managePath.value = null
  lineNotifyResult.value = null
  submittedSlot.value = null
  submittedCampus.value = null
  submittedConfig.value = null
  replacedVisit.value = null
  linkCopied.value = false
  linkCopyFailed.value = false
  selectedVisitDate.value = ''
  selectedSlotId.value = ''
}

watch(() => props.routeCampus, async (key) => {
  if (submitted.value) {
    resetResult()
    void loadSlots()
  }
  if (key) {
    const sameCampus = form.campus === key
    form.campus = key
    retryOnEntry = true
    if (sameCampus) void retryFailedLoads()
    await focusStage()
  } else {
    await focusPicker()
  }
})

// 結果不是「預約成功」（例如最後一個名額剛被約走）時，回到同一校的表單重選場次；網址本來就是 /visit/<校>。
async function bookAgain() {
  resetResult()
  await loadSlots()
  await focusStage()
}

// 從結果畫面按「修改或取消預約」到管理頁，改好再按上一頁：瀏覽器原樣還原離開前的畫面（bfcache），場次與「加入行事曆」
// 都還是改之前的（2026-12-22）。收起結果，上方「您已預約…」（VisitRememberedNotice）會讀到最新的場次。
// 只管從那顆按鈕離開的：從 LINE、行事曆回來的家長還要看結果、複製連結。
let leftForManage = false
function markLeftForManage() {
  leftForManage = true
}
function onPageShow(event: PageTransitionEvent) {
  if (event.persisted && leftForManage && submitted.value) void bookAgain()
  leftForManage = false
}
onMounted(() => window.addEventListener('pageshow', onPageShow))
onBeforeUnmount(() => window.removeEventListener('pageshow', onPageShow))

// 手機直拿時月曆在上、場次在下：點了月曆下半的日子，場次常在畫面外（390×844 點第一列就在約 1028px）。
// 選好日子後把第一個場次捲進畫面；已經看得到就不動（桌機兩欄並排，場次本來就在旁邊）。
const slotListRef = ref<HTMLElement | null>(null)
async function revealSlots() {
  await nextTick()
  const list = slotListRef.value
  const first = list?.querySelector<HTMLElement>('.visit-slot-options label') ?? list
  if (!list || !first || first.getBoundingClientRect().bottom <= window.innerHeight) return
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
  list.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'instant' })
}

// 讀屏的錯誤清單只在按下送出那一次寫入（2026-12-24）：原本綁著目前所有錯誤，家長每補一欄、打第一個字就整段重念。
// 單欄的錯誤各欄自己有 aria-describedby。key 每次加一，內容相同也會再念；全部補完就拿掉。
const invalidSummary = ref('')
const invalidSummaries = ref(0)
function announceErrors() {
  invalidSummary.value = errorSummary(fieldErrors.value)
  invalidSummaries.value++
}
watch(() => Object.keys(fieldErrors.value).length, (count) => { if (!count) invalidSummary.value = '' })

function clearFieldError(field: VisitField) {
  delete fieldErrors.value[field]
}

function checkField(field: VisitField) {
  if (field === 'phone') form.phone = normalizeVisitPhone(form.phone)
  if (field === 'email') form.email = normalizeVisitEmail(form.email)
  const message = validateVisitContact(form)[field]
  if (message) fieldErrors.value[field] = message
  else clearFieldError(field)
}

// 點下一個控制項時，輸入框在按下（mousedown，觸控點擊也會補發）的當下就 blur：這時插入
// 錯誤訊息，下方版面被推下約 31px，放開時已不在按下的位置，那次點擊落空——電話填錯直接點
// 同意框要點兩次、Email 填錯直接按送出沒反應（2026-09-30 E2E）。按住期間先記下要驗的欄位，
// 放開、click 跑完再驗。送出時 onSubmit 會整份重驗，不靠這裡。
let pointerHeld = false
const heldChecks = new Set<VisitField>()
function holdPointer(event: MouseEvent) { if (event.button === 0) pointerHeld = true }
function releasePointer() {
  if (!pointerHeld) return
  pointerHeld = false
  setTimeout(() => {
    for (const field of heldChecks) checkField(field)
    heldChecks.clear()
  })
}
function checkFieldOnBlur(field: VisitField) {
  if (pointerHeld) heldChecks.add(field)
  else checkField(field)
}
// 從連結或圖片拖出去不會有 mouseup，只有 dragend；Mac 的 Ctrl+點開出右鍵選單也會吞掉 mouseup。
const pointerListeners = [['mousedown', holdPointer], ['mouseup', releasePointer], ['dragend', releasePointer], ['contextmenu', releasePointer]] as const
onMounted(() => { for (const [type, listener] of pointerListeners) document.addEventListener(type, listener, true) })
onBeforeUnmount(() => { for (const [type, listener] of pointerListeners) document.removeEventListener(type, listener, true) })

// 手機鍵盤的「前往／Enter」會隱式送出表單，還沒填的欄位一次全變紅：觸控裝置上改成
// 跳到下一欄（最後一欄就收起鍵盤），只有按「確認預約」才送出。桌機鍵盤維持
// Enter 送出。注音、倉頡選字也用 Enter 確認，組字中（Safari 的 keyCode 229）不攔。
function onEnterKey(event: KeyboardEvent) {
  focusNextFieldOnEnter(event, formRef.value)
}

async function focusError() {
  await nextTick()
  errorRef.value?.focus()
}

watch(() => form.campus, () => {
  submitError.value = null
  turnstileBlocked.value = ''
  selectedSlotId.value = ''
  selectedVisitDate.value = ''
  fieldErrors.value = {}
})
watch([form, selectedVisitDate, selectedSlotId, idempotencyKey], saveDraft, { deep: true })

const FORM_CLOSED_MESSAGE = '這個校區目前不接受線上預約表單，請改用其他聯絡方式。'

async function onSubmit() {
  if (submitting.value || bookingPending.value || slotsPending.value || action.value.kind !== 'form' || !selectedCampus.value) return
  trackEngagementAction(FORM_ACTIONS.submit)
  wantTurnstile()
  submitError.value = null
  submitRetryHint.value = false
  turnstileBlocked.value = ''
  form.parentName = form.parentName.trim()
  form.childName = form.childName.trim()
  form.email = normalizeVisitEmail(form.email)
  form.phone = normalizeVisitPhone(form.phone)
  fieldErrors.value = validateVisitContact(form, taipeiDate())
  if (!selectedVisitDate.value) fieldErrors.value.visitDate = '請選擇參觀日期。'
  else if (!selectedSlot.value || selectedSlot.value.slot_date !== selectedVisitDate.value) fieldErrors.value.slotId = '請選擇這一天的參觀場次。'
  if (Object.keys(fieldErrors.value).length) {
    trackEngagementAction(FORM_ACTIONS.invalid)
    announceErrors()
    await nextTick()
    focusFirstInvalidField(formRef.value)
    return
  }
  if (turnstileSiteKey.value && !turnstileToken.value) {
    // Managed 模式多半自動通過；Cloudflare 有疑慮時會出現方框，要家長自己勾。
    await blockOnTurnstile('機器人驗證還沒完成。上面有方框時請先勾選，打勾後再按一次「確認預約」。')
    return
  }

  submitting.value = true
  // 送出中欄位整組停用：在欄位裡按 Enter 送出的人，焦點先移到送出鈕，才不會掉到網頁最外層（2026-12-24）。
  if (formRef.value?.contains(document.activeElement)) submitButtonRef.value?.focus({ preventScroll: true })
  // 送出前把暫存寫好（含這次用的 key）：回應沒收到、家長重新整理時才接得回同一筆。
  saveDraft()
  // 伺服器 422 指出欄位時，等送出中的 fieldset 解除 disabled 再把焦點交給第一個出錯的欄位（比照上面的前端驗證）。
  let focusInvalidField = false
  let botCheckRejected = false
  const sentCampus = selectedCampus.value
  const sentSlot = { ...selectedSlot.value! }
  const sentConfig = bookingConfig.value ?? null
  const sentEntry = ctaEntryOf(formRef.value)
  // 換校會重置驗證框，token 也要先留著。
  const sentToken = sentConfig?.turnstile_site_key ? turnstileToken.value : undefined
  try {
    // 成功後 cookie 會換成這一筆，先問清楚原本記住的是哪一筆。一定要等它結束再送：查詢若回「已失效」會清 cookie，晚到會清掉新的。
    const earlierVisit = rememberedHint.value || bookedInTab() ? await readRememberedVisit() : null
    // 送單當下才取 LIFF 的 ID token；只跟著這次送單送到自己的 API，不存、不進統計。
    const lineIdToken = await liffTokenForSubmit()
    const created = await $fetch<{ receipt_id: string; status: string; manage_path: string | null; line_notify?: LineNotifyInit | null }>('/api/website/v1/public/visit-requests', {
      method: 'POST',
      timeout: SUBMIT_TIMEOUT_MS,
      headers: { 'Idempotency-Key': idempotencyKey.value },
      body: {
        campus_key: sentCampus.key,
        config_version: sentConfig?.version ?? 0,
        parent_name: form.parentName,
        phone: form.phone,
        child_name: form.childName,
        child_birthdate: form.childBirthdate,
        // 選填：沒填就整個欄位不帶（後端是 EmailStr | None，空字串會被當成格式錯誤）。
        ...(form.email ? { email: form.email } : {}),
        referral_sources: form.referralSources,
        ...(form.expectedStart ? { expected_start: form.expectedStart } : {}),
        slot_id: sentSlot.id,
        ...(lineIdToken ? { line_id_token: lineIdToken } : {}),
        turnstile_token: sentToken
      }
    })
    // 用 server 回的實際狀態決定文案，不要從 mode 推斷：只有 confirmed 才能
    // 說「預約成立」——規格 197。
    submittedSlot.value = sentSlot
    submittedCampus.value = sentCampus
    submittedConfig.value = sentConfig
    resultStatus.value = created?.status ?? null
    receiptId.value = created?.receipt_id || idempotencyKey.value
    managePath.value = created?.manage_path ?? null
    lineNotifyResult.value = created?.line_notify?.linked ? created.line_notify : null
    // 預約成立時後端發了「這台裝置記住預約」的 cookie（VisitRememberedNotice）：這次造訪再回到選校步驟就查得到。
    if (created?.status === 'confirmed' && created?.manage_path) {
      rememberedHint.value = true
      markBookedInTab()
      replacedVisit.value = earlierVisit && !isSameVisit(earlierVisit, sentCampus.key, sentSlot) ? earlierVisit : null
    }
    linkCopied.value = false
    linkCopyFailed.value = false
    submitted.value = true
    clearDraft()
    submittedFields = fieldsSnapshot()
    // 內容興趣統計：這次造訪送出了預約（匿名，只用來看「看過什麼內容的造訪比較會預約」）。
    trackEngagementAction(BOOKED_ACTION)
    // GA4 generate_lead／Meta Pixel Lead（2026-11-12）：只有伺服器回「預約成立」（confirmed）才算，
    // 待人工確認或其他狀態不送；參數只有白名單的校區代碼與入口代碼（沒設 ID 或 DNT／GPC 時這行什麼都不做）。
    if (created?.status === 'confirmed') reportBookingLead(sentCampus.key, sentEntry, created.receipt_id)
    idempotencyKey.value = newIdempotencyKey()
    await nextTick()
    // 結果區塊比一屏高：直接 focus() 會被瀏覽器捲到置中，狀態與標題落在膠囊底下或畫面外。
    // 比照 focusStage，先不捲動地聚焦，再把頂端對齊到頁首下方（.visit-result 手機不另加 scroll-margin）。
    resultRef.value?.focus({ preventScroll: true })
    resultRef.value?.scrollIntoView({ block: 'start', behavior: 'instant' })
  } catch (err: any) {
    const detail = err?.data?.detail
    const code = typeof detail === 'object' ? detail.code : null
    if (form.campus !== sentCampus.key && code !== 'IDEMPOTENCY_CONFLICT' && code !== 'ALREADY_BOOKED') {
      // 等回應時已改選別校：原本「請選擇其他時段」這類說明會被當成在講現在這一校。
      // 斷線、逾時或 5xx 時不知道伺服器收到了沒有，不能說沒約成。
      const status = err?.response?.status
      submitError.value = status && status < 500
        ? `剛才送出的${sentCampus.name}預約沒有完成，要約${sentCampus.name}請重新選校再送一次。${callLine(sentCampus)}`
        : `剛才送出的${sentCampus.name}預約沒有收到結果，可能已經約成了，請先聯絡${sentCampus.name}確認${sentCampus.phone ? `（${sentCampus.phone}）` : ''}。`
    } else if (code === 'BOOKING_CONFIG_CHANGED') {
      submitError.value = '這個校區的預約設定剛剛更新了，請確認以下資訊後再送出一次。'
      await refreshBookingConfig()
      await loadSlots()
      // 改成來電、LINE 或暫停時一樣回「設定已更新」，但畫面上已經沒有表單可以再送（2026-12-24）。
      if (bookingError.value) submitError.value = '這個校區的預約設定剛剛更新了，請重新載入參觀方式，或直接聯絡園所。'
      else if (action.value.kind !== 'form') submitError.value = FORM_CLOSED_MESSAGE
    } else if (slotUnavailableMessage(code)) {
      submitError.value = slotUnavailableMessage(code)!
      await loadSlots()
      selectedSlotId.value = ''
    } else if (code === 'IDEMPOTENCY_CONFLICT') {
      // 同一把 key 但內容不同：代表前一次其實已經送出成功了。叫使用者
      // 「再試一次」只會永遠卡住，要換一把新 key 才送得出去。
      idempotencyKey.value = newIdempotencyKey()
      submitError.value = `您先前那一次其實已經預約成功了，不要重複送出。${await earlierVisitHelp(sentCampus, sentSlot, Boolean(sentConfig?.parent_email_enabled))}`
    } else if (code === 'ALREADY_BOOKED') {
      // 同一支電話已經約了這個場次（上一次其實送成功了，或成功後按上一頁又送一次）：不是失敗，不用再送。
      // 一支電話一個場次只有一筆，第二個孩子沒有地方填：講清楚還沒登記，請家長來電。
      submitError.value = `這支電話已經預約過這個場次了，不用再送一次。要帶另一個孩子一起來，請來電告訴園所。${await earlierVisitHelp(sentCampus, sentSlot, Boolean(sentConfig?.parent_email_enabled))}`
    } else if (code === 'BOT_CHECK_FAILED') {
      if (turnstileSiteKey.value) botCheckRejected = true
      else {
        // 這一頁讀到的設定還沒有驗證（金鑰剛設好）：重讀設定讓驗證框出現，說明寫在上方，驗證框旁還沒有地方可寫。
        submitError.value = serverMessage(detail, '請完成機器人驗證後再送出。')
        await refreshBookingConfig()
      }
    } else if (code === 'BOOKING_LIMIT') {
      // 每個網路的時段占位上限或每校每小時上限；伺服器的訊息會說是哪一種。
      submitError.value = serverMessage(detail, '目前線上預約人數較多，請稍後再試，或直接來電洽詢園所。')
    } else if (code === 'RATE_LIMITED') {
      submitError.value = `送出太多次了，請稍後再試一次。${callFallback.value}`
    } else if (code === 'BOOKING_UNAVAILABLE') {
      submitError.value = FORM_CLOSED_MESSAGE
      await refreshBookingConfig()
      await loadSlots()
    } else if (err?.response?.status === 429) {
      submitError.value = `送出太多次了，請稍後再試一次。${callFallback.value}`
    } else if (err?.response?.status === 422) {
      const fields = apiFieldErrors(detail)
      if (Object.keys(fields).length) {
        fieldErrors.value = { ...fieldErrors.value, ...fields }
        submitError.value = '有幾個欄位需要修正，請看標示的地方。'
        announceErrors()
        focusInvalidField = true
      } else {
        submitError.value = '部分資料格式有誤，請檢查寶貝生日、Email、聯絡電話與必填欄位。'
      }
    } else {
      submitError.value = `送出失敗，請稍後再試一次；您填寫的內容還保留著。${callFallback.value}`
      submitRetryHint.value = true
    }
    // 失敗時完全不清空 form 的任何欄位——使用者不用重打一次。Turnstile
    // token 只能用一次（伺服器可能已經驗過），重置元件讓家長重新驗證。
    resetTurnstile()
    if (!submitRetryHint.value && !focusInvalidField) await focusError()
  } finally {
    submitting.value = false
  }
  if (focusInvalidField) {
    await nextTick()
    if (!focusFirstInvalidField(formRef.value)) await focusError()
  }
  // 原封不動再按一次就好的失敗：焦點留在送出鈕（鈕旁有提示，頂端 role=alert 照樣朗讀）。
  // 焦點跳到頂端錯誤會把手機畫面往上捲一千八百多 px，要再捲回來才按得到送出（2026-10-12）。
  if (submitRetryHint.value && submitError.value) {
    await nextTick()
    submitButtonRef.value?.focus()
  }
  // 伺服器說驗證沒過也一樣：說明在驗證框旁邊，畫面不跳走。
  if (botCheckRejected) await blockOnTurnstile('機器人驗證沒有通過。上面有方框時請先勾選，重新打勾後再按一次「確認預約」。')
}

</script>

<template>
  <section class="visit-page" data-cta-entry="visit_page" :data-campus-key="shownCampus?.key ?? form.campus" :data-step="submitted ? 'result' : step">
    <header class="visit-welcome">
      <div v-if="isPicking" class="visit-ghost" aria-hidden="true"><span>預約</span><span>參觀</span></div>
      <div class="container visit-welcome-inner">
        <div class="visit-welcome-copy">
          <p v-if="isPicking" class="visit-eyebrow">預約校園參觀</p>
          <h1 id="visit-title" ref="titleRef"><template v-if="isPicking"><span>帶著好奇</span><br><span>來校園走走</span></template><template v-else>{{ shownCampus ? `預約參觀${shownCampus.name}` : '預約校園參觀' }}</template></h1>
        </div>
        <figure v-if="isPicking" class="visit-welcome-photo">
          <!-- 橫拿手機把照片藏起來（visit-booking.css），這時換成 1×1 透明圖，不下載原圖；直拿手機 2026-11-13 起有照片（色帶右半）。
               不用 loading="lazy"：桌機這張是 LCP，lazy 會延後抓取、降低優先權。 -->
          <picture>
            <source media="(max-width: 960px) and (max-height: 500px) and (orientation: landscape)" srcset="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">
            <source v-if="welcomeAvifSrcset" type="image/avif" :srcset="welcomeAvifSrcset" :sizes="welcomePhoto.sizes">
            <img v-bind="welcomePhoto" alt="孩子們笑著指向前方" decoding="async">
          </picture>
        </figure>
      </div>
    </header>
    <div class="container visit-content">
      <div class="visit-shell">
        <aside v-if="!isPicking && shownCampus" ref="asideRef" class="visit-campus-aside" aria-label="所選校園">
          <div class="visit-aside-card">
            <span class="visit-aside-photo"><ResponsivePicture :key="shownCampus.key" v-bind="pickImage(shownCampus.image, shownCampus.imageMedia, '(max-width: 960px) 96px, 420px')" alt="" decoding="async" :style="{ objectPosition: shownCampus.panoramaPos || 'center 55%' }" /></span>
            <span class="visit-aside-caption">
              <span class="visit-aside-district">高雄 · {{ shownCampus.district }}</span>
              <strong class="visit-aside-name">{{ shownCampus.name }}</strong>
            </span>
          </div>
          <div class="visit-aside-info">
            <!-- 地址連 Google 地圖（2026-11-04 TA 檢視），同首頁五校卡與頁尾；選校卡本身是 label，地圖連結只放這裡。 -->
            <p><svg class="icon" aria-hidden="true"><use href="#i-map-pin" /></svg><a class="visit-aside-map" :href="campusMapUrl(shownCampus)" target="_blank" rel="noopener noreferrer" :aria-label="`${shownCampus.address}，在 Google 地圖開啟（另開分頁）`">{{ shownCampus.address }}</a></p>
            <a v-if="shownCampus.phone" class="visit-aside-phone" :href="telHref(shownCampus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>{{ shownCampus.phone }}</a>
            <button v-if="!submitted" class="visit-change" type="button" :disabled="submitting" @click="changeCampus">更換校區</button>
          </div>
        </aside>

        <div ref="stageRef" class="visit-stage" tabindex="-1">
          <template v-if="!submitted">
            <VisitRememberedNotice :key="rememberedNotice" :campus-name="campusNameOf" @dismissed="stageRef?.focus({ preventScroll: true })" />
            <ol class="visit-steps" aria-label="預約步驟">
              <li :aria-current="step === 1 ? 'step' : undefined" :class="{ 'is-complete': step === 2 }">
                <button type="button" :disabled="step === 1 || submitting" @click="changeCampus"><span class="visit-step-number">{{ step === 2 ? '✓' : '1' }}</span>選擇校園</button>
              </li>
              <li :aria-current="step === 2 ? 'step' : undefined"><span class="visit-step-number">2</span>{{ secondStepLabel }}</li>
            </ol>

            <section v-if="step === 1" class="visit-pick-step" aria-labelledby="visit-choose-title">
              <h2 id="visit-choose-title">想先認識哪所校園？</h2>
              <!-- 2026-11-13 選校卡是連結，點一下就進這所校園的第二步（/visit/<校>）；「下一步」按鈕與「已選擇○○校」拿掉。
                   校名是連結本體，::after 撐滿整張卡（visit-booking.css）；撥號膠囊疊在它上面，點了只撥號。
                   data-visit-step：同一頁裡換步驟，telemetry 不算成從別處點進預約頁（telemetry.client.ts）。 -->
              <ul ref="pickerRef" class="visit-campus-list" role="list" aria-label="想參觀的校區">
                <!-- 手機版卡片是 96px 高的細條，只露出照片中間約四成，五張都在首屏附近、lazy 也擋不住。
                     DPR 2.5 以上的手機把寬度估成七成（約 2.1 倍密度），挑 800w 不挑 1200w：五張從約 760 KB 降到約
                     400 KB（2026-10-05 效能盤點，手機 LCP 就是第一張）。DPR 2 與桌機照舊。
                     橫拿手機也是細條、一列兩張（2026-10-12），寬度約半個視窗。
                     761px 以上卡片是 3:4 直框、object-fit: cover，橫幅外觀照（約 1.9:1）要畫的寬度是「框高 × 1.92」
                     ≈ 卡寬 × 2.56，不是卡寬（2026-10-13）：桌機卡寬最多約 237px → 620px；761–960 一列三張、卡寬約 30vw → 77vw。
                     原本寫卡寬（260px／30vw），DPR2 桌機只拿到 800w、平板拿到 480w，照片發糊。
                     第一張是 LCP，給 high（其他頁的首圖都有）：預設 Low 時和其他四張同時排隊，手機慢速 4G 量到 3.8 s（2026-10-21）。
                     網址帶校區時直接進第二步、卡片不在首屏，就不搶。 -->
                <li v-for="(campus, i) in campuses" :key="campus.key" class="visit-campus-choice">
                  <span class="visit-campus-card">
                    <span class="visit-campus-photo"><ResponsivePicture v-bind="pickImage(campus.image, campus.imageMedia, '(max-width: 760px) and (min-resolution: 2.5dppx) calc((100vw - 40px) * .7), (max-width: 760px) calc(100vw - 40px), (max-width: 960px) and (max-height: 500px) and (orientation: landscape) calc(50vw - 28px), (max-width: 960px) 77vw, 620px')" alt="" decoding="async" :fetchpriority="i === 0 && !routeCampus ? 'high' : undefined" :style="{ objectPosition: campus.panoramaPos || 'center 55%' }" /></span>
                    <span class="visit-campus-copy"><NuxtLink class="visit-campus-link" :to="`/visit/${campus.key}`" :data-key="campus.key" data-visit-step :aria-label="campusChoiceLabel(campus)" @click="rememberCampus(campus.key)"><strong>{{ campus.name }}</strong></NuxtLink><small>{{ shortAddress(campus) }}</small><span class="visit-campus-modes"><a v-if="campusCall(campus)" class="visit-campus-mode is-call" :href="campusCall(campus)!.href" :data-campus-key="campus.key" :aria-label="`致電${campus.name}預約參觀 ${campusCall(campus)!.number}`"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>{{ campusCall(campus)!.number }}</a><template v-else><span class="visit-campus-mode" :class="{ 'is-online': campusActions[campus.key]?.kind === 'form' }" aria-hidden="true">{{ campusModeLabel(campus) }}</span><a v-if="onlineCall(campus)" class="visit-campus-mode is-call" :href="onlineCall(campus)!.href" :data-campus-key="campus.key" :aria-label="`致電${campus.name} ${onlineCall(campus)!.number}`"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>{{ onlineCall(campus)!.number }}</a></template></span></span>
                    <span class="visit-campus-go" aria-hidden="true"><svg class="icon"><use href="#i-arrow-right" /></svg></span>
                  </span>
                </li>
              </ul>
              <p v-if="!campuses.length" class="visit-status" role="status">目前沒有可供選擇的校區，請稍後再來查看。</p>
            </section>

            <template v-else>
              <p v-if="submitError" ref="errorRef" class="visit-submit-error" role="alert" tabindex="-1">{{ submitError }}</p>
              <p v-if="bookingPending" class="visit-status visit-loading" role="status">正在確認{{ selectedCampus?.name }}的參觀方式…</p>
              <div v-else-if="!selectedCampus" class="visit-status"><p>請先選擇想參觀的校區。</p><button class="button outline" type="button" @click="changeCampus">選擇校區</button></div>
              <section v-else-if="action.kind !== 'form'" class="booking-alt-cta visit-contact-step" aria-labelledby="visit-contact-title">
                <span class="visit-contact-kicker">參觀方式</span>
                <!-- 讀不到參觀方式時標題也寫「歡迎與○○聯絡」：原本標題「參觀方式暫時無法載入」和底下的說明幾乎同一句。
                     這時打電話一定有用、重新載入不一定，致電是主要按鈕、重新載入改外框鈕排在後面（2026-10-13）。 -->
                <h2 id="visit-contact-title">歡迎與{{ selectedCampus.name }}聯絡</h2>
                <p class="visit-status" role="status"><template v-for="(part, k) in punctuationBreaks(action.message || (action.href ? `透過以下方式聯絡園所，一起安排合適的參觀時間。` : '目前無法使用線上表單，請直接聯絡園所確認參觀安排。'))" :key="k"><wbr v-if="k">{{ part }}</template></p>
                <div class="visit-contact-actions">
                  <a v-if="action.href && action.kind !== 'phone'" :data-contact-channel="action.kind" data-booking-cta class="button primary" :href="action.href" target="_blank" rel="noopener noreferrer" @click="trackContactAction"><svg v-if="action.kind === 'line'" class="icon icon-line" aria-hidden="true"><use href="#i-line" /></svg>{{ action.label }}<span class="sr-only">（另開新視窗）</span></a>
                  <!-- 寫出校名與號碼（2026-12-22）：原本只有「致電洽詢」，看不出會撥到哪裡；下面沒有預約電話時的致電鈕一直是這樣寫。 -->
                  <a v-else-if="action.href" data-booking-cta class="button primary" :href="action.href" @click="trackContactAction"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>致電{{ selectedCampus.name }}<span class="visit-call-number">{{ action.phone }}</span></a>
                  <a v-if="telHref(selectedCampus.phone) && (action.kind !== 'phone' || !action.href)" class="button" :class="action.href ? 'outline' : 'primary'" :href="telHref(selectedCampus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>致電{{ selectedCampus.name }}<span class="visit-call-number">{{ selectedCampus.phone }}</span></a>
                  <button v-if="action.kind === 'unavailable'" type="button" class="button" :class="selectedCampus.phone ? 'outline' : 'primary'" @click="retryBookingConfig">重新載入參觀方式</button>
                  <!-- 2026-11-17 LINE 原本是金色致電鈕旁一條底線小字＋↗，像附註；改成和「重新載入」同一種外框鈕，帶 LINE 圖示、和致電鈕等高。
                       這一步與預約成功畫面的按鈕都不放 ↗（使用者要求），另開分頁只留給讀屏的說明。 -->
                  <a v-if="selectedCampus.line && selectedCampus.line !== action.href" class="button outline" data-contact-channel="line" :href="selectedCampus.line" target="_blank" rel="noopener noreferrer"><svg class="icon icon-line" aria-hidden="true"><use href="#i-line" /></svg>LINE 聯絡{{ selectedCampus.name }}<span class="sr-only">（另開新視窗）</span></a>
                </div>
              </section>

              <form v-else ref="formRef" class="booking-form visit-contact-form" novalidate :aria-busy="submitting" @submit.prevent="onSubmit" @keydown.enter="onEnterKey" @focusin="wantTurnstile" @click="wantTurnstile" @change="wantTurnstile">
                <h2>填寫參觀資料</h2>
                <p v-if="action.message" class="visit-config-note">{{ action.message }}</p>
                <fieldset class="visit-form-fields" :disabled="submitting">
                  <legend class="sr-only">寶貝與家長資料</legend>
                  <section v-if="bookingConfig?.mode === 'slots'" class="visit-form-section visit-schedule-section" aria-labelledby="visit-schedule-title">
                    <h3 id="visit-schedule-title">參觀安排</h3>
                    <!-- 停用 JS 時才顯示（visit-booking.css 的 @media (scripting: none)）：沒有 JS 就讀不到場次，請家長直接來電。
                         不執行 JS 的 AI 爬蟲讀到的也是這一段，所以不寫「無法選擇」（和 llms.txt 矛盾，2026-12-22）。 -->
                    <div class="visit-slots-empty visit-slots-nojs" hidden>
                      <p>參觀日期與場次可以在這個頁面選擇；如果沒有出現場次，歡迎直接來電安排。</p>
                      <div v-if="telHref(selectedCampus.phone)" class="visit-contact-actions"><a class="button primary" :href="telHref(selectedCampus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>致電{{ selectedCampus.name }}<span class="visit-call-number">{{ selectedCampus.phone }}</span></a></div>
                    </div>
                    <p v-if="slotsPending" class="visit-status visit-slots-loading" role="status">正在讀取可預約場次…</p>
                    <!-- 沒有場次時重新載入幫不上忙：只給寫出號碼的致電主要按鈕；讀取失敗才加「重新載入場次」外框鈕。
                         說明放進和參觀方式步驟同一種淡色底塊（2026-10-13，原本是一行灰字＋大外框鈕＋沒有號碼的小連結）。 -->
                    <div v-else-if="slotsError || !availableSlots.length" ref="emptySlotsPanel" class="visit-slots-empty" role="status" tabindex="-1">
                      <p><template v-for="(part, k) in punctuationBreaks(slotsError || '目前沒有開放的參觀場次，歡迎直接聯絡園所安排。')" :key="k"><wbr v-if="k">{{ part }}</template></p>
                      <div v-if="telHref(selectedCampus.phone) || slotsError" class="visit-contact-actions"><a v-if="telHref(selectedCampus.phone)" class="button primary" :href="telHref(selectedCampus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>致電{{ selectedCampus.name }}<span class="visit-call-number">{{ selectedCampus.phone }}</span></a><button v-if="slotsError" type="button" class="button" :class="selectedCampus.phone ? 'outline' : 'primary'" @click="retrySlots">重新載入場次</button></div>
                    </div>
                    <div v-else ref="availableSlotsPanel" class="visit-schedule-fields">
                      <div class="visit-date-field"><VisitDatePicker v-model="selectedVisitDate" :counts="slotCounts" :invalid="Boolean(fieldErrors.visitDate)" describedby="visit-date-error" @update:model-value="revealSlots" /><p id="visit-date-error" class="visit-field-error">{{ fieldErrors.visitDate }}</p></div>
                      <fieldset ref="slotListRef" class="visit-slot-list" aria-describedby="visit-slot-error"><legend>預約場次<small>必填</small></legend><p v-if="!selectedVisitDate" class="visit-field-hint">先在月曆選一天，再選當天的場次。</p><div v-else class="visit-slot-options"><label v-for="slot in daySlots" :key="slot.id"><input v-model="selectedSlotId" type="radio" name="slotId" :value="slot.id" required :aria-invalid="Boolean(fieldErrors.slotId)" @change="clearFieldError('slotId')"><span>{{ slotTime(slot) }}</span></label></div><p id="visit-slot-error" class="visit-field-error">{{ fieldErrors.slotId }}</p></fieldset>
                    </div>
                    <p v-if="!slotsPending && !slotsError && availableSlots.length && selectedCampus.phone" class="visit-field-hint visit-other-time">沒有適合的時間？請來電 <a class="visit-inline-link" :href="telHref(selectedCampus.phone)">{{ selectedCampus.phone }}</a> 另約。</p>
                  </section>
                  <p v-else class="visit-config-note">{{ selectedCampus.name }}將與您聯繫，另行確認參觀日期與場次。</p>

                  <section class="visit-form-section" aria-labelledby="visit-child-title">
                    <h3 id="visit-child-title">寶貝資料</h3>
                    <div class="visit-field-grid">
                      <div class="visit-field"><label for="child-name">寶貝姓名<small>必填</small></label><input id="child-name" v-model="form.childName" name="childName" autocomplete="off" maxlength="64" enterkeyhint="next" required placeholder="請填寫寶貝姓名" :aria-invalid="Boolean(fieldErrors.childName)" aria-describedby="visit-child-name-error" @blur="checkFieldOnBlur('childName')" @input="clearFieldError('childName')"><p id="visit-child-name-error" class="visit-field-error">{{ fieldErrors.childName }}</p></div>
                      <div class="visit-field"><label for="child-birthdate">寶貝出生年月日<small>必填</small></label><input id="child-birthdate" v-model="form.childBirthdate" name="childBirthdate" type="date" autocomplete="off" :min="earliestChildBirthdate(today)" :max="today" required :aria-invalid="Boolean(fieldErrors.childBirthdate)" aria-describedby="visit-birthdate-hint visit-birthdate-error" @blur="checkFieldOnBlur('childBirthdate')" @input="clearFieldError('childBirthdate')"><small id="visit-birthdate-hint" class="visit-field-hint" aria-live="polite">{{ birthdateNote }}</small><p id="visit-birthdate-error" class="visit-field-error">{{ fieldErrors.childBirthdate }}</p></div>
                    </div>
                    <fieldset class="visit-referrals visit-expected-start" aria-describedby="visit-expected-start-error"><legend>預計入學時間<small>選填</small></legend><div><label v-for="option in expectedStartChoices" :key="option.value"><input type="radio" name="expectedStart" :value="option.value" :checked="form.expectedStart === option.value" @click="toggleExpectedStart(option.value)" @keydown.space.prevent="toggleExpectedStart(option.value)" @keyup.space.prevent><span>{{ option.label }}</span></label></div><p id="visit-expected-start-error" class="visit-field-error">{{ fieldErrors.expectedStart }}</p></fieldset>
                  </section>

                  <section class="visit-form-section" aria-labelledby="visit-parent-title">
                    <h3 id="visit-parent-title">家長聯絡方式</h3>
                    <div class="visit-field-grid">
                      <div class="visit-field"><label for="parent-name">家長稱呼<small>必填</small></label><input id="parent-name" v-model="form.parentName" name="parentName" autocomplete="section-parent name" maxlength="40" enterkeyhint="next" required placeholder="例如：陳媽媽" :aria-invalid="Boolean(fieldErrors.parentName)" aria-describedby="visit-name-error" @blur="checkFieldOnBlur('parentName')" @input="clearFieldError('parentName')"><p id="visit-name-error" class="visit-field-error">{{ fieldErrors.parentName }}</p></div>
                      <div class="visit-field"><label for="parent-phone">聯絡電話<small>必填</small></label><input id="parent-phone" v-model="form.phone" name="phone" type="tel" inputmode="tel" autocomplete="section-parent tel-national" maxlength="24" enterkeyhint="next" required pattern="09[0-9]{8}" placeholder="09xxxxxxxx" :aria-invalid="Boolean(fieldErrors.phone)" aria-describedby="phone-hint visit-phone-error" @blur="checkFieldOnBlur('phone')" @input="clearFieldError('phone')"><small id="phone-hint" class="visit-field-hint">09 開頭的 10 碼手機號碼</small><p id="visit-phone-error" class="visit-field-error">{{ fieldErrors.phone }}</p></div>
                      <div class="visit-field visit-full"><label for="parent-email">聯絡 Email<small>選填</small></label><input id="parent-email" v-model="form.email" name="email" type="email" inputmode="email" autocomplete="section-parent email" maxlength="254" enterkeyhint="done" placeholder="name@example.com" :aria-invalid="Boolean(fieldErrors.email)" aria-describedby="visit-email-hint visit-email-error" @blur="checkFieldOnBlur('email')" @input="clearFieldError('email')"><p id="visit-email-hint" class="visit-field-hint">{{ emailHint }}</p><p id="visit-email-error" class="visit-field-error">{{ fieldErrors.email }}</p></div>
                    </div>
                  </section>

                  <fieldset class="visit-referrals"><legend>如何知道常春藤幼兒園？<small>可複選・選填</small></legend><div><label v-for="source in REFERRAL_OPTIONS" :key="source.value"><input v-model="form.referralSources" type="checkbox" name="referralSources" :value="source.value"><span>{{ source.label }}</span></label></div></fieldset>
                  <PrivacyNoticeDialog
                    v-if="privacyNotice && (privacyEntry === 'dialog' || privacyEntry === 'dialog-with-policy')"
                    :notice="privacyNotice"
                    label="閱讀個資使用說明"
                    trigger-class="visit-privacy-link"
                    :policy-href="privacyEntry === 'dialog-with-policy' ? policyPath : null"
                  />
                  <a v-else-if="privacyEntry === 'policy-link'" class="visit-privacy-link" href="/privacy" target="_blank" rel="noopener noreferrer">隱私權政策<span class="sr-only">（另開新視窗）</span></a>
                </fieldset>
                <p v-if="invalidSummary" :key="invalidSummaries" class="sr-only" role="alert">{{ invalidSummary }}</p>
                <p class="sr-only" role="status">{{ submitting ? '正在預約，請稍候。' : '' }}</p>
                <div v-if="turnstileSiteKey" ref="turnstileBoxRef" class="visit-turnstile" tabindex="-1">
                  <div ref="turnstileRef" class="visit-turnstile-widget" />
                  <p v-if="turnstileNotice" :key="turnstileBlocks" :class="turnstileToken ? 'visit-field-hint' : 'visit-field-error'" role="alert">{{ turnstileNotice }}</p>
                  <button v-if="turnstileReloadable" type="button" class="visit-inline-link" @click="reloadTurnstile">重新載入驗證</button>
                </div>
                <div class="visit-submit-row"><div class="visit-submit-summary"><template v-if="bookingSummary.length"><p class="visit-summary-what"><strong>{{ selectedCampus.name }}</strong><span v-for="(part, index) in bookingSummary" :key="index" class="visit-nowrap">{{ part }}{{ index < bookingSummary.length - 1 ? '・' : '' }}</span></p><p>{{ selectedCanChange ? '按下就完成預約，之後可以用修改連結改時間或取消。' : `按下就完成預約。這一場已過線上修改期限，之後要改時間或取消請來電${selectedCampus.phone ? ` ${selectedCampus.phone}` : '園所'}。` }}</p></template><p v-else>還沒選參觀日期與場次。</p></div><p v-if="submitRetryHint && submitError" class="visit-submit-retry" aria-hidden="true">{{ turnstileSiteKey ? '送出沒有成功，機器人驗證重新完成後再按一次。' : '送出沒有成功，可以直接再按一次。' }}{{ callFallback }}</p><button ref="submitButtonRef" type="submit" class="button primary" :aria-disabled="submitting || undefined" :disabled="slotsPending || (bookingConfig?.mode === 'slots' && (!availableSlots.length || Boolean(slotsError)))">{{ submitting ? '正在預約…' : '確認預約' }}<span v-if="!submitting" aria-hidden="true">→</span></button></div>
              </form>
            </template>
          </template>

          <section v-else id="booking-result" ref="resultRef" class="visit-result" tabindex="-1" aria-labelledby="visit-result-title">
            <ResponsivePicture v-if="shownCampus" class="visit-result-art" :class="{ 'is-blend': lineArtBlends(shownCampus) }" v-bind="lineArtInkImage(shownCampus, '220px')" alt="" decoding="async" />
            <span class="visit-result-status" :data-status="resultKind === 'booked' ? 'confirmed' : 'closed'"><svg class="icon" aria-hidden="true"><use :href="resultKind === 'booked' ? '#i-check' : '#i-x'" /></svg>{{ resultCopy.eyebrow }}</span>
            <h2 id="visit-result-title">{{ resultCopy.title }}</h2>
            <p v-if="resultKind === 'booked' && submittedSlot" class="visit-result-when"><span class="visit-nowrap">{{ shortDateLabel(submittedSlot.slot_date) }}</span> <span class="visit-nowrap">{{ slotTime(submittedSlot) }}</span><span class="visit-result-where">{{ shownCampus?.name }}・{{ shownCampus?.address }}</span></p>
            <p class="visit-step-copy">{{ resultCopy.body }}</p>
            <VisitCalendarActions
              v-if="resultKind === 'booked' && submittedSlot && shownCampus"
              :campus="shownCampus" :slot="submittedSlot" :uid="`visit-${receiptId}@ivy-website`"
            />
            <VisitLineNotify v-if="manageToken && (lineNotifyResult || (resultKind === 'booked' && submittedConfig?.line_notify_enabled))" :token="manageToken" :visit-id="receiptId" :initial="lineNotifyResult" />
            <div v-if="resultKind === 'booked' && managePath" class="visit-result-next">
              <h3>之後要改時間或取消</h3>
              <p v-if="submittedCanChange">用這個連結就能改場次、修改資料或取消預約。請按「複製連結」，貼到 LINE 或記事本存好，不要轉給其他人。</p>
              <p v-else>這一場已過線上修改期限，要改時間或取消請來電{{ shownCampus?.name }}。這個連結可以查看預約內容，不要轉給其他人。</p>
              <p v-if="replacedVisitNote">{{ replacedVisitNote.text }}<span class="visit-nowrap">{{ replacedVisitNote.phone }}</span>。</p>
              <div class="visit-contact-actions">
                <!-- 整頁導覽：client 端導覽會把含 token 的網址存進 router 的 history.state。 -->
                <template v-if="submittedCanChange"><a class="button primary" :href="managePath" @click="markLeftForManage">修改或取消預約</a></template>
                <template v-else>
                  <a v-if="shownCampus && telHref(shownCampus.phone)" class="button primary" :href="telHref(shownCampus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>致電{{ shownCampus.name }}<span class="visit-call-number">{{ shownCampus.phone }}</span></a>
                  <a class="button outline" :href="managePath" @click="markLeftForManage">查看預約</a>
                </template>
                <button type="button" class="button outline" @click="copyManageLink">{{ linkCopied ? '已複製連結' : '複製連結' }}</button>
              </div>
              <p class="visit-copy-feedback" role="status">{{ linkCopyFailed ? '沒有複製成功，請長按下面的網址複製。' : '' }}</p>
              <input v-if="linkCopyFailed" class="visit-copy-url" type="url" readonly :value="manageUrl" aria-label="修改或取消預約的連結" @focus="selectManageUrl">
            </div>
            <div v-else class="visit-result-next">
              <h3>需要協助？</h3>
              <p>請直接聯絡{{ shownCampus?.name }}。</p>
              <div class="visit-contact-actions"><a v-if="shownCampus && telHref(shownCampus.phone)" class="button primary" :href="telHref(shownCampus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>致電{{ shownCampus.name }}</a><button v-if="selectedCampus" type="button" class="visit-inline-link" @click="bookAgain">重新選擇場次</button></div>
            </div>
            <!-- 填寫內容放在下一步之後：正式站不寄確認信時，修改連結是家長唯一的管理入口，手機上原本要捲近兩屏才看到（2026-10-12）。 -->
            <dl class="visit-result-list"><div><dt>參觀校區</dt><dd>{{ shownCampus?.name }}</dd></div><div v-if="submittedSlot && resultKind !== 'booked'"><dt>預約日期</dt><dd>{{ visitDateLabel(submittedSlot.slot_date) }}</dd></div><div v-if="submittedSlot && resultKind !== 'booked'"><dt>預約場次</dt><dd>{{ slotTime(submittedSlot) }}</dd></div><div><dt>寶貝姓名</dt><dd>{{ form.childName }}</dd></div><div><dt>出生年月日</dt><dd>{{ form.childBirthdate }}</dd></div><div><dt>家長稱呼</dt><dd>{{ form.parentName }}</dd></div><div><dt>聯絡電話</dt><dd>{{ form.phone }}</dd></div><div v-if="form.email"><dt>聯絡 Email</dt><dd>{{ form.email }}</dd></div><div v-if="form.expectedStart"><dt>預計入學</dt><dd>{{ expectedStartChoices.find(option => option.value === form.expectedStart)?.label }}</dd></div><div v-if="form.referralSources.length"><dt>得知管道</dt><dd>{{ REFERRAL_OPTIONS.filter(source => form.referralSources.includes(source.value)).map(source => source.label).join('、') }}</dd></div></dl>
            <NuxtLink class="visit-inline-link visit-home" to="/">回到首頁</NuxtLink>
          </section>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped src="../assets/css/visit-booking.css"></style>
<style scoped>
/* Turnstile 的 iframe 由 Cloudflare 插入：先保留元件高度，載入時送出列不跳動。 */
.visit-turnstile {margin-top:21px}
.visit-turnstile-widget {min-height:65px;max-width:400px}
/* 送出中（2026-12-24）：按鈕改用 aria-disabled 才留得住鍵盤焦點，外觀同 visit-booking.css 的 .button:disabled。 */
.visit-page .button.primary[aria-disabled="true"],.visit-page .button.primary[aria-disabled="true"]:hover {cursor:wait;opacity:.6;background:var(--visit-cta-bg);border-color:var(--visit-cta-bg);color:var(--visit-cta-fg)}
</style>

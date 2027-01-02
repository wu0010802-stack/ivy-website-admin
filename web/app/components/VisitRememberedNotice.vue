<script setup lang="ts">
import { telHref } from '~/utils/tel-href'
import { VISIT_REMEMBERED_HINT, bookedInTab, clearBookedInTab } from '~/utils/visit-remembered'
import { shortDateLabel } from '~/utils/visit-month'
import { slotRange } from '~/utils/visit-session'
import { setManageUnsettled } from '~/utils/parent-visit'

// 這台裝置記住的預約（2026-11-16，docs/specs/2026-11-16-cookie-features-design.md §3）：送單成立時後端把修改連結的
// token 放進 HttpOnly cookie（backend/app/booking/remember.py）。沒留 Email 的家長關掉結果頁後，回到預約頁還能
// 從這裡修改或取消。只顯示日期、場次與校區；共用裝置的人要看姓名電話得按進去（換的是 2 小時的家長 session）。
// cookie 前端讀不到：plugins/visit-remembered.server.ts 在伺服器渲染時記下請求有沒有帶它，沒帶就完全不打 API；
// 這次造訪剛預約成功（VisitForm 送單成功）也會設成有；沒有往返快取的瀏覽器按上一頁拿到的是預約前的 HTML，
// 靠分頁裡的旗標（bookedInTab，2026-12-24）補查。
const API = '/api/website/v1/public/visit-remembered'
// 同管理頁：伺服器連得上卻不回應時最多等 15 秒，不自動重試。
const requestOptions = { headers: { 'X-Ivy-Parent': '1' }, timeout: 15000, retry: 0 } as const

// day_closed／can_modify／campus_phone：舊版 API 沒有，當作照常參觀、還能修改。
interface RememberedVisit { campus_key: string; campus_name: string; slot_date: string; start_time: string; end_time: string; day_closed?: boolean; can_modify?: boolean; campus_phone?: string | null }

const props = defineProps<{ campusName?: (key: string) => string | undefined }>()
/** 按「不是我的預約」後整塊收起來：由外層把焦點接走（2026-12-24），鍵盤才不會掉回網頁最上面 */
/** resolved：查完了，這台裝置有沒有記住預約（管理頁沒有登入時用它決定說明怎麼寫） */
const emit = defineEmits<{ dismissed: []; resolved: [found: boolean] }>()
const openButton = ref<HTMLButtonElement | null>(null)
const expiredNote = ref<HTMLElement | null>(null)
const hinted = useState(VISIT_REMEMBERED_HINT, () => false)
const visit = ref<RememberedVisit | null>(null)
const busy = ref(false)
const opening = ref(false)
// expired：連結真的失效（後端回 401）；retry：斷線或伺服器暫時沒回應，連結還有效、可以再按一次。
const failure = ref<'expired' | 'retry' | null>(null)

// 和結果頁同一種寫法：「11 月 24 日（週二） 上午場 10:00–11:00」。
const when = computed(() => visit.value ? `${shortDateLabel(visit.value.slot_date)} ${slotRange(visit.value)}` : '')
const deadlinePassed = computed(() => visit.value?.can_modify === false)
const openLabel = computed(() => opening.value ? '開啟中…' : deadlinePassed.value ? '查看預約' : '修改或取消預約')
const name = computed(() => visit.value ? props.campusName?.(visit.value.campus_key) ?? visit.value.campus_name : '')

function isVisit(value: unknown): value is RememberedVisit {
  return Boolean(value && typeof value === 'object' && typeof (value as RememberedVisit).slot_date === 'string')
}

async function load() {
  if (!hinted.value && !bookedInTab()) return emit('resolved', false)
  try {
    const result = await $fetch<unknown>(API, requestOptions)
    visit.value = isVisit(result) ? result : null
    // 已失效（後端回 204 並清掉 cookie）：這次造訪之後不再查。
    if (!visit.value) {
      hinted.value = false
      clearBookedInTab()
    }
  } catch {
    visit.value = null
  }
  emit('resolved', Boolean(visit.value))
}
onMounted(load)

// 從管理頁按上一頁回來，瀏覽器會原樣還原離開前的畫面（bfcache）：按鈕還停在「開啟中」按不動，場次也可能剛改過，
// 所以解除忙碌並重讀一次（2026-12-22）。
function onPageShow(event: PageTransitionEvent) {
  if (!event.persisted) return
  busy.value = false
  opening.value = false
  void load()
}
onMounted(() => window.addEventListener('pageshow', onPageShow))
onBeforeUnmount(() => window.removeEventListener('pageshow', onPageShow))

async function open() {
  busy.value = true
  opening.value = true
  failure.value = null
  try {
    await $fetch(`${API}/open`, { ...requestOptions, method: 'POST' })
    // 家長自己選了這一筆：先前沒開成功的連結不再擋管理頁。
    setManageUnsettled(null)
    // 整頁導覽（同結果頁的修改連結）：管理頁沒有 hash 時用剛換到的 session 載入。
    window.location.assign('/visit/manage')
  } catch (error) {
    busy.value = false
    opening.value = false
    // 只有 401 是連結真的失效；其他（斷線、5xx）保留提示與按鈕，不要叫還能自己改的家長改打電話（2026-12-22）。
    if ((error as { response?: { status?: number } })?.response?.status === 401) {
      failure.value = 'expired'
      visit.value = null
      emit('resolved', false)
    } else {
      failure.value = 'retry'
    }
    // 開啟中按鈕是停用的、連結失效時整塊換掉，焦點都會掉（2026-12-24）：交給說明或同一顆按鈕。
    await nextTick()
    ;(expiredNote.value ?? openButton.value)?.focus()
  }
}

async function forget() {
  busy.value = true
  try { await $fetch(API, { ...requestOptions, method: 'DELETE' }) } catch { /* 清不掉也先收起來，下次進來再試 */ }
  visit.value = null
  hinted.value = false
  clearBookedInTab()
  busy.value = false
  await nextTick()
  emit('dismissed')
}
</script>

<template>
  <div v-if="visit" class="visit-remembered" role="status">
    <div class="visit-remembered-text">
      <p><span>{{ visit.day_closed ? `您預約的${name}參觀，當天停課` : `您已預約${name}參觀` }}</span><strong>{{ when }}</strong></p>
      <p v-if="visit.day_closed" class="visit-remembered-note">原本的參觀無法進行，請改時間或取消</p>
      <p v-else-if="deadlinePassed" class="visit-remembered-note">已過線上修改時間，要更改請來電<template v-if="visit.campus_phone">{{ ' ' }}<a :data-campus-key="visit.campus_key" :href="telHref(visit.campus_phone)">{{ visit.campus_phone }}</a></template><template v-else>園所</template></p>
    </div>
    <div class="visit-remembered-actions">
      <button ref="openButton" class="visit-remembered-open" type="button" :disabled="busy" @click="open">{{ openLabel }}</button>
      <button class="visit-remembered-forget" type="button" :disabled="busy" @click="forget">不是我的預約</button>
    </div>
    <p v-if="failure === 'retry'" class="visit-remembered-retry">現在打不開，請稍後再按一次</p>
  </div>
  <p v-else-if="failure === 'expired'" ref="expiredNote" tabindex="-1" class="visit-remembered-failed" role="status">這筆預約的連結已失效，請直接來電洽詢園所</p>
</template>

<style scoped>
/* 預約頁的樣式檔是 VisitForm 的 scoped CSS，套不到這個子元件裡面，所以樣式寫在這裡；顏色沿用 .visit-page 定義的
   --visit-* 變數（自訂屬性照 DOM 繼承）。主按鈕的尺寸、圓角對齊預約頁的 .visit-page .button。 */
.visit-remembered {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px 24px;margin:0 0 28px;padding:18px 22px;border:1px solid var(--visit-line);border-radius:16px;background:var(--visit-soft);color:var(--visit-ink)}
.visit-remembered-text {display:grid;gap:6px}
.visit-remembered-text p {display:grid;gap:2px;max-width:none;margin:0}
.visit-remembered-text span {font-size:var(--fs-sm);color:var(--visit-muted)}
.visit-remembered-text .visit-remembered-note {display:block;font-size:var(--fs-sm);line-height:1.6}
.visit-remembered-note a {display:inline-block;padding-block:10px;margin-block:-10px;text-decoration:underline;text-underline-offset:3px;white-space:nowrap}
.visit-remembered-text strong {font-size:var(--fs-md);font-weight:600;line-height:1.6}
.visit-remembered-actions {display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}
.visit-remembered-open {display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:12px 26px;border:1px solid var(--visit-cta-bg);border-radius:999px;background:var(--visit-cta-bg);color:var(--visit-cta-fg);font:inherit;font-size:var(--fs-md);font-weight:500;letter-spacing:.04em;line-height:1.5;transition:background-color .2s,border-color .2s,color .2s}
.visit-remembered-forget {min-height:44px;padding:0 2px;border:0;background:none;color:var(--visit-muted);font:inherit;font-size:var(--fs-sm);text-decoration:underline;text-underline-offset:3px}
.visit-remembered-open:disabled,.visit-remembered-forget:disabled {cursor:wait;opacity:.6}
.visit-remembered-retry {flex-basis:100%;max-width:none;margin:0;font-size:var(--fs-sm);color:var(--visit-muted)}
.visit-remembered-failed {margin:0 0 24px;font-size:var(--fs-sm);color:var(--visit-muted)}
@media(hover:hover) {
  .visit-remembered-open:hover:not(:disabled) {background:var(--visit-cta-hover-bg);border-color:var(--visit-cta-hover-bg);color:var(--visit-cta-hover-fg)}
  .visit-remembered-forget:hover:not(:disabled) {color:var(--visit-ink)}
}
@media(max-width:760px) {
  .visit-remembered {padding:16px 18px}
  .visit-remembered-actions {width:100%}
  .visit-remembered-open {flex:1 1 auto}
}
</style>

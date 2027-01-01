<script setup lang="ts">
import { directionsUrl, googleCalendarUrl, icsContent, icsFileName, visitCalendarEvent, type VisitCalendarCampus, type VisitCalendarSlot } from '~/utils/visit-calendar'

// 預約成立（已確認時段）後：加入行事曆、下載 .ics、Google 地圖導航。
// 只在「預約成立」時由呼叫端放進來——已收到需求、待園方確認都不能出現（規格 197）。
// 前一天的提醒只在 .ics（VALARM）；Google 日曆的 render 連結沒有帶提醒的參數，所以下方說明只點名「加入手機行事曆」。
const props = defineProps<{ campus: VisitCalendarCampus; slot: VisitCalendarSlot; uid: string }>()

const event = computed(() => visitCalendarEvent(props.campus, props.slot))
const googleUrl = computed(() => event.value ? googleCalendarUrl(event.value) : null)
// 做成按鈕、不放連結：統計腳本會自動收集外連點擊的完整網址，這個網址帶著參觀日期與時間。
const popupBlocked = ref(false)
function openGoogle() {
  if (!googleUrl.value) return
  // 不帶 noopener：帶了一律回 null，分不出彈窗有沒有被擋；改在開好後切斷 opener。
  const opened = window.open(googleUrl.value, '_blank')
  popupBlocked.value = !opened
  if (opened) try { opened.opener = null } catch { /* 已經換頁就不用切 */ }
}
function openGoogleHere() {
  if (googleUrl.value) window.location.assign(googleUrl.value)
}
const navigateUrl = computed(() => directionsUrl(props.campus))

// .ics 在點下去時才產生：Blob URL 要在用完後釋放，SSR 也沒有 Blob。
function downloadIcs() {
  if (!event.value) return
  const blob = new Blob([icsContent(event.value, props.uid)], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = icsFileName(props.campus, props.slot)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <div v-if="event" class="visit-calendar" aria-labelledby="visit-calendar-title" role="group">
    <p id="visit-calendar-title" class="visit-calendar-title">記下參觀時間</p>
    <div class="visit-calendar-actions">
      <button v-if="googleUrl" class="visit-calendar-action" type="button" @click="openGoogle" @mousedown.middle.prevent @auxclick.middle.prevent="openGoogle">
        <svg class="icon" aria-hidden="true"><use href="#i-calendar-check" /></svg>加入 Google 日曆<span class="sr-only">（另開新視窗）</span>
      </button>
      <button class="visit-calendar-action" type="button" @click="downloadIcs">
        <svg class="icon" aria-hidden="true"><use href="#i-calendar-check" /></svg>加入手機行事曆<small>iPhone、Outlook</small>
      </button>
      <a v-if="navigateUrl" class="visit-calendar-action" :href="navigateUrl" target="_blank" rel="noopener noreferrer">
        <svg class="icon" aria-hidden="true"><use href="#i-navigation-arrow" /></svg>Google 地圖導航<span class="sr-only">（另開新視窗）</span>
      </a>
    </div>
    <p class="visit-calendar-blocked" role="status"><template v-if="popupBlocked">瀏覽器沒有打開新視窗。<button class="visit-calendar-here" type="button" @click="openGoogleHere">改在這一頁開啟 Google 日曆</button></template></p>
    <p class="visit-calendar-note">行程只寫分校、地址與電話，不含寶貝與家長資料；用「加入手機行事曆」存的行程，前一天會提醒。</p>
  </div>
</template>

<style scoped>
.visit-calendar{margin-block:28px;padding:20px 22px;border:1px solid var(--line);border-radius:16px;background:var(--white)}
.visit-calendar-title{margin:0 0 12px;font-weight:600;color:var(--green)}
.visit-calendar-actions{display:flex;flex-wrap:wrap;gap:10px}
.visit-calendar-action{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:999px;background:var(--paper);color:var(--green);font-size:var(--fs-sm);font-weight:500;line-height:1.4;text-decoration:none;transition:background-color .2s,border-color .2s}
.visit-calendar-action:hover{background:var(--cream);border-color:var(--green)}
.visit-calendar-action .icon{width:18px;height:18px;flex:none;fill:currentColor}
.visit-calendar-action small{font-size:var(--fs-xs);color:var(--muted);font-weight:400}
.visit-calendar-action{font-family:inherit;cursor:pointer}
.visit-calendar-blocked{margin:12px 0 0;font-size:var(--fs-sm)}
/* 沒內容時只收掉間距、不用 display:none：這一段要一直在，讀屏才念得到後來出現的說明。 */
.visit-calendar-blocked:empty{margin:0}
.visit-calendar-here{min-height:44px;padding:0;border:0;background:none;color:var(--green);font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.visit-calendar-note{margin:12px 0 0;font-size:var(--fs-xs);color:var(--muted)}
@media(max-width:760px){
  .visit-calendar{padding:18px 16px}
  .visit-calendar-actions{flex-direction:column}
  .visit-calendar-action{justify-content:flex-start;width:100%}
}
@media(forced-colors:active){.visit-calendar-action{border-color:ButtonText}}
</style>

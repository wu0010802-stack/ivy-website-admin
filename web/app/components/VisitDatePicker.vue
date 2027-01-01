<script setup lang="ts">
import { WEEKDAY_LABELS, monthCells, monthOf, monthTitle, shiftMonth } from '~/utils/visit-month'
import { taipeiDate, visitDateLabel } from '~/utils/visit-form'

// 預約日期月曆（2026-10-02 取代 40 多個選項的原生下拉）：只有開放場次的日子可以選。
// 一天一個原生 radio，鍵盤方向鍵、表單驗證與讀螢幕都照原生行為；沒開放的日子只是數字，不進 tab 順序。
// 2026-12-07 使用者要求：格子裡不寫當天還有幾場，場次列也不寫還剩幾組；counts 只用來判斷那天有沒有開放。
const props = defineProps<{
  modelValue: string
  /** 每個開放日期還能選的場次數；沒有出現的日子不能選 */
  counts: Record<string, number>
  invalid?: boolean
  describedby?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [date: string] }>()

const openDates = computed(() => Object.keys(props.counts).sort())
const firstMonth = computed(() => openDates.value[0] ? monthOf(openDates.value[0]) : '')
const lastMonth = computed(() => openDates.value.at(-1) ? monthOf(openDates.value.at(-1)!) : '')
const month = ref(monthOf(props.modelValue || openDates.value[0] || ''))
const cells = computed(() => month.value ? monthCells(month.value) : [])
const canPrev = computed(() => Boolean(month.value) && month.value > firstMonth.value)
const canNext = computed(() => Boolean(month.value) && month.value < lastMonth.value)
const dayNumber = (date: string) => Number(date.slice(8))
// 標出今天（2026-10-13）：沒開放的日子與已經過去的日子原本長得一樣，看不出從哪天起才是「之後」。
// 月曆只在瀏覽器讀到場次後才出現，用台北的今天。
const today = taipeiDate()

// 沒選日期就送出：只標一顆 aria-invalid（2026-10-29）。原本每一格都掛，邊框整片變紅，像月曆壞了。
// 其他格要明寫 false：不寫的話，瀏覽器會把「必填但還沒選」當成無效念出來。
// 標在鍵盤會停的那顆（已選的那天；沒選就是這個月第一個開放日）：送出時 focusFirstInvalidField 聚焦它、
// 讀螢幕在那顆唸「無效」。外觀改成整個月曆一個紅框（fieldset 的 is-invalid）。
const invalidCell = computed(() => {
  if (!props.invalid) return null
  if (props.modelValue && monthOf(props.modelValue) === month.value) return props.modelValue
  return cells.value.find((cell) => cell && props.counts[cell]) ?? null
})

// 翻到最前或最後一個月時，按下的那顆會停用、焦點掉回網頁最外層：交給另一顆（2026-12-24）。
async function turnMonth(step: 1 | -1, event: MouseEvent) {
  const button = event.currentTarget as HTMLButtonElement
  const focused = document.activeElement === button
  month.value = shiftMonth(month.value, step)
  await nextTick()
  if (focused && button.disabled) button.parentElement?.querySelector<HTMLButtonElement>('.visit-month-nav:not(:disabled)')?.focus()
}

// 重新讀場次後月份超出範圍（例如原本看的那個月已經沒有場次）就回到有場次的第一個月；
// 已選的日子在別的月份時跟著翻過去。
watch(openDates, () => {
  if (!month.value || month.value < firstMonth.value || month.value > lastMonth.value) month.value = firstMonth.value
})
watch(() => props.modelValue, (date) => { if (date && monthOf(date) !== month.value) month.value = monthOf(date) })
</script>

<template>
  <fieldset class="visit-date-picker" :class="{ 'is-invalid': invalid }" :aria-describedby="describedby">
    <legend>預約日期<small>必填</small></legend>
    <div class="visit-month-bar">
      <p class="visit-month-title" aria-live="polite">{{ monthTitle(month) }}</p>
      <button type="button" class="visit-month-nav" :disabled="!canPrev" aria-label="上個月" @click="turnMonth(-1, $event)"><svg class="icon" aria-hidden="true"><use href="#i-arrow-left" /></svg></button>
      <button type="button" class="visit-month-nav" :disabled="!canNext" aria-label="下個月" @click="turnMonth(1, $event)"><svg class="icon" aria-hidden="true"><use href="#i-arrow-right" /></svg></button>
    </div>
    <div class="visit-month-grid">
      <span v-for="weekday in WEEKDAY_LABELS" :key="weekday" class="visit-weekday" aria-hidden="true">{{ weekday }}</span>
      <template v-for="(cell, index) in cells" :key="cell ?? `blank-${index}`">
        <span v-if="!cell" aria-hidden="true" />
        <label v-else-if="counts[cell]" class="visit-day is-open">
          <input
            type="radio" name="visitDate" :value="cell" :checked="modelValue === cell" required
            :aria-label="`${visitDateLabel(cell)}，可預約`" :aria-invalid="cell === invalidCell ? 'true' : 'false'"
            @change="emit('update:modelValue', cell)"
          >
          <span class="visit-day-number" :class="{ 'is-today': cell === today }">{{ dayNumber(cell) }}</span>
        </label>
        <span v-else class="visit-day" aria-hidden="true"><span class="visit-day-number" :class="{ 'is-today': cell === today }">{{ dayNumber(cell) }}</span></span>
      </template>
    </div>
  </fieldset>
</template>

<style scoped>
.visit-date-picker {min-width:0;margin:0;padding:0;border:0}
.visit-date-picker legend {padding:0;margin-bottom:6px;font-size:var(--fs-md);font-weight:600;line-height:1.8}
.visit-date-picker legend small {display:inline-block;margin-left:9px;font-size:var(--fs-xs);font-weight:400;color:var(--visit-muted)}
.visit-month-bar {display:flex;align-items:center;gap:4px;margin-bottom:6px}
.visit-month-title {flex:1;margin:0;color:var(--visit-ink);font-size:var(--fs-md);font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.04em}
.visit-month-nav {display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--visit-ink);cursor:pointer}
.visit-month-nav .icon {width:20px;height:20px}
.visit-month-nav:disabled {color:var(--visit-line);cursor:default}
.visit-month-nav:focus-visible {outline:3px solid var(--leaf);outline-offset:0}
.visit-month-grid {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.visit-weekday {padding-bottom:2px;text-align:center;font-size:var(--fs-xs);line-height:1.8;color:var(--visit-muted)}
.visit-day {position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:54px;border-radius:12px;font-variant-numeric:tabular-nums;color:var(--visit-muted);line-height:1.3}
.visit-day-number {font-size:var(--fs-md)}
/* 今天：數字改深色、沒開放時下面加小圓點（圖形狀態，不用淡化表示過去：10-02「小字不疊 opacity」）。圓點相對 .visit-day 定位。 */
.visit-day-number.is-today {color:var(--visit-ink)}
.visit-day:not(.is-open) .is-today::after {content:'';position:absolute;bottom:7px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%;background:currentColor}
.visit-day.is-open {border:1px solid color-mix(in oklch,var(--visit-ink) 32%,var(--visit-surface));background:var(--visit-surface);color:var(--visit-ink);cursor:pointer;transition:background-color .2s,border-color .2s,color .2s}
.visit-day.is-open .visit-day-number {font-weight:600}
/* 透明 radio 蓋滿整格：點哪裡都是點它本身（不靠 label 轉送），焦點框畫在格子上。 */
.visit-day>input {position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;opacity:0;cursor:inherit}
.visit-day.is-open:has(input:checked) {border-color:var(--visit-ink);background:var(--visit-ink);color:var(--visit-bg)}
.visit-day.is-open:has(input:focus-visible) {outline:3px solid var(--leaf);outline-offset:2px}
/* 紅框畫在整個月曆外圍（outline 不佔版面，出現時格子不位移）；同文字欄位的錯誤邊框色。 */
.visit-date-picker.is-invalid .visit-month-grid {outline:1px solid var(--error);outline-offset:6px;border-radius:14px}
fieldset:disabled .visit-day.is-open {cursor:default}
@media(hover:hover) {
  .visit-day.is-open:hover:not(:has(input:checked)) {border-color:var(--visit-ink)}
  .visit-month-nav:hover:not(:disabled) {background:var(--visit-soft)}
}
@media(max-width:360px) {
  .visit-month-grid {gap:4px}
  .visit-day {min-height:50px;border-radius:10px}
}
@media(forced-colors:active) {
  .visit-day.is-open:has(input:checked) {outline:3px solid Highlight}
}
/* 舊版 Safari（iOS 15）的後備，2026-11-13：只在不支援的瀏覽器成立，其他瀏覽器畫面不變。說明見 styles.css 檔尾、tests/legacy-safari-20261113.spec.ts。 */
@supports not (color:color-mix(in oklch,red,blue)){.visit-day.is-open{border:1px solid var(--line)}}
</style>

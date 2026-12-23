<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { taipeiToday } from '../../admissions/academic'
import AnalyticsExplainer from './AnalyticsExplainer.vue'
import { saveAnalyticsCsv } from './csvExport'
import { formatCount } from './format'

// 每日直條（DESIGN.md 招生入學統計：表格＋CSS 長條、不裝圖表套件，數字一定寫出來）。
// 直條用來看起伏；每天的數字有三個看法（2026-12-23）：滑鼠停在那一天、手指在圖上滑、鍵盤左右鍵，
// 都寫在標題右邊同一個位置（不跳浮動視窗，手機上也不會被手指擋住）；下方「每日數字」是完整的表。
// markers 是口徑改變的日子（例如 09/30 內頁開始計入），只畫期間內的。
// exportFilename 有值且有資料才在「每日數字」旁顯示「匯出 CSV」（2026-10-06）：欄名與順序同那張表。
// unit 只用在畫面上的摘要與提示（「共 6 次」），noun 接在單位後面（「112 次造訪」）；「每日數字」表與 CSV 的
// 第二欄表頭由呼叫端用 valueLabel 明寫（「瀏覽次數」「預約鈕點擊次數」），不能只剩一個「次」，檔案離開畫面後看不出在數什麼。
export interface DailyPoint { day: string; value: number }
export interface DailyMarker { day: string; label: string }
/**
 * 同一天的另一種數字，順序和 points 一樣；null 是不知道（沒有權限），不是 0。
 * inChart：畫在主圖下面另一格，共用日期、各看各的高度（不畫雙軸）；其餘只進「每日數字」與匯出。
 */
export interface DailySeries { label: string; unit: string; values: readonly (number | null | undefined)[]; inChart?: boolean }

const props = withDefaults(
  defineProps<{
    title: string; points: readonly DailyPoint[]; unit: string; valueLabel: string; noun?: string
    markers?: readonly DailyMarker[]; series?: readonly DailySeries[]; exportFilename?: string
  }>(),
  { noun: '', markers: () => [], series: () => [], exportFilename: '' },
)

const titleId = useId()
// 「今天」跟著資料重算：頁面開著過夜，隔天重讀後最後一天才是今天，不能還停在打開頁面那天。
const today = computed(() => (props.points.length ? taipeiToday() : ''))
const short = (day: string) => day.slice(5).replace('-', '/')
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
const fullDay = (day: string) => `${short(day)}（${'日一二三四五六'[weekdayOf(day)]}）`

const max = computed(() => Math.max(0, ...props.points.map((point) => point.value)))
const total = computed(() => props.points.reduce((sum, point) => sum + point.value, 0))
const first = computed(() => props.points[0]?.day ?? '')
const last = computed(() => props.points.at(-1)?.day ?? '')
const peak = computed(() =>
  props.points.reduce<DailyPoint | null>((best, point) => (!best || point.value > best.value ? point : best), null),
)
const visibleMarkers = computed(() => props.markers.filter((marker) => marker.day >= first.value && marker.day <= last.value))
const markedDays = computed(() => new Set(visibleMarkers.value.map((marker) => marker.day)))
// 點數多時不留縫：390px 手機圖表內寬約 324px，一年 365 天加 1px 縫會讓每根寬度歸零。週末底色也不畫（只剩雜訊）。
const DENSE_POINTS = 60
const dense = computed(() => props.points.length > DENSE_POINTS)
// 天數少（近 7 天，或統計剛起算）時每根直條上面直接寫數字、下面寫日期，不必打開「每日數字」才知道哪天幾次；
// 天數多就放不下，改寫橫線的刻度，日期一週寫一個（2026-11-20、2026-12-23）。
const LABELED_POINTS = 10
const labeled = computed(() => props.points.length <= LABELED_POINTS)
// 有數字的日子至少 1px 高，免得 1/300 四捨五入成 0% 看不見。
const share = (value: number, of: number) => (of ? `${Math.round((value / of) * 100)}%` : '0%')
const height = (value: number) => share(value, max.value)

const second = computed(() => props.series.find((item) => item.inChart && item.values.some((value) => value != null)) ?? null)
const secondMax = computed(() => Math.max(0, ...(second.value?.values ?? []).map((value) => value ?? 0)))

// 每根下面的日期拆成「月/」與「日」：圖表窄（手機）時一欄只有 40px，「11/13」「11/14」會黏成一串，
// 這時只留日，月份只寫在第一根與換月的那一根（2026-11-20 可讀性；隱藏由樣式的 container query 決定）。
const columns = computed(() =>
  props.points.map((point, index) => ({
    ...point,
    index,
    month: `${point.day.slice(5, 7)}/`,
    date: point.day.slice(8),
    monthStart: index === 0 || point.day.slice(5, 7) !== props.points[index - 1]!.day.slice(5, 7),
    weekend: !dense.value && [0, 6].includes(weekdayOf(point.day)),
    weekday: '日一二三四五六'[weekdayOf(point.day)],
    // 今天還沒過完：畫淡一點，不讓最後一根看起來像突然變少。
    partial: point.day === today.value,
    marked: markedDays.value.has(point.day),
    second: second.value?.values[index] ?? 0,
  })),
)

// 橫線的刻度：1、2、5 的倍數，最多兩條。
const ticks = computed(() => {
  if (labeled.value || max.value < 2) return []
  const base = 10 ** Math.floor(Math.log10(max.value))
  const step = [base / 5, base / 2, base, base * 2, base * 5].find((size) => size >= 1 && Math.floor(max.value / size) <= 2) ?? base
  return Array.from({ length: Math.floor(max.value / step) }, (_, index) => (index + 1) * step)
})
const gutter = computed(() => (ticks.value.length ? `calc(${formatCount(ticks.value.at(-1)).length}ch + 8px)` : '0px'))

// 日期軸從最後一天往回每一週寫一個；天數很多時改成兩週、三週…，最多六個，不會擠在一起。
const dayTicks = computed(() => {
  const count = props.points.length
  if (labeled.value || !count) return []
  const step = 7 * Math.max(1, Math.ceil(count / 7 / 6))
  const picked = [] as number[]
  for (let index = count - 1; index > 0; index -= step) picked.unshift(index)
  // 第一天離下一個刻度夠遠才寫。
  if ((picked[0] ?? step) >= step / 2) picked.unshift(0)
  return picked.map((index, position) => {
    const { day } = props.points[index]!
    return {
      day,
      label: day === today.value ? '今天' : short(day),
      at: `${((index + 0.5) / count) * 100}%`,
      edge: index === 0 ? 'start' : index === count - 1 ? 'end' : '',
      // 緊接在第一天後面的那一個：手機寬度會和第一天疊在一起，窄的時候不畫。
      tight: position === 1 && picked[0] === 0 && (index + 0.5) / count < 0.21,
    }
  })
})

// 圖上兩種不一樣的底色與深淺各是什麼意思；圖裡沒有的不寫。天數少時每根下面就有星期與「今天」，不用圖例。
const legend = computed(() => labeled.value ? [] : [
  ...(columns.value.some((point) => point.weekend) ? [{ key: 'weekend', label: '週六日' }] : []),
  // 天數很多時最後一根只剩一條細線，圖例說了也找不到。
  ...(!dense.value && columns.value.some((point) => point.partial) ? [{ key: 'partial', label: '今天還沒過完' }] : []),
])

// ---- 看某一天：滑鼠、手指、方向鍵共用一個「現在看的是哪一天」----
const chart = ref<HTMLElement | null>(null)
const active = ref<number | null>(null)
watch(() => props.points, () => { active.value = null })

const amount = (value: number | null | undefined, unit: string, noun: string) => (value == null ? `${noun}—` : `${formatCount(value)} ${unit}${noun}`)
const dayParts = computed(() => {
  const point = active.value === null ? null : props.points[active.value]
  if (!point) return null
  return {
    day: fullDay(point.day),
    partial: point.day === today.value,
    values: [
      amount(point.value, props.unit, props.noun),
      ...(second.value ? [amount(second.value.values[active.value!], second.value.unit, second.value.label)] : []),
    ],
  }
})
// 平均只算過完的日子：今天才過一半，算進去會把平均拉低。
const average = computed(() => {
  const complete = props.points.filter((point) => point.day !== today.value)
  const list = complete.length ? complete : props.points
  const mean = list.length ? list.reduce((sum, point) => sum + point.value, 0) / list.length : 0
  return mean > 0 && mean < 1 ? '不到 1' : formatCount(Math.round(mean))
})
const overall = computed(() => {
  if (!peak.value) return ''
  if (!max.value) return `每天都是 0 ${props.unit}${props.noun}`
  return `平均每天 ${average.value} ${props.unit}${props.noun}，最多是 ${fullDay(peak.value.day)}${formatCount(peak.value.value)} ${props.unit}`
})
const spoken = computed(() =>
  dayParts.value
    ? `${dayParts.value.day}${dayParts.value.partial ? '，今天還沒過完' : ''}，${dayParts.value.values.join('、')}`
    : `${short(first.value)}–${short(last.value)} 共 ${formatCount(total.value)} ${props.unit}${props.noun}${max.value ? `，最多是 ${short(peak.value?.day ?? '')} 的 ${formatCount(max.value)} ${props.unit}` : ''}`,
)

function pickAt(event: PointerEvent) {
  const plot = chart.value?.querySelector('.daily-bars__plot')
  const box = plot?.getBoundingClientRect()
  if (!box?.width) return
  const index = Math.floor(((event.clientX - box.left) / box.width) * props.points.length)
  active.value = Math.min(props.points.length - 1, Math.max(0, index))
}
/** 滑鼠離開就回到整段的摘要；手指放開後留著最後碰的那一天，才看得清楚。 */
function leave(event: PointerEvent) {
  if (event.pointerType !== 'touch') active.value = null
}
const MOVES: Record<string, (from: number, end: number) => number> = {
  ArrowLeft: (from) => from - 1,
  ArrowRight: (from) => from + 1,
  PageUp: (from) => from - 7,
  PageDown: (from) => from + 7,
  Home: () => 0,
  End: (_, end) => end,
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    active.value = null
    return
  }
  const move = MOVES[event.key]
  if (!move || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  const end = props.points.length - 1
  // 第一下先停在最近的那一天，再往前往後。
  active.value = active.value === null && event.key !== 'Home' ? end : Math.min(end, Math.max(0, move(active.value ?? end, end)))
}

const newestFirst = computed(() => [...columns.value].reverse())

// 日期寫完整西元年（畫面只有月/日），Excel 認得「2026/09/29」。
function exportCsv() {
  if (!props.exportFilename) return
  saveAnalyticsCsv(
    props.exportFilename,
    ['日期', props.valueLabel, ...props.series.map((item) => item.label)],
    newestFirst.value.map((point) => [point.day.replaceAll('-', '/'), point.value, ...props.series.map((item) => item.values[point.index] ?? '')]),
  )
}
</script>

<template>
  <figure class="daily-bars" :class="{ 'is-exploring': active !== null }" :aria-labelledby="titleId">
    <figcaption class="daily-bars__head">
      <span :id="titleId" class="daily-bars__title">{{ title }}</span>
      <!-- 讀屏聽圖表自己的數值（aria-valuetext），這一行是同一份內容給眼睛看的。 -->
      <p v-if="points.length" class="daily-bars__readout" data-test="daily-bars-readout" aria-hidden="true">
        <template v-if="dayParts"><strong>{{ dayParts.day }}</strong><span v-if="dayParts.partial" class="daily-bars__so-far">到現在</span><span v-for="value in dayParts.values" :key="value">{{ value }}</span></template>
        <template v-else>{{ overall }}</template>
      </p>
    </figcaption>
    <p v-if="!points.length" class="hint">這段期間沒有資料。</p>
    <template v-else>
      <div
        ref="chart"
        class="daily-bars__chart"
        :class="{ 'is-dense': dense, 'is-labeled': labeled }"
        :style="{ '--n': points.length, '--gutter': gutter }"
        role="slider"
        tabindex="0"
        :aria-label="`${title}，左右鍵看每一天`"
        aria-valuemin="1"
        :aria-valuemax="points.length"
        :aria-valuenow="(active ?? points.length - 1) + 1"
        :aria-valuetext="spoken"
        @pointerdown="pickAt"
        @pointermove="pickAt"
        @pointerleave="leave"
        @keydown="onKeydown"
        @blur="active = null"
      >
        <p v-if="second" class="daily-bars__caption">{{ noun || valueLabel }}</p>
        <div class="daily-bars__plot">
          <span v-for="tick in ticks" :key="tick" class="daily-bars__grid" :style="{ bottom: `${(tick / max) * 100}%` }"><span class="daily-bars__tick num">{{ formatCount(tick) }}</span></span>
          <span
            v-for="point in columns"
            :key="point.day"
            class="daily-bars__col"
            :class="{ 'is-marked': point.marked, 'is-weekend': point.weekend, 'is-partial': point.partial, 'is-active': active === point.index }"
          >
            <span v-if="labeled" class="daily-bars__value num" :class="{ 'is-zero': !point.value }" :style="{ bottom: height(point.value) }">{{ formatCount(point.value) }}</span>
            <span class="daily-bars__fill" :class="{ 'has-value': point.value > 0 }" :style="{ height: height(point.value) }" />
          </span>
        </div>
        <template v-if="second">
          <p class="daily-bars__caption">{{ second.label }}</p>
          <div class="daily-bars__plot daily-bars__plot--second">
            <span
              v-for="point in columns"
              :key="point.day"
              class="daily-bars__col"
              :class="{ 'is-weekend': point.weekend, 'is-partial': point.partial, 'is-active': active === point.index }"
            >
              <span v-if="labeled" class="daily-bars__value num" :class="{ 'is-zero': !point.second }" :style="{ bottom: share(point.second, secondMax) }">{{ formatCount(point.second) }}</span>
              <span class="daily-bars__fill" :class="{ 'has-value': point.second > 0 }" :style="{ height: share(point.second, secondMax) }" />
            </span>
          </div>
        </template>
        <div v-if="labeled" class="daily-bars__days num">
          <span v-for="point in columns" :key="point.day" class="daily-bars__day" :class="{ 'is-month-start': point.monthStart }"><span class="daily-bars__month">{{ point.month }}</span>{{ point.date }}<span class="daily-bars__weekday">{{ point.partial ? '今天' : point.weekday }}</span></span>
        </div>
        <div v-else class="daily-bars__axis num">
          <span v-for="tick in dayTicks" :key="tick.day" class="daily-bars__date" :class="[tick.edge && `is-${tick.edge}`, { 'is-tight': tick.tight }]" :style="tick.edge ? undefined : { left: tick.at }">{{ tick.label }}</span>
        </div>
      </div>
      <p v-for="marker in visibleMarkers" :key="marker.day" class="hint daily-bars__marker">{{ short(marker.day) }} 起：{{ marker.label }}</p>
      <p v-if="legend.length" class="daily-bars__legend" aria-hidden="true"><span v-for="item in legend" :key="item.key" :class="`is-${item.key}`">{{ item.label }}</span></p>
      <AnalyticsExplainer summary="每日數字" class="daily-bars__table">
        <div v-if="exportFilename" class="daily-bars__tools">
          <el-button size="small" text data-test="daily-bars-csv" :aria-label="`把「${title}」的每日數字匯出 CSV`" @click="exportCsv">匯出 CSV</el-button>
        </div>
        <div class="daily-bars__rows" role="region" tabindex="0" :aria-label="`${title}：每日數字（可左右捲動）`">
          <table>
            <thead><tr><th scope="col">日期</th><th scope="col">{{ valueLabel }}</th><th v-for="item in series" :key="item.label" scope="col">{{ item.label }}</th></tr></thead>
            <tbody>
              <tr v-for="point in newestFirst" :key="point.day">
                <th scope="row" class="num">{{ short(point.day) }}<span class="daily-bars__row-day" :class="{ 'is-long': point.partial }">{{ point.partial ? '今天，還沒過完' : `週${point.weekday}` }}</span></th>
                <td class="num">{{ formatCount(point.value) }}</td>
                <td v-for="item in series" :key="item.label" class="num">{{ formatCount(item.values[point.index]) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </AnalyticsExplainer>
    </template>
  </figure>
</template>

<style scoped>
/* container：直條之間的縫、日期要不要寫月份、摘要要不要自己一行，都看圖表自己的寬度，不看視窗
   （面板在兩欄裡時比視窗窄很多）。 */
.daily-bars {
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin: 0;
  container-type: inline-size;
}

.daily-bars__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 16px;
  margin-bottom: 8px;
}

.daily-bars__title {
  font-size: var(--text-base);
  font-weight: 500;
}

/* 摘要換成某一天時，高度與位置都不變，下面的圖才不會上下跳。 */
.daily-bars__readout {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  min-height: 1.55em;
  color: var(--ink-2);
  font-variant-numeric: tabular-nums;
}

.daily-bars__readout strong {
  font-weight: 600;
  color: var(--ink);
}

.daily-bars__so-far {
  margin-left: -8px;
  color: var(--ink-3);
}

/* 手指在圖上左右滑是看每一天，上下滑照樣捲頁面。 */
.daily-bars__chart {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding-left: var(--gutter);
  border-radius: 4px;
  touch-action: pan-y;
  cursor: default;
}

.daily-bars__chart:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: 4px;
}

.daily-bars__caption {
  margin: 0 0 4px;
  font-size: var(--text-xs);
  line-height: 1.3;
  color: var(--ink-3);
}

.daily-bars__plot {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  align-items: end;
  flex: 1 1 128px;
  min-height: 128px;
  max-height: 260px;
  border-bottom: 1px solid var(--line-strong);
}

.daily-bars__plot + .daily-bars__caption {
  margin-top: 10px;
}

.daily-bars__plot--second {
  flex: none;
  min-height: 0;
  height: 30px;
}

/* 每根上面要寫數字：最高那根的數字寫在圖的上緣外面，先留一行的高度。 */
.is-labeled .daily-bars__plot {
  margin-top: 18px;
}

/* 橫線的刻度：線在直條後面，數字在左邊自己的一欄，不壓在直條上。 */
.daily-bars__grid {
  position: absolute;
  right: 0;
  left: 0;
  height: 0;
  border-top: 1px solid var(--line);
  pointer-events: none;
}

.daily-bars__tick {
  position: absolute;
  right: 100%;
  padding-right: 8px;
  font-size: var(--text-xs);
  line-height: 1;
  color: var(--ink-3);
  transform: translateY(-50%);
}

.daily-bars__col {
  position: relative;
  display: flex;
  align-items: flex-end;
  min-width: 0;
  height: 100%;
  /* 直條只占這一天的四分之三，旁邊留白，看起來是一根一根的，不是一整面。 */
  padding-inline: 12.5%;
}

.is-dense .daily-bars__col {
  padding-inline: 0;
}

/* 週六日墊一層很淡的底：一眼看得出每一週，也看得出週末是不是比較多人看。 */
.daily-bars__col.is-weekend {
  background: var(--surface-3);
}

/* 口徑改變的那天：左緣一條警示色細線，畫在直條上面才不會被填色蓋住。 */
.daily-bars__col.is-marked::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  width: 2px;
  background: var(--el-color-warning);
  pointer-events: none;
}

/* 天數少時一根會有一百多 px 寬，變成一整面色塊；限寬置中，看起來才是直條。 */
.daily-bars__fill {
  position: relative;
  display: block;
  width: 100%;
  max-width: 24px;
  margin-inline: auto;
  border-radius: 2px 2px 0 0;
  background: var(--el-color-primary);
  transition: opacity 120ms var(--ease-out);
}

.is-labeled .daily-bars__fill {
  max-width: 36px;
}

.is-dense .daily-bars__fill {
  max-width: none;
  border-radius: 0;
}

.daily-bars__fill.has-value {
  min-height: 1px;
}

.daily-bars__plot--second .daily-bars__fill {
  background: var(--ink-2);
}

/* 今天還沒過完：同一個顏色淡一半。 */
.is-partial .daily-bars__fill {
  background: color-mix(in oklab, var(--el-color-primary) 45%, var(--surface));
}

.daily-bars__plot--second .is-partial .daily-bars__fill {
  background: color-mix(in oklab, var(--ink-2) 45%, var(--surface));
}

/* 正在看某一天：其他天退後，那一天上下兩格一起留在前面。 */
.is-exploring .daily-bars__col:not(.is-active) .daily-bars__fill {
  opacity: 0.35;
}

.daily-bars__value {
  position: absolute;
  right: 0;
  left: 0;
  margin-bottom: 3px;
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-2);
  text-align: center;
  white-space: nowrap;
  pointer-events: none;
}

.daily-bars__value.is-zero {
  font-weight: 400;
  color: var(--ink-3);
}

.daily-bars__days {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  margin-top: 4px;
  font-size: var(--text-sm);
  line-height: 1.35;
  color: var(--ink-3);
  text-align: center;
  white-space: nowrap;
}

.daily-bars__weekday {
  display: block;
  font-size: var(--text-xs);
}

.daily-bars__axis {
  position: relative;
  height: 20px;
  margin-top: 4px;
  font-size: var(--text-xs);
  color: var(--ink-3);
}

.daily-bars__date {
  position: absolute;
  white-space: nowrap;
  transform: translateX(-50%);
}

/* 頭尾兩個日期靠邊對齊，不超出圖的左右。 */
.daily-bars__date.is-start {
  left: 0;
  transform: none;
}

.daily-bars__date.is-end {
  right: 0;
  transform: none;
}

.daily-bars__marker {
  margin: 4px 0 0;
}

/* 圖例和「每日數字」同一行，靠右。 */
.daily-bars__legend {
  display: flex;
  justify-content: flex-end;
  gap: 14px;
  height: 0;
  margin: 8px 0 0;
  font-size: var(--text-xs);
  line-height: 28px;
  color: var(--ink-3);
  pointer-events: none;
}

.daily-bars__legend span::before {
  content: '';
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 5px;
  border-radius: 2px;
  background: var(--surface-3);
  vertical-align: -1px;
}

.daily-bars__legend .is-weekend::before {
  box-shadow: inset 0 0 0 1px var(--line);
}

.daily-bars__legend .is-partial::before {
  background: color-mix(in oklab, var(--el-color-primary) 45%, var(--surface));
}

.daily-bars__table {
  flex: none;
  margin-top: 8px;
}

.daily-bars__legend + .daily-bars__table {
  margin-top: 0;
}

.daily-bars__tools {
  max-width: 420px;
  text-align: right;
}

.daily-bars__rows {
  max-width: 420px;
  overflow-x: auto;
}

.daily-bars__table table {
  width: 100%;
  border-collapse: collapse;
}

.daily-bars__table th,
.daily-bars__table td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: right;
  white-space: nowrap;
}

.daily-bars__table th:first-child {
  text-align: left;
}

.daily-bars__row-day {
  margin-left: 8px;
  color: var(--ink-3);
}

/* 圖表窄於 480px（手機）：日期只留「日」，月份只寫在第一根與換月那一根；摘要自己一行，換成某一天時不會擠掉標題。 */
@container (max-width: 560px) {
  .daily-bars__date.is-tight {
    display: none;
  }
}

@container (max-width: 480px) {
  .daily-bars__day:not(.is-month-start) .daily-bars__month {
    display: none;
  }

  .daily-bars__readout {
    flex-basis: 100%;
  }

  /* 四欄在手機上剛好放得下，不用左右捲：「今天，還沒過完」換到日期下面。 */
  .daily-bars__row-day.is-long {
    display: block;
    margin-left: 0;
  }

  .daily-bars__table th,
  .daily-bars__table td {
    padding-inline: 5px;
  }
}

@media (max-width: 720px) {
  .daily-bars__legend {
    line-height: 44px;
  }
}
</style>

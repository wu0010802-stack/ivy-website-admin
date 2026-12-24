<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { ProgressMonth } from '../../../api/types'
import { taipeiToday } from '../../../admissions/academic'
import { STATUS_KEYS, STATUS_LABELS, monthColumns, noEarlyText, statusCounts, type StatusKey } from '../../../admissions/progressText'
import { notifyError } from '../../../composables/notify'
import { buildCsv, downloadCsv, rocMonthCsv } from '../../../utils/csv'
import AnalyticsExplainer from '../../analytics/AnalyticsExplainer.vue'

// 每個月參觀的孩子，現在到哪一步（2026-12-23）：一根是一個月，高是參觀幾位，由下往上是走得多遠
// （已註冊、已預繳、還在考慮），最上面灰的是沒有繼續。看得出人變多變少，也看得出每一批還剩多少可以爭取。
// 操作同成效統計的每日直條（DailyBars）：滑鼠停、手指滑、左右鍵，都寫在標題右邊同一個位置；完整數字在下面的表。
// 刻意不畫每個月的比率：剛參觀的月份還沒到會預繳的時候，畫成線一定往下掉；要比就看表裡「30 天內預繳」。
const props = defineProps<{ months: readonly ProgressMonth[]; earlyDays: number; exportFilename: string }>()

const titleId = useId()
const columns = computed(() => monthColumns(props.months, taipeiToday()))
const max = computed(() => Math.max(1, ...props.months.map((row) => row.visits)))
const share = (value: number) => `${(value / max.value) * 100}%`
/** 由上往下畫（和圖例、圖上看到的順序一樣）：沒有繼續在最上面，已註冊貼著底線。 */
const stack = [...STATUS_KEYS].reverse()

const total = computed(() => {
  const sum = { visits: 0, enrolled: 0, deposited: 0, open: 0, none: 0 }
  for (const row of props.months) {
    sum.visits += row.visits
    const counts = statusCounts(row)
    for (const key of STATUS_KEYS) sum[key] += counts[key]
  }
  return sum
})

const active = ref<number | null>(null)
watch(() => props.months, () => { active.value = null })
const chart = ref<HTMLElement | null>(null)
const picked = computed(() => (active.value === null ? null : (columns.value[active.value] ?? null)))
const monthName = (month: string) => `${Number(month.split('.')[1])} 月`
const parts = (counts: Record<StatusKey, number>) => STATUS_KEYS.map((key) => `${STATUS_LABELS[key]} ${counts[key]}`)
const spoken = computed(() =>
  picked.value
    ? `${picked.value.month.replace('.', ' 年 ')} 月${picked.value.current ? '，還沒過完' : ''}，參觀 ${picked.value.row.visits} 位，${parts(picked.value.counts).join('、')}`
    : `${props.months.length} 個月參觀 ${total.value.visits} 位，${parts(total.value).join('、')}`,
)

function pickAt(event: PointerEvent) {
  const box = chart.value?.querySelector('.months__plot')?.getBoundingClientRect()
  if (!box?.width) return
  const index = Math.floor(((event.clientX - box.left) / box.width) * columns.value.length)
  active.value = Math.min(columns.value.length - 1, Math.max(0, index))
}
/** 滑鼠離開就回到合計；手指放開後留著最後碰的那個月，才看得清楚。 */
function leave(event: PointerEvent) {
  if (event.pointerType !== 'touch') active.value = null
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    active.value = null
    return
  }
  const end = columns.value.length - 1
  const from = active.value ?? end
  const next = { ArrowLeft: active.value === null ? end : from - 1, ArrowRight: active.value === null ? end : from + 1, Home: 0, End: end }[event.key]
  if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  active.value = Math.min(end, Math.max(0, next))
}

const newestFirst = computed(() => [...columns.value].reverse())
const early = (row: ProgressMonth) => (row.early ? `${row.early.deposits}／${row.early.visits}` : noEarlyText(row.month, props.earlyDays, taipeiToday()))
const HEADERS = computed(() => [
  '參觀月份', '參觀', ...STATUS_KEYS.map((key) => STATUS_LABELS[key]), `${props.earlyDays} 天內預繳`, '當月收到預繳', '當月註冊', '當月退出',
])
function exportCsv() {
  const rows = newestFirst.value.map(({ row, counts }) => [
    rocMonthCsv(row.month), row.visits, ...STATUS_KEYS.map((key) => counts[key]), row.early ? row.early.deposits : '',
    row.happened.deposits, row.happened.enrollments, row.happened.withdrawals,
  ])
  try {
    downloadCsv(props.exportFilename, buildCsv(HEADERS.value, rows))
  } catch {
    notifyError('匯出失敗，請再試一次。')
  }
}
</script>

<template>
  <figure class="months" :class="{ 'is-exploring': active !== null }" :aria-labelledby="titleId">
    <figcaption class="months__head">
      <h2 :id="titleId" class="months__title">每個月參觀的孩子，現在到哪一步</h2>
      <p class="months__readout" aria-hidden="true" data-test="progress-months-readout">
        <template v-if="picked"><strong>{{ picked.month.split('.')[0] }} 年 {{ monthName(picked.month) }}</strong><span>參觀 {{ picked.row.visits }} 位</span><span v-if="picked.current">還沒過完</span></template>
        <template v-else><span>{{ months.length }} 個月參觀 {{ total.visits }} 位</span></template>
      </p>
    </figcaption>
    <!-- 圖例寫出現在看的那個月（或合計）各幾位：眼睛不用在圖和表之間來回對。 -->
    <ul class="months__legend">
      <li v-for="key in STATUS_KEYS" :key="key"><i :class="`is-${key}`" aria-hidden="true" />{{ STATUS_LABELS[key] }}<b class="num">{{ (picked?.counts ?? total)[key] }}</b></li>
    </ul>
    <div
      ref="chart"
      class="months__chart"
      :style="{ '--n': columns.length }"
      role="slider"
      tabindex="0"
      aria-label="每個月參觀的孩子現在到哪一步，左右鍵看每個月"
      aria-valuemin="1"
      :aria-valuemax="columns.length"
      :aria-valuenow="(active ?? columns.length - 1) + 1"
      :aria-valuetext="spoken"
      @pointerdown="pickAt"
      @pointermove="pickAt"
      @pointerleave="leave"
      @keydown="onKeydown"
      @blur="active = null"
    >
      <div class="months__plot">
        <div v-for="(column, index) in columns" :key="column.month" class="months__col" :class="{ 'is-active': active === index }">
          <span class="months__total num">{{ column.row.visits }}</span>
          <span class="months__bar" :style="{ height: share(column.row.visits) }">
            <template v-for="key in stack" :key="key"><span v-if="column.counts[key]" class="months__part" :class="`is-${key}`" :style="{ flexGrow: column.counts[key] }" /></template>
          </span>
        </div>
      </div>
      <div class="months__axis num" aria-hidden="true">
        <span v-for="(column, index) in columns" :key="column.month" :class="{ 'is-active': active === index }">{{ column.label }}<span class="months__unit">月</span><small v-if="column.current">到今天</small><small v-else-if="column.year">{{ column.year }}</small></span>
      </div>
    </div>
    <AnalyticsExplainer summary="每月數字" class="months__table">
      <p class="hint">前五欄是那個月參觀的孩子現在的狀態。「{{ earlyDays }} 天內預繳」每個月都給同樣長的時間，才比得出這一批是不是比較慢；後三欄是那個月裡發生的，不管孩子什麼時候來參觀，之後退出的也算收過。</p>
      <div class="months__tools"><el-button size="small" text data-test="progress-months-csv" aria-label="把每月數字匯出 CSV" @click="exportCsv">匯出 CSV</el-button></div>
      <div class="months__rows" role="region" tabindex="0" aria-label="每月數字（可左右捲動）">
        <table>
          <thead><tr><th v-for="header in HEADERS" :key="header" scope="col">{{ header }}</th></tr></thead>
          <tbody>
            <tr v-for="{ row, counts, current } in newestFirst" :key="row.month">
              <th scope="row" class="num">{{ row.month }}<span v-if="current" class="months__so-far">到今天</span></th>
              <td class="num">{{ row.visits }}</td>
              <td v-for="key in STATUS_KEYS" :key="key" class="num">{{ counts[key] }}</td>
              <td class="num" :class="{ 'months__quiet': !row.early }">{{ early(row) }}</td>
              <td class="num">{{ row.happened.deposits }}</td>
              <td class="num">{{ row.happened.enrollments }}</td>
              <td class="num">{{ row.happened.withdrawals }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </AnalyticsExplainer>
  </figure>
</template>

<style scoped>
.months {
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin: 0;
  container-type: inline-size;
}

.months__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 16px;
}

.months__title {
  font-size: var(--text-md);
}

/* 換成某個月時高度不變，下面的圖才不會上下跳。 */
.months__readout {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  min-height: 1.55em;
  color: var(--ink-2);
  font-variant-numeric: tabular-nums;
}

.months__readout strong {
  font-weight: 600;
  color: var(--ink);
}

.months__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 18px;
  margin: 6px 0 0;
  padding: 0;
  font-size: var(--text-sm);
  color: var(--ink-2);
  list-style: none;
}

.months__legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  vertical-align: -1px;
}

.months__legend b {
  display: inline-block;
  min-width: 1.6em;
  margin-left: 6px;
  font-weight: 600;
  color: var(--ink);
}

.is-enrolled {
  background: var(--progress-enrolled);
}

.is-deposited {
  background: var(--progress-deposited);
}

.is-open {
  background: var(--progress-open);
}

.is-none {
  background: var(--progress-none);
}

/* 手指在圖上左右滑是看每個月，上下滑照樣捲頁面。 */
.months__chart {
  margin-top: 10px;
  border-radius: 4px;
  touch-action: pan-y;
  cursor: default;
}

.months__chart:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: 4px;
}

.months__plot,
.months__axis {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
}

/* 上緣留一行字給最高那一根的數字；直條的高度照欄高的百分比算，數字不能佔掉它的空間，長短才成比例。 */
.months__plot {
  height: 200px;
  padding-top: 20px;
  border-bottom: 1px solid var(--line-strong);
}

.months__col {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
  height: 100%;
}

/* 每一根上面寫參觀幾位：灰的那段很淡，高度要靠數字認。 */
.months__total {
  flex: none;
  margin-bottom: 4px;
  font-size: var(--text-xs);
  line-height: 1.3;
  color: var(--ink-2);
}

.months__bar {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 2px;
  width: 58%;
  max-width: 34px;
  overflow: hidden;
  border-radius: 3px 3px 0 0;
  transition: opacity 120ms var(--ease-out);
}

.months__part {
  display: block;
  flex: 1 1 0;
  min-height: 2px;
}

.is-exploring .months__col:not(.is-active) .months__bar {
  opacity: 0.4;
}

.is-exploring .is-active .months__total {
  font-weight: 600;
  color: var(--ink);
}

.months__axis {
  margin-top: 5px;
  font-size: var(--text-sm);
  line-height: 1.35;
  color: var(--ink-3);
  text-align: center;
  white-space: nowrap;
}

.months__axis small {
  display: block;
  font-size: var(--text-xs);
}

.months__axis .is-active {
  color: var(--ink);
}

.months__table {
  margin-top: 8px;
}

.months__table :deep(.explainer__body) {
  max-width: none;
}

.months__tools {
  text-align: right;
}

.months__rows {
  overflow-x: auto;
}

.months__rows table {
  width: 100%;
  border-collapse: collapse;
}

.months__rows th,
.months__rows td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: right;
  white-space: nowrap;
}

.months__rows th:first-child {
  position: sticky;
  left: 0;
  background: var(--surface);
  text-align: left;
}

.months__so-far {
  margin-left: 6px;
  color: var(--ink-3);
}

.months__quiet {
  color: var(--ink-3);
}

@container (max-width: 560px) {
  .months__plot {
    height: 168px;
  }

  .months__bar {
    width: 66%;
  }

  .months__axis {
    font-size: var(--text-xs);
  }

  .months__legend {
    gap: 2px 14px;
  }
}

/* 十二個月在手機上一格不到 28px：月份只留數字，兩位數的月份才不會黏在一起。 */
@container (max-width: 420px) {
  .months__unit {
    display: none;
  }
}
</style>

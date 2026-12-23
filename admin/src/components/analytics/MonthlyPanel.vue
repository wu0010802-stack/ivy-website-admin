<script setup lang="ts">
import { computed } from 'vue'
import { FORM_STEP_LABELS, SOURCE_LABELS, formatDuration, journeyPageLabel } from '../../api/engagement'
import {
  changeText, lastYearMonth, monthLabel, monthRow, type MonthlyItem, type MonthlySummary,
} from '../../api/analyticsMore'
import AnalyticsExplainer from './AnalyticsExplainer.vue'
import LoadFailure from './LoadFailure.vue'
import MonthlyTable, { type MonthCell, type MonthColumn, type MonthRow } from './MonthlyTable.vue'
import { analyticsCsvName, saveAnalyticsCsv } from './csvExport'
import { formatCount, formatPortion, splitLabel } from './format'
import { coveredDays, monthTrend, perDay } from './months'
import { useAnalyticsResource } from './requests'

// 每月比較（2026-11-20，docs/specs/2026-11-20-analytics-more-design.md §1）：內容興趣的原始紀錄只留 90 天，
// 這裡讀的是每天重算、之後一直留著的每月彙總，明年同月起每一格下面多一行「比去年同月」。
// 期間與裝置選單在這一類不適用（一欄就是一個月），AnalyticsView 會把它們藏起來。只有切到這一類才讀。
// 2026-12-23：開頭那一句直接比這個月和上個月；本月只算到昨天、第一個月從月中起算，天數不同不能比總數，
// 一律換成平均每天（預約少，用平均每週）。去年同月也這樣比。
const props = withDefaults(defineProps<{ active?: boolean }>(), { active: true })

const { data, loading, failed, updating, load } = useAnalyticsResource<MonthlySummary>(() => '/admin/analytics/monthly', () => props.active)

const months = computed(() => data.value?.months ?? [])
const byMonth = computed(() => new Map(months.value.map((item) => [item.month, item])))
const showBookings = computed(() => months.value.some((item) => item.bookings !== null))
const lastYear = (item: MonthlyItem) => byMonth.value.get(lastYearMonth(item.month))
const hasYearOverYear = computed(() => months.value.some((item) => lastYear(item)))
const trend = computed(() => monthTrend(months.value))
const firstMonth = computed(() => months.value.at(-1)?.month ?? '')

/** 這個月涵蓋哪幾天；整個月都有就不寫。 */
function coverage(item: MonthlyItem): string {
  if (!item.first_day || !item.last_day) return ''
  const first = item.first_day.slice(5).replace('-', '/')
  const last = item.last_day.slice(5).replace('-', '/')
  if (item.complete && item.first_day.endsWith('-01')) return ''
  return item.complete ? `${first} 起` : `${first}–${last}`
}

// 同一年只在第一欄與跨年那一欄寫年份，月份多的時候每一欄才窄得下來。
const columns = (items: readonly MonthlyItem[]): MonthColumn[] =>
  items.map((item, index) => ({
    key: item.month,
    label: index === 0 || item.month.slice(0, 4) !== items[index - 1]!.month.slice(0, 4) ? monthLabel(item.month) : `${Number(item.month.slice(5))} 月`,
    note: coverage(item) || undefined,
  }))

function mobileShare(item: MonthlyItem): number | null {
  return item.sessions ? (monthRow(item.devices, 'mobile')?.sessions ?? 0) / item.sessions : null
}

function returningShare(item: MonthlyItem): number | null {
  const known = (monthRow(item.returning, 'new')?.sessions ?? 0) + (monthRow(item.returning, 'returning')?.sessions ?? 0)
  return known ? (monthRow(item.returning, 'returning')?.sessions ?? 0) / known : null
}

function visitSessions(item: MonthlyItem): number | null {
  return item.sessions === null ? null : monthRow(item.form, 'visit')?.sessions ?? 0
}

/** pace：次數換成平均每天或每週，天數不同的月份才比得起來；比例與停留不用。 */
type Metric = { key: string; label: string; hint?: string; value: (item: MonthlyItem) => number | null; format?: (value: number) => string; pace?: 'day' | 'week' }
const metrics = computed<Metric[]>(() => [
  { key: 'views', label: '瀏覽', hint: '次', value: (item) => item.page_views, pace: 'day' },
  { key: 'sessions', label: '造訪', hint: '次', value: (item) => item.sessions, pace: 'day' },
  { key: 'mobile', label: '手機占', value: mobileShare, format: formatPortion },
  { key: 'returning', label: '回訪占', value: returningShare, format: formatPortion },
  { key: 'pages', label: '每次看幾頁', value: (item) => (item.sessions ? (item.visits ?? 0) / item.sessions : null), format: (value) => value.toFixed(1) },
  { key: 'stay', label: '每次停留', hint: '中位數', value: (item) => item.median_session_ms, format: formatDuration },
  { key: 'visit', label: '進到預約頁', hint: '造訪', value: visitSessions, pace: 'day' },
  { key: 'booked', label: '送出預約', hint: '造訪', value: (item) => item.booked_sessions, pace: 'week' },
  ...(showBookings.value ? [{ key: 'bookings', label: '實際預約', hint: '筆', value: (item: MonthlyItem) => item.bookings, pace: 'week' as const }] : []),
])

const rounded = (value: number) => (value > 0 && value < 1 ? '不到 1' : formatCount(Math.round(value)))
/** 開頭那一句後半：最近這個月和前一個月，平均每週幾筆線上預約；沒有權限就不寫。 */
const bookingPace = computed(() => {
  const { bookings: now = null, bookingsBefore: before = null } = (showBookings.value && trend.value) || {}
  return now === null || before === null ? null : { now: rounded(now), before: rounded(before) }
})
function paceText(item: MonthlyItem, metric: Metric): string {
  const daily = metric.pace ? perDay(item, metric.value(item)) : null
  if (daily === null) return ''
  return metric.pace === 'week' ? `每週 ${rounded(daily * 7)}` : `每天 ${rounded(daily)}`
}
function yoy(item: MonthlyItem, metric: Metric): string {
  const before = lastYear(item)
  if (!before || !metric.pace) return ''
  const text = changeText(perDay(item, metric.value(item)), perDay(before, metric.value(before)))
  return text ? `去年 ${text}` : ''
}

const overviewRows = computed<MonthRow[]>(() => metrics.value.map((metric) => ({
  key: metric.key,
  label: metric.label,
  hint: metric.hint,
  cells: months.value.map((item) => {
    const value = metric.value(item)
    return {
      text: value === null || value === undefined ? '—' : metric.format ? metric.format(value) : formatCount(value),
      aside: paceText(item, metric),
      note: yoy(item, metric),
    }
  }),
})))

// 其他三張表只列有造訪紀錄的月份；項目照所有月份加總由多到少，兩個月的同一項並排。
const visited = computed(() => months.value.filter((item) => item.sessions))
function ranked(rowsOf: (item: MonthlyItem) => MonthlyItem['sources'], amount: 'sessions' | 'visits'): string[] {
  const totals = new Map<string, number>()
  for (const item of months.value) for (const row of rowsOf(item)) totals.set(row.key, (totals.get(row.key) ?? 0) + row[amount])
  return [...totals].sort((a, b) => b[1] - a[1]).map(([key]) => key)
}
const sourceRows = computed<MonthRow[]>(() => ranked((item) => item.sources, 'sessions').map((key) => ({
  key,
  label: splitLabel(SOURCE_LABELS[key] ?? key).name,
  cells: visited.value.map((item): MonthCell => {
    const count = monthRow(item.sources, key)?.sessions ?? 0
    return { text: formatCount(count), aside: count ? formatPortion(count / item.sessions!) : '', quiet: !count }
  }),
})))
const STEP_KEYS = ['visit', 'campus', 'form_date', 'form_slot', 'form_contact', 'form_submit', 'booking_done'] as const
const formRows = computed<MonthRow[]>(() => STEP_KEYS.map((key) => ({
  key,
  label: FORM_STEP_LABELS[key] ?? key,
  cells: visited.value.map((item): MonthCell => {
    const entered = monthRow(item.form, 'visit')?.sessions ?? 0
    const count = monthRow(item.form, key)?.sessions ?? 0
    return { text: formatCount(count), aside: entered && key !== 'visit' ? formatPortion(count / entered) : '', quiet: !count }
  }),
})))
const pageTableRows = computed<MonthRow[]>(() => ranked((item) => item.pages, 'visits').map((key) => ({
  key,
  label: journeyPageLabel(key),
  cells: visited.value.map((item): MonthCell => {
    const row = monthRow(item.pages, key)
    return { text: formatCount(row?.visits ?? 0), aside: row?.median_ms ? formatDuration(row.median_ms) : '', quiet: !row?.visits }
  }),
})))

// 匯出照舊一列一個月、一欄一個項目：在 Excel 裡接著往下加比較好用。
function exportOverview() {
  saveAnalyticsCsv(
    analyticsCsvName('每月總覽', '全站', months.value.length ? `${months.value.at(-1)!.month}–${months.value[0]!.month}` : ''),
    ['月份', '涵蓋', '天數', ...metrics.value.map((metric) => metric.hint ? `${metric.label}（${metric.hint}）` : metric.label)],
    months.value.map((item) => [item.month, coverage(item) || '整月', coveredDays(item) || '', ...metrics.value.map((metric) => {
      const value = metric.value(item)
      return value === null || value === undefined ? '' : metric.format ? metric.format(value) : value
    })]),
  )
}
</script>

<template>
  <section class="monthly" aria-label="每月比較" :aria-busy="loading">
    <LoadFailure v-if="failed" message="讀不到每月比較。" :stale="data ? '上一次讀到' : ''" class="monthly__alert" @retry="load" />
    <div v-if="loading && !data" class="panel">
      <el-skeleton animated :rows="8" class="panel__body" aria-label="正在讀取每月比較" />
    </div>
    <div v-else-if="data" class="monthly__view" :class="{ 'is-updating': updating }">
      <div class="monthly__context">
        <p class="monthly__lede" data-test="monthly-lede">
          <template v-if="!months.length">還沒有任何一個月的紀錄。</template>
          <template v-else-if="!trend">滿 7 天的月份還不到兩個；之後這裡會寫最近一個月比前一個月多還是少。</template>
          <template v-else>
            <!-- 每一塊自己不換行，標點跟著前一塊，不會跑到行首。 -->
            <span>{{ trend.month }}平均每天 <strong class="num">{{ rounded(trend.sessions) }}</strong> 次造訪，</span>
            <span>{{ trend.change }}{{ bookingPace ? '；' : '。' }}</span>
            <template v-if="bookingPace">
              <span>線上預約平均每週 <strong class="num">{{ bookingPace.now }}</strong> 筆，</span>
              <span>{{ trend.before }}是 {{ bookingPace.before }} 筆。</span>
            </template>
          </template>
        </p>
        <AnalyticsExplainer>
          <p>「瀏覽」是頁面被打開的次數；「造訪」是同一個分頁連續看的一串頁面（不是人數）。兩個都從成效統計起算日（{{ data.stats_start ? data.stats_start.slice(5).replace('-', '/') : '—' }}）開始算，本月算到昨天。</p>
          <p>每個月涵蓋的天數不同，比多比少一律用平均每天（預約用平均每週）；還不到 7 天的月份先不拿來比。</p>
          <p>「送出預約」是瀏覽器回報有送出預約的造訪；「實際預約」是那個月官網表單送出、沒有標成測試或重複的預約案件（和招生統計同一個口徑，限有招生統計權限的帳號）。</p>
          <p>「回訪占」只算認得出是不是第一次來的造訪（同一台裝置跨天再來算回訪）。</p>
          <p v-if="firstMonth">{{ hasYearOverYear ? '「去年」是和去年同月比，只比次數，不比比例。' : `每個月的數字會一直留著；到 ${Number(firstMonth.slice(0, 4)) + 1} 年 ${Number(firstMonth.slice(5))} 月起，每一格下面會多一行「比去年同月」。` }}</p>
        </AnalyticsExplainer>
      </div>

      <div class="monthly__grid">
        <section class="panel" :class="{ 'is-empty': !months.length }" aria-labelledby="monthly-overview-title">
          <div class="panel__head">
            <h2 id="monthly-overview-title">每月總覽</h2>
            <el-button v-if="months.length" size="small" text data-test="monthly-csv" aria-label="把「每月總覽」匯出 CSV" @click="exportOverview">匯出 CSV</el-button>
          </div>
          <div v-if="months.length" class="panel__body">
            <MonthlyTable data-test="monthly-overview" caption="每月總覽" heading="項目" :months="columns(months)" :rows="overviewRows" aside-width="4.6em" stacked />
          </div>
        </section>

        <template v-if="visited.length">
          <section class="panel" aria-labelledby="monthly-sources-title">
            <div class="panel__head"><h2 id="monthly-sources-title">每月從哪裡來<span class="monthly__head-sub">造訪次數與占當月</span></h2></div>
            <div class="panel__body">
              <MonthlyTable data-test="monthly-sources" caption="每月從哪裡來" heading="來源" :months="columns(visited)" :rows="sourceRows" aside-width="2.6em" />
            </div>
          </section>

          <section class="panel" aria-labelledby="monthly-form-title">
            <div class="panel__head"><h2 id="monthly-form-title">每月預約表單走到哪一步<span class="monthly__head-sub">造訪次數與占進到預約頁</span></h2></div>
            <div class="panel__body">
              <MonthlyTable data-test="monthly-form" caption="每月預約表單走到哪一步" heading="步驟" :months="columns(visited)" :rows="formRows" aside-width="2.6em" />
            </div>
          </section>

          <section class="panel" aria-labelledby="monthly-pages-title">
            <div class="panel__head"><h2 id="monthly-pages-title">每月各頁<span class="monthly__head-sub">瀏覽次數與停留（中位數）</span></h2></div>
            <div class="panel__body">
              <MonthlyTable data-test="monthly-pages" caption="每月各頁" heading="頁面" :months="columns(visited)" :rows="pageTableRows" aside-width="3.4em" />
            </div>
          </section>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.monthly__alert {
  margin-bottom: 16px;
}

.monthly__view {
  display: grid;
  gap: 20px;
  min-width: 0;
  transition: opacity 180ms var(--ease-out);
}

.monthly__view.is-updating {
  opacity: 0.6;
}

.monthly__context {
  display: grid;
  gap: 2px;
}

.monthly__lede {
  margin: 0 0 2px;
  font-size: var(--text-xl);
  line-height: 1.6;
  color: var(--ink-2);
}

.monthly__lede > span {
  display: inline-block;
}

.monthly__lede strong {
  font-weight: 600;
  color: var(--ink);
}

/* 四張表兩兩並排，同一段月份左右對著看；1100px 以下一欄。 */
.monthly__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.monthly__grid .panel + .panel {
  margin-top: 0;
}

.monthly__head-sub {
  margin-left: 8px;
  font-size: var(--text-sm);
  font-weight: 400;
  color: var(--ink-3);
}

@media (max-width: 1100px) {
  .monthly__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 720px) {
  .monthly__lede {
    font-size: var(--text-lg);
  }
}
</style>

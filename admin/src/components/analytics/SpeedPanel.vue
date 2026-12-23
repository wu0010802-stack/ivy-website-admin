<script setup lang="ts">
import { computed, watch } from 'vue'
import { MIN_VITAL_SAMPLES, RATING_LABELS, formatVital, vitalRating, vitalTable, type TrafficSummary, type TrafficVital } from '../../api/traffic'
import AnalyticsExplainer from './AnalyticsExplainer.vue'
import AnalyticsMeta from './AnalyticsMeta.vue'
import LoadFailure from './LoadFailure.vue'
import { analyticsCsvName, saveAnalyticsCsv } from './csvExport'
import { DEFAULT_ANALYTICS_DAYS, periodText, type AnalyticsDays } from './filters'
import { formatCount } from './format'
import { useAnalyticsResource } from './requests'

// 網頁速度（官網自己量的）：網站狀況的第一張表。2026-12-23 從「官網瀏覽與速度」面板拆出來，
// 瀏覽次數併進總覽（每日數字）與「看了什麼」（各頁）。期間由頁首共用的那一組決定。
const props = withDefaults(defineProps<{ days?: AnalyticsDays; active?: boolean }>(), { days: DEFAULT_ANALYTICS_DAYS, active: true })
const emit = defineEmits<{ updating: [value: boolean] }>()

const { data: summary, loading, failed, updating, load } = useAnalyticsResource<TrafficSummary>(
  () => `/admin/analytics/traffic?days=${props.days}`,
  () => props.active,
)
watch(updating, (value) => emit('updating', value))

const rangeText = computed(() => (summary.value ? `${summary.value.since.replaceAll('-', '/')}–${summary.value.until.replaceAll('-', '/')}` : ''))
// 畫面上的期間：起點碰到成效統計的起算日時補一句（CSV 檔名仍用 rangeText）。
const metaPeriod = computed(() => (summary.value ? periodText(summary.value.since, summary.value.until) : ''))
const vitals = computed(() => vitalTable(summary.value?.vitals ?? []))
const DEVICES = [{ key: 'mobile', label: '手機' }, { key: 'desktop', label: '電腦' }] as const
const RATING_TAG = { good: 'success', needs_improvement: 'warning', poor: 'danger', too_few: 'info' } as const
const ratingOf = (vital: TrafficVital) => vitalRating(vital)

// 匯出（2026-10-06）：格子照畫面寫「數值 評等 量測 N 次」，沒有資料的格子空白；欄名同畫面。
function vitalCell(metric: TrafficVital['metric'], vital: TrafficVital | null): string {
  return vital ? `${formatVital(metric, vital.p75)} ${RATING_LABELS[ratingOf(vital)]} 量測 ${vital.samples} 次` : ''
}
function exportVitals() {
  saveAnalyticsCsv(
    analyticsCsvName('網頁速度', '官網全站', rangeText.value),
    ['項目', ...DEVICES.map((device) => device.label)],
    vitals.value.map((row) => [row.name, ...DEVICES.map((device) => vitalCell(row.metric, row[device.key]))]),
  )
}
</script>

<template>
  <section class="panel speed" :class="{ 'is-empty': summary && !vitals.length, 'is-updating': updating }" aria-labelledby="speed-title" :aria-busy="loading">
    <div class="panel__head">
      <h2 id="speed-title">網頁速度<span class="speed__sub">多數訪客的體驗</span></h2>
      <el-button v-if="vitals.length" size="small" text data-test="analytics-csv-vitals" aria-label="把「網頁速度」匯出 CSV" @click="exportVitals">匯出 CSV</el-button>
    </div>
    <div class="panel__body speed__body">
      <LoadFailure v-if="failed" message="讀不到網頁速度。" :stale="rangeText" @retry="load" />
      <el-skeleton v-if="loading && !summary" animated :rows="5" aria-label="正在讀取網頁速度" />
      <p v-else-if="summary && !vitals.length" class="hint">這段期間還沒有速度資料。</p>
      <template v-else-if="summary">
        <table class="speed__table">
          <thead>
            <tr><th scope="col">項目</th><th v-for="device in DEVICES" :key="device.key" scope="col">{{ device.label }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in vitals" :key="row.metric">
              <th scope="row" :title="row.abbr"><span class="speed__name">{{ row.name }}</span><span class="hint">{{ row.hint }}</span></th>
              <td v-for="device in DEVICES" :key="device.key">
                <div v-if="row[device.key]" class="speed__cell">
                  <span class="num speed__value">{{ formatVital(row.metric, row[device.key]!.p75) }}</span>
                  <el-tag size="small" :type="RATING_TAG[ratingOf(row[device.key]!)]">{{ RATING_LABELS[ratingOf(row[device.key]!)] }}</el-tag>
                  <span class="hint num">量測 {{ formatCount(row[device.key]!.samples) }} 次</span>
                </div>
                <span v-else class="hint">沒有資料</span>
              </td>
            </tr>
          </tbody>
        </table>
        <AnalyticsMeta :period="metaPeriod" unit="每一次開啟網頁量到的速度" :as-of="summary.as_of" coverage="官網自己量的" />
        <AnalyticsExplainer>
          <p>每 4 位訪客中有 3 位的體驗不比這個數字差。量測不到 {{ MIN_VITAL_SAMPLES }} 次時資料太少，先不評等。</p>
          <p>旁邊的「Chrome 真實使用者」是 Google 從 Chrome 收集的，算法相同、來源不同，兩邊有落差是正常的。</p>
        </AnalyticsExplainer>
      </template>
    </div>
  </section>
</template>

<style scoped>
.speed {
  min-width: 0;
  transition: opacity 180ms var(--ease-out);
}

.speed.is-updating {
  opacity: 0.6;
}

.speed__sub {
  margin-left: 10px;
  font-size: var(--text-sm);
  font-weight: 400;
  color: var(--ink-3);
}

.speed__body {
  display: grid;
  gap: 16px;
}

.speed__body > .hint {
  margin: 0;
}

.speed__table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: var(--text-base);
}

.speed__table th,
.speed__table td {
  padding: 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}

.speed__table thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-weight: 500;
}

/* 「良好：0.1 以下，越小越穩」要換行時在標點後面，不留一個「穩」字。 */
.speed__table tbody th {
  font-weight: 400;
  word-break: keep-all;
}

.speed__name {
  display: block;
  color: var(--ink);
}

.speed__cell {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.speed__value {
  font-weight: 600;
}

.speed__cell .hint {
  flex-basis: 100%;
}

@media (max-width: 720px) {
  .speed__table th,
  .speed__table td {
    padding: 10px 6px;
  }

  .speed__table th:first-child {
    width: 39%;
    padding-left: 0;
  }

  /* 手機的說明字放大到 14px，「量測 1,246 次」會把「次」擠到下一行；這裡留原本的大小、不換行。 */
  .speed__cell .hint {
    font-size: var(--text-sm);
    white-space: nowrap;
  }
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { NOT_FOUND_REF_LABELS, type NotFoundSummary } from '../../api/analyticsMore'
import AnalyticsExplainer from './AnalyticsExplainer.vue'
import LoadFailure from './LoadFailure.vue'
import { analyticsCsvName, saveAnalyticsCsv } from './csvExport'
import { DEFAULT_ANALYTICS_DAYS, periodText, type AnalyticsDays } from './filters'
import { formatCount } from './format'
import { useAnalyticsResource } from './requests'
import RowsToggle from './RowsToggle.vue'

// 找不到的網址（2026-11-20，docs/specs/2026-11-20-analytics-more-design.md §4）：訪客與搜尋引擎落在哪些不存在的網址，
// 看舊網站（Wix）的連結要補哪些轉址。訪客的次數排前面；爬蟲自己來抓的另列一欄。
const props = withDefaults(defineProps<{ days?: AnalyticsDays; active?: boolean }>(), { days: DEFAULT_ANALYTICS_DAYS, active: true })

const { data, loading, failed, load } = useAnalyticsResource<NotFoundSummary>(() => `/admin/analytics/not-found?days=${props.days}`, () => props.active)

const paths = computed(() => data.value?.paths ?? [])
const visitorTotal = computed(() => (data.value?.totals ?? []).filter((row) => row.ref !== 'crawler').reduce((sum, row) => sum + row.hits, 0))
const crawlerTotal = computed(() => data.value?.totals.find((row) => row.ref === 'crawler')?.hits ?? 0)
const period = computed(() => (data.value ? periodText(data.value.since, data.value.until) : ''))
const LIMIT = 10
const expanded = ref(false)
const shown = computed(() => (expanded.value ? paths.value : paths.value.slice(0, LIMIT)))

const refTexts = (refs: readonly { ref: string; hits: number }[]) =>
  refs.filter((row) => row.ref !== 'crawler').map((row) => `${(NOT_FOUND_REF_LABELS[row.ref] ?? row.ref).replace(/（.*）$/, '')} ${row.hits}`)

function crawlerHits(refs: readonly { ref: string; hits: number }[]): number {
  return refs.find((row) => row.ref === 'crawler')?.hits ?? 0
}

function exportCsv() {
  if (!data.value) return
  saveAnalyticsCsv(analyticsCsvName('找不到的網址', '全站', period.value), ['網址', '訪客次數', '訪客從哪裡來', '爬蟲次數', '最後一次'],
    paths.value.map((row) => [row.path, row.visitor_hits, refTexts(row.refs).join('、'), crawlerHits(row.refs), row.last_day]))
}
</script>

<template>
  <section class="panel not-found" :class="{ 'is-empty': data && !paths.length, 'is-updating': loading && data }" aria-labelledby="not-found-title" :aria-busy="loading">
    <div class="panel__head">
      <h2 id="not-found-title">找不到的網址</h2>
      <el-button v-if="paths.length" size="small" text data-test="not-found-csv" aria-label="把「找不到的網址」匯出 CSV" @click="exportCsv">匯出 CSV</el-button>
    </div>
    <div class="panel__body not-found__body">
      <LoadFailure v-if="failed" message="讀不到「找不到的網址」。" :stale="period" @retry="load" />
      <el-skeleton v-if="loading && !data" animated :rows="6" aria-label="正在讀取找不到的網址" />
      <p v-else-if="data && !paths.length" class="hint" data-test="not-found-empty">這段期間沒有人或搜尋引擎打開不存在的網址。</p>
      <template v-else-if="data">
        <p class="not-found__lede" data-test="not-found-lede">
          訪客打開不存在的網址 <strong class="num">{{ formatCount(visitorTotal) }}</strong> 次，搜尋引擎與 AI 爬蟲另外抓到 <strong class="num">{{ formatCount(crawlerTotal) }}</strong> 次，<span class="not-found__keep">共 {{ formatCount(data.paths_total) }} 個網址。</span>
        </p>
        <div class="not-found__scroll" role="region" tabindex="0" aria-label="找不到的網址（可左右捲動）">
          <table class="not-found__table" data-test="not-found-paths">
            <thead>
              <tr>
                <th scope="col">網址</th>
                <th scope="col" class="num">訪客</th>
                <th scope="col">訪客從哪裡來</th>
                <th scope="col" class="num">爬蟲</th>
                <th scope="col" class="num">最後一次</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in shown" :key="row.path">
                <th scope="row" class="not-found__path">{{ row.path }}</th>
                <td class="num">{{ formatCount(row.visitor_hits) }}</td>
                <td class="not-found__refs"><template v-if="refTexts(row.refs).length"><span v-for="(text, index) in refTexts(row.refs)" :key="text" class="not-found__keep">{{ text }}{{ index < refTexts(row.refs).length - 1 ? '、' : '' }}</span></template><template v-else>—</template></td>
                <td class="num">{{ formatCount(crawlerHits(row.refs)) }}</td>
                <td class="num">{{ row.last_day.slice(5).replace('-', '/') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <RowsToggle v-model="expanded" :total="paths.length" :limit="LIMIT" />
      </template>
      <!-- 掃描程式試探設定檔網址（2026-11-27）：後端已從名單與次數排除，這裡一句話帶過、講明不用處理。 -->
      <p v-if="data && data.probe_hits > 0" class="hint" data-test="not-found-probes">
        另外有 <span class="num">{{ formatCount(data.probe_hits) }}</span> 次是網路上的自動掃描程式在試探 /.env 這類設定檔網址（{{ formatCount(data.probe_paths) }} 個），官網沒有這些檔案，不用處理，不列在這裡。
      </p>
      <AnalyticsExplainer>
        <p>訪客看到「找不到網頁」時，官網記下網址（不含 ? 後面的參數）與從哪裡點來的；搜尋引擎與 AI 爬蟲抓到不存在的網址，官網伺服器另外記。</p>
        <p>次數多、而且是舊網站（Wix）網址的，可以請協助維護官網的人加轉址，把人帶到對應的新頁面。「官網自己的連結」代表站內有壞掉的連結，要修。紀錄留 90 天。</p>
      </AnalyticsExplainer>
    </div>
  </section>
</template>

<style scoped>
.not-found {
  margin-top: 20px;
  transition: opacity 180ms var(--ease-out);
}

.not-found.is-updating {
  opacity: 0.6;
}

.not-found__body {
  display: grid;
  gap: 12px;
}

.not-found__body > .hint,
.not-found__lede {
  margin: 0;
}

.not-found__lede {
  text-wrap-style: pretty;
}

.not-found__keep {
  white-space: nowrap;
}

.not-found__scroll {
  overflow-x: auto;
}

/* 字級、表頭底色和同頁其他表一致（2026-12-23）；原本小一號、表頭沒有底色，看起來像另一套東西。 */
.not-found__table {
  width: 100%;
  border-collapse: collapse;
}

.not-found__table th,
.not-found__table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  white-space: nowrap;
}

.not-found__table thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-weight: 500;
}

.not-found__table tbody th {
  font-weight: 400;
}

.not-found__table tbody tr {
  transition: background-color 120ms var(--ease-out);
}

.not-found__table tbody tr:hover {
  background: var(--surface-2);
}

/* min-width：手機上其他欄都不換行，沒有下限的話網址會被擠成三個字一行（「/po／st/2／023…」七行）；
   留 11 個字寬，放不下就讓整張表左右捲（2026-11-20 可讀性）。 */
.not-found__path {
  min-width: 11em;
  max-width: 28em;
  overflow-wrap: anywhere;
  white-space: normal !important;
}

.not-found__refs {
  white-space: normal !important;
  min-width: 12em;
}

.not-found__table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, type RouteLocationRaw } from 'vue-router'
import { ArrowRight, CircleCheck } from '@element-plus/icons-vue'
import type { ContactHours, NotFoundSummary } from '../../api/analyticsMore'
import type { EngagementSummary } from '../../api/engagement'
import type { TrafficSummary } from '../../api/traffic'
import { usePermissions } from '../../composables/usePermissions'
import { useAuthStore } from '../../stores/auth'
import AnalyticsExplainer from './AnalyticsExplainer.vue'
import AnalyticsMeta from './AnalyticsMeta.vue'
import DailyBars, { type DailySeries } from './DailyBars.vue'
import LoadFailure from './LoadFailure.vue'
import { analyticsCsvName } from './csvExport'
import { DEFAULT_ANALYTICS_DAYS, periodText, type AnalyticsDays, type AnalyticsPlace } from './filters'
import { formatCount, formatPortion } from './format'
import { VISIT_NOTES } from './notes'
import {
  afterHoursShare, bookingsPerHundred, campusRows, improvements, periodPhrase, topSources, totalBookings, trendText, uncodedPosts, visitTrend,
} from './overview'
import { useAnalyticsResource, useSamePeriod } from './requests'

// 總覽（2026-12-23）：打開成效統計的第一眼。由上到下回答「最近好不好 → 有沒有要處理的 → 從哪裡來、哪一校」，
// 每個數字都能點到說明它的那張表。這裡沒有自己的 API：四份資料和其他分類共用（requests.ts），換過去不用再等。
const props = withDefaults(defineProps<{ days?: AnalyticsDays }>(), { days: DEFAULT_ANALYTICS_DAYS })
const emit = defineEmits<{ updating: [value: boolean] }>()

const engagement = useAnalyticsResource<EngagementSummary>(() => `/admin/analytics/engagement?days=${props.days}`)
const traffic = useAnalyticsResource<TrafficSummary>(() => `/admin/analytics/traffic?days=${props.days}`)
const notFound = useAnalyticsResource<NotFoundSummary>(() => `/admin/analytics/not-found?days=${props.days}`)
const contact = useAnalyticsResource<ContactHours>(() => `/admin/analytics/contact-hours?days=${props.days}`)
const resources = [engagement, traffic, notFound, contact]

// 第一次等四份都有結果才換掉骨架，數字一次到齊，不會一塊一塊跳出來。之後換期間保留舊數字、淡一點。
const ready = computed(() => resources.every((item) => item.settled.value))
const updating = computed(() => ready.value && resources.some((item) => item.updating.value))
watch(updating, (value) => emit('updating', value))
/** 造訪讀得到、其他三份有讀不到的：主要內容照樣顯示，只在受影響的地方說。 */
const partial = computed(() => (engagement.failed.value ? [] : [traffic, notFound, contact].filter((item) => item.failed.value)))
function retry(items = resources) {
  for (const item of items) if (item.failed.value) void item.load()
}

// 四份一定是同一段期間才一起換；造訪讀不到時整頁留在上一段，其他幾份讀不到的那幾格寫「暫時讀不到」。
const shown = useSamePeriod({ engagement, traffic, notFound, contact }, () => props.days, 'engagement')

const summary = computed(() => shown.value?.engagement ?? null)
const metaPeriod = computed(() => (summary.value ? periodText(summary.value.since, summary.value.until) : ''))
const rangeText = computed(() => (summary.value ? `${summary.value.since.replaceAll('-', '/')}–${summary.value.until.replaceAll('-', '/')}` : ''))
const sessions = computed(() => summary.value?.totals.sessions ?? 0)
const bookings = computed(() => (summary.value ? totalBookings(summary.value) : null))
// 今天＝這批資料的最後一天（後端的台北日期），不用打開頁面那一刻的：頁面會開著過夜。
const trend = computed(() => (summary.value ? visitTrend(summary.value, summary.value.until) : null))
const previous = computed(() => (summary.value?.previous?.sessions ? summary.value.previous : null))
/** 開頭那一句，數字後面接不接得上「變多還是變少」。 */
const ending = computed(() => (trend.value ? '；' : '。'))

// 連到同一頁的某一張表：網址帶分類與那張表的標題（#），可以另開分頁、可以按上一頁回來。
// 裝置篩選不帶過去：總覽是全部裝置的數字，點過去要對得起來。
const route = useRoute()
function placeLink(place: AnalyticsPlace): RouteLocationRaw {
  const { device: _device, ...query } = route.query
  return { query: { ...query, tab: place.tab }, hash: `#${place.target}` }
}
const at = (tab: AnalyticsPlace['tab'], target: string) => placeLink({ tab, target })

interface Figure { key: string; label: string; value: string; unit: string; notes: string[]; to: RouteLocationRaw }
const figures = computed<Figure[]>(() => {
  const data = summary.value
  if (!data) return []
  const visits = data.booking_form.sessions
  const views = shown.value?.traffic
  const calls = shown.value?.contact ?? null
  const outside = afterHoursShare(calls)
  const channel = (name: 'phone' | 'line') => formatCount(calls?.channels.find((row) => row.channel === name)?.clicks ?? 0)
  return [
    {
      key: 'sessions', label: '造訪', value: formatCount(sessions.value), unit: '次',
      notes: [views ? `共瀏覽 ${formatCount(views.total_views)} 頁` : '', previous.value ? `前 ${data.days} 天 ${formatCount(previous.value.sessions)} 次` : ''],
      to: at('journey', 'interest-sources-title'),
    },
    {
      key: 'visit', label: '進到預約頁', value: formatCount(visits), unit: '次',
      notes: [sessions.value ? `${formatPortion(visits / sessions.value)} 的造訪` : ''],
      to: at('convert', 'interest-form-title'),
    },
    ...(bookings.value === null ? [] : [{
      key: 'bookings', label: '線上預約', value: formatCount(bookings.value), unit: '筆',
      notes: [bookingsPerHundred(bookings.value, sessions.value), previous.value && previous.value.bookings != null ? `前 ${data.days} 天 ${formatCount(previous.value.bookings)} 筆` : ''],
      to: at('convert', 'interest-campuses-title'),
    }]),
    {
      key: 'contact', label: '按電話、LINE', value: formatCount(calls?.clicks), unit: calls ? '次' : '',
      notes: calls ? [`電話 ${channel('phone')}、LINE ${channel('line')}`, outside === null ? '' : `${formatPortion(outside)} 在上班時間以外`] : ['暫時讀不到'],
      to: at('convert', 'contact-hours-title'),
    },
  ].map((item) => ({ ...item, notes: item.notes.filter(Boolean) }))
})

// ---- 每天 ----
const dailyPoints = computed(() => (summary.value?.daily ?? []).map((item) => ({ day: item.day, value: item.sessions })))
const dailySeries = computed<DailySeries[]>(() => {
  const days = summary.value?.daily ?? []
  const views = new Map((shown.value?.traffic?.daily ?? []).map((item) => [item.day, item.views]))
  return [
    ...(bookings.value === null ? [] : [{ label: '線上預約', unit: '筆', values: days.map((item) => item.bookings), inChart: true }]),
    ...(views.size ? [{ label: '瀏覽次數', unit: '次', values: days.map((item) => views.get(item.day) ?? null) }] : []),
  ]
})

// ---- 可以改善的地方、來源、各校 ----
const todo = computed(() => (summary.value ? improvements({ engagement: summary.value, traffic: shown.value!.traffic, notFound: shown.value!.notFound }) : []))
const sources = computed(() => (summary.value ? topSources(summary.value) : []))
const widest = computed(() => Math.max(1, ...sources.value.map((row) => row.sessions)))
const uncoded = computed(() => (summary.value ? uncodedPosts(summary.value) : null))
const campuses = computed(() => (summary.value ? campusRows(summary.value, shown.value!.contact) : []))
const { can } = usePermissions()
// 招生統計要有權限、而且這個環境有開招生入學（側欄同一個條件）；不然連過去只會看到「尚未啟用」。
const auth = useAuthStore()
const canSeeResults = computed(() => can('admissions.stats') && auth.features.admissions === true)
</script>

<template>
  <section class="overview" aria-label="總覽" :aria-busy="!ready || updating">
    <LoadFailure
      v-if="ready && engagement.failed.value"
      :message="`讀不到近 ${days} 天的造訪統計。`"
      :stale="summary ? `近 ${summary.days} 天（${rangeText}）` : ''"
      class="overview__failure"
      @retry="retry()"
    />

    <!-- 骨架照真的版面排，讀好時不會往下推。 -->
    <el-skeleton v-if="!ready" animated class="overview__view" data-test="overview-skeleton" aria-label="正在讀取總覽">
      <template #template>
        <div class="overview__intro"><el-skeleton-item variant="text" class="overview__ghost-lede" /><el-skeleton-item variant="text" class="overview__ghost-meta" /></div>
        <div class="panel overview__sheet">
          <div class="overview__grid">
            <div class="overview__figures"><div v-for="n in 4" :key="n" class="figure"><el-skeleton-item variant="text" /><el-skeleton-item variant="h1" /><el-skeleton-item variant="text" /></div></div>
            <div class="overview__chart"><el-skeleton-item variant="rect" class="overview__ghost-chart" /></div>
            <div class="overview__todo"><el-skeleton-item v-for="n in 6" :key="n" variant="text" /></div>
          </div>
        </div>
      </template>
    </el-skeleton>

    <div v-else-if="summary" class="overview__view" :class="{ 'is-updating': updating }">
      <div class="overview__intro">
        <!-- 一段話拆成幾塊，每塊自己不換行：窄的畫面在句讀後面斷，不會斷成「1,577 次造／訪」。標點跟著前一塊，不會跑到行首。 -->
        <p class="overview__lede" data-test="overview-lede">
          <template v-if="!sessions">{{ periodPhrase(summary) }}還沒有造訪紀錄。</template>
          <template v-else>
            <span>{{ periodPhrase(summary) }}有 <strong>{{ formatCount(sessions) }}</strong> 次造訪{{ bookings !== null ? '、' : ending }}</span>
            <span v-if="bookings"><strong>{{ formatCount(bookings) }}</strong> 筆線上預約{{ ending }}</span>
            <span v-else-if="bookings === 0">還沒有人線上預約{{ ending }}</span>
            <span v-if="trend">{{ trendText(trend) }}。</span>
          </template>
        </p>
        <AnalyticsMeta :period="metaPeriod" unit="造訪（不是人數）" :as-of="summary.as_of" coverage="全站五校合計" />
        <p v-if="!sessions" class="overview__nothing" data-test="overview-nothing">{{ bookings ? `這段期間有 ${formatCount(bookings)} 筆線上預約，造訪卻是 0，多半是統計沒有收到資料` : '官網平常有人看的話，可能是統計沒有收到資料' }}，請轉給協助維護官網的人確認。</p>
      </div>

      <section class="panel overview__sheet" aria-labelledby="overview-figures-title">
        <h2 id="overview-figures-title" class="visually-hidden">這段期間的數字</h2>
        <div class="overview__grid" :class="{ 'is-empty': !sessions }">
          <ul class="overview__figures" data-test="overview-figures">
            <li v-for="figure in figures" :key="figure.key">
              <router-link class="figure" :to="figure.to" :data-test="`overview-figure-${figure.key}`">
                <span class="figure__label">{{ figure.label }}<el-icon class="figure__go" aria-hidden="true"><ArrowRight /></el-icon></span>
                <span class="figure__value">{{ figure.value }}<span v-if="figure.unit" class="figure__unit">{{ figure.unit }}</span></span>
                <span v-for="note in figure.notes" :key="note" class="figure__note">{{ note }}</span>
              </router-link>
            </li>
          </ul>

          <!-- 一次造訪都沒有時，不畫空的圖，也不說「沒有要處理的事」：看不出來和沒事是兩回事。 -->
          <div v-if="sessions" class="overview__chart">
            <DailyBars
              :title="bookings === null ? '每天的造訪' : '每天的造訪與線上預約'"
              :points="dailyPoints"
              unit="次"
              noun="造訪"
              value-label="造訪次數"
              :series="dailySeries"
              :export-filename="analyticsCsvName('每日造訪', '官網全站', rangeText)"
            />
          </div>

          <section v-if="sessions" class="overview__todo" aria-labelledby="overview-todo-title">
            <h2 id="overview-todo-title">可以改善的地方</h2>
            <ol v-if="todo.length" class="overview__list" data-test="overview-todo">
              <li v-for="item in todo" :key="item.key" :data-test="`overview-todo-${item.key}`">
                <p class="overview__fact">{{ item.title }}</p>
                <p class="overview__advice">{{ item.advice }}</p>
                <router-link class="overview__link" :to="'place' in item.link ? placeLink(item.link.place) : item.link.path">{{ item.link.label }}<el-icon aria-hidden="true"><ArrowRight /></el-icon></router-link>
              </li>
            </ol>
            <div v-else class="overview__fine" data-test="overview-fine">
              <el-icon aria-hidden="true"><CircleCheck /></el-icon>
              <p>這段期間沒有看到要處理的事。<span>看的是：家長有沒有場次可以約、官網有沒有壞掉或過時的網址、手機開得快不快。</span></p>
            </div>
            <p v-if="partial.length" class="overview__partial" data-test="overview-partial">有幾項暫時讀不到，這裡可能不完整。<el-button link type="primary" @click="retry(partial)">重新載入</el-button></p>
          </section>
        </div>
      </section>

      <div v-if="sessions" class="panel overview__pair">
        <section class="overview__half" aria-labelledby="overview-sources-title">
          <div class="overview__half-head">
            <h2 id="overview-sources-title">從哪裡來</h2>
            <router-link class="overview__link" :to="at('journey', 'interest-sources-title')">全部來源與貼文<el-icon aria-hidden="true"><ArrowRight /></el-icon></router-link>
          </div>
          <table class="overview__table" data-test="overview-sources">
            <thead><tr><th scope="col">來源</th><th scope="col" class="num" colspan="2">造訪</th><th scope="col" class="num">占比</th><th scope="col" class="num">送出預約</th></tr></thead>
            <tbody>
              <tr v-for="row in sources" :key="row.key">
                <th scope="row">{{ row.name }}</th>
                <td class="overview__bar-cell" aria-hidden="true"><span class="overview__track"><span class="overview__bar" :style="{ width: `${(row.sessions / widest) * 100}%` }" /></span></td>
                <td class="num">{{ formatCount(row.sessions) }}</td>
                <td class="num overview__quiet">{{ formatPortion(row.share) }}</td>
                <td class="num" :class="{ 'overview__quiet': !row.booked }">{{ formatCount(row.booked) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="uncoded" class="hint overview__uncoded" data-test="overview-uncoded">{{ uncoded.names }} 的造訪有 {{ formatCount(uncoded.uncoded) }} 次分不出是哪一則貼文，<router-link :to="at('journey', 'interest-campaigns-title')">貼連結時加上活動代碼</router-link>就看得出來。</p>
        </section>

        <section class="overview__half" aria-labelledby="overview-campuses-title">
          <div class="overview__half-head">
            <h2 id="overview-campuses-title">各校</h2>
            <router-link class="overview__link" :to="canSeeResults ? '/admissions-stats?sub=booking' : at('convert', 'interest-campuses-title')">{{ canSeeResults ? '到場與取消' : '各校的興趣' }}<el-icon aria-hidden="true"><ArrowRight /></el-icon></router-link>
          </div>
          <table class="overview__table" data-test="overview-campuses">
            <thead><tr><th scope="col">校區</th><th scope="col" class="num">進預約頁</th><th v-if="bookings !== null" scope="col" class="num">線上預約</th><th scope="col" class="num">按電話、<wbr>LINE</th></tr></thead>
            <tbody>
              <tr v-for="row in campuses" :key="row.key">
                <th scope="row">{{ row.label }}</th>
                <td class="num" :class="{ 'overview__quiet': !row.visits }">{{ formatCount(row.visits) }}</td>
                <td v-if="bookings !== null" class="num" :class="{ 'overview__quiet': !row.bookings }">{{ row.notOffered ? '沒有開放場次' : formatCount(row.bookings) }}</td>
                <td class="num" :class="{ 'overview__quiet': !row.contacts }">{{ formatCount(row.contacts) }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <AnalyticsExplainer>
        <p v-for="note in VISIT_NOTES" :key="note">{{ note }}</p>
        <p>「前 {{ summary.days }} 天」往前同樣天數、算到同一個時刻；「最近一週」是到昨天為止的 7 天，和再前 7 天比。今天還沒過完，圖上畫得淡一點，也不算進平均。</p>
        <p>「按電話、LINE」是官網上的按鈕被按的次數，不代表真的打通或傳了訊息。「沒有開放場次」是這段期間沒有人在那一校的預約頁看到可以選的場次（預約方式是電話、LINE 或暫停）。</p>
      </AnalyticsExplainer>
    </div>
  </section>
</template>

<style scoped>
.overview__failure {
  margin-bottom: 16px;
}

.overview__view {
  display: grid;
  gap: 20px;
  min-width: 0;
  transition: opacity 180ms var(--ease-out);
}

.overview__view.is-updating {
  opacity: 0.6;
}

.overview__view .panel + .panel {
  margin-top: 0;
}

/* 第一眼：一句話的答案，比頁面上其他字都大。 */
.overview__lede {
  margin: 0 0 4px;
  font-size: var(--text-2xl);
  line-height: 1.5;
  color: var(--ink);
}

.overview__lede > span {
  display: inline-block;
}

.overview__lede strong {
  font-weight: 600;
}

/* 一張紙，裡面用線分區，不再一格一個框。寬度看這張紙自己（側欄收合差 196px）。 */
.overview__sheet {
  container: overview-sheet / inline-size;
}

.overview__grid {
  display: grid;
  grid-template-areas: 'figures todo' 'chart todo';
  grid-template-columns: minmax(0, 1fr) 336px;
  grid-template-rows: auto 1fr;
}

.overview__figures {
  display: grid;
  grid-area: figures;
  grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  margin: 0;
  padding: 0;
  border-bottom: 1px solid var(--line);
  list-style: none;
}

.overview__figures > * {
  min-width: 0;
}

.overview__figures > * + * {
  border-left: 1px solid var(--line);
}

/* 右邊的清單比較長時，圖跟著長高，不在下面留一塊空白。 */
.overview__chart {
  display: flex;
  grid-area: chart;
  flex-direction: column;
  min-width: 0;
  padding: 18px 24px 16px;
}

.overview__chart > * {
  flex: 1;
}

.overview__todo {
  grid-area: todo;
  min-width: 0;
  padding: 18px 24px 20px;
  border-left: 1px solid var(--line);
}

.overview__todo h2,
.overview__half h2 {
  font-size: var(--text-md);
}

/* 每個數字都是一個連結：到說明它的那張表。 */
.figure {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 18px 12px 16px 24px;
  color: inherit;
  text-decoration: none;
  transition: background-color 150ms var(--ease-out);
}

.figure:hover {
  background: var(--surface-2);
  text-decoration: none;
}

.figure:focus-visible {
  outline-offset: -3px;
}

.figure__label {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: var(--text-base);
  color: var(--ink-2);
}

/* 箭頭平常淡淡的，看得出能點；滑過往前一點。 */
.figure__go {
  font-size: var(--text-xs);
  color: var(--ink-3);
  transition: transform 150ms var(--ease-out), color 150ms var(--ease-out);
}

a.figure:hover .figure__go {
  color: var(--admin-accent-strong);
  transform: translateX(3px);
}

.figure__value {
  margin: 4px 0 6px;
  font-size: var(--text-5xl);
  font-weight: 600;
  line-height: 1.15;
  color: var(--ink);
}

.figure__unit {
  margin-left: 4px;
  font-size: var(--text-base);
  font-weight: 400;
  color: var(--ink-2);
}

.figure__note {
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--ink-3);
}

/* 可以改善的地方：一件一段，先講發生什麼、再講怎麼辦、最後是去哪裡。 */
.overview__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.overview__list li {
  padding: 14px 0;
}

.overview__list li + li {
  border-top: 1px solid var(--line);
}

.overview__list li:last-child {
  padding-bottom: 0;
}

.overview__fact {
  font-weight: 600;
  line-height: 1.5;
  color: var(--ink);
  overflow-wrap: anywhere;
}

.overview__advice {
  margin-top: 2px;
  font-size: var(--text-sm);
  line-height: 1.6;
  color: var(--ink-2);
  overflow-wrap: anywhere;
}

.overview__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  font-size: var(--text-sm);
  color: var(--admin-accent-strong);
  white-space: nowrap;
}

.overview__link .el-icon {
  font-size: var(--text-xs);
  transition: transform 150ms var(--ease-out);
}

.overview__link:hover .el-icon {
  transform: translateX(3px);
}

.overview__fine {
  display: flex;
  gap: 10px;
  margin-top: 14px;
  line-height: 1.6;
}

.overview__fine .el-icon {
  flex: none;
  margin-top: 2px;
  font-size: var(--text-xl);
  color: var(--status-live-ink);
}

.overview__fine span {
  display: block;
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.overview__partial {
  margin-top: 14px;
  font-size: var(--text-sm);
  line-height: 1.6;
  color: var(--ink-2);
}

.overview__partial .el-button {
  font-size: inherit;
  vertical-align: baseline;
}

.overview__nothing {
  margin-top: 12px;
  color: var(--ink-2);
}

.overview__grid.is-empty {
  grid-template-areas: 'figures';
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: none;
}

.is-empty .overview__figures {
  border-bottom: 0;
}

/* 來源與各校：同一張紙的左右兩半。 */
.overview__pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.overview__half {
  min-width: 0;
  padding: 14px 24px 20px;
}

.overview__half + .overview__half {
  border-left: 1px solid var(--line);
}

.overview__half-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 4px;
}

.overview__table {
  width: 100%;
  border-collapse: collapse;
}

.overview__table th,
.overview__table td {
  padding: 8px 0 8px 14px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: left;
}

.overview__table th:first-child {
  padding-left: 0;
}

.overview__table tbody tr:last-child > * {
  border-bottom: 0;
}

.overview__table thead th {
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.overview__table .num {
  text-align: right;
  white-space: nowrap;
}

.overview__table thead th.num {
  white-space: normal;
  word-break: keep-all;
}

.overview__table tbody tr {
  transition: background-color 120ms var(--ease-out);
}

.overview__table tbody tr:hover {
  background: var(--surface-2);
}

.overview__quiet {
  color: var(--ink-3);
}

.overview__bar-cell {
  width: 38%;
}

.overview__track {
  display: block;
  height: 8px;
}

.overview__bar {
  display: block;
  min-width: 2px;
  height: 100%;
  border-radius: 0 3px 3px 0;
  background: var(--el-color-primary);
}

.overview__uncoded {
  margin-top: 8px;
}

/* 骨架的每一塊和真的一樣高，換成數字時整頁不動。 */
.overview__ghost-lede {
  display: block;
  width: min(560px, 90%);
  height: 22px;
  margin: 4px 0;
}

.overview__ghost-meta {
  display: block;
  width: min(460px, 80%);
  height: 12px;
  margin: 11px 0 4px;
}

.overview__chart > .overview__ghost-chart {
  flex: none;
  height: 292px;
}

.overview__figures .figure > .el-skeleton__item {
  height: 14px;
}

.overview__figures .figure > .el-skeleton__item:nth-child(2) {
  width: 60%;
  height: 26px;
  margin: 14px 0 14px;
}

.overview__figures .figure > .el-skeleton__item:last-child {
  margin-bottom: 26px;
}

.overview__todo .el-skeleton__item {
  margin-bottom: 16px;
}

/* 紙不夠寬（視窗約 1,150px 以下而且側欄展開、平板、手機）：一欄。要處理的事接在數字後面，圖放最後。 */
@container overview-sheet (max-width: 859px) {
  .overview__grid {
    grid-template-areas: 'figures' 'todo' 'chart';
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
  }

  .overview__todo {
    border-bottom: 1px solid var(--line);
    border-left: 0;
  }
}

/* 手機：四個數字排成兩列兩欄。 */
@container overview-sheet (max-width: 559px) {
  .overview__figures {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-auto-flow: row;
  }

  .overview__figures > :nth-child(odd) {
    border-left: 0;
  }

  .overview__figures > :nth-child(n + 3) {
    border-top: 1px solid var(--line);
  }

  /* 只有三個數字時（看不到預約），最後一個自己一整列。 */
  .overview__figures > :nth-child(odd):last-child {
    grid-column: 1 / -1;
  }

  .overview__figures .figure {
    padding: 14px 10px 14px 16px;
  }

  .overview__chart,
  .overview__todo {
    padding: 16px;
  }
}

@media (max-width: 900px) {
  .overview__pair {
    grid-template-columns: minmax(0, 1fr);
  }

  .overview__half + .overview__half {
    border-top: 1px solid var(--line);
    border-left: 0;
  }
}

@media (max-width: 720px) {
  .overview__view {
    gap: 16px;
  }

  .overview__lede {
    font-size: var(--text-xl);
  }

  .overview__half {
    padding: 10px 16px 16px;
  }

  .overview__link {
    min-height: 44px;
    font-size: var(--text-base);
  }

  .overview__advice {
    font-size: var(--text-base);
  }

  .overview__list li {
    padding: 12px 0 4px;
  }
}
</style>

<script setup lang="ts">
import { computed, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { ArrowRight, CircleCheck } from '@element-plus/icons-vue'
import { getProgress, getProgressCampuses } from '../../../api/admissions'
import { campusLabel } from '../../../api/labels'
import { taipeiToday } from '../../../admissions/academic'
import { ledeOf, recordsLink, todosOf } from '../../../admissions/progressText'
import type { RecentEvent } from '../../../admissions/recent'
import { useStatsData } from '../../../admissions/useStatsData'
import { usePermissions } from '../../../composables/usePermissions'
import { csvFilename } from '../../../utils/csv'
import AnalyticsExplainer from '../../analytics/AnalyticsExplainer.vue'
import AnalyticsMeta from '../../analytics/AnalyticsMeta.vue'
import LoadFailure from '../../analytics/LoadFailure.vue'
import CampusProgressTable from './CampusProgressTable.vue'
import ProgressMonths from './ProgressMonths.vue'
import ProgressTerms from './ProgressTerms.vue'

// 招生進度（2026-12-23 規格 §3）：打開招生統計的第一頁。由上到下回答三件事——最近好不好、各入學學期招到哪裡、
// 該做什麼——再往下才是每個月的走勢、家長怎麼知道我們、各校。看這一校全部的入學學期，不用先選學年。
// 版面和成效統計的總覽同一套（overviewSheet.css）；這裡只讀，要動手的事都連到能處理的地方。
const props = defineProps<{ campusKey: string; campusKeys: readonly string[]; active: boolean }>()
const emit = defineEmits<{ updating: [value: boolean] }>()

const { can } = usePermissions()
const multiCampus = computed(() => props.campusKeys.length > 1)

const progress = useStatsData({ scope: () => props.campusKey, active: () => props.active, load: () => getProgress(props.campusKey) })
const campuses = useStatsData({
  scope: () => (multiCampus.value ? props.campusKeys.join(',') : ''), active: () => props.active && multiCampus.value, load: getProgressCampuses,
})
defineExpose({ invalidate: () => { progress.invalidate(); campuses.invalidate() } })
watch(progress.updating, (value) => emit('updating', value))

const data = computed(() => progress.data.value)
const name = computed(() => campusLabel(props.campusKey))
const slashed = (day: string) => day.replaceAll('-', '/')
const period = computed(() => (data.value ? `${slashed(data.value.recent.date_from)}–${slashed(data.value.recent.date_to)}` : ''))
const lede = computed(() => (data.value?.visits ? ledeOf(data.value) : []))

// 參觀、收到預繳、完成註冊點過去就是那幾位（訪視明細的 recent）；沒有招生資料權限的看各月各年級的統計表，同一種算法。
const toWho = (recent: RecentEvent): RouteLocationRaw => (can('admissions.read')
  ? recordsLink(props.campusKey, { recent })
  : { path: '/admissions-stats', query: { campus: props.campusKey, sub: 'class' } })
interface Figure { key: string; label: string; value: number; notes: string[]; to: RouteLocationRaw }
const figures = computed<Figure[]>(() => {
  const value = data.value
  if (!value) return []
  const { recent, contact } = value
  const before = (key: RecentEvent) => (recent.comparable ? `前 ${recent.days} 天 ${recent[key].previous} 位` : '')
  // 開會講的多半是「這個月」：近 30 天旁邊也寫這個月到今天幾位（months 最後一列就是這個月）。
  const month = value.months.at(-1)
  const soFar = (count: number | undefined) => (month && count !== undefined ? `${Number(month.month.split('.')[1])} 月到今天 ${count} 位` : '')
  return [
    { key: 'visits', label: '參觀', value: recent.visits.current, notes: [before('visits'), soFar(month?.visits)], to: toWho('visits') },
    {
      key: 'deposits', label: '收到預繳', value: recent.deposits.current,
      notes: [before('deposits'), soFar(month?.happened.deposits), recent.withdrawals.current ? `另有 ${recent.withdrawals.current} 位退出` : ''], to: toWho('deposits'),
    },
    {
      key: 'enrollments', label: '完成註冊', value: recent.enrollments.current,
      notes: [before('enrollments'), soFar(month?.happened.enrollments)], to: toWho('enrollments'),
    },
    {
      key: 'open', label: '還在考慮', value: value.terms.reduce((sum, term) => sum + term.open, 0),
      notes: ['現在，不限哪天參觀', contact.total ? `${contact.total} 位該聯絡了` : ''],
      to: { path: '/admissions-stats', query: { campus: props.campusKey, sub: 'nodeposit', nd: 'open' } },
    },
  ].map((item) => ({ ...item, notes: item.notes.filter(Boolean) }))
})

const todos = computed(() => (data.value
  ? todosOf(data.value, { campus: props.campusKey, canOpenCases: can('booking.read'), canOpenRecords: can('admissions.read') })
  : []))
/** 「5 筆預繳、1 筆註冊」。 */
const withoutDate = computed(() => {
  const recent = data.value?.recent
  return [recent?.deposits_without_date ? `${recent.deposits_without_date} 筆預繳` : '', recent?.enrollments_without_date ? `${recent.enrollments_without_date} 筆註冊` : '']
    .filter(Boolean).join('、')
})
const widest = computed(() => Math.max(1, ...(data.value?.channels.rows ?? []).map((row) => row.visits)))
const share = (visits: number) => (data.value?.channels.visits ? `${Math.round((visits / data.value.channels.visits) * 100)}%` : '')
</script>

<template>
  <section class="overview progress" aria-label="招生進度" :aria-busy="progress.loading.value">
    <LoadFailure v-if="progress.failed.value" :message="`讀不到${name}的招生進度。`" :stale="data ? '剛才' : ''" class="overview__failure" @retry="progress.reload()" />

    <!-- 骨架照真的版面排，讀好時不會往下推。 -->
    <el-skeleton v-if="!data && !progress.failed.value" animated class="overview__view" data-test="progress-skeleton" role="status" aria-label="正在讀取招生進度">
      <template #template>
        <div class="overview__intro"><el-skeleton-item variant="text" class="overview__ghost-lede" /><el-skeleton-item variant="text" class="overview__ghost-meta" /></div>
        <div class="panel overview__sheet">
          <div class="overview__grid">
            <div class="overview__figures"><div v-for="n in 4" :key="n" class="figure"><el-skeleton-item variant="text" /><el-skeleton-item variant="h1" /><el-skeleton-item variant="text" /></div></div>
            <div class="overview__chart"><el-skeleton-item variant="rect" class="overview__ghost-chart" /></div>
            <div class="overview__todo"><el-skeleton-item v-for="n in 8" :key="n" variant="text" /></div>
          </div>
        </div>
      </template>
    </el-skeleton>

    <div v-else-if="data" class="overview__view" :class="{ 'is-updating': progress.updating.value }">
      <div class="overview__intro">
        <!-- 一段話拆成幾塊，每塊自己不換行：窄的畫面在句讀後面斷。 -->
        <p v-if="data.visits" class="overview__lede" data-test="progress-lede">
          <span v-for="(parts, index) in lede" :key="index"><template v-for="part in parts" :key="part.text"><strong v-if="part.strong">{{ part.text }}</strong><template v-else>{{ part.text }}</template></template></span>
        </p>
        <template v-else>
          <p class="overview__lede" data-test="progress-lede">{{ name }}還沒有招生訪視。</p>
          <p class="overview__nothing">新增訪視，或在參觀案件標記家長已到場後，這裡就會有數字。</p>
        </template>
        <AnalyticsMeta v-if="data.visits" :period="period" unit="參觀的孩子，一次算一位；預繳、註冊看收到那天，不管哪天來參觀" :as-of="data.as_of" :coverage="name" />
      </div>

      <section v-if="data.visits || todos.length" class="panel overview__sheet" aria-labelledby="progress-figures-title">
        <h2 id="progress-figures-title" class="visually-hidden">近 {{ data.recent.days }} 天的數字</h2>
        <div class="overview__grid" :class="{ 'is-empty': !data.visits }">
          <ul v-if="data.visits" class="overview__figures" data-test="progress-figures">
            <li v-for="figure in figures" :key="figure.key">
              <router-link class="figure" :to="figure.to" :data-test="`progress-figure-${figure.key}`">
                <span class="figure__label">{{ figure.label }}<el-icon class="figure__go" aria-hidden="true"><ArrowRight /></el-icon></span>
                <span class="figure__value">{{ figure.value }}<span class="figure__unit">位</span></span>
                <span v-for="note in figure.notes" :key="note" class="figure__note">{{ note }}</span>
              </router-link>
            </li>
          </ul>
          <!-- 要處理的放在學期表前面：窄的畫面照這個順序往下排，鍵盤走的順序才和看到的一樣；寬的時候排在右欄。 -->
          <section class="overview__todo" aria-labelledby="progress-todo-title">
            <h2 id="progress-todo-title">要處理的</h2>
            <ol v-if="todos.length" class="overview__list" data-test="progress-todo">
              <li v-for="item in todos" :key="item.key" :data-test="`progress-todo-${item.key}`">
                <p class="overview__fact">{{ item.fact }}</p>
                <p class="overview__advice">{{ item.advice }}</p>
                <div v-if="item.links.length" class="progress__links" :class="{ 'progress__links--chips': item.links.length > 1 || item.key === 'missing' }">
                  <router-link v-for="link in item.links" :key="link.label" class="overview__link" :to="link.to">{{ link.label }}<el-icon aria-hidden="true"><ArrowRight /></el-icon></router-link>
                </div>
              </li>
            </ol>
            <div v-else class="overview__fine" data-test="progress-fine">
              <el-icon aria-hidden="true"><CircleCheck /></el-icon>
              <p>現在沒有要處理的事。<span>看的是：有沒有還沒標記到場的預約、該聯絡的家長、入學學期開始了還沒註冊的孩子，和沒填完的資料。</span></p>
            </div>
          </section>
          <div v-if="data.visits" class="overview__chart"><ProgressTerms :data="data" :can-open-records="can('admissions.read')" /></div>
        </div>
      </section>

      <section v-if="data.months.length" class="panel progress__panel">
        <ProgressMonths :months="data.months" :early-days="data.early_days" :export-filename="csvFilename('招生統計', '每月參觀與現況', name, taipeiToday())" />
      </section>

      <div v-if="data.visits || multiCampus" class="panel overview__pair" :class="{ 'is-single': !multiCampus || !data.visits }">
        <section v-if="data.visits" class="overview__half" aria-labelledby="progress-channels-title">
          <div class="overview__half-head">
            <h2 id="progress-channels-title">近 {{ data.channels.days }} 天的家長怎麼知道我們</h2>
            <router-link class="overview__link" :to="{ path: '/admissions-stats', query: { campus: campusKey, sub: 'source' } }">來源分析<el-icon aria-hidden="true"><ArrowRight /></el-icon></router-link>
          </div>
          <table v-if="data.channels.rows.length" class="overview__table" data-test="progress-channels">
            <thead><tr><th scope="col">管道</th><th scope="col" class="num" colspan="2">參觀</th><th scope="col" class="num">占比</th><th scope="col" class="num">預繳</th></tr></thead>
            <tbody>
              <tr v-for="row in data.channels.rows" :key="row.channel">
                <th scope="row" :class="{ 'overview__quiet': row.channel === '未填寫' }">{{ row.channel }}</th>
                <td class="overview__bar-cell progress__bar-cell" aria-hidden="true"><span class="overview__track"><span class="overview__bar" :style="{ width: `${(row.visits / widest) * 100}%` }" /></span></td>
                <td class="num">{{ row.visits }}</td>
                <td class="num overview__quiet">{{ share(row.visits) }}</td>
                <td class="num" :class="{ 'overview__quiet': !row.deposits }">{{ row.deposits }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="data.channels.rows.length" class="hint overview__uncoded">可以複選，占比相加會超過 100%。</p>
          <p v-else class="hint">近 {{ data.channels.days }} 天還沒有人來參觀。</p>
        </section>

        <section v-if="multiCampus" class="overview__half" aria-labelledby="progress-campuses-title">
          <div class="overview__half-head">
            <h2 id="progress-campuses-title">各校</h2>
            <router-link class="overview__link" :to="{ path: '/admissions-stats', query: { campus: campusKey, sub: 'compare' } }">五校比較<el-icon aria-hidden="true"><ArrowRight /></el-icon></router-link>
          </div>
          <LoadFailure v-if="campuses.failed.value" message="讀不到各校的進度。" :stale="campuses.data.value ? '剛才' : ''" @retry="campuses.reload()" />
          <CampusProgressTable v-if="campuses.data.value" :data="campuses.data.value" :current="campusKey" />
          <el-skeleton v-else-if="!campuses.failed.value" :rows="5" animated />
        </section>
      </div>

      <AnalyticsExplainer v-if="data.visits">
        <p>「近 {{ data.recent.days }} 天」含今天，和再往前 {{ data.recent.days }} 天比；才剛開始記、還不到兩段的學校先不比。「收到預繳」看後台標記預繳的那天、「完成註冊」看註冊日，不管孩子什麼時候來參觀，之後退出的也算收過。</p>
        <p v-if="withoutDate">另有 {{ withoutDate }}不知道是哪一天的（舊資料沒有紀錄，或事後補登），沒有算進近 {{ data.recent.days }} 天。</p>
        <p>每一位參觀的孩子剛好在一種狀態：已註冊、已預繳還沒註冊、還在考慮，或沒有繼續（退出、不用再追，或一次都沒聯絡過，而想入學的學期開始與參觀都滿 90 天）。各入學學期表上的「預繳」含已註冊的。</p>
        <p>「該聯絡」是約好的時間到了，或參觀滿 3 天還沒排聯絡時間的家長，取消預繳後還沒重新聯絡的也算；記錄聯絡之後就會從清單上消失。同一個孩子來了兩次、其中一次已經預繳的，另一筆不再列。</p>
        <p v-if="data.terms.some((term) => term.seats)">「離目標」用的是「編班與缺額」的預估人數（舊生升班加上預繳，扣掉離園）對各年級的目標，兩頁同一個數字。舊生只扣掉標了「下學年不讀」的，還沒問到的先當成會續讀。</p>
      </AnalyticsExplainer>
    </div>
  </section>
</template>

<style scoped src="../../analytics/overviewSheet.css"></style>
<style scoped>
.progress__panel {
  padding: 18px 24px 14px;
}

/* 只有一校、或這一校還沒有訪視：剩下的那一半佔滿，表格不拉到整頁寬。 */
.overview__pair.is-single {
  grid-template-columns: minmax(0, 1fr);
}

.overview__pair.is-single .overview__half {
  max-width: 760px;
  border-left: 0;
}

.progress__bar-cell {
  width: 32%;
}

/* 沒填的欄位一項一顆：各自連到那一批訪視。 */
.progress__links--chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.progress__links--chips .overview__link {
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 15px;
  background: var(--surface);
  font-variant-numeric: tabular-nums;
  text-decoration: none;
}

.progress__links--chips .overview__link:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

/* 還沒有招生訪視時只剩「要處理的」：不用留右欄的分隔線。 */
.overview__grid.is-empty {
  grid-template-areas: 'todo';
}

.overview__grid.is-empty .overview__todo {
  border: 0;
}

@media (max-width: 720px) {
  .progress__panel {
    padding: 14px 16px 10px;
  }

  .progress__links--chips .overview__link {
    min-height: 44px;
    padding: 0 14px;
    border-radius: 22px;
  }
}
</style>

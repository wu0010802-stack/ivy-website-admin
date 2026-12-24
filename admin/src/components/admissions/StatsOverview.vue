<script setup lang="ts">
import { computed } from 'vue'
import { rocMonth, shortDate, taipeiToday } from '../../admissions/academic'
import { withEmptyMonths } from '../../admissions/monthGrade'
import MonthlyTrendChart from './MonthlyTrendChart.vue'
import StatsDimensionTable from './StatsDimensionTable.vue'
import AnalyticsExplainer from '../analytics/AnalyticsExplainer.vue'
import type { AdmissionsStats } from '../../api/types'
import {
  NO_VALUE, SMALL_SAMPLE, TREND_MARK, alertLevelLabel, barWidth, formatPoints, formatRate, rateLevel, trendLabel, trendOf,
  type StatsColumn, type StatsTarget,
} from '../../admissions/statsFormat'

// 統計「總覽」（園務 RecruitmentOverviewTab 的區塊）：主管決策摘要 → 異常警示、行動入口 →
// 本月漏斗快照、月比變化 → 本範圍合計 → 月度明細表 → 年度統計。官網差異：園務的兩張圖
// （月度量體、轉換率走勢）由月度明細表的長條取代；「全管道彙整」是園務自家官網報名，不做；
// 「本範圍合計」是官網加的，一次列出規格 9.2 的六個計數、唯一幼生與四個比率。
// 比率 null（分母 0）一律寫「—」。
// 2026-11-20（區塊順序與比率上色照園務不動）：參考月份只寫一處（標題列的選單）；補回園務本來就有的月度圖
// （MonthlyTrendChart，放在「本範圍合計」前面，月度明細表與年度統計照舊在後）；「本範圍合計」分主次（六個常看的在上，其餘口徑收合）；
// 警示依嚴重度排（高在前）。
// 2026-12-23 改名「每月統計」（打開的第一頁換成招生進度），區塊、順序與上色不動，只改說法讓人不會看錯：
// - 「本月」只在參考月份真的是這個月時才叫本月，不然寫月份。
// - 卡片寫「這 7 位裡：預繳 3、註冊 0」，下面另寫這個月實際收到幾位預繳、幾位註冊（不管什麼時候來參觀）。
// - 沒有人參觀的月份在走勢圖與月度表照列（0），不是消失。
// - 月比改同期（2026-12-23 使用者裁定）：上個月只看到一個月前的今天，狀態也是那天的（後端照招生歷程還原）。
//   原本拿整個上個月、現在的狀態來比，上個月的家長多了一個月可以決定，招生沒變差也幾乎一定是紅字。
const props = defineProps<{ stats: AdmissionsStats; csvName?: (title: string) => string }>()
const emit = defineEmits<{ navigate: [target: { tab: StatsTarget; filter: Record<string, string | number> }] }>()

type Snapshot = AdmissionsStats['decision_summary']['current_month']
type Target = { target_tab: StatsTarget; target_filter: Record<string, string | number> }

// 參考月份就是目前這個月：本月還在進行中，數字之後還會增加。
const monthInProgress = computed(() => props.stats.reference_month === rocMonth(taipeiToday()))
const monthName = computed(() => (monthInProgress.value || !props.stats.reference_month ? '本月' : `${props.stats.reference_month.replace('.', ' 年 ')} 月`))
/** 那個月實際收到的預繳、註冊（各年級統計表「那個月發生的」同一批數字）。 */
const received = computed(() => {
  const rows = props.stats.month_grade_rows.filter((row) => row.month === props.stats.reference_month)
  return { deposit: rows.reduce((sum, row) => sum + row.deposit_received, 0), enrolled: rows.reduce((sum, row) => sum + row.enrolled_received, 0) }
})
const cards = computed<{ key: string; title: string; snapshot: Snapshot }[]>(() => [
  { key: 'current_month', title: monthName.value, snapshot: props.stats.decision_summary.current_month },
  { key: 'rolling_30d', title: '近 30 天', snapshot: props.stats.decision_summary.rolling_30d },
  { key: 'rolling_90d', title: '近 90 天', snapshot: props.stats.decision_summary.rolling_90d },
  { key: 'ytd', title: '年度累計', snapshot: props.stats.decision_summary.ytd },
])

const mom = computed(() => props.stats.month_over_month)
const thisYear = () => rocMonth(taipeiToday()).split('.')[0]
/** 不是今年的月份，日期一起寫年份：「114 年 11 月到 11/23」會被讀成去年的 11/23。 */
const momUntil = computed(() => {
  const { previous_month: previous, previous_until: until } = mom.value
  if (!previous || !until) return ''
  return previous.split('.')[0] === thisYear() ? shortDate(until) : until.replaceAll('-', '/')
})
const momBasis = computed(() => {
  const { current_month: current, previous_month: previous, previous_until: until } = mom.value
  if (!current || !previous || !until) return ''
  const name = (month: string) => { const [year, number] = month.split('.'); return `${year === thisYear() ? '' : `${year} 年 `}${Number(number)} 月` }
  const seen = monthInProgress.value ? '' : '參觀的'
  // 3/31 只能比到 2/28、大月比小月也差一天：真的一樣才寫。
  const sameDays = monthInProgress.value && until.slice(8) === taipeiToday().slice(8)
  return `${name(current)}${seen}到今天，和 ${name(previous)}${seen}到 ${momUntil.value} 比${sameDays ? '，天數一樣' : ''}。`
})
/** 上月同期一位都還沒建檔（才剛開始用、後來回頭補的）：沒有可以比的，寫「—」；寫 0 會像從 0 長上來。 */
const momBefore = (value: number) => (!mom.value.visit.previous && mom.value.previous_entered_later ? NO_VALUE : value)
/** 比率旁邊寫人數：「3/16，上月同期 5/18」，只差一兩位時看得出來。 */
const momCounts = (field: 'deposit' | 'enrolled') =>
  `${mom.value[field].current}/${mom.value.visit.current}，上月同期 ${mom.value[field].previous}/${mom.value.visit.previous}`
/** 有一邊不到 10 位就不上紅綠：月初兩三位家長，差一位就差幾十個百分點。 */
const momTrend = (delta: number | null) => (Math.min(mom.value.visit.current, mom.value.visit.previous) < SMALL_SAMPLE ? 'none' : trendOf(delta))
const funnel = computed(() => props.stats.funnel_snapshot)
// 漏斗快照的比率與「本月」卡同源，讀後端已算好的值，避免前端五入與後端差 0.1。
const rates = computed(() => props.stats.decision_summary.current_month)
const badge = computed(() => {
  const { delta } = mom.value.visit_to_deposit_rate
  // 一樣就寫「持平」：「– 月比預繳率 0.0」看起來像負的（同 trendLabel）。
  return { tone: momTrend(delta), text: delta === 0 ? '月比預繳率持平' : `${TREND_MARK[trendOf(delta)]} 月比預繳率 ${formatPoints(delta)}`.trim() }
})

// 「本範圍合計」是官網加的（園務沒有這塊）：十個數字原本同樣大小排成一片。常看的六個放上面，
// 要先懂「轉其他學期」才讀得懂的四個收在「其他口徑」，各附一句算法。
const kpiMain = computed(() => {
  const kpi = props.stats.kpi
  return [
    { label: '參觀', value: String(kpi.visit), sub: `唯一幼生 ${kpi.unique_visit}` },
    { label: '預繳', value: String(kpi.deposit), sub: `唯一幼生 ${kpi.unique_deposit}` },
    { label: '註冊', value: String(kpi.enrolled), sub: '' },
    { label: '預繳未註冊', value: String(kpi.pending_deposit), sub: '' },
    { label: '參觀→預繳率', value: formatRate(kpi.visit_to_deposit_rate), sub: '' },
    { label: '參觀→註冊率', value: formatRate(kpi.visit_to_enrolled_rate), sub: '' },
  ]
})
const kpiMore = computed(() => {
  const kpi = props.stats.kpi
  return [
    { label: '轉其他學期', value: String(kpi.transfer_term), sub: '' },
    { label: '有效預繳', value: String(kpi.effective_deposit), sub: '預繳且沒有轉其他學期' },
    { label: '預繳→註冊率', value: formatRate(kpi.deposit_to_enrolled_rate), sub: '' },
    { label: '排除轉期→註冊率', value: formatRate(kpi.effective_to_enrolled_rate), sub: '有效預繳裡已註冊的' },
  ]
})

// 警示依嚴重度排：高（danger）在前。同一級維持後端的順序。
const ALERT_RANK: Record<string, number> = { danger: 0, warning: 1, info: 2 }
const alerts = computed(() => [...props.stats.alerts].sort((a, b) => (ALERT_RANK[a.level] ?? 3) - (ALERT_RANK[b.level] ?? 3)))

// 預繳速度（2026-10-12 規格 §10.1）：參觀後第 N 天的累積預繳率；長條以五個觀察點的最大值為 100%。
const timing = computed(() => props.stats.deposit_timing)
const timingMax = computed(() => Math.max(0, ...timing.value.checkpoints.map((point) => point.cumulative_rate ?? 0)))
const pace = computed(() => props.stats.deposit_pace)
const paceText = computed(() => {
  const value = pace.value
  if (value.evaluable && value.expected !== null) {
    return `依過去的預繳速度，到今天應有約 ${value.expected.toFixed(1)} 筆預繳，實際預繳過 ${value.observed} 筆（含之後退出）。`
  }
  if (value.reason === 'insufficient_baseline') return `其他月份的預繳還不到 ${timing.value.min_events} 筆，先不比較預繳速度。`
  return ''
})
// 沒有警示不一定是沒事：資料不夠、還看不出快慢時要說，不然會被當成「正常」。
const paceUnknown = computed(() => !pace.value.evaluable && pace.value.reason === 'insufficient_baseline')
/** 參觀滿那麼多天的還不到這麼多位：推估的比率晃得很厲害。 */
const TIMING_MIN = 20

function go(item: Target) {
  emit('navigate', { tab: item.target_tab, filter: item.target_filter })
}

// 表頭照園務原文（月度明細表沒有「預繳→註冊率」，年度統計沒有「有效預繳」）。
const MONTHLY_COLUMNS: StatsColumn[] = [
  { key: 'month', label: '月份', sticky: true, csv: 'roc-month' },
  { key: 'visit', label: '參觀人數', kind: 'bar' },
  { key: 'deposit', label: '預繳人數', kind: 'count' },
  { key: 'enrolled', label: '註冊人數', kind: 'count' },
  { key: 'transfer_term', label: '轉其他學期', kind: 'count' },
  { key: 'effective_deposit', label: '有效預繳', kind: 'count' },
  { key: 'pending_deposit', label: '預繳未註冊', kind: 'count' },
  { key: 'visit_to_deposit_rate', label: '參觀→預繳率', kind: 'rate' },
  { key: 'visit_to_enrolled_rate', label: '參觀→註冊率', kind: 'rate' },
  { key: 'effective_to_enrolled_rate', label: '排除轉期→註冊率', kind: 'rate' },
]
const YEARLY_COLUMNS: StatsColumn[] = [
  { key: 'label', label: '年份', sticky: true },
  { key: 'visit', label: '參觀人數', kind: 'bar' },
  { key: 'deposit', label: '預繳人數', kind: 'count' },
  { key: 'enrolled', label: '註冊人數', kind: 'count' },
  { key: 'transfer_term', label: '轉其他學期', kind: 'count' },
  { key: 'pending_deposit', label: '預繳未註冊', kind: 'count' },
  { key: 'visit_to_deposit_rate', label: '參觀→預繳率', kind: 'rate' },
  { key: 'visit_to_enrolled_rate', label: '參觀→註冊率', kind: 'rate' },
  { key: 'effective_to_enrolled_rate', label: '排除轉期→註冊率', kind: 'rate' },
]
const EMPTY_ROW = {
  visit: 0, deposit: 0, enrolled: 0, transfer_term: 0, pending_deposit: 0, effective_deposit: 0, effective_enrolled: 0,
  visit_to_deposit_rate: null, visit_to_enrolled_rate: null, deposit_to_enrolled_rate: null, effective_to_enrolled_rate: null,
}
const monthlyRows = computed(() => withEmptyMonths(props.stats.monthly, (month) => ({ month, ...EMPTY_ROW })))
const yearlyRows = computed(() => props.stats.by_year.map((row) => ({ ...row, label: `${row.year}年` })))
</script>

<template>
  <div class="overview">
    <section class="stats-card decision">
      <div class="decision__head">
        <h3>主管決策摘要</h3>
        <div class="decision__tools">
          <slot name="reference-month">
            <span class="hint">參考月份：{{ stats.reference_month ?? '尚未指定' }}</span>
          </slot>
          <span class="decision__badge" :class="`decision__badge--${badge.tone}`">{{ badge.text }}</span>
        </div>
      </div>
      <div class="decision__cards">
        <article v-for="card in cards" :key="card.key" class="decision__card">
          <h4>
            {{ card.title }}
            <el-tag v-if="card.key === 'current_month' && monthInProgress" size="small" type="info" effect="plain" disable-transitions>進行中</el-tag>
          </h4>
          <p class="decision__visit"><strong class="num">{{ card.snapshot.visit }}</strong> 人次</p>
          <dl class="decision__rates">
            <div>
              <dt>預繳率</dt>
              <dd class="num" :class="`rate--${rateLevel(card.snapshot.visit_to_deposit_rate)}`">{{ formatRate(card.snapshot.visit_to_deposit_rate) }}</dd>
            </div>
            <div>
              <dt>註冊率</dt>
              <dd class="num" :class="`rate--${rateLevel(card.snapshot.visit_to_enrolled_rate)}`">{{ formatRate(card.snapshot.visit_to_enrolled_rate) }}</dd>
            </div>
          </dl>
          <p class="decision__foot">這 {{ card.snapshot.visit }} 位裡：預繳 {{ card.snapshot.deposit }} · 註冊 {{ card.snapshot.enrolled }}</p>
          <p v-if="card.key === 'current_month'" class="decision__received" data-test="month-received">{{ monthInProgress ? '這個月' : '那個月' }}收到預繳 {{ received.deposit }}、註冊 {{ received.enrolled }}（不管哪天來參觀）</p>
        </article>
      </div>
      <p class="hint decision__basis">每張卡數的是那段期間來參觀的孩子裡，現在有幾位預繳、註冊；剛參觀的還沒到會決定的時候，比率之後還會往上。年度累計從 1 月算到參考月份（民國年，不是學年）。</p>
    </section>

    <div class="overview__pair">
      <section class="stats-card">
        <h3>異常警示</h3>
        <ul v-if="alerts.length" class="overview__list">
          <li v-for="alert in alerts" :key="alert.code">
            <button type="button" class="alert-item" @click="go(alert)">
              <el-tag size="small" :type="alert.level" disable-transitions>{{ alertLevelLabel(alert.level) }}</el-tag>
              <strong>{{ alert.title }}</strong>
              <span class="alert-item__message">{{ alert.message }}</span>
            </button>
          </li>
        </ul>
        <p v-else class="overview__empty">{{ paceUnknown ? '沒有其他異常；預繳速度的資料還不夠，看不出快慢' : '目前沒有明顯異常' }}</p>
        <AnalyticsExplainer summary="警示怎麼比預繳速度" class="overview__how" data-test="pace-explainer">
          <p>剛參觀的家長還沒到會預繳的時候，所以「本月預繳比過去慢」「來源結構失衡」是依過去的速度，算到今天應該有幾筆預繳再比較。</p>
        </AnalyticsExplainer>
      </section>
      <section class="stats-card">
        <h3>行動入口</h3>
        <ul v-if="stats.top_action_queue.length" class="overview__list">
          <li v-for="action in stats.top_action_queue" :key="action.code">
            <button type="button" class="action-item" @click="go(action)">
              <strong>{{ action.title }}</strong>
              <span>{{ action.description }}</span>
            </button>
          </li>
        </ul>
        <p v-else class="overview__empty">目前沒有需要優先處理的事項</p>
      </section>
    </div>

    <div class="overview__pair">
      <section class="stats-card snapshot">
        <h3>{{ monthName }}漏斗快照</h3>
        <ol class="snapshot__steps">
          <li class="snapshot__step">
            <span>參觀</span>
            <strong class="num">{{ funnel.visit }}</strong>
          </li>
          <li class="snapshot__rate">
            <span>轉預繳</span>
            <span class="num">{{ formatRate(rates.visit_to_deposit_rate) }}</span>
          </li>
          <li class="snapshot__step">
            <span>預繳</span>
            <strong class="num">{{ funnel.deposit }}</strong>
          </li>
          <li class="snapshot__rate">
            <span>轉註冊</span>
            <span class="num">{{ formatRate(rates.deposit_to_enrolled_rate) }}</span>
          </li>
          <li class="snapshot__step">
            <span>註冊</span>
            <strong class="num">{{ funnel.enrolled }}</strong>
          </li>
        </ol>
        <p class="snapshot__pending" :class="{ 'snapshot__pending--alert': funnel.pending_deposit > 0 }">
          <span>待轉換（預繳未註冊）</span>
          <strong class="num">{{ funnel.pending_deposit }}</strong>
        </p>
      </section>
      <section class="stats-card mom">
        <h3>月比變化</h3>
        <!-- 放在比較的最前面：下面只和上個月比，這一句是和過去所有月份的預繳速度比。 -->
        <p v-if="paceText" class="mom__pace" :class="{ 'mom__pace--slow': pace.slow }" data-test="deposit-pace">{{ paceText }}</p>
        <p v-if="momBasis" class="hint mom__basis" data-test="mom-basis">{{ momBasis }}</p>
        <dl class="mom__list" data-test="mom">
          <div>
            <dt>參觀人數</dt>
            <dd class="num">{{ mom.visit.current }}（上月同期 {{ momBefore(mom.visit.previous) }}）</dd>
          </div>
          <div>
            <dt>參觀→預繳率</dt>
            <dd class="num"><span :class="`trend--${momTrend(mom.visit_to_deposit_rate.delta)}`">{{ trendLabel(mom.visit_to_deposit_rate.delta) }}</span><small v-if="mom.visit_to_deposit_rate.delta !== null">{{ momCounts('deposit') }}</small></dd>
          </div>
          <div>
            <dt>參觀→註冊率</dt>
            <dd class="num"><span :class="`trend--${momTrend(mom.visit_to_enrolled_rate.delta)}`">{{ trendLabel(mom.visit_to_enrolled_rate.delta) }}</span><small v-if="mom.visit_to_enrolled_rate.delta !== null">{{ momCounts('enrolled') }}</small></dd>
          </div>
          <div>
            <dt>有效預繳</dt>
            <dd class="num">{{ mom.effective_deposit.current }}（上月同期 {{ momBefore(mom.effective_deposit.previous) }}）</dd>
          </div>
          <div>
            <dt>對比月份</dt>
            <dd class="num">{{ mom.current_month ?? NO_VALUE }} / {{ mom.previous_month ?? NO_VALUE }}</dd>
          </div>
        </dl>
        <p v-if="mom.previous_entered_later" class="hint mom__late" data-test="mom-late">上個月另有 {{ mom.previous_entered_later }} 位是 {{ momUntil }} 以後才建檔的，沒有算進上月同期。</p>
      </section>
    </div>

    <section class="stats-card pace" data-test="deposit-timing">
      <h3>預繳速度</h3>
      <template v-if="timing.status === 'ok'">
        <p v-if="timing.half_by_day !== null" class="pace__summary">
          到第 90 天會預繳的家長，一半在參觀後 {{ timing.half_by_day }} 天內就預繳了。
        </p>
        <ol class="pace__rows">
          <li v-for="point in timing.checkpoints" :key="point.day" class="pace__row">
            <span class="pace__day">第 {{ point.day }} 天</span>
            <span class="pace__bar" aria-hidden="true">
              <span class="pace__fill" :style="{ width: barWidth(point.cumulative_rate ?? 0, timingMax) }" />
            </span>
            <strong class="num" :class="{ 'pace__few': point.visits_reached < TIMING_MIN }">{{ formatRate(point.cumulative_rate) }}</strong>
            <span class="pace__reached">
              {{ point.cumulative_rate === null ? `還沒有家長參觀滿 ${point.day} 天` : `參觀滿 ${point.day} 天：${point.visits_reached} 位${point.visits_reached < TIMING_MIN ? '，人數還少' : ''}` }}
            </span>
          </li>
        </ol>
        <p class="hint">比率是推估的：把還沒參觀滿那麼多天的家長也用到目前為止的部分算進來，所以和「預繳人數 ÷ 參觀人數」不會一樣。預繳時間是後台標記預繳的日期，之後退出的也算預繳過。</p>
      </template>
      <p v-else class="pace__empty">
        預繳過的家長還不到 {{ timing.min_events }} 位（目前 {{ timing.deposited }} 位），先不計算預繳速度。
      </p>
      <p v-if="timing.missing_time > 0" class="hint">另有 {{ timing.missing_time }} 筆已預繳但沒有預繳紀錄時間，不列入。</p>
      <p v-if="timing.backfilled > 0" class="hint">另有 {{ timing.backfilled }} 筆是參觀一個多月後才補登的，看不出真正花了幾天，不列入。</p>
    </section>

    <section v-if="monthlyRows.length > 1" class="stats-card" data-test="monthly-trend">
      <h3>月度走勢</h3>
      <MonthlyTrendChart :rows="monthlyRows" />
    </section>

    <section class="stats-card">
      <h3>本範圍合計</h3>
      <dl class="kpi kpi--main">
        <div v-for="item in kpiMain" :key="item.label">
          <dt>{{ item.label }}</dt>
          <dd>
            <strong class="num">{{ item.value }}</strong>
            <span v-if="item.sub" class="kpi__sub">{{ item.sub }}</span>
          </dd>
        </div>
      </dl>
      <details class="kpi-more">
        <summary>其他口徑：轉其他學期、有效預繳、排除轉期</summary>
        <dl class="kpi">
          <div v-for="item in kpiMore" :key="item.label">
            <dt>{{ item.label }}</dt>
            <dd>
              <strong class="num">{{ item.value }}</strong>
              <span v-if="item.sub" class="kpi__sub">{{ item.sub }}</span>
            </dd>
          </div>
        </dl>
      </details>
    </section>

    <StatsDimensionTable
      title="月度明細表"
      :rows="monthlyRows"
      :columns="MONTHLY_COLUMNS"
      row-key="month"
      empty-text="此區間尚無資料"
      :export-filename="csvName?.('月度明細表')"
    />
    <StatsDimensionTable
      title="年度統計"
      :rows="yearlyRows"
      :columns="YEARLY_COLUMNS"
      row-key="year"
      empty-text="此區間尚無資料"
      :export-filename="csvName?.('年度統計')"
      caption="依參觀月份的民國年加總，不是入學學年。"
    />
    <p class="hint">
      口徑：有效預繳＝預繳且沒有轉其他學期；排除轉期→註冊率＝有效預繳裡已註冊的比率；預繳未註冊＝已預繳、還沒註冊、也沒轉其他學期。分母是 0 的比率寫「—」。
    </p>
  </div>
</template>

<style scoped>
.overview {
  display: grid;
  gap: 16px;
  min-width: 0;
}

.stats-card {
  min-width: 0;
  padding: 16px 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
}

.stats-card h3 {
  margin-bottom: 12px;
  font-size: var(--text-md);
}

.decision__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
}

.decision__head h3 {
  margin-bottom: 0;
}

.decision__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.overview__how {
  margin-top: 8px;
}

.decision__badge {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.decision__badge--up {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
}

.decision__badge--down {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}

.decision__basis {
  margin: 12px 0 0;
}

.decision__received {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--line);
  color: var(--ink-2);
  font-size: var(--text-sm);
  line-height: 1.5;
}

.pace__few {
  color: var(--ink-3);
  font-weight: 400;
}

.decision__cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.decision__card {
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
}

.decision__card h4 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.decision__visit {
  margin: 6px 0;
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.decision__visit strong {
  color: var(--ink);
  font-size: var(--text-3xl);
}

.decision__rates,
.mom__list {
  display: grid;
  gap: 4px;
  margin: 0;
}

.decision__rates div,
.mom__list div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.decision__rates dt,
.mom__list dt {
  color: var(--ink-3);
}

.decision__rates dd,
.mom__list dd {
  margin: 0;
  font-weight: 600;
}

.mom__basis {
  margin: 0 0 8px;
}

.mom__late {
  margin: 8px 0 0;
}

.mom__list dd {
  text-align: right;
}

.mom__list dd small {
  display: block;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 400;
}

.rate--high,
.trend--up {
  color: var(--el-color-success);
}

.rate--mid {
  color: var(--brand-gold-ink);
}

.rate--low,
.trend--down {
  color: var(--el-color-danger);
}

.rate--none,
.trend--none,
.trend--flat {
  color: var(--ink-3);
}

.decision__foot {
  margin-top: 8px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.overview__pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.overview__list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.overview__empty {
  color: var(--ink-3);
}

.alert-item,
.action-item {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.alert-item {
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: 8px;
}

.alert-item__message {
  grid-column: 2;
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.action-item span {
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.alert-item:hover,
.action-item:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.snapshot__steps {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.snapshot__step,
.snapshot__pending {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.snapshot__step strong {
  font-size: var(--text-xl);
}

.snapshot__rate {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding-left: 16px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

/* 箭頭只是裝飾，用 CSS 畫，不進文字內容。 */
.snapshot__rate span:first-child::before {
  content: '↓ ';
}

.snapshot__pending {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.snapshot__pending--alert strong {
  color: var(--el-color-warning-dark-2);
}

.kpi {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 12px;
  margin: 0;
}

.kpi dt {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.kpi dd {
  display: grid;
  margin: 0;
}

.kpi dd strong {
  font-size: var(--text-xl);
}

.kpi__sub {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.kpi--main dd strong {
  font-size: var(--text-3xl);
}

.kpi-more {
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.kpi-more > summary {
  width: fit-content;
  color: var(--admin-accent-strong);
  font-size: var(--text-sm);
  cursor: pointer;
}

.kpi-more > .kpi {
  margin-top: 10px;
}

.mom__pace {
  margin: 0 0 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--line);
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.mom__pace--slow {
  color: var(--el-color-danger);
}

.pace__summary {
  margin: 0 0 10px;
}

.pace__rows {
  display: grid;
  gap: 6px;
  margin: 0 0 10px;
  padding: 0;
  list-style: none;
}

.pace__row {
  display: grid;
  grid-template-columns: 4.5em minmax(40px, 160px) 4.5em minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}

.pace__day,
.pace__reached,
.pace__empty {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.pace__row strong {
  text-align: right;
}

.pace__bar {
  display: block;
  height: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--surface-3);
}

.pace__fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--el-color-primary);
}

@media (max-width: 720px) {
  .stats-card {
    padding: 14px 16px;
  }

  .pace__rows {
    gap: 12px;
  }

  .pace__row {
    grid-template-columns: 4.5em minmax(40px, 1fr) 4.5em;
    row-gap: 2px;
  }

  .pace__reached {
    grid-column: 1 / -1;
  }

  .decision__cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .overview__pair {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 720px), (pointer: coarse) {
  .decision__all {
    min-height: var(--control-h);
  }
}
</style>

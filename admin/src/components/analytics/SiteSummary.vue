<script setup lang="ts">
import { computed } from 'vue'
import type { CrawlerSummary, NotFoundSummary } from '../../api/analyticsMore'
import { VITAL_LABELS, formatVital, vitalRating, type TrafficSummary } from '../../api/traffic'
import AnalyticsMeta from './AnalyticsMeta.vue'
import { DEFAULT_ANALYTICS_DAYS, periodText, type AnalyticsDays } from './filters'
import { formatCount } from './format'
import { useAnalyticsResource, useSamePeriod } from './requests'

// 網站狀況開頭那一句（2026-12-23）：開得快不快、有沒有打不開的網址、搜尋引擎與 AI 有沒有來。
// 三份資料和下面三張表是同一份（requests.ts 只打一次）；還沒讀到或讀不到的那一段就不寫，表自己會說。
const props = withDefaults(defineProps<{ days?: AnalyticsDays; active?: boolean }>(), { days: DEFAULT_ANALYTICS_DAYS, active: true })
const active = () => props.active
const shown = useSamePeriod({
  traffic: useAnalyticsResource<TrafficSummary>(() => `/admin/analytics/traffic?days=${props.days}`, active),
  notFound: useAnalyticsResource<NotFoundSummary>(() => `/admin/analytics/not-found?days=${props.days}`, active),
  crawlers: useAnalyticsResource<CrawlerSummary>(() => `/admin/analytics/crawlers?days=${props.days}`, active),
}, () => props.days)
const traffic = computed(() => shown.value?.traffic ?? null)
const notFound = computed(() => shown.value?.notFound ?? null)
const crawlers = computed(() => shown.value?.crawlers ?? null)

/** 一句裡的一段：數字那一截用粗體，和其他分類開頭那一句同一個樣子。 */
interface Part { before: string; value: string; after: string }
const speed = computed<Part | null>(() => {
  const mobile = (traffic.value?.vitals ?? []).filter((vital) => vital.device === 'mobile' && vitalRating(vital) !== 'too_few')
  if (!mobile.length) return null
  const slow = mobile.filter((vital) => vital.rating !== 'good')
  if (!slow.length) return { before: '手機開官網，速度都', value: '良好', after: '' }
  return { before: '手機開官網，', value: slow.map((vital) => `${VITAL_LABELS[vital.metric].name} ${formatVital(vital.metric, vital.p75)}`).join('、'), after: '，還不到良好' }
})
const missing = computed<Part | null>(() => {
  if (!notFound.value) return null
  const hits = notFound.value.totals.filter((row) => row.ref !== 'crawler').reduce((sum, row) => sum + row.hits, 0)
  return hits ? { before: '訪客打開不存在的網址 ', value: formatCount(hits), after: ' 次' } : { before: '沒有訪客打開不存在的網址', value: '', after: '' }
})
const visits = computed<Part | null>(() => (crawlers.value ? { before: '搜尋引擎與 AI 來抓了 ', value: formatCount(crawlers.value.hits), after: ' 次' } : null))
const parts = computed(() => [speed.value, missing.value, visits.value].filter((part) => part !== null))
</script>

<template>
  <div class="site-summary">
    <p class="site-summary__lede" data-test="site-lede"><span v-for="(part, index) in parts" :key="part.before">{{ part.before }}<strong v-if="part.value" class="num">{{ part.value }}</strong>{{ part.after }}{{ index < parts.length - 1 ? '；' : '。' }}</span></p>
    <AnalyticsMeta v-if="traffic" :period="periodText(traffic.since, traffic.until)" :as-of="traffic.as_of" coverage="全站五校合計" />
  </div>
</template>

<style scoped>
/* 三份資料先後到：先留一行的高度，補上字時下面的表不會往下跳。 */
.site-summary {
  min-height: 50px;
  margin-bottom: 20px;
}

.site-summary__lede {
  min-height: 1.6em;
  margin: 0 0 4px;
  font-size: var(--text-xl);
  line-height: 1.6;
  color: var(--ink-2);
}

.site-summary__lede > span {
  display: inline-block;
}

.site-summary__lede strong {
  font-weight: 600;
  color: var(--ink);
}

@media (max-width: 720px) {
  .site-summary__lede {
    font-size: var(--text-lg);
  }
}
</style>

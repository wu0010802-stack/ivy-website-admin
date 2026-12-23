<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { WarningFilled } from '@element-plus/icons-vue'
import { getStatsHealth, type StatsHealth } from '../../api/analyticsMore'
import AnalyticsExplainer from './AnalyticsExplainer.vue'

// 統計健康檢查（2026-11-20，docs/specs/2026-11-20-analytics-more-design.md §2）：昨天（GA4 看前天）有沒有「數字應該有、
// 卻沒有」的情況。沒有異常就什麼都不顯示；讀不到也不顯示（這只是提醒，不要讓整頁多一個錯誤框）。
// 2026-12-23：只留「發生什麼」，「怎麼辦」收起來。原本在手機上佔 190px，第一眼看到的是黃色方塊，不是數字。
const data = ref<StatsHealth | null>(null)

onMounted(async () => {
  try {
    data.value = await getStatsHealth()
  } catch {
    data.value = null
  }
})
</script>

<template>
  <section v-if="data && data.issues.length" class="stats-health" aria-label="統計可能有狀況" data-test="stats-health">
    <el-icon class="stats-health__icon" aria-hidden="true"><WarningFilled /></el-icon>
    <div class="stats-health__body">
      <ul class="stats-health__list">
        <li v-for="issue in data.issues" :key="issue.key" :data-test="`stats-health-${issue.key}`">{{ issue.message }}</li>
      </ul>
      <AnalyticsExplainer summary="要怎麼處理">
        <p>數字少了不一定是沒人看，也可能是統計沒送進來；請轉給協助維護官網的人確認。</p>
        <p>總部 LINE 群組可以在「LINE 通知」開「官網統計異常」，每天早上收到提醒。</p>
      </AnalyticsExplainer>
    </div>
  </section>
</template>

<style scoped>
.stats-health {
  display: flex;
  gap: 10px;
  margin-bottom: 16px;
  padding: 10px 16px 6px;
  border-radius: var(--radius);
  background: var(--el-color-warning-light-9);
  color: var(--brand-gold-ink);
}

.stats-health__icon {
  flex: none;
  margin-top: 2px;
  font-size: var(--text-xl);
  color: var(--el-color-warning);
}

.stats-health__body {
  min-width: 0;
}

.stats-health__list {
  margin: 0;
  padding: 0;
  font-weight: 500;
  line-height: 1.6;
  list-style: none;
}

.stats-health__body :deep(.explainer),
.stats-health__body :deep(.explainer__summary) {
  color: inherit;
}

.stats-health__body :deep(.explainer__summary) {
  text-decoration: underline;
  text-underline-offset: 2px;
}

@media (max-width: 720px) {
  .stats-health {
    margin-bottom: 12px;
    padding: 10px 12px 0;
  }
}
</style>

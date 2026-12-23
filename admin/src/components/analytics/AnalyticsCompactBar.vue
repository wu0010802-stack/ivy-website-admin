<script setup lang="ts">
import { ArrowDown } from '@element-plus/icons-vue'
import {
  ANALYTICS_DAY_OPTIONS, ANALYTICS_TABS, type AnalyticsDays, type AnalyticsSection, type AnalyticsTab,
} from './filters'

// 手機與平板直放（900px 以下）捲過條件列之後，黏在頁首下面的一條（2026-12-23）。一類在手機上有 5,000～10,000px，
// 條件列又太高不能整塊黏住，原本要換分類、換期間都得一路捲回最上面。這一條只有 48px：
// 現在在哪一類、看到哪一張表、哪一段期間，三個都能直接換。
// 用瀏覽器原生的選單：手機會打開自己的選擇器，好按、讀屏也認得；字要 16px，iPhone 才不會自動放大畫面。
defineProps<{ tab: AnalyticsTab; days: AnalyticsDays; showDays: boolean; sections: readonly AnalyticsSection[]; section: string | null }>()
const emit = defineEmits<{ tab: [value: AnalyticsTab]; days: [value: AnalyticsDays]; jump: [target: string] }>()

const picked = (event: Event) => (event.target as HTMLSelectElement).value
function changeTab(event: Event) {
  const next = ANALYTICS_TABS.find((item) => item.key === picked(event))
  if (next) emit('tab', next.key)
}
function changeDays(event: Event) {
  const next = ANALYTICS_DAY_OPTIONS.find((item) => String(item.value) === picked(event))
  if (next) emit('days', next.value)
}
</script>

<template>
  <div class="compact-bar" role="group" aria-label="換分類、表或期間" data-test="analytics-compact">
    <label class="compact-bar__item">
      <span class="visually-hidden">要看哪一類統計</span>
      <select :value="tab" data-test="analytics-compact-tab" @change="changeTab">
        <option v-for="item in ANALYTICS_TABS" :key="item.key" :value="item.key">{{ item.label }}</option>
      </select>
      <el-icon aria-hidden="true"><ArrowDown /></el-icon>
    </label>
    <label v-if="sections.length" class="compact-bar__item compact-bar__item--grow">
      <span class="visually-hidden">到這一類的哪一張表</span>
      <select :value="section ?? ''" data-test="analytics-compact-section" @change="emit('jump', picked($event))">
        <option value="" disabled>這一類的表</option>
        <option v-for="item in sections" :key="item.target" :value="item.target">{{ item.label }}</option>
      </select>
      <el-icon aria-hidden="true"><ArrowDown /></el-icon>
    </label>
    <label v-if="showDays" class="compact-bar__item compact-bar__item--end">
      <span class="visually-hidden">統計的期間</span>
      <select :value="days" data-test="analytics-compact-days" @change="changeDays">
        <option v-for="item in ANALYTICS_DAY_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
      </select>
      <el-icon aria-hidden="true"><ArrowDown /></el-icon>
    </label>
  </div>
</template>

<style scoped>
.compact-bar {
  display: flex;
  height: 48px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.compact-bar__item {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  min-width: 0;
}

.compact-bar__item + .compact-bar__item {
  border-left: 1px solid var(--line);
}

.compact-bar__item--grow {
  flex: 1 1 0;
}

.compact-bar__item--end {
  margin-left: auto;
}

/* 選單鋪滿整格，手指按到哪裡都打得開；箭頭疊在上面，不擋點擊。 */
.compact-bar select {
  width: 100%;
  height: 100%;
  padding: 0 26px 0 14px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: var(--text-lg);
  text-overflow: ellipsis;
  appearance: none;
  cursor: pointer;
}

/* 選單照目前選的字寬，箭頭跟在字後面；不支援的瀏覽器照最長的選項。 */
.compact-bar__item:first-child select {
  font-weight: 600;
  field-sizing: content;
}

.compact-bar .el-icon {
  position: absolute;
  right: 9px;
  font-size: var(--text-xs);
  color: var(--ink-3);
  pointer-events: none;
}

.compact-bar select:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: -3px;
}

/* 很窄的手機：每一格的內距收一點，表名才留得到三、四個字。 */
@media (max-width: 380px) {
  .compact-bar select {
    padding: 0 20px 0 10px;
  }

  .compact-bar .el-icon {
    right: 6px;
  }
}
</style>

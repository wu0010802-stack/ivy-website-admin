<script setup lang="ts">
import { computed } from 'vue'
import CompactSelectBar, { type CompactSelect } from '../CompactSelectBar.vue'
import {
  ANALYTICS_DAY_OPTIONS, ANALYTICS_TABS, type AnalyticsDays, type AnalyticsSection, type AnalyticsTab,
} from './filters'

// 成效統計在 900px 以下黏住的那一條（2026-12-23）：一類在手機上有 5,000～10,000px，條件列又太高不能整塊黏住。
// 現在在哪一類、看到哪一張表、哪一段期間，三個都能直接換。樣子與選單在 CompactSelectBar。
const props = defineProps<{ tab: AnalyticsTab; days: AnalyticsDays; showDays: boolean; sections: readonly AnalyticsSection[]; section: string | null }>()
const emit = defineEmits<{ tab: [value: AnalyticsTab]; days: [value: AnalyticsDays]; jump: [target: string] }>()

const items = computed<CompactSelect[]>(() => [
  {
    key: 'tab', label: '要看哪一類統計', value: props.tab, test: 'analytics-compact-tab',
    options: ANALYTICS_TABS.map((item) => ({ value: item.key, label: item.label })),
  },
  ...(props.sections.length ? [{
    key: 'section', label: '到這一類的哪一張表', value: props.section ?? '', placeholder: '這一類的表', place: 'grow' as const, test: 'analytics-compact-section',
    options: props.sections.map((item) => ({ value: item.target, label: item.label })),
  }] : []),
  ...(props.showDays ? [{
    key: 'days', label: '統計的期間', value: String(props.days), place: 'end' as const, test: 'analytics-compact-days',
    options: ANALYTICS_DAY_OPTIONS.map((item) => ({ value: String(item.value), label: item.label })),
  }] : []),
])

function change(key: string, value: string) {
  if (key === 'section') emit('jump', value)
  const tab = key === 'tab' ? ANALYTICS_TABS.find((item) => item.key === value) : undefined
  if (tab) emit('tab', tab.key)
  const days = key === 'days' ? ANALYTICS_DAY_OPTIONS.find((item) => String(item.value) === value) : undefined
  if (days) emit('days', days.value)
}
</script>

<template>
  <CompactSelectBar label="換分類、表或期間" :items="items" data-test="analytics-compact" @change="change" />
</template>

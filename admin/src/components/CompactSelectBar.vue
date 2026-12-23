<script setup lang="ts">
import { ArrowDown } from '@element-plus/icons-vue'

// 手機與平板直放（900px 以下）捲過頁面上方的分類與條件之後，黏在頁首下面的 48px 一條（2026-12-23）：現在看的是什麼、
// 哪一段條件，都能直接換，不用一路捲回最上面。成效統計（AnalyticsCompactBar）與招生統計（StatsCompactBar）共用。
// 用瀏覽器原生的選單：手機會打開自己的選擇器，好按、讀屏也認得；字要 16px，iPhone 才不會自動放大畫面。
export interface CompactOption { value: string; label: string }
export interface CompactSelect {
  key: string
  /** 給讀屏的說明；畫面上只有選到的值。 */
  label: string
  value: string
  options?: readonly CompactOption[]
  groups?: readonly { label: string; options: readonly CompactOption[] }[]
  /** 還沒有值時顯示的字（不能選）。 */
  placeholder?: string
  /** grow：吃掉剩下的寬度；end：靠右。 */
  place?: 'grow' | 'end'
  test?: string
}
defineProps<{ label: string; items: readonly CompactSelect[] }>()
const emit = defineEmits<{ change: [key: string, value: string] }>()
const picked = (event: Event) => (event.target as HTMLSelectElement).value
</script>

<template>
  <div class="compact-bar" role="group" :aria-label="label">
    <label v-for="item in items" :key="item.key" class="compact-bar__item" :class="item.place && `compact-bar__item--${item.place}`">
      <span class="visually-hidden">{{ item.label }}</span>
      <select :value="item.value" :data-test="item.test" @change="emit('change', item.key, picked($event))">
        <option v-if="item.placeholder" value="" disabled>{{ item.placeholder }}</option>
        <option v-for="option in item.options ?? []" :key="option.value" :value="option.value">{{ option.label }}</option>
        <optgroup v-for="group in item.groups ?? []" :key="group.label" :label="group.label">
          <option v-for="option in group.options" :key="option.value" :value="option.value">{{ option.label }}</option>
        </optgroup>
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

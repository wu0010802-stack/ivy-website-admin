<script setup lang="ts">
import { typedDate } from '../utils/typedDate'

// 選一天的日期欄（2026-12-22）：和 el-date-picker 一樣用，多認得民國年（111/5/3、1110503）。其他屬性照傳。
defineOptions({ inheritAttrs: false })
const model = defineModel<string | null>()

// Element Plus 在按 Enter 或離開輸入框時才解讀打的字，而且很寬鬆（少打一碼的 11/5/3 變成 2003-11-05）。
// 搶在它前面把民國年換成西元，認不出來、沒有那一天的放回原來的值；能不能選還是由它判斷。
function toWesternYear(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.value.trim()) return
  const day = typedDate(input.value) ?? model.value ?? ''
  if (day === input.value) return
  input.value = day
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
</script>

<template>
  <span class="date-input" @change.capture="toWesternYear" @keydown.enter.capture="toWesternYear">
    <el-date-picker v-model="model" type="date" value-format="YYYY-MM-DD" v-bind="$attrs" />
  </span>
</template>

<style scoped>
.date-input { display: block; width: 100%; }
.date-input :deep(.el-date-editor.el-input) { width: 100%; }
</style>

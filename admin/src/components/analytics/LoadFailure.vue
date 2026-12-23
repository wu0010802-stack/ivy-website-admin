<script setup lang="ts">
import { computed } from 'vue'
import { CircleCloseFilled } from '@element-plus/icons-vue'

// 讀不到時的一行提示（2026-12-23）：寫哪一塊讀不到、可以再讀一次。換期間才失敗時手上還有上一段的數字，
// 給 stale（那段期間的文字）就多寫一句「下面還是…」，數字留著；原本整塊換成一個紅框，剛剛還在看的就不見了。
const props = defineProps<{ message: string; stale?: string }>()
defineEmits<{ retry: [] }>()
// 頭尾是數字的（2026/11/26–2026/12/23）和中文之間各空一格，「近 28 天」「（…）」這種不用。
const still = computed(() => (props.stale ? `${/^\w/.test(props.stale) ? ' ' : ''}${props.stale}${/\w$/.test(props.stale) ? ' ' : ''}` : ''))
</script>

<template>
  <div class="load-failure" role="alert" data-test="load-failure">
    <el-icon class="load-failure__icon" aria-hidden="true"><CircleCloseFilled /></el-icon>
    <p class="load-failure__text">{{ message }}<template v-if="still">下面還是{{ still }}的數字。</template></p>
    <el-button size="small" @click="$emit('retry')">重新載入</el-button>
  </div>
</template>

<style scoped>
/* 說明接在圖示後面、按鈕在最右邊；窄的畫面按鈕換到說明下面。 */
.load-failure {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 8px 12px 8px 16px;
  border-radius: var(--radius);
  background: var(--el-color-error-light-9);
  color: var(--el-color-error);
}

.load-failure__icon {
  flex: none;
  font-size: var(--text-xl);
}

.load-failure__text {
  flex: 1 1 240px;
  line-height: 1.55;
}

.load-failure .el-button {
  margin-left: auto;
}
</style>

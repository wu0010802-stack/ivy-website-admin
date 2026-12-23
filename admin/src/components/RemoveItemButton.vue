<script setup lang="ts">
import { ref } from 'vue'
import { Delete } from '@element-plus/icons-vue'

// 清單項目的「移除」：打過內容的先問一次，還空著的一按就移除（同最新消息的做法）。
const props = withDefaults(
  defineProps<{
    /** 這一項的名稱，寫進確認的問句 */
    name: string
    /** 移除後要重填的是什麼，例如「內文要重新填。」 */
    note: string
    /** 這一項有沒有內容：有才問 */
    filled: boolean
    /** 沒停用時要傳 undefined 給 el-button：收到 false 會蓋過整張表單的停用（唯讀帳號） */
    disabled?: boolean
  }>(),
  { disabled: false },
)
const emit = defineEmits<{ remove: [] }>()

// 以位置當 key 的清單，移除後這顆按鈕會留給遞補的下一項：確認後整個換新，
// 不讓還在淡出的泡泡留在下一項上，再點一次又刪掉一項。
const round = ref(0)
function confirmed() {
  round.value += 1
  emit('remove')
}
</script>

<template>
  <span class="remove-item">
    <el-popconfirm
      v-if="props.filled"
      :key="round"
      :title="`移除「${props.name}」？${props.note}`"
      confirm-button-text="移除"
      cancel-button-text="先不要"
      confirm-button-type="danger"
      width="260"
      @confirm="confirmed"
    >
      <template #reference>
        <el-button text size="small" type="danger" :icon="Delete" :disabled="props.disabled || undefined">移除</el-button>
      </template>
    </el-popconfirm>
    <el-button v-else text size="small" type="danger" :icon="Delete" :disabled="props.disabled || undefined" @click="emit('remove')">移除</el-button>
  </span>
</template>

<style scoped>
/* 和下移之間多留一點距離，少一點誤點。 */
.remove-item {
  display: inline-flex;
  margin-left: 8px;
}
</style>

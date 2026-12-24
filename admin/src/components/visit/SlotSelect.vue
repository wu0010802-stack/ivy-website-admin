<script setup lang="ts" generic="T extends SlotChoice">
import { computed, ref } from 'vue'
import { formatSlotWhen } from '../../api/labels'
import { groupSlotsByDay, slotChoiceTime, type SlotChoice } from '../../utils/sessions'
import { slotMatcher } from '../../utils/slotSearch'
import { taipeiDay } from '../../utils/visitSchedule'

// 後台選參觀場次的下拉：補登、重新預約、案件改期共用。依日期分組，可以照家長講的打字找（utils/slotSearch.ts）。
const props = defineProps<{
  /** 可以選的場次 */
  slots: readonly T[]
  /** 讀到的全部場次（含額滿、停止申請）：找不到時才說得出是額滿還是沒開 */
  all?: readonly T[]
  placeholder: string
  label: string
  loading?: boolean
  disabled?: boolean
}>()
const model = defineModel<string>({ required: true })

const query = ref('')
const matches = computed(() => slotMatcher(query.value, taipeiDay(Date.now())))
const groups = computed(() => groupSlotsByDay(props.slots.filter(matches.value)))
const emptyText = computed(() => {
  const typed = query.value.trim()
  if (!typed) return '沒有可以選的場次'
  return props.all?.some(matches.value) ? `符合「${typed}」的場次都額滿、停止申請或已經開始了` : `沒有符合「${typed}」的場次`
})
// 可以打字找這件事只有欄位自己說得出來：寫在還沒選時的灰字裡，選了就不見，不另外佔一行。
const hint = computed(() => (props.disabled || props.loading || !props.slots.length ? props.placeholder : `${props.placeholder}，也可以打「週三下午」`))
const optionLabel = (slot: T) => `${formatSlotWhen(slot)}，剩 ${slot.capacity - slot.booked_count} 組`

const select = ref<{ focus: () => void } | null>(null)
defineExpose({ focus: () => select.value?.focus() })
</script>

<template>
  <el-select
    ref="select"
    v-model="model"
    :placeholder="hint"
    :aria-label="label"
    :loading="loading"
    :disabled="disabled"
    filterable
    :filter-method="(typed: string) => { query = typed }"
    :no-data-text="emptyText"
    :no-match-text="emptyText"
    style="width: 100%"
    @visible-change="(open: boolean) => { if (!open) query = '' }"
  >
    <el-option-group v-for="group in groups" :key="group.day" :label="group.label">
      <el-option v-for="slot in group.slots" :key="slot.id" :value="slot.id" :label="optionLabel(slot)">{{ slotChoiceTime(slot) }}</el-option>
    </el-option-group>
  </el-select>
</template>

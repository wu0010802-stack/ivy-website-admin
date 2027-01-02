<script setup lang="ts">
import { computed } from 'vue'
import { usePermissions } from '../../composables/usePermissions'
import { canOpenPath } from '../../router/nav'
import { useAuthStore } from '../../stores/auth'

// 補登時這一校沒有場次可排：能開場次的人去開，櫃台請校區管理者；人已經來過的改到招生入學登錄（補登一定要選場次）。
// 表單填到一半按連結，離頁前照 useUnsavedChanges 先問。
const { can } = usePermissions()
const auth = useAuthStore()
const canOpenSlots = computed(() => can('booking.manage'))
const canRecordVisit = computed(() => can('admissions.write') && canOpenPath('/admissions', auth.user))
</script>

<template>
  <span class="field-help">
    開放預約的期間內沒有可以排入的場次，{{ canOpenSlots ? '請先到「參觀場次」開放場次。' : '請校區管理者到「參觀場次」開放場次。' }}<template v-if="canRecordVisit">家長已經來參觀過的，不用補登，請到<router-link to="/admissions">招生入學</router-link>按「新增訪視」。</template>
  </span>
</template>

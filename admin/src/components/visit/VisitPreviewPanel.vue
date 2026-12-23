<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowDown } from '@element-plus/icons-vue'
import { formatShortSlotWhen } from '../../api/labels'
import { provideVisitCase, useVisitCase } from '../../composables/useVisitCase'
import { useUnsavedChanges } from '../../composables/useUnsavedChanges'
import FamilyActions from './FamilyActions.vue'
import VisitCaseDialogs from './VisitCaseDialogs.vue'
import VisitCaseFacts from './VisitCaseFacts.vue'
import VisitCaseHero from './VisitCaseHero.vue'
import VisitCaseSettings from './VisitCaseSettings.vue'
import VisitCaseTimeline from './VisitCaseTimeline.vue'

// 參觀案件列表右側的預覽（2026-10-06 方向 B，1280 以上）：和案件明細同一份資料層與同一組元件，
// 一頁處理完不必來回跳頁；完整案件頁仍在（深連結、看全部紀錄）。按鈕一律淺色：列表頁的實心主鈕是「補登案件」。
const props = defineProps<{ id: string; fullTo: RouteLocationRaw; hasNext: boolean }>()
const emit = defineEmits<{ next: []; changed: []; leave: [] }>()
const router = useRouter()

const vc = useVisitCase(toRef(props, 'id'), {
  onChanged: () => emit('changed'),
  onRebooked: async (created) => {
    const failure = await router.push(`/visit-requests/${created.id}`)
    // 紀錄框還有沒新增的紀錄、使用者選擇留在這頁：新案件已經建好，列表要看得到，也告訴他之後去哪裡開。
    if (failure) {
      emit('changed')
      ElMessage.info('新案件已建立，記完這筆紀錄後可以到參觀案件列表開啟')
    }
  },
})
provideVisitCase(vc)
// 打了一半的聯絡紀錄：換一筆或離開列表前先問（同明細）；列表選下一列前呼叫 confirmLeave。
const { confirmLeave } = useUnsavedChanges(computed(() => vc.noteDirty), computed(() => vc.busy))
const fullPath = computed(() => router.resolve(props.fullTo).fullPath)

// 鍵盤：點列（或按 Enter）打開預覽後焦點移進面板，鍵盤與報讀軟體才知道內容出現在哪裡；
// 「下一筆」按到最後一筆會變成停用，焦點也回到面板，不留在失效的按鈕上。
const root = ref<HTMLElement | null>(null)
const nextButton = ref<{ ref?: HTMLElement | null } | null>(null)
function focus() {
  root.value?.focus()
}
watch(() => props.hasNext, (has) => {
  if (!has && nextButton.value?.ref && document.activeElement === nextButton.value.ref) focus()
})
// 標了到場、改期或取消：捲回頂端，新的狀態與下一步都在上面。只記一筆紀錄的不捲，剛記的那筆就在眼前。
watch(() => [vc.detail?.id, vc.detail?.status, vc.detail?.slot_id], ([id, status, slot], [oldId, oldStatus, oldSlot]) => {
  if (root.value && id && id === oldId && (status !== oldStatus || slot !== oldSlot)) root.value.scrollTop = 0
})
// 往下捲到看不見姓名之後，頂端固定一行寫這是哪一位、什麼時候來。
const NAME_BOTTOM = 40
const pastName = ref(false)
function onScroll() {
  pastName.value = (root.value?.scrollTop ?? 0) > NAME_BOTTOM
}

// 面板從清單旁邊開始，往下捲才黏到頁首下面：高度跟著它現在的位置算，底列（打開完整案件頁、下一筆）才不會落在畫面外。
// 位置最高只算到黏住的地方（樣式的 top）：清單捲到最底時面板會被往上推，照那時的位置算會越推越高，姓名跑到頁首後面。
const MIN_HEIGHT = 280
const BOTTOM_GAP = 16
const maxHeight = ref('')
function fit() {
  const panel = root.value
  if (!panel) return
  const top = Math.max(panel.getBoundingClientRect().top, Number.parseFloat(getComputedStyle(panel).top) || 0)
  maxHeight.value = `${Math.max(MIN_HEIGHT, window.innerHeight - top - BOTTOM_GAP)}px`
}
// 上面的篩選展開、提示列出現時面板會被往下推，沒有捲動也要重算。
let observer: ResizeObserver | null = null
onMounted(() => {
  fit()
  window.addEventListener('scroll', fit, { passive: true })
  window.addEventListener('resize', fit)
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(fit)
    observer.observe(document.body)
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', fit)
  window.removeEventListener('resize', fit)
  observer?.disconnect()
})

// 只用鍵盤的人按 Esc 回到清單上的那一列，不用一路往回 Tab；面板不關。選字中的 Esc 是取消選字，不算。
function onEsc(event: KeyboardEvent) {
  if (!event.isComposing) emit('leave')
}

// 列表列上處理了這一筆（到了／沒來、批次標記、填招生資料）：重讀案件，家庭版面連招生資料與紀錄一起讀。
async function reload() {
  await vc.load({ quiet: true })
  if (vc.familyVisit) void vc.family.reload()
}
defineExpose({ confirmLeave, focus, reload })
</script>

<template>
  <aside
    ref="root" class="visit-preview panel" aria-label="案件預覽" tabindex="-1" :aria-busy="vc.loading" :style="{ maxHeight }"
    @scroll.passive="onScroll" @keydown.esc="onEsc"
  >
    <!-- 按「下一筆」只換內容、焦點不動：用不顯示的狀態列讓報讀軟體唸出現在看的是誰。 -->
    <p class="visually-hidden" role="status">{{ vc.detail ? `正在看 ${vc.detail.parent_name}` : '' }}</p>
    <p v-if="vc.detail" class="visit-preview__who" :class="{ 'is-shown': pastName }" aria-hidden="true">
      <strong>{{ vc.detail.parent_name }}</strong><span v-if="vc.detail.slot" class="num">{{ formatShortSlotWhen(vc.detail.slot) }}</span>
    </p>
    <el-alert v-if="vc.error" type="error" :closable="false" show-icon :title="vc.error">
      <el-button v-if="!vc.notFound" size="small" @click="vc.load()">重新載入</el-button>
    </el-alert>
    <el-skeleton v-else-if="vc.loading" animated :rows="6" class="visit-preview__skeleton" />
    <template v-else-if="vc.detail">
      <VisitCaseHero compact />
      <el-skeleton v-if="vc.familyPending" animated :rows="4" class="visit-preview__skeleton" />
      <template v-else>
        <div v-if="vc.familyVisit" class="visit-preview__section">
          <FamilyActions
            :visit="vc.familyVisit"
            :staff="vc.familyStaff"
            :latest="vc.latestFamilyContact"
            :rebookable="vc.canHandle"
            :primary="false"
            @changed="vc.onFamilyChanged"
            @stale="vc.family.reload()"
            @rebook="vc.rebookOpen = true"
          />
        </div>
        <VisitCaseFacts compact />
        <VisitCaseTimeline :limit="3" :full-path="fullPath" />
      </template>
      <VisitCaseSettings />
      <VisitCaseDialogs />
    </template>
    <footer class="visit-preview__foot">
      <router-link :to="fullTo" class="visit-preview__open">打開完整案件頁 →</router-link>
      <el-button ref="nextButton" text :disabled="!hasNext" @click="emit('next')">下一筆<el-icon class="el-icon--right"><ArrowDown /></el-icon></el-button>
    </footer>
  </aside>
</template>

<style scoped>
/* 黏在視窗右側、內容自己捲；裡面的資料表、時間線、設定列不再各自一張卡，改成分隔線。 */
.visit-preview {
  position: sticky;
  top: calc(var(--top-h) + 16px);
  display: flex;
  flex-direction: column;
  /* 頁尾留白 48px，面板底下只留 16px：借用中間的 32px，捲到最底才不會被清單的底緣往上推。 */
  margin-bottom: -32px;
  padding: 0;
  overflow: auto;
  /* 焦點或展開的表單捲進畫面時，讓開頂端那一行與底列。 */
  scroll-padding-block: 56px;
}

.visit-preview :deep(.reschedule) {
  scroll-margin-top: 0;
}

/* 蓋在內容上面、自己不占高度，出現與消失時下面的內容不會跳。
   上下置中交給 align-content，不用行高撐滿：兩種字級對齊基線後會比行高多 1px，多多少看字型（Linux 比 Mac 多）。 */
.visit-preview__who {
  position: sticky;
  z-index: 2;
  top: 0;
  display: grid;
  grid-template-columns: minmax(0, max-content) max-content;
  align-content: center;
  align-items: baseline;
  column-gap: 10px;
  height: 44px;
  margin: 0 0 -44px;
  padding: 0 20px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  font-size: var(--text-sm);
  visibility: hidden;
}

.visit-preview__who.is-shown {
  visibility: visible;
}

.visit-preview__who strong {
  overflow: hidden;
  font-size: var(--text-base);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.visit-preview__who span {
  color: var(--ink-2);
}

/* 焦點是程式移進來的：用鍵盤時畫出框，滑鼠點列時不畫。 */
.visit-preview:focus {
  outline: none;
}

.visit-preview:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.visit-preview :deep(.case-facts),
.visit-preview :deep(.case-timeline),
.visit-preview :deep(.case-settings) {
  margin-top: 0;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  box-shadow: none;
}

/* 面板自己捲，區塊不能被壓扁：.panel 是 overflow: hidden，在高度受限的 flex 直欄裡 min-height 會算成 0，
   不寫的話家長資料、時間線與最底的取消預約會被截掉、捲不到。 */
.visit-preview > :deep(*) {
  flex-shrink: 0;
}

.visit-preview__section {
  padding: 14px 20px;
  border-top: 1px solid var(--line);
}

.visit-preview__skeleton {
  padding: 20px;
}

.visit-preview__foot {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding: 8px 20px;
  border-top: 1px solid var(--line);
  background: var(--surface);
  font-size: var(--text-sm);
}
</style>

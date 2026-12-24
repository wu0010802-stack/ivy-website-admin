<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api } from '../api/client'
import { apiErrorCode, apiErrorMessage } from '../api/errors'
import { maskEmail } from '../api/labels'
import type { SystemEmailTestOut, SystemStatusItem, SystemStatusOut } from '../api/types'
import ErrorReportsPanel from '../components/ErrorReportsPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import { notifyError } from '../composables/notify'
import { useAuthStore } from '../stores/auth'
import {
  TEST_EMAIL_ERROR_TEXT,
  describeAfterTag,
  formatClock,
  itemLabel,
  itemLink,
  needsAction,
  statusTag,
  type StatusSection,
  type StatusTagText,
} from '../utils/systemStatusFormat'

interface Row { item: SystemStatusItem; label: string; tag: StatusTagText | null; text: string; link: { to: string; label: string } | null; todo: boolean }
interface Section { key: StatusSection; title: string; rows: Row[] }

const authStore = useAuthStore()
const data = ref<SystemStatusOut | null>(null)
// loading＝第一次載入（骨架）；refreshing＝按「重新整理」時舊資料留在畫面上。不自動輪詢（規格 S12）。
const loading = ref(true)
const refreshing = ref(false)
const loadError = ref<string | null>(null)
const sending = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)
const errorsPanel = ref<InstanceType<typeof ErrorReportsPanel> | null>(null)

function rowsOf(items: SystemStatusItem[], section: StatusSection): Row[] {
  return items.map((item) => ({
    item,
    label: itemLabel(item, section),
    tag: statusTag(item, section),
    text: describeAfterTag(item, section),
    link: itemLink(item, section),
    todo: needsAction(item, section),
  }))
}

const sections = computed<Section[]>(() => {
  const s = data.value
  if (!s) return []
  return [
    { key: 'services', title: '對外服務設定', rows: rowsOf(s.services, 'services') },
    { key: 'background', title: '背景工作', rows: rowsOf(s.background, 'background') },
    // 招生關閉時後端不回公開資料（datasets 為 null），整區不顯示。
    ...(s.datasets ? [{ key: 'datasets' as const, title: '公開資料', rows: rowsOf(s.datasets, 'datasets') }] : []),
    { key: 'notifications', title: '通知與發布', rows: rowsOf(s.notifications, 'notifications') },
  ]
})

// 整頁三十幾列，要動手的常常排在後面（2026-12-22）：最上面先寫有幾項、是哪幾項，按了到那一列。
const todo = computed(() => sections.value.flatMap((section) => section.rows.filter((row) => row.todo)))
const root = ref<HTMLElement | null>(null)
function reveal(selector: string) {
  const target = root.value?.querySelector<HTMLElement>(selector)
  target?.scrollIntoView({ block: 'center' })
  target?.focus({ preventScroll: true })
}
// 「看錯誤」連到 /system-status#errors：已經在這一頁，路由不會換頁也不會捲動，要自己捲過去。
const inPage = (to: string) => to.startsWith('/system-status#')

// 能寄測試信：有設真實寄信（SMTP 或 Resend，該列 level 為 ok），或測試環境寫進本機資料夾（sink）。兩者都沒有時按鈕停用。
const canSendTest = computed(() => {
  const row = data.value?.services.find((item) => item.key === 'smtp')
  return row !== undefined && (row.level === 'ok' || Boolean(row.detail?.sink))
})

async function load(options: { quiet?: boolean; errors?: boolean } = {}) {
  const quiet = Boolean(options.quiet) && data.value !== null
  if (quiet) refreshing.value = true
  else {
    loading.value = true
    loadError.value = null
  }
  try {
    data.value = await api.get<SystemStatusOut>('/admin/system-status')
    loadError.value = null
    // 「重新整理」連錯誤回報一起更新；第一次載入時面板還沒掛上，掛上後自己會讀。
    if (quiet && options.errors !== false) void errorsPanel.value?.reload()
  } catch (err) {
    const message = apiErrorMessage(err, '讀不到系統狀態，請重新載入')
    if (quiet) notifyError(message)
    else loadError.value = message
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

const failedTest = (error: string | null | undefined) => ({ ok: false, text: `測試信沒有寄出：${TEST_EMAIL_ERROR_TEXT[error ?? 'other'] ?? TEST_EMAIL_ERROR_TEXT.other}` })

async function sendTest() {
  if (sending.value) return
  sending.value = true
  testResult.value = null
  try {
    const result = await api.post<SystemEmailTestOut>('/admin/system-status/test-email')
    const email = authStore.user?.email
    testResult.value = result.ok
      ? { ok: true, text: `已寄到 ${email ? maskEmail(email) : '你的帳號 Email'}，請到信箱確認` }
      : failedTest(result.error)
  } catch (err) {
    // 按下去的當下寄信設定被拿掉（409）：和回應裡的 not_configured 同一句。其他錯誤（含 429 寄太多次）用後端的訊息。
    if (apiErrorCode(err) === 'EMAIL_NOT_CONFIGURED') testResult.value = failedTest('not_configured')
    else notifyError(apiErrorMessage(err, '測試信沒有寄出，請稍後再試'))
  } finally {
    sending.value = false
  }
}

onMounted(() => load())
</script>

<template>
  <div ref="root" class="page page--narrow">
    <PageHeader lead="寄信、推播、背景排程與公開資料現在是否正常。設定要改，請技術人員在部署平台調整。">
      <template #actions>
        <span v-if="data" class="hint">資料時間 {{ formatClock(data.generated_at) }}</span>
        <el-button :loading="refreshing" :disabled="loading" @click="load({ quiet: true })">重新整理</el-button>
      </template>
    </PageHeader>

    <el-alert v-if="loadError && !data" type="error" :closable="false" show-icon :title="loadError">
      <el-button :loading="loading" @click="load()">重新載入</el-button>
    </el-alert>
    <el-skeleton v-else-if="loading && !data" animated :rows="8" />

    <template v-else-if="data">
      <el-alert v-if="todo.length" class="status-todo" type="warning" show-icon :closable="false" :title="`${todo.length} 項要處理`">
        <div class="status-todo__list">
          <el-button v-for="row in todo" :key="row.item.key" link type="primary" @click="reveal(`li[data-key='${row.item.key}']`)">{{ row.label }}</el-button>
        </div>
      </el-alert>
      <p v-else class="hint status-clear">目前沒有要處理的項目。</p>

      <section v-for="section in sections" :key="section.key" class="panel" :aria-labelledby="`status-${section.key}`">
        <div class="panel__head"><h2 :id="`status-${section.key}`">{{ section.title }}</h2></div>
        <ul class="status-list">
          <li v-for="row in section.rows" :key="row.item.key" class="status-row" :data-key="row.item.key" tabindex="-1">
            <div class="status-row__head">
              <span class="status-row__name">{{ row.label }}</span>
              <el-tag v-if="row.tag" :type="row.tag.type" size="small" disable-transitions>{{ row.tag.text }}</el-tag>
            </div>
            <p v-if="row.text" class="status-row__text">{{ row.text }}</p>
            <div v-if="row.link || row.item.key === 'smtp'" class="status-row__actions">
              <router-link v-if="row.link" :to="row.link.to" @click="inPage(row.link.to) && reveal('#errors')">{{ row.link.label }}</router-link>
              <template v-if="row.item.key === 'smtp'">
                <el-button size="small" :loading="sending" :disabled="!canSendTest" @click="sendTest">寄一封測試信給我</el-button>
                <span v-if="!canSendTest" class="hint">尚未設定寄信</span>
                <p v-if="testResult" role="status" class="status-row__result" :class="{ 'is-failed': !testResult.ok }">{{ testResult.text }}</p>
              </template>
            </div>
          </li>
        </ul>
      </section>
      <!-- 錯誤區塊按「標為已處理」後，背景工作那一列的數字也要跟著變（錯誤清單它自己已經重讀了）。 -->
      <ErrorReportsPanel ref="errorsPanel" @changed="load({ quiet: true, errors: false })" />
    </template>
  </div>
</template>

<style scoped>
.status-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.status-row {
  padding: 12px 24px;
  border-top: 1px solid var(--line);
}

.status-row:first-child {
  border-top: 0;
}

.status-row__head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* 列與錯誤區塊是程式把焦點移過來的，不是 Tab 停點：用鍵盤時才畫框。 */
.status-row:focus:not(:focus-visible) {
  outline: none;
}

.status-row:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.status-todo {
  margin-bottom: 20px;
}

.status-todo__list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
}

.status-todo__list .el-button {
  margin-left: 0;
}

.status-clear {
  margin: 0 0 16px;
}

/* 桌機一列排成「名稱＋狀態｜說明」：狀態標籤靠右對齊成一欄，由上往下掃一眼就看完；手機照舊上下排。 */
@media (min-width: 721px) {
  .status-row {
    display: grid;
    grid-template-columns: 236px minmax(0, 1fr);
    gap: 4px 20px;
    align-items: baseline;
  }

  .status-row .status-row__head {
    flex-wrap: nowrap;
    justify-content: space-between;
  }

  .status-row .status-row__text {
    margin: 0;
  }

  .status-row .status-row__actions {
    grid-column: 2;
    margin-top: 0;
  }
}

.status-row__name {
  font-weight: 600;
  color: var(--ink);
}

.status-row__text {
  margin: 4px 0 0;
  color: var(--ink-2);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.status-row__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: var(--text-sm);
}

/* 手機與觸控：處理連結單獨一行，不是夾在句子裡的字，要 44px 才好按。 */
@media (max-width: 900px), (pointer: coarse) {
  .status-row__actions > a,
  .status-todo__list .el-button {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
}

.status-row__result {
  flex-basis: 100%;
  margin: 0;
  color: var(--ink-2);
}

.status-row__result.is-failed {
  color: var(--el-color-danger);
}
</style>

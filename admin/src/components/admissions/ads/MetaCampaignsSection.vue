<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getMetaCampaigns, syncMetaCampaigns } from '../../../api/admissions'
import { apiErrorMessage } from '../../../api/errors'
import { formatShortDateTime } from '../../../api/labels'
import type { MetaCampaigns } from '../../../api/types'
import { taipeiToday } from '../../../admissions/academic'
import { costText } from '../../../admissions/adRoiFormat'
import { hasLeads, lastSyncedAt, periodText, statusText, tokenNotice } from '../../../admissions/metaCampaignFormat'
import { NO_VALUE } from '../../../admissions/statsFormat'
import { notifyError, notifyWarning } from '../../../composables/notify'
import { formatCount } from '../area/areaFormat'

// Meta 活動（2026-11-29，docs/specs/2026-11-29-meta-ad-campaigns-design.md）：廣告管理員裡每個行銷活動整檔的
// 花費與 Meta 回報的名單，接上後台自己的轉成案件、到場、預繳。不受上面的月份區間影響，自己讀。
// 正式站沒設 Meta 廣告帳號時整塊不出現（Meta 花費照舊手填）。
// active：是不是目前的子分頁；第一次切進來才讀。
const props = withDefaults(defineProps<{ active?: boolean }>(), { active: true })
// configured：告訴外層 Meta 花費是不是自動抓的（手填清單要把 Meta 拿掉）。synced：按了立即更新，外層的平台表要重讀。
const emit = defineEmits<{ configured: [value: boolean]; synced: [] }>()

/** 一開始只列幾個活動；其餘按「顯示全部」。 */
const COLLAPSED = 8

const data = ref<MetaCampaigns | null>(null)
const failed = ref(false)
const syncing = ref(false)
const expanded = ref(false)
const loadedOnce = ref(false)
const today = taipeiToday()

function apply(result: MetaCampaigns) {
  // 測試或舊後端可能回不是這個形狀的東西：當成沒設定。
  data.value = result && typeof result === 'object' && 'configured' in result ? result : null
  emit('configured', !!data.value?.configured)
}

async function load() {
  failed.value = false
  try {
    apply(await getMetaCampaigns())
  } catch {
    failed.value = true
  }
}

watch(() => props.active, (active) => {
  if (active && !loadedOnce.value) {
    loadedOnce.value = true
    void load()
  }
}, { immediate: true })

async function syncNow() {
  syncing.value = true
  try {
    const result = await syncMetaCampaigns()
    apply(result)
    const error = result.accounts.find((account) => account.last_error)?.last_error
    if (error) notifyWarning(`Meta 花費更新失敗：${error}`)
    else ElMessage.success('已更新 Meta 花費')
    emit('synced')
  } catch (err) {
    notifyError(apiErrorMessage(err, '更新失敗，請稍後再試'))
  } finally {
    syncing.value = false
  }
}

const accounts = computed(() => data.value?.accounts ?? [])
const campaigns = computed(() => data.value?.campaigns ?? [])
const shown = computed(() => (expanded.value ? campaigns.value : campaigns.value.slice(0, COLLAPSED)))
const failure = computed(() => accounts.value.find((account) => account.last_error) ?? null)
const syncedAt = computed(() => lastSyncedAt(accounts.value))
const token = computed(() => tokenNotice(accounts.value))
const currency = computed(() => accounts.value.find((account) => account.currency)?.currency ?? null)
// Meta 的 code 190＝權杖失效或到期。
const tokenFailed = computed(() => !!failure.value?.last_error?.includes('code 190'))
const count = (value: number, show: boolean) => (show ? formatCount(value) : NO_VALUE)
</script>

<template>
  <section v-if="failed" class="ads-block meta-campaigns" aria-label="Meta 活動">
    <h3>Meta 活動</h3>
    <el-alert type="error" :closable="false" show-icon title="無法讀取 Meta 活動，請重新載入。" class="inline-error">
      <el-button size="small" @click="load()">重新載入</el-button>
    </el-alert>
  </section>
  <section v-else-if="data?.configured" class="ads-block meta-campaigns" aria-label="Meta 活動">
    <div class="meta-campaigns__head">
      <h3>Meta 活動</h3>
      <p class="hint meta-campaigns__sync">
        <span role="status">{{ syncedAt ? `每小時更新・上次 ${formatShortDateTime(syncedAt)}` : '還沒成功更新過' }}</span>
        <el-button link type="primary" :loading="syncing" data-test="meta-sync" @click="syncNow">立即更新</el-button>
      </p>
    </div>

    <el-alert
      v-if="failure"
      type="warning"
      :closable="false"
      show-icon
      :title="`Meta 花費最近一次讀取失敗（${formatShortDateTime(failure.last_attempt_at)}）`"
      :description="`${failure.last_error}。${tokenFailed ? '權杖失效或授權到期，要重新授權一次。' : ''}下面是上次成功抓到的數字。`"
    />
    <el-alert v-else-if="token" type="warning" :closable="false" show-icon :title="token" data-test="meta-token" />

    <p v-if="!campaigns.length" class="hint ads-note">{{ syncedAt ? '這個廣告帳號還沒有投放過的活動。' : '第一次更新完成後，活動會列在這裡。' }}</p>
    <template v-else>
      <div class="ads-scroll" role="region" tabindex="0" aria-label="Meta 活動（可左右捲動）">
        <table class="ads-table">
          <thead>
            <tr>
              <th scope="col">活動</th>
              <th scope="col">花費</th>
              <th scope="col">曝光</th>
              <th scope="col">連結點擊</th>
              <th scope="col">名單</th>
              <th scope="col">轉成案件</th>
              <th scope="col">到場</th>
              <th scope="col">預繳</th>
              <th scope="col">每筆名單</th>
              <th scope="col">每位到場</th>
              <th scope="col">每位預繳</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in shown" :key="item.campaign_id" :data-campaign="item.campaign_id">
              <th scope="row">
                <span class="meta-campaigns__name" :title="item.name">{{ item.name }}</span>
                <span class="meta-campaigns__when">
                  <span :class="{ 'meta-campaigns__live': item.active }">{{ statusText(item) }}</span>
                  <template v-if="periodText(item, today)">・{{ periodText(item, today) }}</template>
                </span>
              </th>
              <td class="num">{{ costText(item.spend) }}</td>
              <td class="num">{{ formatCount(item.impressions) }}</td>
              <td class="num">{{ formatCount(item.link_clicks) }}</td>
              <td class="num">{{ count(item.leads, hasLeads(item)) }}</td>
              <td class="num">{{ count(item.converted, hasLeads(item)) }}</td>
              <td class="num">{{ count(item.completed, hasLeads(item)) }}</td>
              <td class="num">{{ count(item.deposited, hasLeads(item)) }}</td>
              <td class="num">{{ costText(item.cost_per_lead) }}</td>
              <td class="num">{{ costText(item.cost_per_completed) }}</td>
              <td class="num">{{ costText(item.cost_per_deposit) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <el-button v-if="campaigns.length > COLLAPSED" class="meta-campaigns__more" link type="primary" @click="expanded = !expanded">
        {{ expanded ? '只看最近的' : `顯示全部 ${campaigns.length} 個活動` }}
      </el-button>
      <p class="hint ads-note">一列是 Meta 廣告管理員裡的一個行銷活動，數字是整檔活動的累計，不受上面的月份區間影響。<template v-if="currency && currency !== 'TWD'">花費以 {{ currency }} 計。</template></p>
      <p class="hint ads-note">名單是 Meta 回報的筆數；轉成案件、到場、預繳是這些名單在後台的後續，不含已排除的案件。沒有表單的活動（例如加強推廣貼文）只有花費。</p>
    </template>
  </section>
</template>

<style scoped>
/* 表格樣式同 AdsTab（scoped 樣式不會傳進子元件，這裡照抄一份）。 */
.ads-block {
  display: grid;
  gap: 8px;
}

.ads-block h3 {
  margin: 0;
  font-size: var(--text-base);
  color: var(--ink);
}

.ads-scroll {
  overflow-x: auto;
}

.ads-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-base);
}

.ads-table th,
.ads-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  text-align: right;
  white-space: nowrap;
}

.ads-table thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.ads-table th:first-child {
  text-align: left;
}

.ads-table tbody th {
  font-weight: 600;
}

.ads-note {
  margin: 0;
  line-height: 1.5;
}

.meta-campaigns__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
}

.meta-campaigns__sync {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 12px;
  margin: 0;
}

/* 活動名稱是 Meta 上自己取的，可能很長（有人把網址貼在名稱裡）：截斷，完整名稱在 title。 */
.meta-campaigns__name,
.meta-campaigns__when {
  display: block;
  max-width: min(320px, 46vw);
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-campaigns__when {
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 400;
}

.meta-campaigns__live {
  color: var(--status-live-ink);
  font-weight: 600;
}

.meta-campaigns__more {
  justify-self: start;
}
</style>

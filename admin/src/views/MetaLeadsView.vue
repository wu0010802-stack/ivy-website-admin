<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api } from '../api/client'
import { apiErrorMessage } from '../api/errors'
import { campusLabel, formatDateTime } from '../api/labels'
import type { MetaLeadListOut, MetaLeadOut } from '../api/types'
import type { MetaLeadState } from '../../../contracts/generated/state-machines'
import CampusSelect from '../components/CampusSelect.vue'
import ManualVisitDialog from '../components/ManualVisitDialog.vue'
import PageHeader from '../components/PageHeader.vue'
import { notifyError, notifyWarning } from '../composables/notify'
import { useCampusScope } from '../composables/useCampusScope'
import { usePermissions } from '../composables/usePermissions'
import { useRequestSequence } from '../composables/useRequestSequence'
import { questionLabel, shortWhen, submittedLabel } from '../utils/metaLeads'

// Meta 名單型廣告（即時表單）收進來的名單（docs/specs/2026-11-26-meta-lead-inbox-design.md）：
// 家長在廣告上填完表單就進這裡，由人挑要跟進的轉成參觀案件，不需要的略過。
// 轉成案件走補登對話框（POST /admin/visit-requests 帶 meta_lead_id），同一個交易裡名單改成「已轉案件」並清掉個資。
// 版面（2026-11-29）：一個面板裡一列一筆，先看得到是誰、怎麼聯絡，再看作答；列上的動作是淺色鈕。
type Status = MetaLeadState
const STATUS_LABELS: Record<Status, string> = { new: '新名單', converted: '已轉案件', dismissed: '已略過' }
const PLATFORM_LABELS: Record<string, string> = { fb: 'Facebook', ig: 'Instagram' }

const route = useRoute()
const router = useRouter()
const { visibleCampusKeys, selected } = useCampusScope()
const { can } = usePermissions()
const canHandle = computed(() => can('booking.handle'))

// LINE 通知連結會帶 ?campus=，有給而且看得到才預選。
const linked = route.query.campus
const campus = ref(typeof linked === 'string' && visibleCampusKeys.value.includes(linked) ? linked : selected.value)
const status = ref<Status>('new')
const data = ref<MetaLeadListOut | null>(null)
// 手上這份名單是哪個頁籤的：換了頁籤、新的還沒回來時，不把上一個頁籤的名單放在新頁籤底下（2026-12-22，#177）。
const listStatus = ref<MetaLeadState | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
// 正在做的動作：同步、或對某一筆略過／放回；同時只做一件，避免連點。
type Busy = { kind: 'sync' } | { kind: 'dismiss' | 'restore'; id: string } | null
const busy = ref<Busy>(null)
// 轉成案件的補登對話框：打開時帶入這一筆名單。
const converting = ref<MetaLeadOut | null>(null)
const dialogOpen = ref(false)

// 「25 分鐘前送出」跟著時間走：每分鐘更新一次，不重讀資料。
const now = ref(Date.now())
const clock = window.setInterval(() => { now.value = Date.now() }, 60_000)

const intervalText = computed(() => {
  const seconds = data.value?.sync_seconds ?? 3600
  // 剛好一個單位時寫「每分鐘」「每小時」，不寫「每 1 分鐘」。
  const every = (count: number, unit: string) => (count === 1 ? `每${unit}` : `每 ${count} ${unit}`)
  if (seconds % 3600 === 0) return every(seconds / 3600, '小時')
  return seconds >= 60 ? every(Math.round(seconds / 60), '分鐘') : `每 ${seconds} 秒`
})

// 同步狀態只寫一句：多久拉一次、上次什麼時候。上一輪「讀到幾筆」不寫，
// 那是那一輪新寫入的筆數，放在「新名單 4」旁邊寫「讀到 0 筆」看起來像對不上。
const syncText = computed(() => {
  const last = data.value?.sync?.last_success_at
  return last ? `${intervalText.value}自動同步・上次 ${shortWhen(last, now.value)}` : `還沒同步成功過・${intervalText.value}自動同步`
})

const requests = useRequestSequence()
let loadedAt = 0

// quiet：切回這個分頁時的重讀。清單留在原地、不轉圈；讀不到就維持原本的內容。
async function load(options: { quiet?: boolean } = {}) {
  if (!campus.value) return
  const request = requests.begin()
  const wanted = status.value
  if (!options.quiet) {
    loading.value = true
    loadError.value = null
  }
  try {
    const result = await api.get<MetaLeadListOut>(
      `/admin/meta-leads?campus_key=${encodeURIComponent(campus.value)}&status=${status.value}`,
    )
    // 載入途中換了校區或頁籤：丟掉舊的回應，不然清單會和選中的頁籤對不上。
    if (requests.isCurrent(request)) {
      data.value = result
      listStatus.value = wanted
      loadedAt = Date.now()
    }
  } catch (err) {
    if (requests.isCurrent(request) && !options.quiet) {
      loadError.value = apiErrorMessage(err, '讀不到廣告名單，請重新載入')
      // 換頁籤後讀不到：手上只有上一個頁籤的清單，拿掉才看得到錯誤與「重新載入」。
      if (listStatus.value !== wanted) data.value = null
    }
  } finally {
    if (requests.isCurrent(request) && !options.quiet) loading.value = false
  }
}

// 換校區時先拿掉舊校的清單（2026-12-08 審查）：不然新校讀回來之前，標題已是新校、列上卻還是舊校的名單與動作。
watch([campus, status], ([key], [previous]) => {
  if (key !== previous) data.value = null
  void load()
}, { immediate: true })

// 目前的校區寫在網址 ?campus=，重新整理或分享連結都停在同一校。
watch(campus, (key) => {
  if (key && route.query.campus !== key) void router.replace({ query: { ...route.query, campus: key } })
}, { immediate: true })

// 後端每分鐘拉一次新名單，但這一頁開著不會自己變。切回分頁或視窗時，離上次讀取超過一分鐘就重讀
// （同參觀案件列表；不做定時輪詢）。正在操作或補登對話框開著時不動，免得清單在手上換掉。
const STALE_MS = 60_000
function refreshIfStale() {
  if (document.visibilityState === 'hidden' || !data.value || loading.value || busy.value !== null || dialogOpen.value) return
  if (Date.now() - loadedAt < STALE_MS) return
  void load({ quiet: true })
}
onMounted(() => {
  document.addEventListener('visibilitychange', refreshIfStale)
  window.addEventListener('focus', refreshIfStale)
})
onBeforeUnmount(() => {
  window.clearInterval(clock)
  document.removeEventListener('visibilitychange', refreshIfStale)
  window.removeEventListener('focus', refreshIfStale)
})

async function syncNow() {
  if (busy.value !== null || !campus.value) return
  const key = campus.value
  busy.value = { kind: 'sync' }
  try {
    const result = await api.post<MetaLeadListOut>('/admin/meta-leads/sync', { campus_key: key })
    // 同步途中換了校區（2026-12-08 審查）：回應是舊校的，不拿來蓋現在這校的清單；提示寫出是哪一校。
    const moved = campus.value !== key
    const name = moved ? campusLabel(key) : ''
    const added = result.sync?.last_count ?? 0
    const partial = result.sync?.last_error && result.sync.last_success_at === result.sync.last_attempt_at
    if (partial) notifyWarning(`${name}已同步，多了 ${added} 筆新名單。${result.sync!.last_error}`)
    else if (result.sync?.last_error) notifyWarning(`${name}同步失敗：${result.sync.last_error}`)
    else ElMessage.success(added ? `${name}已同步，多了 ${added} 筆新名單` : `${name}已同步，沒有新的名單`)
    if (moved) return
    // 回應是這校的新名單分頁。
    if (status.value !== 'new') status.value = 'new'
    data.value = result
    listStatus.value = 'new'
    loadedAt = Date.now()
  } catch (err) {
    notifyError(apiErrorMessage(err, '同步失敗，請稍後再試'))
  } finally {
    busy.value = null
  }
}

// 名單沒有姓名時，提示與報讀用的稱呼。
const who = (lead: MetaLeadOut) => lead.parent_name || '沒有填姓名的名單'

async function setStatus(lead: MetaLeadOut, action: 'dismiss' | 'restore') {
  if (busy.value !== null) return
  busy.value = { kind: action, id: lead.id }
  try {
    await api.post<MetaLeadOut>(`/admin/meta-leads/${lead.id}/${action}`)
    await load()
    if (action === 'restore') ElMessage.success(`${who(lead)} 已放回新名單`)
    else announceDismissed(lead)
  } catch (err) {
    notifyError(apiErrorMessage(err, '沒有成功，請重新整理後再試'))
  } finally {
    busy.value = null
  }
}

// 略過後那一列就不見了：提示寫出是誰，並給一個「放回」，按錯不必換頁籤去找（做法同編班表的「復原」）。
function announceDismissed(lead: MetaLeadOut) {
  const toast = ElMessage.success({
    message: h('span', [`已略過 ${who(lead)}　`, h('a', {
      class: 'ml-undo',
      href: '#',
      onClick: (event: Event) => {
        event.preventDefault()
        toast.close()
        void setStatus(lead, 'restore')
      },
    }, '放回')]),
    duration: 6000,
  })
}

function convert(lead: MetaLeadOut) {
  converting.value = lead
  dialogOpen.value = true
}

// 補登對話框已經提示「已補登」；這裡只重新讀這一頁，名單會移到「已轉案件」。
async function onCreated() {
  await load()
}

const isBusy = (lead: MetaLeadOut, kind: 'dismiss' | 'restore') =>
  busy.value !== null && busy.value.kind === kind && busy.value.id === lead.id
const platformLabel = (platform: string | null) => (platform ? PLATFORM_LABELS[platform] ?? platform : null)

// 清單最多列 200 筆（2026-12-24）：頁籤數字比列出來的多時寫出還差幾筆。新名單是先來的在前，沒列出的是比較新的。
const hiddenCount = computed(() => (data.value ? Math.max(0, data.value.counts[status.value] - data.value.leads.length) : 0))
const hiddenText = computed(() =>
  status.value === 'new'
    ? `還有 ${hiddenCount.value} 筆較新的名單沒有列出，處理掉上面的就會出現。`
    : `還有 ${hiddenCount.value} 筆較舊的名單沒有列出。`,
)
// 有說明、但這一輪也記了成功：收到一部分（某張表單讀不到，或名單多到要分幾輪讀）。整校失敗時成功時間會停在之前。
const partialSync = computed(() => {
  const sync = data.value?.sync
  return Boolean(sync?.last_error && sync.last_success_at && sync.last_success_at === sync.last_attempt_at)
})

const emptyText = computed(() => {
  if (status.value !== 'new') return `沒有${STATUS_LABELS[status.value]}的名單。`
  const counts = data.value?.counts
  return counts && counts.converted + counts.dismissed > 0 ? '新名單都處理完了。' : '還沒有收到廣告名單。'
})
</script>

<template>
  <div class="page page--narrow">
    <PageHeader
      lead="Facebook、Instagram 廣告收到的名單都在這裡。"
      more="家長在廣告上填完表單，名單就會進來。聯絡過後按「轉成參觀案件」，補登表單會先帶好姓名、電話和作答，選好場次就建立。不需要跟進的按「略過」，之後還能從「已略過」放回。轉成案件後，家長資料改在案件裡看，這裡不再保留。"
    >
      <template #actions>
        <CampusSelect v-model="campus" class="ml-campus" :keys="visibleCampusKeys" />
      </template>
    </PageHeader>

    <p v-if="visibleCampusKeys.length === 0" class="hint">你的帳號沒有可看的校區。</p>

    <el-alert v-else-if="loadError && !data" type="error" :closable="false" show-icon :title="loadError">
      <el-button :loading="loading" @click="load()">重新載入</el-button>
    </el-alert>
    <el-skeleton v-else-if="loading && !data" animated :rows="6" />

    <template v-else-if="data">
      <el-empty
        v-if="!data.configured"
        class="ml-empty"
        :description="`${campusLabel(campus)}還沒接上 Meta 名單型廣告，請總管理者設定。`"
      />
      <template v-else>
        <el-alert
          v-if="data.sync && partialSync"
          class="ml-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="`最近一次同步只收到一部分（${formatDateTime(data.sync.last_attempt_at)}）`"
          :description="`${data.sync.last_error}。`"
        />
        <el-alert
          v-else-if="data.sync?.last_error"
          class="ml-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="`最近一次同步失敗（${formatDateTime(data.sync.last_attempt_at)}）`"
          :description="`${data.sync.last_error}。多半是權杖缺 leads_retrieval／pages_manage_ads 權限或已過期，請技術人員檢查 Meta 的設定。`"
        />

        <div class="ml-toolbar">
          <el-radio-group v-model="status" class="ml-tabs" aria-label="名單狀態">
            <el-radio-button v-for="(label, key) in STATUS_LABELS" :key="key" :value="key">
              <!-- 包成一個 span：手機的頁籤是 flex，字和數字分成兩個項目時中間的空白會不見。 -->
              <span>{{ label }} <span class="num">{{ data.counts[key] }}</span></span>
            </el-radio-button>
          </el-radio-group>
          <p class="ml-sync hint">
            <span role="status">{{ syncText }}</span>
            <el-button
              v-if="canHandle"
              class="ml-sync__now"
              link
              type="primary"
              :loading="busy?.kind === 'sync'"
              :disabled="loading || (busy !== null && busy.kind !== 'sync')"
              @click="syncNow"
            >立即同步</el-button>
          </p>
        </div>

        <!-- 換頁籤、新的清單還沒回來：頁籤留著，下面不放上一個頁籤的名單（2026-12-22，#177）。 -->
        <el-skeleton v-if="listStatus !== status" animated :rows="4" />
        <p v-else-if="!data.leads.length" class="empty-note ml-none">{{ emptyText }}</p>
        <template v-else>
          <p v-if="status === 'converted'" class="hint ml-note">轉成案件後，家長資料已移到案件裡，這裡不再保留。</p>
          <ul class="panel ml-list" :aria-busy="loading">
            <li v-for="lead in data.leads" :key="lead.id" class="ml-lead" :data-lead="lead.id">
              <div class="ml-lead__main">
                <div class="ml-lead__head">
                  <template v-if="lead.status !== 'converted'">
                    <strong class="ml-lead__name">{{ lead.parent_name || '（沒有填姓名）' }}</strong>
                    <a v-if="lead.phone" class="ml-lead__phone num" :href="`tel:${lead.phone}`">{{ lead.phone }}</a>
                    <span v-else class="hint">（沒有填電話）</span>
                  </template>
                  <strong v-else class="ml-lead__name">{{ lead.visit_parent_name || '已轉成參觀案件' }}</strong>
                </div>
                <dl v-if="lead.answers.length" class="ml-lead__answers">
                  <div v-for="(item, index) in lead.answers" :key="index" class="ml-lead__answer">
                    <dt>{{ questionLabel(item.question) }}</dt>
                    <dd>{{ item.answer }}</dd>
                  </div>
                </dl>
                <p class="ml-lead__meta">
                  <span v-if="lead.status === 'converted'">{{ shortWhen(lead.handled_at, now) }} 轉成案件</span>
                  <span v-else-if="lead.status === 'dismissed'">{{ shortWhen(lead.handled_at, now) }} 略過</span>
                  <time :datetime="lead.created_at" :title="formatDateTime(lead.created_at)">{{ submittedLabel(lead.created_at, now) }}</time>
                  <span v-if="platformLabel(lead.platform)">{{ platformLabel(lead.platform) }}</span>
                  <span v-if="lead.is_organic">自然流量</span>
                  <span v-if="lead.form_name">表單：{{ lead.form_name }}</span>
                </p>
              </div>
              <div v-if="lead.status === 'converted' ? lead.visit_request_id : canHandle" class="ml-lead__actions">
                <router-link
                  v-if="lead.status === 'converted'"
                  class="ml-lead__case"
                  :to="`/visit-requests/${lead.visit_request_id}`"
                  :aria-label="lead.visit_parent_name ? `到 ${lead.visit_parent_name} 的案件頁` : undefined"
                >到案件頁</router-link>
                <template v-else>
                  <el-button
                    type="primary"
                    plain
                    :disabled="busy !== null"
                    :aria-label="`把 ${who(lead)} 轉成參觀案件`"
                    @click="convert(lead)"
                  >轉成參觀案件</el-button>
                  <el-button
                    v-if="lead.status === 'new'"
                    :loading="isBusy(lead, 'dismiss')"
                    :disabled="busy !== null"
                    :aria-label="`略過 ${who(lead)}`"
                    @click="setStatus(lead, 'dismiss')"
                  >略過</el-button>
                  <el-button
                    v-else
                    :loading="isBusy(lead, 'restore')"
                    :disabled="busy !== null"
                    :aria-label="`把 ${who(lead)} 放回新名單`"
                    @click="setStatus(lead, 'restore')"
                  >放回</el-button>
                </template>
              </div>
            </li>
          </ul>
          <p v-if="hiddenCount" class="hint ml-more" data-test="leads-hidden">{{ hiddenText }}</p>
        </template>
      </template>
    </template>

    <ManualVisitDialog
      v-model="dialogOpen"
      :campus-keys="visibleCampusKeys"
      :default-campus="campus"
      :meta-lead="converting"
      @created="onCreated"
    />
  </div>
</template>

<style scoped>
.ml-campus.el-select { width: 160px; }

.ml-alert {
  margin-bottom: 12px;
}

/* 頁籤和同步狀態同一行：狀態是次要資訊，靠右、小字；放不下就換到頁籤下面。 */
.ml-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
}

.ml-sync {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 12px;
  margin: 0;
}

.ml-sync__now {
  font-size: var(--text-sm);
}

.ml-note,
.ml-none,
.ml-more {
  margin-top: 12px;
}

.ml-list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  transition: opacity 0.15s var(--ease-out);
}

.ml-note + .ml-list {
  margin-top: 8px;
}

/* 換頁籤、換校區重讀時：舊清單留著但變淡，新的回來再換上。 */
.ml-list[aria-busy='true'] {
  opacity: 0.55;
}

/* 一列一筆：左邊是誰、怎麼聯絡、填了什麼；右邊是動作。 */
.ml-lead {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 10px 16px;
  padding: 14px 16px;
}

.ml-lead + .ml-lead {
  border-top: 1px solid var(--line);
}

.ml-lead__main {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.ml-lead__head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 14px;
}

.ml-lead__name {
  color: var(--ink);
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.ml-lead__phone {
  font-size: var(--text-md);
}

/* 作答排兩欄：題目一欄、回答一欄，每筆名單的回答都落在同一條直線上。 */
.ml-lead__answers {
  display: grid;
  grid-template-columns: fit-content(55%) minmax(0, 1fr);
  align-items: baseline;
  gap: 2px 12px;
  margin: 0;
}

.ml-lead__answer {
  display: contents;
}

.ml-lead__answer dt {
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.ml-lead__answer dd {
  margin: 0;
  color: var(--ink);
  overflow-wrap: anywhere;
}

.ml-lead__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  margin: 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
  line-height: 1.5;
}

.ml-lead__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ml-lead__actions .el-button + .el-button {
  margin-left: 0;
}

.ml-lead__case {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
}

/* 手機：動作排到內容下面、撐滿一列；電話與案件連結的觸控高度 44px。
   頁首在 720px 以下改直排（PageHeader），下拉佔滿一行。 */
@media (max-width: 720px) {
  .ml-campus.el-select { width: 100%; }

  .ml-lead {
    grid-template-columns: minmax(0, 1fr);
  }

  .ml-lead__phone,
  .ml-lead__case {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    text-decoration: underline;
  }

  .ml-lead__actions .el-button {
    flex: 1 1 0;
  }

  .ml-lead__actions .el-button--primary {
    flex-grow: 2;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ml-list {
    transition: none;
  }
}
</style>

<style>
/* 「已略過 ○○　放回」提示裡的連結（ElMessage 掛在 body，scoped 樣式套不到）。 */
.ml-undo {
  font-weight: 600;
  text-decoration: underline;
}
</style>

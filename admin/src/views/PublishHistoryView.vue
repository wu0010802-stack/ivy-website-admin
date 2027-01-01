<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { notifyError } from '../composables/notify'
import { api, ApiError } from '../api/client'
import { apiErrorMessage } from '../api/errors'
import {
  contentEditorPath,
  contentItemLabel,
  formatDateTime,
  publishJobStatus,
  releaseSourceLabel,
  staffEmail,
  staffLabel,
  staffOf,
  userNotificationLabel,
} from '../api/labels'
import type { PublishJobListOut, ReleaseOut, ReleasePageOut, ReleaseRestoreOut, UserNotificationOut } from '../api/types'
import { usePermissions } from '../composables/usePermissions'
import { canOpenPath } from '../router/nav'
import { useAuthStore } from '../stores/auth'
import { useOpenRequestsStore } from '../stores/openRequests'
import PageHeader from '../components/PageHeader.vue'
import StatusTag from '../components/StatusTag.vue'

// 全站發布紀錄（規格 L85、L155、L323）：官網每次換內容一筆，列出和前一次相比
// 換掉了哪些內容；總管理者可以把整站換回某次發布（存成新的一筆，不刪歷史）。
// 另外兩塊：全站排程（可取消）與給自己的內容通知（送審、核准或退回、排程沒執行）。
const route = useRoute()
const router = useRouter()
const { can } = usePermissions()
const canRestore = computed(() => can('content.release_restore'))
const authStore = useAuthStore()
const openRequests = useOpenRequestsStore()

// 開不了的內容（由總部管理的，校區管理者進不去）點下去會被送回起始頁，只寫名稱、不做成連結。
function editorLink(kind: string, campusKey: string | null): string | null {
  const to = contentEditorPath(kind, campusKey)
  return canOpenPath(to, authStore.user) ? to : null
}

type Tab = 'releases' | 'schedules'
const tab = ref<Tab>(route.query.tab === 'schedules' ? 'schedules' : 'releases')
watch(tab, (value) => {
  void router.replace({ query: { ...route.query, tab: value === 'schedules' ? 'schedules' : undefined } })
})
watch(() => route.query.tab, (value) => { tab.value = value === 'schedules' ? 'schedules' : 'releases' })

let alive = true
onBeforeUnmount(() => { alive = false })

function apiDetail(err: unknown): { code?: string; message?: string; items?: { kind: string; campus_key: string | null; message: string }[] } {
  if (!(err instanceof ApiError)) return {}
  const detail = err.detail
  // 字串 detail 走共用解析：閘道回的 HTML 錯誤頁不會原文跳給員工看（2026-12-24）。
  if (typeof detail === 'string') return { message: apiErrorMessage(err, '') || undefined }
  return detail && typeof detail === 'object' ? (detail as ReturnType<typeof apiDetail>) : {}
}

// ---------------------------------------------------------------------------
// 給自己的通知
// ---------------------------------------------------------------------------

const notices = ref<UserNotificationOut[]>([])
const noticesError = ref('')
const noticeBusy = ref<string | null>(null)
const unreadNotices = computed(() => notices.value.filter((n) => !n.read_at).length)

async function loadNotices() {
  noticesError.value = ''
  try {
    const rows = await api.get<UserNotificationOut[]>('/admin/my-notifications')
    if (alive) notices.value = rows
  } catch {
    if (alive) noticesError.value = '無法讀取給你的通知，請重新整理。'
  }
}

function noticeDetail(n: UserNotificationOut): string {
  const parts: string[] = []
  if (n.publish_at) parts.push(`排程 ${formatDateTime(n.publish_at)}`)
  if (n.actor_email || n.actor_display_name) {
    const who = staffLabel(staffOf(n, 'actor'))
    parts.push(n.kind === 'content_review_submitted' ? `${who} 送審` : who)
  }
  return parts.join('・')
}

function noticeReason(n: UserNotificationOut): string {
  if (n.error) return n.error
  if (n.note) return n.kind === 'content_review_rejected' ? `退回原因：${n.note}` : `備註：${n.note}`
  return ''
}

async function markNoticeRead(n: UserNotificationOut) {
  if (n.read_at || noticeBusy.value) return
  noticeBusy.value = n.id
  try {
    const updated = await api.post<UserNotificationOut>(`/admin/my-notifications/${n.id}/read`)
    n.read_at = updated.read_at ?? new Date().toISOString()
    openRequests.noticesRead(1)
  } catch {
    if (alive) notifyError('標記失敗，請重試')
  } finally {
    noticeBusy.value = null
  }
}

async function markAllNoticesRead() {
  if (noticeBusy.value || unreadNotices.value === 0) return
  noticeBusy.value = 'all'
  try {
    await api.post('/admin/my-notifications/read-all')
    const now = new Date().toISOString()
    for (const n of notices.value) if (!n.read_at) n.read_at = now
    openRequests.noticesRead('all')
  } catch {
    if (alive) notifyError('標記失敗，請重試')
  } finally {
    noticeBusy.value = null
  }
}

// 點通知連到編輯頁時順便標成已讀（不等結果，失敗下次再標）。
function openNotice(n: UserNotificationOut) {
  if (!n.read_at) void markNoticeRead(n)
}

// ---------------------------------------------------------------------------
// 發布紀錄
// ---------------------------------------------------------------------------

const releases = ref<ReleaseOut[]>([])
const nextBefore = ref<string | null>(null)
const releasesLoading = ref(false)
const releasesError = ref('')
const moreLoading = ref(false)
const restoringId = ref<string | null>(null)
let releaseVersion = 0

async function loadReleases() {
  const version = ++releaseVersion
  releasesLoading.value = true
  releasesError.value = ''
  try {
    const page = await api.get<ReleasePageOut>('/admin/releases?limit=30')
    if (!alive || version !== releaseVersion) return
    releases.value = page.items
    nextBefore.value = page.next_before
  } catch {
    if (alive && version === releaseVersion) releasesError.value = '無法讀取發布紀錄，請重試。'
  } finally {
    if (alive && version === releaseVersion) releasesLoading.value = false
  }
}

async function loadMore() {
  if (!nextBefore.value || moreLoading.value) return
  const version = releaseVersion
  moreLoading.value = true
  try {
    const page = await api.get<ReleasePageOut>(`/admin/releases?limit=30&before=${encodeURIComponent(nextBefore.value)}`)
    if (!alive || version !== releaseVersion) return
    const seen = new Set(releases.value.map((r) => r.id))
    releases.value = [...releases.value, ...page.items.filter((r) => !seen.has(r.id))]
    nextBefore.value = page.next_before
  } catch {
    if (alive) notifyError('讀取更早的紀錄失敗，請重試')
  } finally {
    if (alive) moreLoading.value = false
  }
}

const currentRelease = computed(() => releases.value.find((r) => r.is_current) ?? null)

function restoredFromLabel(release: ReleaseOut): string {
  const source = releases.value.find((r) => r.id === release.restored_from_release_id)
  return source ? `還原成 ${formatDateTime(source.created_at)} 那次發布的內容` : '還原成較早一次發布的內容'
}

function versionChange(change: ReleaseOut['changes'][number]): string {
  return change.previous_revision_version === null
    ? '第一次上線'
    : '內容已更新'
}

// 整站還原預計會換回哪些內容。只看目標之後的發布紀錄（新到舊排，目標之後的
// 每一筆一定都已載入）：每項內容最新一次變動後的版本是現在官網上的，目標之後
// 第一次變動前的版本就是目標當時的。之後才第一次上線的（前一版是空的）維持
// 現狀，換過又換回同一版的也不會變，都不列。
function restorePreview(target: ReleaseOut): { label: string; kind: string }[] {
  const index = releases.value.findIndex((r) => r.id === target.id)
  if (index <= 0) return []
  const items = new Map<string, { label: string; kind: string; current: number; atTarget: number | null }>()
  for (const later of releases.value.slice(0, index)) {
    for (const change of later.changes) {
      const seen = items.get(change.content_item_id)
      if (seen) seen.atTarget = change.previous_revision_version
      else items.set(change.content_item_id, {
        label: contentItemLabel(change.kind, change.campus_key),
        kind: change.kind,
        current: change.revision_version,
        atTarget: change.previous_revision_version,
      })
    }
  }
  return [...items.values()].filter((item) => item.atTarget !== null && item.atTarget !== item.current).map(({ label, kind }) => ({ label, kind }))
}

async function restoreRelease(release: ReleaseOut) {
  if (!canRestore.value || restoringId.value || release.is_current) return
  const preview = restorePreview(release)
  const lines = [
    `會把官網每一項內容換回 ${formatDateTime(release.created_at)} 那次發布時的版本，存成一筆新的發布紀錄。`,
    preview.length
      ? `預計換回 ${preview.length} 項：${preview.slice(0, 8).map((item) => item.label).join('、')}${preview.length > 8 ? ' 等' : ''}。`
      : '依目前的紀錄，官網內容和那次一樣，預計不會換掉任何內容。',
    '那次之後才第一次上線的內容維持現狀；各頁的草稿、預約方式、場次與案件都不會變。',
    ...(preview.some((item) => item.kind === 'campus_profile')
      ? ['五校介紹的參觀專線換回舊號碼時，「各校預約方式」原本同一支的洽詢電話會一起換回。']
      : []),
    '實際換回哪些以還原後的訊息為準；原本的紀錄都會保留，之後可以再還原回來。',
  ]
  try {
    await ElMessageBox.confirm(lines.join('\n'), '整站還原到這次發布？', {
      confirmButtonText: '整站還原',
      cancelButtonText: '先不要',
      type: 'warning',
      // 一次換掉整站已發布的內容：和停用分校、刪除素材一樣用危險色，焦點不放在確認鈕，
      // 按 Enter 不會直接執行。
      confirmButtonClass: 'el-button--danger',
      autofocus: false,
      customStyle: { whiteSpace: 'pre-line' },
    })
  } catch {
    return
  }
  restoringId.value = release.id
  try {
    const result = await api.post<ReleaseRestoreOut>(`/admin/releases/${release.id}/restore`, {
      expected_current_release_id: currentRelease.value?.id ?? null,
    })
    if (!alive) return
    ElMessage.success(
      result.kept_count
        ? `已還原 ${result.changed_count} 項內容；${result.kept_count} 項之後才上線的內容維持現狀`
        : `已還原 ${result.changed_count} 項內容`,
    )
    await loadReleases()
  } catch (err) {
    if (!alive) return
    const detail = apiDetail(err)
    if (detail.code === 'RELEASE_NOT_RESTORABLE' && detail.items?.length) {
      const list = detail.items.map((p) => `・${contentItemLabel(p.kind, p.campus_key)}：${p.message}`).join('\n')
      void ElMessageBox.alert(`${detail.message ?? '有些內容不能發布，整站沒有變動'}\n${list}`, '沒有還原', {
        confirmButtonText: '知道了',
        type: 'error',
        customStyle: { whiteSpace: 'pre-line' },
      })
    } else {
      notifyError(detail.message ?? '還原失敗，請重試')
    }
    await loadReleases()
  } finally {
    if (alive) restoringId.value = null
  }
}

// ---------------------------------------------------------------------------
// 全站排程
// ---------------------------------------------------------------------------

const jobs = ref<PublishJobListOut[]>([])
const jobsLoading = ref(false)
const jobsError = ref('')
const cancellingId = ref<string | null>(null)
const upcomingJobs = computed(() => jobs.value.filter((j) => j.status === 'scheduled'))
const finishedJobs = computed(() => jobs.value.filter((j) => j.status !== 'scheduled'))

async function loadJobs() {
  jobsLoading.value = true
  jobsError.value = ''
  try {
    const rows = await api.get<PublishJobListOut[]>('/admin/publish-jobs')
    if (alive) jobs.value = rows
  } catch {
    if (alive) jobsError.value = '無法讀取排程，請重試。'
  } finally {
    if (alive) jobsLoading.value = false
  }
}

async function cancelJob(job: PublishJobListOut) {
  if (!job.can_cancel || cancellingId.value) return
  try {
    await ElMessageBox.confirm(
      `取消後 ${formatDateTime(job.publish_at)} 不會發布${contentItemLabel(job.kind, job.campus_key)}排程時選定的內容。`,
      '取消這個排程？',
      { confirmButtonText: '取消排程', cancelButtonText: '先不要', type: 'warning' },
    )
  } catch {
    return
  }
  cancellingId.value = job.id
  const query = job.campus_key ? `?campus_key=${encodeURIComponent(job.campus_key)}` : ''
  try {
    await api.delete(`/admin/content-items/${job.kind}/schedules/${job.id}${query}`)
    if (alive) ElMessage.success('已取消排程')
  } catch (err) {
    if (alive) notifyError(apiDetail(err).message ?? '取消失敗，請重試')
  } finally {
    if (alive) cancellingId.value = null
    await loadJobs()
  }
}

function refreshAll() {
  void loadNotices()
  void loadReleases()
  void loadJobs()
}

refreshAll()
</script>

<template>
  <div class="page publishing">
    <PageHeader lead="官網每次換內容的紀錄與排好時間的發布。" more="每一筆寫出誰在什麼時候發布了哪些內容；排好時間的發布也列在這裡，可以取消。">
      <template #actions>
        <el-button :disabled="releasesLoading || jobsLoading" @click="refreshAll">重新整理</el-button>
      </template>
    </PageHeader>

    <el-alert v-if="noticesError" :title="noticesError" type="error" show-icon :closable="false" class="inline-error" />
    <section v-if="notices.length" class="panel notices" aria-labelledby="notices-title">
      <div class="panel__head">
        <h2 id="notices-title">給你的通知<span v-if="unreadNotices" class="notices__count">（{{ unreadNotices }} 則未讀）</span></h2>
        <el-button text :disabled="unreadNotices === 0 || noticeBusy !== null" :loading="noticeBusy === 'all'" @click="markAllNoticesRead">全部標記已讀</el-button>
      </div>
      <ul class="notices__list">
        <li v-for="n in notices.slice(0, 20)" :key="n.id" class="notice" :class="{ 'is-read': n.read_at }">
          <span v-if="!n.read_at" class="notice__dot" role="img" aria-label="未讀" />
          <div class="notice__body">
            <strong>{{ userNotificationLabel(n.kind) }}</strong>
            <template v-if="n.content_kind">
              <router-link v-if="editorLink(n.content_kind, n.campus_key)" :to="editorLink(n.content_kind, n.campus_key)!" class="notice__link" @click="openNotice(n)">
                {{ contentItemLabel(n.content_kind, n.campus_key) }} →
              </router-link>
              <span v-else class="notice__link">{{ contentItemLabel(n.content_kind, n.campus_key) }}</span>
            </template>
            <span v-if="noticeDetail(n)" class="notice__meta" :title="staffEmail(staffOf(n, 'actor')) || undefined">{{ noticeDetail(n) }}</span>
            <span v-if="noticeReason(n)" class="notice__reason">{{ noticeReason(n) }}</span>
          </div>
          <div class="notice__side">
            <span class="num notice__time">{{ formatDateTime(n.created_at) }}</span>
            <el-button v-if="!n.read_at" size="small" text :loading="noticeBusy === n.id" :disabled="noticeBusy !== null" @click="markNoticeRead(n)">標記已讀</el-button>
          </div>
        </li>
      </ul>
    </section>

    <el-radio-group v-model="tab" class="publishing__tabs" aria-label="檢視">
      <el-radio-button value="releases">發布紀錄</el-radio-button>
      <el-radio-button value="schedules">排程發布<template v-if="upcomingJobs.length">（{{ upcomingJobs.length }}）</template></el-radio-button>
    </el-radio-group>

    <template v-if="tab === 'releases'">
      <p class="hint publishing__lead">
        每一筆列出和前一次相比換掉的內容<template v-if="!canRestore">；你只看得到自己負責的校區與共用內容</template>。單一內容要改回舊版，到該內容的「版本紀錄」還原。<template v-if="canRestore">一次發錯多項時，可以用「整站還原」把官網換回某次發布的樣子。</template>
      </p>
      <el-alert v-if="releasesError" :title="releasesError" type="error" show-icon :closable="false" class="inline-error">
        <el-button @click="loadReleases">重新載入</el-button>
      </el-alert>
      <el-skeleton v-else-if="releasesLoading && !releases.length" :rows="6" animated />
      <el-empty v-else-if="!releases.length" :description="nextBefore ? '最近的發布都和你負責的校區無關，按下面載入更早的紀錄' : '還沒有任何發布紀錄'" />
      <ol v-else class="panel releases" aria-label="發布紀錄">
        <li v-for="release in releases" :key="release.id" class="release">
          <div class="release__head">
            <div class="release__when">
              <strong class="num">{{ formatDateTime(release.created_at) }}</strong>
              <span class="release__by" :title="staffEmail(staffOf(release, 'created_by')) || undefined">{{ releaseSourceLabel(release.source) }}・{{ staffLabel(staffOf(release, 'created_by'), '系統') }}</span>
            </div>
            <div class="release__tags">
              <el-tag v-if="release.is_current" type="success" size="small" disable-transitions>官網目前版本</el-tag>
              <el-tag v-if="release.source === 'release_restore'" type="warning" size="small" disable-transitions>整站還原</el-tag>
            </div>
          </div>
          <p v-if="release.source === 'release_restore'" class="release__restored">{{ restoredFromLabel(release) }}</p>
          <ul v-if="release.changes.length" class="release__changes">
            <li v-for="change in release.changes" :key="change.content_item_id">
              <router-link v-if="editorLink(change.kind, change.campus_key)" :to="editorLink(change.kind, change.campus_key)!">{{ contentItemLabel(change.kind, change.campus_key) }}</router-link>
              <span v-else>{{ contentItemLabel(change.kind, change.campus_key) }}</span>
              <span class="num release__version">{{ versionChange(change) }}</span>
            </li>
          </ul>
          <p v-else class="hint">內容和前一次相同（重新發布同一版）。</p>
          <div v-if="canRestore && !release.is_current" class="release__actions">
            <!-- 每一筆都有、又很少用：做成靠右的灰色文字鈕（2026-10-05 第九輪），不和發布內容搶眼；按下去照舊先列出會換回哪些內容再確認。 -->
            <el-button link size="small" class="release__restore" :loading="restoringId === release.id" :disabled="restoringId !== null" @click="restoreRelease(release)">整站還原到這次</el-button>
          </div>
        </li>
      </ol>
      <div v-if="nextBefore" class="publishing__more">
        <el-button :loading="moreLoading" @click="loadMore">載入更早的紀錄</el-button>
      </div>
    </template>

    <template v-else>
      <el-alert v-if="jobsError" :title="jobsError" type="error" show-icon :closable="false" class="inline-error">
        <el-button @click="loadJobs">重新載入</el-button>
      </el-alert>
      <el-skeleton v-else-if="jobsLoading && !jobs.length" :rows="4" animated />
      <template v-else>
        <section class="panel jobs" aria-labelledby="upcoming-title">
          <div class="panel__head"><h2 id="upcoming-title">等待發布（{{ upcomingJobs.length }}）</h2></div>
          <p v-if="!upcomingJobs.length" class="jobs__empty">目前沒有排好時間的發布。到內容編輯頁按「排程發布」就會出現在這裡。</p>
          <ul v-else class="jobs__list">
            <li v-for="job in upcomingJobs" :key="job.id" class="job">
              <div class="job__main">
                <router-link v-if="editorLink(job.kind, job.campus_key)" :to="editorLink(job.kind, job.campus_key)!"><strong>{{ contentItemLabel(job.kind, job.campus_key) }}</strong></router-link>
                <strong v-else>{{ contentItemLabel(job.kind, job.campus_key) }}</strong>
                <span class="job__meta"><span class="num">{{ formatDateTime(job.publish_at) }}</span> 發布排程時選定的內容<template v-if="job.created_by_email || job.created_by_display_name">・<span :title="staffEmail(staffOf(job, 'created_by')) || undefined">{{ staffLabel(staffOf(job, 'created_by')) }}</span> 排程</template></span>
              </div>
              <el-button v-if="job.can_cancel" size="small" :loading="cancellingId === job.id" :disabled="cancellingId !== null" @click="cancelJob(job)">取消排程</el-button>
            </li>
          </ul>
        </section>
        <section v-if="finishedJobs.length" class="panel jobs" aria-labelledby="finished-title">
          <div class="panel__head"><h2 id="finished-title">最近結束的排程</h2></div>
          <ul class="jobs__list">
            <li v-for="job in finishedJobs" :key="job.id" class="job">
              <div class="job__main">
                <span class="job__title">
                  <router-link v-if="editorLink(job.kind, job.campus_key)" :to="editorLink(job.kind, job.campus_key)!"><strong>{{ contentItemLabel(job.kind, job.campus_key) }}</strong></router-link>
                  <strong v-else>{{ contentItemLabel(job.kind, job.campus_key) }}</strong>
                  <StatusTag :meta="publishJobStatus(job.status)" />
                </span>
                <span class="job__meta">排程 <span class="num">{{ formatDateTime(job.publish_at) }}</span><template v-if="job.created_by_email || job.created_by_display_name">・<span :title="staffEmail(staffOf(job, 'created_by')) || undefined">{{ staffLabel(staffOf(job, 'created_by')) }}</span></template></span>
                <span v-if="job.error" class="job__error" :class="{ 'is-failed': job.status === 'failed' }">{{ job.error }}</span>
              </div>
            </li>
          </ul>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.publishing__tabs { margin-bottom: 16px; }
.publishing__lead { margin: 0 0 12px; max-width: 72ch; }
.publishing__more { display: flex; justify-content: center; margin-top: 16px; }

.notices { margin-bottom: 20px; }
.notices__count { margin-left: 4px; font-size: var(--text-base); font-weight: 400; color: var(--ink-2); }
.notices__list { list-style: none; margin: 0; padding: 0; }
.notice { display: flex; align-items: flex-start; gap: 10px; padding: 14px 24px; }
.notice + .notice { border-top: 1px solid var(--line); }
.notice.is-read { color: var(--ink-3); }
.notice__dot { flex-shrink: 0; width: 8px; height: 8px; margin-top: 8px; border-radius: 50%; background: var(--el-color-primary); }
.notice.is-read .notice__body { padding-left: 18px; }
.notice__body { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.notice__body strong { overflow-wrap: anywhere; }
.notice__link { font-size: var(--text-base); }
.notice__meta { font-size: var(--text-sm); color: var(--ink-3); overflow-wrap: anywhere; }
.notice__reason { font-size: var(--text-sm); color: var(--ink-2); overflow-wrap: anywhere; }
.notice__side { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex-shrink: 0; }
.notice__time { font-size: var(--text-sm); color: var(--ink-3); }

.releases { list-style: none; margin: 0; padding: 0; }
.release { padding: 16px 24px; }
.release + .release { border-top: 1px solid var(--line); }
.release__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.release__when { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.release__by { font-size: var(--text-sm); color: var(--ink-3); overflow-wrap: anywhere; }
.release__tags { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.release__restored { margin: 6px 0 0; font-size: var(--text-sm); color: var(--ink-2); }
.release__changes { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 4px; }
.release__changes li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; font-size: var(--text-base); }
.release__version { font-size: var(--text-sm); color: var(--ink-3); }
.release__actions { display: flex; justify-content: flex-end; margin-top: 8px; }
.release__restore { color: var(--ink-3); text-decoration: underline; text-underline-offset: 2px; }
.release__restore:not(.is-disabled):hover { color: var(--el-color-danger); }

.jobs { margin-bottom: 20px; }
.jobs__empty { margin: 0; padding: 16px 24px; color: var(--ink-3); }
.jobs__list { list-style: none; margin: 0; padding: 0; }
.job { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 24px; }
.job + .job { border-top: 1px solid var(--line); }
.job__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.job__title { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.job__meta { font-size: var(--text-sm); color: var(--ink-3); overflow-wrap: anywhere; }
.job__error { font-size: var(--text-sm); color: var(--ink-2); overflow-wrap: anywhere; }
.job__error.is-failed { color: var(--el-color-danger); }

@media (max-width: 720px) {
  .notice, .release, .job { padding: 14px 16px; }
  .notice { flex-wrap: wrap; }
  .notice__side { flex-direction: row; align-items: center; width: 100%; justify-content: space-between; padding-left: 18px; }
  .job { flex-direction: column; align-items: stretch; }
  .job .el-button { min-height: 44px; }
  .release__head { flex-direction: column; }
  .release__tags { justify-content: flex-start; }
  /* 整站還原很少用：手機上維持文字鈕，只把點擊高度放到 44px。 */
  .release__actions .el-button { min-height: 44px; }
}
</style>

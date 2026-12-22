import type { SiteContent } from '~/types/site-content'
import type { ContentOverlay } from '~/utils/content-overlay'
import { previewMedia, previewOverlay, type AdminMediaAsset, type HiddenNewsEntry } from '~/utils/draft-preview'
import { applyLiveDraft, type LiveOverride } from '~/utils/preview-live'
import type { LivePublicSite } from '~/utils/published-content'

interface MeResponse {
  csrf_token: string
  user: { id: string; email: string; role: string; is_active: boolean; campus_keys: string[] }
}

interface ContentRevisionOut {
  id: string
  version: number
  payload: Record<string, unknown>
  created_at: string
}

interface ContentItemOut {
  id: string
  kind: string
  campus_key: string | null
  latest_version: number
  current_published_revision_id: string | null
  latest_revision: ContentRevisionOut | null
}

export interface DraftPreviewRender {
  content: SiteContent
  /** 預覽日期當天不會顯示的消息與活動（還沒上架或已下架） */
  hiddenNews: HiddenNewsEntry[]
}

export interface DraftPreviewResult {
  authorized: boolean
  /** fixture 的五校代號（驗證即時預覽訊息的校區）；沒授權時是空陣列 */
  campusKeys: string[]
  /**
   * 用某一天（台北日期 YYYY-MM-DD）判斷消息上下架，組出預覽內容；只抓一次資料，換日期不用重抓。
   * live：後台還沒存的那一項內容（即時預覽），只蓋掉那一項，不會被記住。
   */
  render: ((date: string, live?: LiveOverride | null) => DraftPreviewRender) | null
}

type SharedKind = 'home_about' | 'home_hero' | 'site_footer' | 'site_meta' | 'home_campus_board' | 'booking_content' | 'day_experience' | 'home_news' | 'admission_content' | 'privacy_policy' | 'curriculum_page' | 'about_page' | 'environment_page'
const SHARED_KINDS: SharedKind[] = [
  'home_about',
  'home_hero',
  'site_footer',
  'site_meta',
  'home_campus_board',
  'booking_content',
  'day_experience',
  'home_news',
  'admission_content',
  'privacy_policy',
  'curriculum_page',
  'about_page',
  'environment_page'
]
type CampusKind = 'campus_profile' | 'campus_tour' | 'campus_news'
const CAMPUS_KINDS: CampusKind[] = ['campus_profile', 'campus_tour', 'campus_news']
// 分校帳號只讀得到自己校的這兩種（後台 API 對別校回 404）；校園探索由總部管理，每個人都讀得到五校的。
const OWN_CAMPUS_KINDS: readonly CampusKind[] = ['campus_profile', 'campus_news']

interface AdminMediaPage {
  items: AdminMediaAsset[]
  total: number
}

// 後台素材列表每頁的上限（後端 MEDIA_PAGE_SIZE_MAX）。
const MEDIA_PAGE_SIZE = 200

/**
 * 即時預覽時編輯器新選的任何素材都要查得到尺寸與衍生檔，所以讀完全部一般素材：
 * 先讀第 1 頁拿到總數，其餘頁一起讀。處理失敗的不讀（previewMedia 只用處理好的）。
 * 第 1 頁以後某一頁讀不到時保留讀到的頁：少的那幾張只用原檔，畫面照樣出得來。
 */
async function loadAllMedia(): Promise<AdminMediaAsset[]> {
  const pageUrl = (page: number) => `/api/website/v1/admin/media?exclude_failed=true&page=${page}&page_size=${MEDIA_PAGE_SIZE}`
  const first = await $fetch<AdminMediaPage>(pageUrl(1))
  const pages = Math.ceil(first.total / MEDIA_PAGE_SIZE)
  const rest = await Promise.allSettled(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) => $fetch<AdminMediaPage>(pageUrl(i + 2)))
  )
  const loaded = [first, ...rest.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))]
  // 讀的途中有人上傳，後面的頁會往後推一張：同一張只留一次。
  const byId = new Map<string, AdminMediaAsset>()
  for (const page of loaded) for (const asset of page.items) byId.set(asset.id, asset)
  return [...byId.values()]
}

/**
 * `/preview` 專用：只在瀏覽器端執行（client-only），先確認目前瀏覽器
 * 帶的是不是有效的管理員 session（打 `/auth/me`，401 就視為未授權，
 * 不嘗試繞過或猜測），再讀已登入才能看的 `/admin/content-items/{kind}`
 * 取「最新一版 revision」（可能還沒發布），疊在 fixture 上顯示草稿。
 *
 * 疊資料用跟 `usePublishedSite` 同一支 `applyContentOverlay`：那邊疊的
 * 是「已發布」內容，這裡疊的是「最新未發布」內容，形狀完全一樣。
 *
 * `campus_profile`／`campus_tour`／`campus_news` 是每校各一份，`/admin/content-items`
 * 沒有一次拿全部校區的端點，所以逐校打（校區清單直接讀 fixture 現有的
 * `campuses`，不在這裡另外寫死一份清單，避免兩份清單以後漂移）。
 *
 * 分校帳號讀不到別校的分校介紹與消息：那幾校不向後台要（原本每開一次編輯器就是 8 個 404），改用
 * 官網已發布的內容，預覽裡的別校才會和官網一樣，而不是退回內建內容（2026-11-12 QA L8）。
 */
export async function useDraftPreview(): Promise<DraftPreviewResult> {
  let me: MeResponse
  try {
    me = await $fetch<MeResponse>('/api/website/v1/auth/me')
  } catch {
    return { authorized: false, campusKeys: [], render: null }
  }
  if (!me?.user?.is_active) {
    return { authorized: false, campusKeys: [], render: null }
  }

  // 互不相干的先一起發（2026-12-22）：原本內建內容、共用內容、三種各校內容、素材一段等一段，打開編輯頁要排隊
  // 六七輪預覽才出現。這兩份自己接住失敗，先發出去不會留下沒人處理的錯誤。
  const sharedRequests = Promise.all(
    SHARED_KINDS.map((kind) =>
      $fetch<ContentItemOut>(`/api/website/v1/admin/content-items/${kind}`).catch(() => null)
    )
  )
  const mediaRequest = loadAllMedia().catch(() => [] as AdminMediaAsset[])
  // fixture 端點也要後台 session（含未發布校區），確認登入後才讀。
  const content = await $fetch<SiteContent>('/api/site-fixture')

  const overlay: ContentOverlay = {}
  const campusKeys = content.campuses.map((c) => c.key)
  const ownCampuses = me.user.role === 'super_admin' ? null : new Set(me.user.campus_keys ?? [])
  const readable = (kind: CampusKind, campusKey: string) => !ownCampuses || !OWN_CAMPUS_KINDS.includes(kind) || ownCampuses.has(campusKey)
  // 有讀不到的校區才去拿官網已發布的那一份（走公開 API，後台主機上也開著）；拿不到就照舊用內建內容。
  const publishedRequest = ownCampuses && campusKeys.some((key) => !ownCampuses.has(key))
    ? $fetch<LivePublicSite>('/api/website/v1/public/site').catch(() => null)
    : Promise.resolve(null)
  const campusRequests = CAMPUS_KINDS.map(async (kind) => {
    const perCampus = await Promise.all(
      campusKeys.map(async (campusKey) => {
        if (!readable(kind, campusKey)) {
          const live = ((await publishedRequest)?.content?.[kind] as Record<string, unknown> | undefined)?.[campusKey]
          return [campusKey, live ?? null] as const
        }
        const campusItem = await $fetch<ContentItemOut>(
          `/api/website/v1/admin/content-items/${kind}?campus_key=${encodeURIComponent(campusKey)}`
        ).catch(() => null)
        return [campusKey, campusItem?.latest_revision?.payload ?? null] as const
      })
    )
    const map: Record<string, unknown> = {}
    for (const [campusKey, payload] of perCampus) {
      if (payload) map[campusKey] = payload
    }
    return [kind, map] as const
  })

  for (const item of await sharedRequests) {
    const draft = item?.latest_revision?.payload
    if (!draft || !item) continue
    overlay[item.kind as SharedKind] = draft as never
  }
  for (const [kind, map] of await Promise.all(campusRequests)) {
    if (Object.keys(map).length > 0) overlay[kind] = map as never
  }
  const published = await publishedRequest

  // 素材的尺寸、衍生檔與預設焦點（讀不到就只用原檔，畫面照樣出得來）。
  // 別校已發布內容引用的素材不在這個帳號的素材清單裡，尺寸與衍生檔用公開 API 給的。
  const media = { ...(published?.media ?? {}), ...previewMedia(await mediaRequest) }

  return {
    authorized: true,
    campusKeys,
    render(date: string, live?: LiveOverride | null) {
      // 消息的上下架日期：官網公開 API 會先過濾，草稿 API 給的是原始內容，
      // 這裡照同一條規則過濾（全站與各校消息都要），預覽看到的才會和上線後一樣。
      return previewOverlay(content, live ? applyLiveDraft(overlay, live) : overlay, date, media)
    }
  }
}

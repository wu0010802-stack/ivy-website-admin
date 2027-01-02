import type { SiteContent } from '../types/site-content'
import { applyContentOverlay, type ContentOverlay } from './content-overlay'
import type { MediaInfoMap, PublicMediaInfo } from './media-image'
import { withoutSampleNews } from './news-content'
import { publicCopy } from './public-copy'

// 私有草稿預覽（/preview）的網址參數與消息上下架判斷。
//
// - page：home｜admission｜visit（預約頁的個資說明）｜privacy（隱私權政策）｜curriculum（特色教學頁）｜about（關於常春藤頁）
//   ｜environment（常春藤環境頁，看校園探索的草稿）｜news（最新消息列表頁）
//   news 加 article=<id> 是那一則的單篇頁
// - viewport=mobile：在頁面中間放一個手機寬度的 iframe 載入同一個預覽
//   （iframe 內帶 embed=1，不再顯示工具列），看得到真正的手機斷行與裁切
// - date=YYYY-MM-DD：用哪一天判斷消息與活動的上架／下架日期，預設台北今天
// - live=1（搭配 embed=1）：後台內容編輯頁右側的即時預覽，見 utils/preview-live.ts

export type PreviewPage = 'home' | 'admission' | 'visit' | 'privacy' | 'curriculum' | 'about' | 'environment' | 'news'
export type PreviewViewport = 'desktop' | 'mobile'

type Query = Record<string, unknown>

/** 手機預覽的寬高（iPhone 14／15 的 CSS 像素）。 */
export const PREVIEW_MOBILE_WIDTH = 390
export const PREVIEW_MOBILE_HEIGHT = 844

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function previewPage(query: Query): PreviewPage {
  const page = text(query.page)
  return page === 'admission' || page === 'visit' || page === 'privacy' || page === 'curriculum' || page === 'about' || page === 'environment' || page === 'news' ? page : 'home'
}

export function previewViewport(query: Query): PreviewViewport {
  return text(query.viewport) === 'mobile' ? 'mobile' : 'desktop'
}

export function isPreviewEmbed(query: Query): boolean {
  return text(query.embed) === '1'
}

/** 後台內容編輯頁右側的即時預覽（iframe 帶 embed=1&live=1）：等後台用 postMessage 送還沒存的表單。 */
export function isLivePreview(query: Query): boolean {
  return isPreviewEmbed(query) && text(query.live) === '1'
}

/** 合法的 YYYY-MM-DD 才採用，其餘退回今天。 */
export function previewDate(query: Query, today: string): string {
  const value = text(query.date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return today
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? today : value
}

/**
 * 預覽裡的消息連結（/news、/news/<id>）改開同一份草稿的預覽（2027-01-01）：公開頁只讀已發布的內容，
 * 還沒發布的那一則是 404，最新消息關閉時還會跳回首頁。回傳換好的參數；不是消息連結回 null。
 */
export function previewNewsQuery(pathname: string, search: string, query: Query): Record<string, string | undefined> | null {
  const match = /^\/news(?:\/([^/]+))?\/?$/.exec(pathname)
  if (!match) return null
  const keep = Object.fromEntries(['date', 'viewport', 'embed', 'live'].map((key) => [key, text(query[key]) || undefined]))
  return { ...keep, page: 'news', article: match[1] ? decodeURIComponent(match[1]) : undefined, campus: new URLSearchParams(search).get('campus') ?? undefined }
}

/** 手機 iframe 的網址：同一個預覽（頁面、校區、日期），加 embed=1、拿掉 viewport。 */
export function previewFrameSrc(query: Query): string {
  const params = new URLSearchParams()
  for (const key of ['page', 'article', 'campus', 'date']) {
    const value = text(query[key])
    if (value) params.set(key, value)
  }
  params.set('embed', '1')
  return `/preview?${params.toString()}`
}

interface ScheduledEntry {
  title?: unknown
  show_from?: unknown
  show_until?: unknown
  [key: string]: unknown
}

export interface HiddenNewsEntry {
  type: 'article' | 'event'
  title: string
  reason: string
}

/** 與後端 content/schemas.py 的 is_scheduled_visible 相同：日期含當天。 */
export function scheduledVisible(entry: ScheduledEntry, date: string): boolean {
  const from = text(entry.show_from)
  const until = text(entry.show_until)
  if (from && date < from) return false
  if (until && date > until) return false
  return true
}

function hiddenReason(entry: ScheduledEntry, date: string): string {
  const from = text(entry.show_from)
  return from && date < from ? `${from} 才上架` : `${text(entry.show_until)} 已下架`
}

function splitEntries(entries: unknown, type: HiddenNewsEntry['type'], date: string, hidden: HiddenNewsEntry[]): ScheduledEntry[] {
  if (!Array.isArray(entries)) return []
  const visible: ScheduledEntry[] = []
  for (const raw of entries as ScheduledEntry[]) {
    if (scheduledVisible(raw, date)) {
      // 官網公開內容不帶上下架日期，預覽也一樣拿掉。
      const { show_from: _from, show_until: _until, ...rest } = raw
      visible.push(rest)
    } else {
      hidden.push({ type, title: text(raw.title) || '（未命名）', reason: hiddenReason(raw, date) })
    }
  }
  return visible
}

/**
 * 草稿的最新消息依預覽日期過濾，和官網公開時一樣：還沒到上架日、或已過
 * 下架日的消息與活動不顯示，另外回傳被藏起來的清單給預覽工具列標示。
 */
export function scheduleNewsDraft<T extends Record<string, unknown>>(payload: T, date: string): { payload: T; hidden: HiddenNewsEntry[] } {
  const hidden: HiddenNewsEntry[] = []
  const articles = splitEntries(payload.articles, 'article', date, hidden)
  const events = splitEntries(payload.events, 'event', date, hidden)
  return { payload: { ...payload, articles, events }, hidden }
}

/**
 * 預覽某一天的內容：全站消息與各校消息都依預覽日期過濾上下架，再疊到
 * fixture 上；另外回傳被藏起來的清單（各校的標上校區）。
 */
export function previewOverlay(content: SiteContent, overlay: ContentOverlay, date: string, media: MediaInfoMap = {}): { content: SiteContent; hiddenNews: HiddenNewsEntry[] } {
  const hiddenNews: HiddenNewsEntry[] = []
  const next: ContentOverlay = { ...overlay }
  if (overlay.home_news) {
    const scheduled = scheduleNewsDraft(overlay.home_news as unknown as Record<string, unknown>, date)
    next.home_news = scheduled.payload as never
    hiddenNews.push(...scheduled.hidden)
  }
  if (overlay.campus_news) {
    const names = Object.fromEntries(content.campuses.map((c) => [c.key, c.name]))
    next.campus_news = Object.fromEntries(Object.entries(overlay.campus_news).map(([key, payload]) => {
      const scheduled = scheduleNewsDraft(payload as unknown as Record<string, unknown>, date)
      hiddenNews.push(...scheduled.hidden.map((entry) => ({ ...entry, title: `${entry.title}（${names[key] ?? key}）` })))
      return [key, scheduled.payload as never]
    }))
  }
  // 和官網輸出同一條路（utils/published-content.ts）：沒有全站消息草稿時不沿用內建的示意消息，最後過一次
  // publicCopy（原型來源說明拿掉、原文一字不差的幾段換成正式站的說法）。原本少了這一步，預覽的頁尾多一行
  // 「官網設計提案…」、關於段與孩子的一天是舊句，和上線後不同（2026-11-12 QA M9）。
  const merged = applyContentOverlay(content, next, media)
  if (!next.home_news) merged.news = withoutSampleNews(merged.news)
  return { content: publicCopy(merged), hiddenNews }
}

/** 後台素材清單（/admin/media 的 MediaAssetOut）裡預覽需要的欄位。 */
export interface AdminMediaAsset {
  id: string
  kind: 'image' | 'video'
  status: string
  content_type: string
  width: number | null
  height: number | null
  alt_text: string | null
  crop_focus_x: number | null
  crop_focus_y: number | null
  /** id 是衍生檔記錄 id，前 12 碼（去掉連字號）就是公開 API 的 version */
  variants: (PublicMediaInfo['variants'][number] & { id?: string })[]
}

/**
 * 草稿預覽的素材資訊：後台素材清單換成跟公開 API 一樣的形狀（焦點 0–1 換成
 * 0–100），預覽的 srcset 與裁切才會跟發布後一致。
 */
export function previewMedia(assets: AdminMediaAsset[]): MediaInfoMap {
  const percent = (value: number | null) => (value == null ? null : Math.round(value * 10000) / 100)
  return Object.fromEntries(assets.filter((a) => a.status === 'ready').map((a) => [a.id, {
    id: a.id,
    kind: a.kind,
    content_type: a.content_type,
    width: a.width,
    height: a.height,
    alt_text: a.alt_text,
    focus_x: percent(a.crop_focus_x),
    focus_y: percent(a.crop_focus_y),
    variants: a.variants.map((v) => ({ kind: v.kind, width: v.width, height: v.height, ...(v.id ? { version: v.id.replace(/-/g, '').slice(0, 12) } : {}) }))
  }]))
}

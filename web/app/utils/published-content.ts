import { publicCopy } from './public-copy'
import type { SiteContent } from '../types/site-content'
import { applyContentOverlay, type ContentOverlay } from './content-overlay'
import type { MediaInfoMap } from './media-image'
import { withoutSampleNews } from './news-content'
import { newsEnabled } from './seo'

export interface LivePublicSite {
  schema_version: string
  release_id: string | null
  content: ContentOverlay
  /** 內容引用到的素材資訊（尺寸、衍生檔、預設焦點）；舊版 API 沒有 */
  media?: MediaInfoMap
}

export interface PublishedSite {
  schemaVersion: string
  releaseId: string
  content: SiteContent
}

export function publishedContent(fixture: SiteContent, live: LivePublicSite): PublishedSite {
  if (!live.release_id) throw new Error('尚無已發布內容')
  const content = applyContentOverlay(fixture, live.content, live.media ?? {})
  // 校區、頁尾連結與 sitemap 都使用同一 release 中已發布的 profile。
  content.campuses = content.campuses.filter((campus) => Boolean(live.content.campus_profile?.[campus.key]))
  content.isDemo = false
  // 後台沒發布全站消息時不沿用 fixture 的示意消息（withoutSampleNews）。後台明確發布、填了示意說明的
  // 全站消息照舊標示：那是園方在後台的選擇，後台欄位也是這樣寫的。
  if (!live.content.home_news) content.news = withoutSampleNews(content.news)
  // 後台關掉最新消息時，文章與活動不隨內容送出（2026-12-22）：每頁 HTML 都帶整份內容，原本關閉中的消息全文仍在
  // 每一頁原始碼裡（義華 4 則，壓縮後約 3KB），搜尋引擎與 AI 讀得到。重新打開後，下一次讀取就有。
  if (!newsEnabled(content.siteMeta)) content.news = { ...content.news, articles: [], events: [] }
  return { schemaVersion: live.schema_version, releaseId: live.release_id, content: publicCopy(content) }
}

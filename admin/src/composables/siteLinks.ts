import { CAMPUS_LABELS } from '../api/labels'
import type { NavLinkPayload, SiteLinkPayload, SocialLinkPayload, SocialPlatform } from '../api/types'

// 主選單、頁尾連結與分校地圖網址的前端檢查。規則和後端 content/schemas.py
// （_require_site_link、is_map_url）、官網 web/app/utils/site-links.ts 相同；
// 後端存檔時才是最後把關，這裡讓園方邊打邊看到哪裡不對。

export const PRIMARY_NAV_MAX = 8
/** 桌機頁首放得下的項目數；第 6 項起預約鈕會超出右緣（2026-12-23 量 901–1440 寬），編輯頁提醒但不擋。 */
export const PRIMARY_NAV_FIT = 5
export const FOOTER_LINKS_MAX = 12

// 官網內建的主選單與頁尾連結（web/server/data/site-fixture.json）。還沒在後台
// 設定過的版本沒有這兩個欄位，編輯頁先帶入這份，存檔後官網才改用後台的。
// __tests__/siteStructure.test.ts 會比對兩邊一致。
export const DEFAULT_PRIMARY_NAV: NavLinkPayload[] = [
  { label: '關於常春藤', label_en: 'About', href: '/about' },
  { label: '特色教學', label_en: 'Curriculum', href: '/curriculum' },
  { label: '常春藤環境', label_en: 'Environment', href: '/environment' },
  { label: '入學資訊', label_en: 'Admission', href: '/admission' },
  { label: '30 週年', label_en: 'Anniversary', href: '/anniversary' },
]

export const DEFAULT_FOOTER_LINKS: SiteLinkPayload[] = [
  { label: '關於常春藤', href: '/about' },
  { label: '五所校園', href: '/#campuses' },
  { label: '孩子的一天', href: '/#life' },
  { label: '預約參觀', href: '/visit' },
  { label: '最新消息', href: '/news' },
  { label: '入學資訊', href: '/admission' },
  { label: '常春藤環境', href: '/environment' },
  { label: '特色教學', href: '/curriculum' },
  { label: '30 週年', href: '/anniversary' },
]

// 機構社群（官網頁首選單面板的「機構社群」）：官網內建一個 Facebook 粉絲專頁。還沒在後台設定過
// （social_links 是 null）的版本顯示「沿用內建」，按「改成自訂」才帶入這份。
// __tests__/siteMetaSeo.test.ts 會比對 web/server/data/site-fixture.json 的 siteMeta.socialLinks。
export const DEFAULT_SOCIAL_LINKS: SocialLinkPayload[] = [
  { platform: 'facebook', label: '機構粉絲專頁', url: 'https://www.facebook.com/ivykid' },
]

/** 後端 SOCIAL_LINKS_MAX、SocialLinkPayload.url 的上限 */
export const SOCIAL_LINKS_MAX = 6
export const SOCIAL_URL_MAX = 300

export const SOCIAL_PLATFORMS: readonly { value: SocialPlatform; label: string; example: string }[] = [
  { value: 'facebook', label: 'Facebook', example: 'https://www.facebook.com/…' },
  { value: 'line', label: 'LINE', example: 'https://lin.ee/…' },
  { value: 'instagram', label: 'Instagram', example: 'https://www.instagram.com/…' },
  { value: 'youtube', label: 'YouTube', example: 'https://www.youtube.com/@…' },
]

// 後端 _INVISIBLE_RE 擋的字：控制字元、空白、軟連字號、零寬字元與方向標記、BOM。JS 的 \s 沒有全包到，
// 從聊天軟體複製的網址常夾著看不見的 U+200B／U+200E，這裡沒擋就要等存檔才被後端 422（2026-10-13）。
const URL_HIDDEN_CHARS = /[\u0000-\u0020\u007f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/
const HIDDEN_CHARS_MESSAGE = '網址裡有看不見的字元（常見於從聊天軟體複製），請刪掉重新輸入'

/**
 * https:// 之後、第一個 / ? # 之前（主機與埠號）有 @ 或 %：後端（urlsplit）一律不收，new URL() 卻會
 * 吞掉空的帳號（「https://@www.facebook.com」）、把 %xx 解碼成一般字，這裡要另外擋。
 */
function authorityHasUserinfoOrEscapes(value: string): boolean {
  const authority = value.slice('https://'.length).split(/[/?#]/, 1)[0] ?? ''
  return /[@%]/.test(authority)
}

/**
 * 社群網址有問題時回傳說明；沒問題回 null。規則同後端 SocialLinkPayload.url（和主選單的外部連結
 * 一樣）：只收 https、要有主機名稱、不含帳密與空白、埠號合法。後端存檔時才是最後把關。
 */
export function socialUrlError(url: string): string | null {
  const value = url.trim()
  if (!value) return '請填寫網址'
  if (value.length > SOCIAL_URL_MAX) return `網址最多 ${SOCIAL_URL_MAX} 字`
  if (!/^https:\/\//i.test(value)) return '網址要用 https:// 開頭'
  if (/[\s\\]/.test(value)) return '網址中間不能有空白'
  if (URL_HIDDEN_CHARS.test(value)) return HIDDEN_CHARS_MESSAGE
  try {
    const parsed = new URL(value)
    if (!parsed.username && !parsed.password && !authorityHasUserinfoOrEscapes(value) && parsed.hostname.includes('.')) return null
  } catch {
    // 落到下面的說明
  }
  return '請填寫完整的網址（不含帳號密碼），例如 https://www.facebook.com/…'
}

// 判斷重複用的鍵：網域大小寫與結尾斜線不算不同（同後端 _social_url_key）。
function socialUrlKey(url: string): string {
  try {
    const parsed = new URL(url.trim())
    return `${parsed.hostname}|${parsed.port}|${parsed.pathname.replace(/\/+$/, '')}|${parsed.search}|${parsed.hash}`
  } catch {
    return url.trim()
  }
}

/** 這一筆的網址和前面哪一筆重複；沒有重複回 -1。空白網址不算。 */
export function socialDuplicateIndex(links: readonly Pick<SocialLinkPayload, 'url'>[], index: number): number {
  const target = links[index]
  if (!target || !target.url.trim()) return -1
  const key = socialUrlKey(target.url)
  return links.findIndex((link, i) => i < index && link.url.trim() !== '' && socialUrlKey(link.url) === key)
}

const SITE_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/#?=&%]*$/

export function isExternalLink(href: string): boolean {
  return /^https:\/\//i.test(href.trim())
}

/** 連結有問題時回傳說明；沒問題回 null。 */
export function siteLinkError(href: string): string | null {
  const value = href.trim()
  if (!value) return '請填寫連結'
  if (SITE_PATH.test(value)) return null
  if (/^https:\/\//i.test(value) && URL_HIDDEN_CHARS.test(value) && !/[\s\\]/.test(value)) return HIDDEN_CHARS_MESSAGE
  if (/^https:\/\//i.test(value) && !/[\s\\]/.test(value)) {
    try {
      const url = new URL(value)
      if (!url.username && !url.password && !authorityHasUserinfoOrEscapes(value) && url.hostname.includes('.')) return null
    } catch {
      // 落到下面的說明
    }
  }
  return '連結要是站內路徑（/ 開頭，例如 /admission、/#about）或 https:// 開頭的外部網址'
}

// 官網常用頁面的中文名（web/app/pages 與首頁各區塊的錨點 id：about、life、
// campuses、latest-news）。連結欄下方用它說明這個路徑會開到哪一頁，看不懂
// 「/#life」的人也知道連到哪裡；對不到的路徑不顯示，不代表一定錯。
const SITE_PAGE_NAMES: Record<string, string> = {
  '/': '首頁',
  '/#about': '首頁・關於常春藤',
  '/#life': '首頁・孩子的一天',
  '/#campuses': '首頁・五所校園',
  '/#latest-news': '首頁・最新消息',
  '/about': '關於常春藤頁',
  '/curriculum': '特色教學頁',
  '/environment': '常春藤環境頁',
  '/admission': '入學資訊頁',
  '/visit': '預約參觀頁',
  '/news': '所有最新消息',
}

/** 站內路徑對應的官網頁面名稱，例如「/#life」→「首頁・孩子的一天」；對不到回 null。 */
export function sitePageName(href: string): string | null {
  const value = href.trim().replace(/(.)\/$/, '$1')
  if (SITE_PAGE_NAMES[value]) return SITE_PAGE_NAMES[value]
  const visit = /^\/visit\/([a-z]+)$/.exec(value)
  const name = visit ? CAMPUS_LABELS[visit[1]!] : undefined
  if (visit && name) return `預約參觀${name}校`
  return null
}

export function labelEnError(value: string): string | null {
  return /^[\x20-\x7e]*$/.test(value) ? null : '英文小字只能用英文字母、數字與基本標點'
}

const MAP_PATH_HOSTS = new Set(['www.google.com', 'google.com', 'www.google.com.tw', 'google.com.tw'])
const MAP_HOSTS = new Set(['maps.google.com', 'maps.google.com.tw'])

export function isMapUrl(value: string): boolean {
  const text = value.trim()
  if (!/^https:\/\//i.test(text) || /[\s\\]/.test(text)) return false
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return false
  }
  if (url.port || url.username || url.password) return false
  const host = url.hostname.toLowerCase()
  const path = url.pathname
  if (MAP_PATH_HOSTS.has(host)) return path === '/maps' || path.startsWith('/maps/')
  if (MAP_HOSTS.has(host)) return true
  if (host === 'maps.app.goo.gl') return path.length > 1
  if (host === 'goo.gl') return path.startsWith('/maps/') && path.length > '/maps/'.length
  return false
}

/** 地圖網址有問題時回傳說明；空白（用地址搜尋）與合格網址回 null。 */
export function mapUrlError(value: string): string | null {
  if (!value.trim() || isMapUrl(value)) return null
  return '只接受 Google 地圖的 https 網址（例如 https://maps.app.goo.gl/…），不接受內嵌程式碼或其他網站'
}

/** 沒填地圖網址時官網用的地址搜尋連結（給「測試開啟」用）。 */
export function addressSearchUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
}

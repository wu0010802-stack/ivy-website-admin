import type { ContactHours, NotFoundSummary } from '../../api/analyticsMore'
import { MIN_ENGAGEMENT_SAMPLES, SOURCE_LABELS, type EngagementSummary } from '../../api/engagement'
import { campusLabel } from '../../api/labels'
import { VITAL_LABELS, formatVital, vitalRating, type TrafficSummary, type TrafficVital } from '../../api/traffic'
import type { AnalyticsPlace } from './filters'
import { formatCount, splitLabel } from './format'

// 成效統計「總覽」的算法（2026-12-23）：開頭那一句、可以改善的地方、來源與各校。只有純函式，畫面在 OverviewPanel.vue。

// ---- 這段期間 ----

/**
 * 「近 28 天有…」；紀錄還不滿所選的天數時（近 90 天，但 11/13 才起算）改寫「11/13 以來有…」，
 * 不把 41 天的數字寫成 90 天的。since、until 是統計實際涵蓋的頭尾（YYYY-MM-DD）。
 */
export function periodPhrase({ days, since, until }: Pick<EngagementSummary, 'days' | 'since' | 'until'>): string {
  const covered = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / 86_400_000) + 1
  return covered < days ? `${since.slice(5).replace('-', '/')} 以來` : `近 ${days} 天`
}

// ---- 造訪變多還是變少 ----

export interface VisitTrend { subject: string; base: string; current: number; previous: number }

/**
 * 造訪和誰比：有完整的上一期就比上一期；沒有的話（紀錄只留 90 天，或起算日還不夠早）
 * 比到昨天為止的最近一週和前一週——今天還沒過完，不算進去。兩邊都不到 20 次不比。
 */
export function visitTrend(summary: Pick<EngagementSummary, 'days' | 'totals' | 'previous' | 'daily'>, today: string): VisitTrend | null {
  const { previous } = summary
  if (previous && previous.sessions >= MIN_ENGAGEMENT_SAMPLES) {
    return { subject: '造訪', base: `前 ${summary.days} 天`, current: summary.totals.sessions, previous: previous.sessions }
  }
  const complete = summary.daily.filter((item) => item.day < today)
  if (complete.length < 14) return null
  const sum = (rows: typeof complete) => rows.reduce((total, item) => total + item.sessions, 0)
  const current = sum(complete.slice(-7))
  const before = sum(complete.slice(-14, -7))
  return before >= MIN_ENGAGEMENT_SAMPLES ? { subject: '最近一週的造訪', base: '前一週', current, previous: before } : null
}

/** 差不到 5% 就寫「差不多」：一天多一兩個人就會動的幅度，不要寫得像有起色。 */
const SAME_WITHIN = 5
export function trendText({ subject, base, current, previous }: VisitTrend): string {
  const change = Math.round(((current - previous) / previous) * 100)
  if (Math.abs(change) < SAME_WITHIN) return `${subject}和${base}差不多`
  return `${subject}比${base}${change > 0 ? '多' : '少'} ${Math.abs(change)}%`
}

/** 官網實際送出的預約，看得到的校區合計；一校都看不到（沒有權限）是 null。 */
export function totalBookings(summary: Pick<EngagementSummary, 'campuses'>): number | null {
  const visible = summary.campuses.filter((row) => row.bookings !== null)
  return visible.length ? visible.reduce((sum, row) => sum + (row.bookings ?? 0), 0) : null
}

/** 「每 100 次造訪約 4 筆」：預約是案件、造訪是瀏覽器回報的次數，兩個單位不同，不寫成百分比。 */
export function bookingsPerHundred(bookings: number, sessions: number): string {
  if (!sessions || !bookings) return ''
  const rate = (bookings / sessions) * 100
  return rate < 1 ? '每 100 次造訪不到 1 筆' : `每 100 次造訪約 ${Math.round(rate)} 筆`
}

// ---- 從哪裡來 ----

export interface SourceRow { key: string; name: string; sessions: number; share: number | null; booked: number }
const SOURCE_LIMIT = 6

/** 造訪最多的幾個來源；其餘合成一列「其他 N 種」。沒有造訪的來源不列。 */
export function topSources(summary: Pick<EngagementSummary, 'sources' | 'totals'>): SourceRow[] {
  const total = summary.totals.sessions
  const share = (sessions: number) => (total ? sessions / total : null)
  const rows = summary.sources.filter((row) => row.sessions > 0).sort((a, b) => b.sessions - a.sessions)
  // 只多出一個就直接寫它的名字，不寫「其他 1 種」。
  const shown = rows.length > SOURCE_LIMIT + 1 ? rows.slice(0, SOURCE_LIMIT) : rows
  const rest = rows.slice(shown.length)
  const list = shown.map((row) => ({
    key: row.source, name: splitLabel(SOURCE_LABELS[row.source] ?? row.source).name, sessions: row.sessions, share: share(row.sessions), booked: row.booked_sessions,
  }))
  if (!rest.length) return list
  const sessions = rest.reduce((sum, row) => sum + row.sessions, 0)
  return [...list, { key: 'rest', name: `其他 ${rest.length} 種`, sessions, share: share(sessions), booked: rest.reduce((sum, row) => sum + row.booked_sessions, 0) }]
}

// ---- 各校 ----

export interface CampusRow {
  key: string
  label: string
  visits: number
  bookings: number | null
  /** 這段期間沒有人在這一校看到場次（連「目前沒有場次」都沒有）：預約方式是電話、LINE 或暫停，0 筆不是沒人要約。 */
  notOffered: boolean
  contacts: number | null
}
/** 進預約頁不到這麼多次時，看不出是沒開放還是剛好沒人看到，照寫 0。 */
const MIN_CAMPUS_VISITS = 5

/** 各校：進了預約頁幾次、官網預約幾筆、電話和 LINE 按了幾次。contact 讀不到時那一欄是 null。 */
export function campusRows(
  summary: Pick<EngagementSummary, 'campuses' | 'campus_destinations'>, contact: Pick<ContactHours, 'campuses'> | null,
): CampusRow[] {
  return summary.campuses.map((row) => {
    const slots = summary.campus_destinations.rows.find((item) => item.campus_key === row.campus_key)
    return {
      key: row.campus_key,
      label: `${campusLabel(row.campus_key)}校`,
      visits: row.visit_sessions,
      bookings: row.bookings,
      notOffered: row.bookings === 0 && row.visit_sessions >= MIN_CAMPUS_VISITS && slots !== undefined && slots.available + slots.empty === 0,
      contacts: contact ? contact.campuses.find((item) => item.campus_key === row.campus_key)?.clicks ?? 0 : null,
    }
  })
}

/** 按電話、LINE 有多少在上班時間以外；不到 20 次先不算。這是家長的習慣，不放進「可以改善的地方」（處理了也不會消失）。 */
export function afterHoursShare(contact: Pick<ContactHours, 'clicks' | 'office'> | null): number | null {
  return contact && contact.clicks >= MIN_ENGAGEMENT_SAMPLES ? (contact.clicks - contact.office) / contact.clicks : null
}

// 貼文帶來的造訪沒有活動代碼：看不出是哪一則有效。廣告有自己的成效表，不算在這裡。
const POST_SOURCES = ['facebook', 'instagram', 'line'] as const
const MIN_UNCODED = 30
/** 後端最多回 30 組活動代碼；滿了就算不出「沒有代碼」的有幾次。 */
const CAMPAIGN_LIMIT = 30

/** 社群帶來、分不出是哪一則貼文的造訪；次數不多，或一半以上都有代碼時是 null。 */
export function uncodedPosts({ sources, campaigns }: Pick<EngagementSummary, 'sources' | 'campaigns'>): { names: string; sessions: number; uncoded: number } | null {
  if (campaigns.length >= CAMPAIGN_LIMIT) return null
  const rows = POST_SOURCES.map((source) => {
    const sessions = sources.find((row) => row.source === source)?.sessions ?? 0
    const coded = campaigns.filter((row) => row.source === source).reduce((sum, row) => sum + row.sessions, 0)
    return { name: SOURCE_LABELS[source]!, sessions, uncoded: Math.max(0, sessions - coded) }
  }).filter((row) => row.uncoded > 0)
  const sessions = rows.reduce((sum, row) => sum + row.sessions, 0)
  const uncoded = rows.reduce((sum, row) => sum + row.uncoded, 0)
  return uncoded >= MIN_UNCODED && uncoded / sessions >= 0.5 ? { names: rows.map((row) => row.name).join('、'), sessions, uncoded } : null
}

// ---- 可以改善的地方 ----
// 只列「處理了就會消失」的事：補場次、修連結、加轉址、變快。家長的習慣（下班後才按電話）、經營上的選擇
// （某校不開線上預約）處理不完，放進來只會變成每次打開都在的雜訊。

export interface Improvement {
  key: 'no-slots' | 'dead-links' | 'speed'
  title: string
  advice: string
  /** 到哪裡看或處理：同一頁的某一張表（place），或後台別的頁面（path）。 */
  link: { label: string } & ({ place: AnalyticsPlace } | { path: string })
}

// 門檻抓寬：一兩次的事不列，天天都有東西要處理的清單沒有人會看。站內自己的壞連結例外，一次就是壞了。
const MIN_NO_SLOTS = 3
const MIN_OLD_LINKS = 10

function vitalTitle(vital: TrafficVital): string {
  const value = formatVital(vital.metric, vital.p75)
  if (vital.metric === 'LCP') return `手機上主畫面要 ${value}才出現`
  if (vital.metric === 'INP') return `手機上點了要等 ${value}才有反應`
  return `手機上的版面會跳動（${value}）`
}

/** 只看手機：來看的多半用手機，而且手機慢得多。量測太少的不算。不到良好的有好幾項時，先講最差的那一項。 */
function speedItem(vitals: readonly TrafficVital[]): { poor: boolean; item: Improvement } | null {
  const slow = vitals.filter((vital) => vital.device === 'mobile' && ['poor', 'needs_improvement'].includes(vitalRating(vital)))
  const worst = slow.find((vital) => vital.rating === 'poor') ?? slow[0]
  if (!worst) return null
  return {
    poor: worst.rating === 'poor',
    item: {
      key: 'speed',
      title: vitalTitle(worst),
      advice: `${VITAL_LABELS[worst.metric].hint.replace('：', '是 ')}${slow.length > 1 ? `；另外還有 ${slow.length - 1} 項也不到良好` : ''}。可以請協助維護官網的人看看。`,
      link: { label: '看網頁速度', place: { tab: 'site', target: 'speed-title' } },
    },
  }
}

/**
 * 不存在的網址：站內自己的連結壞了，一次就要修；外面的舊連結多到一定次數才提。
 * 兩種在同一張表裡看，同時有的時候合成一件講。
 */
function linkItem({ paths, totals }: Pick<NotFoundSummary, 'paths' | 'totals'>): { broken: boolean; item: Improvement } | null {
  const internal = totals.find((row) => row.ref === 'internal')?.hits ?? 0
  const outside = totals.filter((row) => row.ref !== 'crawler' && row.ref !== 'internal').reduce((sum, row) => sum + row.hits, 0)
  const old = outside >= MIN_OLD_LINKS
  if (!internal && !old) return null
  const inside = (row: NotFoundSummary['paths'][number]) => row.refs.find((item) => item.ref === 'internal')?.hits ?? 0
  const broken = paths.filter((row) => inside(row) > 0).sort((a, b) => inside(b) - inside(a))[0]
  const top = paths.map((row) => ({ path: row.path, hits: row.visitor_hits - inside(row) })).sort((a, b) => b.hits - a.hits)[0]
  const oldLinks = `多半是舊網站留下的連結${top?.hits ? `，最多的是 ${top.path}（${formatCount(top.hits)} 次）` : ''}`
  const where = broken ? `（${broken.path}）` : ''
  const link: Improvement['link'] = { label: '看是哪些網址', place: { tab: 'site', target: 'not-found-title' } }
  if (!internal) {
    return { broken: false, item: { key: 'dead-links', title: `訪客打開不存在的網址 ${formatCount(outside)} 次`, advice: `${oldLinks}。可以請協助維護官網的人轉到新的頁面。`, link } }
  }
  return {
    broken: true,
    item: {
      key: 'dead-links',
      title: `官網自己的連結有 ${formatCount(internal)} 次點到不存在的網頁`,
      advice: `站內有壞掉的連結${where}，請協助維護官網的人修正。${old ? `另外還有 ${formatCount(outside)} 次打開不存在的網址，${oldLinks}。` : ''}`,
      link,
    },
  }
}

export interface OverviewFacts {
  engagement: Pick<EngagementSummary, 'booking_form' | 'campus_destinations'>
  traffic: Pick<TrafficSummary, 'vitals'> | null
  notFound: Pick<NotFoundSummary, 'paths' | 'totals'> | null
}

/**
 * 從這段期間的數字找出園方可以動手的事，每一件都有數字、為什麼、到哪裡處理。
 * 順序是「多直接影響預約」：約不到、點不到、開很慢，再來才是可以更好的。
 */
export function improvements({ engagement, traffic, notFound }: OverviewFacts): Improvement[] {
  const found: Improvement[] = []

  // 家長想約卻沒有日期可選：最直接影響預約。
  const noSlots = engagement.booking_form.no_slots_sessions
  if (noSlots >= MIN_NO_SLOTS) {
    const campuses = engagement.campus_destinations.rows.filter((row) => row.empty > 0).sort((a, b) => b.empty - a.empty)
    const school = (key: string) => `${campusLabel(key)}校`
    const most = campuses[0]
    found.push({
      key: 'no-slots',
      title: campuses.length === 1
        ? `${school(most!.campus_key)}有 ${formatCount(noSlots)} 次造訪找不到可以約的場次`
        : `有 ${formatCount(noSlots)} 次造訪找不到可以約的場次${campuses.length ? `（${campuses.map((row) => `${school(row.campus_key)} ${formatCount(row.empty)}`).join('、')}）` : ''}`,
      advice: '家長想約，卻沒有日期可以選。看看現在還有沒有可以約的日期，不夠就加開。',
      link: { label: most ? `到${school(most.campus_key)}的參觀場次` : '到參觀場次', path: `/visit-calendar${most ? `?campus=${most.campus_key}` : ''}` },
    })
  }

  const links = notFound ? linkItem(notFound) : null
  const speed = speedItem(traffic?.vitals ?? [])
  if (links?.broken) found.push(links.item)
  if (speed?.poor) found.push(speed.item)
  if (links && !links.broken) found.push(links.item)
  if (speed && !speed.poor) found.push(speed.item)
  return found
}

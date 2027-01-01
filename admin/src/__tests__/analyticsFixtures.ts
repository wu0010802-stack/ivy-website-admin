import type { ContactHours, CrawlerSummary, NotFoundSummary } from '../api/analyticsMore'
import type { EngagementSummary } from '../api/engagement'
import type { TrafficSummary, TrafficVital } from '../api/traffic'

// 成效統計總覽、網站狀況與匯出的測試資料：數字小、彼此對得起來（200 次造訪、70 次進預約頁、8 筆線上預約）。

const day = (offset: number) => new Date(Date.UTC(2026, 11, 23 - offset)).toISOString().slice(0, 10)

/** 28 天，最後一天是 2026-12-23；前 20 天每天 5 次、到昨天為止的 7 天每天 13 次、今天 9 次，合計 200。 */
export const DAILY = Array.from({ length: 28 }, (_, index) => {
  const offset = 27 - index
  return { day: day(offset), visits: 20, sessions: offset === 0 ? 9 : offset <= 7 ? 13 : 5, bookings: offset % 4 === 0 ? 1 : 0 }
}) as EngagementSummary['daily']

export function engagementSummary(over: Partial<EngagementSummary> = {}): EngagementSummary {
  return {
    days: 28, since: '2026-11-26', until: '2026-12-23', as_of: '2026-12-23T04:05:00Z', device: null,
    totals: { visits: 480, sessions: 200, booked_sessions: 7, booked_rate: 0.035, median_active_ms: 42_000, median_session_ms: 95_000, pages_per_session: 2.4, mobile_sessions: 150 },
    previous: null,
    daily: DAILY,
    cohorts: [], stories: [], classes: [], hours: [], pages: [], sections: [], actions: [], news: [], conversion: [], campus_prefs: [],
    campaigns: [{ campaign: 'open-day', source: 'facebook', sessions: 25, booked_sessions: 1, booked_rate: 0.04, phone_sessions: 0, line_sessions: 0 }],
    booking_form: { sessions: 70, no_slots_sessions: 0, invalid_sessions: 0, steps: [] },
    journey: { sessions: 0, entries: [], exits: [], paths: [] },
    campus_destinations: {
      tracked_visits: 70, first_day: '2026-11-26',
      rows: [
        { campus_key: 'yihua', available: 40, empty: 0, phone: 3, line: 4, booked: 5, contact_after_empty: 0 },
        { campus_key: 'international', available: 0, empty: 0, phone: 2, line: 1, booked: 0, contact_after_empty: 0 },
        { campus_key: 'renwu', available: 2, empty: 0, phone: 1, line: 0, booked: 0, contact_after_empty: 0 },
      ],
    },
    browser: { browsers: 0, booked_browsers: 0, booked_rate: null, multi_visit_browsers: 0, first_day: null, visits_before_booking: [], sources: [], conversion: [] },
    campuses: [
      { campus_key: 'yihua', tab_visits: 12, map_visits: 5, visit_sessions: 50, bookings: 8 },
      { campus_key: 'international', tab_visits: 3, map_visits: 0, visit_sessions: 12, bookings: 0 },
      { campus_key: 'renwu', tab_visits: 2, map_visits: 0, visit_sessions: 8, bookings: 0 },
    ],
    sources: [
      { source: 'search', sessions: 60, booked_sessions: 3, booked_rate: 0.05, phone_sessions: 0, line_sessions: 0 },
      { source: 'direct', sessions: 100, booked_sessions: 4, booked_rate: 0.04, phone_sessions: 0, line_sessions: 0 },
      { source: 'facebook', sessions: 40, booked_sessions: 0, booked_rate: 0, phone_sessions: 0, line_sessions: 0 },
    ],
    ...over,
  }
}

export const vital = (metric: TrafficVital['metric'], device: TrafficVital['device'], p75: number, samples: number, rating: TrafficVital['rating'] = 'good'): TrafficVital =>
  ({ metric, device, p75, samples, rating })

export function trafficSummary(over: Partial<TrafficSummary> = {}): TrafficSummary {
  return {
    days: 28, since: '2026-11-26', until: '2026-12-23', as_of: '2026-12-23T04:05:00Z', device: null, total_views: 1234,
    daily: DAILY.map((item) => ({ day: item.day, views: item.sessions * 3 })),
    pages: [{ page: 'home', campus_key: null, views: 800 }],
    devices: { mobile: 900, desktop: 334 },
    vitals: [vital('LCP', 'mobile', 2100, 300), vital('INP', 'mobile', 150, 300), vital('CLS', 'mobile', 0.02, 300)],
    ...over,
  }
}

export function notFoundSummary(over: Partial<NotFoundSummary> = {}): NotFoundSummary {
  return { days: 28, since: '2026-11-26', until: '2026-12-23', as_of: '2026-12-23T04:05:00Z', paths_total: 0, probe_hits: 0, probe_paths: 0, totals: [], paths: [], ...over }
}

export function contactHours(over: Partial<ContactHours> = {}): ContactHours {
  return {
    days: 28, since: '2026-11-26', until: '2026-12-23', as_of: '2026-12-23T04:05:00Z', clicks: 40, office: 10,
    office_hours: { weekdays: [1, 5], hours: [8, 18] },
    channels: [{ channel: 'phone', clicks: 25, office: 6 }, { channel: 'line', clicks: 15, office: 4 }],
    campuses: [{ campus_key: 'yihua', phone: 20, line: 10, clicks: 30, office: 8 }, { campus_key: 'international', phone: 5, line: 5, clicks: 10, office: 2 }],
    cells: [],
    ...over,
  }
}

export function crawlerSummary(over: Partial<CrawlerSummary> = {}): CrawlerSummary {
  return { days: 28, since: '2026-11-26', until: '2026-12-23', as_of: '2026-12-23T04:05:00Z', hits: 762, groups: [], ...over }
}

/** 每一支 API 回哪一份：/admin/analytics/<名稱>?days=N；沒列的回 null。 */
export type AnalyticsReplies = Partial<Record<'engagement' | 'traffic' | 'not-found' | 'contact-hours' | 'crawlers', (days: number) => unknown>>
export function analyticsReply(replies: AnalyticsReplies = {}) {
  const all: Required<AnalyticsReplies> = {
    engagement: (days) => engagementSummary({ days }),
    traffic: (days) => trafficSummary({ days }),
    'not-found': (days) => notFoundSummary({ days }),
    'contact-hours': (days) => contactHours({ days }),
    crawlers: (days) => crawlerSummary({ days }),
    ...replies,
  }
  return (path: string): Promise<never> => {
    const url = new URL(path, 'http://localhost')
    const reply = all[url.pathname.split('/').pop() as keyof AnalyticsReplies]
    // 回傳 Error 代表那一支讀不到。
    const result = reply?.(Number(url.searchParams.get('days'))) ?? null
    return (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)) as Promise<never>
  }
}

// 近 30 天（2026-12-23）：招生進度的「參觀」「收到預繳」「完成註冊」點過來，訪視明細就是那幾位
// （後端 facts.recent_condition，天數與補登的算法都在那裡）。
export const RECENT_EVENTS = ['visits', 'deposits', 'enrollments'] as const
export type RecentEvent = (typeof RECENT_EVENTS)[number]

export const RECENT_LABELS: Record<RecentEvent, string> = {
  visits: '近 30 天參觀',
  deposits: '近 30 天收到預繳',
  enrollments: '近 30 天完成註冊',
}

/** 篩選中時清單上方那一句。 */
export const RECENT_NOTICES: Record<RecentEvent, string> = {
  visits: '只看近 30 天來參觀的孩子。',
  deposits: '只看近 30 天標記預繳的孩子，不管什麼時候來參觀；之後退出的也在內。',
  enrollments: '只看近 30 天註冊的孩子，不管什麼時候來參觀；之後退出的也在內。',
}

export function isRecentEvent(value: unknown): value is RecentEvent {
  return (RECENT_EVENTS as readonly unknown[]).includes(value)
}

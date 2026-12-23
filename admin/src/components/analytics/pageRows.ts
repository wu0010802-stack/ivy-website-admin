import { engagementPageLabel, type EngagementSummary } from '../../api/engagement'
import type { TrafficSummary } from '../../api/traffic'

/**
 * 「各頁」的一列（2026-12-23）：瀏覽次數（網頁一打開就記）和停留、離開、捲動（離開時才回報）原本是兩張表，
 * 同一頁在「瀏覽與速度」寫 1,471、在「看了什麼」寫 1,035，看不出該信哪一個。現在合成一張，次數只有一個。
 */
export interface PageRow {
  key: string
  label: string
  /** 網頁被打開幾次；讀不到瀏覽次數時用離開時有回報的次數代替。 */
  views: number
  /** 離開時有回報的瀏覽，和上一期比用它算（兩期同一個來源、算到同一個時刻）。 */
  visits: number
  previousVisits: number | null
  activeMs: number | null
  bounceRate: number | null
  scrollPct: number | null
}

export function pageRows(engagement: EngagementSummary['pages'], traffic: TrafficSummary['pages'] | null): PageRow[] {
  const id = (row: { page: string; campus_key: string | null }) => `${row.page}-${row.campus_key ?? ''}`
  const views = new Map((traffic ?? []).map((row) => [id(row), row.views]))
  const rows: PageRow[] = engagement.map((row) => ({
    key: id(row),
    label: engagementPageLabel(row.page, row.campus_key),
    views: traffic ? views.get(id(row)) ?? row.visits : row.visits,
    visits: row.visits,
    previousVisits: row.previous_visits,
    activeMs: row.median_active_ms,
    bounceRate: row.bounce_rate,
    scrollPct: row.median_scroll_pct,
  }))
  // 有人打開、但沒有一次在離開時回報的頁：次數照列，其他寫「—」。
  const known = new Set(rows.map((row) => row.key))
  for (const row of traffic ?? []) {
    if (known.has(id(row))) continue
    rows.push({ key: id(row), label: engagementPageLabel(row.page, row.campus_key), views: row.views, visits: 0, previousVisits: null, activeMs: null, bounceRate: null, scrollPct: null })
  }
  return rows.sort((a, b) => b.views - a.views || a.label.localeCompare(b.label, 'zh-Hant'))
}

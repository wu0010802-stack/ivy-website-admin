import type { Campus } from '../types/site-content'

// 「五所校園」「義華、明華…五校」這類數字與校名（2026-12-24）：後台停用一校後，寫死的「五」會和同一頁列出的校區對不上，
// 改由目前公開的校區算。五校都啟用時和原本寫死的文字一字不差。
const WORDS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
// 句子裡的校名固定照創校順序排，不跟後台首頁的五校順序走
const FOUNDED = ['yihua', 'minghua', 'chongde', 'international', 'renwu']

/** 一到十寫中文數字，其他用阿拉伯數字。 */
export const countWord = (count: number): string => WORDS[count] || String(count)

/** 校名去掉結尾的「校」（義華、明華…），照創校順序。 */
export function campusShortNames(campuses: readonly Pick<Campus, 'key' | 'name'>[]): string[] {
  const rank = (key: string) => (FOUNDED.includes(key) ? FOUNDED.indexOf(key) : FOUNDED.length)
  return [...campuses].sort((a, b) => rank(a.key) - rank(b.key)).map((campus) => (campus.name ?? '').replace(/校$/, ''))
}

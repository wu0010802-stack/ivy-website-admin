// 即時預覽的「改哪格亮哪格」（2026-10-06 方向 D）：比較上一次送出的表單與這一次，找出改到的
// 最外層欄位，以及裡面改到的那段文字（清單、物件往裡找）。預覽頁拿這段文字找位置框起來。

/** 送給預覽頁找位置的文字最多幾個字（以碼點算；官網收到後最多留 80）。 */
export const PROBE_LENGTH = 40
const MAX_DEPTH = 6

export interface LastEdit {
  /** 改到的最外層欄位 */
  key: string
  /** 改到的那段文字；換照片、調焦點時是那一項的名稱；都沒有（數字、整塊只有一張照片）時是 null */
  text: string | null
}

const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key)

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// 直接存素材 id 字串的欄位（消息封面與內文圖片、校園探索場景）；其他版位是 { media_id, focus_x, focus_y }。
const MEDIA_ID_KEYS = new Set(['image', 'video'])

/** 這個欄位選了哪個素材、焦點在哪；不是素材欄位或沒選時是空字串。 */
function mediaValue(key: string, value: unknown): string {
  if (typeof value === 'string') return MEDIA_ID_KEYS.has(key) ? value : ''
  return value !== null && typeof value === 'object' && 'media_id' in value ? JSON.stringify(value) : ''
}

/** 這一項在官網上看得到的名稱 */
function itemName(item: object): string | null {
  const { title, label, name } = item as Record<string, unknown>
  for (const value of [title, label, name]) if (typeof value === 'string' && value.trim()) return value
  return null
}

/** 頂層的 care_photo 找 care_title、hero_back_photo 找 hero_title；沒有前綴的（photo、cover）那一塊只有一張，預覽框整塊就好。 */
function sectionTitle(form: Record<string, unknown>, key: string): string | null {
  const parts = key.split('_')
  while (parts.length > 1) {
    parts.pop()
    const title = form[`${parts.join('_')}_title`]
    if (typeof title === 'string' && title.trim()) return title
  }
  return null
}

// 素材 id 不會出現在官網畫面上：換照片、調焦點時改送名稱。圖片說明會跟著照片一起換，所以先看照片有沒有動；
// 自己那一層沒有名稱（消息內文的圖片）就由外面那一層補（MEDIA）。
const MEDIA = Symbol('media')

function changedText(before: unknown, after: unknown, depth: number): string | typeof MEDIA | null {
  if (typeof after === 'string') return after
  if (depth >= MAX_DEPTH || after === null || typeof after !== 'object') return null
  const previous = before !== null && typeof before === 'object' ? (before as Record<string, unknown>) : {}
  const entries: [string, unknown][] = Array.isArray(after) ? after.map((value, index) => [String(index), value]) : Object.entries(after)
  if (entries.some(([key, value]) => mediaValue(key, previous[key]) !== mediaValue(key, value))) return itemName(after) ?? MEDIA
  for (const [key, value] of entries) {
    if (same(previous[key], value)) continue
    const text = changedText(previous[key], value, depth + 1)
    if (text === MEDIA) return itemName(after) ?? MEDIA
    if (text === null) continue
    // 清單裡有同名的（特色教學有兩件「畫布上的人」）：名稱分不出是哪一件，預覽只會框到前面那一件，不送。
    return Array.isArray(after) && after.filter((item) => item && typeof item === 'object' && itemName(item) === text).length > 1 ? null : text
  }
  return null
}

export function lastEdit(before: Record<string, unknown> | null, after: Record<string, unknown>): LastEdit | null {
  if (!before) return null
  const media = Object.keys(after).find((key) => mediaValue(key, before[key]) !== mediaValue(key, after[key]))
  if (media) return { key: media, text: sectionTitle(after, media) }
  for (const key of Object.keys(after)) {
    if (same(before[key], after[key])) continue
    const text = changedText(before[key], after[key], 1)
    return { key, text: text === MEDIA ? null : text }
  }
  for (const key of Object.keys(before)) {
    if (!hasOwn(after, key)) return { key, text: null }
  }
  return null
}

/** 這一欄只動了照片的裁切焦點：沒換照片、也沒改字。 */
export function onlyFocusMoved(before: unknown, after: unknown): boolean {
  const rest = (value: unknown) => JSON.stringify(value, (key, item) => (key === 'focus_x' || key === 'focus_y' ? undefined : item))
  return rest(before) === rest(after)
}

/**
 * 送給預覽頁的文字：每一行壓掉多餘空白、拿掉空行，換行留著（官網先用整段找，找不到再用第一行），最多 PROBE_LENGTH 個字
 * （以碼點算，不把 emoji 切成半個）。沒有任何一行滿兩個字就不送。
 */
export function probeText(text: string): string | null {
  const lines = text
    .split('\n')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (!lines.some((line) => line.length >= 2)) return null
  // 先限在最多佔的 UTF-16 單位數，免得為很長的字串配大陣列。
  return Array.from(lines.join('\n').slice(0, PROBE_LENGTH * 2)).slice(0, PROBE_LENGTH).join('')
}

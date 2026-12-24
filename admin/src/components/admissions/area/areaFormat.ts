import { NO_VALUE, formatRate } from '../../../admissions/statsFormat'
import type {
  AdmissionsArea, AreaBabycare, AreaBabycareItem, AreaChange, AreaEnrolled, AreaOpportunity, AreaOpportunityMissing, AreaOpportunityRow, AreaPresale,
  AreaPresaleItem, AreaTrackingSince, AreaTrends, AreaTrendsSchool, AreaTrendsVillage, EnrolledGrade, KidsLevel,
  OpportunitySignal, VillageBoundaries, VisitGeo,
} from '../../../api/types'

// 區域分析的顯示格式與地圖用的小工具（2026-10-08 規格 9）。

export type RadiusKm = 1 | 3 | 6
export const RADIUS_OPTIONS: readonly RadiusKm[] = [1, 3, 6]

/** 里的鍵：後端 villages 列（district＋village）與里界屬性（TOWNNAME＋VILLNAME）用同一個。 */
export const villageKey = (district: string, village: string): string => `${district}/${village}`

/** 南西角、東北角（[緯度, 經度]），Leaflet fitBounds 直接吃。 */
export type LatLngBox = [[number, number], [number, number]]

/**
 * 某個行政區所有里的外框；里界檔裡沒有這個區（或沒給區）回 null。本校沒有座標時地圖先框住校址
 * 所在的區，不退到整個高雄（含山區，一打開是半個南台灣）。GeoJSON 座標是 [經度, 緯度]，
 * Polygon 與 MultiPolygon 巢狀層數不同，遞迴找到數字對為止。
 */
export function districtBounds(boundaries: VillageBoundaries, district: string | null | undefined): LatLngBox | null {
  if (!district) return null
  let south = Infinity
  let west = Infinity
  let north = -Infinity
  let east = -Infinity
  const visit = (node: unknown): void => {
    if (!Array.isArray(node)) return
    const [lng, lat] = node
    if (typeof lng === 'number' && typeof lat === 'number') {
      south = Math.min(south, lat)
      north = Math.max(north, lat)
      west = Math.min(west, lng)
      east = Math.max(east, lng)
      return
    }
    node.forEach(visit)
  }
  for (const feature of boundaries.features) {
    if (feature.properties.TOWNNAME === district) visit(feature.geometry.coordinates)
  }
  return south === Infinity ? null : [[south, west], [north, east]]
}

/** 里界著色 5 級：0 筆是 0 級（不上色），其餘依該範圍參觀人數最多的那一里等分。 */
export function levelOf(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0
  return Math.min(5, Math.max(1, Math.ceil((count / max) * 5)))
}

/** 圖例：每一級涵蓋的人數（整數）；沒有整數落在裡面的級數不列。和 levelOf 同一個切法。 */
export function legendRanges(max: number): { level: number; label: string }[] {
  const ranges: { level: number; label: string }[] = []
  for (let level = 1; level <= 5; level++) {
    const low = Math.floor(((level - 1) * max) / 5) + 1
    const high = Math.floor((level * max) / 5)
    if (low > high) continue
    ranges.push({ level, label: low === high ? `${low}` : `${low}–${high}` })
  }
  return ranges
}

export const KIND_ORDER = ['public', 'nonprofit', 'quasi_public', 'private'] as const
export const KIND_LABELS: Record<string, string> = { public: '公立', nonprofit: '非營利', quasi_public: '準公共', private: '私立' }
export const kindLabel = (kind: string): string => KIND_LABELS[kind] ?? kind

export const BAND_LABELS: Record<string, string> = {
  '0-1': '1 公里內', '1-3': '1–3 公里', '3-6': '3–6 公里', '6+': '6 公里以上', none: '無距離',
}
export const bandLabel = (band: string): string => BAND_LABELS[band] ?? band

// 單筆訪視的比對原因五種都會出現（VisitGeoOut.unlocated_reason）；區域分析合計的原因清單只有
// 外縣市、查無門牌、里有歧義三種（沒填地址、已匿名化各有自己的筆數）。
export const REASON_LABELS: Record<string, string> = {
  no_address: '沒填地址',
  outside_kaohsiung: '非高雄市地址',
  no_doorplate: '查無門牌',
  ambiguous_village: '里有歧義',
  anonymized: '已匿名化',
}
export const reasonLabel = (reason: string): string => REASON_LABELS[reason] ?? reason

const CAMPUS_NOT_LOCATED = new Map([
  ['no_address', '找不到本校地址'],
  ['pending', '門牌資料尚未匯入'],
  ['no_doorplate', '本校地址比對不到門牌'],
])
/** 本校沒有座標時的原因（AreaCampus.locate_error）；不認得的值回 undefined，由呼叫端用自己的兜底句。 */
export const campusNotLocatedReason = (locateError: string | null): string | undefined =>
  locateError === null ? undefined : CAMPUS_NOT_LOCATED.get(locateError)

/** 本校沒有座標時，招生機會、里的變化、里卡片共用的一句。 */
export function campusUnlocatedNote(locateError: string | null): string {
  const reason = campusNotLocatedReason(locateError)
  return `本校位置未標示${reason ? `（${reason}）` : ''}，算不出附近有哪些里。`
}

/** 門牌資料版本「115-10」→「115 年 10 月」；其他寫法（手動匯入的版本名）照原文。 */
export function doorplateVersionLabel(version: string): string {
  const match = /^(\d{3})-(\d{2})$/.exec(version)
  return match ? `${match[1]} 年 ${Number(match[2])} 月` : version
}

const dayFormatter = new Intl.DateTimeFormat('en-CA', { month: '2-digit', day: '2-digit', timeZone: 'Asia/Taipei' })
/** ISO 時間 → 台北日期「10/08」（資料更新日用）。不是 utils/visitSchedule 的 shortDay（附週幾）或 admissions/followUp 的 shortDay。 */
export function taipeiMonthDay(value: string | null | undefined): string {
  if (!value) return NO_VALUE
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return NO_VALUE
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map((part) => [part.type, part.value]))
  return `${parts.month}/${parts.day}`
}

/**
 * 距離顯示規則：四捨五入到整數公尺後不滿 1000 m 就寫「999 m」；到 1000 m 起改寫一位小數的公里「1.0 km」。
 * 先取整再判斷單位：999.6 m 取整成 1000 m，直接走公里，不會出現「1000 m」。以前取整到 10 m，
 * 995–999 m 會被進位成「1000 m」，同一頁又有「1.0 km」，單位對不上。
 */
export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined) return NO_VALUE
  const rounded = Math.round(meters)
  if (rounded < 1000) return `${rounded} m`
  return `${(meters / 1000).toFixed(1)} km`
}

/** 園所名稱去掉「高雄市私立／高雄市立／高雄市」前綴，清單一行放得下。 */
export function shortName(name: string): string {
  return name.replace(/^高雄市(?:私立|市立|立)?/, '') || name
}

const VILLAGE_LEVELS = new Set(['exact', 'nearby', 'street'])

/**
 * 訪視明細展開列「區域」那一行（規格 9.6）。回空字串＝該行不列：沒填地址、已匿名化，以及沒有
 * 比對紀錄（geo 為 null 的舊資料；有填地址的由呼叫端寫「待比對」，見 RecordsTab）。
 * 到里：「行政區＋里」，有距離再加「・距本校 ○ km」；
 * 只到區：「行政區（只到區）」，里有歧義時寫原因；比對還沒跑寫「待比對」；
 * 其餘未定位：外縣市寫「非高雄市地址」，其他寫「未定位：查無門牌」。
 */
export function visitGeoText(geo: VisitGeo | null | undefined, district: string | null | undefined): string {
  if (!geo) return ''
  if (VILLAGE_LEVELS.has(geo.match_level) && geo.village) {
    const distance = geo.distance_m === null || geo.distance_m === undefined ? '' : `・距本校 ${formatDistance(geo.distance_m)}`
    return `${district ?? ''}${geo.village}${distance}`
  }
  if (geo.match_level === 'pending') return '待比對'
  if (geo.match_level === 'district') {
    if (!district) return ''
    if (geo.unlocated_reason === 'ambiguous_village') return `${district}（里有歧義）`
    if (geo.unlocated_reason === 'anonymized') return ''
    return `${district}（只到區）`
  }
  if (geo.unlocated_reason === 'no_address' || geo.unlocated_reason === 'anonymized') return ''
  if (geo.unlocated_reason === 'outside_kaohsiung') return '非高雄市地址'
  return '未定位：查無門牌'
}

// ---- 招生機會（2026-10-13 規格 7）----

// 地圖模式（2026-10-16 工作台）：定義移到 admissions/areaView.ts（網址參數也用它），這裡轉出讓既有 import 不用改。
export { MAP_MODES, type MapMode } from '../../../admissions/areaView'

// 地圖與右欄在某個模式沒有東西可畫、可排時的一句（AreaMap 的圖例與右欄標題區共用，字不改）。
export const NO_CHILDREN_DATA_TEXT = '半徑內的里沒有 2–5 歲孩子的資料。'
export const NO_NEW_HOMES_TEXT = '半徑內近 4 季沒有新屋交屋。'
export const NO_PRESALE_TEXT = '半徑內沒有在建的預售建案。'
export const NO_LOCATED_VISITS_TEXT = '這個範圍還沒有定位到里的參觀。'

/** 人口月份「115-09」→「115 年 9 月」，和門牌月份同一個寫法。 */
export const populationVersionLabel = doorplateVersionLabel

/** 人數加千分位：「12,883」。 */
export const formatCount = (value: number): string => value.toLocaleString('zh-TW')

/** 照附近應有：「約 6 位」；沒有附近平均（null）寫「—」。不到 1 位的不四捨五入成「約 1 位」：旁邊的判讀正是因為不到 1 位
 *  才寫「應來的人太少」（後端用沒捨入的數字判斷，0.96 傳過來是 1.0，所以也看 signal）。 */
export function expectedText(expected: number | null | undefined, signal?: OpportunitySignal | null): string {
  if (expected === null || expected === undefined) return NO_VALUE
  return expected < 1 || signal === 'few_children' ? '不到 1 位' : `約 ${formatCount(Math.round(expected))} 位`
}

/** 判讀（表格、地圖彈出框共用）。明顯偏少寫少了幾位（至少 1 位：偏少一定少了東西，不寫「少了約 0 位」）。 */
export function signalText(row: Pick<AreaOpportunityRow, 'signal' | 'shortfall'>): string {
  switch (row.signal) {
    case 'below':
      return `少了約 ${formatCount(Math.max(1, Math.round(row.shortfall ?? 0)))} 位`
    case 'above':
      return '比附近多'
    case 'typical':
      return '差不多'
    case 'few_children':
      // 不寫「孩子少」：條件是照附近的參觀率換算不到 1 位，孩子不少、但附近本來就很少人來的里也是（2026-12-23 使用者裁定）。
      return '應來的人太少，看不出來'
    default:
      return '還不判斷'
  }
}

/** 地圖上招生機會的色階：明顯偏少、比附近多、差不多各一色；應來的人太少與不判斷不上色（none）。 */
export function signalTone(signal: OpportunitySignal): 'chance' | 'strong' | 'typical' | 'none' {
  if (signal === 'below') return 'chance'
  if (signal === 'above') return 'strong'
  return signal === 'typical' ? 'typical' : 'none'
}

/** 招生機會用不了的原因（地圖切換停用、區塊空狀態共用）；可以用回 null。 */
export function opportunityUnavailable(data: AreaOpportunity): string | null {
  if (data.population.version === null) return '各里人口資料尚未匯入；匯入後就能看哪些里孩子多、參觀少。'
  if (data.campus.lat === null || data.campus.lng === null) return campusUnlocatedNote(data.campus.locate_error)
  return null
}

/** 半徑內但人口表沒有的里（總結的 note 用）：列前 3 個里名，其餘寫「等 N 個里」；沒有就空字串。 */
function missingPopulationNote(villages: readonly AreaOpportunityMissing[]): string {
  if (!villages.length) return ''
  const names = villages.slice(0, 3).map((item) => `${item.district}${item.village}`).join('、')
  const where = villages.length > 3 ? `${names}等 ${villages.length} 個里` : names
  const visit = villages.reduce((sum, item) => sum + item.visit, 0)
  return `${where}沒有人口資料，${visit ? `孩子數與其中的 ${formatCount(visit)} 位參觀都沒算進去。` : '孩子數沒算進去。'}`
}

/** 附近參觀不到門檻（後端 baseline.judged 為 false）時的判讀句；招生機會總結與里卡片、模式停用原因共用同一句。 */
export const NOT_JUDGED_NOTE = '附近參觀還不到 10 位，先不判斷哪些里偏少。'

/**
 * 招生機會的總結（規格 7.3）：第一句是半徑內的合計，第二句是判讀；note 是不算在內的人數（都是 0 就空字串），
 * 之後接半徑內但人口表沒有的里（它們不是半徑外，要另外交代）。沒填地址的參觀和其他沒對到里的分開寫。
 * 有參觀、但參觀率四捨五入到 0.0%（1 位 ÷ 9,788 位）寫「不到 0.1%」，不寫成 0.0%。
 * 沒有合計（人口未匯入、本校沒座標）回 null，由呼叫端寫 opportunityUnavailable 的原因。
 */
export function opportunitySummary(data: AreaOpportunity): { lead: string; verdict: string; note: string } | null {
  const { baseline, radius_km: radius } = data
  if (!baseline) return null
  const rate = baseline.visit > 0 && baseline.rate === 0 ? '參觀率不到 0.1%' : `參觀率 ${formatRate(baseline.rate)}`
  const lead =
    `本校 ${radius} 公里內 ${formatCount(baseline.villages)} 個里，2–5 歲孩子 ${formatCount(baseline.children)} 位，` +
    `參觀 ${formatCount(baseline.visit)} 位（${rate}）。`
  const below = data.villages.filter((row) => row.signal === 'below')
  const missing = Math.round(below.reduce((sum, row) => sum + (row.shortfall ?? 0), 0))
  const verdict = !baseline.judged
    ? NOT_JUDGED_NOTE
    : below.length
      ? `明顯偏少的里 ${below.length} 個，照附近的參觀率合計少了約 ${formatCount(Math.max(1, missing))} 位。`
      : '沒有明顯偏少的里。'
  const unmatched = data.unplaced_visit - data.no_address_visit
  const parts = [
    data.outside_visit ? `${formatCount(data.outside_visit)} 位來自 ${radius} 公里外` : '',
    data.no_address_visit ? `${formatCount(data.no_address_visit)} 位沒填地址` : '',
    unmatched > 0 ? `${formatCount(unmatched)} 位沒對到里` : '',
  ].filter(Boolean)
  const excluded = parts.length ? `另有 ${parts.join('、')}，不算在內。` : ''
  return { lead, verdict, note: excluded + missingPopulationNote(data.no_population_villages) }
}

// ---- 托嬰與園所異動（2026-10-14 規格 7）----

/** 「附近幼兒園」卡片的名單種類：幼兒園（預設）、托嬰中心。 */
export type NearbyKind = 'kindergarten' | 'babycare'
export const NEARBY_KINDS: readonly { value: NearbyKind; label: string }[] = [
  { value: 'kindergarten', label: '幼兒園' },
  { value: 'babycare', label: '托嬰中心' },
]

export const BABYCARE_KIND_LABELS: Record<string, string> = { center: '托嬰中心', home: '托育家園' }
export const babycareKindLabel = (kind: string): string => BABYCARE_KIND_LABELS[kind] ?? kind

/**
 * 托嬰機構的短名：政府委託辦理的名稱很長（「高雄市政府社會局委託○○基金會辦理高雄市三民公共托嬰中心」），
 * 取「辦理」「附設」之後真正的機構名；取出來的尾巴不像機構名（沒有托嬰／托育字樣，例如括號收尾的「…辦理)」）就維持原名。
 * 最後一樣去掉「高雄市私立／高雄市」前綴。
 */
export function babycareShortName(name: string): string {
  let short = name
  for (const marker of ['辦理', '附設']) {
    const tail = short.split(marker).at(-1)!.trim()
    if (/托嬰|托育/.test(tail)) short = tail
  }
  return shortName(short) || name
}

/** 托嬰清單最上面一句。只放數量，不算任何比例。 */
export function babycareSummaryText(summary: AreaBabycare['summary'], radiusKm: number): string {
  if (!summary.count) return `${radiusKm} 公里內沒有托嬰中心。`
  return (
    `${radiusKm} 公里內托嬰中心 ${formatCount(summary.count)} 所，` +
    `核定 ${formatCount(summary.approved_total)} 位，實際收托 ${formatCount(summary.enrolled_total)} 位。`
  )
}

/** 清單每列第二行：距離・核定 N 人・實際收托 M 人（・月費 X）。來源沒給（null）寫「—」，不寫 0；月費沒有（null 或沒送）就不寫。 */
export function babycareMeta(item: Pick<AreaBabycareItem, 'distance_m' | 'approved_capacity' | 'enrolled' | 'monthly_fee'>): string {
  const count = (value: number | null): string => (value === null ? NO_VALUE : String(value))
  const fee = item.monthly_fee === null || item.monthly_fee === undefined ? '' : `・月費 ${formatCount(item.monthly_fee)}`
  return `${formatDistance(item.distance_m)}・核定 ${count(item.approved_capacity)} 人・實際收托 ${count(item.enrolled)} 人${fee}`
}

/** 托嬰摘要下的月費對照（2026-10-15 規格 7.3）：少於 3 所（沒有中位數）回空字串；本校沒有 2 歲班收費就不寫後半句。 */
export function babycareFeeText(summary: AreaBabycare['summary']): string {
  const { fee_median: median, fee_min: lowest, fee_max: highest, own_age2_monthly: own } = summary
  if (median === null || median === undefined || lowest === null || lowest === undefined || highest === null || highest === undefined) return ''
  const head = `日間托育月費中位數 ${formatCount(median)} 元（${formatCount(lowest)}–${formatCount(highest)}）`
  return own === null || own === undefined ? `${head}。` : `${head}；本校 2 歲班月均 ${formatCount(own)} 元。`
}

const CHANGE_LABELS: Record<string, string> = { opened: '新設', closed: '停辦', kind_changed: '類型變動' }
export const changeLabel = (change: string): string => CHANGE_LABELS[change] ?? change
export const providerLabel = (provider: string): string => (provider === 'babycare' ? '托嬰' : '幼兒園')

/** 2026-10-03 → 「2026/10」。 */
const yearMonth = (isoDate: string): string => isoDate.slice(0, 7).replace('-', '/')

/** 變化列的日期：新設依設立日、其餘是我們同步到的月份（來源沒有停辦日）。 */
export function changeDateText(item: Pick<AreaChange, 'change' | 'date' | 'date_basis'>): string {
  const when = yearMonth(item.date)
  if (item.change === 'opened') return item.date_basis === 'registered' ? `設立日 ${when}` : `${when} 起出現在名單`
  if (item.change === 'closed') return `${when} 起不在名單`
  return `${when} 起`
}

/** 類型變動多寫「私立 → 準公共」；其他種類（或缺新舊值）回空字串。 */
export function kindChangeText(item: Pick<AreaChange, 'change' | 'old_kind' | 'new_kind'>): string {
  if (item.change !== 'kind_changed' || !item.old_kind || !item.new_kind) return ''
  return `${kindLabel(item.old_kind)} → ${kindLabel(item.new_kind)}`
}

export const changesSubtitle = (radiusKm: number, months: number): string => `近 ${months} 個月・${radiusKm} 公里內`
export const changesEmptyText = (radiusKm: number, months: number): string =>
  `近 ${months} 個月，${radiusKm} 公里內沒有新設、停辦或類型變動的園所。`

const pad2 = (value: number): string => String(value).padStart(2, '0')
/** now 往前推 months 個月、同日（那個月沒有這天取月底）的 ISO 日期。 */
function monthsAgoIso(now: Date, months: number): string {
  const target = new Date(now.getFullYear(), now.getMonth() - months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(Math.min(now.getDate(), lastDay))}`
}
const monthDay = (iso: string): string => `${Number(iso.slice(5, 7))} 月 ${Number(iso.slice(8, 10))} 日`

/**
 * 變化區塊底下的小字（2026-10-14 規格 7.3，2026-10-15 規格 §6 改）：幼兒園的新設看設立日、停辦有教育部名單的回補，
 * 都涵蓋整個視窗；只有幼兒園的類型變動與托嬰的異動是從基準日才開始累積，基準日離今天不到視窗長度時老實說從哪天起記錄。
 * 還沒同步過（基準日是空）的那一側明說「尚未開始記錄」（幼兒園還沒同步就也沒有回補，所以寫停辦與類型變動），
 * 兩邊都空寫「尚未開始記錄。」；兩邊都已記錄滿視窗長度才不需要說明（回空字串）。已滿那一側省略不印日期（不帶年份，一年後讀起來會像今年）。
 */
export function trackingNote(tracking: AreaTrackingSince, months = 12, now: Date = new Date()): string {
  const { kindergarten, babycare } = tracking
  if (!kindergarten && !babycare) return '尚未開始記錄。'
  const cutoff = monthsAgoIso(now, months)
  const recent = (iso: string | null): iso is string => iso !== null && iso > cutoff // 基準日離今天還不到視窗長度
  if (kindergarten && babycare && !recent(kindergarten) && !recent(babycare)) return ''
  if (kindergarten && babycare && kindergarten === babycare) {
    return `幼兒園的類型變動與托嬰從 ${monthDay(kindergarten)}起記錄。`
  }
  const parts: string[] = []
  if (!kindergarten) parts.push('幼兒園的停辦與類型變動尚未開始記錄')
  else if (recent(kindergarten)) parts.push(`幼兒園的類型變動從 ${monthDay(kindergarten)}起記錄`)
  if (!babycare) parts.push('托嬰尚未開始記錄')
  else if (recent(babycare)) parts.push(`托嬰從 ${monthDay(babycare)}起記錄`)
  return `${parts.join('；')}。`
}

/** 頁首狀態列的托嬰名單那一段。 */
export const babycareStatusText = (syncedAt: string | null): string =>
  syncedAt ? `托嬰名單 ${taipeiMonthDay(syncedAt)} 更新` : '托嬰名單尚未匯入'

// ---- 里的變化（2026-10-14 規格 7）----

const MINUS = '\u2212'

/** 有正負號的人數：「+139」「−46」「0」；null 寫「—」。 */
export function signedCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return NO_VALUE
  if (value > 0) return `+${formatCount(value)}`
  return value < 0 ? `${MINUS}${formatCount(-value)}` : '0'
}

/** 有正負號的百分比（小數一位）：「+21.0%」「−0.7%」。 */
export function signedPercent(value: number): string {
  const text = Math.abs(value).toFixed(1)
  if (text === '0.0') return '0.0%'
  return `${value > 0 ? '+' : MINUS}${text}%`
}

// ---- 同比環比（2026-12-07）----

type TrendsCompare = AreaTrendsVillage['compare']
export type FlowCompare = TrendsCompare['births']

/** 百分比只在基期夠大時寫（同「出生和前一年比」的門檻）：小數字的比例會亂跳。 */
const COMPARE_MIN_BASE = 20

/** 差多少：「+16（+5.3%）」「−3」「0」。基期不到 20、或明講不要（percent: false）時只寫差幾位。 */
export function changeText(now: number, before: number, options: { percent?: boolean } = {}): string {
  const diff = now - before
  if (options.percent === false || diff === 0 || before < COMPARE_MIN_BASE) return signedCount(diff)
  return `${signedCount(diff)}（${signedPercent((diff / before) * 100)}）`
}

/** 「比上月 −2」「和上月一樣」。 */
const versus = (period: string, now: number, before: number, options: { percent?: boolean } = {}): string =>
  now === before ? `和${period}一樣` : `比${period} ${changeText(now, before, options)}`

/**
 * 人數（2–5 歲、0–1 歲）的環比與同比，一句一行：「比上月 −2」「比去年同月 +16（+5.3%）」。
 * 比上月只寫差幾位（一個月的變動很小，百分比沒有意思）；沒得比的那句不出現。
 */
export function stockCompareLines(now: number | null, monthAgo: number | null, yearAgo: number | null): string[] {
  if (now === null) return []
  return [
    monthAgo === null ? '' : versus('上月', now, monthAgo, { percent: false }),
    yearAgo === null ? '' : versus('去年同月', now, yearAgo),
  ].filter(Boolean)
}

/** 近 3 個月和前 3 個月、去年同期比的那幾段（沒得比的不寫）。 */
function recentParts(compare: FlowCompare, percent: boolean): string[] {
  const { last_3m: last, prev_3m: prev, year_ago_3m: yearAgo } = compare
  if (last === null) return []
  return [
    prev === null ? '' : versus('前 3 個月', last, prev, { percent }),
    yearAgo === null ? '' : versus('去年同期', last, yearAgo, { percent }),
  ].filter(Boolean)
}

/**
 * 每月流量（出生、結婚、淨遷入；now12 是近 12 個月的合計）的同比與環比，一句一行：
 * 「比前一年 −9（−20.0%）」「近 3 個月 8 位：比前 3 個月 −3・比去年同期 −4」。單一里的單月數字太小，環比看 3 個月。
 * signed（淨遷入，有正有負）：數字帶正負號、不寫百分比。
 */
export function flowCompareLines(
  now12: number | null, compare: FlowCompare, unit: string, options: { signed?: boolean } = {},
): string[] {
  const percent = !options.signed
  const lines: string[] = []
  if (now12 !== null && compare.prev_12m !== null) lines.push(versus('前一年', now12, compare.prev_12m, { percent }))
  if (compare.last_3m !== null) {
    const amount = options.signed ? signedCount(compare.last_3m) : formatCount(compare.last_3m)
    const parts = recentParts(compare, percent)
    lines.push(`近 3 個月 ${amount} ${unit}${parts.length ? `：${parts.join('・')}` : ''}`)
  }
  return lines
}

const taipeiYearMonth = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Asia/Taipei' })
/** 多久內查過來源才敢說「還沒公布」（同步一天看一次；留一天餘裕）。 */
const PERIOD_CHECK_FRESH_MS = 2 * 24 * 60 * 60 * 1000

/**
 * 區域分析頁首的資料期別：各里人口是戶政司的月資料（次月公布），不是打開頁面的時間。
 * 「各里人口 115 年 11 月・最新一期」；上個月的還沒進來、兩天內查過來源：「…・11 月的還沒公布（12/07 查過）」；
 * 更久沒查過只寫「…・上次查來源 11/20」。月份照台北時間算。
 */
export function populationPeriodText(
  status: Pick<AdmissionsArea['data_status'], 'population_version' | 'population_checked_at'>,
  now: Date = new Date(),
): string {
  const version = status.population_version
  if (!version) return '各里人口尚未匯入'
  const label = `各里人口 ${populationVersionLabel(version)}`
  const parts = Object.fromEntries(taipeiYearMonth.formatToParts(now).map((part) => [part.type, part.value]))
  // 上個月（民國）：資料要到次月才公布，所以最新可能有的就是上個月。
  const index = (Number(parts.year) - 1911) * 12 + Number(parts.month) - 2
  const monthLabel = (value: number): string => `${String(Math.floor(value / 12)).padStart(3, '0')}-${String((value % 12) + 1).padStart(2, '0')}`
  if (version >= monthLabel(index)) return `${label}・最新一期`
  const checked = status.population_checked_at ?? null
  if (!checked) return label
  const day = taipeiMonthDay(checked)
  // 「還沒公布」只在剛查過、而且只差上個月那一期時說；落後更多（匯入舊檔、同步出過問題）不替來源下結論。
  const fresh = now.getTime() - new Date(checked).getTime() <= PERIOD_CHECK_FRESH_MS
  return fresh && version === monthLabel(index - 1)
    ? `${label}・${(index % 12) + 1} 月的還沒公布（${day} 查過）`
    : `${label}・上次查來源 ${day}`
}

/** 這一年淨增：「+139（+20.6%）」；一年前 1–4 歲是 0 只寫人數；算不出來寫「—」。 */
export function kidsNetText(row: Pick<AreaTrendsVillage, 'kids_net' | 'kids_base'>): string {
  if (row.kids_net === null || row.kids_base === null) return NO_VALUE
  if (row.kids_base === 0) return signedCount(row.kids_net)
  return `${signedCount(row.kids_net)}（${signedPercent((row.kids_net / row.kids_base) * 100)}）`
}

export const KIDS_LEVEL_LABELS: Record<KidsLevel, string> = {
  up2: '增加多', up1: '增加', flat: '差不多', down1: '減少', down2: '減少多', few: '孩子少', unknown: NO_VALUE,
}

/** 地圖上孩子增減的色階：增加兩級、減少兩級、差不多；孩子少、算不出來不上色（none）。 */
export function kidsLevelTone(level: KidsLevel): 'up2' | 'up1' | 'flat' | 'down1' | 'down2' | 'none' {
  return level === 'few' || level === 'unknown' ? 'none' : level
}

/** 里的名稱：一般的里「三民區本揚里」；里界調整合併的組列前 3 個里名，其餘寫「等 N 個里」，後面註明合併。 */
export function trendsPlaceName(row: Pick<AreaTrendsVillage, 'district' | 'village' | 'merged'>): string {
  if (!row.merged) return `${row.district}${row.village}`
  const names = row.village.split('、').filter(Boolean)
  const shown = names.length > 3 ? `${names.slice(0, 3).join('、')}等 ${names.length} 個里` : names.join('、')
  return `${row.district}${shown}（里界調整，合併）`
}

/**
 * 所得中位數（C 段，規格 V9）：千元換成「45.8 萬」；里界在所得年度之後調整過加「*」；沒有所得（新設的里、合併組）
 * 寫「—」。只當背景：不著色、不分級、不排序。
 */
export function incomeText(row: Pick<AreaTrendsVillage, 'income_median' | 'income_boundary_changed'>): string {
  if (row.income_median === null) return NO_VALUE
  return `${(row.income_median / 10).toFixed(1)} 萬${row.income_boundary_changed ? '*' : ''}`
}

/**
 * 一列對到的國小（D 段）：「光武國小（部分）、陽明國小（部分）」；和別校是自由學區的加「自由學區」。
 * 學校在別的區時前面加區名（有同名學校：民權、中山、成功…）。
 */
export function villageSchoolsText(row: Pick<AreaTrendsVillage, 'district' | 'schools'>, separator = '、'): string {
  if (!row.schools.length) return NO_VALUE
  return row.schools
    .map((school) => {
      const marks = [school.partial ? '部分' : '', school.free_zone ? '自由學區' : ''].filter(Boolean)
      const name = school.district === row.district ? school.name : `${school.district}${school.name}`
      return marks.length ? `${name}（${marks.join('，')}）` : name
    })
    .join(separator)
}

/** 學區里數：「12 里＋部分 3 里」「3 里」「部分 2 里」。 */
export function schoolVillagesText(row: Pick<AreaTrendsSchool, 'villages_full' | 'villages_partial'>): string {
  const parts = [
    row.villages_full ? `${formatCount(row.villages_full)} 里` : '',
    row.villages_partial ? `部分 ${formatCount(row.villages_partial)} 里` : '',
  ].filter(Boolean)
  return parts.join('＋') || NO_VALUE
}

export const ENROLLMENT_NOTES: Record<AreaTrendsSchool['enrollment'], string> = {
  district: '',
  open: '大學區（實驗教育）',
  spacious: '空間充裕，可跨學區申請',
  capped: '總量管制',
}

/** 學區的這一年淨增：有里沒算進去（里界調整過或缺一年前的年齡）加「*」；算不出來寫「—」。 */
export function schoolKidsNetText(row: Pick<AreaTrendsSchool, 'kids_net' | 'kids_partial'>): string {
  if (row.kids_net === null) return NO_VALUE
  return `${signedCount(row.kids_net)}${row.kids_partial ? '*' : ''}`
}

const KIDS_UNAVAILABLE: Record<NonNullable<AreaTrends['kids_unavailable']>, string> = {
  no_population: '各里人口尚未匯入，這一年淨增先不算。',
  no_year_ago: '一年前的各里人口還沒匯入，這一年淨增先不算。',
  no_migration: '遷入遷出資料不到 10 個月，看不出里界有沒有調整，這一年淨增先不算。',
}

/** 「這一年淨增」算不出來的原因；算得出來回空字串。 */
export const kidsUnavailableText = (data: AreaTrends): string =>
  data.kids_unavailable ? KIDS_UNAVAILABLE[data.kids_unavailable] : ''

/** 本校沒有座標時，里的變化各處共用的一句；有座標回 null。 */
function campusUnlocatedText(data: AreaTrends): string | null {
  if (data.campus.lat !== null && data.campus.lng !== null) return null
  return campusUnlocatedNote(data.campus.locate_error)
}

/** 里的變化整塊用不了的原因（區塊空狀態用）：本校沒座標，或出生、遷入遷出、人口都還沒匯入；可以用回 null。 */
export function trendsUnavailable(data: AreaTrends): string | null {
  const unlocated = campusUnlocatedText(data)
  if (unlocated) return unlocated
  const { sources } = data
  if (sources.births.latest === null && sources.migration.latest === null && sources.population.month === null) {
    return '各里出生、遷入遷出資料尚未匯入；匯入後就能看哪些里孩子變多。'
  }
  return null
}

/** 地圖「孩子增減」停用的原因：整塊用不了，或這一年淨增算不出來；可以用回空字串。 */
export function trendMapNote(data: AreaTrends): string {
  return trendsUnavailable(data) ?? kidsUnavailableText(data)
}

/** 地圖「新屋交屋」停用的原因：本校沒座標，或新成屋還沒匯入（和出生、遷入遷出、人口有沒有匯入無關）；可以用回空字串。 */
export function homesMapNote(data: AreaTrends): string {
  return campusUnlocatedText(data) ?? (data.sources.new_homes.latest === null ? '新成屋資料尚未匯入。' : '')
}

/** 地圖「在建預售」停用的原因：本校沒座標，或預售建案還沒匯入（和出生、遷入遷出、人口、新成屋有沒有匯入無關）；可以用回空字串。 */
export function presaleMapNote(data: AreaTrends): string {
  return campusUnlocatedText(data) ?? (data.sources.presale.version === null ? '預售建案資料尚未匯入。' : '')
}

/** 在建預售的戶數：「156」；預售建案還沒匯入寫「—」（匯入了沒有在建案是 0，不是「—」）。 */
export const presaleText = (row: Pick<AreaTrendsVillage, 'presale_households'>): string =>
  row.presale_households === null ? NO_VALUE : formatCount(row.presale_households)

type PresaleRow = Pick<AreaTrendsVillage, 'merged' | 'presale_households' | 'presale_by_code'>

/** 地圖上某個里的在建預售戶數：一般的里是那一列的數字；里界調整合併的組，組內各里用後端回的各代碼自己的戶數（同新屋交屋）。 */
export function presaleCount(row: PresaleRow, code: string): number {
  return row.merged ? (row.presale_by_code[code] ?? 0) : (row.presale_households ?? 0)
}

/** 在建預售的地圖分級用的最大值：每個里自己的戶數（合併組看組內各里，不看整組）。 */
export function presaleMax(villages: readonly PresaleRow[]): number {
  return Math.max(
    0,
    ...villages.flatMap((row) => (row.merged ? Object.values(row.presale_by_code) : [row.presale_households ?? 0])),
  )
}

/** 預售建案的說明（資料定義，清單與各里表的說明共用）。 */
export const PRESALE_CAPTION =
  '預售建案是內政部預售屋備查資料（110 年 7 月起）；戶數是備查的總戶數（可能含店面），不等於已售出或已入住；' +
  '預計交屋依建照日與規模粗估，誤差約半年到一年。'

/** 預計交屋（粗估，只寫到半年）：「約 2027 下半年」；已過預計時間還沒登記寫「已過預計時間（尚未登記）」。 */
export const presaleDeliveryText = (item: Pick<AreaPresaleItem, 'overdue' | 'expected_year' | 'expected_half'>): string =>
  item.overdue ? '已過預計時間（尚未登記）' : `約 ${item.expected_year} ${item.expected_half === 1 ? '上' : '下'}半年`

/** 彈出框的預計交屋一行：「約 2028 上半年（粗估）」；已過預計時間的那句本身就說明了，不再加「粗估」。 */
export const presaleDeliveryLine = (item: Pick<AreaPresaleItem, 'overdue' | 'expected_year' | 'expected_half'>): string =>
  item.overdue ? presaleDeliveryText(item) : `${presaleDeliveryText(item)}（粗估）`

/** 定位方式：地號座標寫「依地號」，門牌街名寫「依門牌」。 */
export const presaleLocateText = (level: AreaPresaleItem['match_level']): string => (level === 'parcel' ? '依地號' : '依門牌')

/** 建照日：「2024/03/10」。 */
export const presalePermitText = (item: Pick<AreaPresaleItem, 'permit_on'>): string => item.permit_on.replaceAll('-', '/')

/** 預售建案清單用不了的原因：本校沒座標，或預售建案還沒匯入；可以用回空字串。 */
export function presaleListNote(data: AreaPresale): string {
  if (data.campus.lat === null || data.campus.lng === null) return campusUnlocatedNote(data.campus.locate_error)
  return data.source.version === null ? '預售建案資料尚未匯入。' : ''
}

/** 清單的來源與版本小字：「資料來源：內政部實價登錄 預售屋建案備查；地號位置：國土測繪中心（115 年 10 月版）」。 */
export const presaleSourceLine = (data: AreaPresale): string =>
  data.source.version ? `資料來源：${data.source.note}（${populationVersionLabel(data.source.version)}版）。` : ''

/** 沒對到里的在建案（只到區、待比對）：清單沒有列出，寫一句小字；沒有就空字串。 */
export const presaleUnplacedNote = (data: AreaPresale): string =>
  data.source.unplaced ? `範圍內的區另有 ${formatCount(data.source.unplaced)} 案在建預售只到區、沒對到里，沒列出。` : ''

/** 新屋交屋的筆數：「24」；新成屋還沒匯入寫「—」（匯入了沒有交屋是 0，不是「—」）。 */
export const homesText = (row: Pick<AreaTrendsVillage, 'new_homes'>): string =>
  row.new_homes === null ? NO_VALUE : formatCount(row.new_homes)

/** 新成屋的季別範圍：「115S1–115S3」；只有一季寫那一季；沒有回空字串。 */
export function seasonRange(seasons: readonly string[]): string {
  if (!seasons.length) return ''
  const first = seasons[0]!
  const last = seasons[seasons.length - 1]!
  return first === last ? first : `${first}–${last}`
}

type HomesRow = Pick<AreaTrendsVillage, 'merged' | 'new_homes' | 'new_homes_by_code'>

/**
 * 地圖上某個里的近 4 季新屋交屋筆數：一般的里是那一列的數字；里界調整合併的組，列上的數字是整組的，
 * 組內各里用後端回的各代碼自己的筆數（新屋交屋不需要合併就能比，整組的數字不能算給組內每個里）。
 */
export function homesCount(row: HomesRow, code: string): number {
  return row.merged ? (row.new_homes_by_code[code] ?? 0) : (row.new_homes ?? 0)
}

/** 新屋交屋的地圖分級用的最大值：每個里自己的筆數（合併組看組內各里，不看整組）。 */
export function homesMax(villages: readonly HomesRow[]): number {
  return Math.max(
    0,
    ...villages.flatMap((row) => (row.merged ? Object.values(row.new_homes_by_code) : [row.new_homes ?? 0])),
  )
}

/** 里的變化總結：`lines`／`note` 是整塊面板的寫法；其餘是同樣的句子依類別拆開（右欄標題區各模式只取自己的）。 */
export interface TrendsSummary {
  lines: string[]
  note: string
  /** 孩子數與這一年淨增那句；沒有孩子數時沒有。 */
  kids: string[]
  /** 近 12 個月出生那句；沒有出生資料時沒有。 */
  births: string[]
  /** 近 4 季新屋交屋那句；新成屋沒匯入或沒有任何一季時沒有。 */
  homes: string[]
  /** 半徑內在建預售那句；預售建案沒匯入時沒有。 */
  presale: string[]
  /** note 的四段（依序直接相接就是 note）：里界調整合併、淨增算不出的原因、新屋只到區沒算進去、在建預售只到區沒算進去。 */
  notes: { merged: string; kids: string; homes: string; presale: string }
}

/**
 * 里的變化的總結（規格 7.2）：每一句只在有資料時出現；note 是合併組與算不出來的原因。
 * 本校沒座標（baseline 是 null）回 null，由呼叫端寫 trendsUnavailable 的原因。
 */
export function trendsSummary(data: AreaTrends): TrendsSummary | null {
  const { baseline, radius_km: radius } = data
  if (!baseline) return null
  const kids: string[] = []
  const births: string[] = []
  const migration: string[] = []
  const homesLines: string[] = []
  const presaleLines: string[] = []
  if (baseline.children !== null) {
    // 合併組整組算，會帶進半徑外的組員，孩子數含它們：里數要寫明，才和人數對得上（2026-10-20 稽核）。
    const outside = baseline.villages_outside
    const pulledIn = outside > 0 ? `（另含里界調整合併進來、在 ${radius} 公里外的 ${formatCount(outside)} 個里）` : ''
    let lead = `本校 ${radius} 公里內 ${formatCount(baseline.villages)} 個里${pulledIn}，2–5 歲孩子 ${formatCount(baseline.children)} 位`
    if (baseline.kids_net !== null && baseline.kids_base) {
      const share = signedPercent((baseline.kids_net / baseline.kids_base) * 100)
      const net = baseline.kids_net
      lead += `；和一年前同一批孩子比，${net < 0 ? '淨減' : '淨增'} ${formatCount(Math.abs(net))} 位（${share}）`
    }
    kids.push(`${lead}。`)
    // 同比環比（2026-12-07）：同一個年齡層的人數和上月、去年同月比。上一句比的是同一批孩子，兩個數字常常一正一負
    // （出生變少、但有人搬進來），所以寫明這一句是「人數」。
    const stock = stockCompareLines(baseline.children, baseline.compare.children_month_ago, baseline.compare.children_year_ago)
    if (stock.length) kids.push(`2–5 歲的人數${stock.join('、')}。`)
  }
  if (baseline.births_12m !== null) {
    const partial = baseline.births_months < 12 ? `（有 ${baseline.births_months} 個月的資料）` : ''
    const change = baseline.births_change_pct
    const compare =
      change === null
        ? ''
        : `，比前一年同期${change < 0 ? '少' : '多'} ${Math.abs(change).toFixed(1)}%（比 ${baseline.births_compared_months} 個月）`
    births.push(`近 12 個月出生 ${formatCount(baseline.births_12m)} 位${partial}${compare}。`)
    const recent = baseline.compare.births
    if (recent.last_3m !== null) {
      const parts = recentParts(recent, true)
      births.push(`近 3 個月出生 ${formatCount(recent.last_3m)} 位${parts.length ? `，${parts.join('、')}` : ''}。`)
    }
  }
  if (baseline.migration_net_12m !== null) {
    const net = baseline.migration_net_12m
    migration.push(`近 12 個月全年齡${net < 0 ? '淨遷出' : '淨遷入'} ${formatCount(Math.abs(net))} 人。`)
  }
  const homes = baseline.new_homes_seasons > 0 ? baseline.new_homes : null
  if (homes !== null) {
    const partial = baseline.new_homes_seasons < 4 ? `（有 ${baseline.new_homes_seasons} 季的資料）` : ''
    // 最多的前 3 個里（同筆數近的在前）；合併組寫里名、不寫「里界調整，合併」。
    const top = data.villages
      .filter((row) => (row.new_homes ?? 0) > 0)
      .sort((a, b) => b.new_homes! - a.new_homes! || a.distance_m - b.distance_m)
      .slice(0, 3)
      .map((row) => `${trendsPlaceName(row).replace('（里界調整，合併）', '')}（${formatCount(row.new_homes!)} 筆）`)
    homesLines.push(`近 4 季新屋交屋 ${formatCount(homes)} 筆${partial}${top.length ? `，最多的是${top.join('、')}` : ''}。`)
  }
  if (baseline.presale_households !== null && baseline.presale_cases !== null) {
    // 在建戶數最多的前 3 個里（同戶數近的在前）；合併組寫里名、不寫「里界調整，合併」。
    const top = data.villages
      .filter((row) => (row.presale_households ?? 0) > 0)
      .sort((a, b) => b.presale_households! - a.presale_households! || a.distance_m - b.distance_m)
      .slice(0, 3)
      .map((row) => `${trendsPlaceName(row).replace('（里界調整，合併）', '')}（${formatCount(row.presale_households!)} 戶）`)
    presaleLines.push(
      `半徑內在建預售 ${formatCount(baseline.presale_cases)} 案、${formatCount(baseline.presale_households)} 戶${top.length ? `，最多的是${top.join('、')}` : ''}。`,
    )
  }
  const merged = data.villages.filter((row) => row.merged).map((row) => trendsPlaceName(row).replace('（里界調整，合併）', ''))
  const notes = {
    merged: merged.length ? `${merged.join('；')}的里界調整過，${merged.length > 1 ? '各自' : ''}合併成一列計算。` : '',
    kids: kidsUnavailableText(data),
    homes:
      homes !== null && data.sources.new_homes.unplaced
        ? `範圍內的區另有 ${formatCount(data.sources.new_homes.unplaced)} 筆新屋交屋只到區、沒對到里，沒算進去。`
        : '',
    presale:
      presaleLines.length && data.sources.presale.unplaced
        ? `範圍內的區另有 ${formatCount(data.sources.presale.unplaced)} 案在建預售只到區、沒對到里，沒算進去。`
        : '',
  }
  return {
    lines: [...kids, ...births, ...migration, ...homesLines, ...presaleLines],
    note: notes.merged + notes.kids + notes.homes + notes.presale,
    kids,
    births,
    homes: homesLines,
    presale: presaleLines,
    notes,
  }
}

// ---- 在籍學生（2026-10-15 規格 §6）----

/** 班別篩選：全部或某一班（AreaTab 持有，地圖與下方表格同步）。 */
export type GradeFilter = 'all' | EnrolledGrade
export const ENROLLED_GRADE_ORDER: readonly EnrolledGrade[] = ['幼幼班', '小班', '中班', '大班', '其他']
type GradeCounts = Readonly<Record<string, number>>

/** 一格（或一列）依篩選的人數：全部＝各班加總。 */
export function pointCount(counts: GradeCounts, filter: GradeFilter): number {
  if (filter === 'all') return ENROLLED_GRADE_ORDER.reduce((sum, grade) => sum + (counts[grade] ?? 0), 0)
  return counts[filter] ?? 0
}

/** 篩選選項：「全部 192」＋各班（「其他」只在有人時出現，後端 grades 已照這個規則給）。 */
export function gradeOptions(data: AreaEnrolled): { value: GradeFilter; label: string }[] {
  return [
    { value: 'all', label: `全部 ${formatCount(data.total)}` },
    ...data.grades.map((item) => ({ value: item.grade, label: `${item.grade} ${formatCount(item.total)}` })),
  ]
}

/** 點的彈出框：「這附近 2 位：小班 1、中班 1」；只列大於 0 的班別，選一班時只寫那班。 */
export function pointPopupText(counts: GradeCounts, filter: GradeFilter): string {
  const grades = filter === 'all' ? ENROLLED_GRADE_ORDER : [filter]
  const parts = grades.filter((grade) => (counts[grade] ?? 0) > 0).map((grade) => `${grade} ${counts[grade]}`)
  return `這附近 ${formatCount(pointCount(counts, filter))} 位：${parts.join('、')}`
}

const UNPLACED_LABELS: Record<AreaEnrolled['unplaced'][number]['reason'], string> = {
  street: '只對到里',
  district: '只對到區',
  outside_kaohsiung: '外縣市',
  unlocated: '對不到',
}

/** 圖例：「清冊 2026/10/15・115 學年班別・門牌 115 年 10 月版・地圖上 180 位」（沒有門牌版本就省略那一段），
 * 沒有點的另起一句（依篩選加總；0 就空字串）。 */
export function enrolledLegendText(data: AreaEnrolled, filter: GradeFilter): { lead: string; unplaced: string } {
  const date = (data.roster_date ?? '').replaceAll('-', '/')
  const onMap = data.points.reduce((sum, point) => sum + pointCount(point.counts, filter), 0)
  const doorplate = data.doorplate_version ? `・門牌 ${doorplateVersionLabel(data.doorplate_version)}版` : ''
  const lead = `清冊 ${date}・${data.school_year} 學年班別${doorplate}・地圖上 ${formatCount(onMap)} 位`
  const parts = data.unplaced
    .map((item) => ({ label: UNPLACED_LABELS[item.reason], count: pointCount(item.counts, filter) }))
    .filter((item) => item.count > 0)
  const missing = parts.reduce((sum, item) => sum + item.count, 0)
  const unplaced = missing
    ? `沒有點 ${formatCount(missing)} 位（${parts.map((item) => `${item.label} ${formatCount(item.count)}`).join('、')}）`
    : ''
  return { lead, unplaced }
}

/** 地圖「在籍學生」停用的原因：讀取失敗或還沒匯入；可以用回空字串（讀取中也可以用，同其他模式）。 */
export function enrolledMapNote(data: AreaEnrolled | null, failed: boolean): string {
  if (failed) return '在籍學生讀取失敗。'
  return data?.status === 'not_imported' ? '尚未匯入在籍名冊。' : ''
}

/** 距離分布表的列：每個距離帶一列，各班人數與合計。 */
export function enrolledBandRows(data: AreaEnrolled): Record<string, string | number>[] {
  return data.distance_bands.map((item) => ({
    band: item.band,
    band_label: bandLabel(item.band),
    ...Object.fromEntries(ENROLLED_GRADE_ORDER.map((grade) => [grade, item.counts[grade] ?? 0])),
    total: pointCount(item.counts, 'all'),
  }))
}

/** 里排行的列：依篩選算人數，0 人的里不列；人數多的在前，同數依名稱。帶著後端的里代碼（可能是 null）與區、里名，讓排行能點選。 */
export function enrolledVillageRows(
  data: AreaEnrolled,
  filter: GradeFilter,
): { key: string; place: string; count: number; village_code: string | null; district: string; village: string }[] {
  return data.villages
    .map((row) => ({
      key: row.village_code ?? `${row.district}/${row.village}`,
      place: `${row.district}${row.village}`,
      count: pointCount(row.counts, filter),
      village_code: row.village_code,
      district: row.district,
      village: row.village,
    }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || (a.place < b.place ? -1 : a.place > b.place ? 1 : 0))
}

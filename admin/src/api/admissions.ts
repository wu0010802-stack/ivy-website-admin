// 招生入學 API（/admin/admissions/*）。型別取自契約產生檔（api/types.ts 的別名）。
// 統計：getStats（C3）、getNoDepositRecords（C3b）、getCompare（C4）、區域分析 getArea／getAreaKindergartens／getAreaBoundaries（2026-10-08）、招生機會 getAreaOpportunity（2026-10-13）、里的變化 getAreaTrends（2026-10-14）、托嬰 getAreaBabycare 與園所變化 getAreaChanges（2026-10-14）、預約全程 getJourney（2026-10-15）、在籍學生 getAreaEnrolled（2026-10-15）、附近同業收費 getAreaPeerFees（2026-10-15）、附近預售建案 getAreaPresale（2026-10-20）、附近幼兒園的裁罰與評鑑明細 getAreaKindergartenRecords（2026-10-20）、招生潛力與市佔率 getPotential（2026-10-20）、資料匯入 getImportStatus 等（2026-10-21）。「已到場／未到場」沿用預約既有的
// /admin/visit-requests/{id}/complete、/no-show，不在這裡另包。
import { api } from './client'
import { searchHeaders } from './searchHeader'
import { searchTerm } from './visitListQuery'
import type {
  AdConversionStatus, AdRoi, AdSpendEntry, AdSpendList, AdSpendPlatform, MetaCampaigns, AdmissionsArea, AdmissionsCompare, AdmissionsJourney, AdmissionsOptions, AdmissionsProgress, AdmissionsProgressCampuses, AdmissionsStaff, AdmissionsStats, AreaBabycare, AreaChanges, AreaChildrenHistory, AreaCompare, AreaEnrolled, AreaKindergartenRecords, AreaKindergartens, AreaOpportunity, AreaPeerFees, AreaPresale, AreaTrends, ContactLog, ContactLogCreate,
  ContactLogResult, EnrolledApplyResult, EnrolledClearResult, EnrolledImportPayload, EnrolledPreview, EnrolledPreviewRequest, EnrollmentHistoryPayload,
  FollowUpUpdate, FunnelBoard, HistoryApplyResult, HistoryPreview, HistoryPreviewRequest, ImportStatus, NoDepositRecords, Potential, RecruitmentEvent, RecruitmentVisit,
  RecruitmentVisitCreate, RecruitmentVisitUpdate, SeatRequest, SeatResult, TransitionRequest, VillageBoundaries,
} from './types'
import type { Stage } from '../admissions/constants'
import type { JourneySource } from '../admissions/journeyFormat'
import type { MissingField } from '../admissions/missing'
import type { RecentEvent } from '../admissions/recent'
import type { NoDepositState } from '../admissions/waiting'

/** 訪視明細的篩選（後端 RecruitmentVisitFilters）。空字串與 null 不送。 */
export type RecordFilters = {
  campus_key: string
  month?: string | null
  grade?: string | null
  target_school_year?: number | null
  target_semester?: number | null
  source?: string | null
  referrer?: string | null
  has_deposit?: boolean | null
  no_deposit_reason?: string | null
  // 退出原因分類（2026-10-15）：八項，或 unclassified＝已退出但沒有分類。
  withdraw_reason_category?: string | null
  stage?: string | null
  visit_request_id?: string | null
  q?: string | null
  // 參觀後追蹤（2026-10-04）：due 已到期、upcoming 7 天內、unscheduled 未排定；負責人 me／none／帳號 id。
  follow_up?: FollowUpScope | null
  owner?: string | null
  // 區域分析的「查看明細」（2026-10-08 規格 8.4）：行政區＋里，或 geo=no_village（未定位到里）。
  district?: string | null
  village?: string | null
  geo?: 'no_village' | null
  // 招生進度點過來的（2026-12-23）：待處理的是哪一項；近 30 天參觀、收到預繳或註冊的。
  missing?: MissingField | null
  recent?: RecentEvent | null
}

export type FollowUpScope = 'due' | 'upcoming' | 'unscheduled'

type QueryValue = string | number | boolean | null | undefined

function toQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    search.set(key, String(value))
  }
  return search.toString()
}

// 搜尋字、家長介紹與來源備註可能是人名或電話：放 X-Ivy-Search header，不進網址（2026-10-22 資安稽核）。
function splitRecordFilters(params: RecordFilters & { page?: number; page_size?: number }): { query: string; headers: Record<string, string> } {
  const { q, referrer, source, ...rest } = params
  // 帶國碼的電話換成國內寫法。其他照原字送：也搜地址與備註，門牌「100-1」去掉連字號就找不到；電話的符號由後端去掉再比。
  const term = q && /^\s*\+?886/.test(q) ? searchTerm(q) : q
  return { query: toQuery(rest), headers: searchHeaders({ q: term, referrer, source }) }
}

export function listRecords(params: RecordFilters & { page: number; page_size: number }): Promise<RecruitmentVisit[]> {
  const { query, headers } = splitRecordFilters(params)
  return api.get<RecruitmentVisit[]>(`/admin/admissions/records?${query}`, { headers })
}

/** 訪視明細 CSV（2026-10-03）：條件同列表（含追蹤、負責人）、不分頁；要「匯出個資」授權。 */
export function recordsExport(params: RecordFilters): { path: string; headers: Record<string, string> } {
  const { query, headers } = splitRecordFilters(params)
  return { path: `/admin/admissions/records/export?${query}`, headers }
}

/** idempotencyKey：同一張表單重送帶同一把，後端回原本那筆、不多建（2026-10-20 稽核）。 */
export function createRecord(campusKey: string, body: RecruitmentVisitCreate, idempotencyKey?: string): Promise<RecruitmentVisit> {
  const path = `/admin/admissions/records?${toQuery({ campus_key: campusKey })}`
  return idempotencyKey ? api.post<RecruitmentVisit>(path, body, { headers: { 'Idempotency-Key': idempotencyKey } }) : api.post<RecruitmentVisit>(path, body)
}

export function getRecord(id: string): Promise<RecruitmentVisit> {
  return api.get<RecruitmentVisit>(`/admin/admissions/records/${id}`)
}

export function updateRecord(id: string, body: RecruitmentVisitUpdate): Promise<RecruitmentVisit> {
  return api.patch<RecruitmentVisit>(`/admin/admissions/records/${id}`, body)
}

export function deleteRecord(id: string, expectedVersion: number): Promise<void> {
  return api.delete<void>(`/admin/admissions/records/${id}?${toQuery({ expected_version: expectedVersion })}`)
}

export function listEvents(id: string): Promise<RecruitmentEvent[]> {
  return api.get<RecruitmentEvent[]>(`/admin/admissions/records/${id}/events`)
}

export function transition(id: string, body: TransitionRequest): Promise<RecruitmentVisit> {
  return api.post<RecruitmentVisit>(`/admin/admissions/records/${id}/transition`, body)
}

type TransitionFields = Omit<TransitionRequest, 'to_stage' | 'expected_version'>

/** 轉換請求一律送齊欄位，沒用到的是 null（後端各轉換只讀自己需要的欄位）。 */
export function transitionRequest(toStage: Stage, expectedVersion: number, fields: Partial<TransitionFields> = {}): TransitionRequest {
  return {
    to_stage: toStage,
    expected_version: expectedVersion,
    reason: null,
    deposit_collector: null,
    enrolled_on: null,
    grade: null,
    target_school_year: null,
    target_semester: null,
    withdraw_reason_category: null,
    ...fields,
  }
}

export function setSeat(id: string, body: SeatRequest): Promise<SeatResult> {
  return api.post<SeatResult>(`/admin/admissions/records/${id}/seat`, body)
}

export function getBoard(campusKey: string, schoolYear: number, semester: number | null): Promise<FunnelBoard> {
  return api.get<FunnelBoard>(`/admin/admissions/board?${toQuery({ campus_key: campusKey, school_year: schoolYear, semester })}`)
}

export function createFromVisitRequest(visitRequestId: string): Promise<RecruitmentVisit> {
  return api.post<RecruitmentVisit>(`/admin/admissions/from-visit-request/${visitRequestId}`)
}

export function getOptions(campusKey: string): Promise<AdmissionsOptions> {
  return api.get<AdmissionsOptions>(`/admin/admissions/options?${toQuery({ campus_key: campusKey })}`)
}

/** 統計分析（規格第 9 節）。school_year／semester 為 null＝不篩；reference_month 為 null＝最新有資料的月份。 */
export function getStats(params: {
  campus_key: string
  school_year: number | null
  semester: number | null
  reference_month: string | null
}): Promise<AdmissionsStats> {
  return api.get<AdmissionsStats>(`/admin/admissions/stats?${toQuery(params)}`)
}

/** 招生進度（2026-12-23）：不分入學學年學期。 */
export function getProgress(campusKey: string): Promise<AdmissionsProgress> {
  return api.get<AdmissionsProgress>(`/admin/admissions/progress?${toQuery({ campus_key: campusKey })}`)
}

/** 各校一列（2026-12-23）：後端只回授權範圍內的校區。 */
export function getProgressCampuses(): Promise<AdmissionsProgressCampuses> {
  return api.get<AdmissionsProgressCampuses>('/admin/admissions/progress/campuses')
}

/** 未預繳明細（園務 /no-deposit-analysis）。priority 為 null＝全部潛力；overdue_days、cold_only 為 null＝不限；
 *  state 為 null＝全部（2026-12-23：該聯絡的、還在考慮、不用再追、入學時間已過）。 */
export function getNoDepositRecords(params: {
  campus_key: string
  school_year: number | null
  semester: number | null
  reason: string | null
  grade: string | null
  priority: 'high' | 'medium' | 'low' | null
  overdue_days: number | null
  cold_only: boolean | null
  state?: NoDepositState | null
  page: number
  page_size: number
}): Promise<NoDepositRecords> {
  return api.get<NoDepositRecords>(`/admin/admissions/no-deposit-records?${toQuery(params)}`)
}

export type NoDepositFilters = Omit<Parameters<typeof getNoDepositRecords>[0], 'page' | 'page_size'>

/** 未預繳名單 CSV（2026-10-03）：篩選同畫面、不分頁；要「匯出個資」授權。 */
export function noDepositExportPath(params: NoDepositFilters): string {
  return `/admin/admissions/no-deposit-records/export?${toQuery(params)}`
}

/** 五校比較（規格 9.3）：後端只回授權範圍內的校區；學年不帶＝所有入學學年（2026-12-23），學期不帶＝整學年。 */
export function getCompare(schoolYear: number | null, semester?: number | null): Promise<AdmissionsCompare> {
  const query = toQuery({ school_year: schoolYear, semester })
  return api.get<AdmissionsCompare>(`/admin/admissions/compare${query ? `?${query}` : ''}`)
}

/** 區域分析（2026-10-08 規格 8.1）：口徑同 /stats（校區＋入學學年學期，null＝不篩）。 */
export function getArea(params: { campus_key: string; school_year: number | null; semester: number | null }): Promise<AdmissionsArea> {
  return api.get<AdmissionsArea>(`/admin/admissions/area?${toQuery(params)}`)
}

/** 本校半徑內的幼兒園（規格 8.2），後端依距離排序；半徑只有 1、3、6 公里。 */
export function getAreaKindergartens(campusKey: string, radiusKm: 1 | 3 | 6): Promise<AreaKindergartens> {
  return api.get<AreaKindergartens>(`/admin/admissions/area/kindergartens?${toQuery({ campus_key: campusKey, radius_km: radiusKm })}`)
}

/** 一所附近幼兒園的全部裁罰與評鑑（2026-10-20 規格 5），展開那一列時才讀；裁罰沒有姓名，對象只有類別。 */
export function getAreaKindergartenRecords(campusKey: string, sourceId: string): Promise<AreaKindergartenRecords> {
  return api.get<AreaKindergartenRecords>(
    `/admin/admissions/area/kindergartens/${encodeURIComponent(sourceId)}/records?${toQuery({ campus_key: campusKey })}`,
  )
}

/** 附近托嬰中心（2026-10-14 規格 6）：半徑同 getAreaKindergartens（1、3、6 公里）。 */
export function getAreaBabycare(campusKey: string, radiusKm: 1 | 3 | 6): Promise<AreaBabycare> {
  return api.get<AreaBabycare>(`/admin/admissions/area/babycare?${toQuery({ campus_key: campusKey, radius_km: radiusKm })}`)
}

/** 附近同業收費（2026-10-15 規格 6）：半徑同 getAreaKindergartens（1、3、6 公里），年齡 2–5 歲。 */
export function getAreaPeerFees(campusKey: string, radiusKm: 1 | 3 | 6, age: 2 | 3 | 4 | 5): Promise<AreaPeerFees> {
  return api.get<AreaPeerFees>(`/admin/admissions/area/fees?${toQuery({ campus_key: campusKey, radius_km: radiusKm, age })}`)
}

/** 附近園所近 12 個月的變化（新設、停辦、類型變動），半徑同上。 */
export function getAreaChanges(campusKey: string, radiusKm: 1 | 3 | 6): Promise<AreaChanges> {
  return api.get<AreaChanges>(`/admin/admissions/area/changes?${toQuery({ campus_key: campusKey, radius_km: radiusKm })}`)
}

/** 招生機會（2026-10-13 規格 6）：母體同 getArea，半徑同 getAreaKindergartens（1、3、6 公里）。 */
export function getAreaOpportunity(params: {
  campus_key: string; school_year: number | null; semester: number | null; radius_km: 1 | 3 | 6
}): Promise<AreaOpportunity> {
  return api.get<AreaOpportunity>(`/admin/admissions/area/opportunity?${toQuery(params)}`)
}

/** 五校周邊環境比較（2026-11-16 規格 §6）：每校半徑內的孩子、幼兒園與托嬰家數、本校收費排名、近 12 個月異動；只列看得到的校區。 */
export function getAreaCompare(radiusKm: 1 | 3 | 6): Promise<AreaCompare> {
  return api.get<AreaCompare>(`/admin/admissions/area/compare?${toQuery({ radius_km: radiusKm })}`)
}

/** 歷年 2–5 歲人口（2026-11-16 規格 §5.2）：本校半徑內各里歷年九月底與最新月份，半徑同 getAreaKindergartens（1、3、6 公里）。 */
export function getAreaChildrenHistory(campusKey: string, radiusKm: 1 | 3 | 6): Promise<AreaChildrenHistory> {
  return api.get<AreaChildrenHistory>(`/admin/admissions/area/children-history?${toQuery({ campus_key: campusKey, radius_km: radiusKm })}`)
}

/** 里的變化（2026-10-14 規格 §6）：參數同 getAreaOpportunity（學年學期目前只回在 filters）。 */
export function getAreaTrends(params: {
  campus_key: string; school_year: number | null; semester: number | null; radius_km: 1 | 3 | 6
}): Promise<AreaTrends> {
  return api.get<AreaTrends>(`/admin/admissions/area/trends?${toQuery(params)}`)
}

/** 附近預售建案（2026-10-20 規格 P12）：本校半徑內在建的預售建案，半徑同 getAreaKindergartens（1、3、6 公里）。 */
export function getAreaPresale(campusKey: string, radiusKm: 1 | 3 | 6): Promise<AreaPresale> {
  return api.get<AreaPresale>(`/admin/admissions/area/presale?${toQuery({ campus_key: campusKey, radius_km: radiusKm })}`)
}

/** 在籍學生分布（2026-10-15 規格 §5）：只看校區（清冊是某一天的快照）；沒匯入時 status 是 not_imported。 */
export function getAreaEnrolled(campusKey: string): Promise<AreaEnrolled> {
  return api.get<AreaEnrolled>(`/admin/admissions/area/enrolled?${toQuery({ campus_key: campusKey })}`)
}

/** 招生潛力與市佔率（2026-10-20 規格 §5）：只看校區（半徑固定三公里）；沒匯入歷年註冊時 share.status 是 not_imported。 */
export function getPotential(campusKey: string): Promise<Potential> {
  return api.get<Potential>(`/admin/admissions/potential?${toQuery({ campus_key: campusKey })}`)
}

/** 高雄市里界（規格 8.3）。後端帶 ETag 與一天快取，304 由瀏覽器自己處理。 */
export function getAreaBoundaries(): Promise<VillageBoundaries> {
  return api.get<VillageBoundaries>('/admin/admissions/area/boundaries')
}

// ---- 參觀後追蹤（docs/specs/2026-10-04-admissions-follow-up-design.md 第 9 節）----

/** 可以當這個校區追蹤負責人的帳號（啟用中、有招生寫入權限、涵蓋該校區）。 */
export function listAdmissionsStaff(campusKey: string): Promise<AdmissionsStaff[]> {
  return api.get<AdmissionsStaff[]>(`/admin/admissions/staff?${toQuery({ campus_key: campusKey })}`)
}

/** 參觀後的聯絡紀錄，新到舊。 */
export function listContactLogs(id: string): Promise<ContactLog[]> {
  return api.get<ContactLog[]>(`/admin/admissions/records/${id}/contact-logs`)
}

/** 記錄一次聯絡；next_follow_up_at 必送（時間或 null＝不用再追）。回傳新紀錄與更新後的訪視。 */
export function createContactLog(id: string, body: ContactLogCreate): Promise<ContactLogResult> {
  return api.post<ContactLogResult>(`/admin/admissions/records/${id}/contact-logs`, body)
}

/** 只改下次聯絡或負責人：沒帶的鍵不動，帶 null＝清除。 */
export function updateFollowUp(id: string, body: FollowUpUpdate): Promise<RecruitmentVisit> {
  return api.patch<RecruitmentVisit>(`/admin/admissions/records/${id}/follow-up`, body)
}

/** 預約全程漏斗與退出時點（2026-10-15 規格 §3.2）：預定參觀日在 from～to（台北日，含）的預約案件。 */
export function getJourney(params: { campus_key: string; from: string; to: string; source: JourneySource }): Promise<AdmissionsJourney> {
  return api.get<AdmissionsJourney>(`/admin/admissions/journey?${toQuery(params)}`)
}

// ---- 資料匯入（docs/specs/2026-10-21-admin-data-import-design.md 第 7 節；只有總管理者）----

/** 這校目前匯入的在籍清冊與歷年註冊（沒匯入過是 null），以及使用中的門牌月份（看清冊用的門牌換版了沒）。 */
export function getImportStatus(campusKey: string): Promise<ImportStatus> {
  return api.get<ImportStatus>(`/admin/admissions/imports/status?${toQuery({ campus_key: campusKey })}`)
}

/** 在籍清冊預覽：本文只有清冊日期與每位的班別、地址（admissions/imports/roster.ts 的 enrolledPreviewBody），伺服器比對完不保存地址。 */
export function previewEnrolledImport(campusKey: string, body: EnrolledPreviewRequest): Promise<EnrolledPreview> {
  return api.post<EnrolledPreview>(`/admin/admissions/imports/enrolled/preview?${toQuery({ campus_key: campusKey })}`, body)
}

/** 確認匯入在籍清冊：本文是預覽回來的 payload（去識別點位）原樣送回，整校取代。 */
export function applyEnrolledImport(campusKey: string, payload: EnrolledImportPayload): Promise<EnrolledApplyResult> {
  return api.post<EnrolledApplyResult>(`/admin/admissions/imports/enrolled/apply?${toQuery({ campus_key: campusKey })}`, payload)
}

/** 清除這校的在籍清冊與所有點；本來就沒有資料時 removed 是 false。 */
export function clearEnrolledImport(campusKey: string): Promise<EnrolledClearResult> {
  return api.delete<EnrolledClearResult>(`/admin/admissions/imports/enrolled?${toQuery({ campus_key: campusKey })}`)
}

/** 歷年註冊預覽：本文是瀏覽器擷取的表頭與年級列（admissions/imports/historyWorkbook.ts），回解析後的數字與和目前資料的差異。 */
export function previewHistoryImport(campusKey: string, body: HistoryPreviewRequest): Promise<HistoryPreview> {
  return api.post<HistoryPreview>(`/admin/admissions/imports/history/preview?${toQuery({ campus_key: campusKey })}`, body)
}

/** 確認匯入歷年註冊：本文是預覽回來的 payload 原樣送回，整校取代。 */
export function applyHistoryImport(campusKey: string, payload: EnrollmentHistoryPayload): Promise<HistoryApplyResult> {
  return api.post<HistoryApplyResult>(`/admin/admissions/imports/history/apply?${toQuery({ campus_key: campusKey })}`, payload)
}

// 廣告成效（2026-11-16）：from／to 是 YYYY-MM；花費每月每平台一筆手填（Google 花費由後端讀 GA4）。
export function getAdRoi(from: string, to: string, touch: 'last' | 'first'): Promise<AdRoi> {
  return api.get<AdRoi>(`/admin/admissions/ad-roi?${toQuery({ from, to, touch })}`)
}

// 回傳廣告平台的狀態（2026-11-19，docs/specs/2026-11-19-cookie-stats-design.md §8）：近 N 天。
export function getAdConversionStatus(days = 30): Promise<AdConversionStatus> {
  return api.get<AdConversionStatus>(`/admin/admissions/ad-conversions?${toQuery({ days })}`)
}

// Meta 廣告活動（2026-11-29）：每個行銷活動整檔的花費與成果；sync 是立即向 Meta 重抓一次。
export function getMetaCampaigns(): Promise<MetaCampaigns> {
  return api.get<MetaCampaigns>('/admin/admissions/meta-campaigns')
}

export function syncMetaCampaigns(): Promise<MetaCampaigns> {
  return api.post<MetaCampaigns>('/admin/admissions/meta-campaigns/sync')
}

export function listAdSpend(from: string, to: string): Promise<AdSpendList> {
  return api.get<AdSpendList>(`/admin/admissions/ad-spend?${toQuery({ from, to })}`)
}

export function putAdSpend(month: string, platform: AdSpendPlatform, body: { amount: number; note: string | null }): Promise<AdSpendEntry> {
  return api.put<AdSpendEntry>(`/admin/admissions/ad-spend/${month}/${platform}`, body)
}

export function deleteAdSpend(month: string, platform: AdSpendPlatform): Promise<void> {
  return api.delete<void>(`/admin/admissions/ad-spend/${month}/${platform}`)
}

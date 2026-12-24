import { computed, shallowRef, watch, type Ref } from 'vue'
import { api, ApiError } from '../api/client'
import { listRecords, type RecordFilters } from '../api/admissions'
import { campusLabel, visitStatus } from '../api/labels'
import { searchHeaders } from '../api/searchHeader'
import type { RecruitmentVisit, VisitRequestDetailOut } from '../api/types'
import { searchTerm } from '../api/visitListQuery'
import { useDebouncedFn } from './useDebouncedFn'

// 側欄搜尋順便找人（2026-11-27）：打家長或孩子的姓名、電話，直接列出參觀案件與招生紀錄，
// 點了就到那一筆。搜尋字和兩個列表一樣放 X-Ivy-Search header、不進網址；結果只留在記憶體。
// 權限沿用兩個列表的 API：看不到的校區後端本來就不回。

export interface PersonHit {
  key: string
  kind: 'visit' | 'record'
  /** 第一行：家長・孩子 */
  title: string
  /** 第二行：校區・日期或狀態 */
  detail: string
  to: { path: string; query?: Record<string, string> }
}

const VISIT_LIMIT = 5
const RECORD_LIMIT = 5

/** 夠具體才查：姓名至少 2 個字，電話至少 4 碼（「09」「王」會帶出幾乎每一筆）。 */
export function peopleSearchTerm(raw: string): string {
  const term = searchTerm(raw)
  if (!term) return ''
  if (/^\d+$/.test(term)) return term.length >= 4 ? term : ''
  // 還在打的電話片段（+88、09-）不查。
  if (/^[\d\s()+-]+$/.test(term)) return ''
  return [...term].length >= 2 ? term : ''
}

const shortDate = (iso: string | null | undefined): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return match ? `${Number(match[2])}/${Number(match[3])}` : ''
}

export function visitHit(visit: VisitRequestDetailOut): PersonHit {
  const date = shortDate(visit.visited_on ?? visit.slot?.slot_date ?? null)
  // 同一位家長常有好幾筆：結案的寫出狀態，才分得出哪一筆是現在有效的預約（2026-12-22）。
  const closed = visit.status !== 'confirmed' ? visitStatus(visit.status).label : ''
  return {
    key: `visit-${visit.id}`,
    kind: 'visit',
    title: [visit.parent_name, visit.child_name].filter(Boolean).join('・'),
    detail: [`${campusLabel(visit.campus_key)}校`, date ? `${date} 參觀` : '', closed].filter(Boolean).join('・'),
    to: { path: `/visit-requests/${visit.id}` },
  }
}

export function recordHit(record: RecruitmentVisit): PersonHit {
  return {
    key: `record-${record.id}`,
    kind: 'record',
    title: [record.child_name, record.contact_name].filter(Boolean).join('・'),
    detail: [`${campusLabel(record.campus_key)}校`, record.month ? `${record.month} 參觀` : ''].filter(Boolean).join('・'),
    // sy=all：紀錄可能不在預設學年；open 讓明細直接展開那一筆。
    to: { path: '/admissions', query: { campus: record.campus_key, sy: 'all', tab: 'records', open: record.id } },
  }
}

/** 一組查詢的結果。more＝還有沒列出來的；failed＝讀不到（招生紀錄可能有幾校讀到了，hits 不一定是空的）。 */
export interface PeopleGroup {
  key: 'visits' | 'records'
  label: string
  status: 'empty' | 'found' | 'more' | 'failed'
  hits: PersonHit[]
}

/** 找人現在走到哪：off＝這個角色不能找人、blank＝沒打字、short＝字太短還沒查、loading＝查詢中、
 *  found＝有人、empty＝查過了真的 0 筆、failed＝一個都沒有而且有讀不到的（不能說成找不到）。 */
export type PeopleSearchStatus = 'off' | 'blank' | 'short' | 'loading' | 'found' | 'empty' | 'failed'

function peopleGroup(key: PeopleGroup['key'], label: string, hits: PersonHit[], rest: { more: boolean; failed: boolean }): PeopleGroup {
  const status = rest.failed ? 'failed' : rest.more ? 'more' : hits.length ? 'found' : 'empty'
  return { key, label, status, hits }
}

export function usePeopleSearch(
  query: Ref<string>,
  scope: { canVisits: Ref<boolean>; canRecords: Ref<boolean>; campusKeys: Ref<readonly string[]> },
) {
  // null＝還沒有結果（沒在查，或查詢中）。
  const result = shallowRef<PeopleGroup[] | null>(null)
  const enabled = computed(() => scope.canVisits.value || scope.canRecords.value)
  const term = computed(() => (enabled.value ? peopleSearchTerm(query.value) : ''))
  let version = 0

  // 兩種都多要一筆，只拿來判斷還有沒有更多，不列出來。
  async function searchVisits(q: string): Promise<PeopleGroup> {
    const label = '參觀案件'
    const params = new URLSearchParams({ page: '1', page_size: String(VISIT_LIMIT + 1), order: 'newest' })
    try {
      const rows = await api.get<VisitRequestDetailOut[]>(`/admin/visit-requests?${params}`, { headers: searchHeaders({ q }) })
      // 還有效的預約排前面（後端照送出時間排），點第一筆就是要找的那筆。
      const active = (row: VisitRequestDetailOut) => (row.status === 'confirmed' ? 0 : 1)
      const hits = rows.slice(0, VISIT_LIMIT).sort((a, b) => active(a) - active(b)).map(visitHit)
      return peopleGroup('visits', label, hits, { more: rows.length > VISIT_LIMIT, failed: false })
    } catch {
      return peopleGroup('visits', label, [], { more: false, failed: true })
    }
  }

  async function searchRecords(q: string): Promise<PeopleGroup> {
    // 招生紀錄的 API 一次只查一校：看得到的校各查一次，沒權限的那幾校（403）略過、不算讀不到。
    // 每一校都要夠 5 筆，合起來依參觀日新到舊排過再取，「最近 5 筆」才是真的（不然排在前面的學校會佔掉名額）。
    const settled = await Promise.allSettled(scope.campusKeys.value.map(campus_key =>
      listRecords({ campus_key, q, page: 1, page_size: RECORD_LIMIT + 1 } as RecordFilters & { page: number; page_size: number })))
    const rows = settled.flatMap(item => (item.status === 'fulfilled' ? item.value : []))
      .sort((a, b) => b.visit_date.localeCompare(a.visit_date))
    return peopleGroup('records', '招生紀錄', rows.slice(0, RECORD_LIMIT).map(recordHit), {
      more: rows.length > RECORD_LIMIT,
      failed: settled.some(item => item.status === 'rejected' && !(item.reason instanceof ApiError && item.reason.status === 403)),
    })
  }

  async function search(q: string) {
    const mine = ++version
    const found = await Promise.all([
      ...(scope.canVisits.value ? [searchVisits(q)] : []),
      ...(scope.canRecords.value ? [searchRecords(q)] : []),
    ])
    if (mine === version) result.value = found
  }
  const run = useDebouncedFn((q: string) => { void search(q) }, 350)

  watch(term, (q) => {
    version += 1
    run.cancel()
    result.value = null
    if (q) run(q)
  }, { immediate: true })

  /** 讀不到時再查一次同一個字。 */
  function retry() {
    result.value = null
    if (term.value) void search(term.value)
  }

  const groups = computed(() => result.value ?? [])
  const hits = computed(() => groups.value.flatMap(group => group.hits))
  const status = computed<PeopleSearchStatus>(() => {
    if (!enabled.value) return 'off'
    if (!query.value.trim()) return 'blank'
    if (!term.value) return 'short'
    if (!result.value) return 'loading'
    if (hits.value.length) return 'found'
    return groups.value.some(group => group.status === 'failed') ? 'failed' : 'empty'
  })
  return { enabled, status, groups, hits, retry }
}

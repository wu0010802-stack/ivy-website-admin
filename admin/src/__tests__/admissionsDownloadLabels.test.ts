// 招生訪視明細的後台 CSV 由後端產生（backend/app/admissions/download.py），文字對照在 Python 另放一份，
// 畫面（這裡的 constants.ts、sourceCategories.ts）改了、CSV 沒跟上，園方會在畫面與下載檔看到兩種說法。
// 這裡直接讀後端原始碼比對，不靠人記得同步（做法同 labelCoverage.test.ts）。
import { describe, expect, it } from 'vitest'
import { WITHDRAWN_FROM_LABELS, stageMeta } from '../admissions/constants'
import { auditMetadataSummary } from '../api/auditLabels'
import { SOURCE_CATEGORY_CHOICES, sourceCategoryLabel } from '../admissions/sourceCategories'
import { MISSING_FIELDS, MISSING_LABELS, MISSING_NOTICES, MISSING_OPTIONS } from '../admissions/missing'
import { RECENT_EVENTS, RECENT_LABELS, RECENT_NOTICES } from '../admissions/recent'
import { WAITING_LABELS } from '../admissions/waiting'

const sources = import.meta.glob('../../../backend/app/admissions/download.py', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const downloadPy = Object.values(sources)[0]

// download.py 裡 `NAME = {"key": "value", ...}` 的所有鍵值（依出現順序）。
function pyDict(name: string): [string, string][] {
  if (!downloadPy) throw new Error('找不到 backend/app/admissions/download.py')
  const start = downloadPy.indexOf(`${name} = {`)
  if (start === -1) throw new Error(`download.py 找不到 ${name}`)
  const block = downloadPy.slice(start, downloadPy.indexOf('}', start))
  return [...block.matchAll(/"([^"]+)":\s*"([^"]+)"/g)].map((m) => [m[1]!, m[2]!])
}

describe('CSV 的來源分類短文字和後台表單一致', () => {
  it('六個代碼與短文字、順序都同 SOURCE_CATEGORY_CHOICES', () => {
    const python = pyDict('SOURCE_CATEGORY_SHORT_LABELS')
    expect(python.length).toBe(SOURCE_CATEGORY_CHOICES.length)
    expect(python).toEqual(SOURCE_CATEGORY_CHOICES.map(([code, label]) => [code, label]))
  })

  it('畫面顯示用的 sourceCategoryLabel 對這六項給的文字就是 CSV 的文字', () => {
    for (const [code, label] of pyDict('SOURCE_CATEGORY_SHORT_LABELS')) expect(sourceCategoryLabel(code), code).toBe(label)
  })
})

describe('CSV 的階段文字和後台 stageMeta 一致', () => {
  it('退出依 withdrawn_from 寫「已退預繳」或「已退註冊」，代碼與文字同 WITHDRAWN_FROM_LABELS', () => {
    expect(Object.fromEntries(pyDict('WITHDRAWN_FROM_LABELS'))).toEqual(WITHDRAWN_FROM_LABELS)
    for (const [from, label] of pyDict('WITHDRAWN_FROM_LABELS')) {
      expect(stageMeta({ stage: 'withdrawn', withdrawn_at: '2026-09-09T00:00:00Z', withdrawn_from: from }).label).toBe(`已${label}`)
    }
  })

  it('沒有 withdrawn_from 的退出當成從預繳退', () => {
    const python = Object.fromEntries(pyDict('WITHDRAWN_FROM_LABELS'))
    expect(stageMeta({ stage: 'withdrawn', withdrawn_at: '2026-09-09T00:00:00Z', withdrawn_from: null }).label).toBe(`已${python.deposited}`)
  })
})

describe('未預繳名單的「現在」欄和畫面的分頁一致（2026-12-23）', () => {
  it('三種狀態的代碼、文字、順序都同 WAITING_LABELS；操作紀錄寫匯出的是哪一種', () => {
    expect(pyDict('WAITING_LABELS')).toEqual(Object.entries(WAITING_LABELS))
    const action = 'recruitment_visit.export_no_deposit'
    expect(auditMetadataSummary({ row_count: 3, waiting_state: 'contact' }, action)).toContain('只匯出：該聯絡的')
    expect(auditMetadataSummary({ row_count: 3, waiting_state: 'dropped' }, action)).toContain('只匯出：不用再追')
  })

  it('待處理的、近 30 天的：每一項都有標籤、選項、說明，操作紀錄寫得出是哪一項', () => {
    for (const field of MISSING_FIELDS) {
      expect(MISSING_LABELS[field] && MISSING_NOTICES[field], field).toBeTruthy()
      expect(auditMetadataSummary({ row_count: 3, missing_field: field }, 'recruitment_visit.export')).toContain(`待處理：${MISSING_OPTIONS[field]}`)
    }
    for (const event of RECENT_EVENTS) {
      expect(RECENT_NOTICES[event], event).toBeTruthy()
      expect(auditMetadataSummary({ row_count: 3, recent_event: event }, 'recruitment_visit.export')).toContain(`只匯出：${RECENT_LABELS[event]}`)
    }
  })
})

describe('稽核紀錄裡「不在選項內」的篩選值', () => {
  // 未預繳名單匯出的 reason、grade 收任意字串，後端不在選項內時只記固定值，操作紀錄要翻成白話。
  it('後端的固定值 other 在操作紀錄翻成「其他（不在選項內）」，選項內的原文照寫', () => {
    const fixed = downloadPy!.match(/OTHER_FILTER_VALUE = "([^"]+)"/)?.[1]
    expect(fixed).toBe('other')
    const action = 'recruitment_visit.export_no_deposit'
    expect(auditMetadataSummary({ row_count: 0, no_deposit_reason: fixed, grade: fixed }, action)).toContain(
      '篩選未預繳原因：其他（不在選項內）',
    )
    expect(auditMetadataSummary({ row_count: 0, grade: fixed }, action)).toContain('篩選班別：其他（不在選項內）')
    expect(auditMetadataSummary({ no_deposit_reason: '費用考量', grade: '小班' }, action)).toBe(
      '篩選未預繳原因：費用考量，篩選班別：小班',
    )
  })
})

describe('稽核紀錄裡的區域篩選', () => {
  const action = 'recruitment_visit.export'
  it('同時套用的條件用「+」串起來（後端 records_audit_metadata），逐項翻成白話；舊紀錄的單一值照舊', () => {
    expect(auditMetadataSummary({ row_count: 3, area: 'district+village' }, action)).toContain('篩選區域：指定行政區、指定里')
    expect(auditMetadataSummary({ row_count: 3, area: 'district+no_village' }, action)).toContain('篩選區域：指定行政區、未定位到里')
    for (const [value, text] of [['district', '指定行政區'], ['village', '指定里'], ['no_village', '未定位到里']] as const) {
      expect(auditMetadataSummary({ row_count: 3, area: value }, action)).toContain(`篩選區域：${text}`)
    }
  })

  it('後端只會寫這三個名字，而且用「+」串接', () => {
    const body = downloadPy!.slice(downloadPy!.indexOf('def records_audit_metadata('))
    expect(body).toContain('("district", filters.district), ("village", filters.village), ("no_village", filters.geo)')
    expect(body).toContain('"+".join(')
  })

  it('退出原因分類篩選：固定選項照字顯示，unclassified 顯示「未分類」', () => {
    const action = 'recruitment_visit.export'
    expect(auditMetadataSummary({ withdraw_reason_category: '費用考量' }, action)).toBe('篩選退出原因：費用考量')
    expect(auditMetadataSummary({ withdraw_reason_category: 'unclassified' }, action)).toBe('篩選退出原因：未分類')
  })
})

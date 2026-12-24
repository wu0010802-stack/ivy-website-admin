// 2026-12-08 審查：常用篩選依帳號存、不分校區。在 A 校存的「負責人：某人」到 B 校套用，
// 那人不在 B 校的負責人名單，列表變成空的、標籤只印得出代碼。套用時只留這校認得的負責人。
import { describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import type { AdmissionsStaff } from '../api/types'
import { useRecordsFilters, type RecordsFilterProps } from '../admissions/useRecordsFilters'

function setup(staff: AdmissionsStaff[]) {
  const props = reactive<RecordsFilterProps>({ campusKey: 'minghua', schoolYear: null, semester: null, month: '', visitRequestId: '' })
  const updates = { month: vi.fn(), visitRequestId: vi.fn(), area: vi.fn(), withdrawCategory: vi.fn(), missing: vi.fn(), recent: vi.fn(), clearTerm: vi.fn() }
  return useRecordsFilters(props, updates, { narrow: ref(false), staff: ref(staff) })
}

const MINGHUA = [{ id: 'u-minghua', display_name: '明華老師', email: 'mh@ivy.example' }]

describe('常用篩選的負責人', () => {
  it('這校負責人名單裡沒有的人不套用，其他條件照套', () => {
    const filters = setup(MINGHUA)
    filters.applySnapshot({ owner: 'u-yihua', grade: '幼幼班' })
    expect(filters.owner.value).toBe('')
    expect(filters.grade.value).toBe('幼幼班')
  })

  it('名單裡有的人、「我負責的」「未指派」照套', () => {
    const filters = setup(MINGHUA)
    filters.applySnapshot({ owner: 'u-minghua' })
    expect(filters.owner.value).toBe('u-minghua')
    filters.applySnapshot({ owner: 'me' })
    expect(filters.owner.value).toBe('me')
    filters.applySnapshot({ owner: 'none' })
    expect(filters.owner.value).toBe('none')
  })
})

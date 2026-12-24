// 2026-12-24 全站稽核第二輪：編班表鍵盤操作（BUG-062）、廣告名單超過上限（BUG-109）與部分同步（BUG-106）、
// 看板換校後的帶參觀老師建議（BUG-114）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import FunnelBoard from '../components/admissions/FunnelBoard.vue'
import RecordDialog from '../components/admissions/RecordDialog.vue'
import RosterTable from '../components/admissions/roster/RosterTable.vue'
import MetaLeadsView from '../views/MetaLeadsView.vue'
import type { MetaLeadListOut, MetaLeadOut } from '../api/types'
import { board, button, cleanup, deferred, mockGet, mountWith, options } from './admissionsTestKit'
import { klass, roster, student } from './rosterTestKit'

afterEach(cleanup)

describe('編班表用鍵盤操作（BUG-062）', () => {
  const data = () => roster({ classes: [klass({ id: 'c1', name: '大一班', class_code: '大1', students: [student({ child_name: '甲' })] })] })

  it('班名與「＋ 新增」是按鈕：一次點擊各送一次動作，Esc 後焦點回到新增', async () => {
    const { wrapper } = await mountWith(RosterTable, { props: { roster: data(), canWrite: true } })
    await wrapper.get('th[data-class-id="c1"] button').trigger('click')
    expect(wrapper.findComponent(RosterTable).emitted('edit-class')).toEqual([['c1']])

    const add = wrapper.get('button[aria-label="新增幼生到大一班(大1)"]')
    expect(add.element.closest('td')!.dataset.index).toBe('1')
    await add.trigger('click')
    const input = wrapper.get('input.roster-cell-input')
    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(wrapper.find('input.roster-cell-input').exists()).toBe(false)
    expect(document.activeElement?.getAttribute('data-add-class')).toBe('c1')
  })

  it('不能編輯的人沒有這兩種按鈕', async () => {
    const { wrapper } = await mountWith(RosterTable, { props: { roster: data(), canWrite: false } })
    expect(wrapper.find('th[data-class-id] button').exists()).toBe(false)
    expect(wrapper.find('.roster-add').exists()).toBe(false)
    expect(wrapper.get('th[data-class-id="c1"]').text()).toBe('大一班(大1)')
  })
})

describe('廣告名單', () => {
  const lead = (id: string): MetaLeadOut => ({
    id, campus_key: 'yihua', form_name: null, platform: 'fb', is_organic: false, created_at: '2026-12-20T02:30:00Z',
    parent_name: '王媽媽', phone: '0912345678', answers: [], status: 'new', visit_request_id: null, handled_at: null,
  })
  const list = (overrides: Partial<MetaLeadListOut> = {}): MetaLeadListOut => ({
    configured: true, sync_seconds: 60,
    sync: { last_attempt_at: '2026-12-24T01:00:00Z', last_success_at: '2026-12-24T01:00:00Z', last_error: null, last_count: 2 },
    counts: { new: 2, converted: 0, dismissed: 0 }, leads: [lead('a'), lead('b')], ...overrides,
  })

  it('數量比列出來的多時寫出還差幾筆；剛好時不寫（BUG-109）', async () => {
    mockGet({ '/admin/meta-leads': list({ counts: { new: 7, converted: 0, dismissed: 0 } }) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.get('[data-test="leads-hidden"]').text()).toContain('還有 5 筆較新的名單沒有列出')
    cleanup()
    mockGet({ '/admin/meta-leads': list() })
    const exact = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(exact.wrapper.find('[data-test="leads-hidden"]').exists()).toBe(false)
  })

  it('只有一張表單讀不到時寫「只收到一部分」，不寫整次失敗（BUG-106）', async () => {
    const last_error = '表單「參觀日」讀不到，其他表單照常收：讀取名單（HTTP 400）'
    mockGet({ '/admin/meta-leads': list({ sync: { ...list().sync!, last_error } }) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.text()).toContain('最近一次同步只收到一部分')
    expect(wrapper.text()).toContain('表單「參觀日」讀不到')
    expect(wrapper.text()).not.toContain('最近一次同步失敗')
  })
})

describe('看板新增訪視的建議（BUG-114）', () => {
  it('換校後，上一校晚到的選項不會留下來', async () => {
    void RecordDialog
    const late = deferred<unknown>()
    mockGet({
      '/admin/admissions/board': board({}),
      '/admin/admissions/options': (path: string) =>
        path.includes('campus_key=yihua') ? late.promise : { ...options(), tour_guides: ['明華陳老師'] },
    })
    const { wrapper } = await mountWith(FunnelBoard, { props: { campusKey: 'yihua', schoolYear: 115, semester: null } })
    await button(wrapper, '新增訪視')!.trigger('click')
    await wrapper.setProps({ campusKey: 'minghua' })
    late.resolve({ ...options(), tour_guides: ['義華王老師'] })
    await flushPromises()
    await button(wrapper, '新增訪視')!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findComponent(RecordDialog).exists()).toBe(true))
    expect(wrapper.findComponent(RecordDialog).props('options')?.tour_guides).toEqual(['明華陳老師'])
  })
})

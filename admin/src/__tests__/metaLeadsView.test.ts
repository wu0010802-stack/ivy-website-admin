// 廣告名單收件匣（docs/specs/2026-11-26-meta-lead-inbox-design.md）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ElMessage } from 'element-plus'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import MetaLeadsView from '../views/MetaLeadsView.vue'
import CampusSelect from '../components/CampusSelect.vue'
import type { MetaLeadListOut, MetaLeadOut } from '../api/types'
import { notifyWarning } from '../composables/notify'
import { canListNavItem, navItem } from '../router/nav'
import { api } from '../api/client'
import { questionLabel, shortWhen, submittedLabel } from '../utils/metaLeads'
import { cleanup, deferred, mockGet, mockPost, mountWith } from './admissionsTestKit'
import { testUser } from './fixtures'

vi.mock('../composables/notify', () => ({ notifyError: vi.fn(), notifyWarning: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.mocked(notifyWarning).mockClear()
})

function lead(overrides: Partial<MetaLeadOut> = {}): MetaLeadOut {
  return {
    id: 'l1',
    campus_key: 'yihua',
    form_name: '義華參觀表單',
    platform: 'fb',
    is_organic: false,
    created_at: '2026-11-26T02:30:00Z',
    parent_name: '王媽媽',
    phone: '0912345678',
    answers: [{ question: '孩子幾歲', answer: '3 歲' }],
    status: 'new',
    visit_request_id: null,
    handled_at: null,
    ...overrides,
  }
}

function list(overrides: Partial<MetaLeadListOut> = {}): MetaLeadListOut {
  return {
    configured: true,
    sync_seconds: 3600,
    sync: { last_attempt_at: '2026-11-26T01:00:00Z', last_success_at: '2026-11-26T01:00:00Z', last_error: null, last_count: 2 },
    counts: { new: 1, converted: 1, dismissed: 1 },
    leads: [lead()],
    ...overrides,
  }
}

const button = (wrapper: VueWrapper, label: string) => wrapper.findAll('button').find((b) => b.text() === label)

describe('廣告名單', () => {
  it('列出名單：電話是 tel 連結、來源與作答都顯示、頁籤帶數量', async () => {
    const get = mockGet({ '/admin/meta-leads': list() })
    const { wrapper, router } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(get).toHaveBeenCalledWith('/admin/meta-leads?campus_key=yihua&status=new')
    expect(wrapper.text()).toContain('王媽媽')
    expect(wrapper.get('a[href="tel:0912345678"]').text()).toBe('0912345678')
    expect(wrapper.text()).toContain('表單：義華參觀表單')
    expect(wrapper.text()).toContain('Facebook')
    expect(wrapper.text()).toContain('孩子幾歲')
    expect(wrapper.text()).toContain('3 歲')
    expect(wrapper.text()).toContain('新名單 1')
    expect(wrapper.text()).toContain('已轉案件 1')
    expect(wrapper.text()).toContain('每小時自動同步')
    expect(router.currentRoute.value.query.campus).toBe('yihua')
  })

  it('一列一筆：姓名、電話在最上面；題目去掉結尾問號排成兩欄；列上的動作是淺色鈕', async () => {
    mockGet({
      '/admin/meta-leads': list({
        leads: [lead({ answers: [{ question: '孩子目前幾歲？', answer: '未滿2歲' }, { question: '12/19（六）希望參觀的時段？', answer: '10:00–11:00' }] })],
      }),
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    const row = wrapper.get('[data-lead="l1"]')
    expect(row.get('.ml-lead__head').text()).toBe('王媽媽0912345678')
    expect(row.findAll('dt').map((dt) => dt.text())).toEqual(['孩子目前幾歲', '12/19（六）希望參觀的時段'])
    expect(row.findAll('dd').map((dd) => dd.text())).toEqual(['未滿2歲', '10:00–11:00'])
    // 列表頁不放實心鈕（DESIGN：實心只留給頁首的主鈕）。
    const convert = button(wrapper, '轉成參觀案件')!
    expect(convert.classes()).toContain('is-plain')
    expect(convert.attributes('aria-label')).toBe('把 王媽媽 轉成參觀案件')
    // 整頁的名單在同一個面板裡，不是一筆一張卡片。
    expect(wrapper.findAll('.panel')).toHaveLength(1)
  })

  it('同步狀態只寫多久一次與上次時間，不寫上一輪讀到幾筆（和頁籤的筆數放一起像對不上）', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-26T12:00:00+08:00'))
    mockGet({ '/admin/meta-leads': list({ sync_seconds: 60, counts: { new: 4, converted: 0, dismissed: 0 }, sync: { last_attempt_at: '2026-11-26T03:59:00Z', last_success_at: '2026-11-26T03:59:00Z', last_error: null, last_count: 0 } }) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.get('.ml-sync [role="status"]').text()).toBe('每分鐘自動同步・上次 11:59')
    expect(wrapper.text()).not.toContain('讀到')
  })

  it('送出時間寫等了多久，游標停留看得到完整時間', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-26T11:00:00+08:00'))
    mockGet({ '/admin/meta-leads': list() })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    const time = wrapper.get('[data-lead="l1"] time')
    expect(time.text()).toBe('30 分鐘前送出・10:30')
    expect(time.attributes('title')).toBe('2026/11/26 10:30')
  })

  it('網址 ?campus= 有給就預選那一校', async () => {
    const get = mockGet({ '/admin/meta-leads': list() })
    const user = testUser('super_admin', { id: 'admin', email: 'admin@example.invalid' })
    await mountWith(MetaLeadsView, { path: '/meta-leads?campus=renwu', user })
    expect(get).toHaveBeenCalledWith('/admin/meta-leads?campus_key=renwu&status=new')
  })

  it('快速切換頁籤：較晚回來的舊頁籤回應不會蓋掉目前頁籤的清單', async () => {
    const slow = deferred<MetaLeadListOut>()
    const dismissed = list({ leads: [lead({ id: 'l9', status: 'dismissed', parent_name: '已略過的那位' })] })
    mockGet({
      '/admin/meta-leads': (path: string) =>
        path.includes('status=converted') ? slow.promise : path.includes('status=dismissed') ? dismissed : list(),
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    const tabs = wrapper.get('[aria-label="名單狀態"]').findAll('input')
    await tabs[1]!.setValue(true)
    await tabs[2]!.setValue(true)
    await flushPromises()
    expect(wrapper.text()).toContain('已略過的那位')
    slow.resolve(list({ leads: [lead({ id: 'l5', status: 'converted', parent_name: null, phone: null, answers: [], visit_request_id: 'v1' })] }))
    await flushPromises()
    expect(wrapper.text()).toContain('已略過的那位')
    expect(wrapper.text()).not.toContain('已轉成參觀案件')
  })

  it('略過：送 dismiss 後重新讀這一頁', async () => {
    const get = mockGet({ '/admin/meta-leads': list() })
    const post = mockPost({ '/admin/meta-leads/l1/dismiss': lead({ status: 'dismissed' }) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    get.mockClear()
    await button(wrapper, '略過')!.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/admin/meta-leads/l1/dismiss')
    expect(get).toHaveBeenCalledWith('/admin/meta-leads?campus_key=yihua&status=new')
  })

  it('略過後的提示寫出是誰，並可以直接放回（按錯不必換頁籤去找）', async () => {
    mockGet({ '/admin/meta-leads': list() })
    const post = mockPost({ '/admin/meta-leads/l1/dismiss': lead({ status: 'dismissed' }), '/admin/meta-leads/l1/restore': lead() })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    await button(wrapper, '略過')!.trigger('click')
    await flushPromises()
    const toast = document.body.querySelector('.el-message')!
    expect(toast.textContent).toContain('已略過 王媽媽')
    toast.querySelector<HTMLAnchorElement>('a.ml-undo')!.click()
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/admin/meta-leads/l1/restore')
    ElMessage.closeAll()
  })

  it('已略過：放回送 restore，也還能轉成參觀案件', async () => {
    mockGet({ '/admin/meta-leads': list({ leads: [lead({ status: 'dismissed' })] }) })
    const post = mockPost({ '/admin/meta-leads/l1/restore': lead() })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    const tabs = wrapper.get('[aria-label="名單狀態"]').findAll('input')
    await tabs[2]!.setValue(true)
    await flushPromises()
    expect(button(wrapper, '轉成參觀案件')).toBeDefined()
    expect(button(wrapper, '略過')).toBeUndefined()
    await button(wrapper, '放回')!.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/admin/meta-leads/l1/restore')
  })

  it('已轉案件：個資已清，只顯示連到案件頁的說明', async () => {
    mockGet({
      '/admin/meta-leads': list({
        leads: [lead({ status: 'converted', parent_name: null, phone: null, answers: [], visit_request_id: 'v1', handled_at: '2026-11-26T03:00:00Z' })],
      }),
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    const tabs = wrapper.get('[aria-label="名單狀態"]').findAll('input')
    await tabs[1]!.setValue(true)
    await flushPromises()
    expect(wrapper.text()).toContain('家長資料已移到案件')
    expect(wrapper.get('a[href="/visit-requests/v1"]').text()).toBe('到案件頁')
    expect(wrapper.find('a[href^="tel:"]').exists()).toBe(false)
    expect(button(wrapper, '略過')).toBeUndefined()
    // 案件上讀不到姓名（已匿名化）時，退回寫「已轉成參觀案件」。
    expect(wrapper.get('.ml-lead__name').text()).toBe('已轉成參觀案件')
  })

  it('已轉案件：寫出案件上的家長姓名，才分得出每一列是誰', async () => {
    mockGet({
      '/admin/meta-leads': list({
        leads: [lead({ status: 'converted', parent_name: null, phone: null, answers: [], visit_request_id: 'v1', visit_parent_name: '陳爸爸', handled_at: '2026-11-26T03:00:00Z' })],
      }),
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    await wrapper.get('[aria-label="名單狀態"]').findAll('input')[1]!.setValue(true)
    await flushPromises()
    expect(wrapper.get('.ml-lead__name').text()).toBe('陳爸爸')
    expect(wrapper.get('a[href="/visit-requests/v1"]').attributes('aria-label')).toBe('到 陳爸爸 的案件頁')
  })

  it('沒有新名單：處理過的寫「都處理完了」，從來沒收過的寫還沒收到', async () => {
    mockGet({ '/admin/meta-leads': list({ leads: [], counts: { new: 0, converted: 2, dismissed: 0 } }) })
    const done = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(done.wrapper.get('.ml-none').text()).toBe('新名單都處理完了。')
    cleanup()
    mockGet({ '/admin/meta-leads': list({ leads: [], counts: { new: 0, converted: 0, dismissed: 0 } }) })
    const fresh = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(fresh.wrapper.get('.ml-none').text()).toBe('還沒有收到廣告名單。')
  })

  it('切回分頁：超過一分鐘才重讀，重讀時清單留著；補登對話框開著不重讀', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-26T11:00:00+08:00'))
    let calls = 0
    const later = deferred<MetaLeadListOut>()
    const get = mockGet({ '/admin/meta-leads': () => (++calls === 1 ? list() : later.promise), '/admin/slots': [] })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    const listCalls = () => get.mock.calls.filter(([path]) => String(path).startsWith('/admin/meta-leads?')).length

    vi.setSystemTime(new Date('2026-11-26T11:00:30+08:00'))
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(listCalls()).toBe(1)

    vi.setSystemTime(new Date('2026-11-26T11:01:05+08:00'))
    await button(wrapper, '轉成參觀案件')!.trigger('click')
    await flushPromises()
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(listCalls()).toBe(1)
    wrapper.findComponent({ name: 'ManualVisitDialog' }).vm.$emit('update:modelValue', false)
    await flushPromises()

    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(listCalls()).toBe(2)
    // 重讀期間不轉圈、不變淡，原本的清單留著。
    expect(wrapper.text()).toContain('王媽媽')
    expect(wrapper.get('.ml-list').attributes('aria-busy')).toBe('false')
    later.resolve(list({ counts: { new: 2, converted: 1, dismissed: 1 }, leads: [lead(), lead({ id: 'l2', parent_name: '新來的家長' })] }))
    await flushPromises()
    expect(wrapper.text()).toContain('新來的家長')
    expect(wrapper.text()).toContain('新名單 2')
  })

  it('還沒接上：說明請總管理者設定，不顯示同步鈕', async () => {
    mockGet({ '/admin/meta-leads': list({ configured: false, sync: null, leads: [] }) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.text()).toContain('還沒接上 Meta 名單型廣告，請總管理者設定')
    expect(button(wrapper, '立即同步')).toBeUndefined()
  })

  it('同步失敗：警示顯示原因與權限提示，不當成沒事', async () => {
    mockGet({
      '/admin/meta-leads': list({
        sync: { last_attempt_at: '2026-11-26T01:00:00Z', last_success_at: null, last_error: '讀取名單（HTTP 403、code 200）', last_count: null },
      }),
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.text()).toContain('最近一次同步失敗')
    expect(wrapper.text()).toContain('讀取名單（HTTP 403、code 200）')
    expect(wrapper.text()).toContain('leads_retrieval')
    expect(wrapper.text()).toContain('還沒同步成功過')
  })

  // 2026-12-08 審查：換校區時舊校的名單留在畫面上（標題已是新校），讀回來前還按得到舊校那幾列的動作。
  it('換校區：新校讀回來之前不再顯示舊校的名單', async () => {
    const slow = deferred<MetaLeadListOut>()
    mockGet({ '/admin/meta-leads': (path: string) => (path.includes('campus_key=minghua') ? slow.promise : list()) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.text()).toContain('王媽媽')
    wrapper.findComponent(CampusSelect).vm.$emit('update:modelValue', 'minghua')
    await flushPromises()
    expect(wrapper.text()).not.toContain('王媽媽')
    slow.resolve(list({ leads: [lead({ id: 'm1', campus_key: 'minghua', parent_name: '明華家長' })] }))
    await flushPromises()
    expect(wrapper.text()).toContain('明華家長')
  })

  it('換校區後讀不到：顯示錯誤與重新載入，不留著舊校的名單', async () => {
    mockGet({
      '/admin/meta-leads': (path: string) => {
        if (path.includes('campus_key=minghua')) throw new Error('offline')
        return list()
      },
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    wrapper.findComponent(CampusSelect).vm.$emit('update:modelValue', 'minghua')
    await flushPromises()
    expect(wrapper.text()).not.toContain('王媽媽')
    expect(wrapper.text()).toContain('讀不到廣告名單')
    expect(button(wrapper, '重新載入')).toBeTruthy()
  })

  it('同步途中換了校區：舊校的同步回應不蓋掉新校的清單', async () => {
    const sync = deferred<MetaLeadListOut>()
    mockGet({
      '/admin/meta-leads': (path: string) =>
        path.includes('campus_key=minghua') ? list({ leads: [lead({ id: 'm1', campus_key: 'minghua', parent_name: '明華家長' })] }) : list(),
    })
    mockPost({ '/admin/meta-leads/sync': () => sync.promise })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    await button(wrapper, '立即同步')!.trigger('click')
    wrapper.findComponent(CampusSelect).vm.$emit('update:modelValue', 'minghua')
    await flushPromises()
    expect(wrapper.text()).toContain('明華家長')
    sync.resolve(list({ leads: [lead({ id: 'y9', parent_name: '義華同步回來的' })] }))
    await flushPromises()
    expect(wrapper.text()).toContain('明華家長')
    expect(wrapper.text()).not.toContain('義華同步回來的')
  })

  it('立即同步：用回應取代清單；回應帶 last_error 時提示警告', async () => {
    mockGet({ '/admin/meta-leads': list() })
    const post = mockPost({
      '/admin/meta-leads/sync': list({
        sync: { last_attempt_at: '2026-11-26T04:00:00Z', last_success_at: null, last_error: '讀取名單（HTTP 403、code 200）', last_count: null },
      }),
    })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    await button(wrapper, '立即同步')!.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/admin/meta-leads/sync', { campus_key: 'yihua' })
    expect(notifyWarning).toHaveBeenCalledWith('同步失敗：讀取名單（HTTP 403、code 200）')
  })

  it('轉成參觀案件：開補登對話框並帶入名單，建立後重新讀這一頁', async () => {
    const get = mockGet({
      '/admin/meta-leads': list(),
      '/admin/slots': [{ id: 'slot-1', campus_key: 'yihua', slot_date: '2099-10-01', start_time: '10:00:00', end_time: '11:00:00', capacity: 3, booked_count: 0, closed: false }],
    })
    const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'v1', status: 'confirmed', slot: { slot_date: '2099-10-01', start_time: '10:00:00', end_time: '11:00:00' } } as never)
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    await button(wrapper, '轉成參觀案件')!.trigger('click')
    await flushPromises()
    expect(document.body.querySelector<HTMLInputElement>('input[placeholder="例如：王媽媽"]')!.value).toBe('王媽媽')
    wrapper.findAllComponents({ name: 'ElSelect' }).find((select) => select.props('placeholder')?.startsWith('選擇場次'))!.vm.$emit('update:modelValue', 'slot-1')
    await flushPromises()
    get.mockClear()
    ;[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === '補登案件')!.click()
    await flushPromises()
    expect(post.mock.calls[0]![1]).toMatchObject({ meta_lead_id: 'l1', campus_key: 'yihua' })
    expect(get).toHaveBeenCalledWith('/admin/meta-leads?campus_key=yihua&status=new')
  })

  it('題目標籤與時間寫法', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T12:00:00+08:00')) // 資料是 2026 年；跨年後時間會多寫年份
    expect(questionLabel('孩子目前幾歲？')).toBe('孩子目前幾歲')
    expect(questionLabel('希望的時段?： ')).toBe('希望的時段')
    expect(questionLabel('email')).toBe('email')
    expect(questionLabel('？')).toBe('？')
    const now = new Date('2026-11-29T20:50:00+08:00').getTime()
    expect(shortWhen('2026-11-29T12:42:00Z', now)).toBe('20:42')
    expect(shortWhen('2026-11-27T16:50:00Z', now)).toBe('11/28 00:50')
    expect(shortWhen(null, now)).toBe('—')
    expect(submittedLabel('2026-11-29T12:25:00Z', now)).toBe('25 分鐘前送出・20:25')
    expect(submittedLabel('2026-11-27T16:50:00Z', now)).toBe('1 天前送出・11/28 00:50')
    expect(submittedLabel('2026-11-29T12:49:40Z', now)).toBe('剛剛送出・20:49')
    // 超過 30 天只寫日期，不重複寫兩次。
    expect(submittedLabel('2026-09-01T02:00:00Z', now)).toBe('2026/09/01 10:00 送出')
  })

  it('側欄「參觀預約」群組有廣告名單，三種有權限的角色看得到', () => {
    const item = navItem('meta-leads')!
    expect(item.path).toBe('/meta-leads')
    for (const role of ['super_admin', 'campus_admin', 'reception'] as const) {
      expect(canListNavItem(item, testUser(role, { campus_keys: ['yihua'] }), {})).toBe(true)
    }
  })
})

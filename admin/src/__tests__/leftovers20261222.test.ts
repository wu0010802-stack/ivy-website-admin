// 2026-12-22 優化盤點剩下的後台小問題：換校區殘留舊資料（#174 #176 #177）、LINE 開關互蓋、排程多讀一次。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import EditorSchedules from '../components/EditorSchedules.vue'
import CampusSelect from '../components/CampusSelect.vue'
import FacebookPostsView from '../views/FacebookPostsView.vue'
import LineNotificationsView from '../views/LineNotificationsView.vue'
import MetaLeadsView from '../views/MetaLeadsView.vue'
import VisitCalendarView from '../views/VisitCalendarView.vue'
import { api } from '../api/client'
import type { FacebookPostListOut, FacebookPostOut, LineGroupOut, LineSettingsOut, MetaLeadListOut } from '../api/types'
import { describeItem, itemLink } from '../utils/systemStatusFormat'
import type { ContentEditorState } from '../composables/useContentItem'
import { cleanup, deferred, mockGet, mockPost, mountWith } from './admissionsTestKit'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

const toCampus = (wrapper: VueWrapper, key: string) => wrapper.findComponent(CampusSelect).vm.$emit('update:modelValue', key)
const propsOf = (item: { props: () => unknown }) => item.props() as Record<string, unknown>
const locked = (item: { props: () => unknown }) => Boolean(propsOf(item).loading || propsOf(item).disabled)
const button = (wrapper: VueWrapper, label: string) => wrapper.findAll('button').find((b) => b.text() === label)

function post(id: string, campus: string, message: string): FacebookPostOut {
  return {
    id, campus_key: campus, source: 'facebook', message, posted_at: '2026-10-27T02:30:00Z', permalink_url: 'https://www.facebook.com/1_1',
    has_picture: false, has_video: false, status: 'new', article_id: null, handled_at: null,
  } as FacebookPostOut
}
function posts(items: FacebookPostOut[]): FacebookPostListOut {
  return {
    configured: true, instagram_enabled: false, sync_seconds: 3600,
    sync: { last_attempt_at: '2026-10-28T01:00:00Z', last_success_at: '2026-10-28T01:00:00Z', last_error: null, last_count: 1, instagram: null },
    counts: { new: 1, imported: 0, dismissed: 1 }, posts: items,
  }
}

describe('Facebook 貼文（#176）', () => {
  it('換校區：新校讀回來之前不再顯示舊校的貼文', async () => {
    const slow = deferred<FacebookPostListOut>()
    mockGet({ '/admin/facebook-posts': (path: string) => (path.includes('campus_key=minghua') ? slow.promise : posts([post('y1', 'yihua', '義華的貼文')])) })
    const { wrapper } = await mountWith(FacebookPostsView, { path: '/content/facebook-posts' })
    expect(wrapper.text()).toContain('義華的貼文')
    toCampus(wrapper, 'minghua')
    await flushPromises()
    expect(wrapper.text()).not.toContain('義華的貼文')
    slow.resolve(posts([post('m1', 'minghua', '明華的貼文')]))
    await flushPromises()
    expect(wrapper.text()).toContain('明華的貼文')
  })

  it('同步途中換了校區：舊校的回應不蓋掉新校的清單，提示寫出是哪一校', async () => {
    const sync = deferred<FacebookPostListOut>()
    mockGet({ '/admin/facebook-posts': (path: string) => posts([path.includes('campus_key=minghua') ? post('m1', 'minghua', '明華的貼文') : post('y1', 'yihua', '義華的貼文')]) })
    mockPost({ '/admin/facebook-posts/sync': () => sync.promise })
    const success = vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: () => {} }) as never)
    const { wrapper } = await mountWith(FacebookPostsView, { path: '/content/facebook-posts' })
    await button(wrapper, '立即同步')!.trigger('click')
    toCampus(wrapper, 'minghua')
    await flushPromises()
    sync.resolve(posts([post('y9', 'yihua', '義華同步回來的')]))
    await flushPromises()
    expect(wrapper.text()).toContain('明華的貼文')
    expect(wrapper.text()).not.toContain('義華同步回來的')
    expect(String(success.mock.calls[0]![0])).toMatch(/^義華.*已同步/)
  })

  it('換頁籤：頁籤留著、舊頁籤的貼文先拿掉；讀不到時有重新載入', async () => {
    const slow = deferred<FacebookPostListOut>()
    mockGet({ '/admin/facebook-posts': (path: string) => (path.includes('status=dismissed') ? slow.promise : posts([post('y1', 'yihua', '義華的貼文')])) })
    const { wrapper } = await mountWith(FacebookPostsView, { path: '/content/facebook-posts' })
    await wrapper.get('[aria-label="貼文狀態"]').findAll('input')[2]!.setValue(true)
    await flushPromises()
    expect(wrapper.text()).not.toContain('義華的貼文')
    expect(wrapper.find('[aria-label="貼文狀態"]').exists()).toBe(true)
    slow.reject(new Error('offline'))
    await flushPromises()
    expect(button(wrapper, '重新載入')).toBeTruthy()
  })
})

describe('廣告名單（#177）', () => {
  const list = (name: string): MetaLeadListOut => ({
    configured: true, sync_seconds: 3600,
    sync: { last_attempt_at: '2026-11-26T01:00:00Z', last_success_at: '2026-11-26T01:00:00Z', last_error: null, last_count: 1 },
    counts: { new: 1, converted: 0, dismissed: 1 },
    leads: [{
      id: name, campus_key: 'yihua', form_name: '參觀表單', platform: 'fb', is_organic: false, created_at: '2026-11-26T02:30:00Z',
      parent_name: name, phone: '0912345678', answers: [], status: 'new', visit_request_id: null, handled_at: null,
    }],
  }) as unknown as MetaLeadListOut

  it('換頁籤：新名單回來前不顯示上一個頁籤的人，也不說「沒有名單」；讀不到時有重新載入', async () => {
    const slow = deferred<MetaLeadListOut>()
    mockGet({ '/admin/meta-leads': (path: string) => (path.includes('status=dismissed') ? slow.promise : list('王媽媽')) })
    const { wrapper } = await mountWith(MetaLeadsView, { path: '/meta-leads' })
    expect(wrapper.text()).toContain('王媽媽')
    const tabs = wrapper.get('[aria-label="名單狀態"]').findAll('input')
    await tabs.find((tab) => tab.attributes('value') === 'dismissed')!.setValue(true)
    await flushPromises()
    expect(wrapper.text()).not.toContain('王媽媽')
    expect(wrapper.find('.ml-none').exists()).toBe(false)
    expect(wrapper.find('[aria-label="名單狀態"]').exists()).toBe(true)
    slow.reject(new Error('offline'))
    await flushPromises()
    expect(wrapper.text()).toContain('讀不到廣告名單')
    expect(button(wrapper, '重新載入')).toBeTruthy()
  })
})

describe('接待月曆（#174）', () => {
  it('換校區：新校讀回來之前，月曆與當天名單不留著舊校的場次', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-14T09:00:00+08:00'))
    const slow = deferred<unknown>()
    mockGet({
      '/admin/visit-calendar': (path: string) => (path.includes('campus_key=minghua') ? slow.promise : [{
        id: 's1', campus_key: 'yihua', slot_date: '2026-10-14', start_time: '14:00:00', end_time: '15:00:00', capacity: 3, closed: false, booked_count: 1,
        visits: [{ id: 'v1', status: 'confirmed', parent_name: '林爸爸', child_name: null, phone: '0912345678', source: 'phone' }],
      }]),
      '/admin/visit-schedule': { exceptions: [] },
    })
    const { wrapper } = await mountWith(VisitCalendarView, { path: '/visit-calendar?campus=yihua' })
    expect(wrapper.text()).toContain('林爸爸')
    toCampus(wrapper, 'minghua')
    await flushPromises()
    expect(wrapper.text()).not.toContain('林爸爸')
    slow.resolve([])
    await flushPromises()
    expect(wrapper.text()).not.toContain('林爸爸')
  })
})

describe('LINE 群組開關', () => {
  const group = (id: string, digest: boolean) => ({
    target_id: id, source_type: 'group', name: `群組 ${id}`, first_seen_at: '2026-11-01T01:00:00Z', last_seen_at: '2026-11-01T01:00:00Z', left_at: null,
    verified_at: '2026-11-02T01:00:00Z', kinds: ['visit_request_created'], digest_enabled: digest, mention_all_same_day: true, is_hq: false,
  }) as LineGroupOut
  const settings = (c1: boolean, c2: boolean) =>
    ({ enabled: true, webhook_url: null, groups: [group('C1', c1), group('C2', c2)], targets: [], accounts: [], parent_campuses: [] }) as unknown as LineSettingsOut

  it('連點兩個群組的開關：先送出、較晚回來的那份不會把另一個開關畫回去', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValueOnce(settings(true, true) as never).mockResolvedValue(settings(false, false) as never)
    const puts: Record<string, ReturnType<typeof deferred<unknown>>> = { C1: deferred(), C2: deferred() }
    vi.spyOn(api, 'put').mockImplementation(async (path: string) => puts[path.split('/').pop()!]!.promise as never)
    const { wrapper } = await mountWith(LineNotificationsView, { path: '/line-notifications' })
    const digest = (id: string) => wrapper.get(`[data-test="line-group-${id}-digest"]`).findComponent({ name: 'ElSwitch' })
    await digest('C1').get('.el-switch__input').trigger('click')
    await digest('C2').get('.el-switch__input').trigger('click')
    puts.C2!.resolve(settings(false, false))
    await flushPromises()
    // C1 的回應是在 C2 生效之前算的。
    puts.C1!.resolve(settings(false, true))
    await flushPromises()
    expect([digest('C1').props('modelValue'), digest('C2').props('modelValue')]).toEqual([false, false])
    expect(get.mock.calls.filter(([path]) => path === '/admin/line')).toHaveLength(2)
  })
})

describe('LINE 群組開關：重疊時的鎖', () => {
  it('另一個群組還在存時，剛存好的群組先不解鎖；重讀完再按，不會把剛存好的改回去', async () => {
    const group = (id: string, digest: boolean) => ({
      target_id: id, source_type: 'group', name: `群組 ${id}`, first_seen_at: '2026-11-01T01:00:00Z', last_seen_at: '2026-11-01T01:00:00Z', left_at: null,
      verified_at: '2026-11-02T01:00:00Z', kinds: ['visit_request_created'], digest_enabled: digest, mention_all_same_day: true, is_hq: false,
    }) as LineGroupOut
    const settings = (c1: boolean, c2: boolean) =>
      ({ enabled: true, webhook_url: null, groups: [group('C1', c1), group('C2', c2)], targets: [], accounts: [], parent_campuses: [] }) as unknown as LineSettingsOut
    vi.spyOn(api, 'get').mockResolvedValueOnce(settings(true, true) as never).mockResolvedValue(settings(false, false) as never)
    const slow = deferred<unknown>()
    const put = vi.spyOn(api, 'put').mockImplementation(async (path: string) => (path.endsWith('C2') ? slow.promise : settings(false, true)) as never)
    const { wrapper } = await mountWith(LineNotificationsView, { path: '/line-notifications' })
    const digest = (id: string) => wrapper.get(`[data-test="line-group-${id}-digest"]`)
    await digest('C2').get('.el-switch__input').trigger('click')
    await digest('C1').get('.el-switch__input').trigger('click')
    await flushPromises()
    // C1 已經存好，但畫面還是舊的：這時不能再按，不然會帶著舊的「每日摘要」送出去。
    const c1Switches = wrapper.get('[data-test="line-group-settings-C1"]').findAllComponents({ name: 'ElSwitch' })
    expect(c1Switches.every(locked)).toBe(true)
    slow.resolve(settings(false, false))
    await flushPromises()
    expect(c1Switches.some(locked)).toBe(false)
    const other = c1Switches.find((item: VueWrapper) => propsOf(item).modelValue === true)!
    await other.get('.el-switch__input').trigger('click')
    await flushPromises()
    expect(put.mock.calls.at(-1)![1]).toMatchObject({ digest_enabled: false })
  })
})

describe('編輯頁的排程清單', () => {
  it('內容讀回來之前不先問，讀回來後問一次', async () => {
    const loading = ref(false)
    const hasLoaded = ref(false)
    const loadSchedules = vi.fn(async () => {})
    const editor = {
      apiPath: ref('/admin/content-items/site_footer'), loading, hasLoaded, loadError: ref(null), schedules: ref([]),
      isPublished: ref(true), isDirty: ref(false), neverPublished: ref(false), loadSchedules,
    } as unknown as ContentEditorState
    const wrapper = mount(EditorSchedules, { props: { editor, named: '「頁尾」', canManage: true } })
    expect(loadSchedules).not.toHaveBeenCalled()
    loading.value = true
    await flushPromises()
    hasLoaded.value = true
    loading.value = false
    await flushPromises()
    expect(loadSchedules).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})

it('系統狀態：服務中斷時寫出還在自動重試的則數', () => {
  const row = (detail: Record<string, number>) => describeItem({ key: 'failed_outbox', level: 'info', detail } as never, 'notifications')
  expect(row({ count: 0, retrying: 0 })).toBe('沒有寄送失敗的通知')
  expect(row({ count: 0, retrying: 2 })).toBe('2 則寄信或 LINE 服務暫時有問題，還在自動重試')
  expect(row({ count: 1, retrying: 2 })).toBe('1 則通知自動重試後仍沒有送出；2 則寄信或 LINE 服務暫時有問題，還在自動重試')
  expect(itemLink({ key: 'failed_outbox', level: 'info', detail: { count: 0, retrying: 2 } } as never, 'notifications')).toEqual({ to: '/notifications', label: '重新寄送' })
})

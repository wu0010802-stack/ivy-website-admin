// 2026-12-22 操作紀錄：點進案件再返回，條件都還在；園方的說法搜得到；每週場次紀錄列出維持原樣的日期。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView, type RouteLocationRaw } from 'vue-router'
import ElementPlus from 'element-plus'
import AuditView from '../views/AuditView.vue'
import { api } from '../api/client'
import { AUDIT_SEARCH_MAX_TERMS, auditMetadataDetails, auditSearchTerms } from '../api/auditLabels'
import { historySearch, LIST_SEARCH_STATE } from '../api/searchHeader'
import { useAuthStore } from '../stores/auth'
import type { UserOut } from '../api/types'
import { auditSearchTermsOf, testUser } from './fixtures'

const wrappers: VueWrapper[] = []
afterEach(() => { wrappers.forEach(wrapper => wrapper.unmount()); wrappers.length = 0; vi.restoreAllMocks() })

const entry = {
  id: 'a1', actor_user_id: 'u-1', actor_email: 'amy@ivy.example', actor_display_name: '王小美', action: 'visit_request.reschedule', target_type: 'visit_request',
  target_id: 'case-1', target_label: null, target_exists: true, campus_key: 'yihua', metadata: {}, created_at: '2026-12-20T06:30:00Z',
}
const ACTORS = [
  { actor_user_id: 'u-1', email: 'amy@ivy.example', display_name: '王小美', last_at: '2026-12-20T01:00:00Z' },
  { actor_user_id: null, email: null, display_name: null, last_at: '2026-12-19T01:00:00Z' },
]
function mockAudit(rows: unknown[] = [entry]) {
  return vi.spyOn(api, 'get').mockImplementation(url => Promise.resolve(String(url).startsWith('/admin/audit-log/actors') ? ACTORS : rows) as Promise<never>)
}
async function openAudit(to: RouteLocationRaw, user: UserOut = testUser('super_admin')) {
  const pinia = createPinia()
  useAuthStore(pinia).user = user
  // 用 RouterView 掛：進出這一頁都走真的導覽，跟瀏覽器的上一頁一樣。
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/audit', component: AuditView },
    { path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) },
  ] })
  await router.push(to)
  await router.isReady()
  const wrapper = mount(RouterView, { global: { plugins: [pinia, router, ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return { router, wrapper }
}
const listCalls = (get: ReturnType<typeof mockAudit>) => get.mock.calls.filter(([url]) => !String(url).startsWith('/admin/audit-log/actors'))
const paramsOf = (call: readonly unknown[]) => Object.fromEntries(new URL(String(call[0]), 'http://x').searchParams)
const afterSearchDebounce = async () => { await new Promise(resolve => setTimeout(resolve, 330)); await flushPromises() }
const actorSelect = (wrapper: VueWrapper) => wrapper.findAllComponents({ name: 'ElSelect' }).find(select => select.attributes('data-test') === 'audit-actor-filter')!

describe('操作紀錄返回後條件還在', () => {
  it('條件寫進網址，搜尋字只放瀏覽歷程；從案件返回一次讀回全部，不先載預設', async () => {
    const get = mockAudit()
    const { router, wrapper } = await openAudit('/audit')
    await wrapper.get('.filter-search input').setValue('改期')
    await afterSearchDebounce()
    await wrapper.get('[data-test="audit-hide-logins"] input').setValue(true)
    actorSelect(wrapper).vm.$emit('update:modelValue', 'u-1')
    wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'yihua')
    wrapper.findComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', ['2026-12-01', '2026-12-20'])
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({
      search: '1', campus: 'yihua', actor: 'u-1', logins: 'hide', created_from: '2026-12-01', created_to: '2026-12-20',
    })
    expect(router.currentRoute.value.fullPath).not.toContain(encodeURIComponent('改期'))
    expect(historySearch(router.options.history.state)).toBe('改期')

    await router.push('/visit-requests/case-1')
    expect(wrapper.find('.filter-bar').exists()).toBe(false)
    get.mockClear()
    router.back()
    await flushPromises()
    expect((wrapper.get('.filter-search input').element as HTMLInputElement).value).toBe('改期')
    expect((wrapper.get('[data-test="audit-hide-logins"] input').element as HTMLInputElement).checked).toBe(true)
    expect(listCalls(get)).toHaveLength(1)
    expect(paramsOf(listCalls(get)[0]!)).toEqual({ campus_key: 'yihua', exclude_login: 'true', actor: 'u-1', created_from: '2026-12-01', created_to: '2026-12-20' })
    expect(auditSearchTermsOf(listCalls(get)[0]!)[0]).toBe('改期')
    await afterSearchDebounce()
    expect(listCalls(get)).toHaveLength(1)
  })

  it('操作者名單還沒讀到時，下拉不露出帳號代碼', async () => {
    let answer: (rows: unknown) => void = () => {}
    vi.spyOn(api, 'get').mockImplementation(url => (String(url).startsWith('/admin/audit-log/actors') ? new Promise<unknown>(resolve => { answer = resolve }) : Promise.resolve([entry])) as Promise<never>)
    const { wrapper } = await openAudit('/audit?actor=u-1')
    const labels = () => actorSelect(wrapper).findAllComponents({ name: 'ElOption' }).filter(option => option.props('value') === 'u-1').map(option => option.props('label'))
    expect(labels()).toEqual(['正在讀取…'])
    answer(ACTORS)
    await flushPromises()
    expect(labels()).toEqual(['王小美'])
  })

  it('網址帶到看不到的校區、壞掉的日期，退回可看的範圍，只讀一次', async () => {
    const get = mockAudit()
    const { router } = await openAudit('/audit?campus=renwu&created_from=abc&created_to=2026-12-20', testUser('campus_admin', { campus_keys: ['yihua', 'minghua'] }))
    expect(listCalls(get)).toHaveLength(1)
    expect(paramsOf(listCalls(get)[0]!)).toEqual({ campus_key: 'yihua' })
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('在這一頁再點側欄的「操作紀錄」：條件清掉、重新讀一次', async () => {
    const get = mockAudit()
    const { router, wrapper } = await openAudit({ path: '/audit', query: { search: '1', campus: 'yihua' }, state: { [LIST_SEARCH_STATE]: '改期' } })
    get.mockClear()
    await router.push('/audit')
    await flushPromises()
    expect((wrapper.get('.filter-search input').element as HTMLInputElement).value).toBe('')
    expect(listCalls(get)).toHaveLength(1)
    expect(paramsOf(listCalls(get)[0]!)).toEqual({})
    await afterSearchDebounce()
    expect(listCalls(get)).toHaveLength(1)
  })
})

describe('操作紀錄搜得到園方的說法', () => {
  it.each([
    ['沒來', 'no_show'],
    ['到了', 'completed'],
    ['改場次', 'visit_request.reschedule'],
    ['換場次', 'visit_request.reschedule'],
    ['首頁標語', 'home_hero'],
    ['換密碼', 'user.change_password'],
    ['更改密碼', 'user.change_password'],
  ])('「%s」原字放第一個，再帶 %s', (word, code) => {
    const terms = auditSearchTerms(word)
    expect(terms[0]).toBe(word)
    expect(terms).toContain(code)
    expect(terms.length).toBeLessThanOrEqual(AUDIT_SEARCH_MAX_TERMS)
  })

  it('搜不到時說這裡不記家長姓名，並連到參觀案件；沒有搜尋時不提', async () => {
    mockAudit([])
    const { wrapper } = await openAudit({ path: '/audit', query: { search: '1' }, state: { [LIST_SEARCH_STATE]: '王小明' } })
    const empty = wrapper.get('.el-empty')
    expect(empty.text().replace(/\s+/g, '')).toContain('這裡不記家長姓名；要看某位家長是誰處理的，請到參觀案件打開那一筆，看「最後處理」。')
    expect(empty.get('a').attributes('href')).toBe('/visit-requests')
    const plain = await openAudit('/audit')
    expect(plain.wrapper.get('.el-empty').text()).not.toContain('家長姓名')
  })
})

describe('每週場次的紀錄', () => {
  const lines = (slot_sync: Record<string, unknown>) => auditMetadataDetails({ slot_sync }, 'visit_schedule.update')
  it('有家長、維持原樣的那幾天寫出日期；舊紀錄沒有這一欄就照舊', () => {
    const detail = lines({ removed: 0, closed: 0, reopened: 0, capacity_updated: 0, kept_booked: 3, kept_booked_dates: ['2026-12-28', '2027-01-04'] })
    expect(detail.lines).toEqual(['場次：3 場已有家長排入，維持原樣', '維持原樣的日期：12/28、01/04'])
    expect(detail.others).toEqual([])
    const many = Array.from({ length: 15 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`)
    expect(lines({ kept_booked: 15, kept_booked_dates: many }).lines[1]).toMatch(/01\/12 等 15 天$/)
    expect(lines({ kept_booked: 2 }).lines).toEqual(['場次：2 場已有家長排入，維持原樣'])
  })
})

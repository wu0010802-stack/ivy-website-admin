import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import NotificationsView from '../views/NotificationsView.vue'
import { api } from '../api/client'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'

let wrapper: VueWrapper | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.restoreAllMocks(); vi.useRealTimers() })

function notice(id: string, kind: string, done_by?: string | null) {
  return {
    id, campus_key: 'minghua', kind, payload: { receipt_id: `case-${id}` }, parent_name: '曾媽媽',
    slot: { slot_date: '2026-12-30', start_time: '10:00:00', end_time: '11:00:00' },
    created_at: '2026-12-22T00:00:00Z', read_at: null, ...(done_by === undefined ? {} : { done_by }),
  }
}

async function metaLines(rows: ReturnType<typeof notice>[]) {
  vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
    if (path.includes('/counts')) return { total: rows.length, unread: rows.length, unread_by_campus: [] } as never
    if (path.includes('notification-outbox')) return { items: [], total: 0 } as never
    return rows as never
  })
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser('super_admin', { campus_keys: ['yihua', 'minghua'] })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push('/notifications')
  wrapper = mount(NotificationsView, { global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } } })
  await flushPromises()
  return wrapper.findAll('.notice__meta').map(line => line.text())
}

it('取消與改期寫出是家長還是園方做的，接在參觀時間後面', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T12:00:00+08:00')) // 資料是 2026 年；跨年後時間會多寫年份
  const lines = await metaLines([
    notice('a', 'visit_request_cancelled', 'parent'),
    notice('b', 'visit_request_cancelled', 'staff'),
    notice('c', 'visit_request_rescheduled', 'parent'),
    notice('d', 'visit_request_rescheduled', 'staff'),
  ])
  expect(lines.map(line => line.split('・').pop())).toEqual(['家長取消', '園方取消', '家長改期', '園方改期'])
  expect(lines[0]).toMatch(/^明華・參觀 12\/30.*・家長取消$/)
  // 通知的名稱不變：LINE 與 Email 共用同一組。
  expect(wrapper!.findAll('.notice__title').map(title => title.text())).toEqual(['參觀預約已取消', '參觀預約已取消', '參觀預約已改期', '參觀預約已改期'])
})

it('不知道是誰做的（舊通知）和其他種類照舊，不多寫', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T12:00:00+08:00')) // 資料是 2026 年；跨年後時間會多寫年份
  const lines = await metaLines([
    notice('a', 'visit_request_cancelled', null),
    notice('b', 'visit_request_rescheduled'),
    notice('c', 'visit_request_created', null),
  ])
  expect(lines).toHaveLength(3)
  for (const line of lines) expect(line).toMatch(/^明華・參觀 12\/30[^・]*$/)
})

// 2026-12-22 對話框打開後游標停在第一個要填的欄位（@opened 才聚焦，太早會被 Element Plus 拉回外框）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, type Component } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus from 'element-plus'
import UsersView from '../views/UsersView.vue'
import AccountView from '../views/AccountView.vue'
import PasskeyPanel from '../components/PasskeyPanel.vue'
import ChangePasswordDialog from '../components/ChangePasswordDialog.vue'
import { api, ApiError } from '../api/client'
import { authenticator } from '../api/passkey'
import { useAuthStore } from '../stores/auth'
import { testUser } from './fixtures'

const wrappers: VueWrapper[] = []
beforeEach(() => { localStorage.clear() })
afterEach(() => { wrappers.forEach(wrapper => wrapper.unmount()); wrappers.length = 0; vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function mountAt(component: Component, path: string, user = testUser('super_admin'), props: Record<string, unknown> = {}) {
  const pinia = createPinia()
  useAuthStore(pinia).user = user
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(component, {
    props, attachTo: document.body,
    global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}
const openDialog = (wrapper: VueWrapper) => wrapper.findAllComponents({ name: 'ElDialog' }).find(dialog => dialog.props('modelValue'))!
/** 重現實際的順序：Element Plus 先把焦點放到外框，動畫結束才發 opened。 */
async function finishOpening(wrapper: VueWrapper) {
  ;(document.activeElement as HTMLElement | null)?.blur()
  openDialog(wrapper).vm.$emit('opened')
  await flushPromises()
}
const REAUTH = new ApiError(403, { code: 'REAUTH_REQUIRED', message: '為了安全，請輸入目前的密碼' })

// 內容自己捲的對話框，關起來只是藏著，捲動位置會留到下一次：替下一位家長記聯絡時，一打開就停在最底，
// 看不到是在記哪個孩子。關掉就拆掉（destroy-on-close），每次都從最上面看起。
it('每個 dialog-fit 對話框都設了 destroy-on-close', () => {
  const sources = import.meta.glob('../**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const dialogs = Object.entries(sources).flatMap(([file, source]) =>
    [...source.matchAll(/<el-dialog\b(?:"[^"]*"|[^">])*>/g)].filter(([tag]) => tag.includes('dialog-fit')).map(([tag]) => ({ file, tag })))
  expect(dialogs.length).toBeGreaterThanOrEqual(9)
  expect(dialogs.filter(({ tag }) => !tag.includes('destroy-on-close')).map(({ file }) => file)).toEqual([])
})

describe('對話框打開後的焦點', () => {
  it('新增使用者：Email；兩個欄位多的對話框不超過畫面', async () => {
    vi.spyOn(api, 'get').mockResolvedValue([testUser('campus_admin', { id: 'u2', email: 'ca@ivy.example', campus_keys: ['yihua'] })] as never)
    const wrapper = await mountAt(UsersView, '/users')
    await wrapper.findAll('button').find(button => button.text() === '新增使用者')!.trigger('click')
    await flushPromises()
    await finishOpening(wrapper)
    expect(document.activeElement?.id).toBe('new-user-email')
    const fitted = wrapper.findAllComponents({ name: 'ElDialog' }).filter(dialog => dialog.props('top') === '5vh')
    expect(fitted).toHaveLength(2)
    expect(openDialog(wrapper).html()).toContain('dialog-fit')
  })

  it('使用者頁的「確認是你本人」：目前的密碼', async () => {
    vi.spyOn(api, 'get').mockResolvedValue([] as never)
    const wrapper = await mountAt(UsersView, '/users')
    ;(wrapper.vm as unknown as { reauth: { open: boolean } }).reauth.open = true
    await flushPromises()
    await finishOpening(wrapper)
    expect(document.activeElement).toBe(document.querySelector('[data-test="reauth-form"] input[type="password"]'))
  })

  it('我的帳號的「確認是你本人」：目前的密碼', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ google: true, line: false } as never)
    vi.spyOn(api, 'delete').mockRejectedValue(REAUTH)
    const wrapper = await mountAt(AccountView, '/account', testUser('reception', { campus_keys: ['yihua'], google_linked: true }))
    wrapper.getComponent({ name: 'ElPopconfirm' }).vm.$emit('confirm', new MouseEvent('click'))
    await flushPromises()
    await finishOpening(wrapper)
    expect(document.activeElement).toBe(document.querySelector('[data-test="reauth-form"] input[type="password"]'))
  })

  it('登記指紋前的「確認是你本人」：目前的密碼', async () => {
    vi.spyOn(authenticator, 'supported').mockReturnValue(true)
    vi.spyOn(api, 'get').mockResolvedValue([] as never)
    vi.spyOn(api, 'post').mockRejectedValue(REAUTH)
    const wrapper = await mountAt(PasskeyPanel, '/account', testUser('reception'), { enabled: true })
    await wrapper.get('[data-test="passkey-add"]').trigger('click')
    await flushPromises()
    await finishOpening(wrapper)
    expect(document.activeElement).toBe(document.querySelector('[data-test="passkey-reauth-form"] input[type="password"]'))
  })

  it('更改密碼：目前的密碼；觸控裝置不聚焦，免得跳出鍵盤', async () => {
    const wrapper = await mountAt(ChangePasswordDialog, '/', testUser('reception'), { modelValue: true })
    await finishOpening(wrapper)
    expect(document.activeElement?.getAttribute('autocomplete')).toBe('current-password')

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse'), media: query, addEventListener() {}, removeEventListener() {} }))
    await finishOpening(wrapper)
    expect(document.activeElement?.getAttribute('autocomplete')).not.toBe('current-password')
  })
})

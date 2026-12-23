import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import { useAuthStore } from '../stores/auth'
import DashboardView from '../views/DashboardView.vue'
import VisitCalendarView from '../views/VisitCalendarView.vue'
import { api } from '../api/client'
import { testUser } from './fixtures'

// 2026-09-26 端到端 axe 檢查（tests/stack/a11y.spec.ts）抓到的結構問題，這裡在單元測試
// 先擋一次，不用等 Playwright 才發現。

const wrappers: VueWrapper[] = []
afterEach(() => { wrappers.forEach((wrapper) => wrapper.unmount()); wrappers.length = 0; vi.restoreAllMocks() })

async function mountAt(path: string, component: ReturnType<typeof defineComponent>) {
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser('super_admin', { id: 'local-test', email: 'test@example.invalid', campus_keys: [] })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path, component },
      { path: '/:rest(.*)', component: defineComponent({ template: '<div />' }) },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount({ template: '<router-view />' }, { global: { plugins: [pinia, router, ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('接待月曆的 grid 結構', () => {
  it('星期列與每一週都是 role=row，格子不直接掛在 grid 底下', async () => {
    vi.spyOn(api, 'get').mockResolvedValue([] as never)
    const wrapper = await mountAt('/visit-calendar', VisitCalendarView as never)
    const grid = wrapper.find('[role="grid"]')
    const rows = grid.findAll(':scope > [role="row"]')
    // 一列星期、之後每週一列（該月有幾週就幾列，2026-12-22）。
    expect(rows.length).toBeGreaterThanOrEqual(5)
    expect(rows[0]!.findAll('[role="columnheader"]')).toHaveLength(7)
    for (const row of rows.slice(1)) expect(row.findAll('[role="gridcell"]')).toHaveLength(7)
    expect(grid.findAll(':scope > [role="gridcell"], :scope > [role="columnheader"]')).toHaveLength(0)
  })
})

describe('總覽的本週五校', () => {
  // 2026-10-06 行程板：兩格大數字換成本週五校小表，欄標題與列標題都是 th（報讀器唸得出「義華 已預約 5」）。
  it('表頭 th 有 scope=col，每列校名是 scope=row', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      today_visits: 1, pending_follow_up: 0, pending_publish: 0, campuses_without_active_booking: [], failed_notifications: 0,
      week_campuses: [{ campus_key: 'yihua', mode: 'slots', booked: 5, open: 7 }, { campus_key: 'minghua', mode: 'paused', booked: 0, open: null }],
    } as never)
    const wrapper = await mountAt('/', DashboardView as never)
    expect(wrapper.find('.dash__summary').exists()).toBe(false)
    const table = wrapper.get('.dash__week table')
    for (const th of table.findAll('thead th')) expect(th.attributes('scope')).toBe('col')
    const rows = table.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.get('th').attributes('scope')).toBe('row')
  })
})

describe('開關都有可及名稱', () => {
  // Element Plus 的 el-switch 不會把 active-text 接成 input 的 label（axe label 規則）。
  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path)
      return entry.name.endsWith('.vue') ? [path] : []
    })
  }

  it('每個 <el-switch> 都帶 aria-label', () => {
    const root = join(__dirname, '..')
    const missing = sources(root).flatMap((file) => {
      const tags = readFileSync(file, 'utf8').match(/<el-switch\b[^>]*>/g) ?? []
      return tags.filter((tag) => !/\saria-label=|\s:aria-label=/.test(tag)).map(() => file.slice(root.length + 1))
    })
    expect(missing).toEqual([])
  })
})

describe('段落連結與觸控的數字欄（style.css）', () => {
  const css = readFileSync(join(__dirname, '..', 'style.css'), 'utf8')

  it('頁首說明與提示裡的連結有底線，不只靠顏色分辨（WCAG 1.4.1）', () => {
    const rule = /\.page-lead a,\s*\.hint a,\s*\.field-help a\s*\{[^}]*text-decoration:\s*underline/
    expect(css).toMatch(rule)
  })

  it('觸控裝置拿掉右側上下疊的小微調鈕，改直接輸入', () => {
    const coarse = css.slice(css.indexOf('@media (pointer: coarse)'))
    const block = coarse.slice(0, coarse.indexOf('\n}\n'))
    expect(block).toMatch(/\.el-input-number\.is-controls-right \.el-input-number__increase,\s*\.el-input-number\.is-controls-right \.el-input-number__decrease \{ display: none; \}/)
  })
})

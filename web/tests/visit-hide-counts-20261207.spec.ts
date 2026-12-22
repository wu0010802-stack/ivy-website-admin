// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref, watch, type App } from 'vue'

// 2026-12-07 使用者要求：預約月曆的格子不寫當天還有幾場，場次列不寫「尚可預約 N 組」（預約頁與改期頁都一樣）。
// 額滿的場次本來就不會列出來（VisitForm／useParentVisit 用 remaining > 0 過濾），拿掉的只是數字。
// happy-dom 換掉了全域 URL，路徑用 node:path 解析。
const here = dirname(fileURLToPath(import.meta.url))
const read = (path: string) => readFileSync(resolve(here, path), 'utf8')

for (const [name, fn] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, fn)
const { default: VisitDatePicker } = await import('../app/components/VisitDatePicker.vue')

let app: App | null = null
afterEach(() => { app?.unmount(); app = null; document.body.innerHTML = '' })

async function mountPicker() {
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp({ render: () => h(VisitDatePicker, { modelValue: '', counts: { '2026-11-02': 2, '2026-11-03': 1 } }) })
  app.mount(host)
  await nextTick()
  return host
}

describe('預約月曆不寫當天還有幾場', () => {
  it('開放的日子只有日期數字，讀螢幕唸「可預約」、不唸場數', async () => {
    const host = await mountPicker()
    const open = [...host.querySelectorAll<HTMLElement>('.visit-day.is-open')]
    expect(open.map((cell) => cell.textContent!.trim())).toEqual(['2', '3'])
    expect(host.querySelector('.visit-day small')).toBeNull()
    const labels = [...host.querySelectorAll<HTMLInputElement>('.visit-day.is-open input')].map((input) => input.getAttribute('aria-label'))
    expect(labels).toHaveLength(2)
    for (const label of labels) {
      expect(label).toMatch(/，可預約$/)
      expect(label).not.toMatch(/\d+ 場/)
    }
  })

  it('只有 counts 裡有的日子可以選', async () => {
    const host = await mountPicker()
    expect([...host.querySelectorAll<HTMLInputElement>('input[name="visitDate"]')].map((input) => input.value)).toEqual(['2026-11-02', '2026-11-03'])
  })
})

describe('場次列不寫還剩幾組', () => {
  it.each([
    ['預約頁', '../app/components/VisitForm.vue', '<span>{{ slotTime(slot) }}</span></label>'],
    ['改期頁', '../app/pages/visit/manage.vue', '<span>{{ slotRange(slot) }}</span></label>'],
  ])('%s的場次只寫時間', (_name, path, option) => {
    const source = read(path)
    expect(source).toContain(option)
    expect(source).not.toContain('尚可預約')
    expect(source).not.toMatch(/\{\{\s*slot\.remaining\s*\}\}/)
  })

  it('額滿的場次仍然不列出來', () => {
    expect(read('../app/components/VisitForm.vue')).toContain('slots.filter(slot => slot.remaining > 0)')
    expect(read('../app/composables/useParentVisit.ts')).toContain('result.filter(slot => slot.remaining > 0')
  })
})

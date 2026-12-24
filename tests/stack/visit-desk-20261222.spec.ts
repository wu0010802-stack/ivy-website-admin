import { expect, test, type Page } from '@playwright/test'
import { adminApi, taipeiDate, type SlotOut, type VisitSummary } from './api'
import { expectNoHorizontalOverflow, gotoAdmin, openAs, searchVisitList } from './pages'

// 後台 UI/UX（2026-12-22）裡單元測試量不到的版面與捲動：看完一筆返回原位、當天名單在月曆右邊、
// 補登對話框在矮螢幕上標題與按鈕都在畫面內、日期欄打民國年。
// 檔名以 visit- 開頭，排在預約與招生的主流程之後；用崇德校，不佔兩個主流程校區的名額。
const CAMPUS = 'chongde'
const DAY = taipeiDate(26)
const PARENT = '返回原位家長'
const FAMILIES = 9

test.beforeAll(async () => {
  const api = await adminApi('super_admin')
  // 前面的測試失敗時 beforeAll 會再跑一次：已經建過就不重複建。
  const existing = await api.get<VisitSummary[]>(`/admin/visit-requests?q=${encodeURIComponent(PARENT)}`)
  if (!existing.length) {
    const slot = await api.send<SlotOut>('POST', `/admin/slots?campus_key=${CAMPUS}`, {
      slot_date: DAY, start_time: '09:20:00', end_time: '10:20:00', capacity: FAMILIES + 1,
    })
    for (let i = 1; i <= FAMILIES; i++) {
      await api.send('POST', '/admin/visit-requests', {
        campus_key: CAMPUS, source: 'phone', slot_id: slot.id, parent_name: `${PARENT}${i}`, phone: `091200088${i}`, child_name: `返回寶${i}`,
      }, { 'Idempotency-Key': `e2e-visit-desk-${i}` })
    }
  }
  await api.dispose()
})

const scrollTop = (page: Page) => page.evaluate(() => Math.round(window.scrollY))
const awayFrom = (page: Page, top: number) => async () => Math.abs((await scrollTop(page)) - top)

test('案件列表：看完一筆返回、或重新整理，清單回到剛才的位置，搜尋字還在', async ({ browser }) => {
  // 1280 以下沒有右側預覽，點一列就進案件頁。
  const { context, page } = await openAs(browser, 'super_admin', { viewport: { width: 1100, height: 640 } })
  await gotoAdmin(page, '/visit-requests', '參觀案件')
  await searchVisitList(page, PARENT)
  const rows = page.locator('.visit-row')
  await expect(rows).toHaveCount(FAMILIES)
  await rows.last().scrollIntoViewIfNeeded()
  const before = await scrollTop(page)
  expect(before, '清單要比畫面高，這一條才量得到東西').toBeGreaterThan(100)

  await rows.last().locator('a.visit-row__main').click()
  await expect(page.getByRole('heading', { level: 1, name: '案件明細' })).toBeVisible()
  await page.getByRole('button', { name: '參觀案件（接下來）' }).click()
  await expect(rows).toHaveCount(FAMILIES)
  await expect(page.getByRole('textbox', { name: /搜尋家長/ })).toHaveValue(PARENT)
  await expect.poll(awayFrom(page, before)).toBeLessThan(40)

  await page.reload()
  await expect(rows).toHaveCount(FAMILIES)
  await expect.poll(awayFrom(page, before)).toBeLessThan(40)
  await context.close()
})

test('案件列表 1280×600：右側留給預覽，電話仍在名字右邊自成一欄', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'super_admin', { viewport: { width: 1280, height: 600 } })
  await gotoAdmin(page, '/visit-requests', '參觀案件')
  await searchVisitList(page, PARENT)
  const rows = page.locator('.visit-row')
  await expect(rows).toHaveCount(FAMILIES)
  const phones = await rows.evaluateAll((list) => list.map((row) => {
    const who = row.querySelector('.visit-row__who')!.getBoundingClientRect()
    const phone = row.querySelector('.visit-row__phone')!.getBoundingClientRect()
    return { beside: phone.left >= who.right && phone.top < who.bottom, x: Math.round(phone.left) }
  }))
  expect(phones.every((phone) => phone.beside)).toBe(true)
  expect(new Set(phones.map((phone) => phone.x)).size).toBe(1)
  await expectNoHorizontalOverflow(page)
  await context.close()
})

test('參觀場次 1470×623：當天名單在月曆右邊；重新整理還在同一天；方向鍵換日', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'super_admin', { viewport: { width: 1470, height: 623 } })
  await gotoAdmin(page, `/visit-calendar?campus=${CAMPUS}&day=${DAY}`, '參觀場次')
  const panel = page.locator('.calendar__detail')
  const title = panel.getByRole('heading', { level: 2 })
  await expect(title).toContainText(DAY.replaceAll('-', '/'))
  await expect(panel.locator('.calendar__visit-name')).toHaveCount(FAMILIES)
  const calendar = (await page.locator('.panel.calendar').boundingBox())!
  const side = (await panel.boundingBox())!
  expect(side.x).toBeGreaterThanOrEqual(calendar.x + calendar.width)
  expect(side.y).toBeLessThan(calendar.y + 40)
  await expectNoHorizontalOverflow(page)

  await page.reload()
  await expect(title).toContainText(DAY.replaceAll('-', '/'))

  await expect(page.locator('.calendar__day[tabindex="0"]')).toHaveCount(1)
  await page.locator('.calendar__day[aria-selected="true"]').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(new RegExp(`day=${taipeiDate(27)}`))
  await expect(page.locator('.calendar__day:focus')).toHaveAttribute('aria-selected', 'true')
  await context.close()
})

test('補登案件 1280×600：從那一場打開就帶好場次；標題與按鈕都在畫面內；生日打民國年換成西元', async ({ browser }) => {
  // 這一天可能還有崇德每週固定場次排出來的別場：指定上面建的 09:20 那一場。
  const { context, page } = await openAs(browser, 'super_admin', { viewport: { width: 1280, height: 600 } })
  await gotoAdmin(page, `/visit-calendar?campus=${CAMPUS}&day=${DAY}`, '參觀場次')
  await page.locator('.calendar__detail').getByRole('button', { name: /^補登案件到.*09:20/ }).click()
  const dialog = page.getByRole('dialog', { name: '補登參觀案件' })
  await expect(dialog).toContainText(`已選：${DAY.replaceAll('-', '/')}`)
  const inside = async (name: string) => {
    const box = await dialog.getByRole('button', { name, exact: true }).boundingBox()
    return Boolean(box && box.y >= 0 && box.y + box.height <= 600)
  }
  await expect.poll(() => inside('補登案件')).toBe(true)
  await expect.poll(async () => ((await dialog.locator('.el-dialog__header').boundingBox())?.y ?? -1) >= 0).toBe(true)

  const birthday = dialog.locator('.date-input input')
  await birthday.fill('111/05/03')
  await birthday.press('Enter')
  await expect(birthday).toHaveValue('2022-05-03')
  await expect(dialog).toContainText('民國：111')
  await context.close()
})

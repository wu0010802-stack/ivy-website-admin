import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { submitPublicRequest } from './api'
import { expectNoHorizontalOverflow, gotoAdmin, openAs } from './pages'
import { ROOT, SLOTS_CAMPUS } from './stack-env'

// 2026-10-13：成效統計的「各校預約」「預約孩子的班別」搬到招生入學 → 統計分析 → 參觀預約；
// 成效統計只留官網瀏覽與速度。2026-10-16 統計分析抽成獨立的招生統計頁，只有總管理者看得到。
// 2026-11-20 招生統計分成四類：這一頁在「參觀預約」類底下，分頁改名「預約成效」，第一張表改名「各校預約」；
// 不分入學學年學期的分頁，頁首的學年學期整個不出現（原本是停用並寫一句說明）。家長在官網送出一筆預約後，參觀預約子分頁的各面板都在、
// 入學學年學期停用，1440／390 不橫向溢出；截圖存 output/playwright/（給人看，不比對像素）。

const SHOTS = path.join(ROOT, 'output/playwright')
const BOOKING_PATH = `/admissions-stats?campus=${SLOTS_CAMPUS}&sub=booking`
const VIEWPORTS = [
  { name: '1440', device: { viewport: { width: 1440, height: 900 } } },
  { name: '390', device: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
] as const

// 公開送單每來源每校每小時 5 筆，整套 stack 裡義華已經有好幾支 spec 在送：這筆用自己的來源，不吃掉別支的額度
// （2026-10-13 第一次上 CI 時就把 roles.spec.ts 的送單擠到 429）。
test.beforeAll(async () => {
  await submitPublicRequest(SLOTS_CAMPUS, '參觀預約統計家長', '0912000813', { forwardedFor: '198.51.100.41' })
})

async function openBookingStats(page: Page): Promise<void> {
  await gotoAdmin(page, BOOKING_PATH, '招生統計')
  await expect(page.getByRole('button', { name: '參觀預約', pressed: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: '預約成效', selected: true })).toBeVisible()
  await expect(page.locator('.funnel__row').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
}

for (const { name, device } of VIEWPORTS) {
  test(`${name}px：招生統計 → 參觀預約有原本各校預約與班別的面板`, async ({ browser }) => {
    const { context, page } = await openAs(browser, 'super_admin', device)
    await openBookingStats(page)
    for (const heading of [/^各校預約/, /^預約結果・義華校/, /^預約流程/, /^每日變化・義華校/, /^預約孩子的班別・義華校/, /^依來源/, /^預約鈕點擊/]) {
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
    }
    // 送出的那一筆算在「已送出需求」：至少 1。
    await expect(page.locator('.funnel__row').first().locator('.funnel__value')).not.toHaveText('0')
    // 招生統計的範圍說明只屬於招生子分頁。
    await expect(page.getByText('統計範圍：')).toHaveCount(0)
    // 這一頁不分入學學年學期：頁首只剩校區，學年學期不出現。
    await expect(page.getByText('資料時間')).toHaveCount(0)
    if (name === '1440') {
      await expect(page.locator('.admissions__filters').getByRole('combobox', { name: '校區' })).toBeVisible()
      await expect(page.locator('.admissions__filters').getByRole('combobox', { name: '入學學年' })).toHaveCount(0)
      await expect(page.locator('.admissions__filters').getByRole('combobox', { name: '入學學期' })).toHaveCount(0)
    } else {
      await expect(page.locator('.admissions__summary')).not.toContainText('學年')
    }
    // 更新時間在分頁頂端寫一次（「開站至今」選單上已經寫了，那一行不重複期間）。
    await expect(page.locator('[data-test="booking-meta"]')).toContainText('更新')
    await expectNoHorizontalOverflow(page)
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: path.join(SHOTS, `booking-stats-${name}.png`), fullPage: true })
    await context.close()
  })
}

test('分校管理者看不到招生統計：側欄沒有，直接開網址被導回營運總覽，參觀預約統計的 API 回 403', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'campus_admin')
  await gotoAdmin(page, `/admissions?campus=${SLOTS_CAMPUS}`, '招生入學')
  const nav = page.getByRole('navigation', { name: '主選單' })
  await expect(nav.getByRole('link', { name: '招生入學' })).toBeVisible()
  await expect(nav.getByRole('link', { name: '招生統計' })).toHaveCount(0)
  await page.goto(`/admin${BOOKING_PATH}`)
  await expect(page.getByRole('heading', { level: 1, name: '營運總覽' })).toBeVisible()
  await expect(page.getByText('你的帳號沒有「招生統計」的權限', { exact: false })).toBeVisible()
  const response = await page.request.get(`/api/website/v1/admin/analytics/booking-outcomes`)
  expect(response.status()).toBe(403)
  await context.close()
})

for (const { name, device } of VIEWPORTS) {
  // 2026-11-12 起成效統計分幾類（按鈕群組，不是 role=tab）；舊連結的 ?tab=booking 認不得，回到第一類
  // （2026-12-23 起是「總覽」：線上預約只有合計與各校筆數，流程、結果、班別都在招生統計）。
  test(`${name}px：成效統計沒有參觀預約的統計，舊連結回到總覽`, async ({ browser }) => {
    const { context, page } = await openAs(browser, 'super_admin', device)
    await gotoAdmin(page, '/analytics?tab=booking', '成效統計')
    await expect(page.getByRole('button', { name: '總覽', pressed: true })).toBeVisible()
    await expect(page.locator('[data-test="overview-lede"]')).toBeVisible()
    await expect(page.locator('[data-test="overview-figure-sessions"]')).toBeVisible()
    // 另一頭的「網站狀況」也開得起來。
    await page.getByRole('button', { name: '網站狀況' }).click()
    await expect(page.getByRole('heading', { level: 2, name: /^網頁速度/ })).toBeVisible()
    await page.getByRole('button', { name: '總覽' }).click()
    await expect(page.getByRole('tab')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /預約流程|預約結果|預約孩子的班別/ })).toHaveCount(0)
    await expectNoHorizontalOverflow(page)
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: path.join(SHOTS, `analytics-overview-${name}.png`), fullPage: true })
    await context.close()
  })
}

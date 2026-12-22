import { expect, test, type Page } from '@playwright/test'
import { openAs } from './pages'
import { WEB_ORIGIN } from './stack-env'

// 2026-12-22：上一頁回到 404 是整頁空白、鍵盤進頁首整頁跳回頂端（修法與測試摘自 PR #77）。
test('從 404 頁點站內連結離開再按上一頁：404 照常顯示，不是白畫面', async ({ page }) => {
  for (const path of ['/news/no-such-article-20261222', '/visit/no-such-campus', '/no-such-page-20261222']) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: '找不到這一頁' })).toBeVisible()
    await page.locator('main.error-page').getByRole('link', { name: /預約參觀/ }).click()
    await expect(page).toHaveURL(`${WEB_ORIGIN}/visit`)
    await page.goBack()
    await expect(page).toHaveURL(`${WEB_ORIGIN}${path}`)
    await expect(page.getByRole('heading', { level: 1, name: '找不到這一頁' }), path).toBeVisible()
  }
})

async function shiftTabIntoPill(page: Page) {
  // 捲過頁首收合的門檻，從 main 第一個可聚焦的元素（不捲動地聚焦）往回按一次 Shift+Tab，焦點進膠囊。
  await page.evaluate(() => window.scrollTo(0, 400))
  await expect(page.locator('header.header')).toHaveAttribute('data-state', 'compact')
  await page.evaluate(() => {
    document.querySelector('main')!.querySelector<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]')!.focus({ preventScroll: true })
  })
  await page.keyboard.press('Shift+Tab')
}

for (const [label, path, viewport] of [
  ['桌機 1440 /about', '/about', { width: 1440, height: 900 }],
  ['手機 390 /environment', '/environment', { width: 390, height: 844 }],
] as const) {
  test(`${label}：捲動後用 Shift+Tab 進頁首膠囊，頁面不跳回頂端、焦點留在膠囊裡`, async ({ browser }) => {
    const { context, page } = await openAs(browser, null, { viewport, ...(viewport.width < 900 ? { isMobile: true, hasTouch: true } : {}) })
    await page.goto(path, { waitUntil: 'networkidle' })
    await shiftTabIntoPill(page)
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.header-pill')))).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(40)
    await expect(page.locator('header.header')).toHaveAttribute('data-state', 'compact')
    await context.close()
  })
}

test('矮視窗展開選單：鍵盤往回走，焦點所在的連結都在選單看得到的範圍裡', async ({ browser }) => {
  const { context, page } = await openAs(browser, null, { viewport: { width: 1366, height: 625 } })
  await page.goto('/about', { waitUntil: 'networkidle' })
  await page.evaluate(() => window.scrollTo(0, 400))
  await page.locator('.header-pill [aria-controls="menu-panel"]').click()
  const panel = page.locator('#menu-panel')
  await expect(panel).toBeVisible()
  // 從最後一個連結一路 Shift+Tab 回到第一個。
  await panel.locator('a[href], button').last().focus()
  const total = await panel.locator('a[href], button').count()
  const hidden: string[] = []
  for (let step = 0; step < total - 1; step += 1) {
    await page.keyboard.press('Shift+Tab')
    const state = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      const box = document.querySelector('#menu-panel')!.getBoundingClientRect()
      if (!el.closest('#menu-panel')) return null
      const rect = el.getBoundingClientRect()
      const shown = Math.min(rect.bottom, box.bottom, innerHeight) - Math.max(rect.top, box.top, 0)
      return { text: el.innerText.trim().slice(0, 12), ratio: shown / rect.height }
    })
    if (!state) break
    if (state.ratio < 0.9) hidden.push(`${state.text} ${state.ratio.toFixed(2)}`)
  }
  expect(hidden).toEqual([])
  await context.close()
})

import { test, expect } from '@playwright/test'

// 2026-12-22：在預約頁選校的那一刻斷線（電梯、捷運），整頁變空白，網路恢復也回不來。
// 原因是選校會改網址（/visit → /visit/<校>），usePublishedSite 跟著網址重抓全站內容，抓失敗時頁面沒有內容可畫。
// 換校不需要重抓全站內容；讀不到場次時也要留在頁面上，說得出下一步。
test('選校時斷線：頁首與預約頁都還在，網路恢復後可以繼續', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('ivy-entrance-a-seen', '1'))
  let offline = false
  await page.route('**/api/**', route => (offline ? route.abort('internetdisconnected') : route.continue()))
  await page.goto('/visit', { waitUntil: 'networkidle' })
  const choice = page.locator('a[href="/visit/yihua"]').first()
  await expect(choice).toBeVisible()

  offline = true
  await choice.click()
  await expect(page).toHaveURL(/\/visit\/yihua/)
  // 逾時與自動重讀都跑過一輪之後，畫面仍然在。
  await page.waitForTimeout(3_000)
  await expect(page.locator('header').first()).toBeVisible()
  await expect(page.locator('main')).toBeVisible()
  await expect(page.locator('main')).toContainText('義華')

  offline = false
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.locator('main')).toContainText('義華')
})

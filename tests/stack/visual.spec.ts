import { expect, test, type Locator, type Page } from '@playwright/test'
import { adminApi, findVisit, submitPublicRequest } from './api'
import { gotoAdmin } from './pages'
import { SECOND_CAMPUS, storageStatePath } from './stack-env'

// 後台關鍵頁面的像素回歸（計畫 Task 11）。資料固定（每次重建的測試庫＋這裡自己建的
// 案件），動畫由 config 關掉；伺服器產生的時間與隨其他測試變動的數字一律遮罩。
// 基準圖在 macOS 系統字型下拍（tests/stack/visual.spec.ts-snapshots/），其他平台只跑流程
// 不比對（playwright.stack.config.ts 的 ignoreSnapshots）。刻意改版後更新：
//   npm run test:e2e:stack -- visual --update-snapshots

const PARENT = '畫面基準家長'

/** 每張圖都要遮的：數字（其他測試會改變）、所有時間。 */
function dynamicParts(page: Page): Locator[] {
  return [page.locator('time'), page.locator('.num')]
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle')
  // 等 Element Plus 的 loading 遮罩與訊息都消失。
  await expect(page.locator('.el-loading-mask')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}

test.describe('後台畫面基準', () => {
  test.use({ storageState: storageStatePath('super_admin') })
  let visitId = ''

  test.beforeAll(async () => {
    await submitPublicRequest(SECOND_CAMPUS, PARENT, '0912000551')
    const api = await adminApi('super_admin')
    visitId = (await findVisit(api, PARENT)).id
    await api.dispose()
  })

  test('案件明細', async ({ page }) => {
    await gotoAdmin(page, `/visit-requests/${visitId}`, '案件明細')
    await expect(page.getByRole('heading', { level: 2, name: PARENT })).toBeVisible()
    await settle(page)
    await expect(page).toHaveScreenshot('visit-detail.png', {
      // 送出時間、「還有 N 天」與同意時間是伺服器當下時間；時間線內文的參觀日期、家長管理連結的有效期限也隨日期變。
      mask: [
        ...dynamicParts(page),
        page.locator('.case-hero__sub'),
        page.locator('.case-hero__relative'),
        page.locator('.case-facts dd', { hasText: /家長勾選同意|不需勾選同意/ }),
        page.locator('.case-timeline .timeline__text, .case-timeline .timeline__change'),
        page.getByText(/目前連結有效到/),
      ],
    })
  })

  test('各校預約方式', async ({ page }) => {
    await gotoAdmin(page, '/booking', '各校預約方式')
    await settle(page)
    // 頁首「內容通知未讀」鈕有沒有出現取決於 content-flow 是否先跑（順序相依）；遮罩只能塗色、擋不住
    // 「有或沒有」的差異，所以截圖時隱藏（visibility 不改版面），也不遮罩它裡面的 .num。
    // 這裡的 style 會取代 config 的 style，所以 config 原本那條要一併帶上。
    await expect(page).toHaveScreenshot('booking-settings.png', {
      mask: [page.locator('time'), page.locator('.num:not(.top__alert-count)')],
      style: '.top__alerts { visibility: hidden !important; } .top__alert, .top__alert * { visibility: hidden !important; }',
    })
  })

  test('五校介紹（崇德，其他測試不會改）', async ({ page }) => {
    await gotoAdmin(page, '/content/campus-profile?campus=chongde', '五校介紹')
    await expect(page.getByRole('textbox', { name: '校名' })).not.toHaveValue('')
    // 右側官網預覽：先等到連上（狀態字固定成「預覽的是還沒存的修改」），只把 iframe 裡的官網頁面藏起來
    // （影片、輪播、WebGL，內容與載入時機都不固定）；預覽欄的分頁、桌機／手機切換、狀態字與底下黏住的動作列
    // 仍然留在基準裡。不用 mask：預覽欄的下緣延伸到動作列後面，整欄遮罩會把「儲存草稿／排程發布／發布到官網」
    // 也遮掉。visibility 不改版面。這裡用 addStyleTag 而不是 toHaveScreenshot 的 style：實測 style 選項
    // 對 .live-preview__frame 不生效（iframe 內容照樣畫進截圖），addStyleTag 才藏得掉。
    await expect(page.getByRole('complementary', { name: '官網預覽' }).getByText('預覽的是還沒存的修改')).toBeVisible({ timeout: 30_000 })
    await page.addStyleTag({ content: '.live-preview__frame { visibility: hidden !important; }' })
    await settle(page)
    await expect(page).toHaveScreenshot('campus-profile.png', {
      mask: [...dynamicParts(page), page.locator('.editor__status')],
    })
  })

  test('使用者', async ({ page }) => {
    await gotoAdmin(page, '/users', '使用者')
    await settle(page)
    // 「最後登入」是當天的日期，不是 <time>，另外遮。
    await expect(page).toHaveScreenshot('users.png', { mask: [...dynamicParts(page), page.locator('[data-test="last-login"]')] })
  })
})

test('後台登入頁', async ({ page }) => {
  // 問候語（早安／午安／晚安）、日期與頁尾年份跟著台灣時間走（2026-11-19 登入頁改版）：
  // 固定在某個週四早上，基準圖才不會隨拍攝時刻改變。
  await page.clock.setFixedTime(new Date('2026-11-19T09:30:00+08:00'))
  await page.goto('/admin/login')
  await expect(page.getByRole('button', { name: /登入/ }).first()).toBeVisible()
  await settle(page)
  await expect(page).toHaveScreenshot('login.png')
})

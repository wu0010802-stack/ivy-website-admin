import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { adminApi } from './api'
import { answerMessageBox, gotoAdmin } from './pages'
import { ROOT, storageStatePath } from './stack-env'

// 素材（計畫 Task 11 A23、A24）：素材庫上傳 → 內容頁從素材庫選圖 → 發布 → 官網用新照片。
test.use({ storageState: storageStatePath('super_admin') })

const FILE_NAME = 'e2e-about-photo.webp'
const ALT = '端到端測試：孩子們笑著指向前方'

test('素材庫上傳照片，在「關於常春藤」選用並發布到官網', async ({ page }) => {
  await test.step('素材庫上傳一張照片並填圖片說明', async () => {
    await gotoAdmin(page, '/media', '素材庫')
    await page.getByRole('button', { name: '上傳素材' }).first().click()
    const dialog = page.getByRole('dialog', { name: '上傳素材' })
    await dialog.locator('input[type="file"]').setInputFiles({
      name: FILE_NAME,
      mimeType: 'image/webp',
      buffer: readFileSync(path.join(ROOT, 'web/public/assets/about-curious.webp')),
    })
    await dialog.getByPlaceholder('簡短描述照片內容').fill(ALT)
    await dialog.getByRole('button', { name: '上傳 1 個檔案' }).click()
    // 全部上傳成功時對話框會自己關掉（失敗才留著列原因）。以前等「關閉」鈕再按，
    // 要剛好搶在自動關閉前的幾毫秒，時好時壞。
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.locator('.media__name', { hasText: FILE_NAME })).toBeVisible()
  })

  const api = await adminApi('super_admin')
  const { items: assets } = await api.get<{ items: { id: string; original_filename: string; status: string }[] }>(
    `/admin/media?q=${encodeURIComponent(FILE_NAME)}`,
  )
  const asset = assets.find((item) => item.original_filename === FILE_NAME)
  expect(asset?.status).toBe('ready')

  await test.step('「關於常春藤」從素材庫選這張照片', async () => {
    await gotoAdmin(page, '/content/home-about', '關於常春藤')
    await page.getByRole('button', { name: '從素材庫選照片' }).click()
    const picker = page.getByRole('dialog', { name: '選擇照片' })
    await picker.getByRole('button', { name: new RegExp(FILE_NAME) }).click()
    await expect(picker).toBeHidden()
    await expect(page.locator('.media-field__name', { hasText: FILE_NAME })).toBeVisible()
    await page.getByRole('button', { name: '儲存並發布到官網' }).click()
    // 確認框標題寫出是哪一項內容。
    await answerMessageBox(page, '發布首頁「關於常春藤」到官網？', '儲存並發布')
    await expect(page.getByRole('button', { name: '發布到官網' })).toBeDisabled()
  })

  // 「發布到官網」在儲存、發布處理中也是停用的，上面那行可能在存檔還沒完成時就通過；要讀 API 等到照片那一版真的發布出去。
  // 只等草稿裡有照片不夠：「發布」是存好草稿之後才送的另一支請求，這時換頁會把它中斷，官網一直是原本的照片
  // （2026-12-23 CI 的追蹤檔：換頁比送出發布早 14 毫秒）。
  await expect.poll(async () => {
    const item = await api.get<{ current_published_revision_id: string | null; latest_revision: { id: string; payload: { photo: { media_id: string } | null } } }>(
      '/admin/content-items/home_about',
    )
    return item.current_published_revision_id === item.latest_revision.id ? item.latest_revision.payload.photo?.media_id : null
  }, { timeout: 15_000 }).toBe(asset?.id)
  await api.dispose()

  await test.step('官網首頁的關於區塊改用素材庫的照片', async () => {
    // 官網 SSR 有 3 秒已發布內容快取（web/server/utils/published-site.ts）：首頁的 HTML 換了再打開。
    await expect.poll(async () => (await (await page.request.get('/')).text()).includes(String(asset?.id)), { timeout: 15_000 }).toBe(true)
    await page.goto('/')
    const photo = page.locator(`img[src*="${asset?.id}"], img[srcset*="${asset?.id}"]`).first()
    await expect(photo).toBeAttached()
    await expect(photo).toHaveAttribute('alt', ALT)
  })
})

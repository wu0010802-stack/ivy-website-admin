import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { currentTerm } from '../../admin/src/admissions/academic'
import { adminApi, taipeiDate } from './api'
import { expectNoHorizontalOverflow, gotoAdmin, openAs } from './pages'
import { ROOT } from './stack-env'

// 招生進度（docs/specs/2026-12-23-admissions-progress-design.md）：打開招生統計先看到「該聯絡」→ 看名單 → 在名單上直接記錄聯絡 →
// 那一位離開名單 → 上一頁回到招生進度，數字跟著少一位；沒填的資料、近 30 天的數字點過去就是同一批。
// 用國際校（同 admissions-withdraw.spec）：別的 spec 可能留下資料，一律拿「操作前」的數字比，結束時用 API 刪掉自己的兩筆。
const CAMPUS = 'international'
const TERM = currentTerm(taipeiDate(0))
const CHILDREN = ['E2E進度甲寶', 'E2E進度乙寶'] as const
const SHOTS = path.join(ROOT, 'output/playwright')

interface VisitOut { id: string; version: number }
interface Progress { contact: { total: number; never: number }; terms: { school_year: number | null; semester: number | null; visits: number; open: number }[]; missing: { guide: number } }

const todoCount = async (page: Page): Promise<number> => Number.parseInt(await page.locator('[data-test="progress-todo-contact"] .overview__fact').innerText(), 10)
const tabCount = async (page: Page): Promise<number> => Number.parseInt(await page.locator('[data-test="nd-tab-contact"] .status-tab__count').innerText(), 10)

test('招生進度 → 該聯絡的名單 → 直接記錄聯絡 → 上一頁回來數字少一位；沒填的資料點過去是同一批', async ({ browser }) => {
  test.setTimeout(120_000)
  mkdirSync(SHOTS, { recursive: true })
  const api = await adminApi('super_admin')
  const ids: string[] = []
  let context: BrowserContext | null = null
  try {
    const before = await api.get<Progress>(`/admin/admissions/progress?campus_key=${CAMPUS}`)
    for (const [index, child] of CHILDREN.entries()) {
      // 五天前參觀、入學時間還沒到、一次都沒聯絡過：兩位都算「該聯絡」。
      const visit = await api.send<VisitOut>('POST', `/admin/admissions/records?campus_key=${CAMPUS}`, {
        visit_date: taipeiDate(-5), child_name: child, birthday: `${TERM.schoolYear + 1911 - 2}-03-15`,
        target_school_year: TERM.schoolYear + 1, target_semester: 1, grade: '小班', contact_name: '進度家長', phone: `091200089${index}`,
      })
      ids.push(visit.id)
    }
    const after = await api.get<Progress>(`/admin/admissions/progress?campus_key=${CAMPUS}`)
    expect(after.contact.total).toBe(before.contact.total + 2)
    expect(after.missing.guide).toBe(before.missing.guide + 2)

    const opened = await openAs(browser, 'super_admin')
    context = opened.context
    const page = opened.page
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    await test.step('打開招生統計就是招生進度：各入學學期、要處理的都在', async () => {
      await gotoAdmin(page, `/admissions-stats?campus=${CAMPUS}`, '招生統計')
      await expect(page.getByRole('tab', { name: '招生進度', selected: true })).toBeVisible()
      expect(await todoCount(page)).toBe(after.contact.total)
      const next = page.locator('[data-test="progress-terms"] tbody', { hasText: `${TERM.schoolYear + 1} 上學期` }).first()
      const open = after.terms.find((term) => term.school_year === TERM.schoolYear + 1 && term.semester === 1)!.open
      await expect(next.getByRole('link', { name: `${TERM.schoolYear + 1} 上學期還在考慮的 ${open} 位，看名單` })).toBeVisible()
      await expectNoHorizontalOverflow(page)
      await page.screenshot({ path: path.join(SHOTS, 'admissions-progress-1440.png'), fullPage: true })
    })

    await test.step('看名單 → 記錄聯絡（名單上不寫電話，對話框才有）→ 那一位離開名單', async () => {
      await page.locator('[data-test="progress-todo-contact"]').getByRole('link', { name: '看名單' }).click()
      await expect(page).toHaveURL(/sub=nodeposit/)
      const list = page.getByRole('region', { name: '還沒預繳的家長', exact: true })
      const row = list.locator('tbody tr', { hasText: CHILDREN[0] })
      await expect(row).toContainText('5 天前')
      await expect(row).toContainText('還沒聯絡過')
      await expect(list).not.toContainText('0912000890')
      const count = await tabCount(page)
      await row.getByRole('button', { name: `記錄聯絡：${CHILDREN[0]}` }).click()
      const dialog = page.getByRole('dialog', { name: '記錄聯絡' })
      await expect(dialog.getByRole('link', { name: '0912000890' })).toHaveAttribute('href', 'tel:0912000890')
      await dialog.locator('.el-radio-button', { hasText: '聯絡到了' }).click()
      await dialog.getByLabel('聯絡內容').fill('想再帶爺爺奶奶來看')
      await dialog.locator('.el-radio-button', { hasText: '1 週後' }).click()
      await dialog.getByRole('button', { name: '記下來' }).click()
      await expect(dialog).toBeHidden()
      await expect(list.locator('tbody tr', { hasText: CHILDREN[0] })).toHaveCount(0)
      await expect(list.locator('tbody tr', { hasText: CHILDREN[1] })).toHaveCount(1)
      expect(await tabCount(page)).toBe(count - 1)
      // 鍵盤接著打下一通：焦點在補上來的那一位的「記錄聯絡」。
      await expect(page.locator('[data-contact]:focus')).toHaveCount(1)
      // 排了下次聯絡：還在「還在考慮」裡，看得到剛才寫的回應。
      await page.locator('[data-test="nd-tab-open"]').click()
      await expect(list.locator('tbody tr', { hasText: CHILDREN[0] })).toContainText('想再帶爺爺奶奶來看')
    })

    await test.step('在名單上篩過再從招生進度點進來：不沿用上次的篩選，人數和點的數字一樣', async () => {
      const grade = page.locator('.nd-grade')
      await grade.click()
      await grade.locator('.el-select-dropdown__item', { hasText: '大班' }).click()
      await expect(page.getByRole('button', { name: '清除篩選' }).first()).toBeVisible()
      await page.goBack()
      await expect(page.getByRole('tab', { name: '招生進度', selected: true })).toBeVisible()
      await expect.poll(() => todoCount(page)).toBe(after.contact.total - 1)
      const figure = page.locator('[data-test="progress-figure-open"]')
      const open = Number.parseInt(await figure.locator('.figure__value').innerText(), 10)
      await figure.click()
      await expect(page).toHaveURL(/nd=open/)
      await expect(page.getByRole('region', { name: '還沒預繳的家長（可左右捲動）' }).locator('tbody tr')).toHaveCount(open)
      await expect(page.getByRole('button', { name: '清除篩選' })).toHaveCount(0)
      await page.goBack()
      await expect(page.getByRole('tab', { name: '招生進度', selected: true })).toBeVisible()
    })

    await test.step('近 30 天「參觀」：點過去就是那幾位，不分入學學年', async () => {
      const figure = page.locator('[data-test="progress-figure-visits"]')
      const visits = Number.parseInt(await figure.locator('.figure__value').innerText(), 10)
      await figure.click()
      await expect(page).toHaveURL(/sy=all.*recent=visits/)
      await expect(page.locator('[data-test="records-recent"]')).toContainText('只看近 30 天來參觀的孩子')
      await expect(page.locator('.records-table .el-table__body tr')).toHaveCount(visits)
      await page.goBack()
      await expect(page.getByRole('tab', { name: '招生進度', selected: true })).toBeVisible()
    })

    await test.step('沒填的資料：點「帶參觀老師」就是那幾筆訪視', async () => {
      const link = page.locator('[data-test="progress-todo-missing"]').getByRole('link', { name: `帶參觀老師 ${after.missing.guide}` })
      await link.click()
      await expect(page).toHaveURL(/tab=records/)
      await expect(page.locator('[data-test="records-missing"]')).toContainText('還沒填帶參觀老師')
      await expect(page.locator('.records-table .el-table__body tr')).toHaveCount(after.missing.guide)
    })

    await test.step('手機：名單是一位一張卡，捲下去有黏住的一條可以直接換分頁', async () => {
      await page.setViewportSize({ width: 390, height: 844 })
      await gotoAdmin(page, `/admissions-stats?campus=${CAMPUS}&sub=nodeposit`, '招生統計')
      await expect(page.locator('.nd-card', { hasText: CHILDREN[1] })).toBeVisible()
      await expectNoHorizontalOverflow(page)
      await page.screenshot({ path: path.join(SHOTS, 'admissions-progress-list-390.png'), fullPage: true })
      await gotoAdmin(page, `/admissions-stats?campus=${CAMPUS}`, '招生統計')
      await expect(page.locator('[data-test="progress-terms"]')).toBeVisible()
      await expectNoHorizontalOverflow(page)
      await page.screenshot({ path: path.join(SHOTS, 'admissions-progress-390.png'), fullPage: true })
      await page.evaluate(() => window.scrollTo(0, 900))
      await page.locator('[data-test="stats-compact-sub"]').selectOption('class')
      await expect(page).toHaveURL(/sub=class/)
      await expect(page.locator('[data-test="month-grade"]')).toBeVisible()
    })
    expect(errors).toEqual([])
  } finally {
    try {
      for (const id of ids) {
        const current = await api.get<VisitOut>(`/admin/admissions/records/${id}`)
        await api.send('DELETE', `/admin/admissions/records/${id}?expected_version=${current.version}`)
      }
    } finally {
      await context?.close()
      await api.dispose()
    }
  }
})

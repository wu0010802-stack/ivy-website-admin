import { describe, expect, it } from 'vitest'
import type { ContentOverlay } from '../app/utils/content-overlay'
import { publishedContent } from '../app/utils/published-content'
import siteFixture from '../server/data/site-fixture.json'
import type { SiteContent } from '../app/types/site-content'

// 2026-12-24：停用分校後它的預約頁是 404，主選單與頁尾連到那裡的要自動拿掉（同三個分頁開關）。
const all = siteFixture as unknown as SiteContent
// 後端不輸出停用分校的分校介紹（build_public_content），官網就不列這一校。
const publish = (overlay: ContentOverlay, disabled: string[] = []) => publishedContent(all, {
  schema_version: '1', release_id: 'r', content: {
    ...overlay,
    campus_profile: Object.fromEntries(all.campuses.filter((c) => !disabled.includes(c.key)).map((c) => [c.key, {
      name: c.name, district: c.district, address: c.address, phone: c.phone, facebook: c.facebook, line: c.line ?? ''
    }]))
  }
}).content
const meta = { title: 't', description: 'd', header_phone_number: '07', header_phone_note: 'n' }
const link = (label: string, href: string) => ({ label, label_en: '', href })
const footer = (links: { label: string; href: string }[]) => ({ tagline: 't', copyright: 'c', bottom_note: 'b', campus_list_label: 'l', links })

describe('連到停用分校預約頁的連結', () => {
  it('主選單與頁尾拿掉，其他校、/visit 與管理預約頁留著', () => {
    const nav = [link('預約明華校', '/visit/minghua'), link('預約義華校', '/visit/yihua'), link('預約', '/visit'), link('管理', '/visit/manage')]
    const links = [{ label: '明華', href: '/visit/minghua/?a=1' }, { label: '明華', href: '/visit/minghua#form' }, { label: '義華', href: '/visit/yihua' }]
    const site = publish({ site_meta: { ...meta, primary_nav: nav }, site_footer: footer(links) }, ['minghua'])
    expect(site.siteMeta.primaryNav.map((l) => l.href)).toEqual(['/visit/yihua', '/visit', '/visit/manage'])
    expect(site.footer.links.map((l) => l.href)).toEqual(['/visit/yihua'])
  })

  it('五校都開著時不動', () => {
    const site = publish({ site_meta: { ...meta, primary_nav: [link('預約明華校', '/visit/minghua')] } })
    expect(site.siteMeta.primaryNav.map((l) => l.href)).toEqual(['/visit/minghua'])
  })

  it('選單只剩這一項時退回內建選單', () => {
    const site = publish({ site_meta: { ...meta, primary_nav: [link('預約明華校', '/visit/minghua')] } }, ['minghua'])
    expect(site.siteMeta.primaryNav).toEqual(all.siteMeta.primaryNav)
  })
})

// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { readPrefilled, readPrefilledChoices } from '../app/utils/prefilled-fields'

afterEach(() => { document.body.innerHTML = '' })

describe('讀回程式接手前家長已填的值', () => {
  it('輸入框與下拉讀現值；沒有這個欄位是空字串', () => {
    document.body.innerHTML = '<input id="tel" type="tel"><select id="year"><option value="">年</option><option value="2024">2024</option></select>'
    document.querySelector<HTMLInputElement>('#tel')!.value = '0912345678'
    document.querySelector<HTMLSelectElement>('#year')!.value = '2024'
    expect(readPrefilled(document.querySelector('#tel'))).toBe('0912345678')
    expect(readPrefilled(document.querySelector('#year'))).toBe('2024')
    expect(readPrefilled(document.querySelector('#none'))).toBe('')
  })
  it('單選與複選讀勾選的值', () => {
    document.body.innerHTML = '<input type="checkbox" name="s" value="a"><input type="checkbox" name="s" value="b"><input type="checkbox" name="s" value="c">'
    document.querySelectorAll<HTMLInputElement>('input').forEach((input, i) => { input.checked = i > 0 })
    expect(readPrefilledChoices('s')).toEqual(['b', 'c'])
    expect(readPrefilledChoices('none')).toEqual([])
  })
})

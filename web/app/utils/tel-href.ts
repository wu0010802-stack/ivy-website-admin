/**
 * 把後台填的電話組成 tel: 連結（2027-01-01）。欄位可以打全形數字、分機或文字，原字照顯示，連結只留撥得出去的：
 * 全形轉半形、只留數字與 +，分機接在逗號後面（接通後自動按）；找不到號碼回 undefined，由各處改成不放連結。
 */
export function telHref(phone: string | null | undefined): string | undefined {
  const text = (phone ?? '')
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
  for (const match of text.matchAll(/\+?\d[\d\s().\-\u2010-\u2015\u2212]*/g)) {
    // 號碼已經完整（+886 11 碼、0 開頭 9 碼、市話本碼 7 碼）又隔開的數字是另一支電話或沒標明的分機，不能接進來
    let number = ''
    for (const group of match[0].match(/\+?\d+/g) ?? []) {
      if (number.replace('+', '').length >= (number.startsWith('+') ? 11 : number.startsWith('0') ? 9 : 7)) break
      number += group
    }
    number = number.replace(/^\+8860/, '+886')
    // 7 碼以下是樓層、門牌或分機，不是電話
    if (number.replace('+', '').length < 7) continue
    const extension = /^(?:轉|分機|ext\.?|x|#|,|:|\s)+(\d+)/i.exec(text.slice(match.index + match[0].length))?.[1]
    return `tel:${number}${extension ? `,${extension}` : ''}`
  }
  return undefined
}

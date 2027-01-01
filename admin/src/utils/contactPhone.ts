// 園所對外的電話（洽詢電話、參觀專線）：和後端 backend/app/common/contact_phone.py 同一套規則，先在欄位旁講清楚。
// 後端的訊息較長；這裡寫在欄位下面，手機上要一行放得下。
// 存檔時後端會轉成半形、把分機統一寫成「07-375-7081 轉 12」。

export const CONTACT_PHONE_MESSAGE = '請填含區碼的電話，例如 07-375-7081；分機寫「轉 12」'

const MAX_LENGTH = 32
const WITH_EXTENSION = /^(.+?)\s*(?:轉\s*分機|分機|轉|#|ext\.?)\s*[:：]?\s*([0-9]{1,6})$/i

export function normalizeContactPhone(value: string): string | null {
  let text = value
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
    .replace(/[０-９＋（）＃．]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\u2010-\u2015\u2212\uFF0D]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  const match = WITH_EXTENSION.exec(text)
  if (match) text = match[1]!.trim()
  const result = match ? `${text} 轉 ${match[2]}` : text
  const digits = text.replace(/[^0-9+]/g, '')
  const dialable = /^\+?[0-9\s().-]+$/.test(text) && /^(?:0[0-9]{8,9}|\+886[1-9][0-9]{7,8})$/.test(digits)
  return dialable && result.length <= MAX_LENGTH ? result : null
}

/** 留空由各自的必填規則判斷；沒改到的舊號碼不擋（後端同樣放行）。 */
export function contactPhoneError(value: string | null | undefined, stored?: string | null): string {
  const text = (value ?? '').trim()
  if (!text || text === (stored ?? '').trim()) return ''
  return normalizeContactPhone(text) ? '' : CONTACT_PHONE_MESSAGE
}

// 開放線上預約（改成自選場次）的確認框要先講的事：開放期間還沒設休假的國定假日、新預約會通知誰。
// 「各校預約方式」與「參觀場次」兩條開放路徑共用。舊版 API 沒有這兩個欄位時就不寫。
import { h, type VNode } from 'vue'
import { ElMessageBox, type ElMessageBoxOptions } from 'element-plus'
import type { BookingReadinessOut } from '../api/types'
import { formatDate, formatWeekday } from '../api/labels'

/** 還沒處理的國定假日，一行一句；都設好了是空陣列。 */
export function holidayGapLines(readiness: BookingReadinessOut | null | undefined): string[] {
  const check = readiness?.holidays
  if (!check) return []
  const lines: string[] = []
  if (check.unset.length) {
    const days = check.unset.map((day) => `${formatDate(day.date)}（${formatWeekday(day.date)}）${day.name}`).join('、')
    lines.push(`${formatDate(check.date_to)} 以前還沒設成休假的國定假日：${days}。`)
  }
  if (check.years_not_imported.length) {
    lines.push(`這一校還沒匯入 ${check.years_not_imported.join('、')} 年的國定假日，春節、連假遇到固定場次會照樣開放。`)
  }
  return lines
}

/** 新預約的通知信寄給誰；看不到名單（沒有權限、舊版 API）是 null。 */
export function recipientNote(readiness: BookingReadinessOut | null | undefined): { text: string; warn: boolean } | null {
  const people = readiness?.notify_recipients
  if (!people) return null
  const names = people.map((person) => (person.display_name ? `${person.display_name}（${person.email}）` : person.email)).join('、')
  if (!people.length) return { text: '目前沒有人會收到新預約的通知信。請總管理者先到「使用者」新增這一校的帳號。', warn: true }
  if (people.every((person) => person.all_campuses)) {
    return { text: `這一校還沒有自己的人員帳號，新預約的通知信只會寄給總管理者 ${names}。請總管理者到「使用者」新增這一校的帳號。`, warn: true }
  }
  return { text: `新預約的通知信會寄給：${names}。`, warn: false }
}

/**
 * 開放線上預約的確認框。body 是原本就要講的內容；有國定假日還沒設休假時附「匯入國定假日」，按了回 'import'，
 * 由呼叫端打開匯入對話框（先不切換）。沒有要補充的事時照原本的內容顯示。
 */
export async function confirmOpening(
  body: string | VNode,
  readiness: BookingReadinessOut | null | undefined,
  title: string,
  options: ElMessageBoxOptions,
): Promise<'confirm' | 'cancel' | 'import'> {
  const gaps = holidayGapLines(readiness)
  const recipients = recipientNote(readiness)
  let importing = false
  const content = (cancel?: () => void): VNode => h('div', { class: 'publish-diff' }, [
    typeof body === 'string' ? h('p', null, body) : body,
    gaps.length
      ? h('div', { class: 'opening-warn' }, [
          h('strong', null, '國定假日還沒設好'),
          ...gaps.map((line) => h('p', { key: line }, line)),
          h('button', { type: 'button', class: 'opening-warn__action', onClick: () => { importing = true; cancel?.() } }, '匯入國定假日'),
        ])
      : null,
    recipients ? (recipients.warn ? h('div', { class: 'opening-warn' }, [h('p', null, recipients.text)]) : h('p', null, recipients.text)) : null,
  ])
  const message = gaps.length ? ({ cancel }: { cancel: () => void }) => content(cancel) : recipients ? content() : body
  try {
    await ElMessageBox.confirm(message as ElMessageBoxOptions['message'], title, options)
    return 'confirm'
  } catch {
    return importing ? 'import' : 'cancel'
  }
}

export type VisitResultKind = 'booked' | 'closed'

export function visitResultKind(status: string | null | undefined): VisitResultKind {
  return status === 'confirmed' ? 'booked' : 'closed'
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!name || !domain) return email
  return `${name.slice(0, 1)}***@${domain}`
}

// hasLink：畫面下方有沒有修改連結。重送同一筆、連結已被重新產生過時拿不到原連結（manage_path 是 null），
// 這時不能叫家長看「下方的連結」。
// canChange：這一場還在線上修改期限內（2026-12-24）；過了就不能說從連結改，改請家長來電（確認信也是這樣寫）。
export function visitResultCopy(kind: VisitResultKind, mail: { emailEnabled: boolean; email: string; hasLink?: boolean; canChange?: boolean }) {
  if (kind === 'closed') {
    return {
      eyebrow: '預約已取消',
      title: '這筆預約已經取消',
      body: '若想再參觀，請重新選擇場次，或直接聯絡園所。'
    }
  }
  const hasLink = mail.hasLink ?? true
  const mailed = mail.emailEnabled && mail.email
  let body: string
  if (mail.canChange === false) {
    body = `${mailed ? `確認信已寄到 ${maskEmail(mail.email)}，沒收到請看垃圾信件匣。` : ''}參觀時間快到了，已過線上修改期限，要改時間或取消請直接來電。`
  } else if (mailed) {
    body = `確認信已寄到 ${maskEmail(mail.email)}，沒收到請看垃圾信件匣。之後要改時間、修改資料或取消，都從${hasLink ? '信裡或下方' : '信裡'}的連結進入。`
  } else {
    body = hasLink
      ? '請複製下方的修改連結，貼到 LINE 或記事本存好；之後要改時間、修改資料或取消，都從這個連結進入。'
      : '之後要改時間、修改資料或取消，請直接聯絡園所。'
  }
  return { eyebrow: '預約成功', title: '已經幫您排好參觀時間', body }
}

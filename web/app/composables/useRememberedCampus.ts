import { REMEMBERED_CAMPUS_COOKIE, REMEMBERED_CAMPUS_MAX_AGE, rememberedCampusWritable, validRememberedCampus } from '~/utils/remembered-campus'

/**
 * 家長上次自己選的校區（cookie ivy_campus，2026-11-16）。
 * - 用 useCookie：SSR 與 client 讀到同一個值，第一個畫面就能用，不會有 hydration 差異。
 * - 不設 httpOnly（前端要寫）、Path=/、SameSite=Lax、非 dev 加 Secure、保存 180 天。
 * - 只有訪客主動選才呼叫 remember（頁首選單、首頁五校卡、預約頁選校卡）；自動輪播不算。
 * - allowed 傳入站內內容的校區 key，不認得的值一律忽略；/admin、/preview 底下不寫入。
 * - 值放在全站共用的 useState（2027-01-01）：同一頁的頁首、五校、環境頁、預約頁任何一處選了校，其他處立刻跟著換。
 */
export function useRememberedCampus() {
  const cookie = useCookie<unknown>(REMEMBERED_CAMPUS_COOKIE, {
    maxAge: REMEMBERED_CAMPUS_MAX_AGE,
    path: '/',
    sameSite: 'lax',
    secure: !import.meta.dev,
    httpOnly: false
  })
  const chosen = useState<string | null>('remembered-campus', () => (typeof cookie.value === 'string' ? cookie.value : null))
  // 每選一次加一：再選同一校時 chosen 不變，五校區塊要靠它知道家長又選了一次。
  const picks = useState('remembered-campus-picks', () => 0)
  const route = useRoute()

  /** 記住的校區 key；沒記住或不在 allowed 裡回 null。 */
  function recall(allowed: readonly string[]): string | null {
    return validRememberedCampus(chosen.value, allowed)
  }

  function remember(key: string, allowed: readonly string[]): void {
    if (validRememberedCampus(key, allowed) === null) return
    chosen.value = key
    picks.value++
    if (!rememberedCampusWritable(route.path)) return
    if (cookie.value !== key) cookie.value = key
  }

  return { recall, remember, picks }
}

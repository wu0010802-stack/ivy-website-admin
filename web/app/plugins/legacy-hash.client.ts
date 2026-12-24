import { resolveLegacyHash } from '../utils/legacy-hash'

export default defineNuxtPlugin(async () => {
  const router = useRouter()
  const target = resolveLegacyHash(window.location.hash)
  if (!target) return

  // 要去的不是首頁：整頁載入（帶著網址上的廣告參數）。伺服器輸出的是首頁，在掛載前換路由，hydration 不會修正 class，
  // 預約頁會留著首頁的頁首與版面（2026-12-24）。停在這裡不往下掛載，免得先閃一次、也不多記一次首頁瀏覽。
  if (!target.startsWith('/#') && target !== '/') {
    window.location.replace(`${target}${window.location.search}`)
    await new Promise(() => {})
  }

  // 等初始（SSR hydration）導覽解析完成，避免 replace 被判定為
  // 重複導覽而被忽略，導致網址列仍留著舊 hash。
  await router.isReady()
  await router.replace(target)
})

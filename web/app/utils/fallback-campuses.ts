// 五校的校名與電話，隨程式發布（2026-12-22）。只有錯誤頁在讀不到發布內容時用：那時五校名單也讀不到，
// 畫面卻寫「急著聯絡的話，可以直接打電話給校區」，一支號碼都沒有。平常一律用後台「五校介紹」的電話；
// 改電話時這裡一起改（tests/leftovers-20261222.spec.ts 會和內建範例內容比對）。
export const FALLBACK_CAMPUSES = [
  { key: 'yihua', name: '義華校', district: '三民區', phone: '07-392-8366' },
  { key: 'minghua', name: '明華校', district: '左營區', phone: '07-556-6796' },
  { key: 'chongde', name: '崇德校', district: '左營區', phone: '07-341-6286' },
  { key: 'international', name: '國際校', district: '鳥松區', phone: '07-370-8001' },
  { key: 'renwu', name: '仁武校', district: '仁武區', phone: '07-375-7081' }
] as const

// 孩子生日欄的共同設定：補登、修改家長資料、招生訪視（2026-12-22）。範圍外的日期欄不收，打錯年份當場就看得到。
const MAX_AGE_YEARS = 18
// 來參觀的孩子多半 2 到 5 歲：打開日曆先翻到 4 年前，不用從這個月一路往回點。
const TYPICAL_AGE_YEARS = 4
// 招生訪視可以補登好幾年前的，當年的孩子現在可能超過 18 歲：下限固定一天（後端 admissions/schemas 同一天）。
const VISIT_OLDEST = new Date(2000, 0, 1)

function yearsAgo(years: number): Date {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setFullYear(date.getFullYear() - years)
  return date
}

const outside = (date: Date, oldest: Date): boolean => date.getTime() > Date.now() || date < oldest

/** 預約案件：不能晚於今天、不能早於 18 年前（後端 booking/schemas.py 同一個範圍）。 */
export const birthdayDisabled = (date: Date): boolean => outside(date, yearsAgo(MAX_AGE_YEARS))

/** 招生訪視。 */
export const visitBirthdayDisabled = (date: Date): boolean => outside(date, VISIT_OLDEST)

export const BIRTHDAY_PLACEHOLDER = '可打民國年，例如 111/5/3'

let start = yearsAgo(TYPICAL_AGE_YEARS)
/** 日曆打開時停在哪個月。同一天都回同一個 Date：範本每次重畫都會呼叫，換了物件，日曆就會翻回這個月，蓋掉已填的生日。 */
export function birthdayStart(): Date {
  const date = yearsAgo(TYPICAL_AGE_YEARS)
  if (date.getTime() !== start.getTime()) start = date
  return start
}

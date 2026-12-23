// 參觀場次下拉的搜尋（2026-12-22）。選項文字是「2027/01/04（週一）10:00–11:00，剩 2 組」，內建只比對原字：
// 打「1/4」是 0 筆，打「1/1」反而列出 1/11 起的場次，櫃台會以為那天沒開。這裡照家長在電話裡講的認：
// 1/4、1月4號、4號、週三、下週三、下個月4號、明天、上午、10點、2點半，可以連著打（「下週三上午」）；
// 注音打字時不會切到英數，國字數字也收（「下週三下午兩點」「十二月三十號」）。
import { slotChoiceTime, slotDayLabel, type SlotChoice } from './sessions'

type Test = (slot: SlotChoice) => boolean
type Rule = [RegExp, (today: string, part: string[]) => Test]

const WEEKDAYS = '一二三四五六日'
const parse = (day: string) => new Date(`${day}T12:00:00Z`)
const weekdayOf = (day: string) => (parse(day).getUTCDay() + 6) % 7
const weekdayIndex = (name: string) => WEEKDAYS.indexOf(name === '天' ? '日' : name)
function addDays(day: string, days: number): string {
  const date = parse(day)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
/** 「這週」是 0、「下週」是 1、「下下週」是 2（月份也用）。 */
const weekOffset = (word: string) => (word.startsWith('下') ? word.length : 0)
const mondayOf = (today: string, offset: number) => addDays(today, offset * 7 - weekdayOf(today))

const monthOf = (slot: SlotChoice) => Number(slot.slot_date.slice(5, 7))
const dayOf = (slot: SlotChoice) => Number(slot.slot_date.slice(8, 10))
const hourOf = (slot: SlotChoice) => Number(slot.start_time.slice(0, 2))
const minuteOf = (slot: SlotChoice) => Number(slot.start_time.slice(3, 5))
// 參觀沒有凌晨與清晨的場次：「2 點」就是下午 2 點。
const sameHour = (slot: SlotChoice, hour: number) => hourOf(slot) === hour || (hour < 8 && hourOf(slot) === hour + 12)
// 「1/0」是「1/04」打到一半：0 當成還沒打。
const inMonth = (slot: SlotChoice, month: string) => !Number(month) || monthOf(slot) === Number(month)
const onDate = (month: string, day: string): Test => (slot) => inMonth(slot, month) && (!Number(day) || dayOf(slot) === Number(day))
const atTime = (hour: string, minute: number): Test => (slot) => sameHour(slot, Number(hour)) && minuteOf(slot) === minute

const RELATIVE_DAYS: Record<string, number> = { 今天: 0, 明天: 1, 後天: 2, 大後天: 3 }

// 由上往下認，認得的字吃掉，剩下的再往下認；順序有意義（年月日在月日前、「下週三」在「週三」前）。
// 星期幾要在國字數字換成阿拉伯數字之前認：「下週三十點」是下週三的 10 點，不是三十點。
const WEEK_RULES: Rule[] = [
  [/(大後天|後天|明天|今天)/, (today, [word]) => {
    const day = addDays(today, RELATIVE_DAYS[word!]!)
    return (slot) => slot.slot_date === day
  }],
  [/(下+|這|本)個?(?:週|周|星期|禮拜)([一二三四五六日天])/, (today, [week, name]) => {
    const day = addDays(mondayOf(today, weekOffset(week!)), weekdayIndex(name!))
    return (slot) => slot.slot_date === day
  }],
  [/(下+|這|本)個?(?:週|周|星期|禮拜)/, (today, [week]) => {
    const from = mondayOf(today, weekOffset(week!))
    const until = addDays(from, 7)
    return (slot) => slot.slot_date >= from && slot.slot_date < until
  }],
  [/(?:週|周|星期|禮拜)([一二三四五六日天])/, (_today, [name]) => (slot) => weekdayOf(slot.slot_date) === weekdayIndex(name!)],
  [/(下+|這|本)個?月/, (today, [word]) => {
    const month = (Number(today.slice(5, 7)) - 1 + weekOffset(word!)) % 12 + 1
    return (slot) => monthOf(slot) === month
  }],
]
const NUMBER_RULES: Rule[] = [
  [/(\d{4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})[日號]?/, (_today, [year, month, day]) => (slot) => slot.slot_date.startsWith(year!) && onDate(month!, day!)(slot)],
  // 照選項上的「2027/01/04」打到一半：只有年，或年和月。
  [/(20\d{2})(?:[/.\-年](\d{0,2})[/.\-月]?)?(?!\d)/, (_today, [year, month]) => (slot) => slot.slot_date.startsWith(year!) && inMonth(slot, month ?? '')],
  [/(\d{1,2}):(\d{2})/, (_today, [hour, minute]) => atTime(hour!, Number(minute))],
  [/(\d{1,2})點半/, (_today, [hour]) => atTime(hour!, 30)],
  // 「2點30」；後面接著別的數字或月、日的是日期（「10點12/30」）。
  [/(\d{1,2})點(\d{2})(?![\d月日號/.-])分?/, (_today, [hour, minute]) => atTime(hour!, Number(minute))],
  [/(\d{1,2})點/, (_today, [hour]) => (slot) => sameHour(slot, Number(hour))],
  [/(\d{1,2})(?:[/.-]|月)(\d{1,2})[日號]?/, (_today, [month, day]) => onDate(month!, day!)],
  [/(\d{1,2})[日號]/, (_today, [day]) => (slot) => dayOf(slot) === Number(day)],
  [/(\d{1,2})月/, (_today, [month]) => (slot) => monthOf(slot) === Number(month)],
  // 連著打的四碼：1230 是 12/30，1430 是 14:30。
  [/(\d{2})(\d{2})/, (_today, [a, b]) => (slot) => (monthOf(slot) === Number(a) && dayOf(slot) === Number(b)) || (hourOf(slot) === Number(a) && minuteOf(slot) === Number(b))],
  [/上午|早上/, () => (slot) => hourOf(slot) < 12],
  [/下午/, () => (slot) => hourOf(slot) >= 12],
]

/** 十二 → 12、兩 → 2、三十一 → 31。 */
function numeral(word: string): number {
  const digit = (char: string) => (char === '兩' ? 2 : '一二三四五六七八九'.indexOf(char) + 1)
  const [tens, ones] = word.split('十')
  return ones === undefined ? digit(word) : digit(tens || '一') * 10 + (ones ? digit(ones) : 0)
}
// 只換接在「月、點」後面，或後面就是「點、月、日、號、分」的；換完補一個分隔，不和後面的數字黏在一起。
// 前面就是阿拉伯數字時也先隔開：「1/4 兩點半」不能變成 1/42 點半。
const withDigits = (text: string) =>
  text.replace(/(\d)(?=[一二兩三四五六七八九十])/g, '$1|').replace(/([月點]?)([一二三]?十[一二三四五六七八九]?|[一二兩三四五六七八九])(?=([點月日號分]?))/g,
    (all, before: string, word: string, after: string) => (before || after ? `${before}${numeral(word)}${after ? '' : '|'}` : all))

const halfWidth = (text: string) => text.replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
const compact = (text: string) => halfWidth(text).replace(/[\s,、|]/g, '')
// 兩個數字之間的空白是分隔，留成 |（「1/14 9點半」不能黏成 149 點）；其他空白不算（「1 月 4 號」）。
const separated = (text: string) => halfWidth(text).replace(/(\d)[\s,、]+(?=\d)/g, '$1|').replace(/[\s,、]/g, '')

/** 打的字符不符合這一場；today 是台北今天（YYYY-MM-DD），「明天」「下週三」從它算。 */
export function slotMatcher(query: string, today: string): Test {
  let rest = separated(query)
  const tests: Test[] = []
  const take = (rules: Rule[]) => {
    for (const [pattern, build] of rules) {
      const match = pattern.exec(rest)
      if (!match) continue
      tests.push(build(today, match.slice(1)))
      rest = `${rest.slice(0, match.index)}|${rest.slice(match.index + match[0].length)}`
    }
  }
  take(WEEK_RULES)
  rest = withDigits(rest)
  take(NUMBER_RULES)
  // 認不得的字、還在打的數字：照原本的方式比對選項上看得到的文字。
  const plain = compact(rest)
  if (plain) tests.push((slot) => compact(`${slotDayLabel(slot.slot_date)}${slotChoiceTime(slot)}`).includes(plain))
  return (slot) => tests.every((test) => test(slot))
}

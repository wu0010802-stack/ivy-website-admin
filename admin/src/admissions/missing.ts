// 待處理的（2026-12-23）：招生進度列出來、點過去就是訪視明細的同一批（後端 completeness.py 的 MissingField）。
// 前五個是欄位沒填（除了入學學期，只看近半年參觀的）；後三個是該跟上的事：學期開始了還沒註冊、已預繳而約好的聯絡時間到了、
// 退出了還沒分類原因。
export const MISSING_FIELDS = ['term', 'grade', 'category', 'guide', 'reason', 'enroll', 'follow_up', 'withdraw_reason'] as const
export type MissingField = (typeof MISSING_FIELDS)[number]

/** 招生進度的小標籤：欄位名。 */
export const MISSING_LABELS: Record<MissingField, string> = {
  term: '入學學期',
  grade: '班別',
  category: '來源分類',
  guide: '帶參觀老師',
  reason: '未預繳原因',
  enroll: '註冊狀態',
  follow_up: '下次聯絡',
  withdraw_reason: '退出原因',
}

/** 訪視明細篩選的選項：說清楚是哪一批。 */
export const MISSING_OPTIONS: Record<MissingField, string> = {
  term: '沒填入學學期',
  grade: '沒填班別',
  category: '沒填來源分類',
  guide: '沒填帶參觀老師',
  reason: '沒填未預繳原因',
  enroll: '學期開始了還沒註冊',
  follow_up: '已預繳，約好聯絡的時間到了',
  withdraw_reason: '退出原因沒分類',
}

/** 篩選中時清單上方那一句。 */
export const MISSING_NOTICES: Record<MissingField, string> = {
  term: '只看還沒填入學學年或學期的訪視，不限哪天參觀。',
  grade: '只看近半年參觀、還沒填班別的訪視（年齡還不到幼幼班的不列）。',
  category: '只看近半年參觀、還沒選來源分類的訪視。',
  guide: '只看近半年參觀、還沒填帶參觀老師的訪視。',
  reason: '只看近半年參觀、滿 14 天還沒預繳，也沒填未預繳原因的訪視。',
  enroll: '只看已經預繳、入學學期也開始滿兩週，還沒標記註冊的訪視。入園了就標記註冊，不來了就退預繳，改期就改入學學期。',
  follow_up: '只看已經預繳、約好聯絡的時間也到了的孩子。記錄聯絡、排好下次之後就會離開這裡。',
  withdraw_reason: '只看已經退出、還沒選退出原因分類的訪視。',
}

export function isMissingField(value: unknown): value is MissingField {
  return (MISSING_FIELDS as readonly unknown[]).includes(value)
}

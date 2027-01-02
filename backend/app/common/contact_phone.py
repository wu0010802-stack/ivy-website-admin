"""園所對外的電話（預約設定的洽詢電話、五校介紹的參觀專線）。

官網拿它組 tel: 連結，所以存檔時轉成半形並檢查是撥得出去的號碼。分機一律寫成「07-375-7081 轉 12」。"""

from __future__ import annotations

import re

_HALF_WIDTH = {
    **{ord("０") + i: str(i) for i in range(10)},
    **{ord(ch): "-" for ch in "‐‑‒–—―−－"},
    ord("＋"): "+", ord("（"): "(", ord("）"): ")", ord("＃"): "#", ord("．"): ".", ord("\u3000"): " ",
    # 複製貼上帶進來的隱形字元，畫面上看不到、卻會讓連結撥不出去。
    **{code: None for code in (0x00AD, *range(0x200B, 0x2010), *range(0x202A, 0x202F), *range(0x2060, 0x206A), 0xFEFF)},
}
_WITH_EXTENSION = re.compile(r"(.+?)\s*(?:轉\s*分機|分機|轉|#|ext\.?)\s*[:：]?\s*([0-9]{1,6})", re.IGNORECASE)
_NUMBER = re.compile(r"\+?[0-9\s().-]+")
# 含區碼的市話 9–10 碼、手機與 0800 10 碼，0800 最短 9 碼。國碼後面不再帶 0：帶了撥不出去。
_DIALABLE = re.compile(r"0[0-9]{8,9}|\+886[1-9][0-9]{7,8}")
# booking_configs.phone 的欄位長度；分機改寫成「 轉 」會比輸入的長。
_MAX_LENGTH = 32

PHONE_FORMAT_MESSAGE = "請填含區碼的市話或手機號碼，例如 07-375-7081；有分機請寫成「07-375-7081 轉 12」"


def normalize_contact_phone(value: str) -> str:
    text = " ".join(value.translate(_HALF_WIDTH).split())
    extension = None
    if match := _WITH_EXTENSION.fullmatch(text):
        text, extension = match.group(1).strip(), match.group(2)
    result = f"{text} 轉 {extension}" if extension else text
    digits = re.sub(r"[^0-9+]", "", text)
    if not _NUMBER.fullmatch(text) or not _DIALABLE.fullmatch(digits) or len(result) > _MAX_LENGTH:
        raise ValueError(PHONE_FORMAT_MESSAGE)
    return result


def checked_contact_phone(value: str | None, stored: str | None) -> str | None:
    """沒改到電話就原樣放行：檢查上線前存的號碼不能擋住同一頁的其他欄位。留空照舊由各自的必填規則判斷。"""
    if value is None or not value.strip() or value.strip() == (stored or "").strip():
        return value
    return normalize_contact_phone(value)

"""招生訪視的「來源備註」換成家長怎麼知道我們的管道（2026-12-23 規格 §4）。

來源備註有兩種寫法：官網預約帶過來的是勾選的選項用「、」串起來（可複選），老師手動填的是自由文字
（「哥哥在本園就讀」「FB」「看到傳單」）。照原文分組會變成幾十列、每列一兩筆：複選的組合各算一個來源，
同一個管道的不同寫法又各算一個，自由文字裡還可能有兄姊或朋友的名字。

這裡依關鍵字歸到官網預約表單的六個選項，一筆有幾個管道就各算一次（同帶參觀老師）。
資料庫裡的原文不動；歸類只在統計時算，畫面會列出每個管道合併了哪些寫法，歸錯了看得出來。
只用標準函式庫、不碰資料庫。
"""
from __future__ import annotations

import re
import unicodedata

UNFILLED = "未填寫"
OTHER = "其他"
# 順序與文字同官網預約表單（web/app/utils/visit-form.ts 的 REFERRAL_OPTIONS、booking_link.REFERRAL_SOURCE_TEXT）。
CHANNELS: tuple[str, ...] = ("親友介紹", "哥哥姊姊讀過或正在讀", "住附近／路過看到", "傳單／DM", "網路上看到", OTHER)

# 只拆「、」「，」「,」「；」與換行。「／」不拆：選項本身就有（住附近／路過看到、傳單／DM）。
_SPLIT = re.compile(r"[、，,；;\n]")
# 比對時不看空白與標點（「IG 廣告」「路 過」）；另外再用換成一格空白的比一次，「FB/IG」才不會黏成一個字。
_IGNORED = re.compile(r"[\s\-_/／・．.。:：()（）\[\]「」『』]+")


def _word(text: str) -> str:
    """英文縮寫要整個字才算：online 裡的 line、fbi 的 fb 都不是。"""
    return rf"(?<![a-z]){text}(?![a-z])"


# 由上往下第一個符合的為準。「介紹、推薦」最優先：「哥哥同學的媽媽介紹」是親友介紹，不是兄姊在讀。
# 媽媽社團、LINE 群組的口碑算親友介紹，同官網預約表單的約定（visit-form.ts，2026-10-03）。
_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("親友介紹", re.compile("介紹|推薦|社團|群組")),
    ("哥哥姊姊讀過或正在讀", re.compile("哥哥|姊姊|姐姐|弟弟|妹妹|兄姊|兄姐|兄弟|姊妹|姐妹|手足|舊生|畢業生|在校生")),
    ("傳單／DM", re.compile("傳單|海報|夾報")),
    ("網路上看到", re.compile(
        "網路|網站|官網|上網|搜尋|google|谷歌|估狗|facebook|臉書|面書|粉專|粉絲|instagram|youtube|threads|dcard|ptt|抖音|部落格|評論|評價|"
        + "|".join(_word(word) for word in ("fb", "ig", "yt", "line"))
    )),
    # 在網路後面：「FB DM」是臉書私訊，不是傳單。
    ("傳單／DM", re.compile(_word("dm"))),
    ("住附近／路過看到", re.compile("附近|路過|經過|招牌|看板|隔壁|對面|住家|家裡近|離家近")),
    ("親友介紹", re.compile("朋友|親友|親戚|友人|同事|同學|鄰居|家長|口碑")),
    # 放最後：「朋友小孩就讀」「鄰居的孩子讀過」是親友，不是自己家的兄姊。
    ("哥哥姊姊讀過或正在讀", re.compile("讀過|就讀|在讀|唸過|念過")),
)


def channel_of(text: str) -> str:
    """一個寫法屬於哪個管道；認不出來的歸「其他」。"""
    folded = unicodedata.normalize("NFKC", text).casefold()
    joined, spaced = _IGNORED.sub("", folded), _IGNORED.sub(" ", folded)
    for channel in CHANNELS:
        if joined == _IGNORED.sub("", unicodedata.normalize("NFKC", channel).casefold()):
            return channel
    return next((channel for channel, pattern in _RULES if pattern.search(joined) or pattern.search(spaced)), OTHER)


def split_source(source: str | None) -> list[str]:
    """來源備註拆成一個一個寫法（去空白、去重複，保留原文）。沒填回空的。"""
    parts = (part.strip() for part in _SPLIT.split(source or ""))
    return list(dict.fromkeys(part for part in parts if part))


def channels_of(source: str | None) -> dict[str, list[str]]:
    """{管道: [歸到這個管道的寫法]}，順序照出現的先後；沒填是 {未填寫: []}。"""
    found: dict[str, list[str]] = {}
    for text in split_source(source):
        found.setdefault(channel_of(text), []).append(text)
    return found or {UNFILLED: []}

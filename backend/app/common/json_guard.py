"""JSON 本文的共用檢查：編不成 UTF-8 的字元、層數不合理的內容，進路由之前就回 422。

逐欄加驗證容易漏，所以掛在整個 app 上。"""

from __future__ import annotations

from fastapi import Request
from fastapi.exceptions import RequestValidationError

# 目前最深的內容（消息內文、活動範圍）不到 10 層。
MAX_DEPTH = 50


def _problem(body: object) -> str | None:
    # 用堆疊、不用遞迴：不受層數影響。
    stack: list[tuple[object, int]] = [(body, 1)]
    while stack:
        value, depth = stack.pop()
        if isinstance(value, str):
            if not value.isascii() and any("\ud800" <= ch <= "\udfff" for ch in value):
                return "內容含有無法辨識的字元"
        elif isinstance(value, (dict, list)):
            if depth > MAX_DEPTH:
                return "內容的層數太多"
            if isinstance(value, dict):
                stack.extend((key, depth) for key in value)
                stack.extend((item, depth + 1) for item in value.values())
            else:
                stack.extend((item, depth + 1) for item in value)
    return None


async def reject_unusable_json(request: Request) -> None:
    # 有宣告 JSON 本文的路由，FastAPI 在跑依賴之前就解析好、留在 request 上；其他路由（上傳、webhook）沒有。
    problem = _problem(getattr(request, "_json", None))
    if problem:
        raise RequestValidationError([{"loc": ("body",), "msg": problem, "type": "value_error"}])

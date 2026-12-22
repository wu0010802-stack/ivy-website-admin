"""寄送失敗分兩種（2026-12-22）：等一下可能就好的，和重試也一樣的。

等一下可能就好（is_transient）：對方服務暫時掛掉、連不上、當日寄信額度用完。這種多重試幾個小時，家長的確認信不會因為
服務中斷十幾分鐘就停在失敗、要靠人手動重寄。其他（地址被拒收、金鑰失效、沒設定、當月額度用完）照原本幾分鐘內就標失敗。次數與間隔在 workers/lease_service.py。"""

from __future__ import annotations

import smtplib
from collections.abc import Iterable

import httpx

from app.notifications.email_adapter import ResendQuotaError, ResendServerError
from app.notifications.line import LinePushError


def is_transient(exc: BaseException) -> bool:
    if isinstance(exc, ResendServerError):
        return True
    if isinstance(exc, ResendQuotaError):
        # 寄太快、當日額度會自己恢復；當月額度要到下個月或升級方案。
        return exc.name != "monthly_quota_exceeded"
    if isinstance(exc, LinePushError):
        # 429 多半是這個月的則數用完，到下個月才會好，不算暫時。
        return exc.unreachable or (exc.status_code or 0) >= 500
    if isinstance(exc, (smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError)):
        return True
    if isinstance(exc, smtplib.SMTPResponseException):
        # SMTP 4xx 是「現在不行、晚點再試」，5xx 才是永久拒收。
        return 400 <= exc.smtp_code < 500
    if isinstance(exc, smtplib.SMTPException):
        return False
    # 逾時、連線被拒、DNS 查不到：httpx 的例外不是 OSError 的子類別，分開列。
    return isinstance(exc, (httpx.TransportError, OSError))


def most_retryable(errors: Iterable[Exception | None]) -> Exception | None:
    """一筆通知有好幾個收件人與管道，只能回報一個錯誤：有暫時性的就報它，讓沒送到的人繼續有機會。"""
    found = [error for error in errors if error is not None]
    return next((error for error in found if is_transient(error)), found[0] if found else None)

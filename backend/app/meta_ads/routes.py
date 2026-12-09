"""Meta 廣告活動的花費與成效（docs/specs/2026-11-29-meta-ad-campaigns-design.md §5）。

全站數字、含花費：admissions.stats_site（總管理者），和廣告成效其他端點一樣。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user, get_db_session
from app.auth.models import User
from app.auth.permissions import covers_campus, require_scope
from app.campuses.models import CAMPUS_KEYS
from app.common.timezones import now_utc
from app.meta_ads import service
from app.meta_ads.schemas import MetaCampaignsOut
from app.meta_ads.sync import sync_ads
from app.operations import audit_service

router = APIRouter(prefix="/api/website/v1", tags=["admissions"])


async def _out(db: AsyncSession, request: Request, user: User) -> MetaCampaignsOut:
    campus_keys = [key for key in CAMPUS_KEYS if covers_campus(user, key)]
    return MetaCampaignsOut.model_validate(
        await service.campaigns_out(db, request.app.state.settings, campus_keys, now_utc())
    )


@router.get("/admin/admissions/meta-campaigns", response_model=MetaCampaignsOut)
async def list_meta_campaigns(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MetaCampaignsOut:
    """Meta 各行銷活動整檔的花費、曝光、名單，與後台自己的轉案件、到場、預繳。只讀，不寫稽核。"""
    require_scope(current_user, "admissions.stats_site")
    return await _out(db, request, current_user)


@router.post("/admin/admissions/meta-campaigns/sync", response_model=MetaCampaignsOut)
async def sync_meta_campaigns(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MetaCampaignsOut:
    """立即向 Meta 重抓一次（不等每小時的自動同步）。失敗寫在回應的 accounts[].last_error，不回錯誤碼。"""
    require_scope(current_user, "admissions.stats_site")
    settings = request.app.state.settings
    if not settings.meta_ads_enabled:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "META_ADS_NOT_CONFIGURED", "message": "還沒設定 Meta 廣告帳號"},
        )
    # 等 Meta 之前先結束請求的交易、把連線還給連線池（2026-12-08，同 facebook/routes.py 的 _release_db）：
    # get_current_user 的查詢讓交易從那時就開著，sync 又向同一個池子借連線；Meta 慢時連點就一條條占住主池，
    # 超過 idle_in_transaction_session_timeout 連線被收掉，同步已寫入、下面的稽核卻 500。
    # close() 不是 rollback()：已載入的 current_user 屬性照樣讀得到，session 之後再用會自動開新交易。
    await db.close()
    results = await sync_ads(
        request.app.state.session_factory, settings, transport=getattr(request.app.state, "facebook_transport", None)
    )
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="meta_ads.sync",
        target_type="meta_ad_account",
        target_id=",".join(result.account_id for result in results)[:200] or "none",
        campus_key=None,
        metadata={
            "meta_campaigns": sum(result.campaigns for result in results),
            "sync_failed": not results or any(result.error is not None for result in results),
        },
    )
    await db.commit()
    return await _out(db, request, current_user)

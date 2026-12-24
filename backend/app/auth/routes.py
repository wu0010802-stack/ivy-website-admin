from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import password_reset, service
from app.auth.deps import (
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    check_csrf_and_origin,
    get_current_session,
    get_current_user,
    get_db_session,
)
from app.auth.models import Session as AuthSession
from app.auth.models import (
    ADMISSIONS_STATS,
    BOOKING_EXPORT,
    CREATABLE_ROLES,
    GRANTABLE_CAPABILITIES,
    SHARED_CONTENT,
    Role,
    User,
)
from app.auth.permissions import effective_capabilities, permission_table, require_scope
from app.auth.oauth_common import private
from app.auth.reauth import login_rate_limited, require_recent_auth
from app.auth.schemas import (
    AuthProviders,
    DisplayNameUpdateRequest,
    FeatureFlags,
    LoginRequest,
    LoginResponse,
    MeResponse,
    PermissionRowOut,
    UserCreateRequest,
    UserOut,
    UserUpdateActiveRequest,
    UserUpdateScopeRequest,
    UserUpdateRoleRequest,
    UserCapabilitiesRequest,
    PasswordChangeRequest,
    PasswordResetRequest,
)
from app.common import ratelimit
from app.config import Settings
from app.operations import audit_service
from app.operations.models import AuditLogEntry

router = APIRouter(prefix="/api/website/v1", tags=["auth"])


def _require_scope_for_role(role: Role, campus_keys: list[str]) -> None:
    """除了總管理者，每個角色都一定要有校區範圍：沒有範圍的分校管理者、
    編輯、櫃台、唯讀帳號什麼都看不到，建出來只會讓人以為系統壞了。"""
    if role != Role.SUPER_ADMIN and not campus_keys:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="請至少指定一個校區")


# 授權給了不適用的角色時的說明；對應 GRANTABLE_CAPABILITIES。
_GRANT_ROLE_HINTS = {
    SHARED_CONTENT: "全站共用內容只能授予分校管理者與內容編輯",
    BOOKING_EXPORT: "個資匯出只能授予分校管理者與櫃台",
    ADMISSIONS_STATS: "招生統計只能授予分校管理者",
}


def _clean_capabilities(role: Role, capabilities: list[str]) -> list[str]:
    """只接受已知的授權，而且只給會用到的角色（見 GRANTABLE_CAPABILITIES）。
    總管理者本來就涵蓋全部，存了也沒意義。"""
    unknown = [c for c in capabilities if c not in GRANTABLE_CAPABILITIES]
    if unknown:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"不支援的授權：{', '.join(unknown)}")
    not_applicable = [c for c in dict.fromkeys(capabilities) if role not in GRANTABLE_CAPABILITIES[c]]
    if not_applicable:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="；".join(_GRANT_ROLE_HINTS[c] for c in not_applicable),
        )
    return sorted(set(capabilities))


# 角色一換就收回的授權：批次匯出家長個資是總管理者針對「這個人在這個職位」
# 做的決定。分校管理者降為櫃台時不跟著帶過去，要保留就由總管理者重新勾選
# （會另外記一筆 user.set_capabilities）。
_REVOKED_ON_ROLE_CHANGE = {BOOKING_EXPORT}


def _applicable_capabilities(role: Role, capabilities: list[str], *, role_changed: bool) -> list[str]:
    """改角色時，新角色不適用的授權一併清掉，免得日後改回來時意外復活；
    角色真的換了，個資匯出也一律收回。只改校區、角色不變時保留。"""
    return sorted(
        c
        for c in set(capabilities)
        if role in GRANTABLE_CAPABILITIES.get(c, ()) and not (role_changed and c in _REVOKED_ON_ROLE_CHANGE)
    )


def _user_out(user: User, *, last_login_at: datetime | None = None) -> UserOut:
    return UserOut(
        last_login_at=last_login_at,
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=user.role,
        is_active=user.is_active,
        campus_keys=sorted(scope.campus_key for scope in user.campus_scopes),
        capabilities=list(user.capabilities or []),
        effective_capabilities=effective_capabilities(user),
        google_linked=user.google_sub is not None,
        passkey_count=user.passkey_count or 0,
        line_linked=user.line_sub is not None,
    )


def _set_session_cookie(response: Response, settings: Settings, raw_token: str, *, remember: bool = False) -> None:
    # 沒勾「記住這台裝置」時不設 max_age／expires：瀏覽器 session cookie，關掉瀏覽器就沒了
    # （共用電腦上「關視窗以為已離開」的情境），伺服器端另有閒置逾時與 12 小時上限。
    # 勾了（2026-11-19）才帶 30 天的 Max-Age，跟伺服器端上限一致（service.REMEMBER_TTL）。
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        max_age=int(service.REMEMBER_TTL.total_seconds()) if remember else None,
        httponly=True,
        secure=settings.environment == "production",
        samesite="lax",
        path="/",
    )


def login_audit_metadata(remember: bool) -> dict:
    """登入稽核記下有沒有勾「記住這台裝置」（30 天的 session 要查得到是誰、什麼時候開的）。"""
    return {"remember": True} if remember else {}


def _features(settings: Settings) -> FeatureFlags:
    return FeatureFlags(
        admissions=settings.admissions_enabled,
        password_reset_email=password_reset.email_enabled(settings),
        public_site_origin=settings.public_origin,
    )


@router.get("/auth/providers", response_model=AuthProviders)
async def providers(request: Request, response: Response) -> AuthProviders:
    private(response)
    settings: Settings = request.app.state.settings
    passkey = bool(settings.admin_origin) or settings.environment != "production"
    return AuthProviders(google=settings.google_oauth_enabled, line=settings.line_oauth_enabled, passkey=passkey)


@router.post("/auth/login", response_model=LoginResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db_session),
) -> LoginResponse:
    settings: Settings = request.app.state.settings
    try:
        user = await service.authenticate(
            db,
            payload.email,
            payload.password,
            limiter=ratelimit.limiter(request),
            client_key=ratelimit.client_key(request),
        )
    except service.LoginRateLimited as exc:
        raise login_rate_limited(exc) from exc
    except (service.InvalidCredentials, service.AccountInactive) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="帳號或密碼錯誤") from exc

    # 驗密碼（約 250 ms，期間不握連線）到建 session 之間，總管理者可能剛重設密碼或停權並
    # 撤銷所有 session：鎖住帳號列再確認還是同一組密碼、仍啟用，之後才建 session。重設
    # 那邊要等這裡提交，撤銷時就看得到這次的 session（2026-10-06 稽核）。
    if not await service.still_valid_for_login(db, user):
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="帳號或密碼錯誤")

    # 跟 Google／LINE 登入一樣：這個瀏覽器原本帶的 session 一併撤銷，不留孤兒。
    previous = request.cookies.get(SESSION_COOKIE_NAME)
    if previous:
        await service.revoke_session(db, previous)
    raw_token, csrf_token = await service.create_session(
        db, user, idle=service.session_idle(settings), remember=payload.remember
    )
    await audit_service.log_action(
        db,
        actor_user_id=user.id,
        action="user.login_password",
        target_type="user",
        target_id=str(user.id),
        metadata=login_audit_metadata(payload.remember),
    )
    await db.commit()
    _set_session_cookie(response, settings, raw_token, remember=payload.remember)

    result = await db.execute(
        select(User).options(selectinload(User.campus_scopes)).where(User.id == user.id)
    )
    user = result.scalar_one()
    return LoginResponse(csrf_token=csrf_token, user=_user_out(user), features=_features(settings))


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db_session),
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    csrf_header: str | None = Header(default=None, alias=CSRF_HEADER_NAME),
) -> None:
    """登出跟其他會改狀態的請求一樣要過 CSRF／Origin 檢查；否則任何外站
    表單都能讓管理員的瀏覽器收到清除 cookie 的回應而被迫登出。沒有有效
    session 時什麼都不做（也不送清除 cookie）。"""
    if session_token is None:
        return
    session = await service.get_session_by_token(db, session_token)
    if session is None:
        # 已過期或已撤銷：cookie 沒有用了，清掉不會造成傷害。
        response.delete_cookie(SESSION_COOKIE_NAME, path="/")
        return
    check_csrf_and_origin(request, session, csrf_header)
    await service.revoke_session(db, session_token)
    await audit_service.log_action(
        db, actor_user_id=session.user_id, action="user.logout", target_type="user", target_id=str(session.user_id)
    )
    await db.commit()
    response.delete_cookie(SESSION_COOKIE_NAME, path="/")


@router.get("/auth/me", response_model=MeResponse)
async def me(
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
) -> MeResponse:
    # 回傳目前 session 的 csrf_token，讓前端重新整理頁面後也能恢復
    # mutating 請求所需的 CSRF header，不用強迫使用者重新登入。
    settings: Settings = request.app.state.settings
    return MeResponse(
        csrf_token=session.csrf_token,
        user=_user_out(current_user),
        features=_features(settings),
        session_max_expires_at=service.session_max_expiry(session),
    )


async def _set_display_name(db: AsyncSession, actor: User, user: User, display_name: str | None) -> None:
    """改顯示名稱並留稽核。名字本身與 Email 不寫進稽核 metadata：操作紀錄讀取
    時再依 target_id 查出對方現在的名字。沒有實際改變時不記。"""
    if user.display_name == display_name:
        return
    user.display_name = display_name
    await audit_service.log_action(
        db,
        actor_user_id=actor.id,
        action="user.update_display_name",
        target_type="user",
        target_id=str(user.id),
        metadata={"changed": ["display_name"], "self": actor.id == user.id},
    )


@router.patch("/auth/me", response_model=UserOut)
async def update_me(
    payload: DisplayNameUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    """本人改自己的顯示名稱；任何登入的後台帳號都可以。和其他寫入一樣要過
    CSRF／Origin 檢查（get_current_user）。"""
    await _set_display_name(db, current_user, current_user, payload.display_name)
    await db.commit()
    return _user_out(current_user)


@router.get("/admin/users", response_model=list[UserOut])
async def list_users(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> list[UserOut]:
    require_scope(current_user, "users.manage")
    result = await db.execute(select(User).options(selectinload(User.campus_scopes)))
    # 最後一次成功登入：操作紀錄不會刪（保存政策只清 IP 與裝置），直接從那裡算，不另存欄位。
    # 使用者清單只有總管理者開、帳號數十個，一次分組查詢就夠。
    logins = await db.execute(
        select(AuditLogEntry.actor_user_id, func.max(AuditLogEntry.created_at))
        .where(AuditLogEntry.action.in_(audit_service.SUCCESSFUL_LOGIN_ACTIONS))
        .group_by(AuditLogEntry.actor_user_id)
    )
    last_login = {user_id: at for user_id, at in logins.all()}
    return [_user_out(u, last_login_at=last_login.get(u.id)) for u in result.scalars()]


@router.get("/admin/permission-table", response_model=list[PermissionRowOut])
async def get_permission_table(current_user: User = Depends(get_current_user)) -> list[PermissionRowOut]:
    """各角色有哪些權限、哪幾項要逐人授權。使用者頁的對照表與調整角色時的預覽用；只讀，不寫稽核。"""
    require_scope(current_user, "users.manage")
    return [PermissionRowOut(**row) for row in permission_table()]


async def _require_recent_auth(
    request: Request, db: AsyncSession, current_user: User, session: AuthSession, current_password: str | None
) -> None:
    """總管理者管理帳號（建帳號、改角色／校區／授權、替人設密碼、重新啟用）前的重新
    驗證，見 app/auth/reauth.py。要在讀任何目標帳號之前呼叫：密碼打錯會寫稽核。"""
    await require_recent_auth(request, db, current_user, session, current_password, purpose="管理帳號")


@router.post("/admin/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    require_scope(current_user, "users.manage")
    await _require_recent_auth(request, db, current_user, session, payload.current_password)
    if payload.role not in CREATABLE_ROLES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不支援的角色")
    _require_scope_for_role(payload.role, payload.campus_keys)
    capabilities = _clean_capabilities(payload.role, payload.capabilities)
    # UserCreateRequest 已把 email 正規化成小寫，這裡仍用 lower() 比對，
    # 讓既有的大小寫混雜資料也能被擋下（DB 端另有 lower(email) 唯一索引兜底）。
    existing = await db.execute(select(User).where(func.lower(User.email) == payload.email))
    if existing.scalars().first() is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email 已被使用")

    user = User(
        id=uuid.uuid4(),
        email=payload.email,
        display_name=payload.display_name,
        password_hash=await service.hash_password_async(payload.password),
        role=payload.role,
        is_active=True,
        capabilities=capabilities,
        created_at=datetime.now(timezone.utc),
    )
    db.add(user)
    try:
        # lower(email) 唯一索引擋下的併發重複建立：兩個請求都通過了上面的
        # SELECT 檢查，DB 才是最後一道防線。索引在 flush 送出 INSERT 時就檢查，
        # 包 commit 接不到（2026-12-24）。
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email 已被使用") from exc
    if payload.role != Role.SUPER_ADMIN:
        await service.set_campus_scopes(db, user, payload.campus_keys)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.create",
        target_type="user",
        target_id=str(user.id),
        metadata={"role": payload.role.value, "campus_keys": sorted(payload.campus_keys), "capabilities": capabilities},
    )
    await db.commit()

    result = await db.execute(
        select(User).options(selectinload(User.campus_scopes)).where(User.id == user.id)
    )
    return _user_out(result.scalar_one())


@router.patch("/admin/users/{user_id}/active", response_model=UserOut)
async def update_user_active(
    user_id: uuid.UUID,
    payload: UserUpdateActiveRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    require_scope(current_user, "users.manage")
    if user_id == current_user.id and not payload.is_active:
        # 後台畫面不給自己停用的入口；還有別的總管理者時「最後一位」的保護擋不到，
        # 自己把自己停掉會立刻被登出，也沒有人能自助恢復。
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SELF_DEACTIVATE_FORBIDDEN",
                "message": "不能停用自己的帳號，請另一位總管理者幫您處理",
            },
        )
    if payload.is_active:
        # 停用是止血動作，不擋；重新啟用一個帳號（可能是被停掉的後門）要重新驗證。
        await _require_recent_auth(request, db, current_user, session, payload.current_password)
    if not payload.is_active:
        # 停權總管理者時 set_user_active 會在帳號列鎖之後拿這把 advisory lock；降級總管理者的順序是
        # 先 advisory 再寫帳號列。停權一律先拿 advisory 再鎖列，兩條路徑同一順序才不會互鎖。
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('super-admin-invariant'))"))
    user = await _load_user(db, user_id, lock=True)
    try:
        # 停權會一併解除 LINE／Google 綁定；稽核只記有沒有解除，不記 sub。
        unlinked = await service.set_user_active(db, user, payload.is_active)
    except service.LastSuperAdminProtected as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="不能停權最後一位總管理者"
        ) from exc
    if not payload.is_active:
        # 停用前寄出的重設連結不能留著：之後恢復帳號時才不會復活。
        await password_reset.revoke_outstanding(db, user.id)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.set_active",
        target_type="user",
        target_id=str(user_id),
        metadata={"is_active": payload.is_active, **unlinked},
    )
    await db.commit()
    return _user_out(user)


@router.patch("/admin/users/{user_id}/scope", response_model=UserOut)
async def update_user_scope(
    user_id: uuid.UUID,
    payload: UserUpdateScopeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    require_scope(current_user, "users.manage")
    await _require_recent_auth(request, db, current_user, session, payload.current_password)
    result = await db.execute(
        select(User).options(selectinload(User.campus_scopes)).where(User.id == user_id)
    )
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個使用者")
    if user.role == Role.SUPER_ADMIN:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="總管理者不需要設定校區範圍"
        )
    _require_scope_for_role(user.role, payload.campus_keys)
    await service.set_campus_scopes(db, user, payload.campus_keys)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.set_scope",
        target_type="user",
        target_id=str(user_id),
        metadata={"campus_keys": sorted(payload.campus_keys)},
    )
    await db.commit()
    result = await db.execute(
        select(User).options(selectinload(User.campus_scopes)).where(User.id == user_id)
    )
    return _user_out(result.scalar_one())


async def _load_user(db: AsyncSession, user_id: uuid.UUID, *, lock: bool = False) -> User:
    """lock=True：鎖住帳號列再讀（populate_existing，不沿用等鎖前的值）。清除綁定、停權要這樣讀，
    綁定 callback 也在帳號列鎖內寫 sub；不鎖的話會拿舊的 None 去比，剛綁上的 sub 被當成沒變更而留下。"""
    stmt = select(User).options(selectinload(User.campus_scopes)).where(User.id == user_id)
    if lock:
        stmt = stmt.with_for_update(of=User).execution_options(populate_existing=True)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個使用者")
    return user


@router.patch("/admin/users/{user_id}/role", response_model=UserOut)
async def update_user_role(
    user_id: uuid.UUID,
    payload: UserUpdateRoleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    require_scope(current_user, "users.manage")
    await _require_recent_auth(request, db, current_user, session, payload.current_password)
    user = await _load_user(db, user_id)
    if user.id == current_user.id and payload.role != user.role:
        # 同上：後台畫面不給自己改角色的入口。角色沒變（總管理者送出同一個角色）不是降級，照舊處理。
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SELF_ROLE_CHANGE_FORBIDDEN",
                "message": "不能變更自己的角色，請另一位總管理者幫您處理",
            },
        )
    _require_scope_for_role(payload.role, payload.campus_keys)
    before = {"role": user.role.value, "campus_keys": sorted(s.campus_key for s in user.campus_scopes)}
    try:
        await service.change_role(db, user, payload.role)
    except service.LastSuperAdminProtected as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="不能降級最後一位總管理者") from exc
    await service.set_campus_scopes(db, user, [] if payload.role == Role.SUPER_ADMIN else payload.campus_keys)
    previous_capabilities = list(user.capabilities or [])
    user.capabilities = _applicable_capabilities(
        payload.role, previous_capabilities, role_changed=before["role"] != payload.role.value
    )
    metadata = {"before": before, "after": {"role": payload.role.value, "campus_keys": sorted(payload.campus_keys)}}
    removed = sorted(set(previous_capabilities) - set(user.capabilities))
    if removed:
        # 收回個資匯出這類授權也要看得到是誰、何時、因為改角色而收回。
        metadata["capabilities_removed"] = removed
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.set_role",
        target_type="user",
        target_id=str(user_id),
        metadata=metadata,
    )
    await db.commit()
    db.expire_all()
    return _user_out(await _load_user(db, user_id))


@router.patch("/admin/users/{user_id}/display-name", response_model=UserOut)
async def update_user_display_name(
    user_id: uuid.UUID,
    payload: DisplayNameUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    """總管理者替同事填或改顯示名稱（也可以清掉，畫面改用 Email）。"""
    require_scope(current_user, "users.manage")
    user = await _load_user(db, user_id)
    await _set_display_name(db, current_user, user, payload.display_name)
    await db.commit()
    return _user_out(user)


@router.post("/admin/users/{user_id}/password", status_code=status.HTTP_204_NO_CONTENT)
async def reset_user_password(
    user_id: uuid.UUID,
    payload: PasswordResetRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """總管理者替同事重設密碼（忘記密碼時）。新密碼由總管理者另行告知，
    對方所有已登入的裝置立即登出。不寄信、不在紀錄裡留密碼。

    不能拿來改自己的密碼：那會繞過 change-password 的「目前密碼」檢查，
    撿到總管理者 session 的人就能直接把密碼改成自己知道的。

    也會作廢還沒用的重設連結、解除密碼登入暫停（2026-10-03），並比照重設連結
    解除 LINE／Google 綁定（2026-11-12）。"""
    require_scope(current_user, "users.manage")
    if user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "USE_CHANGE_PASSWORD", "message": "要改自己的密碼，請到「我的帳號」輸入目前的密碼後變更"},
        )
    await _require_recent_auth(request, db, current_user, session, payload.current_password)
    # 雜湊先算好（約 250 ms）再鎖帳號列，鎖住期間不做慢的事（同重設連結）。要鎖住再讀：綁定 callback
    # 也在帳號列鎖內寫 sub，不鎖的話剛綁上的 sub 會被當成沒變更而留下（見 _load_user）。
    new_hash = await service.hash_password_async(payload.password)
    user = await _load_user(db, user_id, lock=True)
    user.password_hash = new_hash
    revoked = await service.revoke_user_sessions(db, user.id)
    await password_reset.revoke_outstanding(db, user.id)
    # 總管理者直接設密碼多半是帳號出事（忘記密碼或疑似被盜）：只換密碼的話，攻擊者先前綁上的
    # LINE／Google 還能登入。跟重設連結一樣一併解除，本人要用再到「我的帳號」重新綁定（2026-11-12）。
    unlinked = await service.clear_external_logins(db, user)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.reset_password",
        target_type="user",
        target_id=str(user_id),
        metadata={"revoked_sessions": revoked, **unlinked},
    )
    await db.commit()
    await service.clear_login_lock(ratelimit.limiter(request), user.email)


@router.post("/auth/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_own_password(
    payload: PasswordChangeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """本人改密碼：先驗證目前密碼；成功後其他裝置登出，這個分頁保留。
    目前密碼的驗證跟登入共用帳號鎖（持有 session 的人不能在這裡線上猜密碼）。"""
    verified_hash = current_user.password_hash
    try:
        await service.verify_current_password(
            db, current_user, payload.current_password, limiter=ratelimit.limiter(request), context="change_password"
        )
    except service.LoginRateLimited as exc:
        raise login_rate_limited(exc) from exc
    except service.InvalidCredentials as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="目前的密碼不正確") from exc
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="新密碼不能跟目前的一樣")
    new_hash = await service.hash_password_async(payload.new_password)
    # 驗密碼、算新雜湊都是慢的：這段空檔裡重設密碼（連結或總管理者直接重設）可能已經提交並撤銷了所有
    # session。鎖住帳號列後重驗 session 與「驗證時的那份密碼雜湊」，不能讓這個過期的請求把剛重設好的
    # 密碼蓋回去（2026-10-13 審查）。
    user = await service.lock_user_for_session(db, session)
    if user is None:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登入")
    if user.password_hash != verified_hash:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "CREDENTIALS_CHANGED", "message": "這個帳號的密碼剛被更動，請重新登入後再試"},
        )
    user.password_hash = new_hash
    await service.revoke_user_sessions(db, user.id, keep_session_id=session.id)
    await password_reset.revoke_outstanding(db, user.id)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.change_password",
        target_type="user",
        target_id=str(current_user.id),
        metadata={},
    )
    await db.commit()


@router.post("/admin/users/{user_id}/clear-external-logins", response_model=UserOut)
async def clear_user_external_logins(
    user_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    """總管理者替別人解除 LINE／Google 綁定並登出所有裝置（帳號疑似被盜用、
    但不必換密碼時的處置；重設密碼——直接設定或寄連結——本來就會一併解除綁定）。
    自己的綁定請到「我的帳號」解除，那邊要重新驗證。"""
    require_scope(current_user, "users.manage")
    if user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "USE_ACCOUNT_PAGE", "message": "要解除自己的綁定，請到「我的帳號」操作"},
        )
    user = await _load_user(db, user_id, lock=True)
    unlinked = await service.clear_external_logins(db, user)
    await db.flush()
    revoked = await service.revoke_user_sessions(db, user.id)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.clear_external_logins",
        target_type="user",
        target_id=str(user_id),
        metadata={**unlinked, "revoked_sessions": revoked},
    )
    await db.commit()
    return _user_out(user)


@router.patch("/admin/users/{user_id}/capabilities", response_model=UserOut)
async def update_user_capabilities(
    user_id: uuid.UUID,
    payload: UserCapabilitiesRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AuthSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    """規格 7：全站內容編輯與個資匯出是明確授權，只有總管理者可以授予或收回。"""
    require_scope(current_user, "users.manage")
    await _require_recent_auth(request, db, current_user, session, payload.current_password)
    user = await _load_user(db, user_id)
    before = list(user.capabilities or [])
    user.capabilities = _clean_capabilities(user.role, payload.capabilities)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="user.set_capabilities",
        target_type="user",
        target_id=str(user_id),
        metadata={"before": before, "after": user.capabilities},
    )
    await db.commit()
    db.expire_all()
    return _user_out(await _load_user(db, user_id))

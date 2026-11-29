from __future__ import annotations

from fastapi import HTTPException, status

from app.auth.models import ADMISSIONS_STATS, BOOKING_EXPORT, GRANTABLE_CAPABILITIES, SHARED_CONTENT, Role, User


class ScopeDenied(HTTPException):
    """無權限存取特定物件時統一回 404，避免洩漏物件是否存在。"""

    def __init__(self) -> None:
        super().__init__(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個項目")


class CapabilityDenied(HTTPException):
    """已登入但沒有此能力，回 403（不是特定物件的存取，不需要用 404 掩蓋）。"""

    def __init__(self) -> None:
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail="沒有權限執行此操作")


# capability -> 允許的角色
_CAPABILITY_ROLES: dict[str, set[Role]] = {
    "users.manage": {Role.SUPER_ADMIN},
    "campuses.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.EDITOR, Role.RECEPTION, Role.READONLY},
    "campuses.manage": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN},
    "media.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.EDITOR, Role.RECEPTION, Role.READONLY},
    "media.manage": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.EDITOR},
    "content.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.EDITOR, Role.RECEPTION, Role.READONLY},
    "content.manage": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.EDITOR},
    # 規格 7：內容編輯只能送審，發布（含排程、審核核准、還原舊版上線）限
    # 總管理者與分校管理者。
    "content.publish": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN},
    # 案件含家長與孩子個資。規格「權限」表：內容編輯不讀家長個資，唯讀
    # 不自動擁有案件個資權限——所以只給總管理、分校管理與接待。
    "booking.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.RECEPTION},
    # 處理案件（2026-09-25 業主裁定，接待人員也可以）：記聯絡紀錄、
    # 人工補登、取消、標記未到場、完成參觀、後台改期、產生／撤銷
    # 家長管理連結。
    # 也是「收新案通知信」的定義。
    "booking.handle": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.RECEPTION},
    # 管理預約的設定面：時段新增／容量／關閉、每週規則、休假日、預約方式。
    # 仍限總管理者與分校管理者。站內通知標為已處理（全校
    # 共用的狀態）裁定沒有開放給櫃台，業主確認前也用這一項。
    "booking.manage": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN},
    # 招生入學（2026-10 規格 7；對應園務 RECRUITMENT_READ／WRITE／CONVERT）。訪視含
    # 孩子姓名、生日與家長手機，跟預約案件一樣只給總管理、分校管理與接待。
    "admissions.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.RECEPTION},
    # 新增／編輯／刪除訪視、標記與取消預繳、退預繳、取消退出、保留座位、設定計畫名額。
    "admissions.write": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.RECEPTION},
    # 標記註冊、取消註冊、退註冊（園務另要 STUDENTS_WRITE；官網沒有學生檔）。
    "admissions.convert": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN},
    # 批次匯出家長姓名與手機是另一個層級的事，不該跟「看得到案件」綁在
    # 一起。這裡列的是「可以接受授權」的角色；除了總管理者，其他人還要
    # 總管理者逐人授予（見 _GRANT_REQUIRED），不因角色自動取得。
    BOOKING_EXPORT: {Role.SUPER_ADMIN, *GRANTABLE_CAPABILITIES[BOOKING_EXPORT]},
    # 以下是機構層級的決定，只有總管理者能做。集中在這張表裡，路由不再各自
    # 寫 `role != SUPER_ADMIN`，之後要放寬給某個角色時只改一個地方。
    # 停用／重新啟用分校（規格 3.2）。
    "campuses.activate": {Role.SUPER_ADMIN},
    # 補登時把舊案關聯到另一校（規格 6.2：不默默把案件搬到別校）。
    "booking.cross_campus": {Role.SUPER_ADMIN},
    # 不指定校區的全站稽核紀錄；指定校區時改用 booking.read＋校區範圍。
    "audit.read_all": {Role.SUPER_ADMIN},
    # 保存政策清理會刪個資，連預覽都限總管理者。
    "retention.manage": {Role.SUPER_ADMIN},
    # LINE 官方帳號推到哪些群組：通知會帶案件編號與後台連結，限總管理者設定。
    "notifications.manage": {Role.SUPER_ADMIN},
    # 整站還原（規格 L155）：一次把官網所有內容換回某次發布，跨校、跨共用內容。
    "content.release_restore": {Role.SUPER_ADMIN},
    # 聯絡片語（2026-10-12 規格 4.2）：總部統一維護，全站同一份，存檔立即生效，所以
    # 只有總管理者能改。
    "contact_phrases.manage": {Role.SUPER_ADMIN},
    # 系統狀態頁（2026-10-15）：寄信、推播、背景排程與公開資料的設定現況與測試信，限總管理者。
    "system.status": {Role.SUPER_ADMIN},
    # 招生統計（2026-10-16 業主裁定）：原本招生入學的「統計分析」分頁抽成獨立頁，連同參觀預約
    # 統計（/admin/analytics/funnel 等四支，原 analytics.read）、區域分析、預約全程與未預繳名單，
    # 只給總管理者。分校管理者與接待仍用 admissions.read 看漏斗看板與訪視明細。
    # 2026-11-27 業主裁定：也可以逐人授權給分校管理者（見 _GRANT_REQUIRED），只看自己負責的校區——
    # 這一項底下的端點都帶校區範圍（指定校區，或只列負責的校區）。
    ADMISSIONS_STATS: {Role.SUPER_ADMIN, *GRANTABLE_CAPABILITIES[ADMISSIONS_STATS]},
    # 招生統計裡不分校區的全站數字：廣告花費與成效、廣告轉換回傳、Google 商家檔案、搜尋需求與搜尋成效、
    # 網站速度（CrUX）、LINE 官方帳號成效。沒有校區可以限，所以不跟著 admissions.stats 授權出去。
    "admissions.stats_site": {Role.SUPER_ADMIN},
    # 成效統計頁（/admin/analytics/traffic、engagement、monthly、health、not-found、crawlers、
    # contact-hours）：2026-11-29 業主裁定只給總管理者。原本是登入就能看的全站匿名彙總。
    "analytics.site": {Role.SUPER_ADMIN},
    # 匯入／清除在籍清冊與歷年註冊（整批寫入、含學生住址比對）：授權看統計的人不能改資料。
    "admissions.imports": {Role.SUPER_ADMIN},
    # 後台列出「官網內容」各頁與素材庫、發布紀錄。接待有 content.read（案件畫面要讀分校資料），
    # 但不進內容頁，所以另開一項給側欄與路由守衛用；真正的讀寫檢查仍是 content.read／content.manage。
    "content.browse": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.EDITOR, Role.READONLY},
    # 看自己校區的操作紀錄（不指定校區的全站紀錄另用 audit.read_all）。原本借用 booking.read，
    # 接待因此也打得到 API（後台沒有入口）；2026-11-27 改成明確的一項，只給總管理者與分校管理者。
    "audit.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN},
    # 讀取＝規格寫的「有 booking.read 或 admissions.read 任一」。權限表沒有「任一
    # capability」的寫法，所以另開一項，讓後台只看一個鍵就知道要不要顯示片語；角色
    # 集合刻意等於兩項的聯集（test_contact_phrases.py 比對，兩項日後改了會失敗）。
    "contact_phrases.read": {Role.SUPER_ADMIN, Role.CAMPUS_ADMIN, Role.RECEPTION},
}

# 只出現在 effective_capabilities 裡、給後台判斷用的一項：可以直接發布共用內容
# （can_publish_shared_content）。不能授予，也不進 _CAPABILITY_ROLES。
SHARED_CONTENT_PUBLISH = "content.shared_publish"

# 角色符合之外，還要總管理者逐人授予（User.capabilities）才算擁有；總管理
# 者本身永遠擁有。content.shared 另由 can_edit_shared_content 判斷。
_GRANT_REQUIRED = {BOOKING_EXPORT, ADMISSIONS_STATS}


def roles_with(capability: str) -> set[Role]:
    """擁有這個 capability 的角色，給 SQL 篩選用（例如列出處理參觀案件的同事）。"""
    allowed_roles = _CAPABILITY_ROLES.get(capability)
    if allowed_roles is None:
        raise ValueError(f"未知的 capability：{capability}")
    if capability in _GRANT_REQUIRED:
        # 逐人授權的 capability 光看角色會多算沒被授權的人，要用 has_capability。
        raise ValueError(f"{capability} 要逐人判斷，不能只看角色")
    return set(allowed_roles)


def campus_scope(user: User) -> set[str] | None:
    """使用者的校區範圍；None 代表不限（總管理者涵蓋全部校區）。列表類
    端點沒指定校區時用它篩選，不要在路由裡各自判斷角色。"""
    if user.role == Role.SUPER_ADMIN:
        return None
    return {scope.campus_key for scope in user.campus_scopes}


def covers_campus(user: User, campus_key: str) -> bool:
    scope = campus_scope(user)
    return scope is None or campus_key in scope


def has_capability(user: User, capability: str) -> bool:
    allowed_roles = _CAPABILITY_ROLES.get(capability)
    if allowed_roles is None:
        raise ValueError(f"未知的 capability：{capability}")
    if user.role not in allowed_roles:
        return False
    if capability in _GRANT_REQUIRED and user.role != Role.SUPER_ADMIN:
        return has_grant(user, capability)
    return True


def effective_capabilities(user: User) -> list[str]:
    """這個人目前實際擁有的 capability（角色＋逐人授權），給後台決定要不要
    顯示按鈕；真正的檢查仍在各端點。校區範圍另看 campus_keys。"""
    caps = {capability for capability in _CAPABILITY_ROLES if has_capability(user, capability)}
    if can_edit_shared_content(user):
        caps.add(SHARED_CONTENT)
    if can_publish_shared_content(user):
        caps.add(SHARED_CONTENT_PUBLISH)
    return sorted(caps)


def require_scope(user: User, capability: str, campus_keys: list[str] | None = None) -> None:
    """所有 route/service/export/job 共用的權限檢查。

    - 沒有這個 `capability`（角色不符，或需要逐人授權卻沒被授予）→ 403（CapabilityDenied）。
    - `campus_keys` 給定時，super_admin 一律通過；其餘角色必須擁有其中
      *所有* campus 的 membership，否則視為「這個物件對你不存在」→ 404
      （ScopeDenied），不要用 403，避免洩漏物件存在性。
    """
    if not has_capability(user, capability):
        raise CapabilityDenied()

    if campus_keys is None:
        return
    scope = campus_scope(user)
    if scope is not None and not set(campus_keys).issubset(scope):
        raise ScopeDenied()


def has_grant(user: User, capability: str) -> bool:
    return capability in (user.capabilities or [])


def can_edit_shared_content(user: User) -> bool:
    """共用內容（首頁、頁尾、網站設定…）與共用素材：總管理者，或被明確授予
    content.shared 且角色本來就能編內容的人（內容編輯、分校管理者）。"""
    if user.role == Role.SUPER_ADMIN:
        return True
    return has_grant(user, SHARED_CONTENT) and has_capability(user, "content.manage")


def can_publish_shared_content(user: User) -> bool:
    """發布共用內容：總管理者，或有授權的分校管理者。內容編輯有授權也只能送審。"""
    if user.role == Role.SUPER_ADMIN:
        return True
    return has_grant(user, SHARED_CONTENT) and has_capability(user, "content.publish")


def permission_table() -> list[dict]:
    """整張權限表，給後台「各角色的權限」對照與使用者頁的預覽用（GET /admin/permission-table）。
    每一項：哪些角色有；`grant` 不是 None 時，總管理者以外的角色還要被逐人授予那一項才算有。
    後台只負責把 key 翻成人看得懂的話，不另抄一份規則。"""
    rows = [
        {"key": key, "roles": sorted(roles, key=list(Role).index), "grant": key if key in _GRANT_REQUIRED else None}
        for key, roles in _CAPABILITY_ROLES.items()
    ]
    # 共用內容不在 _CAPABILITY_ROLES（另由 can_edit／can_publish_shared_content 判斷），照同一條規則補上。
    shared_roles = {Role.SUPER_ADMIN, *GRANTABLE_CAPABILITIES[SHARED_CONTENT]}
    rows.append(
        {"key": SHARED_CONTENT, "roles": sorted(shared_roles & _CAPABILITY_ROLES["content.manage"], key=list(Role).index), "grant": SHARED_CONTENT}
    )
    rows.append(
        {
            "key": SHARED_CONTENT_PUBLISH,
            "roles": sorted(shared_roles & _CAPABILITY_ROLES["content.publish"], key=list(Role).index),
            "grant": SHARED_CONTENT,
        }
    )
    return rows

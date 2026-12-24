from __future__ import annotations

import pytest


def _payload(title="標題", since_label="SINCE 1997", body="內文", caption="說明"):
    return {"title": title, "since_label": since_label, "body_text": body, "caption": caption}


@pytest.mark.asyncio
async def test_public_site_returns_503_before_any_publish(public_client):
    response = await public_client.get("/api/website/v1/public/site")
    assert response.status_code == 503
    # 後台全站設定頁靠這個代碼判斷「還沒發布過」，不當成讀取失敗（B11-R4）。
    assert response.json()["detail"]["code"] == "NO_PUBLISHED_CONTENT"


@pytest.mark.asyncio
async def test_draft_does_not_change_public_release(admin_client, public_client):
    before = await public_client.get("/api/website/v1/public/site")
    assert before.status_code == 503  # 尚無 release

    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload(title="草稿標題")},
    )
    assert draft.status_code == 201, draft.text

    after_draft = await public_client.get("/api/website/v1/public/site")
    assert after_draft.status_code == 503  # 草稿不影響公開站，這裡仍未發布過


@pytest.mark.asyncio
async def test_publish_makes_content_public_and_stable_release(admin_client, public_client):
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload(title="發布前標題")},
    )
    revision_id = draft.json()["latest_revision"]["id"]

    publish = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/publish",
        json={"revision_id": revision_id},
    )
    assert publish.status_code == 200

    site = await public_client.get("/api/website/v1/public/site")
    assert site.status_code == 200
    body = site.json()
    assert body["content"]["home_about"]["title"] == "發布前標題"
    release_id = body["release_id"]

    # 再打一次，release_id 不變（沒有新發布動作）
    site_again = await public_client.get("/api/website/v1/public/site")
    assert site_again.json()["release_id"] == release_id


@pytest.mark.asyncio
async def test_editing_after_publish_does_not_change_public_release(admin_client, public_client):
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload(title="第一版")},
    )
    revision_id = draft.json()["latest_revision"]["id"]
    await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/publish", json={"revision_id": revision_id}
    )
    before = await public_client.get("/api/website/v1/public/site")

    # 儲存新草稿但不發布
    draft2 = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 1, "payload": _payload(title="第二版尚未發布")},
    )
    assert draft2.status_code == 201

    after = await public_client.get("/api/website/v1/public/site")
    assert after.json()["release_id"] == before.json()["release_id"]
    assert after.json()["content"]["home_about"]["title"] == "第一版"


@pytest.mark.asyncio
async def test_version_conflict_rejected(admin_client):
    await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload(title="A")},
    )
    # 用過期的 expected_version 再送一次
    stale = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload(title="B")},
    )
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "CONTENT_VERSION_CONFLICT"


@pytest.mark.asyncio
async def test_campus_admin_cannot_edit_shared_home_content(minghua_client):
    response = await minghua_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload()},
    )
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_javascript_url_scheme_rejected(admin_client):
    response = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={
            "expected_version": 0,
            "payload": _payload(body="javascript:alert(1)"),
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_unknown_content_kind_returns_404(admin_client):
    response = await admin_client.get("/api/website/v1/admin/content-items/not-a-real-kind")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_home_hero_kind_roundtrip(admin_client, public_client):
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/home_hero/revisions",
        json={
            "expected_version": 0,
            "payload": {
                "eyebrow": "常春藤幼兒園 · 高雄五校",
                "copy_lines": ["第一行", "第二行"],
                "cta_label": "看看孩子的一天",
            },
        },
    )
    assert draft.status_code == 201, draft.text
    revision_id = draft.json()["latest_revision"]["id"]

    publish = await admin_client.post(
        "/api/website/v1/admin/content-items/home_hero/publish", json={"revision_id": revision_id}
    )
    assert publish.status_code == 200

    site = await public_client.get("/api/website/v1/public/site")
    # 2026-09-23 拿掉首屏按鈕：舊前端送來的按鈕文字直接忽略，不存也不輸出。
    # 沒設的素材版位（None／空字串）＝官網沿用內建影片與照片。
    hero = {k: v for k, v in site.json()["content"]["home_hero"].items() if v not in (None, "")}
    assert hero == {
        "eyebrow": "常春藤幼兒園 · 高雄五校",
        "copy_lines": ["第一行", "第二行"],
    }


@pytest.mark.asyncio
async def test_home_hero_rejects_too_many_copy_lines(admin_client):
    response = await admin_client.post(
        "/api/website/v1/admin/content-items/home_hero/revisions",
        json={
            "expected_version": 0,
            "payload": {
                "eyebrow": "x",
                "copy_lines": ["1", "2", "3", "4"],
                "cta_label": "x",
            },
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_site_footer_kind_roundtrip(admin_client, public_client):
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/site_footer/revisions",
        json={
            "expected_version": 0,
            "payload": {
                "tagline": "測試標語",
                "copyright": "測試版權",
                "bottom_note": "測試備註",
                "campus_list_label": "測試校區清單",
            },
        },
    )
    assert draft.status_code == 201
    revision_id = draft.json()["latest_revision"]["id"]
    await admin_client.post(
        "/api/website/v1/admin/content-items/site_footer/publish", json={"revision_id": revision_id}
    )
    site = await public_client.get("/api/website/v1/public/site")
    assert site.json()["content"]["site_footer"]["tagline"] == "測試標語"


def _campus_profile_payload(name: str) -> dict:
    return {
        "name": name,
        "district": "測試區",
        "address": "測試地址",
        "phone": "07-000-0000",
        "facebook": "https://facebook.com/test",
        "line": "",
    }


@pytest.mark.asyncio
async def test_campus_scoped_content_kind_isolated_per_campus(admin_client, public_client):
    """campus_profile 是非共用 kind，每校各一份；/public/site 要用
    campus_key 分層，不能讓其中一校的資料蓋掉另一校（get_public_content
    的真正 bug：曾經直接用 kind 當 key，多校會互相覆蓋）。"""
    for key, name in (("yihua", "義華測試"), ("minghua", "明華測試")):
        draft = await admin_client.post(
            f"/api/website/v1/admin/content-items/campus_profile/revisions?campus_key={key}",
            json={"expected_version": 0, "payload": _campus_profile_payload(name)},
        )
        assert draft.status_code == 201, draft.text
        revision_id = draft.json()["latest_revision"]["id"]
        publish = await admin_client.post(
            f"/api/website/v1/admin/content-items/campus_profile/publish?campus_key={key}",
            json={"revision_id": revision_id},
        )
        assert publish.status_code == 200, publish.text

    site = await public_client.get("/api/website/v1/public/site")
    profiles = site.json()["content"]["campus_profile"]
    assert profiles["yihua"]["name"] == "義華測試"
    assert profiles["minghua"]["name"] == "明華測試"


@pytest.mark.asyncio
async def test_campus_admin_cannot_edit_other_campus_profile(minghua_client):
    response = await minghua_client.post(
        "/api/website/v1/admin/content-items/campus_profile/revisions?campus_key=yihua",
        json={"expected_version": 0, "payload": _campus_profile_payload("越權測試")},
    )
    assert response.status_code in (403, 404)


@pytest.mark.asyncio
async def test_campus_admin_can_edit_own_campus_profile(minghua_client):
    response = await minghua_client.post(
        "/api/website/v1/admin/content-items/campus_profile/revisions?campus_key=minghua",
        json={"expected_version": 0, "payload": _campus_profile_payload("明華自編")},
    )
    assert response.status_code == 201, response.text


@pytest.mark.asyncio
async def test_campus_profile_blank_name_address_phone_saves_but_cannot_publish(admin_client):
    """校名、地址、參觀專線清空：草稿照存，發布擋下並講出哪幾欄（官網五校卡、
    分校頁、預約頁會出現空白）。"""
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_profile/revisions?campus_key=yihua",
        json={"expected_version": 0, "payload": _campus_profile_payload("義華") | {"address": "  ", "phone": ""}},
    )
    assert draft.status_code == 201, draft.text
    publish = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_profile/publish?campus_key=yihua",
        json={"revision_id": draft.json()["latest_revision"]["id"]},
    )
    assert publish.status_code == 409, publish.text
    message = publish.json()["detail"]["message"]
    assert "地址、參觀專線不能空白" in message
    assert "校名" not in message


@pytest.mark.asyncio
async def test_campus_profile_blank_district_cannot_publish(admin_client):
    """行政區清空也擋發布：官網寫「高雄 · 」「2021 · 」，後面是空的（2026-12-24）。"""
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_profile/revisions?campus_key=yihua",
        json={"expected_version": 0, "payload": _campus_profile_payload("義華") | {"district": " "}},
    )
    assert draft.status_code == 201, draft.text
    publish = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_profile/publish?campus_key=yihua",
        json={"revision_id": draft.json()["latest_revision"]["id"]},
    )
    assert publish.status_code == 409, publish.text
    assert "行政區不能空白" in publish.json()["detail"]["message"]


@pytest.mark.asyncio
async def test_campus_profile_instagram_youtube_published(admin_client, public_client):
    """2026-09-25 新增 IG／YouTube：有值照存照發布；舊版本沒有這兩欄仍可存（上面
    _campus_profile_payload 就沒帶），存下來補成空字串。"""
    payload = _campus_profile_payload("義華測試") | {
        "instagram": "https://www.instagram.com/ivy.kids.school.ig/",
        "youtube": "https://www.youtube.com/@IvyKidsVideos",
    }
    for key, body in (("yihua", payload), ("minghua", _campus_profile_payload("明華測試"))):
        draft = await admin_client.post(
            f"/api/website/v1/admin/content-items/campus_profile/revisions?campus_key={key}",
            json={"expected_version": 0, "payload": body},
        )
        assert draft.status_code == 201, draft.text
        publish = await admin_client.post(
            f"/api/website/v1/admin/content-items/campus_profile/publish?campus_key={key}",
            json={"revision_id": draft.json()["latest_revision"]["id"]},
        )
        assert publish.status_code == 200, publish.text

    profiles = (await public_client.get("/api/website/v1/public/site")).json()["content"]["campus_profile"]
    assert profiles["yihua"]["instagram"] == "https://www.instagram.com/ivy.kids.school.ig/"
    assert profiles["yihua"]["youtube"] == "https://www.youtube.com/@IvyKidsVideos"
    assert profiles["minghua"]["instagram"] == ""
    assert profiles["minghua"]["youtube"] == ""


@pytest.mark.asyncio
@pytest.mark.parametrize("field", ["instagram", "youtube"])
@pytest.mark.parametrize("value", ["javascript:alert(1)", "data:text/html,<script>", "www.instagram.com/x"])
async def test_campus_profile_social_links_require_safe_url(admin_client, field, value):
    response = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_profile/revisions?campus_key=yihua",
        json={"expected_version": 0, "payload": _campus_profile_payload("義華") | {field: value}},
    )
    assert response.status_code == 422, response.text


@pytest.mark.asyncio
async def test_day_experience_moments_bounds_and_duplicate_key_rejected(admin_client):
    def moment(key: str) -> dict:
        return {
            "key": key,
            "time": "08:00",
            "label": "早晨",
            "caption": "caption",
            "title": "title",
            "story": "story",
            "question": "question",
            "answer": "answer",
        }

    too_few = await admin_client.post(
        "/api/website/v1/admin/content-items/day_experience/revisions",
        json={
            "expected_version": 0,
            "payload": {
                "eyebrow": "e",
                "eyebrow_en": "e",
                "note": "n",
                "source_note": "s",
                "moments": [],
            },
        },
    )
    assert too_few.status_code == 422

    duplicate_key = await admin_client.post(
        "/api/website/v1/admin/content-items/day_experience/revisions",
        json={
            "expected_version": 0,
            "payload": {
                "eyebrow": "e",
                "eyebrow_en": "e",
                "note": "n",
                "source_note": "s",
                "moments": [moment("morning"), moment("morning")],
            },
        },
    )
    assert duplicate_key.status_code == 422

    ok = await admin_client.post(
        "/api/website/v1/admin/content-items/day_experience/revisions",
        json={
            "expected_version": 0,
            "payload": {
                "eyebrow": "e",
                "eyebrow_en": "e",
                "note": "n",
                "source_note": "s",
                "moments": [moment("morning"), moment("noon")],
            },
        },
    )
    assert ok.status_code == 201, ok.text


def _tour_spot(name: str, x: float = 50, y: float = 50) -> dict:
    return {"name": name, "x": x, "y": y, "text": "text", "question": "question"}


def _tour_scene(key: str) -> dict:
    return {
        "key": key,
        "name": "場景",
        "image": "campus",
        "intro": "intro",
        "spots": [_tour_spot("熱點 1")],
    }


@pytest.mark.asyncio
async def test_campus_tour_scene_and_spot_bounds(admin_client):
    too_many_scenes = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_tour/revisions?campus_key=yihua",
        json={
            "expected_version": 0,
            "payload": {"scenes": [_tour_scene(f"s{i}") for i in range(7)]},
        },
    )
    assert too_many_scenes.status_code == 422

    duplicate_scene_key = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_tour/revisions?campus_key=yihua",
        json={
            "expected_version": 0,
            "payload": {"scenes": [_tour_scene("dup"), _tour_scene("dup")]},
        },
    )
    assert duplicate_scene_key.status_code == 422

    too_many_spots = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_tour/revisions?campus_key=yihua",
        json={
            "expected_version": 0,
            "payload": {
                "scenes": [
                    {
                        "key": "s1",
                        "name": "場景",
                        "image": "campus",
                        "intro": "intro",
                        "spots": [_tour_spot(f"熱點{i}") for i in range(9)],
                    }
                ]
            },
        },
    )
    assert too_many_spots.status_code == 422

    x_out_of_range = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_tour/revisions?campus_key=yihua",
        json={
            "expected_version": 0,
            "payload": {"scenes": [{**_tour_scene("s1"), "spots": [_tour_spot("h", x=150, y=50)]}]},
        },
    )
    assert x_out_of_range.status_code == 422

    ok = await admin_client.post(
        "/api/website/v1/admin/content-items/campus_tour/revisions?campus_key=yihua",
        json={"expected_version": 0, "payload": {"scenes": [_tour_scene("s1"), _tour_scene("s2")]}},
    )
    assert ok.status_code == 201, ok.text


@pytest.mark.asyncio
async def test_campus_tour_isolated_per_campus(admin_client, public_client):
    for key in ("yihua", "minghua"):
        draft = await admin_client.post(
            f"/api/website/v1/admin/content-items/campus_tour/revisions?campus_key={key}",
            json={"expected_version": 0, "payload": {"scenes": [_tour_scene(f"{key}-scene")]}},
        )
        assert draft.status_code == 201, draft.text
        revision_id = draft.json()["latest_revision"]["id"]
        publish = await admin_client.post(
            f"/api/website/v1/admin/content-items/campus_tour/publish?campus_key={key}",
            json={"revision_id": revision_id},
        )
        assert publish.status_code == 200, publish.text

    site = await public_client.get("/api/website/v1/public/site")
    tours = site.json()["content"]["campus_tour"]
    assert tours["yihua"]["scenes"][0]["key"] == "yihua-scene"
    assert tours["minghua"]["scenes"][0]["key"] == "minghua-scene"


@pytest.mark.asyncio
async def test_public_site_read_requires_no_auth(public_client, admin_client):
    draft = await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/revisions",
        json={"expected_version": 0, "payload": _payload(title="公開內容")},
    )
    revision_id = draft.json()["latest_revision"]["id"]
    await admin_client.post(
        "/api/website/v1/admin/content-items/home_about/publish", json={"revision_id": revision_id}
    )
    response = await public_client.get("/api/website/v1/public/site")
    assert response.status_code == 200
    assert "content" in response.json()


@pytest.mark.asyncio
@pytest.mark.parametrize(("booking_phone", "expected"), [("07-375-7081", "07-375-9999"), ("073757081", "07-375-9999"), ("0800-000-123", "0800-000-123")])
async def test_changed_campus_phone_follows_into_booking_config(admin_client, public_client, booking_phone, expected):
    """來電預約的致電鈕讀預約設定的電話：和五校介紹原本同一支就跟著換，刻意填另一支的不動（2026-12-24）。"""
    api = "/api/website/v1"

    async def publish(version: int, phone: str) -> None:
        draft = await admin_client.post(
            f"{api}/admin/content-items/campus_profile/revisions?campus_key=renwu",
            json={"expected_version": version, "payload": _campus_profile_payload("仁武校") | {"phone": phone}},
        )
        assert draft.status_code == 201, draft.text
        item = draft.json()
        done = await admin_client.post(
            f"{api}/admin/content-items/campus_profile/publish?campus_key=renwu",
            json={"revision_id": item["latest_revision"]["id"], "expected_published_revision_id": item["current_published_revision_id"]},
        )
        assert done.status_code == 200, done.text

    await publish(0, "07-375-7081")
    config = (await admin_client.get(f"{api}/admin/booking-config/renwu")).json()
    saved = await admin_client.patch(
        f"{api}/admin/booking-config/renwu",
        json={"expected_version": config["version"], "mode": "phone", "phone": booking_phone, "line_url": None, "external_url": None, "message": None},
    )
    assert saved.status_code == 200, saved.text
    await publish(1, "07-375-9999")
    public = (await public_client.get(f"{api}/public/booking-config/renwu")).json()
    assert public["phone"] == expected
    assert (public["version"] != saved.json()["version"]) == (expected != booking_phone)

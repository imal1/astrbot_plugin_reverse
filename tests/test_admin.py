from types import SimpleNamespace

import pytest

from reverse.service import Reverse


@pytest.mark.parametrize("name", [None, "", "guest", "api_key:root"])
@pytest.mark.parametrize("operation", ["snapshot", "persona.create"])
async def test_admin_boundary(tmp_path, name, operation):
    api = Reverse(
        tmp_path,
        SimpleNamespace(admin="api_key:root" if name == "api_key:root" else "root"),
    )
    answer = await api.dispatch(name, {"action": operation})
    assert answer["error"]["code"] == "forbidden"
    assert not answer.get("data")


async def test_new_install_and_reload(tmp_path):
    host = SimpleNamespace(admin="root", platforms=list, bases=list, providers=list)

    async def snapshot():
        api = Reverse(tmp_path, host)
        return (await api.dispatch("root", {"action": "snapshot"}))["data"]

    fresh = await snapshot()
    assert fresh["personas"] == fresh["bindings"] == []
    assert fresh["settings"]["notify_admin_on_error"] is False
    assert fresh == await snapshot()


async def test_notify_admin_setting_upgrade_validation_and_persistence(tmp_path, host):
    import json
    import sqlite3
    from contextlib import closing
    from uuid import uuid4

    from reverse.service import initial_state

    # 模拟旧版数据库：settings 中没有 notify_admin_on_error。
    legacy = initial_state()
    legacy["settings"].pop("notify_admin_on_error")
    api = Reverse(tmp_path, host)
    with closing(sqlite3.connect(api.store.path)) as db, db:
        db.execute("UPDATE state SET data=? WHERE id=1", (json.dumps(legacy),))

    upgraded = Reverse(tmp_path, host)
    snap = (await upgraded.dispatch("root", {"action": "snapshot"}))["data"]
    assert snap["settings"]["notify_admin_on_error"] is False

    # 非布尔值拒绝。
    for bad in (1, "true", None):
        err = await upgraded.dispatch(
            "root",
            {
                "action": "settings.update",
                "version": snap["version"],
                "request_id": uuid4().hex,
                "payload": {"notify_admin_on_error": bad},
            },
        )
        assert err["error"]["code"] == "validation_error"
        assert err["error"]["field"] == "notify_admin_on_error"

    # 开启并持久化，重载后保持开启。
    saved = await upgraded.dispatch(
        "root",
        {
            "action": "settings.update",
            "version": snap["version"],
            "request_id": uuid4().hex,
            "payload": {"notify_admin_on_error": True},
        },
    )
    assert saved["ok"] and saved["data"]["settings"]["notify_admin_on_error"] is True

    reloaded = Reverse(tmp_path, host)
    after = (await reloaded.dispatch("root", {"action": "snapshot"}))["data"]
    assert after["settings"]["notify_admin_on_error"] is True

    # 清空数据恢复默认关闭。
    preview = (await reloaded.dispatch("root", {"action": "data.clear_preview"}))[
        "data"
    ]
    cleared = await reloaded.dispatch(
        "root",
        {
            "action": "data.clear_all",
            "version": after["version"],
            "request_id": uuid4().hex,
            "payload": {
                "confirm_text": "CLEAR_ALL",
                "impact_id": preview["impact_id"],
            },
        },
    )
    assert (
        cleared["ok"] and cleared["data"]["settings"]["notify_admin_on_error"] is False
    )


@pytest.mark.parametrize(
    "change",
    [
        {"name": " "},
        {"name": "人" * 25},
        {"body": " "},
        {"body": "x" * 2001},
        {"fixed_settings": "x" * 2001},
        {"stage": 0},
        {"stage": 1},
        {"stage": True},
        {"examples": [{"user": "问", "assistant": ""}]},
        {"base_persona_id": "unknown"},
    ],
)
async def test_validation(call, change):
    result = await call(
        "persona.create", dict({"name": "小满", "body": "沉稳"}, **change)
    )
    assert result["error"]["code"] == "validation_error" and result["error"]["field"]
    assert not (await call())["data"]["personas"]


async def test_save_with_stale_progress(call, host, tmp_path):
    draft = {
        "name": " 小满 ",
        "body": " 沉稳 ",
        "base_persona_id": "base",
        "stage": "revealing",
    }
    response = await call("persona.create", draft, request_id="single")
    p = response["data"]["personas"][0]
    assert p["name"] == "小满" and not host.calls
    assert (await call("persona.create", draft, request_id="single"))[
        "idempotent_replay"
    ]
    assert (await call("persona.create", draft, version=1))["error"][
        "code"
    ] == "version_conflict"
    assert (await call("persona.create", draft))["error"]["code"] == "validation_error"
    edit = dict(p, name="小雨", progress={"value": 100})
    assert (await call("persona.update", dict(edit, content_revision=0)))["error"][
        "code"
    ] == "version_conflict"
    assert (await call("persona.update", edit))["ok"]
    api = Reverse(tmp_path, host)
    saved = (await api.dispatch("root", {"action": "snapshot"}))["data"]["personas"][0]
    assert (
        saved["id"] == p["id"]
        and saved["name"] == "小雨"
        and saved["growth"]["x"] == 70
    )


async def test_batch_bind(call):
    p = (await call("persona.create", {"name": "小满", "body": "沉稳"}))["data"][
        "personas"
    ][0]
    scene = {
        "platform": "qq",
        "platform_instance_id": "qq1",
        "chat_type": "group",
        "target_id": "123",
    }
    rule = dict(
        scene, persona_id=p["id"], scope="target", target_ids=["123", " 123 ", "456"]
    )
    preview = (await call("impact", {"action": "binding.upsert", "payload": rule}))[
        "data"
    ]
    assert len(preview["scenes"]) == 2 and all(
        row["changed"] for row in preview["scenes"]
    )
    assert not (await call("binding.resolve", scene))["data"]["persona_id"]
    rows = (await call("binding.upsert", rule))["data"]["bindings"]
    assert len(rows) == 2
    for change in [
        {"target_ids": ["789", "456"]},
        {"platform_instance_id": "unknown"},
        {"target_ids": ["42", "x" * 65]},
    ]:
        assert (await call("binding.upsert", dict(rule, **change)))["error"][
            "code"
        ] == "validation_error"
    assert (await call())["data"]["bindings"] == rows
    query = (await call("binding.resolve", scene))["data"]
    assert query["persona_id"] == p["id"] and len(query["layers"]) == 4
    assert (await call("binding.delete", {"id": rows[0]["id"]}))["ok"]
    assert not (await call("binding.resolve", scene))["data"]["persona_id"]


async def test_impact_counts_only_targeted_rules(call):
    pid = (await call("persona.create", {"name": "测试", "body": "正文"}))["data"][
        "selected_id"
    ]
    rule = {
        "platform": "qq",
        "platform_instance_id": "qq1",
        "scope": "target",
        "chat_type": "group",
        "target_ids": ["1", "2"],
        "persona_id": pid,
    }
    await call("binding.upsert", dict(rule, chat_type="private", target_ids=["OTHER"]))

    async def preview(action, payload):
        return (await call("impact", {"action": action, "payload": payload}))["data"]

    rows = await preview("binding.upsert", rule)
    assert rows["targets"] == len(rows["scenes"]) == 2
    ids = (await call("binding.upsert", rule))["data"]["bindings"]
    single = await preview("binding.delete", {"id": ids[-1]["id"]})
    assert single["targets"] == len(single["scenes"]) == 1
    batch = await preview("binding.upsert", dict(rule, scope="platform"))
    assert (
        batch["rules"] == 1
        and len(batch["scenes"]) == 2
        and not any(row["changed"] for row in batch["scenes"])
    )

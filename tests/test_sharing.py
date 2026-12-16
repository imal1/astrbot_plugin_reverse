import json

import pytest
from test_plugin import event, req
from test_render import bound as bound  # noqa: PLC0414


async def test_copy_and_import(api, bound, call):
    pid = bound["id"]
    with api.store.transaction(write=True) as (state, _):
        p = state["personas"][0]
        p["growth"].update(
            x=67.3,
            h=52.8,
            access_mode="whitelist",
            access_members=[{"user_id": "PRIVATE"}],
        )
        p["body"] = "<script>"
    result = await call("persona.export", {"persona_id": pid})
    assert result["ok"]
    raw = result["data"]["text"]
    assert all(
        s not in raw
        for s in ("PRIVATE", "67.3", "52.8", pid, "温柔", "base_persona_id")
    )
    injected = dict(json.loads(raw), id=pid, base_persona_id="base")
    injected["growth"].update(x=92, access_mode="whitelist")
    data = {"text": json.dumps(injected)}
    preview = await call("persona.import_preview", data)
    assert (
        preview["data"]["draft"]["stage"] == "revealing"
        and preview["data"]["draft"]["body"] == "<script>"
    )
    for action, payload in [
        ("persona.import", dict(data, name="新建")),
        ("persona.duplicate", {"persona_id": pid, "name": "副本"}),
    ]:
        answer = await call(action, payload)
        assert answer["ok"]
        p = answer["data"]["personas"][-1]
        assert (
            p["id"] != pid
            and p["growth"]["x"] == p["growth"]["h"] == 70
            and p["growth"]["access_mode"] == "all"
        )
        assert len(answer["data"]["bindings"]) == 1
        assert not (await call(action, payload))["ok"]


@pytest.mark.parametrize(
    "patch",
    [
        {"stage": 70},
        {"examples": [{"user": "a"}]},
        {"growth": []},
        {"growth": {"min_degree": 0}},
        {"example_mode": "wrong"},
        {"stage": "wrong"},
        {"name": False},
    ],
)
async def test_bad_import(call, patch):
    obj = {"name": "a", "body": "b", "stage": "full", **patch}
    for value in (json.dumps(obj), " " * 99990 + json.dumps(obj), "{}", "null"):
        for action in ("persona.import_preview", "persona.import"):
            result = await call(action, {"text": value, "name": "a"})
            assert not result["ok"]
    assert not (await call())["data"]["personas"]


async def test_delete_clear(api, host, bound, call):
    host.results = ["融合"]
    await api.apply(event("A"), req())
    pid = bound["id"]
    payload = {"persona_id": pid}
    preview = await call("persona.delete_preview", payload)
    assert preview["ok"]
    assert (
        preview["data"]["scenes"][0]["after"] is None
        and preview["data"]["progress"]["x"] == 70
    )
    assert (await call("persona.delete", payload))["ok"]
    state = (await call())["data"]
    assert not any(state["clear_summary"].values()) and not state["bindings"]
    await call("persona.create", {"name": "a", "body": "b"})
    summary = (await call("data.clear_preview"))["data"]
    assert summary["personas"] == 1
    payload = {"impact_id": summary["impact_id"]}
    assert not (await call("data.clear_all", payload))["ok"]
    result = await call("data.clear_all", dict(payload, confirm_text="CLEAR_ALL"))
    assert result["ok"]
    assert not result["data"]["known_scenes"] and not any(
        result["data"]["clear_summary"].values()
    )


async def test_bounds_around_stage(api, bound, call):
    with api.store.transaction(write=True) as (state, _):
        state["personas"][0]["growth"].update(
            x=73.6, h=74.1, min_degree=72, max_degree=80
        )
    data = {"persona_id": bound["id"]}
    res = await call("persona.export", data)
    assert res["ok"]
    raw = res["data"]["text"]
    assert "73.6" not in raw and "74.1" not in raw and "revealing" in raw
    preview = await call("persona.import_preview", {"text": raw})
    assert (
        preview["data"]["growth"]["x"] == 72 and "72%" in preview["data"]["warnings"][0]
    )
    fractional = json.loads(raw)
    fractional["growth"]["min_degree"] = 72.123456
    adjusted = (await call("persona.import_preview", {"text": json.dumps(fractional)}))[
        "data"
    ]
    assert "72.12%" in adjusted["warnings"][0] and adjusted["growth"]["x"] == 72.123456
    result = await call("persona.duplicate", dict(data, name="副本"))
    assert result["data"]["personas"][-1]["growth"]["initial"]["h"] == 72


@pytest.mark.parametrize("same", [True, False])
async def test_bulk_deletion(call, same):
    a = (await call("persona.create", {"name": "甲", "body": "a"}))["data"][
        "selected_id"
    ]
    b = (await call("persona.create", {"name": "乙", "body": "b"}))["data"][
        "selected_id"
    ]
    for scope, pid in [("all", b if same else a), ("platform", b)]:
        assert (
            await call(
                "binding.upsert",
                {
                    "persona_id": pid,
                    "scope": scope,
                    "chat_type": "group",
                    "platform": "qq",
                },
            )
        )["ok"]
    detail = (await call("persona.delete_preview", {"persona_id": b}))["data"]
    assert not detail["scenes"]
    assert detail["bulk_rules"][-1] == {
        "scope": "platform",
        "platform": "qq",
        "chat_type": "group",
        "after": None if same else a,
    }

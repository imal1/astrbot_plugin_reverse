import asyncio
import json

import pytest
from test_evaluate import ANSWER, turn
from test_evaluate import active as active  # noqa: PLC0414
from test_plugin import Obj, event, req
from test_render import DRAFT
from test_render import bound as bound  # noqa: PLC0414

SOURCE = "astrbot_plugin_memory_companion"
SETTINGS = {
    "memory_linkage_enabled": True,
    "memory_source_id": SOURCE,
    "eval_model_mode": "custom_llm",
    "eval_model_id": "chat",
    "eval_every_turns": 1,
}
HISTORY = {
    "source_id": SOURCE,
    "scope_id": "authorized",
    "draft": DRAFT,
    "guide": "引导",
}
SUGGESTION = {"x": 67.3, "h": 52.8, "c": 43, "trend": "up"}


def install(host, bridge):
    host.context = Obj(
        persona_manager=None,
        get_registered_star=lambda name: (
            Obj(star_cls=Obj(memory_companion=bridge)) if name == SOURCE else None
        ),
    )


async def test_memory_status(call, host):
    async def status():
        return (await call("memory.status"))["data"][0]["status"]

    assert await status() == "not_installed"
    bridge = Obj()
    install(host, bridge)
    assert await status() == "api_unavailable"
    bridge.recall = lambda: None
    assert await status() == "daily_only"
    assert (await call("settings.update", SETTINGS))["ok"]
    assert not (await call("memory.history_init_preview", HISTORY))["ok"]
    bridge.p5_capability_status = lambda: {"error_code": "p5_attestation_required"}
    assert await status() == "permission_denied"


@pytest.mark.parametrize(
    "response",
    [
        {"ok": False},
        {"ok": True, "memories": []},
        TimeoutError(),
        {
            "ok": True,
            "memories": [
                {"content": "私密标记", "reason": "acl_allowed:private:X"},
                {"content": "群内允许", "reason": "acl_allowed:group:G"},
            ],
        },
    ],
)
async def test_only_event_scope(api, call, host, active, response):
    calls = []

    async def recall(event, query, top_k):
        calls.append(event)
        if isinstance(response, Exception):
            raise response
        return response

    install(host, Obj(recall=recall))
    host.results.extend([ANSWER, ANSWER])
    assert (await call("settings.update", {"eval_every_turns": 1}))["ok"]
    await turn(api, 1)
    await api.evaluation.wait()
    assert not calls
    assert (await call("settings.update", SETTINGS))["ok"]
    await turn(api, 2)
    await api.evaluation.wait()
    assert (
        len(calls) == 1 and len(host.calls) == 3 and "私密标记" not in str(host.calls)
    )
    if isinstance(response, dict) and response.get("memories"):
        assert "群内允许" in host.calls[-1][2]
    assert "群内允许" not in str(await call())


async def test_private_memory_only_in_evaluation(api, call, active, host):
    ev = event("a", "")
    extra = {}
    ev.set_extra = extra.__setitem__
    ev.get_extra = extra.get
    ev.message_obj = Obj(message_id="one")
    ev.get_message_str = lambda: "互动"

    async def recall(event, query, top_k):
        assert event is ev
        return {
            "ok": True,
            "memories": [{"content": "私密标记", "reason": "acl_allowed:private:X"}],
        }

    install(host, Obj(recall=recall))
    host.results.append(ANSWER)
    await call(
        "binding.upsert", {"persona_id": active, "scope": "all", "chat_type": "private"}
    )
    await call("settings.update", SETTINGS)
    request = req()
    await api.apply(ev, request)
    api.evaluation.complete(ev, "回应")
    await api.evaluation.wait()
    assert "私密标记" in host.calls[-1][2]
    assert "私密标记" not in str(
        [
            host.calls[:-1],
            request,
            await call(),
            await call("persona.export", {"persona_id": active}),
            await call("growth.logs", {"persona_id": active}),
        ]
    )


async def test_history_authorized_once(call, host):
    async def history(admin, scope_id):
        assert admin == "root" and scope_id == "authorized"
        return {"ok": True, "memories": [{"content": "私密标记"}]}

    bridge = Obj(
        recall=lambda: None,
        authorized_history_scopes=lambda admin: [{"id": "authorized", "name": "可读"}],
        read_authorized_history=history,
    )
    install(host, bridge)
    await call("settings.update", SETTINGS)
    host.results = [json.dumps(SUGGESTION)] * 2

    async def suggest():
        r = await call("memory.history_init_preview", HISTORY)
        assert r["ok"] and r["data"]["progress"] == SUGGESTION
        assert "私密标记" not in str(r) and not (await call())["data"]["personas"]
        return dict(HISTORY, suggestion_id=r["data"]["suggestion_id"])

    payload = await suggest()
    bridge.authorized_history_scopes = lambda admin: []
    assert not (await call("memory.history_init_confirm", payload))["ok"]
    bridge.authorized_history_scopes = lambda admin: [
        {"id": "authorized", "name": "可读"}
    ]
    payload = await suggest()
    assert not (await call("memory.history_init_confirm", dict(payload, guide="改")))[
        "ok"
    ]
    result = await call("memory.history_init_confirm", payload, request_id="confirm")
    assert result["ok"]
    assert (await call("memory.history_init_confirm", payload, request_id="confirm"))[
        "idempotent_replay"
    ]
    assert not (await call("memory.history_init_confirm", payload))["ok"]
    p = result["data"]["personas"][0]
    assert p["growth"]["initial"] == SUGGESTION and not p["growth"]["completion_active"]
    after = await call("growth.reset", {"persona_id": p["id"], "progress_revision": 1})
    assert (
        after["data"]["personas"][0]["growth"]["trend_velocity"]
        == p["growth"]["trend_velocity"]
        == 1
    )
    assert (
        not result["data"]["bindings"]
        and len((await call())["data"]["personas"]) == 1
        and "私密标记" not in str(result)
    )


@pytest.mark.parametrize(
    ("cap", "status"),
    [
        (None, "api_unavailable"),
        ({"state": "degraded"}, "api_unavailable"),
        ({"recall_gate": True}, "permission_denied"),
        ({"recall_gate": False, "bridge_gate": True}, "daily_only"),
    ],
)
async def test_p5(call, host, cap, status):
    install(host, Obj(recall=lambda: None, p5_capability_status=lambda: cap))
    assert (await call("memory.status"))["data"][0]["status"] == status


async def test_unloaded_bridge(call, host, active, api):
    async def recall(**kwargs):
        star.initialized = False
        return {
            "ok": True,
            "memories": [{"content": "已撤回", "reason": "acl_allowed:group:G"}],
        }

    star = Obj(star_cls=Obj(memory_companion=Obj(recall=recall)), initialized=True)
    host.context = Obj(persona_manager=None, get_registered_star=lambda _: star)
    host.results.append(ANSWER)
    await call("settings.update", SETTINGS)
    await turn(api, 1)
    await api.evaluation.wait()
    assert "已撤回" not in str(host.calls)
    assert (await call("memory.status"))["data"][0]["status"] == "api_unavailable"


@pytest.mark.parametrize("change", ["unload", "deny", "replace"])
async def test_memory_revoked_during_evaluation(call, host, active, api, change):
    async def recall(**kwargs):
        return {
            "ok": True,
            "memories": [{"content": "已获授权", "reason": "acl_allowed:group:G"}],
        }

    source = Obj(recall=recall)
    install(host, source)
    await call("settings.update", SETTINGS)
    future = asyncio.Future()
    host.results.append(future)
    await turn(api, 1)
    await asyncio.sleep(0)
    assert "已获授权" in host.calls[-1][2]
    if change == "deny":
        source.p5_capability_status = lambda: {"recall_gate": True}
    else:
        install(host, None if change == "unload" else Obj(recall=recall))
    future.set_result(ANSWER)
    await api.evaluation.wait()
    state = (await call())["data"]
    assert state["personas"][0]["growth"]["x"] == 70
    assert state["clear_summary"]["records"] == 0

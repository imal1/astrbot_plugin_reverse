"""从管理页和正式消息入口验证档案专用模型。"""

import asyncio
import json
import sys
from copy import deepcopy
from unittest.mock import AsyncMock, Mock

import pytest
from test_evaluate import ANSWER
from test_growth import params
from test_memory import HISTORY, SOURCE, SUGGESTION, install
from test_plugin import Obj, event, req
from test_render import DRAFT

from reverse.host import AstrHost
from reverse.service import Reverse


@pytest.fixture
def models(host):
    items = [{"id": name, "name": name} for name in ("chat", "alpha", "beta")]
    host.providers = lambda: items
    host.context = Obj(persona_manager=None, get_config=lambda **_: {})
    host.pin_model = AstrHost(host.context).pin_model
    return items


async def test_optional_model_persists_without_changing_common_settings(
    api, call, host, models, tmp_path
):
    settings = (await call("settings.update", {"fusion_model_id": "beta"}))["data"][
        "settings"
    ]
    draft = {"name": "私聊", "body": "沉稳"}
    saved = await call("persona.create", dict(draft, model_id="alpha"))
    p = saved["data"]["personas"][0]
    assert p["model_id"] == "alpha"
    await call("persona.create", dict(draft, name="群聊"))
    # 模拟升级前尚无专用模型字段的档案。
    with api.store.transaction(write=True) as (state, _):
        state["personas"][-1].pop("model_id")
    reloaded = Reverse(tmp_path, host)
    snapshot = (await reloaded.dispatch("root", {"action": "snapshot"}))["data"]
    assert [item["model_id"] for item in snapshot["personas"]] == ["alpha", None]
    assert snapshot["settings"] == settings
    edit = {"id": p["id"], "content_revision": p["content_revision"]}
    renamed = (await call("persona.update", dict(edit, name="新名称")))["data"]
    assert renamed["personas"][0]["model_id"] == "alpha"
    edit["content_revision"] = renamed["personas"][0]["content_revision"]
    reset = (await call("persona.update", dict(edit, model_id=None)))["data"]
    assert reset["personas"][0]["model_id"] is None
    assert reset["settings"] == settings


@pytest.mark.parametrize("value", ["missing", "decision", " ", False, 0, [], {}])
async def test_reject_unavailable_or_non_chat_models(call, host, models, value):
    host.decisions = lambda: [{"id": "decision", "name": "决策"}]
    draft = {"name": "群聊", "body": "活泼", "model_id": value}
    for action, payload in (
        ("persona.create", draft),
        ("preview.inspect", {"draft": draft}),
        ("preview.chat", {"draft": draft, "user_message": "在吗"}),
    ):
        result = await call(action, payload)
        assert not result["ok"] and result["error"]["field"] == "model_id"
    assert not host.calls and not (await call())["data"]["personas"]


async def test_duplicate_keeps_local_model_but_sharing_never_selects_one(call, models):
    created = await call("persona.create", dict(DRAFT, model_id="alpha"))
    payload = {"persona_id": created["data"]["selected_id"]}
    copied = await call("persona.duplicate", dict(payload, name="副本"))
    assert copied["data"]["personas"][-1]["model_id"] == "alpha"

    shared = json.loads((await call("persona.export", payload))["data"]["text"])
    assert "model_id" not in shared
    imported = await call(
        "persona.import",
        {"name": "导入", "text": json.dumps(dict(shared, model_id="beta"))},
    )
    assert imported["data"]["personas"][-1]["model_id"] is None


async def test_trial_uses_draft_model_for_both_calls_and_inherits_when_empty(
    host, models, call
):
    await call("settings.update", {"fusion_model_id": "beta"})
    host.results = ["临时融合", "专用回复", "通用融合", "默认回复"]
    for model, reply in (("alpha", "专用回复"), (None, "默认回复")):
        result = await call(
            "preview.chat",
            {"draft": dict(DRAFT, model_id=model), "user_message": "在吗"},
        )
        assert result["data"]["reply"] == reply
    assert [c[0] for c in host.calls] == ["alpha", "alpha", "beta", "chat"]
    assert not (await call())["data"]["clear_summary"]["caches"]


async def test_rebuild_and_model_changes_use_only_the_active_fusion_cache(
    host, models, call
):
    await call("settings.update", {"fusion_model_id": "beta"})
    p = (await call("persona.create", dict(DRAFT, model_id="alpha")))["data"][
        "personas"
    ][0]
    payload = {"persona_id": p["id"]}
    host.results = ["甲正文", "乙正文", "通用正文"]
    await call("fusion.rebuild", payload)
    assert host.calls[0][0] == "alpha"
    await call("settings.update", {"fusion_model_id": "chat"})
    assert (await call("fusion.inspect", payload))["data"]["text"] == "甲正文"
    for model, expected in (("beta", "beta"), (None, "chat")):
        result = await call(
            "persona.update",
            {
                "id": p["id"],
                "content_revision": p["content_revision"],
                "model_id": model,
            },
        )
        p = result["data"]["personas"][0]
        assert p["growth"]["x"] == 70
        assert (await call("fusion.inspect", payload))["data"]["text"] is None
        await call("fusion.rebuild", payload)
        assert host.calls[-1][0] == expected


async def bind(call, model="alpha", kind="group", **draft):
    saved = await call(
        "persona.create", {"name": kind, "body": kind, "model_id": model, **draft}
    )
    p = saved["data"]["personas"][-1]
    result = await call(
        "binding.upsert", {"persona_id": p["id"], "scope": "all", "chat_type": kind}
    )
    assert result["ok"]
    return p


def turn(group="1"):
    e = event(group=group)
    if not group:
        e.unified_msg_origin = "qq1:FriendMessage:a"
    e.stop_event = Mock()
    e.message_obj = Obj(message_id="id1")
    e.get_message_str = lambda: "在吗"
    extras = {"selected_provider": "manual", "selected_model": "manual-name"}
    e.get_extra, e.set_extra = extras.get, extras.__setitem__
    return e


async def test_formal_chat_pins_each_persona_only_for_its_own_event(api, call, models):
    await bind(call)
    await bind(call, "beta", "private")

    async def chat(e, model, body):
        origin = e.unified_msg_origin
        await api.select_model(e)
        assert e.get_extra("selected_provider") == model
        assert e.get_extra("selected_model") is None
        request = req()
        request.model = "manual-name"
        request.contexts = [{"role": "user", "content": "往事"}]
        await api.apply(e, request)
        e.stop_event.assert_not_called()
        assert request.model is None and body in request.system_prompt
        assert request.contexts == [{"role": "user", "content": "往事"}]
        assert origin == e.unified_msg_origin

    await asyncio.gather(
        chat(turn(), "alpha", "group"), chat(turn(""), "beta", "private")
    )


@pytest.mark.parametrize("case", ["default", "unbound", "disabled", "command"])
async def test_common_paths_keep_host_selection(api, call, models, case):
    e = turn()
    if case != "unbound":
        await bind(call, None if case == "default" else "alpha")
    if case == "disabled":
        assert (await call("settings.update", {"enabled": False}))["ok"]
    if case == "command":
        e.set_extra("astrbot_plugin_reverse.command", True)
    request = req()
    request.model = "manual-name"
    await api.select_model(e)
    await api.apply(e, request)
    e.stop_event.assert_not_called()
    assert e.get_extra("selected_provider") == "manual"
    assert request.model == e.get_extra("selected_model") == "manual-name"
    assert ("group" in request.system_prompt) == (case == "default")


@pytest.mark.parametrize("notify", [False, True])
async def test_missing_dedicated_model_stops_before_fusion_and_warns_admin(
    api, call, models, host, notify
):
    host.notify_admins = AsyncMock()
    await call("settings.update", {"notify_admin_on_error": notify})
    await bind(call, **DRAFT)
    models.remove(models[1])
    e = turn()
    await api.select_model(e)
    e.stop_event.assert_called_once()
    assert not host.calls
    state = (await call())["data"]
    assert "专用模型" in state["diagnostics"][0]["message"]
    assert DRAFT["name"] in state["diagnostics"][0]["message"]
    assert state["personas"][0]["fusion_cache"]["last_error"]["code"] == "missing_model"
    assert state["personas"][0]["model_id"] == "alpha"
    assert host.notify_admins.await_count == int(notify)
    if notify:
        platform, message, umo, _ = host.notify_admins.await_args.args
        assert platform == "qq1" and umo == e.unified_msg_origin
        assert "专用模型" in message
        assert (
            "alpha" not in message
            and "在吗" not in message
            and DRAFT["name"] not in message
        )
    await call("fusion.rebuild")
    assert not host.calls


@pytest.mark.parametrize(
    "case", ["changed", "disabled", "deleted", "late", "overridden"]
)
async def test_never_apply_dedicated_persona_to_unverified_provider(
    api, call, host, models, case
):
    p = await bind(call, **DRAFT)
    e = turn()
    if case != "late":
        await api.select_model(e)
    if case == "changed":
        edit = {
            "id": p["id"],
            "content_revision": p["content_revision"],
            "model_id": None,
        }
        assert (await call("persona.update", edit))["ok"]
    if case == "disabled":
        await call("settings.update", {"enabled": False})
    if case == "deleted":
        models.pop(1)
    if case == "overridden":
        e.set_extra("selected_provider", "chat")
    request = req()
    await api.apply(e, request)
    e.stop_event.assert_called_once()
    assert request.system_prompt == "关系" and not host.calls
    assert "专用模型" in (await call())["data"]["diagnostics"][0]["message"]


async def test_recheck_selection_after_awaiting_fusion(api, call, host, models):
    p = await bind(call, **DRAFT)
    e = turn()
    await api.select_model(e)

    async def change_model():
        edit = {
            "id": p["id"],
            "content_revision": p["content_revision"],
            "model_id": "beta",
        }
        assert (await call("persona.update", edit))["ok"]
        return "旧正文"

    host.results = [change_model()]
    request = req()
    await api.apply(e, request)
    e.stop_event.assert_called_once()
    assert request.system_prompt == "关系" and host.calls[0][0] == "alpha"
    cache = await call("fusion.inspect", {"persona_id": p["id"]})
    assert cache["data"]["text"] is None


async def test_dedicated_fusion_outage_stops_trial_and_formal_chat_until_retry(
    api, call, host, models, monkeypatch
):
    await bind(call, **DRAFT)
    host.results = [TimeoutError("secret"), TimeoutError("secret"), "重试成功"]
    trial = await call(
        "preview.chat", {"draft": dict(DRAFT, model_id="alpha"), "user_message": "在吗"}
    )
    assert not trial["ok"] and trial["error"]["field"] == "model_id"
    e = turn()
    await api.select_model(e)
    await api.apply(e, req())
    e.stop_event.assert_called_once()
    assert "secret" not in str((await call())["data"])
    assert [c[0] for c in host.calls] == ["alpha", "alpha"]
    monkeypatch.setattr("reverse.render.now", lambda: 10**15)
    await api.fusion.retry()
    e, request = turn(), req()
    await api.select_model(e)
    await api.apply(e, request)
    e.stop_event.assert_not_called()
    assert host.calls[-1][0] == "alpha" and "重试成功" in request.system_prompt


@pytest.mark.parametrize("case", ["success", "failure", "cancelled", "common"])
async def test_only_failed_dedicated_chat_notifies_admin(api, call, models, host, case):
    await bind(call, None if case == "common" else "alpha")
    await call("settings.update", {"notify_admin_on_error": True})
    host.notify_admins = AsyncMock()
    e = turn()
    await api.select_model(e)
    await api.apply(e, req())
    resp = Obj(
        role="assistant" if case == "success" else "err", completion_text="secret"
    )
    await api.finish_model(
        e, case if case in ("success", "cancelled") else "error", resp
    )
    if case == "failure":
        e.stop_event.assert_called_once()
        host.notify_admins.assert_awaited_once()
        assert "secret" not in str(host.notify_admins.await_args)
        assert "secret" not in resp.completion_text
        assert "专用模型" in (await call())["data"]["diagnostics"][0]["message"]
    else:
        host.notify_admins.assert_not_awaited()
        e.stop_event.assert_not_called()
        assert resp.completion_text == "secret"


@pytest.mark.parametrize("mode", ["decision", "custom_llm"])
async def test_dedicated_model_evaluates_only_authorized_memories(
    api, call, host, models, mode
):
    p = await bind(call, **DRAFT)
    assert (await call("growth.update_config", params(p, enabled=True)))["ok"]
    e = turn()

    async def recall(*, event, query, top_k):
        assert event is e and query == "在吗" and top_k == 5
        return {
            "ok": True,
            "memories": [
                {"content": "不可用私聊", "reason": "acl_allowed:private:alice"},
                {"content": "获准群记忆", "reason": "acl_allowed:group:1"},
            ],
        }

    install(host, Obj(recall=recall))
    settings = {
        "memory_linkage_enabled": True,
        "memory_source_id": SOURCE,
        "eval_every_turns": 1,
        "eval_model_mode": mode,
        "eval_model_id": "beta" if mode == "custom_llm" else None,
        "fusion_model_id": "beta",
    }
    assert (await call("settings.update", settings))["ok"]
    host.judge = AsyncMock()
    host.results = ["设定", ANSWER]
    await api.select_model(e)
    await api.apply(e, req())
    api.evaluation.complete(e, "你好")
    await api.evaluation.wait()
    state = (await call())["data"]
    host.judge.assert_not_awaited()
    assert [c[0] for c in host.calls] == ["alpha", "alpha"]
    assert json.loads(host.calls[1][2])["memories"] == ["获准群记忆"]
    assert "获准群记忆" not in str([state, host.calls[0]])
    assert "不可用私聊" not in str(host.calls)
    assert state["personas"][0]["growth"]["x"] > 70


async def test_model_change_discards_in_flight_evaluation(api, call, host, models):
    p = await bind(call, **DRAFT)
    await call("growth.update_config", params(p, enabled=True))
    await call(
        "settings.update",
        {
            "eval_every_turns": 1,
            "eval_model_mode": "custom_llm",
            "eval_model_id": "chat",
        },
    )
    e = turn()
    future = asyncio.Future()
    host.results = ["融合", future]
    await api.select_model(e)
    await api.apply(e, req())
    api.evaluation.complete(e, "回应")
    async with asyncio.timeout(2):
        while len(host.calls) < 2:
            await asyncio.sleep(0)
    p = (await call())["data"]["personas"][0]
    edit = {
        "id": p["id"],
        "content_revision": p["content_revision"],
        "model_id": "beta",
    }
    assert (await call("persona.update", edit))["ok"]
    future.set_result(ANSWER)
    await api.evaluation.wait()
    assert [c[0] for c in host.calls] == ["alpha", "alpha"]
    assert (await call())["data"]["personas"][0]["growth"]["x"] == 70


async def test_history_suggestion_bound_to_chosen_model_and_saved(call, host, models):
    history = AsyncMock(
        return_value={"ok": True, "memories": [{"content": "授权历史"}]}
    )
    install(
        host,
        Obj(
            recall=lambda: None,
            authorized_history_scopes=lambda admin: [
                {"id": "authorized", "name": "可读"}
            ],
            read_authorized_history=history,
        ),
    )
    await call(
        "settings.update", {"memory_linkage_enabled": True, "memory_source_id": SOURCE}
    )
    host.results = [json.dumps(SUGGESTION)]
    host.history_scores = AsyncMock()
    payload = dict(HISTORY, draft=dict(DRAFT, model_id="alpha"))
    suggestion = await call("memory.history_init_preview", payload)
    assert suggestion["ok"]
    history.assert_awaited_once_with(admin="root", scope_id="authorized")
    host.history_scores.assert_not_awaited()
    assert host.calls[0][0] == "alpha" and "授权历史" in host.calls[0][2]
    payload["suggestion_id"] = suggestion["data"]["suggestion_id"]
    changed = dict(payload, draft=dict(DRAFT, model_id="beta"))
    assert not (await call("memory.history_init_confirm", changed))["ok"]
    result = await call("memory.history_init_confirm", payload)
    p = result["data"]["personas"][0]
    assert p["model_id"] == "alpha" and p["growth"]["initial"] == SUGGESTION
    assert "授权历史" not in str(result)


@pytest.mark.parametrize("scope", ["owned", "shared", "other_event", "inactive"])
async def test_fallback_changes_only_in_current_message_snapshot(
    api, call, host, models, monkeypatch, scope
):
    await bind(call)
    e = turn()
    shared = {"agent": {"config": {"model": {"fallback_provider_ids": ["beta"]}}}}
    snapshot = deepcopy(shared)
    active = Obj(umo=e.unified_msg_origin, config=snapshot, active=scope != "inactive")
    host.context.get_config = lambda umo: shared if scope == "shared" else snapshot
    monkeypatch.setitem(
        sys.modules,
        "astrbot.core.config.runtime",
        Obj(current_message_config=Obj(get=lambda: active)),
    )
    monkeypatch.setitem(
        sys.modules,
        "astrbot.core.platform.astr_message_event",
        Obj(
            current_message_event=Obj(
                get=lambda: turn() if scope == "other_event" else e
            )
        ),
    )
    await api.select_model(e)
    assert shared["agent"]["config"]["model"]["fallback_provider_ids"] == ["beta"]
    if scope == "owned":
        e.stop_event.assert_not_called()
        assert not snapshot["agent"]["config"]["model"]["fallback_provider_ids"]
    else:
        e.stop_event.assert_called_once()
        assert snapshot == shared and e.get_extra("selected_provider") == "manual"


@pytest.mark.parametrize("phase", ["select", "verify", "run"])
async def test_unrelated_chat_does_not_hide_failed_personas_admin_warning(
    api, call, models, phase
):
    await bind(call)
    await bind(call, "beta", "private")
    e = turn()
    if phase == "select":
        models.pop(1)
    await api.select_model(e)
    if phase == "select":
        models.append({"id": "alpha", "name": "alpha"})
    else:
        if phase == "verify":
            e.set_extra("selected_provider", "chat")
        await api.apply(e, req())
        if phase == "run":
            await api.finish_model(
                e, "error", Obj(role="err", completion_text="secret")
            )
    e.stop_event.assert_called_once()
    for group in ("", "1"):
        e = turn(group)
        await api.select_model(e)
        await api.apply(e, req())
        await api.finish_model(e, "completed", Obj(role="assistant"))
        warnings = (await call())["data"]["diagnostics"]
        assert bool(warnings) == (group == "")


async def test_clear_missing_model_clears_admin_warning(api, call, models):
    p = await bind(call)
    models.pop(1)
    e = turn()
    await api.select_model(e)
    e.stop_event.assert_called_once()
    result = await call(
        "persona.update",
        {"id": p["id"], "content_revision": p["content_revision"], "model_id": None},
    )
    assert not result["data"]["diagnostics"]
    assert not result["data"]["personas"][0]["fusion_cache"]["last_error"]


async def test_selected_provider_id_is_never_normalized(api, call, host, models):
    models.append({"id": "chat ", "name": "带空格的提供商"})
    p = await bind(call, "chat ")
    assert p["model_id"] == "chat "
    e = turn()
    await api.select_model(e)
    await api.apply(e, req())
    assert e.get_extra("selected_provider") == "chat "
    host.results = ["试聊回复"]
    result = await call("preview.chat", {"draft": p, "user_message": "在吗"})
    assert result["ok"] and host.calls[0][0] == "chat "
    models.pop()
    e = turn()
    await api.select_model(e)
    e.stop_event.assert_called_once()


@pytest.mark.parametrize("action", ["replace", "delete"])
async def test_outdated_run_cannot_change_current_model_alerts(
    api, call, models, action
):
    p = await bind(call)
    old = turn()
    await api.select_model(old)
    await api.apply(old, req())
    if action == "delete":
        assert (await call("persona.delete", {"persona_id": p["id"]}))["ok"]
        await api.finish_model(old, "error", Obj(role="err", completion_text="stale"))
        assert not (await call())["data"]["diagnostics"]
    else:
        edit = {
            "id": p["id"],
            "content_revision": p["content_revision"],
            "model_id": "beta",
        }
        assert (await call("persona.update", edit))["ok"]
        current = turn()
        await api.select_model(current)
        await api.apply(current, req())
        await api.finish_model(
            current, "error", Obj(role="err", completion_text="secret")
        )
        await api.finish_model(old, "completed", Obj(role="assistant"))
        assert (await call())["data"]["diagnostics"]


async def test_no_unfused_reply_after_content_changes_during_model_outage(
    api, call, host, models
):
    p = await bind(call, **DRAFT)
    e = turn()
    await api.select_model(e)
    future = asyncio.Future()
    host.results = [future]
    request = req()
    task = asyncio.create_task(api.apply(e, request))
    async with asyncio.timeout(1):
        while not host.calls:
            await asyncio.sleep(0)
    edit = {"id": p["id"], "content_revision": p["content_revision"], "body": "新设定"}
    assert (await call("persona.update", edit))["ok"]
    future.set_exception(TimeoutError())
    await task
    e.stop_event.assert_called_once()
    assert request.system_prompt == "关系"
    assert "专用模型" in (await call())["data"]["diagnostics"][0]["message"]


async def test_provider_removed_while_queued_without_request_or_runner_hooks(
    api, call, host, models
):
    await bind(call)
    await call("settings.update", {"notify_admin_on_error": True})
    host.notify_admins = AsyncMock()
    e = turn()

    async def pipeline():
        await api.select_model(e)
        models.pop(1)
        # AstrBot 在构建请求前发现提供商已被移除，不再调用后续两个钩子。
        e.set_extra("_llm_error_code", "providerNotFound")
        e.set_extra("_llm_error_message", "provider alpha missing")

    await asyncio.create_task(pipeline())
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    assert e.get_extra("persona_custom_error_message")
    assert "alpha" not in e.get_extra("persona_custom_error_message")
    host.notify_admins.assert_awaited_once()
    assert "alpha" not in str(host.notify_admins.await_args)
    assert "专用模型" in (await call())["data"]["diagnostics"][0]["message"]

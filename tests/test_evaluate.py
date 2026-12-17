import asyncio
import json

import pytest
from test_growth import params
from test_plugin import Obj, event, req
from test_render import bound as bound  # noqa: PLC0414

ANSWER = json.dumps(
    {
        "relevant": True,
        "direction": "up",
        "strength": 1,
        "habit": True,
        "confidence": 1,
        "reason": "禁止记录原文",
    }
)


@pytest.fixture
async def active(call, bound, host):
    assert (
        await call(
            "settings.update",
            {"eval_model_mode": "custom_llm", "eval_model_id": "chat"},
        )
    )["ok"]
    assert (await call("growth.update_config", params(bound, enabled=True)))["ok"]
    host.results = ["融合"]
    return bound["id"]


async def turn(api, i, user="A"):
    e = event(user)
    extra = {}
    e.get_extra = extra.get
    e.set_extra = extra.__setitem__
    e.message_obj = Obj(message_id=str(i))
    e.get_message_str = lambda: "互动" + user
    await api.apply(e, req())
    api.evaluation.complete(e, "回应")


@pytest.mark.parametrize("previous_request", [False, True])
async def test_blocked_request_cannot_score(api, host, call, active, previous_request):
    await call("settings.update", {"eval_every_turns": 1})
    host.results.append(ANSWER)
    e = event("A")
    extra = {}
    e.get_extra = extra.get
    e.set_extra = extra.__setitem__
    e.message_obj = Obj(message_id="1")
    e.get_message_str = lambda: "互动A"
    stopped = []
    sent = []
    e.stop_event = lambda: stopped.append(True)
    e.plain_result = str
    e.send = lambda message: sent.append(message) or asyncio.sleep(0)
    if previous_request:
        await api.apply(e, req())
    ambiguous = req()
    ambiguous.system_prompt = "<persona_instructions>未知</persona_instructions>"
    await api.apply(e, ambiguous)
    assert stopped and not sent
    api.evaluation.complete(e, "迟到的回复")
    await api.evaluation.wait()
    state = (await call())["data"]
    assert state["personas"][0]["growth"]["x"] == 70
    assert state["clear_summary"]["records"] == 0 and len(host.calls) == 1

    # 被拦截的请求不能消耗这条消息的去重标识。
    await turn(api, 1)
    await api.evaluation.wait()
    assert (await call())["data"]["personas"][0]["growth"]["x"] == 73
    assert len(host.calls) == 2


async def test_idle_and_dedupe(api, host, call, active):
    host.results += [ANSWER, ANSWER]
    for i in [1, 2, 3, 4, 4]:
        await turn(api, i)
    await turn(api, 0, "B")
    assert len(host.calls) == 1
    api.evaluation.due(10**15)
    api.evaluation.due(10**15)
    await api.evaluation.wait()
    assert len(host.calls) == 3
    first, second = [c[2] for c in host.calls[1:]]
    assert "互动A" in first and "互动B" not in first and "互动A" not in second
    result = await call("growth.logs", {"persona_id": active, "event_type": "互动评估"})
    assert len(result["data"]["records"]) == 2 and "禁止记录原文" not in str(result)
    assert (await call())["data"]["personas"][0]["growth"]["x"] > 70
    assert "互动A".encode() not in api.store.path.read_bytes()


async def test_pending_reset_and_timeout(api, host, call, active):
    future = asyncio.Future()
    host.results += [future, TimeoutError()]
    for i in range(5):
        await turn(api, i)
    async with asyncio.timeout(1):
        while len(host.calls) < 2:
            await asyncio.sleep(0)
    p = (await call())["data"]["personas"][0]
    assert (await call("growth.reset", params(p)))["ok"]
    future.set_result(ANSWER)
    await api.evaluation.wait()
    for i in range(5, 10):
        await turn(api, i)
    await api.evaluation.wait()
    assert (
        len(host.calls) == 3
        and (await call())["data"]["personas"][0]["growth"]["x"] == 70
    )
    assert (
        len((await call("growth.logs", {"persona_id": active}))["data"]["records"]) == 1
    )


async def test_disabled_stop_and_restart(api, call, active, host):
    for i in range(4):
        await turn(api, i)
    assert (await call("settings.update", {"enabled": False}))["ok"]
    assert (await call("settings.update", {"enabled": True}))["ok"]
    api.evaluation.due(10**15)
    await api.evaluation.wait()
    assert len(host.calls) == 1


async def test_failure_and_recovery(api, call, host, active):
    assert (await call("settings.update", {"eval_every_turns": 1}))["ok"]
    host.results = [TimeoutError(), ANSWER]
    await turn(api, 1)
    await api.evaluation.wait()
    assert len(host.calls) == 1
    host.results = ["恢复", ANSWER]
    await call("fusion.rebuild", {"persona_id": active})
    await turn(api, 2)
    await api.evaluation.wait()
    assert (
        len(host.calls) == 3
        and (await call())["data"]["personas"][0]["growth"]["x"] > 70
    )


async def test_decision_and_ticks(api, call, host, bound):
    async def judge(model, rule, payload):
        return json.loads(ANSWER)

    host.judge = judge
    host.results = ["融合"]
    assert (await call("growth.update_config", params(bound, enabled=True)))["ok"]
    assert (await call("settings.update", {"eval_every_turns": 1}))["ok"]
    await turn(api, 1)
    await api.evaluation.wait()
    g = (await call())["data"]["personas"][0]["growth"]
    assert g["x"] == 73
    t = g["last_time_tick_at"] + 3600000
    api.evaluation.tick(t)
    api.evaluation.tick(t)
    assert (await call())["data"]["personas"][0]["growth"]["progress_revision"] == g[
        "progress_revision"
    ] + 1


async def test_idle_chat_does_not_reset_time(api, host, call, active, monkeypatch):
    assert (await call("settings.update", {"eval_every_turns": 1}))["ok"]
    with api.store.transaction(write=True) as (state, _):
        state["personas"][0]["growth"].update(h=50, last_time_tick_at=0)
    monkeypatch.setattr("reverse.evaluate.now", lambda: 3600000)
    host.results.append(json.dumps(dict(json.loads(ANSWER), relevant=False)))
    await turn(api, 1)
    await api.evaluation.wait()
    assert (await call())["data"]["personas"][0]["growth"]["x"] == pytest.approx(
        69.18378914
    )


@pytest.mark.parametrize("clear", [True, False])
async def test_evaluation_diagnostic_lifecycle(api, call, active, host, clear):
    await call("settings.update", {"eval_every_turns": 1})
    future = asyncio.Future()
    host.results.extend([future, ANSWER])
    await turn(api, 1)
    await asyncio.sleep(0)
    if clear:
        info = (await call("data.clear_preview"))["data"]
        assert (
            await call(
                "data.clear_all",
                {"confirm_text": "CLEAR_ALL", "impact_id": info["impact_id"]},
            )
        )["ok"]
    future.set_exception(TimeoutError())
    await api.evaluation.wait()
    if not clear:
        assert (await call())["data"]["diagnostics"]
        await turn(api, 2)
        await api.evaluation.wait()
    assert not (await call())["data"]["diagnostics"]


async def test_eval_model_mode_and_id_validation_echo_and_runtime(
    api, call, host, bound, tmp_path
):
    host.decisions = lambda: [{"id": "dec1", "name": "dec1"}]
    snap = (await call())["data"]
    assert snap["host_meta"]["decision_models"] == [{"id": "dec1", "name": "dec1"}]
    assert snap["settings"]["eval_model_mode"] == "decision"
    assert snap["settings"]["eval_model_id"] is None

    # 决策模型选择具体决策模型，保存、回显与重载一致，且运行时传入对应 provider_id。
    saved = await call(
        "settings.update", {"eval_model_mode": "decision", "eval_model_id": "dec1"}
    )
    assert saved["ok"]
    assert saved["data"]["settings"]["eval_model_mode"] == "decision"
    assert saved["data"]["settings"]["eval_model_id"] == "dec1"

    called_models = []

    async def judge(model, rule, payload):
        called_models.append(model)
        return json.loads(ANSWER)

    host.judge = judge
    host.results = ["融合"]
    assert (await call("growth.update_config", params(bound, enabled=True)))["ok"]
    assert (await call("settings.update", {"eval_every_turns": 1}))["ok"]
    await turn(api, 1)
    await api.evaluation.wait()
    assert called_models == ["dec1"]

    # 切回跟随默认决策模型（eval_model_id=None）。
    defaulted = await call(
        "settings.update", {"eval_model_mode": "decision", "eval_model_id": None}
    )
    assert defaulted["ok"] and defaulted["data"]["settings"]["eval_model_id"] is None
    await turn(api, 2)
    await api.evaluation.wait()
    assert called_models == ["dec1", None]

    # 独立 LLM 必选具体聊天模型。
    for bad_id in (None, "", "dec1", "missing"):
        err = await call(
            "settings.update",
            {"eval_model_mode": "custom_llm", "eval_model_id": bad_id},
        )
        assert err["error"]["code"] == "validation_error"
        assert err["error"]["field"] == "eval_model_id"

    # 决策模型拒绝聊天模型或未知模型。
    for bad_id in ("chat", "missing"):
        err = await call(
            "settings.update",
            {"eval_model_mode": "decision", "eval_model_id": bad_id},
        )
        assert err["error"]["code"] == "validation_error"
        assert err["error"]["field"] == "eval_model_id"

    # 仅切 eval_model_mode 不传 eval_model_id 时，也要校验原有 eval_model_id 与新模式匹配。
    assert (
        await call(
            "settings.update",
            {"eval_model_mode": "custom_llm", "eval_model_id": "chat"},
        )
    )["ok"]
    mismatch_to_decision = await call(
        "settings.update", {"eval_model_mode": "decision"}
    )
    assert mismatch_to_decision["error"]["code"] == "validation_error"
    assert mismatch_to_decision["error"]["field"] == "eval_model_id"

    assert (
        await call(
            "settings.update", {"eval_model_mode": "decision", "eval_model_id": "dec1"}
        )
    )["ok"]
    mismatch_to_custom = await call(
        "settings.update", {"eval_model_mode": "custom_llm"}
    )
    assert mismatch_to_custom["error"]["code"] == "validation_error"
    assert mismatch_to_custom["error"]["field"] == "eval_model_id"

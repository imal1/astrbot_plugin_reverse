import asyncio

import pytest
from test_plugin import Obj, event, req

DRAFT = {
    "name": "小满",
    "body": "沉稳",
    "fixed_settings": "名字小满",
    "base_persona_id": "base",
    "examples": [{"user": "早", "assistant": "你好"}],
    "stage": "revealing",
}


@pytest.mark.parametrize(
    "mode,counts",
    [
        ("base_only", (1, 0)),
        ("reverse_only", (0, 1)),
        ("disabled", (0, 0)),
        ("independent_stage", (1, 1)),
        ("follow_persona", (0, 1)),
    ],
)
async def test_preview(call, host, mode, counts):
    before = await call()
    host.results = ["回复"]
    result = await call(
        "preview.chat",
        {
            "draft": dict(DRAFT, example_mode=mode, example_stage="subtle"),
            "preview_stage": "full",
            "user_message": "在吗",
        },
    )
    data = result["data"]
    assert (data["base_count"], data["reverse_count"]) == counts
    assert (
        "名字小满" in data["body"]
        and "温柔" not in data["body"]
        and data["reply"] == "回复"
        and len(host.calls) == 1
    )
    assert await call() == before
    for msg in [" ", "0" * 501]:
        assert not (await call("preview.chat", {"draft": DRAFT, "user_message": msg}))[
            "ok"
        ]
    assert len(host.calls) == 1


async def test_standalone_disabled_examples(api, call, host):
    draft = dict(DRAFT, base_persona_id=None, example_mode="disabled")
    preview = (await call("preview.inspect", {"draft": draft}))["data"]
    assert preview["examples"] == [] and preview["reverse_count"] == 0
    host.context = Obj(persona_manager=None)
    p = (await call("persona.create", draft))["data"]["personas"][0]
    assert p["examples"] == draft["examples"]
    await call(
        "binding.upsert", {"persona_id": p["id"], "scope": "all", "chat_type": "group"}
    )
    request = req()
    await api.apply(event(), request)
    assert draft["body"] in request.system_prompt and request.contexts == []
    assert not host.calls


@pytest.fixture
async def bound(call, host):
    host.context = Obj(persona_manager=None)
    p = (await call("persona.create", DRAFT))["data"]["personas"][0]
    await call(
        "binding.upsert", {"persona_id": p["id"], "scope": "all", "chat_type": "group"}
    )
    return p


async def test_cache_and_fallback(call, host, api, bound):
    host.results = ["融合成功", TimeoutError(), "恢复成功"]
    requests = [req(), req()]
    await asyncio.gather(*(api.apply(event(), r) for r in requests))
    assert len(host.calls) == 1 and all("融合成功" in r.system_prompt for r in requests)
    for x, n in [(73.6, 1), (74.9, 1), (75, 2)]:
        with api.store.transaction(write=True) as (state, _):
            state["personas"][0]["growth"]["x"] = x
        r = req()
        await api.apply(event(), r)
        assert len(host.calls) == n and "融合成功" in r.system_prompt
    params = {"persona_id": bound["id"]}
    assert (await call("fusion.inspect", params))["data"]["status"] == "degraded"
    assert (await call("fusion.rebuild", params))["ok"]
    assert (await call("fusion.inspect", params))["data"]["text"] == "恢复成功"
    host.base_list.clear()
    r = req()
    await api.apply(event(), r)
    assert (
        "恢复成功" not in r.system_prompt
        and "沉稳" in r.system_prompt
        and len(r.contexts) == 2
    )


async def test_obsolete(call, api, bound, host):
    future = asyncio.Future()
    host.results = [future]
    r = req()
    task = asyncio.create_task(api.apply(event(), r))
    async with asyncio.timeout(1):
        while not host.calls:
            await asyncio.sleep(0)
    assert (await call("fusion.clear", {"persona_id": bound["id"]}))["ok"]
    future.set_result("旧缓存")
    await task
    assert (
        "旧缓存" not in r.system_prompt
        and (await call())["data"]["clear_summary"]["caches"] == 0
    )


async def test_disable_during_resolution(call, api, host, bound):
    host.results = ["已融合"]

    async def resolve(**kwargs):
        api.terminated = True
        return None, None, False

    host.context.persona_manager = Obj(resolve_selected_persona=resolve)
    request = req()
    request.conversation = True
    await api.apply(event(), request)
    assert request.system_prompt == "关系" and request.contexts == []


async def test_retry(call, api, host, bound, monkeypatch):
    host.results = [TimeoutError(), "重试通过"]
    await api.apply(event(), req())
    monkeypatch.setattr("reverse.render.now", lambda: 10**15)
    await api.fusion.retry()
    assert (await call("fusion.inspect", {"persona_id": bound["id"]}))["data"][
        "text"
    ] == "重试通过"

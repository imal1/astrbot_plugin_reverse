from types import SimpleNamespace as Obj


def event(user="a", group="1"):
    return Obj(
        get_group_id=lambda: group,
        get_sender_id=lambda: user,
        get_platform_id=lambda: "qq1",
        get_platform_name=lambda: "qq",
        get_message_type=lambda: Obj(
            value="GroupMessage" if group else "FriendMessage"
        ),
        unified_msg_origin="qq1:GroupMessage:1",
        get_extra=lambda k: None,
    )


def req():
    return Obj(conversation=None, contexts=[], system_prompt="关系")


async def test_bind_and_unbind_next_message(api, call, host):
    host.context = Obj(persona_manager=None)
    p = (
        await call(
            "persona.create",
            {
                "name": "小满",
                "body": "沉稳",
                "examples": [{"user": "你好", "assistant": "好"}],
            },
        )
    )["data"]["personas"][0]
    request = req()
    await api.apply(event(), request)
    assert request.system_prompt == "关系"
    rule = (
        await call(
            "binding.upsert",
            {"persona_id": p["id"], "scope": "all", "chat_type": "group"},
        )
    )["data"]["bindings"][0]
    await api.apply(event("b"), request)
    assert "沉稳" in request.system_prompt and len(request.contexts) == 2
    other = req()
    await api.apply(event("b", ""), other)
    assert other.system_prompt == "关系"
    assert (await call("binding.delete", {"id": rule["id"]}))["ok"]
    await api.apply(event(), other)
    assert other.system_prompt == "关系" and not host.calls


async def test_bridge(api):
    from reverse.host import bridge

    async def payload():
        return {"action": "snapshot"}

    for username, code in [("guest", 403), ("root", 200)]:
        response, status = await bridge(api, Obj(username=username, json=payload))
        assert status == code and response["data"]["ok"] == (status == 200)
    api.terminated = True
    assert (await bridge(api, Obj(username="root", json=payload)))[1] == 503


async def test_stale_impact_requires_reconfirmation(api, host, call):
    p = (await call("persona.create", {"name": "a", "body": "b"}))["data"]["personas"][
        0
    ]
    payload = {"scope": "all", "chat_type": "group", "persona_id": p["id"]}
    action = "binding.upsert"
    impact = (await call("impact", {"action": action, "payload": payload}))["data"]
    await api.apply(event(), req())
    assert (await call(action, dict(**payload, impact_id=impact["impact_id"])))[
        "error"
    ]["code"] == "version_conflict"


async def test_switch_during_resolution(api, host, call):
    from test_render import DRAFT

    p = (await call("persona.create", DRAFT))["data"]["personas"][0]
    await call(
        "binding.upsert", {"persona_id": p["id"], "scope": "all", "chat_type": "group"}
    )

    async def resolve(**kw):
        assert (
            await call(
                "growth.set_stage",
                {"persona_id": p["id"], "stage": "full", "progress_revision": 1},
            )
        )["ok"]
        return None, None, False

    host.context = Obj(persona_manager=Obj(resolve_selected_persona=resolve))
    host.results = ["旧正文"]
    request = req()
    request.conversation = object()
    await api.apply(event(), request)
    assert (
        "旧正文" not in request.system_prompt and DRAFT["body"] in request.system_prompt
    )

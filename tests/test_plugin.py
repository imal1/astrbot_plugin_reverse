from types import SimpleNamespace as Obj

import pytest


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


@pytest.mark.parametrize(
    "sender,group,is_admin",
    [
        ("user1", "", False),
        ("user1", "group9", False),
        ("10001", "", True),
        ("10001", "group9", True),
    ],
)
@pytest.mark.parametrize("notify_enabled", [False, True])
async def test_incompatibility_never_replies_to_session_and_respects_admin_notify_switch(
    tmp_path, monkeypatch, sender, group, is_admin, notify_enabled
):
    import sys
    from uuid import uuid4

    from reverse.host import AstrHost
    from reverse.service import Reverse

    class FakeChain:
        def __init__(self):
            self.chain = []

        def message(self, text):
            self.chain.append(text)
            return self

    event_mod = Obj(MessageChain=FakeChain)
    api_mod = Obj(event=event_mod)
    monkeypatch.setitem(sys.modules, "astrbot", Obj(api=api_mod))
    monkeypatch.setitem(sys.modules, "astrbot.api", api_mod)
    monkeypatch.setitem(sys.modules, "astrbot.api.event", event_mod)

    proactive_sent = []

    async def send_message(session, chain):
        proactive_sent.append((session, "".join(chain.chain)))
        return True

    async def resolve_selected_persona(**kwargs):
        return (
            "native-p",
            {
                "prompt": "SECRET_NATIVE_PERSONA",
                "_begin_dialogs_processed": [
                    {"role": "user", "content": "SECRET_EXAMPLE_Q", "_no_save": True},
                    {
                        "role": "assistant",
                        "content": "SECRET_EXAMPLE_A",
                        "_no_save": True,
                    },
                ],
            },
            False,
        )

    platform = Obj(
        meta=lambda: Obj(id="qq1", name="aiocqhttp", support_proactive_message=True)
    )
    context = Obj(
        get_config=lambda umo=None: {
            "dashboard": {"username": "root"},
            "admins_id": ["10001", "10001", "10002"],
        },
        platform_manager=Obj(platform_insts=[platform]),
        provider_manager=Obj(decision_provider_insts=[]),
        persona_manager=Obj(
            personas_v3=[],
            get_persona_v3_by_id=lambda _: None,
            resolve_selected_persona=resolve_selected_persona,
        ),
        get_all_providers=list,
        get_using_provider=lambda: None,
        send_message=send_message,
    )
    api = Reverse(tmp_path, AstrHost(context))

    async def call_admin(action, payload=None):
        st = api.store.read()
        data = payload or {}
        if action == "binding.upsert":
            impact = (
                await api.dispatch(
                    "root",
                    {
                        "action": "impact",
                        "payload": {"action": action, "payload": data},
                    },
                )
            )["data"]
            data = dict(data, impact_id=impact["impact_id"])
        return await api.dispatch(
            "root",
            {
                "action": action,
                "version": st["version"],
                "request_id": uuid4().hex,
                "payload": data,
            },
        )

    pid = (
        await call_admin(
            "persona.create",
            {
                "name": "测试人格",
                "body": "SECRET_REVERSE_BODY",
                "examples": [{"user": "SECRET_EX_U", "assistant": "SECRET_EX_A"}],
            },
        )
    )["data"]["selected_id"]
    await call_admin(
        "binding.upsert",
        {
            "persona_id": pid,
            "scope": "all",
            "chat_type": "group" if group else "private",
        },
    )
    if notify_enabled:
        assert (await call_admin("settings.update", {"notify_admin_on_error": True}))[
            "ok"
        ]

    stopped = []
    session_replies = []

    async def session_send(msg):
        session_replies.append(msg)

    ev = event(user=sender, group=group)
    ev.unified_msg_origin = (
        f"qq1:GroupMessage:{group}" if group else f"qq1:FriendMessage:{sender}"
    )
    ev.get_extra = lambda k: "native-p" if k == "_trace_persona_id" else None
    ev.is_admin = lambda: is_admin
    ev.get_message_str = lambda: "SECRET_USER_MESSAGE"
    ev.stop_event = lambda: stopped.append(True)
    ev.send = session_send
    ev.plain_result = str

    bad_req = Obj(
        conversation=object(),
        contexts=[],
        system_prompt="<persona_instructions>\n被破坏的正文 sk-secret-key\n</persona_instructions>",
    )
    await api.apply(ev, bad_req)

    # 1. 总是停止推理、保留本地诊断、禁止向原会话发送任何消息。
    assert stopped == [True]
    assert session_replies == []
    snap = (await call_admin("snapshot"))["data"]
    assert len(snap["diagnostics"]) == 1
    assert "归属不明" in snap["diagnostics"][0]["message"]

    # 2. 严格遵守开关：关闭时 0 次；开启时仅向去重后的 admins_id 独立私聊发送脱敏摘要。
    if not notify_enabled:
        assert proactive_sent == []
    else:
        assert [umo for umo, _ in proactive_sent] == [
            "qq1:FriendMessage:10001",
            "qq1:FriendMessage:10002",
        ]
        for _, text in proactive_sent:
            for forbidden in (
                "SECRET_USER_MESSAGE",
                "SECRET_NATIVE_PERSONA",
                "SECRET_REVERSE_BODY",
                "SECRET_EXAMPLE_Q",
                "SECRET_EXAMPLE_A",
                "SECRET_EX_U",
                "SECRET_EX_A",
                "被破坏的正文",
                "sk-secret-key",
                sender,
                group or "group9",
                "Traceback",
                "Incompatible",
            ):
                assert forbidden not in text

    # 自定义范围替换宿主名单，其他机器人没有匹配项时不回退。
    proactive_sent.clear()
    ev.get_platform_name = lambda: "aiocqhttp"
    entry = {"platform": "aiocqhttp", "platform_instance_id": "qq1", "user_id": "30003"}
    assert (
        await call_admin(
            "settings.update", {"admin_scope": "custom", "plugin_admins": [entry]}
        )
    )["ok"]
    await api.apply(ev, bad_req)
    assert [umo for umo, _ in proactive_sent] == (
        ["qq1:FriendMessage:30003"] if notify_enabled else []
    )
    proactive_sent.clear()
    ev.get_platform_id = lambda: "qq2"
    ev.unified_msg_origin = ev.unified_msg_origin.replace("qq1:", "qq2:")
    context.platform_manager.platform_insts.append(
        Obj(
            meta=lambda: Obj(id="qq2", name="aiocqhttp", support_proactive_message=True)
        )
    )
    await api.apply(ev, bad_req)
    assert not proactive_sent and not session_replies


@pytest.mark.parametrize("adapter", ["aiocqhttp", "discord", "mattermost", "unknown"])
async def test_incompatibility_exception_sanitized_and_no_fallback_on_delivery_failure(
    tmp_path, monkeypatch, adapter
):
    import sys
    from uuid import uuid4

    from reverse.host import AstrHost
    from reverse.service import Reverse

    class FakeChain:
        def __init__(self):
            self.chain = []

        def message(self, text):
            self.chain.append(text)
            return self

    event_mod = Obj(MessageChain=FakeChain)
    api_mod = Obj(event=event_mod)
    monkeypatch.setitem(sys.modules, "astrbot", Obj(api=api_mod))
    monkeypatch.setitem(sys.modules, "astrbot.api", api_mod)
    monkeypatch.setitem(sys.modules, "astrbot.api.event", event_mod)

    delivery_attempts = []

    async def broken_send(session, chain):
        delivery_attempts.append(session)
        raise RuntimeError("boom sk-delivery-secret")

    async def broken_resolve(**kwargs):
        raise RuntimeError("host failed token=sk-host-secret memory=SECRET_MEM")

    platform = Obj(
        meta=lambda: Obj(id="qq1", name=adapter, support_proactive_message=True)
    )
    context = Obj(
        get_config=lambda umo=None: {
            "dashboard": {"username": "root"},
            "admins_id": ["10001"],
        },
        platform_manager=Obj(platform_insts=[platform]),
        provider_manager=Obj(decision_provider_insts=[]),
        persona_manager=Obj(
            personas_v3=[],
            get_persona_v3_by_id=lambda _: None,
            resolve_selected_persona=broken_resolve,
        ),
        get_all_providers=list,
        get_using_provider=lambda: None,
        send_message=broken_send,
    )
    api = Reverse(tmp_path, AstrHost(context))
    st = api.store.read()
    pid = (
        await api.dispatch(
            "root",
            {
                "action": "persona.create",
                "version": st["version"],
                "request_id": uuid4().hex,
                "payload": {"name": "测", "body": "正文"},
            },
        )
    )["data"]["selected_id"]
    impact = (
        await api.dispatch(
            "root",
            {
                "action": "impact",
                "payload": {
                    "action": "binding.upsert",
                    "payload": {
                        "persona_id": pid,
                        "scope": "all",
                        "chat_type": "private",
                    },
                },
            },
        )
    )["data"]
    st = api.store.read()
    await api.dispatch(
        "root",
        {
            "action": "binding.upsert",
            "version": st["version"],
            "request_id": uuid4().hex,
            "payload": {
                "persona_id": pid,
                "scope": "all",
                "chat_type": "private",
                "impact_id": impact["impact_id"],
            },
        },
    )
    st = api.store.read()
    await api.dispatch(
        "root",
        {
            "action": "settings.update",
            "version": st["version"],
            "request_id": uuid4().hex,
            "payload": {"notify_admin_on_error": True},
        },
    )

    stopped = []
    session_replies = []
    ev = event(user="10001", group="")
    ev.is_admin = lambda: True
    ev.stop_event = lambda: stopped.append(True)
    ev.send = lambda msg: session_replies.append(msg)
    ev.plain_result = str

    bad_req = Obj(conversation=object(), contexts=[], system_prompt="")
    await api.apply(ev, bad_req)
    assert stopped == [True]
    assert session_replies == []
    assert delivery_attempts == (
        ["qq1:FriendMessage:10001"] if adapter == "aiocqhttp" else []
    )
    diagnostics = (await api.dispatch("root", {"action": "snapshot"}))["data"][
        "diagnostics"
    ]
    assert len(diagnostics) == 1
    assert "sk-host-secret" not in diagnostics[0]["message"]
    assert "SECRET_MEM" not in diagnostics[0]["message"]
    assert "sk-delivery-secret" not in diagnostics[0]["message"]


@pytest.mark.parametrize("group", ["", "group9"])
@pytest.mark.parametrize(
    "session_admins,expected_recipients",
    [
        (["20002"], ["qq1:FriendMessage:20002"]),
        ([], []),
    ],
)
async def test_incompatibility_notify_uses_session_effective_admins_id(
    tmp_path, monkeypatch, group, session_admins, expected_recipients
):
    import sys
    from uuid import uuid4

    from reverse.host import AstrHost
    from reverse.service import Reverse

    class FakeChain:
        def __init__(self):
            self.chain = []

        def message(self, text):
            self.chain.append(text)
            return self

    event_mod = Obj(MessageChain=FakeChain)
    api_mod = Obj(event=event_mod)
    monkeypatch.setitem(sys.modules, "astrbot", Obj(api=api_mod))
    monkeypatch.setitem(sys.modules, "astrbot.api", api_mod)
    monkeypatch.setitem(sys.modules, "astrbot.api.event", event_mod)

    proactive_sent = []
    target_umo = f"qq1:GroupMessage:{group}" if group else "qq1:FriendMessage:user1"

    def get_config(umo=None):
        if umo == target_umo:
            return {"dashboard": {"username": "root"}, "admins_id": session_admins}
        return {"dashboard": {"username": "root"}, "admins_id": ["10001"]}

    async def send_message(session, chain):
        proactive_sent.append((session, "".join(chain.chain)))
        return True

    async def resolve_selected_persona(**kwargs):
        return (
            "native-p",
            {"prompt": "原生正文", "_begin_dialogs_processed": []},
            False,
        )

    platform = Obj(
        meta=lambda: Obj(id="qq1", name="aiocqhttp", support_proactive_message=True)
    )
    context = Obj(
        get_config=get_config,
        platform_manager=Obj(platform_insts=[platform]),
        provider_manager=Obj(decision_provider_insts=[]),
        persona_manager=Obj(
            personas_v3=[],
            get_persona_v3_by_id=lambda _: None,
            resolve_selected_persona=resolve_selected_persona,
        ),
        get_all_providers=list,
        get_using_provider=lambda: None,
        send_message=send_message,
    )
    api = Reverse(tmp_path, AstrHost(context))

    async def call_admin(action, payload=None):
        st = api.store.read()
        data = payload or {}
        if action == "binding.upsert":
            impact = (
                await api.dispatch(
                    "root",
                    {
                        "action": "impact",
                        "payload": {"action": action, "payload": data},
                    },
                )
            )["data"]
            data = dict(data, impact_id=impact["impact_id"])
        return await api.dispatch(
            "root",
            {
                "action": action,
                "version": st["version"],
                "request_id": uuid4().hex,
                "payload": data,
            },
        )

    pid = (await call_admin("persona.create", {"name": "反差", "body": "新正文"}))[
        "data"
    ]["selected_id"]
    await call_admin(
        "binding.upsert",
        {
            "persona_id": pid,
            "scope": "all",
            "chat_type": "group" if group else "private",
        },
    )
    assert (await call_admin("settings.update", {"notify_admin_on_error": True}))["ok"]

    stopped = False
    session_replies = []

    def stop():
        nonlocal stopped
        stopped = True

    ev = event(user="user1", group=group)
    ev.unified_msg_origin = target_umo
    ev.get_extra = lambda k: "native-p" if k == "_trace_persona_id" else None
    ev.stop_event = stop
    ev.is_stopped = lambda: stopped
    ev.send = lambda msg: session_replies.append(msg)
    ev.plain_result = str

    bad_req = Obj(
        conversation=object(),
        contexts=[],
        system_prompt="<persona_instructions>\n被篡改正文\n</persona_instructions>",
    )
    await api.apply(ev, bad_req)

    assert ev.is_stopped() is True
    assert session_replies == []
    assert [umo for umo, _ in proactive_sent] == expected_recipients
    assert all("10001" not in umo for umo, _ in proactive_sent)
    snap = (await call_admin("snapshot"))["data"]
    assert len(snap["diagnostics"]) == 1


@pytest.mark.parametrize("notify_enabled", [False, True])
async def test_refresh_and_lookup_errors_stop_event_without_session_reply(
    tmp_path, monkeypatch, notify_enabled
):
    import sqlite3
    import sys
    from uuid import uuid4

    from reverse.host import AstrHost
    from reverse.service import Reverse

    class FakeChain:
        def __init__(self):
            self.chain = []

        def message(self, text):
            self.chain.append(text)
            return self

    event_mod = Obj(MessageChain=FakeChain)
    api_mod = Obj(event=event_mod)
    monkeypatch.setitem(sys.modules, "astrbot", Obj(api=api_mod))
    monkeypatch.setitem(sys.modules, "astrbot.api", api_mod)
    monkeypatch.setitem(sys.modules, "astrbot.api.event", event_mod)

    proactive_sent = []
    fail_base_lookup = False

    def get_persona_v3_by_id(name):
        if fail_base_lookup:
            raise OSError("disk read error")
        if name == "base1":
            return {"prompt": "基础正文", "_begin_dialogs_processed": []}
        return None

    async def send_message(session, chain):
        proactive_sent.append((session, "".join(chain.chain)))
        return True

    async def broken_llm(**kwargs):
        raise RuntimeError("temporary llm outage")

    platform = Obj(
        meta=lambda: Obj(id="qq1", name="aiocqhttp", support_proactive_message=True)
    )
    context = Obj(
        get_config=lambda umo=None: {
            "dashboard": {"username": "root"},
            "admins_id": ["20002"] if umo == "qq1:GroupMessage:group9" else ["10001"],
        },
        platform_manager=Obj(platform_insts=[platform]),
        provider_manager=Obj(decision_provider_insts=[]),
        persona_manager=Obj(
            personas_v3=[{"name": "base1"}],
            get_persona_v3_by_id=get_persona_v3_by_id,
            resolve_selected_persona=None,
        ),
        get_all_providers=lambda: [Obj(meta=lambda: Obj(id="chat1"))],
        get_using_provider=lambda: Obj(meta=lambda: Obj(id="chat1")),
        llm_generate=broken_llm,
        send_message=send_message,
    )
    api = Reverse(tmp_path, AstrHost(context))

    async def call_admin(action, payload=None):
        st = api.store.read()
        data = payload or {}
        if action == "binding.upsert":
            impact = (
                await api.dispatch(
                    "root",
                    {
                        "action": "impact",
                        "payload": {"action": action, "payload": data},
                    },
                )
            )["data"]
            data = dict(data, impact_id=impact["impact_id"])
        return await api.dispatch(
            "root",
            {
                "action": action,
                "version": st["version"],
                "request_id": uuid4().hex,
                "payload": data,
            },
        )

    pid = (
        await call_admin(
            "persona.create",
            {
                "name": "反差",
                "body": "反差原文",
                "base_persona_id": "base1",
                "stage": "half_hidden",
            },
        )
    )["data"]["selected_id"]
    await call_admin(
        "binding.upsert",
        {"persona_id": pid, "scope": "all", "chat_type": "group"},
    )
    if notify_enabled:
        assert (await call_admin("settings.update", {"notify_admin_on_error": True}))[
            "ok"
        ]

    # 模拟 AstrBot call_event_hook：捕获未处理异常并返回 event.is_stopped()。
    caught = []

    async def run_host_hook(ev, request):
        try:
            await api.apply(ev, request)
        except Exception as exc:  # noqa: BLE001
            caught.append(exc)
        return ev.is_stopped()

    def make_event():
        stopped = False
        replies = []

        def stop():
            nonlocal stopped
            stopped = True

        ev = event(user="user1", group="group9")
        ev.unified_msg_origin = "qq1:GroupMessage:group9"
        ev.stop_event = stop
        ev.is_stopped = lambda: stopped
        ev.send = lambda msg: replies.append(msg)
        ev.plain_result = str
        return ev, replies

    # 1. 可恢复融合降级保持原样：模型异常时回退反差原文，不停止请求。
    ev_degrade, replies_degrade = make_event()
    req_degrade = Obj(conversation=None, contexts=[], system_prompt="关系")
    assert await run_host_hook(ev_degrade, req_degrade) is False
    assert "反差原文" in req_degrade.system_prompt
    assert replies_degrade == []

    # 2. fusion.refresh 读取基础人格抛出 OSError：必须停止事件、记诊断、按开关私聊通知、原提示不改写。
    fail_base_lookup = True
    ev_os, replies_os = make_event()
    req_os = Obj(conversation=None, contexts=[], system_prompt="原生系统提示")
    assert await run_host_hook(ev_os, req_os) is True
    assert req_os.system_prompt == "原生系统提示"
    assert replies_os == []
    assert api.diagnostics["request"]["status"] == "error"
    assert [umo for umo, _ in proactive_sent] == (
        ["qq1:FriendMessage:20002"] if notify_enabled else []
    )

    # 3. 绑定查询阶段 store.transaction 异常：同样停止事件、记诊断、原会话零回发、通知失败静默隔离。
    fail_base_lookup = False
    api.diagnostics.clear()
    proactive_sent.clear()

    def broken_tx(*args, **kwargs):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(api.store, "transaction", broken_tx)
    ev_db, replies_db = make_event()
    req_db = Obj(conversation=None, contexts=[], system_prompt="原生系统提示")
    assert await run_host_hook(ev_db, req_db) is True
    assert req_db.system_prompt == "原生系统提示"
    assert replies_db == []
    assert api.diagnostics["request"]["status"] == "error"
    assert caught == []

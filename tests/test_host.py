import sys
from types import SimpleNamespace

import pytest

from reverse.host import AstrHost


class FakeMessageChain:
    def __init__(self):
        self.chain = []

    def message(self, text):
        self.chain.append(text)
        return self


@pytest.fixture
def fake_astrbot_event(monkeypatch):
    event_mod = SimpleNamespace(MessageChain=FakeMessageChain)
    api_mod = SimpleNamespace(event=event_mod)
    root_mod = SimpleNamespace(api=api_mod)
    monkeypatch.setitem(sys.modules, "astrbot", root_mod)
    monkeypatch.setitem(sys.modules, "astrbot.api", api_mod)
    monkeypatch.setitem(sys.modules, "astrbot.api.event", event_mod)


def _platform(pid="qq1", name="aiocqhttp", proactive=True):
    return SimpleNamespace(
        meta=lambda: SimpleNamespace(
            id=pid, name=name, support_proactive_message=proactive
        )
    )


def test_dashboard_identity_is_read_live():
    username = {"username": "root"}
    host = AstrHost(SimpleNamespace(get_config=lambda: {"dashboard": username}))
    assert host.admin == "root"
    username.clear()
    assert not host.admin


@pytest.mark.parametrize(
    "value", [None, {"role": "err"}, {"role": "assistant", "tools_call_name": ["tool"]}]
)
async def test_generation_rejects_tool_requests_and_failed_responses(value):
    async def generate(**args):
        assert not args.get("tools") and not args.get("session_id")
        if value is not None:
            return SimpleNamespace(completion_text="不可使用", **value)

    host = AstrHost(SimpleNamespace(llm_generate=generate))
    with pytest.raises(ValueError):
        await host.generate("m", "角色", "问题", [])


def test_decisions_reads_configured_decision_providers():
    inst = SimpleNamespace(meta=lambda: SimpleNamespace(id="dec1"))
    host = AstrHost(
        SimpleNamespace(
            provider_manager=SimpleNamespace(decision_provider_insts=[inst])
        )
    )
    assert host.decisions() == [{"id": "dec1", "name": "dec1"}]


async def test_notify_admins_deduplicates_and_isolates_delivery_failures(
    fake_astrbot_event,
):
    sent = []

    async def send_message(session, chain):
        if session.endswith(":10000"):
            raise ValueError("delivery failed")
        sent.append((session, list(chain.chain)))
        return True

    context = SimpleNamespace(
        get_config=lambda umo=None: {
            "admins_id": [
                "astrbot",
                "10000",
                "10001",
                "10001",
                "",
                None,
                123,
                "bad\nid",
                "10002",
            ]
        },
        platform_manager=SimpleNamespace(platform_insts=[_platform("qq1")]),
        send_message=send_message,
    )
    host = AstrHost(context)
    count = await host.notify_admins("qq1", "脱敏摘要", "qq1:FriendMessage:u1")
    assert count == 2
    assert sent == [
        ("qq1:FriendMessage:10001", ["脱敏摘要"]),
        ("qq1:FriendMessage:10002", ["脱敏摘要"]),
    ]


@pytest.mark.parametrize(
    "admins_id,platforms,target_pid,send_result",
    [
        ([], [_platform("qq1")], "qq1", True),
        ("10001", [_platform("qq1")], "qq1", True),
        ([" 12345 "], [_platform("tg", "telegram")], "tg", True),
        ([" 10001"], [_platform("qq1")], "qq1", True),
        (["10001 "], [_platform("qq1")], "qq1", True),
        (["10001"], [_platform("qq2")], "qq1", True),
        (["10001"], [_platform("qq1", proactive=False)], "qq1", True),
        (["10001"], [_platform("webchat", name="webchat")], "webchat", True),
        (["10001"], [_platform(name="discord")], "qq1", True),
        (["10001"], [_platform(name="mattermost")], "qq1", True),
        (["10001"], [_platform(name="slack")], "qq1", True),
        (["10001"], [_platform(name="unknown")], "qq1", True),
        (["10001"], [_platform(proactive=None)], "qq1", True),
        (["10001"], [_platform(), _platform(name="discord")], "qq1", True),
        (["10001"], [_platform("qq1")], "qq1", False),
        (["10001"], [_platform("qq1")], "qq1", RuntimeError("network")),
    ],
)
async def test_notify_admins_handles_missing_unsupported_and_failed_delivery(
    fake_astrbot_event, admins_id, platforms, target_pid, send_result
):
    calls = []

    async def send_message(session, chain):
        calls.append(session)
        if isinstance(send_result, Exception):
            raise send_result
        return send_result

    context = SimpleNamespace(
        get_config=lambda umo=None: {"admins_id": admins_id},
        platform_manager=SimpleNamespace(platform_insts=platforms),
        send_message=send_message,
    )
    host = AstrHost(context)
    assert (
        await host.notify_admins(
            target_pid, "脱敏摘要", f"{target_pid}:FriendMessage:u1"
        )
        == 0
    )
    if send_result is False or isinstance(send_result, Exception):
        assert calls == [f"{target_pid}:FriendMessage:10001"]
    else:
        assert calls == []


@pytest.mark.parametrize(
    "name,valid,invalid",
    [
        (
            "telegram",
            "12345",
            ["-10012345", "-12345", "@channel", "123#4", "0", "012345", "１２３"],
        ),
        ("aiocqhttp", "10001", ["astrbot", "group_10001", "-10001", "10001:group"]),
        ("kook", "55555", ["group_55555"]),
        ("line", "U" + "1" * 32, ["C" + "1" * 32, "R" + "1" * 32]),
        ("lark", "ou_123abc", ["oc_123abc", "@all"]),
        ("qq_official", "ABC123", ["astrbot", "ABC:group"]),
        ("qq_official_webhook", "ABC123", ["astrbot", "ABC:group"]),
        ("dingtalk", "user123", ["astrbot", "@all"]),
    ],
)
async def test_admin_notifications_only_use_private_recipients(
    fake_astrbot_event, name, valid, invalid
):
    sent = []

    async def send_message(session, chain):
        sent.append(session)
        return True

    context = SimpleNamespace(
        get_config=lambda umo=None: {"admins_id": [*invalid, valid, valid]},
        platform_manager=SimpleNamespace(platform_insts=[_platform("bot", name)]),
        send_message=send_message,
    )
    assert (
        await AstrHost(context).notify_admins("bot", "脱敏摘要", "bot:FriendMessage:u1")
        == 1
    )
    assert sent == [f"bot:FriendMessage:{valid}"]


async def test_admin_delivery_stops_when_platform_changes(fake_astrbot_event):
    manager = SimpleNamespace(platform_insts=[_platform(name="telegram")])
    sent = []

    async def send_message(session, chain):
        sent.append(session)
        manager.platform_insts = [_platform(name="aiocqhttp")]
        return True

    context = SimpleNamespace(
        get_config=lambda umo=None: {"admins_id": ["12345", "67890"]},
        platform_manager=manager,
        send_message=send_message,
    )
    assert (
        await AstrHost(context).notify_admins("qq1", "脱敏摘要", "qq1:FriendMessage:u1")
        == 1
    )
    assert sent == ["qq1:FriendMessage:12345"]


@pytest.mark.parametrize(
    "session_admins,expected",
    [
        (["20002"], ["qq1:FriendMessage:20002"]),
        ([], []),
    ],
)
async def test_notify_admins_uses_session_effective_config_not_default(
    fake_astrbot_event, session_admins, expected
):
    sent = []
    seen_umos = []

    def get_config(umo=None):
        seen_umos.append(umo)
        if umo == "qq1:GroupMessage:g1":
            return {"admins_id": session_admins}
        return {"admins_id": ["10001"]}

    async def send_message(session, chain):
        sent.append(session)
        return True

    context = SimpleNamespace(
        get_config=get_config,
        platform_manager=SimpleNamespace(platform_insts=[_platform("qq1")]),
        send_message=send_message,
    )
    host = AstrHost(context)
    count = await host.notify_admins("qq1", "脱敏摘要", "qq1:GroupMessage:g1")
    assert count == len(expected)
    assert sent == expected
    assert seen_umos == ["qq1:GroupMessage:g1"]


async def test_notify_admins_does_not_fallback_on_missing_umo_or_config_error(
    fake_astrbot_event,
):
    sent = []

    def get_config(umo=None):
        if umo is None:
            return {"admins_id": ["10001"]}
        raise RuntimeError("config route failed")

    async def send_message(session, chain):
        sent.append(session)
        return True

    context = SimpleNamespace(
        get_config=get_config,
        platform_manager=SimpleNamespace(platform_insts=[_platform("qq1")]),
        send_message=send_message,
    )
    host = AstrHost(context)
    assert await host.notify_admins("qq1", "脱敏摘要", "") == 0
    assert await host.notify_admins("qq1", "脱敏摘要", None) == 0
    assert await host.notify_admins("qq1", "脱敏摘要", "qq1:FriendMessage:u1") == 0
    assert sent == []

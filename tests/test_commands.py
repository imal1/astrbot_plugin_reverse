from test_plugin import event

from reverse.commands import execute


def admin(user="admin", group=""):
    e = event(user, group)
    e.is_admin = lambda: True
    e.should_call_llm = lambda _: None
    e.set_extra = lambda key, value: None
    return e


async def test_command_hints_are_actionable_and_private(api, call):
    e = admin()
    assert "/reverse list" in await execute(api, e, "bind 未知名字")
    assert "/reverse bind" in await execute(api, e, "help")
    await call("persona.create", {"name": "阿澈", "body": "测试"})
    group = admin(group="123")
    assert "/reverse pending" not in await execute(api, group, "status")
    assert "/reverse pending" in await execute(api, group, "bind 阿澈")
    token = (await execute(api, e, "pending")).split()[-1]
    reply = await execute(api, e, "confirm " + token)
    assert "绑定成功" in reply and "下一条消息" in reply
    assert "阿澈" not in await execute(api, group, "status")


async def test_custom_admin_scope(api, call):
    user = admin("42")
    user.is_admin = lambda: False
    entry = {"platform": "qq", "platform_instance_id": "qq1", "user_id": "42"}
    assert not await execute(api, user, "list")
    result = await call(
        "settings.update", {"admin_scope": "custom", "plugin_admins": [entry]}
    )
    assert result["ok"], result
    assert await execute(api, user, "list")
    assert not await execute(api, admin(), "list")
    other = admin("42")
    other.get_platform_id = lambda: "qq2"
    assert not await execute(api, other, "list")
    assert not api.authorized("42")
    await call("persona.create", {"name": "角色", "body": "测试"})
    token = (await execute(api, user, "bind 角色")).split()[-1]
    assert (await call("settings.update", {"admin_scope": "astrbot"}))["ok"]
    assert not await execute(api, user, "confirm " + token)
    assert await execute(api, admin(), "list")
    assert not (await call())["data"]["bindings"]


async def test_custom_admin_validation(call):
    entry = {"platform": "qq", "platform_instance_id": "qq1", "user_id": "42"}
    for entries in (
        [],
        None,
        [entry, entry],
        [dict(entry, user_id=" ")],
        [dict(entry, user_id="bad:route")],
        [dict(entry, platform="wrong")],
    ):
        result = await call(
            "settings.update", {"admin_scope": "custom", "plugin_admins": entries}
        )
        assert not result["ok"] and result["error"]["field"] == "plugin_admins"
    assert (await call())["data"]["settings"]["admin_scope"] == "astrbot"


async def test_private_admin(api, call):
    p = (await call("persona.create", {"name": "只读名", "body": "不可见正文"}))[
        "data"
    ]["personas"][0]
    e = admin()
    guest = admin()
    guest.is_admin = lambda: False
    assert not await execute(api, guest, "list") and not await execute(
        api, admin(""), "list"
    )
    assert "只读名" in await execute(api, e, "list")
    assert "未绑定" in await execute(api, e, "")
    assert "私聊" in await execute(api, e, "status")
    request = await execute(api, e, "bind 只读名")
    assert "确认" in request and "不可见正文" not in request
    token = request.split()[-1]
    assert not (await call())["data"]["bindings"]
    assert "失效" in await execute(api, admin("other"), "confirm " + token)
    assert "成功" in await execute(api, e, "confirm " + token)
    assert "失效" in await execute(api, e, "confirm " + token)
    assert "只读名" in await execute(api, e, "status") and "100" in await execute(
        api, e, "status"
    )
    for action in ("reset", "refresh", "unbind"):
        answer = await execute(api, e, action)
        assert "确认" in answer
        assert "成功" in await execute(api, e, "confirm " + answer.split()[-1])
    assert not (await call())["data"]["bindings"]
    ask = await execute(api, e, "bind " + p["id"])
    await execute(api, e, "cancel")
    assert "失效" in await execute(api, e, "confirm " + ask.split()[-1])
    assert (await call("settings.update", {"command_enabled": False}))["ok"]
    assert not await execute(api, e, "status")


async def test_progress_display_keeps_precision(api, call):
    await call("persona.create", {"name": "甲", "body": "正文"})
    e = admin()
    token = (await execute(api, e, "bind 甲")).split()[-1]
    assert "成功" in await execute(api, e, "confirm " + token)
    with api.store.transaction(write=True) as (state, _):
        g = state["personas"][0]["growth"]
        g.update(x=93.578421, h=91.10, c=40.0, completion_active=False)
        g["initial"].update(x=72.12345, h=80.0, c=4.10)
    assert "反差 93.58%，习惯 91.1%，固化 40%" in await execute(api, e, "status")
    assert "反差 72.12%，习惯 80%，固化 4.1%" in await execute(api, e, "reset")
    assert (await call())["data"]["personas"][0]["growth"] == g


async def test_group_confirmation_private_only(api, host, call):
    await call("persona.create", {"name": "私密", "body": "正文"})
    g = admin(group="123")
    e = admin()
    for arg in ("list", "status", "bind 私密"):
        result = await execute(api, g, arg)
        assert "群" in result and "私密" not in result and "正文" not in result
    pending = await execute(api, e, "pending")
    assert "私密" in pending and "123" in pending
    confirm = "confirm " + pending.split()[-1]
    assert (
        "私密" not in await execute(api, g, confirm)
        and not (await call())["data"]["bindings"]
    )
    assert "成功" in await execute(api, e, confirm)
    assert "已绑定" in await execute(api, g, "status") and "私密" not in await execute(
        api, g, "status"
    )
    state = (await call())["data"]
    assert (
        state["bindings"][0]["target_id"] == "123" and len(state["known_scenes"]) == 2
    )
    await execute(api, g, "unbind")
    pending = await execute(api, e, "pending")
    await call("settings.update", {"eval_every_turns": 10})
    assert "成功" not in await execute(api, e, "confirm " + pending.split()[-1])
    assert len((await call())["data"]["bindings"]) == 1


async def test_command_not_a_turn(api, call):
    e = admin()
    blocked = []
    e.should_call_llm = blocked.append
    await call("settings.update", {"command_enabled": False})
    assert not await execute(api, e, "status")
    assert blocked == [True]
    await call("settings.update", {"enabled": False})
    await execute(api, e, "status")
    assert blocked == [True]

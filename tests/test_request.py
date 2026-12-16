from types import SimpleNamespace

import pytest

from reverse.request import Incompatible, replace_persona


def block(body):
    return f"\n<persona_instructions>\n{body}\n</persona_instructions>\n"


def test_preserve_other_injections_and_history():
    history = {"role": "user", "content": "问题"}
    examples = [
        {**history, "_no_save": True},
        {"role": "assistant", "content": "原示例", "_no_save": True},
    ]
    req = SimpleNamespace(
        system_prompt="关系" + block("原正文") + "工具", contexts=[*examples, history]
    )
    replace_persona(req, block("原正文"), examples, "新正文", [("问题", "新示例")])
    assert req.system_prompt == "关系" + block("新正文") + "工具"
    assert req.contexts == [examples[0], {**examples[1], "content": "新示例"}, history]
    assert req.contexts[-1] is history


def test_insert_when_native_explicitly_absent():
    req = SimpleNamespace(system_prompt="时间", contexts=[])
    replace_persona(req, "", [], "新正文", [])
    assert req.system_prompt == "时间" + block("新正文")


@pytest.mark.parametrize(
    "prompt,examples",
    [
        (block("原") * 2, []),
        ("被重建", []),
        (block("原"), [{"role": "user", "content": "问题", "_no_save": True}]),
    ],
)
async def test_fail_closed_on_ambiguous_request(prompt, examples):
    history = [{"role": "user", "content": "问题"}]
    req = SimpleNamespace(system_prompt=prompt, contexts=history.copy())
    with pytest.raises(Incompatible):
        replace_persona(req, block("原"), examples, "新", [])
    assert req.system_prompt == prompt and req.contexts == history


@pytest.mark.parametrize(
    "kind,group,sender,expected",
    [
        ("GroupMessage", "g", "x", "g"),
        ("GroupMessage", "g", "y", "g"),
        ("FriendMessage", "", "x", "x"),
        ("OtherMessage", "g", "x", None),
        ("GroupMessage", "", "x", None),
        ("FriendMessage", "g", "x", None),
    ],
)
def test_scene_target_ignores_session_isolation(kind, group, sender, expected):
    from reverse.request import scene_target

    event = SimpleNamespace(
        get_message_type=lambda: SimpleNamespace(value=kind),
        get_group_id=lambda: group,
        get_sender_id=lambda: sender,
        get_session_id=lambda: f"{group}:{sender}",
    )
    assert scene_target(event) == expected


async def test_ambiguous_host_hook_stops_inference_without_echoing_content():
    from reverse.request import handle_request

    stopped = []
    notices = []

    async def send(message):
        notices.append(message)

    async def selected(**kwargs):
        return "id", {"prompt": "应有正文"}, False

    event = SimpleNamespace(
        get_extra=lambda name: "id",
        get_platform_name=lambda: "qq",
        unified_msg_origin="qq:GroupMessage:1",
        stop_event=lambda: stopped.append(True),
        send=send,
        plain_result=lambda msg: msg,
    )
    req = SimpleNamespace(
        system_prompt=block("其他注入"), contexts=[], conversation=object()
    )
    diagnostics = []
    host = SimpleNamespace(resolve_selected_persona=selected)
    await handle_request(host, event, req, "反差正文", [], diagnostics.append)
    assert stopped and diagnostics and notices
    assert all(
        "正文" not in msg and "其他注入" not in msg for msg in notices + diagnostics
    )
    assert req.system_prompt == block("其他注入")


@pytest.mark.parametrize("count", [0, 2])
def test_reject_old_examples(count):
    previous = [
        {"role": role, "content": "原示例", "_no_save": True}
        for role in ("user", "assistant")
    ] * 2
    req = SimpleNamespace(system_prompt=block("原"), contexts=previous.copy())
    with pytest.raises(Incompatible):
        replace_persona(req, block("原"), previous[:count], "新", [])
    assert req.contexts == previous


async def test_independent_fixed(call):
    result = await call(
        "preview.inspect", {"draft": {"body": "新", "fixed_settings": "固定"}}
    )
    assert "固定" in result["data"]["body"]

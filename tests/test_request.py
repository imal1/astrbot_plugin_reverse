from types import SimpleNamespace

import pytest

from reverse.request import Incompatible, persona_block, replace_persona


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
    applied = await handle_request(host, event, req, "反差正文", [], diagnostics.append)
    assert applied is False and stopped and diagnostics and not notices
    assert all("正文" not in msg and "其他注入" not in msg for msg in diagnostics)
    assert req.system_prompt == block("其他注入")


@pytest.mark.parametrize(
    "make_prompt",
    [
        lambda original: (original.rstrip() + "\n\n工具说明").lstrip(),
        lambda original: original.lstrip() + "工具说明",
        lambda original: "前置提示" + original.lstrip() + "工具说明",
        lambda original: "前置提示" + original.rstrip(),
        lambda original: "前置提示" + original.rstrip() + "工具说明",
        lambda original: original.strip(),
        lambda original: "前置提示" + original.strip() + "工具说明",
    ],
)
def test_replace_persona_allows_trimmed_outer_newlines(make_prompt):
    original = persona_block("原正文")
    prompt = make_prompt(original)
    history = {"role": "user", "content": "历史消息"}
    examples = [
        {"role": "user", "content": "原问", "_no_save": True},
        {"role": "assistant", "content": "原答", "_no_save": True},
    ]
    tools = object()
    req = SimpleNamespace(
        system_prompt=prompt, contexts=[*examples, history], func_tool=tools
    )
    replace_persona(req, original, examples, "新正文", [("新问", "新答")])
    assert req.system_prompt == prompt.replace("原正文", "新正文")
    assert req.contexts == [
        {"role": "user", "content": "新问", "_no_save": True},
        {"role": "assistant", "content": "新答", "_no_save": True},
        history,
    ]
    assert req.contexts[-1] is history and req.func_tool is tools


async def test_handle_request_preserves_prompt_history_tools_and_persona_id_on_trimmed_newlines():
    from reverse.request import handle_request

    original = persona_block("原正文")
    prompt = (original.rstrip() + "\n\n工具说明").lstrip()
    examples = [
        {"role": "user", "content": "原问", "_no_save": True},
        {"role": "assistant", "content": "原答", "_no_save": True},
    ]
    history = {"role": "user", "content": "继续聊"}
    tools = object()
    extras = {"_trace_persona_id": "native-1"}

    async def selected(**kwargs):
        return (
            "native-1",
            {"prompt": "原正文", "_begin_dialogs_processed": examples},
            False,
        )

    event = SimpleNamespace(
        get_extra=extras.get,
        get_platform_name=lambda: "qq",
        unified_msg_origin="qq1:FriendMessage:u1",
        stop_event=lambda: pytest.fail("should not stop"),
        send=lambda _: pytest.fail("should not send"),
    )
    req = SimpleNamespace(
        system_prompt=prompt,
        contexts=[*examples, history],
        conversation=object(),
        func_tool=tools,
    )
    diagnostics = []
    applied = await handle_request(
        SimpleNamespace(resolve_selected_persona=selected),
        event,
        req,
        "反差正文",
        [("反差问", "反差答")],
        diagnostics.append,
    )
    assert applied is True and not diagnostics
    assert req.system_prompt == prompt.replace("原正文", "反差正文")
    assert req.contexts == [
        {"role": "user", "content": "反差问", "_no_save": True},
        {"role": "assistant", "content": "反差答", "_no_save": True},
        history,
    ]
    assert req.contexts[-1] is history
    assert req.func_tool is tools
    assert extras["_trace_persona_id"] == "native-1"


@pytest.mark.parametrize(
    "original_body,prompt",
    [
        ("原正文", block("原正文").strip() * 2),
        ("原正文", "只有工具说明"),
        ("", "<persona_instructions>\n原正文\n</persona_instructions>"),
        ("原正文", "<persona_instructions>\n改过正文\n</persona_instructions>"),
        ("原正文", "<persona_instructions>原正文\n</persona_instructions>"),
        ("原正文", "<persona_instructions>\n原正文</persona_instructions>"),
        ("原正文", "<persona_instructions>\n 原正文\n</persona_instructions>"),
        ("原正文", "<persona_instructions>\n原正文 \n</persona_instructions>"),
        ("原正文", "<persona_instructions>\n\n原正文\n</persona_instructions>"),
        (" 原正文 ", "<persona_instructions>\n原正文\n</persona_instructions>"),
    ],
)
def test_replace_persona_rejects_inner_or_structural_changes(original_body, prompt):
    original = persona_block(original_body)
    history = [{"role": "user", "content": "问题"}]
    req = SimpleNamespace(system_prompt=prompt, contexts=history.copy())
    with pytest.raises(Incompatible):
        replace_persona(req, original, [], "新正文", [("问", "答")])
    assert req.system_prompt == prompt and req.contexts == history


async def test_handle_request_rejects_persona_id_or_example_mismatch_without_partial_rewrite():
    from reverse.request import handle_request

    original = persona_block("原正文")
    prompt = (original.rstrip() + "\n\n工具说明").lstrip()
    native_examples = [
        {"role": "user", "content": "原问", "_no_save": True},
        {"role": "assistant", "content": "原答", "_no_save": True},
    ]

    for trace_id, req_contexts in [
        ("other-id", list(native_examples)),
        (
            "native-1",
            [
                {"role": "user", "content": "被改示例", "_no_save": True},
                {"role": "assistant", "content": "原答", "_no_save": True},
            ],
        ),
    ]:
        stopped = []
        diagnostics = []

        async def selected(**kwargs):
            return (
                "native-1",
                {"prompt": "原正文", "_begin_dialogs_processed": native_examples},
                False,
            )

        event = SimpleNamespace(
            get_extra=lambda name, tid=trace_id: tid,
            get_platform_name=lambda: "qq",
            unified_msg_origin="qq1:FriendMessage:u1",
            stop_event=lambda s=stopped: s.append(True),
            send=lambda _: pytest.fail("must not send to original session"),
        )
        req = SimpleNamespace(
            system_prompt=prompt,
            contexts=list(req_contexts),
            conversation=object(),
        )
        applied = await handle_request(
            SimpleNamespace(resolve_selected_persona=selected),
            event,
            req,
            "反差正文",
            [("新问", "新答")],
            diagnostics.append,
        )
        assert applied is False and stopped and diagnostics
        assert req.system_prompt == prompt and req.contexts == req_contexts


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

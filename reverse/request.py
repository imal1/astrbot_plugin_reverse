"""限定到宿主已解析的人格正文和开场示例。"""


class Incompatible(Exception):
    """不能可靠定位原生内容时终止本轮。"""


def persona_block(body):
    return (
        f"\n<persona_instructions>\n{body}\n</persona_instructions>\n" if body else ""
    )


def messages(pairs):
    return [
        {"role": role, "content": content, "_no_save": True}
        for pair in pairs
        for role, content in zip(("user", "assistant"), pair, strict=True)
    ]


def replace_persona(req, original, examples, body, pairs):
    prompt = req.system_prompt or ""
    count = int(bool(original))
    extra = req.contexts[len(examples) : len(examples) + 2]
    if (
        prompt.count("<persona_instructions>") != count
        or prompt.count("</persona_instructions>") != count
        or (original and original not in prompt)
        or req.contexts[: len(examples)] != examples
        or (
            [m.get("role") for m in extra] == ["user", "assistant"]
            and all(m.get("_no_save") for m in extra)
        )
        or any(turn.get("_no_save") is not True for turn in examples)
    ):
        raise Incompatible
    prefix = messages(pairs)
    new = persona_block(body)
    req.system_prompt = prompt.replace(original, new, 1) if original else prompt + new
    req.contexts[: len(examples)] = prefix


def scene_target(event):
    kind = event.get_message_type().value
    group = event.get_group_id()
    if kind == "GroupMessage" and group:
        return str(group)
    if kind == "FriendMessage" and not group:
        return event.get_sender_id() or None
    return None


async def handle_request(manager, event, req, body, pairs, diagnose, current=None):
    original, examples = "", []
    try:
        if req.conversation:
            persona_id, persona, special = await manager.resolve_selected_persona(
                umo=event.unified_msg_origin, platform_name=event.get_platform_name()
            )
            if event.get_extra("_trace_persona_id") != persona_id:
                raise Incompatible
            if persona:
                original = persona_block(persona["prompt"])
                examples = persona.get("_begin_dialogs_processed") or []
            elif (
                special and event.get_extra("enable_default_system_prompt") is not False
            ):
                from astrbot.core.astr_agent_runtime.main_agent.persona import (
                    CHATUI_SPECIAL_DEFAULT_PERSONA_PROMPT,
                )

                original = CHATUI_SPECIAL_DEFAULT_PERSONA_PROMPT
        if current:
            result = current()
            if not result:
                return False
            body, pairs = result
        replace_persona(req, original, examples, body, pairs)
    except Exception:  # noqa: BLE001 - 宿主和第三方插件异常必须阻止混合请求
        # 宿主会捕获钩子异常后继续运行，必须先明确禁止发送。
        event.stop_event()
        diagnose(
            "人格段或开场示例归属不明，已停止本次请求。请检查其他插件的提示词改写。"
        )
        await event.send(
            event.plain_result(
                "反差 · 人格兼容检查失败，本次请求已停止，请联系管理员。"
            )
        )
        return False
    return True


def scene_from(event):
    target = scene_target(event)
    if target and event.get_platform_name() and event.get_platform_id():
        return {
            "platform": event.get_platform_name(),
            "platform_instance_id": event.get_platform_id(),
            "chat_type": "group" if event.get_group_id() else "private",
            "target_id": str(target),
        }

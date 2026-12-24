"""本轮选模与宿主已解析的人格正文和开场示例。"""

MODEL_KEY = "astrbot_plugin_reverse.model"
MODEL_ERROR = (
    "专用模型不可用或本轮选模已变化，已停止本次请求。"
    "请检查档案的专用模型，或改用通用模型。"
)

DIAGNOSTIC = "人格段或开场示例归属不明，已停止本次请求。请检查其他插件的提示词改写。"
ADMIN_NOTICE = (
    "反差 · 人格兼容检查失败，已停止本次请求。"
    "请前往反差管理页查看运行诊断，并检查其他插件的提示词改写。"
)


class Incompatible(Exception):
    """不能可靠定位原生内容时终止本轮。"""


class ModelUnavailable(Exception):
    """当前请求无法使用档案指定的模型。"""


def persona_tag(body):
    return f"<persona_instructions>\n{body}\n</persona_instructions>" if body else ""


def persona_block(body):
    return f"\n{persona_tag(body)}\n" if body else ""


def _unwrapped(block):
    if block.startswith("\n<persona_instructions>\n") and block.endswith(
        "\n</persona_instructions>\n"
    ):
        return block[1:-1]
    return block


def messages(pairs):
    return [
        {"role": role, "content": content, "_no_save": True}
        for pair in pairs
        for role, content in zip(("user", "assistant"), pair, strict=True)
    ]


def replace_persona(req, original, examples, body, pairs):
    prompt = req.system_prompt or ""
    target = _unwrapped(original)
    count = int(bool(target))
    extra = req.contexts[len(examples) : len(examples) + 2]
    if (
        prompt.count("<persona_instructions>") != count
        or prompt.count("</persona_instructions>") != count
        or (target and target not in prompt)
        or req.contexts[: len(examples)] != examples
        or (
            [m.get("role") for m in extra] == ["user", "assistant"]
            and all(m.get("_no_save") for m in extra)
        )
        or any(turn.get("_no_save") is not True for turn in examples)
    ):
        raise Incompatible
    prefix = messages(pairs)
    if target:
        if body:
            req.system_prompt = prompt.replace(target, persona_tag(body), 1)
        elif original in prompt:
            req.system_prompt = prompt.replace(original, "", 1)
        else:
            req.system_prompt = prompt.replace(target, "", 1)
    else:
        req.system_prompt = prompt + persona_block(body)
    req.contexts[: len(examples)] = prefix


def scene_target(event):
    kind = event.get_message_type().value
    group = event.get_group_id()
    if kind == "GroupMessage" and group:
        return str(group)
    if kind == "FriendMessage" and not group:
        return event.get_sender_id() or None
    return None


async def fail_request(event, diagnose, notify=None, *, model=False):
    # 宿主会捕获钩子异常后继续运行，必须先明确禁止发送。
    event.stop_event()
    if model and (selected := event.get_extra(MODEL_KEY)):
        diagnose(MODEL_ERROR, ("model", selected[0]))
    else:
        diagnose(MODEL_ERROR if model else DIAGNOSTIC)
    if notify:
        try:
            await notify("反差 · " + MODEL_ERROR if model else ADMIN_NOTICE)
        except Exception:  # noqa: BLE001, S110 - 通知失败只保留本地诊断，禁止回退原会话
            pass
    return False


async def handle_request(
    manager, event, req, body, pairs, diagnose, current=None, notify=None
):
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
    except ModelUnavailable:
        return await fail_request(event, diagnose, notify, model=True)
    except Exception:  # noqa: BLE001 - 宿主和第三方插件异常必须阻止混合请求
        return await fail_request(event, diagnose, notify)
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

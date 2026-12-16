"""平台管理员指令。确认仅可由同一实例、同一账号在私聊中提交。"""

import secrets
from time import monotonic
from uuid import uuid4

from . import scenes
from .growth import percent
from .request import scene_from
from .validation import Invalid, find


def plan(state, scene, op, arg):
    rule = scenes.layers(state["bindings"], scene)[0]
    if op == "bind":
        matches = [p for p in state["personas"] if arg in (p["id"], p["name"])]
        if len(matches) != 1:
            raise Invalid("persona_id", "无法唯一匹配，请用 list 查询人格标识。")
        payload = dict(scene, scope="target", persona_id=matches[0]["id"])
        if rule:
            payload.update(id=rule["id"], label=rule["label"])
        return "binding.upsert", payload
    if arg:
        raise Invalid("arg", "请检查操作参数。")
    if op == "unbind":
        if not rule:
            raise Invalid("scene", "当前没有单独绑定，批量规则请到管理页修改。")
        return "binding.delete", {"id": rule["id"]}
    pid = scenes.resolve(state["bindings"], scene)
    if not pid:
        raise Invalid("scene", "当前场景未绑定。")
    if op == "reset":
        return "growth.reset", {
            "persona_id": pid,
            "progress_revision": find(state["personas"], pid)["growth"][
                "progress_revision"
            ],
        }
    return "fusion.rebuild", {"persona_id": pid}


def progress_text(g):
    return f"反差 {percent(g['x'])}，习惯 {percent(g['h'])}，固化 {percent(g['c'])}"


def preview(state, scene, op, payload, impact):
    def name(pid):
        return find(state["personas"], pid)["name"] if pid else "原生设置"

    label = ("群" if scene["chat_type"] == "group" else "私聊") + scene["target_id"]
    if op in ("bind", "unbind"):
        row = next(
            r
            for r in impact["scenes"]
            if scenes.key(r, "target") == scenes.key(scene, "target")
        )
        return f"{label} {name(row['before'])} → {name(row['after'])}，下条消息生效。"
    detail = f"{label} {name(payload['persona_id'])}，影响 {impact['targets']} 个对象、{impact['rules']} 条批量规则。"
    if op == "refresh":
        return detail + "将刷新正式融合。"
    g = impact["progress"]
    trend = {"up": "上升", "flat": "平稳", "down": "下降"}[g["trend"]]
    return detail + f"重置后{progress_text(g)}，{trend}。"


async def execute(service, event, line):
    if service.terminated or not event.is_admin() or not event.get_sender_id():
        return
    scene = scene_from(event)
    if not scene:
        return
    with service.store.transaction(write=True) as (state, _):
        settings = state["settings"]
        if not settings["enabled"]:
            return
        # 4.30 的 call_llm=True 表示已有处理程序接管，阻止宿主的默认模型请求。
        event.should_call_llm(True)
        event.set_extra("astrbot_plugin_reverse.command", True)
        if not settings["command_enabled"]:
            return
        try:
            scenes.validate_scene(scene, service.host.platforms())
        except (ValueError, Invalid):
            return
        if scene not in state["known_scenes"]:
            state["known_scenes"].append(scene)
    owner = scene["platform"], scene["platform_instance_id"], event.get_sender_id()
    group = scene["chat_type"] == "group"
    pid = scenes.resolve(state["bindings"], scene)
    status = (
        ("群" if group else "私聊")
        + scene["target_id"]
        + (" 已绑定。" if pid else " 未绑定，沿用原生设置。")
    )
    op, _, arg = line.strip().partition(" ")
    arg = arg.strip()
    pending = service.pending
    if owner in pending and pending[owner][0] <= monotonic():
        pending.pop(owner)
    private = "请在管理员私聊使用 /reverse pending 查看待确认操作，或前往管理页。"
    if op in ("bind", "unbind", "reset", "refresh"):
        pending.pop(owner, None)
        try:
            action, payload = plan(state, scene, op, arg)
        except Invalid as exc:
            return status + private if group else str(exc)
        result = await service.dispatch(
            service.host.admin,
            {"action": "impact", "payload": {"action": action, "payload": payload}},
        )
        if not result["ok"]:
            return status + private if group else result["error"]["message"]
        impact = result["data"]
        token = secrets.token_hex(6)
        message = (
            preview(state, scene, op, payload, impact)
            + f"\n两分钟内确认，取消用 /reverse cancel\n/reverse confirm {token}"
        )
        command = {
            "action": action,
            "version": state["version"],
            "payload": dict(payload, impact_id=impact["impact_id"]),
            "request_id": uuid4().hex,
        }
        pending[owner] = monotonic() + 120, token, message, command
        return status + private if group else message
    if group:
        return status + (private if op else "")
    if op == "list":
        return (
            "\n".join(f"{p['name']} · {p['id']}" for p in state["personas"])
            or "尚未创建反差人格。"
        )
    if op in ("", "status"):
        if not pid:
            return status
        p = find(state["personas"], pid)
        g = p["growth"]
        return status + p["name"] + (f" {progress_text(g)}。" if op else "")
    if op == "cancel":
        pending.pop(owner, None)
        return "已取消。"
    if op in ("pending", "confirm"):
        if owner not in pending:
            return "操作已失效，请重试。"
        _, token, message, command = pending[owner]
        if op == "pending":
            return message
        if arg != token:
            return "确认码失效，请重试。"
        pending.pop(owner)
        result = await service.dispatch(service.host.admin, command)
        if not result["ok"]:
            return result["error"]["message"]
        if command["action"] == "fusion.rebuild":
            p = find(result["data"]["personas"], command["payload"]["persona_id"])
            if p["fusion_cache"]["last_error"]:
                return "刷新失败，请检查管理页诊断。"
        return "操作成功。"
    return "可用操作 list、bind 人格标识、unbind、status、reset、refresh。"

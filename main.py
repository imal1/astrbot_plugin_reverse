"""Read-only scene diagnostics for Reverse."""

from astrbot.api.event import AstrMessageEvent, filter
from astrbot.api.star import Star


class ReversePlugin(Star):
    @filter.permission_type(filter.PermissionType.ADMIN)
    @filter.command("reverse")
    async def reverse(self, event: AstrMessageEvent):
        """检查当前场景。仅在管理员私聊中显示原生人格名称。"""
        if event.get_group_id():
            yield event.plain_result("反差 · 群聊\n当前未绑定，沿用 AstrBot 原有设置。")
            return
        if not event.is_private_chat():
            yield event.plain_result("反差 · 暂不支持此类消息。")
            return

        persona_id, _, _ = await self.context.persona_manager.resolve_selected_persona(
            umo=event.unified_msg_origin,
            platform_name=event.get_platform_name(),
        )
        name = {"[%None]": "未启用", "_chatui_default_": "WebChat 默认"}.get(
            persona_id, persona_id or "未启用"
        )
        yield event.plain_result(f"反差 · 私聊\n当前未绑定，原生人格为 {name}。")

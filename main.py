"""反差 · AstrBot 插件入口。"""

import asyncio

from astrbot.api.event import AstrMessageEvent, filter
from astrbot.api.provider import LLMResponse, ProviderRequest
from astrbot.api.star import Star, StarTools
from astrbot.api.web import json_response, request

from .reverse.host import AstrHost, bridge
from .reverse.request import scene_from
from .reverse.scenes import resolve
from .reverse.service import Reverse


class ReversePlugin(Star):
    async def initialize(self):
        directory = StarTools.get_data_dir("astrbot_plugin_reverse")
        self.service = Reverse(directory, AstrHost(self.context))
        self.context.register_web_api(
            "/astrbot_plugin_reverse/api", self.management, ["POST"], "反差管理"
        )

        self.maintenance = asyncio.create_task(self.service.maintain())

    async def management(self):
        response, status = await bridge(self.service, request)
        return json_response(
            response, status_code=status, headers={"Cache-Control": "no-store"}
        )

    @filter.on_llm_request(priority=-100)
    async def apply_reverse(self, event: AstrMessageEvent, req: ProviderRequest):
        await self.service.apply(event, req)

    @filter.on_llm_response(priority=-100)
    async def evaluate_reverse(self, event: AstrMessageEvent, resp: LLMResponse):
        if resp.role == "assistant" and not resp.tools_call_name:
            self.service.evaluation.complete(event, resp.completion_text)

    @filter.permission_type(filter.PermissionType.ADMIN)
    @filter.command("reverse")
    async def reverse(self, event: AstrMessageEvent):
        """查询当前场景绑定。"""
        scene = scene_from(event)
        state = self.service.store.read()
        if not scene or not state["settings"]["command_enabled"]:
            return
        if state["settings"]["enabled"] and resolve(state["bindings"], scene):
            yield event.plain_result("反差 · 当前场景已绑定。")
        else:
            yield event.plain_result("反差 · 当前沿用 AstrBot 原有设置。")

    async def terminate(self):
        self.service.terminated = True
        tasks = [
            self.maintenance,
            *self.service.evaluation.jobs,
            *self.service.fusion.jobs.values(),
        ]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

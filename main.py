"""反差 · AstrBot 插件入口。"""

import asyncio

from astrbot.api.event import AstrMessageEvent, filter
from astrbot.api.provider import LLMResponse, ProviderRequest
from astrbot.api.star import Star, StarTools
from astrbot.api.web import json_response, request
from astrbot.core.star.filter.command import GreedyStr

from .reverse.commands import execute
from .reverse.host import AstrHost, bridge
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
    async def reverse(self, event: AstrMessageEvent, args: GreedyStr):
        """管理场景与人格，支持 list、bind、unbind、status、reset、refresh。"""
        message = await execute(self.service, event, args)
        if message:
            yield event.plain_result(message)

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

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

    @filter.on_waiting_llm_request(priority=-100)
    async def select_reverse_model(self, event: AstrMessageEvent):
        await self.service.select_model(event)

    @filter.on_llm_request(priority=-100)
    async def apply_reverse(self, event: AstrMessageEvent, req: ProviderRequest):
        await self.service.apply(event, req)

    @filter.on_llm_response(priority=-100)
    async def evaluate_reverse(self, event: AstrMessageEvent, resp: LLMResponse):
        if resp.role == "assistant" and not resp.tools_call_name:
            self.service.evaluation.complete(event, resp.completion_text)

    @filter.on_agent_done(priority=-100)
    async def finish_reverse_model(
        self, event: AstrMessageEvent, run_context, resp: LLMResponse | None
    ):
        await self.service.finish_model(event, run_context.run_end_reason, resp)

    # execute 在同一事务中检查管理员范围，插件管理员无需 AstrBot 全局权限。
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
            *self.service.model_notices,
            *self.service.evaluation.jobs,
            *self.service.fusion.jobs.values(),
        ]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

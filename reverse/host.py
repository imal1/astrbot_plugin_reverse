"""AstrBot 4.30.4 公开能力适配。"""


class AstrHost:
    def __init__(self, context):
        self.context = context

    @property
    def admin(self):
        return self.context.get_config().get("dashboard", {}).get("username")

    async def generate(self, model, system, prompt, contexts):
        response = await self.context.llm_generate(
            chat_provider_id=model,
            system_prompt=system,
            prompt=prompt,
            contexts=contexts,
            tools=None,
        )
        if (
            not response
            or response.role != "assistant"
            or response.tools_call_name
            or not response.completion_text.strip()
        ):
            raise ValueError("未获得可用的模型回复。")
        return response.completion_text.strip()

    def platforms(self):
        return [
            {"platform": p.meta().name, "platform_instance_id": p.meta().id}
            for p in self.context.platform_manager.platform_insts
        ]

    def providers(self):
        return [
            {"id": p.meta().id, "name": p.meta().id}
            for p in self.context.get_all_providers()
        ]

    def bases(self):
        manager = self.context.persona_manager
        names = dict.fromkeys([p["name"] for p in manager.personas_v3] + ["default"])
        result = []
        for name in names:
            p = manager.get_persona_v3_by_id(name)
            if not p:
                continue
            pairs = p.get("_begin_dialogs_processed") or []
            examples = [
                {"user": user["content"], "assistant": assistant["content"]}
                for user, assistant in zip(pairs[::2], pairs[1::2])
                if user["role"] == "user" and assistant["role"] == "assistant"
            ]
            result.append(
                {"id": name, "name": name, "body": p["prompt"], "examples": examples}
            )
        return result

    async def default_model(self):
        provider = await self.context.get_using_provider_async()
        return provider.meta().id if provider else ""


async def bridge(service, request):
    # Dashboard 会自动解包顶层 data，业务信封整体放在内层。
    username = request.username
    data = (
        await request.json()
        if not service.terminated and service.authorized(username)
        else None
    )
    answer = await service.dispatch(username, data)
    code = (answer.get("error") or {}).get("code")
    return {"status": "ok", "data": answer}, {
        "forbidden": 403,
        "plugin_terminated": 503,
    }.get(code, 200)

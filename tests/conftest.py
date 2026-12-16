from uuid import uuid4

import pytest

from reverse.service import Reverse


class Host:
    admin = "root"

    def __init__(self):
        self.results = []
        self.calls = []
        self.base_list = [
            {
                "id": "base",
                "name": "base",
                "body": "温柔",
                "examples": [{"user": "在吗", "assistant": "在"}],
            }
        ]

    def platforms(self):
        return [
            {"platform": "qq", "platform_instance_id": "qq1"},
            {"platform": "qq", "platform_instance_id": "qq2"},
        ]

    def providers(self):
        return [{"id": "chat", "name": "chat"}]

    def bases(self):
        return self.base_list

    async def generate(self, *args):
        self.calls.append(args)
        result = self.results.pop(0)
        if isinstance(result, Exception):
            raise result
        return await result if hasattr(result, "__await__") else result

    def default_model(self):
        return "chat"


@pytest.fixture
def host():
    return Host()


@pytest.fixture
def api(tmp_path, host):
    return Reverse(tmp_path, host)


@pytest.fixture
def call(api):
    async def invoke(action="snapshot", payload=None, **kwargs):
        state = api.store.read()
        options = {"version": state["version"], "request_id": uuid4().hex}
        if payload and payload.get("id"):
            for p in state["personas"]:
                if p["id"] == payload["id"]:
                    options.update(content_revision=p["content_revision"])
        options.update(kwargs)
        if (
            action
            in (
                "binding.upsert",
                "binding.delete",
                "growth.set_stage",
                "growth.update_config",
                "growth.reset",
                "persona.delete",
            )
            and "impact_id" not in payload
        ):
            preview = await invoke("impact", {"action": action, "payload": payload})
            if not preview["ok"]:
                return preview
            payload = dict(payload, impact_id=preview["data"]["impact_id"])
        return await api.dispatch(
            "root", dict(action=action, payload=payload or {}, **options)
        )

    return invoke

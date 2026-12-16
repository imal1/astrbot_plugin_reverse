from types import SimpleNamespace

import pytest

from reverse.host import AstrHost


def test_dashboard_identity_is_read_live():
    username = {"username": "root"}
    host = AstrHost(SimpleNamespace(get_config=lambda: {"dashboard": username}))
    assert host.admin == "root"
    username.clear()
    assert not host.admin


@pytest.mark.parametrize(
    "value", [None, {"role": "err"}, {"role": "assistant", "tools_call_name": ["tool"]}]
)
async def test_generation_rejects_tool_requests_and_failed_responses(value):
    async def generate(**args):
        assert not args.get("tools") and not args.get("session_id")
        if value is not None:
            return SimpleNamespace(completion_text="不可使用", **value)

    host = AstrHost(SimpleNamespace(llm_generate=generate))
    with pytest.raises(ValueError):
        await host.generate("m", "角色", "问题", [])

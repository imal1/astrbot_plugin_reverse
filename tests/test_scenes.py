import pytest

from reverse.scenes import impact, resolve, targets

SCENE = {
    "platform": "qq",
    "platform_instance_id": "qq1",
    "chat_type": "group",
    "target_id": "123",
}
RULES = [
    dict(SCENE, id="t", scope="target", persona_id="a"),
    {
        "platform": "qq",
        "chat_type": "group",
        "id": "p",
        "scope": "platform",
        "persona_id": "b",
    },
    {"chat_type": "group", "id": "g", "scope": "all", "persona_id": "c"},
]


def test_layers_and_isolation():
    for i, expected in enumerate(("a", "b", "c", None)):
        assert resolve(RULES[i:], SCENE) == expected
    assert resolve(RULES, dict(SCENE, platform_instance_id="qq2")) == "b"
    assert resolve(RULES, dict(SCENE, chat_type="private")) is None
    assert resolve(RULES, dict(SCENE, platform="wechat")) == "c"
    assert resolve(RULES, dict(SCENE, target_id="124")) == "b"


def test_known_scenes_are_counted_once():
    assert impact([SCENE, SCENE], RULES, RULES[1:]) == [
        dict(SCENE, before="a", after="b", changed=True)
    ]


def test_trim_batch():
    assert targets([" 123 ", "", "123", "456"]) == ["123", "456"]
    for invalid in [[" "], ["123", "x" * 65], [None], "123"]:
        with pytest.raises(ValueError):
            targets(invalid)

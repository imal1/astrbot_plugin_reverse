import pytest

from reverse.fusion import level, reusable, select_pairs


@pytest.mark.parametrize(
    "value,expected",
    [
        (1, 10),
        (19.9, 10),
        (20, 30),
        (40, 50),
        (60, 70),
        (73.6, 70),
        (80, 90),
        (99.9, 90),
        (100, 100),
    ],
)
def test_precise_levels(value, expected):
    assert level(value) == expected


@pytest.mark.parametrize(
    "value", [0, 0.99, 101, False, "70", float("nan"), float("inf")]
)
def test_invalid_levels(value):
    with pytest.raises(ValueError):
        level(value)


def test_cache_eligibility():
    assert not reusable(3.2, 8.2) and not reusable(16.4, 11.4) and reusable(16.4, 11.5)
    assert reusable(70, 73.6) and reusable(70, 74.9)
    assert not reusable(70, 75) and not reusable(79.9, 80)
    assert not reusable(80, 79.99) and not reusable(99, 100)


def test_stable_pairs():
    base = [("问", "答")]
    own = [(str(n), str(n)) for n in range(50)]
    result = select_pairs(base, own, 90)
    assert result == base + own[:9] == select_pairs(base, own, 90)
    assert select_pairs([], own, 0) == [] and select_pairs(base, [], 100) == []
    assert select_pairs(base, own, 0) == base and select_pairs(base, own, 100) == own
    assert select_pairs(base, own, 50) == base + own[:1]


from reverse.fusion import blend


async def test_blend_instructions_and_invalid_model():
    async def generate(model, system, prompt, contexts):
        assert "73.6" in prompt and "冲突" in system and contexts == []
        assert "固定" in prompt and "温柔" in prompt and "冷淡" in prompt
        assert all(
            word in system
            for word in (
                "可复用",
                "外貌",
                "性别",
                "舞台动作",
                "剧情",
                "旁白",
                "格式",
                "句数",
            )
        )
        return "目前反差程度73.6%"

    with pytest.raises(ValueError):
        await blend(generate, "demo", "温柔", "冷淡", "固定", 73.6)

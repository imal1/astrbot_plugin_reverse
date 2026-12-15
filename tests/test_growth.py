import pytest
from test_render import DRAFT


@pytest.fixture
async def person(call):
    return (await call("persona.create", DRAFT))["data"]["personas"][0]


def params(p, **data):
    return dict(
        persona_id=p["id"],
        progress_revision=p["growth"]["progress_revision"],
        content_revision=p["content_revision"],
        **data,
    )


async def test_growth(call, person, api):
    cfg = params(person, enabled=True, completion_threshold=80)
    result = await call("growth.update_config", cfg)
    assert result["ok"]
    p = result["data"]["personas"][0]
    with api.store.transaction(write=True) as (state, _):
        state["personas"][0]["growth"].update(c=43, h=52.8, x=67.3, trend="up")
    stage = params(
        p,
        stage="unmasked",
        draft={
            "id": p["id"],
            "content_revision": p["content_revision"],
            "name": "改名",
        },
    )
    preview = await call("impact", {"action": "growth.set_stage", "payload": stage})
    assert (
        preview["data"]["completion_active"] and preview["data"]["progress"]["h"] == 90
    )
    assert (await call())["data"]["personas"][0]["growth"]["h"] == 52.8
    result = await call("growth.set_stage", stage)
    p = result["data"]["personas"][0]
    g = p["growth"]
    assert (
        g["x"] == g["h"] == 90
        and g["c"] == 43
        and g["trend"] == "flat"
        and g["completion_active"]
    )
    assert not (await call("growth.set_stage", stage))["ok"]
    assert not (await call("growth.update_config", params(p, max_degree=89)))["ok"]
    p = (await call("growth.update_config", params(p, protection_enabled=False)))[
        "data"
    ]["personas"][0]
    assert not p["growth"]["completion_active"]
    p = (await call("growth.reset", params(p)))["data"]["personas"][0]
    assert p["growth"]["x"] == 70 and p["growth"]["c"] == 0
    records = (await call("growth.logs", params(p, direction="down", limit=7)))["data"][
        "records"
    ]
    assert (
        len(records) == 1
        and records[0]["before"]["x"] == 90
        and records[0]["delta"] == -20
    )


@pytest.mark.parametrize(
    "cfg",
    [
        {"min_degree": 75},
        {"max_degree": 40},
        {"completion_threshold": 101},
        {"member_weights": [{}]},
        {"access_mode": "无效"},
        {"default_weight": True},
        {"default_weight": -1},
        {"default_weight": float("inf")},
        {"direction": "up"},
        {"difficulty": "easy1"},
    ],
)
async def test_bad_cfg(call, person, cfg):
    assert not (await call("growth.update_config", params(person, **cfg)))["ok"]
    assert (await call())["data"]["personas"][0] == person


async def test_dynamics(person):
    from reverse.growth import advance, move, reinforce

    g = person["growth"]
    g.update(x=92, h=78, completion_threshold=80)
    move(g, 0, 2)
    move(g, 3, 0)
    move(g, -5, -5)
    assert g["x"] == 95 and g["h"] == 80 and g["completion_active"]
    g.update(
        x=50,
        h=47,
        trend_velocity=1,
        last_time_tick_at=0,
        completion_active=False,
        protected_x_floor=None,
        protected_h_floor=None,
    )
    advance(g, 3600000)
    assert g["x"] > 50
    x = g["x"]
    advance(g, 3600000)
    assert x == g["x"]
    advance(g, 3600000 * 240)
    assert abs(g["x"] - 47) < 1
    g["direction"] = "increase_only"
    move(g, -5, -5)
    assert g["h"] == 47
    g["direction"] = "both"
    for _ in range(200):
        reinforce(g, 1, True, 1)
    assert g["x"] == g["h"] == 100


async def test_influence(person):
    from reverse.growth import reinforce, weight

    g = person["growth"]
    m = {"platform": "qq", "platform_instance_id": "qq1", "user_id": "1"}
    g.update(
        access_mode="whitelist", member_weights=[dict(m, weight=None)], default_weight=2
    )
    assert weight(g, m) == 0
    g["access_members"] = [m]
    assert weight(g, m) == 2
    g["access_mode"] = "blacklist"
    assert weight(g, m) == 0
    g["access_members"] = []
    g["member_weights"][0]["weight"] = 0
    assert weight(g, m) == 0
    changes = []
    for difficulty in ["very_easy", "easy", "normal", "hard", "very_hard"]:
        current = dict(g, difficulty=difficulty)
        reinforce(current, 1, True, 1)
        changes.append(current["x"])
    assert changes == sorted(set(changes), reverse=True)


async def test_config_needs_current_progress_and_preview(call, person, api):
    action = "growth.update_config"
    payload = params(person, access_mode="whitelist")
    req = {
        "version": api.store.read()["version"],
        "request_id": "test",
        "action": action,
        "payload": payload,
    }
    assert not (await api.dispatch("root", req))["ok"]
    old = (await call("impact", {"action": action, "payload": payload}))["data"]
    with api.store.transaction(write=True) as (state, _):
        state["personas"][0]["growth"].update(x=73, progress_revision=2)
    assert not (await call(action, dict(payload, impact_id=old["impact_id"])))["ok"]
    assert not (await call("impact", {"action": action, "payload": payload}))["ok"]

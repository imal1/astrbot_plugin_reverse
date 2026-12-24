"""已保存的人格配置与共享进度分离。"""

from time import time
from uuid import uuid4

from .validation import STAGES, Invalid, choice, config, find


def now():
    return int(time() * 1000)


def initial_growth(stage):
    x = STAGES[choice(stage, "stage", tuple(STAGES))]
    initial = {"x": x, "h": x, "c": 0, "trend": "flat"}
    floor = x if x == 100 else None
    return dict(
        **initial,
        initial=initial,
        progress_revision=1,
        enabled=False,
        difficulty="normal",
        min_degree=1,
        max_degree=100,
        direction="both",
        completion_threshold=None,
        guide="",
        protection_enabled=True,
        completion_active=x == 100,
        protected_x_floor=floor,
        protected_h_floor=floor,
        paused_reason=None,
        access_mode="all",
        access_members=[],
        default_weight=1,
        member_weights=[],
        trend_velocity=0,
        last_time_tick_at=now(),
    )


def check_revision(expected, actual):
    if type(expected) is not int or expected != actual:
        raise Invalid("version", "数据已变化，请刷新并重新核对。", "version_conflict")


def save(state, data, bases, create, *, models=()):
    items = state["personas"]
    prior = None if create else find(items, data.get("id"))
    cfg = config(data, bases, prior, models=models)
    if any(p is not prior and p["name"] == cfg["name"] for p in items):
        raise Invalid("name", "已有同名反差人格，请修改名称。")
    if create:
        prior = {
            "id": uuid4().hex,
            "content_revision": 0,
            "growth": initial_growth(data.get("stage", "full")),
            "created_at": now(),
            "cache_revision": 1,
        }
        items.append(prior)
    else:
        check_revision(data.get("content_revision"), prior["content_revision"])
        if any(
            prior.get(k) != cfg[k]
            for k in ("body", "base_persona_id", "fixed_settings", "model_id")
        ):
            prior["cache_revision"] += 1
    prior.update(cfg, updated_at=now(), content_revision=prior["content_revision"] + 1)
    if not prior["base_persona_id"]:
        prior["growth"]["enabled"] = False
    return prior

"""共享养成数值规则。模型只提交有界的倾向，最终变化由此处计算。"""

import json
import math
from decimal import ROUND_HALF_UP, Decimal

from .personas import check_revision, now
from .validation import STAGES, Invalid, choice, string

DIFFICULTY = {"very_easy": 2, "easy": 1.5, "normal": 1, "hard": 0.65, "very_hard": 0.35}


def percent(value):
    # 与管理页 Number(value.toFixed(2)) 一致，只在展示时舍入。
    rounded = Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return format(rounded.normalize(), "f") + "%"


def number(value, key, low=0, high=math.inf):
    if (
        type(value) not in (float, int)
        or not math.isfinite(value)
        or not low <= value <= high
    ):
        raise Invalid(key, "数值超出允许范围，请检查上下限。")
    return value


def boolean(value, key):
    if type(value) is not bool:
        raise Invalid(key, "请使用开关。")
    return value


def identity(m):
    return m["platform"], m["platform_instance_id"], m["user_id"]


def members(items, key, platforms):
    if not isinstance(items, list):
        raise Invalid(key, "请输入成员列表。")
    result = []
    seen = set()
    for m in items:
        if not isinstance(m, dict):
            raise Invalid(key, "成员格式无效。")
        row = {
            k: string(m.get(k), key, 64, True)
            for k in ("platform", "platform_instance_id", "user_id")
        }
        if not any(
            all(p[k] == row[k] for k in ("platform", "platform_instance_id"))
            for p in platforms
        ):
            raise Invalid(key, "平台实例不可用。")
        if identity(row) in seen:
            raise Invalid(key, "请移除重复成员。")
        seen.add(identity(row))
        row["label"] = string(m.get("label", ""), key, 100)
        if key == "member_weights":
            row["weight"] = (
                None if m.get("weight") is None else number(m["weight"], key)
            )
        result.append(row)
    return result


def weight(g, m):
    included = any(identity(m) == identity(item) for item in g["access_members"])
    if (g["access_mode"] == "whitelist" and not included) or (
        g["access_mode"] == "blacklist" and included
    ):
        return 0
    specific = next(
        (
            item["weight"]
            for item in g["member_weights"]
            if identity(item) == identity(m)
        ),
        None,
    )
    return g["default_weight"] if specific is None else specific


def threshold(g):
    return g["completion_threshold"] or g["max_degree"]


def protect(g, reset=False):
    active = g["protection_enabled"] and (
        g["h"] >= threshold(g) or (not reset and g["completion_active"])
    )
    g["completion_active"] = active
    for key in ("x", "h"):
        floor = "protected_" + key + "_floor"
        if active and not reset:
            g[key] = max(g[key], g[floor] or 0)
        g[floor] = g[key] if active else None


def configure(g, data, platforms=()):
    for key in ("enabled", "protection_enabled"):
        if key in data:
            g[key] = boolean(data[key], key)
    for key, options in [
        ("direction", ("both", "increase_only", "decrease_only")),
        ("difficulty", tuple(DIFFICULTY)),
        ("access_mode", ("all", "whitelist", "blacklist")),
    ]:
        if key in data:
            g[key] = choice(data[key], key, options)
    if "guide" in data:
        g["guide"] = string(data["guide"], "guide")
    if "default_weight" in data:
        g["default_weight"] = number(data["default_weight"], "default_weight")
    for key in ("access_members", "member_weights"):
        if key in data:
            g[key] = members(data[key], key, platforms)
    lo = number(data.get("min_degree", g["min_degree"]), "min_degree", 1, 100)
    hi = number(data.get("max_degree", g["max_degree"]), "max_degree", lo, 100)
    if not all(lo <= g[k] <= hi for k in ("x", "h")):
        raise Invalid("min_degree", "范围须包含当前反差程度与习惯值，请先调整档位。")
    target = data.get("completion_threshold", g["completion_threshold"])
    if target is not None:
        number(target, "completion_threshold", 1, hi)
    g.update(min_degree=lo, max_degree=hi, completion_threshold=target)
    protect(g)


def progress(g):
    return {k: g[k] for k in ("x", "h", "c", "trend")}


def direction(delta):
    return "up" if delta > 0 else "down" if delta < 0 else "flat"


def record(
    db,
    p,
    before,
    event_type,
    reason,
    source="管理页",
    target=None,
    advice=None,
    strength=0,
):
    g = p["growth"]
    g["progress_revision"] += 1
    delta = round(g["x"] - before["x"], 8)
    entry = {
        "timestamp": now(),
        "source": source,
        "target": target or p["name"],
        "event_type": event_type,
        "direction": advice or direction(delta),
        "strength": strength,
        "delta": delta,
        "before": before,
        "after": progress(g),
        "reason": reason,
        "threshold": threshold(g),
        "completion_active": g["completion_active"],
    }
    db.execute(
        "INSERT INTO growth_logs VALUES(?,?)",
        (p["id"], json.dumps(entry, ensure_ascii=False)),
    )


def edit(db, p, data, action, base, platforms):
    g = p["growth"]
    before = progress(g)
    if action != "growth.update_config" or (
        data.get("protection_enabled", g["protection_enabled"])
        != g["protection_enabled"]
    ):
        check_revision(data.get("progress_revision"), g["progress_revision"])
    if action == "growth.update_config":
        check_revision(data.get("content_revision"), p["content_revision"])
        previous = g["completion_active"]
        enabled = g["enabled"]
        protection = g["protection_enabled"]
        configure(g, data, platforms)
        if g["enabled"] and not base:
            raise Invalid("enabled", "请先选择有效的基础人格。")
        if enabled != g["enabled"]:
            g["last_time_tick_at"] = now()
        p["content_revision"] += 1
        if previous == g["completion_active"] and protection == g["protection_enabled"]:
            return
        event = "完成保护"
    else:
        if action == "growth.set_stage":
            x = STAGES[choice(data.get("stage"), "stage", tuple(STAGES))]
            if not g["min_degree"] <= x <= g["max_degree"]:
                raise Invalid("stage", "该档位超出养成范围，请先调整上下限。")
            g.update(x=x, h=x, trend="flat")
            event = "手动选档"
        else:
            g.update(g["initial"])
            for k in ("x", "h"):
                g[k] = bound(g, g[k])
            event = "重置养成"
        g.update(
            trend_velocity={"up": 1, "down": -1, "flat": 0}[g["trend"]],
            last_time_tick_at=now(),
            reinforcement=0,
        )
        protect(g, reset=True)
    record(db, p, before, event, "管理员调整了" + event)


def logs(db, p, data):
    limit = choice(data.get("limit", 14), "limit", (7, 14, 30, 50))
    records = []
    last_tick = None
    sources = set()
    events = set()
    for (raw,) in db.execute(
        "SELECT data FROM growth_logs WHERE persona_id=? ORDER BY rowid DESC",
        (p["id"],),
    ):
        row = json.loads(raw)
        sources.add(row["source"])
        events.add(row["event_type"])
        if len(records) >= limit and last_tick is None:
            continue
        if not all(
            data.get(k) in (None, "", "all", row[k])
            for k in ("source", "event_type", "direction")
        ):
            last_tick = None
            continue
        # 倒序合并，保留最新终点。被筛掉的行也会中断连续区间。
        tick = row["event_type"] == "时间演变"
        if (
            tick
            and last_tick is not None
            and last_tick["completion_active"] == row["completion_active"]
        ):
            delta = round(last_tick["after"]["x"] - row["before"]["x"], 8)
            last_tick.update(
                before=row["before"],
                start_timestamp=row["timestamp"],
                count=last_tick.get("count", 1) + 1,
                delta=delta,
                direction=direction(delta),
            )
        elif len(records) < limit:
            records.append(row)
            last_tick = row if tick else None
        else:
            last_tick = None
    return {
        "records": records,
        "sources": sorted(sources),
        "event_types": sorted(events),
    }


def bound(g, x):
    return max(g["min_degree"], min(g["max_degree"], x))


def move(g, dx, dh):
    for k, d in [("x", dx), ("h", dh)]:
        if (g["direction"] == "increase_only" and d < 0) or (
            g["direction"] == "decrease_only" and d > 0
        ):
            continue
        g[k] = bound(g, round(g[k] + d, 8))
    protect(g)


def reinforce(g, signal, habit, factor):
    if not signal or not factor:
        return
    locked = g.get("reinforcement", 1) * signal < 0
    amount = (
        signal
        * DIFFICULTY[g["difficulty"]]
        * factor
        / (1 + g["c"] / 20 if locked else 1)
    )
    amount = max(-10, min(10, amount))
    old = g["x"], g["h"]
    move(g, amount * 3, amount * 1.2 if habit else 0)
    if old == (g["x"], g["h"]):
        return
    if habit:
        g["c"] = max(0, min(100, g["c"] + abs(amount) * (-2 if locked else 1)))
        if not locked or not g["c"]:
            g["reinforcement"] = 1 if signal > 0 else -1
    g.update(trend=direction(amount), trend_velocity=amount)


def advance(g, timestamp):
    # 趋势按两小时衰减，长期回归时间常数为 24 小时。两项联立求解，避免轮询频率改变速度。
    hours = (timestamp - g["last_time_tick_at"]) / 3600000
    if hours <= 0:
        return
    g["last_time_tick_at"] = timestamp
    slow = math.exp(-hours / 24)
    fast = math.exp(-hours / 2)
    drift = (g["h"] - g["x"]) * (1 - slow) + g["trend_velocity"] * (slow - fast) / (
        1 / 2 - 1 / 24
    )
    g["trend_velocity"] *= fast
    old = g["x"]
    move(g, drift, 0)
    g["trend"] = direction(g["x"] - old)

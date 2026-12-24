"""只分享静态设定。即使源文件带身份和授权，也不会带入新对象。"""

import json

from . import fusion, growth, personas
from .validation import STAGES, Invalid, config, find

FIELDS = ("name", "body", "fixed_settings", "examples", "example_mode", "example_stage")
PARAMS = (
    "guide",
    "difficulty",
    "min_degree",
    "max_degree",
    "direction",
    "completion_threshold",
    "protection_enabled",
)


def portable(p):
    g = p["growth"]
    stage = next(k for k, v in STAGES.items() if v == fusion.level(g["x"]))
    return {
        **{k: p[k] for k in FIELDS},
        "stage": stage,
        "growth": {k: g[k] for k in PARAMS},
    }


def preview(raw):
    if not isinstance(raw, str) or len(raw.encode()) > 100000:
        raise Invalid("text", "请导入不超过 100,000 字节的 JSON 文件。")
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError) as exc:
        raise Invalid("text", "无法解析 JSON 文件。") from exc
    if not isinstance(data, dict) or not isinstance(data.get("growth", {}), dict):
        raise Invalid("text", "分享文件结构无效。")
    draft = config({k: data[k] for k in FIELDS if k in data}, [])
    draft["stage"] = data.get("stage")
    g = personas.initial_growth(draft["stage"])
    bounds = data.get("growth", {})
    lo = growth.number(bounds.get("min_degree", 1), "min_degree", 1, 100)
    hi = growth.number(bounds.get("max_degree", 100), "max_degree", lo, 100)
    start = max(lo, min(hi, g["x"]))
    warnings = (
        []
        if start == g["x"]
        else [
            f"代表档位超出养成范围，初始反差程度与习惯值均调整为 {growth.percent(start)}。"
        ]
    )
    g.update(x=start, h=start)
    growth.protect(g, reset=True)
    growth.configure(
        g, {k: data["growth"][k] for k in PARAMS if k in data.get("growth", {})}
    )
    return {
        "draft": draft,
        "growth": {k: g[k] for k in (*PARAMS, "x", "h")},
        "warnings": warnings,
    }


def export(p):
    raw = json.dumps(portable(p), ensure_ascii=False, separators=(",", ":"))
    preview(raw)
    return {"text": raw}


def create(state, data, bases, copy, *, models=()):
    if copy:
        p = find(state["personas"], data.get("persona_id"))
        source = preview(export(p)["text"])
        source["draft"]["model_id"] = p.get("model_id")
        base = p["base_persona_id"]
    else:
        source = preview(data.get("text"))
        base = data.get("base_persona_id")
    draft = dict(source["draft"], name=data.get("name"), base_persona_id=base)
    p = personas.save(state, draft, bases, True, models=models)
    start = source["growth"]["x"]
    g = p["growth"]
    g.update(x=start, h=start)
    g["initial"] = growth.progress(g)
    growth.protect(g, reset=True)
    growth.configure(p["growth"], source["growth"])
    growth.protect(p["growth"], reset=True)
    return p["id"]

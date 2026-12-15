"""场景只取平台、实例、消息类型、对象。群成员与会话标识不参与匹配。"""

KEYS = {
    "target": ("chat_type", "platform", "platform_instance_id", "target_id"),
    "platform": ("chat_type", "platform"),
    "all": ("chat_type",),
}


def targets(values):
    if not isinstance(values, list) or not all(isinstance(s, str) for s in values):
        raise ValueError("请逐行输入对象 ID。")
    result = list(dict.fromkeys(v.strip() for v in values if v.strip()))
    if not result or any(len(s) > 64 or not s.isprintable() for s in result):
        raise ValueError("每个对象 ID 须为 1 至 64 个可见字符。")
    return result


def key(scene, scope):
    return tuple(scene[k] for k in KEYS[scope])


def layers(rules, scene):
    index = {key(rule, rule["scope"]): rule for rule in rules}
    return [index.get(key(scene, scope)) for scope in KEYS]


def resolve(rules, scene):
    return next((r["persona_id"] for r in layers(rules, scene) if r), None)


def impact(known, before, after):
    scenes = {
        key(s, "target")
        for s in [*known, *before, *after]
        if s.get("scope", "target") == "target"
    }
    rows = []
    for values in sorted(scenes):
        scene = dict(zip(KEYS["target"], values, strict=True))
        old, new = resolve(before, scene), resolve(after, scene)
        rows.append(dict(scene, before=old, after=new, changed=old != new))
    return rows


def validate_scene(data, platforms):
    from .validation import Invalid, choice, string

    platform = string(data.get("platform"), "platform", required=True)
    platform_instance_id = string(
        data.get("platform_instance_id"), "platform_instance_id", required=True
    )
    if (
        sum(
            p["platform"] == platform
            and p["platform_instance_id"] == platform_instance_id
            for p in platforms
        )
        != 1
    ):
        raise Invalid("platform_instance_id", "未找到唯一平台实例，请重新选择。")
    return {
        "platform": platform,
        "platform_instance_id": platform_instance_id,
        "chat_type": choice(data.get("chat_type"), "chat_type", ("group", "private")),
        "target_id": targets([data.get("target_id")])[0],
    }


def query(state, scene):
    rows = [
        {
            "scope": scope,
            "persona_id": row["persona_id"] if row else None,
            "binding_id": row["id"] if row else None,
        }
        for scope, row in zip(KEYS, layers(state["bindings"], scene), strict=True)
    ]
    rows.append({"scope": "native", "persona_id": None, "binding_id": None})
    return {
        "persona_id": resolve(state["bindings"], scene)
        if state["settings"]["enabled"]
        else None,
        "layers": rows,
    }


def mutate(state, action, data, platforms):
    from uuid import uuid4

    from .validation import Invalid, choice, find, string

    rules = state["bindings"]
    if action == "binding.delete" or data.get("id"):
        rules.remove(find(rules, data.get("id")))
    if action == "binding.delete":
        return
    scope = choice(data.get("scope"), "scope", tuple(KEYS))
    chat_type = choice(data.get("chat_type"), "chat_type", ("private", "group"))
    persona = find(state["personas"], data.get("persona_id"), "persona_id")
    platform = platform_instance_id = ""
    ids = [""]
    if scope != "all":
        platform = string(data.get("platform"), "platform", required=True)
        if not any(p["platform"] == platform for p in platforms):
            raise Invalid("platform", "请选择可用平台。")
    if scope == "target":
        ids = targets(data.get("target_ids", [data.get("target_id")]))
        if data.get("id") and len(ids) != 1:
            raise Invalid("target_ids", "编辑时只能选择一个对象。")
        platform_instance_id = validate_scene(dict(data, target_id=ids[0]), platforms)[
            "platform_instance_id"
        ]
    occupied = {key(r, r["scope"]) for r in rules}
    for target in ids:
        rule = {
            "id": data.get("id") or uuid4().hex,
            "persona_id": persona["id"],
            "scope": scope,
            "chat_type": chat_type,
            "platform": platform,
            "platform_instance_id": platform_instance_id,
            "target_id": target,
            "label": string(data.get("label", ""), "label", 100),
        }
        if key(rule, scope) in occupied:
            raise Invalid(
                "target_ids",
                f"{target or platform or '全平台'} 已绑定，请编辑已有规则。",
            )
        rules.append(rule)


def describe(state):
    names = {p["id"]: p["name"] for p in state["personas"]}
    rules = state["bindings"]
    result = []
    for rule in rules:
        scope = rule["scope"]
        more = []
        less = []
        for other in rules:
            if len(KEYS[other["scope"]]) < len(KEYS[scope]):
                if key(rule, other["scope"]) == key(other, other["scope"]):
                    less.append(other)
            elif len(KEYS[other["scope"]]) > len(KEYS[scope]) and key(
                rule, scope
            ) == key(other, scope):
                more.append(other)
        less.sort(key=lambda r: len(KEYS[r["scope"]]), reverse=True)
        result.append(
            dict(
                rule,
                overrides="、".join(names[r["persona_id"]] for r in less) or "原生设置",
                overridden_by="、".join(
                    dict.fromkeys(names[r["persona_id"]] for r in more)
                ),
                unbind_fallback=names[less[0]["persona_id"]] if less else "原生设置",
            )
        )
    return result

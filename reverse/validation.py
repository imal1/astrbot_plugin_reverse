"""管理页、分享文件与指令统一在服务端校验。"""

STAGES = {
    "subtle": 10,
    "emerging": 30,
    "half_hidden": 50,
    "revealing": 70,
    "unmasked": 90,
    "full": 100,
}


class Invalid(ValueError):
    def __init__(self, field, message, code="validation_error"):
        super().__init__(message)
        self.field = field
        self.code = code


def string(value, field, limit=2000, required=False):
    if not isinstance(value, str) or any(0xD800 <= ord(c) <= 0xDFFF for c in value):
        raise Invalid(field, "请填写有效文本。")
    value = value.strip()
    if required and not value:
        raise Invalid(field, "请填写必填内容。")
    if len(value) > limit:
        raise Invalid(field, f"最多允许 {limit} 字。")
    return value


def choice(value, field, options):
    if value not in options or type(value) is not type(next(iter(options))):
        raise Invalid(field, "请选择有效选项。")
    return value


def plugin_admin_ids(settings, platform, instance):
    """None 表示沿用 AstrBot；空名单表示本机器人没有插件管理员。"""
    if settings.get("admin_scope", "astrbot") == "astrbot":
        return None
    return [
        row["user_id"]
        for row in settings.get("plugin_admins", [])
        if row["platform"] == platform and row["platform_instance_id"] == instance
    ]


def examples(items, limit=2000):
    if not isinstance(items, list):
        raise Invalid("examples", "请填写完整的问答对。")
    pairs = []
    count = 0
    for item in items:
        if not isinstance(item, dict):
            raise Invalid("examples", "请填写完整的问答对。")
        pair = {
            k: string(item.get(k), "examples", limit, True)
            for k in ("user", "assistant")
        }
        count += sum(map(len, pair.values()))
        if count > limit:
            raise Invalid("examples", f"问答内容合计最多 {limit} 字。")
        pairs.append(pair)
    return pairs


def missing_model(model, models):
    return model is not None and not any(item["id"] == model for item in models)


def config(draft, bases, prior=None, preview=False, *, models=()):
    if not isinstance(draft, dict):
        raise Invalid("draft", "缺少人格草稿。")
    data = {**(prior or {}), **draft}
    model = data.get("model_id")
    if model is not None:
        # AstrBot 用原始 ID 查找提供商，校验时不能把相近 ID 合并。
        string(model, "model_id", required=True)
        if missing_model(model, models):
            raise Invalid("model_id", "专用模型不可用，请重新选择或改用通用模型。")
    base = string(
        data.get("base_persona_id") if data.get("base_persona_id") is not None else "",
        "base_persona_id",
    )
    if (
        base
        and not preview
        and base != (prior or {}).get("base_persona_id")
        and not any(p["id"] == base for p in bases)
    ):
        raise Invalid("base_persona_id", "基础人格已失效，请重新选择。")
    return {
        "name": string(data.get("name", ""), "name", 24, not preview),
        "model_id": model,
        "body": string(data.get("body"), "body", required=True),
        "fixed_settings": string(data.get("fixed_settings", ""), "fixed_settings"),
        "base_persona_id": base or None,
        "examples": examples(data.get("examples", [])),
        "example_mode": choice(
            data.get("example_mode", "follow_persona"),
            "example_mode",
            (
                "follow_persona",
                "independent_stage",
                "base_only",
                "reverse_only",
                "disabled",
            ),
        ),
        "example_stage": choice(
            data.get("example_stage", "full"), "example_stage", tuple(STAGES)
        ),
    }


def find(items, identifier, field="id"):
    for item in items:
        if item["id"] == identifier:
            return item
    raise Invalid(field, "目标已不存在，请刷新后重试。")

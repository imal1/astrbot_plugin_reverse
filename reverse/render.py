"""正式融合与临时预览。预览无权读写正式缓存。"""

import asyncio
import hashlib
import json

from .fusion import blend, level, reusable, select_pairs
from .personas import now
from .validation import (
    STAGES,
    Invalid,
    choice,
    config,
    examples,
    find,
    missing_model,
    string,
)


def base_of(p, bases):
    return next((b for b in bases if b["id"] == p["base_persona_id"]), None)


def render(p, base, x, cache):
    mode = p["example_mode"]
    ratio = {
        "base_only": 0,
        "reverse_only": 100,
        "independent_stage": STAGES[p["example_stage"]],
    }.get(mode, x)
    if not p["base_persona_id"]:
        ratio = 100
    original = [dict(ex, source="base") for ex in base["examples"]] if base else []
    own = [dict(ex, source="reverse") for ex in p["examples"]]
    pairs = [] if mode == "disabled" else select_pairs(original, own, ratio)
    n = sum(pair["source"] == "base" for pair in pairs)
    body = cache.get("text") or p["body"]
    if p["fixed_settings"]:
        body = "始终遵守以下设定：\n" + p["fixed_settings"] + "\n\n" + body
    result = {
        "body": body,
        "examples": pairs,
        "base_count": n,
        "reverse_count": len(pairs) - n,
        "source": cache["source"],
    }
    if cache.get("last_error"):
        result["error"] = cache["last_error"]["message"]
    return result


def failure(base, model_id=None):
    if not base:
        return {"code": "missing_base", "message": "基础人格已失效，请重新选择。"}
    if model_id:
        return {
            "code": "model_error",
            "message": "专用模型合成失败，已暂停回复。请检查模型后重试。",
        }
    return {"code": "model_error", "message": "融合模型暂不可用，请检查模型后重试。"}


def fusion_model(host, state, p):
    return (
        p.get("model_id")
        or state["settings"]["fusion_model_id"]
        or host.default_model()
    )


async def preview(host, state, data, chat):
    bases = host.bases()
    p = config(data.get("draft"), bases, preview=True, models=host.providers())
    base = base_of(p, bases)
    stage = data.get("preview_stage") or data["draft"].get("stage", "full")
    x = STAGES[choice(stage, "preview_stage", tuple(STAGES))]
    if "value" in data and not data.get("preview_stage"):
        x = data["value"]
    level(x)
    if chat:
        question = string(data.get("user_message"), "user_message", 500, True)
        history = examples(data.get("messages", []), 100000)
    cache = {"source": "reverse"}
    if p["base_persona_id"] and not base:
        cache.update(last_error=failure(base))
    if base and x < 100:
        try:
            model = fusion_model(host, state, p)
            text = await blend(
                host.generate, model, base["body"], p["body"], p["fixed_settings"], x
            )
            cache.update(source="fusion", text=text)
        except Exception:  # noqa: BLE001 - 提供商异常不得回显
            if p["model_id"]:
                raise Invalid(
                    "model_id",
                    "专用模型合成失败，请检查模型后重试。",
                    "model_unavailable",
                ) from None
            cache.update(last_error=failure(base))
    result = render(p, base, x, cache)
    if chat:
        contexts = [
            {"role": k, "content": item[k]}
            for item in result["examples"] + history
            for k in ("user", "assistant")
        ]
        try:
            async with asyncio.timeout(45):
                result["reply"] = await host.generate(
                    p["model_id"] or host.default_model(),
                    result["body"],
                    question,
                    contexts,
                )
        except Exception:  # noqa: BLE001 - 提供商异常不得回显
            raise Invalid(
                "user_message",
                "试聊失败，请检查专用模型后重试。"
                if p["model_id"]
                else "试聊失败，请检查默认聊天模型后重试。",
                "model_unavailable",
            ) from None
    return result


def clear(db, p):
    p["cache_revision"] += 1
    db.execute("DELETE FROM fusion_cache WHERE persona_id=?", (p["id"],))


def signature(host, state, p, base):
    model = fusion_model(host, state, p)
    inputs = [
        p["id"],
        p["cache_revision"],
        state.get("generation"),
        model,
        base["id"],
        base["body"],
        p["body"],
        p["fixed_settings"],
    ]
    return model, hashlib.sha256(json.dumps(inputs).encode()).hexdigest()


def load_cache(db, pid, key):
    row = db.execute(
        "SELECT data FROM fusion_cache WHERE persona_id=?", (pid,)
    ).fetchone()
    cache = json.loads(row[0]) if row else {}
    return cache if cache.get("key") == key else {"key": key}


class Fusion:
    def __init__(self, service):
        self.service = service
        self.jobs = {}

    def inspect(self, state, db, p, base, *, models=None):
        result = {
            "status": "not_needed",
            "text": None,
            "source": "reverse",
            "last_error": None,
            "updated_at": None,
            "fused_x": None,
        }
        if p.get("model_id") and missing_model(
            p["model_id"],
            models if models is not None else self.service.host.providers(),
        ):
            return dict(
                result,
                status="failed",
                last_error={
                    "code": "missing_model",
                    "message": "专用模型已失效，已暂停回复。请重新选择或改用通用模型。",
                },
            )
        if not p["base_persona_id"]:
            return result
        if not base:
            return dict(result, status="failed", last_error=failure(base))
        x = p["growth"]["x"]
        if x == 100:
            return result
        _, key = signature(self.service.host, state, p, base)
        cache = load_cache(db, p["id"], key)
        result.update(cache)
        if result["text"]:
            result["source"] = "cache"
        if result["last_error"]:
            result["status"] = "degraded" if result["text"] else "failed"
        elif result["text"] and reusable(result["fused_x"], x):
            result["status"] = "ready"
        else:
            result["status"] = "refreshing"
        return result

    async def refresh(self, pid, force=False):
        service = self.service
        with service.store.transaction() as (state, db):
            if service.terminated or not state["settings"]["enabled"]:
                return
            p = find(state["personas"], pid)
            base = base_of(p, service.host.bases())
            cache = self.inspect(state, db, p, base)
            if (
                not base
                or cache["status"] == "not_needed"
                or (cache["last_error"] or {}).get("code") == "missing_model"
            ):
                return
            if not force and (
                cache["status"] == "ready" or cache.get("retry_at", 0) > now()
            ):
                return
            model, key = signature(service.host, state, p, base)
        job = (key, p["growth"]["x"], p["growth"]["progress_revision"])
        if job not in self.jobs:
            task = asyncio.create_task(self._generate(p, base, model, job))
            self.jobs[job] = task
            task.add_done_callback(lambda _: self.jobs.pop(job, None))
        return await asyncio.shield(self.jobs[job])

    async def _generate(self, p, base, model, job):
        key, x, revision = job
        service = self.service
        try:
            text = await blend(
                service.host.generate,
                model,
                base["body"],
                p["body"],
                p["fixed_settings"],
                x,
            )
        except Exception:  # noqa: BLE001 - 失败时允许回退，不暴露提供商消息
            text = None
        if service.terminated:
            return
        with service.store.transaction(write=True) as (state, db):
            current = next(
                (item for item in state["personas"] if item["id"] == p["id"]), None
            )
            if not current or not state["settings"]["enabled"]:
                return
            base = base_of(current, service.host.bases())
            if (
                not base
                or current["growth"]["progress_revision"] != revision
                or current["growth"]["x"] != x
                or signature(service.host, state, current, base)[1] != key
            ):
                return
            cache = load_cache(db, p["id"], key)
            if text:
                cache = {
                    "key": key,
                    "model": model,
                    "text": text,
                    "fused_x": x,
                    "updated_at": now(),
                }
            else:
                cache.update(
                    last_error=failure(base, p.get("model_id")), retry_at=now() + 60000
                )
            db.execute(
                "INSERT OR REPLACE INTO fusion_cache VALUES(?,?)",
                (p["id"], json.dumps(cache)),
            )
            return text

    async def retry(self):
        with self.service.store.transaction() as (state, db):
            if self.service.terminated or not state["settings"]["enabled"]:
                return
            ids = [
                pid
                for pid, data in db.execute("SELECT persona_id,data FROM fusion_cache")
                if 0 < json.loads(data).get("retry_at", 0) <= now()
            ]
        for pid in ids:
            if any(p["id"] == pid for p in self.service.store.read()["personas"]):
                await self.refresh(pid)

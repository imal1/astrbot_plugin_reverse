"""管理员请求与正式消息共用的反差服务。"""

import asyncio
import hashlib
import hmac
import json
import sqlite3
from copy import deepcopy
from functools import partial
from time import monotonic

from . import evaluate, growth, memory, personas, render, scenes, sharing
from .request import (
    MODEL_KEY,
    ModelUnavailable,
    fail_request,
    handle_request,
    scene_from,
)
from .storage import Store
from .validation import Invalid, find, missing_model, string


def initial_state():
    return {
        "version": 1,
        "personas": [],
        "bindings": [],
        "known_scenes": [],
        "settings": {
            "enabled": True,
            "command_enabled": True,
            "admin_scope": "astrbot",
            "plugin_admins": [],
            "notify_admin_on_error": False,
            "fusion_model_id": None,
            "eval_model_mode": "decision",
            "eval_model_id": None,
            "eval_every_turns": 5,
            "eval_idle_minutes": 10,
            "memory_linkage_enabled": False,
            "memory_source_id": None,
        },
    }


def failure(code, message, version=None, field=None):
    return {
        "ok": False,
        "version": version,
        "data": None,
        "error": {"code": code, "message": message, "field": field},
    }


class Reverse:
    def __init__(self, directory, host):
        self.host = host
        self.store = Store(directory, initial_state())
        with self.store.transaction(write=True) as (state, _):
            for key, value in initial_state()["settings"].items():
                state["settings"].setdefault(key, value)
            for p in state["personas"]:
                p.setdefault("model_id", None)
        self.terminated = False
        self.diagnostics = {}
        self.suggestions = {}
        self.pending = {}
        self.model_notices = set()
        self.fusion = render.Fusion(self)
        self.evaluation = evaluate.Evaluation(self)

    def decisions(self):
        return self.host.decisions() if hasattr(self.host, "decisions") else []

    async def maintain(self):
        while not self.terminated:
            await asyncio.sleep(60)
            try:
                self.evaluation.due(monotonic())
                self.evaluation.tick(personas.now())
                await self.fusion.retry()
                self.diagnose(None, "maintenance")
            except Exception:  # noqa: BLE001 - 后台维护需隔离宿主和存储异常
                self.diagnose("后台更新失败，将于下一轮重试。", "maintenance")

    def diagnose(self, message, category="request"):
        if message:
            self.diagnostics[category] = {"status": "error", "message": message}
        else:
            self.diagnostics.pop(category, None)

    def admin_diagnostics(self, state):
        # 仅在管理页标明出错的档案，管理员私信仍使用脱敏摘要。
        names = {("model", p["id"]): p["name"] for p in state["personas"]}
        return [
            dict(item, message=f"「{names[key]}」{item['message']}")
            if key in names
            else item
            for key, item in self.diagnostics.items()
        ]

    def authorized(self, username):
        admin = self.host.admin
        return (
            isinstance(username, str)
            and bool(username.strip())
            and not username.startswith("api_key:")
            and isinstance(admin, str)
            and hmac.compare_digest(username.encode(), admin.encode())
        )

    def summary(self, state, db):
        return {
            "personas": len(state["personas"]),
            "bindings": len(state["bindings"]),
            "records": db.execute("SELECT count(*) FROM growth_logs").fetchone()[0],
            "caches": db.execute("SELECT count(*) FROM fusion_cache").fetchone()[0],
        }

    def clear_preview(self, state, db):
        counts = self.summary(state, db)
        return dict(counts, impact_id=evaluate.digest([state["version"], counts]))

    def snapshot(self, state, db):
        meta = {
            "platforms": self.host.platforms(),
            "base_personas": self.host.bases(),
            "chat_models": self.host.providers(),
            "decision_models": self.decisions(),
            "memory_sources": [memory.detect(self.host)[0]],
        }
        items = []
        for p in state["personas"]:
            cache = self.fusion.inspect(
                state,
                db,
                p,
                render.base_of(p, meta["base_personas"]),
                models=meta["chat_models"],
            )
            cache.pop("text", None)
            reason = (
                cache["last_error"]["message"]
                if cache["last_error"] and p["growth"]["enabled"]
                else None
            )
            items.append(
                dict(
                    p,
                    fusion_cache=cache,
                    growth=dict(p["growth"], paused_reason=reason),
                )
            )
        return dict(
            state,
            settings={**initial_state()["settings"], **state["settings"]},
            personas=items,
            bindings=scenes.describe(state),
            host_meta=meta,
            diagnostics=self.admin_diagnostics(state),
            clear_summary=self.summary(state, db),
        )

    def mutate(self, state, db, action, data):
        if action == "data.clear_all":
            if (
                data.get("confirm_text") != "CLEAR_ALL"
                or data.get("impact_id") != self.clear_preview(state, db)["impact_id"]
            ):
                raise Invalid("confirm_text", "请检查影响范围并重新确认清除。")
            version = state["version"]
            state.clear()
            state.update(initial_state(), version=version)
            db.execute("DELETE FROM growth_logs")
            db.execute("DELETE FROM interactions")
            db.execute("DELETE FROM fusion_cache")
            db.execute("DELETE FROM idempotency_log")
            return None
        if action == "persona.delete":
            p = find(state["personas"], data.get("persona_id"))
            pid = p["id"]
            state["personas"].remove(p)
            state["bindings"] = [r for r in state["bindings"] if r["persona_id"] != pid]
            db.execute("DELETE FROM growth_logs WHERE persona_id=?", (pid,))
            db.execute("DELETE FROM interactions WHERE persona_id=?", (pid,))
            db.execute("DELETE FROM fusion_cache WHERE persona_id=?", (pid,))
            db.execute("DELETE FROM idempotency_log WHERE selected_id=?", (pid,))
            return None
        if action in ("persona.import", "persona.duplicate"):
            return sharing.create(
                state,
                data,
                self.host.bases(),
                action == "persona.duplicate",
                models=self.host.providers(),
            )
        if action == "memory.history_init_confirm":
            return memory.confirm(self, state, data)
        if action == "settings.update":
            evaluate.configure(self, state, data)
            return None
        if action in ("persona.create", "persona.update"):
            before = next(
                (
                    p["cache_revision"]
                    for p in state["personas"]
                    if p["id"] == data.get("id")
                ),
                None,
            )
            p = personas.save(
                state,
                data,
                self.host.bases(),
                action == "persona.create",
                models=self.host.providers(),
            )
            if before is not None and before != p["cache_revision"]:
                db.execute("DELETE FROM fusion_cache WHERE persona_id=?", (p["id"],))
            return p["id"]
        if action in ("growth.set_stage", "growth.update_config", "growth.reset"):
            p = find(state["personas"], data.get("persona_id"))
            if action == "growth.set_stage" and "draft" in data:
                if (
                    not isinstance(data["draft"], dict)
                    or data["draft"].get("id") != p["id"]
                ):
                    raise Invalid("draft", "人格不匹配。")
                self.mutate(state, db, "persona.update", data["draft"])
            if action != "growth.update_config":
                p["reset_generation"] = p.get("reset_generation", 0) + 1
            growth.edit(
                db,
                p,
                data,
                action,
                render.base_of(p, self.host.bases()),
                self.host.platforms(),
            )
            return p["id"]
        if action in ("fusion.clear", "fusion.rebuild"):
            items = state["personas"]
            if data.get("persona_id") is not None:
                items = [find(items, data["persona_id"])]
            if action == "fusion.clear":
                for item in items:
                    render.clear(db, item)
            return None
        if action in ("binding.upsert", "binding.delete"):
            scenes.mutate(state, action, data, self.host.platforms())
            state["eval_generation"] = state.get("eval_generation", 0) + 1
            return None
        raise Invalid("action", "未知操作。")

    def impact(self, state, db, data):
        action = data.get("action")
        payload = data.get("payload")
        if not isinstance(payload, dict):
            raise Invalid("payload", "请提供完整的操作参数。")
        changed = deepcopy(state)
        db.execute("SAVEPOINT preview")
        try:
            selected = self.mutate(changed, db, action, payload)
        finally:
            db.execute("ROLLBACK TO preview")
            db.execute("RELEASE preview")
        rows = scenes.impact(
            state["known_scenes"], state["bindings"], changed["bindings"]
        )
        pid = selected or payload.get("persona_id")
        rules = [r for r in state["bindings"] if r["persona_id"] == pid]
        if action in ("binding.upsert", "binding.delete"):
            before = {r["id"] for r in state["bindings"]}
            touched = [
                r
                for r in state["bindings"] + changed["bindings"]
                if r["id"] == payload.get("id") or r["id"] not in before
            ]
            rules = list({r["id"]: r for r in touched}.values())
        else:
            touched = rules
        rows = [row for row in rows if scenes.resolve(touched, row)]
        count = sum(r["scope"] == "target" for r in rules)
        details = {
            "scenes": rows,
            "targets": count,
            "rules": len(rules) - count,
            "records": db.execute(
                "SELECT count(*) FROM growth_logs WHERE persona_id=?", (pid,)
            ).fetchone()[0],
        }
        if action == "persona.delete":
            selected = pid
            growth = find(state["personas"], pid)["growth"]
            details["bulk_rules"] = [
                {
                    "scope": r["scope"],
                    "platform": r["platform"],
                    "chat_type": r["chat_type"],
                    "after": scenes.resolve(changed["bindings"], r),
                }
                for r in rules
                if r["scope"] != "target"
            ]
            details["progress"] = growth
        elif selected:
            growth = find(changed["personas"], selected)["growth"]
            details.update(
                progress=growth, completion_active=growth["completion_active"]
            )
        summary = {k: v for k, v in details.items() if k not in ("progress", "records")}
        # 普通配置依据最新进度重验范围，保护开关另由 growth.edit 校验进度版本。
        if selected and action != "growth.update_config":
            summary["progress"] = {
                k: growth[k] for k in ("x", "h", "c", "trend", "progress_revision")
            }
        if action == "persona.delete":
            summary["records"] = details["records"]
        details["impact_id"] = evaluate.digest(
            [
                state["version"],
                action,
                {k: v for k, v in payload.items() if k != "impact_id"},
                summary,
            ]
        )
        return details

    def write(self, request, action, data):
        request_id = string(request.get("request_id"), "request_id", 128, True)
        digest = hashlib.sha256(
            json.dumps([action, data], sort_keys=True, allow_nan=False).encode()
        ).hexdigest()
        with self.store.transaction(write=True) as (state, db):
            previous = db.execute(
                "SELECT digest,selected_id FROM idempotency_log WHERE request_id=?",
                (request_id,),
            ).fetchone()
            if previous:
                if previous[0] != digest:
                    raise Invalid(
                        "request_id",
                        "提交标识已使用，请重新操作。",
                        "duplicate_request",
                    )
                selected = previous[1]
            else:
                personas.check_revision(request.get("version"), state["version"])
                if action in (
                    "binding.upsert",
                    "binding.delete",
                    "growth.set_stage",
                    "growth.update_config",
                    "growth.reset",
                    "persona.delete",
                ) or ("impact_id" in data and action != "data.clear_all"):
                    preview = self.impact(
                        state, db, {"action": action, "payload": data}
                    )
                    if data.get("impact_id") != preview["impact_id"]:
                        raise Invalid(
                            "impact_id",
                            "影响范围有变化，请重新确认。",
                            "version_conflict",
                        )
                selected = self.mutate(state, db, action, data)
                state["version"] += 1
                db.execute(
                    "INSERT INTO idempotency_log VALUES(?,?,?)",
                    (request_id, digest, selected),
                )
                db.execute(
                    "DELETE FROM idempotency_log WHERE rowid NOT IN (SELECT rowid FROM idempotency_log ORDER BY rowid DESC LIMIT 200)"
                )
            snapshot = self.snapshot(state, db)
            if selected:
                snapshot["selected_id"] = selected
        return {
            "ok": True,
            "data": snapshot,
            "version": state["version"],
            "error": None,
            "idempotent_replay": bool(previous),
        }

    async def dispatch(self, username, request):
        if self.terminated:
            return failure("plugin_terminated", "插件已停用或正在重载。")
        if not self.authorized(username):
            return failure("forbidden", "仅限 Dashboard 管理员。")
        try:
            if not isinstance(request, dict) or not isinstance(
                request.get("payload", {}), dict
            ):
                raise Invalid("payload", "请求格式无效。")
            action = string(request.get("action"), "action", 80, True)
            data = request.get("payload", {})
            if action == "memory.history_init_preview":
                state = self.store.read()
                result = await memory.suggest(self, state, data)
                return {
                    "ok": True,
                    "data": result,
                    "version": state["version"],
                    "error": None,
                }
            if action in ("preview.inspect", "preview.chat"):
                state = self.store.read()
                result = await render.preview(
                    self.host, state, data, action == "preview.chat"
                )
                return {
                    "ok": True,
                    "data": result,
                    "version": state["version"],
                    "error": None,
                }
            if action not in (
                "snapshot",
                "impact",
                "binding.resolve",
                "fusion.inspect",
                "growth.logs",
                "persona.export",
                "persona.import_preview",
                "persona.delete_preview",
                "data.clear_preview",
                "memory.status",
            ):
                answer = self.write(request, action, data)
                self.evaluation.prune()
                if not answer["idempotent_replay"]:
                    self.suggestions.clear()
                    self.pending.clear()
                    if not answer["data"]["settings"]["memory_linkage_enabled"]:
                        self.diagnose(None, "memory")
                    if action == "persona.delete":
                        self.diagnose(None, ("evaluation", data["persona_id"]))
                        self.diagnose(None, ("model", data["persona_id"]))
                    if action == "persona.update" or (
                        action == "growth.set_stage" and "draft" in data
                    ):
                        self.diagnose(None, ("model", answer["data"]["selected_id"]))
                    answer["data"]["diagnostics"] = self.admin_diagnostics(
                        answer["data"]
                    )
                if action == "data.clear_all" and not answer["idempotent_replay"]:
                    self.evaluation.last.clear()
                    self.diagnostics.clear()
                    answer["data"]["diagnostics"] = []
                if action == "fusion.rebuild" and not answer["idempotent_replay"]:
                    for p in answer["data"]["personas"]:
                        if data.get("persona_id") in (None, p["id"]):
                            await self.fusion.refresh(p["id"], True)
                    return await self.dispatch(username, {"action": "snapshot"})
                return answer
            with self.store.transaction() as (state, db):
                if action == "snapshot":
                    result = self.snapshot(state, db)
                elif action == "memory.status":
                    result = [memory.detect(self.host)[0]]
                elif action == "persona.export":
                    result = sharing.export(
                        find(state["personas"], data.get("persona_id"))
                    )
                elif action == "persona.import_preview":
                    result = sharing.preview(data.get("text"))
                elif action == "persona.delete_preview":
                    result = self.impact(
                        state, db, {"action": "persona.delete", "payload": data}
                    )
                elif action == "data.clear_preview":
                    result = self.clear_preview(state, db)
                elif action == "growth.logs":
                    result = growth.logs(
                        db, find(state["personas"], data.get("persona_id")), data
                    )
                elif action == "fusion.inspect":
                    p = find(state["personas"], data.get("persona_id"))
                    result = self.fusion.inspect(
                        state, db, p, render.base_of(p, self.host.bases())
                    )
                elif action == "binding.resolve":
                    result = scenes.query(
                        state, scenes.validate_scene(data, self.host.platforms())
                    )
                else:
                    result = self.impact(state, db, data)
            return {
                "ok": True,
                "data": result,
                "version": state["version"],
                "error": None,
            }
        except Invalid as error:
            return failure(
                error.code, str(error), self.store.read()["version"], error.field
            )
        except (TypeError, ValueError, OverflowError, RecursionError):
            return failure(
                "validation_error", "输入格式或数值无效。", self.store.read()["version"]
            )
        except sqlite3.Error:
            return failure("internal_error", "无法访问反差数据，请检查插件目录后重试。")

    async def notify(self, event, message):
        if self.terminated or not hasattr(self.host, "notify_admins"):
            return
        settings = self.store.read()["settings"]
        if settings.get("notify_admin_on_error", False):
            await self.host.notify_admins(
                event.get_platform_id(),
                message,
                getattr(event, "unified_msg_origin", None),
                settings,
            )

    def bound_persona(self, state, scene, event, *, select=False):
        p = None
        if state["settings"]["enabled"]:
            pid = scenes.resolve(state["bindings"], scene)
            if pid:
                p = find(state["personas"], pid)
        model = p and p.get("model_id")
        choice = (p["id"], model) if model else None
        if select and model:
            event.set_extra(MODEL_KEY, choice)
        if model and missing_model(model, self.host.providers()):
            raise ModelUnavailable
        if select and model:
            self.host.pin_model(event, model)
        # 排队、融合或解析原生人格期间，绑定和专用模型都可能发生变化。
        if event.get_extra(MODEL_KEY) != choice:
            # 绑定或模型已更换，只提示本轮中断，不能把旧请求故障记到新配置上。
            if event.get_extra(MODEL_KEY):
                event.set_extra(MODEL_KEY, None)
            raise ModelUnavailable
        if model and event.get_extra("selected_provider") != model:
            raise ModelUnavailable
        return p

    def chat_scene(self, event):
        if not self.terminated and not event.get_extra(
            "astrbot_plugin_reverse.command"
        ):
            return scene_from(event)

    async def select_model(self, event):
        scene = self.chat_scene(event)
        if not scene:
            return
        try:
            p = self.bound_persona(self.store.read(), scene, event, select=True)
            if p and p.get("model_id") and (pipeline := asyncio.current_task()):
                pipeline.add_done_callback(partial(self.check_queued_model, event))
        except Exception:  # noqa: BLE001 - 选模失败不能放行到默认提供商
            await fail_request(
                event, self.diagnose, partial(self.notify, event), model=True
            )

    def check_queued_model(self, event, pipeline):
        # AstrBot 4.30.4 每条消息一个任务。排队后选模失败会跳过请求和结束钩子。
        if (
            self.terminated
            or pipeline.cancelled()
            or event.get_extra("_llm_error_code")
            not in ("providerNotFound", "invalidProviderType", "blockedProvider")
        ):
            return
        job = asyncio.create_task(self.finish_model(event, "error", None))
        self.model_notices.add(job)
        job.add_done_callback(self.model_notices.discard)

    async def finish_model(self, event, reason, resp):
        selected = event.get_extra(MODEL_KEY)
        if not selected:
            return
        if reason == "error" and resp is not None and resp.role == "err":
            resp.completion_text = "本轮请求失败。"
        # 只处理当前档案、当前模型的结果，防止旧请求改写新模型的诊断。
        category = ("model", selected[0])
        if reason != "error" and category not in self.diagnostics:
            return
        if not any(
            (p["id"], p.get("model_id")) == selected
            for p in self.store.read()["personas"]
        ):
            return
        if reason == "completed":
            self.diagnose(None, category)
        if reason != "error":
            return
        event.set_extra(evaluate.KEY, None)
        await fail_request(
            event, self.diagnose, partial(self.notify, event), model=True
        )

    async def apply(self, event, req):
        # 宿主可能为同一事件多次构造请求，不能沿用上一次的评估资格。
        if event.get_extra(evaluate.KEY):
            event.set_extra(evaluate.KEY, None)
        scene = self.chat_scene(event)
        if not scene:
            return

        notify = partial(self.notify, event)
        try:
            with self.store.transaction(write=True) as (state, _):
                p = self.bound_persona(state, scene, event)
                if state["settings"]["enabled"] and scene not in state["known_scenes"]:
                    state["known_scenes"].append(scene)
                if not p:
                    return
            await self.fusion.refresh(p["id"])
        except ModelUnavailable:
            await fail_request(event, self.diagnose, notify, model=True)
            return
        except Exception:  # noqa: BLE001 - 绑定查询与融合刷新异常必须阻止原生请求继续
            await fail_request(event, self.diagnose, notify)
            return

        tag_args = None

        def current():
            nonlocal tag_args
            if self.terminated:
                return None
            with self.store.transaction() as (latest, db):
                p = self.bound_persona(latest, scene, event)
                if not p:
                    return None
                base = render.base_of(p, self.host.bases())
                cache = self.fusion.inspect(latest, db, p, base)
                # 融合等待期间若更换正文，旧任务会丢弃结果和错误。不能直接发送新原文。
                if (
                    p.get("model_id")
                    and base
                    and cache["status"] not in ("ready", "not_needed")
                ):
                    raise ModelUnavailable
                output = render.render(p, base, p["growth"]["x"], cache)
                pairs = [(ex["user"], ex["assistant"]) for ex in output["examples"]]
            if not cache["last_error"]:
                tag_args = (latest, p, scene, base)
            return output["body"], pairs

        applied = await handle_request(
            self.host.context.persona_manager,
            event,
            req,
            "",
            [],
            self.diagnose,
            current,
            notify,
        )
        if applied:
            if event.get_extra(MODEL_KEY):
                req.model = None
            self.diagnose(None)
            if tag_args is not None:
                self.evaluation.tag(event, *tag_args)

"""管理员请求与正式消息共用的反差服务。"""

import asyncio
import hashlib
import hmac
import json
import sqlite3
from copy import deepcopy

from . import personas, render, scenes
from .storage import Store
from .validation import Invalid, find, string


def initial_state():
    return {
        "version": 1,
        "personas": [],
        "bindings": [],
        "known_scenes": [],
        "settings": {
            "enabled": True,
            "command_enabled": True,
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
        self.terminated = False
        self.diagnostics = []
        self.fusion = render.Fusion(self)

    async def maintain(self):
        while not self.terminated:
            await asyncio.sleep(60)
            try:
                await self.fusion.retry()
            except Exception:  # noqa: BLE001 - 后台维护需隔离宿主和存储异常
                self.diagnose("后台更新失败，将于下一轮重试。")

    def diagnose(self, message):
        entry = {"status": "error", "message": message}
        if entry not in self.diagnostics:
            self.diagnostics.append(entry)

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

    def snapshot(self, state, db):
        meta = {
            "platforms": self.host.platforms(),
            "base_personas": self.host.bases(),
            "chat_models": self.host.providers(),
            "decision_models": [],
            "memory_sources": [],
        }
        items = []
        for p in state["personas"]:
            cache = self.fusion.inspect(
                state, db, p, render.base_of(p, meta["base_personas"])
            )
            cache.pop("text", None)
            items.append(dict(p, fusion_cache=cache))
        return dict(
            state,
            personas=items,
            bindings=scenes.describe(state),
            host_meta=meta,
            diagnostics=self.diagnostics.copy(),
            clear_summary=self.summary(state, db),
        )

    def mutate(self, state, db, action, data):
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
                state, data, self.host.bases(), action == "persona.create"
            )
            if before is not None and before != p["cache_revision"]:
                db.execute("DELETE FROM fusion_cache WHERE persona_id=?", (p["id"],))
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
        if selected:
            growth = find(changed["personas"], selected)["growth"]
            details.update(
                progress=growth, completion_active=growth["completion_active"]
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
            ):
                answer = self.write(request, action, data)
                if action == "fusion.rebuild" and not answer["idempotent_replay"]:
                    for p in answer["data"]["personas"]:
                        if data.get("persona_id") in (None, p["id"]):
                            await self.fusion.refresh(p["id"], True)
                    return await self.dispatch(username, {"action": "snapshot"})
                return answer
            with self.store.transaction() as (state, db):
                if action == "snapshot":
                    result = self.snapshot(state, db)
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

    async def apply(self, event, req):
        from .request import handle_request, scene_from

        scene = scene_from(event)
        if self.terminated or not scene:
            return
        with self.store.transaction(write=True) as (state, _):
            if not state["settings"]["enabled"]:
                return
            if scene not in state["known_scenes"]:
                state["known_scenes"].append(scene)
            pid = scenes.resolve(state["bindings"], scene)
            if not pid:
                return
        await self.fusion.refresh(pid)
        with self.store.transaction() as (state, db):
            if (
                self.terminated
                or not state["settings"]["enabled"]
                or scenes.resolve(state["bindings"], scene) != pid
            ):
                return
            p = find(state["personas"], pid)
            base = render.base_of(p, self.host.bases())
            cache = self.fusion.inspect(state, db, p, base)
            output = render.render(p, base, p["growth"]["x"], cache)
        pairs = [(ex["user"], ex["assistant"]) for ex in output["examples"]]

        def current():
            if self.terminated:
                return False
            latest = self.store.read()
            if (
                not latest["settings"]["enabled"]
                or scenes.resolve(latest["bindings"], scene) != pid
            ):
                return False
            active = find(latest["personas"], pid)
            return (
                active["content_revision"] == p["content_revision"]
                and active["cache_revision"] == p["cache_revision"]
                and render.base_of(active, self.host.bases()) == base
            )

        await handle_request(
            self.host.context.persona_manager,
            event,
            req,
            output["body"],
            pairs,
            self.diagnose,
            current,
        )

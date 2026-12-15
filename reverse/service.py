"""管理员请求与正式消息共用的反差服务。"""

import hashlib
import hmac
import json
import sqlite3
from copy import deepcopy

from . import personas, scenes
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
            cache = {
                "status": "not_needed",
                "source": "reverse",
                "last_error": None,
                "updated_at": None,
                "fused_x": None,
            }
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
            p = personas.save(
                state, data, self.host.bases(), action == "persona.create"
            )
            return p["id"]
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
            if action not in ("snapshot", "impact", "binding.resolve"):
                return self.write(request, action, data)
            with self.store.transaction() as (state, db):
                if action == "snapshot":
                    result = self.snapshot(state, db)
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
            p = find(state["personas"], pid)
        pairs = [(ex["user"], ex["assistant"]) for ex in p["examples"]]
        await handle_request(
            self.host.context.persona_manager,
            event,
            req,
            p["body"],
            pairs,
            self.diagnose,
        )

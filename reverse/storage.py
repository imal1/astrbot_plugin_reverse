"""插件独占的 SQLite 数据库。外部调用一律在事务之外等待。"""

import json
import sqlite3
from contextlib import closing, contextmanager


class Store:
    def __init__(self, directory, initial):
        self.path = directory / "reverse.sqlite3"
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY, data TEXT NOT NULL)"
            )
            db.executescript("""
                CREATE TABLE IF NOT EXISTS idempotency_log(request_id TEXT PRIMARY KEY, digest TEXT, selected_id TEXT);
                CREATE TABLE IF NOT EXISTS fusion_cache(persona_id TEXT PRIMARY KEY, data TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS growth_logs(persona_id TEXT, data TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS logs_by_persona ON growth_logs(persona_id);
                CREATE TABLE IF NOT EXISTS interactions(event_hash TEXT PRIMARY KEY, persona_id TEXT);
            """)
            db.execute(
                "INSERT OR IGNORE INTO state VALUES(1, ?)", (json.dumps(initial),)
            )

    @contextmanager
    def transaction(self, write=False):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            raw = db.execute("SELECT data FROM state WHERE id=1").fetchone()[0]
            state = json.loads(raw)
            yield state, db
            if write:
                updated = json.dumps(state, ensure_ascii=False, allow_nan=False)
                if updated != raw:
                    db.execute("UPDATE state SET data=? WHERE id=1", (updated,))

    def read(self):
        with self.transaction() as (state, _):
            return state

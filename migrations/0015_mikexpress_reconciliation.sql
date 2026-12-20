-- A private imported courier snapshot only; no order or stock changes.
CREATE TABLE IF NOT EXISTS mikexpress_snapshot (
  id INTEGER PRIMARY KEY CHECK(id=1),
  rows_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
  imported_at INTEGER NOT NULL,
  last_change_id TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO mikexpress_snapshot(id,rows_json,revision,imported_at) VALUES(1,'[]',0,0);

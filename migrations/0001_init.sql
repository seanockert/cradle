CREATE TABLE projects (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  repos TEXT NOT NULL DEFAULT '', -- git repo names, comma-joined, lowercase. One project per repo
  seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects(key),
  num INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'backlog'
    CHECK (status IN ('backlog', 'todo', 'doing', 'done', 'cancelled')),
  assignee TEXT,
  branch TEXT NOT NULL,
  parent TEXT REFERENCES tickets(id),
  pr TEXT,
  body TEXT NOT NULL DEFAULT '',
  labels TEXT NOT NULL DEFAULT '', -- comma-joined, lowercase, e.g. 'bug,ui'
  created TEXT NOT NULL DEFAULT (datetime('now')),
  updated TEXT NOT NULL DEFAULT (datetime('now')),
  rev INTEGER NOT NULL DEFAULT 0, -- row version, see tickets_rev
  UNIQUE (project, num)
);
CREATE INDEX tickets_status ON tickets(status);
CREATE INDEX tickets_parent ON tickets(parent);

-- Each update must set rev = rev + 1. A save that read an old row sets the wrong rev,
-- so the trigger aborts its whole batch and the save reads the row again.
CREATE TRIGGER tickets_rev BEFORE UPDATE ON tickets WHEN NEW.rev IS NOT OLD.rev + 1
BEGIN
  SELECT RAISE(ABORT, 'cradle: stale rev');
END;

CREATE TABLE deps (
  ticket TEXT NOT NULL REFERENCES tickets(id),
  blocked_by TEXT NOT NULL REFERENCES tickets(id),
  PRIMARY KEY (ticket, blocked_by)
) WITHOUT ROWID;

CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  ticket TEXT NOT NULL REFERENCES tickets(id),
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  author TEXT, -- user name. NULL: the shared TOKEN, or the system (webhook, cron)
  text TEXT NOT NULL
);
CREATE INDEX notes_ticket ON notes(ticket);

-- Usage log. source mcp|api: tool call (detail = error, warning or feedback). source status: tool = who, detail = 'old>new'.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL,
  tool TEXT NOT NULL,
  ticket TEXT,
  ok INTEGER NOT NULL DEFAULT 1,
  detail TEXT,
  author TEXT -- user name. NULL: the shared TOKEN, or the system
);
CREATE INDEX events_ts ON events(ts);

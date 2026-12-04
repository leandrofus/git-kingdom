-- 001_init.sql: Initial schema for Git Kingdoms (SQLite)

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    github_id INTEGER NOT NULL UNIQUE,
    login TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    access_token_enc BLOB NOT NULL,
    include_private INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS kingdoms (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    realm_name TEXT NOT NULL,
    motto TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    seed INTEGER NOT NULL,
    era INTEGER NOT NULL DEFAULT 1,
    privacy_mode INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT NOT NULL,
    next_sync_available_at TEXT NOT NULL,
    latest_state_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_kingdoms_username ON kingdoms(username);

CREATE TABLE IF NOT EXISTS kingdom_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kingdom_id TEXT NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
    era INTEGER NOT NULL,
    synced_at TEXT NOT NULL,
    total_repos INTEGER NOT NULL DEFAULT 0,
    active_repos INTEGER NOT NULL DEFAULT 0,
    total_stars INTEGER NOT NULL DEFAULT 0,
    weather TEXT NOT NULL DEFAULT 'clear',
    state_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_snapshots_kingdom_synced
    ON kingdom_snapshots(kingdom_id, synced_at DESC);

CREATE TABLE IF NOT EXISTS chronicle_events (
    id TEXT PRIMARY KEY,
    kingdom_id TEXT NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
    tkey TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 1,
    occurred_at TEXT NOT NULL,
    settlement_id TEXT NOT NULL DEFAULT '',
    x INTEGER NOT NULL DEFAULT 0,
    y INTEGER NOT NULL DEFAULT 0,
    params_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_chronicle_kingdom_occurred
    ON chronicle_events(kingdom_id, occurred_at DESC);

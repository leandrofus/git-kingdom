-- name: UpsertUser :one
INSERT INTO users (github_id, login, name, avatar_url, access_token_enc, include_private, updated_at)
VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(github_id) DO UPDATE SET
    login = excluded.login,
    name = excluded.name,
    avatar_url = excluded.avatar_url,
    access_token_enc = excluded.access_token_enc,
    include_private = excluded.include_private,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
RETURNING *;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = ? LIMIT 1;

-- name: GetUserByLogin :one
SELECT * FROM users WHERE lower(login) = lower(?) LIMIT 1;

-- name: CreateSession :exec
INSERT INTO sessions (id, user_id, expires_at)
VALUES (?, ?, ?);

-- name: GetSessionWithUser :one
SELECT
    s.id AS session_id,
    s.expires_at AS session_expires_at,
    u.id,
    u.github_id,
    u.login,
    u.name,
    u.avatar_url,
    u.access_token_enc,
    u.include_private
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.id = ?
LIMIT 1;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE id = ?;

-- name: DeleteExpiredSessions :exec
DELETE FROM sessions WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- name: UpsertKingdom :one
INSERT INTO kingdoms (
    id, username, user_id, realm_name, motto, avatar_url,
    seed, era, privacy_mode, last_synced_at, next_sync_available_at,
    latest_state_json, raw_snapshot_json, updated_at
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(username) DO UPDATE SET
    user_id = COALESCE(excluded.user_id, kingdoms.user_id),
    realm_name = excluded.realm_name,
    motto = excluded.motto,
    avatar_url = excluded.avatar_url,
    era = excluded.era,
    privacy_mode = excluded.privacy_mode,
    last_synced_at = excluded.last_synced_at,
    next_sync_available_at = excluded.next_sync_available_at,
    latest_state_json = excluded.latest_state_json,
    raw_snapshot_json = excluded.raw_snapshot_json,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
RETURNING *;

-- name: GetKingdomByUsername :one
SELECT * FROM kingdoms WHERE lower(username) = lower(?) LIMIT 1;

-- name: InsertKingdomSnapshot :one
INSERT INTO kingdom_snapshots (
    kingdom_id, era, synced_at, total_repos, active_repos, total_stars, weather, state_json
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
RETURNING *;

-- name: ListKingdomSnapshots :many
SELECT id, kingdom_id, era, synced_at, total_repos, active_repos, total_stars, weather
FROM kingdom_snapshots
WHERE kingdom_id = ?
ORDER BY synced_at DESC
LIMIT ?;

-- name: InsertChronicleEvent :exec
INSERT OR IGNORE INTO chronicle_events (
    id, kingdom_id, tkey, priority, occurred_at, settlement_id, x, y, params_json
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: ListChronicleEvents :many
SELECT * FROM chronicle_events
WHERE kingdom_id = ?
ORDER BY occurred_at DESC, priority DESC
LIMIT ?;

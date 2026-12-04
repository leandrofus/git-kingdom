-- 002_raw_snapshot.sql: Store raw GitHub snapshot JSON so historical year time-travel requires zero extra GitHub API calls

ALTER TABLE kingdoms ADD COLUMN raw_snapshot_json TEXT NOT NULL DEFAULT '';

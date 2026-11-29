-- Paper teams (H-29; Cas asked for paper mode 2026-11-29). A paper team answers on a sheet: the
-- host adds it in the lobby and marks its answers in the console. It has no phone, so its
-- token_hash stays NULL. Every other column means what it means for a phone team.

ALTER TABLE teams ADD COLUMN paper INTEGER NOT NULL DEFAULT 0;   -- 1: answers on paper, marked by the host

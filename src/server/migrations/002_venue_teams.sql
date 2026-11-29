-- Returning teams and hall of fame (S-23, H-21; Cas agreed the new table 2026-11-29).
-- A venue team is one team across nights. Each night's `teams` row points at it. A phone keeps
-- a team key after joining (only its SHA-256 is stored here), so next week it can join as the
-- same team. Merging a duplicate points every night at the kept team and leaves the merged row
-- as an alias (merged_into), so its phone key still finds the team.

CREATE TABLE venue_teams (
  id           TEXT PRIMARY KEY,           -- "v-" + 10 chars
  name         TEXT NOT NULL,              -- the name it last played under, or the host's rename
  name_key     TEXT NOT NULL,              -- as teams.name_key; not unique (two teams may share a name over the years)
  key_hash     TEXT,                       -- SHA-256 of the team key the phone keeps; NULL for teams from before keys
  created_at   INTEGER NOT NULL,
  retired_at   INTEGER,                    -- retired in Venue settings: not offered to phones or matched in the lobby
  merged_into  TEXT REFERENCES venue_teams(id) DEFERRABLE INITIALLY DEFERRED  -- set when merged into another team
);
CREATE INDEX venue_teams_key ON venue_teams(key_hash);
CREATE INDEX venue_teams_name ON venue_teams(name_key);

ALTER TABLE teams ADD COLUMN venue_team_id TEXT REFERENCES venue_teams(id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX teams_venue_team ON teams(venue_team_id);

-- Nights saved before this change: one venue team per team name that reached Quiz End, so the
-- hall of fame starts with the history that is already there. Teams of the open night (if any)
-- get theirs at Quiz End.
INSERT INTO venue_teams (id, name, name_key, key_hash, created_at)
  SELECT 'v-' || lower(hex(randomblob(5))),
         (SELECT t2.name FROM teams t2 JOIN results r2 ON r2.team_id = t2.id
            WHERE t2.name_key = t.name_key ORDER BY t2.joined_at DESC LIMIT 1),
         t.name_key, NULL, MIN(t.joined_at)
  FROM teams t JOIN results r ON r.team_id = t.id
  GROUP BY t.name_key;
UPDATE teams SET venue_team_id = (SELECT v.id FROM venue_teams v WHERE v.name_key = teams.name_key)
  WHERE id IN (SELECT team_id FROM results);

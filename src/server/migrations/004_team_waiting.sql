-- Host approval (H-37; Cas asked for it 2026-11-29). With the venue setting `joinApproval` on, a
-- team that joins by phone waits in the lobby until the host lets it in (team.accept) or turns it
-- away (team.decline, which removes it like team.remove). A waiting team has a phone and a token,
-- so a reload or a reconnect finds it still waiting and never asks again. It does not count as a
-- team tonight: not on the display, not in the team count, never in a round. Teams still waiting
-- at Quiz Start are turned away.

ALTER TABLE teams ADD COLUMN waiting INTEGER NOT NULL DEFAULT 0;   -- 1: joined, waiting for the host to let it in

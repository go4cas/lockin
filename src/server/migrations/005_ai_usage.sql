-- AI help: what the AI calls cost (docs/NOTES.md "AI features: agreed plan", Cas 2026-11-30).
-- One row per calendar month (UTC, "YYYY-MM") and feature. Every reply from the AI provider
-- reports its token counts; Lock-In adds them up here with its own cost estimate, so Venue
-- settings can show a running total and stop AI calls once the monthly cap is reached. It is an
-- estimate: the provider's own bill is the real figure. A table, not a file, because nights
-- write it while they run.

CREATE TABLE ai_usage (
  month          TEXT NOT NULL,              -- "2026-11" (UTC)
  feature        TEXT NOT NULL,              -- "brewmaster" | "bouncer" | "ref" | "regular" | "test" (the key test)
  calls          INTEGER NOT NULL DEFAULT 0, -- replies received (failed calls that were not billed are not counted)
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0, -- includes the model's thinking, which is billed as output
  cached_tokens  INTEGER NOT NULL DEFAULT 0, -- input tokens the provider served from its cache (billed lower)
  web_searches   INTEGER NOT NULL DEFAULT 0,
  cost_micros    INTEGER NOT NULL DEFAULT 0, -- estimated cost in millionths of a US dollar
  PRIMARY KEY (month, feature)
);

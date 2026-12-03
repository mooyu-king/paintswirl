CREATE TABLE IF NOT EXISTS daily_scores (
  day TEXT NOT NULL,
  participant TEXT NOT NULL,
  label TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 3000),
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (day, participant)
);

CREATE INDEX IF NOT EXISTS daily_scores_standings
  ON daily_scores (day, score DESC, completed_at, participant);

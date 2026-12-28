-- One job per immutable check-in, even when several people report it.
CREATE TABLE review_moderation (
  checkin TEXT PRIMARY KEY REFERENCES checkins(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','kept','hidden','manual')),
  reason TEXT,
  refresh_cache INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX review_moderation_due ON review_moderation(status,available_at);
INSERT OR IGNORE INTO review_moderation(checkin,updated_at)
  SELECT checkin,MIN(created_at) FROM community_reports GROUP BY checkin;

-- Do not delete originals, the owner keeps their own private journal.
CREATE VIEW published_checkins AS
SELECT c.* FROM checkins c
WHERE NOT EXISTS (SELECT 1 FROM review_moderation m WHERE m.checkin=c.id AND m.status='hidden');
CREATE VIEW withheld_photos AS
SELECT DISTINCT p.value AS path FROM review_moderation m
JOIN checkins c ON c.id=m.checkin, json_each(c.photo_urls_json) p
WHERE m.status='hidden';

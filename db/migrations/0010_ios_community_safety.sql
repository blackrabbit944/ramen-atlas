CREATE TABLE IF NOT EXISTS community_blocks (
  viewer TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(viewer,author), CHECK(viewer<>author)
);
CREATE TABLE IF NOT EXISTS community_reports (
  reporter TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checkin TEXT NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(reporter,checkin)
);
CREATE TABLE IF NOT EXISTS removed_media (object_key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS apple_logins (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);

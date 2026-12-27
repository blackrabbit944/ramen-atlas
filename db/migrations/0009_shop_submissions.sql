CREATE TABLE shop_submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  name_hint TEXT NOT NULL DEFAULT '',
  address_hint TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  photo_keys TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(photo_keys)),
  language TEXT NOT NULL DEFAULT 'ja',
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','researching','accepted','duplicate','needs_info','not_found','failed')),
  reason_code TEXT NOT NULL DEFAULT '',
  result_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(result_json)),
  shop_id TEXT REFERENCES shops(id),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  lease_until INTEGER,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, request_id)
);
CREATE INDEX submissions_user_created ON shop_submissions(user_id, created_at DESC);
CREATE INDEX submissions_pending ON shop_submissions(status, next_attempt_at, created_at);
CREATE TABLE submission_daily_usage (day TEXT PRIMARY KEY, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE shop_identities (identity_key TEXT PRIMARY KEY, shop_id TEXT NOT NULL UNIQUE REFERENCES shops(id));
ALTER TABLE shops ADD COLUMN editorial_photo_json TEXT NOT NULL DEFAULT 'null' CHECK(json_valid(editorial_photo_json));
ALTER TABLE shops ADD COLUMN price_known INTEGER NOT NULL DEFAULT 1 CHECK(price_known IN (0,1));

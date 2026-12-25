CREATE TABLE wants (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, shop_id)
);
CREATE INDEX wants_user_created ON wants(user_id, created_at DESC);
CREATE INDEX checkins_shop_user_latest ON checkins(shop_id, user_id, created_at DESC, id DESC);

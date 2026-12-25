CREATE TABLE shop_resources (
  shop_id TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  long_ja TEXT NOT NULL DEFAULT '',
  long_zh TEXT NOT NULL DEFAULT '',
  long_zh_tw TEXT NOT NULL DEFAULT '',
  long_ko TEXT NOT NULL DEFAULT '',
  long_en TEXT NOT NULL DEFAULT '',
  official_url TEXT NOT NULL DEFAULT '',
  michelin_url TEXT NOT NULL DEFAULT '',
  youtube_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(youtube_json))
);

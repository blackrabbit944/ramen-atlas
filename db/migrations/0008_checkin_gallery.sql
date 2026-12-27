ALTER TABLE checkins ADD COLUMN photo_urls_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(photo_urls_json));
UPDATE checkins SET photo_urls_json=json_array(photo_url) WHERE photo_url IS NOT NULL;
CREATE INDEX wants_shop ON wants(shop_id);

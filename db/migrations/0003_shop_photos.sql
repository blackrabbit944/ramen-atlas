ALTER TABLE shops ADD COLUMN photo_url TEXT;
CREATE INDEX checkins_shop_photo ON checkins(shop_id, created_at DESC, id DESC) WHERE photo_url IS NOT NULL;

ALTER TABLE shops ADD COLUMN tier TEXT NOT NULL DEFAULT 'none' CHECK(tier IN ('none','star','bib_gourmand'));
ALTER TABLE shops ADD COLUMN michelin_years TEXT NOT NULL DEFAULT '{"star":[],"bib_gourmand":[]}' CHECK(json_valid(michelin_years));
ALTER TABLE shops ADD COLUMN history_status TEXT NOT NULL DEFAULT '' CHECK(history_status IN ('','closed','relocated','uncertain'));
CREATE INDEX shops_tier ON shops(tier);

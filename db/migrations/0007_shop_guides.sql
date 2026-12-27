-- Curated links and verified Google Maps share embeds; existing videos are preserved.
ALTER TABLE shop_resources ADD COLUMN guide_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(guide_json));

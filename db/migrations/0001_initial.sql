PRAGMA foreign_keys = ON;
CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, email_verified INTEGER NOT NULL DEFAULT 0, image TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, username TEXT UNIQUE COLLATE NOCASE, display_username TEXT);
CREATE TABLE sessions (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, token TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ip_address TEXT, user_agent TEXT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE accounts (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, provider_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, access_token TEXT, refresh_token TEXT, id_token TEXT, access_token_expires_at INTEGER, refresh_token_expires_at INTEGER, scope TEXT, password TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX accounts_user ON accounts(user_id);
CREATE TABLE verifications (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX verifications_identifier ON verifications(identifier);
CREATE TABLE rate_limits (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, count INTEGER NOT NULL, last_request INTEGER NOT NULL);
CREATE TABLE shops (
 id TEXT PRIMARY KEY, name_ja TEXT NOT NULL, name_zh TEXT NOT NULL, name_zh_tw TEXT NOT NULL, name_ko TEXT NOT NULL, name_en TEXT NOT NULL,
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90), lng REAL NOT NULL CHECK(lng BETWEEN -180 AND 180), area TEXT NOT NULL, station TEXT NOT NULL,
 soup_type TEXT NOT NULL CHECK(soup_type IN ('shoyu','miso','tonkotsu','shio','gyokai','iekei','jiro','tsukemen','tantan','vegan','other')),
 price_band INTEGER NOT NULL CHECK(price_band BETWEEN 1 AND 3), michelin TEXT NOT NULL CHECK(michelin IN ('none','bib_gourmand','star')),
 intro_ja TEXT NOT NULL, intro_zh TEXT NOT NULL, intro_zh_tw TEXT NOT NULL, intro_ko TEXT NOT NULL, intro_en TEXT NOT NULL
);
CREATE INDEX shops_filters ON shops(soup_type,area,michelin);
CREATE TABLE checkins (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, shop_id TEXT NOT NULL REFERENCES shops(id), rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '' CHECK(length(comment)<=1000), photo_url TEXT, visited_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX checkins_shop ON checkins(shop_id,created_at DESC);
CREATE INDEX checkins_user ON checkins(user_id,created_at DESC);

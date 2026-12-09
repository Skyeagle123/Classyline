ALTER TABLE storefront_appearance ADD COLUMN bee_mascots_enabled INTEGER NOT NULL DEFAULT 1 CHECK(bee_mascots_enabled IN (0,1));

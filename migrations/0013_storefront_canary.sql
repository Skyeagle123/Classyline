-- Independent decorative option. Preserve every saved colour/weather/revision.
ALTER TABLE storefront_appearance ADD COLUMN bird_enabled INTEGER NOT NULL DEFAULT 1 CHECK(bird_enabled IN (0,1));

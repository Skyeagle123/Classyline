-- Appearance only: no catalogue, stock, order or customer table is modified.
CREATE TABLE storefront_appearance (
  id INTEGER PRIMARY KEY CHECK(id=1),
  background_color TEXT NOT NULL CHECK(length(background_color)=7),
  weather TEXT NOT NULL CHECK(weather IN ('none','snow','rain')),
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
  updated_at INTEGER NOT NULL,
  last_change_id TEXT NOT NULL DEFAULT ''
);
INSERT INTO storefront_appearance(id,background_color,weather,updated_at)
VALUES(1,'#f7f2ea','snow',unixepoch());

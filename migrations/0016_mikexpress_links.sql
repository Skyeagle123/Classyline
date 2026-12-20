-- Persistent private shipment-to-sale associations. No order state or stock writes.
CREATE TABLE IF NOT EXISTS mikexpress_links (
  shipment_id TEXT PRIMARY KEY,
  sale_id TEXT REFERENCES whatsapp_sales(id),
  revision INTEGER NOT NULL CHECK(revision>0),
  updated_at INTEGER NOT NULL,
  last_change_id TEXT NOT NULL
);

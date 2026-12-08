-- Positions from an explicitly reviewed courier snapshot, keyed by order ID.
-- Customer data and snapshot rows are populated privately, not in source control.
CREATE TABLE mikexpress_order_positions (
  sale_id TEXT PRIMARY KEY REFERENCES whatsapp_sales(id),
  position INTEGER NOT NULL UNIQUE CHECK(position > 0),
  reviewed_at INTEGER NOT NULL
);

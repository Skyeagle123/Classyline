ALTER TABLE whatsapp_sales ADD COLUMN delivery_method TEXT NOT NULL DEFAULT 'unknown' CHECK(delivery_method IN ('unknown','courier','self'));
CREATE INDEX whatsapp_sales_dispatch_method ON whatsapp_sales(delivery_method, dispatched_at);

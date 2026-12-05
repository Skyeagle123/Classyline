ALTER TABLE whatsapp_sales ADD COLUMN delivery_note TEXT NOT NULL DEFAULT '' CHECK(length(delivery_note) <= 1000);

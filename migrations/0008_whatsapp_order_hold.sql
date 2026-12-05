ALTER TABLE whatsapp_sales ADD COLUMN on_hold INTEGER NOT NULL DEFAULT 0 CHECK(on_hold IN (0,1));
ALTER TABLE whatsapp_sales ADD COLUMN hold_note TEXT NOT NULL DEFAULT '' CHECK(length(hold_note) <= 300);

CREATE TRIGGER whatsapp_block_held_dispatch BEFORE UPDATE OF status ON whatsapp_sales
WHEN OLD.on_hold = 1 AND NEW.status = 'dispatched'
BEGIN
  SELECT RAISE(ABORT, 'Order is on hold');
END;

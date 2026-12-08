import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";

test("courier snapshot order is applied before pagination without merging same-name orders or changing sales", async () => {
  const DB = database();
  DB.sqlite.exec(`INSERT INTO products VALUES('p','Synthetic','Jackets','','/p.jpg',1800,1);
    INSERT INTO variants VALUES('v','p','M','Blue',1000);`);
  const sale = DB.sqlite.prepare(`INSERT INTO whatsapp_sales
    (id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day)
    VALUES(?,'synthetic',?,'+96170000001','Test',400,0,?,?,'2026-12-08')`);
  const item = DB.sqlite.prepare(`INSERT INTO whatsapp_sale_items
    (sale_id,variant_id,title,size,color,unit_cents,cost_cents,qty)
    VALUES(?,'v','Synthetic','M','Blue',1800,1000,1)`);
  for (let i = 1; i <= 33; i++) {
    sale.run(`matched-${i}`, i === 19 ? "Rita Example" : `Customer ${i}`, i === 19 ? "cancelled" : "dispatched", i * 10);
    item.run(`matched-${i}`);
    DB.sqlite.prepare("INSERT INTO mikexpress_order_positions VALUES(?,?,1000)").run(`matched-${i}`, i);
  }
  sale.run("new-rita", "Rita Example", "dispatched", 9999);
  item.run("new-rita");
  sale.run("self-order", "Own delivery", "delivered", 9998);
  item.run("self-order");
  DB.sqlite.prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)").run(await digest("mik-order"));
  const snapshot = () => JSON.stringify([
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
    DB.sqlite.prepare("SELECT * FROM whatsapp_sale_items ORDER BY sale_id").all(),
    DB.sqlite.prepare("SELECT * FROM variants").all(),
  ]);
  const before = snapshot();
  const call = async (params = {}, auth = true) => handle(new Request(
    "https://store.test/api/admin/whatsapp-sales?" + new URLSearchParams(params),
    { headers: auth ? { Cookie: "__Host-cl_session=mik-order" } : {} },
  ), { DB });
  assert.equal((await call({}, false)).status, 401);
  const first = await (await call()).json();
  assert.equal(first.orders.length, 30);
  assert.deepEqual(first.orders.map(o => o.mikexpress_position), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(first.more, true);
  const second = await (await call({ offset: "30" })).json();
  assert.deepEqual(second.orders.map(o => o.id), ["matched-31", "matched-32", "matched-33", "new-rita", "self-order"]);
  assert.equal(second.more, false);
  const searched = await (await call({ q: "Rita", day: "2026-12-08" })).json();
  assert.deepEqual(searched.orders.map(o => [o.id, o.status, o.mikexpress_position]), [
    ["matched-19", "cancelled", 19], ["new-rita", "dispatched", null],
  ]);
  assert.equal(snapshot(), before);
});

import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";

test("order history searches all pages by name or normalized phone and applies the same date/customer filter to totals", async () => {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1800,1);
    INSERT INTO variants VALUES('v','p','M','Red',1000);`);
  const insert = DB.sqlite
    .prepare(`INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day,collected_at)
    VALUES(?,'synthetic',?,?,'Test',500,0,?,?,?,?)`);
  const item = DB.sqlite
    .prepare(`INSERT INTO whatsapp_sale_items(sale_id,variant_id,title,size,color,unit_cents,cost_cents,qty)
    VALUES(?,'v','Synthetic','M','Red',1800,1000,1)`);
  const add = (id, name, phone, status, created, day, collected = null) => {
    insert.run(id, name, phone, status, created, day, collected);
    item.run(id);
  };
  add("old-arabic", "رنا مثال", "+9613123456", "confirmed", 1, "2026-12-01");
  for (let i = 0; i < 35; i++)
    add(
      "noise-" + i,
      "Other Customer",
      "+96170000001",
      "confirmed",
      100 + i,
      "2026-12-07",
    );
  for (let i = 0; i < 31; i++)
    add(
      "match-" + i,
      "Rana Example",
      "+96170000002",
      "confirmed",
      200 + i,
      "2026-12-06",
    );
  add(
    "delivered-match",
    "Rana Delivered",
    "+96170000002",
    "delivered",
    300,
    "2026-12-07",
  );
  add(
    "collected-match",
    "Rana Collected",
    "+96170000002",
    "delivered",
    301,
    "2026-12-07",
    302,
  );
  add(
    "delivered-other",
    "Other Delivered",
    "+96170000001",
    "delivered",
    302,
    "2026-12-07",
  );
  add(
    "cancelled-match",
    "Rana Cancelled",
    "+96170000002",
    "cancelled",
    303,
    "2026-12-07",
  );
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)")
    .run(await digest("history-search"));
  const call = (params = {}, auth = true) =>
    handle(
      new Request(
        "https://store.test/api/admin/whatsapp-sales?" +
          new URLSearchParams(params),
        { headers: auth ? { Cookie: "__Host-cl_session=history-search" } : {} },
      ),
      { DB },
    );
  const snapshot = () =>
    JSON.stringify([
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
      DB.sqlite.prepare("SELECT * FROM variants").all(),
    ]);
  const before = snapshot();
  assert.equal((await call({ q: "Rana" }, false)).status, 401);
  const first = await (await call({ q: "rana" })).json();
  assert.equal(first.orders.length, 30);
  assert.equal(first.more, true);
  assert.ok(first.orders.every((o) => o.customer_name.startsWith("Rana")));
  const second = await (await call({ q: "rana", offset: "30" })).json();
  assert.equal(second.orders.length, 4);
  assert.equal(second.more, false);
  assert.equal(
    new Set([...first.orders, ...second.orders].map((o) => o.id)).size,
    34,
  );
  for (const q of [
    "رنا",
    "03 123 456",
    "+961 3 123 456",
    "00961 3 123 456",
    "٠٣ ١٢٣ ٤٥٦",
    "۰۳ ۱۲۳ ۴۵۶",
  ]) {
    const data = await (await call({ q })).json();
    assert.deepEqual(
      data.orders.map((o) => o.id),
      ["old-arabic"],
    );
  }
  const dated = await (await call({ q: "Rana", day: "2026-12-07" })).json();
  assert.equal(dated.orders.length, 3);
  assert.equal(dated.summary.delivered_count, 2);
  assert.equal(dated.summary.sales_cents, 3600);
  assert.equal(dated.summary.profit_cents, 1600);
  assert.equal(dated.summary.outstanding_cents, 2300);
  const unfilteredDay = await (await call({ day: "2026-12-07" })).json();
  assert.equal(unfilteredDay.summary.delivered_count, 3);
  for (const q of ["nobody", "%", "_", "' OR 1=1 --"])
    assert.equal((await (await call({ q })).json()).orders.length, 0);
  for (const q of ["x".repeat(101), "bad\u0000name"])
    assert.equal((await call({ q })).status, 400);
  assert.equal(snapshot(), before);
});

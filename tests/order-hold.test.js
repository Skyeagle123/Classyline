import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

async function setup() {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1800,1);
    INSERT INTO variants VALUES('v','p','12 Years','Navy Blue',10);
    INSERT INTO product_purchase_costs VALUES('p',1000);`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)")
    .run(await digest("hold-test"));
  const call = (method, data, query = "") =>
    handle(
      new Request("https://store.test/api/admin/whatsapp-sales" + query, {
        method,
        headers: {
          Origin: "https://store.test",
          "Content-Type": "application/json",
          Cookie: "__Host-cl_session=hold-test",
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      { DB },
    );
  const order = {
    id: "held",
    customer_name: "Synthetic Customer",
    phone: "70000001",
    address: "Test",
    city: "Baabda",
    delivery_charge_cents: 500,
    delivery_cost_cents: 0,
    on_hold: true,
    hold_note: "ناقص قطعة",
    items: [{ variant_id: "v", qty: 1, unit_cents: 1800 }],
  };
  const stock = () =>
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='v'").get().stock;
  const row = () =>
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales WHERE id='held'").get();
  return { DB, call, order, stock, row };
}

test("held orders reserve stock once, survive edits, appear in the ledger, and cannot dispatch before release", async () => {
  const { DB, call, order, stock, row } = await setup();
  assert.equal((await call("POST", order)).status, 201);
  assert.equal((await call("POST", order)).status, 201);
  assert.equal(stock(), 9);
  assert.equal(row().on_hold, 1);
  assert.equal(row().hold_note, "ناقص قطعة");
  assert.equal(
    (await call("POST", { ...order, hold_note: "Changed" })).status,
    409,
  );
  const history = await (await call("GET")).json();
  assert.equal(history.orders[0].on_hold, 1);
  const ledger = await (
    await call("GET", undefined, "?report=customers&status=on_hold")
  ).json();
  assert.equal(ledger.orders[0].status, "on_hold");
  assert.equal(ledger.orders[0].hold_note, "ناقص قطعة");
  assert.equal(ledger.summary.expected_profit_cents, 800);
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        from: "confirmed",
        status: "dispatched",
      })
    ).status,
    409,
  );
  assert.throws(
    () =>
      DB.sqlite
        .prepare(
          "UPDATE whatsapp_sales SET status='dispatched' WHERE id='held'",
        )
        .run(),
    /on hold/,
  );
  assert.equal(row().status, "confirmed");
  assert.equal(
    (
      await call("PATCH", {
        ...order,
        action: "edit",
        items: [{ variant_id: "v", qty: 2, unit_cents: 1800 }],
      })
    ).status,
    200,
  );
  assert.equal(stock(), 8);
  assert.equal(row().on_hold, 1);
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        action: "hold",
        expected_on_hold: false,
        on_hold: false,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        action: "hold",
        expected_on_hold: true,
        on_hold: true,
        hold_note: "وصلت القطعة، بانتظار الزبونة",
      })
    ).status,
    200,
  );
  assert.equal(stock(), 8);
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        action: "hold",
        expected_on_hold: true,
        on_hold: false,
      })
    ).status,
    200,
  );
  assert.equal(row().on_hold, 0);
  assert.equal(row().hold_note, "");
  assert.equal(stock(), 8);
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        from: "confirmed",
        status: "dispatched",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        action: "hold",
        expected_on_hold: false,
        on_hold: true,
      })
    ).status,
    409,
  );
});

test("cancelling held orders restores stock once; validation never reserves invalid orders", async () => {
  const { call, order, stock } = await setup();
  for (const patch of [
    { on_hold: "true" },
    { hold_note: "x".repeat(301) },
    { hold_note: 5 },
    { hold_note: "bad\u0000note" },
    { on_hold: false, hold_note: "note" },
  ])
    assert.equal((await call("POST", { ...order, ...patch })).status, 400);
  assert.equal(stock(), 10);
  assert.equal((await call("POST", order)).status, 201);
  assert.equal(
    (await call("PATCH", { id: order.id, action: "hold", on_hold: false }))
      .status,
    400,
  );
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        from: "confirmed",
        status: "cancelled",
      })
    ).status,
    200,
  );
  assert.equal(stock(), 10);
  assert.equal(
    (
      await call("PATCH", {
        id: order.id,
        from: "confirmed",
        status: "cancelled",
      })
    ).status,
    409,
  );
  assert.equal(stock(), 10);
});

test("additive hold migration preserves existing orders and stock with ready defaults", () => {
  const db = new DatabaseSync(":memory:");
  const directory = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((f) => f.endsWith(".sql") && !f.startsWith("0008"))
    .sort())
    db.exec(readFileSync(new URL(file, directory), "utf8"));
  db.exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1800,1);
    INSERT INTO variants VALUES('v','p','M','Blue',10);
    INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day)
      VALUES('old','hash','Synthetic','70000001','Test',500,0,'confirmed',100,'2026-12-05');
    INSERT INTO whatsapp_sale_items VALUES('old','v','Synthetic','M','Blue',1800,1000,2);`);
  const orderBefore = db.prepare("SELECT * FROM whatsapp_sales").get();
  const itemsBefore = db.prepare("SELECT * FROM whatsapp_sale_items").all();
  const stockBefore = db.prepare("SELECT stock FROM variants").get().stock;
  db.exec(
    readFileSync(new URL("0008_whatsapp_order_hold.sql", directory), "utf8"),
  );
  assert.deepEqual(
    { ...db.prepare("SELECT * FROM whatsapp_sales").get() },
    { ...orderBefore, on_hold: 0, hold_note: "" },
  );
  assert.deepEqual(
    db.prepare("SELECT * FROM whatsapp_sale_items").all(),
    itemsBefore,
  );
  assert.equal(
    db.prepare("SELECT stock FROM variants").get().stock,
    stockBefore,
  );
  db.close();
});

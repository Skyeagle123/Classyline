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
    INSERT INTO variants VALUES('v','p','M','Grey',10);
    INSERT INTO product_purchase_costs VALUES('p',1100);`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)")
    .run(await digest("notes-test"));
  const call = (method, data, query = "") =>
    handle(
      new Request("https://store.test/api/admin/whatsapp-sales" + query, {
        method,
        headers: {
          Origin: "https://store.test",
          "Content-Type": "application/json",
          Cookie: "__Host-cl_session=notes-test",
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      { DB },
    );
  const order = {
    id: "notes",
    customer_name: "Synthetic Customer",
    phone: "70000001",
    city: "Baabda",
    address: "Test",
    delivery_charge_cents: 500,
    delivery_cost_cents: 500,
    items: [{ variant_id: "v", qty: 1, unit_cents: 1800 }],
  };
  const row = () =>
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales WHERE id='notes'").get();
  const stock = () =>
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='v'").get().stock;
  return { DB, call, order, row, stock };
}

test("delivery notes persist independently of hold notes, are idempotent, editable and visible in history and ledger", async () => {
  const { call, order, row, stock } = await setup();
  const note =
    "مسموح فتح الكيس\nالتبديل حسب الاتفاق، كلفة الدليفري على الزبونة";
  const data = {
    ...order,
    delivery_note: note,
    on_hold: true,
    hold_note: "ناقص قطعة",
  };
  assert.equal((await call("POST", data)).status, 201);
  assert.equal((await call("POST", data)).status, 201);
  assert.equal(stock(), 9);
  assert.equal(row().delivery_note, note);
  assert.equal(
    (await call("POST", { ...data, delivery_note: "Changed" })).status,
    409,
  );
  assert.equal(
    (await (await call("GET")).json()).orders[0].delivery_note,
    note,
  );
  const report = await (
    await call("GET", undefined, "?report=customers")
  ).json();
  assert.equal(report.orders[0].delivery_note, note);
  assert.equal(report.summary.expected_profit_cents, 700);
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
  assert.equal(row().delivery_note, note);
  assert.equal((await call("PATCH", { ...order, action: "edit" })).status, 200);
  assert.equal(row().delivery_note, note); // older clients must not clear notes
  assert.equal(
    (
      await call("PATCH", {
        ...order,
        action: "edit",
        delivery_note: "التبديل غير مسموح",
      })
    ).status,
    200,
  );
  assert.equal(row().delivery_note, "التبديل غير مسموح");
  assert.equal(stock(), 9);
  assert.equal(row().delivery_charge_cents, 500);
  assert.equal(row().delivery_cost_cents, 500);
  assert.equal(
    (await call("PATCH", { ...order, action: "edit", delivery_note: "" }))
      .status,
    200,
  );
  assert.equal(row().delivery_note, "");
  assert.equal(stock(), 9);
});

test("invalid delivery notes are rejected without reserving stock or changing saved orders", async () => {
  const { call, order, row, stock } = await setup();
  for (const invalid of [null, 42, {}, "x".repeat(1001), "bad\u0000note"]) {
    assert.equal(
      (await call("POST", { ...order, delivery_note: invalid })).status,
      400,
    );
    assert.equal(stock(), 10);
    assert.equal(row(), undefined);
  }
  assert.equal(
    (await call("POST", { ...order, delivery_note: "Saved" })).status,
    201,
  );
  for (const invalid of [null, 42, "x".repeat(1001), "bad\u0000note"]) {
    assert.equal(
      (
        await call("PATCH", {
          ...order,
          action: "edit",
          delivery_note: invalid,
        })
      ).status,
      400,
    );
    assert.equal(row().delivery_note, "Saved");
    assert.equal(stock(), 9);
  }
});

test("delivery note migration preserves existing orders, items and stock with an empty default", () => {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir)
    .filter(
      (x) => x.endsWith(".sql") && x !== "0009_whatsapp_delivery_note.sql",
    )
    .sort())
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  db.exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1800,1);
    INSERT INTO variants VALUES('v','p','M','Grey',10);
    INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,created_at,business_day)
    VALUES('old','hash','Synthetic','70000001','Test',500,500,1,'2026-12-01');
    INSERT INTO whatsapp_sale_items(sale_id,variant_id,title,size,color,unit_cents,cost_cents,qty)
    VALUES('old','v','Synthetic','M','Grey',1800,1100,1);`);
  const before = db.prepare("SELECT * FROM whatsapp_sales").get();
  const items = db.prepare("SELECT * FROM whatsapp_sale_items").all();
  const stock = db.prepare("SELECT * FROM variants").all();
  db.exec(
    readFileSync(new URL("0009_whatsapp_delivery_note.sql", dir), "utf8"),
  );
  assert.deepEqual(
    { ...db.prepare("SELECT * FROM whatsapp_sales").get() },
    { ...before, delivery_note: "" },
  );
  assert.deepEqual(
    db.prepare("SELECT * FROM whatsapp_sale_items").all(),
    items,
  );
  assert.deepEqual(db.prepare("SELECT * FROM variants").all(), stock);
  db.close();
});

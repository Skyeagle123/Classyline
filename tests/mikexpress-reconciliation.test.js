import test from "node:test";
import assert from "node:assert/strict";
import {
  parseMikExpressCSV,
  compareMikExpress,
} from "../shared/mikexpress-reconciliation.js";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";

const header =
  "Order ID,External ID,Customer Name,Customer Phone,Status,Payment,Batch ID,Amount,Currency,Date\r\n";
const csv =
  header +
  '123,sale,"Synthetic, Customer",+96170000001,Delivered,PAID,8,19.00,$,2026-12-20T12:00:00Z\r\n';
const order = {
  id: "sale",
  customer_name: "Synthetic Customer",
  phone: "+96170000001",
  total_cents: 1900,
  status: "dispatched",
  collected_at: null,
  on_hold: 0,
};
const shipment = () => parseMikExpressCSV(csv)[0];
const row = (m = shipment(), o = order, links = {}) =>
  compareMikExpress([m], [o], links)[0];

test("courier CSV preserves string identifiers and quoted names, rejects partial or duplicate data", () => {
  const m = shipment();
  assert.equal(m.id, "123");
  assert.equal(m.customer_name, "Synthetic, Customer");
  assert.equal(m.amount_cents, 1900);
  for (const bad of [
    "",
    csv.replace("Order ID", "Other"),
    csv +
      "123,sale,Other,+96170000001,Delivered,PAID,8,19,$,2026-12-20T12:00:00Z",
    csv.replace("19.00", "NaN"),
    header + '123,"broken',
  ])
    assert.throws(() => parseMikExpressCSV(bad));
  assert.equal(parseMikExpressCSV("\uFEFF" + csv)[0].id, "123");
});

test("delivery and merchant receipt remain separate explicit transitions", () => {
  assert.deepEqual(
    row().actions.map((x) => x.status),
    ["delivered"],
  );
  assert.deepEqual(
    row(shipment(), { ...order, status: "delivered" }).actions.map(
      (x) => x.status,
    ),
    ["collected"],
  );
  assert.deepEqual(
    row(
      { ...shipment(), payment: "UNPAID", batch_id: "" },
      { ...order, status: "delivered" },
    ).actions,
    [],
  );
  assert.deepEqual(
    row(shipment(), { ...order, status: "delivered", collected_at: 1 }).actions,
    [],
  );
  assert.deepEqual(
    row(shipment(), { ...order, status: "confirmed", on_hold: 1 }).actions,
    [],
  );
  assert.deepEqual(
    row(shipment(), { ...order, status: "confirmed" }).actions.map(
      (x) => x.status,
    ),
    ["dispatched"],
  );
});

test("amount, phone, payment and currency conflicts block reconciliation actions", () => {
  for (const patch of [
    { amount_cents: 1901 },
    { phone: "+96170000002" },
    { currency: "EUR" },
    { payment: "PAID", batch_id: "" },
    { payment: "UNKNOWN" },
  ]) {
    const r = row(
      { ...shipment(), ...patch },
      { ...order, status: "delivered" },
    );
    assert.equal(r.actions.length, 0);
    assert(r.issues.length);
  }
  assert(row({ ...shipment(), phone: "70 000 001" }).actions.length);
});

test("phone matches are suggestions only; manual links are explicit and repeated active references block actions", () => {
  const missing = { ...shipment(), external_id: "" };
  assert.equal(row(missing).order, null);
  assert.equal(row(missing).suggestions.length, 1);
  assert.equal(row(missing).actions.length, 0);
  assert.equal(row(missing, order, { 123: "sale" }).match, "ربط يدوي");
  const duplicates = compareMikExpress(
    [shipment(), { ...shipment(), id: "456" }],
    [order],
  );
  assert(duplicates.every((r) => !r.actions.length));
  const manualDuplicate = compareMikExpress(
    [shipment(), { ...missing, id: "456" }],
    [order],
    { 456: "sale" },
  );
  assert(manualDuplicate.every((r) => !r.actions.length));
  const cancelled = compareMikExpress(
    [shipment(), { ...shipment(), id: "456", status: "Cancelled" }],
    [order],
  );
  assert.equal(cancelled[0].actions[0].status, "delivered");
  assert.equal(cancelled[1].actions.length, 0);
  assert.equal(
    compareMikExpress([], [order])[0].issues[0],
    "مش موجود بملف MikExpress",
  );
});

test("private courier import authenticates, rejects stale overwrite and never changes order or inventory records", async () => {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day)
    VALUES('sale','synthetic','Synthetic Customer','+96170000001','Synthetic',400,0,'dispatched',1,'2026-12-20')`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES (?,unixepoch()+3600)")
    .run(await digest("courier-test"));
  const snapshot = () =>
    JSON.stringify({
      orders: DB.sqlite.prepare("SELECT * FROM whatsapp_sales").all(),
      variants: DB.sqlite.prepare("SELECT * FROM variants").all(),
    });
  const before = snapshot();
  const call = (method = "GET", input, auth = true) =>
    handle(
      new Request("https://store.test/api/admin/mikexpress-comparison", {
        method,
        headers: {
          ...(auth ? { Cookie: "__Host-cl_session=courier-test" } : {}),
          ...(input
            ? {
                "Content-Type": "application/json",
                Origin: "https://store.test",
              }
            : {}),
        },
        ...(input ? { body: JSON.stringify(input) } : {}),
      }),
      { DB },
    );
  assert.equal((await call("GET", undefined, false)).status, 401);
  assert.equal(
    (await call("PUT", { csv, expected_revision: 0 }, false)).status,
    401,
  );
  assert.equal((await call("PUT", { csv, expected_revision: 0 })).status, 200);
  assert.equal((await call("PUT", { csv, expected_revision: 0 })).status, 409);
  assert.equal(
    (await call("PUT", { csv: "broken", expected_revision: 1 })).status,
    400,
  );
  const data = await (await call()).json();
  assert.equal(data.revision, 1);
  assert.equal(data.courier.length, 1);
  assert.equal(data.orders[0].id, "sale");
  assert.equal(snapshot(), before);
  const audit = DB.sqlite
    .prepare("SELECT target FROM audit WHERE action='mikexpress.snapshot'")
    .all();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].target, '{"row_count":1}');
});

test("manual shipment links persist across reads and snapshot imports, with conflict and authentication checks", async () => {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day)
    VALUES('sale','synthetic','Synthetic Customer','+96170000001','Synthetic',400,0,'dispatched',1,'2026-12-20')`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES (?,unixepoch()+3600)")
    .run(await digest("link-test"));
  const before = JSON.stringify(
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales").all(),
  );
  const call = (method = "GET", input, auth = true) =>
    handle(
      new Request("https://store.test/api/admin/mikexpress-comparison", {
        method,
        headers: {
          ...(auth ? { Cookie: "__Host-cl_session=link-test" } : {}),
          ...(input
            ? {
                "Content-Type": "application/json",
                Origin: "https://store.test",
              }
            : {}),
        },
        ...(input ? { body: JSON.stringify(input) } : {}),
      }),
      { DB },
    );
  const source = csv.replace("123,sale,", "123,,");
  assert.equal(
    (await call("PUT", { csv: source, expected_revision: 0 })).status,
    200,
  );
  const link = {
    shipment_id: "123",
    sale_id: "sale",
    expected_snapshot_revision: 1,
    expected_link_revision: 0,
  };
  assert.equal((await call("PATCH", link, false)).status, 401);
  assert.equal(
    (await call("PATCH", { ...link, sale_id: "missing" })).status,
    400,
  );
  assert.equal((await call("PATCH", link)).status, 200);
  assert.deepEqual((await (await call()).json()).links, { 123: "sale" });
  assert.equal((await call("PATCH", link)).status, 409);
  assert.equal(
    (await call("PUT", { csv: source, expected_revision: 1 })).status,
    200,
  );
  assert.deepEqual((await (await call()).json()).links, { 123: "sale" });
  assert.equal(
    (await call("PATCH", { ...link, sale_id: null, expected_link_revision: 1 }))
      .status,
    409,
  );
  assert.equal(
    (
      await call("PATCH", {
        ...link,
        sale_id: null,
        expected_snapshot_revision: 2,
        expected_link_revision: 1,
      })
    ).status,
    200,
  );
  let data = await (await call()).json();
  assert.deepEqual(data.links, {});
  assert.equal(data.link_revisions["123"], 2);
  assert.equal(
    (await call("PATCH", { ...link, expected_snapshot_revision: 2 })).status,
    409,
  );
  assert.equal(
    (
      await call("PATCH", {
        ...link,
        expected_snapshot_revision: 2,
        expected_link_revision: 2,
      })
    ).status,
    200,
  );
  assert.deepEqual((await (await call()).json()).links, { 123: "sale" });
  assert.equal(
    JSON.stringify(DB.sqlite.prepare("SELECT * FROM whatsapp_sales").all()),
    before,
  );
});

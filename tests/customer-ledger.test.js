import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";

async function fixture() {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1000,1);
    INSERT INTO variants VALUES('v','p','M','Blue',1000);
    INSERT INTO product_purchase_costs VALUES('p',99999);
    UPDATE regions SET fee_cents=500 WHERE id='beirut';`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)")
    .run(await digest("ledger-test"));
  function add(id, status, sale, cost, phone = id, created = 100) {
    DB.sqlite
      .prepare(
        `INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,
      delivery_charge_cents,delivery_cost_cents,status,created_at,business_day,collected_at)
      VALUES(?,'synthetic',?,?,'Test address',500,900,?,?,'2026-12-05',NULL)`,
      )
      .run(id, "Customer " + id, phone, status, created);
    DB.sqlite
      .prepare(
        "INSERT INTO whatsapp_sale_items VALUES(?,'v','Synthetic','M','Blue',?,?,1)",
      )
      .run(id, sale, cost);
  }
  add("a", "delivered", 3400, 2400, "same-customer");
  add("b", "confirmed", 4500, 3000, "same-customer");
  add("c", "dispatched", 2000, null);
  add("d", "returned", 2000, 500);
  add("e", "delivered", 500, 700);
  DB.sqlite
    .prepare(
      `INSERT INTO orders(id,reference,idempotency_key,request_hash,customer_name,
    phone,address,region_id,delivery_cents,subtotal_cents,channel,status,created_at,reservation_expires_at)
    VALUES('web','REF','key','synthetic','Website Customer','+96170000100','Web address','beirut',500,1000,'cod','pending',unixepoch(),unixepoch()+1800)`,
    )
    .run();
  DB.sqlite
    .prepare(
      "INSERT INTO order_items VALUES('web','v','Synthetic','M','Blue',1000,1)",
    )
    .run();
  const call = (params = "", authenticated = true) =>
    handle(
      new Request(
        "https://store.test/api/admin/whatsapp-sales?report=customers" + params,
        {
          headers: authenticated
            ? { Cookie: "__Host-cl_session=ledger-test" }
            : {},
        },
      ),
      { DB },
    );
  return { DB, add, call };
}

test("customer ledger lists all saved orders with snapshot profits, delivery excluded, and no writes", async () => {
  const { DB, call } = await fixture();
  const snapshot = () =>
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all();
  const before = snapshot();
  const stock = DB.sqlite
    .prepare("SELECT stock FROM variants WHERE id='v'")
    .get().stock;
  assert.equal((await call("", false)).status, 401);
  const response = await call();
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.deepEqual(report.summary, {
    order_count: 6,
    customer_count: 5,
    delivered_profit_cents: 800,
    expected_profit_cents: 1500,
    missing_cost_count: 2,
  });
  assert.equal(report.orders[0].source, "website");
  assert.equal(report.orders[0].profit_cents, null);
  const byId = Object.fromEntries(
    report.orders.map((order) => [order.id, order]),
  );
  assert.equal(byId.a.profit_cents, 1000);
  assert.equal(byId.b.profit_cents, 1500);
  assert.equal(byId.c.profit_cents, null);
  assert.equal(byId.d.profit_cents, null);
  assert.equal(byId.e.profit_cents, -200);
  assert.equal(byId.a.sales_cents + byId.a.delivery_charge_cents, 3900);
  assert.equal(byId.b.sales_cents + byId.b.delivery_charge_cents, 5000);
  assert.deepEqual(byId.a.items, [
    { title: "Synthetic", color: "Blue", size: "M", qty: 1 },
  ]);
  assert.deepEqual(snapshot(), before);
  assert.equal(
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='v'").get().stock,
    stock,
  );
  assert.equal(DB.sqlite.prepare("SELECT COUNT(*) n FROM audit").get().n, 0);
});

test("ledger filters all rows and totals by status, validates input, and paginates deterministically", async () => {
  const { add, call } = await fixture();
  for (let i = 0; i < 55; i++)
    add("extra-" + i, "confirmed", 1000, 600, "extra-" + i, 300);
  const first = await (await call()).json();
  const next = await (await call("&offset=50")).json();
  assert.equal(first.summary.order_count, 61);
  assert.equal(first.orders.length, 50);
  assert.equal(first.more, true);
  assert.equal(next.orders.length, 11);
  assert.equal(next.more, false);
  assert.equal(
    new Set(
      [...first.orders, ...next.orders].map((order) => order.source + order.id),
    ).size,
    61,
  );
  const delivered = await (await call("&status=delivered")).json();
  assert.equal(delivered.orders.length, 2);
  assert.equal(delivered.summary.delivered_profit_cents, 800);
  assert.equal(delivered.summary.expected_profit_cents, 0);
  const empty = await (await call("&status=cancelled")).json();
  assert.equal(empty.summary.order_count, 0);
  assert.deepEqual(empty.orders, []);
  for (const query of [
    "&status=invalid",
    "&offset=-1",
    "&offset=0.5",
    "&offset=NaN",
    "&offset=1000001",
  ])
    assert.equal((await call(query)).status, 400);
});

test("ledger customer search covers all pages and combines status and Beirut registration/departure/delivery dates without inventing website timestamps", async () => {
  const { DB, add, call } = await fixture();
  const created = Date.parse("2026-12-06T10:00:00Z") / 1000,
    dispatched = Date.parse("2026-12-07T07:00:00Z") / 1000,
    delivered = Date.parse("2026-12-08T09:00:00Z") / 1000;
  for (let i = 0; i < 55; i++) {
    add("matching-" + i, "dispatched", 1000, 600, "+9613123456", created + i);
    DB.sqlite
      .prepare(
        "UPDATE whatsapp_sales SET customer_name=?,dispatched_at=? WHERE id=?",
      )
      .run("Rana Example", dispatched, "matching-" + i);
  }
  DB.sqlite
    .prepare(
      "UPDATE whatsapp_sales SET created_at=?,dispatched_at=?,delivered_at=? WHERE id=?",
    )
    .run(created, dispatched, delivered, "a");
  DB.sqlite
    .prepare(
      "UPDATE whatsapp_sales SET status='delivered',created_at=?,dispatched_at=?,delivered_at=?,delivery_charge_cents=0 WHERE id='b'",
    )
    .run(created, dispatched, delivered);
  add("held-date", "confirmed", 1000, 600, "+96170000001", created);
  DB.sqlite.exec(
    "UPDATE whatsapp_sales SET on_hold=1,hold_note='Waiting' WHERE id='held-date'",
  );
  const snapshot = () =>
    JSON.stringify([
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
      DB.sqlite.prepare("SELECT * FROM variants").all(),
    ]);
  const before = snapshot();
  const query = (p) => "&" + new URLSearchParams(p);
  const first = await (
    await call(
      query({
        q: "rana",
        status: "dispatched",
        date_basis: "dispatched",
        day: "2026-12-07",
      }),
    )
  ).json();
  assert.equal(first.orders.length, 50);
  assert.equal(first.more, true);
  assert.equal(first.summary.order_count, 55);
  assert.equal(first.summary.expected_profit_cents, 22000);
  const second = await (
    await call(
      query({
        q: "rana",
        status: "dispatched",
        date_basis: "dispatched",
        day: "2026-12-07",
        offset: "50",
      }),
    )
  ).json();
  assert.equal(second.orders.length, 5);
  assert.equal(second.more, false);
  assert.equal(
    new Set([...first.orders, ...second.orders].map((o) => o.id)).size,
    55,
  );
  for (const q of ["03 123 456", "+961 3 123 456", "٠٣ ١٢٣ ٤٥٦"])
    assert.equal(
      (await (await call(query({ q }))).json()).summary.order_count,
      55,
    );
  assert.equal(
    (
      await (
        await call(
          query({ q: "Rana", date_basis: "created", day: "2026-12-06" }),
        )
      ).json()
    ).summary.order_count,
    55,
  );
  assert.equal(
    (
      await (
        await call(
          query({ q: "Rana", date_basis: "created", day: "2026-12-07" }),
        )
      ).json()
    ).summary.order_count,
    0,
  );
  const arrival = await (
    await call(
      query({
        status: "delivered",
        date_basis: "delivered",
        day: "2026-12-08",
      }),
    )
  ).json();
  assert.equal(arrival.orders.length, 2);
  assert.equal(arrival.summary.delivered_profit_cents, 2500);
  const shipped = await (
    await call(
      query({
        status: "delivered",
        date_basis: "dispatched",
        day: "2026-12-07",
      }),
    )
  ).json();
  assert.deepEqual(
    shipped.orders.map((o) => o.id),
    ["a"],
  );
  assert.equal(shipped.orders[0].dispatched_at, dispatched);
  assert.equal(shipped.orders[0].delivered_at, delivered);
  assert.equal(
    (
      await (
        await call(
          query({
            status: "on_hold",
            date_basis: "created",
            day: "2026-12-06",
          }),
        )
      ).json()
    ).orders[0].id,
    "held-date",
  );
  const web = await (await call(query({ q: "Website Customer" }))).json();
  assert.equal(web.orders.length, 1);
  assert.equal(web.orders[0].dispatched_at, null);
  assert.equal(web.orders[0].delivered_at, null);
  for (const q of ["%", "' OR 1=1 --"])
    assert.equal((await (await call(query({ q }))).json()).orders.length, 0);
  for (const invalid of [
    { q: "x".repeat(101) },
    { q: "bad\u0000name" },
    { date_basis: "constructor" },
    { day: "2026-02-30" },
  ])
    assert.equal((await call(query(invalid))).status, 400);
  assert.equal(snapshot(), before);
});

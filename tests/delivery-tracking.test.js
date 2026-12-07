import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import { dispatchBounds, beirutDay } from "../server/delivery-dates.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

async function setup(t) {
  t.mock.method(Date, "now", () => Date.parse("2026-12-07T22:30:00Z"));
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1800,1);
    INSERT INTO variants VALUES('v','p','M','Grey',200);INSERT INTO product_purchase_costs VALUES('p',1000);`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,?)")
    .run(await digest("tracking-test"), Math.floor(Date.now() / 1000) + 3600);
  const call = (method, data, params = {}) =>
    handle(
      new Request(
        "https://store.test/api/admin/whatsapp-sales?" +
          new URLSearchParams(params),
        {
          method,
          headers: {
            Origin: "https://store.test",
            "Content-Type": "application/json",
            Cookie: "__Host-cl_session=tracking-test",
          },
          body: data === undefined ? undefined : JSON.stringify(data),
        },
      ),
      { DB },
    );
  const create = async (id, name = id) => {
    assert.equal(
      (
        await call("POST", {
          id,
          customer_name: name,
          phone: "70000001",
          address: "Test",
          delivery_charge_cents: 500,
          delivery_cost_cents: 0,
          items: [{ variant_id: "v", qty: 1, unit_cents: 1800 }],
        })
      ).status,
      201,
    );
  };
  const row = (id) =>
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales WHERE id=?").get(id);
  const stock = () =>
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='v'").get().stock;
  const patch = (id, method, day) => {
    const r = row(id);
    return call("PATCH", {
      id,
      action: "delivery_tracking",
      delivery_method: method,
      dispatch_day: day,
      expected_delivery_method: r.delivery_method,
      expected_dispatched_at: r.dispatched_at,
    });
  };
  return { DB, call, create, row, stock, patch };
}

test("dispatch dates count all courier shipments across pages, exclude self delivery, and isolate unknown history without guessing from zero cost", async (t) => {
  const { DB, call, create, row, stock } = await setup(t);
  for (let i = 0; i < 18; i++) {
    await create("courier-" + i, i === 0 ? "TargetAlpha" : "Courier " + i);
    assert.equal(
      (
        await call("PATCH", {
          id: "courier-" + i,
          from: "confirmed",
          status: "dispatched",
        })
      ).status,
      200,
    );
  }
  assert.equal(row("courier-0").delivery_method, "courier");
  assert.equal(beirutDay(row("courier-0").dispatched_at), "2026-12-08");
  await call("PATCH", {
    id: "courier-1",
    from: "dispatched",
    status: "returned",
  });
  await call("PATCH", {
    id: "courier-2",
    from: "dispatched",
    status: "delivered",
  });
  await call("PATCH", {
    id: "courier-2",
    from: "delivered",
    status: "collected",
  });
  await create("self");
  assert.equal(
    (await call("PATCH", { id: "self", action: "self_deliver" })).status,
    200,
  );
  assert.equal(row("self").delivery_method, "self");
  assert.equal(row("self").status, "delivered");
  assert.equal(row("self").dispatched_at, null);
  const beforeRepeat = stock();
  assert.equal(
    (await call("PATCH", { id: "self", action: "self_deliver" })).status,
    409,
  );
  assert.equal(stock(), beforeRepeat);
  for (let i = 0; i < 20; i++) {
    await create("legacy-" + i);
    DB.sqlite
      .prepare(
        "UPDATE whatsapp_sales SET status='dispatched',dispatched_at=? WHERE id=?",
      )
      .run(Math.floor(Date.now() / 1000), "legacy-" + i);
  }
  DB.sqlite.exec("UPDATE whatsapp_sales SET business_day='2026-12-06'");
  const params = { date_basis: "dispatched", day: "2026-12-08" };
  const first = await (await call("GET", undefined, params)).json();
  assert.equal(first.orders.length, 30);
  assert.equal(first.more, true);
  assert.equal(first.tracking_summary.courier_count, 18);
  assert.equal(first.tracking_summary.unknown_count, 20);
  assert.equal(first.tracking_summary.courier_total_cents, 41400);
  assert.equal(first.tracking_summary.outstanding_cents, 36800);
  assert.ok(first.orders.every((o) => o.id !== "self"));
  const second = await (
    await call("GET", undefined, { ...params, offset: "30" })
  ).json();
  assert.equal(second.orders.length, 8);
  const search = await (
    await call("GET", undefined, { ...params, q: "TargetAlpha" })
  ).json();
  assert.equal(search.orders.length, 1);
  assert.equal(search.tracking_summary.courier_count, 1);
  assert.equal(search.tracking_summary.courier_total_cents, 2300);
  const company = await (
    await call("GET", undefined, { ...params, delivery_method: "courier" })
  ).json();
  assert.equal(company.orders.length, 18);
  assert.equal(
    (await (await call("GET", undefined, { day: "2026-12-08" })).json()).orders
      .length,
    0,
  );
  assert.equal(
    (await (await call("GET", undefined, { delivery_method: "self" })).json())
      .orders[0].id,
    "self",
  );
  for (const bad of [
    { date_basis: "nope" },
    { delivery_method: "nope" },
    { date_basis: "dispatched", day: "2026-02-30" },
  ])
    assert.equal((await call("GET", undefined, bad)).status, 400);
});

test("historical delivery method and dispatch date can be corrected after collection without changing stock, totals, creation date or settlement", async (t) => {
  const { call, create, row, stock, patch } = await setup(t);
  await create("old");
  await call("PATCH", { id: "old", from: "confirmed", status: "dispatched" });
  await call("PATCH", { id: "old", from: "dispatched", status: "delivered" });
  await call("PATCH", { id: "old", from: "delivered", status: "collected" });
  const before = { ...row("old") },
    remaining = stock();
  assert.equal((await patch("old", "courier", "2026-12-06")).status, 200);
  assert.equal(beirutDay(row("old").dispatched_at), "2026-12-06");
  assert.equal((await patch("old", "self")).status, 200);
  const after = { ...row("old") };
  delete before.delivery_method;
  delete before.dispatched_at;
  delete after.delivery_method;
  delete after.dispatched_at;
  assert.deepEqual(after, before);
  assert.equal(stock(), remaining);
  assert.equal(
    (
      await (
        await call("GET", undefined, {
          date_basis: "dispatched",
          day: "2026-12-06",
        })
      ).json()
    ).orders.length,
    0,
  );
  for (const day of ["2026-02-30", "2026-12-09", "bad"])
    assert.equal((await patch("old", "courier", day)).status, 400);
  assert.equal(
    (
      await call("PATCH", {
        id: "old",
        action: "delivery_tracking",
        delivery_method: "courier",
        dispatch_day: "2026-12-06",
        expected_delivery_method: "unknown",
        expected_dispatched_at: null,
      })
    ).status,
    409,
  );
  await create("held");
  await call("PATCH", {
    id: "held",
    action: "hold",
    on_hold: true,
    expected_on_hold: false,
    hold_note: "Waiting",
  });
  assert.equal(
    (await call("PATCH", { id: "held", action: "self_deliver" })).status,
    409,
  );
  assert.equal(
    (
      await call("PATCH", {
        id: "held",
        from: "confirmed",
        status: "dispatched",
      })
    ).status,
    409,
  );
  assert.equal(row("held").status, "confirmed");
});

test("Beirut dispatch date boundaries cover winter, summer and DST days without assuming 24 hours", () => {
  const fail = () => {
    throw Error("invalid date");
  };
  for (const [day, hours] of [
    ["2026-12-07", 24],
    ["2026-07-07", 24],
    ["2026-03-29", 23],
    ["2026-10-24", 25],
  ]) {
    const [start, end] = dispatchBounds(day, fail);
    assert.equal(beirutDay(start), day);
    assert.equal(beirutDay(end - 1), day);
    assert.notEqual(beirutDay(start - 1), day);
    assert.notEqual(beirutDay(end), day);
    assert.equal((end - start) / 3600, hours);
  }
});

test("additive delivery method migration preserves every old order field and leaves its method unknown", () => {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir)
    .filter(
      (x) => x.endsWith(".sql") && x !== "0010_whatsapp_delivery_method.sql",
    )
    .sort())
    db.exec(readFileSync(new URL(f, dir), "utf8"));
  db.exec(
    "INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day,dispatched_at,delivered_at,collected_at) VALUES('old','hash','Synthetic','70000001','Test',0,0,'delivered',1,'2026-12-01',2,3,4)",
  );
  const before = { ...db.prepare("SELECT * FROM whatsapp_sales").get() };
  db.exec(
    readFileSync(new URL("0010_whatsapp_delivery_method.sql", dir), "utf8"),
  );
  assert.deepEqual(
    { ...db.prepare("SELECT * FROM whatsapp_sales").get() },
    { ...before, delivery_method: "unknown" },
  );
  db.close();
});

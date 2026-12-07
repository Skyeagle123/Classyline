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
          delivery_charge_cents: 400,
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
  return { DB, call, create, row, stock };
}

test("courier history follows the delivery charge directly, counts all pages and requires no classifications", async (t) => {
  const { DB, call, create, row, stock } = await setup(t);
  for (let i = 0; i < 35; i++) {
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
  // Old classifications are ignored: the owner's charge rule is authoritative.
  DB.sqlite.exec(
    "UPDATE whatsapp_sales SET delivery_method='self' WHERE id='courier-0'",
  );
  for (let i = 0; i < 3; i++) {
    await create("zero-" + i);
    DB.sqlite
      .prepare(
        "UPDATE whatsapp_sales SET delivery_charge_cents=0,delivery_cost_cents=400,delivery_method='courier' WHERE id=?",
      )
      .run("zero-" + i);
    await call("PATCH", {
      id: "zero-" + i,
      from: "confirmed",
      status: "dispatched",
    });
    await call("PATCH", {
      id: "zero-" + i,
      from: "dispatched",
      status: "delivered",
    });
  }
  DB.sqlite.exec("UPDATE whatsapp_sales SET business_day='2026-12-06'");
  const before = JSON.stringify(
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
    ),
    remaining = stock();
  const params = { date_basis: "dispatched", day: "2026-12-08" };
  const first = await (await call("GET", undefined, params)).json();
  assert.equal(first.orders.length, 30);
  assert.equal(first.more, true);
  assert.equal(first.tracking_summary.courier_count, 35);
  assert.equal(first.tracking_summary.courier_total_cents, 77000);
  assert.equal(first.tracking_summary.outstanding_cents, 72600);
  assert.ok(first.orders.every((o) => o.delivery_charge_cents > 0));
  const second = await (
    await call("GET", undefined, { ...params, offset: "30" })
  ).json();
  assert.equal(second.orders.length, 5);
  assert.equal(second.more, false);
  const one = await (
    await call("GET", undefined, { ...params, q: "TargetAlpha" })
  ).json();
  assert.equal(one.orders.length, 1);
  assert.equal(one.tracking_summary.courier_count, 1);
  assert.equal(one.tracking_summary.courier_total_cents, 2200);
  assert.equal(
    (await (await call("GET", undefined, { day: "2026-12-08" })).json()).orders
      .length,
    0,
  );
  assert.equal(
    (
      await (
        await call("GET", undefined, {
          date_basis: "dispatched",
          day: "2026-12-07",
        })
      ).json()
    ).tracking_summary.courier_count,
    0,
  );
  assert.equal(
    (await (await call("GET", undefined, { q: "zero-0" })).json()).orders
      .length,
    1,
  );
  for (const bad of [
    { date_basis: "nope" },
    { date_basis: "dispatched", day: "2026-02-30" },
  ])
    assert.equal((await call("GET", undefined, bad)).status, 400);
  assert.equal(
    JSON.stringify(
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
    ),
    before,
  );
  assert.equal(stock(), remaining);
});

test("the existing dispatch button saves the current date automatically and still blocks held or repeated dispatches", async (t) => {
  const { call, create, row, stock } = await setup(t);
  await create("held");
  await call("PATCH", {
    id: "held",
    action: "hold",
    on_hold: true,
    expected_on_hold: false,
    hold_note: "Waiting",
  });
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
  assert.equal(row("held").dispatched_at, null);
  await call("PATCH", {
    id: "held",
    action: "hold",
    on_hold: false,
    expected_on_hold: true,
  });
  const before = stock();
  assert.equal(
    (
      await call("PATCH", {
        id: "held",
        from: "confirmed",
        status: "dispatched",
      })
    ).status,
    200,
  );
  assert.equal(row("held").dispatched_at, Math.floor(Date.now() / 1000));
  assert.equal(stock(), before);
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
  assert.equal(stock(), before);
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

import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import { dateRange, dispatchBounds } from "../server/delivery-dates.js";

async function fixture() {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO products VALUES('p','Synthetic','Pajamas','','/p.jpg',1000,1);
    INSERT INTO variants VALUES('v','p','M','Blue',1000);`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)")
    .run(await digest("range-test"));
  const add = (id, instant, status = "delivered", charge = 400) => {
    const time = Date.parse(instant) / 1000;
    const day = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Beirut",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(time * 1000);
    DB.sqlite
      .prepare(
        `INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,status,created_at,business_day,delivery_charge_cents,delivery_cost_cents,dispatched_at,delivered_at)
      VALUES(?,'synthetic','Range Customer','+96170000001','Test',?,?,?,?,0,?,?)`,
      )
      .run(id, status, time, day, charge, time, time);
    DB.sqlite
      .prepare(
        "INSERT INTO whatsapp_sale_items VALUES(?,'v','Synthetic','M','Blue',1000,600,1)",
      )
      .run(id);
  };
  const call = async (params = {}) =>
    handle(
      new Request(
        "https://test/api/admin/whatsapp-sales?" + new URLSearchParams(params),
        { headers: { Cookie: "__Host-cl_session=range-test" } },
      ),
      { DB },
    );
  return { DB, add, call };
}

test("both reports include full Beirut start/end days, open ranges, all event bases, matching summaries and no writes", async () => {
  const { DB, add, call } = await fixture();
  add("before", "2026-12-05T21:59:59Z");
  add("start", "2026-12-05T22:00:00Z");
  add("middle", "2026-12-06T10:00:00Z");
  add("end", "2026-12-07T21:59:59Z");
  add("after", "2026-12-07T22:00:00Z");
  const snapshot = () =>
    JSON.stringify(
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
    );
  const before = snapshot();
  for (const report of ["", "customers"])
    for (const date_basis of report
      ? ["created", "dispatched", "delivered"]
      : ["created", "dispatched"]) {
      const response = await call({
        report,
        date_basis,
        from: "2026-12-06",
        to: "2026-12-07",
        q: "Range",
      });
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.deepEqual(
        data.orders.map((o) => o.id),
        ["end", "middle", "start"],
      );
      if (report) {
        assert.equal(data.summary.order_count, 3);
        assert.equal(data.summary.delivered_profit_cents, 1200);
      } else {
        assert.equal(data.summary.delivered_count, 3);
        assert.equal(data.summary.profit_cents, 1200);
        if (date_basis === "dispatched")
          assert.equal(data.tracking_summary.courier_count, 3);
      }
      assert.equal(
        (await (await call({ report, date_basis, from: "2026-12-07" })).json())
          .orders.length,
        2,
      );
      assert.equal(
        (await (await call({ report, date_basis, to: "2026-12-06" })).json())
          .orders.length,
        3,
      );
      for (const bad of [
        { from: "2026-12-08", to: "2026-12-06" },
        { from: "2026-02-30" },
        { to: "nonsense" },
        { day: "2026-12-06", from: "2026-12-06" },
      ])
        assert.equal((await call({ report, date_basis, ...bad })).status, 400);
    }
  assert.equal(snapshot(), before);
});

test("reviewed courier orders exchange only matched slots across pagination and filtering; cancelled/unmatched records stay intact", async () => {
  const { DB, add, call } = await fixture();
  for (let i = 0; i < 36; i++)
    add(
      "order-" + i,
      new Date(Date.parse("2026-12-08T10:00:00Z") - i * 1000).toISOString(),
      i === 1 ? "cancelled" : "dispatched",
      i === 0 ? 0 : 400,
    );
  for (const [id, position] of [
    ["order-1", 3],
    ["order-3", 2],
    ["order-34", 1],
  ])
    DB.sqlite
      .prepare("INSERT INTO mikexpress_order_positions VALUES(?,?,1)")
      .run(id, position);
  const before = JSON.stringify(
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
  );
  const data = await (await call()).json(),
    next = await (await call({ offset: 30 })).json();
  const ids = [...data.orders, ...next.orders].map((o) => o.id);
  const expected = Array.from({ length: 36 }, (_, i) => "order-" + i);
  [expected[1], expected[3], expected[34]] = ["order-34", "order-3", "order-1"];
  assert.deepEqual(ids, expected);
  assert.equal(data.more, true);
  assert.equal(next.more, false);
  assert.equal(next.orders.find((o) => o.id === "order-1").status, "cancelled");
  const filtered = await (await call({ date_basis: "dispatched" })).json();
  assert.equal(filtered.orders[0].id, "order-34"); // own-delivery order-0 is filtered first
  assert.equal(filtered.orders[1].id, "order-2");
  assert.equal(filtered.tracking_summary.courier_count, 35);
  assert.equal(
    JSON.stringify(
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
    ),
    before,
  );
});

test("range end uses next local day boundary even across a DST change", () => {
  const range = dateRange(
    new URL("https://test?from=2026-03-28&to=2026-03-30"),
    () => {
      throw Error("invalid");
    },
  );
  assert.equal(range.start, dispatchBounds("2026-03-28", () => {})[0]);
  assert.equal(range.end, dispatchBounds("2026-03-30", () => {})[1]);
  assert.equal(range.end - range.start, 71 * 3600);
});

import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";
const compiled = await build({
  stdin: {
    contents:
      "export {deliveryDay} from './src/delivery-day.js'; export {default as Sales} from './src/components/WhatsAppSales.jsx';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  external: ["react"],
});
const module = { exports: {} };
new Function("require", "module", "exports", compiled.outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports,
);
const { Sales, deliveryDay } = module.exports;
const textOf = (node) =>
  typeof node === "string" || typeof node === "number"
    ? String(node)
    : (node.children || []).map(textOf).join("");
test("history shows a simple departure-date filter and today shortcut without delivery classifications", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    requests.push({ url, method: options.method || "GET" });
    return Response.json(
      url.includes("whatsapp-costs")
        ? { costs: [] }
        : {
            orders: [],
            more: false,
            tracking_summary: {
              courier_count: 18,
              courier_total_cents: 39600,
              outstanding_cents: 35200,
            },
          },
    );
  });
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Sales, {
        catalog: { products: [] },
        refresh: async () => {},
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const button = (label) =>
    root.findAllByType("button").find((b) => b.children.includes(label));
  await act(async () => button("الطلبات والتحصيل").props.onClick());
  await act(async () =>
    root
      .findByProps({ type: "search" })
      .props.onChange({ target: { value: "Rana" } }),
  );
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  const basis = root
    .findAllByType("label")
    .find((l) => l.children.includes("اختار نوع التاريخ"))
    .findByType("select");
  await act(async () =>
    basis.props.onChange({ target: { value: "dispatched" } }),
  );
  let params = new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params.get("date_basis"), "dispatched");
  assert.equal(params.get("q"), "Rana");
  assert.match(textOf(root), /عدد الطلبات: 18/);
  assert.match(textOf(root), /396\.00/);
  assert.equal(root.findAllByType("select").length, 1);
  assert.ok(!textOf(root).includes("غير محدّدة"));
  await act(async () => button("طلعات الدليفري اليوم").props.onClick());
  params = new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params.get("from"), deliveryDay());
  assert.equal(params.get("to"), deliveryDay());
  assert.equal(params.get("date_basis"), "dispatched");
  assert.equal(params.get("q"), "Rana");
  assert.equal(params.has("delivery_method"), false);
  assert.ok(requests.every((r) => r.method === "GET"));
});

test("zero-charge orders show personal delivery in both tabs and are completed only on explicit confirmation", async (t) => {
  const requests = [];
  const orders = [
    { id: "own-confirmed", status: "confirmed", delivery_charge_cents: 0 },
    { id: "own-pending", status: "dispatched", delivery_charge_cents: 0 },
    { id: "own-delivered", status: "delivered", delivery_charge_cents: 0 },
    { id: "courier", status: "dispatched", delivery_charge_cents: 400 },
    { id: "cancelled", status: "cancelled", delivery_charge_cents: 0 },
  ].map((o) => ({
    ...o,
    customer_name: o.id,
    phone: "+96170000001",
    address: "Test",
    city: "Test",
    source: "whatsapp",
    created_at: 1796760000,
    dispatched_at: 1796760000,
    delivered_at: o.status === "delivered" ? 1796760100 : null,
    collected_at: null,
    on_hold: 0,
    delivery_cost_cents: 0,
    subtotal_cents: 2500,
    sales_cents: 2500,
    purchase_cents: 1600,
    profit_cents: 900,
    items: [],
  }));
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const data = options.body ? JSON.parse(options.body) : null;
    requests.push({ url, method: options.method || "GET", data });
    if (options.method === "PATCH") {
      const order = orders.find((o) => o.id === data.id);
      assert.equal(order.status, data.from);
      order.status = data.status;
      return Response.json({ ok: true });
    }
    return Response.json(
      url.includes("whatsapp-costs")
        ? { costs: [] }
        : {
            orders,
            more: false,
            summary: {
              customer_count: 5,
              order_count: 5,
              delivered_profit_cents: 900,
              expected_profit_cents: 1800,
              missing_cost_count: 0,
            },
          },
    );
  });
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Sales, {
        catalog: { products: [] },
        refresh: async () => {},
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const button = (label) =>
    root.findAllByType("button").find((b) => b.children.includes(label));
  await act(async () => button("الطلبات والتحصيل").props.onClick());
  const article = (id) =>
    root
      .findAllByType("article")
      .find((a) => textOf(a.findByType("h3")).includes(id));
  assert.match(
    textOf(article("own-pending").findByType("h3")),
    /بانتظار التسليم بإيدي/,
  );
  assert.doesNotMatch(textOf(article("own-pending")), /مع الدي?ليفري/);
  assert.match(
    textOf(article("own-delivered").findByType("h3")),
    /تم التسليم بإيدي/,
  );
  assert.match(textOf(article("courier").findByType("h3")), /مع الديليفري/);
  assert.match(textOf(article("cancelled").findByType("h3")), /ملغى/);
  assert.ok(
    article("own-confirmed")
      .findAllByType("button")
      .some((b) => b.children.includes("جهّز للتسليم بإيدي")),
  );
  assert.ok(requests.every((r) => r.method === "GET"));
  await act(async () =>
    article("own-pending")
      .findAllByType("button")
      .find((b) => b.children.includes("تم التسليم بإيدي"))
      .props.onClick(),
  );
  const patch = requests.find((r) => r.method === "PATCH");
  assert.deepEqual(patch.data, {
    id: "own-pending",
    status: "delivered",
    from: "dispatched",
  });
  assert.match(
    textOf(article("own-pending").findByType("h3")),
    /تم التسليم بإيدي/,
  );
  await act(async () => button("الزبونات").props.onClick());
  const rows = root.findByType("tbody").findAllByType("tr");
  const row = (id) => rows.find((r) => textOf(r).includes(id));
  assert.match(textOf(row("own-confirmed")), /مؤكّد — تسليم بإيدي/);
  assert.doesNotMatch(textOf(row("own-confirmed")), /طلع مع الدليفري/);
  assert.match(textOf(row("own-pending")), /تم التسليم بإيدي/);
  assert.match(textOf(row("courier")), /مع الدليفري/);
  assert.match(textOf(row("courier")), /طلع مع الدليفري:/);
  assert.match(textOf(row("cancelled")), /ملغى/);
  assert.equal(requests.filter((r) => r.method !== "GET").length, 1);
});

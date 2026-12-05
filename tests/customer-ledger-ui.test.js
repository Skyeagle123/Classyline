import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";

const compiled = await build({
  stdin: {
    contents:
      "export { default as Sales } from './src/components/WhatsAppSales.jsx';",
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
const { Sales } = module.exports;
const textOf = (node) =>
  typeof node === "string" ? node : (node.children || []).map(textOf).join("");
const makeReport = () => ({
  summary: {
    customer_count: 2,
    order_count: 2,
    delivered_profit_cents: 1000,
    expected_profit_cents: 0,
    missing_cost_count: 1,
  },
  more: false,
  orders: [
    {
      source: "whatsapp",
      id: "a",
      customer_name: "Customer A",
      phone: "+96170000001",
      city: "Baabda",
      address: "Test",
      status: "delivered",
      created_at: 100,
      collected_at: null,
      delivery_charge_cents: 500,
      sales_cents: 3400,
      purchase_cents: 2400,
      profit_cents: 1000,
      items: [],
    },
    {
      source: "website",
      id: "b",
      customer_name: "Customer B",
      phone: "+96170000002",
      city: "",
      address: "Test",
      status: "pending",
      created_at: 200,
      collected_at: null,
      delivery_charge_cents: 500,
      sales_cents: 4500,
      purchase_cents: null,
      profit_cents: null,
      items: [],
    },
  ],
});

test("dedicated customer tab opens all names without search and shows status, merchandise profit and filters", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, method: options.method || "GET" });
    return Response.json(
      url.includes("whatsapp-costs") ? { costs: [] } : makeReport(),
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
  assert.equal(
    requests.filter((r) => r.url.includes("report=customers")).length,
    0,
  );
  await act(async () =>
    root
      .findAllByType("button")
      .find((button) => button.children.includes("الزبونات"))
      .props.onClick(),
  );
  assert.ok(requests.some((r) => r.url.includes("report=customers")));
  const rows = root.findAllByType("tbody")[0].findAllByType("tr").map(textOf);
  assert.match(rows[0], /Customer A/);
  assert.match(rows[0], /بانتظار التحصيل/);
  assert.match(rows[0], /\$10\.00/);
  assert.match(rows[0], /\$39\.00/);
  assert.match(rows[1], /Customer B/);
  assert.match(rows[1], /On hold/);
  assert.match(rows[1], /غير محدّد/);
  assert.ok(
    root.findAllByType("select").some((select) => select.props.value === ""),
  );
  await act(async () =>
    root
      .findByType("select")
      .props.onChange({ target: { value: "dispatched" } }),
  );
  assert.ok(requests.at(-1).url.includes("status=dispatched"));
  assert.ok(requests.at(-1).url.includes("offset=0"));
  assert.ok(requests.every((r) => r.method === "GET"));
});

test("customer ledger reports errors and refresh can recover with an empty result", async (t) => {
  let fail = true;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("whatsapp-costs")) return Response.json({ costs: [] });
    if (fail)
      return Response.json({ error: "Synthetic failure" }, { status: 503 });
    return Response.json({
      ...makeReport(),
      orders: [],
      summary: { ...makeReport().summary, order_count: 0, customer_count: 0 },
    });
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
  await act(async () =>
    root
      .findAllByType("button")
      .find((button) => button.children.includes("الزبونات"))
      .props.onClick(),
  );
  assert.match(
    textOf(root.findByProps({ role: "alert" })),
    /Synthetic failure/,
  );
  fail = false;
  await act(async () =>
    root
      .findAllByType("button")
      .find((button) => button.children.includes("تحديث الجدول"))
      .props.onClick(),
  );
  assert.equal(root.findAllByProps({ role: "alert" }).length, 0);
  assert.match(textOf(root), /ما في طلبات بهالحالة/);
});

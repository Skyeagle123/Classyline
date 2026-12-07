import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";
const compiled = await build({
  stdin: {
    contents:
      "export {default as Tracking,deliveryDay} from './src/components/DeliveryTracking.jsx'; export {default as Sales} from './src/components/WhatsAppSales.jsx';",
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
const { Tracking, Sales, deliveryDay } = module.exports;
const textOf = (node) =>
  typeof node === "string" || typeof node === "number"
    ? String(node)
    : (node.children || []).map(textOf).join("");

test("tracking form distinguishes courier and self and sends only delivery metadata with concurrency checks", async (t) => {
  const saved = [];
  const order = {
    id: "synthetic",
    status: "delivered",
    delivery_method: "unknown",
    dispatched_at: Date.parse("2026-12-06T14:00:00Z") / 1000,
  };
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Tracking, {
        order,
        busy: false,
        onSave: (data) => saved.push(data),
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  await act(async () =>
    root.findByType("select").props.onChange({ target: { value: "courier" } }),
  );
  assert.equal(root.findByType("input").props.value, "2026-12-06");
  await act(async () =>
    root
      .findByType("input")
      .props.onChange({ target: { value: "2026-12-05" } }),
  );
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  assert.deepEqual(saved[0], {
    id: "synthetic",
    action: "delivery_tracking",
    delivery_method: "courier",
    dispatch_day: "2026-12-05",
    expected_delivery_method: "unknown",
    expected_dispatched_at: order.dispatched_at,
  });
  await act(async () =>
    root.findByType("select").props.onChange({ target: { value: "self" } }),
  );
  assert.equal(root.findAllByType("input").length, 0);
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  assert.equal(saved[1].delivery_method, "self");
  assert.equal(saved[1].dispatch_day, undefined);
  assert.equal(saved[1].status, undefined);
  assert.equal(saved[1].items, undefined);
});

test("history exposes shipment-day and method filters, full-result courier counts and a today shortcut without losing customer search", async (t) => {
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
              courier_total_cents: 41400,
              outstanding_cents: 36800,
              unknown_count: 2,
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
  const select = (label) =>
    root
      .findAllByType("label")
      .find((l) => l.children.includes(label))
      .findByType("select");
  await act(async () => button("الطلبات والتحصيل").props.onClick());
  await act(async () =>
    root
      .findByProps({ type: "search" })
      .props.onChange({ target: { value: "Rana" } }),
  );
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  await act(async () =>
    select("اختار نوع التاريخ").props.onChange({
      target: { value: "dispatched" },
    }),
  );
  let params = new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params.get("date_basis"), "dispatched");
  assert.equal(params.get("q"), "Rana");
  assert.match(textOf(root), /عدد الطلبات: 18/);
  assert.match(textOf(root), /414\.00/);
  assert.match(textOf(root), /2 طلب قديم/);
  await act(async () =>
    select("طريقة التسليم بالنتائج").props.onChange({
      target: { value: "courier" },
    }),
  );
  params = new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params.get("delivery_method"), "courier");
  await act(async () => button("طلعات الدليفري اليوم").props.onClick());
  params = new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params.get("day"), deliveryDay());
  assert.equal(params.get("date_basis"), "dispatched");
  assert.equal(params.get("q"), "Rana");
  assert.equal(params.has("delivery_method"), false);
});

test("direct delivery has a separate explicit button and refreshes history after saving", async (t) => {
  const writes = [];
  let refreshes = 0;
  const order = {
    id: "self",
    customer_name: "Synthetic",
    phone: "+96170000001",
    address: "Test",
    city: "",
    status: "confirmed",
    created_at: 1,
    collected_at: null,
    dispatched_at: null,
    on_hold: 0,
    delivery_method: "unknown",
    subtotal_cents: 1800,
    purchase_cents: 1000,
    delivery_charge_cents: 0,
    delivery_cost_cents: 0,
    items: [],
  };
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (options.method === "PATCH") {
      const data = JSON.parse(options.body);
      writes.push(data);
      order.status = "delivered";
      order.delivery_method = "self";
    }
    return Response.json(
      url.includes("whatsapp-costs")
        ? { costs: [] }
        : { orders: [order], more: false },
    );
  });
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Sales, {
        catalog: { products: [] },
        refresh: async () => {
          refreshes++;
        },
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const button = (label) =>
    root.findAllByType("button").find((b) => b.children.includes(label));
  await act(async () => button("الطلبات والتحصيل").props.onClick());
  await act(async () => button("سلّمناها نحنا — تم التسليم").props.onClick());
  assert.deepEqual(writes, [{ id: "self", action: "self_deliver" }]);
  assert.equal(refreshes, 1);
  assert.match(textOf(root), /نحنا وصّلناها/);
});

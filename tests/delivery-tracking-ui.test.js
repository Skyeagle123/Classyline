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

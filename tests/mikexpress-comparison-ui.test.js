import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";
const compiled = await build({
  stdin: {
    contents:
      "export {default} from './src/components/MikExpressComparison.jsx';",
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
const Comparison = module.exports.default;
test("comparison updates only the selected customer after explicit receipt confirmation, never upon viewing", async (t) => {
  const writes = [];
  const orders = [
    {
      id: "one",
      customer_name: "First Customer",
      phone: "+96170000001",
      total_cents: 1900,
      status: "delivered",
      collected_at: null,
    },
    {
      id: "two",
      customer_name: "Second Customer",
      phone: "+96170000002",
      total_cents: 2100,
      status: "delivered",
      collected_at: null,
    },
  ];
  const courier = orders.map((o, i) => ({
    id: String(i + 1),
    external_id: o.id,
    customer_name: o.customer_name,
    phone: o.phone,
    amount_cents: o.total_cents,
    currency: "$",
    status: "Delivered",
    payment: i === 0 ? "PAID" : "UNPAID",
    batch_id: i === 0 ? "8" : "",
    date: "2026-12-20T12:00:00Z",
  }));
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (options.method === "PATCH") {
      const body = JSON.parse(options.body);
      writes.push(body);
      orders[0].collected_at = 1;
      return Response.json({ ok: true });
    }
    assert.equal(url, "/api/admin/mikexpress-comparison");
    return Response.json({
      courier,
      orders,
      revision: 1,
      imported_at: 1797770000,
    });
  });
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Comparison));
  });
  t.after(() => act(() => renderer.unmount()));
  assert.deepEqual(writes, []);
  const findButton = (text) =>
    renderer.root
      .findAllByType("button")
      .filter((b) => b.children.join("") === text);
  assert.equal(findButton("قبضت من MikExpress").length, 1);
  await act(async () => findButton("قبضت من MikExpress")[0].props.onClick());
  assert.deepEqual(writes, []);
  await act(async () => findButton("تأكيد هالطلب")[0].props.onClick());
  assert.deepEqual(writes, [
    { id: "one", from: "delivered", status: "collected" },
  ]);
  assert.equal(findButton("قبضت من MikExpress").length, 0);
});

test("choosing a manual match saves it on the server and restores it after reopening the comparison", async (t) => {
  let links = {},
    link_revisions = {};
  const writes = [];
  const orders = [
    {
      id: "one",
      customer_name: "Synthetic Customer",
      phone: "+96170000001",
      total_cents: 1900,
      status: "dispatched",
      collected_at: null,
    },
  ];
  const courier = [
    {
      id: "123",
      external_id: "",
      customer_name: "Synthetic Customer",
      phone: "+96170000001",
      amount_cents: 1900,
      currency: "$",
      status: "Delivered",
      payment: "UNPAID",
      batch_id: "",
      date: "2026-12-20T12:00:00Z",
    },
  ];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    assert.equal(url, "/api/admin/mikexpress-comparison");
    if (options.method === "PATCH") {
      const body = JSON.parse(options.body);
      writes.push(body);
      links = { 123: body.sale_id };
      link_revisions = { 123: 1 };
      return Response.json({ ok: true, revision: 1 });
    }
    return Response.json({
      courier,
      orders,
      links,
      link_revisions,
      revision: 2,
      imported_at: 1797770000,
    });
  });
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Comparison));
  });
  await act(async () =>
    renderer.root
      .findByType("select")
      .props.onChange({ target: { value: "one" } }),
  );
  assert.deepEqual(writes, [
    {
      shipment_id: "123",
      sale_id: "one",
      expected_snapshot_revision: 2,
      expected_link_revision: 0,
    },
  ]);
  assert.equal(renderer.root.findAllByType("select").length, 0);
  await act(async () => renderer.unmount());
  await act(async () => {
    renderer = create(React.createElement(Comparison));
  });
  t.after(() => act(() => renderer.unmount()));
  assert.equal(renderer.root.findAllByType("select").length, 0);
  assert(
    renderer.root
      .findAllByType("p")
      .some((p) => p.children.join("") === "ربط يدوي محفوظ"),
  );
  assert.equal(writes.length, 1);
});

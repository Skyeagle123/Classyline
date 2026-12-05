import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";
const compiled = await build({
  stdin: {
    contents: "export { default } from './src/components/MikExpressOrder.jsx';",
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
const MikExpressOrder = module.exports.default;

test("MikExpress preparation copies the saved multiline delivery note verbatim without submitting a shipment", async (t) => {
  const copies = [];
  const old = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { writeText: async (value) => copies.push(value) } },
  });
  t.after(() =>
    old
      ? Object.defineProperty(globalThis, "navigator", old)
      : delete globalThis.navigator,
  );
  t.mock.method(globalThis, "fetch", () =>
    assert.fail("Must not send shipments"),
  );
  const order = {
    id: "synthetic",
    customer_name: "Synthetic Customer",
    phone: "70000001",
    address: "Test",
    city: "Baabda",
    subtotal_cents: 1800,
    delivery_charge_cents: 500,
    items: [],
    delivery_note: "مسموح فتح الكيس\nكلفة التبديل على الزبونة",
  };
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(MikExpressOrder, { order }));
  });
  t.after(() => act(() => renderer.unmount()));
  assert.equal(
    renderer.root.findByType("textarea").props.value,
    order.delivery_note,
  );
  assert.equal(renderer.root.findByType("textarea").props.readOnly, true);
  const copy = () =>
    renderer.root
      .findAllByType("button")
      .find((x) => x.props["aria-label"] === "انسخ ملاحظات التوصيل والتبديل");
  await act(async () => copy().props.onClick());
  assert.deepEqual(copies, [order.delivery_note]);
  await act(async () =>
    renderer.update(
      React.createElement(MikExpressOrder, {
        order: { ...order, delivery_note: "" },
      }),
    ),
  );
  assert.equal(copy().props.disabled, true);
});

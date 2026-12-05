import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";

const compiled = await build({
  stdin: {
    contents:
      "export { default as Report } from './src/components/ProductSalesReport.jsx';",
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
const { Report } = module.exports;
const fixture = {
  products: [],
  more: true,
  totals: {
    quantity: 31,
    sales_cents: 41800,
    known_cost_cents: 26100,
    known_profit_cents: 14700,
    missing_quantity: 1,
  },
};
const textOf = (node) =>
  typeof node === "string" ? node : (node.children || []).map(textOf).join("");
const field = (root, label, type = "select") =>
  root
    .findAllByType("label")
    .find((node) =>
      node.children.some(
        (child) => typeof child === "string" && child.trim() === label,
      ),
    )
    .findByType(type);
const button = (root, label) =>
  root.findAllByType("button").find((node) => node.children.includes(label));

test("month and year dropdowns send canonical dates, reset day/pagination and show profit above the table", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-05T18:00:00Z"),
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(new URL(url, "https://store.test"));
    return Response.json(fixture);
  });
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Report));
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  assert.equal(root.findAllByProps({ type: "month" }).length, 0);
  await act(async () =>
    field(root, "شهر تسجيل الطلب").props.onChange({ target: { value: "12" } }),
  );
  assert.equal(requests.at(-1).searchParams.get("month"), "2026-12");
  assert.equal(requests.at(-1).searchParams.has("day"), false);
  const summary = root.findByProps({ "aria-label": "ملخّص أرباح الفترة" });
  assert.match(textOf(summary), /كانون الأول 2026/);
  assert.match(textOf(summary), /\$147\.00/);
  assert.match(textOf(summary), /ربحها مش محسوب/);
  await act(async () => button(root, "التالي").props.onClick());
  assert.equal(requests.at(-1).searchParams.get("offset"), "30");
  await act(async () =>
    field(root, "سنة تسجيل الطلب").props.onChange({
      target: { value: "2025" },
    }),
  );
  assert.equal(requests.at(-1).searchParams.get("month"), "2025-12");
  assert.equal(requests.at(-1).searchParams.get("offset"), "0");
  await act(async () =>
    field(root, "تاريخ تسجيل الطلب (اختياري)", "input").props.onChange({
      target: { value: "2026-12-03" },
    }),
  );
  assert.equal(requests.at(-1).searchParams.get("day"), "2026-12-03");
  assert.equal(requests.at(-1).searchParams.has("month"), false);
  await act(async () => button(root, "هالشهر").props.onClick());
  assert.equal(requests.at(-1).searchParams.get("month"), "2026-12");
  assert.equal(requests.at(-1).searchParams.has("day"), false);
  assert.equal(field(root, "سنة تسجيل الطلب").props.value, "2026");
  await act(async () => button(root, "كل التواريخ").props.onClick());
  assert.equal(requests.at(-1).searchParams.has("month"), false);
  assert.equal(requests.at(-1).searchParams.has("day"), false);
});

test("this month uses Beirut's calendar at a year boundary and recovers from failed requests", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-31T22:30:00Z"),
  });
  let fail = true;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(new URL(url, "https://store.test"));
    return fail
      ? Response.json({ error: "Synthetic failure" }, { status: 503 })
      : Response.json({ ...fixture, more: false });
  });
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Report));
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  assert.match(
    textOf(root.findByProps({ role: "alert" })),
    /Synthetic failure/,
  );
  fail = false;
  await act(async () => button(root, "هالشهر").props.onClick());
  assert.equal(requests.at(-1).searchParams.get("month"), "2027-01");
  assert.equal(root.findAllByProps({ role: "alert" }).length, 0);
  assert.match(
    textOf(root.findByProps({ "aria-label": "ملخّص أرباح الفترة" })),
    /كانون الثاني 2027/,
  );
});

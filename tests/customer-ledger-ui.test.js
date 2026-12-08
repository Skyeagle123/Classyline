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

test("new manual orders can be held with a reason, and history prevents dispatch until released", async (t) => {
  const requests = [];
  const order = {
    id: "held",
    customer_name: "Synthetic Customer",
    phone: "+96170000001",
    address: "Test",
    city: "Baabda",
    status: "confirmed",
    on_hold: 1,
    hold_note: "ناقص قطعة",
    delivery_note: "مسموح فتح الكيس\nكلفة التبديل على الزبونة",
    created_at: 100,
    collected_at: null,
    delivery_charge_cents: 0,
    delivery_cost_cents: 0,
    subtotal_cents: 1800,
    purchase_cents: 1000,
    items: [
      {
        variant_id: "v",
        title: "Synthetic set",
        color: "Navy Blue",
        size: "12 Years",
        qty: 1,
        unit_cents: 1800,
      },
    ],
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const method = options.method || "GET";
    const data = options.body && JSON.parse(options.body);
    requests.push({ url, method, data });
    if (method === "POST")
      return Response.json({ id: "held" }, { status: 201 });
    if (method === "PATCH") {
      order.on_hold = Number(data.on_hold);
      order.hold_note = data.hold_note;
      return Response.json({ ok: true });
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
        catalog: {
          products: [
            {
              id: "p",
              title: "Synthetic set",
              category: "Pajamas",
              image: "/p.jpg",
              price_cents: 1800,
              variants: [
                { id: "v", size: "12 Years", color: "Navy Blue", stock: 10 },
              ],
            },
          ],
        },
        refresh: async () => {},
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const control = (label, type = "input") =>
    root
      .findAllByType("label")
      .find(
        (node) =>
          node.children.some(
            (child) => typeof child === "string" && child.includes(label),
          ) &&
          node
            .findAllByType(type)
            .some((field) => typeof field.props.onChange === "function"),
      )
      .findByType(type);
  for (const [label, value] of [
    ["اسم الزبونة", "Synthetic Customer"],
    ["رقم الواتساب", "70000001"],
    ["المنطقة والعنوان", "Test"],
  ])
    await act(async () => control(label).props.onChange({ target: { value } }));
  await act(async () =>
    root
      .findAllByType("button")
      .find((button) =>
        button
          .findAllByType("span")
          .some((span) => span.children.includes("Synthetic set")),
      )
      .props.onClick({
        currentTarget: {
          closest: () => ({
            open: true,
            querySelector: () => ({ focus() {} }),
          }),
        },
      }),
  );
  await act(async () =>
    control("القياس واللون", "select").props.onChange({
      target: { value: "v" },
    }),
  );
  await act(async () =>
    control("حالة الطلب الجديد", "select").props.onChange({
      target: { value: "on_hold" },
    }),
  );
  await act(async () =>
    control("سبب التعليق").props.onChange({ target: { value: "ناقص قطعة" } }),
  );
  await act(async () =>
    control("ملاحظات التوصيل والتبديل", "textarea").props.onChange({
      target: { value: order.delivery_note },
    }),
  );
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  const post = requests.find((request) => request.method === "POST");
  assert.equal(post.data.delivery_note, order.delivery_note);
  assert.ok(textOf(root.findByType("article")).includes(order.delivery_note));
  assert.equal(post.data.on_hold, true);
  assert.equal(post.data.hold_note, "ناقص قطعة");
  assert.equal(post.data.items[0].variant_id, "v");
  assert.match(textOf(root.findByType("article")), /On hold/);
  const dispatch = () =>
    root
      .findAllByType("button")
      .find((button) => button.children.includes("جهّز للتسليم بإيدي"));
  assert.equal(dispatch().props.disabled, true);
  await act(async () =>
    root
      .findAllByType("button")
      .find((button) => button.children.includes("جاهز للإرسال — فكّ التعليق"))
      .props.onClick(),
  );
  const patch = requests.find((request) => request.method === "PATCH");
  assert.equal(patch.data.on_hold, false);
  assert.equal(patch.data.expected_on_hold, true);
  assert.equal(dispatch().props.disabled, false);
  await act(async () =>
    root
      .findAllByType("button")
      .find((button) => button.children.includes("تعديل الطلب"))
      .props.onClick(),
  );
  assert.equal(
    control("ملاحظات التوصيل والتبديل", "textarea").props.value,
    order.delivery_note,
  );
  await act(async () =>
    control("ملاحظات التوصيل والتبديل", "textarea").props.onChange({
      target: { value: "Changed note" },
    }),
  );
  await act(async () =>
    root
      .findAllByType("form")
      .find((form) =>
        form
          .findAllByType("h4")
          .some((h) => h.children.includes("تعديل الطلب")),
      )
      .props.onSubmit({ preventDefault() {} }),
  );
  assert.equal(
    requests.find(
      (request) => request.method === "PATCH" && request.data.action === "edit",
    ).data.delivery_note,
    "Changed note",
  );
});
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
  assert.match(rows[1], /بانتظار تأكيد طلب الموقع/);
  assert.match(rows[1], /غير محدّد/);
  assert.ok(
    root.findAllByType("select").some((select) => select.props.value === ""),
  );
  await act(async () =>
    root
      .findAllByType("select")
      .find((select) =>
        select
          .findAllByType("option")
          .some((option) => option.props.value === "on_hold"),
      )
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
  assert.match(textOf(root), /ما في طلبات مطابقة للبحث والحالة والتاريخ/);
});

test("history search submits server filters, keeps search across pages and dates, and clears it without edits", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    requests.push({ url, method: options.method || "GET" });
    return Response.json(
      url.includes("whatsapp-costs")
        ? { costs: [] }
        : { orders: [], more: true },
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
  const button = (text) =>
    root.findAllByType("button").find((b) => b.children.includes(text));
  await act(async () => button("الطلبات والتحصيل").props.onClick());
  const input = () =>
    root.findByProps({ placeholder: "مثلاً: رنا أو 03 123 456" });
  await act(async () => input().props.onChange({ target: { value: "Rana" } }));
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  const params = () =>
    new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params().get("q"), "Rana");
  assert.equal(params().get("offset"), "0");
  assert.ok(
    root
      .findAllByType("p")
      .some((p) => p.children.includes("ما في طلبات مطابقة للاسم أو الرقم.")),
  );
  await act(async () => button("التالي").props.onClick());
  assert.equal(params().get("q"), "Rana");
  assert.equal(params().get("offset"), "30");
  await act(async () =>
    root
      .findByProps({ "aria-label": "من تاريخ" })
      .props.onChange({ target: { value: "2026-12-07" } }),
  );
  assert.equal(params().get("q"), "Rana");
  assert.equal(params().get("from"), "2026-12-07");
  await act(async () =>
    root
      .findByProps({ "aria-label": "إلى تاريخ" })
      .props.onChange({ target: { value: "2026-12-09" } }),
  );
  assert.equal(params().get("to"), "2026-12-09");

  assert.equal(params().get("offset"), "0");
  await act(async () => button("مسح البحث").props.onClick());
  assert.equal(input().props.value, "");
  assert.equal(params().has("q"), false);
  assert.equal(params().get("from"), "2026-12-07");
  assert.ok(requests.every((r) => r.method === "GET"));
});

test("customer tab searches names and keeps search, status and event-date filters across pages", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    requests.push({ url, method: options.method || "GET" });
    const report = makeReport();
    report.more = true;
    report.orders[0].dispatched_at = Date.parse("2026-12-07T07:00:00Z") / 1000;
    report.orders[0].delivered_at = Date.parse("2026-12-08T09:00:00Z") / 1000;
    return Response.json(
      url.includes("whatsapp-costs") ? { costs: [] } : report,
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
  await act(async () => button("الزبونات").props.onClick());
  assert.match(textOf(root.findByType("tbody")), /تسجيل:/);
  assert.match(textOf(root.findByType("tbody")), /طلع مع الدليفري:/);
  assert.match(textOf(root.findByType("tbody")), /تم التسليم:/);
  await act(async () =>
    root
      .findByProps({ placeholder: "اسم الزبونة أو رقم الهاتف" })
      .props.onChange({ target: { value: "Rana" } }),
  );
  await act(async () =>
    root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  await act(async () =>
    select("حالة الطلب").props.onChange({ target: { value: "dispatched" } }),
  );
  await act(async () =>
    select("نوع التاريخ").props.onChange({ target: { value: "dispatched" } }),
  );
  await act(async () =>
    root
      .findByProps({ "aria-label": "من تاريخ" })
      .props.onChange({ target: { value: "2026-12-07" } }),
  );
  const params = () =>
    new URL(requests.at(-1).url, "https://test").searchParams;
  assert.equal(params().get("q"), "Rana");
  assert.equal(params().get("status"), "dispatched");
  assert.equal(params().get("date_basis"), "dispatched");
  assert.equal(params().get("from"), "2026-12-07");
  await act(async () =>
    root
      .findByProps({ "aria-label": "إلى تاريخ" })
      .props.onChange({ target: { value: "2026-12-09" } }),
  );
  assert.equal(params().get("to"), "2026-12-09");

  assert.equal(params().get("offset"), "0");
  await act(async () => button("التالي").props.onClick());
  assert.equal(params().get("offset"), "50");
  assert.equal(params().get("q"), "Rana");
  await act(async () => button("مسح البحث").props.onClick());
  assert.equal(params().has("q"), false);
  assert.equal(params().get("offset"), "0");
  assert.equal(params().get("from"), "2026-12-07");
  assert.equal(params().get("status"), "dispatched");
  await act(async () => button("كل التواريخ").props.onClick());
  assert.equal(params().has("from"), false);
  assert.equal(params().has("to"), false);
  assert.ok(requests.every((r) => r.method === "GET"));
});

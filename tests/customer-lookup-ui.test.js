import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";

const compiled = await build({
  stdin: {
    contents:
      "export {default as Sales} from './src/components/WhatsAppSales.jsx'; export {default as Lookup} from './src/components/CustomerLookup.jsx';",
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
const { Sales, Lookup } = module.exports;

test("order profit excludes delivery while collection includes it", async (t) => {
  const orders = [
    { id: "first", subtotal_cents: 3400, purchase_cents: 2400, delivery_cost_cents: 0 },
    { id: "second", subtotal_cents: 4500, purchase_cents: 3000, delivery_cost_cents: 700 },
    { id: "unknown", subtotal_cents: 1000, purchase_cents: null, delivery_cost_cents: 0 },
  ].map((order) => ({
    customer_name: "Synthetic Customer", phone: "+96170000001", address: "Test",
    status: "delivered", created_at: 1, collected_at: null,
    delivery_charge_cents: 500, items: [], ...order,
  }));
  t.mock.method(globalThis, "fetch", async (url) => Response.json(
    url.includes("whatsapp-costs") ? { costs: [] } : { orders, more: false },
  ));
  let renderer;
  await act(async () => { renderer = create(React.createElement(Sales, {
    catalog: { products: [] }, refresh: async () => {},
  })); });
  t.after(() => act(() => renderer.unmount()));
  await act(async () => renderer.root.findAllByType("button")
    .find((button) => button.children.includes("الطلبات والتحصيل")).props.onClick());
  const textOf = (node) => typeof node === "string" ? node : (node.children || []).map(textOf).join("");
  const articles = renderer.root.findAllByType("article").map(textOf);
  assert.match(articles[0], /ربح الطلب \$10\.00/);
  assert.match(articles[0], /بانتظار التحصيل · \$39\.00/);
  assert.match(articles[1], /ربح الطلب \$15\.00/);
  assert.match(articles[1], /بانتظار التحصيل · \$50\.00/);
  assert.match(articles[2], /ربح الطلب غير محدّد/);
});
const saved = {
  customer_name: "Synthetic Customer",
  phone: "+96170000001",
  city: "Baabda",
  address: "Test street",
};
const response = (customers) => Response.json({ customers, more: false });
const field = (root, label) =>
  root
    .findAllByType("label")
    .find((n) => n.children.includes(label))
    .findByType("input");
const searchButton = (root) =>
  root.findAllByType("button").find((n) => n.children.includes("بحث عن زبونة"));

test("choosing a prior customer fills editable contact fields without creating or changing an order", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, method: options.method || "GET" });
    return url.includes("whatsapp-costs")
      ? Response.json({ costs: [] })
      : response([saved]);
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
    field(root, "ابحث بالاسم أو رقم الواتساب").props.onChange({
      target: { value: "Synthetic" },
    }),
  );
  await act(async () => searchButton(root).props.onClick());
  assert.equal(field(root, "اسم الزبونة").props.value, "");
  const selection = root
    .findAllByType("button")
    .find((n) =>
      n.findAllByType("span").some((s) => s.children.includes(saved.phone)),
    );
  await act(async () => selection.props.onClick());
  for (const [label, key] of [
    ["اسم الزبونة", "customer_name"],
    ["رقم الواتساب", "phone"],
    ["المدينة", "city"],
    ["المنطقة والعنوان", "address"],
  ])
    assert.equal(field(root, label).props.value, saved[key]);
  await act(async () =>
    field(root, "المنطقة والعنوان").props.onChange({
      target: { value: "Updated street" },
    }),
  );
  assert.equal(field(root, "المنطقة والعنوان").props.value, "Updated street");
  assert.ok(requests.every((r) => r.method === "GET"));
});

test("lookup ignores stale search results and Enter does not submit the new-order form", async (t) => {
  let resolveOld;
  const picked = [];
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
  );
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Lookup, { onPick: (x) => picked.push(x) }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  await act(async () =>
    field(root, "ابحث بالاسم أو رقم الواتساب").props.onChange({
      target: { value: "Old" },
    }),
  );
  let prevented = false;
  await act(async () =>
    field(root, "ابحث بالاسم أو رقم الواتساب").props.onKeyDown({
      key: "Enter",
      preventDefault() {
        prevented = true;
      },
    }),
  );
  assert.equal(prevented, true);
  await act(async () =>
    field(root, "ابحث بالاسم أو رقم الواتساب").props.onChange({
      target: { value: "Different" },
    }),
  );
  await act(async () => resolveOld(response([saved])));
  assert.equal(root.findAllByType("li").length, 0);
  assert.equal(picked.length, 0);
});

test("empty results and lookup failures leave manual customer entry available", async (t) => {
  let fail = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (fail) throw Error("Offline");
    return response([]);
  });
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Lookup, {
        onPick: () => {
          throw Error("Must not pick");
        },
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  await act(async () =>
    field(root, "ابحث بالاسم أو رقم الواتساب").props.onChange({
      target: { value: "Nobody" },
    }),
  );
  await act(async () => searchButton(root).props.onClick());
  assert.match(
    root.findByProps({ role: "status" }).children.join(""),
    /ما لقينا/,
  );
  fail = true;
  await act(async () => searchButton(root).props.onClick());
  assert.match(
    root.findByProps({ role: "status" }).children.join(""),
    /Offline/,
  );
  assert.ok(
    root.findAllByType("button").every((b) => b.props.type === "button"),
  );
});

test("order image picker filters all products by canonical categories without selecting a product", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ costs: [] }));
  const product = (id, category, stock) => ({
    id,
    title: id,
    category,
    image: `/${id}.jpg`,
    price_cents: 2000,
    variants: [
      { id: `${id}-variant`, color: "White", size: "Free Size", stock },
    ],
  });
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Sales, {
        catalog: {
          products: [
            product("knit", "Knitwear", 2),
            product("pj", "Pajamas & Sleepwear — Women", 1),
            product("empty", "Sets", 0),
          ],
        },
        refresh: async () => {},
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const group = root.findByProps({ "aria-label": "أقسام اختيار المنتج" });
  const categoryButton = (label) =>
    group
      .findAllByType("button")
      .find((button) =>
        button.findAllByType("bdi").some((bdi) => bdi.children.includes(label)),
      );
  assert.ok(categoryButton("Pajamas & Sleepwear — Women"));
  assert.equal(categoryButton("Pajamas & Sleepwear"), undefined);
  assert.ok(categoryButton("Sets"));
  const panel = { open: true, querySelector: () => ({ focus() {} }) };
  await act(async () =>
    categoryButton("Knitwear").props.onClick({
      currentTarget: { closest: () => panel },
    }),
  );
  const cards = root.findByType("ul");
  assert.deepEqual(
    cards.findAllByType("img").map((img) => img.props.src),
    ["/knit.jpg"],
  );
  assert.equal(panel.open, false);
  assert.ok(
    root
      .findAllByType("summary")
      .some((n) => n.children.includes("اختار من المخزون بالصور")),
  );
  await act(async () =>
    categoryButton("Pajamas & Sleepwear — Women").props.onClick({
      currentTarget: { closest: () => panel },
    }),
  );
  assert.deepEqual(
    root
      .findByType("ul")
      .findAllByType("img")
      .map((img) => img.props.src),
    ["/pj.jpg"],
  );
  await act(async () =>
    categoryButton("كل المنتجات").props.onClick({
      currentTarget: { closest: () => panel },
    }),
  );
  assert.equal(root.findByType("ul").findAllByType("li").length, 3);
});

test("cotton categories open as one parent with All and audience filters in orders and inventory", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ costs: [] }));
  const products = ["Men", "Women", "Boys", "Girls"].map((audience) => ({
    id: audience,
    title: audience,
    category: `Cotton & Underwear — ${audience}`,
    image: `/${audience}.jpg`,
    price_cents: 350,
    variants: [{ id: `${audience}-v`, color: "White", size: "M", stock: 1 }],
  }));
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Sales, {
        catalog: { products },
        refresh: async () => {},
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const panel = { open: true, querySelector: () => ({ focus() {} }) };
  const event = { currentTarget: { closest: () => panel } };
  const button = (group, name) =>
    group
      .findAllByType("button")
      .find((b) =>
        b.findAllByType("bdi").some((n) => n.children.includes(name)),
      );
  for (const label of ["أقسام اختيار المنتج", "أقسام المخزون"]) {
    if (label === "أقسام المخزون") {
      await act(async () =>
        root
          .findAllByType("button")
          .find((b) => b.children.includes("المخزون والكلفة"))
          .props.onClick(),
      );
    }
    const group = root.findByProps({ "aria-label": label });
    assert.equal(
      group
        .findAllByType("button")
        .filter((b) =>
          b
            .findAllByType("bdi")
            .some((n) => String(n.children[0]).startsWith("Cotton")),
        ).length,
      1,
    );
    await act(async () =>
      button(group, "Cotton & Underwear").props.onClick(event),
    );
    const children = root.findByProps({
      "aria-label": "فئات Cotton & Underwear",
    });
    assert.deepEqual(
      children.findAllByType("bdi").map((n) => n.children[0]),
      ["All", "Men", "Women", "Boys", "Girls"],
    );
    await act(async () => button(children, "Women").props.onClick(event));
    assert.equal(button(children, "Women").props["aria-pressed"], true);
    if (label === "أقسام اختيار المنتج") {
      assert.deepEqual(
        root
          .findByType("ul")
          .findAllByType("img")
          .map((n) => n.props.src),
        ["/Women.jpg"],
      );
    }
    await act(async () => button(children, "All").props.onClick(event));
    assert.equal(button(children, "All").props["aria-pressed"], true);
  }
});

test('orders and inventory expose only four sleepwear audience buttons and filter each separately', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({costs: []}));
  const products = ['Women','Men','Boys','Girls'].map(name => ({
    id: name, title: name, category: `Pajamas & Sleepwear — ${name}`,
    image: `/${name}.jpg`, price_cents: 1500,
    variants: [{id: `${name}-v`, size: 'M', color: 'Grey', stock: 1}],
  }));
  let renderer;
  await act(async () => { renderer = create(React.createElement(Sales, {
    catalog: {products}, refresh: async () => {},
  })); });
  t.after(() => act(() => renderer.unmount()));
  const root=renderer.root;
  const event={currentTarget:{closest:()=>({open:true,querySelector:()=>({focus(){}})})}};
  for (const label of ['أقسام اختيار المنتج','أقسام المخزون']) {
    if (label==='أقسام المخزون') await act(async()=>root.findAllByType('button').find(b=>b.children.includes('المخزون والكلفة')).props.onClick());
    const group=root.findByProps({'aria-label':label});
    const names=group.findAllByType('bdi').map(n=>n.children[0]).filter(n=>n.startsWith('Pajamas'));
    assert.deepEqual(names, products.map(p=>p.category));
    for (const p of products) {
      const button=group.findAllByType('button').find(b=>b.findAllByType('bdi').some(n=>n.children.includes(p.category)));
      await act(async()=>button.props.onClick(event));
      assert.equal(button.props['aria-pressed'],true);
      if (label==='أقسام اختيار المنتج') assert.deepEqual(root.findByType('ul').findAllByType('img').map(i=>i.props.src),[p.image]);
      else {
        const text=root.findAllByType('summary').flatMap(s=>s.findAllByType('bdi').map(n=>n.children[0]));
        assert.ok(text.includes(p.title));
        for (const other of products.filter(o=>o!==p)) assert.ok(!text.includes(other.title));
      }
    }
  }
});

test('inventory selling price form sends only the price and refreshes the catalog', async (t) => {
  const writes=[]; let refreshes=0;
  t.mock.method(globalThis,'fetch',async (url,options={})=>{
    if(options.method==='PUT') writes.push(JSON.parse(options.body));
    return Response.json({costs:[],ok:true});
  });
  const p={id:'price-product',title:'Pajama',category:'Pajamas & Sleepwear — Women',image:'/p.jpg',price_cents:1500,variants:[{id:'v',size:'M',color:'Blue',stock:3}]};
  let renderer;
  await act(async()=>{renderer=create(React.createElement(Sales,{catalog:{products:[p]},refresh:async()=>{refreshes++}}));});
  t.after(()=>act(()=>renderer.unmount()));
  const root=renderer.root;
  await act(async()=>root.findAllByType('button').find(b=>b.children.includes('المخزون والكلفة')).props.onClick());
  const form=root.findAllByType('form').find(f=>f.findAllByType('button').some(b=>b.children.includes('احفظ سعر المبيع')));
  const beforeSave = refreshes;
  assert.equal(form.findByType('input').props.value,'15');
  await act(async()=>form.findByType('input').props.onChange({target:{value:'18.50'}}));
  await act(async()=>form.props.onSubmit({preventDefault(){}}));
  assert.deepEqual(writes,[{action:'price',product_id:'price-product',price_cents:1850,expected_price_cents:1500}]);
  assert.equal(refreshes,beforeSave + 1);
});

test("unisex Kids pajamas appear in Boys and Girls in orders and inventory, including zero-stock sizes", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ costs: [] }));
  const p = {
    id: "kids-christmas",
    title: "Kids Red Christmas Pajamas",
    category: "Pajamas & Sleepwear — Kids",
    image: "/kids.jpg",
    price_cents: 800,
    variants: [
      { id: "two", size: "2 Years", color: "Red", stock: 2 },
      { id: "four", size: "4 Years", color: "Red", stock: 0 },
    ],
  };
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(Sales, {
        catalog: { products: [p] },
        refresh: async () => {},
      }),
    );
  });
  t.after(() => act(() => renderer.unmount()));
  const root = renderer.root;
  const event = {
    currentTarget: {
      closest: () => ({ open: true, querySelector: () => ({ focus() {} }) }),
    },
  };
  for (const audience of ["Boys", "Girls"]) {
    const group = root.findByProps({ "aria-label": "أقسام اختيار المنتج" });
    const button = group
      .findAllByType("button")
      .find((b) =>
        b
          .findAllByType("bdi")
          .some((n) =>
            n.children.includes("Pajamas & Sleepwear — " + audience),
          ),
      );
    assert.ok(button);
    await act(async () => button.props.onClick(event));
    assert.deepEqual(
      root
        .findByType("ul")
        .findAllByType("img")
        .map((i) => i.props.src),
      [p.image],
    );
  }
  await act(async () =>
    root.findByType("ul").findByType("button").props.onClick(event),
  );
  const select = root
    .findAllByType("select")
    .find((n) =>
      n.findAllByType("option").some((o) => o.props.value === "four"),
    );
  const option = (id) =>
    select.findAllByType("option").find((o) => o.props.value === id);
  assert.equal(option("two").props.disabled, false);
  assert.equal(option("four").props.disabled, true);
  assert.match(option("four").children.join(""), /0.*نفد المخزون/);
  await act(async () =>
    renderer.update(
      React.createElement(Sales, {
        catalog: {
          products: [
            { ...p, variants: p.variants.map((v) => ({ ...v, stock: 2 })) },
          ],
        },
        refresh: async () => {},
      }),
    ),
  );
  assert.equal(option("four").props.disabled, false);
  assert.match(option("four").children.join(""), /2/);
  await act(async () =>
    root
      .findAllByType("button")
      .find((b) => b.children.includes("المخزون والكلفة"))
      .props.onClick(),
  );
  const inventory = root.findByProps({ "aria-label": "أقسام المخزون" });
  for (const audience of ["Boys", "Girls"]) {
    const b = inventory
      .findAllByType("button")
      .find((b) =>
        b
          .findAllByType("bdi")
          .some((n) =>
            n.children.includes("Pajamas & Sleepwear — " + audience),
          ),
      );
    await act(async () => b.props.onClick(event));
    assert.ok(
      root
        .findAllByType("summary")
        .some((s) =>
          s.findAllByType("bdi").some((n) => n.children.includes(p.title)),
        ),
    );
  }
});

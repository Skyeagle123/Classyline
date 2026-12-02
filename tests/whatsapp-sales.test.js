import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("customer lookup searches all order history, deduplicates by phone and returns only the latest contact details", async () => {
  const DB = database();
  const insert = DB.sqlite.prepare(`INSERT INTO whatsapp_sales
    (id,request_hash,customer_name,phone,city,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day)
    VALUES (?,'synthetic',?,?,?,?,0,0,'confirmed',?,'2026-11-28')`);
  insert.run(
    "old",
    "Rana Example",
    "+96170000001",
    "Old City",
    "Old Address",
    1,
  );
  insert.run(
    "new",
    "Rana Example",
    "+96170000001",
    "Baabda",
    "New Address",
    100,
  );
  insert.run(
    "same-name",
    "Rana Example",
    "+96170000002",
    "Beirut",
    "Other Address",
    90,
  );
  insert.run(
    "arabic",
    "رنا مثال",
    "+9613123456",
    "Hazmieh",
    "Arabic Address",
    80,
  );
  for (let i = 0; i < 40; i++)
    insert.run(
      "noise-" + i,
      "Unrelated " + i,
      "+96171" + String(i).padStart(6, "0"),
      "City",
      "Address",
      200 + i,
    );
  DB.sqlite.exec(`UPDATE regions SET fee_cents=0 WHERE id='beirut';
    INSERT INTO orders(id,reference,idempotency_key,request_hash,customer_name,phone,address,region_id,delivery_cents,subtotal_cents,channel,status,created_at,reservation_expires_at)
    VALUES('web','REF','key','synthetic','Website Customer','+96170000003','Web Address','beirut',0,0,'cod','confirmed',unixepoch(),unixepoch()+1800);`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES (?,unixepoch()+3600)")
    .run(await digest("lookup-test"));
  const snapshot = JSON.stringify(
    DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
  );
  const call = (query, auth = true) =>
    handle(
      new Request(
        "https://store.test/api/admin/whatsapp-sales?customer=" +
          encodeURIComponent(query),
        {
          headers: auth ? { Cookie: "__Host-cl_session=lookup-test" } : {},
        },
      ),
      { DB },
    );
  assert.equal((await call("Rana", false)).status, 401);
  let data = await (await call("rAnA")).json();
  assert.equal(data.customers.length, 2);
  assert.deepEqual(data.customers[0], {
    customer_name: "Rana Example",
    phone: "+96170000001",
    city: "Baabda",
    address: "New Address",
  });
  assert.deepEqual(Object.keys(data.customers[0]).sort(), [
    "address",
    "city",
    "customer_name",
    "phone",
  ]);
  assert.equal((await (await call("رنا")).json()).customers.length, 1);
  assert.equal(
    (await (await call("03 123 456")).json()).customers[0].phone,
    "+9613123456",
  );
  assert.equal(
    (await (await call("٠٣١٢٣٤٥٦")).json()).customers[0].phone,
    "+9613123456",
  );
  assert.equal(
    (await (await call("00961 70 000 001")).json()).customers.length,
    1,
  );
  assert.equal(
    (await (await call("Website")).json()).customers[0].address,
    "Web Address",
  );
  assert.deepEqual((await (await call("%")).json()).customers, []);
  assert.deepEqual(
    (await (await call("Rana' OR 1=1 --")).json()).customers,
    [],
  );
  assert.equal((await call("x".repeat(101))).status, 400);
  data = await (await call("Unrelated")).json();
  assert.equal(data.customers.length, 10);
  assert.equal(data.more, true);
  assert.deepEqual(await (await call("No matches")).json(), {
    customers: [],
    more: false,
  });
  assert.equal(
    JSON.stringify(
      DB.sqlite.prepare("SELECT * FROM whatsapp_sales ORDER BY id").all(),
    ),
    snapshot,
  );
});

test("product cost migration carries matching variant costs and leaves conflicting costs unset", () => {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of [
    "0001_storefront.sql",
    "0002_checkout_recovery.sql",
    "0003_catalog_import.sql",
    "0004_whatsapp_sales.sql",
  ])
    sqlite.exec(
      readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"),
    );
  sqlite.exec(`
    INSERT INTO products VALUES ('p','Pajama','Pajamas','','/p.jpg',2200,1),
      ('q','Dress','Dresses','','/q.jpg',2200,1);
    INSERT INTO variants VALUES ('a','p','S','Pink',1),('b','p','M','Blue',1),
      ('c','q','S','Pink',1),('d','q','M','Blue',1);
    INSERT INTO variant_purchase_costs VALUES ('a',1000),('b',1000),('c',1000),('d',1200);
  `);
  sqlite.exec(
    readFileSync(
      new URL("../migrations/0005_product_purchase_costs.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(
    sqlite
      .prepare("SELECT * FROM product_purchase_costs")
      .all()
      .map((row) => ({ ...row })),
    [{ product_id: "p", cost_cents: 1000 }],
  );
});

test("WhatsApp orders share catalog stock, preserve transaction prices, and restore sellable returns", async () => {
  const DB = database();
  const origin = "https://classyline.test";
  DB.sqlite.exec(`
    INSERT INTO products VALUES ('p','Pajama','Pajamas','','/p.jpg',2200,1);
    INSERT INTO variants VALUES ('s','p','S','Pink',3),('m','p','M','Pink',1);
  `);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES (?,unixepoch()+3600)")
    .run(await digest("session-test"));
  function call(path, method = "GET", data, authenticated = true) {
    return handle(
      new Request(origin + "/api" + path, {
        method,
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          ...(authenticated
            ? { Cookie: "__Host-cl_session=session-test" }
            : {}),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      { DB },
    );
  }
  const path = "/admin/whatsapp-sales";
  const order = {
    id: "whatsapp-test",
    customer_name: "Test Customer",
    phone: "70000000",
    address: "Test Address",
    city: "Beirut",
    delivery_charge_cents: 200,
    delivery_cost_cents: 300,
    items: [{ variant_id: "s", qty: 2, unit_cents: 2100 }],
  };
  const stock = () =>
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='s'").get().stock;
  assert.equal((await call(path, "GET", undefined, false)).status, 401);
  assert.equal((await call(path, "POST", order, false)).status, 401);
  assert.equal(
    (await call(path, "PUT", { product_id: "p", cost_cents: 1100 })).status,
    200,
  );
  assert.deepEqual((await (await call("/admin/whatsapp-costs")).json()).costs, [
    { product_id: "p", cost_cents: 1100 },
  ]);
  assert.equal(
    (
      await call(path, "PUT", {
        action: "stock",
        variant_id: "s",
        stock: 4,
        expected_stock: 3,
      })
    ).status,
    200,
  );
  assert.equal(stock(), 4);
  assert.equal(
    (
      await call(path, "PUT", {
        action: "stock",
        variant_id: "s",
        stock: 5,
        expected_stock: 3,
      })
    ).status,
    409,
  );
  assert.equal(stock(), 4);
  assert.equal(
    DB.sqlite
      .prepare(
        "SELECT count(*) n FROM audit WHERE action='inventory.stock_edit'",
      )
      .get().n,
    1,
  );
  assert.equal((await call(path, "POST", order)).status, 201);
  assert.equal((await call(path, "POST", order)).status, 201);
  assert.equal(stock(), 2);
  const catalog = await (
    await call("/catalog", "GET", undefined, false)
  ).json();
  assert.equal(catalog.products[0].variants.find((v) => v.id === "s").stock, 2);
  assert.doesNotMatch(JSON.stringify(catalog), /cost_cents|Test Customer/);
  assert.equal(
    (await call(path, "POST", { ...order, customer_name: "Changed" })).status,
    409,
  );
  const conflict = {
    ...order,
    id: "too-many",
    items: [
      { variant_id: "s", qty: 1, unit_cents: 2200 },
      { variant_id: "m", qty: 2, unit_cents: 2200 },
    ],
  };
  assert.equal((await call(path, "POST", conflict)).status, 409);
  assert.equal(stock(), 2);
  assert.equal(
    (await call(path, "PUT", { product_id: "p", cost_cents: 1500 })).status,
    200,
  );
  const { orders } = await (await call(path)).json();
  assert.equal(orders.length, 1);
  assert.equal(orders[0].city, "Beirut");
  assert.equal(orders[0].subtotal_cents, 4200);
  assert.equal(orders[0].purchase_cents, 2200);
  assert.equal(orders[0].items[0].variant_id, "s");
  const edit = {
    action: "edit",
    id: order.id,
    customer_name: "Updated Customer",
    phone: "71111111",
    address: "Updated Address",
    city: "Baabda",
    delivery_charge_cents: 500,
    delivery_cost_cents: 400,
    items: [{ variant_id: "m", qty: 1, unit_cents: 2500 }],
  };
  assert.equal((await call(path, "PATCH", edit)).status, 200);
  assert.equal(stock(), 4);
  assert.equal(
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='m'").get().stock,
    0,
  );
  const edited = (await (await call(path)).json()).orders[0];
  assert.equal(edited.customer_name, "Updated Customer");
  assert.equal(edited.phone, "+96171111111");
  assert.equal(edited.address, "Updated Address");
  assert.equal(edited.city, "Baabda");
  assert.equal(edited.delivery_charge_cents, 500);
  assert.equal(edited.delivery_cost_cents, 400);
  assert.equal(edited.subtotal_cents, 2500);
  assert.equal(edited.items[0].variant_id, "m");
  assert.equal(edited.items[0].qty, 1);
  assert.equal(edited.purchase_cents, 1500);
  assert.equal(
    DB.sqlite
      .prepare("SELECT count(*) n FROM audit WHERE action='whatsapp_sale.edit'")
      .get().n,
    1,
  );
  assert.equal(
    (
      await call(path, "PATCH", {
        ...edit,
        items: [{ variant_id: "s", qty: 5, unit_cents: 1 }],
      })
    ).status,
    409,
  );
  assert.equal(stock(), 4);
  assert.equal(
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='m'").get().stock,
    0,
  );
  const advance = (id, from, status) =>
    call(path, "PATCH", { id, from, status });
  assert.equal(
    (await advance(order.id, "confirmed", "dispatched")).status,
    200,
  );
  assert.equal(
    (
      await call(path, "PATCH", {
        ...edit,
        items: [{ variant_id: "m", qty: 1, unit_cents: 2600 }],
      })
    ).status,
    200,
  );
  assert.equal((await advance(order.id, "dispatched", "returned")).status, 200);
  assert.equal((await advance(order.id, "dispatched", "returned")).status, 409);
  assert.equal(
    DB.sqlite.prepare("SELECT stock FROM variants WHERE id='m'").get().stock,
    1,
  );
  assert.equal((await call(path, "PATCH", edit)).status, 409);
  const delivered = { ...order, id: "delivered" };
  assert.equal((await call(path, "POST", delivered)).status, 201);
  assert.equal(
    (await advance(delivered.id, "confirmed", "dispatched")).status,
    200,
  );
  assert.equal(
    (await advance(delivered.id, "dispatched", "delivered")).status,
    200,
  );
  assert.equal(
    (await advance(delivered.id, "delivered", "collected")).status,
    200,
  );
  assert.equal(
    (await advance(delivered.id, "delivered", "collected")).status,
    409,
  );
  assert.equal(stock(), 2);
  const saved = await (await call(path)).json();
  assert.ok(saved.orders.find((o) => o.id === delivered.id).collected_at);
  const day = DB.sqlite
    .prepare("SELECT business_day FROM whatsapp_sales WHERE id = ?")
    .get(delivered.id).business_day;
  const report = await (await call(path + "?day=" + day)).json();
  assert.equal(report.summary.delivered_count, 1);
  assert.equal(report.summary.profit_cents, 1200);
  assert.equal(report.summary.outstanding_cents, 0);
  for (const deliveryCost of [0, 500, 700]) {
    DB.sqlite.prepare("UPDATE whatsapp_sales SET delivery_cost_cents = ? WHERE id = ?")
      .run(deliveryCost, delivered.id);
    const revised = await (await call(path + "?day=" + day)).json();
    assert.equal(revised.summary.profit_cents, 1200);
    assert.equal(revised.summary.sales_cents, 4200);
    assert.equal(revised.summary.delivery_cents, deliveryCost);
  }
  const products = await (
    await call(path + "?report=products&day=" + day)
  ).json();
  assert.equal(products.products.length, 1);
  const month = day.slice(0, 7);
  const monthlyReport = await (
    await call(path + "?report=products&month=" + month)
  ).json();
  assert.deepEqual(monthlyReport, products);
  assert.equal(
    (await call(path + "?report=products&month=2026-13")).status,
    400,
  );
  assert.equal(
    (await call(path + "?report=products&month=" + month + "&day=" + day))
      .status,
    400,
  );
  assert.equal(products.products[0].image, "/p.jpg");
  assert.equal(products.products[0].unit_cents, 2100);
  assert.equal(products.products[0].cost_cents, 1500);
  assert.deepEqual(products.totals, {
    quantity: 2,
    sales_cents: 4200,
    known_cost_cents: 3000,
    known_profit_cents: 1200,
    missing_quantity: 0,
  });
});

test('inventory selling price edits require auth, reject stale values and preserve old sales and stock', async () => {
  const DB=database(), origin='https://classyline.test';
  DB.sqlite.exec("INSERT INTO products VALUES ('p','Pajama','Pajamas','','/p.jpg',1500,1); INSERT INTO variants VALUES ('v','p','M','Blue',5);");
  DB.sqlite.prepare('INSERT INTO sessions VALUES (?,unixepoch()+3600)').run(await digest('price-test'));
  const call=(path,method='GET',data,auth=true)=>handle(new Request(origin+'/api'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(auth?{Cookie:'__Host-cl_session=price-test'}:{})},body:data===undefined?undefined:JSON.stringify(data)}),{DB});
  const path='/admin/whatsapp-sales';
  const price={action:'price',product_id:'p',price_cents:1800,expected_price_cents:1500};
  assert.equal((await call(path,'PUT',price,false)).status,401);
  assert.equal((await call(path,'POST',{id:'old-price-order',customer_name:'Test',phone:'70000000',city:'Beirut',address:'Test',delivery_charge_cents:0,delivery_cost_cents:0,items:[{variant_id:'v',qty:1,unit_cents:1400}]})).status,201);
  const stock=DB.sqlite.prepare("SELECT stock FROM variants WHERE id='v'").get().stock;
  for(const invalid of [-1,1.5,100000001]) assert.equal((await call(path,'PUT',{...price,price_cents:invalid})).status,400);
  assert.equal((await call(path,'PUT',price)).status,200);
  assert.equal((await call(path,'PUT',{...price,price_cents:2000})).status,409);
  assert.equal(DB.sqlite.prepare("SELECT price_cents FROM products WHERE id='p'").get().price_cents,1800);
  assert.equal(DB.sqlite.prepare("SELECT stock FROM variants WHERE id='v'").get().stock,stock);
  assert.equal(DB.sqlite.prepare("SELECT unit_cents FROM whatsapp_sale_items WHERE sale_id='old-price-order'").get().unit_cents,1400);
  assert.equal(DB.sqlite.prepare("SELECT COUNT(*) n FROM audit WHERE action='inventory.price_edit'").get().n,1);
  const catalog=await (await call('/catalog')).json();
  assert.equal(catalog.products.find(p=>p.id==='p').price_cents,1800);
});

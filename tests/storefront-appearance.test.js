import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./adapter.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import {
  DEFAULT_APPEARANCE,
  appearanceColors,
} from "../shared/storefront-appearance.js";
async function fixture() {
  const DB = database();
  DB.sqlite
    .exec(`INSERT INTO products VALUES('p','Synthetic','Knitwear','','/p.jpg',2500,1); INSERT INTO variants VALUES('v','p','M','Burgundy',4); INSERT INTO product_purchase_costs VALUES('p',1800);
 INSERT INTO whatsapp_sales(id,request_hash,customer_name,phone,address,delivery_charge_cents,delivery_cost_cents,status,created_at,business_day) VALUES('s','h','Synthetic','+96170000000','Test',0,0,'delivered',100,'2026-12-09');
 INSERT INTO whatsapp_sale_items VALUES('s','v','Synthetic','M','Burgundy',2500,1800,1);`);
  DB.sqlite
    .prepare("INSERT INTO sessions VALUES(?,unixepoch()+3600)")
    .run(await digest("appearance-test"));
  const call = (
    path,
    method = "GET",
    data,
    auth = true,
    origin = "https://test",
  ) =>
    handle(
      new Request("https://test/api/" + path, {
        method,
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          ...(auth ? { Cookie: "__Host-cl_session=appearance-test" } : {}),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      { DB },
    );
  const snapshot = () =>
    JSON.stringify(
      [
        "products",
        "variants",
        "product_purchase_costs",
        "product_collections",
        "orders",
        "order_items",
        "whatsapp_sales",
        "whatsapp_sale_items",
        "mikexpress_order_positions",
      ].map((t) =>
        DB.sqlite.prepare("SELECT * FROM " + t + " ORDER BY rowid").all(),
      ),
    );
  return { DB, call, snapshot };
}
test("appearance persists separately, protects admin writes, rejects stale saves and cannot mutate business data", async () => {
  const { DB, call, snapshot } = await fixture(),
    before = snapshot();
  assert.deepEqual(
    await (await call("storefront-appearance", "GET", undefined, false)).json(),
    DEFAULT_APPEARANCE,
  );
  const payload = {
    background_color: "#ABCDEF",
    weather: "rain",
    expected_revision: 0,
  };
  assert.equal(
    (await call("admin/storefront-appearance", "PUT", payload, false)).status,
    401,
  );
  assert.equal(
    (
      await call(
        "admin/storefront-appearance",
        "PUT",
        payload,
        true,
        "https://evil.test",
      )
    ).status,
    403,
  );
  let r = await call("admin/storefront-appearance", "PUT", payload);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    background_color: "#abcdef",
    weather: "rain",
    bird_enabled: true,
    bee_mascots_enabled: true,
    revision: 1,
  });
  assert.deepEqual(
    await (await call("storefront-appearance", "GET", undefined, false)).json(),
    {
      background_color: "#abcdef",
      weather: "rain",
      bird_enabled: true,
      bee_mascots_enabled: true,
      revision: 1,
    },
  );
  assert.equal(
    (await call("admin/storefront-appearance", "PUT", payload)).status,
    409,
  );
  assert.equal(
    DB.sqlite
      .prepare(
        "SELECT COUNT(*) n FROM audit WHERE action='storefront.appearance'",
      )
      .get().n,
    1,
  );
  for (const invalid of [
    { ...payload, background_color: "red" },
    { ...payload, weather: "storm" },
    { ...payload, background_color: "#fff;url(x)" },
    { ...payload, expected_revision: -1 },
    { ...payload, stock: 100 },
    { ...payload, expected_revision: "1" },
  ])
    assert.equal(
      (await call("admin/storefront-appearance", "PUT", invalid)).status,
      400,
    );
  for (const [i, weather] of ["none", "snow", "rain"].entries())
    assert.equal(
      (
        await call("admin/storefront-appearance", "PUT", {
          background_color: "#f7f2ea",
          weather,
          expected_revision: i + 1,
        })
      ).status,
      200,
    );
  assert.equal(snapshot(), before);
});
test("old database safely serves default appearance until its additive migration exists", async () => {
  const { DB, call } = await fixture();
  DB.sqlite.exec("DROP TABLE storefront_appearance");
  assert.deepEqual(
    await (await call("storefront-appearance", "GET", undefined, false)).json(),
    DEFAULT_APPEARANCE,
  );
});
test("dark backgrounds receive light, readable text; light backgrounds retain boutique text", () => {
  assert.equal(appearanceColors("#ffffff")["--store-ink"], "#2d201e");
  assert.equal(appearanceColors("#000000")["--store-ink"], "#fff8ef");
});

test("canary can be toggled independently of all weather choices; old clients preserve it", async () => {
  const { DB, call, snapshot } = await fixture();
  const before = snapshot();
  let revision = 0;
  for (const weather of ["none", "snow", "rain"])
    for (const bird_enabled of [true, false]) {
      const response = await call("admin/storefront-appearance", "PUT", {
        background_color: "#f7f2ea",
        weather,
        bird_enabled,
        expected_revision: revision,
      });
      assert.equal(response.status, 200);
      const saved = await response.json();
      revision++;
      assert.equal(saved.bird_enabled, bird_enabled);
      assert.equal(saved.weather, weather);
      assert.equal(
        (
          await (
            await call("storefront-appearance", "GET", undefined, false)
          ).json()
        ).bird_enabled,
        bird_enabled,
      );
    }
  const legacy = await (
    await call("admin/storefront-appearance", "PUT", {
      background_color: "#ffffff",
      weather: "snow",
      expected_revision: revision,
    })
  ).json();
  revision++;
  assert.equal(legacy.bird_enabled, false);
  for (const bad of ["true", 1, null, {}])
    assert.equal(
      (
        await call("admin/storefront-appearance", "PUT", {
          background_color: "#f7f2ea",
          weather: "none",
          bird_enabled: bad,
          expected_revision: revision,
        })
      ).status,
      400,
    );
  assert.equal(
    (
      await call("admin/storefront-appearance", "PUT", {
        background_color: "#f7f2ea",
        weather: "none",
        bird_enabled: true,
        expected_revision: 0,
      })
    ).status,
    409,
  );
  assert.equal(snapshot(), before);
  assert.equal(
    JSON.parse(
      DB.sqlite
        .prepare("SELECT target FROM audit ORDER BY rowid DESC LIMIT 1")
        .get().target,
    ).bird_enabled,
    0,
  );
});

test("bee mascots persist independently and older clients preserve their switch", async () => {
  const { DB, call, snapshot } = await fixture();
  const before = snapshot();
  const payload = {
    background_color: "#ffffff",
    weather: "rain",
    bird_enabled: false,
    bee_mascots_enabled: false,
    expected_revision: 0,
  };
  const off = await (
    await call("admin/storefront-appearance", "PUT", payload)
  ).json();
  assert.equal(off.bee_mascots_enabled, false);
  const legacy = await (
    await call("admin/storefront-appearance", "PUT", {
      background_color: "#ffffff",
      weather: "snow",
      expected_revision: 1,
    })
  ).json();
  assert.equal(legacy.bee_mascots_enabled, false);
  assert.equal(legacy.bird_enabled, false);
  for (const bad of ["true", 1, null, {}])
    assert.equal(
      (
        await call("admin/storefront-appearance", "PUT", {
          ...payload,
          bee_mascots_enabled: bad,
          expected_revision: 2,
        })
      ).status,
      400,
    );
  const on = await (
    await call("admin/storefront-appearance", "PUT", {
      ...payload,
      bee_mascots_enabled: true,
      expected_revision: 2,
    })
  ).json();
  assert.equal(on.bee_mascots_enabled, true);
  assert.equal(on.weather, "rain");
  assert.equal(on.bird_enabled, false);
  assert.equal(snapshot(), before);
  assert.equal(
    JSON.parse(
      DB.sqlite
        .prepare("SELECT target FROM audit ORDER BY rowid DESC LIMIT 1")
        .get().target,
    ).bee_mascots_enabled,
    1,
  );
});

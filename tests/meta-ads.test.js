import test from "node:test";
import assert from "node:assert/strict";
import { readMetaAds } from "../server/meta-ads.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import { database } from "./adapter.js";

const now = Date.parse("2026-12-17T15:00:00Z");
const env = {
  CLASSYLINE_META_ADS_READ_TOKEN: "test-only-secret",
  CLASSYLINE_META_AD_ACCOUNT: "1234",
  CLASSYLINE_META_API_VERSION: "v27.0",
  CLASSYLINE_META_AD_RUNS: JSON.stringify([
    {
      key: "old-knit",
      title: "Holiday Sweaters",
      campaignId: "99",
      adsetIds: ["11"],
    },
    {
      key: "new-knit",
      title: "Holiday Sweaters — Renewal",
      campaignId: "99",
      adsetIds: ["12", "13"],
    },
  ]),
};
const ad = (id, set, start, end, title = "Sweaters", idCampaign = "99") => ({
  id,
  adset_id: set,
  campaign_id: idCampaign,
  name: title,
  effective_status: "ACTIVE",
  adset: {
    id: set,
    start_time: start + "T00:00:00+0200",
    end_time: end + "T00:00:00+0200",
    lifetime_budget: "500",
  },
  campaign: { id: idCampaign, name: title },
});
const stat = (a, date, spend) => ({
  ad_id: a.id,
  adset_id: a.adset_id,
  campaign_id: a.campaign_id,
  date_start: date,
  date_stop: date,
  spend,
});
const a = ad("1", "11", "2026-12-11", "2026-12-14");
const b = ad("2", "12", "2026-12-17", "2026-12-18");
const c = ad("3", "13", "2026-12-18", "2026-12-19");
const newBoost = ad(
  "4",
  "14",
  "2026-12-17",
  "2026-12-20",
  "New Instagram Boost",
  "92",
);
function mock(
  data,
  ads = [a, b, c, newBoost],
  meta = { account_id: "1234", currency: "USD", timezone_name: "Asia/Beirut" },
) {
  const calls = [];
  return {
    calls,
    fetcher: async (url, opts) => {
      assert.equal(url.hostname, "graph.facebook.com");
      assert.equal(opts.method, "GET");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.headers.Authorization, "Bearer test-only-secret");
      assert(!url.href.includes("test-only-secret"));
      calls.push(url);
      const j = (x) => Response.json(x);
      if (url.pathname.endsWith("/ads"))
        return url.searchParams.has("after")
          ? j({ data: ads.slice(1) })
          : j({
              data: ads.slice(0, 1),
              paging: {
                next: "https://foreign.invalid/never",
                cursors: { after: "ABC" },
              },
            });
      if (url.pathname.endsWith("/insights")) {
        assert.equal(url.searchParams.get("level"), "ad");
        assert.equal(url.searchParams.get("time_increment"), "1");
        return j({ data });
      }
      return j(meta);
    },
  };
}
test("imports independently created boosts with no spend; renewals remain separate", async () => {
  const { fetcher, calls } = mock([
    stat(a, "2026-12-11", "4.88"),
    stat(b, "2026-12-17", "2.81"),
  ]);
  const result = await readMetaAds(env, "current", { fetcher, now });
  assert.equal(result.since, "2026-12-01");
  assert.equal(result.until, "2026-12-17");
  assert.equal(
    result.rows.find((r) => r.id === "run:old-knit").daily["2026-12-11"],
    488,
  );
  const revived = result.rows.find((r) => r.id === "run:new-knit");
  assert.equal(revived.daily["2026-12-17"], 281);
  assert.equal(revived.entries.length, 2);
  assert.equal(revived.budgetCents, 1000);
  assert.equal(revived.end, "2026-12-18T22:00:00.000Z");
  assert.deepEqual(result.rows.find((r) => r.id === "ad:4").daily, {});
  assert.equal(calls.length, 4);
  assert(!JSON.stringify(result).includes("test-only-secret"));
});
test("missing mapped slice makes budget unknown; shared budgets never assigned twice", async () => {
  const other = { ...newBoost, id: "5" };
  const { fetcher } = mock([], [b, newBoost, other]);
  const { rows } = await readMetaAds(env, "current", { fetcher, now });
  assert.equal(rows.find((r) => r.id === "run:new-knit").budgetCents, null);
  for (const r of rows.filter((r) => r.id.startsWith("ad:"))) {
    assert.equal(r.budgetCents, null);
    assert.equal(r.sharedBudget, true);
  }
});
test("deduplication fails closed; other currencies are rejected", async () => {
  const x = stat(b, "2026-12-17", "2.81");
  await assert.rejects(
    readMetaAds(env, "current", { fetcher: mock([x, x]).fetcher, now }),
    /Duplicate/,
  );
  await assert.rejects(
    readMetaAds(env, "current", {
      fetcher: mock([], [], {
        account_id: "1234",
        currency: "EUR",
        timezone_name: "Asia/Beirut",
      }).fetcher,
      now,
    }),
    /Unexpected/,
  );
});
test("last month uses the account calendar and excludes new zero-spend boosts", async () => {
  const { rows, since, until } = await readMetaAds(env, "previous", {
    fetcher: mock([]).fetcher,
    now,
  });
  assert.equal(since, "2026-11-01");
  assert.equal(until, "2026-11-30");
  assert.equal(rows.length, 0);
});
test("Pages handler denies unsigned users before reading ads and never returns false zeroes", async () => {
  const DB = database();
  const call = (cookie) =>
    new Request("https://store.test/api/admin/ads", {
      headers: cookie ? { Cookie: cookie } : {},
    });
  const unsigned = await handle(call(), { DB });
  assert.equal(unsigned.status, 401);
  const hash = await digest("test-only-session");
  await DB.prepare("INSERT INTO sessions VALUES (?,?)")
    .bind(hash, Math.floor(Date.now() / 1000) + 300)
    .run();
  const owner = await handle(call("__Host-cl_session=test-only-session"), {
    DB,
  });
  assert.equal(owner.status, 503);
  assert.equal(owner.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await owner.json(), { code: "ADS_NOT_CONNECTED" });
});

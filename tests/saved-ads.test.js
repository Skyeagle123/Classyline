import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readSavedAds } from "../server/meta-ads.js";
import { handle } from "../server/api.js";
import { digest } from "../server/security.js";
import { database } from "./adapter.js";

const pack = (value) => gzipSync(JSON.stringify(value)).toString("base64");
const p = { version: 1, account: "1234", currency: "USD", since: "2026-12-01", until: "2026-12-16",
  asOf: "2026-12-17T15:00:00.000Z", ads: [],
  insights: [{ ad_id: "81", ad_name: "Sweaters", adset_id: "82", campaign_id: "83",
    date_start: "2026-12-02", date_stop: "2026-12-02", spend: "4.10" }] };
const env = (value = p) => ({ CLASSYLINE_META_AD_ACCOUNT: "1234", CLASSYLINE_ADS_SNAPSHOT: pack(value) });

test("saved report keeps the provider dates, totals and freshness", async () => {
  const r = await readSavedAds(env(), { now: Date.parse(p.asOf) });
  assert.equal(r.mode, "saved");
  assert.equal(r.until, p.until);
  assert.equal(r.asOf, p.asOf);
  assert.deepEqual(r.rows[0].daily, { "2026-12-02": 410 });
  assert.equal(r.rows[0].budgetCents, null);
});
test("saved report rejects wrong account and duplicate ad-days", async () => {
  const now = Date.parse(p.asOf);
  await assert.rejects(readSavedAds(env({ ...p, account: "4321" }), { now }), /Invalid period/);
  await assert.rejects(readSavedAds(env({ ...p, insights: [...p.insights, ...p.insights] }), { now }), /Duplicate/);
});
test("only admin receives saved data; the packed binding is not exposed", async () => {
  const DB = database();
  const url = "https://store.test/api/admin/ads";
  const unauth = await handle(new Request(url), { DB, ...env() });
  assert.equal(unauth.status, 401);
  assert(!((await unauth.text()).includes("Sweaters")));
  await DB.prepare("INSERT INTO sessions VALUES (?,?)").bind(
    await digest("test-only-session-saved"), Math.floor(Date.now()/1000)+300).run();
  const owner = await handle(new Request(url, { headers: { Cookie: "__Host-cl_session=test-only-session-saved" } }), { DB, ...env() });
  assert.equal(owner.status, 200);
  assert.equal(owner.headers.get("Cache-Control"), "no-store");
  const result = await owner.text();
  assert(!result.includes(env().CLASSYLINE_ADS_SNAPSHOT));
  assert.equal(JSON.parse(result).mode, "saved");
});

test("configured live reads take priority and failed live authorization never falls back to a saved zero", async (t) => {
  const DB = database();
  await DB.prepare('INSERT INTO sessions VALUES (?,?)').bind(
    await digest('test-live-priority'), Math.floor(Date.now()/1000)+300).run();
  const request = () => new Request('https://store.test/api/admin/ads', {
    headers:{Cookie:'__Host-cl_session=test-live-priority'},
  });
  const liveEnv={DB,...env(),CLASSYLINE_META_ADS_READ_TOKEN:'test-live-read-only',CLASSYLINE_META_API_VERSION:'v27.0'};
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++;
    assert.equal(url.hostname,'graph.facebook.com');
    assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer test-live-read-only');
    if(url.pathname.endsWith('/ads')||url.pathname.endsWith('/insights'))return Response.json({data:[]});
    return Response.json({account_id:'1234',currency:'USD',timezone_name:'Asia/Beirut'});
  });
  const response=await handle(request(),liveEnv);
  assert.equal(response.status,200);
  assert.equal((await response.json()).mode,'live');
  assert.equal(calls,3);
  t.mock.method(globalThis,'fetch',async()=>new Response('Unauthorized',{status:401}));
  const denied=await handle(request(),liveEnv);
  assert.equal(denied.status,502);
  assert.deepEqual(await denied.json(),{code:'ADS_REPORT_UNAVAILABLE'});
  const incomplete=await handle(request(),{...liveEnv,CLASSYLINE_META_API_VERSION:undefined});
  assert.equal(incomplete.status,503);
});

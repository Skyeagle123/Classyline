// Read-only report; credentials never leave the Pages function.
const USD = "USD";
const id = (v) => typeof v === "string" && /^\d{1,32}$/.test(v);
const day = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const dateAt = (t, zone) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(t)
      .map(({ type, value }) => [type, value]),
  );
  return [parts.year, parts.month, parts.day].join("-");
};
const stamp = (v) =>
  typeof v === "string" && Number.isFinite(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
const name = (v) => (typeof v === "string" ? v.trim().slice(0, 230) : "");
function decimals(v) {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(v ?? "");
  if (!m) throw new Error("Invalid spend");
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}
function budget(v) {
  return /^\d{1,12}$/.test(v ?? "") && Number(v) > 0 ? Number(v) : null;
}
function category(text) {
  if (/كنز|knit|sweater|turtle.?neck/i.test(text)) return "knit";
  if (/teddy|legging|تيدي|ليغينغ/i.test(text)) return "teddy";
  if (/robe|روب/i.test(text)) return "robe";
  if (/pyjama|pajama|pyjama|بيجام|بجام/i.test(text)) return "pyj";
  return "other";
}
function status(a, start, end, now) {
  const s = a.effective_status;
  if (["PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED"].includes(s))
    return "paused";
  if (["ARCHIVED", "DELETED"].includes(s) || (end && Date.parse(end) <= now))
    return "ended";
  if (
    [
      "PENDING_REVIEW",
      "IN_PROCESS",
      "PREAPPROVED",
      "PENDING_BILLING_INFO",
      "DISAPPROVED",
      "WITH_ISSUES",
    ].includes(s)
  )
    return "pending";
  if (start && Date.parse(start) > now) return "planned";
  return s === "ACTIVE" ? "active" : "unknown";
}
function runMap(raw) {
  if (!raw) return new Map();
  const groups = JSON.parse(raw);
  if (!Array.isArray(groups) || groups.length > 160)
    throw new Error("Invalid run mapping");
  const map = new Map(),
    keys = new Set();
  for (const group of groups) {
    if (
      !/^[a-z0-9-]{1,48}$/.test(group.key ?? "") ||
      keys.has(group.key) ||
      !id(group.campaignId) ||
      !Array.isArray(group.adsetIds) ||
      !group.adsetIds.length ||
      group.adsetIds.length > 35
    )
      throw new Error("Invalid run mapping");
    keys.add(group.key);
    for (const set of group.adsetIds) {
      if (!id(set) || map.has(set)) throw new Error("Invalid run mapping");
      map.set(set, group);
    }
  }
  return map;
}
function aggregate(ads, insights, { since, until, today, zone, now, mapping }) {
  const adsByID = new Map();
  for (const a of ads) {
    if (!id(a.id) || !id(a.adset_id) || !id(a.campaign_id) || adsByID.has(a.id))
      throw new Error("Invalid ad identity");
    if (
      (a.adset?.id && a.adset.id !== a.adset_id) ||
      (a.campaign?.id && a.campaign.id !== a.campaign_id)
    )
      throw new Error("Mismatched ad metadata");
    adsByID.set(a.id, { a, daily: {} });
  }
  for (const x of insights) {
    if (
      !id(x.ad_id) ||
      !id(x.adset_id) ||
      !id(x.campaign_id) ||
      !day(x.date_start) ||
      x.date_start !== x.date_stop ||
      x.date_start < since ||
      x.date_start > until
    )
      throw new Error("Invalid spend identity");
    if (!adsByID.has(x.ad_id))
      adsByID.set(x.ad_id, {
        a: {
          id: x.ad_id,
          adset_id: x.adset_id,
          campaign_id: x.campaign_id,
          name: x.ad_name,
          campaign: { name: x.campaign_name },
        },
        daily: {},
      });
    const { a, daily } = adsByID.get(x.ad_id);
    if (
      a.adset_id !== x.adset_id ||
      a.campaign_id !== x.campaign_id ||
      Object.hasOwn(daily, x.date_start)
    )
      throw new Error("Duplicate or mismatched daily spend");
    daily[x.date_start] = decimals(x.spend);
  }
  const rows = new Map();
  const allSetKeys = new Map();
  for (const { a } of adsByID.values()) {
    if (!allSetKeys.has(a.adset_id)) allSetKeys.set(a.adset_id, new Set());
    const group = mapping.get(a.adset_id);
    allSetKeys.get(a.adset_id).add(group ? "run:" + group.key : "ad:" + a.id);
  }
  for (const { a, daily } of adsByID.values()) {
    const start = stamp(a.adset?.start_time),
      end = stamp(a.adset?.end_time);
    const state = status(a, start, end, now);
    if (
      !Object.keys(daily).length &&
      !(
        start &&
        dateAt(new Date(start), zone) <= until &&
        (!end || dateAt(new Date(Date.parse(end) - 1), zone) >= since)
      ) &&
      !(until === today && ["active", "planned", "pending"].includes(state))
    )
      continue;
    const found = mapping.get(a.adset_id);
    if (found && a.campaign_id !== found.campaignId)
      throw new Error("Mismatched run campaign");
    const key = found ? "run:" + found.key : "ad:" + a.id;
    const title = name(found?.title) || name(a.name) || "إعلان من Meta";
    if (!rows.has(key))
      rows.set(key, {
        id: key,
        title,
        category: category(title + " " + name(a.campaign?.name)),
        entries: [],
        daily: {},
        sets: new Map(),
        plannedSets: found?.adsetIds.length ?? 1,
      });
    const r = rows.get(key);
    r.entries.push({
      id: a.id,
      title: name(a.name) || "إعلان من Meta",
      start,
      end,
      state,
      daily,
    });
    for (const [d, cents] of Object.entries(daily))
      r.daily[d] = (r.daily[d] ?? 0) + cents;
    r.sets.set(a.adset_id, {
      lifetime: budget(a.adset?.lifetime_budget),
      daily: budget(a.adset?.daily_budget),
    });
  }
  return [...rows.values()].map(({ sets, plannedSets, ...r }) => {
    const starts = r.entries
      .map((e) => e.start)
      .filter(Boolean)
      .sort();
    const ends = r.entries
      .map((e) => e.end)
      .filter(Boolean)
      .sort();
    const plans = [...sets.values()];
    const shared = [...sets.keys()].some((k) => allSetKeys.get(k).size > 1);
    const complete = sets.size === plannedSets;
    const state = [
      "active",
      "planned",
      "pending",
      "paused",
      "ended",
      "unknown",
    ].find((s) => r.entries.some((e) => e.state === s));
    return {
      ...r,
      start: starts[0] ?? null,
      end: ends.length === r.entries.length ? ends.at(-1) : null,
      state,
      budgetCents:
        complete && !shared && plans.every((p) => p.lifetime != null)
          ? plans.reduce((s, p) => s + p.lifetime, 0)
          : null,
      budgetDailyCents:
        complete && !shared && plans.length === 1 ? plans[0].daily : null,
      sharedBudget: shared,
    };
  });
}
async function pages(get, edge, params) {
  let after;
  const result = [],
    seen = new Set();
  for (let i = 0; i < 20; i++) {
    const body = await get(edge, {
      ...params,
      limit: "200",
      ...(after ? { after } : {}),
    });
    if (!Array.isArray(body.data)) throw new Error("Invalid page");
    result.push(...body.data);
    if (!body.paging?.next) return result;
    // Rebuild the URL from the opaque cursor; never follow provider URLs with credentials.
    after = body.paging?.cursors?.after;
    if (
      typeof after !== "string" ||
      !after ||
      after.length > 4096 ||
      seen.has(after)
    )
      throw new Error("Invalid pagination");
    seen.add(after);
  }
  throw new Error("Report exceeds page limit");
}
export async function readMetaAds(
  env,
  month,
  { fetcher = fetch, now = Date.now() } = {},
) {
  const token = env.CLASSYLINE_META_ADS_READ_TOKEN;
  const account = env.CLASSYLINE_META_AD_ACCOUNT;
  const version = env.CLASSYLINE_META_API_VERSION;
  if (!token || !id(account) || !/^v[0-9]{2}\.0$/.test(version ?? ""))
    return null;
  const mapping = runMap(env.CLASSYLINE_META_AD_RUNS);
  const signal = AbortSignal.timeout(11000);
  async function get(edge, params) {
    const url = new URL(
      "/" + version + "/act_" + account + edge,
      "https://graph.facebook.com",
    );
    url.search = new URLSearchParams(params);
    const response = await fetcher(url, {
      method: "GET",
      redirect: "error",
      signal,
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Meta report request failed");
    const result = await response.json();
    if (result.error) throw new Error("Meta report not available");
    return result;
  }
  const meta = await get("", { fields: "account_id,currency,timezone_name" });
  if (
    meta.account_id !== account ||
    meta.currency !== USD ||
    typeof meta.timezone_name !== "string" ||
    !meta.timezone_name
  )
    throw new Error("Unexpected Meta account");
  const zone = meta.timezone_name;
  const today = dateAt(new Date(now), zone);
  const [y, m] = today.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  const until = month === "previous" ? prev : today;
  const since = until.slice(0, 7) + "-01";
  const [ads, insights] = await Promise.all([
    pages(get, "/ads", {
      fields:
        "id,name,adset_id,campaign_id,effective_status,adset{id,start_time,end_time,lifetime_budget,daily_budget},campaign{id,name}",
    }),
    pages(get, "/insights", {
      fields:
        "ad_id,ad_name,adset_id,campaign_id,campaign_name,spend,date_start,date_stop",
      level: "ad",
      time_increment: "1",
      time_range: JSON.stringify({ since, until }),
    }),
  ]);
  return {
    mode: "live",
    since,
    until,
    today,
    reportTimezone: zone,
    asOf: new Date(now).toISOString(),
    rows: aggregate(ads, insights, { since, until, today, zone, now, mapping }),
  };
}

// The compressed export is a server-only Pages secret, not a Meta access token.
// Limit both the stored value and decompressed payload before parsing it.
export async function readSavedAds(env, { now = Date.now() } = {}) {
  const snapshot = env.CLASSYLINE_ADS_SNAPSHOT;
  if (!snapshot) return null;
  if (typeof snapshot !== "string" || snapshot.length > 5000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(snapshot)) throw new Error("Invalid snapshot");
  const bytes = Uint8Array.from(atob(snapshot), (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let decoded = "", size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 128000) {
      await reader.cancel();
      throw new Error("Snapshot too large");
    }
    decoded += decoder.decode(value, { stream: true });
  }
  decoded += decoder.decode();
  const p = JSON.parse(decoded);
  const validDay = (s) => day(s) && stamp(s)?.slice(0, 10) === s;
  const zone = p.zone ?? null;
  if (p.version !== 1 || !id(p.account) || p.account !== env.CLASSYLINE_META_AD_ACCOUNT ||
      p.currency !== USD || !validDay(p.since) || !validDay(p.until) ||
      p.since > p.until || p.until.slice(0, 7) !== p.since.slice(0, 7) ||
      typeof p.asOf !== "string" || !stamp(p.asOf) ||
      p.until > new Date(Date.parse(p.asOf) + 86400000).toISOString().slice(0,10) ||
      Date.parse(p.asOf) > now + 300000 ||
      (zone != null && (typeof zone !== "string" || zone.length > 64)) ||
      !Array.isArray(p.ads) || p.ads.length > 500 ||
      !Array.isArray(p.insights) || p.insights.length > 1500)
    throw new Error("Invalid period or account for saved report");
  if (zone) dateAt(new Date(now), zone);
  const mapping = runMap(env.CLASSYLINE_META_AD_RUNS);
  const { since, until } = p;
  const rows = aggregate(p.ads, p.insights, {
    since, until, today: until, zone: zone || "UTC",
    now: Date.parse(p.asOf), mapping,
  });
  return { since, until, today: until, reportTimezone: zone,
    asOf: stamp(p.asOf), rows, mode: "saved" };
}

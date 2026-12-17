import React from "react";
import { api, money } from "../api.js";
import "./ads-report.css";

const categories = {
  all: "كل المنتجات",
  knit: "الكنزات",
  pyj: "البيجامات",
  robe: "الرواب",
  teddy: "تيدي وليغينغ",
  other: "غير مصنّف",
};
const states = {
  active: "شغّال",
  planned: "مجدول",
  pending: "بانتظار المراجعة أو التفعيل",
  ended: "منتهٍ",
  paused: "موقوف",
  unknown: "غير مؤكّد",
};
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Beirut",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const stamp = (v) => (v ? clock.format(new Date(v)) : "—");
const sum = (rows, from, to) =>
  rows.reduce(
    (all, r) =>
      all +
      Object.entries(r.daily).reduce(
        (s, [date, cents]) => s + (date >= from && date <= to ? cents : 0),
        0,
      ),
    0,
  );
const back = (d, n) =>
  new Date(Date.parse(d + "T00:00:00Z") - n * 86400000)
    .toISOString()
    .slice(0, 10);

export default function AdsReport() {
  const [month, setMonth] = React.useState("current"),
    [windowType, setWindow] = React.useState("all");
  const [category, setCategory] = React.useState("all"),
    [state, setState] = React.useState("all");
  const [snapshot, setSnapshot] = React.useState(null),
    [error, setError] = React.useState("");
  const [reload, setReload] = React.useState(0),
    [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api("/admin/ads?month=" + month, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setSnapshot({ ...data, requestedMonth: month });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e.code || "ADS_REPORT_UNAVAILABLE");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [month, reload]);
  const report = snapshot?.requestedMonth === month ? snapshot : null;
  const min =
    report &&
    (windowType === "today"
      ? report.today
      : windowType === "week"
        ? [report.since, back(report.until, 6)].sort().at(-1)
        : report.since);
  const visible =
    report?.rows
      .filter(
        (r) =>
          (category === "all" || r.category === category) &&
          (state === "all" || r.state === state) &&
          (windowType === "all" ||
            sum([r], min, report.until) > 0 ||
            (month === "current" &&
              ["active", "planned", "pending"].includes(r.state))),
      )
      .sort(
        (a, b) =>
          Number(b.state === "active") - Number(a.state === "active") ||
          (b.start || "").localeCompare(a.start || ""),
      ) ?? [];
  return (
    <section className="ad-report" dir="rtl" aria-busy={loading}>
      <div className="ad-report-head">
        <div>
          <h1>دعايات</h1>
          <p>إعلانات فيسبوك وإنستغرام من حساب ClassyLine</p>
        </div>
        <button
          type="button"
          className="navchip"
          onClick={() => setReload((n) => n + 1)}
          disabled={loading}
        >
          تحديث من Meta
        </button>
      </div>
      {loading && <p role="status">عم نقرأ بيانات Meta…</p>}
      {error && (
        <p role="alert" className="ad-report-error">
          {error === "ADS_NOT_CONNECTED"
            ? "الربط مع Meta بعده مش مفعّل."
            : "ما قدرنا نحدّث بيانات Meta."}{" "}
          {report && "الأرقام تحت من آخر قراءة ناجحة."}
        </p>
      )}
      <div className="ad-report-filters">
        <label>
          الشهر
          <select
            value={month}
            onChange={(e) => {
              setWindow("all");
              setMonth(e.target.value);
            }}
          >
            <option value="current">هالشهر</option>
            <option value="previous">الشهر الماضي</option>
          </select>
        </label>
        <label>
          الفترة
          <select
            value={windowType}
            onChange={(e) => setWindow(e.target.value)}
          >
            <option value="all">كل الشهر</option>
            <option value="week">آخر سبعة أيام بالفترة</option>
            {month === "current" && <option value="today">اليوم</option>}
          </select>
        </label>
        <label>
          المنتج
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {Object.entries(categories).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          الحالة
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="all">كل الحالات</option>
            {Object.entries(states).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {report && (
        <>
          <div className="ad-report-summary">
            <div>
              <span>الصرف الكلّي بالشهر</span>
              <bdi>{money(sum(report.rows, report.since, report.until))}</bdi>
            </div>
            <div>
              <span>صرف الكنزات بالشهر</span>
              <bdi>
                {money(
                  sum(
                    report.rows.filter((r) => r.category === "knit"),
                    report.since,
                    report.until,
                  ),
                )}
              </bdi>
            </div>
            {month === "current" && (
              <div>
                <span>صرف اليوم</span>
                <bdi>{money(sum(report.rows, report.today, report.today))}</bdi>
              </div>
            )}
          </div>
          <p className="ad-report-note">
            الفترة{" "}
            <bdi>
              {min} → {report.until}
            </bdi>{" "}
            · آخر قراءة <bdi>{stamp(report.asOf)}</bdi> بتوقيت بيروت. أيام الصرف
            حسب توقيت حساب Meta <bdi>({report.reportTimezone})</bdi>.
          </p>
          <p role="status" className="ad-report-result">
            <strong>الإعلانات والتجديدات</strong>
            <span>
              {visible.length} ·{" "}
              <bdi>{money(sum(visible, min, report.until))}</bdi>
            </span>
          </p>
          {visible.length === 0 && <p>ما في إعلانات بهالتصفية.</p>}
          {visible.map((r) => (
            <article key={r.id} className="ad-report-row">
              <div className="ad-report-line">
                <div>
                  <strong>{r.title}</strong>
                  <br />
                  <span className="ad-report-badge" data-state={r.state}>
                    {states[r.state]}
                  </span>
                </div>
                <div>
                  <small>المواعيد بتوقيت بيروت</small>
                  <bdi>{stamp(r.start)}</bdi>
                  <br />
                  <bdi>{stamp(r.end)}</bdi>
                </div>
                <div>
                  <small>الصرف الفعلي بالفترة</small>
                  <strong>
                    <bdi>{money(sum([r], min, report.until))}</bdi>
                  </strong>
                </div>
                <div>
                  <small>الميزانية</small>
                  {r.sharedBudget ? (
                    "مشتركة"
                  ) : r.budgetCents != null ? (
                    <bdi>{money(r.budgetCents)}</bdi>
                  ) : r.budgetDailyCents != null ? (
                    <>
                      <bdi>{money(r.budgetDailyCents)}</bdi> باليوم
                    </>
                  ) : (
                    "غير مبيّنة"
                  )}
                </div>
              </div>
              <details>
                <summary>تفصيل الصرف</summary>
                {r.entries.map((e) => (
                  <div key={e.id} className="ad-report-entry">
                    {r.entries.length > 1 && <strong>{e.title}</strong>}
                    {Object.entries(e.daily)
                      .filter(([date]) => date >= min && date <= report.until)
                      .sort()
                      .map(([d, v]) => (
                        <div key={d}>
                          <bdi>{d}</bdi> · <bdi>{money(v)}</bdi>
                        </div>
                      ))}
                    {!Object.keys(e.daily).some(
                      (d) => d >= min && d <= report.until,
                    ) && <span>ما في صرف مسجّل بهالفترة.</span>}
                  </div>
                ))}
              </details>
            </article>
          ))}
          <p className="ad-report-note">
            هيدا صرف عرض الإعلانات، مش السحب من البطاقة. التصنيف حسب اسم الإعلان
            أو الحملة؛ الأسماء غير الواضحة بتظهر تحت «غير مصنّف». إعلان جديد من
            نفس الحساب بيظهر لما Meta ترجّع بياناته، ولو ما سجّل صرف بعد.
          </p>
        </>
      )}
    </section>
  );
}

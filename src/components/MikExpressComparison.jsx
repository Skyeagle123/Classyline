import React, { useEffect, useMemo, useState } from "react";
import { api, money } from "../api.js";
import {
  compareMikExpress,
  parseMikExpressCSV,
} from "../../shared/mikexpress-reconciliation.js";

const endpoint = "/admin/mikexpress-comparison";
const labels = {
  confirmed: "مؤكّد",
  dispatched: "مع الدليفري",
  delivered: "تم التسليم",
  cancelled: "ملغى",
  returned: "مرتجع",
  returned_damaged: "مرتجع تالف",
};
const courierLabels = {
  Delivered: "تم التسليم",
  "Central Warehouse": "بالمستودع",
  Cancelled: "ملغاة",
  "Out for Delivery": "مع الدليفري",
  "Return Delivered To Merchant": "رجعت للتاجر",
};
const date = (value) =>
  new Intl.DateTimeFormat("ar-LB", {
    timeZone: "Asia/Beirut",
    dateStyle: "short",
    timeStyle: "short",
  }).format(value * 1000);

export default function MikExpressComparison({ onOrdersChanged }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(""),
    [onlyDifferences, setOnlyDifferences] = useState(false);
  const [manualLinks, setManualLinks] = useState({}),
    [pending, setPending] = useState(null),
    [upload, setUpload] = useState(null);
  async function load() {
    const next = await api(endpoint);
    setData(next);
    setManualLinks(next.links || {});
    setPending(null);
    return next;
  }
  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    run(load);
  }, []);
  const rows = useMemo(
    () =>
      data ? compareMikExpress(data.courier, data.orders, manualLinks) : [],
    [data, manualLinks],
  );
  const visible = rows.filter((row) => {
    const hay = [
      row.courier?.customer_name,
      row.courier?.phone,
      row.courier?.id,
      row.courier?.external_id,
      row.order?.customer_name,
      row.order?.phone,
      row.order?.id,
    ]
      .join(" ")
      .toLowerCase();
    return (
      (!query || hay.includes(query.toLowerCase())) &&
      (!onlyDifferences || row.issues.length || row.actions.length)
    );
  });
  async function chooseFile(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setUpload(null);
    setError("");
    try {
      if (file.size > 80000) throw Error("اختار CSV حتى 80 KB.");
      const csv = await file.text(),
        parsed = parseMikExpressCSV(csv);
      setUpload({ csv, count: parsed.length, revision: data.revision });
    } catch (e) {
      setError(e.message);
    }
  }
  async function saveAction() {
    const current = rows.find((r) => r.key === pending.key);
    if (
      !current?.order ||
      !current.actions.some((a) => a.status === pending.status)
    )
      throw Error("حدّث المقارنة وراجع الطلب من جديد.");
    await api("/admin/whatsapp-sales", {
      method: "PATCH",
      body: JSON.stringify({
        id: current.order.id,
        from: current.order.status,
        status: pending.status,
      }),
    });
    await load();
    await onOrdersChanged?.();
  }
  async function saveLink(shipmentId, saleId) {
    await api(endpoint, {
      method: "PATCH",
      body: JSON.stringify({
        shipment_id: shipmentId,
        sale_id: saleId,
        expected_snapshot_revision: data.revision,
        expected_link_revision: data.link_revisions?.[shipmentId] || 0,
      }),
    });
    await load();
  }
  return (
    <section aria-label="مقارنة MikExpress وClassyLine" className="space-y-4">
      <h3 className="text-2xl">مقارنة MikExpress وClassyLine</h3>
      <p>
        «تم التسليم» للزبون. «قبضت من MikExpress» يعني سلّمتكن الشركة المصاري،
        وبتسجّلها بعد ما تتأكد من استلامها.
      </p>
      <p className="text-sm">
        المبالغ هي قيمة الطلب مع التوصيل، مش صافي دفعة الشركة بعد عمولتها. الربط
        اليدوي بينحفظ، وبيضلّ موجود لما ترجع تفتح المقارنة.
      </p>
      <div className="flex flex-wrap gap-2 items-center">
        <button
          type="button"
          className="navchip"
          disabled={busy}
          onClick={() => run(load)}
        >
          إعادة عرض المقارنة
        </button>
        <a
          className="navchip"
          href="https://app.mikexpress.com/member/orders"
          target="_blank"
          rel="noopener noreferrer"
        >
          افتح MikExpress
        </a>
        <label className="navchip">
          استيراد CSV جديد من MikExpress
          <input
            aria-label="ملف طلبات MikExpress CSV"
            type="file"
            accept=".csv,text/csv"
            disabled={busy || !data}
            onChange={chooseFile}
            className="block max-w-full"
          />
        </label>
      </div>
      <p className="text-sm">
        آخر ملف محفوظ:{" "}
        {data?.imported_at ? date(data.imported_at) : "ما في ملف بعد"}. المقارنة
        بتقرأ آخر ملف مستورد؛ زر إعادة العرض ما بيسحب تحديث من MikExpress.
        لتحديثه: All Orders → EXPORT، وبعدين استيراد CSV هون.
      </p>
      {data?.imported_at > 0 &&
        Date.now() / 1000 - data.imported_at > 86400 && (
          <p className="text-amber-800">
            الملف أقدم من 24 ساعة. استورد تصدير جديد قبل الاعتماد على حالاته.
          </p>
        )}
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {upload && (
        <div className="card p-3 space-y-2">
          <p>
            الملف الجديد فيه {upload.count} شحنة. رح يحلّ محل ملف المقارنة
            السابق، من دون تعديل الطلبات أو المخزون.
          </p>
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api(endpoint, {
                  method: "PUT",
                  body: JSON.stringify({
                    csv: upload.csv,
                    expected_revision: upload.revision,
                  }),
                });
                setUpload(null);
                await load();
              })
            }
          >
            احفظ ملف المقارنة
          </button>{" "}
          <button
            type="button"
            className="navchip"
            disabled={busy}
            onClick={() => setUpload(null)}
          >
            تراجع
          </button>
        </div>
      )}
      {data && (
        <>
          <p>
            MikExpress: {data.courier.length} شحنة · ClassyLine:{" "}
            {data.orders.length} طلب ·{" "}
            {rows.filter((r) => r.issues.length || r.actions.length).length} سطر
            بحاجة مراجعة
          </p>
          <label className="block">
            بحث بالاسم، الهاتف أو رقم الطلب
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={onlyDifferences}
              onChange={(e) => setOnlyDifferences(e.target.checked)}
            />
            بس الاختلافات والطلبات بحاجة تحديث
          </label>
          <div className="overflow-x-auto rounded-xl border border-stone-300">
            <table className="w-full min-w-[760px] text-right">
              <thead>
                <tr className="bg-stone-100">
                  <th className="p-3" scope="col">
                    MikExpress
                  </th>
                  <th className="p-3" scope="col">
                    ClassyLine
                  </th>
                  <th className="p-3" scope="col">
                    المقارنة والإجراء
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.key}
                    className="border-t border-stone-200 align-top"
                  >
                    <td className="p-3 space-y-1">
                      {row.courier ? (
                        <>
                          <strong>{row.courier.customer_name}</strong>
                          <p>
                            <bdi>{row.courier.phone}</bdi>
                          </p>
                          <p>
                            شحنة <bdi>{row.courier.id}</bdi>
                          </p>
                          <p>
                            {courierLabels[row.courier.status] ||
                              row.courier.status}{" "}
                            · {money(row.courier.amount_cents)}
                          </p>
                          <p>
                            {row.courier.payment === "PAID"
                              ? "مسجّل PAID عند MikExpress"
                              : row.courier.payment === "UNPAID"
                                ? "بعدها UNPAID"
                                : row.courier.payment}
                            {row.courier.batch_id && (
                              <>
                                {" "}
                                · دفعة <bdi>{row.courier.batch_id}</bdi>
                              </>
                            )}
                          </p>
                          <p className="text-xs">
                            رقم ClassyLine:{" "}
                            <bdi>{row.courier.external_id || "مش موجود"}</bdi>
                          </p>
                        </>
                      ) : (
                        "مش موجود بملف MikExpress"
                      )}
                    </td>
                    <td className="p-3 space-y-1">
                      {row.order ? (
                        <>
                          <strong>{row.order.customer_name}</strong>
                          <p>
                            <bdi>{row.order.phone}</bdi>
                          </p>
                          <p>
                            {labels[row.order.status] || row.order.status}
                            {Boolean(row.order.on_hold) && " · On hold"} ·{" "}
                            {money(row.order.total_cents)}
                          </p>
                          <p>
                            {row.order.collected_at
                              ? "قبضنا من الشركة · " +
                                date(row.order.collected_at)
                              : "ما تسجّل قبض من الشركة"}
                          </p>
                          <p className="text-xs">
                            <bdi>{row.order.id}</bdi>
                          </p>
                        </>
                      ) : (
                        "ما في طلب مربوط"
                      )}
                    </td>
                    <td className="p-3 space-y-2">
                      <p>
                        {row.match === "ربط يدوي"
                          ? "ربط يدوي محفوظ"
                          : row.match}
                      </p>
                      {row.issues.map((issue) => (
                        <p key={issue} className="text-amber-800">
                          {issue}
                        </p>
                      ))}
                      {!row.order && row.suggestions.length > 0 && (
                        <label className="block">
                          اقتراحات بنفس الهاتف — راجع الاسم والمبلغ قبل الربط
                          <select
                            className="input"
                            value=""
                            disabled={busy}
                            onChange={(e) => {
                              if (e.target.value) {
                                const saleId = e.target.value;
                                run(() => saveLink(row.key, saleId));
                              }
                            }}
                          >
                            <option value="">اختار الطلب يدوياً</option>
                            {row.suggestions.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.customer_name} · {money(o.total_cents)} ·{" "}
                                {o.id}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {row.match === "ربط يدوي" && (
                        <button
                          type="button"
                          className="navchip"
                          disabled={busy}
                          onClick={() => run(() => saveLink(row.key, null))}
                        >
                          فك الربط اليدوي
                        </button>
                      )}
                      {row.actions.map((action) => (
                        <button
                          type="button"
                          key={action.status}
                          className="navchip block"
                          disabled={busy}
                          onClick={() =>
                            setPending({ key: row.key, ...action })
                          }
                        >
                          {action.label}
                        </button>
                      ))}
                      {pending?.key === row.key && (
                        <div className="rounded border border-amber-300 p-2">
                          <p>
                            تأكيد «{pending.label}» لطلب{" "}
                            {row.order.customer_name}، بمبلغ{" "}
                            {money(row.order.total_cents)}؟
                            {pending.status === "collected" &&
                              " أكّد بس إذا المصاري وصلتكن فعلاً."}
                          </p>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => run(saveAction)}
                          >
                            تأكيد هالطلب
                          </button>{" "}
                          <button
                            type="button"
                            className="navchip"
                            disabled={busy}
                            onClick={() => setPending(null)}
                          >
                            تراجع
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!visible.length && <p>ما في نتائج مطابقة.</p>}
        </>
      )}
    </section>
  );
}

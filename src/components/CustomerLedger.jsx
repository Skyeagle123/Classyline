import { isOwnDelivery, deliveryStatusLabel } from "../order-delivery.js";
import React, { useEffect, useState } from "react";
import { api, money } from "../api.js";

const statuses = {
  pending: "بانتظار تأكيد طلب الموقع",
  on_hold: "On hold — معلّق",
  confirmed: "مؤكّد — بانتظار الإرسال",
  dispatched: "بانتظار التسليم / مع الدليفري",
  delivered: "تم التسليم",
  cancelled: "ملغى",
  returned: "مرتجع",
  returned_damaged: "مرتجع تالف",
};
const date = new Intl.DateTimeFormat("ar-LB", {
  timeZone: "Asia/Beirut",
  dateStyle: "short",
});
const inactive = (status) =>
  ["cancelled", "returned", "returned_damaged"].includes(status);

export default function CustomerLedger() {
  const [filter, setFilter] = useState({
    status: "",
    offset: 0,
    q: "",
    from: "",
    to: "",
    date_basis: "created",
  });
  const [searchDraft, setSearchDraft] = useState("");
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setReport(null);
    setError("");
    const params = new URLSearchParams({
      report: "customers",
      status: filter.status,
      offset: String(filter.offset),
    });
    if (filter.q) params.set("q", filter.q);
    if (filter.from && filter.to && filter.from > filter.to) {
      setError("تاريخ البداية لازم يكون قبل تاريخ النهاية أو نفسه");
      return () => controller.abort();
    }
    if (filter.from) params.set("from", filter.from);
    if (filter.to) params.set("to", filter.to);
    if (filter.date_basis !== "created")
      params.set("date_basis", filter.date_basis);
    api("/admin/whatsapp-sales?" + params, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setReport(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [filter, revision]);

  return (
    <section className="space-y-4" aria-label="الزبونات وطلباتهن">
      <h3 className="text-2xl">الزبونات وطلباتهن</h3>
      <p>
        كل سطر طلب، والأحدث بالأول. الزبونة اللي عندها أكتر من طلب بتظهر بكل
        طلباتها، من الواتساب والموقع.
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter({ ...filter, q: searchDraft.trim(), offset: 0 });
        }}
      >
        <label className="block min-w-48 flex-1">
          ابحث عن زبونة بالاسم أو رقم الهاتف
          <input
            className="input"
            type="search"
            dir="auto"
            maxLength={100}
            value={searchDraft}
            placeholder="اسم الزبونة أو رقم الهاتف"
            onChange={(event) => setSearchDraft(event.target.value)}
          />
        </label>
        <button className="btn">بحث</button>
        {(filter.q || searchDraft) && (
          <button
            className="navchip"
            type="button"
            onClick={() => {
              setSearchDraft("");
              setFilter({ ...filter, q: "", offset: 0 });
            }}
          >
            مسح البحث
          </button>
        )}
      </form>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          حالة الطلب
          <select
            className="input"
            value={filter.status}
            onChange={(event) =>
              setFilter({ ...filter, status: event.target.value, offset: 0 })
            }
          >
            <option value="">كل الحالات</option>
            {Object.entries(statuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          نوع التاريخ
          <select
            className="input"
            value={filter.date_basis}
            onChange={(event) =>
              setFilter({
                ...filter,
                date_basis: event.target.value,
                offset: 0,
              })
            }
          >
            <option value="created">تاريخ تسجيل الطلب</option>
            <option value="dispatched">تاريخ الطلعة مع الدليفري</option>
            <option value="delivered">تاريخ التسليم</option>
          </select>
        </label>
        {[
          ["from", "من تاريخ"],
          ["to", "إلى تاريخ"],
        ].map(([key, label]) => (
          <label className="block" key={key}>
            {label}
            <input
              className="input"
              type="date"
              aria-label={label}
              value={filter[key]}
              min={key === "to" ? filter.from || undefined : undefined}
              max={key === "from" ? filter.to || undefined : undefined}
              onChange={(event) =>
                setFilter({ ...filter, [key]: event.target.value, offset: 0 })
              }
            />
          </label>
        ))}
        {(filter.from || filter.to) && (
          <button
            className="navchip"
            type="button"
            onClick={() =>
              setFilter({ ...filter, from: "", to: "", offset: 0 })
            }
          >
            كل التواريخ
          </button>
        )}
        <button
          type="button"
          className="navchip"
          onClick={() => setRevision((value) => value + 1)}
        >
          تحديث الجدول
        </button>
      </div>
      <p className="text-sm">
        الفترة بتشمل يوم البداية ويوم النهاية كاملين. التواريخ غير المحفوظة
        بتظهر —. تاريخ التسجيل ما بيعني تاريخ تغيير الحالة. فلتر الطلعة بيستثني
        التوصيل اللي قيمته صفر.
      </p>
      <p>
        الربح = بيع البضاعة ناقص كلفتها، بلا دليفري. ربح الطلبات اللي بعد ما
        تسلّمت هو ربح متوقّع.
      </p>
      {error && <p role="alert">{error}</p>}
      {!report && !error && <p role="status">عم نحمّل الزبونات والطلبات…</p>}
      {report && (
        <>
          <div className="card p-4 space-y-1" aria-label="ملخّص الزبونات">
            <p>
              {report.summary.customer_count} زبونة ·{" "}
              {report.summary.order_count} طلب ضمن البحث والحالة والتاريخ
              المختارين
            </p>
            <p>
              ربح الطلبات المسلّمة:{" "}
              {money(report.summary.delivered_profit_cents)}
            </p>
            <p>
              الربح المتوقّع للطلبات قيد التنفيذ:{" "}
              {money(report.summary.expected_profit_cents)}
            </p>
            {report.summary.missing_cost_count > 0 && (
              <p>
                {report.summary.missing_cost_count} طلب كلفته غير مسجّلة، مش
                محسوب ضمن الربح.
              </p>
            )}
          </div>
          {!report.orders.length ? (
            <p>ما في طلبات مطابقة للبحث والحالة والتاريخ.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right">
                <caption className="text-right pb-2">
                  أسماء الزبونات، حالة كل طلب وربحه بالدولار
                </caption>
                <thead>
                  <tr>
                    {[
                      "الزبونة",
                      "تواريخ الطلب",
                      "الحالة والتحصيل",
                      "بيع البضاعة",
                      "الكلفة",
                      "الربح",
                      "تفاصيل الطلب",
                    ].map((label) => (
                      <th key={label} scope="col" className="p-3 border-b">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.orders.map((order) => (
                    <tr key={order.source + ":" + order.id}>
                      <th scope="row" className="p-3 border-b font-normal">
                        <span className="block font-semibold">
                          {order.customer_name}
                        </span>
                        <bdi className="block">{order.phone}</bdi>
                        <span className="block text-sm">
                          {order.source === "whatsapp" ? "واتساب" : "الموقع"}
                        </span>
                      </th>
                      <td className="p-3 border-b">
                        <span className="block">
                          تسجيل: {date.format(order.created_at * 1000)}
                        </span>
                        {!isOwnDelivery(order) && (
                          <span className="block">
                            طلع مع الدليفري:{" "}
                            {order.dispatched_at
                              ? date.format(order.dispatched_at * 1000)
                              : "—"}
                          </span>
                        )}
                        <span className="block">
                          تم التسليم:{" "}
                          {order.delivered_at
                            ? date.format(order.delivered_at * 1000)
                            : "—"}
                        </span>
                      </td>
                      <td className="p-3 border-b">
                        <span className="block">
                          {deliveryStatusLabel(
                            order,
                            statuses[order.status] || order.status,
                          )}
                        </span>
                        {isOwnDelivery(order) && (
                          <span className="block text-sm">
                            تسليم بإيدي — بدون شركة توصيل
                          </span>
                        )}
                        {order.status === "on_hold" && order.hold_note && (
                          <span className="block">{order.hold_note}</span>
                        )}
                        {order.source === "whatsapp" &&
                          order.status === "delivered" && (
                            <span className="block">
                              {order.collected_at
                                ? "تم التحصيل"
                                : "بانتظار التحصيل"}
                            </span>
                          )}
                      </td>
                      <td className="p-3 border-b">
                        <bdi>{money(order.sales_cents)}</bdi>
                      </td>
                      <td className="p-3 border-b">
                        {order.purchase_cents == null ? (
                          "غير مسجّلة"
                        ) : (
                          <bdi>{money(order.purchase_cents)}</bdi>
                        )}
                      </td>
                      <td className="p-3 border-b">
                        {inactive(order.status) ? (
                          "—"
                        ) : order.profit_cents == null ? (
                          "غير محدّد"
                        ) : (
                          <>
                            <bdi>{money(order.profit_cents)}</bdi>
                            <span className="block text-sm">
                              {order.status === "delivered"
                                ? "ربح الطلب المسلّم"
                                : "متوقّع"}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="p-3 border-b">
                        <details>
                          <summary className="cursor-pointer">
                            عرض التفاصيل
                          </summary>
                          {order.delivery_note && (
                            <p className="whitespace-pre-wrap">
                              <strong>ملاحظات التوصيل والتبديل: </strong>
                              {order.delivery_note}
                            </p>
                          )}
                          <p>
                            {[order.city, order.address]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          <ul>
                            {order.items.map((item, index) => (
                              <li key={index}>
                                {item.title} · {item.color} · {item.size} ×{" "}
                                {item.qty}
                              </li>
                            ))}
                          </ul>
                          <p>
                            دليفري على الزبونة:{" "}
                            <bdi>{money(order.delivery_charge_cents)}</bdi>
                          </p>
                          <p>
                            {isOwnDelivery(order)
                              ? "قيمة الطلب:"
                              : "قيمة الطلب مع الدليفري:"}{" "}
                            <bdi>
                              {money(
                                order.sales_cents + order.delivery_charge_cents,
                              )}
                            </bdi>
                          </p>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="navchip"
              disabled={filter.offset === 0}
              onClick={() =>
                setFilter({
                  ...filter,
                  offset: Math.max(0, filter.offset - 50),
                })
              }
            >
              السابق
            </button>
            <span>صفحة {Math.floor(filter.offset / 50) + 1}</span>
            <button
              type="button"
              className="navchip"
              disabled={!report.more}
              onClick={() =>
                setFilter({ ...filter, offset: filter.offset + 50 })
              }
            >
              التالي
            </button>
          </div>
        </>
      )}
    </section>
  );
}

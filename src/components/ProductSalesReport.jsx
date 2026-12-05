import React, { useEffect, useState } from "react";
import { api, money } from "../api.js";

const columns = [
  "الصنف واللون والقياس",
  "القطع المباعة",
  "كلفة القطعة",
  "بيع القطعة",
  "إجمالي الكلفة",
  "إجمالي البيع",
  "الربح",
];

const monthNames = [
  "كانون الثاني",
  "شباط",
  "آذار",
  "نيسان",
  "أيار",
  "حزيران",
  "تموز",
  "آب",
  "أيلول",
  "تشرين الأول",
  "تشرين الثاني",
  "كانون الأول",
];
function currentMonth() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Beirut",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return (
    parts.find((part) => part.type === "year").value +
    "-" +
    parts.find((part) => part.type === "month").value
  );
}

export default function ProductSalesReport() {
  const thisMonth = currentMonth();
  const [year, setYear] = useState(thisMonth.slice(0, 4));
  const [filter, setFilter] = useState({ day: "", month: "", offset: 0 });
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      report: "products",
      offset: String(filter.offset),
    });
    if (filter.day) params.set("day", filter.day);
    if (filter.month) params.set("month", filter.month);
    setReport(null);
    setError("");
    api("/admin/whatsapp-sales?" + params, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setReport(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [filter]);

  return (
    <section className="space-y-3">
      <p className="text-sm">
        الطلبات اللي تسلّمت. سعر البيع والربح بلا ديليفري.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-40">
          شهر تسجيل الطلب
          <select
            className="input"
            value={filter.month.slice(5)}
            onChange={(event) =>
              setFilter({
                day: "",
                month: event.target.value
                  ? year + "-" + event.target.value
                  : "",
                offset: 0,
              })
            }
          >
            <option value="">اختار الشهر</option>
            {monthNames.map((name, index) => (
              <option key={name} value={String(index + 1).padStart(2, "0")}>
                {index + 1} — {name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          سنة تسجيل الطلب
          <select
            className="input"
            value={year}
            onChange={(event) => {
              const value = event.target.value;
              setYear(value);
              if (filter.month)
                setFilter({
                  day: "",
                  month: value + filter.month.slice(4),
                  offset: 0,
                });
            }}
          >
            {Array.from(
              { length: Number(thisMonth.slice(0, 4)) - 2019 + 1 },
              (_, index) => String(Number(thisMonth.slice(0, 4)) + 1 - index),
            ).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setYear(thisMonth.slice(0, 4));
            setFilter({ day: "", month: thisMonth, offset: 0 });
          }}
        >
          هالشهر
        </button>
      </div>
      <label className="block">
        تاريخ تسجيل الطلب (اختياري)
        <input
          type="date"
          className="input"
          value={filter.day}
          onChange={(event) =>
            setFilter({ day: event.target.value, month: "", offset: 0 })
          }
        />
      </label>
      {(filter.day || filter.month) && (
        <button
          type="button"
          className="navchip"
          onClick={() => setFilter({ day: "", month: "", offset: 0 })}
        >
          كل التواريخ
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {!report && !error && <p role="status">عم يحمّل جدول المبيعات…</p>}
      {report && (
        <>
          <section
            className="card p-4 space-y-2"
            aria-label="ملخّص أرباح الفترة"
          >
            <p className="font-semibold">
              {filter.month
                ? `شهر ${monthNames[Number(filter.month.slice(5)) - 1]} ${filter.month.slice(0, 4)}`
                : filter.day
                  ? `بتاريخ ${filter.day}`
                  : "كل التواريخ"}
              {" · حسب تاريخ تسجيل الطلب"}
            </p>
            <p className="text-xl">
              ربح الطلبات المسلّمة بلا دليفري:{" "}
              <bdi>{money(report.totals.known_profit_cents)}</bdi>
            </p>
            <p>
              بيع البضاعة: <bdi>{money(report.totals.sales_cents)}</bdi> · القطع
              المسلّمة: {report.totals.quantity}
            </p>
            {report.totals.missing_quantity > 0 && (
              <p>
                كلفة {report.totals.missing_quantity} قطعة مش مسجّلة؛ ربحها مش
                محسوب بهالمبلغ.
              </p>
            )}
            <p>الطلبات المعلّقة On hold واللي بعد ما تسلّمت مش محسوبة.</p>
          </section>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            aria-label="جدول المبيعات والأرباح"
          >
            <table className="w-full text-right text-sm">
              <thead>
                <tr>
                  {columns.map((label) => (
                    <th
                      scope="col"
                      key={label}
                      className="p-2 whitespace-nowrap"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.products.map((item) => {
                  const price = item.unit_cents * item.quantity;
                  const cost =
                    item.cost_cents === null
                      ? null
                      : item.cost_cents * item.quantity;
                  return (
                    <tr key={JSON.stringify(item)} className="border-t">
                      <th scope="row" className="min-w-36 p-2 font-medium">
                        <div className="flex items-center gap-2">
                          {item.image && (
                            <img
                              src={item.image}
                              alt=""
                              width={44}
                              height={44}
                              className="size-11 shrink-0 rounded border border-stone-200 bg-stone-100 object-contain"
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                          <div>
                            <bdi>{item.title}</bdi>
                            <span className="block font-normal">
                              <bdi>
                                {item.color} · {item.size}
                              </bdi>
                            </span>
                          </div>
                        </div>
                      </th>
                      {[
                        item.quantity,
                        item.cost_cents === null
                          ? "غير مسجّلة"
                          : money(item.cost_cents),
                        money(item.unit_cents),
                        cost === null ? "—" : money(cost),
                        money(price),
                        cost === null ? "—" : money(price - cost),
                      ].map((value, index) => (
                        <td key={index} className="p-2 whitespace-nowrap">
                          {value}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t font-semibold">
                <tr>
                  <th scope="row" className="p-2">
                    إجمالي الفترة
                  </th>
                  <td className="p-2">{report.totals.quantity}</td>
                  <td colSpan={2} />
                  <td className="p-2 whitespace-nowrap">
                    {money(report.totals.known_cost_cents)}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {money(report.totals.sales_cents)}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {money(report.totals.known_profit_cents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {!report.totals.quantity && <p>ما في قطع مسلّمة بهالفترة.</p>}
          {report.totals.missing_quantity > 0 && (
            <p className="text-sm">
              كلفة {report.totals.missing_quantity} قطعة مش مسجّلة. إجمالي
              الكلفة والربح بيحسب بس القطع اللي كلفتها معروفة.
            </p>
          )}
          <div className="flex gap-2">
            {filter.offset > 0 && (
              <button
                type="button"
                className="navchip"
                onClick={() =>
                  setFilter({ ...filter, offset: filter.offset - 30 })
                }
              >
                السابق
              </button>
            )}
            {report.more && (
              <button
                type="button"
                className="navchip"
                onClick={() =>
                  setFilter({ ...filter, offset: filter.offset + 30 })
                }
              >
                التالي
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

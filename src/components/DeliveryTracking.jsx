import React, { useState } from "react";
const labels = {
  courier: "مع شركة الدليفري",
  self: "نحنا وصّلناها",
  unknown: "طريقة التسليم غير محدّدة",
};
export function deliveryDay(seconds = Date.now() / 1000) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Beirut",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(seconds * 1000)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}
export function DeliveryBadge({ order }) {
  return (
    <p className="font-semibold">
      {order.status === "confirmed"
        ? "طريقة التسليم بتتحدد وقت الإرسال"
        : labels[order.delivery_method || "unknown"]}
    </p>
  );
}
export default function DeliveryTracking({ order, busy, onSave }) {
  const [method, setMethod] = useState(order.delivery_method || "unknown");
  const [day, setDay] = useState(
    order.dispatched_at ? deliveryDay(order.dispatched_at) : deliveryDay(),
  );
  return (
    <details className="rounded-xl border border-stone-300 p-3">
      <summary className="cursor-pointer">طريقة التسليم وتاريخ الطلعة</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            id: order.id,
            action: "delivery_tracking",
            delivery_method: method,
            dispatch_day: method === "courier" ? day : undefined,
            expected_delivery_method: order.delivery_method || "unknown",
            expected_dispatched_at: order.dispatched_at ?? null,
          });
        }}
      >
        <label className="block">
          طريقة التسليم
          <select
            className="input"
            value={method}
            disabled={busy}
            onChange={(event) => setMethod(event.target.value)}
          >
            <option value="unknown">غير محدّدة — بحاجة لمراجعة</option>
            <option value="courier">شركة الدليفري</option>
            <option value="self">نحنا وصّلناها</option>
          </select>
        </label>
        {method === "courier" && (
          <label className="block">
            تاريخ الطلعة مع شركة الدليفري
            <input
              className="input"
              type="date"
              required
              max={deliveryDay()}
              value={day}
              disabled={busy}
              onChange={(event) => setDay(event.target.value)}
            />
          </label>
        )}
        <p className="text-sm">
          تعديل هالخانات ما بيغيّر حالة الطلب ولا المبالغ ولا المخزون.
        </p>
        <button className="navchip" disabled={busy}>
          احفظ طريقة التسليم والتاريخ
        </button>
      </form>
    </details>
  );
}

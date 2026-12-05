import React, { useEffect, useState } from "react";

export default function OrderHoldControls({ order, busy, onChange }) {
  const [note, setNote] = useState(order.hold_note || "");
  useEffect(
    () => setNote(order.hold_note || ""),
    [order.id, order.hold_note, order.on_hold],
  );
  const held = Boolean(order.on_hold);
  const save = (onHold) =>
    onChange({
      action: "hold",
      id: order.id,
      on_hold: onHold,
      expected_on_hold: held,
      hold_note: onHold ? note : "",
    });
  return (
    <div className="rounded-xl border p-3 space-y-2">
      <label className="block">
        سبب التعليق (اختياري)
        <input
          className="input"
          maxLength={300}
          value={note}
          disabled={busy}
          placeholder="مثلاً: ناقص قطعة، بانتظار وصولها"
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="navchip"
          disabled={busy}
          onClick={() => save(!held)}
        >
          {held ? "جاهز للإرسال — فكّ التعليق" : "حطّ الطلب On hold"}
        </button>
        {held && (
          <button
            type="button"
            className="navchip"
            disabled={busy}
            onClick={() => save(true)}
          >
            حفظ ملاحظة التعليق
          </button>
        )}
      </div>
      {held && (
        <p>القطع محجوزة بالمخزون. فكّ التعليق لما يجهز الطلب قبل إرساله.</p>
      )}
    </div>
  );
}

const columns = [
  "Order ID",
  "External ID",
  "Customer Name",
  "Customer Phone",
  "Status",
  "Payment",
  "Batch ID",
  "Amount",
  "Currency",
  "Date",
];

// Read CSV as data, including quoted commas, newlines and escaped quotes.
export function parseMikExpressCSV(source) {
  if (typeof source !== "string" || source.length > 80000)
    throw Error("ملف MikExpress كبير أو غير صالح. اختار ملف CSV حتى 80 KB.");
  source = source.replace(/^\uFEFF/, "");
  const records = [];
  let row = [],
    field = "",
    quoted = false,
    closed = false;
  const finish = () => {
    row.push(field);
    field = "";
    closed = false;
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else field += c;
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (c === ",") finish();
    else if (c === "\n" || c === "\r") {
      finish();
      if (row.some((x) => x !== "")) records.push(row);
      row = [];
      if (c === "\r" && source[i + 1] === "\n") i++;
    } else {
      if (closed || c === '"') throw Error("تنسيق CSV غير صالح.");
      field += c;
    }
  }
  if (quoted) throw Error("ملف CSV غير مكتمل.");
  finish();
  if (row.some((x) => x !== "")) records.push(row);
  const header = records.shift() || [];
  if (
    new Set(header).size !== header.length ||
    columns.some((c) => !header.includes(c))
  )
    throw Error("اختار تصدير Orders الأصلي من MikExpress مع كل الأعمدة.");
  if (!records.length || records.length > 1000)
    throw Error("الملف لازم يحتوي بين طلب واحد و1000 طلب.");
  const seen = new Set();
  return records.map((record) => {
    if (record.length !== header.length)
      throw Error("عدد خانات CSV غير متطابق.");
    const r = Object.fromEntries(
      header.map((key, i) => [key, record[i].trim()]),
    );
    if (!/^\d{1,30}$/.test(r["Order ID"]) || seen.has(r["Order ID"]))
      throw Error("رقم شحنة ناقص أو مكرّر بالملف.");
    seen.add(r["Order ID"]);
    if (!/^\d+(\.\d{1,2})?$/.test(r.Amount) || Number(r.Amount) > 1000000)
      throw Error("مبلغ شحنة غير صالح.");
    for (const c of columns)
      if (r[c].length > 150 || /[\x00-\x1f]/.test(r[c]))
        throw Error("خانة غير صالحة بالملف.");
    if (!r["Customer Name"] || !Number.isFinite(Date.parse(r.Date)))
      throw Error("اسم الزبون أو تاريخ الشحنة غير صالح.");
    return {
      id: r["Order ID"],
      external_id: r["External ID"],
      customer_name: r["Customer Name"],
      phone: r["Customer Phone"],
      status: r.Status,
      payment: r.Payment.toUpperCase(),
      batch_id: r["Batch ID"],
      amount_cents: Math.round(Number(r.Amount) * 100),
      currency: r.Currency,
      date: r.Date,
    };
  });
}

export const phoneKey = (value) => {
  let n = String(value || "").replace(/\D/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.startsWith("961")) n = n.slice(3);
  if (n.startsWith("0")) n = n.slice(1);
  return n;
};
export const isCancelledShipment = (row) => /^cancelled$/i.test(row.status);

export function compareMikExpress(courier, orders, manualLinks = {}) {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const activeReferences = new Map();
  for (const m of courier) {
    const reference = byId.has(m.external_id)
      ? m.external_id
      : manualLinks[m.id];
    if (reference && !isCancelledShipment(m))
      activeReferences.set(
        reference,
        (activeReferences.get(reference) || 0) + 1,
      );
  }
  const referenced = new Set();
  const rows = courier.map((m) => {
    const exact = byId.get(m.external_id);
    const manual = byId.get(manualLinks[m.id]);
    const order = exact || manual || null;
    if (order) referenced.add(order.id);
    const suggestions = order
      ? []
      : orders.filter(
          (o) =>
            phoneKey(m.phone).length >= 7 &&
            phoneKey(m.phone) === phoneKey(o.phone),
        );
    const issues = [];
    if (!order) issues.push("مش مربوط بطلب ClassyLine");
    if (order && (activeReferences.get(order.id) || 0) > 1)
      issues.push("أكتر من شحنة فعّالة لنفس الطلب");
    if (!["$", "USD"].includes(m.currency)) issues.push("عملة غير الدولار");
    if (!["PAID", "UNPAID"].includes(m.payment))
      issues.push("حالة دفع غير معروفة");
    if (m.payment === "PAID" && !m.batch_id)
      issues.push("PAID بلا رقم دفعة — راجع الحسابات");
    if (order && m.amount_cents !== order.total_cents)
      issues.push("المبلغ مختلف");
    if (
      order &&
      (!phoneKey(m.phone) || phoneKey(m.phone) !== phoneKey(order.phone))
    )
      issues.push("رقم الهاتف مختلف");
    if (order && order.collected_at && m.payment !== "PAID")
      issues.push("مسجّل قبض عنا، وMikExpress بعدها UNPAID");
    if (order && order.status === "delivered" && m.status !== "Delivered")
      issues.push("حالة التسليم مختلفة");
    if (isCancelledShipment(m))
      issues.push("شحنة ملغاة — ما بتعدّل الطلب المقابل");
    const allowed = order && !issues.length;
    const actions = [];
    if (allowed && !order.collected_at && m.status === "Delivered") {
      if (order.status === "confirmed" && !order.on_hold)
        actions.push({ status: "dispatched", label: "سجّل مع الدليفري" });
      if (order.status === "dispatched")
        actions.push({ status: "delivered", label: "تم التسليم للزبون" });
      if (order.status === "delivered" && m.payment === "PAID" && m.batch_id)
        actions.push({ status: "collected", label: "قبضت من MikExpress" });
    }
    return {
      key: m.id,
      courier: m,
      order,
      suggestions,
      issues,
      actions,
      match: exact ? "رقم الطلب" : manual ? "ربط يدوي" : "غير مطابق",
    };
  });
  for (const o of orders)
    if (!referenced.has(o.id))
      rows.push({
        key: "classy-" + o.id,
        courier: null,
        order: o,
        suggestions: [],
        issues: ["مش موجود بملف MikExpress"],
        actions: [],
        match: "غير مطابق",
      });
  return rows;
}

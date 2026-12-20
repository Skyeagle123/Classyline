import { parseMikExpressCSV } from "../shared/mikexpress-reconciliation.js";

export async function readCourierComparison(db, fail) {
  const snapshot = await db
    .prepare(
      "SELECT rows_json,revision,imported_at FROM mikexpress_snapshot WHERE id=1",
    )
    .first();
  const result = await db
    .prepare(
      `SELECT s.id,s.customer_name,s.phone,s.status,s.collected_at,s.on_hold,
    COALESCE(SUM(i.unit_cents*i.qty),0)+s.delivery_charge_cents AS total_cents
    FROM whatsapp_sales s LEFT JOIN whatsapp_sale_items i ON i.sale_id=s.id
    GROUP BY s.id ORDER BY s.created_at DESC,s.id DESC LIMIT 10001`,
    )
    .all();
  if (result.results.length > 10000)
    fail(413, "عدد الطلبات كبير. يلزم تقسيم المقارنة قبل المتابعة.");
  return {
    courier: JSON.parse(snapshot?.rows_json || "[]"),
    revision: snapshot?.revision || 0,
    imported_at: snapshot?.imported_at || 0,
    orders: result.results,
  };
}

export async function importCourierSnapshot(db, input, now, fail) {
  if (
    !Number.isSafeInteger(input.expected_revision) ||
    input.expected_revision < 0
  )
    fail(400, "حدّث المقارنة قبل الاستيراد.");
  let rows;
  try {
    rows = parseMikExpressCSV(input.csv);
  } catch (e) {
    fail(400, e.message);
  }
  const id = crypto.randomUUID();
  const saved = await db.batch([
    db
      .prepare(
        "UPDATE mikexpress_snapshot SET rows_json=?,revision=revision+1,imported_at=?,last_change_id=? WHERE id=1 AND revision=? RETURNING revision",
      )
      .bind(JSON.stringify(rows), now, id, input.expected_revision),
    db
      .prepare(
        "INSERT INTO audit(id,action,target,created_at) SELECT ?,'mikexpress.snapshot',?,? FROM mikexpress_snapshot WHERE id=1 AND last_change_id=?",
      )
      .bind(id, JSON.stringify({ row_count: rows.length }), now, id),
  ]);
  if (!saved[0].results?.length)
    fail(409, "ملف المقارنة تغيّر بجهاز تاني. حدّث الصفحة قبل الاستيراد.");
  return {
    revision: saved[0].results[0].revision,
    imported_at: now,
    row_count: rows.length,
  };
}

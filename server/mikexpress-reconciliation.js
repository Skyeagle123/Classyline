import {
  parseMikExpressCSV,
  phoneKey,
} from "../shared/mikexpress-reconciliation.js";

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
  const links = await db
    .prepare("SELECT shipment_id,sale_id,revision FROM mikexpress_links")
    .all();
  return {
    courier: JSON.parse(snapshot?.rows_json || "[]"),
    revision: snapshot?.revision || 0,
    imported_at: snapshot?.imported_at || 0,
    orders: result.results,
    links: Object.fromEntries(
      links.results
        .filter((r) => r.sale_id)
        .map((r) => [r.shipment_id, r.sale_id]),
    ),
    link_revisions: Object.fromEntries(
      links.results.map((r) => [r.shipment_id, r.revision]),
    ),
  };
}

export async function saveCourierLink(db, input, now, fail) {
  if (
    !/^\d{1,30}$/.test(input.shipment_id || "") ||
    !(
      input.sale_id === null ||
      (typeof input.sale_id === "string" &&
        input.sale_id.length > 0 &&
        input.sale_id.length <= 100)
    ) ||
    !Number.isSafeInteger(input.expected_snapshot_revision) ||
    input.expected_snapshot_revision < 0 ||
    !Number.isSafeInteger(input.expected_link_revision) ||
    input.expected_link_revision < 0
  )
    fail(400, "اختار طلب صحيح وحدّث المقارنة قبل الربط.");
  const snapshot = await db
    .prepare("SELECT rows_json,revision FROM mikexpress_snapshot WHERE id=1")
    .first();
  if (!snapshot || snapshot.revision !== input.expected_snapshot_revision)
    fail(409, "ملف MikExpress تغيّر. حدّث المقارنة قبل الربط.");
  const shipment = JSON.parse(snapshot.rows_json).find(
    (r) => r.id === input.shipment_id,
  );
  if (!shipment) fail(400, "الشحنة مش موجودة بملف المقارنة.");
  if (
    shipment.external_id &&
    (await db
      .prepare("SELECT id FROM whatsapp_sales WHERE id=?")
      .bind(shipment.external_id)
      .first())
  )
    fail(400, "الشحنة مربوطة أصلاً برقم طلب ClassyLine.");
  if (input.sale_id !== null) {
    const sale = await db
      .prepare("SELECT phone FROM whatsapp_sales WHERE id=?")
      .bind(input.sale_id)
      .first();
    if (
      !sale ||
      phoneKey(shipment.phone).length < 7 ||
      phoneKey(sale.phone) !== phoneKey(shipment.phone)
    )
      fail(400, "اختار طلب بنفس رقم هاتف الشحنة.");
  }
  const id = crypto.randomUUID();
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO mikexpress_links(shipment_id,sale_id,revision,updated_at,last_change_id)
      SELECT ?,?,1,?,? WHERE EXISTS(SELECT 1 FROM mikexpress_snapshot WHERE id=1 AND revision=?)
        AND (?=0 OR EXISTS(SELECT 1 FROM mikexpress_links WHERE shipment_id=?))
      ON CONFLICT(shipment_id) DO UPDATE SET sale_id=excluded.sale_id,revision=mikexpress_links.revision+1,
        updated_at=excluded.updated_at,last_change_id=excluded.last_change_id
      WHERE mikexpress_links.revision=? RETURNING revision`,
      )
      .bind(
        input.shipment_id,
        input.sale_id,
        now,
        id,
        input.expected_snapshot_revision,
        input.expected_link_revision,
        input.shipment_id,
        input.expected_link_revision,
      ),
    db
      .prepare(
        `INSERT INTO audit(id,action,target,created_at) SELECT ?,'mikexpress.link',?,?
      FROM mikexpress_links WHERE shipment_id=? AND last_change_id=?`,
      )
      .bind(
        id,
        JSON.stringify({
          shipment_id: input.shipment_id,
          sale_id: input.sale_id,
        }),
        now,
        input.shipment_id,
        id,
      ),
  ]);
  if (!result[0].results?.length)
    fail(409, "الربط تغيّر بجهاز تاني. حدّث المقارنة وراجع الطلب.");
  return { ok: true, revision: result[0].results[0].revision };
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

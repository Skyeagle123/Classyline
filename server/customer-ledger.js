export async function customerLedger({ db, url, integer, fail }) {
  const status = url.searchParams.get("status") || "";
  if (
    ![
      "",
      "pending",
      "on_hold",
      "confirmed",
      "dispatched",
      "delivered",
      "cancelled",
      "returned",
      "returned_damaged",
    ].includes(status)
  )
    fail(400, "Invalid order status");
  const offset = integer(
    Number(url.searchParams.get("offset") ?? 0),
    0,
    1000000,
  );
  // WhatsApp items retain purchase costs at the time of sale. Website orders
  // have no purchase-cost snapshot; never substitute today's catalog costs.
  const ledger = `WITH ledger AS (
    SELECT 'whatsapp' AS source, s.id, s.customer_name, s.phone,
      COALESCE(s.city, '') AS city, s.address,
      CASE WHEN s.status='confirmed' AND s.on_hold=1 THEN 'on_hold' ELSE s.status END AS status, s.created_at,
      s.hold_note, s.delivery_note,
      s.collected_at, s.delivery_charge_cents,
      COALESCE(SUM(i.unit_cents * i.qty), 0) AS sales_cents,
      CASE WHEN COUNT(i.variant_id) > 0 AND COUNT(i.cost_cents) = COUNT(i.variant_id)
        THEN SUM(i.cost_cents * i.qty) END AS purchase_cents,
      (SELECT json_group_array(json_object('title', title, 'color', color, 'size', size, 'qty', qty))
        FROM whatsapp_sale_items WHERE sale_id=s.id) AS items
    FROM whatsapp_sales s LEFT JOIN whatsapp_sale_items i ON i.sale_id=s.id
    GROUP BY s.id
    UNION ALL
    SELECT 'website', s.id, s.customer_name, s.phone, '', s.address, s.status,
      s.created_at, '', '', NULL, s.delivery_cents, s.subtotal_cents, NULL,
      (SELECT json_group_array(json_object('title', title, 'color', color, 'size', size, 'qty', qty))
        FROM order_items WHERE order_id=s.id)
    FROM orders s
  ), filtered AS (SELECT * FROM ledger WHERE (?1='' OR status=?1))`;
  const [rows, totals] = await db.batch([
    db
      .prepare(
        `${ledger} SELECT *,
      CASE WHEN status IN ('pending','on_hold','confirmed','dispatched','delivered')
        THEN sales_cents-purchase_cents END AS profit_cents
      FROM filtered ORDER BY created_at DESC, source DESC, id DESC LIMIT 51 OFFSET ?2`,
      )
      .bind(status, offset),
    db
      .prepare(
        `${ledger} SELECT COUNT(*) AS order_count,
      COUNT(DISTINCT phone) AS customer_count,
      COALESCE(SUM(CASE WHEN status='delivered' THEN sales_cents-purchase_cents END),0) AS delivered_profit_cents,
      COALESCE(SUM(CASE WHEN status IN ('pending','on_hold','confirmed','dispatched') THEN sales_cents-purchase_cents END),0) AS expected_profit_cents,
      COALESCE(SUM(CASE WHEN status IN ('pending','on_hold','confirmed','dispatched','delivered') AND purchase_cents IS NULL THEN 1 ELSE 0 END),0) AS missing_cost_count
      FROM filtered`,
      )
      .bind(status),
  ]);
  return {
    orders: rows.results
      .slice(0, 50)
      .map((row) => ({ ...row, items: JSON.parse(row.items) })),
    summary: totals.results[0],
    more: rows.results.length > 50,
    offset,
  };
}

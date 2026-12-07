import { beirutDay, dispatchBounds } from "./delivery-dates.js";
import { digest } from "./security.js";
import { normalizePhone } from "./checkout.js";
import { customerLedger } from "./customer-ledger.js";

export async function whatsappSales({
  db,
  method,
  request,
  now,
  url,
  body,
  text,
  integer,
  fail,
}) {
  if (method === "GET") {
    if (url.searchParams.get("report") === "customers")
      return customerLedger({ db, url, integer, fail });
    if (url.searchParams.has("customer")) {
      const query = (url.searchParams.get("customer") || "").trim();
      if (query.length > 100 || /[\x00-\x1f]/.test(query))
        fail(400, "Invalid customer search");
      if (query.length < 2) return { customers: [], more: false };
      let digits = query.replace(/[٠-٩۰-۹]/g, (digit) =>
        String(
          "٠١٢٣٤٥٦٧٨٩".includes(digit)
            ? "٠١٢٣٤٥٦٧٨٩".indexOf(digit)
            : "۰۱۲۳۴۵۶۷۸۹".indexOf(digit),
        ),
      );
      digits = /^[+\d ()-]+$/.test(digits) ? digits.replace(/\D/g, "") : "";
      if (digits.startsWith("00")) digits = digits.slice(2);
      else if (digits.startsWith("0")) digits = digits.slice(1);
      const rows = await db
        .prepare(
          `
        WITH history AS (
          SELECT id, customer_name, phone, COALESCE(city, '') AS city, address,
            created_at, 'whatsapp' AS source FROM whatsapp_sales
          UNION ALL
          SELECT id, customer_name, phone, '' AS city, address,
            created_at, 'website' AS source FROM orders
        ), latest AS (
          SELECT *, ROW_NUMBER() OVER (
            PARTITION BY phone ORDER BY created_at DESC, source DESC, id DESC
          ) AS position FROM history
        )
        SELECT customer_name, phone, city, address FROM latest
        WHERE position = 1 AND (
          instr(lower(customer_name), lower(?)) > 0 OR
          (? <> '' AND instr(phone, ?) > 0)
        )
        ORDER BY created_at DESC, phone LIMIT 11
      `,
        )
        .bind(query, digits.length >= 2 ? digits : "", digits)
        .all();
      return {
        customers: rows.results.slice(0, 10),
        more: rows.results.length > 10,
      };
    }
    const day = url.searchParams.get("day");
    if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day))
      fail(400, "Invalid date");
    const offset = integer(
      Number(url.searchParams.get("offset") ?? 0),
      0,
      1000000,
    );
    if (url.searchParams.get("report") === "products") {
      const month = url.searchParams.get("month");
      if (
        month !== null &&
        (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || day !== null)
      )
        fail(400, "Choose a valid month or day");
      const start = month ? month + "-01" : day;
      const end = month ? month + "-31" : day;
      const grouped = `
        SELECT i.variant_id, i.title, i.color, i.size, i.cost_cents, i.unit_cents,
          SUM(i.qty) AS quantity
        FROM whatsapp_sale_items i JOIN whatsapp_sales s ON s.id = i.sale_id
        WHERE s.status = 'delivered' AND (?1 IS NULL OR s.business_day BETWEEN ?1 AND ?2)
        GROUP BY i.variant_id, i.title, i.color, i.size, i.cost_cents, i.unit_cents`;
      const [rows, totals] = await db.batch([
        db
          .prepare(
            `SELECT sales.*, p.image FROM (${grouped}) AS sales
          LEFT JOIN variants v ON v.id = sales.variant_id
          LEFT JOIN products p ON p.id = v.product_id
          ORDER BY sales.title, sales.variant_id, sales.color, sales.size, sales.cost_cents, sales.unit_cents LIMIT 31 OFFSET ?`,
          )
          .bind(start, end, offset),
        db
          .prepare(
            `SELECT COALESCE(SUM(quantity), 0) AS quantity,
          COALESCE(SUM(unit_cents * quantity), 0) AS sales_cents,
          COALESCE(SUM(cost_cents * quantity), 0) AS known_cost_cents,
          COALESCE(SUM((unit_cents - cost_cents) * quantity), 0) AS known_profit_cents,
          COALESCE(SUM(CASE WHEN cost_cents IS NULL THEN quantity ELSE 0 END), 0) AS missing_quantity
          FROM (${grouped})`,
          )
          .bind(start, end),
      ]);
      return {
        products: rows.results.slice(0, 30),
        totals: totals.results[0],
        more: rows.results.length > 30,
      };
    }
    const query = (url.searchParams.get("q") || "").trim();
    if (query.length > 100 || /[\x00-\x1f]/.test(query))
      fail(400, "أدخل اسم أو رقم حتى 100 حرف");
    let digits = query.replace(/[٠-٩۰-۹]/g, (digit) =>
      String(
        "٠١٢٣٤٥٦٧٨٩".includes(digit)
          ? "٠١٢٣٤٥٦٧٨٩".indexOf(digit)
          : "۰۱۲۳۴۵۶۷۸۹".indexOf(digit),
      ),
    );
    digits = /^[+\d ()-]+$/.test(digits) ? digits.replace(/\D/g, "") : "";
    if (digits.startsWith("00")) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    const matchingCustomer = `(? = '' OR instr(lower(s.customer_name), lower(?)) > 0
      OR (? <> '' AND instr(s.phone, ?) > 0))`;
    const dateBasis = url.searchParams.get("date_basis") || "created";
    const method = url.searchParams.get("delivery_method") || "";
    if (
      !["created", "dispatched"].includes(dateBasis) ||
      !["", "unknown", "courier", "self"].includes(method)
    )
      fail(400, "اختار طريقة التسليم والتاريخ");
    const bounds =
      dateBasis === "dispatched" && day
        ? dispatchBounds(day, fail)
        : [null, null];
    const dateFilter =
      dateBasis === "dispatched"
        ? `s.delivery_method != 'self' AND s.dispatched_at IS NOT NULL AND (? IS NULL OR (s.dispatched_at >= ? AND s.dispatched_at < ?))`
        : `(? IS NULL OR s.business_day = ?)`;
    const filters = `${dateFilter} AND (? = '' OR s.delivery_method = ?) AND ${matchingCustomer}`;
    const filterParams = [
      ...(dateBasis === "dispatched" ? [day, ...bounds] : [day, day]),
      method,
      method,
      query,
      query,
      digits,
      digits,
    ];
    const rows = await db
      .prepare(
        `SELECT s.id, customer_name, phone, address, city, status, created_at, dispatched_at,
        delivered_at, collected_at, delivery_charge_cents, delivery_cost_cents, on_hold, hold_note, delivery_note, delivery_method,
        SUM(i.unit_cents * i.qty) AS subtotal_cents,
        CASE WHEN COUNT(i.cost_cents) = COUNT(*) THEN SUM(i.cost_cents * i.qty) END AS purchase_cents,
        json_group_array(json_object('variant_id', i.variant_id, 'title', i.title, 'size', i.size, 'color', i.color,
          'qty', i.qty, 'unit_cents', i.unit_cents)) AS items
       FROM whatsapp_sales s JOIN whatsapp_sale_items i ON i.sale_id = s.id
       WHERE ${filters}
       GROUP BY s.id ORDER BY s.created_at DESC, s.id DESC LIMIT 31 OFFSET ?`,
      )
      .bind(...filterParams, offset)
      .all();
    const summary =
      day &&
      (await db
        .prepare(
          `WITH delivered AS (
         SELECT s.id, s.collected_at, s.delivery_charge_cents, s.delivery_cost_cents,
           SUM(i.unit_cents * i.qty) AS subtotal,
           CASE WHEN COUNT(i.cost_cents) = COUNT(*) THEN SUM(i.cost_cents * i.qty) END AS purchase
         FROM whatsapp_sales s JOIN whatsapp_sale_items i ON i.sale_id = s.id
         WHERE ${filters} AND s.status = 'delivered'
         GROUP BY s.id
       )
       SELECT COUNT(*) AS delivered_count, COUNT(*) - COUNT(purchase) AS missing_cost,
         COALESCE(SUM(subtotal),0) AS sales_cents, COALESCE(SUM(delivery_cost_cents),0) AS delivery_cents,
         COALESCE(SUM(subtotal - purchase),0) AS profit_cents,
         COALESCE(SUM(CASE WHEN collected_at IS NULL THEN subtotal + delivery_charge_cents END),0) AS outstanding_cents
       FROM delivered`,
        )
        .bind(...filterParams)
        .first());
    const trackingSummary =
      dateBasis === "dispatched"
        ? await db
            .prepare(
              `
      WITH shipments AS (
        SELECT s.id, s.status, s.delivery_method, s.collected_at, s.delivery_charge_cents,
          SUM(i.unit_cents * i.qty) AS subtotal
        FROM whatsapp_sales s JOIN whatsapp_sale_items i ON i.sale_id=s.id
        WHERE ${filters} GROUP BY s.id
      ) SELECT COUNT(*) AS matching_count,
        COALESCE(SUM(delivery_method='courier'),0) AS courier_count,
        COALESCE(SUM(delivery_method='unknown'),0) AS unknown_count,
        COALESCE(SUM(CASE WHEN delivery_method='courier' THEN subtotal+delivery_charge_cents ELSE 0 END),0) AS courier_total_cents,
        COALESCE(SUM(CASE WHEN delivery_method='courier' AND collected_at IS NULL AND status IN ('dispatched','delivered')
          THEN subtotal+delivery_charge_cents ELSE 0 END),0) AS outstanding_cents
      FROM shipments`,
            )
            .bind(...filterParams)
            .first()
        : null;
    return {
      summary,
      tracking_summary: trackingSummary,
      orders: rows.results
        .slice(0, 30)
        .map((row) => ({ ...row, items: JSON.parse(row.items) })),
      more: rows.results.length > 30,
    };
  }

  const input = await body(request);
  if (method === "PUT") {
    if (input.action === "price") {
      const product = text(input.product_id, 100);
      const price = integer(input.price_cents, 0, 100000000);
      const expected = integer(input.expected_price_cents, 0, 100000000);
      const result = await db
        .prepare(
          "UPDATE products SET price_cents = ? WHERE id = ? AND price_cents = ?",
        )
        .bind(price, product, expected)
        .run();
      if (!result.meta.changes)
        fail(409, "سعر المنتج تغيّر. حدّث الصفحة وحاول مرّة تانية.");
      await db
        .prepare("INSERT INTO audit VALUES (?,?,?,?)")
        .bind(crypto.randomUUID(), "inventory.price_edit", product, now)
        .run();
      return { ok: true };
    }
    if (input.action === "stock") {
      const variant = text(input.variant_id, 100);
      const stock = integer(input.stock, 0, 1000000);
      const expected = integer(input.expected_stock, 0, 1000000);
      const result = await db
        .prepare("UPDATE variants SET stock = ? WHERE id = ? AND stock = ?")
        .bind(stock, variant, expected)
        .run();
      if (!result.meta.changes)
        fail(409, "Stock changed. Refresh and try again.");
      await db
        .prepare("INSERT INTO audit VALUES (?,?,?,?)")
        .bind(crypto.randomUUID(), "inventory.stock_edit", variant, now)
        .run();
      return { ok: true };
    }
    const product = text(input.product_id, 100);
    const exists = await db
      .prepare("SELECT id FROM products WHERE id = ?")
      .bind(product)
      .first();
    if (!exists) fail(404, "Product not found");
    if (input.cost_cents === null) {
      await db
        .prepare("DELETE FROM product_purchase_costs WHERE product_id = ?")
        .bind(product)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO product_purchase_costs(product_id, cost_cents) VALUES (?,?)
         ON CONFLICT(product_id) DO UPDATE SET cost_cents = excluded.cost_cents`,
        )
        .bind(product, integer(input.cost_cents, 0, 100000000))
        .run();
    }
    return { ok: true };
  }

  function saleDetails(input) {
    const name = text(input.customer_name, 100);
    const phone = normalizePhone(input.phone);
    if (!phone) fail(400, "Invalid phone number");
    const address = text(input.address, 320);
    const city =
      input.city === undefined || input.city === ""
        ? null
        : text(input.city, 100);
    const charge = integer(input.delivery_charge_cents, 0, 100000000);
    const delivery = integer(input.delivery_cost_cents, 0, 100000000);
    if (
      !Array.isArray(input.items) ||
      !input.items.length ||
      input.items.length > 20
    )
      fail(400, "Choose between 1 and 20 different items");
    const items = input.items.map((item) => {
      if (!item || typeof item !== "object") fail(400, "Invalid item");
      return [
        text(item.variant_id, 100),
        integer(item.qty, 1, 20),
        integer(item.unit_cents, 0, 100000000),
      ];
    });
    if (new Set(items.map(([variant]) => variant)).size !== items.length)
      fail(400, "Combine quantities for the same size and color");
    return { name, phone, address, city, charge, delivery, items };
  }

  const id = text(input.id, 80);
  if (method === "PATCH") {
    if (input.action === "self_deliver") {
      const result = await db
        .prepare(
          `UPDATE whatsapp_sales SET status='delivered', delivery_method='self', delivered_at=?
        WHERE id=? AND status='confirmed' AND collected_at IS NULL AND on_hold=0`,
        )
        .bind(now, id)
        .run();
      if (!result.meta.changes)
        fail(409, "الطلب تغيّر أو معلّق. حدّث الصفحة قبل التسليم");
      await db
        .prepare("INSERT INTO audit VALUES (?,?,?,?)")
        .bind(crypto.randomUUID(), "whatsapp_sale.self_deliver", id, now)
        .run();
      return { ok: true };
    }
    if (input.action === "delivery_tracking") {
      const current = await db
        .prepare(
          "SELECT status, delivery_method, dispatched_at FROM whatsapp_sales WHERE id=?",
        )
        .bind(id)
        .first();
      if (!current) fail(404, "Order not found");
      if (["confirmed", "cancelled"].includes(current.status))
        fail(409, "تعديل طريقة التسليم متاح بعد خروج الطلب أو تسليمه");
      if (
        !["unknown", "courier", "self"].includes(input.delivery_method) ||
        input.expected_delivery_method !== current.delivery_method ||
        input.expected_dispatched_at !== current.dispatched_at
      )
        fail(409, "طريقة التسليم تغيّرت. حدّث الصفحة وحاول مجدداً");
      let dispatched = current.dispatched_at;
      if (input.delivery_method === "courier") {
        const [start] = dispatchBounds(input.dispatch_day, fail);
        if (input.dispatch_day > beirutDay(now))
          fail(400, "تاريخ الطلعة ما بيكون بالمستقبل");
        if (dispatched === null || beirutDay(dispatched) !== input.dispatch_day)
          dispatched = start + 43200;
      }
      const result = await db
        .prepare(
          `UPDATE whatsapp_sales SET delivery_method=?, dispatched_at=?
        WHERE id=? AND delivery_method=? AND dispatched_at IS ? AND status NOT IN ('confirmed','cancelled')`,
        )
        .bind(
          input.delivery_method,
          dispatched,
          id,
          current.delivery_method,
          current.dispatched_at,
        )
        .run();
      if (!result.meta.changes) fail(409, "الطلب تغيّر. حدّث الصفحة");
      await db
        .prepare("INSERT INTO audit VALUES (?,?,?,?)")
        .bind(crypto.randomUUID(), "whatsapp_sale.delivery_tracking", id, now)
        .run();
      return { ok: true };
    }

    if (input.action === "hold") {
      if (
        typeof input.on_hold !== "boolean" ||
        typeof input.expected_on_hold !== "boolean"
      )
        fail(400, "Choose the hold state");
      const note = holdNote(input.hold_note, fail);
      const result = await db
        .prepare(
          `UPDATE whatsapp_sales SET on_hold=?, hold_note=?
        WHERE id=? AND status='confirmed' AND collected_at IS NULL AND on_hold=?`,
        )
        .bind(
          Number(input.on_hold),
          input.on_hold ? note : "",
          id,
          Number(input.expected_on_hold),
        )
        .run();
      if (!result.meta.changes)
        fail(409, "الطلب تغيّر. حدّث الصفحة؛ التعليق متاح قبل الإرسال فقط.");
      return { ok: true };
    }
    if (input.action === "edit") {
      const current = await db
        .prepare(
          "SELECT status, collected_at, city, delivery_note FROM whatsapp_sales WHERE id = ?",
        )
        .bind(id)
        .first();
      if (!current) fail(404, "Order not found");
      if (
        current.collected_at !== null ||
        !["confirmed", "dispatched"].includes(current.status)
      )
        fail(409, "Only active orders can be edited before delivery");
      const { name, phone, address, city, charge, delivery, items } =
        saleDetails(input);
      const savedCity = input.city === undefined ? current.city : city;
      const savedDeliveryNote =
        input.delivery_note === undefined
          ? current.delivery_note
          : deliveryNote(input.delivery_note, fail);
      const hash = await digest(
        JSON.stringify([
          name,
          phone,
          address,
          charge,
          delivery,
          items,
          ...(savedCity ? [savedCity] : []),
          ...(savedDeliveryNote ? ["delivery_note", savedDeliveryNote] : []),
        ]),
      );
      const oldItems = (
        await db
          .prepare(
            "SELECT variant_id, qty FROM whatsapp_sale_items WHERE sale_id = ?",
          )
          .bind(id)
          .all()
      ).results;
      const statements = [
        db
          .prepare(
            `UPDATE whatsapp_sales SET request_hash = ?, customer_name = ?, phone = ?, address = ?, city = ?,
              delivery_charge_cents = ?, delivery_cost_cents = ?, delivery_note = ?
             WHERE id = ? AND status = ? AND collected_at IS NULL`,
          )
          .bind(
            hash,
            name,
            phone,
            address,
            savedCity,
            charge,
            delivery,
            savedDeliveryNote,
            id,
            current.status,
          ),
        ...oldItems.map(({ variant_id, qty }) =>
          db
            .prepare("UPDATE variants SET stock = stock + ? WHERE id = ?")
            .bind(qty, variant_id),
        ),
        db
          .prepare("DELETE FROM whatsapp_sale_items WHERE sale_id = ?")
          .bind(id),
        ...items.map(([variant, qty, price]) =>
          db
            .prepare(
              `INSERT INTO whatsapp_sale_items(sale_id, variant_id, title, size, color, unit_cents, cost_cents, qty)
               VALUES (?, ?, (SELECT p.title FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?),
                (SELECT size FROM variants WHERE id = ?), (SELECT color FROM variants WHERE id = ?), ?,
                (SELECT c.cost_cents FROM variants v JOIN product_purchase_costs c ON c.product_id = v.product_id WHERE v.id = ?), ?)`,
            )
            .bind(id, variant, variant, variant, variant, price, variant, qty),
        ),
        db
          .prepare("INSERT INTO audit VALUES (?,?,?,?)")
          .bind(crypto.randomUUID(), "whatsapp_sale.edit", id, now),
      ];
      try {
        const results = await db.batch(statements);
        if (!results[0].meta.changes)
          fail(409, "Order changed. Refresh before editing it again.");
      } catch (error) {
        if (error.status) throw error;
        if (/constraint/i.test(error.message))
          fail(
            409,
            "An item is unavailable or has insufficient stock. Refresh and try again.",
          );
        throw error;
      }
      return { ok: true };
    }
    const from = text(input.from, 24);
    const status = text(input.status, 24);
    const transitions = {
      confirmed: ["dispatched", "cancelled"],
      dispatched: ["delivered", "returned", "returned_damaged"],
      delivered: ["returned", "returned_damaged", "collected"],
    };
    if (
      !Object.hasOwn(transitions, from) ||
      !transitions[from].includes(status)
    )
      fail(400, "Invalid status transition");
    const result = await db
      .prepare(
        `UPDATE whatsapp_sales SET status = CASE WHEN ? = 'collected' THEN status ELSE ? END,
        dispatched_at = CASE WHEN ? = 'dispatched' THEN ? ELSE dispatched_at END,
        delivery_method = CASE WHEN ? = 'dispatched' THEN 'courier' ELSE delivery_method END,
        delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END,
        collected_at = CASE WHEN ? = 'collected' THEN ? ELSE collected_at END
       WHERE id = ? AND status = ? AND collected_at IS NULL
         AND (? != 'dispatched' OR on_hold = 0)`,
      )
      .bind(
        status,
        status,
        status,
        now,
        status,
        status,
        now,
        status,
        now,
        id,
        from,
        status,
      )
      .run();
    if (!result.meta.changes)
      fail(409, "Order changed. Refresh to see its status.");
    return { ok: true };
  }

  const { name, phone, address, city, charge, delivery, items } =
    saleDetails(input);
  if (input.on_hold !== undefined && typeof input.on_hold !== "boolean")
    fail(400, "Choose the hold state");
  const onHold = input.on_hold === true;
  const note = holdNote(input.hold_note, fail);
  const shipmentNote = deliveryNote(input.delivery_note, fail);
  if (!onHold && note) fail(400, "ملاحظة التعليق بدها طلب On hold");
  const hash = await digest(
    JSON.stringify([
      name,
      phone,
      address,
      charge,
      delivery,
      items,
      ...(city ? [city] : []),
      ...(onHold ? ["on_hold", note] : []),
      ...(shipmentNote ? ["delivery_note", shipmentNote] : []),
    ]),
  );
  async function alreadySaved() {
    const existing = await db
      .prepare("SELECT request_hash FROM whatsapp_sales WHERE id = ?")
      .bind(id)
      .first();
    if (existing && existing.request_hash !== hash)
      fail(409, "This order number is already in use");
    return Boolean(existing);
  }
  if (await alreadySaved()) return { id };
  const statements = [
    db
      .prepare(
        `INSERT INTO whatsapp_sales(id, request_hash, customer_name, phone, address, city,
        delivery_charge_cents, delivery_cost_cents, created_at, business_day, on_hold, hold_note, delivery_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id,
        hash,
        name,
        phone,
        address,
        city,
        charge,
        delivery,
        now,
        businessDay(now),
        Number(onHold),
        note,
        shipmentNote,
      ),
    ...items.map(([variant, qty, price]) =>
      db
        .prepare(
          `INSERT INTO whatsapp_sale_items(sale_id, variant_id, title, size, color, unit_cents, cost_cents, qty)
       VALUES (?, ?, (SELECT p.title FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?),
        (SELECT size FROM variants WHERE id = ?), (SELECT color FROM variants WHERE id = ?), ?,
        (SELECT c.cost_cents FROM variants v JOIN product_purchase_costs c ON c.product_id = v.product_id WHERE v.id = ?), ?)`,
        )
        .bind(id, variant, variant, variant, variant, price, variant, qty),
    ),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    if (await alreadySaved()) return { id };
    if (/constraint/i.test(error.message))
      fail(
        409,
        "An item is unavailable or has insufficient stock. Refresh stock before retrying.",
      );
    throw error;
  }
  return { id };
}

function holdNote(value = "", fail) {
  if (
    typeof value !== "string" ||
    value.length > 300 ||
    /[\x00-\x1f]/.test(value)
  ) {
    fail(400, "ملاحظة التعليق لازم تكون نص حتى 300 حرف");
  }
  return value.trim();
}

function deliveryNote(value = "", fail) {
  if (
    typeof value !== "string" ||
    value.length > 1000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  )
    fail(400, "ملاحظات التوصيل لازم تكون نص حتى 1000 حرف");
  return value.trim();
}

export async function whatsappCosts(db) {
  const { results } = await db
    .prepare("SELECT product_id, cost_cents FROM product_purchase_costs")
    .all();
  return { costs: results };
}

function businessDay(now) {
  const parts = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Beirut",
  }).formatToParts(now * 1000);
  const date = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return [date.year, date.month, date.day].join("-");
}

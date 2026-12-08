// The owner's rule: zero customer delivery charge means personal delivery.
// This changes presentation only; delivery completion still requires confirmation.
export const isOwnDelivery = (order) => order.delivery_charge_cents === 0;
export function deliveryStatusLabel(order, fallback) {
  if (!isOwnDelivery(order)) return fallback;
  return (
    {
      confirmed: "مؤكّد — تسليم بإيدي",
      dispatched: "بانتظار التسليم بإيدي",
      delivered: "تم التسليم بإيدي",
    }[order.status] || fallback
  );
}
export function deliveryActionLabel(order, action, fallback) {
  if (!isOwnDelivery(order)) return fallback;
  if (action === "dispatched") return "جهّز للتسليم بإيدي";
  if (action === "delivered") return "تم التسليم بإيدي";
  return fallback;
}

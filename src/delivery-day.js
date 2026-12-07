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

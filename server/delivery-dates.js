const formatter = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Beirut",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function beirutDay(seconds) {
  const p = Object.fromEntries(
    formatter.formatToParts(seconds * 1000).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}
export function validDay(day) {
  return (
    typeof day === "string" &&
    /^(19|20)\d{2}-\d{2}-\d{2}$/.test(day) &&
    !Number.isNaN(Date.parse(day + "T00:00:00Z")) &&
    new Date(day + "T00:00:00Z").toISOString().slice(0, 10) === day
  );
}
export function dispatchBounds(day, fail) {
  if (!validDay(day)) fail(400, "اختار تاريخ طلعة صحيح");
  const utc = Date.parse(day + "T00:00:00Z") / 1000;
  const next = new Date((utc + 86400) * 1000).toISOString().slice(0, 10);
  // Find the first real instant in each Beirut calendar day, including DST
  // transitions where midnight is skipped or the day is 23/25 hours long.
  function start(target, center) {
    let lo = center - 86400,
      hi = center + 86400;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (beirutDay(mid) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  return [start(day, utc), start(next, utc + 86400)];
}

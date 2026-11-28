import React, { useRef, useState } from "react";
import { api } from "../api.js";

export default function CustomerLookup({ onPick }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const version = useRef(0);

  async function search() {
    const current = ++version.current;
    if (query.trim().length < 2) {
      setMessage("اكتب حرفين أو رقمين على الأقل");
      return;
    }
    setBusy(true);
    setResults([]);
    setMore(false);
    setMessage("");
    try {
      const data = await api(
        "/admin/whatsapp-sales?customer=" + encodeURIComponent(query.trim()),
      );
      if (current !== version.current) return;
      setResults(data.customers);
      setMore(data.more);
      if (!data.customers.length)
        setMessage(
          "ما لقينا زبونة بهالاسم أو الرقم. فيك تعبّي البيانات تحت لزبونة جديدة.",
        );
    } catch (error) {
      if (current === version.current) setMessage(error.message);
    } finally {
      if (current === version.current) setBusy(false);
    }
  }

  return (
    <section
      className="rounded-xl border border-stone-300 p-3 space-y-3"
      aria-label="زبونة سابقة"
    >
      <h3 className="text-lg font-semibold">زبونة سابقة؟</h3>
      <label className="block">
        ابحث بالاسم أو رقم الواتساب
        <input
          className="input"
          type="search"
          maxLength={100}
          value={query}
          onChange={(event) => {
            version.current += 1;
            setQuery(event.target.value);
            setResults([]);
            setMore(false);
            setMessage("");
            setBusy(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              search();
            }
          }}
        />
      </label>
      <button
        type="button"
        className="navchip"
        disabled={busy}
        onClick={search}
      >
        {busy ? "عم نفتّش…" : "بحث عن زبونة"}
      </button>
      <p className="text-sm">
        اختار الزبونة لتعبئة بياناتها من آخر طلب. تأكّد من العنوان وعدّله إذا
        تغيّر.
      </p>
      <p role="status">{message}</p>
      {results.length > 0 && (
        <ul className="space-y-2 max-h-72 overflow-y-auto">
          {results.map((saved) => (
            <li key={saved.phone}>
              <button
                type="button"
                className="navchip w-full text-start"
                onClick={() => {
                  version.current += 1;
                  onPick(saved);
                  setResults([]);
                  setMore(false);
                  setMessage(
                    "تعبّت بيانات الزبونة. فيك تعدّلها قبل تسجيل الطلب.",
                  );
                }}
              >
                <span className="block font-semibold" dir="auto">
                  {saved.customer_name}
                </span>
                <span className="block" dir="ltr">
                  {saved.phone}
                </span>
                <span className="block text-sm" dir="auto">
                  {[saved.city, saved.address].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <p>
          في نتائج أكتر. زيد أحرف من الاسم أو أرقام من الواتساب لتضيّق البحث.
        </p>
      )}
    </section>
  );
}

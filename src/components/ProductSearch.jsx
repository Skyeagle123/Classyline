import React, { useEffect, useRef, useState } from "react";
import { loadProducts } from "../utils.js";
export default function ProductSearch({ open, onClose }) {
  const ref = useRef(null),
    [query, setQuery] = useState(""),
    [products, setProducts] = useState([]),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    ref.current?.showModal();
    setError("");
    loadProducts()
      .then((p) => live && setProducts(p))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
      ref.current?.close();
    };
  }, [open]);
  const matches = query.trim()
    ? products
        .filter((p) =>
          p.title.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .slice(0, 12)
    : [];
  return (
    <dialog
      ref={ref}
      className="product-search"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <h2 className="text-3xl">Find your favourite</h2>
          <button
            type="button"
            className="navchip"
            onClick={onClose}
            aria-label="Close search"
          >
            ×
          </button>
        </div>
        <label className="block">
          Search products
          <input
            className="input"
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by product name"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <ul>
          {matches.map((p) => (
            <li key={p.id}>
              <a href={`/product/${p.id}`} onClick={onClose}>
                <img src={p.image} alt="" width="52" height="65" />
                <span>{p.title}</span>
              </a>
            </li>
          ))}
        </ul>
        {query.trim() && !matches.length && !error && (
          <p role="status">No matching products.</p>
        )}
        <a href="/category/shop-all" className="navchip" onClick={onClose}>
          Browse all products →
        </a>
      </div>
    </dialog>
  );
}

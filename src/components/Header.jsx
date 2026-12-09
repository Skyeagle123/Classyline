import React from "react";
import { useCart } from "../store.jsx";
import CartDrawer from "./CartDrawer.jsx";
import ShopNavigation from "./ShopNavigation.jsx";
import ProductSearch from "./ProductSearch.jsx";
export default function Header() {
  const { count } = useCart(),
    [open, setOpen] = React.useState(false),
    [search, setSearch] = React.useState(false);
  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="boutique-header">
        <div className="announcement">Delivery across Lebanon · $4</div>
        <div className="boutique-masthead">
          <ShopNavigation />
          <a href="/" className="boutique-brand" aria-label="ClassyLine home">
            <img
              src="/classyline-christmas-family-logo.jpg"
              alt=""
              width="54"
              height="54"
            />
            <span>ClassyLine</span>
          </a>
          <div className="boutique-tools">
            <button
              type="button"
              aria-label="Search products"
              className="icon-button"
              onClick={() => setSearch(true)}
            >
              <svg
                width="23"
                height="23"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
                focusable="false"
              >
                <circle cx="10.5" cy="10.5" r="7" />
                <path d="m16 16 5 5" />
              </svg>
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Open shopping bag, ${count} items`}
              onClick={() => setOpen(true)}
            >
              <svg
                width="24"
                height="25"
                viewBox="0 0 24 26"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M4 8h16l1 15H3L4 8Z" />
                <path d="M8 9V6a4 4 0 0 1 8 0v3" />
              </svg>
              {count > 0 && <span className="bag-count">{count}</span>}
            </button>
          </div>
        </div>
      </header>
      <CartDrawer open={open} onClose={() => setOpen(false)} />
      <ProductSearch open={search} onClose={() => setSearch(false)} />
    </>
  );
}

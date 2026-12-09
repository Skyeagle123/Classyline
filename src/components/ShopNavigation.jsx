import React from "react";
import ContactLinks from "./ContactLinks.jsx";
import {
  categoryGroups,
  cottonUnderwear,
  sleepwear,
} from "../../shared/categories.js";

export default function ShopNavigation() {
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef(null),
    container = React.useRef(null);
  const panelId = React.useId();
  React.useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (!container.current?.contains(event.target)) setOpen(false);
    };
    const navigate = () => setOpen(false);
    document.addEventListener("pointerdown", close);
    window.addEventListener("popstate", navigate);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("popstate", navigate);
    };
  }, [open]);
  return (
    <nav
      className="shop-navigation"
      aria-label="Collections"
      ref={container}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
          event.stopPropagation();
        }
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <button
        type="button"
        className="icon-button collection-trigger"
        ref={trigger}
        aria-label="Open collections menu"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
          focusable="false"
        >
          <rect x="2" y="2" width="7" height="7" rx="1" />
          <rect x="15" y="2" width="7" height="7" rx="1" />
          <rect x="2" y="15" width="7" height="7" rx="1" />
          <rect x="15" y="15" width="7" height="7" rx="1" />
        </svg>
      </button>
      {open && (
        <button
          type="button"
          className="menu-shade"
          aria-label="Close collections backdrop"
          onClick={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
      <div id={panelId} className="shop-panel" hidden={!open}>
        <div className="menu-title">
          <span>Collections</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Close collections menu"
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          >
            ×
          </button>
        </div>
        <a href="/" onClick={() => setOpen(false)}>
          Home
        </a>
        <a href="/category/new-in" onClick={() => setOpen(false)}>
          New In
        </a>
        <a href="/category/sale" onClick={() => setOpen(false)}>
          Sale
        </a>
        <a
          className="shop-all-link"
          href="/category/shop-all"
          onClick={() => setOpen(false)}
        >
          Shop All →
        </a>
        {categoryGroups.map((group) => (
          <section key={group.slug} aria-label={group.label}>
            <a
              className="shop-group-heading"
              href={`/shop/${group.slug}`}
              onClick={() => setOpen(false)}
            >
              {group.label}
            </a>
            <ul>
              {group.categories.map((category) => (
                <li key={category.slug}>
                  <a
                    href={`/category/${category.slug}`}
                    onClick={() => setOpen(false)}
                  >
                    {category.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section aria-label="Sleepwear collections">
          <h2 className="shop-group-heading">Pajamas &amp; Sleepwear</h2>
          <ul>
            {sleepwear.map((c) => (
              <li key={c.slug}>
                <a href={`/category/${c.slug}`} onClick={() => setOpen(false)}>
                  {c.shortLabel}
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Underwear collections">
          <h2 className="shop-group-heading">Cotton &amp; Underwear</h2>
          <ul>
            {cottonUnderwear.map((c) => (
              <li key={c.slug}>
                <a href={`/category/${c.slug}`} onClick={() => setOpen(false)}>
                  {c.shortLabel}
                </a>
              </li>
            ))}
          </ul>
        </section>
        <ContactLinks text className="menu-contact" />
      </div>
    </nav>
  );
}

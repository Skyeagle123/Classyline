import React from "react";
import ProductCard from "../components/ProductCard.jsx";
import { loadProducts } from "../utils.js";
import {
  clothing,
  accessories,
  inCollection,
} from "../../shared/categories.js";

export default function Home() {
  const [products, setProducts] = React.useState([]);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    loadProducts()
      .then(setProducts)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <section className="winter-hero" aria-labelledby="winter-heading">
        <div className="winter-photograph">
          <img
            src="/products/classyline-winter-edit-hero.jpg"
            alt="ClassyLine winter looks: a burgundy soft-wool turtleneck, a beige coat and a blue winter-landscape fleece jacket."
            width="1536"
            height="1024"
            fetchPriority="high"
          />
          <div className="winter-heading">
            <p className="eyebrow">THE WINTER EDIT</p>
            <h1 id="winter-heading">Warmth, with style.</h1>
          </div>
        </div>
        <div className="winter-actions">
          <a className="winter-cta" href="#collections">
            Explore Collections
          </a>
        </div>
        <div className="delivery-promises">
          <span>Cash on Delivery</span>
          <span>Across Lebanon · $4</span>
        </div>
      </section>
      <section
        id="collections"
        className="winter-collections"
        aria-labelledby="collections-heading"
      >
        <p className="eyebrow">FIND YOUR FAVOURITES</p>
        <h2 id="collections-heading">Shop by Category</h2>
        <div className="winter-category-grid">
          {[...clothing, ...accessories]
            .map((c) => ({
              category: c,
              product: products.find(
                (p) =>
                  p.active !== 0 &&
                  p.active !== false &&
                  inCollection(p, c.slug),
              ),
            }))
            .filter((x) => x.product)
            .map(({ category: c, product: p }) => (
              <a
                href={`/category/${c.slug}`}
                className="winter-category-card"
                key={c.slug}
              >
                <img
                  src={p.image}
                  alt=""
                  width="450"
                  height="280"
                  loading="lazy"
                />
                <span>
                  {c.label}
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M3 13 13 3M3 3h10v10" />
                  </svg>
                </span>
              </a>
            ))}
        </div>
        {!loading && !error && !products.length && (
          <p>The collections are on their way.</p>
        )}
        <a className="collections-all" href="/shop">
          View all collections →
        </a>
      </section>
      <main id="collection" className="max-w-7xl mx-auto px-4 py-6">
        <section className="w-full">
          <div className="collection-heading">
            <h2>The collection</h2>
          </div>
          <p role="status">
            {error ||
              (loading
                ? "Loading collection…"
                : !products.length
                  ? "No products to show yet."
                  : `${products.length} ${products.length === 1 ? "piece" : "pieces"}`)}
          </p>
          {!loading && !error && !products.length && (
            <div className="empty-state">
              <h3>The collection is on its way</h3>
              <p>Please check back for available pieces.</p>
            </div>
          )}
          <div className="product-grid">
            {products.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </div>
        </section>
      </main>
    </>
  );
}

import BeeMascots from "./components/BeeMascots.jsx";
import CanaryEffect from "./components/CanaryEffect.jsx";
import { AppearanceProvider, useAppearance } from "./appearance.jsx";
import { appearanceColors } from "../shared/storefront-appearance.js";
import WeatherEffect from "./components/WeatherEffect.jsx";
import React from "react";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/600.css";
import "@fontsource/cormorant-garamond/400.css";
import { createRoot } from "react-dom/client";
import "./index.css";
import Header from "./components/Header.jsx";
import Footer from "./components/Footer.jsx";
import { FloatingWhatsApp } from "./components/ContactLinks.jsx";
import Home from "./pages/Home.jsx";
import Category from "./pages/Category.jsx";
import Shop from "./pages/Shop.jsx";
import ProductDetail from "./pages/ProductDetail.jsx";
import AdminPage from "./pages/Admin.jsx";
import { CartProvider } from "./store.jsx";

function usePath() {
  const [path, setPath] = React.useState(location.pathname);
  React.useEffect(() => {
    const f = () => setPath(location.pathname);
    addEventListener("popstate", f);
    const onClick = (e) => {
      const a = e.target.closest('a[href^="/"]');
      if (
        a &&
        a.origin === location.origin &&
        e.button === 0 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !e.altKey &&
        !a.target
      ) {
        if (a.getAttribute("href").startsWith("/#")) return;
        e.preventDefault();
        history.pushState({}, "", a.getAttribute("href"));
        setPath(location.pathname);
      }
    };
    document.addEventListener("click", onClick);
    return () => {
      removeEventListener("popstate", f);
      document.removeEventListener("click", onClick);
    };
  }, []);
  return path;
}

function Router({ path }) {
  const cat = path.match(/^\/category\/(.+)$/);
  const prod = path.match(/^\/product\/(.+)$/);
  if (path === "/" || path === "") return <Home />;
  const quick = path.match(/^\/shop-by-category(?:\/([a-z-]+))?\/?$/);
  if (quick)
    return <Category slug={quick[1] || "pajamas-sleepwear"} quickShop />;
  if (path === "/shop") return <Shop />;
  if (path.startsWith("/shop/"))
    return <Shop group={decodeURIComponent(path.slice(6))} />;
  if (cat) return <Category slug={decodeURIComponent(cat[1])} />;
  if (prod) return <ProductDetail id={decodeURIComponent(prod[1])} />;
  if (path.startsWith("/admin")) return <AdminPage />;
  return <main className="max-w-7xl mx-auto px-4 py-10">Not found.</main>;
}

function AppShell() {
  const path = usePath();
  const { appearance } = useAppearance();
  const admin = path.startsWith("/admin");
  return (
    <CartProvider>
      <div
        className={admin ? "admin-shell" : "storefront-shell"}
        style={
          admin ? undefined : appearanceColors(appearance.background_color)
        }
      >
        <WeatherEffect weather={appearance.weather} disabled={admin} />
        <CanaryEffect enabled={appearance.bird_enabled} disabled={admin} />
        <BeeMascots enabled={appearance.bee_mascots_enabled} disabled={admin} />
        <Header />
        <div id="main-content" tabIndex="-1">
          <Router path={path} />
        </div>
        <Footer />
        <FloatingWhatsApp />
      </div>
    </CartProvider>
  );
}

createRoot(document.getElementById("root")).render(
  <AppearanceProvider>
    <AppShell />
  </AppearanceProvider>,
);

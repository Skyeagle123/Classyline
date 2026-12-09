import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const bundle = await build({
  stdin: {
    contents:
      "export {default as Settings} from './src/components/AppearanceSettings.jsx';export {default as Weather} from './src/components/WeatherEffect.jsx';export {default as Home} from './src/pages/Home.jsx';export {AppearanceProvider,useAppearance} from './src/appearance.jsx';export {default as Canary} from './src/components/CanaryEffect.jsx';export {default as Bees} from './src/components/BeeMascots.jsx';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  external: ["react"],
});
const module = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports,
);
const {
  Settings,
  Weather,
  Home,
  AppearanceProvider,
  useAppearance,
  Canary,
  Bees,
} = module.exports;
test("appearance editor previews choices and saves only explicit appearance fields", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    requests.push({ url, method: options.method || "GET", body });
    return Response.json(
      options.method === "PUT"
        ? {
            background_color: body.background_color,
            weather: body.weather,
            bird_enabled: body.bird_enabled,
            bee_mascots_enabled: body.bee_mascots_enabled,
            revision: 3,
          }
        : {
            background_color: "#f7f2ea",
            weather: "snow",
            bird_enabled: true,
            bee_mascots_enabled: false,
            revision: 2,
          },
    );
  });
  let r;
  await act(async () => {
    r = create(React.createElement(Settings));
  });
  t.after(() => act(() => r.unmount()));
  await act(async () =>
    r.root
      .findAllByType("button")
      .find((b) => b.children.includes("تحميل الإعدادات"))
      .props.onClick(),
  );
  await act(async () =>
    r.root
      .findByProps({ "aria-label": "لون خلفية الموقع" })
      .props.onChange({ target: { value: "#e4ece8" } }),
  );
  await act(async () =>
    r.root.findByType("select").props.onChange({ target: { value: "rain" } }),
  );
  assert.equal(requests.filter((x) => x.method === "PUT").length, 0);
  assert.ok(r.root.findByProps({ className: "weather-effect weather-rain" }));
  assert.ok(r.root.findByProps({ "data-testid": "canary-effect" }));
  await act(async () =>
    r.root
      .findByProps({ "aria-label": "عصفور كناري متحرّك" })
      .props.onChange({ target: { checked: false } }),
  );
  assert.equal(
    r.root.findAllByProps({ "data-testid": "canary-effect" }).length,
    0,
  );
  await act(async () =>
    r.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  assert.deepEqual(requests.at(-1).body, {
    background_color: "#e4ece8",
    weather: "rain",
    bird_enabled: false,
    bee_mascots_enabled: false,
    expected_revision: 2,
  });
  assert.equal(requests.at(-1).url, "/api/admin/storefront-appearance");
  assert.ok(
    requests.every((x) => x.url === "/api/admin/storefront-appearance"),
  );
});
test("weather overlays are decorative, bounded, absent from admin, and disabled by reduced-motion CSS", () => {
  for (const weather of ["snow", "rain"]) {
    let r;
    act(() => {
      r = create(React.createElement(Weather, { weather }));
    });
    assert.equal(r.root.findByType("div").props["aria-hidden"], "true");
    assert.ok(r.root.findAllByType("span").length <= 28);
    act(() => r.unmount());
  }
  for (const props of [
    { weather: "none" },
    { weather: "snow", disabled: true },
  ]) {
    let r;
    act(() => {
      r = create(React.createElement(Weather, props));
    });
    assert.equal(r.toJSON(), null);
    act(() => r.unmount());
  }
  const css = readFileSync("src/index.css", "utf8");
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /pointer-events:\s*none/);
});
test("homepage uses live catalogue category images and preserves catalogue product order", async (t) => {
  const products = [
    {
      id: "b",
      title: "Second",
      category: "Tops",
      image: "/b.jpg",
      price_cents: 2500,
      variants: [],
    },
    {
      id: "a",
      title: "First",
      category: "Knitwear",
      image: "/a.jpg",
      price_cents: 1800,
      variants: [],
    },
  ];
  const old = globalThis.window;
  globalThis.window = { location: { hostname: "classyline2.pages.dev" } };
  t.after(() => {
    globalThis.window = old;
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ products }));
  let r;
  await act(async () => {
    r = create(React.createElement(Home));
  });
  t.after(() => act(() => r.unmount()));
  const cards = r.root.findAllByProps({ className: "product-card" }); // Exact existing product component order is also asserted via links.
  const hrefs = r.root
    .findAllByType("a")
    .map((a) => a.props.href)
    .filter((h) => h.startsWith("/product/"));
  assert.deepEqual(hrefs, ["/product/b", "/product/a"]);
  assert.ok(r.root.findByProps({ href: "#collections" }));
  const hero = r.root.findByProps({ fetchPriority: "high" });
  assert.match(hero.props.src, /winter-edit-hero/);
  assert.ok(r.root.findByProps({ href: "/category/tops" }));
  assert.ok(r.root.findByProps({ href: "/category/knitwear" }));
});

test("slow appearance loading never flashes snow before saved rain or no-weather settings", async (t) => {
  let resolve;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  function Probe() {
    const { appearance } = useAppearance();
    return React.createElement(Weather, { weather: appearance.weather });
  }
  for (const weather of ["rain", "none", "snow"]) {
    let renderer;
    await act(async () => {
      renderer = create(
        React.createElement(
          AppearanceProvider,
          null,
          React.createElement(Probe),
        ),
      );
    });
    assert.equal(renderer.toJSON(), null);
    await act(async () => {
      resolve(
        Response.json({ background_color: "#f7f2ea", weather, revision: 4 }),
      );
    });
    if (weather === "none") assert.equal(renderer.toJSON(), null);
    else
      assert.equal(
        renderer.root.findByType("div").props.className,
        "weather-effect weather-" + weather,
      );
    act(() => renderer.unmount());
  }
});

test("canary is a decorative independent SVG and stays off admin pages", () => {
  let renderer;
  act(() => {
    renderer = create(React.createElement(Canary, { enabled: true }));
  });
  assert.equal(
    renderer.root.findByProps({ "data-testid": "canary-effect" }).props[
      "aria-hidden"
    ],
    "true",
  );
  assert.equal(renderer.root.findAllByType("svg").length, 1);
  assert.equal(renderer.root.findAllByType("button").length, 0);
  act(() => renderer.update(React.createElement(Canary, { enabled: false })));
  assert.equal(renderer.toJSON(), null);
  act(() =>
    renderer.update(
      React.createElement(Canary, { enabled: true, disabled: true }),
    ),
  );
  assert.equal(renderer.toJSON(), null);
  act(() => renderer.unmount());
  const css = readFileSync("src/index.css", "utf8");
  assert.match(css, /canary-stroll/);
  assert.match(css, /\.canary-layer[\s\S]*?pointer-events:\s*none/);
});

test("bee greeting plays only on a click, reports failures and stops when disabled", async () => {
  let plays = 0,
    pauses = 0;
  const player = {
    paused: true,
    currentTime: 0,
    play: async () => {
      plays++;
      player.paused = false;
    },
    pause: () => {
      pauses++;
      player.paused = true;
    },
  };
  let r;
  await act(async () => {
    r = create(React.createElement(Bees, { enabled: true }), {
      createNodeMock: (e) => (e.type === "audio" ? player : null),
    });
  });
  assert.equal(plays, 0);
  assert.equal(r.root.findByType("audio").props.preload, "none");
  assert.equal(r.root.findByType("audio").props.autoPlay, undefined);
  await act(async () => {
    await r.root.findByType("button").props.onClick();
    r.root.findByType("audio").props.onPlay();
  });
  assert.equal(plays, 1);
  assert.equal(r.root.findByType("button").props["aria-pressed"], true);
  await act(async () => {
    await r.root.findByType("button").props.onClick();
    r.root.findByType("audio").props.onPause();
  });
  assert.equal(pauses, 1);
  player.play = async () => {
    throw Error("blocked");
  };
  await act(async () => {
    await r.root.findByType("button").props.onClick();
  });
  assert.ok(r.root.findByProps({ role: "status" }));
  act(() => r.update(React.createElement(Bees, { enabled: false })));
  assert.equal(r.toJSON(), null);
  assert.equal(pauses, 2);
  act(() =>
    r.update(React.createElement(Bees, { enabled: true, disabled: true })),
  );
  assert.equal(r.toJSON(), null);
  act(() => r.unmount());
});

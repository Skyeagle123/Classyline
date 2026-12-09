import BeeMascots from "./BeeMascots.jsx";
import CanaryEffect from "./CanaryEffect.jsx";
import React, { useState } from "react";
import { api } from "../api.js";
import { useAppearance } from "../appearance.jsx";
import {
  DEFAULT_APPEARANCE,
  appearanceColors,
} from "../../shared/storefront-appearance.js";
import WeatherEffect from "./WeatherEffect.jsx";
export default function AppearanceSettings() {
  const { setAppearance } = useAppearance();
  const [draft, setDraft] = useState(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setMessage("");
    try {
      setDraft(await api("/admin/storefront-appearance"));
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="card p-5 appearance-admin"
      onToggle={(e) => {
        if (e.currentTarget.open && !draft && !busy) load();
      }}
      dir="rtl"
    >
      <summary className="text-2xl cursor-pointer">
        مظهر الموقع — الخلفية والتأثيرات
      </summary>
      <p className="my-3">
        هالإعدادات بتغيّر شكل الموقع فقط. ما بتعدّل المنتجات أو المخزون أو
        الطلبات أو ترتيبهن.
      </p>
      {!draft && (
        <button
          className="navchip"
          type="button"
          disabled={busy}
          onClick={load}
        >
          {busy ? "عم نحمّل…" : "تحميل الإعدادات"}
        </button>
      )}
      {draft && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMessage("");
            try {
              const saved = await api("/admin/storefront-appearance", {
                method: "PUT",
                body: JSON.stringify({
                  background_color: draft.background_color,
                  weather: draft.weather,
                  bird_enabled: Boolean(draft.bird_enabled),
                  bee_mascots_enabled: Boolean(draft.bee_mascots_enabled),
                  expected_revision: draft.revision,
                }),
              });
              setDraft(saved);
              setAppearance(saved);
              setMessage("انحفظ مظهر الموقع.");
            } catch (error) {
              setMessage(error.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="block">
            لون خلفية الموقع
            <input
              type="color"
              aria-label="لون خلفية الموقع"
              value={draft.background_color}
              disabled={busy}
              onChange={(e) =>
                setDraft({ ...draft, background_color: e.target.value })
              }
            />
          </label>
          <div className="flex gap-2 flex-wrap">
            {[
              "#f7f2ea",
              "#ffffff",
              "#f3e4e7",
              "#e4ece8",
              "#e3e9f1",
              "#25252b",
            ].map((color) => (
              <button
                className="appearance-swatch"
                type="button"
                key={color}
                aria-label={`خلفية ${color}`}
                aria-pressed={draft.background_color === color}
                disabled={busy}
                style={{ backgroundColor: color }}
                onClick={() => setDraft({ ...draft, background_color: color })}
              />
            ))}
          </div>
          <label className="block">
            تأثير الجو
            <select
              className="input"
              aria-label="تأثير الجو"
              value={draft.weather}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, weather: e.target.value })}
            >
              <option value="none">بدون تأثير</option>
              <option value="snow">تلج خفيف</option>
              <option value="rain">مطر خفيف</option>
            </select>
          </label>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              aria-label="عصفور كناري متحرّك"
              checked={Boolean(draft.bird_enabled)}
              disabled={busy}
              onChange={(event) =>
                setDraft({ ...draft, bird_enabled: event.target.checked })
              }
            />
            عصفور كناري متحرّك
          </label>
          <p className="text-sm">
            فيك تشغّله مع المطر أو التلج أو لحاله. ما بيحجب الأزرار.
          </p>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              aria-label="زينة ونحّول مع فقاعة وصوت"
              checked={Boolean(draft.bee_mascots_enabled)}
              disabled={busy}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  bee_mascots_enabled: event.target.checked,
                })
              }
            />
            زينة ونحّول مع فقاعة وصوت
          </label>
          <p className="text-sm">
            الشخصيتان ثابتتان على الشاشة. الصوت بيشتغل بس بكبسة.
          </p>
          <div
            className="appearance-preview"
            style={appearanceColors(draft.background_color)}
            aria-label="معاينة المظهر"
          >
            <WeatherEffect weather={draft.weather} />
            <CanaryEffect enabled={draft.bird_enabled} />
            <strong>ClassyLine</strong>
            <span>معاينة الخلفية وتأثير الجو والعصفور</span>
            <small>
              المطر والتلج بيتوقّفوا، والعصفور بيضل ثابت، للي مفعّل تقليل الحركة
              بجهازه.
            </small>
          </div>
          <div className="bee-mascots-preview">
            <BeeMascots enabled={draft.bee_mascots_enabled} />
          </div>
          <div className="flex gap-2 flex-wrap">
            <button className="btn" disabled={busy}>
              {busy ? "عم نحفظ…" : "حفظ المظهر على الموقع"}
            </button>
            <button
              className="navchip"
              type="button"
              disabled={busy}
              onClick={() =>
                setDraft({
                  ...draft,
                  background_color: DEFAULT_APPEARANCE.background_color,
                  weather: DEFAULT_APPEARANCE.weather,
                  bird_enabled: DEFAULT_APPEARANCE.bird_enabled,
                  bee_mascots_enabled: DEFAULT_APPEARANCE.bee_mascots_enabled,
                })
              }
            >
              رجّع الشكل الأساسي
            </button>
            <button
              className="navchip"
              type="button"
              disabled={busy}
              onClick={load}
            >
              تحديث الإعدادات
            </button>
          </div>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}

import { DEFAULT_APPEARANCE } from "../shared/storefront-appearance.js";
export async function readAppearance(db) {
  try {
    return (
      (await db
        .prepare(
          "SELECT background_color,weather,revision FROM storefront_appearance WHERE id=1",
        )
        .first()) || { ...DEFAULT_APPEARANCE }
    );
  } catch (e) {
    if (/no such table.*storefront_appearance/i.test(e.message))
      return { ...DEFAULT_APPEARANCE };
    throw e;
  }
}
export async function saveAppearance(db, input, now, fail) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (k) => !["background_color", "weather", "expected_revision"].includes(k),
    ) ||
    typeof input.background_color !== "string" ||
    !/^#[0-9a-f]{6}$/i.test(input.background_color) ||
    !["none", "snow", "rain"].includes(input.weather) ||
    !Number.isSafeInteger(input.expected_revision) ||
    input.expected_revision < 0
  )
    fail(400, "اختار لون صحيح وتأثير جو من الخيارات المتاحة");
  const changeId = crypto.randomUUID();
  const background = input.background_color.toLowerCase();
  const result = await db.batch([
    db
      .prepare(
        `UPDATE storefront_appearance SET background_color=?,weather=?,revision=revision+1,updated_at=?,last_change_id=? WHERE id=1 AND revision=? RETURNING background_color,weather,revision`,
      )
      .bind(background, input.weather, now, changeId, input.expected_revision),
    db
      .prepare(
        `INSERT INTO audit(id,action,target,created_at) SELECT ?,'storefront.appearance',?,? FROM storefront_appearance WHERE id=1 AND last_change_id=?`,
      )
      .bind(
        changeId,
        JSON.stringify({
          background_color: background,
          weather: input.weather,
        }),
        now,
        changeId,
      ),
  ]);
  const saved = result[0].results?.[0];
  if (!saved)
    fail(409, "الإعدادات تغيّرت بجهاز تاني. حدّث الإعدادات وجرّب من جديد.");
  return saved;
}

import { DEFAULT_APPEARANCE } from "../shared/storefront-appearance.js";
const publicAppearance = (row) =>
  row
    ? {
        ...row,
        bird_enabled: Boolean(row.bird_enabled),
        bee_mascots_enabled: Boolean(row.bee_mascots_enabled),
      }
    : { ...DEFAULT_APPEARANCE };
export async function readAppearance(db) {
  try {
    return publicAppearance(
      await db
        .prepare(
          "SELECT background_color,weather,bird_enabled,bee_mascots_enabled,revision FROM storefront_appearance WHERE id=1",
        )
        .first(),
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
      (k) =>
        ![
          "background_color",
          "weather",
          "bird_enabled",
          "bee_mascots_enabled",
          "expected_revision",
        ].includes(k),
    ) ||
    typeof input.background_color !== "string" ||
    !/^#[0-9a-f]{6}$/i.test(input.background_color) ||
    !["none", "snow", "rain"].includes(input.weather) ||
    (input.bird_enabled !== undefined &&
      typeof input.bird_enabled !== "boolean") ||
    (input.bee_mascots_enabled !== undefined &&
      typeof input.bee_mascots_enabled !== "boolean") ||
    !Number.isSafeInteger(input.expected_revision) ||
    input.expected_revision < 0
  )
    fail(400, "اختار لون صحيح وتأثير جو من الخيارات المتاحة");
  const changeId = crypto.randomUUID();
  const background = input.background_color.toLowerCase();
  const result = await db.batch([
    db
      .prepare(
        `UPDATE storefront_appearance SET background_color=?,weather=?,bird_enabled=COALESCE(?,bird_enabled),bee_mascots_enabled=COALESCE(?,bee_mascots_enabled),revision=revision+1,updated_at=?,last_change_id=? WHERE id=1 AND revision=? RETURNING background_color,weather,bird_enabled,bee_mascots_enabled,revision`,
      )
      .bind(
        background,
        input.weather,
        input.bird_enabled === undefined ? null : Number(input.bird_enabled),
        input.bee_mascots_enabled === undefined
          ? null
          : Number(input.bee_mascots_enabled),
        now,
        changeId,
        input.expected_revision,
      ),
    db
      .prepare(
        `INSERT INTO audit(id,action,target,created_at) SELECT ?,'storefront.appearance',json_object('background_color',background_color,'weather',weather,'bird_enabled',bird_enabled,'bee_mascots_enabled',bee_mascots_enabled),? FROM storefront_appearance WHERE id=1 AND last_change_id=?`,
      )
      .bind(changeId, now, changeId),
  ]);
  const saved = result[0].results?.[0];
  if (!saved)
    fail(409, "الإعدادات تغيّرت بجهاز تاني. حدّث الإعدادات وجرّب من جديد.");
  return publicAppearance(saved);
}

export const DEFAULT_APPEARANCE = Object.freeze({
  background_color: "#f7f2ea",
  weather: "snow",
  bird_enabled: true,
  bee_mascots_enabled: true,
  revision: 0,
});
export function appearanceColors(background) {
  const rgb = [1, 3, 5].map(
    (i) => parseInt(background.slice(i, i + 2), 16) / 255,
  );
  const light = rgb.map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  const luminance = 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2];
  const dark = luminance < 0.18;
  return {
    "--store-bg": background,
    "--store-ink": dark ? "#fff8ef" : "#2d201e",
    "--store-accent": dark ? "#f4bcc8" : "#702136",
    "--store-line": dark ? "#b99c94" : "#c7a98b",
  };
}

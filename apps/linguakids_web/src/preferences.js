export const defaultPreferences = {locale:"en", text_scale:1, reduced_motion:false, muted:false};
export const textSizes = [[0.8,"Small"],[1,"Standard"],[1.25,"Large"],[1.5,"Extra large"],[2,"Largest"]];

export function normalizePreferences(saved) {
  const scale = Number(saved?.text_scale);
  return {
    locale: saved?.locale === "fil" ? "fil" : "en",
    text_scale: textSizes.some(([value]) => value === scale) ? scale : 1,
    reduced_motion: saved?.reduced_motion === true,
    muted: saved?.muted === true,
  };
}

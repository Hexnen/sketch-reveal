/* Ustawienia wydajności klienta (rejestracja + odczyt). Wydzielone z store.mjs (C7), bez zmian kodu. */
import { MODULE_ID } from "./config.mjs";
import { getSetting } from "./sync.mjs";

/* ---------------------------------------------------------------- wydajność (per klient) */
import { PREVIEW_RES, sanitizePerf } from "./fx/perf.mjs";

export function registerPerfSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { scope: "client", config: true, ...data });
  const choices = (pairs) => Object.fromEntries(pairs.map(([v, l]) => [String(v), l]));
  reg("perfPreview", { name: "SKETCHREVEAL.Perf.Preview.Name", hint: "SKETCHREVEAL.Perf.Preview.Hint", type: String, default: "1", // 1× ekranu: pełny obraz zmniejszany przez CSS falował przy przybliżeniach (eksport WebM: pełny)
    choices: Object.fromEntries(PREVIEW_RES.map(([v]) => [v, `SKETCHREVEAL.Perf.Preview.Choice.${{ full: "Full", "1.5": "Screen15", "1": "Screen1" }[v]}`])) });
  reg("perfFpsLimit", { name: "SKETCHREVEAL.Perf.FpsLimit.Name", hint: "SKETCHREVEAL.Perf.FpsLimit.Hint", type: String, default: "0",
    choices: choices([[0, "—"], [60, "60"], [30, "30"], [24, "24"]]) });
  reg("perfLiteTitle", { name: "SKETCHREVEAL.Perf.LiteTitle.Name", hint: "SKETCHREVEAL.Perf.LiteTitle.Hint", type: Boolean, default: false });
  reg("perfFpsMeter", { name: "SKETCHREVEAL.Perf.FpsMeter.Name", hint: "SKETCHREVEAL.Perf.FpsMeter.Hint", type: Boolean, default: false });
  reg("perfAutoQuality", { name: "SKETCHREVEAL.Perf.AutoQuality.Name", hint: "SKETCHREVEAL.Perf.AutoQuality.Hint", type: Boolean, default: false });
}

/** Ustawienia wydajności tego klienta (domyślnie: pełna jakość, bez limitu). */
export function clientPerf() {
  const g = getSetting;
  return sanitizePerf({ preview: g("perfPreview"), fpsLimit: Number(g("perfFpsLimit")), liteTitle: g("perfLiteTitle"), fpsMeter: g("perfFpsMeter"), autoQuality: g("perfAutoQuality") });
}

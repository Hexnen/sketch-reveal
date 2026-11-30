/* Wspólne drobiazgi UI: tłumaczenie z prefiksem modułu i ucieczka HTML. */

/** `T("Key")` = localize, `T("Key", { x })` = format; klucze bez prefiksu `SKETCHREVEAL.`. */
export const T = (k, d) => (d ? game.i18n.format(`SKETCHREVEAL.${k}`, d) : game.i18n.localize(`SKETCHREVEAL.${k}`));

export const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

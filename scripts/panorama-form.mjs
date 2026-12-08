/* Formularz edytora dla panoramy (pola pod prefiksem "panorama."; marker data-sr="panorama" mówi edytorowi, że sekcja jest
   w DOM). Warstwy to wiersze (obraz + głębia, opcjonalnie prostokąt duszka); puste wiersze zostają w szkicu edytora, zapis
   presetu je odrzuca. */
import { TITLE_FIELDS } from "./fx/title.mjs";
import { PANORAMA_BARS, PANORAMA_IN, PANORAMA_LIMITS, PANORAMA_OUT, lampsFromText, lampsToText, sanitizePanorama } from "./fx/panorama-config.mjs";
import { check, color, fieldsHtml, group, readForm, select, slider, text } from "./form.mjs";
import { T as L, esc } from "./util.mjs";

const N = "panorama.";
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/** Wiersze warstw ze szkicu edytora (mogą mieć pusty obraz). */
const draftLayers = (raw) => (Array.isArray(raw?.layers) ? raw.layers : []).map((l) => ({
  src: typeof l?.src === "string" ? l.src : "", depth: num(l?.depth, 0.5), x: num(l?.x, 0), y: num(l?.y, 0), w: num(l?.w, 0), h: num(l?.h, 0), bob: !!l?.bob,
}));

function layerRow(l, i, n) {
  const p = `${N}layers.${i}.`;
  const kind = i === 0 ? L("Pano.Back") : i === n - 1 ? L("Pano.Front") : "";
  return `<div class="sr-pano-layer" data-layer="${i}">
    <div class="form-group"><label>${esc(L("Pano.Layer", { n: i + 1 }))}${kind ? ` <span class="sr-meta">${esc(kind)}</span>` : ""}</label>
      <div class="form-fields"><file-picker name="${p}src" type="image" value="${esc(l.src)}"></file-picker>
        <button type="button" class="icon fa-solid fa-arrow-up" data-sr="pano-up" data-tooltip="${esc(L("Pano.Up"))}"${i ? "" : " disabled"}></button>
        <button type="button" class="icon fa-solid fa-trash" data-sr="pano-del" data-tooltip="${esc(L("Pano.Remove"))}"></button></div></div>
    ${group(L("Pano.Depth"), slider(`${p}depth`, l.depth, 0, 1.5, 0.05))}
    <details class="sr-adv"${l.w > 0 ? " open" : ""}><summary>${esc(L("Pano.Sprite"))}</summary>
      <p class="hint">${esc(L("Pano.SpriteHint"))}</p>
      ${group("x (%)", slider(`${p}x`, l.x, -50, 150, 0.01))}${group("y (%)", slider(`${p}y`, l.y, -50, 150, 0.01))}
      ${group(L("Pano.SpriteW"), slider(`${p}w`, l.w, 0, 100, 0.01))}${group(L("Pano.SpriteH"), slider(`${p}h`, l.h, 0, 100, 0.01))}
      ${group(L("Pano.Bob"), check(`${p}bob`, l.bob))}
    </details></div>`;
}

export function panoramaFormHtml(raw) {
  const p = sanitizePanorama(raw), layers = draftLayers(raw), a = p.atmos, t = p.title;
  const pct = (name, v) => slider(name, v, 0, 100, 0.1);
  const tone = (k) => `${group(L(`Pano.${k}`), check(`${N}atmos.${k.toLowerCase()}.on`, a[k.toLowerCase()].on))}
    <div data-showif="${N}atmos.${k.toLowerCase()}.on">${group(L("Pano.Color"), color(`${N}atmos.${k.toLowerCase()}.color`, a[k.toLowerCase()].color))}
    ${group(L("Pano.Strength"), slider(`${N}atmos.${k.toLowerCase()}.alpha`, a[k.toLowerCase()].alpha, 0, 1, 0.01))}</div>`;
  const layerOpts = layers.map((l, i) => [i, L("Pano.Layer", { n: i + 1 })]);
  const titleFields = TITLE_FIELDS.filter((f) => !["appearAt", "hold", "enabled"].includes(f.key));
  return `
  <fieldset class="sr-pano-form" data-sr="panorama"><legend>${esc(L("Pano.Layers"))}</legend>
    <p class="hint">${esc(L("Pano.LayersHint"))}</p>
    ${layers.map((l, i) => layerRow(l, i, layers.length)).join("")}
    <button type="button" data-sr="pano-add"${layers.length >= PANORAMA_LIMITS.layers ? " disabled" : ""}><i class="fa-solid fa-plus"></i> ${esc(L("Pano.Add"))}</button>
  </fieldset>
  <fieldset><legend>${esc(L("Section.Title"))}</legend>
    ${group(L("Pano.TitleOn"), check(`${N}title.enabled`, t.enabled))}
    ${fieldsHtml(`${N}title.`, titleFields, t)}
    ${group(L("Pano.TitleAt"), slider(`${N}titleAt`, p.titleAt, 0, 30, 0.1))}
  </fieldset>
  <fieldset><legend>${esc(L("Pano.Cinema"))}</legend>
    ${group(L("Pano.Bars"), check(`${N}bars.on`, p.bars.on), L("Pano.BarsHint"))}
    <div data-showif="${N}bars.on">
    ${group(L("Pano.Aspect"), slider(`${N}bars.aspect`, p.bars.aspect, 1.6, 3, 0.05), L("Pano.AspectHint"))}
    ${group(L("Pano.BarsMotion"), select(`${N}bars.motion`, p.bars.motion, PANORAMA_BARS.map((v) => [v, L(`Pano.BarsMove.${v}`)])))}
    ${group(L("Pano.Color"), color(`${N}bars.color`, p.bars.color))}
    </div>
  </fieldset>
  <fieldset><legend>${esc(L("Pano.Camera"))}</legend>
    ${group(L("Pano.Drift"), slider(`${N}camera.drift`, p.camera.drift, 0, 2, 0.05), L("Pano.DriftHint"))}
    ${group(L("Pano.Push"), slider(`${N}camera.push`, p.camera.push, 0, 12, 0.5), L("Pano.PushHint"))}
    ${group(L("Pano.Cursor"), check(`${N}camera.cursor`, p.camera.cursor), L("Pano.CursorHint"))}
  </fieldset>
  <fieldset><legend>${esc(L("Pano.Atmos"))}</legend>
    ${group(L("Pano.Clouds"), check(`${N}atmos.clouds`, a.clouds), L("Pano.CloudsHint"))}
    ${tone("Haze")}${tone("Fog")}${tone("Wisps")}
    ${group(L("Pano.Rays"), check(`${N}atmos.rays.on`, a.rays.on), L("Pano.RaysHint"))}
    <details class="sr-adv" data-showif="${N}atmos.rays.on"><summary>${esc(L("Pano.Place"))}</summary>
      ${group("x (%)", pct(`${N}atmos.rays.x`, a.rays.x))}${group("y (%)", pct(`${N}atmos.rays.y`, a.rays.y))}
      ${group(L("Pano.SpriteW"), pct(`${N}atmos.rays.w`, a.rays.w))}${group(L("Pano.SpriteH"), pct(`${N}atmos.rays.h`, a.rays.h))}</details>
    ${group(L("Pano.Glint"), check(`${N}atmos.glint.on`, a.glint.on), L("Pano.GlintHint"))}
    <details class="sr-adv" data-showif="${N}atmos.glint.on"><summary>${esc(L("Pano.Place"))}</summary>
      ${layerOpts.length ? group(L("Pano.OnLayer"), select(`${N}atmos.glint.layer`, Math.min(a.glint.layer, layerOpts.length - 1), layerOpts)) : ""}
      ${group(L("Pano.Band"), pct(`${N}atmos.glint.top`, a.glint.top))}${group(L("Pano.BandH"), pct(`${N}atmos.glint.height`, a.glint.height))}
      ${group("x (%)", pct(`${N}atmos.glint.x`, a.glint.x))}${group("y (%)", pct(`${N}atmos.glint.y`, a.glint.y))}
      ${group(L("Pano.SpriteW"), pct(`${N}atmos.glint.w`, a.glint.w))}${group(L("Pano.SpriteH"), pct(`${N}atmos.glint.h`, a.glint.h))}</details>
    ${group(L("Pano.Signal"), check(`${N}atmos.signal.on`, a.signal.on), L("Pano.SignalHint"))}
    <details class="sr-adv" data-showif="${N}atmos.signal.on"><summary>${esc(L("Pano.Place"))}</summary>
      ${group("x (%)", pct(`${N}atmos.signal.x`, a.signal.x))}${group("y (%)", pct(`${N}atmos.signal.y`, a.signal.y))}
      ${group(L("Pano.Size"), slider(`${N}atmos.signal.size`, a.signal.size, 1, 40, 0.5))}</details>
    ${group(L("Pano.Lamps"), text(`${N}atmos.lamps`, lampsToText(a.lamps), "21.4,46.4; 60,40,5"), L("Pano.LampsHint"))}
    ${group(L("Pano.Rain"), slider(`${N}atmos.rain`, a.rain, 0, 1, 0.05))}
    ${group(L("Pano.Grain"), color(`${N}atmos.grain.color`, a.grain.color))}
    ${group(L("Pano.GrainStrength"), slider(`${N}atmos.grain.alpha`, a.grain.alpha, 0, 1, 0.01))}
    ${group(L("Pano.Backdrop"), slider(`${N}atmos.backdrop`, a.backdrop, 0, 1, 0.05), L("Pano.BackdropHint"))}
  </fieldset>
  <fieldset><legend>${esc(L("Pano.Timing"))}</legend>
    ${group(L("Pano.Duration"), slider(`${N}duration`, p.duration, 3, 60, 0.5), L("Pano.DurationHint"))}
    ${group(L("Pano.In"), select(`${N}inStyle`, p.inStyle, PANORAMA_IN.map((v) => [v, L(`Pano.InStyle.${v}`)])))}
    ${group(L("Pano.InSec"), slider(`${N}inSec`, p.inSec, 0, 6, 0.1))}
    ${group(L("Pano.Out"), select(`${N}outStyle`, p.outStyle, PANORAMA_OUT.map((v) => [v, L(`Pano.OutStyle.${v}`)])))}
    ${group(L("Pano.OutSec"), slider(`${N}outSec`, p.outSec, 0, 6, 0.1))}
    ${group(L("Field.PlayerSkip"), check(`${N}playerSkip`, p.playerSkip), L("Pano.SkipHint"))}
  </fieldset>`;
}

/** Formularz → szkic panoramy (warstwy z pustymi wierszami zostają; reszta zsanityzowana). */
export function readPanoramaForm(form) {
  const d = readForm(form).panorama ?? {};
  const rows = d.layers && typeof d.layers === "object" ? Object.keys(d.layers).sort((a, b) => a - b).map((k) => d.layers[k]) : [];
  const atmos = { ...(d.atmos ?? {}), lamps: lampsFromText(d.atmos?.lamps) };
  if (atmos.glint) atmos.glint = { ...atmos.glint, layer: num(atmos.glint.layer, 1) };
  return { ...sanitizePanorama({ ...d, atmos }), layers: draftLayers({ layers: rows }) };
}

/** Akcje wierszy warstw: `apply(fn)` — edytor zbiera formularz, wywołuje fn(layers) i rysuje się od nowa. */
export function bindPanoramaForm(root, apply) {
  root.querySelector('[data-sr="pano-add"]')?.addEventListener("click", () => apply((ls) => ls.push({ src: "", depth: ls.length ? Math.min(1.5, (ls.at(-1).depth ?? 0.5) + 0.2) : 0.15 })));
  for (const b of root.querySelectorAll('[data-sr="pano-del"], [data-sr="pano-up"]')) {
    const i = Number(b.closest("[data-layer]")?.dataset.layer);
    b.addEventListener("click", () => apply((ls) => { if (b.dataset.sr === "pano-del") ls.splice(i, 1); else if (i > 0) [ls[i - 1], ls[i]] = [ls[i], ls[i - 1]]; }));
  }
}

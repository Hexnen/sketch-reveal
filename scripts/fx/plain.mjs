/* Rodzaje bez szkicu i farby (2026-12-16): „Clean” — sam obraz, „Cinematic” — czarne pasy filmowe i delikatny ruch.
   Ten sam kształt co efekty rdzenia (paramSpecs/choiceSpecs/create), rysowane na płótnie 2D; napisy robi odtwarzacz jak
   zawsze. Pasy to elementy ramki (player.mjs), nie piksele płótna: przy `cover` płótno jest przycinane u góry i dołu. */
import * as Core from "../../vendor/reveal-core.js";

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Wjazd obrazu z czerni i pasów w „Cinematic” (s). */
export const CINEMA_IN = 1.2;

/** Powiększenie i przesunięcie (ułamki szerokości) obrazu „Cinematic” w chwili p. Obraz zawsze zakrywa całe płótno. */
export function cinemaMotion(p, { zoom = 8, move = "in" } = {}) {
  const z = Math.max(0, zoom) / 100, t = Math.max(0, Math.min(1, p));
  const e = 0.5 * t + 0.5 * smooth(t); // łagodny start i koniec, bez postoju
  if (move === "out") return { scale: 1 + z * (1 - e), x: 0 };
  if (move === "left" || move === "right") return { scale: 1 + z, x: (move === "left" ? 1 : -1) * (0.5 - e) * z };
  return { scale: 1 + z * e, x: 0 };
}

function create(canvas, draw) {
  const g = canvas.getContext("2d", { alpha: false });
  let img = null, params = {}, p = 0, last = "";
  return {
    setImages(sketch, painted) { img = painted; last = ""; },
    setParams(next) { params = next; last = ""; },
    setProgress(v) { p = Math.max(0, Math.min(1, v)); },
    render() {
      const key = `${p}`;
      if (!img || key === last) return;
      last = key;
      const W = canvas.width, H = canvas.height;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.fillStyle = "#000";
      g.fillRect(0, 0, W, H);
      g.imageSmoothingQuality = "high";
      draw(g, img, p, params, W, H);
    },
    isReady: () => true,
    whenReady: () => Promise.resolve(),
    dispose() { img = null; },
  };
}

const clean = {
  id: "clean",
  label: "Clean (sam obraz)",
  plain: true,
  defaultParams: { duration: 1.2 },
  paramSpecs: [{ key: "duration", label: "Pojawianie (s)", min: 0.1, max: 8, step: 0.1, hint: "Obraz wyłania się z czerni" }],
  choiceSpecs: [],
  create: (canvas) => create(canvas, (g, img, p, params, W, H) => {
    g.globalAlpha = smooth(p);
    g.drawImage(img, 0, 0, W, H);
  }),
};

const cinematic = {
  id: "cinematic",
  label: "Cinematic (pasy i ruch)",
  plain: true,
  defaultParams: { duration: 9, bars: 11, zoom: 8, move: "in" },
  paramSpecs: [
    { key: "duration", label: "Długość ujęcia (s)", min: 3, max: 40, step: 1, hint: "Tyle trwa ruch; potem obraz stoi" },
    { key: "bars", label: "Pasy (% wysokości)", min: 0, max: 20, step: 1, hint: "Czarny pas u góry i u dołu" },
    { key: "zoom", label: "Siła ruchu (%)", min: 0, max: 25, step: 1 },
  ],
  choiceSpecs: [{ key: "move", label: "Ruch", options: ["in", "out", "left", "right"], labels: { in: "przybliżenie", out: "oddalenie", left: "w lewo", right: "w prawo" } }],
  create: (canvas) => create(canvas, (g, img, p, params, W, H) => {
    const m = cinemaMotion(p, params), w = W * m.scale, h = H * m.scale;
    g.globalAlpha = smooth((p * (params.duration ?? 9)) / CINEMA_IN);
    g.drawImage(img, (W - w) / 2 + m.x * W, (H - h) / 2, w, h);
  }),
};

export const PLAIN_EFFECTS = [clean, cinematic];
/** Domyślne wartości inne niż w rdzeniu (vendor/ jest budowany z obcego repo, więc nie tam). */
const OWN_DEFAULTS = { spread: { underpaintLag: 0.05 } };
export const EFFECTS = [
  ...Core.EFFECTS.map((e) => (OWN_DEFAULTS[e.id] ? { ...e, defaultParams: { ...e.defaultParams, ...OWN_DEFAULTS[e.id] } } : e)),
  ...PLAIN_EFFECTS,
];
export const getEffect = (id) => EFFECTS.find((e) => e.id === id) ?? Core.getEffect(id);
export const isPlain = (id) => PLAIN_EFFECTS.some((e) => e.id === id);

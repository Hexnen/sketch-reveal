/* Wbudowane panoramy: pięć malowanych panoram właściciela (artefakty z 2026-12-09, warstwy sky/far/mid/front 2400×1029 WebP,
   skopiowane bez ponownego kodowania do samples/panorama/<id>/). Głębie i atmosfera 1:1 z oryginalnych stron:
   niebo 0,15 · dal 0,3 · mgiełka 0,42 · środek 0,6 · niska mgła 0,78 · pierwszy plan 1. Źródła: samples/panorama/SOURCES.md.
   Czysty moduł: `base` = katalog samples (Foundry: modules/sketch-reveal/samples, harness: ../samples). */

const WARM = { haze: { on: true, color: "#fff0cd", alpha: 0.2 }, fog: { on: true, color: "#ffecc8", alpha: 0.1 }, wisps: { on: true, color: "#fff4dc", alpha: 0.16 },
  grain: { color: "#281e14", alpha: 0.4 }, backdrop: 0.7 };
const GREY = { haze: { on: true, color: "#c4c9c6", alpha: 0.22 }, fog: { on: true, color: "#96a0a4", alpha: 0.16 }, wisps: { on: true, color: "#cdd0cc", alpha: 0.18 },
  grain: { color: "#0e1216", alpha: 0.55 }, backdrop: 0.55 };
const NIGHT = { haze: { on: true, color: "#7896aa", alpha: 0.16 }, fog: { on: true, color: "#5a6e7d", alpha: 0.18 }, wisps: { on: true, color: "#96afbe", alpha: 0.14 },
  grain: { color: "#0e1216", alpha: 0.55 }, backdrop: 0.55 };

const layers = (dir, extra = []) => {
  const L = (name, depth) => ({ src: `${dir}/${name}.webp`, depth });
  const out = [L("sky", 0.15), L("far", 0.3), L("mid", 0.6)];
  out.push(...extra, L("front", 1));
  return out;
};

/** [{ id, name, panorama }] — dane presetów (bez pola kind/builtin, dodaje je magazyn). */
export function panoramaSamples(base) {
  const d = (id) => `${base}/panorama/${id}`;
  return [
    { id: "builtin-pano-rzeka", name: "Nowy Jork nad rzeką (panorama)", panorama: {
      layers: layers(d("rzeka")),
      title: { text: "Nowy Jork", subtitle: "nad rzeką", style: "serif" },
      atmos: { ...WARM, rays: { on: true, x: 68, y: 28, w: 40, h: 70 }, glint: { on: true, layer: 1, top: 48, height: 22, x: 68, y: 22, w: 30, h: 55 } } } },
    { id: "builtin-pano-kamienice", name: "Nowy Jork, dzielnica kamienic (panorama)", panorama: {
      layers: layers(d("kamienice")),
      title: { text: "Nowy Jork", subtitle: "dzielnica kamienic", style: "typewriter", shade: 0.35 },
      atmos: { ...WARM, rays: { on: true, x: 70, y: 30, w: 35, h: 70 } } } },
    { id: "builtin-pano-zatoka", name: "Miasto nad zatoką (panorama)", panorama: {
      layers: layers(d("zatoka")),
      title: { text: "Miasto nad zatoką", subtitle: "", style: "elegant" },
      atmos: { ...GREY, lamps: [{ x: 21.4, y: 46.4, size: 7 }] } } },
    { id: "builtin-pano-noc", name: "Miasto nocą (panorama)", panorama: {
      // sterowiec: duszek w kadrze środkowego planu (ta sama głębia), kołysze się
      layers: layers(d("noc"), [{ src: `${d("noc")}/blimp.webp`, depth: 0.6, x: 27.75, y: 23.71, w: 6.96, h: 6.8, bob: true }]),
      title: { text: "Miasto nocą", subtitle: "", style: "noir" }, outStyle: "black",
      atmos: { ...NIGHT, signal: { on: true, x: 62, y: 15.6, size: 12 }, lamps: [{ x: 21.3, y: 35.4, size: 7 }], rain: 1 } } },
    { id: "builtin-pano-slonce", name: "Miasto w słońcu (panorama)", panorama: {
      layers: layers(d("slonce")),
      title: { text: "Miasto w słońcu", subtitle: "", style: "gold" }, inStyle: "rise",
      atmos: { ...WARM, rays: { on: true, x: 66, y: 30, w: 55, h: 75 }, glint: { on: true, layer: 1, top: 40, height: 20, x: 68, y: 30, w: 40, h: 60 } } } },
  ];
}

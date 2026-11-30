/* „Wirująca gazeta”: wspólne narzędzia malowania strony (proza, skład, raster, wykończenie papieru). Wydzielone z newspaper.mjs (C7), bez zmian kodu. */
import { halftoneGrid, halftoneRaster, halftoneTone } from "./halftone.mjs";
import { clamp } from "./newspaper-config.mjs";

/* ================================================================ losowość i proza */
function mulberry(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Łamy: neutralna proza agencyjna — prawdziwe zdania, pasujące do każdej sceny (nic nie zdradzają, nikogo nie nazywają).
 * W tempie przejścia tekst jest za mały do czytania, ale w pierwszej chwili fazy „press” strona jest ogromna — wtedy widać
 * zwykłe angielskie zdania, nie bełkot ani szare paski (paski wyglądają jak makieta, nie jak gazeta).
 */
const PROSE = [
  "Officials confirmed late yesterday that the matter is now under formal review.",
  "Witnesses gathered along the street within minutes of the first reports.",
  "Police asked residents to stay indoors until the area could be secured.",
  "A spokesman for the mayor's office declined to comment on the details.",
  "Several shopkeepers said they had noticed nothing unusual earlier in the day.",
  "The council is expected to meet again before the end of the week.",
  "Traffic was diverted around the district for most of the afternoon.",
  "Neighbors described a sudden silence that lasted for several minutes.",
  "Investigators spent the evening interviewing those who were present.",
  "No injuries had been reported by the time this edition went to press.",
  "The harbor master ordered all vessels to remain at their moorings.",
  "Reporters on the scene counted more than two hundred onlookers.",
  "An official statement is expected from city hall this morning.",
  "Older residents compared the scene to events of many years ago.",
  "Some witnesses insisted that the lights had flickered just before.",
  "Firemen stood by through the night as a precaution.",
  "The chief of police promised a full account once the facts are known.",
  "Merchants along the avenue closed their doors early.",
  "A crowd remained near the barricades well past midnight.",
  "City engineers will inspect the site at first light.",
  "Telephone lines in the area were busy for several hours.",
  "Late arrivals found the street roped off and guarded by patrolmen.",
  "Several accounts given to this newspaper could not be confirmed.",
  "The district attorney has asked for patience while the inquiry proceeds.",
  "Schools in the neighborhood will open as usual, officials said.",
  "Railroad officials said service would resume on the regular schedule.",
  "Members of the council disagreed sharply on what should be done next.",
  "A reward has been offered for information leading to an arrest.",
  "The weather bureau forecast clear skies for the remainder of the week.",
  "Hospital staff said they were prepared for any emergency.",
  "Families waited at the corner for news of relatives working nearby.",
  "Detectives are said to be following several promising leads.",
  "The governor's office has been kept informed throughout the day.",
  "Volunteers handed out coffee and blankets to those still waiting.",
  "Insurance agents began arriving shortly after dawn.",
  "It was the third such incident reported this season.",
  "Few details were made public before the evening edition closed.",
  "A full list of closures appears on an inside page.",
  "Residents are urged to report anything unusual to the nearest precinct.",
  "The investigation is expected to continue through the coming week.",
];
const CROSSHEADS = ["Crowds Gather", "Witnesses Speak", "Officials Silent", "Late Developments", "Questions Remain", "Search Continues", "Calls for Calm", "Inquiry Ordered"];

/** Strumień słów z przetasowanych zdań; akapit = 2–3 zdania (`end` na ostatnim słowie akapitu). */
function proseStream(r) {
  const order = PROSE.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  let si = 0, left = 0, queue = [];
  const refill = () => {
    if (left <= 0) left = 2 + Math.floor(r() * 2);
    const ws = PROSE[order[si++ % order.length]].split(" ");
    left--;
    return ws.map((w, i) => ({ w, end: i === ws.length - 1 && left === 0, sent: i === ws.length - 1 }));
  };
  return {
    peek() { if (!queue.length) queue = refill(); return queue[0]; },
    next() { const x = this.peek(); queue.shift(); return x; },
    /** Zakończ bieżący akapit (następne słowo zaczyna nowy). */
    breakPara() { queue = []; left = 0; },
  };
}

/* ================================================================ strona: wspólne narzędzia */
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const inkFor = (paper) => (lum(paper) > 0.2 ? "#1d1a16" : "#f0eadb");
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
/** Kolor z alfą z #rrggbb. */
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

/**
 * Znaki, które mają kroje rdzenia Foundry Amiri i Modesto Condensed (Latin-1 + typograficzna interpunkcja). Tekst z innymi
 * znakami (np. polskie ąęłńśźż — MG może pisać po polsku) idzie w całości krojem zastępczym z pełnym zestawem znaków,
 * zamiast mieszać kroje litera po literze.
 */
const LATIN1 = /^[\u0009\u000a -~ -ÿŒœ–—‘’‚“-„•…‹›€]*$/u;
const covered = (s) => LATIN1.test(s ?? "");
const SERIF_FALLBACK = 'Georgia, "Times New Roman", serif';
const SANS_FALLBACK = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
/** Wersaliki zgodnie z językiem tekstu (polskie znaki też). */
const upper = (s) => s.toLocaleUpperCase();

/** Szerokości znaków z pamięcią podręczną (tysiące słów — measureText raz na znak i krój). Pamięć wspólna dla wszystkich
 *  stron (ten sam krój i rozmiar = te same szerokości), czyszczona po przekroczeniu limitu krojów. */
const MEASURE = new Map();
function measurer(g) {
  if (MEASURE.size > 600) MEASURE.clear();
  const cache = MEASURE;
  return (s) => {
    const f = g.font;
    let m = cache.get(f);
    if (!m) cache.set(f, (m = new Map()));
    let w = 0;
    for (const ch of s) {
      let cw = m.get(ch);
      if (cw === undefined) { cw = g.measureText(ch).width; m.set(ch, cw); }
      w += cw;
    }
    return w;
  };
}

/**
 * Narzędzia składu na danym kontekście: pomiar, rysowanie ze ściśnięciem poziomym (sx < 1 — krój ścieśniony z normalnego),
 * łamanie wierszy (za długie słowo dzielone twardo) i dopasowanie tekstu do ramki (rozmiar ↓ → wiersze ≤ maxLines;
 * przy minimalnym rozmiarze ostatni wiersz z wielokropkiem; `balance` — wiersze wyrównane długością jak text-wrap: balance).
 */
function typesetter(g) {
  const width = measurer(g);
  const say = (t, x, y, sx = 1, align = "left") => {
    g.textAlign = align;
    if (sx === 1) g.fillText(t, x, y);
    else { g.save(); g.translate(x, y); g.scale(sx, 1); g.fillText(t, 0, 0); g.restore(); }
    g.textAlign = "left";
  };
  const wrapAt = (text, maxW) => {
    const out = [];
    let cur = "";
    for (let wd of text.split(" ")) {
      if (!wd) continue;
      while (width(wd) > maxW && [...wd].length > 1) {
        const ch = [...wd];
        let k = ch.length - 1;
        while (k > 1 && width(ch.slice(0, k).join("")) > maxW) k--;
        if (cur) { out.push(cur); cur = ""; }
        out.push(ch.slice(0, k).join("")); wd = ch.slice(k).join("");
      }
      const nx = cur ? `${cur} ${wd}` : wd;
      if (cur && width(nx) > maxW) { out.push(cur); cur = wd; } else cur = nx;
    }
    if (cur) out.push(cur);
    return out;
  };
  /** `face(size)` → {font, sx}. Zwraca {size, lines, font, sx, truncated}. */
  const fit = (text, { face, maxW, maxLines, max, min, balance = false }) => {
    let size = max, f, lines;
    for (;;) {
      f = face(size); g.font = f.font;
      lines = wrapAt(text, maxW / f.sx);
      if (lines.length <= maxLines || size <= min) break;
      size = Math.max(min, size - Math.max(0.25, (max - min) / 30));
    }
    let truncated = false;
    if (lines.length > maxLines) {
      truncated = true;
      lines = lines.slice(0, maxLines);
      const lim = maxW / f.sx;
      let last = lines[maxLines - 1];
      while ([...last].length > 1 && width(`${last}…`) > lim) {
        const cut = last.replace(/\s*\S+$/, "");
        last = cut && cut !== last ? cut : [...last].slice(0, -1).join("");
      }
      lines[maxLines - 1] = `${last.replace(/[\s,;:.—–-]+$/u, "")}…`;
    } else if (balance && lines.length > 1) {
      const n = lines.length;
      let lo = maxW * 0.35, hi = maxW;
      for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (wrapAt(text, mid / f.sx).length <= n) hi = mid; else lo = mid; }
      lines = wrapAt(text, hi / f.sx);
    }
    g.font = f.font;
    return { size, lines, font: f.font, sx: f.sx, truncated };
  };
  /**
   * Wytłuszczone wejście akapitu (dateline) na początku szpalty bieżącym krojem: długie łamie się na osobne wiersze,
   * ostatni kawałek zostaje w wierszu z tekstem, gdy zajmuje ≤ 70 % szerokości. `y` — linia bazowa pierwszego wiersza,
   * `step` — interlinia. Zwraca {lines: pełne wiersze nad tekstem, sw: wcięcie tekstu w wierszu z tekstem}.
   */
  const leadIn = (text, x, y, w, space, step) => {
    const ls = wrapAt(text, w);
    let last = ls.pop(), lines = 0;
    for (const l of ls) say(l, x, y + step * lines++);
    if (width(last) + space > w * 0.7) { say(last, x, y + step * lines++); last = ""; }
    if (!last) return { lines, sw: 0 };
    say(last, x, y + step * lines);
    return { lines, sw: width(last) + space };
  };
  return { width, say, wrapAt, fit, leadIn };
}

/**
 * Raster gazetowy: zdjęcie w skali szarości jako kropki farby na siatce obróconej o 45°, pole kropki ∝ zaczernienie.
 * `cell` — skok siatki w px płótna strony. Obliczenia w halftone.mjs (te same w wątku roboczym odbitek); tu tylko
 * próbkowanie źródła i wklejenie gotowych pikseli (jeden putImageData zamiast setek tysięcy łuków na GPU).
 */
function halftone(g, src, rect, cell, ink, paper) {
  const { sw, sh } = halftoneGrid(rect.w, rect.h, cell);
  const sc = mk(sw, sh), sg = sc.getContext("2d", { willReadFrequently: true });
  sg.imageSmoothingQuality = "high";
  sg.drawImage(src, 0, 0, sw, sh);
  const L = halftoneTone(sg.getImageData(0, 0, sw, sh).data, sw, sh);
  const r = halftoneRaster(L, sw, sh, rect, cell, ink, paper);
  const out = mk(r.bw, r.bh);
  out.getContext("2d").putImageData(new ImageData(r.data, r.bw, r.bh), 0, 0);
  g.save();
  g.beginPath(); g.rect(rect.x, rect.y, rect.w, rect.h); g.clip();
  g.drawImage(out, r.X0, r.Y0);
  g.restore();
}

/**
 * Raster odbitki (w × h) w wątku roboczym — sesja fotografa nie gubi klatek na słabszym sprzęcie. Obietnica ImageBitmap
 * albo null (brak wątku, błąd, brak odpowiedzi w 2 s) → wtedy raster w wątku głównym. Wątek wspólny dla wszystkich gazet.
 */
let printWorker = null, printSeq = 0;
const printJobs = new Map();
function halftoneOffThread(src, w, h, cell, ink, paper) {
  if (printWorker === false || typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") return Promise.resolve(null);
  try {
    if (!printWorker) {
      const wk = new Worker(new URL("./halftone-worker.mjs", import.meta.url), { type: "module" });
      wk.onmessage = (e) => {
        const job = printJobs.get(e.data?.id);
        if (job) { printJobs.delete(e.data.id); job(e.data); } else e.data?.bitmap?.close?.(); // po limicie czasu
      };
      wk.onerror = (e) => {
        console.warn("newspaper | wątek rastra odbitek niedostępny — raster w wątku głównym", e?.message ?? e);
        try { wk.terminate(); } catch { /* */ }
        printWorker = false;
        for (const job of printJobs.values()) job({ error: "worker" });
        printJobs.clear();
      };
      printWorker = wk;
    }
  } catch { printWorker = false; return Promise.resolve(null); }
  return createImageBitmap(src).then((bitmap) => new Promise((res) => {
    if (!printWorker) { bitmap.close?.(); res({ error: "worker" }); return; }
    const id = ++printSeq;
    const t = setTimeout(() => { if (printJobs.delete(id)) res({ error: "timeout" }); }, 2000);
    printJobs.set(id, (r) => { clearTimeout(t); res(r); });
    printWorker.postMessage({ id, bitmap, w, h, cell, ink, paper }, [bitmap]);
  })).then((r) => r?.bitmap ?? null, () => null);
}

/** Bok wycięcia zagiętego rogu w jednostkach u = W/1000 (warstwy światła w newspaper-motion.mjs przycinają się do tego kształtu). */
const PAGE_CORNER = 58;
/** Faktura papieru, zażółcenie brzegów, zgięcie w pół i zagięty róg. */
function paperFinish(g, W, H, u, r, paper, lite, aged = true) {
  // ziarno: kafel szumu z rzadkimi włóknami, mnożony
  const T = 256, tile = mk(T, T), tg = tile.getContext("2d");
  const id = tg.createImageData(T, T);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = 255 - Math.floor(r() ** 3 * (aged ? 38 : 16));
    id.data[i] = v; id.data[i + 1] = v; id.data[i + 2] = v - 2; id.data[i + 3] = 255;
  }
  tg.putImageData(id, 0, 0);
  tg.strokeStyle = "rgba(90,70,40,0.10)"; tg.lineWidth = 0.7;
  for (let i = 0; i < (aged ? (lite ? 20 : 46) : (lite ? 6 : 14)); i++) {
    const x = r() * T, y = r() * T, a = r() * Math.PI, l = 4 + r() * 14;
    tg.beginPath(); tg.moveTo(x, y); tg.quadraticCurveTo(x + Math.cos(a + 0.4) * l * 0.6, y + Math.sin(a + 0.4) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); tg.stroke();
  }
  g.save();
  g.globalCompositeOperation = "multiply";
  g.fillStyle = g.createPattern(tile, "repeat"); g.fillRect(0, 0, W, H);
  // zażółcenie / przybrudzenie brzegów
  const vg = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  vg.addColorStop(0, "rgba(255,255,255,0)"); vg.addColorStop(1, aged ? "rgba(150,115,60,0.30)" : "rgba(120,120,130,0.13)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  // zgięcie w pół (poziome) — miękki cień z jednej strony
  const fy = H * 0.5, fw = 26 * u;
  const fg = g.createLinearGradient(0, fy - fw, 0, fy + fw);
  fg.addColorStop(0, "rgba(0,0,0,0)"); fg.addColorStop(0.47, "rgba(60,45,25,0.16)"); fg.addColorStop(0.5, "rgba(60,45,25,0.22)"); fg.addColorStop(0.56, "rgba(0,0,0,0.04)"); fg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fg; g.fillRect(0, fy - fw, W, fw * 2);
  // ślad drugiego złożenia (pionowy, słaby)
  const vx = W * 0.5, vw = 14 * u;
  const vgr = g.createLinearGradient(vx - vw, 0, vx + vw, 0);
  vgr.addColorStop(0, "rgba(0,0,0,0)"); vgr.addColorStop(0.5, "rgba(60,45,25,0.07)"); vgr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = vgr; g.fillRect(vx - vw, 0, vw * 2, H);
  g.restore();
  // jasny grzbiet zgięcia
  g.save(); g.globalCompositeOperation = "screen";
  g.fillStyle = "rgba(255,250,235,0.35)"; g.fillRect(0, fy + 1.2 * u, W, 1.6 * u);
  g.restore();
  // zagięty róg (prawy dolny): wycięcie + zakładka z cieniem
  const d = PAGE_CORNER * u;
  g.save();
  g.globalCompositeOperation = "destination-out";
  g.beginPath(); g.moveTo(W - d, H); g.lineTo(W, H - d); g.lineTo(W, H); g.closePath(); g.fill();
  g.restore();
  g.save();
  g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = 10 * u; g.shadowOffsetX = -3 * u; g.shadowOffsetY = -3 * u;
  g.beginPath(); g.moveTo(W - d, H); g.lineTo(W, H - d); g.lineTo(W - d * 0.92, H - d * 0.92); g.closePath();
  const lg = g.createLinearGradient(W - d, H - d, W - d * 0.5, H - d * 0.5);
  lg.addColorStop(0, shade(paper, 0.86)); lg.addColorStop(1, shade(paper, 1.02));
  g.fillStyle = lg; g.fill();
  g.restore();
  // krawędź strony
  g.strokeStyle = aged ? "rgba(60,45,25,0.25)" : "rgba(0,0,0,0.18)"; g.lineWidth = 1.2 * u;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, H - d); g.lineTo(W - d, H); g.lineTo(0, H); g.closePath(); g.stroke();
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => clamp(Math.round(v * k), 0, 255);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export { mk, mulberry, CROSSHEADS, proseStream, inkFor, covered, SERIF_FALLBACK, SANS_FALLBACK, upper, typesetter, halftone, paperFinish, rgba, halftoneOffThread, PAGE_CORNER };

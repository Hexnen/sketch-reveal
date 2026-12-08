/* Panorama: kinowy splash z malowanych warstw (diorama z planów teatralnych) — silnik w czystym DOM (bez Foundry).
   Warstwy od nieba do pierwszego planu przesuwają się z paralaksą (dalsze mniej), a kamera bez kursora „oddycha”:
   powolny dryf po krzywej Lissajous (kursor-widmo jak w panoramach), dojazd głębią (bliższe plany rosną bardziej),
   na wąskim ekranie przejazd w poziomie. Atmosfera: promienie słońca, mgiełka i niska mgła między planami, smugi mgły,
   połysk wody, migoczące latarnie, sygnał na niebie, kołyszący się duszek (sterowiec), deszcz, ziarno i winieta.
   Kino: czarne paski u góry i u dołu (kadr ~2,35:1), napis na środku kadru (fx/title.mjs — ten sam co w reveal).

   Wydajność: na klatkę tylko `transform`/`opacity` (kompozytor) dla ≤ 10 planów i 2 pasków; animacje otoczenia to
   animacje CSS na transform/opacity (bez przemalowań, bez `filter` w ruchu); deszcz to jedno płótno 2D (DPR ≤ 1,
   liczba kropel od powierzchni, ≤ 420), rysowane tylko gdy włączony. Ograniczony ruch: bez dryfu, deszczu i animacji. */
import { createTitle } from "./title.mjs";
import { createFrameGate } from "./perf.mjs";
import { prefersReducedMotion } from "./ticker-motion.mjs";
import { bandRect, panoramaTotal, sanitizePanorama } from "./panorama-config.mjs";

const CSS = `
.srp { position: absolute; inset: 0; overflow: hidden; background: #000; contain: strict; }
.srp * { box-sizing: border-box; }
.srp-back { position: absolute; inset: -40px; background-position: center; background-size: cover; filter: blur(24px); }
.srp-stage { position: absolute; left: 0; top: 0; }
.srp-plane { position: absolute; inset: -3%; will-change: transform; transform-origin: 50% 62%; }
.srp-plane > img.srp-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; user-select: none; pointer-events: none; }
.srp-sprite { position: absolute; }
.srp-sprite > img { display: block; width: 100%; height: 100%; }
.srp-fill { position: absolute; inset: 0; pointer-events: none; }
.srp-wisp { position: absolute; left: -30%; width: 160%; pointer-events: none; }
.srp-rays, .srp-glint { position: absolute; pointer-events: none; mix-blend-mode: screen; overflow: hidden; }
.srp-rays > i { position: absolute; top: 0; bottom: 0; left: -10%; width: 120%;
  background: repeating-linear-gradient(112deg, transparent 0 3%, rgba(255,240,200,.16) 4%, transparent 6.5%, transparent 9%); }
.srp-glint > i { position: absolute; inset: -40px; }
.srp-glint > i:nth-child(1) { background: radial-gradient(1.2px 1.2px at 20% 30%, #fff8e0, transparent), radial-gradient(1px 1px at 80% 20%, #fff, transparent); background-size: 90px 34px, 70px 28px; }
.srp-glint > i:nth-child(2) { background: radial-gradient(1.5px 1.5px at 55% 60%, #fff8e0, transparent), radial-gradient(1.4px 1.4px at 35% 80%, #fff3d0, transparent); background-size: 130px 46px, 160px 52px; }
.srp-glow { position: absolute; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; pointer-events: none; mix-blend-mode: screen;
  background: radial-gradient(circle, rgba(255,214,140,.75) 0, rgba(255,190,100,.28) 22%, transparent 62%); }
.srp-sig { position: absolute; aspect-ratio: 1.6; transform: translate(-50%, -50%); border-radius: 50%; mix-blend-mode: screen; pointer-events: none;
  background: radial-gradient(closest-side, rgba(220,235,245,.42), rgba(170,200,220,.12) 55%, transparent); }
.srp-rain { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; mix-blend-mode: screen; }
.srp-grain { position: absolute; inset: 0; pointer-events: none; }
.srp-curtain { position: absolute; inset: 0; background: #000; pointer-events: none; will-change: opacity; }
.srp-bar { position: absolute; left: 0; right: 0; will-change: transform; }
.srp-bar.t { top: 0; } .srp-bar.b { bottom: 0; }
.srp-band { position: absolute; left: 0; right: 0; pointer-events: none; }
/* animacje otoczenia: wstrzymane do startu (przygotowanie za zasłoną nie zjada ich początku) */
.srp :is(.srp-sky, .srp-rays > i, .srp-haze, .srp-wisp, .srp-glint > i, .srp-glow, .srp-sig, .srp-bob) { animation-play-state: paused; }
.srp.srp-run :is(.srp-sky, .srp-rays > i, .srp-haze, .srp-wisp, .srp-glint > i, .srp-glow, .srp-sig, .srp-bob) { animation-play-state: running; }
.srp.srp-still * { animation: none !important; }
.srp-sky { animation: srp-clouds 70s ease-in-out infinite alternate; transform-origin: 50% 40%; }
.srp-rays > i { animation: srp-rays 11s ease-in-out infinite alternate; }
.srp-haze { animation: srp-breathe 14s ease-in-out infinite alternate; mix-blend-mode: screen; }
.srp-glint > i:nth-child(1) { animation: srp-glint1 2.4s steps(6) infinite; }
.srp-glint > i:nth-child(2) { animation: srp-glint2 2.4s steps(6) infinite; }
.srp-glow { animation: srp-flick 3.2s infinite; }
.srp-sig { animation: srp-sig 5s ease-in-out infinite; }
.srp-bob { animation: srp-bob 9s ease-in-out infinite; }
@keyframes srp-clouds { from { transform: scale(1.04) translateX(-1.6%); } to { transform: scale(1.1) translateX(1.6%); } }
@keyframes srp-rays { 0% { opacity: .35; transform: translateX(0); } 100% { opacity: .9; transform: translateX(60px); } }
@keyframes srp-breathe { from { opacity: .65; } to { opacity: 1; } }
@keyframes srp-drift { from { transform: translateX(-12%); } to { transform: translateX(12%); } }
@keyframes srp-glint1 { 0% { transform: translate(0,0); opacity: .9; } 50% { opacity: .4; } 100% { transform: translate(23px,5px); opacity: .85; } }
@keyframes srp-glint2 { 0% { transform: translate(0,0); opacity: .8; } 50% { opacity: .45; } 100% { transform: translate(-31px,7px); opacity: .9; } }
@keyframes srp-flick { 0%,100% { opacity: .9; } 12% { opacity: .7; } 14% { opacity: .95; } 47% { opacity: .82; } 52% { opacity: .6; } 55% { opacity: .9; } 80% { opacity: .85; } }
@keyframes srp-sig { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
@keyframes srp-bob { 0%,100% { transform: translate(0,0) rotate(0); } 50% { transform: translate(.6%,-8%) rotate(-.6deg); } }
`;

let cssUsers = 0;
function acquireCss() {
  if (!document.getElementById("sr-panorama-css")) {
    const st = document.createElement("style");
    st.id = "sr-panorama-css"; st.textContent = CSS;
    document.head.appendChild(st);
  }
  cssUsers++;
}
function releaseCss() { if (--cssUsers <= 0) { cssUsers = 0; document.getElementById("sr-panorama-css")?.remove(); } }

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const easeOut = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const mk = (cls, parent, tag = "div") => { const e = document.createElement(tag); e.className = cls; parent?.append(e); return e; };
const mask = (el, x, y, w, h, fade) => { const m = `radial-gradient(${w}% ${h}% at ${x}% ${y}%, #000, transparent ${fade}%)`; el.style.maskImage = m; el.style.webkitMaskImage = m; };

/** Domyślne ładowanie obrazu (poza Foundry); odtwarzacz w Foundry podaje własne (pamięć pobranych plików). */
async function loadDefault(url) {
  const img = new Image();
  img.decoding = "async"; img.crossOrigin = "anonymous"; img.src = url;
  await img.decode();
  return img;
}

/* Deszcz: trzy plany kropel (dalsze krótsze, wolniejsze, bledsze), wiatr z porywami — jak w nocnej panoramie. */
const RAIN_TIERS = [
  { n: 0.55, len: [6, 11], sp: [0.55, 0.75], a: [0.08, 0.18], lw: 0.8 },
  { n: 0.33, len: [11, 19], sp: [0.8, 1.05], a: [0.13, 0.28], lw: 1 },
  { n: 0.12, len: [20, 34], sp: [1.15, 1.5], a: [0.2, 0.38], lw: 1.4 },
];
function createRain(canvas, amount) {
  const g = canvas.getContext("2d");
  let W = 0, H = 0, drops = [];
  const r = (a, b) => a + Math.random() * (b - a);
  const drop = (t, init) => { const k = H / 600; return { t, x: r(-0.1, 1.1) * W, y: init ? r(0, H) : r(-0.2, 0) * H, l: r(...t.len) * k, v: r(...t.sp) * H * 1.4, a: r(...t.a) }; };
  return {
    resize(w, h) {
      W = w; H = h; canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h)); // DPR 1: krople są miękkie, ostrość nic nie daje
      const N = Math.min(420, Math.round((W * H / 2600) * amount));
      drops = [];
      for (const t of RAIN_TIERS) for (let i = 0; i < N * t.n; i++) drops.push(drop(t, true));
    },
    draw(now, dt) {
      g.clearRect(0, 0, W, H);
      const wx = 0.2 + Math.sin(now / 2300) * 0.06 + Math.sin(now / 870) * 0.025;
      g.lineCap = "round";
      for (const t of RAIN_TIERS) {
        g.lineWidth = t.lw;
        for (const d of drops) {
          if (d.t !== t) continue;
          d.y += d.v * dt; d.x += d.v * dt * wx;
          if (d.y - d.l > H || d.x > W * 1.15) Object.assign(d, drop(t, false));
          g.strokeStyle = `rgba(205,222,235,${d.a})`;
          g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * wx, d.y - d.l); g.stroke();
        }
      }
    },
  };
}

/**
 * @param {object} o
 * @param {HTMLElement} o.host        kontener na cały ekran (position != static)
 * @param {object} o.data             konfiguracja panoramy (sanitizePanorama)
 * @param {boolean} [o.reduced]       ograniczony ruch (domyślnie z prefers-reduced-motion)
 * @param {boolean} [o.lite]          lekkie animacje napisu (bez rozmycia liter)
 * @param {number} [o.fpsLimit]       limit klatek pętli (0 = bez)
 * @param {(url:string)=>Promise<HTMLImageElement>} [o.load]
 * @param {(phase:string)=>void} [o.onPhase]
 */
export function createPanorama({ host, data, reduced = prefersReducedMotion(), lite = false, fpsLimit = 0, load = loadDefault, onPhase = null }) {
  const P = sanitizePanorama(data);
  const A = P.atmos;
  acquireCss();
  const root = mk("srp" + (reduced ? " srp-still" : ""), host);
  root.style.visibility = "hidden";
  let disposed = false, playing = false, raf = 0, t0 = 0, tNow = 0, lastNow = 0, done = null, total = P.duration;
  const finished = new Promise((r) => { done = r; });
  let planes = [], imgAspect = 16 / 9, back = null, stage = null, curtain = null, bars = [], band = null, title = null, rain = null, rainCv = null, ro = null;
  let L = { vw: 1, vh: 1, sw: 1, sh: 1, sx: 0, sy: 0, spare: 0, barRest: 0 };
  let gate = createFrameGate(fpsLimit);
  // kursor (opcja): cel −1..1 i czas ostatniego ruchu; bez ruchu przez 2,5 s wraca kursor-widmo
  let tx = 0, ty = 0, movedAt = -1e9, cx = 0, cy = 0, ph = 1;
  const onMove = (e) => { tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2; movedAt = performance.now(); };

  async function prepare() {
    const layers = P.layers;
    if (!layers.length) throw new Error("panorama: no layers");
    const imgs = await Promise.all(layers.map((l) => load(l.src)));
    if (disposed) return;
    onPhase?.("images-loaded");
    const firstFull = layers.findIndex((l) => !l.w);
    const ref = imgs[firstFull >= 0 ? firstFull : 0];
    imgAspect = (ref.naturalWidth || ref.width) / Math.max(1, ref.naturalHeight || ref.height) || 16 / 9;

    // rozmyte tło za paskami (widać je tylko, gdy paski wjeżdżają) — statyczne, rasteryzowane raz
    back = mk("srp-back", root);
    back.style.backgroundImage = `url("${imgs[0].src}")`;
    back.style.filter = `blur(24px) brightness(${A.backdrop.toFixed(2)})`;
    stage = mk("srp-stage", root);

    // plany: warstwy + mgiełka (głębia 0,42) i niska mgła (0,78) wstawione między warstwy wg głębi
    const fullIdx = layers.map((l, i) => (l.w ? -1 : i)).filter((i) => i >= 0);
    const frontIdx = fullIdx.at(-1) ?? layers.length - 1;
    const glintIdx = clamp(Math.round(A.glint.layer), 0, layers.length - 1);
    const fx = [];
    if (A.haze.on || A.wisps.on) fx.push({ depth: 0.42, kind: "haze" });
    if (A.fog.on || A.wisps.on) fx.push({ depth: 0.78, kind: "fog" });
    const order = [];
    layers.forEach((l, i) => {
      while (fx.length && fx[0].depth < l.depth && i > 0) order.push(fx.shift());
      order.push({ layer: i });
    });
    order.push(...fx);

    for (const o of order) {
      const el = mk("srp-plane", stage);
      if (o.kind) {
        const depth = o.depth;
        if (o.kind === "haze" && A.haze.on) {
          const h = mk("srp-fill srp-haze", el);
          h.style.background = `linear-gradient(180deg, transparent 22%, ${rgba(A.haze.color, A.haze.alpha)} 34%, ${rgba(A.haze.color, A.haze.alpha * 0.35)} 44%, transparent 55%)`;
        }
        if (o.kind === "fog" && A.fog.on) {
          mk("srp-fill", el).style.background = `linear-gradient(180deg, transparent 62%, ${rgba(A.fog.color, A.fog.alpha)} 78%, transparent 95%)`;
        }
        if (A.wisps.on) {
          const w = mk("srp-wisp", el);
          const low = o.kind === "fog";
          Object.assign(w.style, { top: low ? "66%" : "30%", height: low ? "28%" : "22%",
            background: `radial-gradient(50% 50% at 50% 50%, ${rgba(A.wisps.color, A.wisps.alpha)}, transparent 70%)`,
            animation: `srp-drift ${low ? 26 : 38}s linear ${low ? -9 : -15}s infinite ${low ? "alternate-reverse" : "alternate"}` });
        }
        planes.push({ el, depth, idx: -1 });
        continue;
      }
      const i = o.layer, l = layers[i], img = imgs[i];
      if (l.w) {
        const sp = mk("srp-sprite" + (l.bob ? " srp-bob" : ""), el);
        Object.assign(sp.style, { left: `${l.x}%`, top: `${l.y}%`, width: `${l.w}%`, height: l.h ? `${l.h}%` : "auto" });
        img.className = ""; img.alt = ""; sp.append(img);
      } else {
        img.className = "srp-img" + (i === 0 && A.clouds ? " srp-sky" : ""); img.alt = ""; img.draggable = false;
        el.append(img);
      }
      if (i === 0 && A.rays.on) { const r = mk("srp-rays srp-fill", el); mk("", r, "i"); mask(r, A.rays.x, A.rays.y, A.rays.w, A.rays.h, 75); }
      if (i === 0 && A.signal.on) { const s = mk("srp-sig", el); Object.assign(s.style, { left: `${A.signal.x}%`, top: `${A.signal.y}%`, width: `${A.signal.size}%` }); }
      if (i === glintIdx && A.glint.on) {
        const gl = mk("srp-glint", el);
        Object.assign(gl.style, { left: 0, right: 0, top: `${A.glint.top}%`, height: `${A.glint.height}%` });
        mk("", gl, "i"); mk("", gl, "i");
        mask(gl, A.glint.x, A.glint.y, A.glint.w, A.glint.h, 80);
      }
      if (i === frontIdx) for (const lp of A.lamps) { const g = mk("srp-glow", el); Object.assign(g.style, { left: `${lp.x}%`, top: `${lp.y}%`, width: `${lp.size}%`, animationDelay: `${(-lp.x * 0.07).toFixed(2)}s` }); }
      planes.push({ el, depth: l.depth, idx: i });
    }
    if (A.rain > 0 && !reduced) { rainCv = mk("srp-rain", root, "canvas"); rain = createRain(rainCv, A.rain); }
    if (A.grain.alpha > 0) {
      mk("srp-grain", root).style.background = `linear-gradient(180deg, transparent 82%, ${rgba(A.grain.color, A.grain.alpha * 0.9)}), radial-gradient(120% 90% at 50% 45%, transparent 56%, ${rgba(A.grain.color, A.grain.alpha)})`;
    }
    curtain = mk("srp-curtain", root);
    band = mk("srp-band", root);
    bars = P.bars.on ? [mk("srp-bar t", root), mk("srp-bar b", root)] : [];
    for (const b of bars) b.style.background = P.bars.color;
    // napis w kadrze między paskami; pojawia się w titleAt (oś liczona z jego własnym zegarem, by zanik zdążył się odegrać)
    title = createTitle({ host: band, opts: { ...P.title, appearAt: 0 }, lite });
    total = panoramaTotal(P, P.title.enabled && P.title.text.trim() ? title.duration() : 0);
    title.setOpts({ ...P.title, appearAt: clamp(P.title.enabled ? P.titleAt / total : 0, 0, 0.95) });
    layout();
    ro = new ResizeObserver(() => { layout(); render(tNow); });
    ro.observe(host);
    if (P.camera.cursor && !reduced) window.addEventListener("pointermove", onMove, { passive: true });
    render(0);
    onPhase?.("layers-ready");
  }

  function layout() {
    const vw = host.clientWidth || innerWidth, vh = host.clientHeight || innerHeight;
    const b = bandRect(vw, vh, P.bars);
    // scena pokrywa kadr między paskami (proporcje obrazu); nadmiar w poziomie = przejazd kamery na wąskim ekranie
    let sw = vw, sh = vw / imgAspect;
    if (sh < b.height) { sh = b.height; sw = sh * imgAspect; }
    L = { vw, vh, sw, sh, sx: (vw - sw) / 2, sy: b.top + (b.height - sh) / 2, spare: Math.max(0, (sw - vw) / 2), barRest: b.top, bandH: b.height };
    Object.assign(stage.style, { width: `${sw}px`, height: `${sh}px` });
    Object.assign(band.style, { top: `${b.top}px`, height: `${b.height}px` });
    for (const bar of bars) bar.style.height = `${vh / 2 + 2}px`;
    rain?.resize(vw, vh);
  }

  /** Klatka w chwili t (s). */
  function render(t) {
    if (disposed || !stage) return;
    const { vw, vh, sw, sh, sx, sy, spare, barRest } = L;
    const inK = P.inSec > 0 ? clamp(t / P.inSec, 0, 1) : 1;
    const outStart = total - P.outSec;
    const outK = P.outSec > 0 ? clamp((t - outStart) / P.outSec, 0, 1) : t >= total ? 1 : 0;
    const life = clamp(t / total, 0, 1);
    // kamera: kursor-widmo (Lissajous, startuje ze środka) albo kursor; dojazd głębią; przejazd w poziomie na wąskim ekranie
    let gx = 0, gy = 0, pan = 0, push = 0;
    if (!reduced) {
      const p = t * 0.32;
      gx = Math.sin(p) * 0.9 + Math.sin(p * 2.7) * 0.08;
      gy = Math.sin(p * 0.83 + 0.4) * 0.62 - 0.62 * Math.sin(0.4) + Math.cos(p * 1.9) * 0.06 - 0.06;
      if (P.camera.cursor) {
        const quiet = performance.now() - movedAt > 2500;
        ph += ((quiet ? 1 : 0) - ph) * 0.03;
        cx += (tx * (1 - ph) + gx * ph - cx) * 0.06; cy += (ty * (1 - ph) + gy * ph - cy) * 0.06;
        gx = cx; gy = cy;
      }
      pan = spare * 0.85 * Math.cos(Math.PI * life);
      push = (P.camera.push / 100) * ease(life);
    }
    stage.style.transform = `translate3d(${(sx + pan).toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    const amp = 0.012 * 1.8 * P.camera.drift, lim = 0.028;
    const rise = P.inStyle === "rise" && !reduced;
    const n = planes.length;
    planes.forEach((pl, k) => {
      const d = pl.depth;
      const dx = clamp(-gx * amp * d, -lim, lim) * sw, dy = clamp(-gy * amp * d, -lim, lim) * sh;
      let ry = 0;
      if (rise) { const st = (k / Math.max(1, n - 1)) * 0.45; ry = (1 - easeOut((inK - st) / (1 - st * 0.6))) * sh * (0.08 + 0.22 * Math.min(1, d)); }
      const s = 1 + push * d;
      pl.el.style.transform = `translate3d(${dx.toFixed(2)}px, ${(dy + ry).toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
    });
    // wejście/wyjście: zasłona z czerni (wejście zawsze; wyjście „ściemnienie”) albo rozpłynięcie całości w scenę
    const fadeIn = rise ? ease(inK / 0.55) : ease(inK);
    const curt = Math.max(1 - fadeIn, P.outStyle === "black" ? ease(outK) : 0);
    curtain.style.opacity = curt.toFixed(3);
    root.style.opacity = P.outStyle === "fade" ? (1 - ease(outK)).toFixed(3) : "1";
    // paski: wjazd z krawędzi (slide), otwarcie od środka (open) albo stałe; wyjście lustrzane
    if (bars.length) {
      const k = P.bars.motion === "static" || reduced ? 1 : Math.min(easeOut(inK), 1 - ease(outK));
      const rest = barRest - vh / 2 - 2, from = P.bars.motion === "open" ? 0 : -vh / 2 - 2;
      const y = from + (rest - from) * k;
      bars[0].style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      bars[1].style.transform = `translate3d(0, ${(-y).toFixed(1)}px, 0)`;
    }
    title?.update(life, total);
    void vw;
  }

  function tick(now) {
    if (disposed || !playing) return;
    raf = requestAnimationFrame(tick);
    if (gate && !gate(now)) return;
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000)); lastNow = now;
    tNow = Math.max(0, (now - t0) / 1000); // zegar ścienny: wolny klient gubi klatki, ale nie rozjeżdża się z innymi
    render(tNow);
    if (rain) rain.draw(now, dt);
    if (tNow >= total) { playing = false; cancelAnimationFrame(raf); done(); }
  }

  return {
    prepare,
    get playing() { return playing; },
    get total() { return total; },
    get time() { return tNow; },
    finished,
    play() {
      if (disposed || playing) return finished;
      root.style.visibility = "";
      root.classList.add("srp-run");
      playing = true; t0 = performance.now() - tNow * 1000; lastNow = performance.now();
      gate = createFrameGate(fpsLimit);
      raf = requestAnimationFrame(tick);
      return finished;
    },
    /** Pominięcie: od razu wyjście (zanik), drugie — koniec. */
    skip() {
      if (!playing) { done(); return; }
      const outStart = total - P.outSec;
      if (tNow < outStart) { t0 -= (outStart - tNow) * 1000; tNow = outStart; }
      else { tNow = total; render(total); playing = false; cancelAnimationFrame(raf); done(); }
    },
    /** Podgląd/stopklatka (harness): ustaw czas bez odtwarzania. */
    seek(t) { tNow = clamp(t, 0, total); root.style.visibility = ""; render(tNow); },
    dispose() {
      if (disposed) return;
      disposed = true; playing = false; cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      ro?.disconnect();
      try { title?.dispose(); } catch { /* */ }
      if (rainCv) { rainCv.width = 0; rainCv.height = 0; }
      root.remove(); planes = []; releaseCss(); done();
    },
  };
}

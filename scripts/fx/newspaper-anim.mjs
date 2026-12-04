/* „Wirująca gazeta”: kroje, rozgrzewka i animacja (createNewspaper). Wydzielone z newspaper.mjs (C7), bez zmian kodu. */
import { cinema, SHUTTER } from "./newspaper-motion.mjs";
import { PRESS_MS, CALM_IN_MS, CALM_OUT_MS, PUSH_MS, SHOOT, shootMs, flashPlan, shotRect, clamp, frame, task, sanitizeNewspaper } from "./newspaper-config.mjs";
import { inkFor, mk, rgba, halftone, halftoneOffThread, PAGE_CORNER } from "./newspaper-page.mjs";
import { sameRect, SHOT_SLOTS, focusCrop, assignShots } from "./newspaper-shots.mjs";
import { paintPage } from "./newspaper-paint-classic.mjs";
import { paintModern } from "./newspaper-paint-modern.mjs";

export function prefersReducedMotion() {
  try { return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/** Załaduj krój (regular + bold) zanim strona zostanie narysowana; po limicie czasu rysujemy krojem zastępczym. */
export async function ensurePaperFont(family, timeoutMs = 1500) {
  if (!family || !document.fonts?.load) return false;
  // załadowany raz = załadowany (pamięć modułu): kolejne gazety nie ścigają się z limitem czasu
  if (fontOk.has(family)) return true;
  const want = [`400 20px "${family}"`, `700 20px "${family}"`];
  let timer = 0;
  const ok = await Promise.race([Promise.all(want.map((f) => document.fonts.load(f))).then((r) => r.some((x) => x.length > 0)),
    new Promise((res) => { timer = setTimeout(() => res(false), timeoutMs); })]);
  clearTimeout(timer);
  if (ok) fontOk.add(family);
  return !!ok;
}
const fontOk = new Set();

/** `fn()` (synchroniczne) z każdym nowym kontekstem 2D płótna w pamięci CPU (willReadFrequently) — tylko na czas wywołania. */
export function onCpuCanvases(fn) {
  const P = HTMLCanvasElement.prototype, orig = P.getContext;
  P.getContext = function (type, opts) { return orig.call(this, type, type === "2d" ? { ...opts, willReadFrequently: true } : opts); };
  try { return fn(); } finally { P.getContext = orig; }
}

/**
 * Rozgrzewka w czasie bezczynności (np. po wczytaniu świata): kroje + jedna mała strona każdego wyglądu, żeby pierwsza
 * prawdziwa gazeta nie płaciła za kompilację kodu malowania i pierwsze użycie krojów. Raz na sesję; nic nie zostaje w DOM.
 */
export function prewarmNewspaper({ family = null, sansFamily = null, condFamily = null } = {}) {
  if (prewarmNewspaper.done) return prewarmNewspaper.done;
  const idle = () => new Promise((r) => (globalThis.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 3000 }) : setTimeout(r, 200)));
  return (prewarmNewspaper.done = (async () => {
    const [a, b, c] = await Promise.all([ensurePaperFont(family, 4000), ensurePaperFont(sansFamily, 4000), ensurePaperFont(condFamily, 4000)]);
    const fonts = { serif: a ? family : null, sans: b ? sansFamily : null, cond: c ? condFamily : null };
    // Strona próbna malowana na płótnach w pamięci CPU (willReadFrequently): raster półtonu czyta zdjęcie i wycinki przez
    // drawImage → getImageData, a z płótna na GPU to synchroniczny odczyt z procesu GPU — przy ładowaniu świata (GPU zajęty
    // kompilacją programów) 0,3–1,9 s w jednym zadaniu (stall-audit 2026-12-03). Ten sam kod malowania i kroje (to one są
    // rozgrzewane); strona próbna i tak jest wyrzucana, więc inna rasteryzacja CPU niczego nie zmienia na ekranie.
    const photo = onCpuCanvases(() => {
      const ph = mk(192, 108), pg = ph.getContext("2d"), gr = pg.createLinearGradient(0, 0, 192, 108);
      gr.addColorStop(0, "#2a3440"); gr.addColorStop(1, "#c9b48a");
      pg.fillStyle = gr; pg.fillRect(0, 0, 192, 108);
      return ph;
    });
    for (const style of ["classic", "modern"]) {
      await idle();
      const data = sanitizeNewspaper({ style });
      const args = { W: 420, photo, aspect: 16 / 9, data, seed: 1, fonts, lite: false, cssScale: 1, shots: null };
      onCpuCanvases(() => (style === "modern" ? paintModern : paintPage)(args));
    }
    return true;
  })().catch(() => false));
}

/* ================================================================ animacja */
const smooth = (a, b, t) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const expoOut = (t) => (t >= 1 ? 1 : (1 - 2 ** (-10 * t)) / (1 - 2 ** -10));
const PERSP = 1700;
const tf = (p) => `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) scale(${p.s.toFixed(5)}) perspective(${PERSP}px) rotateZ(${p.rz.toFixed(3)}deg) rotateX(${p.rx.toFixed(3)}deg) rotateY(${p.ry.toFixed(3)}deg)`;

const ROOT_CSS = "position:absolute;inset:0;overflow:hidden;pointer-events:none;contain:strict;";
const ABS = "position:absolute;left:0;top:0;width:100%;height:100%;display:block;";

/**
 * Przejście „gazeta”. `photo` — płótno ze zrzutem widoku (proporcje ekranu). Od razu zasłania ekran zrzutem (bez skoku),
 * potem: `ready` (strona narysowana) → `press()` (zdjęcie staje się gazetą) → `spin()` (odlot, nowa mapa pod spodem).
 * `safe` — odstępy od krawędzi zajęte przez UI {left,right,top,bottom}: strona ląduje na środku wolnego obszaru.
 * Kadr bez tła poza sceną: `photo` to już sama mapa (proporcje ekranu); gdy na ekranie było widać tło sceny, `cover` = zrzut
 * dokładnie tego, co było na ekranie, a `crop` = prostokąt zdjęcia w px ekranu (może wystawać poza ekran). Zasłona zaczyna
 * się od `cover`, a kamera najeżdża na `crop` i przenika w czyste zdjęcie (faza „najazd”, PUSH_MS) — bez skoku.
 */
export function createNewspaper({ host = document.body, photo, cover = null, crop = null, coverBg = "#000", data, reduced = prefersReducedMotion(), lite = false, safe = null, seed = (Math.random() * 2 ** 32) >>> 0, family = null, sansFamily = null, condFamily = null, shots = null } = {}) {
  const d = sanitizeNewspaper(data);
  const modern = d.style === "modern";
  const dir = d.direction === "ccw" ? -1 : 1;
  const VW = host === document.body ? innerWidth : host.clientWidth || innerWidth;
  const VH = host === document.body ? innerHeight : host.clientHeight || innerHeight;
  const root = document.createElement("div");
  root.className = "srnp-root"; root.style.cssText = ROOT_CSS;
  host.append(root);
  // tryb multi: fotograf robi zdjęcia grup (shots = [{image, focus, aspect, pos}]), zanim zdjęcie sceny stanie się gazetą
  const multi = d.shots === "multi" && Array.isArray(shots) && shots.length > 0;
  // najazd potrzebny tylko, gdy kadr zdjęcia różni się od ekranu (w trybie multi zamiast najazdu jest sesja: cięcie na kadr)
  const pushIn = !multi && !!(cover && crop && crop.w > 1 && crop.h > 1) && !sameRect(crop, { x: 0, y: 0, w: VW, h: VH }, 1);
  // natychmiastowa zasłona: dokładnie to, co było na ekranie (multi: kopia, bo zdjęcie sceny pokaże się osobno na końcu sesji)
  let first = pushIn ? cover : photo;
  if (multi) {
    if (cover) first = cover;
    else { first = mk(photo.width, photo.height); first.getContext("2d").drawImage(photo, 0, 0); }
  }
  first.style.cssText = `${ABS}`;
  const flat = document.createElement("div");
  flat.style.cssText = `${ABS}background:${/^#[0-9a-f]{3,8}$/i.test(coverBg) ? coverBg : "#000"};overflow:hidden;`;
  flat.append(first);
  root.append(flat);

  // wolny od UI obszar ekranu (strona ląduje na jego środku, stos odbitek w jego prawym dolnym rogu)
  const safeA = { left: 16, right: 16, top: 16, bottom: 16, ...(safe ?? {}) };
  const stats = { reduced: !!reduced, lite: !!lite, buildMs: 0, pageW: 0, photoW: photo.width, photoH: photo.height, pushIn, crop: pushIn ? { ...crop } : null,
    multi, shots: multi ? shots.length : 0, shootMs: multi ? shootMs(shots.length, reduced) : 0 };
  const anims = new Set();
  let closed = false, built = null, pressDone = null;
  const kfCache = { press: null, spin: null };
  const play = (el, kf, opts) => {
    const a = el.animate(kf, { fill: "forwards", easing: "linear", ...opts });
    anims.add(a);
    a.finished.catch(() => {}).finally(() => anims.delete(a));
    return a;
  };

  const ready = (async () => {
    // kroje ładowane równolegle; niezaładowany (limit czasu) = null → krój systemowy zamiast metryk fallbacku pod obcą nazwą
    const [fSerif, fSans, fCond] = await Promise.all([
      ensurePaperFont(family, 1200), ensurePaperFont(sansFamily, 1200), modern ? false : ensurePaperFont(condFamily, 1200),
    ]);
    const fonts = { serif: fSerif ? family : null, sans: fSans ? sansFamily : null, cond: fCond ? condFamily : null };
    // odbitki sesji są potrzebne wcześniej (pierwsze wyzwolenie ~0,5 s) niż strona (koniec sesji)
    if (printsReady) await printsReady;
    // klatka z wystartowanymi animacjami (najazd / sesja) idzie najpierw do kompozytora, rysowanie w następnym zadaniu —
    // nie w wywołaniu rAF (wtedy blokowało tę klatkę i start animacji)
    await frame();
    await task();
    if (closed) return false;
    const t0 = performance.now();
    const aw = Math.max(200, VW - safeA.left - safeA.right), ah = Math.max(200, VH - safeA.top - safeA.bottom);
    // strona (proporcje 1:1,42) mieści się w 86 % wolnego obszaru
    let restH = ah * 0.86, restW = restH / 1.42;
    if (restW > aw * 0.86) { restW = aw * 0.86; restH = restW * 1.42; }
    const dpr = globalThis.devicePixelRatio || 1;
    const res = lite ? Math.min(1.25, Math.max(1, dpr)) : Math.min(2, Math.max(1.5, dpr));
    const W = Math.round(Math.min(2200, restW * res));
    // cssScale = px płótna strony na 1 px CSS w spoczynku (skok rastra liczony w px ekranu)
    const pageShots = multi ? shots : null;
    const page = modern
      ? paintModern({ W, photo, aspect: photo.width / photo.height, data: d, seed, fonts, lite, shots: pageShots })
      : paintPage({ W, photo, aspect: photo.width / photo.height, data: d, seed, fonts, lite, cssScale: W / restW, shots: pageShots });
    stats.pageW = W; stats.buildMs = Math.round(performance.now() - t0);
    await task(); // reszta (tło, cień, warstwa filmowa) w osobnym zadaniu
    if (closed) return false;

    // tło: stara scena mocno rozmyta i przyciemniona (głębia ostrości), statyczne
    const bw = 360, bh = Math.max(1, Math.round((bw * VH) / VW));
    const back = mk(bw, bh), bg = back.getContext("2d");
    bg.filter = "blur(6px) saturate(0.7)";
    bg.drawImage(photo, -12, -12, bw + 24, bh + 24);
    bg.filter = "none";
    bg.fillStyle = "rgba(8,6,4,0.52)"; bg.fillRect(0, 0, bw, bh);
    back.style.cssText = `${ABS}`;
    const vign = document.createElement("div");
    vign.style.cssText = `${ABS}background:radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.55) 100%);`;
    const backdrop = document.createElement("div");
    backdrop.style.cssText = `${ABS}`;
    backdrop.append(back, vign);

    // rama strony w pozycji spoczynku (środek wolnego obszaru)
    const cx = safeA.left + aw / 2, cy = safeA.top + ah / 2;
    const rig = document.createElement("div");
    rig.style.cssText = `position:absolute;left:${(cx - restW / 2).toFixed(2)}px;top:${(cy - restH / 2).toFixed(2)}px;width:${restW.toFixed(2)}px;height:${restH.toFixed(2)}px;transform-origin:50% 50%;`;
    const sheet = document.createElement("div");
    sheet.style.cssText = `${ABS}transform-origin:50% 50%;will-change:transform;backface-visibility:hidden;`;
    page.canvas.style.cssText = `${ABS}`;
    sheet.append(page.canvas);
    // cień: rozmyty prostokąt na osobnym płótnie (statyczny raster, animowane tylko transform/opacity)
    const pad = 0.22;
    const sc = mk(220, Math.round(220 * 1.42)), sg = sc.getContext("2d");
    const sw = sc.width, sh = sc.height, ix = sw * pad / (1 + 2 * pad), iy = sh * pad / (1 + 2 * pad);
    sg.filter = `blur(${Math.round(sw * 0.045)}px)`;
    sg.fillStyle = "rgba(0,0,0,0.9)"; sg.fillRect(ix, iy, sw - 2 * ix, sh - 2 * iy);
    sc.style.cssText = `position:absolute;left:${-pad * 100}%;top:${-pad * 100}%;width:${100 + pad * 200}%;height:${100 + pad * 200}%;display:block;transform-origin:50% 50%;opacity:0;will-change:transform,opacity;`;
    // warstwa filmowa (światło, taśma, przeostrzenie) + smugi ruchu: zmniejszone, wstępnie rozmyte kopie strony
    const cine = reduced ? null : cinema({ page: page.canvas, restW, restH, VW, VH, modern, lite, seed, cut: PAGE_CORNER / 1000 });
    const ghosts = cine?.ghosts ?? [];
    for (const gc of ghosts) gc.style.cssText = `${ABS}transform-origin:50% 50%;opacity:0;will-change:transform,opacity;`;
    rig.append(sc, ...ghosts, sheet);
    // zdjęcie w skali 1:1 względem ekranu: S = szerokość ekranu / szerokość zdjęcia na stronie w spoczynku
    const pr = page.photoRect, k = restW / W;
    const photoCss = { x: pr.x * k, y: pr.y * k, w: pr.w * k, h: pr.h * k };
    const S = VW / photoCss.w;
    // przesunięcie, przy którym środek zdjęcia (przy skali S) trafia w środek ekranu
    const dx = photoCss.x + photoCss.w / 2 - restW / 2, dy = photoCss.y + photoCss.h / 2 - restH / 2;
    const T0 = { x: VW / 2 - cx - S * dx, y: VH / 2 - cy - S * dy };
    // błysk flesza (faza A): kadr zostaje „sfotografowany” do gazety
    const flash = document.createElement("div");
    flash.style.cssText = `${ABS}background:#fffaf0;opacity:0;mix-blend-mode:screen;`;
    built = { ...cine?.els, backdrop, rig, sheet, shadow: sc, ghosts, flash, photoCss, restW, restH, S, T0, page, cine };
    // klatki kluczowe obu faz liczone zawczasu, każda w osobnym zadaniu po gotowości (nie opóźniają `ready`): start fazy to
    // już tylko uruchomienie animacji, bez setek wywołań funkcji stanu w klatce startu
    if (!reduced) (async () => {
      await task(); if (closed) return; kfCache.press ??= sample(pressFrame, PRESS_MS);
      await task(); if (closed) return; kfCache.spin ??= sample(spinFrame, d.spinSec * 1000);
    })().catch(() => {});
    return true;
  })().catch((e) => { console.error("newspaper | build", e); return false; });

  /* ---- najazd (przed fazą A), t∈[0,1]: kamera wjeżdża w kadr `crop` — zoom wokół punktu stałego, więc to jeden płynny
     ruch kamery, nie przesuń-i-powiększ. Zrzut ekranu i ostre zdjęcie poruszają się tą samą macierzą (zero rozjazdu),
     zdjęcie przenika się w połowie drogi (upscalowany zrzut nie zdąży się rozmyć na oczach gracza). */
  const pushEase = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const pushFrame = (t) => {
    const e = pushEase(clamp(t, 0, 1)), k = VW / crop.w;
    let s, tx, ty;
    if (Math.abs(k - 1) < 1e-3) { s = 1; tx = -e * crop.x; ty = -e * crop.y; } // sam przesuw
    else {
      s = k ** e;
      const fx = (k * crop.x) / (k - 1), fy = (k * crop.y) / (k - 1); // punkt, który zostaje w miejscu
      tx = (1 - s) * fx; ty = (1 - s) * fy;
    }
    const m = (sc, x, y) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${sc.toFixed(5)})`;
    return {
      cover: { transform: m(s, tx, ty) },
      // piksel q zdjęcia = punkt crop + q/k zrzutu
      photo: { transform: m(s / k, s * crop.x + tx, s * crop.y + ty), opacity: smooth(0.22, 0.72, t) },
    };
  };
  let pushDone = null;
  function push() {
    if (pushDone) return pushDone;
    pushDone = (async () => {
      if (!pushIn || reduced || closed) return;
      cover.style.transformOrigin = "0 0"; cover.style.willChange = "transform";
      photo.style.cssText = `${ABS}transform-origin:0 0;opacity:0;will-change:transform,opacity;`;
      flat.append(photo);
      const kf = { cover: [], photo: [] }, N = 36;
      for (let i = 0; i <= N; i++) { const f = pushFrame(i / N); kf.cover.push({ ...f.cover, offset: i / N }); kf.photo.push({ ...f.photo, offset: i / N }); }
      const a1 = play(cover, kf.cover, { duration: PUSH_MS }), a2 = play(photo, kf.photo, { duration: PUSH_MS });
      await a2.finished.catch(() => {});
      // stan końcowy wpisany na stałe, animacje zdjęte (zdjęcie zaraz przechodzi do strony z własnymi animacjami)
      a1.cancel(); a2.cancel();
      photo.style.transform = "none"; photo.style.opacity = "1";
      cover.remove();
    })();
    return pushDone;
  }

  /* ---- sesja fotografa (tryb multi, zamiast najazdu). Wszystkie zdjęcia leżą w jednym „świecie” (układ zdjęcia sceny,
     0…1 → px ekranu): ekran gracza, zdjęcie sceny i ostre rendery grup — każdy render dokładnie na swoim kadrze. Kamera
     (jeden transform na świecie) przerzuca się z kadru na kadr — fotograf łapie kolejne grupy, nie ekran „skacze”.
     Na każdą grupę: celownik (narożniki) łapie grupę i zaciska się (ostrość), wyzwolenie: flesz (gorąca plama światła na
     grupie, co najwyżej 3 błyski na sekundę — flashPlan), lekki odrzut aparatu, a klatka w tej samej chwili staje się
     odbitką w wyglądzie strony (klasyczna: raster na papierze gazety; współczesna: kolor z białą ramką). Odbitka odlatuje
     na stos w rogu i po drodze zostaje przycięta do kształtu miejsca, w którym stanie na stronie. Na końcu kamera odjeżdża
     na całe zdjęcie sceny (zdjęcie główne). W fazie „press” odbitki ze stosu lądują w swoich miejscach na stronie.
     Ograniczony ruch: spokojne przenikania (bez kamery, błysku i lotów), celownik i odbitki tylko pojawiają się i gasną. */
  const SH = SHOOT, nShots = multi ? shots.length : 0, P = multi ? SH.step(nShots) : 0;
  const startOf = (k) => SH.lead + k * P;
  const aimOf = (k) => (k < nShots ? Math.round(SH.aim * P) : SH.finalAim);
  const fireOf = (k) => (k < nShots ? startOf(k) + Math.round((SH.aim + SH.lock) * P) : startOf(nShots) + SH.finalFire);
  const fires = multi ? Array.from({ length: nShots + 1 }, (_, k) => fireOf(k)) : [];
  const flashOk = flashPlan(fires);
  const unit = { x: 0, y: 0, w: 1, h: 1 };
  // ekran gracza w układzie zdjęcia sceny (z tłem poza sceną, gdy był `cover`)
  const coverCrop = multi && cover && crop && crop.w > 1 && crop.h > 1 ? crop : null;
  const f0 = coverCrop ? { x: -coverCrop.x / coverCrop.w, y: -coverCrop.y / coverCrop.h, w: VW / coverCrop.w, h: VH / coverCrop.h } : unit;
  const frameOf = (k) => (k < 0 ? f0 : k >= nShots ? unit : shotRect(shots[k]));
  /** Cel celownika (układ zdjęcia sceny): grupa z marginesem; przy zdjęciu sceny — ramka całego kadru. */
  const aimRect = (k) => {
    if (k >= nShots) return { x: 0.045, y: 0.06, w: 0.91, h: 0.88 };
    const R = frameOf(k), f = shots[k].focus ?? { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
    return { x: R.x + f.x * R.w, y: R.y + f.y * R.h, w: f.w * R.w, h: f.h * R.h };
  };
  const camOf = (f) => ({ s: 1 / f.w, cx: f.x + f.w / 2, cy: f.y + f.h / 2 });
  const aimEase = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
  /** Przerzut kamery z kadru a na b: skala w logarytmie z „oddechem” (lekkie odjechanie w połowie, jak operator szukający ujęcia). */
  const camBetween = (a, b, e) => {
    const A = camOf(a), B = camOf(b), dist = Math.hypot(B.cx - A.cx, (B.cy - A.cy) * (VH / VW));
    const ls = Math.log(A.s) + (Math.log(B.s) - Math.log(A.s)) * e - Math.min(0.5, 0.85 * dist) * Math.sin(Math.PI * e);
    return { s: Math.exp(ls), cx: A.cx + (B.cx - A.cx) * e, cy: A.cy + (B.cy - A.cy) * e };
  };
  /** Przesunięcie kadru zdjęcia grupy k (px ekranu), gdy grupa leży pod interfejsem: kadr przy krawędzi sceny nie może
   *  się już przesunąć (fitFrame trzyma go w scenie), więc grupa przy krawędzi mapy wypadała pod pasek boczny / kolumnę
   *  narzędzi. Kamera dosuwa ją do wolnego obszaru o najwyżej szerokość tego UI (odsłonięty pas leży pod tym UI). */
  const nudgeOf = (k) => {
    if (k < 0 || k >= nShots) return { x: 0, y: 0 };
    const f = shots[k].focus;
    if (!f) return { x: 0, y: 0 };
    const axis = (a0, a1, lo, hi, padLo, padHi) => {
      if (a1 - a0 > hi - lo) return clamp((lo + hi) / 2 - (a0 + a1) / 2, -padHi, padLo); // szersza niż wolny obszar: środek
      if (a0 < lo) return Math.min(lo - a0, padLo);
      if (a1 > hi) return -Math.min(a1 - hi, padHi);
      return 0;
    };
    return {
      x: axis(f.x * VW, (f.x + f.w) * VW, safeA.left, VW - safeA.right, safeA.left, safeA.right),
      y: axis(f.y * VH, (f.y + f.h) * VH, safeA.top, VH - safeA.bottom, safeA.top, safeA.bottom),
    };
  };
  const nudges = Array.from({ length: nShots }, (_, k) => nudgeOf(k));
  const nudge = (k) => (k < 0 || k >= nShots ? { x: 0, y: 0 } : nudges[k]);
  const camAt = (ms) => {
    let c, n = { x: 0, y: 0 };
    if (ms < startOf(0)) { c = camOf(f0); c.s *= 1 + 0.012 * smooth(0, SH.lead, ms); } // podniesienie aparatu
    else {
      let k = 0;
      while (k < nShots && ms >= startOf(k + 1)) k++;
      const e = aimEase(clamp((ms - startOf(k)) / aimOf(k), 0, 1)), na = nudge(k - 1), nb = nudge(k);
      c = camBetween(frameOf(k - 1), frameOf(k), e);
      n = { x: na.x + (nb.x - na.x) * e, y: na.y + (nb.y - na.y) * e };
    }
    // odrzut przy wyzwoleniu: kilka px w dół, gaśnie w ~150 ms
    let kick = 0;
    for (const f of fires) if (ms >= f) kick = Math.exp(-(ms - f) / 50);
    return { ...c, tx: VW / 2 - c.s * c.cx * VW + n.x, ty: VH / 2 - c.s * c.cy * VH + n.y + 3.5 * kick };
  };
  const onScreen = (c, r) => ({ x: c.tx + c.s * r.x * VW, y: c.ty + c.s * r.y * VH, w: c.s * r.w * VW, h: c.s * r.h * VH });

  /* odbitki: kształt miejsca na stronie (proporcje z assignShots), stos w prawym dolnym rogu wolnego obszaru */
  const slotAspect = (() => {
    if (!multi) return [];
    const map = assignShots(shots, modern ? "modern" : "classic"), slots = SHOT_SLOTS[modern ? "modern" : "classic"];
    return shots.map((s) => { const id = Object.keys(map).find((key) => map[key] === s); return slots.find((x) => x.id === id)?.aspect ?? null; });
  })();
  const pileSize = clamp(Math.min(VW, VH) * 0.2, 110, 210);
  const PILE_A = [-6, 4.5, -2.5, 7];
  const crops = multi ? shots.map((s, k) => (slotAspect[k] ? focusCrop(VW, VH, s.focus, slotAspect[k]) : { sx: 0, sy: 0, sw: VW, sh: VH })) : [];
  /** Środek odbitki k na stosie w rogu (sx, sy: 1 = prawy/dolny, -1 = lewy/górny) wolnego obszaru. */
  const pileAt = (k, sx, sy) => ({
    x: sx > 0 ? VW - safeA.right - pileSize * 0.95 - k * pileSize * 0.3 : safeA.left + pileSize * 0.95 + k * pileSize * 0.3,
    y: sy > 0 ? VH - safeA.bottom - pileSize * 0.78 - (k % 2) * pileSize * 0.12 : safeA.top + pileSize * 0.78 + (k % 2) * pileSize * 0.12,
  });
  // róg stosu: domyślnie prawy dolny; gdy zasłaniałby sfotografowane grupy na zdjęciu sceny (stos leży nad nim aż do
  // prasy), wybierz róg, który zasłania ich najmniej (kolejność przy remisie: PD, LD, PG; lewy górny róg zajmuje nawigacja scen)
  const pileCorner = (() => {
    if (!multi || !nShots) return [1, 1];
    const groups = shots.map((_, k) => { const r = aimRect(k); return { x: r.x * VW, y: r.y * VH, w: r.w * VW, h: r.h * VH }; });
    const cover = (sx, sy) => {
      let sum = 0;
      for (let k = 0; k < nShots; k++) {
        const a = pileAt(k, sx, sy), c = crops[k], asp = Math.sqrt(c.sw / c.sh), w = pileSize * asp * 1.08, h = (pileSize / asp) * 1.08;
        for (const g of groups) sum += Math.max(0, Math.min(a.x + w / 2, g.x + g.w) - Math.max(a.x - w / 2, g.x)) * Math.max(0, Math.min(a.y + h / 2, g.y + g.h) - Math.max(a.y - h / 2, g.y));
      }
      return sum;
    };
    let best = null;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1]]) { const v = cover(sx, sy); if (!best || v < best.v - 1) best = { v, sx, sy }; }
    return [best.sx, best.sy];
  })();
  stats.shotNudge = nudges.map((n) => [Math.round(n.x), Math.round(n.y)]);
  stats.pileCorner = multi ? `${pileCorner[1] > 0 ? "bottom" : "top"}-${pileCorner[0] > 0 ? "right" : "left"}` : null;
  const cards = multi ? shots.map((s, k) => {
    const c = crops[k];
    const sc = pileSize / Math.sqrt(c.sw * c.sh);
    return { crop: c, cl: { x: c.sx + c.sw / 2, y: c.sy + c.sh / 2 }, s: sc, a: PILE_A[k % 4] * dir, at: pileAt(k, pileCorner[0], pileCorner[1]) };
  }) : [];
  /** Transform odbitki (początek układu = lewy górny róg ekranu w chwili zdjęcia): punkt `cl` trafia w `at`, skala `s`, obrót `a`. */
  const cardTf = (cl, at, s, a) => {
    const r = a * (Math.PI / 180), co = Math.cos(r), si = Math.sin(r);
    return `translate(${(at.x - s * (cl.x * co - cl.y * si)).toFixed(2)}px, ${(at.y - s * (cl.x * si + cl.y * co)).toFixed(2)}px) rotate(${a.toFixed(3)}deg) scale(${s.toFixed(5)})`;
  };
  const pileTf = (k) => cardTf(cards[k].cl, cards[k].at, cards[k].s, cards[k].a);

  /** Rozmiar odbitki pełnoekranowej (px płótna) i gotowe rastry druku (klasyczna). */
  const printW = Math.round(Math.min(lite ? 640 : 960, VW * (lite ? 0.6 : 0.75))), printH = Math.round((printW * VH) / VW);
  const prints = [];
  let shootEls = null;
  /** Odbitka: gotowy raster druku (klasyczna) albo szybka wersja filtrem (współczesna — to jest jej wygląd; klasyczna — tylko
   *  na chwilę, gdyby raster nie zdążył przed wyzwoleniem: po jego wyliczeniu karta jest przemalowana). */
  const paintCard = (k) => {
    const s = shots[k], el = shootEls.cards[k], fc = el.fullC, g = fc.getContext("2d");
    if (prints[k]) g.drawImage(prints[k], 0, 0, fc.width, fc.height);
    else {
      g.save();
      g.filter = modern ? "saturate(1.18) contrast(1.06)" : "grayscale(1) contrast(1.2) brightness(1.05)";
      g.drawImage(s.image, 0, 0, fc.width, fc.height);
      g.restore();
    }
    const c = cards[k].crop, kx = fc.width / VW, tc = el.trimC;
    tc.getContext("2d").drawImage(fc, c.sx * kx, c.sy * kx, c.sw * kx, c.sh * kx, 0, 0, tc.width, tc.height);
  };
  /** Rastry druku odbitek klasycznych: od razu po starcie, każda w osobnym zadaniu, w kolejności wyzwoleń (pierwsza jest
   *  potrzebna po ~0,5 s sesji). Gotowa odbitka trafia na swoją kartę, jeśli sesja już ją pokazała. */
  const printsReady = multi && !modern ? (async () => {
    await frame(); // najpierw klatka startująca sesję
    const t0 = performance.now(), ink = inkFor(d.paper), cell = lite ? 2.5 : 2.8;
    // wszystkie odbitki naraz do wątku roboczego (liczy po kolei, pierwsza wraca pierwsza); bez wątku — tu, zadanie po zadaniu
    const off = shots.map((s) => halftoneOffThread(s.image, printW, printH, cell, ink, d.paper));
    let offThread = 0;
    for (let k = 0; k < shots.length; k++) {
      const bm = await off[k];
      if (closed) { bm?.close?.(); continue; }
      const c = mk(printW, printH), g = c.getContext("2d");
      if (bm) { g.drawImage(bm, 0, 0); bm.close?.(); offThread++; }
      else { await task(); if (closed) continue; halftone(g, shots[k].image, { x: 0, y: 0, w: printW, h: printH }, cell, ink, d.paper); }
      prints[k] = c;
      if (shootEls) paintCard(k);
    }
    stats.printsMs = Math.round(performance.now() - t0); stats.printsOffThread = offThread;
  })().catch((e) => console.error("newspaper | prints", e)) : null;
  const shootLayers = () => {
    if (shootEls) return shootEls;
    const els = { shot: [], corner: [], lock: [], card: [], full: [], trim: [], cards: [] };
    const cam = document.createElement("div");
    cam.style.cssText = `${ABS}transform-origin:0 0;will-change:transform;`;
    const place = (el, r, op = 1) => { el.style.cssText = `position:absolute;display:block;left:${(r.x * VW).toFixed(2)}px;top:${(r.y * VH).toFixed(2)}px;width:${(r.w * VW).toFixed(2)}px;height:${(r.h * VH).toFixed(2)}px;opacity:${op};`; };
    if (reduced) {
      // spokojnie: zdjęcia na pełnym ekranie, przenikania
      shots.forEach((s, k) => { const n = nudge(k); s.image.style.cssText = `${ABS}opacity:0;will-change:opacity;transform:translate(${n.x.toFixed(1)}px, ${n.y.toFixed(1)}px);`; els.shot.push(s.image); });
      photo.style.cssText = `${ABS}opacity:0;will-change:opacity;`;
      flat.append(...els.shot, photo);
    } else {
      // świat: ekran gracza (cover) pod spodem, zdjęcie sceny, rendery grup na swoich kadrach
      if (coverCrop) { place(first, f0); cam.append(first); } else first.remove();
      place(photo, unit, coverCrop ? 0 : 1);
      cam.append(photo);
      for (let k = 0; k < nShots; k++) { place(shots[k].image, frameOf(k), 0); els.shot.push(shots[k].image); cam.append(shots[k].image); }
      flat.append(cam);
      els.cam = cam;
      // winieta wizjera
      const vign = document.createElement("div");
      vign.style.cssText = `${ABS}opacity:0;will-change:opacity;background:radial-gradient(ellipse 72% 68% at 50% 50%, rgba(0,0,0,0) 52%, ${modern ? "rgba(0,0,0,0.5)" : "rgba(24,14,4,0.62)"} 100%);`;
      // flesz: gorąca plama na fotografowanej grupie (żarówka błyskowa — ciepła w klasycznej, chłodniejsza w współczesnej)
      const FS = 2.4 * Math.max(VW, VH), tint = modern ? "255,255,255" : "255,246,224";
      const fl = document.createElement("div");
      fl.style.cssText = `position:absolute;left:0;top:0;width:256px;height:256px;transform-origin:0 0;opacity:0;mix-blend-mode:screen;will-change:transform,opacity;pointer-events:none;`
        + `background:radial-gradient(circle at 50% 50%, rgba(${tint},1) 0%, rgba(${tint},0.82) 9%, rgba(${tint},0.45) 22%, rgba(${tint},0.24) 40%, rgba(${tint},0.16) 100%);`;
      els.flashSize = FS;
      flat.append(vign);
      els.vign = vign; els.flash = fl;
    }
    // celownik: 4 narożniki (położenie = transform), w współczesnym nad nimi narożniki w kolorze akcentu po złapaniu ostrości
    const LC = Math.round(clamp(Math.min(VW, VH) * 0.04, 22, 44)), ink = modern ? "#ffffff" : "#f3e9cf";
    const corner = (i, color, shadow) => {
      const c = document.createElement("div");
      const sides = [["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]][i];
      c.style.cssText = `position:absolute;left:0;top:0;width:${LC}px;height:${LC}px;opacity:0;pointer-events:none;will-change:transform,opacity;box-sizing:border-box;`
        + `border-${sides[0]}:3px solid ${color};border-${sides[1]}:3px solid ${color};${shadow ? "filter:drop-shadow(0 1px 2px rgba(0,0,0,0.85));" : ""}`;
      return c;
    };
    for (let i = 0; i < 4; i++) els.corner.push(corner(i, ink, true));
    if (modern && !reduced) for (let i = 0; i < 4; i++) els.lock.push(corner(i, d.accent, false));
    els.LC = LC;
    flat.append(...els.corner, ...els.lock);
    // odbitki (w osobnej warstwie nad całością — przeżywają koniec sesji i lecą na stronę)
    const deck = document.createElement("div");
    deck.style.cssText = `${ABS}overflow:visible;`;
    const pw = printW, ph = printH;
    const paper = modern ? "#fbfbf8" : d.paper, bd = Math.round(6 / Math.max(0.05, cards[0]?.s ?? 0.15));
    const shadowCss = (w) => `box-shadow:0 ${(w * 0.012).toFixed(1)}px ${(w * 0.03).toFixed(1)}px rgba(0,0,0,0.5);`;
    for (let k = 0; k < nShots; k++) {
      const c = cards[k].crop;
      const box = document.createElement("div");
      box.style.cssText = `position:absolute;left:0;top:0;width:${VW}px;height:${VH}px;transform-origin:0 0;opacity:0;pointer-events:none;will-change:transform,opacity;transform:${reduced ? pileTf(k) : "none"};`;
      const full = document.createElement("div");
      full.style.cssText = `position:absolute;left:${-bd}px;top:${-bd}px;width:${VW + 2 * bd}px;height:${VH + 2 * bd}px;background:${paper};opacity:${reduced ? 0 : 1};${shadowCss(VW)}`;
      const fullC = mk(pw, ph);
      fullC.style.cssText = `position:absolute;display:block;left:${bd}px;top:${bd}px;width:${VW}px;height:${VH}px;`;
      full.append(fullC);
      const trim = document.createElement("div");
      trim.style.cssText = `position:absolute;left:${(c.sx - bd).toFixed(2)}px;top:${(c.sy - bd).toFixed(2)}px;width:${(c.sw + 2 * bd).toFixed(2)}px;height:${(c.sh + 2 * bd).toFixed(2)}px;background:${paper};opacity:${reduced ? 1 : 0};${shadowCss(Math.max(c.sw, c.sh))}`;
      const trimC = mk(Math.max(8, (c.sw * pw) / VW), Math.max(8, (c.sh * pw) / VW));
      trimC.style.cssText = `position:absolute;display:block;left:${bd}px;top:${bd}px;width:${c.sw.toFixed(2)}px;height:${c.sh.toFixed(2)}px;`;
      trim.append(trimC);
      box.append(full, trim);
      deck.append(box);
      els.card.push(box); els.full.push(full); els.trim.push(trim); els.cards.push({ fullC, trimC });
    }
    // błysk POD odbitkami: rozświetla scenę w chwili wyzwolenia, a odbitka wywołuje się nad nim czysta (błysk nad
    // odbitką wypierał jej raster — klasyczny druk na pełnym ekranie wychodził wyprany)
    if (els.flash) root.append(els.flash);
    root.append(deck);
    els.deck = deck;
    first.style.transformOrigin = "0 0";
    shootEls = els;
    for (let k = 0; k < nShots; k++) paintCard(k);
    return els;
  };

  /** Stan warstw sesji w chwili t∈[0,1] (te same funkcje w WAAPI i w seek). */
  const shootFrame = (t) => {
    const n = nShots, T = shootMs(n, reduced), ms = t * T, els = shootEls, LC = els.LC;
    const out = { corner: [], lock: [], shot: [], card: [], full: [], trim: [] };
    const corners = (r, op, lockOp = 0) => {
      const w = Math.max(r.w, 2.6 * LC), h = Math.max(r.h, 2.6 * LC), x = r.x + r.w / 2 - w / 2, y = r.y + r.h / 2 - h / 2;
      const pos = [[x, y], [x + w - LC, y], [x, y + h - LC], [x + w - LC, y + h - LC]];
      for (let i = 0; i < 4; i++) {
        const tr = `translate(${pos[i][0].toFixed(2)}px, ${pos[i][1].toFixed(2)}px)`;
        out.corner.push({ transform: tr, opacity: +op.toFixed(4) });
        if (els.lock.length) out.lock.push({ transform: tr, opacity: +(op * lockOp).toFixed(4) });
      }
    };
    if (reduced) {
      const cut = (k) => SH.calmLead + k * SH.calmStep, F = SH.calmFade;
      els.shot.forEach((_, k) => { out.shot.push({ opacity: +smooth(cut(k), cut(k) + F, ms).toFixed(4) }); });
      out.final = { opacity: +smooth(cut(n), cut(n) + F, ms).toFixed(4) };
      // celownik stoi na grupie bieżącego zdjęcia (bez ruchu), odbitka pojawia się na stosie, gdy zdjęcie „zrobione”
      let k = 0;
      while (k < n - 1 && ms >= cut(k + 1)) k++;
      const f = shots[k]?.focus ?? unit, nk = nudge(k), vis = n ? smooth(cut(k), cut(k) + F, ms) * (1 - smooth(cut(n), cut(n) + F, ms)) : 0;
      corners({ x: f.x * VW + nk.x, y: f.y * VH + nk.y, w: f.w * VW, h: f.h * VH }, vis);
      for (let j = 0; j < n; j++) out.card.push({ opacity: +smooth(cut(j) + F + 120, cut(j) + 2 * F + 120, ms).toFixed(4) });
      out.full = []; out.trim = [];
      return out;
    }
    const c = camAt(ms);
    out.cam = { transform: `translate(${c.tx.toFixed(2)}px, ${c.ty.toFixed(2)}px) scale(${c.s.toFixed(5)})` };
    if (coverCrop) out.final = { opacity: +smooth(startOf(0), startOf(0) + 0.6 * aimOf(0), ms).toFixed(4) };
    // ostre rendery grup: wchodzą pod koniec przerzutu, schodzą na początku następnego
    for (let k = 0; k < n; k++) {
      const a = startOf(k), a2 = startOf(k + 1), A = aimOf(k), A2 = aimOf(k + 1);
      out.shot.push({ opacity: +(smooth(a + 0.4 * A, a + 0.9 * A, ms) * (1 - smooth(a2 + 0.05 * A2, a2 + 0.45 * A2, ms))).toFixed(4) });
    }
    // celownik: łapie cel (pierwszy — z szerszego kadru, kolejne wjeżdżają z kamerą), zaciska się przed wyzwoleniem, gaśnie przy błysku
    let k = 0;
    while (k < n && ms >= fireOf(k) + 70) k++;
    {
      const s0 = k === 0 ? 0 : startOf(k), A = aimOf(k), fr = fireOf(k);
      const show = k === 0 ? smooth(0, 120, ms) : smooth(s0, s0 + 0.3 * A, ms);
      const op = show * (1 - smooth(fr, fr + 60, ms));
      const lockT = smooth(startOf(k) + A, fr - 8, ms);
      const grow = (k === 0 ? 0.35 * (1 - smooth(0, SH.lead, ms)) : 0) - 0.07 * lockT;
      const r = onScreen(c, aimRect(k)), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      corners({ x: cx - (r.w * (1 + grow)) / 2, y: cy - (r.h * (1 + grow)) / 2, w: r.w * (1 + grow), h: r.h * (1 + grow) }, op, lockT);
    }
    out.vign = { opacity: +(0.85 * smooth(0, SH.lead, ms) * (1 - smooth(fireOf(n), fireOf(n) + 180, ms))).toFixed(4) };
    // flesz: ostatni dozwolony błysk przed chwilą ms
    let fl = 0, at = { x: VW / 2, y: VH / 2 };
    fires.forEach((f, j) => {
      if (!flashOk[j] || ms < f) return;
      const x = ms - f, amp = j < n ? 0.5 : 0.34;
      fl = x < 25 ? amp * (x / 25) : amp * (1 - clamp((x - 25) / 210, 0, 1)) ** 2;
      const a = j < n ? shots[j].focus ?? unit : unit, nj = nudge(j);
      at = { x: (a.x + a.w / 2) * VW + nj.x, y: (a.y + a.h / 2) * VH + nj.y };
    });
    out.flash = { transform: `translate(${(at.x - els.flashSize / 2).toFixed(1)}px, ${(at.y - els.flashSize / 2).toFixed(1)}px) scale(${(els.flashSize / 256).toFixed(4)})`, opacity: +fl.toFixed(4) };
    // odbitki: w chwili wyzwolenia klatka staje się odbitką na cały ekran, potem odlatuje na stos i po drodze jest przycinana
    for (let j = 0; j < n; j++) {
      const f = fireOf(j), u = clamp((ms - f - SH.freeze) / SH.toss, 0, 1), e = 1 - (1 - u) ** 3, cd = cards[j];
      // „wyskok” odbitki w czasie stopklatki: ramka papieru pojawia się dookoła, zanim odbitka odleci
      const pop = 1 - 0.07 * expoOut(clamp((ms - f) / SH.freeze, 0, 1));
      const s = pop * Math.exp(Math.log(cd.s) * e), a = cd.a * e;
      // start odbitki = kadr na ekranie w chwili zdjęcia (z przesunięciem kamery spod interfejsu)
      const nj = nudge(j), sx = cd.cl.x + nj.x, sy = cd.cl.y + nj.y;
      const at2 = { x: sx + (cd.at.x - sx) * e, y: sy + (cd.at.y - sy) * e - VH * 0.07 * Math.sin(Math.PI * e) };
      // odbitka wywołuje się tuż po szczycie błysku (błysk leży pod nią — najpierw widać rozświetloną scenę)
      out.card.push({ transform: ms < f ? `translate(${nj.x.toFixed(2)}px, ${nj.y.toFixed(2)}px) rotate(0deg) scale(1)` : cardTf(cd.cl, at2, s, a), opacity: +smooth(f + 25, f + 85, ms).toFixed(4) });
      out.full.push({ opacity: +(1 - smooth(0.35, 0.75, u)).toFixed(4) });
      out.trim.push({ opacity: +smooth(0.3, 0.65, u).toFixed(4) });
    }
    return out;
  };
  const shootLayer = (key) => {
    const els = shootEls, [name, idx] = key.split(".");
    if (name === "final") return photo;
    return idx !== undefined ? els[name]?.[+idx] : els[name];
  };
  /** Po sesji: odbitki zostają na stosie (stan wpisany na stałe), reszta sesji zdjęta, zdjęcie sceny na pełnym ekranie. */
  const settleShoot = (list) => {
    const els = shootEls;
    for (const a of list) a.cancel();
    els.card.forEach((box, k) => { box.style.transform = pileTf(k); box.style.opacity = "1"; els.full[k].style.opacity = "0"; els.trim[k].style.opacity = "1"; });
    photo.style.cssText = `${ABS}`;
    flat.append(photo);
    for (const el of [first, els.cam, ...els.shot, ...els.corner, ...els.lock, els.vign, els.flash]) el?.remove();
  };
  let shootDone = null;
  function shoot() {
    if (shootDone) return shootDone;
    shootDone = (async () => {
      if (!multi || closed) return;
      shootLayers();
      const T = shootMs(nShots, reduced), list = [];
      for (const [k, kf] of Object.entries(sample(shootFrame, T))) { const el = shootLayer(k); if (el) list.push(play(el, kf, { duration: T })); }
      await Promise.all(list.map((a) => a.finished.catch(() => {})));
      if (closed) return;
      settleShoot(list);
    })();
    return shootDone;
  }

  /** Środki miejsc zdjęć grup na stronie w spoczynku (px ekranu) — sonda z tą samą pozą co strona, pomiar i usunięcie. */
  const slotTargets = () => {
    const b = built, k = b.restW / b.page.canvas.width, out = {};
    if (!b.page.shotRects?.length) return out;
    const probe = document.createElement("div");
    probe.style.cssText = `${ABS}visibility:hidden;transform-origin:50% 50%;transform:${tf(restPose())};`;
    const marks = b.page.shotRects.map((r) => {
      const m = document.createElement("div");
      m.style.cssText = `position:absolute;left:${(r.x * k).toFixed(2)}px;top:${(r.y * k).toFixed(2)}px;width:${(r.w * k).toFixed(2)}px;height:${(r.h * k).toFixed(2)}px;`;
      probe.append(m);
      return { i: r.i, m, w: r.w * k };
    });
    b.rig.append(probe);
    const rb = root.getBoundingClientRect();
    for (const { i, m, w } of marks) { const q = m.getBoundingClientRect(); out[i] = { x: q.left - rb.left + q.width / 2, y: q.top - rb.top + q.height / 2, w }; }
    probe.remove();
    return out;
  };
  /** Faza „press”: odbitki ze stosu lądują w swoich miejscach na stronie (strona już prawie w spoczynku) i wsiąkają w druk. */
  const deckToPage = () => {
    const els = shootEls;
    if (!els?.card.length) return;
    const to = slotTargets();
    els.card.forEach((box, k) => {
      const cd = cards[k], tg = to[k], d0 = PRESS_MS * 0.4 + k * 80;
      if (!tg) { play(box, [{ opacity: 1 }, { opacity: 0 }], { duration: 360, delay: PRESS_MS * 0.45, easing: "ease-in" }); return; }
      const s1 = tg.w / cd.crop.sw, a1 = REST_RZ, kf = [], N = 30, dur = 600;
      for (let i = 0; i <= N; i++) {
        const u = i / N, e = aimEase(u), lift = 1 + 0.14 * Math.sin(Math.PI * e);
        const s = Math.exp(Math.log(cd.s) + (Math.log(s1) - Math.log(cd.s)) * e) * lift, a = cd.a + (a1 - cd.a) * e;
        const at = { x: cd.at.x + (tg.x - cd.at.x) * e, y: cd.at.y + (tg.y - cd.at.y) * e - VH * 0.05 * Math.sin(Math.PI * e) };
        kf.push({ transform: cardTf(cd.cl, at, s, a), opacity: +(1 - smooth(0.74, 1, u)).toFixed(4), offset: u });
      }
      play(box, kf, { duration: dur, delay: d0 });
    });
  };

  const REST_RZ = -2.2 * dir;
  const restPose = () => ({ x: 0, y: 0, s: 1, rz: REST_RZ, rx: 7, ry: 0 });

  /* ---- faza A (uformowanie), t∈[0,1]: błysk flesza na pełnym kadrze, kolor przechodzi w raster (kropki jeszcze duże),
     potem odjazd kamery z wykładniczym hamowaniem i lądowanie (krótka sprężyna obrotu + ledwie widoczne przysiadnięcie) */
  const pressEase = (t) => 0.08 * smooth(0, 0.26, t) + 0.92 * expoOut(clamp((t - 0.18) / 0.82, 0, 1));
  const pressPose = (t) => {
    const e = pressEase(t), b = built;
    const tt = clamp((t - 0.18) / 0.82, 0, 1), spring = 1 - Math.exp(-7 * tt) * Math.cos(9 * tt);
    const settle = 1 - 0.012 * Math.sin(Math.PI * clamp((t - 0.45) / 0.55, 0, 1));
    return { x: b.T0.x * (1 - e), y: b.T0.y * (1 - e), s: b.S ** (1 - e) * settle, rz: REST_RZ * spring, rx: 7 * e, ry: 0 };
  };
  /** Stan wszystkich warstw w chwili t fazy A. */
  const pressFrame = (t) => {
    const p = pressPose(t), e = pressEase(t);
    const flash = t < 0.025 ? 0.55 * (t / 0.025) : 0.55 * (1 - clamp((t - 0.025) / 0.175, 0, 1)) ** 2;
    return {
      sheet: { transform: tf(p) },
      shadow: { transform: tf({ ...p, x: p.x + 4 * e, y: p.y + 16 * e, s: p.s * (1 + 0.025 * e) }), opacity: 0.6 * smooth(0.15, 0.8, t) },
      photo: { opacity: 1 - smooth(0.05, 0.25, t) },
      // multi: zdjęcie sceny dostało już swój błysk w sesji fotografa — drugi tuż po nim przekroczyłby 3 błyski na sekundę
      flash: { opacity: multi ? 0 : flash },
      ...built?.cine?.press(t, p),
    };
  };

  /* ---- faza B (odlot), t∈[0,1]: zamach w przeciwną stronę i uniesienie ku kamerze, potem obrót z przyspieszeniem
     (kąt ∝ u^1,9), oddalanie (skala długo duża, znika na końcu), lekkie przechyły 3D, smugi przy dużej prędkości kątowej */
  const A = 0.13;
  const spinPose = (t) => {
    t = clamp(t, 0, 1);
    const uu = clamp((t - A) / (1 - A), 0, 1);
    const windK = t < 2 * A ? Math.sin((Math.PI * t) / (2 * A)) : 0;
    const lift = 1 + 0.06 * Math.sin((Math.PI / 2) * clamp(t / A, 0, 1));
    const turn = d.turns * 360 * uu ** 1.9;
    // tor spiralny: środek strony krąży (pół obrotu na obrót strony) po promieniu, który rośnie i gaśnie — „wir” z montażu
    const orb = 0.028 * Math.min(VW, VH) * Math.sin(Math.PI * uu) ** 1.5, oa = dir * 0.5 * turn * (Math.PI / 180);
    return {
      x: orb * Math.sin(oa), y: -VH * 0.05 * uu ** 1.6 - orb * (1 - Math.cos(oa)),
      s: lift * Math.exp(Math.log(0.018 / 1.06) * uu ** 2.6),
      // zamach: obrót wstecz i odchylenie górnej krawędzi od kamery (łapie światło), zanim strona ruszy
      rz: REST_RZ + dir * (-6 * windK + turn),
      rx: 7 + 7 * windK + 20 * Math.sin(Math.PI * uu) * (1 - 0.3 * uu),
      ry: 13 * Math.sin(1.6 * Math.PI * uu),
    };
  };
  const omega = (t) => Math.abs(spinPose(t + 0.004).rz - spinPose(t - 0.004).rz);
  const LAG = SHUTTER.lag, GA = SHUTTER.alpha;
  /** Stan wszystkich warstw w chwili t fazy B. */
  const spinFrame = (t) => {
    const p = spinPose(t), uu = clamp((t - A) / (1 - A), 0, 1), liftK = clamp(t / A, 0, 1);
    const op = 1 - smooth(0.87, 1, t);
    const sp = clamp(omega(t) / (omega(0.995) || 1), 0, 1);
    const f = {
      sheet: { transform: tf(p), opacity: op },
      shadow: { transform: tf({ ...p, x: p.x + 4 + 20 * liftK * (1 - uu), y: p.y + 16 + 34 * liftK * (1 - uu), s: p.s * (1.025 + 0.06 * liftK) }), opacity: 0.6 * (1 - 0.35 * liftK) * (1 - uu) ** 1.4 },
      backdrop: { opacity: 1 - smooth(0.14, 0.8, t) },
    };
    if (built?.ghosts.length) f.ghosts = LAG.map((lag, i) => ({ transform: tf(spinPose(t - lag)), opacity: GA[i] * smooth(0.12, 0.6, sp) * op }));
    const c = built?.cine?.spin(t, p, dir);
    if (c) { Object.assign(f.backdrop, c.backdrop); delete c.backdrop; Object.assign(f, c); }
    return f;
  };

  /** Klatki kluczowe warstw z funkcji stanu (próbkowanie co ~16 ms — błysk światła przy obrocie trwa kilka klatek — interpolacja liniowa). */
  const sample = (frameFn, dur) => {
    const N = Math.round(clamp(dur / 16, 40, 260)), out = {};
    for (let i = 0; i <= N; i++) {
      const t = i / N, f = frameFn(t);
      for (const [k, v] of Object.entries(f)) {
        if (Array.isArray(v)) v.forEach((x, j) => (out[`${k}.${j}`] ??= []).push({ ...x, offset: t }));
        else (out[k] ??= []).push({ ...v, offset: t });
      }
    }
    return out;
  };
  const layer = (key) => {
    const b = built, [name, idx] = key.split(".");
    return name === "ghosts" ? b.ghosts[+idx] : name === "photo" ? photo : b[name];
  };

  const placeAtStart = () => {
    const b = built;
    // czyste zdjęcie (zrzut) przenosi się do strony, dokładnie na miejsce rastra
    photo.style.cssText = `position:absolute;display:block;left:${b.photoCss.x.toFixed(3)}px;top:${b.photoCss.y.toFixed(3)}px;width:${b.photoCss.w.toFixed(3)}px;height:${b.photoCss.h.toFixed(3)}px;`;
    b.sheet.append(photo);
    root.append(b.backdrop, b.rig, b.flash);
    b.cine?.mount(root, b.sheet, b.backdrop);
    // stos odbitek nad stroną, pod ziarnem taśmy
    if (shootEls?.deck) { if (b.film?.isConnected) root.insertBefore(shootEls.deck, b.film); else root.append(shootEls.deck); }
    flat.remove();
    for (const gc of b.ghosts) gc.style.transform = tf(restPose());
  };

  /** Faza A: zdjęcie staje się gazetą (kamera odjeżdża, strona osiada). */
  async function press() {
    if (pressDone) return pressDone;
    pressDone = (async () => {
      // najazd (albo sesja fotografa w trybie multi) rusza od razu (kompozytor), równolegle z rysowaniem strony
      const pushed = multi ? shoot() : push();
      if (!(await ready) || closed) return;
      await pushed;
      if (closed) return;
      const b = built;
      if (reduced) {
        // spokojnie: gotowa strona w spoczynku przenika się ze zrzutem (bez zoomu i obrotu)
        root.append(b.backdrop, b.rig);
        root.append(flat); // zrzut nad stroną, znika
        if (shootEls?.deck) { root.append(shootEls.deck); play(shootEls.deck, [{ opacity: 1 }, { opacity: 0 }], { duration: CALM_IN_MS, easing: "ease-out" }); }
        b.sheet.style.transform = tf(restPose());
        b.shadow.style.transform = tf({ ...restPose(), y: 14, s: 1.02 }); b.shadow.style.opacity = "0.5";
        await play(flat, [{ opacity: 1 }, { opacity: 0 }], { duration: CALM_IN_MS, easing: "ease-out" }).finished.catch(() => {});
        flat.remove();
        return;
      }
      placeAtStart();
      if (multi) deckToPage(); // odbitki ze stosu lecą w swoje miejsca na stronie
      b.cine?.loops(play); // ziarno taśmy i migotanie projektora (do końca przejścia)
      let last = null;
      for (const [k, kf] of Object.entries(kfCache.press ??= sample(pressFrame, PRESS_MS))) last = play(layer(k), kf, { duration: PRESS_MS });
      await last?.finished.catch(() => {});
      if (closed) return;
      b.flash.remove();
      // oczekiwanie na start: bardzo wolny dojazd kamery z ręki (oddech), żeby kadr nie „zamarł”
      if (b.cine) play(b.rig, b.cine.handheld(16000), { duration: 16000 });
      else play(b.rig, [{ transform: "scale(1)" }, { transform: "scale(1.035)" }], { duration: 16000, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    })();
    return pressDone;
  }

  /** Faza B: strona unosi się, wiruje z przyspieszeniem i odlatuje; tło znika, odsłaniając nową mapę. */
  async function spin() {
    await press();
    if (closed) return;
    const b = built;
    if (!b) { await close(true); return; }
    if (reduced) {
      play(b.rig, [{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${Math.round(VH * 0.03)}px)`, opacity: 0 }], { duration: CALM_OUT_MS, easing: "cubic-bezier(0.7, 0, 0.84, 0)" });
      await play(b.backdrop, [{ opacity: 1 }, { opacity: 0 }], { duration: CALM_OUT_MS, easing: "ease-in-out" }).finished.catch(() => {});
      dispose();
      return;
    }
    const dur = d.spinSec * 1000;
    let last = null;
    for (const [k, kf] of Object.entries(kfCache.spin ??= sample(spinFrame, dur))) last = play(layer(k), kf, { duration: dur });
    await last?.finished.catch(() => {}); // wszystkie warstwy mają ten sam czas
    if (closed) return;
    dispose();
  }

  /**
   * Narzędzie weryfikacji (harness, konsola): ustaw statyczną klatkę fazy "press" | "spin" w chwili t∈[0,1] — te same funkcje
   * stanu co animacja, ale bez WAAPI (zrzut ekranu zatrzymanej animacji bywa nieaktualny).
   */
  async function seek(phase, t) {
    if (!(await ready) || closed || reduced) return;
    const b = built;
    for (const a of anims) a.cancel();
    anims.clear();
    if (phase === "shoot") {
      // sesja fotografa: tylko w trybie multi i zanim strona przejęła zdjęcie sceny
      if (!multi || b.rig.isConnected) return;
      shootDone = Promise.resolve(); // press() po seek("shoot") nie odpali sesji drugi raz
      shootLayers();
      for (const [k, v] of Object.entries(shootFrame(t))) {
        for (const [key, st] of Array.isArray(v) ? v.map((x, j) => [`${k}.${j}`, x]) : [[k, v]]) {
          const el = shootLayer(key);
          if (!el) continue;
          if (st.transform) el.style.transform = st.transform;
          if (st.opacity !== undefined) el.style.opacity = String(st.opacity);
        }
      }
      return;
    }
    if (phase === "push") {
      // najazd: tylko gdy był potrzebny i strona jeszcze nie przejęła zdjęcia
      if (!pushIn || b.rig.isConnected) return;
      pushDone = Promise.resolve(); // press() po seek("push") nie odpali drugiego najazdu
      if (!photo.isConnected) { photo.style.cssText = `${ABS}transform-origin:0 0;`; flat.append(photo); }
      cover.style.transformOrigin = "0 0";
      const f = pushFrame(t);
      cover.style.transform = f.cover.transform;
      photo.style.transform = f.photo.transform; photo.style.opacity = String(f.photo.opacity);
      return;
    }
    if (!b.rig.isConnected) placeAtStart();
    if (phase === "spin") { b.flash.remove(); photo.style.opacity = "0"; b.rig.style.transform = "scale(1.035)"; }
    else { if (!b.flash.isConnected) root.append(b.flash); b.rig.style.transform = ""; b.backdrop.style.opacity = "1"; for (const gc of b.ghosts) gc.style.opacity = "0"; }
    const f = phase === "spin" ? spinFrame(t) : pressFrame(t);
    for (const [k, v] of Object.entries(f)) {
      const list = Array.isArray(v) ? v.map((x, j) => [`${k}.${j}`, x]) : [[k, v]];
      for (const [key, st] of list) {
        const el = layer(key);
        if (!el) continue;
        if (st.transform) el.style.transform = st.transform;
        if (st.opacity !== undefined) el.style.opacity = String(st.opacity);
      }
    }
  }

  /** Szybkie zamknięcie (pominięcie / „Zamknij u wszystkich”): całość gaśnie w 250 ms. */
  async function close(fast = true) {
    if (closed) return;
    closed = true;
    const a = root.animate([{ opacity: getComputedStyle(root).opacity }, { opacity: 0 }], { duration: fast ? 250 : 600, easing: "ease-out", fill: "forwards" });
    await a.finished.catch(() => {});
    dispose();
  }

  function dispose() {
    closed = true;
    for (const a of anims) { try { a.cancel(); } catch { /* */ } }
    anims.clear();
    root.remove();
  }

  return { root, ready, press, spin, close, dispose, seek, stats, get closed() { return closed; }, data: d };
}

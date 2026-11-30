/* „Wirująca gazeta”: strona współczesna (paintModern). Wydzielone z newspaper.mjs (C7), bez zmian kodu. */
import { clamp, newspaperText } from "./newspaper-config.mjs";
import { mulberry, proseStream, mk, rgba, covered, SERIF_FALLBACK, SANS_FALLBACK, upper, typesetter, paperFinish } from "./newspaper-page.mjs";
import { focusCrop, assignShots } from "./newspaper-shots.mjs";

/* ================================================================ strona współczesna (amerykański tabloid w kolorze) */
const MODERN_PAPER = "#f6f5f1";
const MODERN_INSIDE = [["Weather", "A2"], ["Opinion", "A14"], ["Business", "B1"], ["Sports", "C1"], ["Puzzles", "D6"]];
const MODERN_PAGES = [4, 6, 9, 15, 22];

/**
 * Współczesna pierwsza strona w pełnym kolorze: flaga w kolorze akcentu z winietą i dwiema zapowiedziami (wycinki zrzutu
 * + numer strony), pasek z datą i ceną, etykieta + ogromny ścieśniony nagłówek wersalikami, lead szeryfem, kolorowe zdjęcie
 * z belką podpisu, 3 łamy (bylina, dateline, „ciąg dalszy”), boczne ramki, rząd kart. Każdy napis — prawdziwy tekst.
 */
export function paintModern({ W, photo, aspect, data, seed = 1, fonts = {}, lite = false, now = new Date(), shots = null }) {
  const r = mulberry(seed ^ 0x9e3779b9);
  // tryb multi: zdjęcia grup w zapowiedziach (flaga) i kartach u dołu; miejsca bez zdjęcia — wycinki zdjęcia sceny jak dotąd
  const slot = shots?.length ? assignShots(shots, "modern") : null;
  const shotRects = [];
  const T = newspaperText(data, now);
  const u = W / 1000, H = Math.round(W * 1.42);
  const c = mk(W, H), g = c.getContext("2d");
  const { width, say, fit, leadIn } = typesetter(g);
  const acc = data.accent, ink = "#141414", paper = MODERN_PAPER;
  const SANS = `${fonts.sans ? `"${fonts.sans}", ` : ""}${SANS_FALLBACK}`;
  const S = (w, s) => `${w} ${s.toFixed(2)}px ${SANS}`;
  const SE = (w, s, txt = "", it = false) => `${it ? "italic " : ""}${w} ${s.toFixed(2)}px ${fonts.serif && covered(txt) ? `"${fonts.serif}", ` : ""}${SERIF_FALLBACK}`;
  /** Nagłówki „z drewna”: pogrubiony grotesk ścieśniony do 80 % (Signika ma polskie znaki). */
  const WOOD = (s) => ({ font: S(700, s), sx: 0.8 });
  const BOLD = (s) => ({ font: S(700, s), sx: 1 });
  g.fillStyle = paper; g.fillRect(0, 0, W, H);
  const m = 40 * u, cw = W - 2 * m;
  g.textBaseline = "alphabetic";
  const stream = proseStream(r);

  /** Wycinek zrzutu (cover) w prostokącie — kolor, lekko podbity jak druk offsetowy. */
  const photoIn = (x, y, w, h, fx = 0.5, fy = 0.5, zoom = 1) => {
    const sw = photo.width / zoom, sh = photo.height / zoom;
    const k = Math.max(w / sw, h / sh), cw2 = w / k, ch2 = h / k;
    const sx = clamp(photo.width * fx - cw2 / 2, 0, photo.width - cw2), sy = clamp(photo.height * fy - ch2 / 2, 0, photo.height - ch2);
    g.save();
    g.filter = "saturate(1.18) contrast(1.06)";
    g.drawImage(photo, sx, sy, cw2, ch2, x, y, w, h);
    g.restore();
  };
  /** Zdjęcie grupy (tryb multi) w prostokącie: wycinek wokół grupy w proporcjach miejsca; bez zdjęcia — `fallback()`. */
  const shotIn = (shot, x, y, w, h, fallback) => {
    if (!shot) return fallback();
    shotRects.push({ i: shots.indexOf(shot), x, y, w, h });
    const s = focusCrop(shot.image.width, shot.image.height, shot.focus, w / h);
    g.save();
    g.filter = "saturate(1.18) contrast(1.06)";
    g.drawImage(shot.image, s.sx, s.sy, s.sw, s.sh, x, y, w, h);
    g.restore();
  };
  /** Prozą do lewej (łam współczesny: bez justowania); `start` — wytłuszczony dateline, `jump` — „ciąg dalszy” na końcu. */
  const rag = (x, y, w, yEnd, { size = 10.2 * u, lead = 13.4 * u, color = ink, start = "", jump = "", src = stream } = {}) => {
    let base = y + size, first = true;
    const end = jump ? yEnd - lead : yEnd;
    g.fillStyle = color;
    g.font = S(400, size); const space = width(" ");
    while (base <= end) {
      let cx = x, avail = w;
      if (first && start) {
        g.font = S(700, size);
        const lead0 = leadIn(start, x, base, w, space, lead);
        base += lead0.lines * lead; cx += lead0.sw; avail -= lead0.sw; g.font = S(400, size);
      }
      const ws = []; let tw = 0, paraEnd = false;
      for (;;) {
        const nx = src.peek(), ww = width(nx.w), add = (ws.length ? space : 0) + ww;
        if (ws.length && tw + add > avail) break;
        src.next(); ws.push(nx.w); tw += add;
        if (nx.end) { paraEnd = true; break; }
        if (tw >= avail) break;
      }
      say(ws.join(" "), cx, base);
      base += lead * (paraEnd ? 1.45 : 1); first = false;
    }
    if (jump) { g.font = S(700, size * 0.9); g.fillStyle = acc; say(jump, x, Math.min(base, yEnd)); g.fillStyle = color; g.font = S(400, size); }
    return base;
  };
  const block = (fitted, x, y, pitch, color = ink, asc = 0.82, align = "left", w = 0) => {
    g.font = fitted.font; g.fillStyle = color;
    fitted.lines.forEach((l, i) => say(l, align === "center" ? x + w / 2 : x, y + fitted.size * asc + i * fitted.size * pitch, fitted.sx, align));
    return y + fitted.size * asc + (fitted.lines.length - 1) * fitted.size * pitch;
  };
  /** Jak `block`, ale litery pogrubione obrysem tą samą farbą (`k` — grubość obrysu względem stopnia): krój „z drewna”. */
  const heavyBlock = (fitted, x, y, pitch, color, asc, k) => {
    g.font = fitted.font; g.fillStyle = color; g.strokeStyle = color; g.lineJoin = "round";
    fitted.lines.forEach((l, i) => {
      g.save(); g.translate(x, y + fitted.size * asc + i * fitted.size * pitch); g.scale(fitted.sx, 1);
      g.lineWidth = (fitted.size * k) / fitted.sx;
      g.strokeText(l, 0, 0); g.fillText(l, 0, 0); g.restore();
    });
    return y + fitted.size * asc + (fitted.lines.length - 1) * fitted.size * pitch;
  };

  /* ---- flaga: kolor akcentu, nazwa białym groteskiem, po prawej dwie zapowiedzi z numerem strony */
  let y = 32 * u;
  const bandH = 132 * u, teaseW = 182 * u, teaseGap = 10 * u, teasers = 2;
  g.fillStyle = acc; g.fillRect(m, y, cw, bandH);
  const mastW = cw - teasers * (teaseW + teaseGap) - 44 * u;
  // jeden wiersz, póki litery mają ≥ 50u; dłuższa nazwa — dwa wiersze mieszczące się w wysokości flagi
  const mFace = (s) => ({ font: S(700, s), sx: 0.92 });
  let mf = fit(T.masthead, { face: mFace, maxW: mastW, maxLines: 1, max: 96 * u, min: 50 * u });
  if (mf.truncated) mf = fit(T.masthead, { face: mFace, maxW: mastW, maxLines: 2, max: (bandH - 26 * u) / (0.72 + 0.94), min: 24 * u, balance: true });
  {
    const pitch = 0.94, hBlock = mf.size * (0.72 + (mf.lines.length - 1) * pitch);
    heavyBlock(mf, m + 22 * u, y + (bandH - hBlock) / 2 - 2 * u, pitch, "#ffffff", 0.72, 0.03);
  }
  for (let i = 0; i < teasers; i++) {
    const tx = m + cw - (teasers - i) * (teaseW + teaseGap) + teaseGap - 12 * u, ty = y + 12 * u, th = bandH - 24 * u;
    g.fillStyle = "rgba(255,255,255,0.14)"; g.fillRect(tx, ty, teaseW, th);
    const pwid = teaseW * 0.4;
    shotIn(slot?.[`teaser${i}`], tx + 6 * u, ty + 6 * u, pwid, th - 12 * u, () => photoIn(tx + 6 * u, ty + 6 * u, pwid, th - 12 * u, 0.2 + 0.6 * r(), 0.3 + 0.4 * r(), 2.4));
    const lx = tx + pwid + 14 * u, lw = teaseW - pwid - 22 * u;
    g.font = S(700, 8.6 * u); g.fillStyle = "rgba(255,255,255,0.82)"; say(`PAGE ${MODERN_PAGES[i]}`, lx, ty + 17 * u);
    const tf = fit(T.stories[i], { face: BOLD, maxW: lw, maxLines: 4, max: 13.5 * u, min: 8.6 * u });
    block(tf, lx, ty + 22 * u, 1.14, "#ffffff", 0.9);
  }
  y += bandH;
  // pasek: data po amerykańsku, wydanie i cena w dolarach
  g.fillStyle = "#1b1b1d"; g.fillRect(m, y, cw, 28 * u);
  g.font = S(600, 10.5 * u); g.fillStyle = "rgba(255,255,255,0.92)";
  say(upper(T.date), m + 18 * u, y + 18.5 * u);
  say("LATE EDITION  ·  $2.00", m + cw - 18 * u, y + 18.5 * u, 1, "right");
  y += 28 * u + 20 * u;

  /* ---- etykieta + nagłówek „z drewna” + lead */
  if (T.kicker) {
    const kt = upper(T.kicker);
    const kf = fit(kt, { face: BOLD, maxW: cw * 0.5, maxLines: 1, max: 13 * u, min: 9 * u });
    const kw = width(kf.lines[0]) + 20 * u;
    g.fillStyle = acc; g.fillRect(m, y, kw, 24 * u);
    g.fillStyle = "#ffffff"; say(kf.lines[0], m + 10 * u, y + 17 * u);
    g.font = S(600, 13 * u); g.fillStyle = acc; say("Developing story", m + kw + 12 * u, y + 17 * u);
    y += 34 * u;
  }
  const hlT = upper(T.headline);
  // tabloid: krótki nagłówek wypełnia całą szerokość jednym wierszem; dłuższy — do 3 wierszy w dawnym stopniu
  let hl = fit(hlT, { face: WOOD, maxW: cw - 6 * u, maxLines: 1, max: 160 * u, min: 118 * u });
  if (hl.truncated) hl = fit(hlT, { face: WOOD, maxW: cw - 4 * u, maxLines: 3, max: 118 * u, min: 38 * u });
  y = heavyBlock(hl, m - 2 * u, y, hl.lines.length > 1 ? 0.95 : 0.9, ink, 0.8, 0.035) + 18 * u;
  const dk = fit(T.deck, { face: (s) => ({ font: SE(400, s, T.deck), sx: 1 }), maxW: cw * 0.9, maxLines: 2, max: 18 * u, min: 12 * u });
  y = block(dk, m, y, 1.28, "#444444", 0.86) + dk.size * 0.9;

  /* ---- zdjęcie w kolorze na całą szerokość + belka podpisu (edytowalny podpis) */
  // tryb multi: wyższe zdjęcia kart (zdjęcia grup zamiast pasków wyciętych ze sceny), łam wyżej o tyle samo
  const cardImg = (slot ? 96 : 72) * u;
  const yCards = H - m - 180 * u - (cardImg - 72 * u);
  let pw = cw, ph = pw / aspect;
  const maxPh = Math.max(0.22 * W, Math.min(0.56 * W, yCards - 24 * u - 210 * u - y));
  if (ph > maxPh) { ph = maxPh; pw = ph * aspect; }
  const photoRect = { x: m + (cw - pw) / 2, y, w: pw, h: ph };
  if (pw < cw - 2 * u) {
    // węższe zdjęcie (wysoki ekran / wysoki nagłówek): pas na całą szerokość wypełniony rozmytą, przyciemnioną kopią
    g.save(); g.beginPath(); g.rect(m, y, cw, ph); g.clip();
    g.filter = `blur(${(14 * u).toFixed(1)}px) brightness(0.55) saturate(1.2)`;
    g.drawImage(photo, m - 20 * u, y - 20 * u - (cw * photo.height / photo.width - ph) / 2, cw + 40 * u, (cw + 40 * u) * photo.height / photo.width);
    g.restore();
  }
  photoIn(photoRect.x, y, pw, ph);
  {
    const cf = fit(T.caption, { face: (s) => ({ font: S(400, s), sx: 1 }), maxW: cw - 40 * u, maxLines: 2, max: 11.5 * u, min: 8.8 * u });
    const capH = 14 * u + cf.lines.length * cf.size * 1.3;
    g.fillStyle = "rgba(10,10,12,0.66)"; g.fillRect(m, y + ph - capH, cw, capH);
    g.fillStyle = acc; g.fillRect(m, y + ph - capH, 6 * u, capH);
    block(cf, m + 18 * u, y + ph - capH + 6 * u, 1.3, "#ffffff", 1.0);
  }
  y += ph + 20 * u;

  /* ---- łam: 3 szpalty tekstu (artykuł główny) + boczna kolumna z ramkami */
  const railW = 0.28 * cw, gap = 20 * u;
  const colsW = cw - railW - gap, colW = (colsW - 2 * gap) / 3;
  const dl = `${upper(T.place)} —`;
  g.font = S(700, 9 * u); g.fillStyle = acc; say("BY STAFF REPORTERS", m, y + 9 * u);
  for (let i = 0; i < 3; i++) rag(m + i * (colW + gap), i === 0 ? y + 16 * u : y, colW, yCards - 24 * u, { start: i === 0 ? dl : "", jump: i === 2 ? "Continued on Page A4" : "" });
  g.fillStyle = "rgba(0,0,0,0.12)";
  for (let i = 1; i < 3; i++) g.fillRect(m + i * (colW + gap) - gap / 2, y, 1 * u, yCards - 24 * u - y);
  // ramka 1 (jasny akcent): nagłówek 3 z listy + tekst
  const rx = m + cw - railW;
  let ry = y;
  const box1H = (yCards - 24 * u - y) * 0.52;
  g.fillStyle = rgba(acc, 0.1); g.fillRect(rx, ry, railW, box1H);
  g.fillStyle = acc; g.fillRect(rx, ry, railW, 5 * u);
  const bf = fit(T.stories[2], { face: BOLD, maxW: railW - 28 * u, maxLines: 4, max: 18 * u, min: 11 * u });
  const by = block(bf, rx + 14 * u, ry + 14 * u, 1.14, ink, 0.86);
  rag(rx + 14 * u, by + 8 * u, railW - 28 * u, ry + box1H - 12 * u, { size: 9.6 * u, lead: 12.6 * u, src: proseStream(r), jump: `Story, Page ${MODERN_PAGES[1] + 1}` });
  ry += box1H + 16 * u;
  // ramka 2 (żółta): spis działów ze stronami
  const box2H = yCards - 24 * u - ry;
  if (box2H > 60 * u) {
    g.fillStyle = "#ffd23f"; g.fillRect(rx, ry, railW, box2H);
    g.font = S(700, 20 * u); g.fillStyle = ink; say("INSIDE", rx + 14 * u, ry + 27 * u);
    const rowH = 15.5 * u, rows = Math.max(0, Math.min(MODERN_INSIDE.length, Math.floor((box2H - 40 * u) / rowH)));
    for (let i = 0; i < rows; i++) {
      const [name, page] = MODERN_INSIDE[i], yy = ry + 46 * u + i * rowH;
      g.font = S(600, 12 * u); say(name, rx + 14 * u, yy);
      g.font = S(700, 12 * u); say(page, rx + railW - 14 * u, yy, 1, "right");
      g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(rx + 14 * u, yy + 5 * u, railW - 28 * u, 0.8 * u); g.fillStyle = ink;
    }
  }

  /* ---- rząd kart u dołu: wycinek zrzutu + nagłówek 4–6 z listy + numer strony */
  g.fillStyle = ink; g.fillRect(m, yCards, cw, 3 * u);
  g.font = S(700, 12 * u); g.fillStyle = acc; say("MORE TOP STORIES", m, yCards + 22 * u);
  const cards = 3, cgap = 18 * u, cwid = (cw - cgap * (cards - 1)) / cards, cy = yCards + 34 * u, cimg = cardImg;
  for (let i = 0; i < cards; i++) {
    const cx = m + i * (cwid + cgap);
    shotIn(slot?.[`card${i}`], cx, cy, cwid, cimg, () => photoIn(cx, cy, cwid, cimg, 0.15 + 0.7 * r(), 0.2 + 0.6 * r(), 2 + r() * 1.5));
    const cf = fit(T.stories[3 + i], { face: BOLD, maxW: cwid, maxLines: 2, max: 14 * u, min: 9.5 * u });
    const yy = block(cf, cx, cy + cimg + 4 * u, 1.14, ink, 0.95);
    g.font = S(600, 9 * u); g.fillStyle = "#666666"; say(`Page ${MODERN_PAGES[2 + i]}`, cx, yy + 14 * u);
  }
  // stopka
  g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(m, H - m + 2 * u, cw, 1 * u);
  g.fillStyle = "#555555";
  {
    // prawy dolny róg zajmuje zagięty róg strony — stopka w jednym wierszu od lewej
    const foot = `© ${T.year} ${T.masthead}. All rights reserved.  ·  Printed in the U.S.A.`;
    const ff = fit(foot, { face: (s) => ({ font: S(400, s), sx: 1 }), maxW: cw * 0.8, maxLines: 1, max: 9 * u, min: 6 * u });
    say(ff.lines[0], m, H - m + 16 * u);
  }

  paperFinish(g, W, H, u, r, paper, lite, false);
  return { canvas: c, photoRect, H, shotRects };
}

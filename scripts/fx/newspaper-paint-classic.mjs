/* „Wirująca gazeta”: strona klasyczna (paintPage). Wydzielone z newspaper.mjs (C7), bez zmian kodu. */
import { clamp, newspaperText } from "./newspaper-config.mjs";
import { mulberry, CROSSHEADS, proseStream, inkFor, mk, covered, SERIF_FALLBACK, SANS_FALLBACK, upper, typesetter, halftone, paperFinish } from "./newspaper-page.mjs";
import { assignShots, cropCanvas } from "./newspaper-shots.mjs";

/* ================================================================ strona klasyczna (amerykański dziennik, lata 30.–40.) */
const CLASSIC_EARS = [
  { title: "WEATHER", lines: ["Fair and cooler tonight;", "Sunday partly cloudy,", "light westerly winds."] },
  { title: "HOME EDITION", lines: ["Complete Stock Market", "Closing Prices", "on Page 31"] },
];
const CLASSIC_TIDES = [["High water", "6:12 a.m.  6:41 p.m."], ["Low water", "12:20 a.m.  12:47 p.m."], ["Sun rises", "6:34 a.m."], ["Sun sets", "4:51 p.m."], ["Moon rises", "9:18 p.m."]];
const CLASSIC_INDEX = "INSIDE TODAY — Comics, Page 14 · Editorials, Page 10 · Financial, Page 28 · Radio, Page 22 · Sports, Page 18";

/**
 * Pierwsza strona dziennika. `W` — szerokość płótna (px), `photo` — zrzut widoku, `aspect` — proporcje zdjęcia (= ekranu).
 * `fonts` = {serif, sans, cond} (nazwy krojów załadowanych w dokumencie albo null → kroje systemowe).
 * Zwraca { canvas, photoRect, H } (photoRect w px płótna strony).
 */
export function paintPage({ W, photo, aspect, data, seed = 1, fonts = {}, lite = false, cssScale = 1, now = new Date(), shots = null }) {
  const r = mulberry(seed);
  // tryb multi: zdjęcia grup w miejscach „lower” (2 szpalty pod złożeniem) i „side” (1 szpalta nad artykułem bocznym)
  const slot = shots?.length ? assignShots(shots, "classic") : null;
  /** Gdzie na stronie stanęło każde zdjęcie grupy: [{i (indeks w `shots`), x, y, w, h}] w px płótna strony. */
  const shotRects = [];
  const T = newspaperText(data, now);
  const u = W / 1000, H = Math.round(W * 1.42);
  const c = mk(W, H), g = c.getContext("2d");
  const ink = inkFor(data.paper), spot = data.accent;
  const { width, say, fit, leadIn } = typesetter(g);
  /** Szeryf: Amiri, gdy ma wszystkie znaki tekstu, inaczej systemowy szeryf z polskimi znakami. */
  const SER = (w, s, txt = "", it = false) => `${it ? "italic " : ""}${w} ${s.toFixed(2)}px ${fonts.serif && covered(txt) ? `"${fonts.serif}", ` : ""}${SERIF_FALLBACK}`;
  /** Wąski grotesk nagłówków: Modesto Condensed, a bez niego (albo bez znaków) Signika ścieśniona do 80 %. */
  const COND = (s, txt = "") => (fonts.cond && covered(txt)
    ? { font: `700 ${s.toFixed(2)}px "${fonts.cond}", ${SANS_FALLBACK}`, sx: 1 }
    : { font: `700 ${s.toFixed(2)}px ${fonts.sans ? `"${fonts.sans}", ` : ""}${SANS_FALLBACK}`, sx: 0.8 });
  g.fillStyle = data.paper; g.fillRect(0, 0, W, H);
  g.fillStyle = ink; g.strokeStyle = ink; g.textBaseline = "alphabetic";
  const m = 48 * u, cw = W - 2 * m;
  const rule = (x, y, w, h) => g.fillRect(x, y, w, h);
  const stream = proseStream(r);
  let crossK = Math.floor(r() * CROSSHEADS.length);

  /**
   * Szpalta justowanej prozy od (x, y) do yEnd: `start` — dateline wytłuszczony na początku pierwszego wiersza, `jump` —
   * kursywą na końcu („Continued on Page 4”), `subs` — śródtytuły. Zwraca y ostatniej linii bazowej.
   */
  const column = (x, y, w, yEnd, { size = 10.2 * u, lead = 12.7 * u, start = "", jump = "", subs = true, src = stream, sentence = false } = {}) => {
    let base = y + size, para0 = !start, sinceSub = 0, first = true;
    const end = jump ? yEnd - lead : yEnd;
    g.font = SER(400, size); const space = width(" ");
    while (base <= end) {
      if (subs && !first && para0 && sinceSub > 12 && r() < 0.24 && base + lead * 2.4 < end) {
        const t = CROSSHEADS[crossK++ % CROSSHEADS.length];
        g.font = SER(700, size * 1.08, t); say(t, x + w / 2, base + lead * 0.5, 1, "center");
        g.font = SER(400, size); base += lead * 1.9; sinceSub = 0;
        continue;
      }
      let cx = x, avail = w;
      if (first && start) {
        g.font = SER(700, size, start);
        const lead0 = leadIn(start, x, base, w, space, lead);
        base += lead0.lines * lead; cx += lead0.sw; avail -= lead0.sw; g.font = SER(400, size);
      } else if (para0) { cx += size * 1.1; avail -= size * 1.1; }
      const ws = []; let tw = 0, paraEnd = false;
      for (;;) {
        const nx = src.peek(), ww = width(nx.w), add = (ws.length ? space : 0) + ww;
        if (ws.length && tw + add > avail) break;
        src.next(); ws.push(nx.w); tw += add;
        if (nx.end || (sentence && nx.sent)) { paraEnd = true; break; }
        if (tw >= avail) break;
      }
      const inner = tw - space * Math.max(0, ws.length - 1);
      let gap = !paraEnd && ws.length > 1 ? (avail - inner) / (ws.length - 1) : space;
      if (gap > space * 3.2) gap = space; // rzadki przypadek: dwa długie słowa — lepiej bez justowania niż „rzeka”
      for (const wd of ws) { say(wd, cx, base); cx += width(wd) + gap; }
      base += lead; sinceSub++; first = false; para0 = paraEnd;
      if (sentence && paraEnd) break; // krótka wiadomość: jedno pełne zdanie
    }
    if (jump) { g.font = SER(400, size * 0.92, jump, true); say(jump, x + w, Math.min(base, yEnd), 1, "right"); g.font = SER(400, size); }
    return base - lead;
  };
  /** Wiersze dopasowanego tekstu wyśrodkowane (albo od lewej) — zwraca y pod ostatnim wierszem. */
  const block = (fitted, x, y, w, pitch, align = "center", asc = 0.8) => {
    g.font = fitted.font;
    fitted.lines.forEach((l, i) => say(l, align === "center" ? x + w / 2 : x, y + fitted.size * asc + i * fitted.size * pitch, fitted.sx, align));
    return y + fitted.size * asc + (fitted.lines.length - 1) * fitted.size * pitch;
  };
  const dateline = (T.short ? `${upper(T.place)}, ${T.short} —` : `${upper(T.place)} —`);

  /* ---- uszy (ramki obok winiety): pogoda i wydanie — stały, prawdziwy tekst */
  const y0 = 30 * u, earW = 124 * u, earH = 84 * u;
  CLASSIC_EARS.forEach((ear, i) => {
    const x = i === 0 ? m : W - m - earW;
    // ucho: ramka z podwójną linią u góry (jak w prasie z epoki), tytuł groteskiem, treść szeryfem
    g.lineWidth = 1.2 * u; g.strokeRect(x, y0, earW, earH);
    rule(x, y0, earW, 3.2 * u);
    const f = COND(15 * u, ear.title); g.font = f.font; say(ear.title, x + earW / 2, y0 + 22 * u, f.sx, "center");
    rule(x + earW / 2 - 16 * u, y0 + 28 * u, 32 * u, 0.8 * u);
    g.font = SER(400, 9.4 * u);
    ear.lines.forEach((l, k) => say(l, x + earW / 2, y0 + 44 * u + k * 11.6 * u, 1, "center"));
  });

  /* ---- winieta (nazwa gazety) między uszami: duża, pogrubiona farbą (obrys), „The” małym stopniem przy pierwszym słowie.
     Rozmiar dobierany do szerokości (nazwa ma rządzić stroną jak w prawdziwym dzienniku); dłuższa nazwa — dwa wiersze. */
  const npX = m + earW + 14 * u, npW = cw - 2 * (earW + 14 * u);
  const npFont = (s, txt) => SER(700, s, txt);
  /** Nazwa pogrubiona obrysem tą samą farbą (Amiri Bold jest za lekki na winietę). */
  const heavy = (t, x, y, s, align = "left") => {
    g.textAlign = align; g.lineJoin = "round"; g.lineWidth = s * 0.034;
    g.strokeText(t, x, y); g.fillText(t, x, y); g.textAlign = "left";
  };
  const capOf = (font) => { g.font = font; const mt = g.measureText("H"); return mt.actualBoundingBoxAscent || 0; };
  const artM = /^(the)\s+(\S.*)$/i.exec(T.masthead);
  const art = artM ? artM[1] : "", main = artM ? artM[2] : T.masthead;
  let npBottom;
  {
    // jeden wiersz: największy rozmiar, przy którym „The” + nazwa mieszczą się w szerokości
    const ART = 0.34, GAP = 0.08;
    // szerokość rośnie liniowo ze stopniem: jeden pomiar przy 100u wystarcza do wyznaczenia stopnia
    const ref = 100 * u;
    g.font = npFont(ref, main); const mw0 = width(main) + ref * 0.034;
    g.font = npFont(ref * ART, art); const aw0 = art ? width(art) + ref * GAP : 0;
    const s = Math.max(52 * u, Math.min(132 * u, (npW / (mw0 + aw0)) * ref * 0.995));
    const mainW = (mw0 * s) / ref, artW = (aw0 * s) / ref;
    if (mainW + artW <= npW) {
      const cap = capOf(npFont(s, main)) || s * 0.62;
      const base = y0 + (earH + cap) / 2 + 1 * u;
      const x0 = npX + (npW - mainW - artW) / 2;
      if (art) {
        // „The”: mały stopień, wyrównany do górnej linii wersalików nazwy
        const af = npFont(s * ART, art), acap = capOf(af) || s * ART * 0.62;
        g.font = af; heavy(art, x0, base - cap + acap, s * ART * 0.7);
      }
      g.font = npFont(s, main); heavy(main, x0 + artW, base, s);
      npBottom = base + s * 0.24;
    } else {
      // za długa na jeden wiersz: dwa wiersze, blok nie wyższy niż uszy
      const np = fit(T.masthead, { face: (z) => ({ font: npFont(z, T.masthead), sx: 1 }), maxW: npW, maxLines: 2, max: (earH + 10 * u) / (0.66 + 0.96), min: 22 * u, balance: true });
      const pitch = 0.96, cap = np.size * 0.66, hBlock = cap + (np.lines.length - 1) * np.size * pitch;
      const top = y0 + (earH - hBlock) / 2;
      g.font = np.font;
      np.lines.forEach((l, i) => heavy(l, W / 2, top + cap + i * np.size * pitch, np.size, "center"));
      npBottom = top + hBlock + np.size * 0.22;
    }
  }
  const sloganY = Math.max(y0 + earH + 14 * u, npBottom + 8 * u);
  g.font = SER(400, 8.6 * u);
  {
    // linia hasła między krótkimi liniami (ornament z epoki zamiast samego tekstu)
    const sl = "AN INDEPENDENT NEWSPAPER  ·  ESTABLISHED 1871", sw0 = width(sl);
    say(sl, W / 2, sloganY, 1, "center");
    const ry = sloganY - 3 * u;
    rule(W / 2 - sw0 / 2 - 64 * u, ry, 52 * u, 0.8 * u); rule(W / 2 + sw0 / 2 + 12 * u, ry, 52 * u, 0.8 * u);
  }
  let y = sloganY + 8 * u;
  rule(m, y, cw, 1.3 * u); y += 4.2 * u; rule(m, y, cw, 4 * u); y += 6 * u;
  // linia numeru: tom i numer, miejsce i data, cena w centach
  {
    const fol = upper(`${T.place}, ${T.date}`), bl = y + 13 * u;
    g.font = SER(400, 10.5 * u); say("VOL. LXXII — No. 214", m, bl);
    say("THREE CENTS", W - m, bl, 1, "right");
    const f = fit(fol, { face: (s) => ({ font: SER(400, s, fol), sx: 1 }), maxW: cw - 2 * 150 * u, maxLines: 1, max: 10.5 * u, min: 7 * u });
    say(f.lines[0], W / 2, bl, 1, "center");
  }
  y += 19 * u; rule(m, y, cw, 1.3 * u); y += 12 * u;

  /* ---- baner (EXTRA) farbą dodatkową, z liniami po bokach */
  if (T.kicker) {
    const kt = upper(T.kicker);
    const k = fit(kt, { face: (s) => COND(s, kt), maxW: cw * 0.6, maxLines: 1, max: 38 * u, min: 16 * u });
    g.fillStyle = spot;
    const kw = width(k.lines[0]) * k.sx, base = y + k.size * 0.82;
    say(k.lines[0], W / 2, base, k.sx, "center");
    const mid = base - k.size * 0.36, gap = 18 * u;
    rule(m, mid - 1.5 * u, (cw - kw) / 2 - gap, 3 * u); rule(W / 2 + kw / 2 + gap, mid - 1.5 * u, (cw - kw) / 2 - gap, 3 * u);
    g.fillStyle = ink;
    y = base + 12 * u;
  }

  /* ---- nagłówek główny: wąski grotesk wersalikami na całą szerokość, 1–2 wiersze */
  const hlT = upper(T.headline);
  // krótki nagłówek („WAR!”) jednym wierszem w stopniu wydania nadzwyczajnego; dłuższy — dwa wiersze jak dotąd
  let hl = fit(hlT, { face: (s) => COND(s, hlT), maxW: cw, maxLines: 1, max: 150 * u, min: 97 * u });
  if (hl.truncated) hl = fit(hlT, { face: (s) => COND(s, hlT), maxW: cw, maxLines: 2, max: 96 * u, min: 34 * u, balance: true });
  y = block(hl, m, y, cw, 0.98, "center", 0.8) + hl.size * 0.24;

  /* ---- podtytuł (deck): szeryf półgruby, wyśrodkowany, nad nim krótka linia */
  rule(W / 2 - 60 * u, y + 2 * u, 120 * u, 1 * u);
  const dk = fit(T.deck, { face: (s) => ({ font: SER(700, s, T.deck), sx: 1 }), maxW: cw * 0.86, maxLines: 3, max: 21 * u, min: 13 * u, balance: true });
  y = block(dk, m, y + 8 * u, cw, 1.2, "center", 0.86) + dk.size * 0.5;
  rule(m, y, cw, 1.3 * u); y += 14 * u;

  /* ---- łam: 5 szpalt; zdjęcie na 4 szpalty (wyśrodkowane, gdy węższe), w 5. artykuł boczny */
  const cols = 5, gap = 18 * u, colW = (cw - gap * (cols - 1)) / cols;
  const colX = (i) => m + i * (colW + gap);
  const lead = 12.7 * u;
  const yLowerMax = Math.round(H * 0.79);
  const capFit = fit(T.caption, { face: (s) => ({ font: SER(700, s, T.caption, true), sx: 1 }), maxW: 4 * colW + 3 * gap, maxLines: 2, max: 11.2 * u, min: 8.6 * u });
  const capH = 12 * u + capFit.lines.length * capFit.size * 1.25;
  const span4 = 4 * colW + 3 * gap;
  let pw = span4, ph = pw / aspect;
  // zdjęcie nie może zjeść szpalt pod sobą (≥ 5 wierszy tekstu nad dolnym artykułem)
  const maxPh = Math.max(0.2 * W, Math.min(0.42 * W, yLowerMax - 14 * u - 5 * lead - capH - y));
  if (ph > maxPh) { ph = maxPh; pw = ph * aspect; }
  const photoRect = { x: m + (span4 - pw) / 2, y, w: pw, h: ph };
  halftone(g, photo, photoRect, (lite ? 3.3 : 2.7) * cssScale, ink, data.paper);
  g.lineWidth = 1 * u; g.strokeRect(photoRect.x, y, pw, ph);
  const bodyTop = y;
  // podpis pod zdjęciem (edytowalny) + „STAFF PHOTO” do prawej
  g.font = SER(400, 7.6 * u); say("STAFF PHOTO", photoRect.x + pw, y + ph + 9.5 * u, 1, "right");
  let yc = block(capFit, photoRect.x, y + ph + 10 * u, pw, 1.25, "left", 0.9) + 11 * u;
  const yLower = clamp(Math.round(yc + 8 * lead + 14 * u), Math.round(H * 0.70), yLowerMax);

  // 5. szpalta: artykuł boczny (nagłówek 1 z listy)
  const k5 = colX(4);
  let sideTop = bodyTop - 2 * u;
  if (slot?.side) {
    // jednoszpaltowe zdjęcie nad artykułem bocznym (jak „cut” w prasie z epoki) + krótki podpis kursywą
    const ch = Math.round(colW * 1.22), cr = { x: k5, y: bodyTop, w: colW, h: ch };
    shotRects.push({ i: shots.indexOf(slot.side), ...cr });
    halftone(g, cropCanvas(slot.side.image, slot.side.focus, colW / ch), cr, (lite ? 3.3 : 2.7) * cssScale, ink, data.paper);
    g.lineWidth = 0.8 * u; g.strokeRect(cr.x, cr.y, cr.w, cr.h);
    const cap = fit("Another view of the scene.", { face: (s) => ({ font: SER(400, s, "", true), sx: 1 }), maxW: colW, maxLines: 2, max: 8.4 * u, min: 7 * u });
    sideTop = block(cap, k5, cr.y + ch + 3 * u, colW, 1.2, "left", 0.9) + 12 * u;
  }
  const s1 = upper(T.stories[0]);
  const sh = fit(s1, { face: (s) => COND(s, s1), maxW: colW, maxLines: 4, max: 23 * u, min: 13 * u, balance: true });
  let y5 = block(sh, k5, sideTop, colW, 1.02, "center", 0.8) + 9 * u;
  rule(k5 + colW * 0.3, y5, colW * 0.4, 1 * u); y5 += 6 * u;
  const side = proseStream(r);
  column(k5, y5, colW, yLower - 14 * u, { start: dateline, jump: "Continued on Page 4, Column 2", src: side });
  // szpalty 1–4 pod zdjęciem: artykuł główny ciągnie się przez szpalty (bylina, dateline, „ciąg dalszy”)
  g.font = SER(700, 8.4 * u); say("BY A STAFF CORRESPONDENT", colX(0) + colW / 2, yc + 8 * u, 1, "center");
  for (let i = 0; i < 4; i++) {
    const top = i === 0 ? yc + 14 * u : yc;
    column(colX(i), top, colW, yLower - 14 * u, { start: i === 0 ? dateline : "", jump: i === 3 ? "Continued on Page 2, Column 3" : "" });
  }
  // linie między szpaltami
  g.globalAlpha = 0.55;
  for (let i = 1; i < cols; i++) {
    const x = colX(i) - gap / 2 - 0.35 * u, top = i === 4 ? bodyTop : yc - 4 * u;
    rule(x, top, 0.7 * u, (yLower - 10 * u) - top);
  }
  g.globalAlpha = 1;

  /* ---- pod złożeniem: drugi artykuł (szpalty 1–3) + ramka „In Brief” (szpalty 4–5) */
  rule(m, yLower, cw, 1.3 * u); rule(m, yLower + 4 * u, cw, 1.3 * u);
  const yFoot = H - m - 6 * u;
  const w3 = 3 * colW + 2 * gap;
  const s2 = upper(T.stories[1]);
  const lh = fit(s2, { face: (s) => COND(s, s2), maxW: w3, maxLines: 2, max: 36 * u, min: 16 * u, balance: true });
  let yl = block(lh, m, yLower + 12 * u, w3, 1.0, "center", 0.8) + 8 * u;
  rule(m + w3 / 2 - 40 * u, yl, 80 * u, 1 * u); yl += 6 * u;
  const lower = proseStream(r);
  // jednoszpaltowa „winietka” (zbliżenie fragmentu zdjęcia w rastrze) — przełamuje szarość łamu jak w prasie z epoki
  let yl0 = yl, span = 1;
  const w2 = 2 * colW + gap, h2 = Math.round(w2 * 0.62);
  if (slot?.lower && yFoot - 18 * u - yl > h2 + 26 * u + 4 * lead) {
    // tryb multi: zdjęcie grupy na dwie szpalty pod złożeniem (proza obu szpalt zaczyna się pod podpisem)
    const cr = { x: colX(0), y: yl + 2 * u, w: w2, h: h2 };
    shotRects.push({ i: shots.indexOf(slot.lower), ...cr });
    halftone(g, cropCanvas(slot.lower.image, slot.lower.focus, w2 / h2), cr, (lite ? 3.3 : 2.7) * cssScale, ink, data.paper);
    g.lineWidth = 0.8 * u; g.strokeRect(cr.x, cr.y, cr.w, cr.h);
    g.font = SER(400, 7.6 * u); say("STAFF PHOTO", cr.x + w2, cr.y + h2 + 9.5 * u, 1, "right");
    g.font = SER(400, 8.4 * u, "", true);
    say("Scene of the disturbance.", cr.x, cr.y + h2 + 11 * u);
    yl0 = cr.y + h2 + 18 * u; span = 2;
  } else if (yFoot - 18 * u - yl > colW * 1.05) {
    const ch = Math.round(colW * 0.62), zoom = 2.4;
    let cut;
    if (slot?.lower) cut = cropCanvas(slot.lower.image, slot.lower.focus, colW / ch); // za mało miejsca na 2 szpalty
    else {
      const pc = mk(photo.width / zoom, photo.height / zoom);
      const fx = 0.25 + 0.5 * r(), fy = 0.3 + 0.4 * r();
      pc.getContext("2d").drawImage(photo, -(photo.width - pc.width) * fx, -(photo.height - pc.height) * fy);
      // kadr komórki: środek wycinka w proporcjach winietki
      cut = mk(Math.min(pc.width, pc.height * (colW / ch)), Math.min(pc.height, pc.width * (ch / colW)));
      cut.getContext("2d").drawImage(pc, -(pc.width - cut.width) / 2, -(pc.height - cut.height) / 2);
    }
    const cr = { x: colX(0), y: yl + 2 * u, w: colW, h: ch };
    if (slot?.lower) shotRects.push({ i: shots.indexOf(slot.lower), ...cr });
    halftone(g, cut, cr, (lite ? 3.3 : 2.7) * cssScale, ink, data.paper);
    g.lineWidth = 0.8 * u; g.strokeRect(cr.x, cr.y, cr.w, cr.h);
    g.font = SER(400, 8.4 * u, "", true);
    say("Scene of the disturbance.", cr.x, cr.y + ch + 11 * u);
    yl0 = cr.y + ch + 18 * u;
  }
  for (let i = 0; i < 3; i++) column(colX(i), i < span ? yl0 : yl, colW, yFoot - 18 * u, { start: i === 0 ? dateline : "", subs: false, src: lower, jump: i === 2 ? "Continued on Page 6, Column 1" : "" });
  g.globalAlpha = 0.55;
  for (let i = 1; i < 3; i++) { const top = i < span ? yl0 : yl; rule(colX(i) - gap / 2 - 0.35 * u, top - 2 * u, 0.7 * u, yFoot - 20 * u - top); }
  g.globalAlpha = 1;
  // ramka: podwójna linia, „IN BRIEF”, krótkie wiadomości z nagłówkami 3–6 z listy
  const ax = colX(3), aw = 2 * colW + gap, ay = yLower + 14 * u, ah = yFoot - 18 * u - ay;
  g.lineWidth = 2.4 * u; g.strokeRect(ax, ay, aw, ah);
  g.lineWidth = 0.8 * u; g.strokeRect(ax + 6 * u, ay + 6 * u, aw - 12 * u, ah - 12 * u);
  {
    const f = COND(26 * u, "IN BRIEF"); g.font = f.font; say("IN BRIEF", ax + aw / 2, ay + 36 * u, f.sx, "center");
    rule(ax + aw / 2 - 30 * u, ay + 45 * u, 60 * u, 1 * u);
    const ix = ax + 18 * u, iw = aw - 36 * u, bottom = ay + ah - 14 * u;
    let iy = ay + 56 * u;
    const brief = proseStream(r);
    for (let i = 2; i < 6; i++) {
      const t = T.stories[i];
      const bh = fit(t, { face: (s) => ({ font: SER(700, s, t), sx: 1 }), maxW: iw, maxLines: 2, max: 12.4 * u, min: 9.5 * u });
      const need = bh.lines.length * bh.size * 1.15 + 2 * 11.4 * u + 8 * u;
      if (iy + need > bottom) break;
      iy = block(bh, ix, iy, iw, 1.15, "left", 0.86) + 4 * u;
      iy = column(ix, iy, iw, Math.min(bottom, iy + 2.2 * 11.4 * u), { size: 9.2 * u, lead: 11.4 * u, subs: false, src: brief, sentence: true }) + 10 * u;
      brief.breakPara();
    }
    // wolne miejsce u dołu ramki: tabelka pływów i słońca (drobny druk z kropkowanymi prowadnicami, jak w dziennikach z epoki)
    const rows = CLASSIC_TIDES.slice(0, Math.floor((bottom - iy - 34 * u) / (12.4 * u)));
    if (rows.length >= 2) {
      let ty = bottom - rows.length * 12.4 * u - 20 * u;
      rule(ix, ty, iw, 0.8 * u);
      const f = COND(13 * u, "TIDES AND SUN"); g.font = f.font; say("TIDES AND SUN", ix + iw / 2, ty + 15 * u, f.sx, "center");
      ty += 15 * u;
      g.font = SER(400, 9.2 * u);
      const dot = width(". ");
      for (const [k, v] of rows) {
        ty += 12.4 * u;
        say(k, ix, ty); say(v, ix + iw, ty, 1, "right");
        const x0 = ix + width(k) + 4 * u, x1 = ix + iw - width(v) - 4 * u;
        for (let x = x0; x + dot <= x1; x += dot) say(".", x, ty);
      }
    }
  }
  // stopka: indeks wydania
  rule(m, yFoot - 6 * u, cw, 1 * u);
  {
    const f = fit(CLASSIC_INDEX, { face: (s) => ({ font: SER(400, s), sx: 1 }), maxW: cw, maxLines: 1, max: 9 * u, min: 6 * u });
    say(f.lines[0], W / 2, yFoot + 6 * u, 1, "center");
  }

  paperFinish(g, W, H, u, r, data.paper, lite);
  return { canvas: c, photoRect, H, shotRects };
}

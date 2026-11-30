/* Pasek wiadomości: trzy wyglądy (broadcast, wire, signal). Wydzielone z ticker.mjs (C7), bez zmian kodu. */
import { readHoldMs, typeCps, typedHoldMs, EASE_OUT, EASE_IN, EASE_STAMP, SHUT, OPEN, settle, mk, enter, leave, dropAfter } from "./ticker-motion.mjs";

/* ================================================================ wyglądy
   Każdy wygląd: build (DOM: ustawia bar.brand/channel/liveTag/strap/strapIn/hlMask/headline/line/slot), entry, strapIn,
   frame (element jednej wiadomości), swap (animacje zmiany wiadomości → tablica animacji), headlineSwap, segment (przesuw),
   exit (animacje zejścia → tablica). Opcjonalnie dwell (własny czas trwania wiadomości — dalekopis pisze). */

/** Wspólne elementy kanału: nazwa i znacznik „na żywo” (kropka + tekst). */
function brandParts(b, liveCls = "srn-live") {
  b.channel = mk("span", "srn-channel");
  b.liveTag = mk("span", liveCls);
  b.liveTag.append(mk("i", "srn-dot"), mk("span", "srn-live-text", b.strings.live));
}
function headlineParts(b) {
  b.strap = mk("div", "srn-strap");
  b.strapIn = mk("div", "srn-strap-in");
  b.hlMask = mk("div", "srn-hl-mask");
  b.headline = mk("p", "srn-headline");
  b.hlMask.append(b.headline);
  b.strapIn.append(b.hlMask);
  b.strap.append(b.strapIn);
}
/** Stary tytuł jako duch nad nowym (do animacji zmiany tytułu). */
function headlineGhost(b, text) {
  // najwyżej jeden duch naraz: szybkie zmiany tytułu (albo karta w tle) nie zostawiają stosu starych tytułów
  for (const old of b.hlMask.querySelectorAll(".srn-headline-ghost")) old.remove();
  const g = mk("p", "srn-headline srn-headline-ghost", text);
  g.setAttribute("aria-hidden", "true");
  b.hlMask.append(g);
  return g;
}

/* ---------------------------------------------------------------- broadcast (telewizja) */
const BROADCAST = {
  build(b) {
    b.shadow = mk("div", "srn-shadow");
    b.pack = mk("div", "srn-pack");
    b.brand = mk("div", "srn-brand");
    brandParts(b);
    b.sheen = mk("i", "srn-sheen");
    b.brand.append(b.channel, b.liveTag, b.sheen);
    headlineParts(b);
    b.line = mk("div", "srn-line");
    b.slot = mk("div", "srn-slot");
    b.line.append(b.slot);
    b._stopButton(b.line);
    b.pack.append(b.brand, b.strap, b.line);
    b.el.append(b.shadow, b.pack);
  },
  entry(b) {
    const hasBrand = !b.el.classList.contains("srn-no-brand");
    const b0 = hasBrand ? 170 : 0; // pasek wyciąga się z bloku kanału, gdy blok jest
    if (hasBrand) {
      enter(b.brand, [{ clipPath: SHUT }, { clipPath: OPEN }], { duration: 400, easing: EASE_OUT });
      enter(b.channel, [{ opacity: 0, transform: "translateY(0.45em)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 210, easing: EASE_OUT });
      enter(b.liveTag, [{ opacity: 0, transform: "translateY(0.45em)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 290, easing: EASE_OUT });
      if (!b.lite) enter(b.sheen, [{ transform: "translateX(-130%) skewX(-18deg)", opacity: 1 }, { transform: "translateX(260%) skewX(-18deg)", opacity: 1 }], { duration: 760, delay: 330, easing: "cubic-bezier(0.45, 0, 0.2, 1)" });
    }
    enter(b.line, [{ clipPath: SHUT }, { clipPath: OPEN }], { duration: 620, delay: b0, easing: EASE_OUT });
    enter(b.shadow, [{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: b0, easing: "ease-out" });
    if (b.data.headline) BROADCAST.strapIn(b, b0 + 260);
  },
  strapIn(b, delay = 0) {
    enter(b.strapIn, [{ transform: "translateY(101%)" }, { transform: "none" }], { duration: 480, delay, easing: EASE_OUT });
    enter(b.headline, [{ transform: "translateY(115%)" }, { transform: "none" }], { duration: 460, delay: delay + 110, easing: EASE_OUT });
  },
  frame(b, item) {
    const f = mk("div", "srn-frame");
    if (item.label) { const c = mk("span", "srn-chip"); c.append(mk("span", "srn-chip-text", item.label)); f.append(c); }
    const vp = mk("span", "srn-viewport");
    vp.append(mk("span", "srn-text", item.text));
    f.append(vp);
    return f;
  },
  /** Klapka: stara odjeżdża w górę, nowa wjeżdża od dołu; etykieta wycina się z lewej. */
  swap(b, old, frame) {
    const a = [];
    if (old) a.push(leave(old, [{ transform: "none", opacity: 1 }, { transform: "translateY(-100%)", opacity: 0.25 }], { duration: 280, easing: EASE_IN }));
    if (frame) {
      const d = old ? 120 : 0;
      a.push(enter(frame, [{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 480, delay: d, easing: EASE_OUT }));
      const chip = frame.querySelector(".srn-chip");
      if (chip) {
        a.push(enter(chip, [{ clipPath: SHUT }, { clipPath: OPEN }], { duration: 380, delay: d + 140, easing: EASE_OUT }));
        a.push(enter(chip.firstChild, [{ opacity: 0, transform: "translateY(55%)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: d + 240, easing: EASE_OUT }));
      }
      a.push(enter(frame.querySelector(".srn-text"), [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: d + 60, easing: "ease-out" }));
    }
    return a;
  },
  headlineSwap(b, oldText) {
    // stary tytuł odjeżdża w górę, nowy wjeżdża od dołu (jak zmiana pozycji na pasku)
    const ghost = headlineGhost(b, oldText);
    dropAfter(ghost, leave(ghost, [{ transform: "none" }, { transform: "translateY(-115%)" }], { duration: 260, easing: EASE_IN }));
    enter(b.headline, [{ transform: "translateY(115%)" }, { transform: "none" }], { duration: 460, delay: 90, easing: EASE_OUT });
  },
  segment(b, item) {
    const s = mk("span", "srn-seg");
    if (item.label) s.append(mk("b", "srn-seg-label", item.label));
    s.append(mk("span", "srn-seg-text", item.text), mk("i", "srn-sep"));
    return s;
  },
  exit(b) {
    const done = [];
    const content = b._frame ?? b._track;
    if (content) done.push(leave(content, [{ transform: "none", opacity: 1 }, { transform: "translateY(100%)", opacity: 0.3 }], { duration: 220, easing: EASE_IN }));
    if (b.data.headline) {
      done.push(leave(b.headline, [{ transform: "none" }, { transform: "translateY(115%)" }], { duration: 200, delay: 40, easing: EASE_IN }));
      done.push(leave(b.strapIn, [{ transform: "none" }, { transform: "translateY(101%)" }], { duration: 260, delay: 120, easing: EASE_IN }));
    }
    done.push(leave(b.line, [{ clipPath: OPEN }, { clipPath: SHUT }], { duration: 340, delay: 230, easing: EASE_IN }));
    done.push(leave(b.shadow, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 300, easing: "ease-in" }));
    if (!b.el.classList.contains("srn-no-brand")) {
      done.push(leave(b.channel, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, delay: 400, easing: "ease-in" }));
      done.push(leave(b.liveTag, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, delay: 400, easing: "ease-in" }));
      done.push(leave(b.brand, [{ clipPath: OPEN }, { clipPath: SHUT }], { duration: 280, delay: 450, easing: EASE_IN }));
    }
    return done;
  },
};

/* ---------------------------------------------------------------- wire (dalekopis) */
/**
 * Prawe krawędzie (px, względem początku tekstu) po 0…n znakach treści `lab` + `tx` (jeden odczyt układu, potem same
 * prostokąty zakresów). Element [k] = szerokość pierwszych k znaków (jednostki UTF-16 — jak slice przy pisaniu).
 */
function typedEnds(lab, tx) {
  const nodes = [lab.firstChild, tx.firstChild].filter((n) => n?.nodeType === 3 && n.length);
  const total = nodes.reduce((a, n) => a + n.length, 0), ends = new Float32Array(total + 1);
  if (!total) return ends;
  const r = document.createRange();
  r.setStart(nodes[0], 0); r.setEnd(nodes[0], 0);
  const x0 = r.getBoundingClientRect().left;
  let k = 0;
  for (const n of nodes) {
    for (let i = 0; i < n.length; i++) {
      r.setStart(n, i); r.setEnd(n, i + 1);
      const right = r.getBoundingClientRect().right - x0;
      k++;
      ends[k] = Math.max(ends[k - 1], right);
    }
  }
  return ends;
}
const WIRE = {
  build(b) {
    b.pack = mk("div", "srn-pack");
    headlineParts(b);                       // przyklejony pasek gazety nad taśmą
    b.line = mk("div", "srn-line");         // taśma
    b.brand = mk("div", "srn-brand");       // pieczątki na początku taśmy
    brandParts(b);
    b.brand.append(b.channel, b.liveTag);
    b.slot = mk("div", "srn-slot");
    b.line.append(b.brand, b.slot);
    b._stopButton(b.line);
    b.pack.append(b.strap, b.line);
    b.el.append(b.pack);
  },
  entry(b) {
    // taśma wysuwa się z lewej (jak wyciągana z dalekopisu), potem uderzają pieczątki, na końcu spada pasek z tytułem
    enter(b.line, [{ transform: "translateX(-104%)" }, { transform: "none" }], { duration: 720, easing: EASE_OUT });
    WIRE.stamp(b.channel, 470);
    WIRE.stamp(b.liveTag, 590);
    if (b.data.headline) WIRE.strapIn(b, 700);
  },
  /** Odcisk pieczątki: z góry, większy i przezroczysty → twardo na papier (obrót zostaje w CSS: właściwość `rotate`). */
  stamp(el, delay) {
    if (!el || el.hidden) return;
    enter(el, [{ opacity: 0, transform: "scale(1.85)" }, { opacity: 1, transform: "scale(0.97)", offset: 0.82 }, { opacity: 1, transform: "none" }], { duration: 230, delay, easing: EASE_STAMP });
  },
  strapIn(b, delay = 0) {
    enter(b.strapIn, [{ opacity: 0, transform: "translateY(-70%) scale(1.04)" }, { opacity: 1, transform: "none" }], { duration: 360, delay, easing: EASE_OUT });
  },
  frame(b, item) {
    const f = mk("div", "srn-frame");
    const vp = mk("span", "srn-viewport");
    const type = mk("span", "srn-type");
    type.setAttribute("aria-hidden", "true");
    const lab = mk("span", "srn-type-label"), tx = mk("span", "srn-text"), caret = mk("i", "srn-caret");
    type.append(lab, tx, caret);
    vp.append(type);
    // czytnik ekranu dostaje całą wiadomość od razu (pisanie znak po znaku byłoby czytane w kółko)
    f.append(vp, mk("span", "srn-sr", item.label ? `${item.label}: ${item.text}` : item.text));
    if (b.reduced) { lab.textContent = WIRE.labelText(item); tx.textContent = item.text; }
    return f;
  },
  labelText: (item) => (item.label ? `${item.label} — ` : ""),
  /** Taśma przesuwa się w lewo (stary tekst odjeżdża), nowy pisze się od początku. */
  swap(b, old, frame) {
    const a = [];
    if (old) a.push(leave(old, [{ transform: "none", opacity: 1 }, { transform: "translateX(-38%)", opacity: 0 }], { duration: 300, easing: EASE_IN }));
    if (frame) a.push(enter(frame, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: old ? 220 : 0, easing: "linear" }));
    return a;
  },
  /** Pisanie maszynowe: etykieta (czerwona część taśmy barwiącej), potem treść; karetka trzyma się w polu widzenia. */
  async dwell(b, item, gen) {
    const frame = b._frame;
    const sp = b.data.speed;
    if (!frame) return;
    if (b.reduced) return b._sleep(readHoldMs(item.text.length + item.label.length * 0.5, sp));
    const vp = frame.querySelector(".srn-viewport"), type = frame.querySelector(".srn-type");
    const lab = type.querySelector(".srn-type-label"), tx = type.querySelector(".srn-text");
    const head = WIRE.labelText(item), full = head + item.text, split = head.length;
    const cps = typeCps(sp), t0 = performance.now();
    let k = 0;
    frame.classList.add("srn-typing");
    // jeden pomiar na wiadomość (zamiast wymuszonego układu strony co znak): szerokość taśmy z całym tekstem i prawe
    // krawędzie kolejnych znaków → szerokość taśmy po k znakach = pełna − (krawędź ostatniego − krawędź k-tego)
    lab.textContent = head; tx.textContent = item.text;
    const ends = typedEnds(lab, tx), fullW = type.scrollWidth, room = vp.clientWidth - b._u * 1.4;
    lab.textContent = ""; tx.textContent = "";
    const endAll = ends[ends.length - 1];
    const advance = () => {
      const over = fullW - (endAll - ends[Math.min(k, ends.length - 1)]) - room;
      type.style.transform = over > 0 ? `translateX(${-over}px)` : "";
    };
    while (k < full.length) {
      if (!b._alive(gen) || b._frame !== frame) return;
      const want = Math.min(full.length, Math.floor(((performance.now() - t0) / 1000) * cps) + 1);
      if (want !== k) {
        k = want;
        lab.textContent = full.slice(0, Math.min(k, split));
        tx.textContent = k > split ? full.slice(split, k) : "";
        advance();
      }
      await b._sleep(28);
    }
    frame.classList.remove("srn-typing");
    await b._sleep(typedHoldMs(item.text.length, sp));
  },
  headlineSwap(b, oldText) {
    // stary pasek z tytułem odkleja się i odpada, nowy spada na jego miejsce
    for (const old of b.strap.querySelectorAll(".srn-strap-ghost")) old.remove();
    const ghost = b.strapIn.cloneNode(true);
    ghost.classList.add("srn-strap-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.querySelector(".srn-headline").textContent = oldText;
    b.strap.append(ghost);
    dropAfter(ghost, leave(ghost, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-55%) rotate(-5deg)" }], { duration: 260, easing: EASE_IN }));
    WIRE.strapIn(b, 140);
  },
  segment(b, item) {
    const s = mk("span", "srn-seg");
    if (item.label) s.append(mk("b", "srn-seg-label", WIRE.labelText(item)));
    s.append(mk("span", "srn-seg-text", item.text), mk("i", "srn-sep"));
    return s;
  },
  exit(b) {
    const done = [];
    const content = b._frame ?? b._track;
    if (content) done.push(leave(content, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: "ease-in" }));
    if (b.data.headline) done.push(leave(b.strapIn, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-60%) rotate(-6deg)" }], { duration: 280, delay: 40, easing: EASE_IN }));
    done.push(leave(b.line, [{ transform: "none" }, { transform: "translateX(-104%)" }], { duration: 420, delay: 180, easing: EASE_IN }));
    return done;
  },
};

/* ---------------------------------------------------------------- signal (sci-fi) */
const SIGNAL = {
  build(b) {
    b.pack = mk("div", "srn-pack");
    headlineParts(b);                       // płytka z tytułem nad szyną
    b.rail = mk("i", "srn-rail");           // szyna świetlna (krawędź pasma)
    b.scan = mk("i", "srn-scan");
    b.rail.append(b.scan);
    b.line = mk("div", "srn-line");         // ciemne pasmo
    b.brand = mk("div", "srn-brand");       // ścięta zakładka kanału
    brandParts(b);
    b.brand.append(b.channel, b.liveTag);
    b.slot = mk("div", "srn-slot");
    b.line.append(b.brand, b.slot);
    b._stopButton(b.line);
    b.pack.append(b.strap, b.line, b.rail);
    b.el.append(b.pack);
  },
  entry(b) {
    const hasBrand = !b.el.classList.contains("srn-no-brand");
    // szyna rysuje się od lewej, pasmo otwiera się z niej w dół, zakładka i płytka wysuwają się z szyny
    enter(b.rail, [{ transform: "scaleX(0)" }, { transform: "none" }], { duration: 560, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
    enter(b.line, [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)" }], { duration: 420, delay: 380, easing: EASE_OUT });
    if (hasBrand) {
      enter(b.brand, [{ clipPath: SHUT }, { clipPath: OPEN }], { duration: 380, delay: 560, easing: EASE_OUT });
      enter(b.channel, [{ opacity: 0, transform: "translateX(-0.5em)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: 700, easing: EASE_OUT });
      enter(b.liveTag, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 820, easing: "steps(3, end)" });
    }
    if (b.data.headline) SIGNAL.strapIn(b, 640);
    SIGNAL.scanLoop(b, 1400);
  },
  /** Spokojny przebieg światła po szynie co kilka sekund (bez połysku w trybie lekkim / ograniczonego ruchu). */
  scanLoop(b, delay) {
    if (b.lite || b.reduced || !b.scan) return;
    b._scanAnim = b.scan.animate(
      [{ transform: "translateX(-100%)", opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.3 }, { transform: "translateX(500%)", opacity: 0, offset: 0.38 }, { transform: "translateX(500%)", opacity: 0 }],
      { duration: 7000, delay, iterations: Infinity, easing: "linear" });
  },
  strapIn(b, delay = 0) {
    enter(b.strapIn, [{ clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0% 0 0 0)" }], { duration: 420, delay, easing: EASE_OUT });
    enter(b.headline, [{ transform: "translateY(110%)" }, { transform: "none" }], { duration: 460, delay: delay + 80, easing: EASE_OUT });
  },
  frame: (b, item) => BROADCAST.frame(b, item),
  /** Stara gaśnie do poziomej kreski (jak kineskop), nową odsłania wiązka jadąca od lewej. */
  swap(b, old, frame) {
    const a = [];
    if (old) a.push(leave(old, [{ clipPath: "inset(0 0 0 0)", opacity: 1 }, { clipPath: "inset(47% 0 47% 0)", opacity: 0.6, offset: 0.75 }, { clipPath: "inset(50% 0 50% 0)", opacity: 0 }], { duration: 220, easing: EASE_IN }));
    if (frame) {
      const d = old ? 170 : 0;
      // wiązka jedzie do końca tekstu (albo do prawej krawędzi, gdy tekst jest dłuższy niż pasek)
      const chip = frame.querySelector(".srn-chip"), tx = frame.querySelector(".srn-text");
      const run = Math.max(40, Math.min(b._slotWidth, (chip?.offsetWidth ?? 0) + (tx?.offsetWidth ?? 0) + b._u * 1.7));
      const beam = mk("i", "srn-beam");
      frame.append(beam);
      const t = 460;
      a.push(enter(frame, [{ clipPath: "inset(0 calc(100% - 2px) 0 0)" }, { clipPath: `inset(0 calc(100% - ${run}px) 0 0)`, offset: 0.999 }, { clipPath: "inset(0 0 0 0)" }], { duration: t, delay: d, easing: "cubic-bezier(0.25, 0.6, 0.2, 1)" }));
      const ba = beam.animate([{ transform: "translateX(0)", opacity: 1 }, { transform: `translateX(${run}px)`, opacity: 1, offset: 0.85 }, { transform: `translateX(${run}px)`, opacity: 0 }],
        { duration: t + 120, delay: d, easing: "cubic-bezier(0.25, 0.6, 0.2, 1)", fill: "both" });
      settle(ba).then(() => beam.remove());
      if (chip) a.push(enter(chip, [{ opacity: 0.35 }, { opacity: 1 }], { duration: 240, delay: d + 60, easing: "ease-out" }));
    }
    return a;
  },
  headlineSwap(b, oldText) {
    const ghost = headlineGhost(b, oldText);
    dropAfter(ghost, leave(ghost, [{ clipPath: "inset(0 0 0 0)", opacity: 1 }, { clipPath: "inset(50% 0 50% 0)", opacity: 0 }], { duration: 220, easing: EASE_IN }));
    enter(b.headline, [{ clipPath: SHUT }, { clipPath: OPEN }], { duration: 480, delay: 160, easing: "cubic-bezier(0.25, 0.6, 0.2, 1)" });
  },
  segment(b, item) {
    const s = mk("span", "srn-seg");
    if (item.label) s.append(mk("b", "srn-seg-label", item.label));
    s.append(mk("span", "srn-seg-text", item.text), mk("i", "srn-sep"));
    return s;
  },
  exit(b) {
    const done = [];
    b._scanAnim?.cancel();
    const content = b._frame ?? b._track;
    if (content) done.push(leave(content, [{ clipPath: "inset(0 0 0 0)", opacity: 1 }, { clipPath: "inset(50% 0 50% 0)", opacity: 0 }], { duration: 180, easing: EASE_IN }));
    if (b.data.headline) done.push(leave(b.strapIn, [{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(100% 0 0 0)" }], { duration: 220, delay: 40, easing: EASE_IN }));
    if (!b.el.classList.contains("srn-no-brand")) done.push(leave(b.brand, [{ clipPath: OPEN }, { clipPath: SHUT }], { duration: 200, delay: 90, easing: EASE_IN }));
    done.push(leave(b.line, [{ clipPath: "inset(0 0 0% 0)" }, { clipPath: "inset(0 0 100% 0)" }], { duration: 260, delay: 170, easing: EASE_IN }));
    done.push(leave(b.rail, [{ transform: "none", transformOrigin: "100% 50%" }, { transform: "scaleX(0)", transformOrigin: "100% 50%" }], { duration: 300, delay: 380, easing: EASE_IN }));
    return done;
  },
};

const LOOKS = { broadcast: BROADCAST, wire: WIRE, signal: SIGNAL };

export { BROADCAST, LOOKS };

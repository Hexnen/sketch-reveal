/* Opakowanie Canvas#draw: przed narysowaniem NOWEJ sceny czeka na `prepare` (przygotowanie przejścia przy starej na
   ekranie). Z kilku zmian widoku rysuje się tylko ostatnia. Przerysowanie oglądanej sceny (draw() bez argumentu albo z tą
   samą sceną) nie jest zmianą widoku: idzie od razu i nie porzuca czekającej. Powrót na oglądaną scenę przez Scene#view rdzeń
   załatwia bez draw() (płótno wciąż na niej stoi) — wtedy `abandon(id)` porzuca czekającą.
   Canvas#draw czyta poziom i żetony z `_viewOptions` płótna, a view() czekającej sceny już je tam wpisał: przerysowanie
   oglądanej dostaje jej bieżący poziom (nieistniejący = pusta plansza), czekająca — z powrotem swoje. */
export function holdingDraw(draw, { current, prepare, abandoned, gone }) {
  let count = 0, held = 0, canvasOf = null;
  const stay = (cv) => { if (cv?.level) cv._viewOptions = { level: cv.level.id }; };
  const wrapper = async function (scene, ...rest) {
    const viewed = current();
    if (viewed && (scene === undefined || scene?.id === viewed.id)) {
      // `_viewOptions` z własnego view() tej sceny (poziom, który na niej jest) zostają
      const level = this?._viewOptions?.level;
      if (held && held === count && !(level && viewed.levels?.has(level))) stay(this);
      return draw.call(this, scene, ...rest);
    }
    const n = held = ++count;
    const options = this?._viewOptions;
    canvasOf = this;
    try { if (scene) await prepare(scene); } catch (e) { console.error("sketch-reveal | przygotowanie przejścia", e); }
    if (n !== count) return this; // w trakcie przygotowania wybrano inną scenę: rysuje ją nowsze wywołanie
    held = 0;
    if (scene && gone?.(scene)) { stay(this); abandoned?.(); return this; } // usunięta w trakcie przygotowania
    if (options) this._viewOptions = options;
    return draw.call(this, scene, ...rest);
  };
  wrapper.abandon = (sceneId) => {
    if (held !== count || !held || current()?.id !== sceneId) return false;
    held = 0; count++;
    stay(canvasOf);
    abandoned?.();
    return true;
  };
  return wrapper;
}

/* Scene#view: z libWrapperem przez libWrapper (inny moduł opakowuje tę samą metodę, np. Lock View, a obejście go daje
   ostrzeżenie o konflikcie przy każdym wejściu do świata), bez niego wprost na prototypie.
   view() z `controlledTokens` to automat rdzenia (żeton wszedł po schodach / przez teleport), nie powrót użytkownika. */
export function wrapView(moduleId, proto, draw, libWrapper = globalThis.libWrapper) {
  const leave = (scene, options) => { if (!options?.controlledTokens) draw.abandon(scene.id); };
  if (libWrapper) return void libWrapper.register(moduleId, "CONFIG.Scene.documentClass.prototype.view", function (wrapped, ...args) { leave(this, args[0]); return wrapped(...args); }, "WRAPPER");
  const view = proto.view;
  proto.view = function (...args) { leave(this, args[0]); return view.apply(this, args); };
}

/* Opakowanie Canvas#draw: przed narysowaniem NOWEJ sceny czeka na `prepare` (przygotowanie przejścia przy starej na
   ekranie). Z kilku zmian widoku rysuje się tylko ostatnia. Przerysowanie oglądanej sceny (draw() bez argumentu albo z tą
   samą sceną) nie jest zmianą widoku: idzie od razu i nie porzuca czekającej. Powrót na oglądaną scenę przez Scene#view rdzeń
   załatwia bez draw() (płótno wciąż na niej stoi) — wtedy `abandon(id)` porzuca czekającą. */
export function holdingDraw(draw, { current, prepare, abandoned }) {
  let count = 0, held = 0;
  const wrapper = async function (scene, ...rest) {
    const viewed = current();
    if (viewed && (scene === undefined || scene?.id === viewed.id)) return draw.call(this, scene, ...rest);
    const n = held = ++count;
    try { if (scene) await prepare(scene); } catch (e) { console.error("sketch-reveal | przygotowanie przejścia", e); }
    if (n !== count) return this; // w trakcie przygotowania wybrano inną scenę: rysuje ją nowsze wywołanie
    held = 0;
    return draw.call(this, scene, ...rest);
  };
  wrapper.abandon = (sceneId) => {
    if (held !== count || !held || current()?.id !== sceneId) return false;
    held = 0; count++;
    abandoned?.();
    return true;
  };
  return wrapper;
}

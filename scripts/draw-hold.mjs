/* Opakowanie Canvas#draw: przed narysowaniem NOWEJ sceny czeka na `prepare` (przygotowanie przejścia przy starej na
   ekranie). Z kilku zmian widoku rysuje się tylko ostatnia. Przerysowanie oglądanej sceny (draw() bez argumentu albo z tą
   samą sceną) nie jest zmianą widoku: idzie od razu i nie porzuca czekającej. */
export function holdingDraw(draw, { current, prepare }) {
  let count = 0;
  return async function (scene, ...rest) {
    const viewed = current();
    if (viewed && (scene === undefined || scene?.id === viewed.id)) return draw.call(this, scene, ...rest);
    const n = ++count;
    try { if (scene) await prepare(scene); } catch (e) { console.error("sketch-reveal | przygotowanie przejścia", e); }
    if (n !== count) return this; // w trakcie przygotowania wybrano inną scenę: rysuje ją nowsze wywołanie
    return draw.call(this, scene, ...rest);
  };
}

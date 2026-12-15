/* Panorama w nakładce splasha: ten sam interfejs co RevealPlayer (prepare / play / playing / skip / dispose), więc splash dla
   wszystkich (prepare → ready → go, splash-sync.mjs), „Odtwórz u mnie” i podgląd edytora działają bez zmian.
   Obrazy idą przez pamięć pobranych plików odtwarzacza (fetchImageBlob): rozgrzewka „Wstępnie załaduj” pobiera je raz. */
import { createPanorama } from "./fx/panorama.mjs";
import { fetchImageBlob } from "./player.mjs";

export class PanoramaPlayer {
  constructor({ container, data, perf = {}, onPhase = null }) {
    this.urls = [];
    this._ph0 = performance.now();
    this.onPhase = onPhase;
    const ph = (name) => { try { onPhase?.(name, Math.round(performance.now() - this._ph0)); } catch { /* */ } };
    this.fx = createPanorama({ host: container, data, lite: !!perf.liteTitle, fpsLimit: perf.fpsLimit ?? 0, load: (u) => this._load(u), onPhase: ph });
    ph("start");
  }

  async _load(url) {
    let src = url, blob = null;
    try { blob = await fetchImageBlob(url); } catch { /* np. CORS — zwykły adres */ }
    // zamknięte w trakcie pobierania (Esc, „Zamknij u wszystkich”, następny splash): dispose() już zwolnił swoje adresy —
    // blob URL utworzony teraz trzymałby plik (dziesiątki MB) do przeładowania strony (BH6-SR3)
    if (this.disposed) throw new Error("panorama disposed");
    if (blob) { src = URL.createObjectURL(blob); this.urls.push(src); }
    const img = new Image();
    img.decoding = "async"; img.crossOrigin = "anonymous"; img.src = src;
    await img.decode();
    return img;
  }

  prepare() { return this.fx.prepare(); }
  get playing() { return this.fx.playing; }
  play() { return this.fx.play(); }
  skip() { this.fx.skip(); }
  setTitleExit() {}
  dispose() {
    this.disposed = true;
    this.fx.dispose();
    // blob URL tła za paskami jest w CSS — zwalniamy po zdjęciu DOM
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
  }
}

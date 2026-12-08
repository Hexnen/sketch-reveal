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
    let src = url;
    try { const blob = await fetchImageBlob(url); src = URL.createObjectURL(blob); this.urls.push(src); } catch { /* np. CORS — zwykły adres */ }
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
    this.fx.dispose();
    // blob URL tła za paskami jest w CSS — zwalniamy po zdjęciu DOM
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
  }
}

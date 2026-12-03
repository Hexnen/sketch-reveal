/* Wspólny wątek roboczy (module worker) dla wywołań typu zapytanie → odpowiedź: uruchamiany leniwie przy pierwszym wywołaniu,
   odpowiedzi łączone po `id` (worker odsyła `id` z wiadomości). Bez blob: URL — plik workera ładuje się z modułu, więc
   start nie robi synchronicznego URL.createObjectURL w wątku głównym (dev-shared/stall-audit-2026-12-03.md, sketch-reveal).
   Używają: raster odbitek gazety (halftone-worker.mjs), maska śladu szkicu (residue-worker.mjs), rozgrzewka shaderów. */

/**
 * @param {URL|string} url        plik workera (type: "module")
 * @param {object} [o]
 * @param {number} [o.idleMs]     zakończ workera po tylu ms bez zadań (Infinity = żyje do końca sesji; 0 = zaraz po ostatniej odpowiedzi)
 * @param {(data:any)=>void} [o.onLate]   odpowiedź po limicie czasu (np. zamknij przekazane ImageBitmap)
 * @param {(e:any)=>void} [o.onFail]      błąd workera (po nim klient jest wyłączony na resztę sesji: każde wywołanie → {error})
 * @param {string[]} [o.needs]    globalne konstruktory, bez których worker nie ruszy (np. "OffscreenCanvas")
 */
export function workerClient(url, { idleMs = Infinity, onLate = null, onFail = null, needs = [] } = {}) {
  let wk = null, seq = 0, idle = 0;
  const jobs = new Map();
  const ok = () => wk !== false && typeof Worker === "function" && needs.every((n) => typeof globalThis[n] === "function");
  const stop = () => { clearTimeout(idle); idle = 0; if (wk) { try { wk.terminate(); } catch { /* */ } wk = null; } };
  const armIdle = () => {
    if (!wk || jobs.size || !Number.isFinite(idleMs)) return;
    clearTimeout(idle);
    if (idleMs <= 0) stop(); else idle = setTimeout(() => { if (!jobs.size) stop(); }, idleMs);
  };
  const fail = (e) => {
    try { onFail?.(e); } catch { /* */ }
    if (wk) { try { wk.terminate(); } catch { /* */ } }
    wk = false;
    for (const job of jobs.values()) job({ error: "worker" });
    jobs.clear();
  };
  const start = () => {
    if (wk) return wk;
    const w = new Worker(url, { type: "module" });
    w.onmessage = (e) => {
      const job = jobs.get(e.data?.id);
      if (job) { jobs.delete(e.data.id); job(e.data); armIdle(); } else { try { onLate?.(e.data); } catch { /* */ } }
    };
    w.onerror = (e) => fail(e);
    return (wk = w);
  };
  return {
    /** Czy worker może ruszyć (wsparcie przeglądarki i brak wcześniejszej awarii). */
    get available() { return ok(); },
    /**
     * Wyślij `data` (z dodanym `id`); obietnica odpowiedzi workera albo {error} (brak wsparcia, awaria, limit czasu).
     * Nigdy nie odrzuca.
     */
    call(data, transfer = [], timeoutMs = 0) {
      if (!ok()) return Promise.resolve({ error: "worker" });
      let w;
      try { w = start(); } catch (e) { fail(e); return Promise.resolve({ error: "worker" }); }
      clearTimeout(idle); idle = 0;
      const id = ++seq;
      return new Promise((res) => {
        const t = timeoutMs > 0 ? setTimeout(() => { if (jobs.delete(id)) { res({ error: "timeout" }); armIdle(); } }, timeoutMs) : 0;
        jobs.set(id, (r) => { clearTimeout(t); res(r); });
        try { w.postMessage({ ...data, id }, transfer); } catch (e) { jobs.delete(id); clearTimeout(t); res({ error: String(e?.message ?? e) }); armIdle(); }
      });
    },
    /** Zakończ workera teraz (oczekujące wywołania dostają {error: "worker"}); następne wywołanie uruchomi nowego. */
    terminate() { for (const job of jobs.values()) job({ error: "worker" }); jobs.clear(); stop(); },
  };
}

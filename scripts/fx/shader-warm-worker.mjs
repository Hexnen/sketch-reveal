/* Wątek roboczy rozgrzewki shaderów (shader-warm.mjs): kompiluje i linkuje podane programy na własnym kontekście WebGL2
   (OffscreenCanvas) z KHR_parallel_shader_compile, czeka na koniec linkowania bez blokowania (linkDone ze wspólnej biblioteki
   moinen-glwarm, scripts/shared/glwarm — ten sam odczyt COMPLETION_STATUS_KHR co w innych modułach) i zwalnia kontekst. Wynik
   trafia do wspólnej pamięci programów procesu GPU przeglądarki, więc późniejsze linkowanie tych samych źródeł w wątku
   głównym (create() efektu) jest trafieniem w pamięć, a tworzenie kontekstu i oczekiwanie na GPU nie dotyka wątku głównego.
   Wejście {id, progs: [{vs, fs, attribs: [[index, name]], tfv: [names, mode] | null}], maxMs}; wyjście {id, n, ok, ms} albo {id, error}.
   Wejście {id, limits: true} → {id, maxTex} (MAX_TEXTURE_SIZE bez tworzenia kontekstu WebGL w wątku głównym). */
import { linkDone } from "../shared/glwarm/link.mjs";

self.onmessage = async (e) => {
  const { id, progs = [], maxMs = 30000, limits = false } = e.data ?? {};
  const t0 = performance.now();
  let gl = null;
  try {
    gl = new OffscreenCanvas(1, 1).getContext("webgl2");
    if (limits) { self.postMessage(gl ? { id, maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE) } : { id, error: "no-webgl2" }); return; }
    const ext = gl?.getExtension("KHR_parallel_shader_compile");
    if (!gl || !ext) { self.postMessage({ id, error: gl ? "no-parallel" : "no-webgl2" }); return; }
    const made = [];
    for (const p of progs) {
      const pr = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, p.vs], [gl.FRAGMENT_SHADER, p.fs]]) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(pr, sh); gl.deleteShader(sh);
      }
      for (const [i, n] of p.attribs ?? []) gl.bindAttribLocation(pr, i, n);
      if (p.tfv) gl.transformFeedbackVaryings(pr, p.tfv[0], p.tfv[1]);
      gl.linkProgram(pr);
      made.push(pr);
    }
    gl.flush();
    const live = () => performance.now() - t0 < maxMs;
    await Promise.all(made.map((pr) => linkDone(gl, pr, live)));
    // wynik linkowania odebrany (ANGLE kończy link i zapisuje program w pamięci dopiero przy odczycie stanu)
    const ok = made.filter((pr) => gl.getProgramParameter(pr, gl.LINK_STATUS)).length;
    self.postMessage({ id, n: made.length, ok, ms: Math.round(performance.now() - t0) });
  } catch (x) {
    self.postMessage({ id, error: String(x?.message ?? x) });
  } finally {
    try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* */ }
  }
};

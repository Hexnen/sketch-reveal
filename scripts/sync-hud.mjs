/* Panel GM „na kogo czekamy” (bariera splasha dla wszystkich). Wydzielone z play.mjs (C7), bez zmian kodu. */
import { T as L } from "./util.mjs";
import { scope } from "./sync.mjs";

/** Panel GM „na kogo czekamy”: lista klientów ze statusem (gotowy / aktualna faza / brak odpowiedzi) i czasem. */
export function createSyncHud(expected, run) {
  const el = document.createElement("div");
  el.className = "sr-sync-hud";
  document.body.append(el);
  const phases = new Map();
  const phaseLabel = (ph) => {
    const key = ph.startsWith("waiting") ? "waiting" : ph;
    const k = `SKETCHREVEAL.Phase.${key}`;
    return game.i18n.has(k) ? game.i18n.localize(k) : ph;
  };
  const t0 = performance.now();
  const render = () => {
    const ids = [...expected];
    const readyN = ids.filter((u) => run.ready.has(u)).length;
    const rows = ids.map((u) => {
      const name = foundry.utils.escapeHTML(game.users.get(u)?.name ?? u);
      let icon = "fa-hourglass-half", cls = "wait", text;
      if (run.ready.has(u)) { icon = "fa-circle-check"; cls = "ok"; text = L("Sync.ReadyStatus"); }
      else if (run.failed.has(u)) { icon = "fa-circle-xmark"; cls = "bad"; text = L("Sync.FailedStatus"); }
      else if (!game.users.get(u)?.active) { icon = "fa-plug-circle-xmark"; cls = "bad"; text = L("Sync.Left"); }
      else text = phases.has(u) ? phaseLabel(phases.get(u)) : L("Sync.NoReply");
      return `<li class="${cls}"><i class="fa-solid ${icon}"></i> <strong>${name}</strong> <span>${foundry.utils.escapeHTML(text)}</span></li>`;
    }).join("");
    el.innerHTML = `<h4>${L("Sync.Title")} <small>${readyN}/${ids.length} · ${Math.round((performance.now() - t0) / 1000)} s</small></h4><ul>${rows}</ul>`;
  };
  const hooks = scope();
  hooks.on("sketchReveal.phase", (m) => { phases.set(m.userId, m.phase); render(); });
  const timer = setInterval(render, 500);
  render();
  return { update: render, dispose() { clearInterval(timer); hooks.dispose(); el.remove(); } };
}

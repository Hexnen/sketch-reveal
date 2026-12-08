/* Zakładka „Reveal” w konfiguracji sceny (prawdziwa zakładka v14 obok „Różne”: wpis w SceneConfig.TABS i pustą część
   w SceneConfig.PARTS dodaje main.mjs przy init, ten plik ją wypełnia). Włączenie, preset, wyzwalacz, tekst gazety, własne
   obrazy i nadpisania konfiguracji presetu. Pola `flags.sketch-reveal.*` zapisuje standardowy „Zapisz” arkusza.
   Podgląd na żywo — tylko u tego MG, nic się nie zapisuje i nic nie idzie do innych klientów: linia „Teraz” (co zagra, kiedy,
   czy są niezapisane zmiany) i miniatury obrazów, które naprawdę zagrają, podążają za każdą zmianą pól; „Podgląd” i „Eksport
   WebM” grają bieżące (także niezapisane) wartości zakładki. Zamknięcie bez zapisu niczego nie zostawia. */
import { MODULE_ID, samplePath } from "./config.mjs";
import { RevealEditor } from "./apps.mjs";
import { exportRevealWebm } from "./export-ui.mjs";
import { playSplash } from "./play.mjs";
import { aiApi, aiBusy, aiGeneratePainted, aiGenerateSketch, aiGuard } from "./ai-image.mjs";
import { getPreset, isNewspaper, listPresets, resolveSceneWith, sceneBackground, sceneFlags } from "./store.mjs";
import { bindNewspaperDraft, newspaperDraftHtml, previewNewspaper, sceneDraftPlaceholders } from "./newspaper-play.mjs";
import { applyNewspaperOverride } from "./fx/newspaper.mjs";

const TAB = "sketchreveal";
const F = `flags.${MODULE_ID}`;
import { T, esc } from "./util.mjs";
import { getSetting } from "./sync.mjs";
const aiKey = (scene) => `scene:${scene.id}`;
const isVideo = (src) => /\.(webm|mp4|m4v|ogv|ogg)$/i.test(String(src).split(/[?#]/)[0]);
const overrideCountOf = (f) => Object.keys(foundry.utils.flattenObject(f.override ?? {})).length;

/** Treść zakładki (bez otoczki `.tab`): grupy „Na tej scenie” (z linią „Teraz” i podglądem), gazeta, obrazy, nadpisania. */
function tabInner(scene) {
  const f = sceneFlags(scene);
  const presets = listPresets().filter((p) => p.kind !== "ticker" && p.kind !== "panorama"); // pasek wiadomości i panorama (splash na żądanie) nie są przejściem sceny
  // preset usunięty/niedostępny: zaznacz osobną opcję, żeby zapis sceny nie wyczyścił po cichu powiązania
  const missing = f.presetId && !getPreset(f.presetId)
    ? [`<option value="${esc(f.presetId)}" selected>${esc(T("Scene.MissingPreset"))}: ${esc(f.presetId)}</option>`] : [];
  const opts = [`<option value="">${esc(T("Scene.NoPreset"))}</option>`, ...missing]
    .concat(presets.map((p) => `<option value="${esc(p.id)}"${p.id === f.presetId ? " selected" : ""}>${esc(p.name)} (${esc(T(`Kind.${p.kind}`))})</option>`)).join("");
  const overrideCount = overrideCountOf(f);
  const bg = sceneBackground(scene);
  // teksty pierwszej strony per scena (tylko dla presetu „gazeta”; puste pole = tekst presetu, pokazany na szaro)
  const npPreset = getPreset(f.presetId);
  const paper = isNewspaper(npPreset);
  const npPh = sceneDraftPlaceholders(paper ? npPreset.newspaper : null);
  const npDraft = newspaperDraftHtml({
    prefix: `${F}.newspaper`, values: f.newspaper && typeof f.newspaper === "object" ? storyValues(f.newspaper) : {}, ph: npPh.ph, style: npPh.style,
    kickerPh: npPh.kickerPh, accent: npPh.accent, legend: T("NewsDraft.SceneLegend"), hint: T("NewsDraft.SceneHint"), shotsLabel: npPh.shotsLabel,
    extra: paper ? "" : " hidden",
  });
  const thumb = (key, label) => `<figure class="sr-thumb-fig" data-sr="thumb-${key}">
          <div class="sr-thumb"><span class="sr-thumb-empty">${esc(T("Scene.Src.none"))}</span></div>
          <figcaption><span>${esc(label)}</span><span class="sr-src"></span></figcaption>
        </figure>`;
  return `<div class="sr-scene">
    <p class="hint sr-intro">${esc(T("Scene.Intro"))}</p>
    <fieldset class="sr-when">
      <legend>${esc(T("Scene.WhenLegend"))}</legend>
      <div class="form-group">
        <label>${esc(T("Scene.Enabled"))}</label>
        <div class="form-fields"><input type="checkbox" name="${F}.enabled"${f.enabled ? " checked" : ""}></div>
        <p class="hint">${esc(T("Scene.EnabledHint"))}</p>
      </div>
      <div class="form-group">
        <label>${esc(T("Scene.Preset"))}</label>
        <div class="form-fields"><select name="${F}.presetId">${opts}</select></div>
        <p class="hint">${esc(T("Scene.PresetHint"))}</p>
      </div>
      <div class="form-group">
        <label>${esc(T("Scene.Trigger"))}</label>
        <div class="form-fields">
          <select name="${F}.trigger">
            <option value="activate"${f.trigger !== "view" ? " selected" : ""}>${esc(T("Trigger.activate"))}</option>
            <option value="view"${f.trigger === "view" ? " selected" : ""}>${esc(T("Trigger.view"))}</option>
          </select>
        </div>
        <p class="hint">${esc(T("Scene.TriggerHint"))}</p>
      </div>
      <div class="sr-now" data-sr="now" data-tone="off" aria-live="polite">
        <i class="fa-solid fa-circle-minus" inert></i>
        <div><p class="sr-now-main"></p><p class="sr-now-extra"></p></div>
      </div>
      <div class="sr-scene-buttons sr-play-row">
        <button type="button" data-sr="preview"><i class="fa-solid fa-play" inert></i> ${esc(T("Scene.Preview"))}</button>
        <button type="button" data-sr="webm"${paper ? " hidden" : ""}><i class="fa-solid fa-film" inert></i> ${esc(T("Export.Button"))}</button>
      </div>
      <p class="hint">${esc(T("Scene.PreviewHint"))}</p>
    </fieldset>
    ${npDraft}
    <fieldset class="sr-images" data-sr="images-set"${paper ? " hidden" : ""}>
      <legend>${esc(T("Scene.Images"))}</legend>
      <div class="form-group">
        <label>${esc(T("Field.Sketch"))}</label>
        <div class="form-fields"><file-picker name="${F}.sketch" type="image" value="${esc(f.sketch ?? "")}"></file-picker></div>
        <p class="hint">${esc(T("Scene.SketchHint"))}</p>
      </div>
      <div class="form-group">
        <label>${esc(T("Field.Painted"))}</label>
        <div class="form-fields"><file-picker name="${F}.painted" type="image" value="${esc(f.painted ?? "")}"></file-picker></div>
        <p class="hint">${esc(bg ? T("Scene.PaintedHint") : T("Scene.PaintedHintNoBg"))}</p>
      </div>
      <div class="sr-thumbs" data-sr="thumbs">
        ${thumb("sketch", T("Scene.ThumbSketch"))}
        ${thumb("painted", T("Scene.ThumbPainted"))}
      </div>
      ${aiApi() ? `<div class="form-group sr-ai-gen">
        <label>${esc(T("AIGen.Label"))}</label>
        <div class="form-fields sr-scene-buttons">
          <button type="button" data-sr="ai-painted"${aiBusy(aiKey(scene)) ? " disabled" : ""}><i class="fa-solid fa-wand-magic-sparkles" inert></i> ${esc(T("AIGen.Painted"))}</button>
          <button type="button" data-sr="ai-sketch"${aiBusy(aiKey(scene)) ? " disabled" : ""}><i class="fa-solid fa-pencil" inert></i> ${esc(T("AIGen.Sketch"))}</button>
        </div>
        <p class="hint">${esc(T("AIGen.Hint"))}</p>
      </div>` : ""}
    </fieldset>
    <fieldset class="sr-overrides" data-sr="overrides-set"${paper ? " hidden" : ""}>
      <legend>${esc(T("Scene.Overrides"))}</legend>
      <p class="sr-ov-count">${esc(overrideCount ? T("Scene.OverridesCount", { n: overrideCount }) : T("Scene.OverridesNone"))}</p>
      <div class="sr-scene-buttons">
        <button type="button" data-sr="edit"><i class="fa-solid fa-sliders" inert></i> ${esc(T("Scene.EditOverrides"))}</button>
        <button type="button" data-sr="reset"${overrideCount ? "" : " disabled"}><i class="fa-solid fa-rotate-left" inert></i> ${esc(T("Scene.ResetOverrides"))}</button>
      </div>
      <p class="hint">${esc(T("Scene.OverridesHint"))}</p>
    </fieldset>
  </div>`;
}

/** Nadpisania z flag sceny w postaci do pól szkicu (lista nagłówków z obiektu {0: …} albo tablicy). */
function storyValues(ov) {
  const st = ov.stories;
  const stories = Array.isArray(st) ? st : st && typeof st === "object" ? Array.from({ length: 6 }, (_, i) => st[i] ?? "") : [];
  return { ...ov, stories: stories.map((x) => (typeof x === "string" ? x : "")) };
}

/** Bieżące (niezapisane) nadpisania tekstu gazety z pól zakładki. */
function liveNewspaperOverride(tab) {
  const ov = { stories: [] };
  for (const el of tab.querySelectorAll('[data-sr="newspaper-draft"] [data-np]')) {
    const m = /^stories\.(\d+)$/.exec(el.dataset.np);
    if (m) ov.stories[+m[1]] = el.value; else ov[el.dataset.np] = el.value;
  }
  return ov;
}

/** Bieżące wartości zakładki w kształcie flagi sceny (brakujące pole = zapisana wartość; nadpisania zawsze zapisane). */
function readDraft(tab, saved) {
  const el = (n) => tab.querySelector(`[name="${F}.${n}"]`);
  const val = (n, d) => { const e = el(n); return e ? e.value ?? "" : d ?? ""; };
  const en = el("enabled");
  return {
    enabled: en ? en.checked : !!saved.enabled,
    presetId: val("presetId", saved.presetId),
    trigger: val("trigger", saved.trigger) === "view" ? "view" : "activate",
    sketch: val("sketch", saved.sketch),
    painted: val("painted", saved.painted),
    override: saved.override,
    newspaper: liveNewspaperOverride(tab),
  };
}

/** Czy pola zakładki różnią się od zapisanej sceny. */
function isUnsaved(d, saved) {
  if (d.enabled !== !!saved.enabled || d.presetId !== (saved.presetId ?? "")) return true;
  if (d.trigger !== (saved.trigger === "view" ? "view" : "activate")) return true;
  if (d.sketch !== (saved.sketch ?? "") || d.painted !== (saved.painted ?? "")) return true;
  const s = saved.newspaper && typeof saved.newspaper === "object" ? storyValues(saved.newspaper) : { stories: [] };
  for (const [k, v] of Object.entries(d.newspaper)) {
    if (k === "stories") { if (v.some((x, i) => (x ?? "") !== (s.stories[i] ?? ""))) return true; }
    else if ((v ?? "") !== (typeof s[k] === "string" ? s[k] : "")) return true;
  }
  return false;
}

/** Obrazy, które naprawdę zagrają (ta sama kolejność co resolveScene): [ścieżka, skąd]. */
function imageSources(scene, d) {
  const p = getPreset(d.presetId);
  const bg = sceneBackground(scene);
  return {
    sketch: d.sketch ? [d.sketch, "scene"] : p?.sketch ? [p.sketch, "preset"] : ["", "none"],
    painted: d.painted ? [d.painted, "scene"] : p?.painted ? [p.painted, "preset"] : bg ? [bg, "background"] : ["", "none"],
  };
}

/** Linia „Teraz”: co zagra przy bieżących polach. tone: ok / warn / off. */
function nowState(scene, d, broken = false) {
  const p = d.presetId ? getPreset(d.presetId) : null;
  let tone = "ok", main;
  if (!d.enabled) { tone = "off"; main = T("Scene.Now.Off"); }
  else if (!d.presetId) { tone = "warn"; main = T("Scene.Now.NoPreset"); }
  else if (!p) { tone = "warn"; main = T("Scene.Now.Missing"); }
  else if (!isNewspaper(p) && !resolveSceneWith(scene, d)) { tone = "warn"; main = T("Scene.Now.NoImages"); }
  else if (!isNewspaper(p) && broken) { tone = "warn"; main = T("Scene.Now.Broken"); }
  else main = T("Scene.Now.Plays", { when: T(`Trigger.${d.trigger}`), name: p.name, kind: T(`Kind.${p.kind}`) });
  const extra = [];
  if (tone === "ok" && !getSetting("transitions")) extra.push(T("Scene.Now.ClientOff"));
  if (isUnsaved(d, sceneFlags(scene))) extra.push(T("Scene.Now.Unsaved"));
  return { tone, main, extra: extra.join(" ") };
}

const TONE_ICON = { ok: "fa-circle-check", warn: "fa-circle-exclamation", off: "fa-circle-minus" };

/** Jedna miniatura: obraz (albo wideo tła) + podpis „skąd”; zła ścieżka = podpis ostrzegawczy. */
function setThumb(fig, [src, from], onState = null) {
  if (!fig) return;
  const box = fig.querySelector(".sr-thumb");
  const label = fig.querySelector(".sr-src");
  if (fig.dataset.src === src && fig.dataset.from === from) return;
  fig.dataset.src = src; fig.dataset.from = from; fig.dataset.state = src ? "loading" : "empty";
  label.textContent = T(`Scene.Src.${from}`);
  box.replaceChildren();
  if (!src) {
    const s = document.createElement("span"); s.className = "sr-thumb-empty"; s.textContent = T("Scene.Src.none");
    return box.append(s);
  }
  const media = document.createElement(isVideo(src) ? "video" : "img");
  if (media.tagName === "VIDEO") { media.muted = true; media.preload = "metadata"; } else { media.alt = ""; media.decoding = "async"; media.loading = "lazy"; }
  const ok = () => { if (fig.dataset.src === src) { fig.dataset.state = "ok"; onState?.(); } };
  const bad = () => { if (fig.dataset.src !== src) return; fig.dataset.state = "broken"; label.textContent = T("Scene.Src.broken"); onState?.(); };
  media.addEventListener(media.tagName === "VIDEO" ? "loadeddata" : "load", ok, { once: true });
  media.addEventListener("error", bad, { once: true });
  media.src = samplePath(src); // stara ścieżka PNG wbudowanego przykładu → WebP
  box.append(media);
}

/** Hook `renderSceneConfig`: wypełnij zakładkę (pustą część v14, albo — bez niej — wstrzyknij ją jak dawniej). */
export function onRenderSceneConfig(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || !game.user.isGM) return;
  let tab = root.querySelector(`.tab[data-tab="${TAB}"]`);
  if (tab && !tab.classList.contains("sr-injected")) {
    if (tab.querySelector(".sr-scene")) return; // częściowy render, który nie ruszył naszej części: zostają niezapisane wartości
    tab.innerHTML = tabInner(app.document);
  } else {
    // stara droga (klasa arkusza bez naszej części): pełny re-render podmienia nav, a wstrzyknięta treść przeżywa — zawsze
    // usuń starą wersję i wstrzyknij od nowa ze świeżych flag
    const nav = root.querySelector("nav.sheet-tabs, nav.tabs");
    if (!nav) return;
    root.querySelectorAll(`.sketch-reveal-tab, [data-tab="${TAB}"]`).forEach((el) => el.remove());
    const active = app.tabGroups?.sheet === TAB;
    const link = document.createElement("a");
    link.dataset.action = "tab"; link.dataset.group = "sheet"; link.dataset.tab = TAB;
    if (active) link.classList.add("active");
    link.innerHTML = `<i class="fa-solid fa-paintbrush" inert></i><span>${esc(T("Scene.Tab"))}</span>`;
    const misc = nav.querySelector('[data-tab="misc"]');
    if (misc) misc.after(link); else nav.append(link);
    tab = document.createElement("div");
    tab.className = `tab scrollable sketch-reveal-tab sr-injected${active ? " active" : ""}`;
    tab.dataset.group = "sheet"; tab.dataset.tab = TAB;
    tab.innerHTML = tabInner(app.document);
    const miscTab = root.querySelector('.tab[data-tab="misc"]');
    if (miscTab) miscTab.after(tab); else (root.querySelector("footer") ?? root).before(tab);
  }
  // arkusz tylko do odczytu (scena w zablokowanym kompendium): rdzeń wyłącza pola w _onRender, PRZED tym hookiem, więc naszą
  // zakładkę wyłączamy sami — inaczej reset/edycja rzucałyby przy zapisie, a generacja AI kosztowałaby bez możliwości zapisu.
  // Podgląd i eksport WebM niczego nie zapisują, zostają.
  if (app.isEditable === false) {
    for (const el of tab.querySelectorAll("input, select, textarea, button, file-picker")) {
      if (el.dataset.sr !== "preview" && el.dataset.sr !== "webm") el.disabled = true;
    }
  }
  const scene = app.document;

  // AI Image Gen (opcjonalnie): wynik wpisuje się w pola formularza sceny (zapisuje je zwykły „Zapisz” arkusza). Pola szukamy
  // w ŻYWYM arkuszu po zakończeniu generacji: przerysowanie sceny w trakcie podmienia zakładkę, a zamknięty arkusz dostaje flagę wprost.
  const liveTab = () => app.element?.querySelector(`.tab[data-tab="${TAB}"]`);
  const liveField = (n) => liveTab()?.querySelector(`file-picker[name="${F}.${n}"]`);
  const setAiButtons = (on) => liveTab()?.querySelectorAll('[data-sr="ai-painted"], [data-sr="ai-sketch"]').forEach((b) => { b.disabled = on; });
  const apply = async (n, path) => {
    const el = app.rendered ? liveField(n) : null;
    if (el) { el.value = path; el.dispatchEvent(new Event("change", { bubbles: true })); return; }
    await scene.setFlag(MODULE_ID, n, path); // arkusz zamknięty w trakcie generacji: opłacony obraz nie ginie
    ui.notifications.info(T("AIGen.AppliedScene", { path: esc(path) }));
  };
  tab.querySelector('[data-sr="ai-painted"]')?.addEventListener("click", () => aiGuard(aiKey(scene), async (controller) => {
    const path = await aiGeneratePainted({ name: scene.name, background: sceneBackground(scene), current: liveField("painted")?.value, controller });
    if (path) await apply("painted", path);
  }, setAiButtons));
  tab.querySelector('[data-sr="ai-sketch"]')?.addEventListener("click", () => aiGuard(aiKey(scene), async (controller) => {
    // preset z formularza (niezapisana zmiana też się liczy), nie ten zapisany w scenie
    const presetId = liveTab()?.querySelector(`select[name="${F}.presetId"]`)?.value ?? sceneFlags(scene).presetId;
    const painted = liveField("painted")?.value || getPreset(presetId)?.painted || sceneBackground(scene);
    const path = await aiGenerateSketch({ name: scene.name, painted, controller });
    if (path) await apply("sketch", path);
  }, setAiButtons));

  // szkic pierwszej strony: szare podpowiedzi = tekst wybranego presetu
  const presetSel = tab.querySelector(`select[name="${F}.presetId"]`);
  const refreshDraft = bindNewspaperDraft(tab, () => sceneDraftPlaceholders(getPreset(presetSel?.value)?.newspaper));
  presetSel?.addEventListener("change", () => refreshDraft?.());

  // ---- podgląd na żywo (tylko ten klient): linia „Teraz”, widoczność grup, miniatury
  const draft = () => readDraft(tab, sceneFlags(scene));
  const now = tab.querySelector('[data-sr="now"]');
  const refreshNow = () => {
    const d = draft();
    const paper = isNewspaper(getPreset(d.presetId));
    const np = tab.querySelector('[data-sr="newspaper-draft"]');
    if (np) np.hidden = !paper;
    for (const sel of ['[data-sr="images-set"]', '[data-sr="overrides-set"]', '[data-sr="webm"]']) {
      const el = tab.querySelector(sel);
      if (el) el.hidden = paper;
    }
    const s = nowState(scene, d, !!tab.querySelector('.sr-thumb-fig[data-state="broken"]'));
    now.dataset.tone = s.tone;
    now.querySelector("i").className = `fa-solid ${TONE_ICON[s.tone]}`;
    now.querySelector(".sr-now-main").textContent = s.main;
    const ex = now.querySelector(".sr-now-extra");
    ex.textContent = s.extra; ex.hidden = !s.extra;
  };
  const refreshThumbs = () => {
    const src = imageSources(scene, draft());
    setThumb(tab.querySelector('[data-sr="thumb-sketch"]'), src.sketch, schedNow);
    setThumb(tab.querySelector('[data-sr="thumb-painted"]'), src.painted, schedNow);
    schedNow(); // nowa ścieżka = stan „wczytywanie”, nie „nie da się wczytać” sprzed zmiany
  };
  // linia „Teraz” najwyżej raz na klatkę; miniatury (wczytanie obrazu) 300 ms po ostatnim znaku ścieżki
  let queued = 0, thumbTimer = 0;
  function schedNow() { if (!queued) queued = requestAnimationFrame(() => { queued = 0; if (tab.isConnected) refreshNow(); }); }
  const onEdit = (ev) => {
    schedNow();
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => { if (tab.isConnected) refreshThumbs(); }, ev?.type === "change" ? 0 : 300);
  };
  tab.addEventListener("input", onEdit);
  tab.addEventListener("change", onEdit);
  refreshNow();
  refreshThumbs();

  tab.querySelector('[data-sr="edit"]').addEventListener("click", () => {
    const saved = sceneFlags(scene);
    if (!saved.presetId) return ui.notifications.warn(T("Scene.PickPreset"));
    // edytor nadpisań bierze preset i obrazy z ZAPISANEJ sceny — niezapisana zmiana presetu dałaby nadpisania do innego presetu
    if (presetSel && presetSel.value !== saved.presetId) return ui.notifications.warn(T("Scene.SaveFirst"));
    // gazeta: teksty strony per scena są w szkicu nad tym polem; wygląd i obrót tylko w presecie
    if (isNewspaper(getPreset(saved.presetId))) return ui.notifications.info(T("Newspaper.NoOverrides"));
    new RevealEditor({ scene }).render({ force: true });
  });
  tab.querySelector('[data-sr="reset"]').addEventListener("click", async () => {
    // nieodwracalne (strojone ręcznie nadpisania znikają jednym kliknięciem) — jak usuwanie presetu, najpierw pytanie
    const n = overrideCountOf(sceneFlags(scene));
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: T("Scene.ResetOverrides") }, content: `<p>${esc(T("Scene.ResetConfirm", { n }))}</p>` });
    if (!ok) return;
    await scene.update({ [`${F}.override`]: new foundry.data.operators.ForcedDeletion() }); // v14: „-=” jest przestarzałe
    app.render();
  });
  // podgląd i eksport: bieżące wartości zakładki (także niezapisane i przy wyłączonym „Odtwarzaj”), tylko u tego klienta
  tab.querySelector('[data-sr="webm"]').addEventListener("click", () => {
    const r = resolveSceneWith(scene, draft());
    if (!r) return ui.notifications.warn(T("Scene.NothingToPreview"));
    exportRevealWebm({ sketchUrl: r.sketchUrl, paintedUrl: r.paintedUrl, config: r.config, hints: r.hints, hintsStrict: r.hintsStrict, name: scene.name });
  });
  tab.querySelector('[data-sr="preview"]').addEventListener("click", () => {
    const d = draft();
    const picked = getPreset(d.presetId);
    // gazeta: tekst z pól zakładki, podgląd na bieżącym widoku bez zmiany sceny
    if (isNewspaper(picked)) return previewNewspaper(applyNewspaperOverride(picked.newspaper, d.newspaper));
    const r = resolveSceneWith(scene, d);
    if (!r) return ui.notifications.warn(T("Scene.NothingToPreview"));
    playSplash({ sketchUrl: r.sketchUrl, paintedUrl: r.paintedUrl, config: r.config, hints: r.hints, hintsStrict: r.hintsStrict });
  });
}

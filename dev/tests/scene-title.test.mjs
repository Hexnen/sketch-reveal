// Napis z nazwy sceny (nazwa w nawigacji ma pierwszeństwo) i własne domyślne efektów.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeConfig, effectParamsOf } from "../../scripts/config.mjs";
import { withSceneTitle } from "../../scripts/fx/title.mjs";

test("title: from the scene by default, navigation name first; off or without a scene the typed one stays", () => {
  const cfg = sanitizeConfig({ title: { enabled: true, text: "Typed", subtitle: "Dreamhaven" } });
  assert.equal(cfg.title.fromScene, true);
  assert.equal(withSceneTitle(cfg, { name: "GM name", navName: "Harbor" }).title.text, "Harbor");
  assert.equal(withSceneTitle(cfg, { name: "Harbor District", navName: "" }).title.text, "Harbor District");
  assert.equal(withSceneTitle(cfg, { name: "A" }).title.subtitle, "");
  assert.equal(withSceneTitle(cfg, null).title.text, "Typed");
  const off = sanitizeConfig({ title: { fromScene: false, text: "Typed" } });
  assert.equal(withSceneTitle(off, { name: "A" }).title.text, "Typed");
});

test("spread: the detail delay is 0.05 unless set", () => {
  assert.equal(effectParamsOf(sanitizeConfig({ effectId: "spread" })).underpaintLag, 0.05);
  assert.equal(effectParamsOf(sanitizeConfig({ effectId: "spread", effectParams: { spread: { underpaintLag: 0.3 } } })).underpaintLag, 0.3);
});

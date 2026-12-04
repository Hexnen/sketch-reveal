/* „Wirująca gazeta” — przejście sceny w stylu filmowej kroniki.
   To, co gracz właśnie widział na płótnie, staje się zdjęciem na pierwszej stronie amerykańskiej gazety (raster, papier,
   winieta, łamy): kamera odjeżdża od zdjęcia i strona osiada na rozmytym tle starej sceny. Po wspólnym starcie strona
   unosi się, wiruje z przyspieszeniem i odlatuje w głąb, a spod niej wyłania się nowa mapa.
   Czysty DOM + Canvas 2D + Web Animations API — bez Foundry (tools/harness-newspaper.html importuje go wprost).

   Dwa wyglądy (oba amerykańskie, nazwy wyłącznie zmyślone):
   - classic — wielkomiejski dziennik z lat 30.–40.: uszy (pogoda, wydanie), szeryfowa winieta, linia numeru z datą i ceną
     w centach, baner EXTRA farbą dodatkową, wąski grotesk wersalikami w nagłówkach, schodkowy podtytuł, raster zdjęcia,
     szpalty z liniami, bylina, dateline „HARBOR CITY, Nov. 8 —”, „Continued on Page 4”, ramka „In Brief”, indeks u dołu.
   - modern — współczesny tabloid: kolorowa belka z winietą i zapowiedziami ze stronami, data po amerykańsku i cena w $,
     etykieta + ogromny ścieśniony nagłówek, kolorowe zdjęcie z belką podpisu, 3 łamy, ramki boczne, rząd kart.
   Każdy czytelny napis to prawdziwy angielski: winietę, nagłówki, podtytuł, etykietę, podpis i nagłówki pozostałych
   artykułów MG edytuje (puste = tekst domyślny wyglądu), a łamy wypełnia neutralna proza agencyjna (prawdziwe zdania).

   Warstwy (od dołu): tło (stara scena rozmyta i przyciemniona) → cień strony → smugi (kopie strony opóźnione o kilka ms,
   widoczne tylko przy dużej prędkości kątowej = rozmycie ruchu) → strona (płótno 2D + czyste zdjęcie, które przenika się
   z rastrem). Wszystkie ruchy to transform/opacity (kompozytor), klatki kluczowe liczone z funkcji pozy (własne krzywe).
   Warstwa filmowa (światło studyjne, migawka, przeostrzenie, taśma, kamera z ręki): newspaper-motion.mjs. */

export { NEWSPAPER_LIMITS, NEWSPAPER_TEXT_KEYS, NEWSPAPER_STYLES, NEWSPAPER_SLOTS, NEWSPAPER_DEFAULT_TEXT, DEFAULT_NEWSPAPER, NEWSPAPER_SHOTS, PRESS_MS, HOLD_MS, CALM_IN_MS, CALM_OUT_MS, PUSH_MS, SHOOT, shootMs, flashPlan, REVEAL_ZOOM, REVEAL_TAIL_MS, revealCameraMs, cameraEase, sanitizeNewspaper, applyNewspaperOverride, usDate, newspaperText } from "./newspaper-config.mjs";
export { photoCrop, sameRect, coverView, SHOT_CAP, SHOT_SLOTS, clusterRects, fitFrame, shotFrame, focusCrop, detailSpots, assignShots } from "./newspaper-shots.mjs";
export { paintPage } from "./newspaper-paint-classic.mjs";
export { paintModern } from "./newspaper-paint-modern.mjs";
export { prefersReducedMotion, ensurePaperFont, prewarmNewspaper, createNewspaper, onCpuCanvases } from "./newspaper-anim.mjs";

# Zakładka „Reveal” w konfiguracji sceny: porządek + podgląd na żywo (2026-11-29)

Prośba właściciela: „Mamy też inne ustawienia sceny z innych modułów? Też trzeba je uporządkować i żeby były jak najbardziej
live.” Wzór: zakładka „Paralaksa” w moinens-map-parallax (`scripts/scene-config.mjs`, `templates/scene-tab.hbs`, koniec
`dev/light.md`).

## Co się zmieniło

- **Prawdziwa zakładka v14.** `main.mjs` przy `init` dodaje wpis do `SceneConfig.TABS.sheet.tabs` (id `sketchreveal`, ikona
  pędzla, zaraz po „Różne”) i część `SceneConfig.PARTS.sketchreveal` (pusty szablon `templates/scene-tab.hbs`, stopka zostaje
  ostatnia). Foundry sam przełącza i pamięta zakładkę. `scene-tab.mjs` (nadal ładowany leniwie, tylko MG) wypełnia część,
  gdy jest pusta; częściowy render bez naszej części zostawia ją z niezapisanymi wartościami (sprawdzone:
  `render({parts:["basics"]})` nie ruszył zmienionego wyzwalacza). Gdy klasa arkusza nie ma naszej części: stara droga
  (wstrzyknięcie linku i treści, klasa `sr-injected`).
- **Gracz-właściciel sceny** nie widzi zakładki (usuwana w hooku przed leniwym importem; sprawdzone jako Test Gracz 1 z prawem
  właściciela do sceny: zakładki brak, moduł zakładki nie pobrany).
- **Układ** (krótki wstęp + trzy grupy, gazeta jak wcześniej):
  1. „Na tej scenie”: Odtwarzaj, Preset (+ podpowiedź, skąd presety), Wyzwalacz, **linia „Teraz”**, przyciski Podgląd /
     Eksport WebM i podpowiedź, że podgląd jest tylko u MG.
  2. „Pierwsza strona tej sceny” (tylko preset gazety, bez zmian).
  3. „Obrazy”: szkic, malunek, **dwie miniatury** tego, co naprawdę zagra (z podpisem skąd: ta scena / z presetu / tło sceny /
     brak / nie da się wczytać), AI Image Gen.
  4. „Nadpisania presetu”: liczba nadpisań słowami, Edytuj / Wyzeruj, podpowiedź.
  Przy presecie gazety grupy „Obrazy” i „Nadpisania” oraz przycisk WebM chowają się na żywo (pola zostają w formularzu, więc
  zapis działa jak wcześniej); przy innym presecie chowa się szkic gazety.
- **Pola i zapis bez zmian**: te same nazwy `flags.sketch-reveal.*`, zapisuje zwykły „Zapisz zmiany” arkusza (sprawdzone:
  wyzwalacz `view` i ścieżka szkicu zapisane). „Wyzeruj” i AI działają jak dawniej.
- `store.mjs`: nowe `resolveSceneWith(scene, flagi)` = `resolveScene` bez warunku „włączone”, z podanych wartości;
  `resolveScene` woła je po sprawdzeniu „włączone” (zachowanie identyczne).
- Teksty: `tools/write-lang.py` (nowe klucze `Scene.Intro`, `Scene.WhenLegend`, `Scene.PresetHint`, `Scene.PreviewHint`,
  `Scene.Thumb*`, `Scene.Src.*`, `Scene.OverridesCount/None`, `Scene.SaveFirst`, `Scene.Now.*`; zmienione `Scene.SketchHint`,
  `Scene.Overrides`, `Scene.OverridesHint`, `Scene.NothingToPreview`). Do skryptu dopisany brakujący `Scene.ResetConfirm`
  (był tylko w JSON-ach i ginął przy regeneracji).

## Decyzje: co jest na żywo

Podgląd zawsze tylko u tego MG: nic się nie zapisuje, nic nie idzie przez gniazdo ani ustawienia świata (sprawdzone
przechwyceniem `game.socket.emit`, `updateSetting`, `updateScene` w trakcie podglądu: zero wpisów). Zamknięcie bez zapisu
nic nie zostawia (ponowne otwarcie = zapisane wartości; sprawdzone).

| Ustawienie | Rodzaj podglądu | Dlaczego |
|---|---|---|
| Odtwarzaj na tej scenie | na żywo (linia „Teraz”) | nic nie widać na planszy; linia mówi od razu „Wyłączone…” / „Gra …”. Podgląd gra też przy wyłączonym, żeby dało się ocenić przed włączeniem. |
| Preset | na żywo (linia „Teraz”, miniatury, widoczność grup) + przycisk Podgląd | przejście to jednorazowa animacja; ciągłe granie przy każdej zmianie byłoby męczące i ciężkie (WebGL) — gra przycisk z niezapisanym presetem |
| Wyzwalacz | na żywo (linia „Teraz”) | nie ma czego pokazać obrazem; linia mówi, kiedy zagra |
| Obraz szkicu | na żywo (miniatura + ostrzeżenie o złej ścieżce) + przycisk Podgląd | wczytanie miniatury jest tanie; 300 ms po ostatnim znaku, od razu po wyborze z przeglądarki plików |
| Obraz malowany | na żywo (miniatura, łącznie z tłem sceny jako zapasem) + przycisk Podgląd | j.w.; sprawdzone: Podgląd zagrał niezapisany malunek przy wyłączonym „Odtwarzaj” |
| Tekst pierwszej strony (gazeta) | szare podpowiedzi na żywo (jak wcześniej) + przycisk Podgląd | strona powstaje ze zrzutu płótna i obrotu — tylko przyciskiem |
| Generowanie AI (malunek / szkic) | wynik od razu w polu i miniaturze | sama generacja to płatna akcja, nie podgląd; zapis jak wcześniej dopiero „Zapisz” |
| Nadpisania presetu | bez podglądu w zakładce (przycisk Podgląd gra ostatnio zapisane nadpisania) | edytuje je osobne okno z własnym podglądem; edytor pracuje na zapisanym presecie, więc przy niezapisanej zmianie presetu „Edytuj” prosi o zapis (`Scene.SaveFirst`) zamiast otwierać nadpisania do złego presetu |
| Wyzeruj nadpisania | bez podglądu | akcja nieodwracalna z pytaniem, zapisuje od razu (jak wcześniej) |
| Eksport WebM | przycisk (bieżące wartości) | to plik, nie podgląd; teraz też z niezapisanych wartości |

Linia „Teraz” dodatkowo mówi: „Jeszcze niezapisane”, gdy pola różnią się od sceny, oraz że u tego MG przejścia są wyłączone
w ustawieniu klienta (gracze z włączonymi je zobaczą). Odświeżana najwyżej raz na klatkę; miniatury z opóźnieniem 300 ms.

## Weryfikacja (lane 3, świat testowy invincible, The Warehouse, en + pl)

- [Z] zakładka po „Różne”, wypełniona, linia „Teraz” zielona dla Miasto za dnia; miniatury z presetu.
- [Z] zła ścieżka szkicu → miniatura „could not load”, linia ostrzegawcza; „Odtwarzaj” wył. → „Off…”; preset gazety → szkic
  strony widoczny, obrazy / nadpisania / WebM schowane; „Not saved yet” przy każdej niezapisanej zmianie.
- [Z] Podgląd z niezapisanym presetem „baza” + niezapisanym malunkiem (mapa Warehouse) przy wyłączonym „Odtwarzaj”: zagrał
  szkic bazy → malunek Warehouse; zero zapisów / gniazda.
- [Z] częściowy render, zapis, zamknięcie bez zapisu; gracz-właściciel bez zakładki.
- Zrzuty: `dev/videos/scene-tab/` (`before-*` = wersja z HEAD, `after-*` = nowa, en + pl).
- Testów automatycznych moduł nie ma; `node --check` zmienionych plików i JSON-y języków OK.

Niezweryfikowane: podgląd gazety z niezapisanym tekstem w tej wersji (kod ścieżki bez zmian względem wcześniejszej,
sprawdzonej), Eksport WebM z niezapisanych wartości (ta sama rozdzielczość co Podgląd, nie odpalany), drugi klient-gracz
otwarty równolegle w trakcie podglądu (zamiast tego przechwycenie gniazda/ustawień), inne klasy arkusza sceny (stara droga),
generacja AI (płatna, nie uruchamiana).

Sprzątanie: flagi i prawa właściciela The Warehouse przywrócone, język klienta en, kopia modułu na lane 3 przywrócona
(0.1.0), serwer lane 3 zatrzymany, lock usunięty, slot oddany, karta przeglądarki zamknięta.

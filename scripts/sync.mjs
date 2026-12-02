/* Jedno miejsce na synchronizację modułu (porządki C6, przed migracją na bibliotekę moinen-sync).
   Każda sekcja ma kształt prymitywu, który ją zastąpi (dev-shared/sync-primitives.md §4); semantyka jest DOKŁADNIE
   ta sama co w kodzie sprzed porządków, więc migracja to zmiana tego pliku, a nie miejsc wywołań.
   - S2 role:     kto pisze / pilnuje obowiązków (dyżurny GM), czy jest aktywny GM
   - S9 settings: odczyt ustawień modułu (goły albo z wartością zastępczą)
   - S4 bus:      jeden router gniazda `module.sketch-reveal`
   - S10 scope:   worki hooków z jednym `dispose()` */
import { MODULE_ID } from "./config.mjs";

/* ---------------------------------------------------------------- S2 role */
/** Aktywny GM (pisarz ustawień świata i presetów) albo undefined/null, gdy żadnego nie ma. */
export const activeGM = () => game.users.activeGM;
/** Jeden GM pilnuje limitów czasu i końca „jednego przebiegu”: aktywny GM, a gdy go nie ma — każdy GM. */
export const isDutyGM = () => game.user.isGM && (game.users.activeGM?.id ?? game.user.id) === game.user.id;
/**
 * Czy ten klient może pominąć/zamknąć nakładkę: GM zawsze, gracz gdy preset pozwala (`playerSkip`) albo gdy nie ma
 * aktywnego GM-a (zniknął w trakcie — nikt nie zamknie nakładki za graczy).
 */
export const canSkipOverlay = (cfg) => game.user.isGM || !!cfg.playerSkip || !game.users.activeGM;

/* ---------------------------------------------------------------- S9 settings */
/** Goły odczyt (rzuca przed rejestracją — jak `game.settings.get`). */
export const getSetting = (key) => game.settings.get(MODULE_ID, key);
/** Odczyt odporny: wyjątek (np. przed rejestracją) → `fallback`. */
export const readSetting = (key, fallback) => { try { return game.settings.get(MODULE_ID, key); } catch { return fallback; } };

/* ---------------------------------------------------------------- S4 bus */
const SOCKET = `module.${MODULE_ID}`;
const handlers = new Map(); // action → fn(msg)

/** Obsługa wiadomości `{action, ...}`: fn(msg, senderId). Treść nie jest walidowana (robi to handler), ale `senderId`
 *  wstawia serwer (F3), więc można mu ufać — `fromGM(senderId)` zastępuje uwierzytelnienie zapisem ustawienia świata. */
export function busOn(action, fn) { handlers.set(action, fn); }
/** Nadawca wiadomości (id od serwera) jest GM-em. */
export const fromGM = (senderId) => !!game.users.get(senderId)?.isGM;
/** Rozgłoszenie do pozostałych klientów (nadawca nie dostaje własnej wiadomości). */
export function busEmit(msg) { game.socket.emit(SOCKET, msg); }
/** Jedyny `game.socket.on` modułu (wołany raz, w `ready`). */
export function busListen() {
  game.socket.on(SOCKET, (msg, senderId) => {
    if (!msg || typeof msg !== "object") return;
    handlers.get(msg.action)?.(msg, senderId);
  });
}

/* ---------------------------------------------------------------- S10 scope */
/** Worek hooków: `on`/`once` jak `Hooks.on`/`Hooks.once` (zwracają id), `dispose()` odpina wszystkie naraz. */
export function scope() {
  const hooks = [];
  return {
    on(name, fn) { const id = Hooks.on(name, fn); hooks.push([name, id]); return id; },
    once(name, fn) { const id = Hooks.once(name, fn); hooks.push([name, id]); return id; },
    dispose() { for (const [name, id] of hooks.splice(0)) Hooks.off(name, id); },
  };
}
/** Hooki na całe życie strony (nigdy nie odpinane — jak dotąd); jeden worek zamiast rozsianych `Hooks.on`. */
export const life = scope();

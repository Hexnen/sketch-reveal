# Źródła panoram

Warstwy (sky / far / mid / front, 2400×1029 WebP; `noc/blimp.webp` — sterowiec) skopiowane bajt w bajt z pięciu
artefaktów właściciela z 2026-12-09 (malowane panoramy z paralaksą), bez ponownego kodowania (oryginały są już WebP ~q82;
ponowne kodowanie dawało ~15% przy stracie jakości):

| katalog     | artefakt                          |
|-------------|-----------------------------------|
| `rzeka`     | Nowy Jork nad rzeką               |
| `kamienice` | Nowy Jork, dzielnica kamienic     |
| `zatoka`    | Panorama miasta nad zatoką        |
| `noc`       | Panorama miasta nocą              |
| `slonce`    | Słoneczne miasto drapaczy chmur   |

Głębie i atmosfera presetów (`scripts/fx/panorama-samples.mjs`) odtwarzają wartości z oryginalnych stron.
Uwaga: nocne niebo zawiera znak nietoperza, a środkowy plan słonecznego miasta napis „DAILY PLANET” (motywy z cudzych
marek) — przy publicznym repo do rozważenia.

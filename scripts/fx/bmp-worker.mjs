/* Wątek roboczy „obrazu BMP” (player.mjs, loadPic): ImageBitmap nieprzezroczystego obrazu → plik BMP (32 bit, bez kompresji,
   wiersze od góry) z tymi samymi pikselami. <img> z takiego pliku daje w rysunkach 2D bajt w bajt to samo co <img> z oryginału
   (zmierzone 2026-12-04 na przykładach: rozmiar 1:1, 0,58 i 0,28 — także przy dużym pomniejszeniu, gdzie rysunek z ImageBitmap
   daje inne piksele), ale pierwszy rysunek na płótnie CPU nie dekoduje WebP synchronicznie w wątku głównym (~70–100 ms przy
   2752 px), tylko kopiuje piksele (~20 ms).
   Wejście {id, bmp}; wyjście {id, blob} albo {id, error}. */
self.onmessage = (e) => {
  const { id, bmp } = e.data ?? {};
  try {
    const w = bmp.width, h = bmp.height, g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    bmp.close();
    const px = g.getImageData(0, 0, w, h).data;
    // BITMAPFILEHEADER (14) + BITMAPV4HEADER (108): BI_BITFIELDS z maskami BGRA, wysokość ujemna = wiersze od góry, sRGB
    const H0 = 14 + 108, buf = new ArrayBuffer(H0 + w * h * 4), dv = new DataView(buf), u8 = new Uint8Array(buf);
    dv.setUint16(0, 0x4d42, true); dv.setUint32(2, buf.byteLength, true); dv.setUint32(10, H0, true);
    dv.setUint32(14, 108, true); dv.setInt32(18, w, true); dv.setInt32(22, -h, true); dv.setUint16(26, 1, true); dv.setUint16(28, 32, true);
    dv.setUint32(30, 3, true); dv.setUint32(34, w * h * 4, true);
    dv.setUint32(54, 0x00ff0000, true); dv.setUint32(58, 0x0000ff00, true); dv.setUint32(62, 0x000000ff, true); dv.setUint32(66, 0xff000000, true);
    dv.setUint32(70, 0x73524742, true); // "sRGB"
    for (let i = 0, o = H0; i < px.length; i += 4, o += 4) { u8[o] = px[i + 2]; u8[o + 1] = px[i + 1]; u8[o + 2] = px[i]; u8[o + 3] = px[i + 3]; }
    self.postMessage({ id, blob: new Blob([buf], { type: "image/bmp" }) });
  } catch (x) {
    try { bmp?.close(); } catch { /* */ }
    self.postMessage({ id, error: String(x?.message ?? x) });
  }
};

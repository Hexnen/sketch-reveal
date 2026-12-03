/* Wątek roboczy maski śladu szkicu (residue.mjs): wejście {id, src (http/blob URL) | bmp (ImageBitmap)}, wyjście
   {id, blob (PNG maski: czerń + alfa 255 − L), maxErr} albo {id, err}. Obliczenia bez zmian względem dawnego workera z blob: URL. */
self.onmessage = async (e) => {
  const { id } = e.data ?? {};
  try {
    const bmp = e.data.bmp || await createImageBitmap(await (await fetch(e.data.src)).blob());
    const w = bmp.width, h = bmp.height, c = new OffscreenCanvas(w, h);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0); bmp.close();
    const d = g.getImageData(0, 0, w, h), a = d.data;
    let err = 0;
    for (let o = 0; o < a.length; o += 4) {
      const r = a[o], gg = a[o + 1], b = a[o + 2];
      const mx = r > gg ? (r > b ? r : b) : (gg > b ? gg : b), mn = r < gg ? (r < b ? r : b) : (gg < b ? gg : b);
      const L = (mx + mn + 1) >> 1, e1 = mx - L > L - mn ? mx - L : L - mn;
      if (e1 > err) err = e1;
      a[o] = 0; a[o + 1] = 0; a[o + 2] = 0; a[o + 3] = 255 - L;
    }
    g.putImageData(d, 0, 0);
    self.postMessage({ id, blob: await c.convertToBlob({ type: "image/png" }), maxErr: err });
  } catch (x) { self.postMessage({ id, err: String(x) }); }
};

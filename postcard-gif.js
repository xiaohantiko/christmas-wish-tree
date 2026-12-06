import { GIFEncoder, quantize, applyPalette } from './vendor/gifenc/gifenc.esm.js';

export async function encodeTreeGif(postcard, { signal, onProgress }) {
  const { canvas } = postcard;
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  const gif = GIFEncoder();
  const frameCount = 40;
  const delay = 100;
  let palette;
  let previous;
  for (let i = 0; i < frameCount; i++) {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError');
    postcard.draw(i * delay / 1000);
    const { data } = ctx.getImageData(0, 0, width, height);
    palette ??= quantize(data, 255);
    const pixels = applyPalette(data, palette);
    if (previous) {
      // Readers retain the previous picture wherever the transparent index is used.
      for (let pixel = 0; pixel < pixels.length; pixel++) {
        const color = pixels[pixel];
        if (color === previous[pixel]) pixels[pixel] = 255;
        previous[pixel] = color;
      }
      gif.writeFrame(pixels, width, height, { delay, dispose: 1, transparent: true, transparentIndex: 255 });
    } else {
      previous = pixels;
      const globalPalette = Array.from({ length: 256 }, (_, index) => palette[index] || [0, 0, 0]);
      gif.writeFrame(pixels, width, height, { palette: globalPalette, delay, dispose: 1, repeat: 0 });
    }
    onProgress((i + 1) / frameCount);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  gif.finish();
  return new File([gif.bytesView()], '圣诞星愿树.gif', { type: 'image/gif' });
}

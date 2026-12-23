import { renderSticker } from './sticker-canvas';

describe('the white edge', () => {
  it('is filled in around a dot smaller than itself', async () => {
    const source = new OffscreenCanvas(100, 100);
    const from = source.getContext('2d')!;
    from.fillRect(0, 0, 60, 100);
    from.fillRect(98, 50, 2, 2);
    const sticker = await createImageBitmap(
      await renderSticker(await source.convertToBlob(), { size: 256, outline: true, caption: '' }));
    const ctx = new OffscreenCanvas(256, 256).getContext('2d')!;
    ctx.drawImage(sticker, 0, 0);
    // The picture fills 256 less a margin of 11 all round.
    const at = (v: number) => 11 + (v / 100) * 234;
    for (let dx = -4; dx <= 4; dx++) {
      expect(ctx.getImageData(Math.round(at(99)) + dx, Math.round(at(51)), 1, 1).data[3])
        .withContext(`${dx} px from the dot`).toBeGreaterThan(250);
    }
  });
});

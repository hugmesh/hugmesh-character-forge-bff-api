import { Frame, encodeApng } from './apng';

function frame(paint: (x: number, y: number) => [number, number, number, number], width = 16, height = 8): Frame {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set(paint(x, y), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

/** What the browser itself makes of the file. */
async function decode(blob: Blob): Promise<{ frames: Uint8ClampedArray[]; ms: number }> {
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/png' });
  await decoder.tracks.ready;
  await decoder.completed;
  const frames: Uint8ClampedArray[] = [];
  let ms = 0;
  for (let i = 0; i < decoder.tracks.selectedTrack!.frameCount; i++) {
    const { image } = await decoder.decode({ frameIndex: i });
    ms = (image.duration ?? 0) / 1000;
    const canvas = new OffscreenCanvas(image.displayWidth, image.displayHeight);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
    image.close();
  }
  return { frames, ms };
}

describe('encodeApng', () => {
  it('plays back every frame at the given pace, see-through parts included', async () => {
    const colours: [number, number, number, number][] = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]];
    const blob = await encodeApng(colours.map((c, i) => frame(x => (x > i ? c : [0, 0, 0, 0]))), 100);
    const { frames, ms } = await decode(blob);
    expect(blob.type).toBe('image/png');
    expect(frames.length).toBe(3);
    expect(ms).toBe(100);
    frames.forEach((data, i) => {
      expect([...data.slice(0, 4)]).withContext(`frame ${i} is clear on the left`).toEqual([0, 0, 0, 0]);
      expect([...data.slice(12 * 4, 12 * 4 + 4)]).toEqual(colours[i]);
    });
  });

  it('keeps many colours close to what they were', async () => {
    const source = frame((x, y) => [x * 4, y * 4, 255 - x * 2, 255], 64, 64);
    const { frames: [got] } = await decode(await encodeApng([source], 100));
    let worst = 0;
    source.data.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - got[i]))));
    expect(worst).toBeLessThanOrEqual(24);
  });

  it('copes with an empty picture and refuses frames of different sizes', async () => {
    const clear = frame(() => [0, 0, 0, 0]);
    expect((await decode(await encodeApng([clear], 100))).frames.length).toBe(1);
    await expectAsync(encodeApng([clear, frame(() => [0, 0, 0, 0], 4, 4)], 100)).toBeRejected();
    await expectAsync(encodeApng([], 100)).toBeRejected();
  });
});

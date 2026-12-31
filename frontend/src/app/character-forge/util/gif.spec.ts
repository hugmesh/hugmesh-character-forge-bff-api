import { encodeGif } from './gif';
import { Frame } from './palette';

function frame(side: number, paint: (x: number, y: number) => number[]): Frame {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let p = 0; p < side * side; p++) {
    data.set(paint(p % side, Math.floor(p / side)), p * 4);
  }
  return { data, width: side, height: side };
}

/** What the browser itself makes of the file. */
async function decode(blob: Blob) {
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
  await decoder.tracks.ready;
  await decoder.completed;
  const frames: Uint8ClampedArray[] = [];
  let ms = 0;
  for (let frameIndex = 0; frameIndex < decoder.tracks.selectedTrack!.frameCount; frameIndex++) {
    const { image } = await decoder.decode({ frameIndex });
    ms = (image.duration ?? 0) / 1000;
    const ctx = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    frames.push(ctx.getImageData(0, 0, image.displayWidth, image.displayHeight).data);
    image.close();
  }
  return { frames, ms, loops: decoder.tracks.selectedTrack!.repetitionCount };
}

describe('encodeGif', () => {
  it('plays every frame for ever, and nothing of one stays in the next', async () => {
    const blob = encodeGif([0, 1, 2].map(i => frame(16, x => (x >> 2 === i ? [250, 40 * i, 0, 255] : [0, 0, 0, 0]))), 90);
    const { frames, ms, loops } = await decode(blob);
    expect([blob.type, frames.length, ms, loops]).toEqual(['image/gif', 3, 90, Infinity]);
    frames.forEach((data, i) => [0, 1, 2].forEach(at =>
      expect([...data.slice(at * 16, at * 16 + 4)]).toEqual(at === i ? [250, 40 * i, 0, 255] : [0, 0, 0, 0])));
  });

  it('survives a picture that fills its table of patterns many times', async () => {
    let seed = 7;
    const noise = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255;
    const source = frame(200, () => { const v = noise() & 0xe0; return [v, noise() & 0xc0, 128, 255]; });
    const { frames: [got] } = await decode(encodeGif([source], 100));
    expect(source.data.every((v, i) => Math.abs(v - got[i]) <= 8)).toBeTrue();
  });

  it('makes a half-transparent pixel one or the other, and refuses frames of different sizes', async () => {
    const { frames: [got] } = await decode(encodeGif([frame(4, x => [9, 9, 9, x < 2 ? 100 : 160])], 100));
    expect([got[3], got[15]]).toEqual([0, 255]);
    expect(() => encodeGif([frame(4, () => [0, 0, 0, 0]), frame(5, () => [0, 0, 0, 0])], 100)).toThrow();
    expect(() => encodeGif([], 100)).toThrow();
  });
});

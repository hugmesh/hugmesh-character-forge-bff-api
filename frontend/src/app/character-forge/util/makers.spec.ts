import { EXPRESSIONS } from '../models/char3d-config';
import { FACE_GROUPS, readFaceControl, writeFaceControl } from '../models/face-controls';
import { EXPRESSION_PRESETS, POSE_GROUPS, POSE_RANGES, editablePose, normalizePose } from './expression-pose';
import { humanise, partLabel } from './labels';
import { readFace, writeFace } from './face-map';
import { opaqueBounds, renderSticker } from './sticker-canvas';
import { crc32, safeFileName, zip } from './zip';

describe('expression poses', () => {
  it('has a preset for all ten named expressions, each inside the engine ranges', () => {
    expect(Object.keys(EXPRESSION_PRESETS)).toEqual([...EXPRESSIONS]);
    for (const [name, pose] of Object.entries(EXPRESSION_PRESETS)) {
      expect(normalizePose(pose)).withContext(`${name} is changed by the clamp`).toEqual(pose);
    }
  });

  it('gives every slider a range its resting value fits', () => {
    for (const c of POSE_GROUPS.flatMap(g => g.controls)) {
      const [lo, hi] = POSE_RANGES[c.key];
      expect(c.rest >= lo && c.rest <= hi).withContext(c.key).toBeTrue();
    }
  });

  it('spreads eye_open onto both eyes, keeping an eye set on its own', () => {
    expect(editablePose({ eye_open: 0.9 })).toEqual({ eye_l: 0.9, eye_r: 0.9 });
    expect(editablePose({ eye_l: 0.08 })).toEqual({ eye_l: 0.08, eye_r: 1 });
  });

  it('drops and clamps what storage may have mangled', () => {
    expect(normalizePose({ mouth: 9, eye_l: 'x', head_tilt: NaN, evil: 1, blush: 1, closed: 'no' }))
      .toEqual({ mouth: 1 });
    expect(normalizePose(null)).toEqual({});
  });
});

describe('face controls', () => {
  const all = FACE_GROUPS.flatMap(g => g.controls);

  it('reads back what it wrote, for every slider', () => {
    for (const c of all) {
      expect(readFaceControl(undefined, c)).toBe(c.kind === 'scale' ? 1 : 0);
      expect(readFaceControl(writeFaceControl(undefined, c, c.max), c)).withContext(c.id).toBe(c.max);
    }
  });

  it('keeps the other joints and the other axes', () => {
    const height = all.find(c => c.id === 'eye-height')!;
    const rig = writeFaceControl(
      { jaw: { offset: [0, 0.01, 0] }, eye_l: { scale: [1.3, 1, 1], offset: [0, 0, 0.01] } }, height, 1.5);
    expect(rig.jaw).toEqual({ offset: [0, 0.01, 0] });
    expect(rig.eye_l).toEqual({ scale: [1.3, 1.5, 1], offset: [0, 0, 0.01] });
  });
});

describe('labels', () => {
  it('turns ids into words', () => {
    expect(humanise('innerMuzzle')).toBe('Inner muzzle');
    expect(partLabel('tail_wolf_bushy_01', 'tail')).toBe('Wolf bushy');
    expect(partLabel('ears_cat_02', 'ears')).toBe('Cat 2');
    expect(partLabel('hair_01', 'hair')).toBe('Hair');
  });
});

describe('stickers', () => {
  async function picture(side: number): Promise<Blob> {
    const c = document.createElement('canvas');
    c.width = c.height = side;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c02020';
    ctx.fillRect(10, 20, 20, 40);
    return new Promise(r => c.toBlob(b => r(b!), 'image/png'));
  }

  async function pixels(blob: Blob) {
    const image = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return { size: image.width, data: ctx.getImageData(0, 0, c.width, c.height).data };
  }

  it('trims, centres and edges the character on a transparent square', async () => {
    const { size, data } = await pixels(
      await renderSticker(await picture(100), { size: 256, outline: true, caption: '' }));
    expect(size).toBe(256);
    const at = (x: number, y: number) => Array.from(data.slice((y * 256 + x) * 4, (y * 256 + x) * 4 + 4));
    expect(at(0, 0)[3]).withContext('corner is transparent').toBe(0);
    expect(at(128, 128)).withContext('artwork in the middle').toEqual([192, 32, 32, 255]);
    const box = opaqueBounds(data, 256, 256)!;
    expect(Math.abs(box.x - (256 - box.x - box.w))).toBeLessThan(3);
    expect(at(128, box.y + 3)).withContext('white edge').toEqual([255, 255, 255, 255]);
  });

  it('still says where the mouth is after trimming, scaling and padding', async () => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 100;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c02020';
    ctx.fillRect(110, 20, 40, 60);
    ctx.fillStyle = '#0000ff'; // the mouth
    ctx.fillRect(120, 50, 20, 10);
    const raw = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'));
    const noted = await writeFace(raw, { mouth: [0.6, 0.5, 0.1, 0.1], eyes: [], line: '#112233', skin: null });
    for (const caption of ['', 'Hello']) {
      const sticker = await renderSticker(noted, { size: 256, outline: true, caption });
      const { mouth: [x, y, w, h] } = readFace(await sticker.arrayBuffer())!.face;
      const { data } = await pixels(sticker);
      const blue = (fx: number, fy: number) => {
        const i = (Math.round(fy * 256) * 256 + Math.round(fx * 256)) * 4;
        return data[i + 2] > 200 && data[i] < 60;
      };
      const pad = 3 / 256;
      for (const [fx, fy] of [[x + pad, y + pad], [x + w - pad, y + h - pad]]) {
        expect(blue(fx, fy)).withContext('inside the mouth').toBeTrue();
      }
      for (const [fx, fy] of [[x - pad, y + h / 2], [x + w + pad, y + h / 2], [x + w / 2, y - pad], [x + w / 2, y + h + pad]]) {
        expect(blue(fx, fy)).withContext('beside the mouth').toBeFalse();
      }
    }
    const unnoted = await renderSticker(raw, { size: 256, outline: true, caption: '' });
    expect(readFace(await unnoted.arrayBuffer())).toBeNull();
  });

  it('draws a caption under the character, and refuses a blank picture', async () => {
    const plain = await pixels(await renderSticker(await picture(100), { size: 256, outline: false, caption: '' }));
    const captioned = await pixels(await renderSticker(await picture(100), { size: 256, outline: false, caption: 'Hello' }));
    // The caption's ink colour, which the red figure does not contain.
    const ink = (d: Uint8ClampedArray) => {
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        n += d[i] === 0x1d && d[i + 1] === 0x1a && d[i + 2] === 0x2b && d[i + 3] === 255 ? 1 : 0;
      }
      return n;
    };
    expect(ink(plain.data)).toBe(0);
    expect(ink(captioned.data)).toBeGreaterThan(100);
    const blank = document.createElement('canvas');
    const blob = await new Promise<Blob>(r => blank.toBlob(b => r(b!)));
    await expectAsync(renderSticker(blob, { size: 64, outline: true, caption: '' })).toBeRejected();
  });
});

describe('zip', () => {
  it('matches the reference CRC and writes one record per file', async () => {
    const data = new TextEncoder().encode('123456789');
    expect(crc32(data)).toBe(0xcbf43926);
    const bytes = new DataView(await zip([{ name: 'a.txt', data }, { name: 'b.txt', data }]).arrayBuffer());
    expect(bytes.getUint32(0, true)).toBe(0x04034b50);
    const end = bytes.byteLength - 22;
    expect(bytes.getUint32(end, true)).toBe(0x06054b50);
    expect(bytes.getUint16(end + 10, true)).toBe(2);
    expect(bytes.getUint32(bytes.getUint32(end + 16, true), true)).toBe(0x02014b50);
  });

  it('makes safe, distinct file names', () => {
    const taken = new Set<string>();
    expect(safeFileName('../My Face!', taken)).toBe('my-face');
    expect(safeFileName('my face', taken)).toBe('my-face-2');
    expect(safeFileName('☃', taken)).toBe('sticker');
  });
});

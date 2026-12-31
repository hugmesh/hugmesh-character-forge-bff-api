import { Frame, bucket, sharedPalette } from './palette';

/**
 * Animated GIFs, made in the browser: the one moving picture that every chat plays.
 *
 * A GIF pixel is there or it is not, so a half-transparent one becomes whichever is nearer. All frames share one
 * palette, whose entry 0 means "nothing here".
 *
 * The same file lives in the other character maker (hugmesh-character-studio-ui and hugmesh-character-forge-bff-api).
 * Change both.
 */
export function encodeGif(frames: readonly Frame[], frameMs: number): Blob {
  const [first] = frames;
  if (!first || frames.some(f => f.width !== first.width || f.height !== first.height)) {
    throw new Error('an animation needs frames of one size');
  }
  const { width, height } = first;
  const solid = frames.map(f => ({ ...f, data: withoutHalves(f.data) }));
  const { palette, indexOf } = sharedPalette(solid);
  const table = new Uint8Array(256 * 3);
  palette.forEach(([r, g, b], i) => table.set([r, g, b], i * 3));
  const parts: Uint8Array[] = [
    ascii('GIF89a'), Uint8Array.of(...u16(width), ...u16(height), 0xf7, 0, 0), table,
    Uint8Array.of(0x21, 0xff, 11), ascii('NETSCAPE2.0'), Uint8Array.of(3, 1, 0, 0, 0), // for ever
  ];
  for (const { data } of solid) {
    const pixels = new Uint8Array(width * height);
    for (let p = 0, i = 0; p < pixels.length; p++, i += 4) {
      pixels[p] = indexOf.get(bucket(data[i], data[i + 1], data[i + 2], data[i + 3])) ?? 0;
    }
    parts.push(
      // Clear the picture before the next one (2 << 2); entry 0 is see-through (1). Time counts in 1/100 s.
      Uint8Array.of(0x21, 0xf9, 4, (2 << 2) | 1, ...u16(Math.max(2, Math.round(frameMs / 10))), 0, 0),
      Uint8Array.of(0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0), lzw(pixels));
  }
  parts.push(Uint8Array.of(0x3b));
  return new Blob(parts as BlobPart[], { type: 'image/gif' });
}

function withoutHalves(from: Uint8ClampedArray): Uint8ClampedArray {
  const data = new Uint8ClampedArray(from);
  for (let i = 3; i < data.length; i += 4) {
    data[i] = data[i] < 128 ? 0 : 255;
  }
  return data;
}

const CLEAR = 256;
const END = 257;

/** GIF's own packing, 8 bits a pixel, in blocks of at most 255 bytes. */
function lzw(pixels: Uint8Array): Uint8Array {
  const out: number[] = [8];
  let block: number[] = [];
  let bits = 0;
  let held = 0;
  let width = 9;
  let next = END + 1;
  let known = new Map<number, number>();
  const flush = () => {
    if (block.length) {
      out.push(block.length);
      for (const b of block) {
        out.push(b);
      }
      block = [];
    }
  };
  const put = (byte: number) => {
    block.push(byte);
    if (block.length === 255) {
      flush();
    }
  };
  const write = (code: number) => {
    bits |= code << held;
    held += width;
    while (held >= 8) {
      put(bits & 255);
      bits >>>= 8;
      held -= 8;
    }
  };
  write(CLEAR);
  let run = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const longer = (run << 8) | pixels[i];
    const code = known.get(longer);
    if (code !== undefined) {
      run = code;
      continue;
    }
    write(run);
    if (next === 4096) {
      write(CLEAR);
      known = new Map();
      width = 9;
      next = END + 1;
    } else {
      if (next === 1 << width) {
        width++;
      }
      known.set(longer, next++);
    }
    run = pixels[i];
  }
  write(run);
  write(END);
  if (held > 0) {
    put(bits & 255);
  }
  flush();
  out.push(0);
  return Uint8Array.from(out);
}

const u16 = (v: number) => [v & 255, (v >>> 8) & 255];
const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));

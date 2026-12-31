/** One picture of an animation: RGBA, four bytes a pixel. */
export interface Frame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const COLOURS = 256;

export type Rgba = [number, number, number, number];

/** 5 bits a channel: close enough to group by, few enough to count. */
export const bucket = (r: number, g: number, b: number, a: number) =>
  a < 8 ? 0 : ((r >> 3) << 15) | ((g >> 3) << 10) | ((b >> 3) << 5) | (a >> 3) | 0;

/** Median cut over every colour in every frame. Entry 0 is fully transparent. */
export function sharedPalette(frames: readonly Frame[]): { palette: Rgba[]; indexOf: Map<number, number> } {
  const seen = new Map<number, { n: number; c: Rgba }>();
  for (const { data } of frames) {
    for (let i = 0; i < data.length; i += 4) {
      const key = bucket(data[i], data[i + 1], data[i + 2], data[i + 3]);
      const hit = seen.get(key);
      if (hit) {
        hit.n++;
      } else {
        seen.set(key, { n: 1, c: [data[i], data[i + 1], data[i + 2], data[i + 3]] });
      }
    }
  }
  seen.delete(0);
  type Entry = { key: number; n: number; c: Rgba };
  const spread = (box: Entry[]) => {
    let channel = 0, range = -1;
    for (let ch = 0; ch < 4; ch++) {
      let lo = 255, hi = 0;
      for (const e of box) {
        lo = Math.min(lo, e.c[ch]);
        hi = Math.max(hi, e.c[ch]);
      }
      if (hi - lo > range) {
        range = hi - lo;
        channel = ch;
      }
    }
    return { box, channel, range };
  };
  const boxes = seen.size ? [spread([...seen].map(([key, v]) => ({ key, ...v })))] : [];
  while (boxes.length < COLOURS - 1) {
    const widest = boxes.reduce((a, b) => (b.box.length > 1 && b.range > a.range ? b : a), { box: [], channel: 0, range: 0 } as ReturnType<typeof spread>);
    if (widest.range === 0) {
      break;
    }
    const sorted = widest.box.sort((a, b) => a.c[widest.channel] - b.c[widest.channel]);
    const half = sorted.length >> 1;
    boxes.splice(boxes.indexOf(widest), 1, spread(sorted.slice(0, half)), spread(sorted.slice(half)));
  }
  const palette: Rgba[] = [[0, 0, 0, 0]];
  const indexOf = new Map<number, number>([[0, 0]]);
  for (const { box } of boxes) {
    const total = box.reduce((n, e) => n + e.n, 0);
    const mean = (ch: number) => Math.round(box.reduce((s, e) => s + e.c[ch] * e.n, 0) / total);
    box.forEach(e => indexOf.set(e.key, palette.length));
    palette.push([mean(0), mean(1), mean(2), mean(3)]);
  }
  return { palette, indexOf };
}

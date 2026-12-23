/**
 * A minimal ZIP writer (stored, no compression: PNGs do not shrink further), so
 * a sticker set downloads as one file without a library.
 *
 * The same file lives in hugmesh-character-studio-ui
 * (src/app/character-studio/util/zip.ts). Change both.
 */
export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

let table: Uint32Array | null = null;

export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A file name every system accepts, unique within `taken`. */
export function safeFileName(name: string, taken: Set<string> = new Set()): string {
  const base = name.normalize('NFKD').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-')
    .toLowerCase().slice(0, 40) || 'sticker';
  let candidate = base;
  for (let n = 2; taken.has(candidate); n++) {
    candidate = `${base}-${n}`;
  }
  taken.add(candidate);
  return candidate;
}

export function zip(entries: readonly ZipEntry[]): Blob {
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    // 20: version needed; 0x0800: UTF-8 names; 0: stored; 0x21: 1980-01-01.
    const common = [u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc32(entry.data)),
      u32(entry.data.length), u32(entry.data.length), u16(name.length), u16(0)];
    const local = join([u32(0x04034b50), ...common, name]);
    parts.push(local, new Uint8Array(entry.data));
    directory.push(join([u32(0x02014b50), u16(20), ...common, u16(0), u16(0), u16(0), u32(0),
      u32(offset), name]));
    offset += local.length + entry.data.length;
  }
  const central = join(directory);
  const end = join([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(central.length), u32(offset), u16(0)]);
  return new Blob([...parts, central, end], { type: 'application/zip' });
}

function u16(v: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
}

function u32(v: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
}

function join(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

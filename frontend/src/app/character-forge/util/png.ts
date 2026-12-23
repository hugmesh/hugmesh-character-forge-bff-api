/** base64 → PNG Blob, without fetching a data: URL (this app's CSP refuses that). */
export function base64ToPng(base64: string | null | undefined): Blob {
  if (!base64) {
    return new Blob([], { type: 'image/png' }); // isPng() rejects it
  }
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}

/** True when the blob really starts with the 8-byte PNG signature. */
export async function isPng(blob: Blob): Promise<boolean> {
  if (blob.size < 8) {
    return false;
  }
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return sig.every((b, i) => head[i] === b);
}

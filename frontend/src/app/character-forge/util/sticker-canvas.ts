import { FaceBox, FaceMap, readFace, writeFace } from './face-map';
import { encodeGif } from './gif';
import { Frame } from './palette';

/**
 * Turns a transparent PNG of a character into a finished sticker: trimmed to
 * what is drawn, centred, with an optional white die-cut edge and a caption.
 *
 * The same file lives in hugmesh-character-studio-ui
 * (src/app/character-studio/util/sticker-canvas.ts): native federation forbids
 * importing across remotes. Change both. (Drawings, `renderStickerSvg`, are only there.)
 */
export interface StickerStyle {
  /** Side of the square result in pixels. */
  size: number;
  /** Draw the white die-cut edge. */
  outline: boolean;
  /** Text under the character; blank for none. */
  caption: string;
}

interface Drawing {
  canvas: HTMLCanvasElement;
  /** Where a box of the source picture ended up, both as 0..1 fractions. */
  place: (box: FaceBox) => FaceBox;
}

interface Bounds { x: number; y: number; w: number; h: number }

/** The mesh refuses a sticker over 1 MB. */
export const STICKER_MAX_BYTES = 1024 * 1024;
export const MAX_CAPTION = 24;

const OUTLINE_STEPS = 32;

export async function renderSticker(source: Blob, style: StickerStyle): Promise<Blob> {
  const face = readFace(await source.arrayBuffer())?.face;
  const image = await createImageBitmap(source);
  try {
    const box = drawnBox([image]);
    let size = style.size;
    for (;;) {
      const { canvas: drawn, place } = draw(image, { ...style, size }, box);
      // Drawing on a canvas loses the note that says where the face is.
      const moved: FaceMap | null = face
        ? { ...face, mouth: place(face.mouth), eyes: face.eyes.map(place) } : null;
      const blob = await writeFace(await toPng(drawn), moved);
      // Halving is enough: a 256 px sticker cannot reach the cap.
      if (blob.size <= STICKER_MAX_BYTES || size <= 128) {
        return blob;
      }
      size = Math.round(size / 2);
    }
  } finally {
    image.close();
  }
}

/**
 * The same finish for a moving sticker. Every frame is trimmed alike, so the
 * character moves inside the sticker and the sticker itself holds still.
 */
export async function renderMovingSticker(sources: readonly Blob[], style: StickerStyle, frameMs: number): Promise<Blob> {
  const images = await Promise.all(sources.map(s => createImageBitmap(s)));
  try {
    const box = drawnBox(images);
    let size = style.size;
    for (;;) {
      const frames: Frame[] = images.map(image =>
        context(draw(image, { ...style, size }, box).canvas).getImageData(0, 0, size, size));
      const blob = encodeGif(frames, frameMs);
      if (blob.size <= STICKER_MAX_BYTES || size <= 128) {
        return blob;
      }
      size = Math.round(size * 0.8);
    }
  } finally {
    images.forEach(image => image.close());
  }
}

/** The smallest box holding every visible pixel, or null for a blank picture. */
export function opaqueBounds(
  data: Uint8ClampedArray, width: number, height: number,
): Bounds | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** What is drawn in any of the pictures. */
function drawnBox(images: readonly ImageBitmap[]): Bounds {
  const { width, height } = images[0];
  const probe = canvas(width, height);
  const ctx = context(probe);
  images.forEach(image => ctx.drawImage(image, 0, 0));
  const box = opaqueBounds(ctx.getImageData(0, 0, width, height).data, width, height);
  if (!box) {
    throw new Error('the picture is empty');
  }
  return box;
}

/** Where everything goes on the finished sticker. */
function layout(style: StickerStyle, box: Bounds) {
  const { size } = style;
  const caption = style.caption.trim().slice(0, MAX_CAPTION);
  const edge = style.outline ? Math.round(size * 0.022) : 0;
  const margin = edge + Math.round(size * 0.02);
  const captionSpace = caption ? Math.round(size * 0.17) : 0;

  const room = { w: size - margin * 2, h: size - margin * 2 - captionSpace };
  const scale = Math.min(room.w / box.w, room.h / box.h);
  const w = box.w * scale;
  const h = box.h * scale;
  const x = (size - w) / 2;
  const y = margin + (room.h - h) / 2;
  return { size, caption, edge, scale, x, y, w, h, captionY: size - margin - captionSpace * 0.42 };
}

function draw(image: ImageBitmap, style: StickerStyle, box: Bounds): Drawing {
  const { size, caption, edge, scale, x, y, w, h, captionY } = layout(style, box);

  const place = ([bx, by, bw, bh]: FaceBox): FaceBox => [
    ((bx * image.width - box.x) * scale + x) / size, ((by * image.height - box.y) * scale + y) / size,
    (bw * image.width * scale) / size, (bh * image.height * scale) / size];

  const figure = canvas(size, size);
  const figureCtx = context(figure);
  figureCtx.imageSmoothingQuality = 'high';
  figureCtx.drawImage(image, box.x, box.y, box.w, box.h, x, y, w, h);
  if (caption) {
    drawCaption(figureCtx, caption, size, captionY);
  }
  if (!edge) {
    return { canvas: figure, place };
  }

  // The edge is the artwork's own outline, stamped around a circle and filled
  // with white, then the artwork on top.
  const out = canvas(size, size);
  const ctx = context(out);
  for (let i = 0; i < OUTLINE_STEPS; i++) {
    const angle = (i / OUTLINE_STEPS) * Math.PI * 2;
    ctx.drawImage(figure, Math.cos(angle) * edge, Math.sin(angle) * edge);
    // And halfway in, or a dot smaller than the edge gets a ring round nothing.
    ctx.drawImage(figure, Math.cos(angle) * edge / 2, Math.sin(angle) * edge / 2);
  }
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(figure, 0, 0);
  return { canvas: out, place };
}

const CAPTION_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** Sets the font on `ctx` as well. */
function captionSize(ctx: CanvasRenderingContext2D, text: string, size: number): number {
  let px = Math.round(size * 0.13);
  ctx.font = `700 ${px}px ${CAPTION_FONT}`;
  const width = ctx.measureText(text).width;
  const room = size * 0.88;
  if (width > room) {
    px = Math.max(10, Math.floor((px * room) / width));
    ctx.font = `700 ${px}px ${CAPTION_FONT}`;
  }
  return px;
}

function drawCaption(ctx: CanvasRenderingContext2D, text: string, size: number, y: number): void {
  const px = captionSize(ctx, text, size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = px * 0.28;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(text, size / 2, y);
  ctx.fillStyle = '#1d1a2b';
  ctx.fillText(text, size / 2, y);
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el;
}

function context(el: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = el.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('this browser cannot draw on a canvas');
  }
  return ctx;
}

function toPng(el: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    el.toBlob(b => (b ? resolve(b) : reject(new Error('the sticker could not be encoded'))), 'image/png');
  });
}

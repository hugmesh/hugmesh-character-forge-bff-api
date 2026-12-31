import { TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { EXPRESSIONS, ForgeExpression } from '../models/char3d-config';
import { EngineBridgeService, StickerFraming } from '../services/engine-bridge.service';
import { ExpressionLibraryService } from '../services/expression-library.service';
import { ForgeStateService } from '../services/forge-state.service';
import { StickerPackService } from '../services/sticker-pack.service';
import { ExpressionPose } from '../util/expression-pose';
import { base64ToPng } from '../util/png';
import { MAX_CAPTION, renderMovingSticker, renderSticker } from '../util/sticker-canvas';
import { safeFileName, zip } from '../util/zip';

/** One sticker on the sheet. `raw` is the engine's pictures (one if it holds still), `blob` the finished one. */
export interface StickerTile {
  id: string;
  title: string;
  /** The named expression the mesh files it under. */
  filedUnder: ForgeExpression;
  caption: string;
  raw: readonly Blob[];
  blob: Blob;
  url: string;
  note: string;
  failed: boolean;
  saving: boolean;
}

interface Subject {
  id: string;
  title: string;
  filedUnder: ForgeExpression;
  pose?: ExpressionPose;
}

const RENDER_SIZE = 512;
/** A moving sticker holds many pictures and must stay under the same limit. */
const MOVING_SIZE = 320;
/** The engine's movement repeats after 3.2 s (character_life.gd LOOP). */
const FRAMES = 32;
const FRAME_MS = 100;

/**
 * Makes a sticker of the character for every expression: the ten named ones
 * and the user's own. The engine renders transparent pictures; the edge, the
 * caption, the download and the zip all happen in this browser. Saving to the
 * account is the only step that sends anything.
 */
@Component({
  selector: 'snap-sticker-maker',
  standalone: true,
  imports: [TitleCasePipe],
  templateUrl: './sticker-maker.component.html',
  styleUrl: './sticker-maker.component.scss',
})
export class StickerMakerComponent {
  protected readonly engine = inject(EngineBridgeService);
  private readonly library = inject(ExpressionLibraryService);
  private readonly state = inject(ForgeStateService);
  private readonly pack = inject(StickerPackService);

  /** Pushes an edit still waiting in the page's debounce to the engine. */
  readonly beforeCapture = input<() => void>(() => undefined);

  readonly framings: readonly { id: StickerFraming; label: string }[] = [
    { id: 'face', label: 'Face' },
    { id: 'bust', label: 'Head and shoulders' },
    { id: 'body', label: 'Whole body' },
  ];
  readonly maxCaption = MAX_CAPTION;
  readonly framing = signal<StickerFraming>('bust');
  readonly outline = signal(true);
  readonly moving = signal(false);
  readonly tiles = signal<readonly StickerTile[]>([]);
  readonly busy = signal(false);
  readonly status = signal('');
  /** The character as it was when the sheet was made. */
  private readonly madeFrom = signal<string | null>(null);
  readonly stale = computed(() => {
    const made = this.madeFrom();
    return made !== null && made !== this.fingerprint();
  });

  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.releaseUrls();
    });
  }

  onFraming(id: StickerFraming): void {
    this.framing.set(id);
  }

  onMoving(ev: Event): void {
    this.moving.set((ev.target as HTMLInputElement).checked);
  }

  async makeAll(): Promise<void> {
    if (this.busy() || !this.engine.ready()) {
      return;
    }
    this.busy.set(true);
    this.beforeCapture()();
    const captions = new Map(this.tiles().map(t => [t.id, t.caption]));
    this.releaseUrls();
    this.tiles.set([]);
    const subjects = this.subjects();
    const framing = this.framing();
    const moving = this.moving();
    const fingerprint = this.fingerprint();
    let failed = 0;
    for (const [index, subject] of subjects.entries()) {
      this.status.set(`Making sticker ${index + 1} of ${subjects.length}…`);
      try {
        const request = {
          ...(subject.pose ? { pose: subject.pose } : { expression: subject.filedUnder }),
          framing,
          size: moving ? MOVING_SIZE : RENDER_SIZE,
        };
        const pictures = moving
          ? Array.from({ length: FRAMES }, (_, i) => this.engine.requestSticker({ ...request, at: i * FRAME_MS / 1000 }))
          : [this.engine.requestSticker(request)];
        const raw = (await Promise.all(pictures)).map(base64ToPng);
        const caption = captions.get(subject.id) ?? '';
        const blob = await this.finish(raw, caption);
        if (this.destroyed) {
          return;
        }
        this.tiles.update(list => [...list, {
          id: subject.id, title: subject.title, filedUnder: subject.filedUnder, caption, raw, blob,
          url: URL.createObjectURL(blob), note: '', failed: false, saving: false,
        }]);
      } catch (e) {
        failed++;
        this.status.set(`${subject.title}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    this.madeFrom.set(fingerprint);
    this.busy.set(false);
    const made = subjects.length - failed;
    this.status.set(failed
      ? `Made ${made} stickers. ${failed} could not be made; try again.`
      : `Made ${made} stickers. Add captions, then download or save them.`);
  }

  async onOutline(ev: Event): Promise<void> {
    this.outline.set((ev.target as HTMLInputElement).checked);
    for (const tile of this.tiles()) {
      await this.redraw(tile.id);
    }
  }

  async onCaption(id: string, ev: Event): Promise<void> {
    const caption = (ev.target as HTMLInputElement).value;
    this.patch(id, { caption });
    await this.redraw(id);
  }

  download(tile: StickerTile): void {
    saveBlob(tile.blob, `${this.fileStem()}-${safeFileName(tile.title)}.${endingOf(tile.blob)}`);
  }

  async downloadAll(): Promise<void> {
    const taken = new Set<string>();
    const entries = await Promise.all(this.tiles().map(async t => ({
      name: `${safeFileName(t.title, taken)}.${endingOf(t.blob)}`,
      data: new Uint8Array(await t.blob.arrayBuffer()),
    })));
    saveBlob(zip(entries), `${this.fileStem()}-stickers.zip`);
    this.status.set(`Downloaded ${entries.length} stickers.`);
  }

  async save(tile: StickerTile): Promise<boolean> {
    if (tile.saving) {
      return false;
    }
    this.patch(tile.id, { saving: true, note: '', failed: false });
    const result = await this.pack.upload(tile.filedUnder, tile.blob);
    this.patch(tile.id, { saving: false, note: result.message, failed: !result.ok });
    return result.ok;
  }

  async saveAll(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    let saved = 0;
    const tiles = this.tiles();
    for (const tile of tiles) {
      this.status.set(`Saving ${saved + 1} of ${tiles.length}…`);
      if (!(await this.save(tile))) {
        break; // the same refusal would repeat for every sticker
      }
      saved++;
    }
    this.busy.set(false);
    this.status.set(saved === tiles.length
      ? `Saved ${saved} stickers. You find them in the sticker list of the chat.`
      : `Saved ${saved} of ${tiles.length}. The next one was refused; the reason is under it.`);
  }

  private subjects(): Subject[] {
    return [
      ...EXPRESSIONS.map(e => ({ id: e, title: e, filedUnder: e })),
      ...this.library.custom().map(c => ({
        id: `custom:${c.id}`, title: c.name, filedUnder: c.base, pose: c.pose,
      })),
    ];
  }

  private finish(raw: readonly Blob[], caption: string): Promise<Blob> {
    const style = { outline: this.outline(), caption };
    return raw.length > 1
      ? renderMovingSticker(raw, { ...style, size: MOVING_SIZE }, FRAME_MS)
      : renderSticker(raw[0], { ...style, size: RENDER_SIZE });
  }

  private async redraw(id: string): Promise<void> {
    const before = this.tiles().find(t => t.id === id);
    if (!before) {
      return;
    }
    const outline = this.outline();
    const blob = await this.finish(before.raw, before.caption);
    const now = this.tiles().find(t => t.id === id);
    // A newer keystroke or a new sheet overtook this drawing.
    if (!now || now.raw !== before.raw || now.caption !== before.caption || outline !== this.outline()) {
      return;
    }
    URL.revokeObjectURL(now.url);
    this.patch(id, { blob, url: URL.createObjectURL(blob), note: '', failed: false });
  }

  private patch(id: string, change: Partial<StickerTile>): void {
    this.tiles.update(list => list.map(t => (t.id === id ? { ...t, ...change } : t)));
  }

  private fingerprint(): string {
    return JSON.stringify([
      this.state.definitionJson(), this.framing(), this.moving(), this.library.custom(),
      this.engine.mountReport()?.key ?? '',
    ]);
  }

  private fileStem(): string {
    return safeFileName(this.state.config().name || 'character');
  }

  private releaseUrls(): void {
    for (const tile of this.tiles()) {
      URL.revokeObjectURL(tile.url);
    }
  }
}

/** A still one is a picture of the 3D figure (PNG), a moving one a GIF. */
function endingOf(sticker: Blob): string {
  return sticker.type === 'image/gif' ? 'gif' : 'png';
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // The click only starts the download; releasing at once can cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

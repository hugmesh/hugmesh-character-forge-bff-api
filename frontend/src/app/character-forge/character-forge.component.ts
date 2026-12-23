import { TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { EngineCanvasComponent } from './panels/engine-canvas.component';
import { ConfigEditorComponent } from './panels/config-editor.component';
import { CreditsComponent } from './panels/credits.component';
import { ExpressionMakerComponent } from './panels/expression-maker.component';
import { PackSelectorComponent } from './panels/pack-selector.component';
import { SavePanelComponent } from './panels/save-panel.component';
import { MovesPanelComponent } from './panels/moves-panel.component';
import { StickerMakerComponent } from './panels/sticker-maker.component';
import { ForgeStateService } from './services/forge-state.service';
import { EngineBridgeService, ForgeView } from './services/engine-bridge.service';
import { ExpressionLibraryService } from './services/expression-library.service';
import { EXPRESSIONS } from './models/char3d-config';
import { base64ToPng, isPng } from './util/png';
import { randomChar3dConfig } from './util/random-config';
import { AvatarFanoutService, PlatformResult } from './services/avatar-fanout.service';

/**
 * How long the editor waits after the last edit before pushing the config at
 * the engine. Short enough to still feel immediate (well under the ~100ms
 * "instant" threshold), long enough that a slider drag coalesces into one
 * assembler rebuild instead of one per tick.
 */
export const SET_CONFIG_DEBOUNCE_MS = 80;

export type ForgeTab =
  'face' | 'body' | 'parts' | 'colours' | 'expressions' | 'moves' | 'stickers' | 'models' | 'save';

/** The tabs, and what the preview should frame while each is open. */
export const FORGE_TABS: readonly { id: ForgeTab; label: string; view: ForgeView }[] = [
  { id: 'face', label: 'Face', view: 'face' },
  { id: 'body', label: 'Body', view: 'body' },
  { id: 'parts', label: 'Parts', view: 'body' },
  { id: 'colours', label: 'Colours', view: 'body' },
  { id: 'expressions', label: 'Expressions', view: 'face' },
  { id: 'moves', label: 'Moves', view: 'body' },
  { id: 'stickers', label: 'Stickers', view: 'face' },
  { id: 'models', label: 'Models', view: 'body' },
  { id: 'save', label: 'Save', view: 'body' },
];

/**
 * The forge studio page (route '' of the character-forge remote): the Godot
 * turntable canvas beside tabs for the body, the face, parts, colours,
 * expressions, stickers and ready-made models, the seeded randomizer, and save/load via the character-forge BFF. The page
 * and the engine stay in sync both ways over the CharForge bridge — editor
 * edits push `setConfig`, in-engine edits come back via `configChanged` (the
 * echo guard below keeps that from ping-ponging).
 *
 * The credits view closes the page: the CC-BY packs it maps from have to be
 * credited to the user, not only in repo metadata (see CreditsComponent).
 */
@Component({
  selector: 'snap-character-forge',
  standalone: true,
  imports: [
    TitleCasePipe,
    EngineCanvasComponent,
    PackSelectorComponent,
    ConfigEditorComponent,
    ExpressionMakerComponent,
    MovesPanelComponent,
    StickerMakerComponent,
    SavePanelComponent,
    CreditsComponent,
  ],
  templateUrl: './character-forge.component.html',
  styleUrl: './character-forge.component.scss',
})
export class CharacterForgeComponent {
  private readonly fanout = inject(AvatarFanoutService);
  /** Per-platform outcomes of the last cross-platform apply. */
  readonly platformResults = signal<PlatformResult[]>([]);
  protected readonly state = inject(ForgeStateService);
  protected readonly engine = inject(EngineBridgeService);

  protected readonly library = inject(ExpressionLibraryService);
  readonly expressions = EXPRESSIONS;
  readonly tabs = FORGE_TABS;
  readonly tab = signal<ForgeTab>('face');
  readonly view = signal<ForgeView>('face');
  /** Handed to the sticker maker, so a sheet never misses the last edit. */
  readonly flush = (): void => this.flushConfig();
  /** The randomizer seed — editable so a shared seed reproduces a character. */
  readonly seed = signal<number>(Math.floor(Math.random() * 0xffffffff));
  readonly status = signal('');

  /** Last config JSON the ENGINE sent us — suppresses the setConfig echo. */
  private lastEngineJson: string | null = null;

  /** The edit waiting out the debounce window (null = nothing owed to the engine). */
  private pendingConfigJson: string | null = null;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Editor → engine: push every (clamped) config change; the bridge queues
    // until the game registers CharForge, so this is safe from first paint.
    //
    // TRAILING-DEBOUNCED on purpose. `setConfig` is not a cheap property
    // write: the engine re-runs the whole assembler, which tears down and
    // rebuilds the 40-60 primitives of the rig. An undebounced push meant one
    // full rebuild per `input` event, i.e. per SLIDER TICK — a single drag of
    // the build slider fires dozens. The effect's cleanup cancels the pending
    // push, so a drag costs exactly one rebuild, ~80ms after the user stops.
    //
    // The pending EDIT is deliberately kept outside the timer (in
    // `pendingConfigJson`) rather than captured in the closure, because cancel
    // and drop are not the same thing. Cleanup runs for two different reasons:
    // a newer edit arrived — cancel, the effect body immediately re-arms with
    // the newer JSON — or the page is being destroyed, where cancelling alone
    // would SILENTLY LOSE an edit made within 80ms of navigating away (the
    // engine bridge is a root singleton and outlives this component, so the
    // dropped edit is not academic: the engine keeps rendering the stale
    // character). Destroy therefore FLUSHES; see flushConfig().
    effect(onCleanup => {
      const json = this.state.definitionJson();
      // The engine echoes its config after every edit it applied itself (a rig
      // nudge, auto-adjust, randomize). Comparing the NORMALIZED forms means an
      // echo that only differs in key order or float spelling does not trigger
      // a full setConfig rebuild on top of an edit the engine already shows.
      if (json === this.lastEngineJson) {
        return;
      }
      this.pendingConfigJson = json;
      this.pushTimer = setTimeout(() => this.flushConfig(), SET_CONFIG_DEBOUNCE_MS);
      onCleanup(() => this.cancelPush());
    });
    // Ordering-independent by construction: whichever of this hook and the
    // effect cleanup Angular runs first, the other is a no-op (flushConfig
    // clears the timer itself; cancelPush leaves the pending JSON alone).
    inject(DestroyRef).onDestroy(() => this.flushConfig());
    this.engine.setView(this.view());
    // Engine → editor: in-engine edits replace the live config (normalized).
    // The echo guard pins the NORMALIZED form, so the effect above skips the
    // push-back regardless of the engine's JSON key order.
    this.engine.onConfigChanged(json => {
      try {
        this.state.applyConfig(JSON.parse(json));
      } catch {
        return; // a malformed engine payload never corrupts the editor state
      }
      this.lastEngineJson = this.state.definitionJson();
    });
  }

  openTab(id: ForgeTab): void {
    this.tab.set(id);
    this.setView(FORGE_TABS.find(t => t.id === id)!.view);
  }

  /** Arrow keys, Home and End move between tabs (the ARIA tabs pattern). */
  onTabKey(ev: KeyboardEvent): void {
    const at = FORGE_TABS.findIndex(t => t.id === this.tab());
    const last = FORGE_TABS.length - 1;
    const to = ({
      ArrowRight: at === last ? 0 : at + 1,
      ArrowLeft: at === 0 ? last : at - 1,
      Home: 0,
      End: last,
    } as Record<string, number>)[ev.key];
    if (to === undefined) {
      return;
    }
    ev.preventDefault();
    const next = FORGE_TABS[to].id;
    this.openTab(next);
    (ev.currentTarget as HTMLElement).querySelector<HTMLElement>(`#cf-tab-${next}`)?.focus();
  }

  setView(view: ForgeView): void {
    this.view.set(view);
    this.engine.setView(view);
  }

  /** Turntable spin is a preview control — it left the canvas with the rest. */
  readonly autoRotate = signal(true);

  onAutoRotate(ev: Event): void {
    const on = (ev.target as HTMLInputElement).checked;
    this.autoRotate.set(on);
    this.engine.setAutoRotate(on);
  }

  /**
   * Hand the engine whatever edit is still sitting in the debounce window, now.
   *
   * Called on destroy and before every snapshot. The snapshot case is the one
   * that was visibly wrong: `engine.snapshot()` captures what the ENGINE holds,
   * so adjusting a slider and clicking "Use everywhere" inside the same 80ms
   * uploaded the character as it was BEFORE that edit — the config the page was
   * showing and the avatar the mesh received disagreed, with nothing on screen
   * hinting why. Flushing first closes the page-side half of that: the engine is
   * told before it is asked. (The engine still captures its last rendered frame,
   * so a capture can trail the push by a frame — that is the engine's own
   * pacing, and it already fails closed when no frame has rendered at all.)
   */
  private flushConfig(): void {
    this.cancelPush();
    const json = this.pendingConfigJson;
    this.pendingConfigJson = null;
    if (json !== null) {
      this.engine.setConfig(json);
    }
  }

  /** Cancel the pending push WITHOUT dropping what it owed (see the effect). */
  private cancelPush(): void {
    if (this.pushTimer !== null) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
  }

  onSeed(ev: Event): void {
    const n = Number((ev.target as HTMLInputElement).value);
    this.seed.set(Number.isFinite(n) ? n >>> 0 : 0);
  }

  /** Seeded "Surprise me" — deterministic: the same seed forges the same character. */
  randomize(): void {
    this.state.applyConfig(randomChar3dConfig(this.seed()));
    this.status.set(`Forged from seed ${this.seed()}. Adjust anything below.`);
  }

  onExpression(ev: Event): void {
    const value = (ev.target as HTMLSelectElement).value;
    if (value.startsWith('custom:')) {
      this.library.showCustom(value.slice('custom:'.length));
    } else if (value) {
      this.library.showNamed(value);
    }
  }

  onOpenness(ev: Event): void {
    this.engine.setOpenness(Number((ev.target as HTMLInputElement).value));
  }

  /**
   * Apply the POSED snapshot as this account's avatar everywhere it can go.
   *
   * The snapshot is genuinely posed: the engine mirrors the live orbit camera
   * onto a transparent-background viewport sharing the same world, so the
   * current rotation, expression and jaw openness are what gets captured — the
   * operator asked for exactly that ("at least give a posed snapshot across
   * platforms"). Same three mechanisms the 2D studio uses.
   */
  async useEverywhere(): Promise<void> {
    if (!this.engine.ready()) {
      return; // aria-disabled control; the hint explains why.
    }
    this.platformResults.set([]);
    this.status.set('Applying the posed snapshot across platforms…');
    try {
      this.flushConfig();   // never upload a character one edit out of date
      const base64 = await this.engine.snapshot(512, 512);
      // Decode in-process rather than fetch('data:…'): this app's CSP
      // connect-src is 'self' blob: https: wss: — no data:, so fetching a data
      // URL is REFUSED ("Failed to fetch", hit live). atob has no such gate.
      const png = base64ToPng(base64);
      // FAIL CLOSED on a bad frame. The engine can hand back null/empty when no
      // frame has rendered yet (observed live under software GL): decoding that
      // yields junk which the mesh's magic-byte sniff rejects with 400 — while
      // Matrix, which does not sniff, would happily store the junk as your
      // avatar. Verify the PNG signature HERE so nothing is ever uploaded
      // anywhere unless it is genuinely a PNG.
      if (!(await isPng(png))) {
        this.status.set(
          'The 3D preview has not produced a frame yet — rotate or adjust the '
          + 'character so it renders, then try again. Nothing was uploaded.');
        return;
      }
      const results = await this.fanout.applyEverywhere(png);
      this.platformResults.set(results);
      const applied = results.filter(r => r.outcome === 'applied').length;
      const failed = results.filter(r => r.outcome === 'failed').length;
      this.status.set(
        failed === 0
          ? `Applied on ${applied} platform${applied === 1 ? '' : 's'}.`
          : `Applied on ${applied}; ${failed} failed — see below.`);
    } catch (e) {
      this.status.set(`Snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Snapshot the engine view as a PNG download (avatar/sticker reuse). */
  async snapshot(): Promise<void> {
    if (!this.engine.ready()) {
      return; // aria-disabled control; the hint below explains why.
    }
    try {
      this.flushConfig();   // same staleness window as useEverywhere()
      const base64 = await this.engine.snapshot(512, 512);
      if (!(await isPng(base64ToPng(base64)))) {
        this.status.set('The preview has not drawn a picture yet. Try again in a moment.');
        return;
      }
      const a = document.createElement('a');
      a.href = `data:image/png;base64,${base64}`;
      a.download = `${this.state.config().name || 'character'}.png`;
      a.click();
      this.status.set('Snapshot downloaded.');
    } catch (e) {
      this.status.set(`Snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

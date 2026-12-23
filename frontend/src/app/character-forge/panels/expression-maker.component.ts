import { DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { EXPRESSIONS, ForgeExpression } from '../models/char3d-config';
import { EngineBridgeService } from '../services/engine-bridge.service';
import {
  CustomExpression, ExpressionLibraryService, MAX_CUSTOM_EXPRESSIONS, MAX_EXPRESSION_NAME,
} from '../services/expression-library.service';
import {
  EXPRESSION_PRESETS, ExpressionPose, POSE_GROUPS, POSE_RANGES, PoseControl, editablePose,
} from '../util/expression-pose';

/**
 * Pick one of the ten named expressions, or make your own from one of them.
 * Every slider poses the 3D face as it moves.
 */
@Component({
  selector: 'snap-expression-maker',
  standalone: true,
  imports: [DecimalPipe, TitleCasePipe],
  templateUrl: './expression-maker.component.html',
  styleUrl: './expression-maker.component.scss',
})
export class ExpressionMakerComponent {
  protected readonly library = inject(ExpressionLibraryService);
  protected readonly engine = inject(EngineBridgeService);

  readonly named = EXPRESSIONS;
  readonly groups = POSE_GROUPS;
  readonly ranges = POSE_RANGES;
  readonly maxCustom = MAX_CUSTOM_EXPRESSIONS;
  readonly maxName = MAX_EXPRESSION_NAME;

  /** The pose being edited; null while the maker is closed. */
  readonly draft = signal<ExpressionPose | null>(null);
  readonly base = signal<ForgeExpression>('happy');
  readonly name = signal('');
  /** The saved expression being edited, or null for a new one. */
  readonly editingId = signal<string | null>(null);
  readonly message = signal('');

  /** Any eye nearly shut: only then does the shape of a closed eye matter. */
  readonly eyeShut = computed(() => {
    const d = this.draft();
    return d !== null && Math.min(d.eye_l ?? 1, d.eye_r ?? 1) < 0.16;
  });

  isShown(name: ForgeExpression): boolean {
    const c = this.library.choice();
    return c.kind === 'named' && c.name === name;
  }

  isCustomShown(id: string): boolean {
    const c = this.library.choice();
    return c.kind === 'custom' && c.id === id;
  }

  showNamed(name: ForgeExpression): void {
    this.closeMaker();
    this.library.showNamed(name);
  }

  showCustom(id: string): void {
    this.closeMaker();
    this.library.showCustom(id);
  }

  startNew(): void {
    const c = this.library.choice();
    this.editingId.set(null);
    this.name.set('');
    this.message.set('');
    this.startFrom(c.kind === 'named' ? c.name : 'happy');
  }

  edit(entry: CustomExpression): void {
    this.editingId.set(entry.id);
    this.name.set(entry.name);
    this.base.set(entry.base);
    this.message.set('');
    this.setDraft(editablePose(entry.pose));
  }

  onBase(ev: Event): void {
    this.startFrom((ev.target as HTMLSelectElement).value as ForgeExpression);
  }

  private startFrom(name: ForgeExpression): void {
    this.base.set(name);
    this.setDraft(editablePose(EXPRESSION_PRESETS[name]));
  }

  value(control: PoseControl): number {
    return this.draft()?.[control.key] ?? control.rest;
  }

  onSlider(control: PoseControl, ev: Event): void {
    this.patch({ [control.key]: Number((ev.target as HTMLInputElement).value) });
  }

  onFlag(key: 'blush' | 'brow_asym', ev: Event): void {
    this.patch({ [key]: (ev.target as HTMLInputElement).checked });
  }

  onClosed(ev: Event): void {
    this.patch({ closed: (ev.target as HTMLSelectElement).value === 'rest' ? 'rest' : 'smile' });
  }

  onName(ev: Event): void {
    this.name.set((ev.target as HTMLInputElement).value);
  }

  save(): void {
    const pose = this.draft();
    if (!pose) {
      return;
    }
    if (!this.name().trim()) {
      this.message.set('Give it a name first.');
      return;
    }
    const id = this.editingId();
    const saved = id
      ? this.library.update(id, this.name(), this.base(), pose)
      : this.library.add(this.name(), this.base(), pose) !== null;
    if (!saved) {
      this.message.set(`You can keep up to ${MAX_CUSTOM_EXPRESSIONS}. Delete one to make room.`);
      return;
    }
    this.closeMaker();
    this.message.set(
      this.library.storageFailed()
        ? `“${this.name().trim()}” works until you close this page. This browser refused to store it.`
        : `“${this.name().trim()}” saved in this browser. You can make a sticker of it now.`);
  }

  cancel(): void {
    this.closeMaker();
    this.library.showNamed(this.base());
  }

  remove(entry: CustomExpression): void {
    if (this.editingId() === entry.id) {
      this.closeMaker();
    }
    this.library.remove(entry.id);
    this.message.set(`“${entry.name}” deleted.`);
  }

  private closeMaker(): void {
    this.draft.set(null);
    this.editingId.set(null);
    this.message.set('');
  }

  private patch(change: Partial<ExpressionPose>): void {
    const d = this.draft();
    if (d) {
      this.setDraft({ ...d, ...change });
    }
  }

  private setDraft(pose: ExpressionPose): void {
    this.draft.set(pose);
    this.library.showDraft(pose);
  }
}

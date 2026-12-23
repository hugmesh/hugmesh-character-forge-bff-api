import { Injectable, computed, inject, signal } from '@angular/core';
import { EXPRESSIONS, ForgeExpression } from '../models/char3d-config';
import { ExpressionPose, normalizePose } from '../util/expression-pose';
import { EngineBridgeService } from './engine-bridge.service';

export interface CustomExpression {
  id: string;
  name: string;
  /** The named expression it started from; its stickers are filed under it. */
  base: ForgeExpression;
  pose: ExpressionPose;
}

/** What the preview is showing: a named expression, a saved custom, or a draft. */
export type ExpressionChoice =
  | { kind: 'named'; name: ForgeExpression }
  | { kind: 'custom'; id: string }
  | { kind: 'draft'; pose: ExpressionPose };

export const EXPRESSION_STORAGE_KEY = 'hug.forge.expressions.v1';
export const MAX_CUSTOM_EXPRESSIONS = 24;
export const MAX_EXPRESSION_NAME = 24;

/**
 * The expressions the user made, and the one on stage.
 *
 * Custom expressions live in this browser only. The saved character's contract
 * knows the ten named expressions and nothing else, so putting a custom one on
 * the config would make the save fail.
 */
@Injectable({ providedIn: 'root' })
export class ExpressionLibraryService {
  private readonly engine = inject(EngineBridgeService);

  readonly custom = signal<readonly CustomExpression[]>(load());
  readonly choice = signal<ExpressionChoice>({ kind: 'named', name: 'neutral' });
  /** True once a write to the browser's storage was refused. */
  readonly storageFailed = signal(false);
  readonly full = computed(() => this.custom().length >= MAX_CUSTOM_EXPRESSIONS);

  /** The value the preview's `<select>` shows. */
  readonly selectValue = computed(() => {
    const c = this.choice();
    return c.kind === 'named' ? c.name : c.kind === 'custom' ? `custom:${c.id}` : '';
  });

  showNamed(name: string): void {
    const safe = asNamed(name);
    this.choice.set({ kind: 'named', name: safe });
    this.engine.setExpression(safe);
  }

  showCustom(id: string): void {
    const found = this.custom().find(e => e.id === id);
    if (found) {
      this.choice.set({ kind: 'custom', id });
      this.engine.setExpressionPose(found.pose);
    }
  }

  /** Preview an unsaved pose while its sliders move. */
  showDraft(pose: ExpressionPose): void {
    this.choice.set({ kind: 'draft', pose });
    this.engine.setExpressionPose(pose);
  }

  /** Save a pose. Returns null when the name is blank or the library is full. */
  add(name: string, base: ForgeExpression, pose: ExpressionPose): CustomExpression | null {
    const clean = cleanName(name);
    if (!clean || this.full()) {
      return null;
    }
    const entry: CustomExpression = { id: newId(), name: clean, base, pose: normalizePose(pose) };
    this.store([...this.custom(), entry]);
    this.showCustom(entry.id);
    return entry;
  }

  update(id: string, name: string, base: ForgeExpression, pose: ExpressionPose): boolean {
    const clean = cleanName(name);
    if (!clean || !this.custom().some(e => e.id === id)) {
      return false;
    }
    this.store(this.custom().map(e => (e.id === id ? { id, name: clean, base, pose: normalizePose(pose) } : e)));
    this.showCustom(id);
    return true;
  }

  remove(id: string): void {
    const c = this.choice();
    this.store(this.custom().filter(e => e.id !== id));
    if (c.kind === 'custom' && c.id === id) {
      this.showNamed('neutral');
    }
  }

  private store(next: readonly CustomExpression[]): void {
    this.custom.set(next);
    try {
      window.localStorage.setItem(EXPRESSION_STORAGE_KEY, JSON.stringify(next));
      this.storageFailed.set(false);
    } catch {
      // Private window or full storage: they still work until the page closes.
      this.storageFailed.set(true);
    }
  }
}

function asNamed(name: unknown): ForgeExpression {
  return (EXPRESSIONS as readonly unknown[]).includes(name) ? (name as ForgeExpression) : 'neutral';
}

function cleanName(name: string): string {
  return name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, MAX_EXPRESSION_NAME);
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function load(): CustomExpression[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(EXPRESSION_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw
      .filter((e): e is Record<string, unknown> => e !== null && typeof e === 'object')
      .map(e => ({
        id: String(e['id'] ?? '').replace(/[^a-z0-9]/gi, '') || newId(),
        name: cleanName(String(e['name'] ?? '')) || 'Untitled',
        base: asNamed(e['base']),
        pose: normalizePose(e['pose']),
      }))
      .slice(0, MAX_CUSTOM_EXPRESSIONS);
  } catch {
    return [];
  }
}

import { Component, computed, inject, signal } from '@angular/core';
import { Char3dLife, LifeSwitch, PropId } from '../models/char3d-config';
import { EngineBridgeService } from '../services/engine-bridge.service';
import { ForgeStateService } from '../services/forge-state.service';

const KEY = 'hug.forge.alive';

/** How the character carries itself: whether it moves, what floats around it, what it holds. */
@Component({
  selector: 'snap-moves-panel',
  standalone: true,
  templateUrl: './moves-panel.component.html',
  styleUrl: './moves-panel.component.scss',
})
export class MovesPanelComponent {
  private readonly state = inject(ForgeStateService);
  private readonly engine = inject(EngineBridgeService);

  readonly reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** A choice about this screen, not part of the character. */
  readonly alive = signal(saved() ?? !this.reduced);
  readonly life = computed<Char3dLife>(() => this.state.config().life ?? {});
  readonly toggles: readonly { id: LifeSwitch; label: string }[] = [
    { id: 'hop', label: 'Happy hops' },
    { id: 'hearts', label: 'Floating hearts' },
    { id: 'sparkles', label: 'Sparkles' },
    { id: 'outline', label: 'Outline' },
  ];
  readonly props: readonly { id: PropId; label: string }[] = [
    { id: 'orb', label: 'Mesh orb' },
    { id: 'magnifier', label: 'Magnifier' },
    { id: 'key', label: 'Key' },
    { id: 'book', label: 'Book' },
    { id: 'hammer', label: 'Hammer' },
    { id: 'shield', label: 'Shield' },
    { id: 'rocket', label: 'Rocket' },
    { id: 'plug', label: 'Plug' },
    { id: 'gamepad', label: 'Gamepad' },
    { id: 'message', label: 'Message' },
  ];

  constructor() {
    this.engine.setMoving(this.alive());
  }

  onAlive(ev: Event): void {
    const on = (ev.target as HTMLInputElement).checked;
    this.alive.set(on);
    this.engine.setMoving(on);
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      // Storage is off: the choice lasts until the page closes.
    }
  }

  onToggle(id: LifeSwitch, ev: Event): void {
    this.state.setLife({ [id]: (ev.target as HTMLInputElement).checked });
  }

  hold(id: PropId | null): void {
    this.state.setLife({ holding: id });
  }
}

function saved(): boolean | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === null ? null : v === '1';
  } catch {
    return null;
  }
}

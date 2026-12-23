import { TestBed } from '@angular/core/testing';
import { EngineBridgeService, StickerRequest } from '../services/engine-bridge.service';
import {
  EXPRESSION_STORAGE_KEY, ExpressionLibraryService, MAX_CUSTOM_EXPRESSIONS,
} from '../services/expression-library.service';
import { ExpressionMakerComponent } from './expression-maker.component';
import { ForgeStateService } from '../services/forge-state.service';
import { MovesPanelComponent } from './moves-panel.component';
import { StickerMakerComponent } from './sticker-maker.component';

const settle = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) {
    await new Promise(r => setTimeout(r, 10));
  }
};

describe('ExpressionMakerComponent', () => {
  let engine: EngineBridgeService;
  beforeEach(() => {
    window.localStorage.removeItem(EXPRESSION_STORAGE_KEY);
    TestBed.configureTestingModule({ imports: [ExpressionMakerComponent] });
    engine = TestBed.inject(EngineBridgeService);
    spyOn(engine, 'setExpression');
    spyOn(engine, 'setExpressionPose');
  });
  afterEach(() => window.localStorage.removeItem(EXPRESSION_STORAGE_KEY));

  function maker() {
    const fixture = TestBed.createComponent(ExpressionMakerComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const q = <T extends HTMLElement>(id: string) => el.querySelector<T>(`[data-testid="${id}"]`)!;
    return { fixture, q, cmp: fixture.componentInstance };
  }

  it('shows a named expression at a click', () => {
    const { fixture, q } = maker();
    q('cf-expr-angry').click();
    fixture.detectChanges();
    expect(engine.setExpression).toHaveBeenCalledWith('angry');
    expect(q('cf-expr-angry').getAttribute('aria-pressed')).toBe('true');
  });

  it('poses the face while a slider moves, then saves and reloads the result', () => {
    const { fixture, q } = maker();
    q('cf-expr-new').click();
    fixture.detectChanges();
    const mouth = q<HTMLInputElement>('cf-pose-mouth');
    mouth.value = '-0.5';
    mouth.dispatchEvent(new Event('input'));
    expect(engine.setExpressionPose).toHaveBeenCalledWith(jasmine.objectContaining({ mouth: -0.5 }));

    q('cf-expr-save').click();
    fixture.detectChanges();
    expect(q('cf-expr-status').textContent).toContain('name');
    const name = q<HTMLInputElement>('cf-expr-name');
    name.value = 'Pout';
    name.dispatchEvent(new Event('input'));
    q('cf-expr-save').click();
    fixture.detectChanges();
    expect(q('cf-expr-custom').textContent).toContain('Pout');

    TestBed.resetTestingModule();
    const again = TestBed.inject(ExpressionLibraryService).custom();
    expect(again.length).toBe(1);
    expect(again[0]).toEqual(jasmine.objectContaining({ name: 'Pout' }));
    expect(again[0].pose.mouth).toBe(-0.5);
  });

  it('keeps working on broken storage, and stops at the limit', () => {
    window.localStorage.setItem(EXPRESSION_STORAGE_KEY, '{"not":"a list"');
    const library = TestBed.inject(ExpressionLibraryService);
    expect(library.custom()).toEqual([]);
    for (let i = 0; i < MAX_CUSTOM_EXPRESSIONS; i++) {
      expect(library.add(`e${i}`, 'happy', {})).not.toBeNull();
    }
    expect(library.add('one more', 'happy', {})).toBeNull();
  });
});

describe('StickerMakerComponent', () => {
  let requests: StickerRequest[];
  let png: string;
  beforeEach(() => {
    window.localStorage.removeItem(EXPRESSION_STORAGE_KEY);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    c.getContext('2d')!.fillRect(16, 16, 32, 32);
    png = c.toDataURL('image/png').split(',')[1];
    TestBed.configureTestingModule({ imports: [StickerMakerComponent] });
    const engine = TestBed.inject(EngineBridgeService);
    engine.ready.set(true);
    requests = [];
    spyOn(engine, 'requestSticker').and.callFake(async r => {
      requests.push(r);
      return png;
    });
    TestBed.inject(ExpressionLibraryService).add('Pout', 'sad', { mouth: -1 });
  });
  afterEach(() => window.localStorage.removeItem(EXPRESSION_STORAGE_KEY));

  async function sheet() {
    const fixture = TestBed.createComponent(StickerMakerComponent);
    fixture.detectChanges();
    await fixture.componentInstance.makeAll();
    fixture.detectChanges();
    return { fixture, cmp: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  it('makes one sticker per named expression plus the custom ones', async () => {
    const { el } = await sheet();
    expect(el.querySelectorAll('[data-testid="cf-sticker-sheet"] li').length).toBe(11);
    expect(requests.length).toBe(11);
    expect(requests[10]).toEqual({ pose: { mouth: -1 }, framing: 'bust', size: 512 });
  });

  it('redraws a sticker for its caption without asking the engine again', async () => {
    const { cmp, el } = await sheet();
    const before = cmp.tiles()[0].blob;
    const input = el.querySelector<HTMLInputElement>('[data-testid="cf-sticker-neutral"] input')!;
    input.value = 'Hi';
    input.dispatchEvent(new Event('input'));
    await settle(() => cmp.tiles()[0].blob !== before);
    expect(cmp.tiles()[0].blob).not.toBe(before);
    expect(requests.length).toBe(11);
  });

  it('files a custom sticker under the expression it started from, and says why a save failed', async () => {
    const { cmp } = await sheet();
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(new Response('{}', { status: 200 }));
    expect(await cmp.save(cmp.tiles()[10])).toBeTrue();
    const [url, init] = fetchSpy.calls.mostRecent().args as [string, RequestInit];
    expect(url).toBe('/bff/user/character/stickers');
    expect((init.body as FormData).get('expression')).toBe('sad');
    expect(((init.body as FormData).get('file') as File).type).toBe('image/png');
    fetchSpy.and.resolveTo(new Response('', { status: 401 }));
    await cmp.saveAll();
    expect(fetchSpy).withContext('stops at the first refusal').toHaveBeenCalledTimes(2);
    expect(cmp.tiles()[0].note).toContain('Sign in');
  });

  it('makes moving ones from a whole round of movement', async () => {
    const { cmp, el } = await sheet();
    requests = [];
    el.querySelector<HTMLInputElement>('[data-testid="cf-sticker-moving"]')!.click();
    expect(cmp.stale()).toBeTrue();
    await cmp.makeAll();
    expect(cmp.tiles().length).toBe(11);
    expect(requests.length).toBe(11 * 32);
    expect(requests.slice(0, 3).map(r => r.at)).toEqual([0, 0.1, 0.2]);
    const decoder = new ImageDecoder({ data: await cmp.tiles()[0].blob.arrayBuffer(), type: 'image/png' });
    await decoder.tracks.ready;
    expect(decoder.tracks.selectedTrack!.frameCount).toBe(32);
    decoder.close();
  }, 30_000);

  it('says so when the character changed after the sheet was made', async () => {
    const { cmp } = await sheet();
    expect(cmp.stale()).toBeFalse();
    cmp.onFraming('face');
    expect(cmp.stale()).toBeTrue();
  });
});

describe('MovesPanelComponent', () => {
  beforeEach(() => localStorage.removeItem('hug.forge.alive'));
  afterEach(() => localStorage.removeItem('hug.forge.alive'));

  function panel() {
    TestBed.configureTestingModule({ imports: [MovesPanelComponent] });
    const setMoving = spyOn(TestBed.inject(EngineBridgeService), 'setMoving');
    const fixture = TestBed.createComponent(MovesPanelComponent);
    fixture.detectChanges();
    const click = (id: string) => {
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click();
      fixture.detectChanges();
    };
    return { click, setMoving, fixture, state: TestBed.inject(ForgeStateService) };
  }

  it('saves what the character does and holds, and nothing once it is all off', () => {
    const { click, state, fixture } = panel();
    click('cf-life-hop');
    click('cf-hold-book');
    expect(state.config().life).toEqual({ hop: true, holding: 'book' });
    expect(fixture.nativeElement.querySelector('[data-testid="cf-hold-book"]').getAttribute('aria-pressed')).toBe('true');
    click('cf-life-hop');
    click('cf-hold-none');
    expect('life' in state.config()).toBeFalse();
  });

  it('holds the preview still when asked, and remembers it', () => {
    localStorage.setItem('hug.forge.alive', '1');
    const { click, setMoving, fixture } = panel();
    expect(setMoving).toHaveBeenCalledWith(true);
    click('cf-alive');
    expect(setMoving).toHaveBeenCalledWith(false);
    expect(localStorage.getItem('hug.forge.alive')).toBe('0');
    expect(fixture.componentInstance.life()).toEqual({});
  });
});

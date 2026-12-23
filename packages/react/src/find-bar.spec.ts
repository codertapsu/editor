import { findAll } from '@codertapsu/editor-core';
import type { Editor, JSONContent } from '@tiptap/core';

import { FIND_DELAY_MS } from './editor/find-session.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

// The matching is editor-core's: this spy only tells what was looked for, and how often.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, findAll: vi.fn(core.findAll) };
});

/** Waits on real timers: React schedules its commits, the bar's code comes when it comes, and the search its wait. */
async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A phone's pointer: the dock rides the keyboard, and Find is in More options. */
function touchScreen() {
  return vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}

const doc = (...lines: string[]): JSONContent => ({
  type: 'doc',
  content: lines.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
});

/** What typing into a field does: its value set as the browser sets it, and React told. */
function typeInto(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** What a keyboard composing a word does to a field: its value set, and an input that says it is composing. */
function composeInto(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: value }));
}

function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);

  return event;
}

describe('the find bar', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    vi.restoreAllMocks();
  });

  const mount = async (props: RichEditorProps) => {
    mounted = mountEditor(element, props);
    await until(() => mounted?.handle != null);

    return mounted.handle!;
  };
  const tiptap = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const bar = () => document.querySelector<HTMLElement>('[role="search"]');
  const field = () => bar()?.querySelector<HTMLInputElement>('input[aria-label="Find in note"]') ?? null;
  const replaceField = () => bar()?.querySelector<HTMLInputElement>('input[aria-label="Replace with"]') ?? null;
  /** The count as it shows: "1/3". */
  const count = () => bar()?.querySelector('.zre-find__count')?.textContent ?? null;
  /** What a screen reader is told: "1 of 3". */
  const said = () => bar()?.querySelector('[role="status"]')?.textContent ?? null;
  const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const replaceToggle = () => bar()?.querySelector<HTMLButtonElement>('button[aria-expanded]') ?? null;
  const highlights = () => [...element.querySelectorAll('.zre-find-match')].map((match) => match.textContent);
  const selected = () => {
    const { from, to } = tiptap().state.selection;

    return [from, tiptap().state.doc.textBetween(from, to)];
  };
  /** Mod-F in the text, as the keymap hears it (not a Mac: Ctrl). */
  const modF = () => press(tiptap().view.dom, 'f', { ctrlKey: true });
  const open = async (...lines: string[]) => {
    await mount({ defaultValue: doc(...lines) });
    modF();
    await until(() => field() !== null);
  };
  const find = async (value: string, shown: string) => {
    typeInto(field()!, value);
    await until(() => count() === shown);
  };

  it("opens on Mod-F in a note, in the dock's place above the text, with the selection's text to find", async () => {
    await mount({ defaultValue: doc('Việt Nam, việt nam, VIỆT NAM') });
    tiptap().commands.setTextSelection({ from: 1, to: 5 });

    expect(modF().defaultPrevented).toBe(true);
    await until(() => field() !== null);
    expect(field()!.value).toBe('Việt');
    expect(document.activeElement).toBe(field());
    expect([field()!.selectionStart, field()!.selectionEnd]).toEqual([0, 4]);
    await until(() => count() === '1/3');
    expect(highlights()).toEqual(['Việt', 'việt', 'VIỆT']);
    expect(element.querySelector('.zre-find-match--current')?.textContent).toBe('Việt');
    expect(bar()!.classList.contains('zre-find--inline')).toBe(true);
    expect(bar()!.parentElement?.classList.contains('zre')).toBe(true);
    expect(bar()!.nextElementSibling?.classList.contains('zre__content')).toBe(true);
    expect(element.querySelector('.zre-dock')).toBeNull();

    // Mod-F again from the text: the field again, with what is selected now.
    tiptap().commands.setTextSelection({ from: 11, to: 19 });
    modF();
    await until(() => field()!.value === 'việt nam');
    expect(document.activeElement).toBe(field());
    await until(() => count() === '2/3');
    // And in the field, its own text, never the browser's find.
    field()!.setSelectionRange(2, 2);
    expect(press(field()!, 'f', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect([field()!.selectionStart, field()!.selectionEnd]).toEqual([0, 8]);
  });

  it("takes Mod-F anywhere in the bar to its field, its text selected, and never to the browser's find", async () => {
    await open('hai ba hai');
    await find('hai', '1/2');
    replaceToggle()!.click();
    await until(() => replaceField() !== null);

    expect(press(replaceField()!, 'f', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field());
    expect([field()!.selectionStart, field()!.selectionEnd]).toEqual([0, 3]);
    // From one of its buttons too.
    const matchCase = button('Match case')!;
    matchCase.focus();
    expect(press(matchCase, 'f', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field());
  });

  it('leaves Mod-F to the browser on a comment or a description, which have no find', async () => {
    for (const profile of ['comment', 'description'] as const) {
      await mount({ profile, defaultValue: doc('Một hai') });

      expect(modF().defaultPrevented).toBe(false);
      await pause(50);
      expect(bar()).toBeNull();
      mounted?.destroy();
    }
  });

  it('goes to the next match on Enter and to the one before on Shift+Enter, never mid-composition', async () => {
    await open('hai ba hai bốn hai');
    await find('hai', '1/3');

    press(field()!, 'Enter');
    await until(() => count() === '2/3');
    expect(selected()).toEqual([8, 'hai']);
    press(field()!, 'Enter', { shiftKey: true });
    await until(() => count() === '1/3');
    press(field()!, 'Enter', { shiftKey: true });
    await until(() => count() === '3/3');

    // A keyboard composing a word takes its Enter, as some say only by keyCode 229: nothing moves.
    press(field()!, 'Enter', { isComposing: true });
    press(field()!, 'Enter', { keyCode: 229 });
    await pause(20);
    expect(count()).toBe('3/3');
    button('Next match')!.click();
    await until(() => count() === '1/3');
    button('Previous match')!.click();
    await until(() => count() === '3/3');
  });

  it('goes to the first match from the caret on Enter before typing pauses, and to the one before on Shift+Enter', async () => {
    await open('hai ba hai bốn hai');

    // Typed, and Enter pressed at once: the first match of the three, not the second.
    typeInto(field()!, 'hai');
    press(field()!, 'Enter');
    expect(selected()).toEqual([1, 'hai']);
    await until(() => count() === '1/3');
    press(field()!, 'Enter');
    await until(() => count() === '2/3');
    expect(selected()).toEqual([8, 'hai']);

    // Opened again with the caret before the second "hai": Shift+Enter at
    // once goes to the one before it.
    press(field()!, 'Escape');
    await until(() => bar() === null);
    tiptap().commands.setTextSelection(8);
    modF();
    await until(() => field() !== null);
    typeInto(field()!, 'hai');
    press(field()!, 'Enter', { shiftKey: true });
    expect(selected()).toEqual([1, 'hai']);
    await until(() => count() === '1/3');
  });

  it('looks for what is typed once typing pauses, a word still composed or not, and on Enter at once', async () => {
    await open('hai ba hai bốn hai');
    const looked = () => vi.mocked(findAll).mock.calls.map(([, query]) => query);
    vi.mocked(findAll).mockClear();

    // Typed in quick succession: looked for once, and nothing said meanwhile.
    typeInto(field()!, 'h');
    typeInto(field()!, 'ha');
    typeInto(field()!, 'hai');
    expect(count()).toBe('');
    await until(() => count() === '1/3');
    expect(looked()).toEqual(['hai']);

    // Enter before typing pauses: what is typed is looked for first, then gone to.
    vi.mocked(findAll).mockClear();
    typeInto(field()!, 'ba');
    press(field()!, 'Enter');
    expect(selected()).toEqual([5, 'ba']);
    await until(() => count() === '1/1');
    await pause(FIND_DELAY_MS + 50);
    expect(looked()).toEqual(['ba']);

    // A keyboard composing a word, as Android's do until a space or the
    // search key: looked for all the same once typing pauses, the word still
    // composed, and at once as it is done.
    vi.mocked(findAll).mockClear();
    field()!.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    composeInto(field()!, 'b');
    composeInto(field()!, 'bố');
    expect(looked()).toEqual([]);
    await until(() => highlights()[0] === 'bố');
    expect(count()).toBe('1/1');
    expect(looked()).toEqual(['bố']);
    composeInto(field()!, 'bốn');
    field()!.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await until(() => highlights()[0] === 'bốn');
    expect(looked()).toEqual(['bố', 'bốn']);
  });

  it('tells a screen reader "1 of 3" once typing pauses, and at once after Next or Previous', async () => {
    await open('hai ba hai bốn hai');
    // Shown as "1/3", which a screen reader would read out as a fraction.
    expect(bar()!.querySelector('.zre-find__count')!.getAttribute('aria-hidden')).toBe('true');

    typeInto(field()!, 'xyz');
    await until(() => count() === 'No results');
    expect(said()).toBe('');
    // Typing goes on: only the count it settles on is said.
    typeInto(field()!, 'hai');
    await until(() => count() === '1/3');
    await pause(200);
    expect(said()).toBe('');
    await until(() => said() === '1 of 3');

    press(field()!, 'Enter');
    await pause(50);
    expect(said()).toBe('2 of 3');
    button('Previous match')!.click();
    await pause(50);
    expect(said()).toBe('1 of 3');
    button('Previous match')!.click();
    await pause(50);
    expect([count(), said()]).toEqual(['3/3', '3 of 3']);

    // The field emptied: nothing to say, and no "No results".
    typeInto(field()!, '');
    await until(() => count() === '');
    await until(() => said() !== '3 of 3');
    expect(said()).toBe('');
  });

  it('says when nothing matches, and counts case and accents only when asked', async () => {
    await open('Việt viet VIỆT việt');
    await find('xyz', 'No results');
    expect(button('Next match')!.getAttribute('aria-disabled')).toBe('true');

    await find('viet', '1/4');
    button('Match case')!.click();
    await until(() => count() === '1/2');
    expect(button('Match case')!.getAttribute('aria-pressed')).toBe('true');
    button('Match accents')!.click();
    await until(() => count() === '1/1');
    expect(highlights()).toEqual(['viet']);
    button('Match case')!.click();
    await until(() => count() === '1/1');
    typeInto(field()!, '');
    await until(() => count() === '');
    expect(highlights()).toEqual([]);
  });

  it('finds and replaces in a note written with combining marks (NFD), typed with them or not', async () => {
    const written = 'Tiếng Việt'.normalize('NFD');
    await open(written);
    expect(tiptap().getText()).toBe(written);

    await find('viet', '1/1');
    expect(highlights()).toEqual(['Việt'.normalize('NFD')]);
    // Accents counted: "Việt" typed as one character each finds it written with marks.
    button('Match accents')!.click();
    await find('Việt', '1/1');
    replaceToggle()!.click();
    await until(() => replaceField() !== null);
    typeInto(replaceField()!, 'Nam');
    button('Replace all')!.click();
    await until(() => tiptap().getText() === `${'Tiếng'.normalize('NFD')} Nam`);
  });

  it('finds a name in a chip, which Replace has nothing to do with', async () => {
    await mount({
      defaultValue: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'u1', label: 'Mai Võ', kind: 'user' } }] },
        ],
      },
    });
    modF();
    await until(() => field() !== null);
    await find('vo', '1/1');
    expect(highlights()).toEqual(['@Mai Võ']);
    replaceToggle()!.click();
    await until(() => replaceField() !== null);

    expect(['Replace', 'Replace all'].map((name) => button(name)?.getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
    ]);
  });

  it('closes on Escape: the highlights go, and the editor has focus at the current match', async () => {
    await open('một hai một');
    await find('một', '1/2');
    press(field()!, 'Enter');
    await until(() => count() === '2/2');

    // A keyboard composing a word takes its Escape: the bar stays.
    press(field()!, 'Escape', { isComposing: true });
    await pause(20);
    expect(bar()).not.toBeNull();
    press(field()!, 'Escape');
    await until(() => bar() === null);
    expect(highlights()).toEqual([]);
    await until(() => tiptap().view.hasFocus());
    expect(selected()).toEqual([9, 'một']);
    expect(element.querySelector('.zre-dock')).not.toBeNull();
  });

  it('follows a change made elsewhere, the current match kept', async () => {
    await open('hai ba', 'bốn hai');
    await find('hai', '1/2');
    press(field()!, 'Enter');
    await until(() => count() === '2/2');

    // Before it, as a collaborator's typing would come.
    tiptap().commands.insertContentAt(1, 'hai ');
    await until(() => count() === '3/3');
    expect(highlights()).toEqual(['hai', 'hai', 'hai']);
  });

  it('replaces the current match, or all of them with one Undo, said in the notice', async () => {
    await open('hai ba hai', 'hai');
    await find('hai', '1/3');
    replaceToggle()!.click();
    await until(() => replaceField() !== null);
    expect(replaceToggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(replaceField());

    // Enter in its field replaces the current match, but not while a keyboard composes a word.
    typeInto(replaceField()!, 'hai mươi');
    press(replaceField()!, 'Enter', { isComposing: true });
    press(replaceField()!, 'Enter', { keyCode: 229 });
    await pause(20);
    expect(tiptap().getText({ blockSeparator: '|' })).toBe('hai ba hai|hai');
    press(replaceField()!, 'Enter');
    await until(() => tiptap().getText({ blockSeparator: '|' }) === 'hai mươi ba hai|hai');
    // On past what it put in: the next match.
    await until(() => count() === '2/3');
    button('Replace')!.click();
    await until(() => tiptap().getText({ blockSeparator: '|' }) === 'hai mươi ba hai mươi|hai');
    await until(() => count() === '3/3');

    typeInto(replaceField()!, '2');
    button('Replace all')!.click();
    await until(() => tiptap().getText({ blockSeparator: '|' }) === '2 mươi ba 2 mươi|2');
    await until(() => element.querySelector('.zre__notice')?.textContent === 'Replaced 3');
    await until(() => count() === 'No results');

    // The notice's Undo takes all three back at once.
    const undo = [...element.querySelectorAll<HTMLButtonElement>('.zre__notices button')].find(
      (candidate) => candidate.textContent === 'Undo',
    );
    undo!.click();
    await until(() => tiptap().getText({ blockSeparator: '|' }) === 'hai mươi ba hai mươi|hai');
  });

  it('gives the find field focus back as the replace row goes, with Replace or as edits stop', async () => {
    await open('hai ba hai');
    await find('hai', '1/2');
    replaceToggle()!.click();
    await until(() => replaceField() !== null);
    expect(document.activeElement).toBe(replaceField());

    // Replace again: the row goes, its field with it, and the find field has focus, not the page.
    replaceToggle()!.click();
    await until(() => replaceField() === null);
    expect(document.activeElement).toBe(field());

    // Pressed from the keyboard, the toggle has focus, and keeps it.
    replaceToggle()!.click();
    await until(() => replaceField() !== null);
    replaceToggle()!.focus();
    replaceToggle()!.click();
    await until(() => replaceField() === null);
    expect(document.activeElement).toBe(replaceToggle());

    // The editor stops taking edits while the row's field has focus.
    replaceToggle()!.click();
    await until(() => replaceField() !== null);
    mounted!.update({ readOnly: true });
    await until(() => replaceField() === null);
    expect(document.activeElement).toBe(field());
  });

  it('finds in a note that takes no edits, and offers no Replace there', async () => {
    await open('hai ba hai');
    await find('hai', '1/2');
    replaceToggle()!.click();
    await until(() => replaceField() !== null);

    mounted!.update({ readOnly: true });
    await until(() => replaceToggle() === null);
    expect(replaceField()).toBeNull();
    press(field()!, 'Enter');
    await until(() => count() === '2/2');
    expect(highlights()).toEqual(['hai', 'hai']);
  });

  it('opens from Find in More options on touch, on the keyboard, and Close gives the editor focus back', async () => {
    touchScreen();
    await mount({ defaultValue: doc('một hai') });
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="find"]') !== null);
    const item = document.querySelector<HTMLElement>('[data-item="find"]')!;
    expect(item.textContent).toBe('Find');
    expect(item.querySelector('[data-icon="search"]')).not.toBeNull();
    // No chord on a phone's sheet: it has no keys to press.
    expect(item.querySelector('kbd')).toBeNull();

    item.click();
    await until(() => field() !== null);
    expect(bar()!.classList.contains('zre-find--keyboard')).toBe(true);
    expect(bar()!.parentElement).toBe(document.body);
    expect(document.activeElement).toBe(field());
    expect(document.querySelector('.zre-dock')).toBeNull();
    await find('hai', '1/1');

    bar()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await until(() => bar() === null);
    await until(() => button('More options') !== null);
    expect(tiptap().view.hasFocus()).toBe(true);
    expect(selected()).toEqual([5, 'hai']);
  });

  it('shows the count beside the field with a mouse, and in the second row on the keyboard, the field kept wide', async () => {
    await open('một hai');
    await find('ba', 'No results');
    expect(field()!.parentElement!.querySelector('.zre-find__count')?.textContent).toBe('No results');
    mounted?.destroy();

    // On a phone: the field's row holds nothing beside it but the buttons.
    touchScreen();
    await open('một hai');
    expect(bar()!.classList.contains('zre-find--keyboard')).toBe(true);
    await find('ba', 'No results');
    const [first, second] = bar()!.querySelectorAll('.zre-find__row');
    expect(first!.querySelector('.zre-find__count')).toBeNull();
    expect(second!.querySelector('.zre-find__gap > .zre-find__count')?.textContent).toBe('No results');
  });

  it('offers Find in More options with its chord with a mouse, and only where there is find', async () => {
    await mount({ defaultValue: doc('một hai') });
    // The focus command waits a frame: in, before More opens.
    tiptap().commands.focus();
    await until(() => tiptap().view.hasFocus());
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="find"]') !== null);
    const item = document.querySelector<HTMLElement>('[data-item="find"]')!;
    // As a menu shows it: at the entry's end, out of its name.
    expect(item.getAttribute('aria-keyshortcuts')).toBe('Control+F');
    expect(item.querySelector('kbd')?.textContent).toBe('Ctrl+F');
    item.click();
    await until(() => field() !== null);
    expect(bar()!.classList.contains('zre-find--inline')).toBe(true);
    expect(document.activeElement).toBe(field());
    mounted?.destroy();

    touchScreen();
    await mount({ profile: 'comment', defaultValue: doc('một hai') });
    tiptap().commands.focus();
    await until(() => document.querySelector('.zre-dock') !== null);
    expect(button('More options')).toBeNull();
  });

  it("keeps a notice's Undo above the bar on the keyboard, its replace row too", async () => {
    touchScreen();
    await mount({ defaultValue: doc('một hai ba hai') });
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="find"]') !== null);
    document.querySelector<HTMLElement>('[data-item="find"]')!.click();
    await until(() => field() !== null);
    await find('hai', '1/2');
    replaceToggle()!.click();
    await until(() => replaceField() !== null);

    typeInto(replaceField()!, 'bốn');
    button('Replace all')!.click();
    await until(() => document.querySelector('.zre-undo-bar') !== null);
    // Three rows of the dock's height: the field's, the options', and the replace row.
    expect(document.querySelector<HTMLElement>('.zre-undo-bar')!.style.getPropertyValue('--zre-dock-cover')).toBe(
      '168px',
    );
  });

  it("tells the host it is editing while the bar shows on a phone, so the host's bottom bar stays away", async () => {
    touchScreen();
    const onEditingChange = vi.fn();
    await mount({ defaultValue: doc('một hai'), onEditingChange });
    tiptap().commands.focus();
    await until(() => button('More options') !== null);
    button('More options')!.click();
    await until(() => document.querySelector('[data-item="find"]') !== null);
    document.querySelector<HTMLElement>('[data-item="find"]')!.click();
    await until(() => field() !== null);
    await find('hai', '1/1');

    // The field has focus, not the text, and no dock shows: the bar alone keeps the host's bar away.
    expect(tiptap().view.hasFocus()).toBe(false);
    expect(document.querySelector('.zre-dock')).toBeNull();
    await pause(50);
    expect(onEditingChange.mock.lastCall).toEqual([true]);
  });

  it('keeps the scroll margin clear of the bar on a phone, as it grows with the replace row', async () => {
    touchScreen();
    await open('một hai ba hai');
    expect(bar()!.classList.contains('zre-find--keyboard')).toBe(true);
    await find('hai', '1/2');
    const bottom = () => (tiptap().view.props.scrollMargin as { bottom: number } | undefined)?.bottom;

    // The bar's two rows of the dock's height over the keyboard, and room above them.
    await until(() => bottom() === 2 * 56 + 24);
    replaceToggle()!.click();
    await until(() => replaceField() !== null);
    await until(() => bottom() === 3 * 56 + 24);
  });

  it('keeps Escape in the bar from a dialog around the editor, which would close on it', async () => {
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.appendChild(element);
    const heard: string[] = [];
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        heard.push(event.key);
      }
    });
    try {
      await open('một hai');
      await find('hai', '1/1');
      press(field()!, 'Escape');
      await until(() => bar() === null);
      expect(heard).toEqual([]);
    } finally {
      dialog.remove();
    }
  });

  it("keeps Escape's keyup from the host, whose overlays close on it, once", async () => {
    const heard: string[] = [];
    const hear = (event: KeyboardEvent) => heard.push(event.key);
    document.addEventListener('keyup', hear);
    try {
      await open('một hai');
      press(field()!, 'Escape');
      await until(() => bar() === null);
      // The key let go: the keyup comes to the text, which has focus again.
      const keyup = () => tiptap().view.dom.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
      keyup();
      expect(heard).toEqual([]);
      // The next one is the host's again.
      keyup();
      expect(heard).toEqual(['Escape']);
    } finally {
      document.removeEventListener('keyup', hear);
    }
  });
});

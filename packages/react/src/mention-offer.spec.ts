import type { Editor, JSONContent } from '@tiptap/core';

import type { MentionCandidate } from './models/mention-candidate.model.js';
import type { MentionOffer } from './models/mention-offer.model.js';
import type { MentionSource } from './models/mention-source.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the list's code loads. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const PEOPLE: MentionCandidate[] = [
  { id: 'me', name: 'Lan Vũ', detail: 'You' },
  { id: 'mai', name: 'Mai Võ', detail: 'Friend · not shared with yet', meta: { friend: true } },
];
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const MAI: JSONContent = { type: 'mention', attrs: { id: 'mai', label: 'Mai Võ', kind: 'user' } };

describe('what a host offers as a person goes in', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let run: ReturnType<typeof vi.fn<MentionOffer['run']>>;
  let onPick: ReturnType<typeof vi.fn<NonNullable<MentionSource['onPick']>>>;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    run = vi.fn<MentionOffer['run']>(() => 'Mai Võ can see it once you save.');
    // Whether the person is in by then: the host may look at the document.
    onPick = vi.fn<NonNullable<MentionSource['onPick']>>((person) =>
      person.meta?.['friend'] && JSON.stringify(mounted?.handle?.getJSON()).includes(`"${person.id}"`)
        ? { text: `${person.name} can't open this note yet.`, label: 'Let them see it', run }
        : undefined,
    );
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const mount = async (
    content: JSONContent[] = [text('Hỏi')],
    mentions: MentionSource = { initialData: PEOPLE, onPick },
  ) => {
    mounted = mountEditor(element, {
      host: {},
      profile: 'note',
      mentions,
      defaultValue: { type: 'doc', content: [{ type: 'paragraph', content }] },
    });
    await until(() => mounted?.handle != null);
    editorOf().commands.focus('end');
    editorOf().view.dom.dispatchEvent(new FocusEvent('focus'));
  };
  const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
  /** "@", then the person from its list. */
  const pick = async (name: string) => {
    editorOf().view.dispatch(editorOf().state.tr.insertText(' @'));
    await until(() => options().some((option) => option.textContent?.includes(name)));
    options()
      .find((option) => option.textContent?.includes(name))
      ?.click();
  };
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const button = () => element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo');
  const line = () => editorOf().getJSON().content?.[0]?.content ?? [];

  it('is said under the editor with its button, whose press says what came of it', async () => {
    await mount();
    await pick('Mai Võ');
    await until(() => button() !== null);

    // Told who they are, once they are in the text.
    expect(onPick.mock.calls).toEqual([[PEOPLE[1]]]);
    expect(line()).toEqual([text('Hỏi '), MAI, text(' ')]);
    expect([notice(), button()?.textContent]).toEqual(["Mai Võ can't open this note yet.", 'Let them see it']);
    expect(element.querySelector('.zre__notices')?.className).toBe('zre__notices zre__notices--offering');
    // Typing on leaves it: it is not about the last change, as Undo is.
    editorOf().view.dispatch(editorOf().state.tr.insertText('nhé'));
    expect(button()?.textContent).toBe('Let them see it');
    expect(run).not.toHaveBeenCalled();

    button()!.click();
    expect(run).toHaveBeenCalledTimes(1);
    await until(() => notice() === 'Mai Võ can see it once you save.');
    expect(button()).toBeNull();
    expect(element.querySelector('.zre__notices')?.className).toBe('zre__notices');
  });

  it('ends with the press where nothing more is said, and gives the editor a focus the button had', async () => {
    run.mockReturnValue(undefined);
    await mount();
    await pick('Mai Võ');
    await until(() => button() !== null);
    button()!.focus();
    button()!.click();

    await until(() => notice() === '');
    expect(document.activeElement).toBe(element.querySelector('.ProseMirror'));
  });

  it('is nothing for somebody who can open it already, or from a host that offers nothing', async () => {
    await mount();
    await pick('Lan Vũ');
    await until(() => onPick.mock.calls.length === 1);
    expect([notice(), button()]).toEqual(['', null]);
    mounted?.destroy();
    document.body.replaceChildren(element);

    await mount(undefined, { initialData: PEOPLE });
    await pick('Mai Võ');
    await until(() => line().length === 3);
    expect([notice(), button()]).toEqual(['', null]);
  });

  it('comes for a person a chip is changed to as well', async () => {
    await mount([text('Hỏi '), { type: 'mention', attrs: { id: 'me', label: 'Lan Vũ', kind: 'user' } }]);
    element
      .querySelector('.ProseMirror [data-type="mention"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const change = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Change"]');
    await until(() => change() !== null);
    change()!.click();
    const found = () =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('.zre-reference-sheet__option')).find((option) =>
        option.textContent?.includes('Mai Võ'),
      );
    await until(() => found() !== undefined);
    found()!.click();
    await until(() => button() !== null);

    expect(line()).toEqual([text('Hỏi '), MAI]);
    expect(onPick.mock.calls).toEqual([[PEOPLE[1]]]);
    expect(notice()).toBe("Mai Võ can't open this note yet.");
  });

  it('is nothing where the person did not go in: the editor stopped taking edits meanwhile', async () => {
    await mount([text('Hỏi '), { type: 'mention', attrs: { id: 'me', label: 'Lan Vũ', kind: 'user' } }]);
    element
      .querySelector('.ProseMirror [data-type="mention"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const change = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Change"]');
    await until(() => change() !== null);
    change()!.click();
    const found = () => document.querySelectorAll<HTMLButtonElement>('.zre-reference-sheet__option')[1];
    await until(() => found() !== undefined);
    editorOf().setEditable(false);
    found()!.click();
    await until(() => notice() !== '');

    expect(notice()).toBe("This can't be edited right now.");
    expect(onPick).not.toHaveBeenCalled();
  });

  it('is by the thumb on a phone, over the keyboard', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
    await mount();
    await pick('Mai Võ');
    const bar = () => document.querySelector('.zre-undo-bar');
    await until(() => bar() !== null);

    expect(bar()?.textContent).toBe("Mai Võ can't open this note yet.Let them see it");
    bar()!.querySelector<HTMLButtonElement>('button')!.click();
    expect(run).toHaveBeenCalledTimes(1);
    await until(() => bar() === null && notice() === 'Mai Võ can see it once you save.');
  });
});

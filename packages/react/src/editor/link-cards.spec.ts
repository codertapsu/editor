// The code that draws a link alone on its line as a card (link-cards.ts): a
// chunk of its own, loaded with the first link that may be one, where the
// page lends what knows the pages. What it draws: draw-link-cards.spec.ts.
import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';

const NEWS = 'https://news.example/a';
const p = (text: string, href?: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text, ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}) }],
});

describe('the code of the link cards', () => {
  /** How often it was asked for, and how often it fails yet, as offline. */
  const chunk = { asked: 0, failures: 0 };
  const destroyed = vi.fn();
  let editor: Editor | undefined;

  const open = async (content: JSONContent[], lent = true) => {
    const { LinkCards } = await import('./link-cards.js');
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions(),
        LinkCards.configure({ preview: () => (lent ? async () => null : undefined) }),
      ],
      content: { type: 'doc', content },
    });
    await settle();
  };
  const settle = async () => {
    await vi.advanceTimersByTimeAsync(600);
    await vi.dynamicImportSettled();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    Object.assign(chunk, { asked: 0, failures: 0 });
    destroyed.mockClear();
    vi.doMock('./draw-link-cards.js', () => {
      chunk.asked += 1;
      if (chunk.failures > 0) {
        chunk.failures -= 1;
        throw new TypeError('Failed to fetch dynamically imported module');
      }

      return { drawLinkCards: () => ({ over: () => null, changed: () => undefined, destroy: destroyed }) };
    });
  });
  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    document.body.replaceChildren();
    vi.doUnmock('./draw-link-cards.js');
    vi.useRealTimers();
  });

  it('comes with the first link that may be a card, and goes with the editor', async () => {
    await open([p('Một'), p('Hai')]);
    editor?.commands.insertContentAt(1, 'Lời ');
    await settle();
    expect(chunk.asked).toBe(0);

    editor?.commands.insertContentAt(0, p(NEWS, NEWS));
    await vi.advanceTimersByTimeAsync(400);
    expect(chunk.asked).toBe(0);
    await settle();
    expect(chunk.asked).toBe(1);
    editor?.destroy();
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it('is not asked for on a page that lends nothing for it', async () => {
    await open([p(NEWS, NEWS)], false);

    expect(chunk.asked).toBe(0);
  });

  it('that failed to load is asked for again after the next change', async () => {
    chunk.failures = 1;
    await open([p(NEWS, NEWS), p('Hai')]);
    expect(chunk.asked).toBe(1);
    editor?.commands.insertContentAt(editor.state.doc.content.size - 1, '.');
    await settle();

    expect(chunk.asked).toBe(2);
  });
});

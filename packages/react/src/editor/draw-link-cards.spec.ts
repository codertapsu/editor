import { createSchemaExtensions } from '@codertapsu/editor-core';
import type { LinkPreview, LinkPreviews } from '@codertapsu/editor-render';
import { Editor, type JSONContent } from '@tiptap/core';

import { ASK_AFTER } from './draw-link-cards.js';
import { LinkCards } from './link-cards.js';

const NEWS = 'https://news.example/a';
const SHOP = 'https://shop.example/b';
const text = (value: string, href?: string): JSONContent => ({
  type: 'text',
  text: value,
  ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const alone = (href: string) => p(text(href, href));

describe('a link alone on its line, in the editor', () => {
  let editor: Editor;
  let ask: ReturnType<typeof vi.fn<LinkPreviews>>;
  const pages: Record<string, LinkPreview | null> = {
    [NEWS]: {
      title: 'Bảng giá',
      description: 'Từ tháng 1',
      siteName: 'Báo Mới',
      picture: 'https://cdn.example/a.webp?"x"',
    },
    [SHOP]: { title: 'Plain' },
  };

  /** The pictures the cards asked for: jsdom loads none by itself. */
  let pictures: HTMLImageElement[];
  /** One of them comes, as large as it is. */
  const come = (nth: number, naturalWidth: number, naturalHeight: number) => {
    Object.defineProperties(pictures[nth], {
      naturalWidth: { value: naturalWidth },
      naturalHeight: { value: naturalHeight },
    });
    pictures[nth].dispatchEvent(new Event('load'));
  };
  const news = () => editor.view.dom.querySelector('p')!;
  const fit = () => news().style.getPropertyValue('--zre-card-fit');

  /** Lets the code load, the questions go out and the answers come back. */
  const settle = async (ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  };
  const open = async (content: JSONContent[], preview: LinkPreviews | null = ask) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), LinkCards.configure({ preview: () => preview ?? undefined })],
      content: { type: 'doc', content },
    });
    await settle(600);
  };
  /** Each paragraph's words, and its card's title. */
  const lines = () =>
    [...editor.view.dom.querySelectorAll('p')].map((line) => [line.textContent, line.getAttribute('data-card-title')]);

  beforeEach(() => {
    vi.useFakeTimers();
    ask = vi.fn<LinkPreviews>(async (url) => pages[url] ?? null);
    pictures = [];
    const Real = Image;
    vi.stubGlobal('Image', function () {
      pictures.push(new Real());
      return pictures.at(-1);
    });
  });
  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows a card, drawn from attributes on its line, once its page has said what it is', async () => {
    await open([alone(NEWS), alone(SHOP), alone('https://silent.example/')]);

    expect(lines().slice(0, 3)).toEqual([
      [NEWS, 'Bảng giá'],
      [SHOP, 'Plain'],
      ['https://silent.example/', null],
    ]);
    const shop = [...editor.view.dom.querySelectorAll('p')][1];
    expect(news().className).toBe('zre-link-card');
    // The address's own host first, always, and then what the page calls its site.
    expect(news().getAttribute('data-card-about')).toBe('news.example · Báo Mới\nTừ tháng 1');
    // Without a name of its own, the site is its address's; with nothing about it, the card is a short one.
    expect([shop.className, shop.getAttribute('data-card-about')]).toEqual([
      'zre-link-card zre-link-card--short',
      'shop.example',
    ]);
    // Nothing is in the text for it, and nothing stored.
    expect(news().querySelectorAll('*')).toHaveLength(1);
    expect(editor.getJSON().content?.[0]).toMatchObject(alone(NEWS));
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('shows the picture once it has loaded, filling its part of the card in its own shape', async () => {
    await open([alone(NEWS), alone(SHOP), p(text('Ba'))]);
    expect(pictures.map(({ src, referrerPolicy }) => [src, referrerPolicy])).toEqual([
      ['https://cdn.example/a.webp?%22x%22', 'no-referrer'],
    ]);
    // Twice as wide as it is high: as high as the card, and as much of it cut on either side.
    come(0, 400, 200);
    expect(news().className).toBe('zre-link-card zre-link-card--picture');
    expect(news().style.getPropertyValue('--zre-card-picture')).toBe('url("https://cdn.example/a.webp?%22x%22")');
    expect(fit()).toBe('right -52px center / auto 100%');

    // Kept as the text goes on, and not asked for again.
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '.');
    expect(fit()).toBe('right -52px center / auto 100%');
    expect(pictures).toHaveLength(1);
  });

  it.each([
    ['a tall one', 100, 300, 'right center / 88px auto'],
    ['one that does not say how large it is', 0, 0, 'right center / 88px auto'],
  ])('fits %s, cut above and below', async (_name, width, height, expected) => {
    await open([alone(NEWS)]);
    come(0, width, height);

    expect(fit()).toBe(expected);
  });

  it('fits it to a short card, where the page says nothing about itself', async () => {
    ask.mockResolvedValue({ title: 'Bảng giá', picture: 'https://cdn.example/a.webp' });
    await open([alone(NEWS)]);
    come(0, 400, 200);

    expect(news().className).toBe('zre-link-card zre-link-card--short zre-link-card--picture');
    expect(fit()).toBe('right -16px center / auto 100%');
  });

  it('cuts a long name of the site, never the host before it', async () => {
    ask.mockResolvedValue({ title: 'Bảng giá', siteName: 'Báo Mới, tin nhanh Việt Nam và thế giới mỗi ngày' });
    const host = 'ban-tin.rat-dai-dong.news.example';
    await open([alone(`https://${host}/a`)]);

    expect(news().getAttribute('data-card-about')).toBe(`${host} · Báo Mới, tin n…`);
  });

  it('stays without a picture that does not load', async () => {
    await open([alone(NEWS)]);
    pictures[0].dispatchEvent(new Event('error'));
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, { type: 'paragraph' });

    expect(news().className).toBe('zre-link-card');
    expect(pictures).toHaveLength(1);
  });

  it('asks for a new one a moment after the last change, and for each address once', async () => {
    await open([alone(NEWS), p(text('Hai'))]);
    editor.commands.insertContentAt(0, [alone(SHOP), alone(NEWS)]);
    await settle(ASK_AFTER - 100);
    // Known already: there at once.
    expect(lines().slice(0, 3)).toEqual([
      [SHOP, null],
      [NEWS, 'Bảng giá'],
      [NEWS, 'Bảng giá'],
    ]);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '.');
    await settle(ASK_AFTER - 100);
    expect(ask).toHaveBeenCalledTimes(1);
    await settle(200);

    expect(lines()[0]).toEqual([SHOP, 'Plain']);
    expect(ask.mock.calls.map(([url]) => url)).toEqual([NEWS, SHOP]);
  });

  it('is a link again as soon as it is not alone, and a card again once it is', async () => {
    await open([alone(NEWS)]);
    editor.commands.insertContentAt(NEWS.length + 1, { type: 'text', text: ' xem' });
    expect(lines()[0]).toEqual([`${NEWS} xem`, null]);
    editor.commands.deleteRange({ from: NEWS.length + 1, to: NEWS.length + 5 });

    expect(lines()[0]).toEqual([NEWS, 'Bảng giá']);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('is none in a sentence, with words of its own, in a list or a table, or where it may not be asked about', async () => {
    const link = alone(NEWS);
    await open([
      p(text('Xem '), text(NEWS, NEWS)),
      p(text('Bảng giá', NEWS)),
      { type: 'bulletList', content: [{ type: 'listItem', content: [link] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [link] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [link] }] }] },
      alone('https://news.example/a?token=1'),
    ]);
    await settle(ASK_AFTER);
    expect(ask).not.toHaveBeenCalled();

    // In a quote and a callout there is room.
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'blockquote', content: [link] },
        { type: 'callout', content: [link] },
      ],
    });
    await settle(ASK_AFTER + 100);
    expect(
      lines()
        .map(([, title]) => title)
        .filter(Boolean),
    ).toEqual(['Bảng giá', 'Bảng giá']);
  });

  it('asks nobody where the page lends nothing for it', async () => {
    await open([alone(NEWS)], null);
    await settle(5_000);

    expect(lines()[0]).toEqual([NEWS, null]);
  });

  it('gives up asking for one that is gone, and for all of them with the editor', async () => {
    const signals: AbortSignal[] = [];
    ask.mockImplementation((_url, { signal }) => {
      signals.push(signal);

      return new Promise(() => undefined);
    });
    await open([alone(NEWS), alone(SHOP)]);
    expect(signals.map(({ aborted }) => aborted)).toEqual([false, false]);
    editor.commands.deleteRange({ from: 0, to: NEWS.length + 2 });
    await settle(ASK_AFTER);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);

    editor.destroy();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
  });

  it('draws nothing in the middle of a word being composed, and all of it with what comes next', async () => {
    let answer: (page: LinkPreview) => void = () => undefined;
    ask.mockImplementation(() => new Promise((answered) => (answer = answered)));
    await open([alone(NEWS), p(text('Hai'))]);
    const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    const update = vi.spyOn(editor.view, 'updateState');
    answer({ title: 'Bảng giá' });
    await settle();
    expect(update).not.toHaveBeenCalled();
    expect(lines()[0]).toEqual([NEWS, null]);

    composing.mockReturnValue(false);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '.');
    expect(lines()[0]).toEqual([NEWS, 'Bảng giá']);
  });
});

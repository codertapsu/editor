import { printRichContent } from './print.js';

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const image = (src: string) => ({ type: 'image', attrs: { src } });

describe('printRichContent', () => {
  let print: ReturnType<typeof vi.fn<() => void>>;
  /** What stood on the page, for paper, as each was printed. */
  let printed: { html: string; title: string; printing: boolean; onScreen: boolean }[];
  const view = () => document.querySelector<HTMLElement>('body > .zdoc-print');
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    printed = [];
    print = vi.fn(() => {
      printed.push({
        html: view()?.innerHTML ?? '',
        title: document.title,
        printing: document.documentElement.classList.contains('zdoc-printing'),
        onScreen: view()?.style.display !== 'none',
      });
    });
    vi.stubGlobal('print', print);
    document.title = 'The app';
    document.body.innerHTML = '<main>The page</main>';
  });

  afterEach(() => {
    // The next press takes out what is left of the last one.
    window.dispatchEvent(new Event('pointerdown'));
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('puts the read view on the page, for paper alone, under its name, and the page back at the next press', async () => {
    await printRichContent(doc(p('Họp <b>lúc</b> 9 giờ')), { title: 'Biên bản & việc' });

    expect(print).toHaveBeenCalledOnce();
    expect(printed[0]).toEqual({
      html: '<h1 class="zdoc-print__title">Biên bản &amp; việc</h1><div class="zdoc-view"><p>Họp &lt;b&gt;lúc&lt;/b&gt; 9 giờ</p></div>',
      title: 'Biên bản & việc',
      printing: true,
      onScreen: false,
    });
    // A phone's preview goes on reading the page after print() has come back.
    expect(view()).not.toBeNull();

    window.dispatchEvent(new Event('pointerdown'));
    expect(view()).toBeNull();
    expect(document.title).toBe('The app');
    expect(document.documentElement.className).toBe('');
    expect(document.body.innerHTML).toBe('<main>The page</main>');
  });

  it('prints without a name, in the class the page styles its read view by, and a key puts the page back too', async () => {
    await printRichContent(doc(p('Một')), { viewClass: 'my-content' });
    expect(printed[0]).toMatchObject({ html: '<div class="my-content"><p>Một</p></div>', title: 'The app' });

    window.dispatchEvent(new Event('keydown'));
    expect(view()).toBeNull();
  });

  it('leaves a name the page has taken since', async () => {
    await printRichContent(doc(p('Một')), { title: 'Ghi chú' });
    document.title = 'Another page';
    window.dispatchEvent(new Event('pointerdown'));
    expect(document.title).toBe('Another page');
  });

  it('prints folded sections open', async () => {
    const section = {
      type: 'details',
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'More' }] },
        { type: 'detailsContent', content: [p('Inside')] },
      ],
    };
    await printRichContent(doc(section));
    expect(view()?.querySelector('details')?.open).toBe(true);
  });

  it('waits for the pictures, those that fail too, and asks for each at once', async () => {
    const done = printRichContent(doc(image('https://example.com/a.png'), image('https://example.com/b.png')));
    await settled();
    const pictures = Array.from(view()!.querySelectorAll('img'));
    expect(pictures.map((each) => each.loading)).toEqual(['eager', 'eager']);
    expect(print).not.toHaveBeenCalled();

    pictures[0]!.dispatchEvent(new Event('load'));
    await settled();
    expect(print).not.toHaveBeenCalled();
    pictures[1]!.dispatchEvent(new Event('error'));
    await done;
    expect(print).toHaveBeenCalledOnce();
  });

  it('waits ten seconds for a picture that never comes', async () => {
    vi.useFakeTimers();
    const done = printRichContent(doc(image('https://example.com/a.png')));
    await vi.advanceTimersByTimeAsync(9_900);
    expect(print).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect(print).toHaveBeenCalledOnce();
  });

  it('prints the last one asked for, once, when another was still waiting', async () => {
    const first = printRichContent(doc(image('https://example.com/a.png')), { title: 'First' });
    await settled();
    const picture = view()!.querySelector('img')!;
    await printRichContent(doc(p('Second')), { title: 'Second' });
    picture.dispatchEvent(new Event('load'));
    await first;

    expect(printed.map(({ title }) => title)).toEqual(['Second']);
    expect(document.querySelectorAll('.zdoc-print')).toHaveLength(1);
  });

  it('puts the page back, and says so, where printing fails or cannot be', async () => {
    print.mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    await expect(printRichContent(doc(p('Một')), { title: 'Ghi chú' })).rejects.toThrow('blocked');
    expect(view()).toBeNull();
    expect(document.title).toBe('The app');

    vi.stubGlobal('print', undefined);
    await expect(printRichContent(doc(p('Một')))).rejects.toThrow('This page cannot print');
    expect(view()).toBeNull();
  });
});

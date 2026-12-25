import { linkCards } from './link-cards.js';
import type { LinkPreview, LinkPreviews } from './models/link-preview.model.js';
import { docToDisplayHtml } from './render-rich-content.js';

const address = (at: string) => `https://${at}.example/page`;
const line = (href: string, text = href) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }],
});

/** jsdom has no IntersectionObserver: this one is moved by hand. */
class FakeObserver {
  public static last: FakeObserver | null = null;
  public readonly targets = new Set<Element>();

  public constructor(
    private readonly _tell: IntersectionObserverCallback,
    public readonly options?: IntersectionObserverInit,
  ) {
    FakeObserver.last = this;
  }

  public observe(target: Element): void {
    this.targets.add(target);
  }

  public unobserve(target: Element): void {
    this.targets.delete(target);
  }

  public disconnect(): void {
    this.targets.clear();
  }

  public near(target: Element, isIntersecting = true): void {
    if (this.targets.has(target)) {
      this._tell([{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
  }
}

describe('a link alone on its line, in the read view', () => {
  let root: HTMLElement;
  let undo: (() => void) | undefined;
  const pages: Record<string, LinkPreview | null> = {
    [address('news')]: {
      title: 'Bảng giá <mới>',
      description: 'Từ tháng 1',
      siteName: 'Báo Mới',
      picture: 'https://cdn.example/a.webp',
    },
    [address('plain')]: { title: 'Plain' },
    [address('silent')]: null,
  };
  const ask = vi.fn<LinkPreviews>();

  const draw = (...content: object[]) => {
    root.innerHTML = docToDisplayHtml({ type: 'doc', content });
  };
  const wire = async () => {
    undo = linkCards(root, ask);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const links = () => [...root.querySelectorAll<HTMLAnchorElement>('a.zdoc-link')];
  const cards = () => links().map((link) => link.classList.contains('zdoc-link-card'));

  beforeEach(() => {
    // One of its own for each test: what it said is kept by it.
    ask.mockReset().mockImplementation(async (url) => pages[url] ?? null);
    root = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    undo?.();
    root.remove();
    vi.unstubAllGlobals();
  });

  it('is a card with the page’s title, its site, its words and its picture, still the link it was', async () => {
    draw(line(address('news')), line(address('plain')), line(address('silent')));
    const [news] = links();
    // A provider of its own: the answers are kept by it.
    undo = linkCards(root, (url, options) => ask(url, options));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(cards()).toEqual([true, true, false]);
    expect(links()[0]).toBe(news);
    expect(news.getAttribute('href')).toBe(address('news'));
    expect(
      [...news.querySelectorAll('[class^="zdoc-link-card__"]')].map((each) => [each.className, each.textContent]),
    ).toEqual([
      ['zdoc-link-card__body', 'Bảng giá <mới>news.example · Báo MớiTừ tháng 1'],
      ['zdoc-link-card__title', 'Bảng giá <mới>'],
      // Where it leads, always, whatever the page calls itself.
      ['zdoc-link-card__site', 'news.example · Báo Mới'],
      ['zdoc-link-card__host', 'news.example'],
      ['zdoc-link-card__name', ' · Báo Mới'],
      ['zdoc-link-card__text', 'Từ tháng 1'],
      ['zdoc-link-card__picture', ''],
    ]);
    expect(news.querySelector('img')).toMatchObject({ alt: '', src: 'https://cdn.example/a.webp', loading: 'lazy' });
    // Without a name of its own, the address's host alone.
    expect(links()[1].textContent).toBe('Plainplain.example');
    expect(links()[2].textContent).toBe(address('silent'));
  });

  it('goes without a picture that cannot be loaded', async () => {
    draw(line(address('news')));
    undo = linkCards(root, (url, options) => ask(url, options));
    await new Promise((resolve) => setTimeout(resolve, 0));
    links()[0].querySelector('img')?.dispatchEvent(new Event('error'));

    expect(links()[0].querySelector('img')).toBeNull();
    expect(cards()).toEqual([true]);
  });

  it('is asked about only where it is alone, as its own address, outside a list and a table, and may be asked about', async () => {
    const alone = line(address('news'));
    draw(
      line(address('news'), 'A page with a name'),
      { type: 'paragraph', content: [{ type: 'text', text: 'See ' }, ...alone.content] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [alone] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [alone] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [alone] }] }] },
      line('https://news.example/?token=abc'),
    );
    await wire();
    expect(ask).not.toHaveBeenCalled();
    expect(root.querySelector('.zdoc-link-alone')).toBeNull();

    draw({ type: 'callout', content: [alone] }, { type: 'blockquote', content: [alone] });
    expect(root.querySelectorAll('.zdoc-link-alone')).toHaveLength(2);
  });

  it('is asked about as the reader comes near it, once', async () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    draw(line(address('news')), line(address('plain')));
    const [news, plain] = links();
    await wire();
    expect(ask).not.toHaveBeenCalled();
    FakeObserver.last?.near(news, false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ask).not.toHaveBeenCalled();
    FakeObserver.last?.near(news);
    FakeObserver.last?.near(news);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(ask.mock.calls.map(([url]) => url)).toEqual([address('news')]);
    expect(FakeObserver.last?.targets).toEqual(new Set([plain]));
  });

  it('is the link it was once undone, and hears no answer that comes after', async () => {
    draw(line(address('news')), line(address('plain')));
    const drawn = root.innerHTML;
    let answer: (preview: LinkPreview) => void = () => undefined;
    let signal: AbortSignal | undefined;
    undo = linkCards(root, (url, options) => {
      if (url === address('news')) {
        return ask(url, options);
      }
      signal = options.signal;

      return new Promise((answered) => (answer = answered));
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cards()).toEqual([true, false]);

    undo();
    expect(root.innerHTML).toBe(drawn);
    expect(signal?.aborted).toBe(true);
    answer({ title: 'Too late' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.innerHTML).toBe(drawn);
  });
});

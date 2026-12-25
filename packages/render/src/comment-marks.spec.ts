import { commentMarks, type CommentMarks, type KeptPassage } from './comment-marks.js';
import { enhanceRichContent } from './interactive-blocks.js';
import { docToDisplayHtml } from './render-rich-content.js';
import { richContentTextsIn } from './rich-content-texts.js';

const text = (value: string, ...marks: object[]) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
const p = (...content: object[]) => ({ type: 'paragraph', content });

describe('the commented passages of a read view', () => {
  let root: HTMLElement;
  let marks: CommentMarks;
  const pressed = vi.fn();

  const draw = (...content: object[]) => {
    root.innerHTML = docToDisplayHtml({ type: 'doc', content });
    marks = commentMarks(root, { onPress: pressed });
  };
  /** Selects from one text to another, as a reader does. */
  const select = (from: string, to = from) => {
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      nodes.push(walker.currentNode as Text);
    }
    const head = nodes.find((node) => node.data.includes(from))!;
    const tail = nodes.filter((node) => node.data.includes(to)).at(-1)!;
    getSelection()?.setBaseAndExtent(head, head.data.indexOf(from), tail, tail.data.indexOf(to) + to.length);
  };
  const keep = (from: string, to = from): KeptPassage => {
    select(from, to);
    const kept = marks.selected();
    if (!kept) {
      throw new Error(`nothing selected of ${from}`);
    }

    return kept;
  };
  const marked = () => [...root.querySelectorAll('.zdoc-comment')].map((mark) => mark.textContent);
  const press = (words: string) =>
    [...root.querySelectorAll<HTMLElement>('.zdoc-comment')].find((mark) => mark.textContent === words)?.click();

  beforeEach(() => {
    pressed.mockClear();
    root = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    marks.destroy();
    root.remove();
    getSelection()?.removeAllRanges();
  });

  it('are marked where their words are, a press telling which, and the text is as it was in the end', () => {
    draw(p(text('Họp thứ hai lúc 9 giờ.')), p(text('Mang '), text('hợp', { type: 'bold' }), text(' đồng.')));
    const drawn = root.innerHTML;
    const [time, contract] = [keep('9 giờ'), keep('hợp', ' đồng')];
    expect([time.quote, contract.quote]).toEqual(['9 giờ', 'hợp đồng']);

    expect(
      marks.show([
        { id: 'b', ...contract },
        { id: 'a', ...time },
      ]),
      // In the text's order.
    ).toEqual(['a', 'b']);
    expect(marked()).toEqual(['9 giờ', 'hợp', ' đồng']);
    expect(root.querySelector('strong')?.innerHTML).toBe('<span role="mark" class="zdoc-comment">hợp</span>');
    press('9 giờ');
    press(' đồng');
    expect(pressed.mock.calls).toEqual([['a'], ['b']]);

    marks.destroy();
    expect(root.innerHTML).toBe(drawn);
    root.querySelector('p')?.click();
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it('are marked over several lines, and where one lies in another or across its end', () => {
    draw(p(text('Một hai ba bốn')), p(text('năm sáu')));
    const [wide, narrow, across] = [keep('hai', 'năm'), keep('ba'), keep('bốn', 'năm sáu')];
    marks.show([
      { id: 'wide', ...wide },
      { id: 'narrow', ...narrow },
      { id: 'across', ...across },
    ]);

    expect(marked()).toEqual(['hai ', 'ba', ' ', 'bốn', 'năm', ' sáu']);
    // The one that lies inside the other.
    press('ba');
    press('hai ');
    press(' sáu');
    expect(pressed.mock.calls).toEqual([['narrow'], ['wide'], ['across']]);
  });

  it('are shown anew each time, and those no longer there are told by their absence', () => {
    draw(p(text('Một hai ba')));
    const kept = keep('hai');
    marks.show([{ id: 'a', ...kept }]);
    expect(marks.show([{ id: 'gone', anchor: '', quote: 'không có ở đây' }])).toEqual([]);
    expect(marked()).toEqual([]);
    expect(marks.show([{ id: 'a', ...kept }])).toEqual(['a']);
    expect(marked()).toEqual(['hai']);
  });

  it('leave what the reader has selected beside them, as others comment meanwhile', () => {
    draw(p(text('Mang hợp đồng cho khách')));
    const [contract, bring] = [keep('hợp đồng'), keep('Mang')];
    select('cho khách');
    marks.show([{ id: 'a', ...contract }]);
    expect(getSelection()?.toString()).toBe('cho khách');
    const [mark] = root.querySelectorAll('.zdoc-comment');
    marks.show([{ id: 'a', ...contract }]);
    // Nothing new: nothing is drawn.
    expect(root.querySelector('.zdoc-comment')).toBe(mark);
    marks.show([
      { id: 'a', ...contract },
      { id: 'b', ...bring },
    ]);
    expect(marked()).toEqual(['Mang', 'hợp đồng']);
    expect(getSelection()?.toString()).toBe('cho khách');
    marks.destroy();
    expect(root.querySelector('p')?.childNodes).toHaveLength(1);
    expect(getSelection()?.toString()).toBe('cho khách');
  });

  it('mark the one being read, whatever is shown anew meanwhile', () => {
    draw(p(text('Một hai ba')));
    const [one, two] = [keep('Một'), keep('ba')];
    const shown = [
      { id: 'a', ...one },
      { id: 'b', ...two },
    ];
    marks.show(shown);
    marks.point('b');
    const current = () => [...root.querySelectorAll('.zdoc-comment--current')].map((mark) => mark.textContent);
    expect(current()).toEqual(['ba']);
    marks.show(shown);
    expect(current()).toEqual(['ba']);
    marks.point(null);
    expect(current()).toEqual([]);
  });

  it('are brought on the screen, out of a closed section and another tab', () => {
    const tab = (title: string, words: string) => ({
      type: 'tab',
      content: [{ type: 'tabTitle', content: [text(title)] }, p(text(words))],
    });
    draw(
      {
        type: 'details',
        attrs: { open: false },
        content: [
          { type: 'detailsSummary', content: [text('Mục')] },
          { type: 'detailsContent', content: [p(text('trong mục'))] },
        ],
      },
      { type: 'tabs', content: [tab('Một', 'thẻ này'), tab('Hai', 'thẻ kia')] },
    );
    const unwire = enhanceRichContent(root, richContentTextsIn('en'));
    marks.show([
      { id: 'a', ...keep('trong mục') },
      { id: 'b', ...keep('thẻ kia') },
    ]);
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 5000, 10, 10));
    marks.reveal('a');
    expect(root.querySelector('details')?.open).toBe(true);
    expect(scrolled).toHaveBeenCalledTimes(1);
    const selected = () => root.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    expect(selected()).toBe('Một');
    marks.reveal('b');
    expect(selected()).toBe('Hai');

    // On the screen already, and nowhere.
    box.mockReturnValue(new DOMRect(0, 10, 10, 10));
    marks.reveal('b');
    marks.reveal('nobody');
    expect(scrolled).toHaveBeenCalledTimes(2);
    unwire();
    box.mockRestore();
  });

  it('take a chip whole, and leave a link its press', () => {
    const link = { type: 'link', attrs: { href: 'https://example.com/a' } };
    draw(
      p(text('Gọi '), { type: 'mention', attrs: { id: 'mai', label: 'Mai' } }, text(' xem '), text('trang này', link)),
    );
    const kept = keep('Gọi', 'trang này');
    expect(kept.quote).toBe('Gọi @Mai xem trang này');
    marks.show([{ id: 'a', ...kept }]);

    expect(root.querySelector('.zdoc-mention')?.className).toContain('zdoc-comment');
    expect(root.querySelector('.zdoc-mention')?.innerHTML).toBe('@Mai');
    // Only so that jsdom goes nowhere: long after the marks had the press.
    document.addEventListener('click', (event) => event.preventDefault(), { once: true });
    root.querySelector<HTMLElement>('a .zdoc-comment')?.click();
    expect(pressed).not.toHaveBeenCalled();
    root.querySelector<HTMLElement>('.zdoc-mention')?.click();
    expect(pressed).toHaveBeenCalledWith('a');
  });

  it('are read by what a chip is called in the document, as an editor reads it, whatever it shows by now', async () => {
    const task = { type: 'mention', attrs: { id: 't1', kind: 'task', label: 'Gọi khách' } };
    draw(p(text('Xong '), task, text(' trước đã')), p(text('Dòng khác')));
    const stored = keep('Xong', 'trước');
    expect(stored.quote).toBe('Xong Gọi khách trước');

    const label = 'Gọi khách hàng ở Huế trước chín giờ';
    const unwire = enhanceRichContent(root, richContentTextsIn('en'), {
      references: { task: { resolve: async () => ({ t1: { access: true, label, status: 'done' as const } }) } },
    });
    await vi.waitFor(() => expect(root.querySelector('.zdoc-mention')?.textContent).toContain(label));
    expect(marks.show([{ id: 'a', ...stored }])).toEqual(['a']);
    expect(marked()).toEqual(['Xong ', `${label}, done`, ' trước']);
    // And so a reader's comment is found again in the editor.
    expect(keep('Xong', ' đã').quote).toBe('Xong Gọi khách trước đã');
    unwire();
  });

  it('are of the document’s own words: not a table of contents’, a file’s name or an address in a card', () => {
    draw(
      { type: 'tableOfContents', attrs: { depth: 2 } },
      { type: 'heading', attrs: { level: 2 }, content: [text('Kế hoạch')] },
      { type: 'file', attrs: { src: 'https://cdn.example.com/a.pdf', name: 'Kế hoạch.pdf' } },
      { type: 'codeBlock', content: [text('const a = 1;')] },
    );
    const heading = keepHeading();
    expect(heading.quote).toBe('Kế hoạch const a = 1;');
    marks.show([{ id: 'a', ...heading }]);
    expect(marked()).toEqual(['Kế hoạch', 'const a = 1;']);
    expect(root.querySelector('h2 .zdoc-comment')).not.toBeNull();

    function keepHeading(): KeptPassage {
      getSelection()?.selectAllChildren(root);

      return marks.selected()!;
    }
  });

  it('can be begun by nothing selected, something elsewhere, or spaces alone', () => {
    draw(p(text('Một   hai')));
    expect(marks.selected()).toBeNull();
    const other = document.body.appendChild(document.createElement('p'));
    other.textContent = 'Chữ khác';
    getSelection()?.selectAllChildren(other);
    expect(marks.selected()).toBeNull();
    select('   ');
    expect(marks.selected()).toBeNull();
    other.remove();
  });
});

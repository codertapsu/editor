import { storedWords } from './chip-words.js';
import { findPassage, keepPassage, type KeptPassage, PassageText, type TextRun } from './passages.js';

export {
  findPassage,
  keepPassage,
  type KeptPassage,
  liveMarkOf,
  PassageText,
  QUOTE_MOST,
  type TextRun,
} from './passages.js';

/** A comment's passage, to be marked in a read view. */
export interface CommentedPassage extends KeptPassage {
  id: string;
}

/** The commented passages of one read view (commentMarks). */
export interface CommentMarks {
  /** Marks these, in place of those marked before; says which of them are still in the text, in its order. */
  show: (passages: readonly CommentedPassage[]) => readonly string[];
  /** Marks one of them as the one being read; null for none. */
  point: (id: string | null) => void;
  /** Brings one on the screen where it is not: closed sections around it open, and the tab it is in is chosen. */
  reveal: (id: string) => void;
  /** What the reader has selected of the text, to comment on it; null for nothing of it. */
  selected: () => KeptPassage | null;
  /** The text as it was drawn. */
  destroy: () => void;
}

/** A character's place on the page. */
interface PagePlace {
  node: Text;
  offset: number;
}

/** The lines of a document, as render-rich-content draws them: what an editor has as its blocks of text. */
const LINES = 'p, h1, h2, h3, pre > code, summary';
/** What the read view says of its own among them, or draws for a block that has no text. */
const NOT_ITS_TEXT = [
  '.zdoc-toc',
  '.zdoc-embed-row',
  '.zdoc-file-row',
  '.zdoc-link-card',
  '.zdoc-visually-hidden',
  '.zdoc-carousel__count',
].join(', ');
const CHIP = '.zdoc-mention';

function* textsOf(line: Element): Generator<Text> {
  const walker = line.ownerDocument.createTreeWalker(line, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest(NOT_ITS_TEXT)) {
      yield node as Text;
    }
  }
}

/** A text of the page as it is in the document: a chip's words are those stored, whatever it shows by now. */
function runOf(node: Text): TextRun<PagePlace> {
  const stored = storedWords(node.parentElement);

  return stored === undefined
    ? {
        text: node.data,
        place: (offset) => ({ node, offset }),
        whole: Boolean(node.parentElement?.closest(CHIP)),
      }
    : { text: stored, place: (offset) => ({ node, offset: offset === 0 ? 0 : node.length }), whole: true };
}

/** The words of a read view, as an editor reads the same document's. */
export function pageText(root: Element): PassageText<PagePlace> {
  const lines = Array.from(root.querySelectorAll(LINES)).filter((line) => !line.closest(NOT_ITS_TEXT));

  return new PassageText(lines.map((line) => Array.from(textsOf(line), runOf)));
}

/** What is marked of one run of text: from where to where, and for which passages. */
interface Piece {
  from: number;
  to: number;
  ids: string[];
}

/** Cuts overlapping pieces where one of them begins or ends: each cut once, for all the passages it is part of. */
function cuts(pieces: readonly Piece[]): Piece[] {
  const edges = [...new Set(pieces.flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b);

  return edges
    .slice(1)
    .map((to, index) => {
      const from = edges[index] as number;

      return { from, to, ids: pieces.filter((each) => each.from < to && each.to > from).flatMap(({ ids }) => ids) };
    })
    .filter(({ ids }) => ids.length > 0);
}

/**
 * Marks the passages of a read view that somebody has commented on, each a
 * `<span class="zdoc-comment">` around its words, found again by them
 * (findPassage). A press on one tells `onPress`, unless it is a link's. The
 * document is as it was once this is destroyed.
 */
export function commentMarks(root: HTMLElement, { onPress }: { onPress: (id: string) => void }): CommentMarks {
  const doc = root.ownerDocument;
  let undo: (() => void)[] = [];
  /** By passage, the elements that mark it. */
  let marks = new Map<string, HTMLElement[]>();
  let current: string | null = null;
  /** What was marked last, in which words, and what of it was found. */
  let last: { passages: string; text: string; found: readonly string[] } | null = null;

  const unmark = (): void => {
    undo.reverse().forEach((step) => step());
    undo = [];
    marks = new Map();
    last = null;
  };
  const note = (element: HTMLElement, ids: readonly string[]): void => {
    for (const id of ids) {
      marks.set(id, [...(marks.get(id) ?? []), element]);
    }
  };
  const markText = (node: Text, pieces: readonly Piece[]): void => {
    const chip = node.parentElement?.closest<HTMLElement>(CHIP);
    if (chip && root.contains(chip)) {
      // Drawn anew as its target changes: marked whole, from outside.
      chip.classList.add('zdoc-comment');
      undo.push(() => chip.classList.remove('zdoc-comment', 'zdoc-comment--current'));
      note(
        chip,
        pieces.flatMap(({ ids }) => ids),
      );

      return;
    }
    // Cut where they begin and end, from the last to the first, and never drawn anew: so what the reader has selected
    // beside them stays selected.
    const made = cuts(pieces)
      .reverse()
      .map(({ from, to, ids }) => {
        const part = from > 0 ? node.splitText(from) : node;
        if (to - from < part.length) {
          part.splitText(to - from);
        }
        // Said as a `<mark>` is, and none: a copy of these words would bring one along, which an editor takes for a
        // highlight of the text.
        const mark = doc.createElement('span');
        mark.setAttribute('role', 'mark');
        mark.className = 'zdoc-comment';
        part.replaceWith(mark);
        mark.append(part);
        undo.push(() => {
          const around = mark.parentNode;
          mark.replaceWith(...mark.childNodes);
          around?.normalize();
        });

        return { mark, ids };
      });
    made.reverse().forEach(({ mark, ids }) => note(mark, ids));
  };
  const paint = (): void =>
    marks.forEach((elements, id) =>
      elements.forEach((element) => {
        if (id === current) {
          element.classList.add('zdoc-comment--current');
        }
      }),
    );

  const show = (passages: readonly CommentedPassage[]): readonly string[] => {
    const asked = JSON.stringify(passages.map(({ id, anchor, quote }) => [id, anchor, quote]));
    if (
      last?.passages === asked &&
      last.text === pageText(root).text &&
      [...marks.values()].flat().every((mark) => root.contains(mark))
    ) {
      return last.found;
    }
    unmark();
    const page = pageText(root);
    const found: { id: string; start: number; end: number }[] = [];
    const pieces = new Map<Text, Piece[]>();
    for (const passage of passages) {
      const at = findPassage(page.text, passage);
      const range = at && page.range(at.start, at.end);
      if (!range) {
        continue;
      }
      found.push({ id: passage.id, ...at });
      const across = doc.createRange();
      across.setStart(range.from.node, range.from.offset);
      across.setEnd(range.to.node, range.to.offset);
      for (const line of root.querySelectorAll(LINES)) {
        if (!across.intersectsNode(line) || line.closest(NOT_ITS_TEXT)) {
          continue;
        }
        for (const node of textsOf(line)) {
          const from = node === range.from.node ? range.from.offset : 0;
          const to = node === range.to.node ? range.to.offset : node.length;
          if (across.intersectsNode(node) && from < to) {
            pieces.set(node, [...(pieces.get(node) ?? []), { from, to, ids: [passage.id] }]);
          }
        }
      }
    }
    pieces.forEach((each, node) => markText(node, each));
    paint();

    const order = found.sort((a, b) => a.start - b.start || a.end - b.end).map(({ id }) => id);
    last = { passages: asked, text: page.text, found: order };

    return order;
  };

  const onClick = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.zdoc-comment') : null;
    if (!target || event.defaultPrevented || !root.contains(target) || target.closest('a')) {
      return;
    }
    // Of several there, the one whose words are the fewest: it lies inside the others.
    const [id] = [...marks]
      .filter(([, elements]) => elements.includes(target))
      .map(
        ([each, elements]) => [each, elements.reduce((sum, { textContent }) => sum + textContent.length, 0)] as const,
      )
      .sort((a, b) => a[1] - b[1])
      .map(([each]) => each);
    if (id !== undefined) {
      onPress(id);
    }
  };
  root.addEventListener('click', onClick);

  return {
    show,
    point: (id) => {
      marks.forEach((elements) => elements.forEach((element) => element.classList.remove('zdoc-comment--current')));
      current = id;
      paint();
    },
    reveal: (id) => {
      const [first] = marks.get(id) ?? [];
      for (let around = first?.parentElement; around && around !== root; around = around.parentElement) {
        if (around instanceof HTMLDetailsElement) {
          around.open = true;
        } else if (around.hidden && around.getAttribute('role') === 'tabpanel') {
          // Its tab, which the read view's interactive part made: as a press on it.
          doc.getElementById(around.getAttribute('aria-labelledby') ?? '')?.click();
        }
      }
      const box = first?.getBoundingClientRect();
      if (first && box && (box.top < 0 || box.bottom > (doc.defaultView?.innerHeight ?? 0))) {
        first.scrollIntoView({ block: 'center' });
      }
    },
    selected: () => {
      const selection = doc.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        return null;
      }
      const range = selection.getRangeAt(0);
      if (!range.intersectsNode(root)) {
        return null;
      }
      const page = pageText(root);
      const at = page.within(
        ({ node, offset }) => range.comparePoint(node, offset) === 0 && range.comparePoint(node, offset + 1) === 0,
      );
      const words = at && page.text.slice(at.start, at.end).trim();

      return at && words ? keepPassage(page.text, at.start, at.end) : null;
    },
    destroy: () => {
      root.removeEventListener('click', onClick);
      unmark();
    },
  };
}

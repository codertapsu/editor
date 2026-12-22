// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createEnvelope, getEditorSchema, toValidDoc } from '../src/index.js';
import { docToMarkdown, markdownToDoc, type MarkdownImportOptions } from '../src/markdown/index.js';

type Mark = NonNullable<JSONContent['marks']>[number];

const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const t = (text: string, ...marks: (string | Mark)[]): JSONContent =>
  marks.length > 0
    ? { type: 'text', text, marks: marks.map((mark) => (typeof mark === 'string' ? { type: mark } : mark)) }
    : { type: 'text', text };
const link = (href: string, title: string | null = null): Mark => ({ type: 'link', attrs: { href, title } });
const br = (): JSONContent => ({ type: 'hardBreak' });
const heading = (level: number, ...content: JSONContent[]): JSONContent => ({
  type: 'heading',
  attrs: { level },
  ...(content.length > 0 ? { content } : {}),
});
const item = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const task = (checked: boolean, ...content: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content,
});
const bullets = (...items: JSONContent[]): JSONContent => ({ type: 'bulletList', content: items });
const numbers = (start: number, ...items: JSONContent[]): JSONContent => ({
  type: 'orderedList',
  attrs: { start },
  content: items,
});
const tasks = (...items: JSONContent[]): JSONContent => ({ type: 'taskList', content: items });
const mention = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const cell = (type: string, align: string | null, ...content: JSONContent[]): JSONContent => ({
  type,
  attrs: { align },
  content: content.length > 0 ? content : [p()],
});
const row = (...cells: JSONContent[]): JSONContent => ({ type: 'tableRow', content: cells });
const details = (open: boolean, summary: string, ...content: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: [t(summary)] },
    { type: 'detailsContent', content },
  ],
});

const write = (...content: JSONContent[]) => docToMarkdown(doc(...content));
/** What a document is once the schema fills in its defaults. */
const valid = (json: JSONContent) => toValidDoc(json).doc.toJSON() as JSONContent;
/** Markdown this file wrote itself: every chip in it reads as one. */
const EVERY_CHIP: MarkdownImportOptions = { chips: () => true };

/** A seeded generator, so that every run tries the same cases. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x80000000;
  };
  return {
    next,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
  };
}

describe('docToMarkdown: text', () => {
  it('writes paragraphs a blank line apart, and hard breaks as a backslash', () => {
    expect(write(p(t('a'), br(), t('b')), p(t('c')))).toBe('a\\\nb\n\nc');
  });

  it('writes bold, italic, strike, code and highlight', () => {
    expect(
      write(
        p(
          t('b', 'bold'),
          t(' '),
          t('i', 'italic'),
          t(' '),
          t('s', 'strike'),
          t(' '),
          t('c', 'code'),
          t(' '),
          t('h', 'highlight'),
        ),
      ),
    ).toBe('**b** *i* ~~s~~ `c` ==h==');
  });

  it('nests marks by how far they run', () => {
    expect(write(p(t('a ', 'bold'), t('b', 'bold', 'italic')))).toBe('**a *b***');
  });

  it('drops what Markdown has no way to say, keeping the text', () => {
    const color = { type: 'textStyle', attrs: { color: '#f00' } };
    const highlight = { type: 'highlight', attrs: { color: '#ff0' } };
    expect(write(p(t('u', 'underline'), t(' '), t('c', color), t(' '), t('h', highlight)))).toBe('u c ==h==');
    expect(write({ type: 'paragraph', attrs: { textAlign: 'center', indent: 2 }, content: [t('x')] })).toBe('x');
  });

  it('writes links with their titles, and an unsafe link as its text', () => {
    expect(
      write(
        p(
          t('a page', link('https://example.com/p', 'The "title"')),
          t(' and '),
          t('this', link('javascript:alert(1)')),
        ),
      ),
    ).toBe('[a page](https://example.com/p "The \\"title\\"") and this');
  });

  it('writes code spans whose fence no backtick inside matches', () => {
    expect(write(p(t('a`b', 'code'), t(' '), t('`', 'code'), t(' '), t(' x ', 'code')))).toBe(
      '``a`b`` `` ` `` `  x  `',
    );
  });

  it('writes mentions as links to `kind:id`, and one it cannot as chipAsText says it', () => {
    expect(
      write(
        p(
          t('Hi '),
          mention('user', '42', 'Ann'),
          t(' '),
          mention('user', 'bad id', 'Bob'),
          t(' '),
          mention('task', 'bad id', 'Fix the build'),
          t(' '),
          mention('date', 'someday', ''),
          t(' '),
          {
            ...mention('date', '2026-12-15', '15 Dec'),
            marks: [{ type: 'bold' }],
          },
        ),
      ),
    ).toBe('Hi [Ann](user:42) @Bob Fix the build  **[15 Dec](date:2026-12-15)**');
  });

  it('escapes text that would read as Markdown, and only that', () => {
    expect(write(p(t('*not bold* _x_ [y](z) <b> ~~ == # \\ `c` a=b snake_case')))).toBe(
      '\\*not bold\\* \\_x\\_ \\[y\\](z) \\<b> \\~\\~ \\=\\= # \\\\ \\`c\\` a=b snake_case',
    );
  });

  it('escapes what would start a block at the start of a line', () => {
    expect(write(p(t('# h')), p(t('1. l')), p(t('- l')), p(t('> q')), p(t('+ x')), p(t('2) x')), p(t('| x')))).toBe(
      '\\# h\n\n1\\. l\n\n\\- l\n\n\\> q\n\n\\+ x\n\n2\\) x\n\n\\| x',
    );
  });

  it('escapes addresses GitHub would link, and a `!` that would make a link an image', () => {
    expect(write(p(t('see https://example.com and www.example.com or ann@example.com')))).toBe(
      'see https\\://example.com and www\\.example.com or ann\\@example.com',
    );
    expect(write(p(t('Wow!'), t('link', link('https://example.com'))))).toBe('Wow\\![link](https://example.com)');
  });

  it('keeps spaces at the edges of a line, which Markdown would drop, as references', () => {
    expect(write(p(t('  x  ')), p(t('\u00a0')))).toBe('&#32;&#32;x&#32;&#32;\n\n&#160;');
  });

  it('writes an empty paragraph as `&nbsp;`, except at either end of the document', () => {
    expect(write(p(), p(t('a')), p(), p(t('b')), p())).toBe('a\n\n&nbsp;\n\nb');
    expect(write(p())).toBe('');
  });

  it('writes Vietnamese text as it is', () => {
    expect(write(p(t('Tiếng Việt '), t('đậm', 'bold')))).toBe('Tiếng Việt **đậm**');
  });
});

describe('docToMarkdown: blocks', () => {
  it('writes headings, escaping a closing `#`', () => {
    expect(write(heading(1, t('A')), heading(2, t('B')), heading(3, t('C#')), heading(2))).toBe(
      '# A\n\n## B\n\n### C\\#\n\n##',
    );
  });

  it('writes code blocks with their language, fenced past any fence inside', () => {
    expect(
      write(
        { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = `x`;\n```')] },
        { type: 'codeBlock', attrs: { language: null } },
      ),
    ).toBe('````ts\nconst a = `x`;\n```\n````\n\n```\n```');
  });

  it('writes dividers and quotes', () => {
    expect(write(p(t('a')), { type: 'horizontalRule' }, { type: 'blockquote', content: [p(t('b')), p(t('c'))] })).toBe(
      'a\n\n---\n\n> b\n>\n> c',
    );
  });

  it('writes callouts as GitHub alerts', () => {
    const alerts = { default: 'IMPORTANT', info: 'NOTE', success: 'TIP', warning: 'WARNING', error: 'CAUTION' };
    for (const [variant, alert] of Object.entries(alerts)) {
      expect(write({ type: 'callout', attrs: { variant, emoji: '🔥' }, content: [p(t('Careful'))] })).toBe(
        `> [!${alert}]\n> Careful`,
      );
    }
    // A divider straight after the alert line would underline it as a heading.
    expect(write({ type: 'callout', attrs: { variant: 'info' }, content: [{ type: 'horizontalRule' }] })).toBe(
      '> [!NOTE]\n>\n> ---',
    );
  });

  it('writes lists, nested, keeping where numbering starts', () => {
    expect(
      write(
        bullets(item(p(t('a')), numbers(3, item(p(t('b'))))), item(p(t('c')), p(t('d')))),
        tasks(task(true, p(t('done'))), task(false, p(t('to do')))),
      ),
    ).toBe('- a\n\n  3. b\n- c\n\n  d\n\n* [x] done\n* [ ] to do');
  });

  it('writes lists next to each other with other markers, so they stay apart', () => {
    expect(
      write(
        bullets(item(p(t('a')))),
        bullets(item(p(t('b')))),
        numbers(1, item(p(t('c')))),
        numbers(1, item(p(t('d')))),
      ),
    ).toBe('- a\n\n* b\n\n1. c\n\n1) d');
  });

  it('writes tables with a header row, alignment and marks', () => {
    expect(
      write({
        type: 'table',
        content: [
          row(cell('tableHeader', 'left', p(t('Name'))), cell('tableHeader', 'right', p(t('Count')))),
          row(cell('tableCell', null, p(t('a|b', 'bold'))), cell('tableCell', null, p(t('1')), p(t('2')))),
        ],
      }),
    ).toBe('| Name | Count |\n| :-- | --: |\n| **a\\|b** | 1 2 |');
  });

  it('writes a table without a header, splitting a cell that spans columns', () => {
    expect(
      write({
        type: 'table',
        content: [
          row({ type: 'tableCell', attrs: { colspan: 2 }, content: [p(t('wide'))] }),
          row(cell('tableCell', null, p(t('a'))), cell('tableCell', 'center', p(t('b')))),
        ],
      }),
    ).toBe('|  |  |\n| --- | :-: |\n| wide |  |\n| a | b |');
  });

  it('keeps a header row with nothing in it as a row', () => {
    expect(
      write({
        type: 'table',
        content: [
          row(cell('tableHeader', null), cell('tableHeader', null)),
          row(cell('tableCell', null, p(t('a'))), cell('tableCell', null, p(t('b')))),
        ],
      }),
    ).toBe('|  |  |\n| --- | --- |\n|  |  |\n| a | b |');
  });

  it('writes collapsible sections as GitHub does, the title as text', () => {
    expect(write(details(true, 'A <b> & c', p(t('Body'))))).toBe(
      '<details open>\n<summary>A &lt;b&gt; &amp; c</summary>\n\nBody\n\n</details>',
    );
  });

  it('writes images, and video, files and embeds as links', () => {
    expect(
      write(
        { type: 'image', attrs: { src: 'https://example.com/a.png', alt: 'An [image]', title: 'Ti"tle' } },
        { type: 'image', attrs: { src: 'javascript:alert(1)', alt: 'x' } },
        { type: 'video', attrs: { src: 'https://example.com/v.mp4' } },
        { type: 'file', attrs: { src: '/files/report.pdf', name: 'report.pdf' } },
        {
          type: 'embed',
          attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        },
        { type: 'embed', attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ' } },
      ),
    ).toBe(
      [
        '![An \\[image\\]](https://example.com/a.png "Ti\\"tle")',
        '[video](https://example.com/v.mp4)',
        '[report.pdf](/files/report.pdf)',
        '[https://www.youtube.com/watch?v=dQw4w9WgXcQ](https://www.youtube.com/watch?v=dQw4w9WgXcQ)',
        '[https://www.youtube.com/embed/dQw4w9WgXcQ](https://www.youtube.com/embed/dQw4w9WgXcQ)',
      ].join('\n\n'),
    );
  });

  it('writes the blocks of the newer schema as their plain forms', () => {
    expect(
      write(
        {
          type: 'tabs',
          content: [
            { type: 'tab', content: [{ type: 'tabTitle', content: [t('First')] }, p(t('One'))] },
            { type: 'tab', content: [{ type: 'tabTitle', content: [t('Second')] }, p(t('Two'))] },
          ],
        },
        {
          type: 'steps',
          content: [{ type: 'step', content: [{ type: 'stepTitle', content: [t('Install')] }, p(t('Run it.'))] }],
        },
        {
          type: 'carousel',
          content: [{ type: 'image', attrs: { src: 'https://example.com/1.png' } }, p(t('Caption'))],
        },
        { type: 'tableOfContents', attrs: { title: 'Contents' } },
      ),
    ).toBe(
      '**First**\n\nOne\n\n**Second**\n\nTwo\n\n1. **Install**\n\n   Run it.\n\n![](https://example.com/1.png)\n\nCaption',
    );
  });
});

describe('docToMarkdown: chips as text', () => {
  /** A chip with no label, as one is stored. */
  const unlabelled = (kind: string, id: string): JSONContent => ({ type: 'mention', attrs: { kind, id, label: null } });
  const chips = doc(
    p(
      t('Hi '),
      mention('user', '42', 'Ann'),
      t(', see '),
      mention('task', '7', 'Fix the build'),
      t(' by '),
      mention('date', '2026-12-15', '15 Dec'),
    ),
  );

  it("writes them as links unless asked, and as a reader sees them with `chips: 'text'`", () => {
    expect(docToMarkdown(chips)).toBe('Hi [Ann](user:42), see [Fix the build](task:7) by [15 Dec](date:2026-12-15)');
    expect(docToMarkdown(chips, { chips: 'link' })).toBe(docToMarkdown(chips));
    expect(docToMarkdown(chips, { chips: 'text' })).toBe('Hi @Ann, see Fix the build by 15 Dec');
  });

  it('writes a chip without a label as chipAsText does: a person by its id, a day by its day, a day that is none as nothing', () => {
    expect(
      docToMarkdown(
        doc(
          p(t('a '), unlabelled('user', '42'), t(' b '), unlabelled('date', '2026-12-15'), t(' c'), {
            type: 'mention',
            attrs: { kind: 'date', id: 'tomorrow', label: null },
          }),
        ),
        { chips: 'text' },
      ),
    ).toBe('a @42 b 2026-12-15 c');
    expect(docToMarkdown(doc(p(unlabelled('user', '42'))), { chips: 'text' })).toBe('@42');
    expect(docToMarkdown(doc(p(unlabelled('task', '7'), t(' '), unlabelled('note', 'n-1'))), { chips: 'text' })).toBe(
      '7 n-1',
    );
  });

  it('writes each kind as chipAsText says it: a person and a kind of the app\'s own with "@", a task or a note by its title', () => {
    expect(
      docToMarkdown(
        doc(
          p(mention('note', 'n-1', 'Minutes'), t(' '), mention('team', 'g-1', 'Design'), t(' '), {
            type: 'mention',
            attrs: { id: 'u-2', label: 'Bình' },
          }),
        ),
        { chips: 'text' },
      ),
    ).toBe('Minutes @Design @Bình');
  });

  it('escapes the text as any text, keeps the marks, and joins whitespace in a label', () => {
    expect(
      docToMarkdown(doc(p(t('To '), { ...mention('user', '42', 'B*b  [x]'), marks: [{ type: 'bold' }] })), {
        chips: 'text',
      }),
    ).toBe('To **@B\\*b \\[x\\]**');
    expect(docToMarkdown(doc(heading(1, mention('user', '42', '# Ann'))), { chips: 'text' })).toBe('# @# Ann');
  });

  it('writes them as text everywhere they can be: tables, lists, quotes and the blocks of the newer schema', () => {
    const steps: JSONContent = {
      type: 'steps',
      content: [
        {
          type: 'step',
          content: [
            { type: 'stepTitle', content: [mention('user', '42', 'Ann')] },
            p(t('then '), mention('date', '2026-12-15', '15 Dec')),
          ],
        },
      ],
    };
    const markdown = docToMarkdown(
      doc(
        { type: 'table', content: [row(cell('tableHeader', null, p(mention('user', '42', 'Ann'))))] },
        bullets(item(p(mention('user', '43', 'Bình')))),
        { type: 'blockquote', content: [p(mention('user', '44', 'Chi'))] },
        steps,
      ),
      { chips: 'text' },
    );

    expect(markdown).not.toMatch(/\]\((?:user|date):/);
    expect(markdown).toContain('| @Ann |');
    expect(markdown).toContain('- @Bình');
    expect(markdown).toContain('> @Chi');
    expect(markdown).toContain('then 15 Dec');
  });

  it('reads back as text, with no chip even where `chips` would let one in', () => {
    const back = markdownToDoc(docToMarkdown(chips, { chips: 'text' }), EVERY_CHIP);

    expect(JSON.stringify(back)).not.toContain('"mention"');
    expect(back).toEqual(valid(doc(p(t('Hi @Ann, see Fix the build by 15 Dec')))));
  });
});

describe('docToMarkdown: input', () => {
  const json = doc(p(t('Hello', 'bold')));

  it('takes an envelope or a ProseMirror node as well as JSON', () => {
    expect(docToMarkdown(createEnvelope(json))).toBe('**Hello**');
    expect(docToMarkdown(getEditorSchema().nodeFromJSON(json))).toBe('**Hello**');
  });

  it('repairs a document that breaks the schema before writing it', () => {
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'mystery', content: [t('kept')] }] } as JSONContent)).toBe(
      'kept',
    );
    expect(docToMarkdown(null as unknown as JSONContent)).toBe('');
  });

  // A limit a loaded machine meets with room to spare, which a writer that
  // grows with the square of its input never does.
  it('writes a megabyte of document in seconds, not the minutes a quadratic writer takes', () => {
    const section = [
      heading(2, t('A heading with '), t('bold', 'bold')),
      p(
        t('A paragraph with a '),
        t('link', link('https://example.com')),
        t(', '),
        t('code', 'code'),
        t(' and '),
        mention('user', '42', 'Ann'),
      ),
      bullets(item(p(t('one'))), item(p(t('two')), numbers(1, item(p(t('nested')))))),
      tasks(task(false, p(t('task')))),
      {
        type: 'table',
        content: [row(cell('tableHeader', 'left', p(t('A'))), cell('tableHeader', null, p(t('B', 'bold'))))],
      },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const value = 1;')] },
    ];
    const content = Array.from({ length: 6000 }, () => section).flat();

    const started = performance.now();
    const markdown = docToMarkdown(doc(...content));
    const elapsed = performance.now() - started;

    expect(markdown.length).toBeGreaterThan(1_000_000);
    expect(elapsed).toBeLessThan(10_000);
  });
});

describe('Markdown round trips', () => {
  const everything = doc(
    heading(1, t('Title')),
    p(
      t('Text with '),
      t('bold', 'bold'),
      t(', '),
      t('italic', 'italic'),
      t(', '),
      t('strike', 'strike'),
      t(', '),
      t('code', 'code'),
      t(', '),
      t('highlight', 'highlight'),
      t(', a '),
      t('link', link('https://example.com/a_(b)', 'Title')),
      t(' and '),
      mention('user', '42', 'Ann'),
      t('.'),
      br(),
      t('Typed as text: *not bold*, 1. not a list, https://example.com, <b>, &amp; and ==.'),
    ),
    p(t('Tiếng Việt có dấu: '), t('xin chào', 'bold', 'italic'), t(' thế giới')),
    bullets(
      item(p(t('one')), bullets(item(p(t('nested')), numbers(4, item(p(t('deeper'))))))),
      item(p(t('two')), p(t('second paragraph')), {
        type: 'codeBlock',
        attrs: { language: 'go' },
        content: [t('func main() {\n\tprintln("x")\n}')],
      }),
    ),
    tasks(task(true, p(t('done'))), task(false, p(t('to do')), tasks(task(false, p(t('sub-task')))))),
    numbers(7, item(p(t('seven'))), item(p(t('eight')))),
    { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = `x`;\n```\n\tindented')] },
    { type: 'horizontalRule' },
    { type: 'blockquote', content: [p(t('quoted')), bullets(item(p(t('in a quote'))))] },
    { type: 'callout', attrs: { variant: 'warning' }, content: [p(t('Careful'))] },
    {
      type: 'callout',
      attrs: { variant: 'success' },
      content: [{ type: 'codeBlock', attrs: { language: null }, content: [t('x')] }],
    },
    {
      type: 'table',
      content: [
        row(cell('tableHeader', 'left', p(t('Name'))), cell('tableHeader', 'right', p(t('Note')))),
        row(
          cell('tableCell', 'left', p(t('a|b', 'bold'))),
          cell('tableCell', 'right', p(t('x', 'code'), t(' '), t('y', link('https://example.com')))),
        ),
      ],
    },
    details(false, 'More & more', p(t('Hidden')), details(true, 'Inner', p(t('Deep')))),
    { type: 'image', attrs: { src: 'https://example.com/a.png', alt: 'An image', title: 'Caption' } },
    p(t('The end.')),
  );

  it('reads back every document it writes as the same document, its chips let in', () => {
    expect(markdownToDoc(docToMarkdown(everything), EVERY_CHIP)).toEqual(valid(everything));
  });

  it('reads chips back only where `chips` lets them in', () => {
    const markdown = docToMarkdown(doc(p(t('Hi '), mention('user', '42', 'Ann'))));
    expect(markdown).toBe('Hi [Ann](user:42)');
    expect(markdownToDoc(markdown)).toEqual(valid(doc(p(t('Hi Ann')))));
  });

  it('writes the same Markdown again for Markdown it has read and written once', () => {
    const markdown = [
      'Setext heading\n===',
      '#### Deep heading',
      'Text with __bold__, _italic_, ~single~ strike and a [ref][] link, <https://example.com> and www.example.com.',
      '* star list\n+ plus list',
      '1) parenthesis\n2) list',
      '- [ ] a\n- plain\n- [x] b',
      '> [!caution]\n> Hot',
      '> quote\nlazy line',
      '    indented code',
      '| a |\n|---|\n| b |',
      '<details><summary>One line</summary>\n\nx\n\n</details>',
      '[ref]: https://example.com/r',
    ].join('\n\n');
    const once = docToMarkdown(markdownToDoc(markdown));
    expect(docToMarkdown(markdownToDoc(once))).toBe(once);
  });

  it('reads back random inline content exactly', () => {
    const { next, pick } = random(7);
    const characters = [...'abZ19 *_~=[]<>&#!\\`|:/.@()-+;"\'{}', 'ế', 'ạ', '\u00a0'];
    const words = [
      'www.',
      'https://',
      'a@b.co',
      '&amp;',
      '&#65;',
      '**',
      '__',
      '~~',
      '==',
      '1.',
      '- ',
      '# ',
      '> ',
      '```',
      '\t',
      'snake_case',
      '[x](y)',
      '<b>',
    ];
    const kinds: readonly Mark[][] = [
      [],
      [{ type: 'bold' }],
      [{ type: 'italic' }],
      [{ type: 'strike' }],
      [{ type: 'highlight' }],
      [{ type: 'bold' }, { type: 'italic' }],
      [{ type: 'code' }],
      [link('https://example.com/a')],
      [link('https://example.com/b_(c)'), { type: 'strike' }],
    ];
    for (let round = 0; round < 400; round += 1) {
      const content: JSONContent[] = [];
      for (let index = Math.floor(next() * 6); index >= 0; index -= 1) {
        const roll = next();
        if (roll < 0.08 && content.length > 0) {
          content.push(br());
        } else if (roll < 0.14) {
          content.push(
            mention(pick(['user', 'task']), String(Math.floor(next() * 100)), pick(['Ann', 'B*b', 'Cường'])),
          );
        } else {
          let text = '';
          for (let length = 1 + Math.floor(next() * 6); length > 0; length -= 1) {
            text += next() < 0.2 ? pick(words) : pick(characters);
          }
          const marks = pick(kinds);
          // Emphasis never starts or ends with whitespace in Markdown.
          const emphasis = marks.some((mark) => mark.type !== 'code' && mark.type !== 'link');
          const kept = emphasis ? text.replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '') : text;
          if (kept) {
            content.push(t(kept, ...marks));
          }
        }
      }
      while (content.at(-1)?.type === 'hardBreak') {
        content.pop();
      }
      const input = valid(doc(p(...content)));
      const markdown = docToMarkdown(input);
      expect(markdownToDoc(markdown, EVERY_CHIP), markdown).toEqual(input);
    }
  });

  it('writes random Markdown the same way after one pass', () => {
    const { next, pick } = random(11);
    const fragments = [
      '# ',
      '#### ',
      '- ',
      '* ',
      '1. ',
      '3) ',
      '- [ ] ',
      '- [x] ',
      '> ',
      '> [!NOTE]\n',
      '```',
      '```ts\n',
      '~~~',
      '---',
      '| a | b |\n| --- | :-: |\n| 1 | 2 |',
      '<details>\n<summary>S</summary>\n\n',
      '</details>',
      '\n',
      '\n\n',
      '  ',
      '    ',
      '\t',
      'text',
      'Tiếng Việt',
      '**b**',
      '*i*',
      '_u_',
      '~~d~~',
      '==h==',
      '`c`',
      '``x`y``',
      '[l](https://example.com)',
      '[Ann](user:42)',
      '![i](https://example.com/i.png)',
      '<b>',
      '<https://example.com>',
      'www.example.com',
      'a@b.co',
      '&amp;',
      '&nbsp;',
      '\\*',
      '\\',
      '|',
      '[ref]',
      '[ref]: https://example.com/r',
      '=',
      '~',
      '*',
      '_',
      '[',
      ']',
      '(',
      ')',
      '!',
      '<',
      '&',
      '#',
      '.',
      '2024.',
      'x  \n',
      'y\\\n',
    ];
    for (let round = 0; round < 400; round += 1) {
      let markdown = '';
      for (let count = 1 + Math.floor(next() * 12); count > 0; count -= 1) {
        markdown += pick(fragments);
      }
      const once = docToMarkdown(markdownToDoc(markdown, EVERY_CHIP));
      expect(docToMarkdown(markdownToDoc(once, EVERY_CHIP)), JSON.stringify(markdown)).toBe(once);
    }
  });
});

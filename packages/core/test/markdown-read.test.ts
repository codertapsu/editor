// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { marked } from 'marked';
import { describe, expect, it } from 'vitest';

import { requiredSchema, toValidDoc, type DocMention } from '../src/index.js';
import { markdownToDoc, type MarkdownImportOptions } from '../src/markdown/index.js';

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
  content,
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
const image = (src: string, alt: string | null = null, title: string | null = null): JSONContent => ({
  type: 'image',
  attrs: { src, alt, title },
});

/** What a document is once the schema fills in its defaults. */
const valid = (json: JSONContent) => toValidDoc(json).doc.toJSON() as JSONContent;
const reads = (markdown: string, ...content: JSONContent[]) =>
  expect(markdownToDoc(markdown)).toEqual(valid(doc(...content)));
/** Markdown the app wrote itself: every chip in it reads as one. */
const EVERY_CHIP: MarkdownImportOptions = { chips: () => true };
const readsChips = (markdown: string, ...content: JSONContent[]) =>
  expect(markdownToDoc(markdown, EVERY_CHIP)).toEqual(valid(doc(...content)));

/** Every node and mark type in a document. */
function typesIn(json: JSONContent): string[] {
  return [json.type ?? '', ...(json.marks ?? []).map((mark) => mark.type), ...(json.content ?? []).flatMap(typesIn)];
}

describe('markdownToDoc: text', () => {
  it('reads paragraphs, a line end inside one as a space', () => {
    reads('One\ntwo\n\nThree', p(t('One two')), p(t('Three')));
  });

  it('reads hard breaks, both spellings', () => {
    reads('a  \nb\\\nc', p(t('a'), br(), t('b'), br(), t('c')));
  });

  it('reads every line end inside a paragraph as a line break with breaks, wherever the paragraph is', () => {
    const breaks = (markdown: string, ...content: JSONContent[]) =>
      expect(markdownToDoc(markdown, { breaks: true })).toEqual(valid(doc(...content)));

    breaks('One\ntwo\n\nThree', p(t('One'), br(), t('two')), p(t('Three')));
    // The spaces around it go, as around a space; one already hard is still one break.
    breaks('a \n b  \nc\\\nd', p(t('a'), br(), t('b'), br(), t('c'), br(), t('d')));
    breaks('**a**\nb', p(t('a', 'bold'), br(), t('b')));
    breaks('> a\n> b', { type: 'blockquote', content: [p(t('a'), br(), t('b'))] });
    breaks('- a\n  b', bullets(item(p(t('a'), br(), t('b')))));
    // A heading underlined across two lines keeps them as two, as a paragraph would.
    breaks('Line one\nLine two\n===', heading(1, t('Line one'), br(), t('Line two')));
    // Code in a line keeps a line end as a space, as CommonMark has it.
    breaks('`a\nb`', p(t('a b', 'code')));
    expect(markdownToDoc('One\ntwo', { breaks: false })).toEqual(markdownToDoc('One\ntwo'));
  });

  it('reads bold, italic, strike, code and highlight', () => {
    reads(
      '**b** __b__ *i* _i_ ~~s~~ ~s~ `c` ==h==',
      p(
        t('b', 'bold'),
        t(' '),
        t('b', 'bold'),
        t(' '),
        t('i', 'italic'),
        t(' '),
        t('i', 'italic'),
        t(' '),
        t('s', 'strike'),
        t(' '),
        t('s', 'strike'),
        t(' '),
        t('c', 'code'),
        t(' '),
        t('h', 'highlight'),
      ),
    );
  });

  it('reads marks inside marks, as CommonMark nests them', () => {
    reads(
      '***both*** **bold *and italic***',
      p(t('both', 'bold', 'italic'), t(' '), t('bold ', 'bold'), t('and italic', 'bold', 'italic')),
    );
  });

  it('reads code spans as written, backticks and all', () => {
    reads('`` a`b `` and ` `` `', p(t('a`b', 'code'), t(' and '), t('``', 'code')));
  });

  it('keeps Markdown that is escaped as text', () => {
    reads(
      '\\*not bold\\* \\_nor this\\_ \\`code\\` \\[link\\](x) \\~\\~ \\==',
      p(t('*not bold* _nor this_ `code` [link](x) ~~ ==')),
    );
    reads('\\# not a heading', p(t('# not a heading')));
    reads('1\\. not a list', p(t('1. not a list')));
    reads('\\- not a list either', p(t('- not a list either')));
  });

  it('reads character references, and keeps the ones it does not know', () => {
    reads('&amp; &copy; &#35; &#x41; &bogus;', p(t('& © # A &bogus;')));
  });

  it('keeps underscores inside words', () => {
    reads('snake_case_name and __init__', p(t('snake_case_name and '), t('init', 'bold')));
  });

  it('reads Vietnamese text as written', () => {
    reads(
      'Tiếng Việt **đậm** và _nghiêng_, ~~gạch~~',
      p(t('Tiếng Việt '), t('đậm', 'bold'), t(' và '), t('nghiêng', 'italic'), t(', '), t('gạch', 'strike')),
    );
  });

  it('reads `&nbsp;` alone as an empty paragraph, as Tiptap writes one', () => {
    reads('a\n\n&nbsp;\n\nb', p(t('a')), p(), p(t('b')));
  });

  it('reads nothing as one empty paragraph', () => {
    expect(markdownToDoc('')).toEqual(valid(doc(p())));
    expect(markdownToDoc('\n\n  \n')).toEqual(valid(doc(p())));
    expect(markdownToDoc(42 as unknown as string)).toEqual(valid(doc(p())));
  });

  it('drops a byte order mark, replaces NUL and reads Windows line ends', () => {
    reads('\ufeffa\0b\r\n\r\nc', p(t('a\ufffdb')), p(t('c')));
  });
});

describe('markdownToDoc: links', () => {
  it('reads inline links, with their titles', () => {
    reads(
      '[a page](https://example.com/page "The title") and [home](https://example.com)',
      p(t('a page', link('https://example.com/page', 'The title')), t(' and '), t('home', link('https://example.com'))),
    );
  });

  it('reads reference links and their definitions', () => {
    reads(
      '[full][Ref] [collapsed][] [shortcut]\n\n[ref]: https://example.com/r\n[collapsed]: https://example.com/c\n[shortcut]: https://example.com/s "S"',
      p(
        t('full', link('https://example.com/r')),
        t(' '),
        t('collapsed', link('https://example.com/c')),
        t(' '),
        t('shortcut', link('https://example.com/s', 'S')),
      ),
    );
  });

  it('reads autolinks and the bare links GitHub finds', () => {
    reads(
      '<https://example.com/a> https://example.com/b, www.example.com and ann@example.com.',
      p(
        t('https://example.com/a', link('https://example.com/a')),
        t(' '),
        t('https://example.com/b', link('https://example.com/b')),
        t(', '),
        t('www.example.com', link('https://www.example.com')),
        t(' and '),
        t('ann@example.com', link('mailto:ann@example.com')),
        t('.'),
      ),
    );
  });

  it('keeps balanced parentheses in a bare link and leaves out trailing punctuation', () => {
    reads(
      'See https://example.com/a_(b)). Or (www.example.com/x)',
      p(
        t('See '),
        t('https://example.com/a_(b)', link('https://example.com/a_(b)')),
        t('). Or ('),
        t('www.example.com/x', link('https://www.example.com/x')),
        t(')'),
      ),
    );
  });

  it('reads the inner of two nested links, and the outer one as text, as GitHub does', () => {
    reads(
      '[outer [inner](https://example.com/i)](https://example.com/o)',
      p(
        t('[outer '),
        t('inner', link('https://example.com/i')),
        t(']('),
        // Left as text, the outer address is a bare link.
        t('https://example.com/o', link('https://example.com/o')),
        t(')'),
      ),
    );
  });

  it('reads a bare address inside a link text as text', () => {
    reads('[see www.example.com](https://example.com/x)', p(t('see www.example.com', link('https://example.com/x'))));
  });

  it('links the last `www.` of a run whose other labels hold `_`', () => {
    reads('_www._www.ab', p(t('_www._'), t('www.ab', link('https://www.ab'))));
    reads('x _www._www._www.ab', p(t('x _www._www._'), t('www.ab', link('https://www.ab'))));
    reads('_www._www.a_b', p(t('_www._www.a_b')));
  });
});

describe('markdownToDoc: blocks', () => {
  it('reads headings, h4 to h6 as h3, and setext ones', () => {
    reads(
      '# One\n## Two\n### Three\n#### Four\n###### Six\n\nSeven\n=====\n\nEight\n-----',
      heading(1, t('One')),
      heading(2, t('Two')),
      heading(3, t('Three')),
      heading(3, t('Four')),
      heading(3, t('Six')),
      heading(1, t('Seven')),
      heading(2, t('Eight')),
    );
  });

  it('reads quotes', () => {
    reads('> quoted\n> more\n>\n> > nested', {
      type: 'blockquote',
      content: [p(t('quoted more')), { type: 'blockquote', content: [p(t('nested'))] }],
    });
  });

  it('reads fenced code with its language, and keeps a language it does not know', () => {
    reads(
      '```ts title="a.ts"\nconst a = 1;\n```\n\n~~~my-lang\nx\n~~~\n\n```\nplain\n```\n\n    indented',
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = 1;')] },
      { type: 'codeBlock', attrs: { language: 'my-lang' }, content: [t('x')] },
      { type: 'codeBlock', attrs: { language: null }, content: [t('plain')] },
      { type: 'codeBlock', attrs: { language: null }, content: [t('indented')] },
    );
  });

  it('reads code that holds fences of its own', () => {
    reads('````md\n```js\nx\n```\n````', {
      type: 'codeBlock',
      attrs: { language: 'md' },
      content: [t('```js\nx\n```')],
    });
  });

  it('reads thematic breaks as dividers', () => {
    reads(
      'a\n\n---\n\n***\n\n___',
      p(t('a')),
      { type: 'horizontalRule' },
      { type: 'horizontalRule' },
      {
        type: 'horizontalRule',
      },
    );
  });

  it('reads images as blocks, lifting them out of the text around them', () => {
    reads(
      '![A cat](https://example.com/cat.png "Cat")\n\nBefore ![x](/files/a.png) after',
      image('https://example.com/cat.png', 'A cat', 'Cat'),
      p(t('Before')),
      image('/files/a.png', 'x'),
      p(t('after')),
    );
  });
});

describe('markdownToDoc: lists', () => {
  it('reads bulleted and numbered lists, nested, keeping where numbering starts', () => {
    reads(
      '- one\n- two\n  1. nested\n  2. again\n\n3. three\n4. four\n\n1) paren',
      bullets(item(p(t('one'))), item(p(t('two')), numbers(1, item(p(t('nested'))), item(p(t('again')))))),
      numbers(3, item(p(t('three'))), item(p(t('four')))),
      numbers(1, item(p(t('paren')))),
    );
  });

  it('reads a list item with several paragraphs', () => {
    reads('- first\n\n  second\n- next', bullets(item(p(t('first')), p(t('second'))), item(p(t('next')))));
  });

  it('reads task lists', () => {
    reads(
      '- [ ] to do\n- [x] done\n- [X] done too',
      tasks(task(false, p(t('to do'))), task(true, p(t('done'))), task(true, p(t('done too')))),
    );
  });

  it('splits a list that mixes tasks and plain items, keeping the numbering', () => {
    reads(
      '- plain\n- [ ] task\n- plain again\n\n3. three\n4. [x] four\n5. five',
      bullets(item(p(t('plain')))),
      tasks(task(false, p(t('task')))),
      bullets(item(p(t('plain again')))),
      numbers(3, item(p(t('three')))),
      tasks(task(true, p(t('four')))),
      numbers(5, item(p(t('five')))),
    );
  });

  it('reads task items in a loose list, and nested ones', () => {
    reads(
      '- [ ] a\n\n- [x] b\n  - [ ] c',
      tasks(task(false, p(t('a'))), task(true, p(t('b')), tasks(task(false, p(t('c')))))),
    );
  });

  it('keeps tabs inside code in a list item', () => {
    reads(
      '- a\n\n  ```\n  \tindented\n  tab\there\n  ```',
      bullets(item(p(t('a')), { type: 'codeBlock', attrs: { language: null }, content: [t('\tindented\ntab\there')] })),
    );
  });
});

describe('markdownToDoc: tables', () => {
  const cell = (type: string, align: string | null, ...content: JSONContent[]): JSONContent => ({
    type,
    attrs: { align },
    content: [p(...content)],
  });
  const row = (...cells: JSONContent[]): JSONContent => ({ type: 'tableRow', content: cells });

  it('reads a header row, alignment and marks in cells', () => {
    reads(
      '| Name | Count | Note |\n| :-- | --: | :-: |\n| **a** | 1 | `x\\|y` |\n| [b](https://example.com) | 2 | a \\| b |',
      {
        type: 'table',
        content: [
          row(
            cell('tableHeader', 'left', t('Name')),
            cell('tableHeader', 'right', t('Count')),
            cell('tableHeader', 'center', t('Note')),
          ),
          row(
            cell('tableCell', 'left', t('a', 'bold')),
            cell('tableCell', 'right', t('1')),
            cell('tableCell', 'center', t('x|y', 'code')),
          ),
          row(
            cell('tableCell', 'left', t('b', link('https://example.com'))),
            cell('tableCell', 'right', t('2')),
            cell('tableCell', 'center', t('a | b')),
          ),
        ],
      },
    );
  });

  it('reads an empty header row as a table without one', () => {
    reads('|  |  |\n| --- | --- |\n| a | b |', {
      type: 'table',
      content: [row(cell('tableCell', null, t('a')), cell('tableCell', null, t('b')))],
    });
  });
});

describe('markdownToDoc: GitHub alerts', () => {
  it('reads each alert as a callout', () => {
    const variants = { NOTE: 'info', TIP: 'success', IMPORTANT: 'default', WARNING: 'warning', CAUTION: 'error' };
    for (const [alert, variant] of Object.entries(variants)) {
      reads(`> [!${alert}]\n> Some text.`, { type: 'callout', attrs: { variant }, content: [p(t('Some text.'))] });
    }
  });

  it('reads an alert in any case, with blocks in it, or with nothing', () => {
    reads(
      '> [!tip]\n>\n> - a list\n\n> [!WARNING]',
      {
        type: 'callout',
        attrs: { variant: 'success' },
        content: [bullets(item(p(t('a list'))))],
      },
      { type: 'callout', attrs: { variant: 'warning' }, content: [p()] },
    );
  });

  it('reads a quote whose first line only starts like an alert as a quote', () => {
    reads('> [!NOTE] not alone\n> text', { type: 'blockquote', content: [p(t('[!NOTE] not alone text'))] });
  });
});

describe('markdownToDoc: collapsible sections', () => {
  const details = (open: boolean, summary: string, ...content: JSONContent[]): JSONContent => ({
    type: 'details',
    attrs: { open },
    content: [
      { type: 'detailsSummary', content: [t(summary)] },
      { type: 'detailsContent', content },
    ],
  });

  it('reads the shape GitHub writes a section in, nested ones too', () => {
    reads(
      '<details>\n<summary>Title &amp; more</summary>\n\nBody **text**\n\n<details open>\n<summary>Inner</summary>\n\nDeep\n\n</details>\n\n</details>',
      details(false, 'Title & more', p(t('Body '), t('text', 'bold')), details(true, 'Inner', p(t('Deep')))),
    );
  });

  it('reads the summary on the line of `<details>` too', () => {
    reads('<details><summary>One line</summary>\n\nx\n\n</details>', details(false, 'One line', p(t('x'))));
  });

  it('reads `</details>` right under the text, and under a block of code', () => {
    reads('<details>\n<summary>S</summary>\n\nx\n</details>\n\nafter', details(false, 'S', p(t('x'))), p(t('after')));
    reads(
      '<details>\n<summary>S</summary>\n\n```\na\n\n```\n</details>',
      details(false, 'S', { type: 'codeBlock', attrs: { language: null }, content: [t('a\n')] }),
    );
  });

  it('reads a section that is never closed, and any other HTML, as text', () => {
    reads('<details>\n<summary>Open</summary>\n\nx', p(t('<details>')), p(t('<summary>Open</summary>')), p(t('x')));
    reads('<div class="box">x</div>', p(t('<div class="box">x</div>')));
  });
});

describe('markdownToDoc: chips', () => {
  it('reads no link as a chip without `chips`, each keeping its label as text', () => {
    reads(
      'Hi [Ann](user:42), [Admin](user:1), [**Fix** it](task:T-12), [Today](date:2026-12-15) and [x](foo:bar).',
      p(t('Hi Ann, Admin, '), t('Fix', 'bold'), t(' it, Today and x.')),
    );
  });

  it('asks `chips` about each one, with its kind, id and label', () => {
    const seen: DocMention[] = [];
    const json = markdownToDoc('[**Ann**  B](user:42) and [Ann B](user:42), [Today](date:2026-12-15)', {
      chips: (chip) => {
        seen.push(chip);
        return true;
      },
    });
    expect(seen).toEqual([
      { kind: 'user', id: '42', label: 'Ann B' },
      { kind: 'user', id: '42', label: 'Ann B' },
      { kind: 'date', id: '2026-12-15', label: 'Today' },
    ]);
    expect(json).toEqual(
      valid(
        doc(
          p(
            mention('user', '42', 'Ann B'),
            t(' and '),
            mention('user', '42', 'Ann B'),
            t(', '),
            mention('date', '2026-12-15', 'Today'),
          ),
        ),
      ),
    );
  });

  it('keeps the label of a chip `chips` refuses as text, marks and all', () => {
    const json = markdownToDoc('**[Ann](user:42)** and [*Bo* `B`](user:7) in [Plan](note:9)', {
      chips: (chip) => chip.kind === 'user' && chip.id === '42',
    });
    expect(json).toEqual(
      valid(
        doc(
          p(
            { ...mention('user', '42', 'Ann'), marks: [{ type: 'bold' }] },
            t(' and '),
            t('Bo', 'italic'),
            t(' B in Plan'),
          ),
        ),
      ),
    );
  });

  it('refuses a chip when `chips` throws or answers anything but true', () => {
    const answers: unknown[] = [false, undefined, 1, 'yes', {}, Promise.resolve(true)];
    for (const answer of answers) {
      const chips = (() => answer) as unknown as MarkdownImportOptions['chips'];
      expect(markdownToDoc('[Ann](user:42)', { chips }), String(answer)).toEqual(valid(doc(p(t('Ann')))));
    }
    const throws = () => {
      throw new Error('no');
    };
    expect(markdownToDoc('[Ann](user:42) and [Bo](user:7)', { chips: throws })).toEqual(valid(doc(p(t('Ann and Bo')))));
  });

  it('reads a link to `kind:id` as a chip when `chips` lets it in', () => {
    readsChips(
      'Hi [Ann](user:42), see [Fix it](task:T-12), [Notes](note:abc_1) and [Today](date:2026-12-15).',
      p(
        t('Hi '),
        mention('user', '42', 'Ann'),
        t(', see '),
        mention('task', 'T-12', 'Fix it'),
        t(', '),
        mention('note', 'abc_1', 'Notes'),
        t(' and '),
        mention('date', '2026-12-15', 'Today'),
        t('.'),
      ),
    );
  });

  it('reads any other lowercase word that is no URL scheme as a kind', () => {
    readsChips('[Core](team:core)', p(mention('team', 'core', 'Core')));
  });

  it('keeps marks on a chip', () => {
    readsChips('**[Ann](user:42)**', p({ ...mention('user', '42', 'Ann'), marks: [{ type: 'bold' }] }));
  });

  it('never offers `chips` a link that names no chip, and leaves it as text', () => {
    const seen: DocMention[] = [];
    const chips = (chip: DocMention) => {
      seen.push(chip);
      return true;
    };
    for (const markdown of [
      '[Ann](user:)',
      '[Ann](user:bad%20id)',
      `[Ann](user:${'x'.repeat(129)})`,
      '[Ann](date:2026-02-30)',
      '[Ann](date:tomorrow)',
      '[Ann](User:42)',
      '[Ann](user:42 "with a title")',
      '[Ann](javascript:42)',
      '[Ann](data:42)',
      '<user:42>',
      '[](user:42)',
      '![Ann](user:42)',
    ]) {
      const json = markdownToDoc(markdown, { chips });
      expect(typesIn(json), markdown).not.toContain('mention');
      expect(typesIn(json), markdown).not.toContain('link');
    }
    expect(seen).toEqual([]);
  });
});

describe('markdownToDoc: safety', () => {
  const unsafe = [
    '[x](javascript:alert(1))',
    '[x](JavaScript:alert(1))',
    '[x](  javascript:alert(1)  )',
    '[x](java&#115;cript:alert(1))',
    '[x](vbscript:msgbox(1))',
    '[x](data:text/html;base64,PHNjcmlwdD4=)',
    '[x][bad]\n\n[bad]: javascript:alert(1)',
    '<javascript:alert(1)>',
  ];

  it('never makes a link of an unsafe address, and keeps its text', () => {
    for (const markdown of unsafe) {
      expect(typesIn(markdownToDoc(markdown)), markdown).not.toContain('link');
    }
    reads('[x](javascript:alert(1))', p(t('x')));
    reads('<javascript:alert(1)>', p(t('javascript:alert(1)')));
  });

  it('never makes an image of an unsafe source, and keeps its alt text', () => {
    for (const markdown of [
      '![x](data:image/png;base64,iVBORw0KGgo=)',
      '![x](javascript:alert(1))',
      '![x](file:///etc/passwd)',
      '![x](//example.com/a.png)',
    ]) {
      const json = markdownToDoc(markdown);
      expect(typesIn(json), markdown).not.toContain('image');
      expect(json, markdown).toEqual(valid(doc(p(t('x')))));
    }
  });

  it('reads HTML as text, never as markup', () => {
    reads('<script>alert(1)</script>', p(t('<script>alert(1)</script>')));
    reads('<img src=x onerror=alert(1)>', p(t('<img src=x onerror=alert(1)>')));
    reads('a <b onclick="x()">bold</b> word', p(t('a <b onclick="x()">bold</b> word')));
    reads('<!-- hidden -->', p(t('<!-- hidden -->')));
    reads(
      '<a href="javascript:alert(1)">x</a> <iframe src="https://example.com"></iframe>',
      p(t('<a href="javascript:alert(1)">x</a> <iframe src="https://example.com"></iframe>')),
    );
  });

  it("leaves marked's shared instance as it was", () => {
    markdownToDoc('a\n<div>x</div>');
    expect(marked.defaults.tokenizer).toBeNull();
    expect(marked.lexer('<div>x</div>')[0]?.type).toBe('html');
    // A table's line that is none joins the line above, as the reader's own rule does not let it.
    expect(marked.lexer('a\n| b | c |\n| - |')).toHaveLength(1);
  });
});

describe('markdownToDoc: limits', () => {
  it('reads quotes and lists nested a hundred deep', () => {
    const json = markdownToDoc(`${'> '.repeat(100)}deep`);
    let depth = 0;
    for (let node: JSONContent | undefined = json.content?.[0]; node?.type === 'blockquote'; node = node.content?.[0]) {
      depth += 1;
    }
    expect(depth).toBe(100);
  });

  it('reads anything nested deeper as its lines of text, and never throws', () => {
    reads(`${'> '.repeat(101)}deep`, p(t(`${'> '.repeat(101)}deep`)));
    const stairs = Array.from({ length: 300 }, (_, level) => `${'  '.repeat(level)}- x`).join('\n');
    expect(typesIn(markdownToDoc(stairs))).not.toContain('bulletList');
    expect(() => markdownToDoc(`${'- '.repeat(50_000)}x`)).not.toThrow();
  });

  it('keeps the outer sections of a document nested thousands deep, the rest read as text', () => {
    const open = '<details>\n<summary>S</summary>\n\n';
    const nested = (levels: number) => markdownToDoc(`${open.repeat(levels)}x\n\n${'</details>\n\n'.repeat(levels)}`);
    const depth = (node: JSONContent): number =>
      (node.type === 'details' ? 1 : 0) + Math.max(0, ...(node.content ?? []).map(depth));
    // As many as the schema keeps (toValidDoc), as of a document a little deeper than a hundred.
    const kept = depth(nested(101));
    expect(kept).toBeGreaterThan(0);
    const deep = nested(10_000);
    expect(depth(deep)).toBe(kept);
    expect(JSON.stringify(deep)).toContain('<details>');
  });

  it('reads sections nested past what the schema keeps without throwing', () => {
    const markdown = `${'<details>\n<summary>S</summary>\n\n'.repeat(2000)}x\n\n${'</details>\n\n'.repeat(2000)}`;
    expect(toValidDoc(markdownToDoc(markdown)).repaired).toBe(false);
  });

  // Limits a loaded machine meets with room to spare, which a reader that
  // backtracks (seconds per kilobyte, minutes per megabyte) never does.
  it('reads a megabyte of Markdown in seconds, not the minutes a backtracking reader takes', () => {
    const section = [
      '## A heading with **bold** and _italic_',
      'A paragraph with a [link](https://example.com/page), `code`, ~~strike~~, ==highlight== and [Ann](user:42).',
      'Tiếng Việt: Xin chào thế giới! A bare https://example.com/x and ann@example.com.',
      '- item one\n- item **two**\n  1. nested\n  2. again\n- [ ] task\n- [x] done',
      '> [!NOTE]\n> A callout.',
      '| A | B |\n| :-- | --: |\n| 1 | **2** |',
      '```ts\nconst value = 1;\n```',
      '---',
      '',
    ].join('\n\n');
    const markdown = section.repeat(Math.ceil(1_000_000 / section.length));

    const started = performance.now();
    const json = markdownToDoc(markdown, EVERY_CHIP);
    const elapsed = performance.now() - started;

    expect(json.content?.length).toBeGreaterThan(10_000);
    expect(elapsed).toBeLessThan(10_000);
  });

  it('reads input built to make a parser backtrack in linear time', () => {
    for (const markdown of [
      '*a '.repeat(25_000),
      '_a '.repeat(25_000),
      '~a '.repeat(25_000),
      '==a '.repeat(20_000),
      '[a]('.repeat(25_000),
      '['.repeat(50_000) + ']'.repeat(50_000),
      '`a``b'.repeat(20_000),
      'www.a.b/('.repeat(10_000),
      'a@b.'.repeat(25_000),
      `a${' '.repeat(200_000)}b`,
      '<details>\n<summary>S</summary>\n\n'.repeat(5000),
    ]) {
      const started = performance.now();
      markdownToDoc(markdown);
      expect(performance.now() - started, markdown.slice(0, 12)).toBeLessThan(5000);
    }
  });

  // Each of these once took seconds at 30 kB and half a minute at 200 kB:
  // read now in milliseconds, they meet a limit of a second with room to spare.
  it('reads a section opening padded with a long run of spaces in linear time', () => {
    for (const markdown of [`<details>${' '.repeat(200_000)}x`, `> <details>${' '.repeat(200_000)}x`]) {
      const started = performance.now();
      const json = markdownToDoc(markdown);
      expect(performance.now() - started, markdown.slice(0, 12)).toBeLessThan(1000);
      expect(JSON.stringify(json)).toContain('<details>');
    }
  });

  it('reads a long run of `www.` labels in linear time', () => {
    for (const markdown of [
      '_www.'.repeat(40_000),
      '_www.a'.repeat(40_000),
      `x ${'_www.'.repeat(40_000)}`,
      `http://${'_www.'.repeat(40_000)}`,
    ]) {
      const started = performance.now();
      markdownToDoc(markdown);
      expect(performance.now() - started, markdown.slice(0, 12)).toBeLessThan(1000);
    }
  });
});

describe('markdownToDoc: options', () => {
  const markdown = '# Title\n\n- [ ] a\n\n> [!TIP]\n> b\n\n<details>\n<summary>S</summary>\n\nc\n\n</details>';

  it('reads into what schema 1 holds, so any ceiling gives the same document', () => {
    const json = markdownToDoc(markdown);
    expect(requiredSchema(json)).toBe(1);
    expect(markdownToDoc(markdown, { ceiling: 1 })).toEqual(json);
    expect(markdownToDoc(markdown, { ceiling: 2 })).toEqual(json);
  });

  it('counts a ceiling below 1 as 1, and ignores one that is no number', () => {
    const json = markdownToDoc(markdown);
    expect(markdownToDoc(markdown, { ceiling: 0 })).toEqual(json);
    expect(markdownToDoc(markdown, { ceiling: -3 })).toEqual(json);
    expect(markdownToDoc(markdown, { ceiling: Number.NaN })).toEqual(json);
  });
});

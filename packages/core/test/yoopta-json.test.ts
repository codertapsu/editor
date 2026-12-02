// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { docMentionIds, docToText, toValidDoc, yooptaToDoc } from '../src/index.js';
import { el, mention, text, yoopta, type BlockSpec } from './fixtures.js';

function convert(blocks: BlockSpec[]) {
  const result = yooptaToDoc(yoopta(blocks));
  // Converter output must be valid as produced — never rely on the repair pass.
  expect(toValidDoc(result.doc).repaired).toBe(false);
  return result;
}

const blocksOf = (blocks: BlockSpec[]): JSONContent[] => convert(blocks).doc.content ?? [];

// --- text blocks --------------------------------------------------------------

describe('text blocks', () => {
  it('maps paragraphs, headings and their alignment and depth', () => {
    expect(
      blocksOf([
        { type: 'Paragraph', value: [el('paragraph', [text('Plain')])] },
        { type: 'HeadingOne', align: 'center', value: [el('heading-one', [text('Title')])] },
        { type: 'HeadingThree', depth: 2, value: [el('heading-three', [text('Deep')])] },
        {
          type: 'Paragraph',
          align: 'left',
          value: [el('paragraph', [text('Left is the default')])],
        },
      ]),
    ).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Plain' }] },
      {
        type: 'heading',
        attrs: { level: 1, textAlign: 'center' },
        content: [{ type: 'text', text: 'Title' }],
      },
      {
        type: 'heading',
        attrs: { level: 3, indent: 2 },
        content: [{ type: 'text', text: 'Deep' }],
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Left is the default' }] },
    ]);
  });

  it('keeps an empty paragraph as a blank line', () => {
    expect(blocksOf([{ type: 'Paragraph', value: [el('paragraph', [text('')])] }])).toEqual([
      { type: 'paragraph' },
    ]);
  });

  it('turns Slate soft breaks into hard breaks', () => {
    expect(
      blocksOf([{ type: 'Paragraph', value: [el('paragraph', [text('one\ntwo\r\n')])] }]),
    ).toEqual([
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'one' },
          { type: 'hardBreak' },
          { type: 'text', text: 'two' },
          { type: 'hardBreak' },
        ],
      },
    ]);
  });

  it('keeps the second root element an Android Enter left behind', () => {
    expect(
      blocksOf([
        {
          type: 'HeadingTwo',
          value: [
            el('heading-two', [text('Heading')]),
            el('heading-two', [text('typed after Enter')]),
          ],
        },
      ]),
    ).toEqual([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Heading' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'typed after Enter' }] },
    ]);
  });

  it('wraps quotes and callouts around their text', () => {
    expect(
      blocksOf([
        { type: 'Blockquote', value: [el('blockquote', [text('Said')])] },
        { type: 'Callout', value: [el('callout', [text('Careful')], { theme: 'warning' })] },
        { type: 'Callout', value: [el('callout', [text('Odd theme')], { theme: 'neon' })] },
        { type: 'Divider', value: [el('divider', [text('')], { theme: 'dashed' })] },
      ]),
    ).toEqual([
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Said' }] }],
      },
      {
        type: 'callout',
        attrs: { variant: 'warning' },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Careful' }] }],
      },
      {
        type: 'callout',
        attrs: { variant: 'default' },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Odd theme' }] }],
      },
      // Yoopta's dashed divider, in the reader's colour: no colour given.
      { type: 'horizontalRule', attrs: { variant: 'dashed' } },
    ]);
  });
});

// --- marks --------------------------------------------------------------------

describe('marks', () => {
  const first = (leaf: Record<string, unknown>) => {
    const [paragraph] = blocksOf([{ type: 'Paragraph', value: [el('paragraph', [leaf])] }]);
    return paragraph?.content?.[0];
  };

  it('maps the basic marks', () => {
    expect(
      first(text('x', { bold: true, italic: true, underline: true, strike: true }))?.marks,
      // In the schema's order, as ProseMirror keeps them.
    ).toEqual([{ type: 'bold' }, { type: 'italic' }, { type: 'strike' }, { type: 'underline' }]);
  });

  it('lets inline code exclude every other mark, as the schema requires', () => {
    expect(first(text('x', { bold: true, code: true }))?.marks).toEqual([{ type: 'code' }]);
  });

  it('splits a Yoopta highlight into a highlight and a text colour', () => {
    expect(
      first(text('x', { highlight: { color: '#ff0000', backgroundColor: 'rgb(255, 255, 0)' } }))
        ?.marks,
    ).toEqual([
      { type: 'textStyle', attrs: { color: '#ff0000' } },
      { type: 'highlight', attrs: { color: 'rgb(255, 255, 0)' } },
    ]);
  });

  it('drops colours that are not plain colour values', () => {
    expect(
      first(
        text('x', {
          highlight: { color: 'red;background:url(x)', backgroundColor: 'transparent' },
        }),
      ),
    ).toEqual({
      type: 'text',
      text: 'x',
    });
  });

  it('reports gradients it cannot keep', () => {
    const { report } = convert([
      {
        type: 'Paragraph',
        value: [
          el('paragraph', [
            text('x', {
              highlight: {
                color: '#000',
                backgroundColor: '#fff',
                backgroundImage: 'linear-gradient(red, blue)',
              },
            }),
          ]),
        ],
      },
    ]);
    expect(report.degraded['mark:highlight-gradient']).toBe(1);
  });

  it('turns safe links into link marks and keeps the text of unsafe ones', () => {
    const { doc, report } = convert([
      {
        type: 'Paragraph',
        value: [
          el('paragraph', [
            el('link', [text('safe', { bold: true })], {
              url: 'https://zira.app',
              target: '_self',
              title: 'Zira',
              nodeType: 'inline',
            }),
            text(' and '),
            el('link', [text('unsafe')], { url: 'javascript:alert(1)', nodeType: 'inline' }),
          ]),
        ],
      },
    ]);

    expect(doc.content?.[0]?.content).toEqual([
      {
        type: 'text',
        text: 'safe',
        marks: [
          {
            type: 'link',
            attrs: {
              href: 'https://zira.app',
              target: '_blank',
              rel: 'noopener noreferrer nofollow',
              title: 'Zira',
            },
          },
          { type: 'bold' },
        ],
      },
      { type: 'text', text: ' and ' },
      { type: 'text', text: 'unsafe' },
    ]);
    expect(report.dropped['mark:link-unsafe-url']).toBe(1);
  });

  const linkTo = (url: string) =>
    convert([
      {
        type: 'Paragraph',
        value: [
          el('paragraph', [text('Xem '), el('link', [text('trang')], { url, nodeType: 'inline' })]),
        ],
      },
    ]);

  it.each([
    ['a bare host', 'zira.app', 'https://zira.app'],
    ['a bare email address', 'an@zira.app', 'mailto:an@zira.app'],
  ])('keeps a link to %s, stored as autolink stores it', (_, url, href) => {
    const { doc, report } = linkTo(url);

    expect(doc.content?.[0]?.content).toEqual([
      { type: 'text', text: 'Xem ' },
      {
        type: 'text',
        text: 'trang',
        marks: [
          { type: 'link', attrs: { href, target: '_blank', rel: 'noopener noreferrer nofollow' } },
        ],
      },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it.each([
    ['a script', 'javascript:alert(1)'],
    ['a relative path', '/notes/1'],
    ['another scheme', 'ftp://zira.app/tep'],
  ])('keeps only the words of a link to %s, and reports it', (_, url) => {
    const { doc, report } = linkTo(url);

    expect(doc.content?.[0]?.content).toEqual([
      { type: 'text', text: 'Xem ' },
      { type: 'text', text: 'trang' },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: { 'mark:link-unsafe-url': 1 } });
  });
});

// --- mentions -----------------------------------------------------------------

describe('mentions', () => {
  it('maps a mention to an atom with id, label and kind', () => {
    const [paragraph] = blocksOf([
      {
        type: 'Paragraph',
        value: [el('paragraph', [text('hi '), mention('u-1', 'Nguyễn Văn A'), text('')])],
      },
    ]);
    expect(paragraph?.content).toEqual([
      { type: 'text', text: 'hi ' },
      { type: 'mention', attrs: { id: 'u-1', label: 'Nguyễn Văn A', kind: 'user' } },
    ]);
  });

  it('reads a mention whose props the old server write-through spread onto it', () => {
    // ydoc-content-converter used to emit { type: props.type, id: props.id, ...props }.
    const flattened = {
      type: 'user',
      id: 'u-7',
      name: 'Alice',
      avatar: '',
      nodeType: 'inlineVoid',
      children: [text('')],
    };
    const [paragraph] = blocksOf([{ type: 'Paragraph', value: [el('paragraph', [flattened])] }]);

    expect(paragraph?.content).toEqual([
      { type: 'mention', attrs: { id: 'u-7', label: 'Alice', kind: 'user' } },
    ]);
  });

  it('keeps the name of a mention that has no id, as text', () => {
    const { doc, report } = convert([
      {
        type: 'Paragraph',
        value: [
          el('paragraph', [
            el('mention', [text('')], { id: '', name: 'Ghost', nodeType: 'inlineVoid' }),
          ]),
        ],
      },
    ]);
    expect(doc.content?.[0]?.content).toEqual([{ type: 'text', text: '@Ghost' }]);
    expect(report.dropped['inline:mention-without-id']).toBe(1);
  });
});

// --- lists --------------------------------------------------------------------

describe('lists', () => {
  const item = (label: string) => ({
    type: 'listItem',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: label }] }],
  });

  it('rebuilds nesting from flat depths', () => {
    expect(
      blocksOf([
        { type: 'BulletedList', depth: 0, value: [el('bulleted-list', [text('a')])] },
        { type: 'BulletedList', depth: 1, value: [el('bulleted-list', [text('a.1')])] },
        { type: 'BulletedList', depth: 0, value: [el('bulleted-list', [text('b')])] },
      ]),
    ).toEqual([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'a' }] },
              { type: 'bulletList', content: [item('a.1')] },
            ],
          },
          item('b'),
        ],
      },
    ]);
  });

  it('keeps each item an Android Enter split into extra roots, with its own state', () => {
    const paragraph = (label: string) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: label }],
    });
    const task = (label: string, checked: boolean) => ({
      type: 'taskItem',
      attrs: { checked },
      content: [paragraph(label)],
    });

    expect(
      blocksOf([
        {
          type: 'TodoList',
          value: [
            el('todo-list', [text('first')], { checked: true }),
            el('todo-list', [text('second')], { checked: false }),
            el('paragraph', [text('a note under it')]),
            // Spread onto the element, as the server's old write-through stored props.
            { type: 'todo-list', children: [text('third')], checked: true },
          ],
        },
        { type: 'TodoList', value: [el('todo-list', [text('next block')])] },
        {
          type: 'BulletedList',
          value: [el('bulleted-list', [text('a')]), el('bulleted-list', [text('b')])],
        },
      ]),
    ).toEqual([
      {
        type: 'taskList',
        content: [
          task('first', true),
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [paragraph('second'), paragraph('a note under it')],
          },
          task('third', true),
          task('next block', false),
        ],
      },
      { type: 'bulletList', content: [item('a'), item('b')] },
    ]);
  });

  it('clamps a depth jump to one level', () => {
    const [list] = blocksOf([
      { type: 'NumberedList', depth: 0, value: [el('numbered-list', [text('1')])] },
      { type: 'NumberedList', depth: 3, value: [el('numbered-list', [text('deep')])] },
    ]);
    expect(list).toEqual({
      type: 'orderedList',
      content: [
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: '1' }] },
            { type: 'orderedList', content: [item('deep')] },
          ],
        },
      ],
    });
  });

  it('starts a new list when the type changes at the same depth', () => {
    expect(
      blocksOf([
        { type: 'BulletedList', value: [el('bulleted-list', [text('bullet')])] },
        { type: 'NumberedList', value: [el('numbered-list', [text('number')])] },
      ]).map((block) => block.type),
    ).toEqual(['bulletList', 'orderedList']);
  });

  it('maps todos to task items, nested under any list', () => {
    expect(
      blocksOf([
        { type: 'BulletedList', depth: 0, value: [el('bulleted-list', [text('parent')])] },
        { type: 'TodoList', depth: 1, value: [el('todo-list', [text('done')], { checked: true })] },
        {
          type: 'TodoList',
          depth: 1,
          value: [el('todo-list', [text('open')], { checked: false })],
        },
      ]),
    ).toEqual([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'parent' }] },
              {
                type: 'taskList',
                content: [
                  {
                    type: 'taskItem',
                    attrs: { checked: true },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }],
                  },
                  {
                    type: 'taskItem',
                    attrs: { checked: false },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'open' }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('makes depths relative to the first item of the run', () => {
    expect(
      blocksOf([
        { type: 'BulletedList', depth: 2, value: [el('bulleted-list', [text('x')])] },
        { type: 'BulletedList', depth: 2, value: [el('bulleted-list', [text('y')])] },
      ]),
    ).toEqual([{ type: 'bulletList', content: [item('x'), item('y')] }]);
  });

  it('ends the list at the first non-list block', () => {
    expect(
      blocksOf([
        { type: 'BulletedList', value: [el('bulleted-list', [text('a')])] },
        { type: 'Paragraph', value: [el('paragraph', [text('between')])] },
        { type: 'BulletedList', value: [el('bulleted-list', [text('b')])] },
      ]).map((block) => block.type),
    ).toEqual(['bulletList', 'paragraph', 'bulletList']);
  });
});

// --- code ---------------------------------------------------------------------

describe('code', () => {
  it('keeps the text verbatim, newlines included, and normalises the language', () => {
    expect(
      blocksOf([
        {
          type: 'Code',
          value: [
            el('code', [text('const a = 1;\n', { bold: true }), text('a++')], {
              language: 'TypeScript',
              theme: 'github-dark',
            }),
          ],
        },
      ]),
    ).toEqual([
      {
        type: 'codeBlock',
        attrs: { language: 'typescript' },
        content: [{ type: 'text', text: 'const a = 1;\na++' }],
      },
    ]);
  });

  it('drops a language that is not a plain identifier', () => {
    expect(
      blocksOf([{ type: 'Code', value: [el('code', [text('x')], { language: '"><script>' })] }]),
    ).toEqual([{ type: 'codeBlock', content: [{ type: 'text', text: 'x' }] }]);
  });

  it('turns a code group into tabs of code blocks', () => {
    const { doc, report } = convert([
      {
        type: 'CodeGroup',
        value: [
          el('code-group-container', [
            el('code-group-list', [
              el('code-group-item-heading', [text('npm')]),
              el('code-group-item-heading', [text('yarn')]),
            ]),
            el('code-group-content', [text('npm i')], { language: 'bash' }),
            el('code-group-content', [text('yarn add')], { language: 'bash' }),
          ]),
        ],
      },
    ]);

    const tab = (title: string, code: string) => ({
      type: 'tab',
      content: [
        { type: 'tabTitle', content: [{ type: 'text', text: title }] },
        { type: 'codeBlock', attrs: { language: 'bash' }, content: [{ type: 'text', text: code }] },
      ],
    });
    expect(doc.content).toEqual([
      { type: 'tabs', content: [tab('npm', 'npm i'), tab('yarn', 'yarn add')] },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });
});

// --- tables -------------------------------------------------------------------

describe('tables', () => {
  const cell = (label: string, props?: Record<string, unknown>) =>
    el('table-data-cell', [text(label)], props);

  it('maps header rows, header columns, spans, widths and cell alignment', () => {
    const [table] = blocksOf([
      {
        type: 'Table',
        value: [
          el(
            'table',
            [
              el('table-row', [cell('Name'), cell('Status', { align: 'center' })]),
              el('table-row', [cell('Task', { colSpan: 2 })]),
            ],
            { headerRow: true, columnWidths: [120, '80'] },
          ),
        ],
      },
    ]);

    expect(table).toEqual({
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              attrs: { colwidth: [120] },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Name' }] }],
            },
            {
              // The alignment is the cell's own (Tiptap's), not its paragraph's.
              type: 'tableHeader',
              attrs: { colwidth: [80], align: 'center' },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Status' }] }],
            },
          ],
        },
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableCell',
              attrs: { colspan: 2 },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Task' }] }],
            },
          ],
        },
      ],
    });
  });

  it('honours per-cell headers and keeps cell colours as palette tokens', () => {
    const { doc, report } = convert([
      {
        type: 'Table',
        value: [
          el(
            'table',
            [
              el('table-row', [
                cell('h', { asHeader: true }),
                cell('c', { backgroundColor: '#eee' }),
              ]),
            ],
            { headerColumn: false },
          ),
        ],
      },
    ]);
    expect(doc.content?.[0]?.content?.[0]?.content?.map((item) => item.type)).toEqual([
      'tableHeader',
      'tableCell',
    ]);
    expect(doc.content?.[0]?.content?.[0]?.content?.[1]?.attrs).toEqual({ background: 'gray' });
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it('drops a table with no rows', () => {
    const { doc, report } = convert([{ type: 'Table', value: [el('table', [])] }]);
    expect(doc.content).toEqual([{ type: 'paragraph' }]);
    expect(report.dropped['block:Table-empty']).toBe(1);
  });
});

// --- accordion, steps and other containers -----------------------------------

describe('containers', () => {
  it('maps accordion items to details, keeping open state and summary text', () => {
    const [details] = blocksOf([
      {
        type: 'Accordion',
        value: [
          el('accordion-list', [
            el(
              'accordion-list-item',
              [
                el('accordion-list-item-heading', [
                  text('Ask '),
                  mention('u-1', 'Bình'),
                  text('\nlater'),
                ]),
                el('accordion-list-item-content', [text('Answer')]),
              ],
              { isExpanded: true },
            ),
          ]),
        ],
      },
    ]);

    expect(details).toEqual({
      type: 'details',
      attrs: { open: true },
      content: [
        // The summary holds text only: mentions become their label, breaks a space.
        {
          type: 'detailsSummary',
          content: [
            { type: 'text', text: 'Ask ' },
            { type: 'text', text: '@Bình' },
            { type: 'text', text: ' later' },
          ],
        },
        {
          type: 'detailsContent',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Answer' }] }],
        },
      ],
    });
  });

  it('keeps steps: a title over a body each', () => {
    const { doc, report } = convert([
      {
        type: 'Steps',
        value: [
          el('step-container', [
            el('step-list', [
              el(
                'step-list-item',
                [
                  el('step-list-item-heading', [text('Install')]),
                  el('step-list-item-content', [text('Run it')]),
                ],
                { order: 0 },
              ),
            ]),
          ]),
        ],
      },
    ]);

    expect(doc.content).toEqual([
      {
        type: 'steps',
        content: [
          {
            type: 'step',
            content: [
              { type: 'stepTitle', content: [{ type: 'text', text: 'Install' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Run it' }] },
            ],
          },
        ],
      },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it('keeps a carousel: its text and images as slides, in reading order', () => {
    const { doc, report } = convert([
      {
        type: 'Carousel',
        value: [
          el('carousel-container', [
            el('carousel-list', [
              el('carousel-list-item', [
                el('carousel-list-item-heading', [text('Slide')]),
                el('carousel-list-item-content', [
                  el('image', [text('')], {
                    src: 'https://cdn.zira.app/a.png',
                    sizes: { width: 640, height: 480 },
                  }),
                ]),
              ]),
            ]),
          ]),
        ],
      },
    ]);

    expect(doc.content).toEqual([
      {
        type: 'carousel',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Slide' }] },
          { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png', width: 640, height: 480 } },
        ],
      },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it('keeps the table of contents, whose entries readers draw from the headings', () => {
    const { doc, report } = convert([
      { type: 'TableOfContents', value: [el('table-of-contents', [text('')], { depth: 2 })] },
    ]);
    expect(doc.content).toEqual([{ type: 'tableOfContents', attrs: { depth: 2 } }]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it('keeps the text of an unknown block and reports it', () => {
    const { doc, report } = convert([
      { type: 'Kanban', value: [el('kanban', [el('lane', [text('Todo')])])] },
    ]);
    expect(doc.content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'Todo' }] }]);
    expect(report.degraded['block:Kanban']).toBe(1);
  });
});

// --- media --------------------------------------------------------------------

describe('media', () => {
  it('maps an image with its size and fit', () => {
    expect(
      blocksOf([
        {
          type: 'Image',
          value: [
            el('image', [text('')], {
              src: 'https://cdn.zira.app/i.png',
              alt: 'chart',
              fit: 'cover',
              sizes: { width: 400.4, height: '300' },
            }),
          ],
        },
      ]),
    ).toEqual([
      {
        type: 'image',
        attrs: {
          src: 'https://cdn.zira.app/i.png',
          alt: 'chart',
          width: 400,
          height: 300,
          fit: 'cover',
        },
      },
    ]);
  });

  it.each([
    ['a blob: preview', 'blob:https://zira.app/1234'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:image/png;base64,AAAA'],
    ['nothing', null],
  ])('drops an image whose source is %s', (_label, src) => {
    const { doc, report } = convert([{ type: 'Image', value: [el('image', [text('')], { src })] }]);
    expect(doc.content).toEqual([{ type: 'paragraph' }]);
    expect(report.dropped['media:image-without-usable-src']).toBe(1);
  });

  it('reports a percentage size it cannot keep', () => {
    const { report } = convert([
      {
        type: 'Image',
        value: [
          el('image', [text('')], {
            src: '/uploads/x.png',
            sizes: { width: '50%', height: 'auto' },
          }),
        ],
      },
    ]);
    expect(report.degraded['media:percent-size']).toBe(1);
  });

  it('turns a provider video into an embed and keeps uploaded videos as video', () => {
    expect(
      blocksOf([
        {
          type: 'Video',
          value: [
            el('video', [text('')], {
              provider: { type: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' },
            }),
          ],
        },
        {
          type: 'Video',
          value: [
            el('video', [text('')], {
              src: 'https://cdn.zira.app/v.mp4',
              poster: 'javascript:x',
              sizes: { width: 640, height: 360 },
            }),
          ],
        },
      ]),
    ).toEqual([
      {
        type: 'embed',
        attrs: {
          provider: 'youtube',
          providerId: 'dQw4w9WgXcQ',
          url: 'https://youtu.be/dQw4w9WgXcQ',
        },
      },
      { type: 'video', attrs: { src: 'https://cdn.zira.app/v.mp4', width: 640, height: 360 } },
    ]);
  });

  it("reads Figma and SoundCloud from their link, Yoopta's id for them", () => {
    const yooptaEmbed = (type: string, url: string) => ({
      type: 'Embed',
      value: [el('embed', [text('')], { provider: { type, id: url, url, embedUrl: url } })],
    });
    expect(
      blocksOf([
        yooptaEmbed('figma', 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Plan'),
        yooptaEmbed('soundcloud', 'https://soundcloud.com/forss/flickermood'),
        {
          type: 'Embed',
          value: [
            el('embed', [text('')], {
              provider: {
                type: 'codepen',
                id: 'zira-dev/abcXYZ1',
                url: 'https://codepen.io/zira-dev/pen/abcXYZ1',
              },
            }),
          ],
        },
      ]),
    ).toEqual([
      {
        type: 'embed',
        attrs: {
          provider: 'figma',
          providerId: 'design/AbCdEfGhIjKlMnOpQrStUv',
          url: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Plan',
        },
      },
      {
        type: 'embed',
        attrs: {
          provider: 'soundcloud',
          providerId: 'forss/flickermood',
          url: 'https://soundcloud.com/forss/flickermood',
        },
      },
      {
        type: 'embed',
        attrs: {
          provider: 'codepen',
          providerId: 'zira-dev/abcXYZ1',
          url: 'https://codepen.io/zira-dev/pen/abcXYZ1',
        },
      },
    ]);
  });

  it('keeps a video from a provider with no player here as its link', () => {
    const { doc, report } = convert([
      {
        type: 'Video',
        value: [
          el('video', [text('')], {
            provider: { type: 'custom', id: 'x', url: 'https://media.example/watch/1' },
          }),
        ],
      },
    ]);
    expect(doc.content).toEqual([
      { type: 'embed', attrs: { provider: 'custom', url: 'https://media.example/watch/1' } },
    ]);
    expect(report.degraded['media:video-not-allowlisted']).toBe(1);
  });

  it('keeps an embed outside the allowlist as a link, and drops one with nothing usable', () => {
    const { doc, report } = convert([
      {
        type: 'Embed',
        value: [
          el('embed', [text('')], {
            provider: {
              type: 'google-maps',
              id: 'https://www.google.com/maps/place/Hanoi',
              url: 'https://www.google.com/maps/place/Hanoi',
              embedUrl: 'https://evil.example/frame',
            },
          }),
        ],
      },
      {
        type: 'Embed',
        value: [
          el('embed', [text('')], {
            provider: { type: 'youtube', id: '"><x', url: 'javascript:1' },
          }),
        ],
      },
    ]);
    expect(doc.content).toEqual([
      {
        type: 'embed',
        attrs: { provider: 'google-maps', url: 'https://www.google.com/maps/place/Hanoi' },
      },
    ]);
    expect(report.degraded['media:embed-not-allowlisted']).toBe(1);
    expect(report.dropped['media:embed-without-provider']).toBe(1);
  });

  it('maps a file attachment', () => {
    expect(
      blocksOf([
        {
          type: 'File',
          value: [
            el('file', [text('')], {
              src: 'https://cdn.zira.app/f.pdf',
              name: 'Báo cáo.pdf',
              size: 2048,
              format: 'pdf',
            }),
          ],
        },
      ]),
    ).toEqual([
      {
        type: 'file',
        attrs: {
          src: 'https://cdn.zira.app/f.pdf',
          name: 'Báo cáo.pdf',
          size: 2048,
          format: 'pdf',
        },
      },
    ]);
  });
});

// --- document level -----------------------------------------------------------

describe('document', () => {
  it('orders blocks by meta.order, not by key order', () => {
    expect(
      blocksOf([
        { id: 'z', type: 'Paragraph', order: 1, value: [el('paragraph', [text('second')])] },
        { id: 'a', type: 'Paragraph', order: 0, value: [el('paragraph', [text('first')])] },
      ]).map((block) => block.content?.[0]?.text),
    ).toEqual(['first', 'second']);
  });

  it('drops duplicate and malformed blocks and says so', () => {
    const value = {
      ...yoopta([{ id: 'a', type: 'Paragraph', value: [el('paragraph', [text('kept')])] }]),
      copy: {
        id: 'a',
        type: 'Paragraph',
        value: [el('paragraph', [text('duplicate')])],
        meta: { order: 5 },
      },
      broken: { id: 'x', type: 'Paragraph', meta: { order: 2 } },
    };
    const { doc, report } = yooptaToDoc(value);

    expect(doc.content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'kept' }] }]);
    expect(report.dropped).toEqual({ 'block:duplicate-id': 1, 'block:malformed': 1 });
  });

  it.each([
    ['null', null],
    ['an empty value', {}],
    ['a string', 'not yoopta'],
  ])('returns one empty paragraph for %s', (_label, value) => {
    expect(yooptaToDoc(value).doc).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});

// --- text and mentions survive conversion ------------------------------------

/** zira-client's collectPlainText, the oracle for "no text lost or reordered". */
function yooptaText(value: Record<string, unknown>): string {
  const visit = (node: unknown): string => {
    if (!node || typeof node !== 'object') return '';
    const element = node as {
      type?: unknown;
      text?: unknown;
      props?: { name?: unknown };
      children?: unknown;
    };
    if (typeof element.text === 'string') return element.text;
    if (element.type === 'mention')
      return typeof element.props?.name === 'string' ? `@${element.props.name}` : '';
    return Array.isArray(element.children) ? element.children.map(visit).join('') : '';
  };
  return Object.values(value)
    .sort(
      (a, b) =>
        (a as { meta: { order: number } }).meta.order -
        (b as { meta: { order: number } }).meta.order,
    )
    .map((block) => ((block as { value: unknown[] }).value ?? []).map(visit).join(''))
    .join('\n');
}

describe('fidelity', () => {
  const everything: BlockSpec[] = [
    { type: 'HeadingOne', value: [el('heading-one', [text('Kế hoạch tuần')])] },
    {
      type: 'Paragraph',
      value: [
        el('paragraph', [
          text('Gửi '),
          mention('u-1', 'An'),
          text(' và '),
          mention('u-2', 'Bình'),
          text(' bản nháp.'),
        ]),
      ],
    },
    { type: 'TodoList', value: [el('todo-list', [text('Viết báo cáo')], { checked: true })] },
    {
      type: 'TodoList',
      depth: 1,
      value: [el('todo-list', [text('Gửi '), mention('u-1', 'An')], { checked: false })],
    },
    {
      type: 'NumberedList',
      value: [
        el('numbered-list', [
          text('Họp '),
          el('link', [text('nhóm')], { url: 'https://meet.example/x' }),
        ]),
      ],
    },
    { type: 'Code', value: [el('code', [text('npm run build')], { language: 'bash' })] },
    {
      type: 'Table',
      value: [
        el('table', [
          el('table-row', [el('table-data-cell', [text('A')]), el('table-data-cell', [text('B')])]),
        ]),
      ],
    },
    {
      type: 'Callout',
      value: [el('callout', [text('Lưu ý: hạn chót thứ Sáu')], { theme: 'info' })],
    },
    { type: 'Blockquote', value: [el('blockquote', [text('Trích dẫn')])] },
  ];

  it('keeps every character, in order', () => {
    const value = yoopta(everything);
    const { doc } = convert(everything);
    const squash = (s: string) => s.replace(/\s+/g, '');

    expect(squash(docToText(doc))).toBe(squash(yooptaText(value)));
  });

  it('keeps every mentioned person, once each, in first-mention order', () => {
    expect(docMentionIds(convert(everything).doc)).toEqual(['u-1', 'u-2']);
  });
});

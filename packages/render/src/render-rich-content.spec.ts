import { SCHEMA_2_SAMPLES } from '@testing/schema-2-samples';
import type { JSONContent } from '@tiptap/core';

import { docToDisplayHtml, renderRichContent } from './render-rich-content.js';
import { VIETNAMESE_TEXTS } from './rich-content-texts.js';

// --- stored values, in the shapes an app may have stored -----------------------

const el = (type: string, children: unknown[], props?: Record<string, unknown>) => ({
  id: `${type}-1`,
  type,
  children,
  ...(props ? { props } : {}),
});
const text = (value: string, marks: Record<string, unknown> = {}) => ({ text: value, ...marks });
const mention = (id: string, name: string) =>
  el('mention', [text('')], { id, name, type: 'user', avatar: '', nodeType: 'inlineVoid' });

/** Yoopta's stored HTML: visible markup plus the value as an escaped JSON blob. */
function yooptaHtml(blocks: { type: string; value: unknown[]; depth?: number }[]): string {
  const json = JSON.stringify({
    blocks: blocks.map((block, order) => ({
      id: `b${order}`,
      type: block.type,
      value: block.value,
      meta: { order, depth: block.depth ?? 0 },
    })),
  })
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<body id="yoopta-clipboard" data-yoopta-json="${json}"><p>visible</p></body>`;
}

const SAMPLE = yooptaHtml([
  { type: 'HeadingTwo', value: [el('heading-two', [text('Kế hoạch')])] },
  {
    type: 'Paragraph',
    value: [
      el('paragraph', [
        text('Gửi '),
        mention('u-1', 'Nguyễn Văn An'),
        text(' bản '),
        text('nháp', { bold: true }),
        text(', xem '),
        el('link', [text('tài liệu')], { url: 'https://docs.example/a' }),
      ]),
    ],
  },
  { type: 'TodoList', value: [el('todo-list', [text('Xong')], { checked: true })] },
  { type: 'TodoList', depth: 1, value: [el('todo-list', [text('Chưa')], { checked: false })] },
  { type: 'BulletedList', value: [el('bulleted-list', [text('Một')])] },
  {
    type: 'Image',
    value: [
      el('image', [text('')], { src: 'https://cdn.example.com/i.png', alt: 'ảnh', sizes: { width: 40, height: 30 } }),
    ],
  },
  {
    type: 'File',
    value: [el('file', [text('')], { src: 'https://cdn.example.com/f.pdf', name: 'Báo cáo.pdf' })],
  },
]);

/** A document (stored as a zdoc body) that reaches every branch writing an attribute. */
const t = (text: string) => ({ type: 'text', text });
const p = (...content: JSONContent[]) => ({ type: 'paragraph', content });
const EVERY_ATTRIBUTE = {
  type: 'doc',
  content: [
    { type: 'codeBlock', attrs: { language: 'C++' }, content: [{ type: 'text', text: 'int a = 1;' }] },
    {
      type: 'paragraph',
      attrs: { textAlign: 'center', indent: 1 },
      content: [
        { type: 'text', text: 'xem', marks: [{ type: 'link', attrs: { href: 'https://docs.example/a' } }] },
        {
          type: 'text',
          text: 'đỏ',
          marks: [
            { type: 'textStyle', attrs: { color: '#DC2626' } },
            { type: 'highlight', attrs: { color: '#DBEAFE' } },
          ],
        },
      ],
    },
    { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [p(t('ba'))] }] },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [{ type: 'tableHeader', attrs: { colspan: 2, colwidth: [120, 160] }, content: [p(t('Tên'))] }],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', attrs: { rowspan: 2 }, content: [p(t('A'))] },
            { type: 'tableCell', attrs: { align: 'center' }, content: [p(t('B'))] },
          ],
        },
        { type: 'tableRow', content: [{ type: 'tableCell', attrs: { align: 'right' }, content: [p(t('C'))] }] },
      ],
    },
    {
      type: 'details',
      attrs: { open: true },
      content: [
        { type: 'detailsSummary', content: [t('Hỏi')] },
        { type: 'detailsContent', content: [p(t('Đáp'))] },
      ],
    },
    { type: 'image', attrs: { src: 'https://cdn.example.com/i.png', alt: 'ảnh', width: 40, height: 30, fit: 'cover' } },
    {
      type: 'video',
      attrs: { src: 'https://cdn.example.com/v.mp4', poster: 'https://cdn.example.com/p.png', width: 320, height: 180 },
    },
    { type: 'file', attrs: { src: 'https://cdn.example.com/f.pdf', name: 'Báo cáo.pdf' } },
    { type: 'file', attrs: { src: 'https://cdn.example.com/g.mp3', name: 'Ghi âm.mp3', format: 'mp3' } },
    { type: 'embed', attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } },
    { type: 'callout', attrs: { variant: 'warning' }, content: [p(t('Lưu ý'))] },
  ],
};

/**
 * Every schema-2 attribute (editor-core 0.3.0's SCHEMA_ADDITIONS.attrs) set
 * to a value that draws, as the editor stores it.
 */
const IMAGE = 'https://cdn.example.com/i.png';
const VIDEO = 'https://cdn.example.com/v.mp4';
const AUDIO = 'https://cdn.example.com/a.mp3';
const SCHEMA_2_ATTRIBUTES: JSONContent = {
  type: 'doc',
  content: [
    { type: 'image', attrs: { src: IMAGE, alt: 'giữa', align: 'center', radius: 12 } },
    { type: 'image', attrs: { src: IMAGE, alt: 'phải', align: 'right', radius: 99, fit: 'cover' } },
    {
      type: 'video',
      attrs: { src: VIDEO, align: 'right', fit: 'cover', controls: false, loop: true, autoplay: true },
    },
    { type: 'video', attrs: { src: VIDEO, fit: 'contain', muted: 'true' } },
    {
      type: 'embed',
      attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ', align: 'center' },
    },
    {
      type: 'table',
      attrs: { borderless: true, compact: true },
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              attrs: { background: 'yellow', color: 'red', verticalAlign: 'bottom' },
              content: [p(t('Tên'))],
            },
            {
              type: 'tableCell',
              attrs: { align: 'center', background: '#DBEAFE', color: 'blue', verticalAlign: 'middle' },
              content: [p(t('An'))],
            },
          ],
        },
      ],
    },
    { type: 'horizontalRule', attrs: { variant: 'dashed', color: 'blue' } },
    { type: 'horizontalRule', attrs: { variant: 'gradient' } },
    { type: 'horizontalRule', attrs: { variant: 'dotted', color: '#DC2626' } },
  ],
};

const heading = (level: number, text: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: text ? [t(text)] : [],
});
const TEXTS = VIETNAMESE_TEXTS;

/** Steps, a numbered table of contents, and headings wherever a block can hold one. */
const STEPS_AND_CONTENTS: JSONContent = {
  type: 'doc',
  content: [
    { type: 'tableOfContents', attrs: { numbered: true } },
    heading(1, 'Mở đầu'),
    heading(2, 'Bối cảnh'),
    heading(3, 'Chi tiết'),
    heading(2, ''),
    {
      type: 'details',
      content: [
        { type: 'detailsSummary', content: [t('Thêm')] },
        { type: 'detailsContent', content: [heading(2, 'Trong mục')] },
      ],
    },
    {
      type: 'steps',
      content: [
        {
          type: 'step',
          content: [
            { type: 'stepTitle', content: [t('Bước '), { type: 'text', text: 'một', marks: [{ type: 'bold' }] }] },
            heading(3, 'Trong bước'),
          ],
        },
        { type: 'step', content: [{ type: 'stepTitle' }, p(t('Rồi thế'))] },
      ],
    },
    {
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [heading(2, 'Trong bảng')] }] }],
    },
    { type: 'callout', content: [heading(2, 'Trong khung')] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Ý')), heading(3, 'Trong danh sách')] }] },
    heading(1, '<img src=x onerror=alert(1)>'),
  ],
};

/** A chip of every kind the editor draws, one without a label, a person's, and a kind the read view does not know. */
const CHIPS: JSONContent = {
  type: 'doc',
  content: [
    p(
      { type: 'mention', attrs: { kind: 'task', id: 't-1', label: 'Plan the launch' } },
      t(' '),
      { type: 'mention', attrs: { kind: 'note', id: 'n-1', label: 'Meeting notes' } },
      t(' '),
      { type: 'mention', attrs: { kind: 'date', id: '2026-12-25', label: 'Fri 25 Dec 2026' } },
      t(' '),
      { type: 'mention', attrs: { kind: 'task', id: 't-2', label: '' } },
      t(' '),
      { type: 'mention', attrs: { kind: 'user', id: 'mai', label: 'Mai Võ' } },
      t(' '),
      { type: 'mention', attrs: { id: 'an', label: 'An Trần' } },
      t(' '),
      { type: 'mention', attrs: { kind: 'constructor', id: 'x-1', label: 'Odd one' } },
    ),
  ],
};

/** What the read view draws for each schema-2 sample (@testing/schema-2-samples), drawn as schema 2. */
const DRAWS: Readonly<Record<string, string>> = {
  'a carousel': '<div class="zdoc-carousel zdoc-carousel--1-1"><div class="zdoc-carousel__track">',
  tabs: '<div class="zdoc-tabs"><div class="zdoc-tab"><p class="zdoc-tab__title">Tab một</p>',
  steps: '<ol class="zdoc-steps" role="list"><li class="zdoc-step"><p class="zdoc-step__title">Bước một</p>',
  'a table of contents':
    '<nav class="zdoc-toc" aria-label="Mục lục"><p class="zdoc-toc__title">Mục lục</p>' +
    '<ol class="zdoc-toc__list" role="list"><li class="zdoc-toc__item"><span class="zdoc-toc__entry zdoc-toc-to-0">Phần một</span>',
  'an image aligned': 'class="zdoc-image zdoc-media--center"',
  'an image rounded': 'class="zdoc-image zdoc-radius-12"',
  'a video aligned': 'class="zdoc-video zdoc-media--right"',
  'a video fitted': 'class="zdoc-video zdoc-video--cover"',
  'a video without controls': 'class="zdoc-video zdoc-video--bare"',
  'a video looping': ' controls loop preload="metadata"',
  'a video muted': ' controls muted preload="metadata"',
  'a video playing by itself': 'class="zdoc-video zdoc-video--autoplay"',
  'an embed aligned': '<p class="zdoc-embed-row zdoc-embed-row--center">',
  'a table without borders': '<div class="zdoc-table zdoc-table--borderless">',
  'a compact table': '<div class="zdoc-table zdoc-table--compact">',
  'a cell with a background': '<td class="zdoc-cell-bg-blue">',
  'a cell with a text colour': '<td class="zdoc-cell-color-red">',
  'a cell with aligned down': '<td class="zdoc-valign-bottom">',
  'a header cell with a background': '<th class="zdoc-cell-bg-blue" scope="col">',
  'a header cell with a text colour': '<th class="zdoc-cell-color-red" scope="col">',
  'a header cell with aligned down': '<th class="zdoc-valign-bottom" scope="col">',
  'a dashed divider': '<hr class="zdoc-rule zdoc-rule--dashed">',
  'a coloured divider': '<hr class="zdoc-rule zdoc-rule-color-blue">',
};

/** A document's words: its text, and a table of contents' title. */
const words = (node: { text?: string; attrs?: Record<string, unknown>; content?: unknown[] }): string[] => [
  ...(node.text ? [node.text] : []),
  ...(typeof node.attrs?.['title'] === 'string' ? [node.attrs['title'] as string] : []),
  ...(node.content ?? []).flatMap((child) => words(child as typeof node)),
];

/** The same markup as the DOM serializes it, so entity forms don't matter. */
const normalized = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.innerHTML;
};

describe('renderRichContent', () => {
  it('renders Yoopta HTML through its blob, mentions and to-do state included', () => {
    const html = renderRichContent(SAMPLE);

    expect(html).toContain('<h2>Kế hoạch</h2>');
    expect(html).toContain('<span class="zdoc-mention">@Nguyễn Văn An</span>');
    expect(html).toContain('<strong>nháp</strong>');
    expect(html).toContain(
      '<a class="zdoc-link" href="https://docs.example/a" target="_blank" rel="noopener noreferrer nofollow">tài liệu</a>',
    );
    expect(html).toContain(
      '<li class="zdoc-task zdoc-task--checked"><span class="zdoc-task__box" role="checkbox" aria-checked="true" aria-readonly="true" aria-label="Xong"></span>',
    );
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain(
      '<img class="zdoc-image" src="https://cdn.example.com/i.png" alt="ảnh" width="40" height="30">',
    );
    expect(html).toContain(
      '<a class="zdoc-file" href="https://cdn.example.com/f.pdf" download="Báo cáo.pdf">Báo cáo.pdf</a>',
    );
    expect(html).not.toContain('visible');
  });

  it('renders plain text and blob-less HTML as paragraphs', () => {
    expect(renderRichContent('Một\nHai')).toBe('<p>Một</p><p>Hai</p>');
    expect(renderRichContent('<p>Một</p><p>Hai</p>')).toBe('<p>Một</p><p>Hai</p>');
    expect(renderRichContent('')).toBe('<p><br></p>');
  });

  it("names each to-do's box by its own line, as the editor names its checkbox", () => {
    const line = (value: string): JSONContent => ({
      type: 'paragraph',
      content: value ? [{ type: 'text', text: value }] : [],
    });
    const task = (checked: boolean, value: string, ...nested: JSONContent[]): JSONContent => ({
      type: 'taskItem',
      attrs: { checked },
      content: [line(value), ...nested],
    });
    const html = docToDisplayHtml(
      {
        type: 'doc',
        content: [
          {
            type: 'taskList',
            content: [
              task(true, 'Chuẩn bị họp', { type: 'taskList', content: [task(false, 'Đặt phòng')] }),
              task(false, ''),
            ],
          },
        ],
      },
      undefined,
      TEXTS,
    );
    const host = document.createElement('div');
    host.innerHTML = html;

    expect([...host.querySelectorAll('.zdoc-task__box')].map((box) => box.getAttribute('aria-label'))).toEqual([
      'Chuẩn bị họp',
      'Đặt phòng',
      'Việc cần làm chưa có nội dung',
    ]);
  });

  it('draws a chip by its kind: its icon and its stored label, with "@" only before a person', () => {
    const icon = (name: string) =>
      `<span class="zdoc-icon zdoc-icon--${name} zdoc-mention__icon" aria-hidden="true"></span>`;

    expect(docToDisplayHtml(CHIPS)).toBe(
      '<p>' +
        `<span class="zdoc-mention zdoc-mention--task zdoc-ref-t-1">${icon('task-alt')}Plan the launch</span> ` +
        `<span class="zdoc-mention zdoc-mention--note zdoc-ref-n-1">${icon('description')}Meeting notes</span> ` +
        `<span class="zdoc-mention zdoc-mention--date zdoc-ref-2026-12-25">${icon('event')}Fri 25 Dec 2026</span> ` +
        `<span class="zdoc-mention zdoc-mention--task zdoc-ref-t-2">${icon('task-alt')}t-2</span> ` +
        '<span class="zdoc-mention">@Mai Võ</span> ' +
        '<span class="zdoc-mention">@An Trần</span> ' +
        '<span class="zdoc-mention">@Odd one</span>' +
        '</p>',
    );
  });

  it('keeps a chip’s id in a class, whatever is in it, and none that no host is asked about', () => {
    const drawn = (id: unknown) =>
      /class="([^"]*)"/.exec(
        docToDisplayHtml({ type: 'doc', content: [p({ type: 'mention', attrs: { kind: 'note', id, label: 'A' } })] }),
      )?.[1];

    expect(drawn('a b"<&/ế')).toBe('zdoc-mention zdoc-mention--note zdoc-ref-a%20b%22%3C%26%2F%E1%BA%BF');
    for (const id of ['', 'x'.repeat(129), '\ud800', 7]) {
      expect(drawn(id)).toBe('zdoc-mention zdoc-mention--note');
    }
  });

  it('draws an event, a project and a drawing as a task: its icon and its title, a link where the page says', () => {
    const chip = (kind: string) => ({ type: 'mention', attrs: { kind, id: `${kind}-1`, label: 'Launch' } });
    const doc = { type: 'doc', content: [p(chip('event'), chip('project'), chip('drawing'))] };
    const drawn = (tag: string, href: (kind: string) => string) =>
      [
        ['event', 'event-note'],
        ['project', 'folder'],
        ['drawing', 'draw'],
      ]
        .map(
          ([kind, icon]) =>
            `<${tag} class="zdoc-mention zdoc-mention--${kind} zdoc-ref-${kind}-1"${href(kind!)}><span class="zdoc-icon zdoc-icon--${icon} zdoc-mention__icon" aria-hidden="true"></span>Launch</${tag}>`,
        )
        .join('');

    expect(docToDisplayHtml(doc)).toBe(`<p>${drawn('span', () => '')}</p>`);
    expect(
      renderRichContent(doc, undefined, { referenceUrl: ({ kind, id }) => `https://example.com/${kind}/${id}` }),
    ).toBe(`<p>${drawn('a', (kind) => ` href="https://example.com/${kind}/${kind}-1"`)}</p>`);
  });

  it('draws a chip as a link where the page says where it leads, and asks for the chips the editor opens alone', () => {
    const icon = (name: string) =>
      `<span class="zdoc-icon zdoc-icon--${name} zdoc-mention__icon" aria-hidden="true"></span>`;
    const referenceUrl = vi.fn(({ kind, id }: { kind: string; id: string }) => `https://example.com/${kind}/${id}?a&b`);

    const linked =
      '<p>' +
      `<a class="zdoc-mention zdoc-mention--task zdoc-ref-t-1" href="https://example.com/task/t-1?a&amp;b">${icon('task-alt')}Plan the launch</a> ` +
      `<a class="zdoc-mention zdoc-mention--note zdoc-ref-n-1" href="https://example.com/note/n-1?a&amp;b">${icon('description')}Meeting notes</a> ` +
      `<span class="zdoc-mention zdoc-mention--date zdoc-ref-2026-12-25">${icon('event')}Fri 25 Dec 2026</span> ` +
      `<a class="zdoc-mention zdoc-mention--task zdoc-ref-t-2" href="https://example.com/task/t-2?a&amp;b">${icon('task-alt')}t-2</a> ` +
      '<a class="zdoc-mention" href="https://example.com/user/mai?a&amp;b">@Mai Võ</a> ' +
      // Stored without a kind, as before there were others: a person's.
      '<a class="zdoc-mention" href="https://example.com/user/an?a&amp;b">@An Trần</a> ' +
      '<span class="zdoc-mention">@Odd one</span>' +
      '</p>';
    expect(renderRichContent(CHIPS, undefined, { referenceUrl })).toBe(linked);
    expect(referenceUrl.mock.calls.map(([{ kind, id }]) => `${kind}:${id}`)).toEqual([
      'task:t-1',
      'note:n-1',
      'task:t-2',
      'user:mai',
      'user:an',
    ]);
    // A document already read draws the same, though nothing gave its chips the kind they were stored without.
    expect(docToDisplayHtml(CHIPS, undefined, undefined, { referenceUrl })).toBe(linked);
  });

  it('draws a chip as before where the page has no address for it, or one no link may have', () => {
    for (const address of [
      null,
      '',
      'javascript:alert(1)',
      'data:text/html,x',
      '/tasks/1',
      '//evil.example',
      'tasks/1',
    ]) {
      expect(renderRichContent(CHIPS, undefined, { referenceUrl: () => address }), String(address)).toBe(
        renderRichContent(CHIPS),
      );
    }
    expect(renderRichContent(CHIPS, undefined, {})).toBe(renderRichContent(CHIPS));
  });

  it('draws the rest of a document, and the chip as before, where the page throws for its id', () => {
    // Half a surrogate pair, which editor-core keeps as it is, and encodeURIComponent throws on.
    const chip = { type: 'mention', attrs: { kind: 'task', id: '\uD800', label: 'Broken' } };
    const doc = { type: 'doc', content: [p(t('Before '), chip), p(t('After'))] };
    const referenceUrl = vi.fn(
      ({ kind, id }: { kind: string; id: string }) => `https://example.com/${kind}/${encodeURIComponent(id)}`,
    );

    const html = renderRichContent(doc, undefined, { referenceUrl });

    expect(referenceUrl.mock.results).toEqual([{ type: 'throw', value: expect.any(URIError) }]);
    expect(html).toContain('<p>After</p>');
    expect(html).toBe(renderRichContent(doc));
  });

  it('never asks where a chip leads whose id is none, or longer than a document keeps', () => {
    const referenceUrl = vi.fn(() => 'https://example.com/');
    const chip = (id: unknown) => ({ type: 'mention', attrs: { kind: 'task', id, label: 'x' } });
    const html = docToDisplayHtml(
      { type: 'doc', content: [p(chip(''), chip(null), chip(7), chip('x'.repeat(129)))] },
      undefined,
      undefined,
      { referenceUrl },
    );

    expect(referenceUrl).not.toHaveBeenCalled();
    expect(html).not.toContain('<a');
    docToDisplayHtml({ type: 'doc', content: [p(chip('x'.repeat(128)))] }, undefined, undefined, { referenceUrl });
    expect(referenceUrl).toHaveBeenCalledTimes(1);
  });

  it('draws a chip as a link wherever a line of text goes: a heading, a to-do, a section, a step, a cell', () => {
    const line = [{ type: 'mention', attrs: { kind: 'task', id: '1', label: 'Việc' } }];
    const paragraph = { type: 'paragraph', content: line };
    const cell = { type: 'tableCell', content: [paragraph] };
    const html = docToDisplayHtml(
      {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: line },
          { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [paragraph] }] },
          {
            type: 'details',
            content: [
              { type: 'detailsSummary', content: line },
              { type: 'detailsContent', content: [paragraph] },
            ],
          },
          { type: 'steps', content: [{ type: 'step', content: [{ type: 'stepTitle', content: line }, paragraph] }] },
          { type: 'table', content: [{ type: 'tableRow', content: [cell] }] },
        ],
      },
      undefined,
      undefined,
      { referenceUrl: () => 'https://example.com/tasks/1' },
    );

    expect(html.match(/<a class="zdoc-mention zdoc-mention--task /g)).toHaveLength(7);
    expect(html).not.toContain('<span class="zdoc-mention');
  });

  it('writes class-based markup that a strict sanitizer keeps: no inline style, handler, data or form control', () => {
    for (const html of [
      renderRichContent(SAMPLE),
      renderRichContent(EVERY_ATTRIBUTE),
      docToDisplayHtml(CHIPS),
      docToDisplayHtml(CHIPS, undefined, undefined, { referenceUrl: ({ id }) => `https://example.com/${id}` }),
      docToDisplayHtml(SCHEMA_2_ATTRIBUTES, 2),
      docToDisplayHtml(STEPS_AND_CONTENTS, 2, TEXTS),
      ...SCHEMA_2_SAMPLES.map(({ doc }) => docToDisplayHtml(doc, 2, TEXTS)),
    ]) {
      const host = document.createElement('div');
      host.innerHTML = html;
      expect(normalized(host.innerHTML)).toBe(normalized(html));
      for (const node of Array.from(host.querySelectorAll('*'))) {
        // Angular's sanitizer, for one, drops all of these, and every element that runs or embeds something.
        expect(['INPUT', 'IFRAME', 'SCRIPT', 'STYLE', 'OBJECT', 'EMBED', 'FORM', 'svg']).not.toContain(node.tagName);
        for (const name of node.getAttributeNames()) {
          expect(name.startsWith('on')).toBe(false);
          expect(name.startsWith('data-')).toBe(false);
          expect(name).not.toBe('style');
        }
      }
    }
  });

  it('writes every attribute-bearing branch (what the markup spec above covers)', () => {
    const html = renderRichContent(EVERY_ATTRIBUTE);
    for (const fragment of [
      '<a class="zdoc-file" href="https://cdn.example.com/f.pdf" download="Báo cáo.pdf">',
      '<audio class="zdoc-audio" src="https://cdn.example.com/g.mp3" controls preload="none" aria-label="Ghi âm.mp3"></audio>',
      '<video class="zdoc-video" src="https://cdn.example.com/v.mp4" poster="https://cdn.example.com/p.png" width="320" height="180" controls preload="metadata">',
      '<details class="zdoc-details" open>',
      '<ol class="zdoc-list" start="3">',
      '<table width="280"><colgroup><col width="120"><col width="160"></colgroup>',
      '<th colspan="2" scope="col">',
      '<th rowspan="2" scope="row">',
      '<td class="zdoc-align-center">',
      '<td class="zdoc-align-right">',
      'width="40" height="30"',
      'alt="ảnh"',
      'class="zdoc-image zdoc-image--cover"',
      'class="zdoc-align-center zdoc-indent-1"',
      '<div class="zdoc-callout zdoc-callout--warning">',
      '<a class="zdoc-embed" href="https://youtu.be/dQw4w9WgXcQ" target="_blank" rel="noopener noreferrer nofollow">' +
        '<span class="zdoc-icon zdoc-icon--play-circle zdoc-embed__icon" aria-hidden="true"></span>' +
        '<span class="zdoc-embed__name">YouTube</span>',
      '<span class="zdoc-color-red"><mark class="zdoc-highlight-blue">đỏ</mark></span>',
      '<pre class="zdoc-code"><code class="zdoc-lang-cpp">int a = 1;</code></pre>',
    ]) {
      expect(html).toContain(fragment);
    }
  });

  it('plays an audio file where it is: its card, then a player named by the file that loads nothing until played', () => {
    const file = (attrs: Record<string, unknown>) =>
      docToDisplayHtml({ type: 'doc', content: [{ type: 'file', attrs: { src: AUDIO, ...attrs } }] }, 2);
    const card = (name: string) =>
      `<p class="zdoc-file-row"><a class="zdoc-file" href="${AUDIO}" download="${name}">${name}</a></p>`;
    const player = (name: string) =>
      `<audio class="zdoc-audio" src="${AUDIO}" controls preload="none" aria-label="${name}"></audio>`;

    expect(file({ name: 'Bài hát.mp3' })).toBe(card('Bài hát.mp3') + player('Bài hát.mp3'));
    // By its format, a MIME type or an extension, whatever its name.
    for (const format of [
      'audio/mpeg',
      'audio/ogg; codecs=opus',
      'audio/webm',
      'AUDIO/X-WAV',
      'M4A',
      '.flac',
      'opus',
    ]) {
      expect(file({ name: 'ghi âm', format }), format).toBe(card('ghi âm') + player('ghi âm'));
    }
    // By its name's extension, any case; without a name, by its address's, its query aside.
    for (const name of ['a.MP3', 'b.m4a', 'c.aac', 'd.wav', 'e.ogg', 'f.oga', 'g.opus', 'h.flac', 'i.weba']) {
      expect(file({ name }), name).toContain(player(name));
    }
    const bare = 'https://cdn.example.com/voice.ogg?token=1';
    expect(docToDisplayHtml({ type: 'doc', content: [{ type: 'file', attrs: { src: bare } }] }, 2)).toContain(
      `<audio class="zdoc-audio" src="${bare}" controls preload="none" aria-label="${bare}"></audio>`,
    );
  });

  it('draws any other file as its card alone: a WebM file is audio only where its format says so', () => {
    const file = (attrs: Record<string, unknown>) =>
      docToDisplayHtml({ type: 'doc', content: [{ type: 'file', attrs: { src: AUDIO, ...attrs } }] }, 2);

    for (const attrs of [
      { name: 'report.pdf' },
      { name: 'clip.webm' },
      { name: 'clip.webm', format: 'webm' },
      { name: 'clip', format: 'video/webm' },
      // The format decides, a MIME type or an extension.
      { name: 'song.mp3', format: 'video/mp4' },
      { name: 'song.mp3', format: 'pdf' },
      { name: 'notes.md', format: 'md' },
      { name: 'mp3' },
    ]) {
      expect(file(attrs), JSON.stringify(attrs)).not.toContain('<audio');
    }
  });

  it("keeps an audio file's player through an allow-list sanitizer that knows audio, src, controls, preload and class", () => {
    // What such a sanitizer keeps of each element; anything else is dropped, the element or the attribute.
    const ALLOWED: Readonly<Record<string, readonly string[]>> = {
      P: ['class'],
      A: ['class', 'href', 'download'],
      AUDIO: ['class', 'src', 'controls', 'preload'],
    };
    const host = document.createElement('div');
    host.innerHTML = docToDisplayHtml(
      { type: 'doc', content: [{ type: 'file', attrs: { src: AUDIO, name: 'Ghi âm.mp3' } }] },
      2,
    );
    for (const node of Array.from(host.querySelectorAll('*'))) {
      const kept = ALLOWED[node.tagName];
      if (!kept) {
        node.remove();
        continue;
      }
      for (const name of node.getAttributeNames().filter((attribute) => !kept.includes(attribute))) {
        node.removeAttribute(name);
      }
    }

    // Only its name goes, which Angular's sanitizer, for one, keeps (aria-*).
    expect(host.innerHTML).toBe(
      `<p class="zdoc-file-row"><a class="zdoc-file" href="${AUDIO}" download="Ghi âm.mp3">Ghi âm.mp3</a></p>` +
        `<audio class="zdoc-audio" src="${AUDIO}" controls="" preload="none"></audio>`,
    );
  });

  it('mutes a video that plays by itself, whatever is stored, and only then', () => {
    const video = (attrs: Record<string, unknown>) =>
      docToDisplayHtml({ type: 'doc', content: [{ type: 'video', attrs: { src: VIDEO, ...attrs } }] }, 2);

    expect(video({ autoplay: true })).toContain(' controls muted preload="metadata"');
    expect(video({ autoplay: true, muted: null })).toContain(' controls muted preload="metadata"');
    expect(video({ muted: true })).toContain(' controls muted preload="metadata"');
    expect(video({})).toContain(' controls preload="metadata"');
  });

  it("draws schema 2's settings once it draws schema 2", () => {
    const html = docToDisplayHtml(SCHEMA_2_ATTRIBUTES, 2);

    for (const fragment of [
      // Where a picture sits and how round it is: 1 to 50 px.
      `<img class="zdoc-image zdoc-media--center zdoc-radius-12" src="${IMAGE}" alt="giữa">`,
      `<img class="zdoc-image zdoc-image--cover zdoc-media--right zdoc-radius-50" src="${IMAGE}" alt="phải">`,
      // A video's playback: one that plays by itself is muted, and never
      // marked autoplay (the component plays it, on screen only). One
      // without controls keeps them until the component takes them off.
      `<video class="zdoc-video zdoc-media--right zdoc-video--cover zdoc-video--autoplay zdoc-video--bare" src="${VIDEO}" controls loop muted preload="metadata"></video>`,
      `<video class="zdoc-video zdoc-video--contain" src="${VIDEO}" controls muted preload="metadata"></video>`,
      '<p class="zdoc-embed-row zdoc-embed-row--center"><a class="zdoc-embed"',
      '<div class="zdoc-table zdoc-table--borderless zdoc-table--compact">',
      '<th class="zdoc-cell-bg-yellow zdoc-cell-color-red zdoc-valign-bottom" scope="col">',
      '<td class="zdoc-align-center zdoc-cell-bg-blue zdoc-cell-color-blue zdoc-valign-middle">',
      '<hr class="zdoc-rule zdoc-rule--dashed zdoc-rule-color-blue">',
      '<hr class="zdoc-rule zdoc-rule--gradient">',
      '<hr class="zdoc-rule zdoc-rule--dotted zdoc-rule-color-red">',
    ]) {
      expect(html).toContain(fragment);
    }
    expect(html).not.toMatch(/\sautoplay\b/);
  });

  it("draws schema 2's settings as schema 1 where asked, and junk as nothing", () => {
    const junk: JSONContent = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { src: IMAGE, align: 'middle', radius: -3 } },
        { type: 'video', attrs: { src: VIDEO, fit: 'stretch', controls: 'no', loop: 'yes', autoplay: 1 } },
        {
          type: 'table',
          attrs: { borderless: 'true' },
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  attrs: { background: 'url(javascript:alert(1))', color: 'nope', verticalAlign: 'top' },
                  content: [p(t('Ô'))],
                },
              ],
            },
          ],
        },
        { type: 'horizontalRule', attrs: { variant: 'solid', color: 'expression(alert(1))' } },
      ],
    };
    const plain =
      `<img class="zdoc-image" src="${IMAGE}" alt="">` +
      `<video class="zdoc-video" src="${VIDEO}" controls preload="metadata"></video>` +
      '<div class="zdoc-table"><table><tbody><tr><td><p>Ô</p></td></tr></tbody></table></div>' +
      '<hr class="zdoc-rule">';

    expect(docToDisplayHtml(junk, 2)).toBe(plain);
    expect(docToDisplayHtml(SCHEMA_2_ATTRIBUTES, 1)).not.toMatch(
      /zdoc-(media|radius|video|table|cell|valign|rule)-|zdoc-(video|table|rule)--|\b(loop|muted)\b/,
    );
  });

  it('draws steps numbered from their order, each title over its body', () => {
    const html = docToDisplayHtml(STEPS_AND_CONTENTS, 2, TEXTS);

    expect(html).toContain(
      '<ol class="zdoc-steps" role="list">' +
        '<li class="zdoc-step"><p class="zdoc-step__title">Bước <strong>một</strong></p><h3>Trong bước</h3></li>' +
        '<li class="zdoc-step"><p class="zdoc-step__title"></p><p>Rồi thế</p></li>' +
        '</ol>',
    );
  });

  it('lists the headings in a table of contents, nested by level and named by their place in the markup', () => {
    const entry = (index: number, text: string, nested = '') =>
      `<li class="zdoc-toc__item"><span class="zdoc-toc__entry zdoc-toc-to-${index}">${text}</span>${nested}</li>`;
    const list = (...items: string[]) => `<ol class="zdoc-toc__list" role="list">${items.join('')}</ol>`;
    const html = docToDisplayHtml(STEPS_AND_CONTENTS, 2, TEXTS);

    // A heading without text is left out, but keeps its place (4 after 3).
    expect(html).toContain(
      '<nav class="zdoc-toc zdoc-toc--numbered" aria-label="Mục lục"><p class="zdoc-toc__title">Mục lục</p>' +
        list(
          entry(
            0,
            'Mở đầu',
            list(
              entry(1, 'Bối cảnh', list(entry(2, 'Chi tiết'))),
              entry(4, 'Trong mục', list(entry(5, 'Trong bước'))),
              entry(6, 'Trong bảng'),
              entry(7, 'Trong khung', list(entry(8, 'Trong danh sách'))),
            ),
          ),
          entry(9, '&lt;img src=x onerror=alert(1)&gt;'),
        ) +
        '</nav>',
    );

    // Each entry's place is its heading's among the markup's h1, h2 and h3.
    const host = document.createElement('div');
    host.innerHTML = html;
    const headings = Array.from(host.querySelectorAll('h1, h2, h3'));
    for (const span of Array.from(host.querySelectorAll('.zdoc-toc__entry'))) {
      const index = Number(/zdoc-toc-to-(\d+)/.exec(span.className)?.[1]);
      expect(headings[index]?.textContent).toBe(span.textContent);
    }
  });

  it("lists a table of contents' headings down to its depth, under its own title, folding when it says so", () => {
    const toc = (attrs: Record<string, unknown>, texts?: typeof TEXTS) =>
      docToDisplayHtml(
        { type: 'doc', content: [{ type: 'tableOfContents', attrs }, heading(1, 'Một'), heading(3, 'Ba')] },
        2,
        texts,
      );

    expect(toc({ depth: 2, title: ' Nội dung ', collapsible: true })).toBe(
      '<nav class="zdoc-toc" aria-label="Nội dung"><details class="zdoc-toc__details" open>' +
        '<summary class="zdoc-toc__title">Nội dung</summary>' +
        '<ol class="zdoc-toc__list" role="list"><li class="zdoc-toc__item"><span class="zdoc-toc__entry zdoc-toc-to-0">Một</span></li></ol>' +
        '</details></nav><h1>Một</h1><h3>Ba</h3>',
    );
    // Its depth's default is all three levels; its title's, the view's own.
    expect(toc({})).toContain('<span class="zdoc-toc__entry zdoc-toc-to-1">Ba</span>');
    expect(toc({})).toContain('aria-label="Contents"><p class="zdoc-toc__title">Contents</p>');
    expect(toc({}, TEXTS)).toContain('aria-label="Mục lục"');
    // No headings: its title alone.
    expect(docToDisplayHtml({ type: 'doc', content: [{ type: 'tableOfContents' }] }, 2)).toBe(
      '<nav class="zdoc-toc" aria-label="Contents"><p class="zdoc-toc__title">Contents</p></nav>',
    );
  });

  it("draws tabs as each title over its panel, a code group's flush, an untitled tab by its number", () => {
    const tab = (title: string, ...body: JSONContent[]): JSONContent => ({
      type: 'tab',
      content: [{ type: 'tabTitle', content: title ? [t(title)] : [] }, ...body],
    });
    const code = (text: string): JSONContent => ({
      type: 'codeBlock',
      attrs: { language: 'typescript' },
      content: [t(text)],
    });
    const draw = (...tabs: JSONContent[]) =>
      docToDisplayHtml({ type: 'doc', content: [{ type: 'tabs', content: tabs }] }, 2, TEXTS);

    expect(draw(tab('Tab <một>', p(t('Trong tab'))), tab('', heading(2, 'Phần')))).toBe(
      '<div class="zdoc-tabs">' +
        '<div class="zdoc-tab"><p class="zdoc-tab__title">Tab &lt;một&gt;</p><div class="zdoc-tab__panel"><p>Trong tab</p></div></div>' +
        '<div class="zdoc-tab"><p class="zdoc-tab__title">Thẻ 2</p><div class="zdoc-tab__panel"><h2>Phần</h2></div></div>' +
        '</div>',
    );
    expect(draw(tab('index.ts', code('const a = 1;')), tab('main.ts', code('a;')))).toContain(
      '<div class="zdoc-tabs zdoc-tabs--code"><div class="zdoc-tab"><p class="zdoc-tab__title">index.ts</p>' +
        '<div class="zdoc-tab__panel"><pre class="zdoc-code"><code class="zdoc-lang-typescript">const a = 1;</code></pre></div></div>',
    );
    // A panel with more than its code is plain tabs.
    expect(draw(tab('a.ts', code('a;'), p(t('Ghi chú'))))).toContain('<div class="zdoc-tabs">');
  });

  it("draws a carousel's slides in a strip of its shape, leaving out a slide that draws nothing", () => {
    const slides: JSONContent[] = [
      { type: 'image', attrs: { src: IMAGE, alt: 'một' } },
      { type: 'image', attrs: { src: 'javascript:alert(1)' } },
      p(t('Trang chiếu')),
    ];
    const draw = (attrs?: Record<string, unknown>) =>
      docToDisplayHtml({ type: 'doc', content: [{ type: 'carousel', attrs, content: slides }] }, 2);

    expect(draw({ aspect: '16:9' })).toBe(
      '<div class="zdoc-carousel zdoc-carousel--16-9"><div class="zdoc-carousel__track">' +
        `<div class="zdoc-carousel__slide"><img class="zdoc-image" src="${IMAGE}" alt="một"></div>` +
        '<div class="zdoc-carousel__slide"><p>Trang chiếu</p></div>' +
        '</div></div>',
    );
    // Square by default, as Yoopta's cards; its own shape is "auto".
    expect(draw()).toContain('<div class="zdoc-carousel zdoc-carousel--1-1">');
    expect(draw({ aspect: 'auto' })).toContain('<div class="zdoc-carousel zdoc-carousel--auto">');
    expect(draw({ aspect: '3:2' })).toContain('<div class="zdoc-carousel zdoc-carousel--1-1">');
  });

  it('sizes every column once one has a width, and names header rows and columns', () => {
    const cell = (type: string, value: string, attrs: Record<string, unknown> = {}) => ({
      type,
      attrs,
      content: [p(t(value))],
    });
    const html = renderRichContent({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                cell('tableHeader', 'Việc', { colwidth: [100] }),
                cell('tableHeader', 'Hạn'),
                cell('tableHeader', 'Ai'),
              ],
            },
            {
              type: 'tableRow',
              content: [cell('tableHeader', 'Một'), cell('tableCell', 'Thứ hai'), cell('tableCell', 'An')],
            },
          ],
        },
      ],
    });

    // One width out of three: as in the editor, that column keeps it and the
    // automatic ones share the rest. The table is at least 100 + 2 × 96 wide,
    // and may stretch to fill the content.
    expect(html).toContain(
      '<table class="zdoc-fill" width="292"><colgroup><col width="100"><col><col></colgroup><tbody>',
    );
    expect(html).toContain('<th scope="col"><p>Việc</p></th><th scope="col"><p>Hạn</p></th>');
    expect(html).toContain('<tr><th scope="row"><p>Một</p></th><td><p>Thứ hai</p></td>');
  });

  it('indents text by up to eight steps, as the editor does', () => {
    const indented = (indent: number) => ({
      type: 'paragraph',
      attrs: { indent },
      content: [{ type: 'text', text: 'x' }],
    });
    const html = renderRichContent({ type: 'doc', content: [indented(5), indented(8), indented(12)] });

    expect(html).toContain('<p class="zdoc-indent-5">');
    expect(html.match(/class="zdoc-indent-8"/g)).toHaveLength(2);
  });

  it('draws a text color and a highlight as their palette tokens, and nothing for a value that is not a color', () => {
    const colored = (marks: NonNullable<JSONContent['marks']>) =>
      renderRichContent({ type: 'doc', content: [p({ type: 'text', text: 'chữ', marks })] });

    // A palette value, a near one, or Yoopta's preset: each reads as its token.
    expect(colored([{ type: 'textStyle', attrs: { color: '#2563EB' } }])).toBe(
      '<p><span class="zdoc-color-blue">chữ</span></p>',
    );
    expect(colored([{ type: 'highlight', attrs: { color: '#FEF9C3' } }])).toBe(
      '<p><mark class="zdoc-highlight-yellow">chữ</mark></p>',
    );
    // No color: a plain highlight; junk: no color at all.
    expect(colored([{ type: 'highlight' }])).toBe('<p><mark>chữ</mark></p>');
    expect(colored([{ type: 'textStyle', attrs: { color: 'url(javascript:x)' } }])).toBe('<p>chữ</p>');
  });

  it('draws every schema-2 sample as schema 2, every word shown', () => {
    expect(SCHEMA_2_SAMPLES.map(({ name }) => name).sort()).toEqual(Object.keys(DRAWS).sort());
    for (const { name, doc } of SCHEMA_2_SAMPLES) {
      const html = renderRichContent(doc, TEXTS);
      expect({
        name,
        drawn: html.includes(DRAWS[name]),
        missing: words(doc).filter((word) => !html.includes(word)),
      }).toEqual({ name, drawn: true, missing: [] });
    }
  });

  it('draws schema-2 content in its schema-1 form where asked, every word still shown', () => {
    for (const { name, doc } of SCHEMA_2_SAMPLES) {
      const html = docToDisplayHtml(doc, 1, TEXTS);
      expect({
        name,
        drawn: html.includes(DRAWS[name]),
        missing: words(doc).filter((word) => !html.includes(word)),
      }).toEqual({ name, drawn: false, missing: [] });
    }
  });

  it("shows the titles of Yoopta's steps, tabs and code groups", () => {
    const html = renderRichContent(
      yooptaHtml([
        {
          type: 'Steps',
          value: [
            el('step-container', [
              el('step-list', [
                el(
                  'step-list-item',
                  [el('step-list-item-heading', [text('Bước một')]), el('step-list-item-content', [text('Làm thế')])],
                  { order: 0 },
                ),
              ]),
            ]),
          ],
        },
        {
          type: 'Tabs',
          value: [
            el('tabs-container', [
              el('tabs-list', [el('tabs-item-heading', [text('Tab một')])]),
              el('tabs-item-content', [text('Trong tab')], { referenceId: 'tabs-item-heading-1' }),
            ]),
          ],
        },
        {
          type: 'CodeGroup',
          value: [
            el('code-group-container', [
              el('code-group-list', [el('code-group-item-heading', [text('index.ts')])]),
              el('code-group-content', [text('const a = 1;')], { language: 'typescript' }),
            ]),
          ],
        },
      ]),
    );

    for (const shown of ['Bước một', 'Làm thế', 'Tab một', 'Trong tab', 'index.ts', 'const a = 1;']) {
      expect(html).toContain(shown);
    }
  });

  it('draws an embed with no player (a provider outside the allowlist) as its link', () => {
    const html = renderRichContent({
      type: 'doc',
      content: [{ type: 'embed', attrs: { provider: 'maps', providerId: 'x', url: 'https://maps.example/x' } }],
    });

    expect(html).toBe(
      '<p class="zdoc-embed-row"><a class="zdoc-link" href="https://maps.example/x" target="_blank" rel="noopener noreferrer nofollow">https://maps.example/x</a></p>',
    );
  });

  it('tags code with its language for the highlighter, and Plain code with nothing', () => {
    const code = (language: unknown) =>
      renderRichContent({
        type: 'doc',
        content: [{ type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text: 'a < b' }] }],
      });

    expect(code('javascript')).toBe('<pre class="zdoc-code"><code class="zdoc-lang-javascript">a &lt; b</code></pre>');
    expect(code('c#')).toContain('<code class="zdoc-lang-cs">');
    for (const plain of [null, '', '  ']) {
      expect(code(plain)).toBe('<pre class="zdoc-code"><code>a &lt; b</code></pre>');
    }
  });

  it('writes no column group for a table without widths', () => {
    const html = renderRichContent({
      type: 'doc',
      content: [
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('Ô'))] }] }] },
      ],
    });

    expect(html).toBe('<div class="zdoc-table"><table><tbody><tr><td><p>Ô</p></td></tr></tbody></table></div>');
  });
});

// --- XSS corpus: the renderer's own markup, before any sanitizer ---------------

describe('renderRichContent — untrusted content', () => {
  // No sanitizer here: an app may put the markup in the page as it is.
  const rendered = (value: unknown) => renderRichContent(value);

  it.each([
    [
      'markup typed as comment text',
      yooptaHtml([
        {
          type: 'Paragraph',
          value: [el('paragraph', [text('<img src=x onerror=alert(1)><script>alert(1)</script>')])],
        },
      ]),
    ],
    [
      'a javascript: link',
      yooptaHtml([
        { type: 'Paragraph', value: [el('paragraph', [el('link', [text('bấm')], { url: 'javascript:alert(1)' })])] },
      ]),
    ],
    [
      'a mention name that breaks out',
      yooptaHtml([{ type: 'Paragraph', value: [el('paragraph', [mention('u', '"><img src=x onerror=alert(1)>')])] }]),
    ],
    [
      'an image with a script source',
      yooptaHtml([{ type: 'Image', value: [el('image', [text('')], { src: 'javascript:alert(1)' })] }]),
    ],
    [
      'a file named to break the attribute',
      yooptaHtml([
        {
          type: 'File',
          value: [el('file', [text('')], { src: 'https://cdn.example.com/f', name: '" onclick="alert(1)' })],
        },
      ]),
    ],
    [
      'an audio file with a script source',
      { type: 'doc', content: [{ type: 'file', attrs: { src: 'javascript:alert(1)', name: 'a.mp3', format: 'mp3' } }] },
    ],
    [
      'an audio file named to break the attribute',
      {
        type: 'doc',
        content: [
          {
            type: 'file',
            attrs: { src: 'https://cdn.example.com/a.mp3', name: '" onerror="alert(1)" x=".mp3', format: 'audio/mpeg' },
          },
        ],
      },
    ],
    [
      'an image description written to break out',
      {
        type: 'doc',
        content: [
          {
            type: 'image',
            attrs: {
              src: 'https://cdn.example.com/a.png',
              alt: '"><img src=x onerror=alert(1)><script>alert(1)</script>',
            },
          },
        ],
      },
    ],
    [
      'a code language written to break out',
      {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { language: '" onmouseover="alert(1)"><script>alert(1)</script>' },
            content: [{ type: 'text', text: 'x' }],
          },
        ],
      },
    ],
    [
      'a chip whose label, and another whose kind, is written to break out',
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'mention', attrs: { kind: 'task', id: 't', label: '"><img src=x onerror=alert(1)>' } },
              { type: 'mention', attrs: { kind: 'task', id: '" onclick="alert(1)"><script>', label: 'id' } },
              { type: 'mention', attrs: { kind: '" onclick="alert(1)', id: 'x', label: 'x' } },
            ],
          },
        ],
      },
    ],
    [
      'stored HTML without a blob',
      '<p>x</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">y</a>' +
        '<iframe src="https://evil.example"></iframe><p style="background:url(javascript:alert(1))">z</p>' +
        '<svg onload=alert(1)><a href="data:text/html,<script>alert(1)</script>">w</a>',
    ],
  ])('neutralises %s', (_label, value) => {
    // Checked as markup, not as text: typed markup must still show, escaped. With every chip a link too, to an
    // address made from the document as carelessly as can be.
    const host = document.createElement('div');
    host.innerHTML =
      rendered(value) +
      renderRichContent(value, undefined, { referenceUrl: ({ kind, id }) => `https://example.com/${kind}/${id}` });
    expect(host.querySelectorAll('script, iframe, svg, object, embed, style').length).toBe(0);
    for (const node of Array.from(host.querySelectorAll('*'))) {
      for (const name of node.getAttributeNames()) {
        expect(name.startsWith('on')).toBe(false);
        expect(name).not.toBe('style');
        if (name === 'href' || name === 'src') {
          expect(node.getAttribute(name)).toMatch(/^(https?:|mailto:|tel:|\/[^/])/);
        }
      }
    }
  });

  it('draws nothing for an audio file whose source is not a safe address', () => {
    for (const src of [
      'javascript:alert(1)',
      'data:audio/mpeg;base64,AAAA',
      'blob:https://example.com/x',
      '//evil.example/a.mp3',
    ]) {
      expect(
        renderRichContent({
          type: 'doc',
          content: [{ type: 'file', attrs: { src, name: 'a.mp3', format: 'audio/mpeg' } }],
        }),
        src,
      ).toBe('');
    }
  });

  it('marks a picture without a description as decorative, so a screen reader skips it', () => {
    const picture = (alt: unknown) =>
      renderRichContent({
        type: 'doc',
        content: [{ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', alt } }],
      });

    for (const alt of [undefined, null, 42]) {
      expect(picture(alt)).toBe('<img class="zdoc-image" src="https://cdn.example.com/a.png" alt="">');
    }
    // An empty description stays one in the page.
    const host = document.createElement('div');
    host.innerHTML = rendered({
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } }],
    });
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('keeps an image description as typed, escaped in its attribute', () => {
    const html = renderRichContent({
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', alt: 'Mèo "đen" <b>&</b>' } }],
    });
    expect(html).toContain('alt="Mèo &quot;đen&quot; &lt;b&gt;&amp;&lt;/b&gt;"');
    const host = document.createElement('div');
    host.innerHTML = rendered({
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', alt: 'Mèo "đen" <b>&</b>' } }],
    });
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Mèo "đen" <b>&</b>');
  });

  it('keeps the escaped text visible', () => {
    const html = renderRichContent(
      yooptaHtml([{ type: 'Paragraph', value: [el('paragraph', [text('<b>not bold</b> & "quoted"')])] }]),
    );
    expect(html).toBe('<p>&lt;b&gt;not bold&lt;/b&gt; &amp; "quoted"</p>');
  });
});

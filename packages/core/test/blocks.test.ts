// The blocks schema 2 added. In jsdom: their HTML is parsed back with a real DOM.
import type { JSONContent } from '@tiptap/core';
import { joinBackward, joinForward } from '@tiptap/pm/commands';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';

import {
  docToHtml,
  docToText,
  docToYoopta,
  getEditorSchema,
  htmlToDoc,
  lowerDoc,
  PALETTE,
  requiredSchema,
  toValidDoc,
  yooptaToDoc,
} from '../src/index.js';
import { el, text, yoopta } from './fixtures.js';

/** The schema's canonical JSON: every attribute present. */
const canonical = (doc: JSONContent) => getEditorSchema().nodeFromJSON(doc).toJSON();

const t = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const image = (src: string): JSONContent => ({ type: 'image', attrs: { src } });

describe('carousel', () => {
  const A = 'https://cdn.zira.app/a.png';
  const B = 'https://cdn.zira.app/b.png';
  const carousel = doc({
    type: 'carousel',
    attrs: { aspect: '16:9' },
    content: [image(A), p(t('Chú thích')), image(B)],
  });

  it('holds images and lines of text, a slide each, and needs schema 2', () => {
    expect(toValidDoc(carousel).repaired).toBe(false);
    expect(requiredSchema(carousel)).toBe(2);
    // Nothing else is a slide.
    expect(
      toValidDoc(doc({ type: 'carousel', content: [{ type: 'blockquote', content: [p(t('x'))] }] }))
        .repaired,
    ).toBe(true);
  });

  it('round-trips through its HTML, stamped schema 2', () => {
    const html = docToHtml(carousel);

    expect(html.startsWith('<div data-zdoc-schema="2">')).toBe(true);
    expect(html).toContain('<div data-type="carousel" data-aspect="16:9">');
    expect(canonical(htmlToDoc(html))).toEqual(canonical(carousel));
  });

  it('lowers to its slides, one after another, for schema 1', () => {
    const lowered = lowerDoc(carousel, 1);

    expect(lowered).toEqual(canonical(doc(image(A), p(t('Chú thích')), image(B))));
    expect(requiredSchema(lowered)).toBe(1);
    expect(lowerDoc(carousel, 2)).toEqual(canonical(carousel));
  });

  it("reads Yoopta's carousel: a slide per image or line, in the slides' order", () => {
    const { doc: converted, report } = yooptaToDoc(
      yoopta([
        {
          type: 'Carousel',
          value: [
            el('carousel-container', [
              el('carousel-list-item', [text('Hai')], { order: 1 }),
              el('carousel-list-item', [el('image', [text('')], { src: A })], { order: 0 }),
              el('carousel-list-item', [text('Ba')], { order: 2 }),
            ]),
          ],
        },
      ]),
    );

    expect(converted.content).toEqual([
      { type: 'carousel', content: [image(A), p(t('Hai')), p(t('Ba'))] },
    ]);
    expect(report).toEqual({ degraded: {}, dropped: {} });
  });

  it("writes Yoopta's carousel for old clients, and reads it back unchanged", () => {
    const value = docToYoopta(carousel);
    const [block] = Object.values(value);

    expect(block?.type).toBe('Carousel');
    expect(block?.value[0]).toMatchObject({
      type: 'carousel-container',
      props: { aspect: '16:9' },
    });
    expect(
      (block?.value[0]?.['children'] as { props?: { order?: number } }[]).map(
        (item) => item.props?.order,
      ),
    ).toEqual([0, 1, 2]);
    expect(canonical(yooptaToDoc(value).doc)).toEqual(canonical(carousel));
  });

  it('reads as its lines of text', () => {
    expect(docToText(carousel)).toBe('Chú thích');
  });
});

describe('tabs, and code groups as tabs', () => {
  const title = (value: string): JSONContent =>
    value ? { type: 'tabTitle', content: [t(value)] } : { type: 'tabTitle' };
  const tab = (name: string, ...panel: JSONContent[]): JSONContent => ({
    type: 'tab',
    content: [title(name), ...panel],
  });
  const code = (text: string, language: string | null): JSONContent => ({
    type: 'codeBlock',
    attrs: { language },
    content: [t(text)],
  });
  const tabs = doc({
    type: 'tabs',
    content: [
      tab('Tóm tắt', p(t('Một')), {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [p(t('Hai'))] }],
      }),
      tab('Ảnh', image('https://cdn.zira.app/a.png')),
    ],
  });
  const group = doc({
    type: 'tabs',
    content: [tab('npm', code('npm i', 'bash')), tab('yarn', code('yarn add', 'bash'))],
  });

  it('holds tabs of a plain-text title and blocks, and needs schema 2', () => {
    expect(toValidDoc(tabs).repaired).toBe(false);
    expect(requiredSchema(tabs)).toBe(2);
    // A title is plain text: marks are not kept.
    const bold = doc({
      type: 'tabs',
      content: [
        {
          type: 'tab',
          content: [
            { type: 'tabTitle', content: [{ type: 'text', text: 'A', marks: [{ type: 'bold' }] }] },
            p(),
          ],
        },
      ],
    });
    expect(JSON.stringify(toValidDoc(bold).doc.toJSON())).not.toContain('bold');
  });

  it('round-trips through its HTML, whose titles a schema-1 reader reads as paragraphs', () => {
    const html = docToHtml(tabs);

    expect(html).toContain(
      '<div data-type="tabs"><div data-type="tab"><p data-type="tab-title">Tóm tắt</p>',
    );
    expect(canonical(htmlToDoc(html))).toEqual(canonical(tabs));
  });

  it('lowers to each title in bold, then its panel, for schema 1', () => {
    const bold = (value: string) => p({ type: 'text', text: value, marks: [{ type: 'bold' }] });
    expect(lowerDoc(tabs, 1)).toEqual(
      canonical(
        doc(
          bold('Tóm tắt'),
          p(t('Một')),
          { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Hai'))] }] },
          bold('Ảnh'),
          image('https://cdn.zira.app/a.png'),
        ),
      ),
    );
  });

  it("reads Yoopta's Tabs, each panel matched to its heading by referenceId", () => {
    const { doc: converted } = yooptaToDoc(
      yoopta([
        {
          type: 'Tabs',
          value: [
            el('tabs-container', [
              el('tabs-list', [
                { ...el('tabs-item-heading', [text('Một')]), id: 'h1' },
                { ...el('tabs-item-heading', [text('Hai')]), id: 'h2' },
              ]),
              el('tabs-item-content', [text('nội dung hai')], { referenceId: 'h2' }),
              el('tabs-item-content', [text('nội dung một')], { referenceId: 'h1' }),
            ]),
          ],
        },
      ]),
    );

    expect(converted.content).toEqual([
      {
        type: 'tabs',
        content: [tab('Một', p(t('nội dung một'))), tab('Hai', p(t('nội dung hai')))],
      },
    ]);
  });

  it('gives a heading without its panel the first one nobody claimed, and loses no panel', () => {
    const { doc: converted, report } = yooptaToDoc(
      yoopta([
        {
          type: 'Tabs',
          value: [
            el('tabs-container', [
              el('tabs-list', [
                { ...el('tabs-item-heading', [text('Một')]), id: 'a' },
                { ...el('tabs-item-heading', [text('Hai')]), id: 'b' },
                { ...el('tabs-item-heading', [text('Ba')]), id: 'c' },
              ]),
              el('tabs-item-content', [text('hai')], { referenceId: 'b' }),
              el('tabs-item-content', [text('lạc một')], { referenceId: 'x' }),
              el('tabs-item-content', [text('một')], { referenceId: 'a' }),
              el('tabs-item-content', [text('lạc hai')], { referenceId: 'y' }),
            ]),
          ],
        },
      ]),
    );

    expect(converted.content).toEqual([
      {
        type: 'tabs',
        content: [
          tab('Một', p(t('một'))),
          tab('Hai', p(t('hai'))),
          tab('Ba', p(t('lạc một'))),
          { type: 'tab', content: [{ type: 'tabTitle' }, p(t('lạc hai'))] },
        ],
      },
    ]);
    expect(report.degraded['block:Tabs-panel-without-heading']).toBe(1);
  });

  it('gives two headings that share an id a panel each', () => {
    const { doc: converted } = yooptaToDoc(
      yoopta([
        {
          type: 'Tabs',
          value: [
            el('tabs-container', [
              el('tabs-list', [
                { ...el('tabs-item-heading', [text('A')]), id: 'a' },
                { ...el('tabs-item-heading', [text('A (copy)')]), id: 'a' },
              ]),
              el('tabs-item-content', [text('pA')], { referenceId: 'a' }),
              el('tabs-item-content', [text('pCopy')], { referenceId: 'a' }),
            ]),
          ],
        },
      ]),
    );

    expect(converted.content).toEqual([
      { type: 'tabs', content: [tab('A', p(t('pA'))), tab('A (copy)', p(t('pCopy')))] },
    ]);
  });

  it("reads Yoopta's CodeGroup as tabs of code, in both shapes Yoopta stored", () => {
    const { doc: converted } = yooptaToDoc(
      yoopta([
        {
          type: 'CodeGroup',
          value: [
            el('code-group-container', [
              el('code-group-list', [
                { ...el('code-group-item-heading', [text('index.ts')]), id: 'a' },
                { ...el('code-group-item-heading', [text('New Tab')]), id: 'b' },
              ]),
              el('code-group-content', [text('let x = 1;')], {
                referenceId: 'a',
                language: 'typescript',
              }),
              // A tab added in Yoopta's editor nests a code element.
              el('code-group-content', [el('code', [text('print(1)')], { language: 'python' })], {
                referenceId: 'b',
              }),
            ]),
          ],
        },
      ]),
    );

    expect(canonical(converted)).toEqual(
      canonical(
        doc({
          type: 'tabs',
          content: [
            tab('index.ts', code('let x = 1;', 'typescript')),
            tab('New Tab', code('print(1)', 'python')),
          ],
        }),
      ),
    );
  });

  it('writes a code group back as Yoopta’s CodeGroup, and reads it back unchanged', () => {
    const value = docToYoopta(group);
    const [block] = Object.values(value);

    expect(block?.type).toBe('CodeGroup');
    expect(canonical(yooptaToDoc(value).doc)).toEqual(canonical(group));
  });

  it("writes other tabs as Yoopta's Tabs, whose panels hold text: a line per block", () => {
    const value = docToYoopta(tabs);
    const [block] = Object.values(value);

    expect(block?.type).toBe('Tabs');
    // The list's text stays, as a line; the image, which a Yoopta panel cannot
    // hold, follows the tabs.
    expect(canonical(yooptaToDoc(value).doc)).toEqual(
      canonical(
        doc(
          {
            type: 'tabs',
            content: [
              tab('Tóm tắt', p(t('Một'), { type: 'hardBreak' }, t('Hai'))),
              tab('Ảnh', p()),
            ],
          },
          image('https://cdn.zira.app/a.png'),
        ),
      ),
    );
  });

  it('reads as its titles and its lines', () => {
    expect(docToText(tabs)).toBe('Tóm tắt\nMột\nHai\nẢnh');
  });
});

describe('a title next to its body', () => {
  const bold = (value: string): JSONContent => ({
    type: 'text',
    text: value,
    marks: [{ type: 'bold' }],
  });
  const mention: JSONContent = { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } };
  // The body's first line holds marks and a mention a plain-text title cannot.
  const body = [p(bold('bold'), t(' x '), mention), p(t('y'))];
  const cases: [string, JSONContent][] = [
    [
      'a tab',
      {
        type: 'tabs',
        content: [{ type: 'tab', content: [{ type: 'tabTitle', content: [t('Tab')] }, ...body] }],
      },
    ],
    [
      'a step',
      {
        type: 'steps',
        content: [{ type: 'step', content: [{ type: 'stepTitle', content: [t('Tab')] }, ...body] }],
      },
    ],
  ];

  /** Runs `command` with the caret at `pos` (an offset into the title "Tab", or past it). */
  function after(block: JSONContent, pos: number, command: typeof joinBackward) {
    const start = getEditorSchema().nodeFromJSON(doc(block));
    let state = EditorState.create({ doc: start, selection: TextSelection.create(start, pos) });
    command(state, (tr) => {
      state = state.apply(tr);
    });
    return { start, end: state.doc };
  }

  // tabs/steps 0, tab/step 1, title 2, its text 3-6; the body's first line opens at 7, its text at 8.
  it.each(cases)(
    'stays apart from the body of %s on Backspace at the body start',
    (_label, block) => {
      const { start, end } = after(block, 8, joinBackward);
      expect(end.eq(start)).toBe(true);
    },
  );

  it.each(cases)('stays apart from the body of %s on Delete at the title end', (_label, block) => {
    const { start, end } = after(block, 6, joinForward);
    expect(end.eq(start)).toBe(true);
  });
});

describe('steps', () => {
  const step = (title: JSONContent[], ...body: JSONContent[]): JSONContent => ({
    type: 'step',
    content: [{ type: 'stepTitle', ...(title.length > 0 ? { content: title } : {}) }, ...body],
  });
  const mention = { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } };
  const steps = doc({
    type: 'steps',
    content: [
      step(
        [t('Cài '), { type: 'text', text: 'đặt', marks: [{ type: 'italic' }] }],
        p(t('Chạy lệnh')),
      ),
      step([t('Báo '), mention], p(t('Xong')), image('https://cdn.zira.app/a.png')),
    ],
  });

  it('holds steps of a title (marks and mentions allowed) over blocks, and needs schema 2', () => {
    expect(toValidDoc(steps).repaired).toBe(false);
    expect(requiredSchema(steps)).toBe(2);
  });

  it('round-trips through its HTML, an ordered list to a schema-1 reader', () => {
    const html = docToHtml(steps);

    expect(html).toContain('<ol data-type="steps"><li data-type="step"><p data-type="step-title">');
    expect(canonical(htmlToDoc(html))).toEqual(canonical(steps));
  });

  it('lowers to an ordered list, each title in bold, for schema 1', () => {
    const lowered = lowerDoc(steps, 1);

    expect(lowered).toEqual(
      canonical(
        doc({
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [
                p(
                  { type: 'text', text: 'Cài ', marks: [{ type: 'bold' }] },
                  { type: 'text', text: 'đặt', marks: [{ type: 'italic' }, { type: 'bold' }] },
                ),
                p(t('Chạy lệnh')),
              ],
            },
            {
              type: 'listItem',
              content: [
                p({ type: 'text', text: 'Báo ', marks: [{ type: 'bold' }] }, mention),
                p(t('Xong')),
                image('https://cdn.zira.app/a.png'),
              ],
            },
          ],
        }),
      ),
    );
    expect(requiredSchema(lowered)).toBe(1);
  });

  it("writes Yoopta's Steps for old clients, a body's text as lines, and reads it back", () => {
    const value = docToYoopta(steps);
    const [block] = Object.values(value);

    expect(block?.type).toBe('Steps');
    // Yoopta's step bodies hold text: the image follows the steps.
    expect(canonical(yooptaToDoc(value).doc)).toEqual(
      canonical(
        doc(
          {
            type: 'steps',
            content: [
              step(
                [t('Cài '), { type: 'text', text: 'đặt', marks: [{ type: 'italic' }] }],
                p(t('Chạy lệnh')),
              ),
              step([t('Báo '), mention], p(t('Xong'))),
            ],
          },
          image('https://cdn.zira.app/a.png'),
        ),
      ),
    );
  });

  it('reads as its titles and its lines', () => {
    expect(docToText(steps)).toBe('Cài đặt\nChạy lệnh\nBáo @An\nXong');
  });
});

describe('table of contents', () => {
  const toc = (attrs: Record<string, unknown> = {}): JSONContent => ({
    type: 'tableOfContents',
    attrs,
  });
  const withToc = doc(toc({ depth: 2, title: 'Mục lục', numbered: true }), {
    type: 'heading',
    attrs: { level: 1 },
    content: [t('Một')],
  });

  it('stores only how it lists the headings, never the entries, and needs schema 2', () => {
    expect(toValidDoc(withToc).repaired).toBe(false);
    expect(requiredSchema(withToc)).toBe(2);
    expect(docToText(withToc)).toBe('Một');
  });

  it('round-trips through its HTML, an empty element to a schema-1 reader', () => {
    const html = docToHtml(withToc);

    // Closed, not `<nav/>`: HTML would read that as an opening tag and put the
    // heading after it inside, where the atom's parse rule drops it.
    expect(html).toContain(
      '<div data-type="table-of-contents" data-depth="2" data-title="Mục lục" data-numbered="true"></div><h1>',
    );
    expect(canonical(htmlToDoc(html))).toEqual(canonical(withToc));
  });

  it("reads the nav Yoopta's HTML export wrote", () => {
    const yoopta =
      '<nav class="yoopta-table-of-contents" data-type="table-of-contents" data-depth="2" data-show-numbers="true"></nav><h1>Một</h1>';

    expect(canonical(htmlToDoc(yoopta))).toEqual(
      canonical(
        doc(toc({ depth: 2, numbered: true }), {
          type: 'heading',
          attrs: { level: 1 },
          content: [t('Một')],
        }),
      ),
    );
  });

  it('keeps a depth of 1 to 3, all three otherwise', () => {
    const html = (depth: string) =>
      `<div data-zdoc-schema="2"><div data-type="table-of-contents" data-depth="${depth}"></div></div>`;
    expect(htmlToDoc(html('1')).content?.[0]?.attrs?.['depth']).toBe(1);
    expect(htmlToDoc(html('9')).content?.[0]?.attrs?.['depth']).toBe(3);
    expect(htmlToDoc(html('x')).content?.[0]?.attrs?.['depth']).toBe(3);
  });

  it('goes for schema 1: the headings it listed are all still there, its title in bold', () => {
    expect(lowerDoc(withToc, 1)).toEqual(
      canonical(
        doc(p({ type: 'text', text: 'Mục lục', marks: [{ type: 'bold' }] }), {
          type: 'heading',
          attrs: { level: 1 },
          content: [t('Một')],
        }),
      ),
    );
  });

  it('goes without a trace when nobody gave it a title', () => {
    const untitled = doc(toc({ title: '  ' }), {
      type: 'heading',
      attrs: { level: 1 },
      content: [t('Một')],
    });

    expect(lowerDoc(untitled, 1)).toEqual(
      canonical(doc({ type: 'heading', attrs: { level: 1 }, content: [t('Một')] })),
    );
  });

  it("reads Yoopta's, leaving Yoopta's English default title to the reader", () => {
    const read = (props: Record<string, unknown>) =>
      yooptaToDoc(
        yoopta([{ type: 'TableOfContents', value: [el('table-of-contents', [text('')], props)] }]),
      ).doc.content?.[0];

    expect(
      read({ depth: 3, title: 'Table of Contents', showNumbers: true, collapsible: true }),
    ).toEqual(toc({ depth: 3, numbered: true, collapsible: true }));
    expect(read({ depth: 1, title: 'Nội dung' })).toEqual(toc({ depth: 1, title: 'Nội dung' }));
  });

  it("writes Yoopta's for old clients, and reads it back unchanged", () => {
    const value = docToYoopta(withToc);
    const [block] = Object.values(value);

    expect(block?.type).toBe('TableOfContents');
    expect(block?.value[0]?.['props']).toEqual({
      depth: 2,
      title: 'Mục lục',
      headingTypes: ['HeadingOne', 'HeadingTwo'],
      showNumbers: true,
      collapsible: false,
      nodeType: 'void',
    });
    expect(canonical(yooptaToDoc(value).doc)).toEqual(canonical(withToc));
  });
});

describe('media alignment, image corners and video playback (schema 2)', () => {
  const A = 'https://cdn.zira.app/a.png';
  const V = 'https://cdn.zira.app/v.mp4';
  const media = doc(
    { type: 'image', attrs: { src: A, align: 'center', radius: 16 } },
    {
      type: 'video',
      attrs: {
        src: V,
        align: 'right',
        fit: 'cover',
        controls: false,
        loop: true,
        muted: true,
        autoplay: true,
      },
    },
    {
      type: 'embed',
      attrs: {
        provider: 'youtube',
        providerId: 'dQw4w9WgXcQ',
        url: 'https://youtu.be/dQw4w9WgXcQ',
        align: 'center',
      },
    },
  );

  it('needs schema 2 only when one is set, and round-trips through HTML', () => {
    expect(requiredSchema(media)).toBe(2);
    expect(requiredSchema(doc(image(A)))).toBe(1);
    expect(canonical(htmlToDoc(docToHtml(media)))).toEqual(canonical(media));
  });

  it('reads pasted media as schema 1: only its own markers set these', () => {
    const pasted = htmlToDoc(
      `<p>x</p><img src="${A}" align="left"><video src="${V}" controls="true"></video>`,
    );

    expect(requiredSchema(pasted)).toBe(1);
  });

  it('never stores left, the default: an image aligned left stays schema 1', () => {
    expect(
      requiredSchema(
        yooptaToDoc(
          yoopta([
            { type: 'Image', value: [el('image', [text('')], { src: A, alignment: 'left' })] },
          ]),
        ).doc,
      ),
    ).toBe(1);
  });

  it("reads Yoopta's settings, and writes them back for old clients", () => {
    const { doc: read } = yooptaToDoc(
      yoopta([
        {
          type: 'Video',
          value: [
            el('video', [text('')], {
              src: V,
              alignment: 'right',
              settings: { controls: false, loop: true, muted: true, autoPlay: true },
              fit: 'cover',
            }),
          ],
        },
        { type: 'Image', value: [el('image', [text('')], { src: A, borderRadius: 16 })] },
      ]),
    );

    expect(read.content).toEqual([
      {
        type: 'video',
        attrs: {
          src: V,
          align: 'right',
          fit: 'cover',
          controls: false,
          loop: true,
          muted: true,
          autoplay: true,
        },
      },
      { type: 'image', attrs: { src: A, radius: 16 } },
    ]);
    expect(canonical(yooptaToDoc(docToYoopta(media)).doc)).toEqual(canonical(media));
  });

  it('lowers to schema 1 by leaving them out', () => {
    expect(lowerDoc(media, 1)).toEqual(
      canonical(
        doc(
          { type: 'image', attrs: { src: A } },
          { type: 'video', attrs: { src: V } },
          {
            type: 'embed',
            attrs: {
              provider: 'youtube',
              providerId: 'dQw4w9WgXcQ',
              url: 'https://youtu.be/dQw4w9WgXcQ',
            },
          },
        ),
      ),
    );
  });
});

describe('table borders, density, cell colours and vertical alignment (schema 2)', () => {
  const cell = (
    text: string,
    attrs: Record<string, unknown> = {},
    type = 'tableCell',
  ): JSONContent => ({
    type,
    attrs,
    content: [p(t(text))],
  });
  const row = (...cells: JSONContent[]): JSONContent => ({ type: 'tableRow', content: cells });
  const styled = doc({
    type: 'table',
    attrs: { borderless: true, compact: true },
    content: [
      row(
        cell('A', { background: 'blue', color: 'red' }, 'tableHeader'),
        cell('B', { verticalAlign: 'middle' }, 'tableHeader'),
      ),
      row(cell('c', { align: 'center' }), cell('d')),
    ],
  });

  it('needs schema 2 only when one is set, and round-trips through HTML', () => {
    expect(requiredSchema(styled)).toBe(2);
    // Cell alignment and widths were schema 1 already.
    expect(
      requiredSchema(
        doc({ type: 'table', content: [row(cell('a', { align: 'right', colwidth: [120] }))] }),
      ),
    ).toBe(1);
    expect(canonical(htmlToDoc(docToHtml(styled)))).toEqual(canonical(styled));
  });

  it('lowers to schema 1 by leaving them out, cell alignment kept', () => {
    const lowered = lowerDoc(styled, 1);

    expect(requiredSchema(lowered)).toBe(1);
    expect(lowered).toEqual(
      canonical(
        doc({
          type: 'table',
          content: [
            row(cell('A', {}, 'tableHeader'), cell('B', {}, 'tableHeader')),
            row(cell('c', { align: 'center' }), cell('d')),
          ],
        }),
      ),
    );
  });

  it("reads Yoopta's cell colours as palette tokens, and its table options", () => {
    const { doc: read } = yooptaToDoc(
      yoopta([
        {
          type: 'Table',
          value: [
            el(
              'table',
              [
                el('table-row', [
                  el('table-data-cell', [text('a')], {
                    backgroundColor: 'hsl(210 70% 95%)',
                    color: 'hsl(0 70% 50%)',
                    verticalAlign: 'bottom',
                  }),
                  el('table-data-cell', [text('b')], {
                    backgroundColor: 'transparent',
                    color: 'inherit',
                  }),
                ]),
              ],
              { bordered: false, compact: true },
            ),
          ],
        },
      ]),
    );

    expect(read.content?.[0]?.attrs).toEqual({ borderless: true, compact: true });
    expect(read.content?.[0]?.content?.[0]?.content?.map((item) => item.attrs ?? {})).toEqual([
      { background: 'blue', color: 'red', verticalAlign: 'bottom' },
      {},
    ]);
  });

  it('writes them back for old clients, and reads them back unchanged', () => {
    expect(canonical(yooptaToDoc(docToYoopta(styled)).doc)).toEqual(canonical(styled));
  });
});

describe('tables written back for old clients', () => {
  const td = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({
    type: 'tableCell',
    attrs,
    content: [p(t(text))],
  });

  it('gives Yoopta a width per column, never 0', () => {
    const value = docToYoopta(
      doc({
        type: 'table',
        content: [
          { type: 'tableRow', content: [td('ab', { colspan: 2, colwidth: [120, 0] }), td('c')] },
          { type: 'tableRow', content: [td('d'), td('e'), td('f')] },
        ],
      }),
    );
    const table = Object.values(value)[0]?.value[0] as { props: { columnWidths: number[] } };

    // Three columns; the ones without a width get Yoopta's default.
    expect(table.props.columnWidths).toEqual([120, 200, 200]);
  });

  it('folds away a row that merges left without a cell of its own', () => {
    // Merge right, then down, in a 2 × 2: one cell spans both rows, the second is empty.
    const merged = doc({
      type: 'table',
      content: [
        { type: 'tableRow', content: [td('abcd', { colspan: 2, rowspan: 2 })] },
        { type: 'tableRow', content: [] },
        { type: 'tableRow', content: [td('e'), td('f')] },
      ],
    });
    const table = Object.values(docToYoopta(merged))[0]?.value[0] as {
      children: { children: { props?: { rowSpan?: number; colSpan?: number } }[] }[];
    };

    expect(table.children.map((rowElement) => rowElement.children.length)).toEqual([1, 2]);
    expect(table.children[0]?.children[0]?.props).toEqual({ colSpan: 2 });
  });
});

describe('the palette', () => {
  it("maps Yoopta's presets, hex, rgb() and hsl() colours to the nearest token", async () => {
    const { paletteToken } = await import('../src/index.js');

    expect(
      ['hsl(var(--muted))', 'hsl(var(--muted-foreground))', '#eeeeee'].map(paletteToken),
    ).toEqual(['gray', 'gray', 'gray']);
    expect(
      [
        'hsl(0 70% 95%)',
        'hsl(30 70% 95%)',
        'hsl(60 70% 40%)',
        'hsl(120 70% 40%)',
        'hsl(210 70% 50%)',
        'hsl(270 70% 50%)',
      ].map(paletteToken),
    ).toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'purple']);
    expect(
      ['#8b4513', 'rgb(255, 105, 180)', 'blue', 'transparent', 'inherit', 'url(x)', 42].map(
        paletteToken,
      ),
    ).toEqual(['brown', 'pink', 'blue', null, null, null, null]);
  });

  it("reads its own values and Yoopta's presets as their token, whatever the hue says", async () => {
    const { PALETTE, PALETTE_COLORS, paletteToken } = await import('../src/index.js');
    const { YOOPTA_CELL_COLORS } = await import('../src/schema/palette.js');

    for (const token of PALETTE) {
      expect(paletteToken(PALETTE_COLORS[token].text)).toBe(token);
      expect(paletteToken(PALETTE_COLORS[token].highlight)).toBe(token);
      expect(paletteToken(YOOPTA_CELL_COLORS.background[token])).toBe(token);
      expect(paletteToken(YOOPTA_CELL_COLORS.text[token])).toBe(token);
    }
    // Spelled another way, still the same value.
    for (const brown of [
      ' HSL(30  40%  90%) ',
      'hsl(30, 40%, 90%)',
      'hsl(30deg 40% 90%)',
      'rgb(240, 230, 219)',
      '#f3e8dc',
      'rgb(243, 232, 220)',
    ]) {
      expect([brown, paletteToken(brown)]).toEqual([brown, 'brown']);
    }
  });

  it('keeps every cell colour through Yoopta and back', async () => {
    const { PALETTE } = await import('../src/index.js');

    for (const token of PALETTE) {
      const coloured = doc({
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                attrs: { background: token, color: token },
                content: [p(t('x'))],
              },
            ],
          },
        ],
      });
      expect(canonical(yooptaToDoc(docToYoopta(coloured)).doc)).toEqual(canonical(coloured));
    }
  });
});

describe('colour marks in HTML', () => {
  const colourOf = (html: string, mark: string) => {
    const node = htmlToDoc(html).content?.[0]?.content?.[0];
    return node?.marks?.find((candidate) => candidate.type === mark)?.attrs?.['color'] ?? null;
  };

  it('reads a token, or a pasted colour, as the palette value of its nearest token', () => {
    expect(
      colourOf('<p><span data-palette="blue" data-color="#2563EB">x</span></p>', 'textStyle'),
    ).toBe('#2563EB');
    expect(colourOf('<p><span data-palette="red">x</span></p>', 'textStyle')).toBe('#DC2626');
    expect(colourOf('<p><span data-color="blue">x</span></p>', 'textStyle')).toBe('#2563EB');
    expect(colourOf('<p><span style="color: rgb(255, 0, 0)">x</span></p>', 'textStyle')).toBe(
      '#DC2626',
    );
    expect(colourOf('<p><mark data-color="yellow">x</mark></p>', 'highlight')).toBe('#FEF9C3');
    expect(colourOf('<p><mark style="background-color: #ffff00">x</mark></p>', 'highlight')).toBe(
      '#FEF9C3',
    );
    expect(colourOf('<p><span style="color: inherit">x</span></p>', 'textStyle')).toBeNull();
  });

  it("keeps the palette's own values through HTML exactly", async () => {
    const { PALETTE_COLORS } = await import('../src/index.js');
    for (const token of PALETTE) {
      const coloured = doc(
        p({
          type: 'text',
          text: token,
          marks: [
            { type: 'highlight', attrs: { color: PALETTE_COLORS[token].highlight } },
            { type: 'textStyle', attrs: { color: PALETTE_COLORS[token].text } },
          ],
        }),
      );
      expect(canonical(htmlToDoc(docToHtml(coloured)))).toEqual(canonical(coloured));
    }
  });
});

describe('divider styles (schema 2)', () => {
  const styled = doc({ type: 'horizontalRule', attrs: { variant: 'dashed', color: 'blue' } });

  it('needs schema 2 only when styled, and round-trips through HTML', () => {
    expect(requiredSchema(styled)).toBe(2);
    expect(requiredSchema(doc({ type: 'horizontalRule' }))).toBe(1);
    expect(docToHtml(styled)).toContain('<hr data-variant="dashed" data-color="blue"/>');
    expect(canonical(htmlToDoc(docToHtml(styled)))).toEqual(canonical(styled));
    expect(requiredSchema(lowerDoc(styled, 1))).toBe(1);
  });

  it("reads Yoopta's divider, its defaults as a plain one, and writes it back", () => {
    const read = (props: Record<string, unknown>) =>
      yooptaToDoc(yoopta([{ type: 'Divider', value: [el('divider', [text('')], props)] }])).doc
        .content?.[0];

    expect(read({ theme: 'solid', color: '#EFEFEE' })).toEqual({ type: 'horizontalRule' });
    expect(read({ theme: 'dotted', color: '#ef4444' })).toEqual({
      type: 'horizontalRule',
      attrs: { variant: 'dotted', color: 'red' },
    });
    expect(canonical(yooptaToDoc(docToYoopta(styled)).doc)).toEqual(canonical(styled));
  });

  it('keeps every palette colour through Yoopta and back', () => {
    for (const color of PALETTE) {
      const coloured = doc({ type: 'horizontalRule', attrs: { color } });
      expect(canonical(yooptaToDoc(docToYoopta(coloured)).doc)).toEqual(canonical(coloured));
    }
  });

  it("reads Yoopta's exported divider HTML", () => {
    expect(
      htmlToDoc(
        '<hr data-meta-theme="gradient" data-meta-color="#EF4444">' +
          '<hr data-meta-theme="solid" data-meta-color="#EFEFEE">',
      ).content,
    ).toEqual([
      { type: 'horizontalRule', attrs: { variant: 'gradient', color: 'red' } },
      { type: 'horizontalRule', attrs: { variant: null, color: null } },
    ]);
  });
});

// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import {
  docMentionIds,
  docToText,
  docToYoopta,
  getEditorSchema,
  toValidDoc,
  yooptaToDoc,
} from '../src/index.js';
import { el, mention, plainTextOf, RICH, text, yoopta, type BlockSpec } from './fixtures.js';

/** The schema's canonical JSON: every attribute present, marks in order. */
const canonical = (doc: JSONContent) => getEditorSchema().nodeFromJSON(doc).toJSON();

const paragraph = (content: JSONContent[]): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content }],
});

describe('docToYoopta', () => {
  it('gives back the same document when converted again', () => {
    const { doc } = yooptaToDoc(yoopta(RICH));
    expect(canonical(yooptaToDoc(docToYoopta(doc)).doc)).toEqual(canonical(doc));
  });

  it("writes a colour for old clients only as the palette's own value, or not at all", () => {
    const coloured = (text: string, color: string, background: string): JSONContent => ({
      type: 'text',
      text,
      marks: [
        { type: 'textStyle', attrs: { color } },
        { type: 'highlight', attrs: { color: background } },
      ],
    });
    const value = docToYoopta(
      paragraph([
        coloured('a', '#ff0000', 'rgb(255, 255, 0)'),
        coloured('b', 'red" onmouseover="alert(1)', 'url(x)'),
      ]),
    );
    const leaves = Object.values(value)[0]?.value[0]?.['children'] as Record<string, unknown>[];

    expect(leaves[0]?.['highlight']).toEqual({ color: '#DC2626', backgroundColor: '#FEF9C3' });
    // Old clients write these into a style attribute: what is not a colour goes.
    expect(leaves[1]?.['highlight']).toBeUndefined();
    expect(JSON.stringify(value)).not.toContain('onmouseover');
  });

  it('keeps Slate inline rules: text leaves around links and mentions', () => {
    const value = docToYoopta(
      paragraph([
        { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } },
        {
          type: 'text',
          text: 'xem',
          marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://a.example' } }],
        },
        { type: 'hardBreak' },
        {
          type: 'text',
          text: 'tô',
          marks: [
            { type: 'textStyle', attrs: { color: '#ff0000' } },
            { type: 'highlight', attrs: { color: '#ffff00' } },
          ],
        },
      ]),
      { idPrefix: 'z' },
    );
    expect(value).toEqual({
      zb0: {
        id: 'zb0',
        type: 'Paragraph',
        meta: { order: 0, depth: 0 },
        value: [
          {
            id: 'ze3',
            type: 'paragraph',
            children: [
              { text: '' },
              {
                id: 'ze1',
                type: 'mention',
                children: [{ text: '' }],
                props: { id: 'u-1', name: 'An', type: 'user', avatar: '', nodeType: 'inlineVoid' },
              },
              { text: '' },
              {
                id: 'ze2',
                type: 'link',
                children: [{ text: 'xem', bold: true }],
                props: {
                  url: 'https://a.example',
                  target: '_blank',
                  rel: 'noopener noreferrer nofollow',
                },
              },
              { text: '\n' },
              // Only the palette's own value of each colour's token goes to old clients.
              { text: 'tô', highlight: { color: '#DC2626', backgroundColor: '#FEF9C3' } },
            ],
          },
        ],
      },
    });
  });

  it('keeps a link title, and splits links that differ only in it', () => {
    const linked = (text: string, title?: string): JSONContent => ({
      type: 'text',
      text,
      marks: [{ type: 'link', attrs: { href: 'https://a.example', ...(title ? { title } : {}) } }],
    });
    const value = docToYoopta(paragraph([linked('một ', 'Trang A'), linked('hai')]));
    const links = Object.values(value)[0]?.value[0]?.['children'] as Record<string, unknown>[];

    expect(links.filter((child) => child['type'] === 'link').map((link) => link['props'])).toEqual([
      {
        url: 'https://a.example',
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
        title: 'Trang A',
      },
      { url: 'https://a.example', target: '_blank', rel: 'noopener noreferrer nofollow' },
    ]);
    expect(canonical(yooptaToDoc(value).doc)).toEqual(
      canonical(paragraph([linked('một ', 'Trang A'), linked('hai')])),
    );
  });

  it('lowers a link stored as written to where linkHref points it; one it refuses keeps its text', () => {
    // As 0.3.0 stored them: a bare host and an email address, and a scheme no link may have.
    const linked = (text: string, href: string): JSONContent => ({
      type: 'text',
      text,
      marks: [{ type: 'link', attrs: { href } }],
    });
    const space: JSONContent = { type: 'text', text: ' ' };
    const value = docToYoopta(
      paragraph([
        linked('web', 'zira.app/ghi-chú'),
        space,
        linked('thư', 'an@zira.app'),
        space,
        linked('ftp', 'ftp://zira.app/f'),
      ]),
    );
    const children = Object.values(value)[0]?.value[0]?.['children'] as Record<string, unknown>[];

    expect(
      children
        .filter((child) => child['type'] === 'link')
        .map((link) => (link['props'] as Record<string, unknown>)['url']),
    ).toEqual(['https://zira.app/ghi-chú', 'mailto:an@zira.app']);
    expect(JSON.stringify(value)).not.toContain('ftp:');
    expect(children.slice(-2)).toEqual([{ text: ' ' }, { text: 'ftp' }]);
  });

  it('checks every link and media source, as old clients render them as they are', () => {
    const value = docToYoopta({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'bấm',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
        { type: 'image', attrs: { src: 'javascript:alert(1)' } },
        { type: 'file', attrs: { src: 'data:text/html,<b>x</b>', name: 'x' } },
        { type: 'video', attrs: { src: 'https://cdn.zira.app/v.mp4', poster: 'javascript:x' } },
        {
          type: 'embed',
          attrs: {
            provider: 'youtube',
            providerId: 'dQw4w9WgXcQ',
            url: 'https://youtu.be/dQw4w9WgXcQ',
          },
        },
        {
          type: 'embed',
          attrs: { provider: 'myspace', providerId: 'x1', url: 'https://myspace.com/x1' },
        },
        { type: 'embed', attrs: { provider: 'evil', providerId: 'x', url: 'javascript:alert(1)' } },
      ],
    });
    const blocks = Object.values(value);

    expect(blocks.map((block) => block.type)).toEqual(['Paragraph', 'Video', 'Embed', 'Paragraph']);
    expect(JSON.stringify(value)).not.toMatch(/javascript:|data:/);
    // The unsafe link keeps its text; the video loses only its poster.
    expect(blocks[0]?.value[0]?.['children']).toEqual([{ text: 'bấm' }]);
    expect(blocks[1]?.value[0]?.['props']).toEqual({
      src: 'https://cdn.zira.app/v.mp4',
      settings: { controls: true, loop: false, muted: false, autoPlay: false },
    });
    // Yoopta frames embedUrl as it is: it comes from the allowlist only.
    expect(blocks[2]?.value[0]?.['props']).toEqual({
      provider: {
        type: 'youtube',
        id: 'dQw4w9WgXcQ',
        url: 'https://youtu.be/dQw4w9WgXcQ',
        embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
      },
    });
    // A player outside the allowlist becomes a link to it.
    expect(JSON.stringify(blocks[3])).toContain('"url":"https://myspace.com/x1"');
  });

  it('checks every prop written for old clients, which interpolate them into HTML', () => {
    const crafted = '" onerror="alert(1)"><script>';
    const value = docToYoopta({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: `https://cdn.zira.app/a.png${crafted}`,
            alt: `ảnh${crafted}`,
            fit: `contain;${crafted}`,
            width: `640${crafted}`,
            height: 480,
          },
        },
        {
          type: 'file',
          attrs: {
            src: 'https://cdn.zira.app/f.pdf',
            name: `<img src=x>báo cáo`,
            size: 'big',
            format: `pdf${crafted}`,
          },
        },
        {
          type: 'video',
          attrs: {
            src: 'https://cdn.zira.app/v.mp4',
            fit: crafted,
            poster: `https://x/p.png${crafted}`,
          },
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'link',
              marks: [
                {
                  type: 'link',
                  attrs: { href: `https://a.example/${crafted}`, title: `t${crafted}` },
                },
              ],
            },
            {
              type: 'mention',
              attrs: { id: `u-1${crafted}`, label: `An${crafted}`, kind: crafted },
            },
          ],
        },
        {
          type: 'codeBlock',
          attrs: { language: `js${crafted}` },
          content: [{ type: 'text', text: 'x' }],
        },
        { type: 'callout', attrs: { variant: crafted }, content: [{ type: 'paragraph' }] },
        { type: 'tableOfContents', attrs: { title: `<b>Mục lục</b>${crafted}` } },
      ],
    });

    const strings: string[] = [];
    const collect = (json: unknown): void => {
      if (typeof json === 'string') strings.push(json);
      else if (Array.isArray(json)) json.forEach(collect);
      else if (json && typeof json === 'object') Object.values(json).forEach(collect);
    };
    collect(Object.values(value).map((block) => block.value));
    // Text a person typed (the `text` of leaves) is left alone; every prop is checked.
    expect(strings.filter((text) => /["<>]/.test(text))).toEqual([]);

    const props = (index: number) =>
      (Object.values(value)[index]?.value[0] as { props: Record<string, unknown> }).props;
    expect(props(0)).toMatchObject({
      alt: 'ảnh onerror=alert(1)script',
      sizes: { height: 480 },
    });
    expect(props(0)['fit']).toBeUndefined();
    expect(String(props(0)['src'])).toContain(
      '%22%20onerror=%22alert(1)%22%3E%3Cscript%3E'.replace(/%20/g, ' '),
    );
    expect(props(1)).toMatchObject({
      name: 'img src=xbáo cáo',
      format: 'pdf onerror=alert(1)script',
    });
    expect(props(1)['size']).toBeUndefined();
  });

  describe('media inside a block Yoopta holds as text only', () => {
    const t = (text: string): JSONContent => ({ type: 'text', text });
    const p = (text: string): JSONContent => ({ type: 'paragraph', content: [t(text)] });
    const image: JSONContent = { type: 'image', attrs: { src: 'https://cdn.zira.app/a.png' } };
    // No player for it here: a link to it.
    const map: JSONContent = {
      type: 'embed',
      attrs: { provider: 'google-maps', url: 'https://www.google.com/maps/place/Hanoi' },
    };
    const typesOf = (value: ReturnType<typeof docToYoopta>) =>
      Object.values(value)
        .sort((a, b) => a.meta.order - b.meta.order)
        .map((block) => block.type);

    it.each<[string, JSONContent, string]>([
      [
        'a tab panel',
        {
          type: 'tabs',
          content: [
            { type: 'tab', content: [{ type: 'tabTitle', content: [t('A')] }, p('x'), image, map] },
          ],
        },
        'Tabs',
      ],
      [
        'a step body',
        {
          type: 'steps',
          content: [
            { type: 'step', content: [{ type: 'stepTitle', content: [t('A')] }, image, map] },
          ],
        },
        'Steps',
      ],
      [
        'a table cell',
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [{ type: 'tableCell', content: [p('x'), image, map] }] },
          ],
        },
        'Table',
      ],
    ])('keeps the media in %s, as blocks after it', (_label, block, type) => {
      const value = docToYoopta({ type: 'doc', content: [block] });

      expect(typesOf(value)).toEqual([type, 'Image', 'Paragraph']);
      expect(JSON.stringify(value)).toContain('"src":"https://cdn.zira.app/a.png"');
      expect(JSON.stringify(value)).toContain('"url":"https://www.google.com/maps/place/Hanoi"');
    });

    it('keeps an embed with no player in a quote, as a line linking to it', () => {
      const value = docToYoopta({
        type: 'doc',
        content: [{ type: 'blockquote', content: [p('Xem'), map] }],
      });

      expect(typesOf(value)).toEqual(['Blockquote']);
      expect(JSON.stringify(value)).toContain('"url":"https://www.google.com/maps/place/Hanoi"');
    });

    it('gives the media of an unknown block their own block type', () => {
      const value = docToYoopta({
        type: 'doc',
        content: [{ type: 'futureColumns', content: [p('x'), image] }],
      });

      expect(typesOf(value)).toEqual(['Paragraph', 'Image']);
    });
  });

  it("keeps the text of a table cell's lists, a line each", () => {
    const value = docToYoopta({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Việc' }] },
                    {
                      type: 'bulletList',
                      content: ['a', 'b'].map((item) => ({
                        type: 'listItem',
                        content: [{ type: 'paragraph', content: [{ type: 'text', text: item }] }],
                      })),
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const table = Object.values(value)[0]?.value[0] as {
      children: { children: { children: { text?: string }[] }[] }[];
    };

    expect(table.children[0]?.children[0]?.children.map((leaf) => leaf.text).join('')).toBe(
      'Việc\na\nb',
    );
  });

  it('keeps media from a quote or a callout as blocks of their own', () => {
    const value = docToYoopta({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'trích' }] },
            { type: 'image', attrs: { src: 'https://cdn.zira.app/i.png' } },
          ],
        },
      ],
    });

    expect(Object.values(value).map((block) => block.type)).toEqual(['Blockquote', 'Image']);
  });

  it('keeps the text of an inline node it does not know', () => {
    const value = docToYoopta(
      paragraph([
        { type: 'text', text: 'x = ' },
        {
          type: 'inlineMath',
          content: [{ type: 'text', text: 'a+b', marks: [{ type: 'italic' }] }],
        },
      ]),
    );

    expect(Object.values(value)[0]?.value[0]?.['children']).toEqual([
      { text: 'x = ' },
      { text: 'a+b', italic: true },
    ]);
  });

  it('flattens nested lists to depths, with an item’s extra paragraphs as roots', () => {
    const value = docToYoopta({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Một' }] },
                { type: 'paragraph', content: [{ type: 'text', text: 'ghi chú' }] },
                {
                  type: 'taskList',
                  content: [
                    {
                      type: 'taskItem',
                      attrs: { checked: true },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'xong' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(
      Object.values(value).map((block) => [
        block.type,
        block.meta.depth,
        block.value.map((element) => [element['type'], element['props'] ?? null]),
      ]),
    ).toEqual([
      [
        'BulletedList',
        0,
        [
          ['bulleted-list', null],
          ['paragraph', null],
        ],
      ],
      ['TodoList', 1, [['todo-list', { checked: true }]]],
    ]);
  });
});

// --- property: random Yoopta documents survive the trip both ways ------------

/** mulberry32: a small seeded PRNG, so a failing case can be replayed. */
function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = [
  'Tiếng',
  'Việt',
  'có',
  'dấu',
  'đã',
  'xong',
  'họp',
  'nhóm',
  'báo cáo',
  'thứ Sáu',
  '9 giờ',
];

function randomDoc(random: () => number): BlockSpec[] {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const chance = (p: number) => random() < p;
  const words = () =>
    Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(WORDS)).join(' ');
  const inlines = () =>
    Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
      if (chance(0.15))
        return mention(`u-${Math.floor(random() * 5)}`, pick(['An', 'Bình', 'Đức']));
      if (chance(0.1))
        return el('link', [text(words())], {
          url: `https://x.example/${Math.floor(random() * 9)}`,
        });
      const marks: Record<string, unknown> = {};
      if (chance(0.3)) marks['bold'] = true;
      if (chance(0.2)) marks['italic'] = true;
      if (chance(0.1)) marks['underline'] = true;
      if (chance(0.1)) marks['strike'] = true;
      if (chance(0.1)) marks['code'] = true;
      if (chance(0.1)) marks['highlight'] = { backgroundColor: '#FEF9C3', color: '#DC2626' };
      return text(`${words()}${chance(0.1) ? '\n' : ' '}`, marks);
    });

  return Array.from({ length: 1 + Math.floor(random() * 10) }, (): BlockSpec => {
    const kind = pick([
      'Paragraph',
      'HeadingOne',
      'HeadingTwo',
      'HeadingThree',
      'BulletedList',
      'NumberedList',
      'TodoList',
      'Blockquote',
      'Callout',
      'Code',
      'Divider',
      'Image',
      'File',
    ] as const);
    const depth = Math.floor(random() * 3);
    switch (kind) {
      case 'Paragraph':
        return { type: kind, depth: chance(0.3) ? depth : 0, value: [el('paragraph', inlines())] };
      case 'HeadingOne':
        return { type: kind, value: [el('heading-one', inlines())] };
      case 'HeadingTwo':
        return { type: kind, value: [el('heading-two', inlines())] };
      case 'HeadingThree':
        return { type: kind, value: [el('heading-three', inlines())] };
      case 'BulletedList':
        return { type: kind, depth, value: [el('bulleted-list', inlines())] };
      case 'NumberedList':
        return { type: kind, depth, value: [el('numbered-list', inlines())] };
      case 'TodoList':
        return { type: kind, depth, value: [el('todo-list', inlines(), { checked: chance(0.5) })] };
      case 'Blockquote':
        return { type: kind, value: [el('blockquote', inlines())] };
      case 'Callout':
        return {
          type: kind,
          value: [el('callout', inlines(), { theme: pick(['info', 'warning', 'success']) })],
        };
      case 'Code':
        return {
          type: kind,
          value: [el('code', [text(`${words()}\n${words()}`)], { language: 'bash' })],
        };
      case 'Divider':
        return { type: kind, value: [el('divider', [text('')])] };
      case 'Image':
        return {
          type: kind,
          value: [
            el('image', [text('')], {
              src: 'https://cdn.zira.app/i.png',
              sizes: { width: 10, height: 20 },
            }),
          ],
        };
      default:
        return {
          type: kind,
          value: [el('file', [text('')], { src: 'https://cdn.zira.app/f.pdf', name: 'f.pdf' })],
        };
    }
  });
}

describe('property: 300 random Yoopta documents', () => {
  const squash = (value: string) => value.normalize('NFC').replace(/\s+/g, '');

  it('convert to valid documents, lose no text or mention, and convert back stably', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const value = yoopta(randomDoc(prng(seed)));
      const { doc } = yooptaToDoc(value);

      expect(toValidDoc(doc).repaired, `seed ${seed}: valid as produced`).toBe(false);
      expect(squash(docToText(doc)), `seed ${seed}: text`).toBe(squash(plainTextOf(value)));
      const oracleMentions = [
        ...new Set([...JSON.stringify(value).matchAll(/"id":"(u-\d)"/g)].map((m) => m[1])),
      ];
      expect(docMentionIds(doc), `seed ${seed}: mentions`).toEqual(oracleMentions);

      const again = yooptaToDoc(docToYoopta(doc)).doc;
      expect(canonical(again), `seed ${seed}: round trip`).toEqual(canonical(doc));
    }
  });
});

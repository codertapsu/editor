// @vitest-environment node
import { getText, getTextSerializersFromSchema, type JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createEnvelope, docMentionIds, docToHtml, docToText, getEditorSchema } from '../src/index.js';
import { lineText } from '../src/render/text.js';

const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const t = (text: string, marks?: JSONContent['marks']): JSONContent =>
  marks ? { type: 'text', text, marks } : { type: 'text', text };
const chip = (kind: string | null, id: string, label?: string): JSONContent => ({
  type: 'mention',
  attrs: label === undefined ? { id, kind } : { id, label, kind },
});

/** A chip of each kind, then each kind with no label, as one line each. */
const everyKind = doc(
  p(
    t('Ask '),
    chip('user', 'u-1', 'An'),
    t(' about '),
    chip('task', 't-1', 'Fix the build'),
    t(' in '),
    chip('note', 'n-1', 'Minutes'),
    t(' by '),
    chip('date', '2026-12-15', '15 Dec'),
    t(' with '),
    chip('team', 'g-1', 'Design'),
    t(' and '),
    chip(null, 'u-2', 'Bình'),
  ),
  p(
    chip('user', 'u-1', ''),
    t(' '),
    chip('task', 't-1', ''),
    t(' '),
    chip('note', 'n-1'),
    t(' '),
    chip('date', '2026-12-15', ''),
    t(' '),
    chip('team', 'g-1', ''),
    t(' '),
    chip('date', '2026-02-30', ''),
  ),
);

/** everyKind's lines, each a text block read by lineText. */
const everyKindLines = () => {
  const node = getEditorSchema().nodeFromJSON(everyKind);
  const lines: string[] = [];
  node.forEach((block) => lines.push(lineText(block)));
  return lines;
};
const html = (input: JSONContent) => docToHtml(input, { wrap: false });

describe('docToHtml', () => {
  it('marks its output with the schema its content needs', () => {
    expect(docToHtml(doc(p(t('x'))))).toBe('<div data-zdoc-schema="1"><p>x</p></div>');
  });

  it('accepts an envelope as well as a document', () => {
    expect(docToHtml(createEnvelope(doc(p(t('x')))), { wrap: false })).toBe('<p>x</p>');
  });

  it('escapes text, so markup typed into a comment stays text', () => {
    const output = html(doc(p(t('<img src=x onerror=alert(1)> & "quotes"'))));

    expect(output).not.toContain('<img');
    expect(output).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes attribute values', () => {
    const output = html(
      doc(
        p({
          type: 'mention',
          attrs: { id: 'u"><script>', label: 'A" onmouseover="x', kind: 'user' },
        }),
      ),
    );
    const startTag = output.slice(0, output.indexOf('>', output.indexOf('<span')) + 1);

    expect(output).not.toContain('<script');
    expect(startTag).toContain('data-mention-id="u&quot;&gt;&lt;script&gt;"');
    expect(startTag).toContain('data-mention-name="A&quot; onmouseover=&quot;x"');
    // Every value is quoted and escaped, so the tag carries only its own attributes.
    const names = [...startTag.matchAll(/\s([a-z-]+)="[^"]*"/g)].map((match) => match[1]);
    expect(names).toEqual([
      'data-type',
      'data-mention',
      'data-mention-id',
      'data-mention-name',
      'data-mention-type',
      'class',
    ]);
  });

  it('renders mentions in the dialect Yoopta builds can read back', () => {
    expect(
      html(
        doc(
          p(t('hi '), {
            type: 'mention',
            attrs: { id: 'u-1', label: 'Nguyễn Văn A', kind: 'user' },
          }),
        ),
      ),
    ).toBe(
      '<p>hi <span data-type="mention" data-mention="true" data-mention-id="u-1" data-mention-name="Nguyễn Văn A" data-mention-type="user" class="mention">@Nguyễn Văn A</span></p>',
    );
  });

  it('renders links with safe attributes and neutralises unsafe hrefs', () => {
    const safe = html(doc(p(t('site', [{ type: 'link', attrs: { href: 'https://zira.app' } }]))));
    const unsafe = html(doc(p(t('bad', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))));

    expect(safe).toContain('href="https://zira.app"');
    expect(safe).toContain('rel="noopener noreferrer nofollow"');
    expect(unsafe).not.toContain('javascript:');
  });

  it('draws text colour and highlight as palette tokens, never as a style', () => {
    const output = html(
      doc(
        p(
          t('đỏ', [{ type: 'textStyle', attrs: { color: '#DC2626' } }]),
          t('gần đỏ', [{ type: 'textStyle', attrs: { color: '#ff0000' } }]),
          t('vàng', [{ type: 'highlight', attrs: { color: '#FEF9C3' } }]),
          t('không màu', [{ type: 'textStyle', attrs: { color: 'inherit' } }]),
        ),
      ),
    );

    // The token for the reader's class; its palette value in data-color, which
    // an older reader takes as a CSS colour (a light highlight, not "yellow").
    expect(output).toBe(
      '<p><span data-color="#DC2626" data-palette="red">đỏ</span>' +
        '<span data-color="#DC2626" data-palette="red">gần đỏ</span>' +
        '<mark data-color="#FEF9C3" data-palette="yellow">vàng</mark><span>không màu</span></p>',
    );
    expect(output).not.toContain('style=');
  });

  it('frames only allowlisted embeds, rebuilt from provider and id', () => {
    const framed = html(
      doc({
        type: 'embed',
        attrs: {
          provider: 'youtube',
          providerId: 'dQw4w9WgXcQ',
          url: 'https://youtu.be/dQw4w9WgXcQ',
        },
      }),
    );
    expect(framed).toContain('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="YouTube"');
    expect(framed).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(framed).toContain(
      'sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"',
    );
    expect(framed).toContain('allow="autoplay; encrypted-media; picture-in-picture; fullscreen"');

    const linked = html(
      doc({
        type: 'embed',
        attrs: { provider: 'google-maps', url: 'https://www.google.com/maps/place/Hanoi' },
      }),
    );
    expect(linked).not.toContain('<iframe');
    expect(linked).toContain('<a href="https://www.google.com/maps/place/Hanoi"');

    const forged = html(doc({ type: 'embed', attrs: { provider: 'youtube', providerId: 'x" onload="alert(1)' } }));
    expect(forged).not.toContain('<iframe');
  });

  it('never renders an unsafe media source', () => {
    const output = html(
      doc(
        { type: 'image', attrs: { src: 'javascript:alert(1)', alt: 'x' } },
        { type: 'video', attrs: { src: 'blob:https://zira.app/1' } },
      ),
    );

    expect(output).not.toMatch(/javascript:|blob:/);
  });

  it('renders images, files and tables as semantic HTML', () => {
    expect(
      html(
        doc({
          type: 'image',
          attrs: {
            src: 'https://cdn.zira.app/i.png',
            alt: 'chart',
            width: 400,
            height: 300,
            fit: 'cover',
          },
        }),
      ),
    ).toBe(
      '<img src="https://cdn.zira.app/i.png" alt="chart" width="400" height="300" data-fit="cover" loading="lazy" decoding="async"/>',
    );
    expect(
      html(
        doc({
          type: 'file',
          attrs: { src: 'https://cdn.zira.app/f.pdf', name: 'Báo cáo.pdf', size: 2048 },
        }),
      ),
    ).toContain('<a data-type="file" href="https://cdn.zira.app/f.pdf" download="Báo cáo.pdf"');
    expect(
      html(
        doc({
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [p(t('H'))] },
                { type: 'tableCell', content: [p(t('C'))] },
              ],
            },
          ],
        }),
      ),
    ).toContain('<th');
  });

  it('renders indent as a data attribute, not an inline style', () => {
    expect(html(doc({ type: 'paragraph', attrs: { indent: 2 }, content: [t('x')] }))).toBe('<p data-indent="2">x</p>');
  });

  it('repairs invalid input instead of throwing', () => {
    expect(html(doc({ type: 'mystery', content: [t('kept')] }))).toBe('<p>kept</p>');
  });

  it('runs without a DOM', () => {
    expect(typeof document).toBe('undefined');
    expect(getEditorSchema()).toBeDefined();
  });
});

describe('docToText', () => {
  it('writes one line per text block, mentions as @Name, breaks as newlines', () => {
    expect(
      docToText(
        doc(
          { type: 'heading', attrs: { level: 1 }, content: [t('Title')] },
          p(
            t('ping '),
            { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } },
            { type: 'hardBreak' },
            t('next line'),
          ),
          { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('item'))] }] },
          p(),
          { type: 'image', attrs: { src: 'https://cdn.zira.app/i.png' } },
        ),
      ),
    ).toBe('Title\nping @An\nnext line\nitem');
  });

  it('says each chip as chipAsText does: a person with "@", a task or a note by its title, a day by its label', () => {
    expect(docToText(everyKind).split('\n')[0]).toBe(
      'Ask @An about Fix the build in Minutes by 15 Dec with @Design and @Bình',
    );
  });

  it('says a chip with no label by its id, a day with none by the day, and a day that is none not at all', () => {
    expect(docToText(everyKind).split('\n')[1]).toBe('@u-1 t-1 n-1 2026-12-15 @g-1');
  });
});

describe("the schema's text: a plain-text copy, and an editor's getText()", () => {
  it('says each chip as chipAsText does, as docToText reads it', () => {
    const schema = getEditorSchema();
    const textSerializers = getTextSerializersFromSchema(schema);
    const lines: string[] = [];
    schema.nodeFromJSON(everyKind).forEach((block) => lines.push(getText(block, { textSerializers })));

    expect(lines).toEqual([
      'Ask @An about Fix the build in Minutes by 15 Dec with @Design and @Bình',
      // A day that is none says nothing; the space typed before it stays, untrimmed.
      '@u-1 t-1 n-1 2026-12-15 @g-1 ',
    ]);
    expect(lines.map((line) => line.trim())).toEqual(everyKindLines());
  });
});

describe('lineText', () => {
  it('reads each kind of chip as docToText does, a block at a time', () => {
    const [first, second] = everyKindLines();

    expect(first).toBe('Ask @An about Fix the build in Minutes by 15 Dec with @Design and @Bình');
    expect(second).toBe('@u-1 t-1 n-1 2026-12-15 @g-1');
  });
});

describe('docMentionIds', () => {
  it('collects each mentioned id once, first occurrence first', () => {
    const mention = (id: string): JSONContent => ({
      type: 'mention',
      attrs: { id, label: id, kind: 'user' },
    });
    expect(
      docMentionIds(
        doc(p(mention('b'), mention('a')), {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [p(mention('b'), mention('c'))] }],
        }),
      ),
    ).toEqual(['b', 'a', 'c']);
  });

  it('reads the document as it renders: only the people its HTML shows', () => {
    const mention = (id: string, kind = 'user'): JSONContent => ({
      type: 'mention',
      attrs: { id, label: id, kind },
    });
    const input = doc(
      p(mention('shown')),
      // Code holds plain text: the mention is dropped.
      { type: 'codeBlock', content: [mention('in-code')] },
      // An unknown wrapper is unwrapped: its mention stays, and shows.
      { type: 'mystery', content: [p(mention('unwrapped'))] },
      p(mention('page-1', 'page')),
    );
    const shown = [...html(input).matchAll(/data-mention-id="([^"]+)" [^>]*data-mention-type="user"/g)];

    expect(docMentionIds(input)).toEqual(['shown', 'unwrapped']);
    expect(shown.map((match) => match[1])).toEqual(['shown', 'unwrapped']);
  });
});

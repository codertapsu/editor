// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createSchemaExtensions,
  docToHtml,
  getEditorSchema,
  htmlToDoc,
  linkHref,
  safeHref,
} from '../src/index.js';

/** jsdom has no ClipboardEvent; paste only reads its clipboard data. */
function withClipboardEvents(): void {
  const scope = globalThis as { ClipboardEvent?: unknown };
  scope.ClipboardEvent ??= class extends Event {
    public readonly clipboardData = null;
  };
}

describe('linkHref', () => {
  it.each([
    ['https://zira.app/a?b=1#c', 'https://zira.app/a?b=1#c'],
    ['mailto:an@zira.app', 'mailto:an@zira.app'],
    ['tel:+84901234567', 'tel:+84901234567'],
    // Written without a scheme, as autolink and paste find them.
    ['zira.app', 'https://zira.app'],
    ['www.zira.app/ghi-chú', 'https://www.zira.app/ghi-chú'],
    ['zira.app:8443/x', 'https://zira.app:8443/x'],
    ['an@zira.app', 'mailto:an@zira.app'],
  ])('lets a link point at %s', (value, href) => {
    expect(linkHref(value)).toBe(href);
  });

  it.each([
    'ftp://zira.app/file',
    'sms:+84901234567',
    'xmpp:an@zira.app',
    'javascript:alert(1)',
    'data:text/html,hi',
    // A dotted scheme, or a host with no domain: neither a host with a port.
    'com.zira.app:/notes/1',
    'localhost:8080',
    '/notes/1',
    'notes/1',
    '#section',
    '?q=1',
    '',
    'not a link',
  ])('lets no link point at %s', (value) => {
    expect(linkHref(value)).toBeNull();
  });

  // docToYoopta and docToHtml read links through linkHref: an address
  // safeHref accepts must come out exactly as it did.
  it('returns each address safeHref accepts exactly as safeHref returns it', () => {
    const schemes = [
      'https://',
      'http://',
      'HTTPS://',
      'Http://',
      'mailto:',
      'MAILTO:',
      'tel:',
      'Tel:',
    ];
    const rests = [
      'zira.app',
      'zira.app/a?b=1#c',
      'www.zira.app/ghi-chú',
      'zira.app:8443/x',
      'an@zira.app',
      '+84901234567',
      'xn--zira-9ua.vn/%20x',
      '[::1]:8080/x',
      '//zira.app',
      'a b',
      '',
    ];
    const pads = ['', ' ', '\t', '\n ', '  '];
    let accepted = 0;
    for (const scheme of schemes) {
      for (const rest of rests) {
        for (const pad of pads) {
          const value = `${pad}${scheme}${rest}${pad}`;
          const href = safeHref(value);
          if (href === null) continue;
          accepted += 1;
          expect(linkHref(value), JSON.stringify(value)).toBe(href);
        }
      }
    }
    expect(accepted).toBeGreaterThan(200);
  });
});

describe('the link mark', () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  const create = (content = '<p></p>') => {
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content,
    });
    return editor;
  };
  /** Each linked run of text, as "text -> href". */
  const links = (current: Editor): string[] => {
    const found: string[] = [];
    current.state.doc.descendants((node) => {
      const link = node.marks.find((mark) => mark.type.name === 'link');
      if (node.isText && link) found.push(`${node.text} -> ${String(link.attrs['href'])}`);
    });
    return found;
  };

  it('imports only the links safeHref allows from HTML; the rest keep their text', () => {
    const current = create(
      '<p><a href="ftp://zira.app/f">ftp</a> <a href="/notes/1">path</a> <a href="sms:1">sms</a> ' +
        '<a href="https://zira.app">web</a> <a href="mailto:an@zira.app">mail</a></p>',
    );

    expect(links(current)).toEqual(['web -> https://zira.app', 'mail -> mailto:an@zira.app']);
    expect(current.state.doc.textContent).toBe('ftp path sms web mail');
  });

  it('autolinks a bare host as https and an address as mailto, never another scheme', () => {
    const current = create();
    current.commands.insertContent('zira.app ');
    current.commands.insertContent('ftp://zira.app/f ');
    current.commands.insertContent('xmpp:an@zira.app ');
    current.commands.insertContent('an@zira.app ');

    expect(links(current)).toEqual([
      'zira.app -> https://zira.app',
      'an@zira.app -> mailto:an@zira.app',
    ]);
  });

  it('links only allowed addresses in pasted text', () => {
    withClipboardEvents();
    const current = create();
    current.view.pasteText('xem ftp://zira.app/f, sms:12345 và https://zira.app/ghi-chu');

    expect(links(current)).toEqual(['https://zira.app/ghi-chu -> https://zira.app/ghi-chu']);
  });

  it.each([
    ['https://zira.app/ghi-chu', 'https://zira.app/ghi-chu'],
    ['zira.app', 'https://zira.app'],
    ['zira.app:8443/x', 'https://zira.app:8443/x'],
    ['an@zira.app', 'mailto:an@zira.app'],
  ])('links a selection %s is pasted over to %s', (pasted, href) => {
    withClipboardEvents();
    const current = create('<p>chữ</p>');
    current.commands.setTextSelection({ from: 1, to: 4 });
    current.view.pasteText(pasted);

    expect(links(current)).toEqual([`chữ -> ${href}`]);
    expect(current.state.doc.textContent).toBe('chữ');
  });

  it.each(['ftp://zira.app/f', 'file:///etc/hosts'])(
    'pastes %s over a selection as text, linking nothing',
    (pasted) => {
      withClipboardEvents();
      const current = create('<p>chữ</p>');
      current.commands.setTextSelection({ from: 1, to: 4 });
      current.view.pasteText(pasted);

      expect(links(current)).toEqual([]);
      expect(current.state.doc.textContent).toBe(pasted);
    },
  );

  it('refuses to set a link to an address it may not point at', () => {
    const current = create('<p>chữ</p>');
    current.commands.selectAll();

    expect(current.commands.setLink({ href: 'ftp://zira.app/f' })).toBe(false);
    expect(current.commands.setLink({ href: 'https://zira.app' })).toBe(true);
    expect(links(current)).toEqual(['chữ -> https://zira.app']);
  });

  it('stores a link set to a bare host or address as autolink stores it', () => {
    const current = create('<p>trang và thư</p>');

    current.commands.setTextSelection({ from: 1, to: 6 });
    expect(current.commands.setLink({ href: 'zira.app' })).toBe(true);
    current.commands.setTextSelection({ from: 10, to: 13 });
    expect(current.commands.toggleLink({ href: 'an@zira.app' })).toBe(true);
    expect(current.commands.toggleLink({ href: 'ftp://zira.app/f' })).toBe(false);
    expect(links(current)).toEqual(['trang -> https://zira.app', 'thư -> mailto:an@zira.app']);

    // Toggled again with no address, a link comes off.
    current.commands.setTextSelection({ from: 1, to: 6 });
    current.commands.toggleLink();
    expect(links(current)).toEqual(['thư -> mailto:an@zira.app']);
  });
});

// An address as imported HTML may write it, and where a link to it points once stored.
const IMPORTED: [string, string, string | null][] = [
  ['a relative path', '/notes/1', null],
  ['a bare host', 'zira.app', 'https://zira.app'],
  ['a bare email address', 'an@zira.app', 'mailto:an@zira.app'],
  ['a script', 'javascript:alert(1)', null],
  ['an https address', 'https://zira.app/ghi-chu', 'https://zira.app/ghi-chu'],
];

/** Each linked run of text in a document's JSON, as "text -> href". */
function linksIn(json: JSONContent): string[] {
  const found: string[] = [];
  const walk = (node: JSONContent) => {
    const link = node.marks?.find((mark) => mark.type === 'link');
    if (node.type === 'text' && link)
      found.push(`${node.text ?? ''} -> ${String(link.attrs?.['href'])}`);
    node.content?.forEach(walk);
  };
  walk(json);
  return found;
}

describe('a link in imported HTML', () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  const html = (href: string) => `<p>Xem <a href="${href}">trang</a> nhé</p>`;

  it.each(IMPORTED)('to %s, read by htmlToDoc, points where linkHref says', (_, href, stored) => {
    const doc = htmlToDoc(html(href));

    expect(linksIn(doc)).toEqual(stored ? [`trang -> ${stored}`] : []);
    expect(getEditorSchema().nodeFromJSON(doc).textContent).toBe('Xem trang nhé');
  });

  it.each(IMPORTED)('to %s, pasted, points where linkHref says', (_, href, stored) => {
    withClipboardEvents();
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
    });
    editor.view.pasteHTML(html(href));

    expect(linksIn(editor.getJSON())).toEqual(stored ? [`trang -> ${stored}`] : []);
    expect(editor.state.doc.textContent).toBe('Xem trang nhé');
  });

  it("leaves a file's same-origin address, which no link may point at, to the file", () => {
    const doc = htmlToDoc(
      '<a data-type="file" href="/uploads/hop-dong.pdf" data-name="Hợp đồng">Hợp đồng</a>',
    );

    expect(doc.content?.[0]).toMatchObject({
      type: 'file',
      attrs: { src: '/uploads/hop-dong.pdf' },
    });
  });
});

describe('docToHtml', () => {
  it('draws a stored link it may not point at as its text alone', () => {
    const html = docToHtml({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'ftp',
              marks: [{ type: 'link', attrs: { href: 'ftp://zira.app/f' } }],
            },
            { type: 'text', text: ' ' },
            {
              type: 'text',
              text: 'web',
              marks: [{ type: 'link', attrs: { href: 'https://zira.app' } }],
            },
          ],
        },
      ],
    });

    expect(html).toContain('<p>ftp <a ');
    expect(html).not.toContain('ftp://');
    expect(html).not.toContain('href=""');
    expect(html).toContain('href="https://zira.app">web</a>');
  });

  it('draws a link stored as written (0.3.0) where linkHref points it', () => {
    const linked = (text: string, href: string): JSONContent => ({
      type: 'text',
      text,
      marks: [{ type: 'link', attrs: { href } }],
    });
    const html = docToHtml({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            linked('web', 'zira.app/ghi-chú'),
            { type: 'text', text: ' ' },
            linked('thư', 'an@zira.app'),
          ],
        },
      ],
    });

    expect(html).toContain('href="https://zira.app/ghi-chú">web</a>');
    expect(html).toContain('href="mailto:an@zira.app">thư</a>');
  });
});

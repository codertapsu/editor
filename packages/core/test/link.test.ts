// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { createSchemaExtensions, docToHtml, linkHref } from '../src/index.js';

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
});

describe('docToHtml', () => {
  it('draws no address for a stored link it may not point at, keeping its text', () => {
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

    expect(html).toContain('href="">ftp</a>');
    expect(html).not.toContain('ftp://');
    expect(html).toContain('href="https://zira.app">web</a>');
  });
});

import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { EditorHostProvider } from './editor-host.js';
import type { EditorHost } from './models/editor-host.model.js';
import { addEditorWords, editorWord, type EditorTranslate, interpolate, useEditorI18n } from './rich-editor-i18n.js';

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out waiting for the words');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('interpolate', () => {
  it('fills placeholders the way the app catalog writes them', () => {
    expect(interpolate('Insert {{ rows }} × {{cols}} table', { rows: 4, cols: 5 })).toBe('Insert 4 × 5 table');
    expect(interpolate('{{ name }} is larger than {{ limit }}.', { name: 'a.pdf', limit: '20 MB' })).toBe(
      'a.pdf is larger than 20 MB.',
    );
  });

  it('leaves unknown placeholders as written', () => {
    expect(interpolate('Hello {{ who }}', {})).toBe('Hello {{ who }}');
    expect(interpolate('{{ toString }}', {})).toBe('{{ toString }}');
  });
});

describe('editorWord', () => {
  it("gives the editor's word in Vietnamese, and the read view's in either language", () => {
    expect(editorWord('vi', 'rich-editor.code-plain')).toBe('Văn bản thuần');
    expect(editorWord('vi', 'rich-content.contents')).toBe('Mục lục');
    expect(editorWord('en', 'rich-content.contents')).toBe('Contents');
  });

  it("leaves the editor's own English to the caller, who writes it beside the key", () => {
    expect(editorWord('en', 'rich-editor.code-plain')).toBeUndefined();
  });

  it('gives nothing for a key it has no word for', () => {
    expect(editorWord('vi', 'rich-editor.no-such-word')).toBeUndefined();
    expect(editorWord('en', 'labels.retry')).toBeUndefined();
  });
});

describe('addEditorWords', () => {
  it("adds a chunk's Vietnamese, which every word asked for after it finds, and no English", () => {
    expect(editorWord('vi', 'rich-editor.spec-later')).toBeUndefined();

    addEditorWords({ 'rich-editor.spec-later': 'Để sau' });

    expect(editorWord('vi', 'rich-editor.spec-later')).toBe('Để sau');
    expect(editorWord('en', 'rich-editor.spec-later')).toBeUndefined();
    // The first load's words, and the read view's, are as they were.
    expect(editorWord('vi', 'rich-editor.code-plain')).toBe('Văn bản thuần');
    expect(editorWord('vi', 'rich-content.contents')).toBe('Mục lục');
  });
});

describe('useEditorI18n', () => {
  let element: HTMLElement;
  let root: Root;

  /** Says one word through the hook, with a placeholder filled in. */
  function Words(props: { wordKey: string; english: string }) {
    const t = useEditorI18n();

    return createElement('p', null, t(props.wordKey, props.english, { language: 'Go' }));
  }

  function render(
    host: EditorHost | null,
    wordKey = 'rich-editor.code-language',
    english = 'Language: {{ language }}',
  ) {
    const words = createElement(Words, { wordKey, english });
    root.render(host ? createElement(EditorHostProvider, { host }, words) : words);
  }

  /** A host whose language changes as the app's does, and who listens. */
  function languageHost(locale: string) {
    const listeners = new Set<() => void>();
    let current = locale;
    const host: EditorHost = {
      i18n: {
        locale: () => current,
        subscribe: (onChange) => {
          listeners.add(onChange);

          return () => listeners.delete(onChange);
        },
      },
    };

    return {
      host,
      listeners,
      use(next: string) {
        current = next;
        listeners.forEach((onChange) => onChange());
      },
    };
  }

  beforeEach(() => {
    element = document.createElement('div');
    root = createRoot(element);
  });

  afterEach(() => root.unmount());

  it("says its words in the host's language, follows a change, and stops listening when it goes", async () => {
    const app = languageHost('vi-VN');
    render(app.host);
    await until(() => element.textContent === 'Ngôn ngữ: Go');

    app.use('en');
    await until(() => element.textContent === 'Language: Go');
    expect(app.listeners.size).toBe(1);

    root.unmount();
    expect(app.listeners.size).toBe(0);
  });

  it('hears a change made between its first render and its listening', async () => {
    let reads = 0;
    // The render reads English; by the time the hook listens, the app is in Vietnamese.
    render({ i18n: { locale: () => (reads++ === 0 ? 'en' : 'vi'), subscribe: () => () => undefined } });

    await until(() => element.textContent === 'Ngôn ngữ: Go');
  });

  it('says English without a host, and the English beside a key its catalogs lack, filled in', async () => {
    render(null);
    await until(() => element.textContent === 'Language: Go');

    render(languageHost('vi').host, 'rich-editor.no-such-word', 'Pick {{ language }}');
    await until(() => element.textContent === 'Pick Go');
  });

  it("gives a chunk's words, once it has added them, to a translator made before, and to what draws after", async () => {
    // The translator of an editor drawn before the chunk came, kept as its root keeps it.
    const kept: { t: EditorTranslate | null } = { t: null };
    function Keep() {
      kept.t = useEditorI18n();

      return null;
    }
    root.render(createElement(EditorHostProvider, { host: languageHost('vi').host }, createElement(Keep)));
    await until(() => kept.t?.('rich-content.contents', 'Contents') === 'Mục lục');
    const before = kept.t!;
    expect(before('rich-editor.spec-sheet', 'Sheet: {{ language }}', { language: 'Go' })).toBe('Sheet: Go');

    addEditorWords({ 'rich-editor.spec-sheet': 'Trang: {{ language }}' });

    expect(before('rich-editor.spec-sheet', 'Sheet: {{ language }}', { language: 'Go' })).toBe('Trang: Go');
    render(languageHost('vi').host, 'rich-editor.spec-sheet', 'Sheet: {{ language }}');
    await until(() => element.textContent === 'Trang: Go');
  });
});

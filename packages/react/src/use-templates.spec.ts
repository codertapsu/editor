import { createEnvelope, requiredSchema, SCHEMA_VERSION } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import * as markdown from '@codertapsu/editor-core/markdown';
import { SCHEMA_2_SAMPLES } from '@testing/schema-2-samples';
import type { Editor, JSONContent } from '@tiptap/core';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate, type XmlElement, type XmlText } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import { PROFILE_TOOLS } from './editor/profile-tools.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { EditorTemplate } from './models/editor-template.model.js';
import type { EditorTemplates } from './models/editor-templates.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProfile } from './models/rich-editor-profile.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the sheet's code loads, the host answers. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => (value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' });
const heading = (level: number, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

/** Meeting notes: a heading, a to-do list and a table, as a host's template would be. */
const MEETING = doc(
  heading(2, 'Meeting notes'),
  p('Who came, and what was decided.'),
  {
    type: 'taskList',
    content: [{ type: 'taskItem', attrs: { checked: false }, content: [p('Send the summary')] }],
  },
  {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: [
          { type: 'tableHeader', content: [p('Topic')] },
          { type: 'tableHeader', content: [p('Owner')] },
        ],
      },
      {
        type: 'tableRow',
        content: [
          { type: 'tableCell', content: [p('Budget')] },
          { type: 'tableCell', content: [p('Chi Lê')] },
        ],
      },
    ],
  },
);
const WEEKLY = doc(heading(2, 'Weekly plan'), p('Monday'), p('Tuesday'));
const BUG_REPORT = '## Bug report\n\nReported by [An Nguyễn](user:an).\n\n- [ ] Steps to reproduce\n';

const TEMPLATES: readonly EditorTemplate[] = [
  { id: 'meeting', name: 'Meeting notes', description: 'Who came, and what was decided', content: MEETING },
  { id: 'weekly', name: 'Weekly plan', content: WEEKLY },
  { id: 'bug', name: 'Bug report', description: 'Written in Markdown', content: BUG_REPORT },
];

/** The host's templates: `answer` says what each call to list answers. */
function templatesOf(answer: () => Promise<readonly EditorTemplate[]> = () => Promise.resolve(TEMPLATES)) {
  const list = vi.fn<EditorTemplates['list']>(answer);

  return { provider: { list } satisfies EditorTemplates, list };
}

describe('templates, from "+" and "/"', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const mount = async (content: JSONContent[], host: EditorHost, props: Partial<RichEditorProps> = {}) => {
    mounted = mountEditor(element, { host, profile: 'note', defaultValue: doc(...content), ...props });
    await until(() => mounted?.handle != null);

    return editorOf();
  };
  const blocks = (): JSONContent[] => editorOf().getJSON().content ?? [];
  /** Blocks as the editor writes them, with the attributes its schema gives each. */
  const written = (...content: JSONContent[]) =>
    editorOf()
      .schema.nodeFromJSON(doc(...content))
      .toJSON().content;
  const shown = () => element.querySelector('.ProseMirror')?.textContent;
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const toEnd = (editor: Editor) => editor.commands.setTextSelection(editor.state.doc.content.size - 1);

  const dockButton = (label: string) =>
    element.querySelector<HTMLButtonElement>(`.zre-dock button[aria-label="${label}"]`);
  const sheet = (title: string) => document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${title}"]`);
  const insertItem = (id: string) => document.querySelector<HTMLButtonElement>(`.zre-sheet__item[data-item="${id}"]`);
  const insertIds = () =>
    Array.from(document.querySelectorAll('.zre-sheet__item[data-item]'), (item) => item.getAttribute('data-item'));
  const openInsert = async () => {
    dockButton('Insert')?.click();
    await until(() => sheet('Insert') !== null);
  };

  const templateSheet = () => sheet('Templates');
  const message = () => templateSheet()?.querySelector('.zre-templates__message')?.textContent ?? '';
  const rows = () => Array.from(templateSheet()?.querySelectorAll<HTMLButtonElement>('[data-template]') ?? []);
  const row = (id: string) => rows().find((each) => each.dataset['template'] === id);
  const listed = () => rows().map((each) => Array.from(each.children, (part) => part.textContent));
  const preview = () => templateSheet()?.querySelector<HTMLElement>('.zre-templates__preview') ?? null;
  const insertButton = () => templateSheet()?.querySelector<HTMLButtonElement>('.zre-templates__insert') ?? null;
  /** "+", then Templates: the sheet, its list answered. */
  const openTemplates = async () => {
    await openInsert();
    insertItem('templates')?.click();
    await until(() => templateSheet() !== null);
  };
  const pick = async (id: string) => {
    await until(() => row(id) !== undefined);
    row(id)?.click();
    await until(() => templateSheet()?.querySelector('.zre-templates__heading') !== null);
  };
  const insert = async () => {
    insertButton()?.click();
    await until(() => templateSheet() === null);
  };
  const closeTemplates = async () => {
    templateSheet()?.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
    await until(() => templateSheet() === null);
  };
  /** "/" typed after the text, then the menu's Template. */
  const slash = async (editor: Editor, typed: string) => {
    // The "/" list shows while the editor has focus.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    editor.view.dispatch(editor.state.tr.insertText(typed));
    const option = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
        (each) => each.textContent === 'Template',
      );
    await until(() => option() !== undefined);
    option()?.click();
    await until(() => templateSheet() !== null);
  };

  describe('the links of a preview', () => {
    const LINKS = doc(
      {
        type: 'paragraph',
        content: [{ ...text('The plan'), marks: [{ type: 'link', attrs: { href: 'https://example.com/plan' } }] }],
      },
      { type: 'file', attrs: { src: 'https://cdn.example.com/a.pdf', name: 'Kế hoạch: quý 1.pdf', format: 'pdf' } },
      { type: 'embed', attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } },
    );
    const open = async (openUrl?: EditorHost['openUrl']) => {
      const { provider } = templatesOf(() => Promise.resolve([{ id: 'links', name: 'Links', content: LINKS }]));
      await mount([p('Text')], { templates: provider, ...(openUrl ? { openUrl } : {}) });
      await openTemplates();
      await pick('links');

      return Array.from(preview()?.querySelectorAll('a') ?? []);
    };
    /** Clicks it; whether the browser is left to open it. */
    const click = (link: Element | undefined, held: MouseEventInit = {}) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...held });
      // jsdom opens nothing, and says so: the test's page takes what the editor leaves.
      const left = (last: Event) => {
        untouched = !last.defaultPrevented;
        last.preventDefault();
      };
      let untouched = false;
      window.addEventListener('click', left, { once: true });
      link?.dispatchEvent(event);

      return untouched;
    };

    it('open the way the page opens links, a file under its name', async () => {
      const openUrl = vi.fn();
      const [plan, file, video] = await open(openUrl);

      expect([plan, file, video].map((link) => click(link))).toEqual([false, false, false]);
      expect(openUrl.mock.calls).toEqual([
        ['https://example.com/plan', 'link'],
        ['https://cdn.example.com/a.pdf', 'file', 'Kế hoạch quý 1.pdf'],
        ['https://youtu.be/dQw4w9WgXcQ', 'link'],
      ]);
      // The words around them are no link, and one in the text being written is there to be written in.
      expect(click(preview() ?? undefined)).toBe(true);
      await insert();
      await until(() => element.querySelector('.ProseMirror a[href="https://example.com/plan"]') !== null);
      click(element.querySelector('.ProseMirror a[href="https://example.com/plan"]') ?? undefined);
      expect(openUrl).toHaveBeenCalledTimes(3);
    });

    it('are the browser’s with a key held, and where the page has no way of its own', async () => {
      const openUrl = vi.fn();
      const [plan] = await open(openUrl);
      for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
        expect(click(plan, { [key]: true })).toBe(true);
      }
      expect(openUrl).not.toHaveBeenCalled();
      mounted?.destroy();
      document.body.replaceChildren(element);

      const [again] = await open();
      expect(again?.getAttribute('target')).toBe('_blank');
      expect(click(again)).toBe(true);
    });
  });

  describe('where they are offered', () => {
    it('is a tool of notes and descriptions: a comment is written as it comes', () => {
      const offered = Object.fromEntries(
        Object.entries(PROFILE_TOOLS).map(([profile, tools]) => [profile, tools.templates]),
      );

      expect(offered).toEqual({ comment: false, description: true, note: true });
    });

    it.each<[string, RichEditorProfile, boolean, boolean]>([
      ["a note, with the host's templates", 'note', true, true],
      ['a note, when the host lends none', 'note', false, false],
      ["a description, with the host's templates", 'description', true, true],
      ["a comment, with the host's templates", 'comment', true, false],
    ])('is offered last in "+" on %s: %s', async (_, profile, lent, offered) => {
      const { provider, list } = templatesOf();
      await mount([p('Hello')], lent ? { templates: provider } : {}, { profile });
      await openInsert();

      expect(insertIds().includes('templates')).toBe(offered);
      if (offered) {
        expect(insertIds().at(-1)).toBe('templates');
        expect(Array.from(insertItem('templates')?.children ?? [], (part) => part.textContent)).toEqual([
          'Templates',
          'Ready-made content to start from',
        ]);
      }
      // Nothing is asked of the host before the sheet opens.
      expect(list).not.toHaveBeenCalled();
    });

    it.each([
      ["with the host's templates", true],
      ['without them', false],
    ])('is offered in a note\'s "/" menu as Template %s', async (_, lent) => {
      const { provider } = templatesOf();
      const editor = await mount([p('Xem')], lent ? { templates: provider } : {});
      toEnd(editor);
      editor.view.dom.dispatchEvent(new FocusEvent('focus'));
      editor.view.dispatch(editor.state.tr.insertText(' /'));
      const options = () => Array.from(document.querySelectorAll('[role="option"]'), (each) => each.textContent);
      await until(() => options().includes('Emoji'));

      // After what "+" inserts, before a mention and an emoji.
      expect(options().slice(-3)).toEqual(
        lent ? ['Date', 'Template', 'Emoji'] : ['Table of contents', 'Date', 'Emoji'],
      );
      // Found by its Vietnamese name too.
      editor.view.dispatch(editor.state.tr.insertText('mau'));
      await until(() => options().length === (lent ? 1 : 0));
      expect(options()).toEqual(lent ? ['Template'] : []);
    });

    it('is offered nowhere while the editor takes no edits, and leaves an open "+" as the editor stops', async () => {
      const { provider, list } = templatesOf();
      await mount([p('Hello')], { templates: provider }, { readOnly: true });
      await pause(20);
      expect(dockButton('Insert')).toBeNull();

      mounted?.update({ readOnly: false });
      await until(() => dockButton('Insert') !== null);
      await openInsert();
      expect(insertItem('templates')).not.toBeNull();

      mounted?.update({ readOnly: true });
      await until(() => insertItem('templates') === null);
      expect(sheet('Insert')).not.toBeNull();
      expect(list).not.toHaveBeenCalled();
    });
  });

  describe('the list', () => {
    it('is asked for as the sheet opens, with a signal that closing the sheet aborts; it shows nothing then', async () => {
      const { provider, list } = templatesOf(() => new Promise(() => undefined));
      const editor = await mount([p('Hello')], { templates: provider });
      toEnd(editor);
      await openTemplates();
      await until(() => list.mock.calls.length > 0);

      expect(list).toHaveBeenCalledOnce();
      const signal = list.mock.calls[0]?.[0].signal;
      expect(signal?.aborted).toBe(false);
      expect(message()).toBe('Loading templates…');
      // The dock waits for the sheet.
      expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(true);

      await closeTemplates();
      expect(signal?.aborted).toBe(true);
      await pause(20);
      expect(notice()).toBe('');
      expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(false);
      expect(document.activeElement).toBe(editor.view.dom);
      expect(blocks()).toEqual(written(p('Hello')));
    });

    it('drops the answer to a request it no longer needs, an AbortError shown as nothing', async () => {
      const aborted = new DOMException('The sheet no longer needs it', 'AbortError');
      const { provider, list } = templatesOf();
      list.mockImplementation(
        ({ signal }) =>
          new Promise((_, reject) => signal.addEventListener('abort', () => reject(aborted), { once: true })),
      );
      await mount([p('Hello')], { templates: provider, markdown: () => Promise.resolve(markdown) });
      await openTemplates();
      await until(() => list.mock.calls.length > 0);
      expect(list).toHaveBeenCalledOnce();

      // The host lends other Markdown meanwhile: the list is asked for again, the first request aborted.
      mounted?.update({ host: { templates: provider, markdown: () => Promise.resolve(markdown) } });
      await until(() => list.mock.calls.length === 2);
      expect(list.mock.calls[0]?.[0].signal.aborted).toBe(true);
      await pause(20);
      expect(message()).toBe('Loading templates…');
    });

    it('drops an answer that comes after its request was aborted, from a host that ignores the signal', async () => {
      let late: (templates: readonly EditorTemplate[]) => void = () => undefined;
      const { provider, list } = templatesOf();
      list
        .mockImplementationOnce(
          () =>
            new Promise<readonly EditorTemplate[]>((resolve) => {
              late = resolve;
            }),
        )
        .mockImplementationOnce(() => new Promise<readonly EditorTemplate[]>(() => undefined));
      await mount([p('Hello')], { templates: provider, markdown: () => Promise.resolve(markdown) });
      await openTemplates();
      await until(() => list.mock.calls.length > 0);

      // Asked for again, as the host lends other Markdown: the first answer comes after its request was aborted.
      mounted?.update({ host: { templates: provider, markdown: () => Promise.resolve(markdown) } });
      await until(() => list.mock.calls.length === 2);
      late(TEMPLATES);
      await pause(20);
      expect(message()).toBe('Loading templates…');
      expect(rows()).toHaveLength(0);
    });

    it("lists each template by its name and description, in the host's order", async () => {
      const { provider } = templatesOf();
      await mount([p('Hello')], { templates: provider, markdown: () => Promise.resolve(markdown) });
      await openTemplates();
      await until(() => rows().length === 3);

      expect(listed()).toEqual([
        ['Meeting notes', 'Who came, and what was decided'],
        ['Weekly plan'],
        ['Bug report', 'Written in Markdown'],
      ]);
    });

    it('shows a description that is no string as none, and leaves out a template with a blank name', async () => {
      const odd = [
        { id: 'blank', name: '   ', content: WEEKLY },
        { id: 'weekly', name: 'Weekly plan', description: { en: 'The week ahead', vi: 'Tuần tới' }, content: WEEKLY },
      ] as unknown as readonly EditorTemplate[];
      const { provider } = templatesOf(() => Promise.resolve(odd));
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await until(() => rows().length === 1);

      expect(listed()).toEqual([['Weekly plan']]);
      await pick('weekly');
      expect(templateSheet()?.querySelector('.zre-templates__about')).toBeNull();
      expect(preview()?.querySelector('h2')?.textContent).toBe('Weekly plan');
      // The editor is still there, not the boundary's fallback.
      expect(shown()).toBe('Hello');
    });

    it('says when the host has none', async () => {
      const { provider } = templatesOf(() => Promise.resolve([]));
      await mount([p('Hello')], { templates: provider });
      await openTemplates();

      await until(() => message() === 'No templates yet.');
      expect(rows()).toEqual([]);
    });

    it("says the sheet's own words in Vietnamese, which come with its code", async () => {
      let answer: (templates: readonly EditorTemplate[]) => void = () => undefined;
      const { provider, list } = templatesOf(() => new Promise((resolve) => (answer = resolve)));
      await mount([p('Xem')], { templates: provider, i18n: { locale: () => 'vi', subscribe: () => () => undefined } });
      dockButton('Chèn')?.click();
      await until(() => insertItem('templates') !== null);
      insertItem('templates')?.click();
      // The sheet asks for the list once it is drawn: answered only once asked.
      await until(() => sheet('Mẫu') !== null && list.mock.calls.length > 0);

      // Its title, in the first load's words; what it says of the list, in the chunk's.
      const said = () => sheet('Mẫu')?.querySelector('.zre-templates__message')?.textContent;
      expect(said()).toBe('Đang tải các mẫu…');
      answer([]);
      await until(() => said() === 'Chưa có mẫu nào.');
    });

    it("says it failed, without the error's words, and asks again on Retry", async () => {
      let fail = true;
      const { provider, list } = templatesOf(() =>
        fail ? Promise.reject(new Error('Server down at 10.1.2.3')) : Promise.resolve(TEMPLATES),
      );
      await mount([p('Hello')], { templates: provider });
      await openTemplates();

      await until(() => message().startsWith("Couldn't load the templates."));
      expect(templateSheet()?.textContent).not.toContain('Server down');
      expect(templateSheet()?.querySelector('[role="alert"]')?.textContent).toBe("Couldn't load the templates.");

      fail = false;
      templateSheet()?.querySelector<HTMLButtonElement>('.zre-templates__retry')?.click();
      await until(() => rows().length === 2);
      expect(list).toHaveBeenCalledTimes(2);
    });

    it('takes a host that throws, or answers with no list, as a failed request', async () => {
      const { provider } = templatesOf(() => {
        throw new Error('Not ready');
      });
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await until(() => message().startsWith("Couldn't load the templates."));

      await closeTemplates();
      provider.list.mockImplementation(() => Promise.resolve({ templates: [] } as never));
      await openTemplates();
      await until(() => message().startsWith("Couldn't load the templates."));
    });

    it("leaves the templates written in Markdown out without the host's Markdown", async () => {
      const { provider } = templatesOf();
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await until(() => rows().length > 0);

      expect(rows().map((each) => each.dataset['template'])).toEqual(['meeting', 'weekly']);
    });

    it("says it failed when the host's Markdown cannot load, and asks for both again on Retry", async () => {
      const loader = vi.fn(() => Promise.reject(new Error('offline')));
      const { provider, list } = templatesOf();
      await mount([p('Hello')], { templates: provider, markdown: loader });
      await openTemplates();
      await until(() => message().startsWith("Couldn't load the templates."));

      loader.mockImplementation(() => Promise.resolve(markdown) as never);
      templateSheet()?.querySelector<HTMLButtonElement>('.zre-templates__retry')?.click();
      await until(() => rows().length === 3);
      expect(list).toHaveBeenCalledTimes(2);
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  describe('a template picked', () => {
    it('shows read-only, as the read view draws it, with Insert; Back returns to its row', async () => {
      const { provider } = templatesOf();
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await pick('meeting');

      expect(templateSheet()?.querySelector('.zre-templates__heading')?.textContent).toBe('Meeting notes');
      expect(templateSheet()?.querySelector('.zre-templates__about')?.textContent).toBe(
        'Who came, and what was decided',
      );
      expect(preview()?.querySelector('h2')?.textContent).toBe('Meeting notes');
      expect(preview()?.querySelector('table')?.textContent).toContain('Chi Lê');
      expect(preview()?.querySelector('[contenteditable]')).toBeNull();
      expect(insertButton()?.textContent).toBe('Insert');
      expect(rows()).toEqual([]);

      templateSheet()?.querySelector<HTMLButtonElement>('.zre-sheet__back')?.click();
      await until(() => rows().length === 2);
      expect(preview()).toBeNull();
      expect(document.activeElement).toBe(row('meeting'));
    });

    it('says one that holds nothing to put in, or is written for a newer editor, cannot be used; no Insert', async () => {
      const empty: EditorTemplate[] = [
        { id: 'blank', name: 'Blank', content: doc(p(), p('   ')) },
        { id: 'odd', name: 'Odd', content: { type: 'chart', points: [1, 2] } },
        // This build would put in only what it can read of it.
        { id: 'newer', name: 'Newer', content: createEnvelope(WEEKLY, SCHEMA_VERSION + 1) },
      ];
      const { provider } = templatesOf(() => Promise.resolve(empty));
      await mount([p('Hello')], { templates: provider });
      await openTemplates();

      for (const id of ['blank', 'odd', 'newer']) {
        await pick(id);
        expect(templateSheet()?.querySelector('.zre-templates__unusable')?.textContent).toBe(
          "This template can't be used.",
        );
        expect(preview()).toBeNull();
        expect(insertButton()).toBeNull();
        templateSheet()?.querySelector<HTMLButtonElement>('.zre-sheet__back')?.click();
        await until(() => rows().length === 3);
      }
    });

    it('is cleaned as a paste of it would be: no unsafe link, source or address, no unknown node, nothing too deep', async () => {
      let deep: JSONContent = p('Deep words');
      for (let level = 0; level < 200; level += 1) {
        deep = { type: 'blockquote', content: [deep] };
      }
      const link = (words: string, href: string): JSONContent => ({
        type: 'text',
        text: words,
        marks: [{ type: 'link', attrs: { href } }],
      });
      const hostile = doc(
        {
          type: 'paragraph',
          content: [link('Click me', 'javascript:alert(1)'), text(' or '), link('here', 'example.com')],
        },
        { type: 'image', attrs: { src: 'javascript:alert(1)', alt: 'A picture' } },
        { type: 'embed', attrs: { provider: 'nowhere', providerId: 'x1', url: 'javascript:alert(1)' } },
        { type: 'marquee', content: [p('Moving words')] },
        deep,
        p('The end'),
      );
      const { provider } = templatesOf(() => Promise.resolve([{ id: 'hostile', name: 'Hostile', content: hostile }]));
      await mount([p()], { templates: provider });
      await openTemplates();
      await pick('hostile');

      // Shown as it goes in.
      expect(preview()?.innerHTML).not.toContain('javascript:');
      expect(preview()?.querySelector('img')).toBeNull();
      expect(preview()?.textContent).toContain('Moving words');
      await insert();

      const stored = JSON.stringify(editorOf().getJSON());
      expect(stored).not.toContain('javascript:');
      expect(stored).not.toContain('marquee');
      expect(stored).toContain('Deep words');
      // Into the empty line, in its place: the unsafe link's words kept without it, a bare host
      // given its scheme, no picture for the unsafe source, and the embed without its address.
      expect(blocks().slice(0, 3)).toEqual(
        written(
          { type: 'paragraph', content: [text('Click me or '), link('here', 'https://example.com')] },
          { type: 'embed', attrs: { provider: 'nowhere', providerId: 'x1', url: null } },
          p('Moving words'),
        ),
      );
      expect(editorOf().view.dom.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    });

    it('shows and goes in as the editor may write it: the schema ceiling lowers what it cannot hold', async () => {
      const sample = SCHEMA_2_SAMPLES.find(({ name }) => name === 'steps');
      const content = sample?.doc ?? doc();
      expect(requiredSchema(content)).toBe(2);
      const { provider } = templatesOf(() => Promise.resolve([{ id: 'steps', name: 'Steps', content }]));
      await mount([p()], { templates: provider }, { schemaCeiling: () => 1 });
      await openTemplates();
      await pick('steps');

      expect(preview()?.querySelector('[data-type="steps"], .zdoc-steps')).toBeNull();
      await insert();

      expect(requiredSchema(editorOf().getJSON())).toBe(1);
      expect(JSON.stringify(editorOf().getJSON())).toContain(`"type":"${sample?.keeps}"`);
      expect(editorOf().getText()).toContain(sample?.text);
    });

    it('goes in lowered again when the editor may write less by Insert than when it showed', async () => {
      const sample = SCHEMA_2_SAMPLES.find(({ name }) => name === 'steps');
      const content = sample?.doc ?? doc();
      let ceiling = 2;
      const { provider } = templatesOf(() => Promise.resolve([{ id: 'steps', name: 'Steps', content }]));
      await mount([p()], { templates: provider }, { schemaCeiling: () => ceiling });
      await openTemplates();
      await pick('steps');
      expect(preview()?.querySelector('.zdoc-steps')).not.toBeNull();

      // Someone on an older editor came to the note meanwhile.
      ceiling = 1;
      await insert();

      expect(notice()).toBe('');
      expect(requiredSchema(editorOf().getJSON())).toBe(1);
      expect(editorOf().getText()).toContain(sample?.text);
    });

    it("reads one written in Markdown through the host's Markdown, with its chips", async () => {
      const { provider } = templatesOf();
      await mount([p()], { templates: provider, markdown: () => Promise.resolve(markdown) });
      await openTemplates();
      await pick('bug');

      expect(preview()?.querySelector('h2')?.textContent).toBe('Bug report');
      await insert();

      // Tiptap's trailing paragraph after the list, for typing after it.
      expect(blocks()).toEqual(
        written(
          heading(2, 'Bug report'),
          {
            type: 'paragraph',
            content: [
              text('Reported by '),
              { type: 'mention', attrs: { id: 'an', label: 'An Nguyễn', kind: 'user' } },
              text('.'),
            ],
          },
          {
            type: 'taskList',
            content: [{ type: 'taskItem', attrs: { checked: false }, content: [p('Steps to reproduce')] }],
          },
          p(),
        ),
      );
    });
  });

  describe('the person’s own', () => {
    const own = (id: string, name: string): EditorTemplate => ({ id, name, own: true, content: doc(p(name)) });
    const ready: EditorTemplate = { id: 'ready', name: 'Meeting', content: MEETING };
    /** A host that keeps templates, as a server would. */
    const keeping = (...first: EditorTemplate[]) => {
      const kept = [...first];
      const provider = {
        list: vi.fn(() => Promise.resolve([...kept, ready])),
        save: vi.fn<NonNullable<EditorTemplates['save']>>(({ name, content }) => {
          kept.push({ id: `own-${kept.length}`, name, own: true, content });
          return Promise.resolve();
        }),
        rename: vi.fn<NonNullable<EditorTemplates['rename']>>(() => Promise.resolve()),
        remove: vi.fn<NonNullable<EditorTemplates['remove']>>(() => Promise.resolve()),
      };

      return provider;
    };
    const moreItem = (id: string) => document.querySelector<HTMLButtonElement>(`[data-item="${id}"]`);
    const openMore = async () => {
      dockButton('More options')?.click();
      await until(() => moreItem('find') !== null);
    };
    const saveSheet = () => sheet('Save as template');
    const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] .zre-link-sheet__input');
    const button = (label: string) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
        (each) => each.textContent === label,
      );
    const write = (value: string) => {
      const input = field()!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const headings = () =>
      Array.from(templateSheet()?.querySelectorAll('.zre-templates__heading') ?? [], (each) => each.textContent);
    const status = () => templateSheet()?.querySelector('.zre-templates__status')?.textContent;
    const openSave = async () => {
      await openMore();
      moreItem('template-save')?.click();
      await until(() => saveSheet() !== null);
    };

    it('are kept from More options, under a name to change, made to start from', async () => {
      const provider = keeping();
      const task = (checked: boolean): JSONContent => ({
        type: 'taskList',
        content: [{ type: 'taskItem', attrs: { checked }, content: [p('Send the summary')] }],
      });
      const person: JSONContent = { type: 'mention', attrs: { id: 'mai', label: 'Mai', kind: 'user' } };
      const note = [heading(2, 'Weekly plan'), { type: 'paragraph', content: [person] }, task(true), p('End')];
      const editor = await mount(note, { templates: provider });
      await openSave();
      expect(field()?.value).toBe('Weekly plan');
      await until(() => document.activeElement === field());
      write('  Our week ');
      button('Save')?.click();

      await until(() => notice() === 'Saved as a template.');
      expect(saveSheet()).toBeNull();
      expect(provider.save).toHaveBeenCalledExactlyOnceWith({
        name: 'Our week',
        content: { type: 'doc', content: written(heading(2, 'Weekly plan'), p('Mai'), task(false), p('End')) },
      });
      // The note itself stays as it was.
      expect(blocks()).toEqual(written(...note));
      await until(() => document.activeElement === editor.view.dom);
    });

    it("start from the page's name for the note, and take no blank one", async () => {
      const provider = keeping();
      await mount([p('Hello')], { templates: provider, title: () => 'Tuần 52' });
      await openSave();
      expect(field()?.value).toBe('Tuần 52');
      write('   ');
      expect(button('Save')?.getAttribute('aria-disabled')).toBe('true');
      button('Save')?.click();
      await pause(20);
      expect(saveSheet()).not.toBeNull();
      expect(provider.save).not.toHaveBeenCalled();
    });

    it('say when there are as many as may be, and when one could not be kept, however the host fails', async () => {
      const provider = keeping();
      await mount([p('Hello')], { templates: provider });
      for (const [fail, said] of [
        [
          () => Promise.reject(new DOMException('', 'QuotaExceededError')),
          'You have as many templates as you can keep. Delete one first.',
        ],
        [
          () => Promise.reject(Object.assign(new Error('300 kB'), { name: 'TooLongError' })),
          'This note is too long for a template.',
        ],
        [() => Promise.reject(new Error('down')), "Couldn't save the template. Check your connection and try again."],
        [() => Promise.reject(undefined), "Couldn't save the template. Check your connection and try again."],
        [
          () => {
            throw new Error('down');
          },
          "Couldn't save the template. Check your connection and try again.",
        ],
      ] as const) {
        provider.save.mockImplementationOnce(fail);
        await openSave();
        button('Save')?.click();
        await until(() => notice() === said);
      }
    });

    it('close their sheet for good once the note takes no edits', async () => {
      await mount([p('Hello')], { templates: keeping() });
      await openSave();
      mounted?.update({ readOnly: true });
      await until(() => saveSheet() === null);

      mounted?.update({ readOnly: false });
      await until(() => dockButton('More options') !== null);
      await pause(50);
      expect(saveSheet()).toBeNull();
      await openSave();
    });

    it('are offered to keep only where the host keeps them, and on a note', async () => {
      await mount([p('Hello')], { templates: { list: () => Promise.resolve([ready]) } });
      await openMore();
      expect(moreItem('template-save')).toBeNull();
      mounted?.destroy();

      await mount([p('Hello')], { templates: keeping() }, { profile: 'description' });
      expect(dockButton('More options')).toBeNull();
    });

    it('come first, under a heading of their own, each group in the host’s order', async () => {
      const provider = keeping(own('b', 'Beta'), own('a', 'Alpha'));
      provider.list.mockResolvedValueOnce([ready, own('b', 'Beta'), own('a', 'Alpha')]);
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await until(() => rows().length === 3);
      expect(listed()).toEqual([['Beta'], ['Alpha'], ['Meeting']]);
      expect(headings()).toEqual(['Yours', 'Ready-made']);
    });

    it('can be named anew, which the list shows once the host has done it; one that is not says so, and stays', async () => {
      const provider = keeping(own('a', 'Alpha'));
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await pick('a');
      provider.rename.mockRejectedValueOnce(new Error('down'));
      button('Rename')?.click();
      await until(() => document.activeElement === field());
      write('Gamma');
      button('Save')?.click();
      await until(() => status() === "Couldn't rename the template. Try again.");
      expect(field()?.value).toBe('Gamma');

      button('Save')?.click();
      await until(() => headings()[0] === 'Gamma');
      expect(provider.rename.mock.calls).toEqual([
        ['a', 'Gamma'],
        ['a', 'Gamma'],
      ]);
      button('Back')?.click();
      templateSheet()?.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
      await until(() => rows().length === 2);
      expect(listed()).toEqual([['Gamma'], ['Meeting']]);
      expect(document.activeElement).toBe(row('a'));
    });

    it('are deleted once asked, and only then', async () => {
      const provider = keeping(own('a', 'Alpha'));
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await pick('a');
      button('Delete')?.click();
      await until(() => document.querySelector('[role="group"][aria-label="Delete this template?"]') !== null);
      expect(provider.remove).not.toHaveBeenCalled();
      button('Cancel')?.click();
      await until(() => button('Rename') !== undefined);

      button('Delete')?.click();
      await until(() => button('Cancel') !== undefined);
      button('Delete')?.click();
      await until(() => status() === 'Template deleted.');
      expect(provider.remove).toHaveBeenCalledExactlyOnceWith('a');
      expect(listed()).toEqual([['Meeting']]);
    });

    it('stay when the host could not delete one; the others offer neither, nor one whose host lends neither', async () => {
      const provider = keeping(own('a', 'Alpha'));
      provider.remove.mockRejectedValueOnce(new Error('down'));
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await pick('ready');
      expect([button('Rename'), button('Delete')]).toEqual([undefined, undefined]);
      templateSheet()?.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
      await pick('a');
      button('Delete')?.click();
      await until(() => button('Cancel') !== undefined);
      button('Delete')?.click();
      await until(() => status() === "Couldn't delete the template. Try again.");
      expect(headings()).toEqual(['Alpha']);
      await closeTemplates();
      mounted?.destroy();

      await mount([p('Hello')], { templates: { list: () => Promise.resolve([own('a', 'Alpha')]) } });
      await openTemplates();
      await pick('a');
      expect([button('Rename'), button('Delete')]).toEqual([undefined, undefined]);
    });

    it('leave another template open as the answer to a change of one comes late', async () => {
      const provider = keeping(own('a', 'Alpha'), own('b', 'Beta'), own('c', 'Gamma'));
      let answer = () => undefined as void;
      const late = () => new Promise<void>((resolve) => (answer = resolve));
      const back = () => templateSheet()?.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
      provider.remove.mockImplementationOnce(late);
      provider.rename.mockImplementationOnce(late);
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await pick('a');
      button('Delete')?.click();
      await until(() => button('Cancel') !== undefined);
      button('Delete')?.click();
      await until(() => provider.remove.mock.calls.length === 1);
      back();
      await pick('b');
      answer();
      await until(() => status() === 'Template deleted.');
      expect(headings()).toEqual(['Beta']);

      button('Rename')?.click();
      await until(() => document.activeElement === field());
      write('Delta');
      button('Save')?.click();
      await until(() => provider.rename.mock.calls.length === 1);
      back();
      await until(() => rows().length === 3);
      await pick('c');
      button('Rename')?.click();
      await until(() => document.activeElement === field());
      write('Epsilon');
      answer();
      await pause(50);
      expect(field()?.value).toBe('Epsilon');
      back();
      await until(() => rows().length === 3);
      expect(listed()).toEqual([['Delta'], ['Gamma'], ['Meeting']]);
    });

    it('are asked for as one is picked, where the list brings names alone; let go of with Back, and again on Retry', async () => {
      const load = vi
        .fn<NonNullable<EditorTemplates['load']>>()
        .mockImplementationOnce(() => new Promise(() => undefined))
        .mockRejectedValueOnce(new Error('down'))
        .mockResolvedValue(doc(p('Kept words')));
      const provider = { list: () => Promise.resolve([{ id: 'a', name: 'Alpha', own: true }, ready]), load };
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await pick('a');
      expect(message()).toBe('Loading the template…');
      expect(insertButton()).toBeNull();
      templateSheet()?.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
      await until(() => rows().length === 2);
      expect(load.mock.calls[0]?.[0]).toBe('a');
      expect(load.mock.calls[0]?.[1].signal.aborted).toBe(true);

      await pick('a');
      await until(
        () => templateSheet()?.querySelector('[role="alert"]')?.textContent === "Couldn't load this template.",
      );
      button('Retry')?.click();
      await until(() => preview() !== null);
      expect(preview()?.textContent).toBe('Kept words');
      await insert();
      expect(shown()).toBe('HelloKept words');
    });

    it('are left out, with no content, where the host cannot be asked for it', async () => {
      await mount([p('Hello')], { templates: { list: () => Promise.resolve([{ id: 'a', name: 'Alpha' }, ready]) } });
      await openTemplates();
      await until(() => rows().length > 0);
      expect(listed()).toEqual([['Meeting']]);
    });

    it('say in an empty list how one is kept', async () => {
      const provider = keeping();
      provider.list.mockResolvedValueOnce([]);
      await mount([p('Hello')], { templates: provider });
      await openTemplates();
      await until(() => message() !== 'Loading templates…');
      expect(message()).toBe('No templates yet.More options has "Save as template".');
    });
  });

  describe('Insert', () => {
    it('puts the template in after the line "+" was opened on, as one undo step, the caret at its end', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('Before'), p('After')], { templates: provider });
      editor.commands.setTextSelection(3);
      await openTemplates();
      await pick('weekly');
      // Typed just before the insert: within the time that makes changes one undo step.
      editor.commands.insertContentAt(1, 'Typed ');
      await insert();

      expect(blocks()).toEqual(written(p('Typed Before'), ...(WEEKLY.content ?? []), p('After')));
      // The caret at the end of what went in, in the editor, which has focus back.
      const { $from } = editor.state.selection;
      expect($from.parent.textContent).toBe('Tuesday');
      expect($from.parentOffset).toBe('Tuesday'.length);
      await until(() => document.activeElement === editor.view.dom);

      dockButton('Undo')?.click();
      expect(blocks()).toEqual(written(p('Typed Before'), p('After')));
    });

    it('keeps typing just after it out of its undo step', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('Before')], { templates: provider });
      toEnd(editor);
      await openTemplates();
      await pick('weekly');
      await insert();
      // Typed at once, at the caret the template left at its end.
      editor.commands.insertContent('!');
      expect(blocks()).toEqual(written(p('Before'), heading(2, 'Weekly plan'), p('Monday'), p('Tuesday!')));

      dockButton('Undo')?.click();
      expect(blocks()).toEqual(written(p('Before'), ...(WEEKLY.content ?? [])));
      dockButton('Undo')?.click();
      expect(blocks()).toEqual(written(p('Before')));
    });

    it('takes the place of an empty line, as "+" does for one block', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('Intro'), p(), p('Outro')], { templates: provider });
      editor.commands.setTextSelection(8);
      expect(editor.state.selection.$from.parent.content.size).toBe(0);
      await openTemplates();
      await pick('weekly');
      await insert();

      expect(blocks()).toEqual(written(p('Intro'), ...(WEEKLY.content ?? []), p('Outro')));
    });

    it('lands where "+" was opened, followed through what a collaborator wrote above it meanwhile', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('First'), p('Second')], { templates: provider });
      editor.commands.setTextSelection(9);
      await openTemplates();
      await pick('weekly');

      // Written above it while the sheet is open: the second line moves down.
      editor.commands.insertContentAt(0, p('From Mai'));
      await insert();

      expect(blocks()).toEqual(written(p('From Mai'), p('First'), p('Second'), ...(WEEKLY.content ?? [])));
    });

    it('goes after the whole table it was opened in, never into a cell', async () => {
      const table: JSONContent = {
        type: 'table',
        content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('Cell')] }] }],
      };
      const { provider } = templatesOf();
      const editor = await mount([table], { templates: provider });
      editor.commands.setTextSelection(5);
      expect(editor.state.selection.$from.parent.textContent).toBe('Cell');
      await openTemplates();
      await pick('weekly');
      await insert();

      // Before the empty line Tiptap's TrailingNode keeps after a table that ends the note.
      expect(blocks()).toEqual(written(table, ...(WEEKLY.content ?? []), p()));
    });

    it('takes the place of "/query", as every "/" item does', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('Notes')], { templates: provider });
      toEnd(editor);
      await slash(editor, ' /temp');
      await pick('weekly');

      // "/temp" stays until the template goes in.
      expect(blocks()).toEqual(written(p('Notes /temp')));
      await insert();
      expect(blocks()).toEqual(written(p('Notes '), ...(WEEKLY.content ?? [])));

      // Alone on its line, the line goes with it.
      editor.commands.insertContentAt(0, p());
      editor.commands.setTextSelection(1);
      await slash(editor, '/');
      await pick('weekly');
      await insert();
      expect(blocks()).toEqual(written(...(WEEKLY.content ?? []), p('Notes '), ...(WEEKLY.content ?? [])));
    });

    it('goes after a collapsible section from "/query" typed alone in its title, which stays', async () => {
      const section = (title: JSONContent[]): JSONContent => ({
        type: 'details',
        attrs: { open: true },
        content: [
          { type: 'detailsSummary', content: title },
          { type: 'detailsContent', content: [p('Inside')] },
        ],
      });
      const { provider } = templatesOf();
      const editor = await mount([section([]), p('End')], { templates: provider });
      // The section at 0, its empty title at 1.
      editor.commands.setTextSelection(2);
      await slash(editor, '/temp');
      await pick('weekly');
      await insert();

      expect(blocks()).toEqual(written(section([]), ...(WEEKLY.content ?? []), p('End')));
    });

    it('leaves what was typed for it when the sheet closes without a template', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('Notes')], { templates: provider });
      toEnd(editor);
      await slash(editor, ' /temp');
      await closeTemplates();

      expect(blocks()).toEqual(written(p('Notes /temp')));
    });

    it('puts nothing in once the editor stopped taking edits, and says so', async () => {
      const { provider } = templatesOf();
      const editor = await mount([p('Hello')], { templates: provider });
      toEnd(editor);
      await openTemplates();
      await pick('weekly');

      mounted?.update({ readOnly: true });
      await until(() => !editor.isEditable);
      await insert();

      await until(() => notice() === "This can't be edited right now.");
      expect(blocks()).toEqual(written(p('Hello')));
    });

    describe('on a live note', () => {
      let ydoc: Doc;
      let awareness: Awareness;

      beforeEach(() => {
        ydoc = new Doc();
        seedYDoc(ydoc, doc(p('Current words')));
        awareness = new Awareness(ydoc);
      });

      afterEach(() => {
        awareness.destroy();
        ydoc.destroy();
      });

      it("goes in for everyone as one undo step of this person's", async () => {
        const { provider } = templatesOf();
        const editor = await mount(
          [],
          { templates: provider },
          {
            collaboration: collaborationExtensions({
              doc: ydoc,
              field: 'zdoc',
              provider: { awareness },
              user: { id: 'an', name: 'An Nguyễn', color: '#0a7cff' },
            }),
          },
        );
        await until(() => editor.getText() === 'Current words');
        toEnd(editor);
        await openTemplates();
        await pick('weekly');
        // Typed just before the insert: within Yjs's capture time, which makes changes one undo step.
        mounted?.handle?.insertContent(p('Typed'));
        expect(shown()).toBe('Current wordsTyped');
        await insert();

        expect(ydoc.getXmlFragment('zdoc').toString()).toContain('Weekly plan');
        expect(ydoc.getXmlFragment('zdoc').toString()).toContain('Tuesday');

        dockButton('Undo')?.click();
        expect(shown()).toBe('Current wordsTyped');
        expect(ydoc.getXmlFragment('zdoc').toString()).not.toContain('Weekly plan');
        expect(ydoc.getXmlFragment('zdoc').toString()).not.toContain('Monday');
      });

      // y-tiptap replaces a block that someone else changed whole, so the
      // place "/" was typed at maps as deleted, though "/query" is still there.
      describe('with someone writing in the same list', () => {
        let theirs: Doc;

        beforeEach(() => {
          // Their copy of the note, kept in step both ways, as a provider keeps it.
          theirs = new Doc();
          applyUpdate(theirs, encodeStateAsUpdate(ydoc));
          ydoc.on('update', (update: Uint8Array, origin: unknown) => {
            if (origin !== theirs) {
              applyUpdate(theirs, update, ydoc);
            }
          });
          theirs.on('update', (update: Uint8Array, origin: unknown) => {
            if (origin !== ydoc) {
              applyUpdate(ydoc, update, theirs);
            }
          });
        });

        afterEach(() => {
          theirs.destroy();
        });

        const list = (...items: JSONContent[][]): JSONContent => ({
          type: 'bulletList',
          content: items.map((content) => ({ type: 'listItem', content })),
        });
        /**
         * The live note holding a list (`items`), `typed` at `at` in it, the
         * template picked: by default " /temp" after its first item's words.
         */
        const pickFromList = async (items = [[p('Milk')], [p('Bread')]], at = 7, typed = ' /temp') => {
          const { provider } = templatesOf();
          const editor = await mount(
            [],
            { templates: provider },
            {
              collaboration: collaborationExtensions({
                doc: ydoc,
                field: 'zdoc',
                provider: { awareness },
                user: { id: 'an', name: 'An Nguyễn', color: '#0a7cff' },
              }),
            },
          );
          await until(() => editor.getText() === 'Current words');
          editor.commands.setContent(doc(list(...items)));
          await until(() => theirs.getXmlFragment('zdoc').toString().includes('Milk'));
          // The list at 0, its item at 1, the item's line at 2: "Milk" ends at 7.
          editor.commands.setTextSelection(at);
          await slash(editor, typed);
          await pick('weekly');
        };
        /** The text of an item's line in their copy. */
        const theirLine = (item: number) =>
          (((theirs.getXmlFragment('zdoc').get(0) as XmlElement).get(item) as XmlElement).get(0) as XmlElement).get(
            0,
          ) as XmlText;

        it('still takes "/query" out when they wrote in another item meanwhile', async () => {
          await pickFromList();
          theirLine(1).insert('Bread'.length, ' and eggs');
          await until(() => shown()?.includes('Bread and eggs') === true);
          await insert();

          // After the whole list, before the empty line Tiptap's TrailingNode keeps after a list that ends the note.
          expect(blocks()).toEqual(written(list([p('Milk ')], [p('Bread and eggs')]), ...(WEEKLY.content ?? []), p()));
        });

        it('takes nothing else out when they deleted "/query": the template goes in after the list', async () => {
          await pickFromList();
          theirLine(0).delete('Milk '.length, '/temp'.length);
          await until(() => shown()?.includes('/temp') === false);
          await insert();

          expect(blocks()).toEqual(written(list([p('Milk ')], [p('Bread')]), ...(WEEKLY.content ?? []), p()));
        });

        it('takes out the item "/temp" was typed alone in, for them too, and one Undo brings both back', async () => {
          // The second item at 9, its empty line at 10.
          await pickFromList([[p('Milk')], [p()]], 11, '/temp');
          await insert();

          expect(blocks()).toEqual(written(list([p('Milk')]), ...(WEEKLY.content ?? []), p()));
          expect(theirs.getXmlFragment('zdoc').toString()).not.toContain('/temp');
          dockButton('Undo')?.click();
          expect(blocks()).toEqual(written(list([p('Milk')], [p('/temp')]), p()));
          expect(theirs.getXmlFragment('zdoc').toString()).toContain('/temp');
        });

        it('leaves the item "/temp" was typed alone in when they wrote in it meanwhile', async () => {
          await pickFromList([[p('Milk')], [p()]], 11, '/temp');
          theirLine(1).insert(0, 'Eggs ');
          await until(() => shown()?.includes('Eggs /temp') === true);
          await insert();

          expect(blocks()).toEqual(written(list([p('Milk')], [p('Eggs ')]), ...(WEEKLY.content ?? []), p()));
        });
      });
    });
  });
});

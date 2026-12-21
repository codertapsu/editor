import type { JSONContent } from '@tiptap/core';

type Mark = NonNullable<JSONContent['marks']>[number];
type Inline = JSONContent | string;

/** A file the site serves, by the same-origin address the editor stores. */
const asset = (name: string): string => `${import.meta.env.BASE_URL}samples/${name}`;

const text = (value: string, ...marks: Mark[]): JSONContent =>
  marks.length > 0 ? { type: 'text', text: value, marks } : { type: 'text', text: value };
const inline = (content: Inline[]): JSONContent[] =>
  content.map((part) => (typeof part === 'string' ? text(part) : part));
const paragraph = (...content: Inline[]): JSONContent => ({ type: 'paragraph', content: inline(content) });
const heading = (level: 1 | 2 | 3, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const listItem = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const todo = (checked: boolean, value: string): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content: [paragraph(value)],
});
const code = (language: string, value: string): JSONContent => ({
  type: 'codeBlock',
  attrs: { language },
  content: [text(value)],
});
const cell = (type: 'tableCell' | 'tableHeader', value: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type,
  attrs,
  content: [paragraph(value)],
});
const image = (name: string, alt: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'image',
  attrs: { src: asset(name), alt, ...attrs },
});
const mention = (id: string, label: string): JSONContent => ({ type: 'mention', attrs: { id, label } });

const bold: Mark = { type: 'bold' };
const italic: Mark = { type: 'italic' };
const underline: Mark = { type: 'underline' };
const strike: Mark = { type: 'strike' };
const codeMark: Mark = { type: 'code' };
const link = (href: string): Mark => ({ type: 'link', attrs: { href } });
const color = (token: string): Mark => ({ type: 'textStyle', attrs: { color: token } });
const highlight = (token: string): Mark => ({ type: 'highlight', attrs: { color: token } });

/** The tour: one of every block, mark and setting the editor has. */
export function sampleDocument(): JSONContent {
  return {
    type: 'doc',
    content: [
      heading(1, 'A tour of the editor'),
      paragraph(
        'Everything here can be edited. Select text for the toolbar, type ',
        text('/', codeMark),
        ' on an empty line for every block, ',
        text('@', codeMark),
        ' to mention someone and ',
        text(':', codeMark),
        ' for emoji. On a phone, the toolbar docks on the keyboard.',
      ),
      { type: 'tableOfContents', attrs: { depth: 2 } },

      heading(2, 'Text'),
      paragraph(
        'Text can be ',
        text('bold', bold),
        ', ',
        text('italic', italic),
        ', ',
        text('underlined', underline),
        ', ',
        text('struck through', strike),
        ', ',
        text('code', codeMark),
        ', ',
        text('a link', link('https://github.com/codertapsu/editor')),
        ', ',
        text('coloured', color('red')),
        ' or ',
        text('highlighted', highlight('yellow')),
        '. A mention: ',
        mention('mai', 'Mai Võ'),
        '.',
      ),
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [text('A centred line.')] },
      { type: 'paragraph', attrs: { indent: 1 }, content: [text('An indented one.')] },
      { type: 'blockquote', content: [paragraph('A quote, for words worth setting apart.')] },

      heading(2, 'Lists'),
      {
        type: 'bulletList',
        content: [
          listItem(paragraph('Bullets'), {
            type: 'bulletList',
            content: [listItem(paragraph('nest with Tab, or the indent button on a phone'))],
          }),
          listItem(paragraph('and continue on Enter')),
        ],
      },
      { type: 'orderedList', content: [listItem(paragraph('Numbers')), listItem(paragraph('count themselves'))] },
      { type: 'taskList', content: [todo(true, 'A ticked to-do'), todo(false, 'One still to do')] },

      heading(2, 'Blocks'),
      { type: 'callout', attrs: { variant: 'info', emoji: '💡' }, content: [paragraph('A callout draws the eye.')] },
      {
        type: 'details',
        attrs: { open: false },
        content: [
          { type: 'detailsSummary', content: [text('A section that folds')] },
          { type: 'detailsContent', content: [paragraph('Hidden until it is opened.')] },
        ],
      },
      code(
        'typescript',
        "interface Note {\n  title: string;\n  done: boolean;\n}\n\nconst notes: Note[] = [{ title: 'Write the docs', done: false }];",
      ),
      { type: 'horizontalRule', attrs: { variant: 'dashed' } },

      heading(2, 'Tables'),
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [cell('tableHeader', 'Part'), cell('tableHeader', 'Phone'), cell('tableHeader', 'Desktop')],
          },
          {
            type: 'tableRow',
            content: [
              cell('tableCell', 'Toolbar'),
              cell('tableCell', 'On the keyboard'),
              cell('tableCell', 'Above the editor'),
            ],
          },
          {
            type: 'tableRow',
            content: [
              cell('tableCell', '"/" menu'),
              cell('tableCell', 'The "+" sheet'),
              cell('tableCell', 'In notes', { background: 'blue' }),
            ],
          },
        ],
      },

      heading(2, 'Media'),
      image('dawn.svg', 'Mountains at dawn', { align: 'center', radius: 12 }),
      {
        type: 'file',
        attrs: { src: asset('release-notes.md'), name: 'release-notes.md', size: 174, format: 'md' },
      },
      // An audio file: the read view plays it under its card.
      { type: 'file', attrs: { src: asset('chime.wav'), name: 'chime.wav', size: 9644, format: 'wav' } },
      {
        type: 'embed',
        attrs: {
          provider: 'youtube',
          providerId: 'aqz-KE-bpKQ',
          url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        },
      },

      heading(2, 'Tabs, steps and slides'),
      {
        type: 'tabs',
        content: [
          {
            type: 'tab',
            content: [
              { type: 'tabTitle', content: [text('npm')] },
              code('bash', 'npm install @codertapsu/editor-react'),
            ],
          },
          {
            type: 'tab',
            content: [{ type: 'tabTitle', content: [text('pnpm')] }, code('bash', 'pnpm add @codertapsu/editor-react')],
          },
        ],
      },
      {
        type: 'steps',
        content: [
          {
            type: 'step',
            content: [{ type: 'stepTitle', content: [text('Install')] }, paragraph('The packages and their peers.')],
          },
          {
            type: 'step',
            content: [
              { type: 'stepTitle', content: [text('Style')] },
              paragraph('Import ', text('editor.css', codeMark), ', or its Sass in your own layer.'),
            ],
          },
          {
            type: 'step',
            content: [
              { type: 'stepTitle', content: [text('Write')] },
              paragraph('Render ', text('RichEditor', codeMark), ', or call ', text('mountEditor', codeMark), '.'),
            ],
          },
        ],
      },
      {
        type: 'carousel',
        attrs: { aspect: '16:9' },
        content: [
          image('lake.svg', 'A lake under a pale sky'),
          image('forest.svg', 'A forest of pines'),
          image('night.svg', 'Hills under the stars'),
        ],
      },

      heading(2, 'Tiếng Việt'),
      paragraph('Trình soạn thảo gõ được tiếng Việt bằng Telex và VNI, trên điện thoại cũng như trên máy tính.'),
    ],
  };
}

/** What the shared page's two editors start from. */
export function sharedDocument(): JSONContent {
  return {
    type: 'doc',
    content: [
      heading(1, 'A shared note'),
      paragraph('Type in either editor: the other follows, with a caret named for whoever typed.'),
      {
        type: 'taskList',
        content: [
          todo(true, 'Open this page'),
          todo(false, 'Edit both copies while offline'),
          todo(false, 'Reconnect'),
        ],
      },
    ],
  };
}

// @vitest-environment node
// The text kit on a server: the package's main and date-query entries import with no DOM, and the
// kit's helpers run without reading a single DOM global.
import { expect, it } from 'vitest';

// Globals a browser has and Node does not, or has only in part: Node has a navigator of its own.
const DOM_GLOBALS = [
  'window',
  'document',
  'navigator',
  'self',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'getComputedStyle',
  'matchMedia',
  'requestAnimationFrame',
  'Node',
  'Element',
  'HTMLElement',
  'DOMParser',
  'MutationObserver',
];

/**
 * Runs `use` with every DOM global replaced by a getter that records who read it, and returns
 * the reads: each global's name and the stack frame that read it.
 */
async function readsOfDom(use: () => unknown): Promise<string[]> {
  const reads: string[] = [];
  const saved = DOM_GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const name of DOM_GLOBALS) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => {
        // The first frame is this getter; the second, whoever read the global.
        reads.push(`${name} ${new Error().stack?.split('\n')[2]?.trim() ?? ''}`);
        return undefined;
      },
    });
  }
  try {
    await use();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  }
  return reads;
}

it('imports the entries and runs every helper of the text kit with no DOM', async () => {
  expect(typeof window).toBe('undefined');
  expect(typeof document).toBe('undefined');

  let core!: typeof import('../src/index.js');
  let dateQuery!: typeof import('../src/date-query.js');
  const atImport = await readsOfDom(async () => {
    core = await import('../src/index.js');
    dateQuery = await import('../src/date-query.js');
  });
  // ProseMirror's own browser checks read navigator and document when it loads, behind typeof;
  // nothing of this package reads one.
  expect(atImport.filter((read) => read.includes('/packages/core/src/'))).toEqual([]);

  const value = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Xin chào thế giới' }] },
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'Gọi ' },
                  { type: 'mention', attrs: { id: 'u-1', label: 'An', kind: 'user' } },
                  { type: 'text', text: ' ' },
                  { type: 'mention', attrs: { id: '2026-12-25', label: 'Thứ 6, 25/12', kind: 'date' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const now = new Date('2026-12-21T03:00:00Z');
  let results: Record<string, unknown> = {};
  const atCall = await readsOfDom(() => {
    results = {
      textStats: core.textStats('Xin chào thế giới', 'vi'),
      docStats: core.docStats(value),
      foldText: core.foldText('Việt').folded,
      findAll: core.findAll('Tiếng Việt', 'viet'),
      parseDateQuery: dateQuery.parseDateQuery('mai', { locale: 'vi', now, timeZone: 'Asia/Ho_Chi_Minh' }),
      formatDateLabel: core.formatDateLabel('2026-12-25', { locale: 'en', now, timeZone: 'UTC' }),
      dateChipLabel: core.dateChipLabel('2026-12-25', { locale: 'vi' }),
      isOverdue: core.isOverdue('2026-12-20', now, { timeZone: 'UTC' }),
      isIsoDate: core.isIsoDate('2026-12-25'),
      docMentions: core.docMentions(value),
      docTodos: core.docTodos(value),
      chipAsText: core.chipAsText({ kind: 'date', id: '2026-12-25' }),
    };
  });

  expect(atCall).toEqual([]);
  expect(results).toEqual({
    textStats: { words: 4, characters: 17, readingMinutes: 1 },
    docStats: { words: 10, characters: 39, readingMinutes: 1 },
    foldText: 'viet',
    findAll: [{ from: 6, to: 10 }],
    parseDateQuery: [{ iso: '2026-12-22', label: 'Ngày mai' }],
    formatDateLabel: 'Fri 25 Dec',
    dateChipLabel: 'Thứ 6, 25/12/2026',
    isOverdue: true,
    isIsoDate: true,
    docMentions: [
      { kind: 'user', id: 'u-1', label: 'An' },
      { kind: 'date', id: '2026-12-25', label: 'Thứ 6, 25/12' },
    ],
    docTodos: [
      {
        text: 'Gọi @An @Thứ 6, 25/12',
        checked: false,
        dates: ['2026-12-25'],
        mentions: [{ kind: 'user', id: 'u-1', label: 'An' }],
      },
    ],
    chipAsText: '2026-12-25',
  });
});

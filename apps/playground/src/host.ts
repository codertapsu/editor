import { foldText } from '@codertapsu/editor-core';
import type {
  EditorHost,
  HistoryEntry,
  HistoryProvider,
  MentionCandidate,
  MentionSource,
  ReferenceItem,
  ReferenceProvider,
  ReferenceState,
  TodoAction,
} from '@codertapsu/editor-react';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import type { JSONContent } from '@tiptap/core';

import { sampleDocument } from './sample';
import { editorLanguage, onSettingsChange, param, rememberParam } from './settings';
import { storeUpload } from './uploads';

/** The largest file the playground keeps: Cache Storage holds more, but a demo needs no more. */
const MAX_UPLOAD = 10 * 1024 * 1024;

/** A made-up task or note: what search lists, and what resolve says of it now. */
interface Made extends ReferenceItem {
  status?: ReferenceState['status'];
  /** Moved where the reader may not follow: resolve says they have no access. */
  private?: boolean;
}

/**
 * Made-up tasks: some done or closed, and one the reader can no longer see, which search still lists
 * here, as if it had just been moved, so that its chip shows how one reads then. A to-do made a task
 * ("Create task") joins them, first, for the page's life.
 */
const TASKS: Made[] = [
  { id: '101', label: 'Plan the spring launch', detail: 'Website', status: 'open' },
  { id: '102', label: 'Write the release notes', detail: 'Website', status: 'done' },
  { id: '103', label: 'Order the banners', detail: 'Events', status: 'closed' },
  { id: '104', label: 'Book a room for the workshop', detail: 'Events', status: 'open' },
  { id: '105', label: 'Chuẩn bị báo cáo quý', detail: 'Kế toán', status: 'open' },
  { id: '106', label: 'Sửa lỗi đăng nhập', detail: 'Ứng dụng', status: 'done' },
  { id: '107', label: 'Translate the help pages', detail: 'Website', status: 'open' },
  { id: '108', label: 'Review the budget', detail: 'Moved to a private project', private: true },
];

/** Made-up notes. */
const NOTES: readonly Made[] = [
  { id: '201', label: 'Meeting notes, Monday', detail: 'Team' },
  { id: '202', label: 'Launch checklist', detail: 'Website' },
  { id: '203', label: 'Ghi chú họp tuần', detail: 'Nhóm' },
  { id: '204', label: 'Ideas for the next release' },
  { id: '205', label: 'How we review code', detail: 'Handbook' },
];

/** A network's pause, so the editor's lists and chips are seen waiting. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

const folded = (text: string): string => foldText(text).folded;

/**
 * A provider over made-up items, as a host's would be over its API: search finds the items with every
 * word typed in their title, their second line or their number, without accents ("bao cao" finds "báo
 * cáo"), and lists the first ones for an empty query, as recent items; resolve says, a moment later,
 * each item's title and status now, or that the reader has no access; parseUrl reads an item's number
 * from its address on a made-up site (`https://example.com/tasks/101`, `/notes/201`), so a link to it
 * pasted alone becomes its chip.
 */
function madeUpProvider(items: readonly Made[], path: 'tasks' | 'notes'): ReferenceProvider {
  const address = new RegExp(`^https://example\\.com/${path}/([^/?#]+)$`, 'u');
  return {
    parseUrl: (url) => address.exec(url)?.[1] ?? null,
    search: async (query, { signal }) => {
      await pause(150, signal);
      const words = folded(query).split(/\s+/).filter(Boolean);
      return items
        .filter((item) => words.every((word) => folded(`${item.label} ${item.detail ?? ''} ${item.id}`).includes(word)))
        .slice(0, 8)
        .map(({ id, label, detail }) => ({ id, label, ...(detail ? { detail } : {}) }));
    },
    resolve: async (ids, { signal }) => {
      await pause(400, signal);
      const states: Record<string, ReferenceState> = {};
      for (const id of ids) {
        const item = items.find((candidate) => candidate.id === id);
        if (item) {
          states[id] = item.private
            ? { access: false }
            : { access: true, label: item.label, ...(item.status ? { status: item.status } : {}) };
        }
      }
      return states;
    },
  };
}

/** Whom "@" lists: made-up people. */
const PEOPLE: MentionCandidate[] = [
  { id: 'an', name: 'An Nguyễn' },
  { id: 'binh', name: 'Bình Trần' },
  { id: 'chi', name: 'Chi Lê' },
  { id: 'dung', name: 'Dũng Phạm' },
  { id: 'emma', name: 'Emma Wilson' },
  { id: 'hana', name: 'Hana Sato' },
  { id: 'lucas', name: 'Lucas Martin' },
  { id: 'mai', name: 'Mai Võ' },
];

let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * What a chip's Open would do in an app (go to the task, the note, the person's profile), said in a
 * notice at the top of the page instead. The notice is put in the page the first time.
 */
function openReference({ kind, id }: { kind: string; id: string }): void {
  const named =
    kind === 'task'
      ? TASKS.find((task) => task.id === id)?.label
      : kind === 'note'
        ? NOTES.find((note) => note.id === id)?.label
        : PEOPLE.find((person) => person.id === id)?.name;
  let notice = document.getElementById('pg-notice');
  if (!notice) {
    notice = document.body.appendChild(document.createElement('p'));
    notice.id = 'pg-notice';
    notice.className = 'pg-notice';
    notice.setAttribute('role', 'status');
  }
  const shown = notice;
  // Said once the region is in the page, which a screen reader hears only then.
  requestAnimationFrame(() => {
    shown.textContent = `An app would open ${kind === 'user' ? 'the profile of' : `the ${kind}`} ${named ? `“${named}”` : id} here.`;
  });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    shown.textContent = '';
  }, 5000);
}

/** How the playground's to-do action ends: as an app's would, failing, or cancelled in the app's own sheet. */
export type TodoOutcome = 'succeed' | 'fail' | 'cancel';
export const TODO_OUTCOMES: readonly TodoOutcome[] = ['succeed', 'fail', 'cancel'];

let todoOutcome: TodoOutcome = param('todo-action', TODO_OUTCOMES) ?? 'succeed';
let tasksMade = 0;

/** How the next run of "Create task" ends. */
export const todoActionOutcome = (): TodoOutcome => todoOutcome;

/** Sets how the next runs of "Create task" end, kept in the page's address (`?todo-action=fail`, `cancel`). */
export function setTodoActionOutcome(next: TodoOutcome): void {
  todoOutcome = next;
  rememberParam('todo-action', next === 'succeed' ? null : next);
}

/**
 * "Create task", for a to-do: a task made of it, as an app would make one on its server, with no
 * network here. About half a second later it gives back the new task's chip, titled with the to-do's
 * own line cut at 80 characters, which the made-up tasks then list and resolve; or, as the editor
 * page's "To-do action" setting asks, it fails, or the person cancels it in the app's own sheet (an
 * AbortError). Its label is in the editor's language.
 */
const createTask: TodoAction = {
  id: 'create-task',
  get label() {
    return editorLanguage() === 'vi' ? 'Tạo việc' : 'Create task';
  },
  icon: 'task_alt',
  run: (todo) => {
    const outcome = todoOutcome;
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (outcome === 'fail') {
          reject(new Error('The made-up server could not make the task.'));
          return;
        }
        if (outcome === 'cancel') {
          reject(new DOMException('Closed without making the task.', 'AbortError'));
          return;
        }
        tasksMade += 1;
        const task: Made = {
          id: `${Date.now().toString(36)}-${tasksMade}`,
          label: Array.from(todo.text).slice(0, 80).join('').trim() || 'Untitled task',
          detail: 'From a to-do',
          status: 'open',
        };
        TASKS.unshift(task);
        resolve({ kind: 'task', id: task.id, label: task.label });
      }, 500);
    });
  },
};

/**
 * What the playground lends its editors, as an app would: the reader's language, uploads (kept in this
 * browser, see uploads.ts), their size limit, where the recent emoji are kept, Beautify's formatter,
 * made-up tasks and notes to link, with what a chip's Open would do, editor-core's Markdown, which
 * reads pasted Markdown as structure and lets a note go out as Markdown, and "Create task" for a
 * to-do. The editor loads Markdown the first time it is needed, with marked, which the playground
 * installs for it.
 */
export const host: EditorHost = {
  i18n: { locale: editorLanguage, subscribe: onSettingsChange },
  upload: storeUpload,
  maxFileSize: () => MAX_UPLOAD,
  storage: window.localStorage,
  codeFormatter: prettierFormatter,
  references: { task: madeUpProvider(TASKS, 'tasks'), note: madeUpProvider(NOTES, 'notes') },
  openReference,
  markdown: () => import('@codertapsu/editor-core/markdown'),
  todoActions: [createTask],
};

/** Whom "@" lists: made-up people. */
export const people: MentionSource = { initialData: PEOPLE };

/** How long the playground's versions take to answer, as a server would. */
const VERSIONS_LATENCY = 300;

/** What `answer` gives, a moment later, as from a server; rejected with the abort's reason once `signal` aborts. */
function later<T>(answer: () => T, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      try {
        resolve(answer());
      } catch (error) {
        reject(error);
      }
    }, VERSIONS_LATENCY);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** The tour as it was being written: its first `blocks` blocks. */
function tourSoFar(blocks: number): JSONContent {
  const tour = sampleDocument();
  return { ...tour, content: tour.content?.slice(0, blocks) };
}

/** `days` days before today, at `hours`:`minutes` on the reader's clock. */
function daysAgo(days: number, hours: number, minutes: number): Date {
  const at = new Date();
  at.setDate(at.getDate() - days);
  at.setHours(hours, minutes, 0, 0);
  return at;
}

/**
 * A note's versions, kept as an app's server would keep them (EditorHost.history), in memory for the
 * editor page: three of the tour as it was being written, by made-up people, then one each time "Save
 * this version" or a restore asks for one, of the document the page shows then (`follow`). They go
 * with the page. Each answer comes a moment later, and a request the editor aborts ends there.
 */
function createVersions(): HistoryProvider & { follow(doc: JSONContent): void } {
  let current = sampleDocument();
  let made = 0;
  // Newest first, as the editor lists them; `at` both ways a host may give it.
  const kept: { entry: HistoryEntry; doc: JSONContent }[] = [
    {
      entry: {
        id: 'before-blocks',
        at: Date.now() - 60 * 60 * 1000,
        author: 'Chi Lê',
        reason: 'manual',
        name: 'Before the blocks',
      },
      doc: tourSoFar(12),
    },
    {
      entry: { id: 'automatic', at: daysAgo(1, 16, 40).toISOString(), author: 'Bình Trần', reason: 'automatic' },
      doc: tourSoFar(8),
    },
    {
      entry: { id: 'created', at: daysAgo(3, 9, 12).getTime(), author: 'An Nguyễn', reason: 'created' },
      doc: tourSoFar(2),
    },
  ];

  return {
    list: ({ signal }) => later(() => kept.map((version) => version.entry), signal),
    load: (id, { signal }) =>
      later(() => {
        const version = kept.find((each) => each.entry.id === id);
        if (!version) {
          throw new Error(`No version ${id}`);
        }
        return structuredClone(version.doc);
      }, signal),
    // The document as it is when asked: before a restore, what the restore replaces.
    checkpoint: ({ name, reason }) => {
      const doc = structuredClone(current);
      return later(() => {
        made += 1;
        kept.unshift({
          entry: { id: `kept-${made}`, at: new Date().toISOString(), author: 'An Nguyễn', reason, name },
          doc,
        });
      });
    },
    follow: (doc) => {
      current = doc;
    },
  };
}

/** The note's versions on the editor page, which follows its document (`follow`). */
export const versions = createVersions();

/** The editor page's host: the playground's, with the note's versions, so a note offers Version history. */
export const editorPageHost: EditorHost = { ...host, history: versions };

/** The editor's placeholder, in its language. */
export const placeholderIn = (language: string): string => (language === 'vi' ? 'Viết gì đó…' : 'Write something…');

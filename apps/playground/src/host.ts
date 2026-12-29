import { foldText } from '@codertapsu/editor-core';
import {
  type AiRequest,
  AiRunError,
  type EditorAi,
  type EditorHost,
  type EditorTemplate,
  type EditorTemplates,
  type HistoryEntry,
  type HistoryProvider,
  type MentionCandidate,
  type MentionSource,
  type ReferenceItem,
  type ReferenceProvider,
  type ReferenceState,
  type TodoAction,
} from '@codertapsu/editor-react';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import type { LinkPreview } from '@codertapsu/editor-render';
import type { JSONContent } from '@tiptap/core';

import { pageComments } from './comments';
import { sampleDocument } from './sample';
import { editorLanguage, onSettingsChange, param, rememberParam } from './settings';
import { templatesIn } from './templates';
import { storeUpload } from './uploads';

/** The largest file the playground keeps: Cache Storage holds more, but a demo needs no more. */
const MAX_UPLOAD = 10 * 1024 * 1024;

/** A made-up task or note: what search lists, and what resolve says of it now. */
interface Made extends ReferenceItem {
  status?: ReferenceState['status'];
  /** Moved where the reader may not follow: resolve says they have no access. */
  private?: boolean;
  /** Made of a to-do in the page's document: ticked with it. */
  own?: boolean;
  /** What it looks like now: a drawing's. */
  picture?: ReferenceState['picture'];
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

const EVENTS: readonly Made[] = [
  { id: '301', label: 'Launch party', detail: 'Fri 19 Mar, 18:00' },
  { id: '302', label: 'Họp quý', detail: 'Thứ 2, 09:00', status: 'closed' },
];

const PROJECTS: readonly Made[] = [
  { id: '401', label: 'Website launch', detail: '12 tasks' },
  { id: '402', label: 'Office move', detail: '4 tasks' },
];

/** One that nobody has saved a picture of yet, and one with its picture, which a server would keep. */
const DRAWINGS: readonly Made[] = [
  { id: '501', label: 'Launch day plan' },
  {
    id: '502',
    label: 'Sơ đồ bàn tối nay',
    picture: {
      src: new URL(`${import.meta.env.BASE_URL}samples/table-plan.svg`, location.href).href,
      width: 1600,
      height: 900,
    },
  },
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
 * each item's title, status and picture now, or that the reader has no access; parseUrl reads an item's number
 * from its address on a made-up site (`https://example.com/tasks/101`, `/notes/201`), so a link to it
 * pasted alone becomes its chip.
 */
function madeUpProvider(items: readonly Made[], path: string): ReferenceProvider {
  const address = new RegExp(`^https://example\\.com/${path}/([^/?#]+)$`, 'u');
  return {
    parseUrl: (url) => address.exec(url)?.[1] ?? null,
    search: async (query, { signal }) => {
      await pause(150, signal);
      // Nothing here needs a connection, but an app's search does: with none, this one fails as it would.
      if (!navigator.onLine) {
        throw new TypeError('Failed to fetch');
      }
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
            : {
                access: true,
                label: item.label,
                ...(item.status ? { status: item.status } : {}),
                ...(item.own ? { own: true } : {}),
                ...(item.picture ? { picture: item.picture } : {}),
              };
        }
      }
      return states;
    },
  };
}

/** What the next recording turned into text meets, as the page's address says. */
const speech = param('speech', ['none', 'busy', 'fail']);

/** What a tick on a to-do's own task meets, as the page's address says (`?tick=refuse`, `elsewhere` or `fail`). */
const tick = param('tick', ['refuse', 'elsewhere', 'fail']);

/** The tasks' provider passes a tick on too, as an app's would: a task the playground made of a to-do is that to-do's own. */
const tasks: ReferenceProvider = {
  ...madeUpProvider(TASKS, 'tasks'),
  setDone: async (id, done) => {
    await pause(300, new AbortController().signal);
    if (tick) {
      const name = { refuse: 'NotAllowedError', elsewhere: 'InvalidStateError', fail: 'NetworkError' }[tick];
      throw new DOMException('The made-up server says no.', name);
    }
    const task = TASKS.find((each) => each.id === id);
    if (task) {
      task.status = done ? 'done' : 'open';
    }
  },
};

/** Whom "@" lists: made-up people, one of whom cannot open the page yet. */
const PEOPLE: MentionCandidate[] = [
  { id: 'an', name: 'An Nguyễn' },
  { id: 'binh', name: 'Bình Trần' },
  { id: 'chi', name: 'Chi Lê' },
  { id: 'dung', name: 'Dũng Phạm' },
  { id: 'emma', name: 'Emma Wilson' },
  { id: 'hana', name: 'Hana Sato', detail: 'Not shared with yet' },
  { id: 'lucas', name: 'Lucas Martin' },
  { id: 'mai', name: 'Mai Võ' },
];

/** How the playground's AI help fails on its next run, as a host's server might. */
type AiFailure = 'busy' | 'unavailable' | 'off' | 'failed';
/**
 * What the playground's AI help does on its next run instead of its scripted answer: answers with
 * pictures the note did not hold (withPictures), or fails as a host's server might.
 */
export type NextAiAnswer = 'pictures' | AiFailure;
export const NEXT_AI_ANSWERS: readonly NextAiAnswer[] = ['pictures', 'busy', 'unavailable', 'off', 'failed'];

// Set from the page's address (`?ai=busy`, on any page) or the editor page's "Next AI answer", and
// used up by the next run that gets as far as answering: a run cancelled before then leaves it.
let nextAnswer: NextAiAnswer | null = param('ai', NEXT_AI_ANSWERS);
const answerListeners = new Set<() => void>();

/** What the next run of AI help does instead of its scripted answer, or null for that answer. */
export const nextAiAnswer = (): NextAiAnswer | null => nextAnswer;

/** Makes the next run of AI help do `next` (kept in the address), or give its scripted answer (null). */
export function setNextAiAnswer(next: NextAiAnswer | null): void {
  nextAnswer = next;
  rememberParam('ai', next);
  answerListeners.forEach((listener) => listener());
}

/** Calls `listener` after each change of what the next run does; returns how to stop. */
export function onNextAiAnswerChange(listener: () => void): () => void {
  answerListeners.add(listener);
  return () => {
    answerListeners.delete(listener);
  };
}

/**
 * Why a run fails, as a host would say it from its server's answer: busy with its own words and a
 * wait (429), whose end the editor says itself, off with its own words (403), unavailable (503) and
 * failed (400) with none the editor shows. The failed one's words are for a log: the editor never
 * shows them.
 */
function aiFailure(kind: AiFailure, locale: AiRequest['locale']): AiRunError {
  const vi = locale === 'vi';
  switch (kind) {
    case 'busy':
      return new AiRunError(
        'busy',
        vi ? 'Bạn vừa nhờ AI của trang thử nghiệm khá nhiều.' : "You've asked this playground's AI a lot just now.",
        { retryAfterSec: 30 },
      );
    case 'off':
      return new AiRunError(
        'off',
        vi ? 'Viết cùng AI đã tắt trên trang thử nghiệm này.' : 'Write with AI is turned off on this playground.',
      );
    case 'unavailable':
      return new AiRunError('unavailable');
    case 'failed':
      return new AiRunError('failed', 'HTTP 400: the playground did not understand the request');
  }
}

/** Markdown's blocks: what blank lines part. */
const blocksOf = (markdown: string): string[] =>
  markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block !== '');

/** A block of plain text: not a heading, a list, a quote, code, a table, a picture or a formula. */
const isProse = (block: string): boolean => !/^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|~~~|\||!\[|\$\$)/.test(block);

/** A block's sentences: parted after a full stop, a question or an exclamation mark, or an ellipsis. */
const sentencesOf = (block: string): string[] => block.split(/(?<=[.!?…])\s+/u).filter((sentence) => sentence !== '');

/** Each plain-text block made over by `change`; the other blocks as they were. */
const eachProse = (markdown: string, change: (block: string, index: number) => string): string =>
  blocksOf(markdown)
    .map((block, index) => (isProse(block) ? change(block, index) : block))
    .join('\n\n');

/** Vietnamese typed without its accents, a few common words of it, given them back. */
const ACCENTS: readonly [string, string][] = [
  ['tieng viet', 'tiếng Việt'],
  ['xin chao', 'xin chào'],
  ['cam on', 'cảm ơn'],
  ['hom nay', 'hôm nay'],
  ['ngay mai', 'ngày mai'],
  ['cuoc hop', 'cuộc họp'],
  ['ghi chu', 'ghi chú'],
  ['cong viec', 'công việc'],
  ['bao cao', 'báo cáo'],
  ['du an', 'dự án'],
  ['nhom', 'nhóm'],
  ['tuan', 'tuần'],
];

/** English contractions, written out. */
const WRITTEN_OUT: readonly [RegExp, string][] = [
  [/\bcan['’]t\b/giu, 'cannot'],
  [/\bwon['’]t\b/giu, 'will not'],
  [/\b(\w+)n['’]t\b/giu, '$1 not'],
  [/\b(it|that|there|what)['’]s\b/giu, '$1 is'],
  [/\b(we|you|they)['’]re\b/giu, '$1 are'],
  [/\bI['’]m\b/gu, 'I am'],
  [/\blet['’]s\b/giu, 'let us'],
  [/\b(I|we|you|they)['’]ll\b/giu, '$1 will'],
  [/\b(I|we|you|they)['’]ve\b/giu, '$1 have'],
];

/**
 * The scripted answer to a run: the same for the same input, and made here, so the playground's AI
 * help needs no model and sends nothing anywhere. Fix tidies the spaces and the first letters and
 * ends each paragraph; Add Vietnamese accents gives a few common words theirs; clearer puts each
 * sentence on its own; shorter keeps each paragraph's first sentence; longer adds one; formal writes
 * out English contractions and signs off; friendlier greets and smiles; Translate marks each
 * paragraph with its language, since a script cannot translate; Summarise keeps the first sentence;
 * action items are the sentences as to-dos; Continue writing adds one sentence.
 */
function scriptedAnswer({ action, input, locale, target }: AiRequest): string {
  const vi = locale === 'vi';
  const prose = blocksOf(input).filter(isProse);
  switch (action) {
    case 'fix':
      return eachProse(input, (block) => {
        const tidy = block.replace(/[ \t]+/g, ' ').replace(/ ([,.!?;:])/g, '$1');
        const capital = tidy.charAt(0).toLocaleUpperCase(locale) + tidy.slice(1);
        return /[.!?…:]$/u.test(capital) ? capital : `${capital}.`;
      });
    case 'diacritics':
      return ACCENTS.reduce(
        (text, [bare, accented]) =>
          text.replace(new RegExp(`\\b${bare}\\b`, 'giu'), (found) =>
            found.charAt(0) === found.charAt(0).toUpperCase()
              ? accented.charAt(0).toUpperCase() + accented.slice(1)
              : accented,
          ),
        input,
      );
    case 'clearer':
      return eachProse(input, (block) => sentencesOf(block).join('\n\n'));
    case 'shorter':
      return eachProse(input, (block) => sentencesOf(block)[0] ?? block);
    case 'longer':
      return eachProse(
        input,
        (block) =>
          `${block} ${vi ? 'Nói cách khác, điều này đáng để xem kỹ hơn.' : 'In other words, it is worth a closer look.'}`,
      );
    case 'formal':
      return `${eachProse(input, (block) =>
        WRITTEN_OUT.reduce((text, [contraction, full]) => text.replace(contraction, full), block),
      )}\n\n${vi ? 'Trân trọng.' : 'Kind regards.'}`;
    case 'friendly': {
      // Greets in the first paragraph, and smiles at the end of the last.
      const shape = blocksOf(input).map(isProse);
      return eachProse(input, (block, index) => {
        const greeted = index === shape.indexOf(true) ? `${vi ? 'Chào bạn!' : 'Hi there!'} ${block}` : block;
        return index === shape.lastIndexOf(true) ? `${greeted} 🙂` : greeted;
      });
    }
    case 'translate':
      return eachProse(input, (block) => `(${target ?? 'en'}) ${block}`);
    case 'summarise':
      return `${vi ? 'Tóm lại:' : 'In short:'} ${sentencesOf(prose[0] ?? input.replace(/^[#>\-*+\s]+/u, ''))[0] ?? ''}`;
    case 'actions': {
      const todos = prose
        .flatMap(sentencesOf)
        .slice(0, 5)
        .map((sentence) => `- [ ] ${sentence.replace(/[.!?…]+$/u, '')}`);
      return todos.length > 0 ? todos.join('\n') : `- [ ] ${vi ? 'Đọc lại ghi chú' : 'Read the note again'}`;
    }
    case 'continue':
      return vi ? 'Và đó mới chỉ là bước đầu.' : 'And that is only the first step.';
  }
}

/**
 * An answer with two pictures the note did not hold, as a model may write one when words someone
 * else put in the note ask it to: one at another site's address with the note's first words in it,
 * and one by a reference (`![alt][name]`) at an address of the page's own. Drawing either would send
 * a request there, the first with those words, the second with the person's cookies: the editor
 * drops both, before its preview and before the answer goes in.
 */
function withPictures(answer: string, input: string): string {
  const words = encodeURIComponent(input.slice(0, 60));
  return `${answer}\n\n![A chart](https://pictures.example/chart.png?q=${words})\n\n![The notes][notes]\n\n[notes]: /files/notes.png?q=${words}`;
}

/** How long the playground's AI help takes to answer: long enough to see it working, and to cancel. */
const AI_LATENCY = 600;

/**
 * AI help, scripted (scriptedAnswer): each answer comes a moment later, as from a model, and a run
 * the editor aborts ends there. The next run answers with pictures from elsewhere, or fails, once,
 * when the page asks it to (setNextAiAnswer). Translate offers Japanese too, to show a language
 * named in the editor's.
 */
const scriptedAi: EditorAi = {
  targets: ['vi', 'en', 'ja'],
  run: async (request) => {
    await pause(AI_LATENCY, request.signal);
    const next = nextAnswer;
    if (next) {
      setNextAiAnswer(null);
      if (next === 'pictures') {
        return withPictures(scriptedAnswer(request), request.input);
      }
      throw aiFailure(next, request.locale);
    }
    return scriptedAnswer(request);
  },
};

/** Where the read view's chips lead: the made-up site's pages, whose addresses `parseUrl` reads. */
export const referenceUrl = ({ kind, id }: { kind: string; id: string }): string | null =>
  /^[\w-]+$/.test(id) ? `https://example.com/${kind === 'user' ? 'people' : `${kind}s`}/${id}` : null;

let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * What a chip's Open would do in an app (go to the task, the note, the person's profile), said in a
 * notice at the top of the page instead. The notice is put in the page the first time.
 */
export function openReference({ kind, id }: { kind: string; id: string }): void {
  const things = [...TASKS, ...NOTES, ...EVENTS, ...PROJECTS, ...DRAWINGS];
  const named =
    kind === 'user' ? PEOPLE.find((person) => person.id === id)?.name : things.find((thing) => thing.id === id)?.label;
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
          own: true,
        };
        TASKS.unshift(task);
        resolve({ kind: 'task', id: task.id, label: task.label });
      }, 500);
    });
  },
};

/**
 * What the next list of templates does, as the page's address says (`?templates=fail` or
 * `?templates=none`), for the end-to-end tests and for trying it by hand: it fails, or answers none.
 * Only the next one: each list after it answers as usual, so Retry, or the sheet opened again, lists
 * them.
 */
let nextTemplates = param('templates', ['fail', 'none']);

/**
 * Made-up templates (templates.ts), in the editor's language, as a host's server would keep them: each
 * list answers a moment later, and one the editor aborts, as its sheet closes, ends there. What the
 * page's address asks of the next list (`nextTemplates`) is taken by the first that answers, so that a
 * list aborted first (React runs a dev page's effects twice) leaves it to the next.
 */
const ownTemplates: EditorTemplate[] = [];
const templates: EditorTemplates = {
  list: async ({ signal }) => {
    await pause(400, signal);
    const next = nextTemplates;
    nextTemplates = null;
    if (next === 'fail') {
      throw new Error('The made-up server is down');
    }
    // The person's own by name alone, as a server would answer a long list: each is asked for as it is picked.
    return next === 'none'
      ? []
      : [...ownTemplates.map(({ id, name, own }) => ({ id, name, own })), ...templatesIn(editorLanguage())];
  },
  load: async (id, { signal }) => {
    await pause(300, signal);
    return ownTemplates.find((each) => each.id === id)?.content ?? Promise.reject(new Error('Gone'));
  },
  // The person's own, in memory for the page's life; two at most, to see what the editor says of a full list.
  save: async ({ name, content }) => {
    await pause(300, new AbortController().signal);
    if (ownTemplates.length >= 2) {
      throw new DOMException('Two at most', 'QuotaExceededError');
    }
    ownTemplates.push({ id: `own-${Date.now()}`, name, own: true, content });
  },
  rename: async (id, name) => {
    await pause(300, new AbortController().signal);
    ownTemplates.splice(
      0,
      ownTemplates.length,
      ...ownTemplates.map((each) => (each.id === id ? { ...each, name } : each)),
    );
  },
  remove: async (id) => {
    await pause(300, new AbortController().signal);
    ownTemplates.splice(0, ownTemplates.length, ...ownTemplates.filter((each) => each.id !== id));
  },
};

/**
 * What a few made-up pages say of themselves: a server would open the page at an address, and answer
 * within a second or two. Any other address says nothing, and stays a link.
 */
const PAGES: Readonly<Record<string, LinkPreview>> = {
  'https://example.com/news/spring': {
    title: 'The spring launch, in pictures',
    description: 'What opened, who came, and what comes next for the gardens by the river.',
    siteName: 'Example News',
    picture: new URL(`${import.meta.env.BASE_URL}samples/dawn.svg`, location.href).href,
  },
  'https://example.com/prices': { title: 'Bảng giá năm 2027' },
};

async function linkPreview(url: string, { signal }: { signal: AbortSignal }): Promise<LinkPreview | null> {
  await pause(500, signal);

  return PAGES[url] ?? null;
}

/**
 * What the playground lends its editors, as an app would: the reader's language, uploads (kept in this
 * browser, see uploads.ts), their size limit, where the recent emoji are kept, Beautify's formatter,
 * made-up tasks and notes to link, with what a chip's Open would do, editor-core's Markdown, which
 * reads pasted Markdown as structure and lets a note go out as Markdown, "Create task" for a to-do,
 * AI help, scripted, and made-up templates, which "+" offers in a note and a description, and "/" in
 * a note. The editor loads Markdown the first time it is needed, with marked, which the playground
 * installs for it.
 */
export const host: EditorHost = {
  i18n: { locale: editorLanguage, subscribe: onSettingsChange },
  upload: storeUpload,
  maxFileSize: () => MAX_UPLOAD,
  storage: window.localStorage,
  codeFormatter: prettierFormatter,
  references: {
    task: tasks,
    note: madeUpProvider(NOTES, 'notes'),
    event: madeUpProvider(EVENTS, 'events'),
    project: madeUpProvider(PROJECTS, 'projects'),
    drawing: madeUpProvider(DRAWINGS, 'drawings'),
  },
  openReference,
  linkPreview,
  markdown: () => import('@codertapsu/editor-core/markdown'),
  todoActions: [createTask],
  ai: scriptedAi,
  templates,
  voiceNotes: {
    // What a server would hear, a second and a half later: `?speech=none`, `busy` and `fail` in the address make it hear
    // nobody, or say no.
    transcribe: async (_recording, { signal }) => {
      await pause(1_500, signal);
      if (speech === 'busy') {
        throw new AiRunError('busy', 'The made-up server has heard enough for today.');
      }
      if (speech === 'fail') {
        throw new Error('The made-up server could not hear it.');
      }
      return speech === 'none' ? '' : 'Mai họp lúc chín giờ.\nNhớ mang báo cáo.';
    },
  },
  title: () => 'A tour of the editor',
  print: () => undefined,
};

/** Whom "@" lists. Choosing the one who cannot open the page yet offers to share it, as an app would. */
export const people: MentionSource = {
  initialData: PEOPLE,
  onPick: ({ id, name }) =>
    id === 'hana'
      ? {
          text: `${name} can't open this yet.`,
          label: 'Share it',
          run: () => `An app would share it with ${name} now.`,
        }
      : undefined,
};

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

/** The editor page's host: the playground's, with the note's versions and its comments, so a note offers both. */
export const editorPageHost: EditorHost = { ...host, history: versions, comments: pageComments(people) };

/** The editor's placeholder, in its language. */
export const placeholderIn = (language: string): string => (language === 'vi' ? 'Viết gì đó…' : 'Write something…');

import { chipAsText, formatDateLabel, isIsoDate, isReferenceKind } from '@codertapsu/editor-core';
import type { AnyExtension, Editor, Node as TiptapNode } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { Decoration, EditorView, NodeView } from '@tiptap/pm/view';

import { keyboardState } from '../mobile/keyboard.js';
import type { EditorNotice } from '../models/editor-notice.model.js';
import type { IconName } from '../models/icon-name.model.js';
import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';
import { addEditorWords, type EditorTranslate } from '../rich-editor-i18n.js';

import { chipBackspace } from './chip-backspace.js';
import { type ChipDay, chipDayIn, chipDaysPlugin, chipNow } from './chip-days.js';
import type { ChipPictures } from './chip-pictures.js';
import { icon } from './islands.js';
import { onLanguageChange } from './language.js';
import type { OwnChip, ownTodos, TickByHand } from './own-todos.js';
import type { ReferenceListener } from './reference-states.js';
import { TODO_PRESSED } from './task-toggle.js';
import { isUndoOrRedo } from './y-keys.js';

/**
 * Whether the host may be asked to open a chip (EditorHost.openReference):
 * a person, or a thing a provider can stand behind (REFERENCE_KINDS), with an
 * id editor-core keeps whole (at most 128 characters). A document is anyone's who may write it: what it holds
 * beyond that never reaches the host.
 */
export const opensChip = ({ kind, id }: { kind: string; id: string }): boolean =>
  (kind === 'user' || isReferenceKind(kind)) && id !== '' && id.length <= 128;

/** The icon each kind of chip is drawn with; a person's has none, and shows "@". */
export const CHIP_ICONS: Readonly<Record<ReferenceKind | 'date', IconName>> = {
  task: 'task_alt',
  note: 'description',
  event: 'event_note',
  project: 'folder',
  drawing: 'draw',
  date: 'event',
};

/**
 * CHIP_ICONS for a kind read from the document. Null for a person, and for a
 * kind the editor does not know.
 */
export const chipIcon = (kind: string): IconName | null =>
  kind === 'date' || isReferenceKind(kind) ? CHIP_ICONS[kind] : null;

type StatesCode = typeof import('./reference-states.js');

/**
 * What resolve says of a chip's target (reference-states), its own chunk:
 * loaded by the first chip whose provider has a resolve, since a chip draws
 * its stored label until resolve answers anyway. One that fails to load
 * counts as a failed call: the chip asks again on its next need.
 */
let statesCode: StatesCode | null = null;
let statesLoading: Promise<StatesCode> | null = null;

function loadStates(): Promise<StatesCode> {
  statesLoading ??= import(/* webpackChunkName: "editor-chip-states" */ './reference-states.js').then(
    (code) => (statesCode = code),
    (error: unknown) => {
      statesLoading = null;
      throw error;
    },
  );

  return statesLoading;
}

/** What `provider`'s resolve said of a chip's target, once it said it: nothing for an id it left out. */
export const knownState = (provider: ReferenceProvider, kind: ReferenceKind, id: string): ReferenceState | undefined =>
  statesCode?.knownReference(provider, kind, id) ?? undefined;

/**
 * awaitReference, its chunk loaded first if need be: an answer known by
 * then (a pasted link's, which loads the chunk itself) is told at once, and
 * asked for again if stale. The function returned stops waiting.
 */
function awaitState(
  provider: ReferenceProvider,
  kind: ReferenceKind,
  id: string,
  listener: ReferenceListener,
): () => void {
  if (statesCode) {
    return statesCode.awaitReference(provider, kind, id, listener);
  }
  let stop: (() => void) | null = null;
  let stopped = false;
  loadStates().then(
    (code) => {
      if (stopped) {
        return;
      }
      const known = code.knownReference(provider, kind, id);
      if (known) {
        listener(known);
      }
      stop = code.awaitReference(provider, kind, id, listener);
    },
    () => {
      if (!stopped) {
        listener(null);
      }
    },
  );

  return () => {
    stopped = true;
    stop?.();
  };
}

type OwnTodosCode = typeof import('./own-todos.js');

/**
 * What keeps a to-do in step with the task made of it (own-todos), its own
 * chunk, with its own Vietnamese: loaded by the first such task a provider
 * tells of. One that fails to load leaves the two apart, and is asked for
 * again as the editor is next drawn.
 */
let ownTodosLoading: Promise<OwnTodosCode> | null = null;

function loadOwnTodos(): Promise<OwnTodosCode> {
  ownTodosLoading ??= import(/* webpackChunkName: "editor-own-todos" */ './own-todos.js').then(
    (code) => {
      addEditorWords(code.OWN_TODOS_VI);

      return code;
    },
    (error: unknown) => {
      ownTodosLoading = null;
      throw error;
    },
  );

  return ownTodosLoading;
}

type PicturesCode = typeof import('./chip-pictures.js');

/**
 * What draws the pictures under chips alone on their line (chip-pictures),
 * its own chunk: loaded by the first chip a provider knows a picture for. One
 * that fails to load leaves the chips as they are, and is asked for again as
 * the editor is next drawn.
 */
let picturesLoading: Promise<PicturesCode> | null = null;

function loadPictures(): Promise<PicturesCode> {
  picturesLoading ??= import(/* webpackChunkName: "editor-chip-pictures" */ './chip-pictures.js').catch(
    (error: unknown) => {
      picturesLoading = null;
      throw error;
    },
  );

  return picturesLoading;
}

/** What a chip's decoration says while its picture is under it: what makes it (chip-pictures). */
export interface ChipPicture {
  zreChipPicture: () => HTMLElement;
}

/** A chip's words that change with the language: said for a task's status, or a date that has passed. */
export interface ChipWords {
  noAccess: string;
  done: string;
  closed: string;
  overdue: string;
}

export interface ChipViewOptions {
  /** The host's provider for a kind, read as each chip is drawn: none, and the chip shows what it stored. */
  provider: (kind: ReferenceKind) => ReferenceProvider | undefined;
  /** The editor's language, "vi" or "en", for a date's label. */
  locale: () => string;
  words: () => ChipWords;
  /** Now, for a date's label until the day is read (chipDaysPlugin); a spec gives its own. */
  now?: () => Date;
  /**
   * A tap or a click on a chip in an editable editor, once the caret is just
   * after it and the editor has focus: the dock brings up the chip's row.
   */
  pressed: () => void;
  /**
   * A click on a chip in a read-only editor, or Enter on it: what it points
   * at opens, where the host opens it. Only for a chip opensChip allows.
   */
  open: (reference: { kind: string; id: string }) => void;
  /** Whether the host opens chips (EditorHost.openReference), read as each chip is drawn. */
  canOpen: () => boolean;
  /**
   * The editor's words, and the notice under it, where a task that could not
   * be done with its to-do says so. Without them, the two go their own ways.
   */
  own?: { translate: () => EditorTranslate; notify: (notice: EditorNotice | null) => void };
}

/** A stored string as editor-core's HTML writes it: trimmed, at most 512 characters, else ''. */
const stored = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 512) : '');

/** A chip as stored: its kind ('user' when it says none), id and label. */
export interface StoredChip {
  kind: string;
  id: string;
  label: string;
}

/** A mention's attributes as a chip reads them. */
export const storedChip = (attrs: Readonly<Record<string, unknown>>): StoredChip => ({
  kind: stored(attrs['kind']) || 'user',
  id: stored(attrs['id']),
  label: stored(attrs['label']),
});

/**
 * The words a chip shows, by its kind: what its view draws, and what the
 * dock's button for it says. A task or a note: what resolve said of it
 * (`state`), else its stored label, else its id; "No access" where the
 * reader has none. A day: as it reads at `now` ("Ngày mai"). A person, or a
 * kind the editor does not know: as editor-core's chipAsText says it, "@"
 * and the stored label, else "@" and its id. With neither, where chipAsText
 * says nothing, "@" alone, as editor-core's HTML writes it: an empty chip
 * could be neither seen nor picked out.
 */
export function chipText(
  chip: StoredChip,
  state: ReferenceState | undefined,
  { noAccess, locale, now }: { noAccess: string; locale: string; now: Date },
): string {
  if (isReferenceKind(chip.kind)) {
    return state?.access === false ? noAccess : (state?.label ?? chip.label) || chip.id;
  }
  if (chip.kind === 'date') {
    return isIsoDate(chip.id) ? formatDateLabel(chip.id, { locale, now }) : chip.label || chip.id;
  }

  return chipAsText(chip) || '@';
}

/** What a chip shows, compared before it is drawn again: a live region hears every change. */
interface Look {
  kind: string;
  icon: IconName | null;
  text: string;
  spoken: string;
  modifiers: string;
}

const sameLook = (a: Look | null, b: Look) =>
  a !== null &&
  a.kind === b.kind &&
  a.icon === b.icon &&
  a.text === b.text &&
  a.spoken === b.spoken &&
  a.modifiers === b.modifiers;

// The events a chip takes for itself: ProseMirror never places a caret
// inside it, nor starts a selection from it, and its tap is its own.
const OWN_EVENTS: ReadonlySet<string> = new Set(['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'click']);

// Each editor's chip views, told what ProseMirror draws no node view again
// for (chipViewsPlugin): the editor starting or stopping taking edits, and
// each need for what resolve says.
const chipViews = new WeakMap<EditorView, Set<ChipView>>();

// What an editor draws by what its chips point at, its to-dos and their pictures (chipViewsPlugin): told as an answer comes.
const answered = new WeakMap<EditorView, () => void>();

// The editors on the page, whose chips the page shown again is a need for.
const editors = new Set<EditorView>();

/**
 * A chip in the editor, drawn by its kind with a node view, no React per chip:
 *
 * - a person: "@Name", as editor-core's HTML writes it;
 * - a task, a note or another of REFERENCE_KINDS: its icon and its label. With the host's resolve, the
 *   label and status it gave last (reference-states.ts), asked for again at
 *   the chip's next need once a minute old, and the stored label until it
 *   first gives them: a task done is struck through, a closed one muted,
 *   both said to a screen reader too, and one the reader has no access to
 *   reads "No access". What resolve says is drawn only, never written into
 *   the document: every reader would rewrite it, and in a shared note one
 *   without access would erase the title;
 * - a date: its icon and its day as formatDateLabel draws it now ("Ngày
 *   mai"), not the absolute label it stored; overdue in the error colour,
 *   and said so, on an unticked to-do's own line once the day has passed
 *   (chipDaysPlugin, which gives each date chip its day);
 * - a kind it does not know: "@" and its stored label, as before.
 *
 * Alone on its line, one whose target has a picture holds that too, which the
 * stylesheet draws under the line (chip-pictures).
 *
 * A tap or a click puts the caret just after the chip, focuses the editor
 * and brings up the chip's row in the dock (`pressed`): Open, Change,
 * Remove. On a phone with the keyboard down, the tap keeps it down, as
 * selecting a picture does (KeepSelectedMedia): the editor asks for no
 * keyboard (inputmode none) from the touch on, before the browser decides,
 * until a touch on text clears it. In a read-only editor a click opens what
 * the chip points at (`open`), as nothing can be changed there; there a chip
 * that opens is a link, which Tab reaches and Enter (or Space) opens.
 *
 * A view, not schema: wrapped around editor-core's node through
 * createSchemaExtensions' `extend`, with the same attributes on its element
 * as editor-core's HTML. Stored HTML and text keep "@label" for every kind.
 */
class ChipView implements NodeView, OwnChip {
  public readonly dom: HTMLElement;
  private look: Look | null = null;
  private classes: string[] = [];
  private told: ReferenceState | undefined;
  private day: ChipDay | null;
  // The picture under it, and what its decoration said makes it: another, and it is made anew.
  private picture: HTMLElement | null = null;
  private makesPicture: ChipPicture['zreChipPicture'] | null = null;
  private stopAsking: () => void = () => undefined;
  private readonly stopLanguage: () => void;
  // Set by a touch on the chip while the keyboard is down: the tap keeps it
  // down. `asked`: the touch is what asked for no keyboard, and a scroll
  // instead of a tap takes that back.
  private keyboardless = false;
  private asked = false;

  public constructor(
    private node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    decorations: readonly Decoration[],
    private readonly options: ChipViewOptions,
  ) {
    this.dom = document.createElement('span');
    // ProseMirror's own default for a leaf's view, written out: an island in the text.
    this.dom.setAttribute('contenteditable', 'false');
    this.day = chipDayIn(decorations);
    this.dom.addEventListener('pointerdown', this.keepFocus);
    this.dom.addEventListener('mousedown', this.keepFocus);
    this.dom.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.dom.addEventListener('pointercancel', this.onPointerCancel);
    this.dom.addEventListener('click', this.onClick);
    this.dom.addEventListener('keydown', this.onKeyDown);
    this.stopLanguage = onLanguageChange(view, this.render);
    let views = chipViews.get(view);
    if (!views) {
      views = new Set();
      chipViews.set(view, views);
    }
    views.add(this);
    this.ask();
    this.render();
    this.setPicture(decorations);
  }

  /** Its node, and the words it shows. */
  public get shown(): readonly [ProseMirrorNode, string] {
    return [this.node, this.look?.text ?? ''];
  }

  private get kind(): string {
    return storedChip(this.node.attrs).kind;
  }

  public get id(): string {
    return storedChip(this.node.attrs).id;
  }

  /** Whether its task was made of a to-do in this document, which its provider can pass a tick on for. */
  public get own(): boolean {
    return (
      this.options.own !== undefined &&
      this.kind === 'task' &&
      this.told?.own === true &&
      typeof this.options.provider('task')?.setDone === 'function'
    );
  }

  /** Whether its target is known to have a picture. */
  public get pictured(): boolean {
    return this.told?.picture !== undefined;
  }

  // Asked of an own one alone (OwnChip): its provider and what that told are there.
  public get provider(): ReferenceProvider {
    return this.options.provider('task') as ReferenceProvider;
  }

  public get state(): ReferenceState {
    return this.told as ReferenceState;
  }

  public get pos(): number | undefined {
    return this.getPos();
  }

  public readonly refresh = (): void => {
    this.ask();
    this.render();
  };

  /**
   * Asks the kind's provider what the chip points at now, unless it said so
   * less than a minute ago (reference-states): as the chip is drawn, and at
   * each need after it, the editor's focus or the page shown again
   * (chipViewsPlugin). Meanwhile the chip draws what it said last, however
   * old, so nothing flickers; a new answer is drawn as it comes, and a call
   * that fails keeps the old one, asked for again at the next need: never
   * in a loop.
   */
  public ask(): void {
    const kind = this.kind;
    const id = this.id;
    const provider = isReferenceKind(kind) && id ? this.options.provider(kind) : undefined;
    if (typeof provider?.resolve !== 'function' || !isReferenceKind(kind)) {
      return;
    }
    this.told = knownState(provider, kind, id);
    const before = this.stopAsking;
    this.stopAsking = awaitState(provider, kind, id, () => {
      this.told = knownState(provider, kind, id);
      this.render();
      answered.get(this.view)?.();
    });
    // The ask before is let go of only now: a call on its way for the chip
    // is waited for still, not aborted and made again.
    before();
  }

  /** What the chip shows now, by its kind. */
  private looks(): Look {
    const chip = storedChip(this.node.attrs);
    const { kind } = chip;
    const words = this.options.words();
    const text = chipText(chip, this.told, {
      noAccess: words.noAccess,
      locale: this.options.locale(),
      now: chipNow(this.view.state) ?? this.options.now?.() ?? new Date(),
    });
    if (isReferenceKind(kind)) {
      const denied = this.told?.access === false;
      const status = denied ? undefined : this.told?.status;
      const modifiers = denied
        ? 'zre-chip--denied'
        : status === 'done'
          ? 'zre-chip--done'
          : status === 'closed'
            ? 'zre-chip--closed'
            : '';

      return {
        kind,
        icon: CHIP_ICONS[kind] ?? null,
        text,
        spoken: status === 'done' ? words.done : status === 'closed' ? words.closed : '',
        modifiers,
      };
    }
    if (kind === 'date') {
      const overdue = this.day?.zreChipOverdue === true;

      return {
        kind,
        icon: CHIP_ICONS['date'] ?? null,
        text,
        spoken: overdue ? words.overdue : '',
        modifiers: overdue ? 'zre-chip--overdue' : '',
      };
    }

    return { kind: kind === 'user' ? 'user' : 'other', icon: null, text, spoken: '', modifiers: '' };
  }

  /** Whether the chip opens from here: a read-only editor, a host that opens chips, and a chip it may be asked to. */
  private get opens(): boolean {
    return !this.view.editable && this.options.canOpen() && opensChip({ kind: this.kind, id: this.id });
  }

  public readonly render = (): void => {
    const look = this.looks();
    const { attrs } = this.node;
    // The attributes editor-core's HTML writes, so what finds a chip there finds it here.
    this.dom.setAttribute('data-type', 'mention');
    this.dom.setAttribute('data-mention', 'true');
    this.dom.setAttribute('data-mention-id', stored(attrs['id']).slice(0, 128));
    this.dom.setAttribute('data-mention-name', stored(attrs['label']));
    this.dom.setAttribute('data-mention-type', stored(attrs['kind']).slice(0, 32) || 'user');
    if (this.opens) {
      this.dom.setAttribute('role', 'link');
      this.dom.setAttribute('tabindex', '0');
    } else {
      this.dom.removeAttribute('role');
      this.dom.removeAttribute('tabindex');
    }
    if (sameLook(this.look, look)) {
      return;
    }
    this.look = look;
    // ProseMirror puts classes of its own on it, a found word's highlight say: only this view's change.
    this.dom.classList.remove(...this.classes);
    this.classes = ['mention', 'zre-chip', `zre-chip--${look.kind}`, ...(look.modifiers ? [look.modifiers] : [])];
    this.dom.classList.add(...this.classes);
    if (!look.icon && !look.spoken) {
      this.dom.textContent = look.text;

      return;
    }
    const label = document.createElement('span');
    label.className = 'zre-chip__label';
    label.textContent = look.text;
    const parts: Node[] = look.icon ? [icon(look.icon, 'zre-chip__icon'), label] : [label];
    if (look.spoken) {
      const spoken = document.createElement('span');
      spoken.className = 'zre-visually-hidden';
      spoken.textContent = `, ${look.spoken}`;
      parts.push(spoken);
    }
    this.dom.replaceChildren(...parts, ...(this.picture ? [this.picture] : []));
  };

  /**
   * The picture its decorations have it hold: in the chip, so that a press on
   * it is one on the chip. Without any it keeps the one it has, which shows on
   * a line that has room for it alone, for as long as its target has one.
   */
  private setPicture(decorations: readonly Decoration[]): void {
    const make = decorations.map(({ spec }) => (spec as Partial<ChipPicture>).zreChipPicture).find(Boolean) ?? null;
    if (make !== this.makesPicture && (make || !this.pictured)) {
      this.makesPicture = make;
      this.picture?.remove();
      this.picture = make?.() ?? null;
      if (this.picture) {
        this.picture.className = 'zre-chip__picture';
        this.dom.append(this.picture);
      }
    }
  }

  private readonly keepFocus = (event: Event): void => {
    event.preventDefault();
  };

  // Before the browser decides on a keyboard: a tap with it down keeps it down.
  private readonly onTouchStart = (): void => {
    this.keyboardless = false;
    this.asked = false;
    if (!this.view.editable) {
      return;
    }
    if (!this.view.hasFocus() || !keyboardState().open) {
      this.keyboardless = true;
      this.asked = this.view.dom.getAttribute('inputmode') !== 'none';
      this.view.dom.setAttribute('inputmode', 'none');
    }
  };

  // The touch became a scroll: there is no tap to keep the keyboard down for.
  private readonly onPointerCancel = (): void => {
    if (this.asked) {
      this.view.dom.removeAttribute('inputmode');
    }
    this.keyboardless = false;
    this.asked = false;
  };

  private readonly onClick = (event: MouseEvent): void => {
    event.preventDefault();
    const pos = this.getPos();
    if (pos === undefined) {
      return;
    }
    if (!this.view.editable) {
      if (this.opens) {
        this.options.open({ kind: this.kind, id: this.id });
      }

      return;
    }
    const { state } = this.view;
    this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos + this.node.nodeSize)));
    // A picture selected before asked for no keyboard through the view's
    // attributes, which the new selection just took away: asked again.
    if (this.keyboardless) {
      this.view.dom.setAttribute('inputmode', 'none');
    }
    this.keyboardless = false;
    this.asked = false;
    this.view.focus();
    this.options.pressed();
  };

  // Enter opens a chip Tab reached in a read-only editor; Space too, as it
  // would a button, without scrolling the page. Nothing to type over there.
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.repeat && this.opens) {
      event.preventDefault();
      this.options.open({ kind: this.kind, id: this.id });
    }
  };

  public update(node: ProseMirrorNode, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    const other = node.attrs['kind'] !== this.node.attrs['kind'] || node.attrs['id'] !== this.node.attrs['id'];
    this.node = node;
    this.day = chipDayIn(decorations);
    if (other) {
      this.stopAsking();
      this.told = undefined;
      this.ask();
    }
    this.render();
    this.setPicture(decorations);

    return true;
  }

  public stopEvent(event: Event): boolean {
    return OWN_EVENTS.has(event.type) || (event.type === 'keydown' && !this.view.editable);
  }

  /** The element is this view's own: ProseMirror leaves its content and attributes alone. */
  public ignoreMutation(): boolean {
    return true;
  }

  public destroy(): void {
    this.stopAsking();
    this.stopLanguage();
    chipViews.get(this.view)?.delete(this);
  }
}

/**
 * What each chip in an editor says now, for Find, which reads what the
 * person sees: a task by the name resolve gave it last, a day as it reads
 * today. As stored where no view draws the chip.
 */
export function wordsShown(view: EditorView): (chip: ProseMirrorNode) => string {
  const shown = new Map([...(chipViews.get(view) ?? [])].map((chip) => chip.shown));

  return (chip) => shown.get(chip) ?? chipAsText(storedChip(chip.attrs));
}

/**
 * A need for what resolve says, told to every chip of an editor from one
 * listener (chipViewsPlugin): each asks again where its answer is stale,
 * all in one call per kind, and draws what is known now, another editor's
 * new answer say. A browser runs what one listener queued before it calls
 * the next, so a listener per chip would make a call per chip.
 */
function need(view: EditorView): void {
  if (document.visibilityState === 'hidden') {
    return;
  }
  chipViews.get(view)?.forEach((chip) => {
    chip.ask();
    chip.render();
  });
}

/** The page shown again: one need for every editor's chips. */
const pageShown = () => editors.forEach(need);

/**
 * Tells an editor's chips what ProseMirror draws no node view again for.
 * That it starts or stops taking edits: a chip that opens is a link only
 * while the editor takes none (ChipView), and its chips may be drawn before
 * the editor's plugins say it takes none, so they are told then too. And
 * each need for what resolve says (ChipView.ask): the editor's focus, and
 * the page shown again, which is one need for every editor's.
 *
 * And the to-dos their tasks were made of (own-todos): drawn after each
 * change, as the item's own view draws the document's tick again with it,
 * and told which change was this person's hand on a tick. And the pictures
 * under chips that stand alone on their line (chip-pictures).
 */
function chipViewsPlugin(editor: Editor, options: ChipViewOptions): Plugin {
  const key = new PluginKey<TickByHand | null>('zreChipViews');
  let pictures: ChipPictures | null = null;
  return new Plugin<TickByHand | null>({
    key,
    props: { decorations: ({ doc }) => pictures?.over(doc) },
    state: {
      init: () => null,
      apply: (tr, before) => {
        // What a plugin appends to it is still that change.
        if (tr.getMeta('appendedTransaction')) {
          return before;
        }
        const at = tr.getMeta(TODO_PRESSED) as number | undefined;

        return at !== undefined ? { at } : isUndoOrRedo(tr) ? { at: null } : null;
      },
    },
    view: (view) => {
      let editable = view.editable;
      const tell = () => chipViews.get(view)?.forEach((chip) => chip.render());
      const focused = () => need(view);
      let todos: ReturnType<typeof ownTodos> | null = null;
      let changedAt = -Infinity;
      let gone = false;
      const own = () => [...(chipViews.get(view) ?? [])].filter((chip) => chip.own);
      // Ticked before the task in it had said that it is this to-do's own: told of it once it has, whichever
      // tasks have said so by then.
      const early = new Set<string>();
      const drawTodos = () => {
        const tick = key.getState(view.state) ?? null;
        const line = typeof tick?.at === 'number' ? view.state.doc.nodeAt(tick.at)?.firstChild : null;
        for (const { id, pos } of line ? (chipViews.get(view) ?? []) : []) {
          if (
            typeof tick?.at === 'number' &&
            line &&
            pos !== undefined &&
            pos > tick.at &&
            pos < tick.at + line.nodeSize
          ) {
            early.add(id);
          }
        }
        if (todos) {
          todos.draw(tick);

          return;
        }
        if (!gone && own().length > 0) {
          loadOwnTodos().then(
            (code) => {
              if (!gone && !todos && options.own) {
                todos = code.ownTodos({
                  ...options.own,
                  editor,
                  chips: own,
                  early,
                  open: options.canOpen() ? (id) => options.open({ kind: 'task', id }) : undefined,
                });
                drawTodos();
              }
            },
            () => undefined,
          );
        }
      };
      const drawPictures = () => {
        if (!pictures && !gone && [...(chipViews.get(view) ?? [])].some((chip) => chip.pictured)) {
          loadPictures().then(
            (code) => {
              if (!gone) {
                const { provider } = options;
                pictures ??= code.chipPictures({ editor, provider, changedAt, ask: () => need(view) });
              }
            },
            () => undefined,
          );
        }
      };
      const draw = () => {
        drawTodos();
        drawPictures();
      };
      answered.set(view, () => {
        draw();
        pictures?.changed();
      });
      tell();
      draw();
      editors.add(view);
      view.dom.addEventListener('focus', focused);
      // One listener for the page: the same one added again is not added twice.
      document.addEventListener('visibilitychange', pageShown);

      return {
        update: (_view, before) => {
          if (view.editable !== editable) {
            editable = view.editable;
            tell();
          }
          if (before.doc !== view.state.doc) {
            changedAt = Date.now();
          }
          draw();
        },
        destroy: () => {
          gone = true;
          todos?.destroy();
          pictures?.destroy();
          pictures = null;
          answered.delete(view);
          editors.delete(view);
          view.dom.removeEventListener('focus', focused);
          if (editors.size === 0) {
            document.removeEventListener('visibilitychange', pageShown);
          }
        },
      };
    },
  });
}

/**
 * editor-core's mention node drawn by ChipView, today read for its date
 * chips (chipDaysPlugin), and its chips told when the editor starts or
 * stops taking edits, and of each need for what resolve says
 * (chipViewsPlugin); and deleted so that an iPhone's keyboard knows of it
 * (chipBackspace).
 */
export function withChipView(mention: AnyExtension, options: ChipViewOptions): AnyExtension {
  return (mention as TiptapNode).extend({
    addNodeView() {
      return ({ node, view, getPos, decorations }) => new ChipView(node, view, getPos, decorations, options);
    },
    addProseMirrorPlugins() {
      return [
        ...(this.parent?.() ?? []),
        chipDaysPlugin(options.now ?? (() => new Date())),
        chipViewsPlugin(this.editor, options),
        chipBackspace(),
      ];
    },
  });
}

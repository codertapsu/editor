import type { EditorView } from '@tiptap/pm/view';

import type { UploadCardWords } from '../models/upload-card-words.model.js';

import { islandButton, setAttr, setHidden, setText } from './islands.js';
import { onLanguageChange } from './language.js';

/**
 * Where an upload is: its file being made ready to go (a photo made
 * smaller), on its way, or failed and waiting for Retry or Remove.
 */
export type UploadPhase = 'preparing' | 'uploading' | 'failed';

/** What a card's buttons do: they belong to its upload (UploadEngine), not to the card. */
interface UploadCardActions {
  cancel: () => void;
  retry: () => void;
  remove: () => void;
}

// Each card's name, which its group is labelled by: unique in the page, as
// two editors may show cards at once.
let cards = 0;

/**
 * An upload's card, which UploadCards shows where the file's block will go
 * until it is in: the file's name, a picture's small preview, a progress
 * bar, and Cancel; once the upload failed, why, with Retry and Remove. Drawn
 * by hand, as the editor's islands are (islands.ts): a widget never part of
 * the document, so nothing of it is stored, sent to a collaborator or put in
 * the undo history.
 *
 * Its buttons, unlike an island's, are in the Tab order: no row of the dock
 * does what they do. A press on one keeps the focus where it is, as the
 * dock's buttons do, so a tap leaves the keyboard as it was; reached with
 * Tab, the focus moves on to the button that takes its place when the card
 * changes (Retry to Cancel), and back to the editor when the card goes
 * (`release`), never to the page.
 *
 * The preview is the file itself, by a local URL that lives only in the
 * card: revoked when the card goes (`destroy`). The document only ever gets
 * the address the host's upload service gave.
 */
export class UploadCard {
  public readonly dom: HTMLDivElement;
  private readonly name: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly status: HTMLElement;
  private readonly cancel: HTMLButtonElement;
  private readonly retry: HTMLButtonElement;
  private readonly remove: HTMLButtonElement;
  private readonly preview: { image: HTMLImageElement; url: string } | null = null;
  private readonly stopLanguage: () => void;
  private phase: UploadPhase = 'uploading';
  // How far the upload has got, 0 to 1; null until its host says, if ever.
  private fraction: number | null = null;

  public constructor(
    private readonly view: EditorView,
    file: File,
    private readonly words: () => UploadCardWords,
    actions: UploadCardActions,
    preview: boolean,
  ) {
    cards += 1;
    this.dom = document.createElement('div');
    this.dom.className = 'zre-upload';
    // An island in the editable text, as ProseMirror makes a widget.
    this.dom.setAttribute('contenteditable', 'false');
    this.dom.setAttribute('role', 'group');
    this.name = document.createElement('span');
    this.name.className = 'zre-upload__name';
    this.name.id = `zre-upload-${cards}`;
    this.name.textContent = file.name;
    this.dom.setAttribute('aria-labelledby', this.name.id);

    this.bar = document.createElement('div');
    this.bar.className = 'zre-upload__bar';
    this.bar.setAttribute('role', 'progressbar');
    this.bar.setAttribute('aria-valuemin', '0');
    this.bar.setAttribute('aria-valuemax', '100');
    const fill = document.createElement('div');
    fill.className = 'zre-upload__fill';
    this.bar.append(fill);
    // Shown, never read out: the notice under the editor says what became
    // of the file, naming it (UploadEngine).
    this.status = document.createElement('span');
    this.status.className = 'zre-upload__status';
    const body = document.createElement('div');
    body.className = 'zre-upload__body';
    body.append(this.name, this.bar, this.status);

    this.cancel = this.action('cancel', actions.cancel);
    this.retry = this.action('retry', actions.retry);
    this.remove = this.action('remove', actions.remove);
    const buttons = document.createElement('div');
    buttons.className = 'zre-upload__actions';
    buttons.append(this.cancel, this.retry, this.remove);

    if (preview) {
      this.preview = this.previewOf(file);
    }
    this.dom.append(...(this.preview ? [this.preview.image] : []), body, buttons);
    this.render();
    this.stopLanguage = onLanguageChange(view, this.render);
  }

  /** The card's phase: what it says, and which buttons it offers. */
  public setPhase(phase: UploadPhase): void {
    this.phase = phase;
    this.fraction = null;
    this.render();
  }

  /**
   * How far the upload has got, 0 to 1, as its host says: the bar fills,
   * and says it in whole percent. Drawn again only when that whole percent
   * changes: a host may say how far it has got with every event its
   * request gives, thousands of times a second over many uploads.
   */
  public setProgress(fraction: number): void {
    if (this.phase !== 'uploading' || !Number.isFinite(fraction)) {
      return;
    }
    const next = Math.min(1, Math.max(0, fraction));
    if (this.fraction !== null && Math.floor(next * 100) === Math.floor(this.fraction * 100)) {
      return;
    }
    this.fraction = next;
    this.render();
  }

  /**
   * Called just before the card leaves the page: if it held the focus (a
   * button reached with Tab), the editor takes it back, rather than the
   * page. Never moves it otherwise: a tap leaves the keyboard as it was.
   */
  public release(): void {
    if (this.dom.contains(this.dom.ownerDocument.activeElement)) {
      this.view.focus();
    }
  }

  /** Once the card is gone: its preview's URL revoked, its words no longer followed. */
  public destroy(): void {
    this.stopLanguage();
    if (this.preview) {
      URL.revokeObjectURL(this.preview.url);
    }
  }

  /**
   * One of its buttons, its words from `render`, described by the file's
   * name ("Retry, ảnh.png"), as several cards offer the same. In the Tab
   * order: nothing else does what it does.
   */
  private action(name: 'cancel' | 'retry' | 'remove', run: () => void): HTMLButtonElement {
    const button = islandButton('zre-upload__action', run);
    button.tabIndex = 0;
    button.dataset['action'] = name;
    button.setAttribute('aria-describedby', this.name.id);

    return button;
  }

  /**
   * A picture's preview, from the file itself: decorative, as its name is
   * beside it, and never dragged into the text. One the browser cannot show
   * (a HEIC photo, often) is hidden; none at all where there is no way to
   * make a local URL.
   */
  private previewOf(file: File): { image: HTMLImageElement; url: string } | null {
    let url: string;
    try {
      url = URL.createObjectURL(file);
    } catch {
      return null;
    }
    const image = document.createElement('img');
    image.className = 'zre-upload__preview';
    image.alt = '';
    image.draggable = false;
    image.addEventListener('error', () => setHidden(image, true));
    image.src = url;

    return { image, url };
  }

  /**
   * Draws what the card says now, in the editor's language: as it is drawn,
   * at each change, and on each language change. If the focus was on a
   * button that goes (Retry, once the upload starts again), it moves to the
   * one that takes its place.
   */
  private readonly render = (): void => {
    const words = this.words();
    const { phase, fraction } = this;
    const hadFocus = [this.cancel, this.retry, this.remove].find(
      (button) => button === this.dom.ownerDocument.activeElement,
    );
    setAttr(this.dom, 'data-phase', phase);
    setAttr(this.bar, 'aria-label', words.uploading);
    setHidden(this.bar, phase === 'failed');
    if (fraction === null) {
      // Not known yet, or never: the bar then goes across and back.
      this.bar.removeAttribute('aria-valuenow');
      this.bar.style.removeProperty('--zre-upload-progress');
    } else {
      setAttr(this.bar, 'aria-valuenow', String(Math.floor(fraction * 100)));
      this.bar.style.setProperty('--zre-upload-progress', String(fraction));
    }
    setText(this.status, phase === 'preparing' ? words.preparing : phase === 'failed' ? words.failed : '');
    setText(this.cancel, words.cancel);
    setText(this.retry, words.retry);
    setText(this.remove, words.remove);
    setHidden(this.cancel, phase === 'failed');
    setHidden(this.retry, phase !== 'failed');
    setHidden(this.remove, phase !== 'failed');
    if (hadFocus?.hidden) {
      (phase === 'failed' ? this.retry : this.cancel).focus();
    }
  };
}

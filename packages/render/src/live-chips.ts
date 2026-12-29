import { formatDateLabel, isIsoDate, isOverdue, isReferenceKind, type ReferenceKind } from '@codertapsu/editor-core';

import { lineOf, setPicture, targetOf } from './chip-line.js';
import { keepWords } from './chip-words.js';
import type { ReferenceState } from './models/reference-state.model.js';
import type { ReferenceStates } from './models/reference-states.model.js';
import type { RichContentTexts } from './models/rich-content-texts.model.js';
import { nearScreen } from './near-screen.js';
import { loadable, pictureGone } from './reference-pictures.js';
import { awaitReference, knownReference } from './reference-states.js';

/** What the page lends the chips of a read view (EnhanceRichContentOptions). */
export interface LiveChipsOptions {
  references: Readonly<Partial<Record<ReferenceKind, ReferenceStates>>>;
  locale: string | undefined;
  texts: Pick<RichContentTexts, 'chipClosed' | 'chipDone' | 'chipNoAccess' | 'chipOverdue'>;
}

/** A chip on the page: what it points at, and its label as it was drawn. */
interface Chip {
  dom: HTMLElement;
  kind: string;
  id: string;
  label: HTMLElement;
  stored: string;
  /** Said to a screen reader after the label. */
  spoken: HTMLElement | null;
  /** The line it stands alone on, with room for a picture under it. */
  line: HTMLElement | null;
  /** The address of the picture under it. */
  picture: string | null;
}

/** What a chip shows beside its stored label. */
interface Look {
  text: string;
  spoken: string;
  modifier: string;
}

function chipOf(dom: HTMLElement, root: HTMLElement): Chip | null {
  const target = targetOf(dom);
  const text = dom.lastChild;
  if (!target || text?.nodeType !== Node.TEXT_NODE) {
    return null;
  }
  const line = lineOf(dom, root);
  // The label alone is crossed out, not the icon before it.
  const label = dom.ownerDocument.createElement('span');
  label.className = 'zdoc-mention__label';
  text.replaceWith(label);
  label.append(text);
  const stored = text.nodeValue ?? '';
  keepWords(label, stored);

  return { dom, ...target, label, stored, spoken: null, line, picture: null };
}

const MODIFIERS = ['done', 'closed', 'denied', 'overdue'].map((each) => `zdoc-mention--${each}`);

function show(chip: Chip, { text, spoken, modifier }: Look): void {
  if (chip.label.textContent !== text) {
    chip.label.textContent = text;
  }
  chip.dom.classList.remove(...MODIFIERS);
  if (modifier) {
    chip.dom.classList.add(modifier);
  }
  if (!spoken) {
    chip.spoken?.remove();
    chip.spoken = null;

    return;
  }
  if (!chip.spoken) {
    chip.spoken = chip.dom.ownerDocument.createElement('span');
    chip.spoken.className = 'zdoc-visually-hidden';
    chip.dom.append(chip.spoken);
  }
  chip.spoken.textContent = `, ${spoken}`;
}

/** The to-do a chip stands on the own line of, not one nested under it. */
function todoOf(chip: HTMLElement): HTMLElement | null {
  const item = chip.closest<HTMLElement>('.zdoc-task');
  const line = item?.querySelector(':scope > .zdoc-task__body > :first-child');

  return item && line?.contains(chip) ? item : null;
}

const isTicked = (item: HTMLElement): boolean => item.classList.contains('zdoc-task--checked');

function tick(item: HTMLElement, ticked: boolean): void {
  item.classList.toggle('zdoc-task--checked', ticked);
  item.querySelector(':scope > .zdoc-task__box')?.setAttribute('aria-checked', String(ticked));
}

/**
 * The chips of a read view, drawn as an editor draws them: what the host says
 * now of what each points at (`references`, through reference-states, which
 * the editors on the page share), a day as it reads today ("Tomorrow"), and
 * overdue on a to-do still open. The stored label stands until the host has
 * answered, and where it cannot. One that stands alone on its line has the
 * picture the host knows of its target under it, once the line comes near the
 * screen.
 *
 * And a to-do beside its task: one that stands on the to-do's own line, made
 * of it in this very document (`own`), is what its box shows. As in the
 * editor, a to-do with two of them is tied to neither, and of two to-dos
 * with one task the first is. A box is a state to read here, not a control.
 *
 * Asked again as the page is shown again, where what was said is a minute
 * old. The function returned puts back what the markup said.
 */
export function liveChips(root: HTMLElement, { references, locale, texts }: LiveChipsOptions): () => void {
  const doc = root.ownerDocument;
  const chips = Array.from(root.querySelectorAll<HTMLElement>('.zdoc-mention'), (dom) => chipOf(dom, root)).filter(
    (chip) => chip !== null,
  );
  if (chips.length === 0) {
    return () => undefined;
  }
  /** The boxes this has changed, as they were. */
  const boxes = new Map<HTMLElement, boolean>();
  /** The lines that came near the screen: a picture further up would move what is being read. */
  const near = new Set<Element>();
  const waits: (() => void)[] = [];
  const providerOf = ({ kind }: Chip): ReferenceStates | undefined =>
    isReferenceKind(kind) ? references[kind] : undefined;
  const stateOf = (chip: Chip): ReferenceState | undefined => {
    const provider = providerOf(chip);

    return provider ? (knownReference(provider, chip.kind as ReferenceKind, chip.id) ?? undefined) : undefined;
  };

  const drawLinked = (chip: Chip): void => {
    const state = stateOf(chip);
    if (!state) {
      return;
    }
    const { access, label, status } = state;
    show(
      chip,
      !access
        ? { text: texts.chipNoAccess, spoken: '', modifier: 'zdoc-mention--denied' }
        : {
            text: label || chip.stored,
            spoken: status === 'done' ? texts.chipDone : status === 'closed' ? texts.chipClosed : '',
            modifier: status === 'done' || status === 'closed' ? `zdoc-mention--${status}` : '',
          },
    );
  };
  const drawTodos = (): void => {
    const ties = new Map<HTMLElement, { id: string; status: ReferenceState['status'] } | null>();
    for (const chip of chips) {
      const state = chip.kind === 'task' ? stateOf(chip) : undefined;
      const item = state?.own ? todoOf(chip.dom) : null;
      if (item) {
        ties.set(item, ties.has(item) ? null : { id: chip.id, status: state?.status });
      }
    }
    boxes.forEach((stored, item) => tick(item, stored));
    const seen = new Set<string>();
    ties.forEach((tie, item) => {
      if (tie && !seen.has(tie.id) && (tie.status === 'done' || tie.status === 'open')) {
        boxes.set(item, boxes.get(item) ?? isTicked(item));
        tick(item, tie.status === 'done');
      }
      seen.add(tie?.id ?? '');
    });
  };
  const drawDays = (): void => {
    const now = new Date();
    for (const chip of chips) {
      if (chip.kind === 'date' && isIsoDate(chip.id)) {
        const item = todoOf(chip.dom);
        const overdue = item !== null && !isTicked(item) && isOverdue(chip.id, now);
        show(chip, {
          text: locale ? formatDateLabel(chip.id, { locale, now }) : chip.stored,
          spoken: overdue ? texts.chipOverdue : '',
          modifier: overdue ? 'zdoc-mention--overdue' : '',
        });
      }
    }
  };
  const drawPicture = (chip: Chip): void => {
    const { dom, kind, id, line } = chip;
    const picture = line && near.has(line) ? loadable(stateOf(chip)?.picture) : null;
    if (!line || (picture?.src ?? null) === chip.picture) {
      return;
    }
    chip.picture = picture?.src ?? null;
    setPicture(dom, line, picture, () => {
      const provider = providerOf(chip);
      if (!gone && provider) {
        pictureGone(provider, kind as ReferenceKind, id);
        draw();
        ask();
      }
    });
  };
  /** The to-dos after their tasks, and the days after the to-dos. */
  const draw = (): void => {
    chips.forEach(drawLinked);
    drawTodos();
    drawDays();
    chips.forEach(drawPicture);
  };

  let gone = false;
  let drawing = false;
  const answered = (): void => {
    if (!drawing) {
      // One answer tells of many chips.
      drawing = true;
      queueMicrotask(() => {
        drawing = false;
        if (!gone) {
          draw();
        }
      });
    }
  };
  const ask = (): void => {
    const before = waits.splice(0);
    for (const chip of chips) {
      const provider = providerOf(chip);
      if (provider) {
        // A listener of its own each time: what is let go of below is the one before.
        waits.push(awaitReference(provider, chip.kind as ReferenceKind, chip.id, () => answered()));
      }
    }
    // Let go of only now: a call on its way is waited for still.
    before.forEach((stop) => stop());
  };
  const shownAgain = (): void => {
    if (doc.visibilityState !== 'hidden') {
      ask();
      draw();
    }
  };
  const stopLooking = nearScreen(
    chips.flatMap((chip) => (chip.line && providerOf(chip) ? [chip.line] : [])),
    (lines) => {
      lines.forEach((line) => near.add(line));
      chips.forEach(drawPicture);
    },
  );
  draw();
  ask();
  doc.addEventListener('visibilitychange', shownAgain);

  return () => {
    gone = true;
    doc.removeEventListener('visibilitychange', shownAgain);
    stopLooking();
    waits.forEach((stop) => stop());
    boxes.forEach((stored, item) => tick(item, stored));
    for (const chip of chips) {
      if (chip.line && chip.picture) {
        setPicture(chip.dom, chip.line, null, () => undefined);
      }
      show(chip, { text: chip.stored, spoken: '', modifier: '' });
      chip.label.replaceWith(...chip.label.childNodes);
    }
  };
}

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { type OpenPicture, openPicture, savePicture } from '../editor/open-picture.js';
import {
  type Frame,
  isTouched,
  moveFrame,
  paintPicture,
  type PictureEdit,
  type Sides,
  type Spot,
  type Stroke,
  turnedSize,
  turnLeft,
  UNTOUCHED,
  unturned,
  WHOLE,
} from '../editor/picture-edit.js';
import type { ImagePolicy } from '../models/image-policy.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';
import { SheetShell } from './sheet-shell.js';

export { PICTURE_EDIT_VI } from '../i18n/picture-edit-vi.js';

interface PictureSheetProps {
  /** The stored picture's address, one the editor may load (safeMediaSrc). */
  src: string;
  /** How large it may be saved (EditorHost.imagePolicy). */
  policy: ImagePolicy | false | undefined;
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** The picture as it was edited, to go in the place of the one that was opened. */
  onSave: (file: File) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

type Tool = 'arrow' | 'crop' | 'pen';

/** A finger, or the mouse, that is down on the picture. */
interface Press {
  pointer: number;
  from: Spot;
  sides: Sides | null;
  stroke: Stroke | null;
  /** What it has come to by now; null for nothing yet. */
  made: PictureEdit | null;
}

/** Colors that are seen on most pictures, by the names the text's colors have. */
const COLORS = [
  { value: '#e5342b', label: (t: EditorTranslate) => t('rich-editor.color-red', 'Red') },
  { value: '#ffd60a', label: (t: EditorTranslate) => t('rich-editor.color-yellow', 'Yellow') },
  { value: '#30b158', label: (t: EditorTranslate) => t('rich-editor.color-green', 'Green') },
  { value: '#1a73e8', label: (t: EditorTranslate) => t('rich-editor.color-blue', 'Blue') },
] as const;
const [RED] = COLORS;

/** How thick a line is, against the longer side of what is seen as it is drawn. */
const THICK = 0.008;
/** Room around the picture for the frame's grips, in pixels, and the least of it that may be kept. */
const MARGIN = 24;
const LEAST_KEPT = 48;
/** What an arrow key moves the frame by, as a share of the picture. */
const KEY_STEP = 0.02;

const GRIPS: readonly Sides[] = ([-1, 0, 1] as const).flatMap((y) =>
  ([-1, 0, 1] as const).filter((x) => x !== 0 || y !== 0).map((x) => ({ x, y })),
);

/** The part of the picture that shows: all of it while it is cut, else what is kept. */
const partFor = (tool: Tool, { frame }: PictureEdit): Frame => (tool === 'crop' ? WHOLE : frame);

/**
 * Crops a picture, turns it, and draws on it: a line by hand or an arrow, in
 * one of a few colors. What was done is taken back a step at a time, and
 * nothing of it is in the document before Save, which hands the picture back
 * as a new file, as large as what is kept of it.
 *
 * A press beside the sheet does nothing, and leaving with something done is
 * asked first: it cannot be had again. The frame that crops takes the arrow
 * keys, with Shift for its size; drawing takes a hand.
 */
export function PictureSheet({ src, policy, fullScreen, container, onSave, onClose, translate: t }: PictureSheetProps) {
  const [picture, setPicture] = useState<OpenPicture | 'failed' | null>(null);
  // Each step as it left the picture; the last is how it is now.
  const [steps, setSteps] = useState<readonly PictureEdit[]>([UNTOUCHED]);
  const [tool, setTool] = useState<Tool>('crop');
  const [color, setColor] = useState<(typeof COLORS)[number]>(RED);
  const [state, setState] = useState<'asked' | 'failed' | 'open' | 'saving'>('open');
  // What is under a finger still down, to be drawn: a step only once it lifts.
  const [under, setUnder] = useState<PictureEdit | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const edit = under ?? steps.at(-1) ?? UNTOUCHED;
  const ready = picture && picture !== 'failed' ? picture : null;

  useEffect(() => {
    const controller = new AbortController();
    let open: OpenPicture | null = null;
    openPicture(src, controller.signal).then(
      (loaded) => {
        open = loaded;
        if (controller.signal.aborted) {
          loaded.close();
        } else {
          setPicture(loaded);
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setPicture('failed');
        }
      },
    );

    return () => {
      controller.abort();
      open?.close();
    };
  }, [src]);

  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('.zre-sheet__close')?.focus({ preventScroll: true });
    const element = stage.current;
    if (!element) {
      return undefined;
    }
    const measure = () => setRoom({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    sizes?.observe(element);

    return () => sizes?.disconnect();
  }, []);

  // How large what shows is on the screen: as large as there is room for.
  const part = partFor(tool, edit);
  const whole = ready ? turnedSize(ready, edit.turns) : { width: 1, height: 1 };
  const shown = {
    width: whole.width * (part.right - part.left),
    height: whole.height * (part.bottom - part.top),
  };
  const fit = Math.max(0, Math.min((room.width - 2 * MARGIN) / shown.width, (room.height - 2 * MARGIN) / shown.height));
  const width = Math.round(shown.width * fit);
  const height = Math.round(shown.height * fit);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !ready || width === 0 || height === 0) {
      return;
    }
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    const on = { width: Math.max(1, Math.round(width * sharp)), height: Math.max(1, Math.round(height * sharp)) };
    if (element.width !== on.width || element.height !== on.height) {
      element.width = on.width;
      element.height = on.height;
    }
    const context = element.getContext('2d');
    context?.clearRect(0, 0, on.width, on.height);
    if (context) {
      paintPicture(context, ready.image, ready, edit, partFor(tool, edit), on);
    }
  }, [ready, edit, tool, width, height]);

  /** Where a pointer is on the part that shows: 0 to 1 along each side, further once it left it. */
  const placeOf = (event: ReactPointerEvent): Spot => {
    const box = canvas.current?.getBoundingClientRect();

    return box ? [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height] : [0, 0];
  };
  /** The same on the picture as it was opened, for what is drawn on it. */
  const spotOf = (event: ReactPointerEvent): Spot => {
    const [x, y] = placeOf(event);

    return unturned([part.left + x * (part.right - part.left), part.top + y * (part.bottom - part.top)], edit.turns);
  };
  const least: Spot = [LEAST_KEPT / Math.max(1, width), LEAST_KEPT / Math.max(1, height)];
  const add = (next: PictureEdit) => setSteps((before) => [...before, next]);
  /** What a press has come to: kept with it too, as it may be over before that is drawn. */
  const come = (current: Press, made: PictureEdit) => {
    current.made = made;
    setUnder(made);
  };

  const onDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!ready || event.button !== 0 || press.current || state === 'saving') {
      return;
    }
    // The focus stays in the sheet, for its keys.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const grip = event.target instanceof HTMLElement ? event.target.dataset['sides'] : undefined;
    const [x = 0, y = 0] = grip?.split(',').map(Number) ?? [];
    const stroke: Stroke | null =
      tool === 'crop'
        ? null
        : {
            tool,
            color: color.value,
            // As thick to the eye on a small part of the picture as on all of it.
            width: (THICK * Math.max(shown.width, shown.height)) / Math.max(whole.width, whole.height),
            points: [spotOf(event)],
          };
    const begun: Press = {
      pointer: event.pointerId,
      from: placeOf(event),
      sides: tool === 'crop' ? ({ x, y } as Sides) : null,
      stroke,
      made: null,
    };
    press.current = begun;
    if (stroke) {
      come(begun, { ...edit, strokes: [...edit.strokes, stroke] });
    }
  };
  const onMove = (event: ReactPointerEvent<HTMLElement>) => {
    const current = press.current;
    const before = steps.at(-1) ?? UNTOUCHED;
    if (current?.pointer !== event.pointerId) {
      return;
    }
    if (current.sides) {
      const [x, y] = placeOf(event);
      const frame = moveFrame(before.frame, current.sides, x - current.from[0], y - current.from[1], least);
      come(current, { ...before, frame });
    } else if (current.stroke) {
      const at = spotOf(event);
      const { points } = current.stroke;
      current.stroke = {
        ...current.stroke,
        points: tool === 'arrow' ? [points[0] ?? at, at] : [...points, at],
      };
      come(current, { ...before, strokes: [...before.strokes, current.stroke] });
    }
  };
  const onUp = (event: ReactPointerEvent<HTMLElement>) => {
    const current = press.current;
    if (current?.pointer !== event.pointerId) {
      return;
    }
    press.current = null;
    // An arrow that goes nowhere is a press that slipped.
    const slipped = current.stroke?.tool === 'arrow' && current.stroke.points.length < 2;
    if (current.made && !slipped && event.type !== 'pointercancel') {
      add(current.made);
    }
    setUnder(null);
  };
  const onFrameKey = (event: ReactKeyboardEvent) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0];
    if (!ready || (!x && !y)) {
      return;
    }
    event.preventDefault();
    const sides: Sides = event.shiftKey ? { x: x ? 1 : 0, y: y ? 1 : 0 } : { x: 0, y: 0 };
    add({ ...edit, frame: moveFrame(edit.frame, sides, (x ?? 0) * KEY_STEP, (y ?? 0) * KEY_STEP, least) });
  };

  const close = () => {
    if (isTouched(edit) && state !== 'asked') {
      setState('asked');
    } else {
      onClose();
    }
  };
  const save = () => {
    if (!ready || !isTouched(edit) || state === 'saving') {
      return;
    }
    setState('saving');
    savePicture(ready, edit, policy).then(onSave, () => setState('failed'));
  };

  const title = t('rich-editor.picture-edit', 'Crop and draw');
  const percent = (value: number) => `${value * 100}%`;
  const kept = {
    left: percent(edit.frame.left),
    top: percent(edit.frame.top),
    width: percent(edit.frame.right - edit.frame.left),
    height: percent(edit.frame.bottom - edit.frame.top),
  };
  const says =
    picture === 'failed'
      ? t('rich-editor.picture-unread', "Couldn't open this picture to edit it. Check your connection and try again.")
      : state === 'failed'
        ? t('rich-editor.picture-not-saved', "Couldn't save the picture. Try again.")
        : state === 'saving'
          ? t('rich-editor.picture-saving', 'Saving…')
          : picture === null
            ? t('rich-editor.picture-opening', 'Opening the picture…')
            : picture.type === 'image/gif'
              ? t('rich-editor.picture-still', "A moving picture stands still once it's edited.")
              : '';

  return (
    <SheetShell
      title={title}
      container={container}
      size={fullScreen ? 'full' : 'large'}
      stays
      onClose={close}
      panelRef={panel}
      translate={t}
      actions={
        <button
          type="button"
          className="zre-picture__save"
          aria-disabled={!ready || !isTouched(edit) || state === 'saving'}
          onClick={save}>
          {t('rich-editor.picture-save', 'Save')}
        </button>
      }>
      <div ref={stage} className="zre-picture__stage">
        <div
          className={`zre-picture__sheet zre-picture__sheet--${tool}`}
          style={{ width, height }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}>
          <canvas ref={canvas} className="zre-picture__canvas" aria-hidden="true" />
          {ready && tool === 'crop' && (
            <div className="zre-picture__veil" aria-hidden="true">
              <div style={kept} />
            </div>
          )}
          {ready && tool === 'crop' && (
            <div
              className="zre-picture__frame"
              role="group"
              tabIndex={0}
              aria-label={t(
                'rich-editor.picture-frame',
                'Crop frame: the arrow keys move it, and with Shift change its size',
              )}
              data-sides="0,0"
              style={kept}
              onKeyDown={onFrameKey}>
              {GRIPS.map(({ x, y }) => (
                <span
                  key={`${x},${y}`}
                  className="zre-picture__grip"
                  data-sides={`${x},${y}`}
                  style={{ left: percent((x + 1) / 2), top: percent((y + 1) / 2) }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="zre-picture__says" role="status">
        {says}
      </p>
      {state === 'asked' ? (
        <div className="zre-picture__asks" role="alertdialog" aria-labelledby="zre-picture-discard">
          <span id="zre-picture-discard">{t('rich-editor.picture-discard', 'Discard what you changed?')}</span>
          <button type="button" className="zre-picture__save" autoFocus onClick={() => setState('open')}>
            {t('rich-editor.picture-discard-no', 'Keep editing')}
          </button>
          <button type="button" className="zre-picture__discard" onClick={onClose}>
            {t('rich-editor.picture-discard-yes', 'Discard')}
          </button>
        </div>
      ) : (
        <div className="zre-picture__tools" role="toolbar" aria-label={title}>
          <DockButton
            label={t('rich-editor.picture-crop', 'Crop')}
            pressed={tool === 'crop'}
            onPress={() => setTool('crop')}>
            <Icon name="crop" />
          </DockButton>
          <DockButton
            label={t('rich-editor.picture-turn', 'Turn left')}
            disabled={!ready}
            onPress={() => add(turnLeft(edit))}>
            <Icon name="rotate_90_degrees_ccw" />
          </DockButton>
          <DockButton
            label={t('rich-editor.picture-pen', 'Pen')}
            pressed={tool === 'pen'}
            onPress={() => setTool('pen')}>
            <Icon name="draw" />
          </DockButton>
          <DockButton
            label={t('rich-editor.picture-arrow', 'Arrow')}
            pressed={tool === 'arrow'}
            onPress={() => setTool('arrow')}>
            <Icon name="north_east" />
          </DockButton>
          <DockButton
            label={t('rich-editor.undo', 'Undo')}
            disabled={steps.length < 2}
            onPress={() => setSteps((before) => (before.length > 1 ? before.slice(0, -1) : before))}>
            <Icon name="undo" />
          </DockButton>
          {tool !== 'crop' && (
            <span
              className="zre-picture__colors"
              role="group"
              aria-label={t('rich-editor.picture-color', 'Drawing color')}>
              {COLORS.map((each) => (
                <button
                  key={each.value}
                  type="button"
                  className="zre-picture__color"
                  aria-label={each.label(t)}
                  aria-pressed={each === color}
                  onClick={() => setColor(each)}>
                  <span style={{ background: each.value }} />
                </button>
              ))}
            </span>
          )}
        </div>
      )}
    </SheetShell>
  );
}

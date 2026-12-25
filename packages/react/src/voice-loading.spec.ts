// The recorder's code loads as "+" or "/" opens, where a voice note may be asked for (use-voice-notes.tsx): the press
// that asks for one then finds it here, and asks for the microphone inside itself.
import type { Editor } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** How often the recorder's chunk was asked for, and the loads that fail next. */
const chunk = vi.hoisted(() => ({ asked: 0, failures: 0 }));

vi.mock('./mobile/voice-sheet.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
  }

  return importOriginal();
});

async function until(check: () => boolean): Promise<void> {
  for (let waited = 0; !check(); waited += 10) {
    if (waited > 3000) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("the recorder's code", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const press = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click();
  const mount = async (host: EditorHost) => {
    mounted = mountEditor(element, {
      host: { upload: () => Promise.resolve('https://example.com/a.m4a'), ...host },
      profile: 'note',
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    editorOf().commands.focus();
  };

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    vi.stubGlobal('MediaRecorder', class {});
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => Promise.reject(new DOMException('no', 'NotAllowedError')) },
    });
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.unstubAllGlobals();
  });

  it('is not asked for where the host has no voice notes, nor before a menu opens', async () => {
    await mount({});
    press('Insert');
    await settled();
    expect(chunk.asked).toBe(0);
    mounted?.destroy();

    await mount({ voiceNotes: {} });
    await settled();
    expect(chunk.asked).toBe(0);
  });

  it('is asked for as "/" is typed, again as "+" opens after a load that failed, and once it is here no more', async () => {
    chunk.failures = 1;
    await mount({ voiceNotes: {} });
    editorOf().commands.insertContent('/');
    await until(() => chunk.asked === 1);
    await settled();
    editorOf().commands.deleteRange({ from: 1, to: 2 });

    press('Insert');
    await until(() => chunk.asked === 2);
    await settled();
    press('Close');
    press('Insert');
    await settled();
    expect(chunk.asked).toBe(2);
  });
});

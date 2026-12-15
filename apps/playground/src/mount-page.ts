// This page's own code uses no React: mountEditor brings it with the editor.
import { type MountedEditor, editorPlainText, mountEditor, readEditorValue } from '@codertapsu/editor-react';

import '@codertapsu/editor-react/editor.css';
import './playground.css';

import { wireChrome } from './chrome';
import { host, people, placeholderIn } from './host';
import { editorLanguage, onSettingsChange } from './settings';

wireChrome();

const element = document.getElementById('pg-editor') as HTMLElement;
const readOnly = document.getElementById('pg-read-only') as HTMLInputElement;
const toggle = document.getElementById('pg-toggle') as HTMLButtonElement;
const words = document.getElementById('pg-words') as HTMLOutputElement;

let value: unknown =
  '<h2>Notes</h2><p>This editor was put here by <code>mountEditor</code>, which suits Angular, Vue, Svelte or plain pages.</p>';
let editor: MountedEditor | null = null;

const count = (text: string): number => text.split(/\s+/).filter(Boolean).length;

function mount(): void {
  words.value = String(count(editorPlainText(readEditorValue(value))));
  editor = mountEditor(element, {
    defaultValue: value,
    host,
    mentions: people,
    readOnly: readOnly.checked,
    placeholder: placeholderIn(editorLanguage()),
    ariaLabel: 'Notes',
    onChange: (doc) => {
      // Kept for the next mount, as a page would keep a form's value.
      value = doc;
      words.value = String(count(editorPlainText(doc)));
    },
  });
  toggle.textContent = 'Remove the editor';
}

readOnly.addEventListener('change', () => editor?.update({ readOnly: readOnly.checked }));
onSettingsChange(() => editor?.update({ placeholder: placeholderIn(editorLanguage()) }));
toggle.addEventListener('click', () => {
  if (editor) {
    editor.destroy();
    editor = null;
    toggle.textContent = 'Put the editor back';
  } else {
    mount();
  }
});

mount();

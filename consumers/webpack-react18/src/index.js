import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import { RichEditor, mountEditor, writeEditorValue } from '@codertapsu/editor-react';
import { ENGLISH_TEXTS, renderRichContent } from '@codertapsu/editor-render';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import { StrictMode, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';

import '@codertapsu/editor-render/content.css';
import './editor.scss';

const stored = '<h2>Notes</h2><p>Hello <strong>world</strong>.</p><ul><li><p>One</p></li></ul>';

function Notes({ initial }) {
  const [saved, save] = useState(initial);

  return createElement(
    'section',
    null,
    createElement(RichEditor, {
      defaultValue: initial,
      onChange: (doc) => save(writeEditorValue(doc, SCHEMA_VERSION)),
      placeholder: 'Write something',
      ariaLabel: 'Notes',
    }),
    createElement('output', null, saved.length),
  );
}

createRoot(document.getElementById('notes')).render(
  createElement(StrictMode, null, createElement(Notes, { initial: stored })),
);

const host = document.getElementById('mounted');
host.classList.add('my-editor');
const editor = mountEditor(host, { defaultValue: stored, onChange: () => undefined });
editor.update({ readOnly: true });

const view = document.getElementById('view');
view.classList.add('zdoc-view');
view.innerHTML = renderRichContent(stored, ENGLISH_TEXTS);
enhanceRichContent(view, ENGLISH_TEXTS);

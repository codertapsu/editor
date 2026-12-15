import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import { RichEditor, mountEditor, writeEditorValue, type EditorHost } from '@codertapsu/editor-react';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';
import { ENGLISH_TEXTS, renderRichContent } from '@codertapsu/editor-render';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import '@codertapsu/editor-react/editor.css';
import './content.scss';

const stored =
  '<h2>Notes</h2><p>Hello <strong>world</strong>.</p><pre><code class="language-typescript">const x: number = 1;</code></pre>';

const host: EditorHost = { codeFormatter: prettierFormatter };

function Notes({ initial }: { initial: string }) {
  const [saved, save] = useState(initial);

  return (
    <>
      <RichEditor
        defaultValue={initial}
        onChange={(doc) => save(writeEditorValue(doc, SCHEMA_VERSION))}
        placeholder="Write something"
        ariaLabel="Notes"
        host={host}
      />
      <output>{saved.length}</output>
    </>
  );
}

createRoot(document.getElementById('notes')!).render(
  <StrictMode>
    <Notes initial={stored} />
  </StrictMode>,
);

const editor = mountEditor(document.getElementById('mounted')!, { defaultValue: stored, onChange: () => undefined });
editor.update({ readOnly: true });

const view = document.getElementById('view')!;
view.classList.add('my-content');
view.innerHTML = renderRichContent(stored, ENGLISH_TEXTS);
const [{ enhanceRichContent }, { highlightCodeBlocks }] = await Promise.all([
  import('@codertapsu/editor-render/interactive'),
  import('@codertapsu/editor-render/code-highlighter'),
]);
enhanceRichContent(view, ENGLISH_TEXTS);
await highlightCodeBlocks(view);

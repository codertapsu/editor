import { ZDOC_FRAGMENT } from '@codertapsu/editor-core/collab';
import { RichEditor } from '@codertapsu/editor-react';
import { collaborationExtensions } from '@codertapsu/editor-react/collab';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import '@codertapsu/editor-react/editor.css';
import './playground.css';

import { wireChrome } from './chrome';
import { host, people, placeholderIn } from './host';
import { type Peer, Relay } from './relay';
import { sharedDocument } from './sample';
import { useEditorLanguage } from './use-editor-language';

const relay = new Relay(sharedDocument());

// Built once for each editor's life, as the editor asks.
const bind = (peer: Peer, id: string, name: string, color: string) =>
  collaborationExtensions({
    doc: peer.doc,
    field: ZDOC_FRAGMENT,
    provider: { awareness: peer.awareness },
    user: { id, name, color },
  });
const PEOPLE = [
  { name: 'An', extensions: bind(relay.left, 'an', 'An', '#1d4ed8') },
  { name: 'Bình', extensions: bind(relay.right, 'binh', 'Bình', '#c2410c') },
];

function SharedPage() {
  const language = useEditorLanguage();
  const [online, setOnline] = useState(true);
  useEffect(() => relay.setOnline(online), [online]);

  return (
    <>
      <section className="pg-intro">
        <h1>A shared document</h1>
        <p>
          Two people&rsquo;s copies of one Yjs document, joined in this page as a server joins two devices. Type in
          either one. Disconnect, edit both, and connect again: the changes merge.
        </p>
      </section>

      <div className="pg-controls" role="group" aria-label="Connection">
        <label className="pg-check">
          <input type="checkbox" checked={online} onChange={(event) => setOnline(event.target.checked)} />
          Connected
        </label>
      </div>

      <div className="pg-columns">
        {PEOPLE.map(({ name, extensions }) => (
          <section key={name} className="pg-panel" aria-label={`${name}'s copy`}>
            <h2 className="pg-panel-title">{name}</h2>
            <RichEditor
              collaboration={extensions}
              host={host}
              mentions={people}
              placeholder={placeholderIn(language)}
              ariaLabel={`${name}'s copy`}
            />
          </section>
        ))}
      </div>
    </>
  );
}

wireChrome();
createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <SharedPage />
  </StrictMode>,
);

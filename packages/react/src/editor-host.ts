import { createContext, createElement, type PropsWithChildren, useContext } from 'react';

import type { EditorHost } from './models/editor-host.model.js';

/** An editor without a host: English, no files taken, no recent emoji. */
const NO_HOST: EditorHost = {};

const EditorHostContext = createContext<EditorHost>(NO_HOST);

/**
 * The largest upload when the host names no limit. A host whose server takes
 * less must say so (`maxFileSize`): a file over the server's limit would be
 * refused only once it had all been sent.
 */
export const DEFAULT_MAX_FILE_SIZE = 20 * 1024 * 1024;

/**
 * Lends `host` to every editor under it, and to what is drawn around one:
 * its error notice too. Keep `host` the same object for an editor's life:
 * the editor reads some of it once, when it is built.
 */
export function EditorHostProvider(props: PropsWithChildren<{ host: EditorHost }>) {
  return createElement(EditorHostContext.Provider, { value: props.host, children: props.children });
}

/** The host the nearest EditorHostProvider lends; without one, an empty host. */
export function useEditorHost(): EditorHost {
  return useContext(EditorHostContext);
}

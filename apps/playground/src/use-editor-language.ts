import { useSyncExternalStore } from 'react';

import { type Language, editorLanguage, onSettingsChange } from './settings';

/** The editor's language, for a React page: it draws again when the header changes it. */
export const useEditorLanguage = (): Language => useSyncExternalStore(onSettingsChange, editorLanguage);

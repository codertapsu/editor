import type { EditorHost, MentionSource } from '@codertapsu/editor-react';
import { prettierFormatter } from '@codertapsu/editor-react/prettier';

import { editorLanguage, onSettingsChange } from './settings';
import { storeUpload } from './uploads';

/** The largest file the playground keeps: Cache Storage holds more, but a demo needs no more. */
const MAX_UPLOAD = 10 * 1024 * 1024;

/**
 * What the playground lends its editors, as an app would: the reader's language, uploads (kept in this
 * browser, see uploads.ts), their size limit, where the recent emoji are kept, and Beautify's formatter.
 */
export const host: EditorHost = {
  i18n: { locale: editorLanguage, subscribe: onSettingsChange },
  upload: storeUpload,
  maxFileSize: () => MAX_UPLOAD,
  storage: window.localStorage,
  codeFormatter: prettierFormatter,
};

/** Whom "@" lists: made-up people. */
export const people: MentionSource = {
  initialData: [
    { id: 'an', name: 'An Nguyễn' },
    { id: 'binh', name: 'Bình Trần' },
    { id: 'chi', name: 'Chi Lê' },
    { id: 'dung', name: 'Dũng Phạm' },
    { id: 'emma', name: 'Emma Wilson' },
    { id: 'hana', name: 'Hana Sato' },
    { id: 'lucas', name: 'Lucas Martin' },
    { id: 'mai', name: 'Mai Võ' },
  ],
};

/** The editor's placeholder, in its language. */
export const placeholderIn = (language: string): string => (language === 'vi' ? 'Viết gì đó…' : 'Write something…');

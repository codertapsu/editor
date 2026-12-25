import type { EditorProfile } from '@codertapsu/editor-core';

import type { ProfileTools } from '../models/profile-tools.model.js';

/**
 * The tools each surface offers beside writing (ProfileTools), as core's
 * EDITOR_PROFILES says what each offers to insert: a note has them, and the
 * comment and description composers keep to writing, with AI help's ✨. A
 * host's to-do actions are offered on every surface a to-do can be in. A
 * description offers templates too, which it starts from as often as a
 * note does; a comment does not: it is a reply, written as it comes.
 */
export const PROFILE_TOOLS: Readonly<Record<EditorProfile, Readonly<ProfileTools>>> = {
  comment: {
    ai: true,
    history: false,
    comments: false,
    markdown: false,
    print: false,
    outline: false,
    shortcuts: false,
    counts: false,
    find: false,
    todoActions: true,
    templates: false,
  },
  description: {
    ai: true,
    history: false,
    comments: false,
    markdown: false,
    print: false,
    outline: false,
    shortcuts: false,
    counts: false,
    find: false,
    todoActions: true,
    templates: true,
  },
  note: {
    ai: true,
    history: true,
    comments: true,
    markdown: true,
    print: true,
    outline: true,
    shortcuts: true,
    counts: true,
    find: true,
    todoActions: true,
    templates: true,
  },
};

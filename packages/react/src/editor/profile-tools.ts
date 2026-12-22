import type { EditorProfile } from '@codertapsu/editor-core';

import type { ProfileTools } from '../models/profile-tools.model.js';

/**
 * The tools each surface offers beside writing (ProfileTools), as core's
 * EDITOR_PROFILES says what each offers to insert: a note has them, and the
 * comment and description composers keep to writing, with AI help's ✨. A
 * host's to-do actions are offered on every surface a to-do can be in.
 */
export const PROFILE_TOOLS: Readonly<Record<EditorProfile, Readonly<ProfileTools>>> = {
  comment: {
    ai: true,
    history: false,
    markdown: false,
    outline: false,
    shortcuts: false,
    counts: false,
    find: false,
    todoActions: true,
  },
  description: {
    ai: true,
    history: false,
    markdown: false,
    outline: false,
    shortcuts: false,
    counts: false,
    find: false,
    todoActions: true,
  },
  note: {
    ai: true,
    history: true,
    markdown: true,
    outline: true,
    shortcuts: true,
    counts: true,
    find: true,
    todoActions: true,
  },
};

/**
 * What the editor UI OFFERS to insert on each surface. The schema is the same
 * everywhere — pasted or migrated content is always accepted and rendered —
 * so a profile only trims the toolbar, the "+" sheet and the slash menu.
 */
export type EditorProfile = 'comment' | 'description' | 'note';

export interface ProfileCapabilities {
  headings: boolean;
  lists: boolean;
  quotes: boolean;
  code: boolean;
  media: boolean;
  mentions: boolean;
  tables: boolean;
  callouts: boolean;
  details: boolean;
  embeds: boolean;
}

/** The comment and description composers match lib-text-editor's toolbar today. */
const COMPOSER: ProfileCapabilities = {
  headings: true,
  lists: true,
  quotes: true,
  code: true,
  media: true,
  mentions: true,
  tables: false,
  callouts: false,
  details: false,
  embeds: false,
};

export const EDITOR_PROFILES: Readonly<Record<EditorProfile, Readonly<ProfileCapabilities>>> = {
  comment: COMPOSER,
  description: COMPOSER,
  note: {
    ...COMPOSER,
    tables: true,
    callouts: true,
    details: true,
    embeds: true,
  },
};

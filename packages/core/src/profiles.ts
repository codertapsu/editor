/**
 * What the editor UI OFFERS to insert on each surface. The schema is the same
 * everywhere — pasted or migrated content is always accepted and rendered —
 * so a profile only trims the toolbar, the "+" sheet and the slash menu.
 *
 * The schema-2 blocks (carousel, tabs, steps, table of contents) are offered
 * only where the app also allows schema 2: content made with them needs a
 * schema-2 reader, which an app may not have rolled out yet.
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
  /** Text colour and highlight, from the palette. */
  colors: boolean;
  /** Schema 2: slides of images or text. */
  carousel: boolean;
  /** Schema 2: tabbed panels, and code groups (tabs of code). */
  tabs: boolean;
  /** Schema 2: numbered steps, each a title over a body. */
  steps: boolean;
  /** Schema 2: a table of contents drawn from the headings. */
  tableOfContents: boolean;
}

/** The comment and description composers: text, headings, lists, quotes, code, media and mentions. */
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
  colors: false,
  carousel: false,
  tabs: false,
  steps: false,
  tableOfContents: false,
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
    colors: true,
    carousel: true,
    tabs: true,
    steps: true,
    tableOfContents: true,
  },
};

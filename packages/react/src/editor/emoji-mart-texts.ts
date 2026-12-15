/** The editor's word for a key, else the English beside it. */
type Translate = (key: string, fallback: string) => string;

/**
 * emoji-mart's words for the editor's emoji sheet, from the editor's own
 * catalog (the app's own pickers keep theirs, components/emoji). Hand them
 * over as `i18n`: given only a `locale`, emoji-mart fetches its own on first
 * open from cdn.jsdelivr.net (@latest, unpinned), a third-party request that
 * carries the user's IP and fails offline or where jsdelivr is blocked. With
 * these and the bundled data, the sheet fetches nothing. There are no custom
 * emoji, so their two words stay empty.
 */
export function emojiMartTexts(t: Translate) {
  return {
    search: t('rich-editor.emoji-search', 'Search emoji'),
    search_no_results_1: t('rich-editor.emoji-no-results', 'No emoji matches.'),
    search_no_results_2: '',
    pick: t('rich-editor.emoji-pick', 'Pick an emoji…'),
    add_custom: '',
    categories: {
      frequent: t('rich-editor.emoji-frequent', 'Frequently used'),
      people: t('rich-editor.emoji-people', 'Smileys & people'),
      nature: t('rich-editor.emoji-nature', 'Animals & nature'),
      foods: t('rich-editor.emoji-foods', 'Food & drink'),
      activity: t('rich-editor.emoji-activity', 'Activities'),
      places: t('rich-editor.emoji-places', 'Travel & places'),
      objects: t('rich-editor.emoji-objects', 'Objects'),
      symbols: t('rich-editor.emoji-symbols', 'Symbols'),
      flags: t('rich-editor.emoji-flags', 'Flags'),
      search: t('rich-editor.emoji-search-results', 'Search results'),
      custom: '',
    },
    skins: {
      choose: t('rich-editor.emoji-skin-choose', 'Choose default skin tone'),
      1: t('rich-editor.emoji-skin-default', 'Default'),
      2: t('rich-editor.emoji-skin-light', 'Light'),
      3: t('rich-editor.emoji-skin-medium-light', 'Medium-light'),
      4: t('rich-editor.emoji-skin-medium', 'Medium'),
      5: t('rich-editor.emoji-skin-medium-dark', 'Medium-dark'),
      6: t('rich-editor.emoji-skin-dark', 'Dark'),
    },
  };
}

import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

/** What the editor says of one kind of thing a chip links. */
export interface ReferenceWords {
  /** Its entry in "+" and "/", and the name of its search. */
  link: string;
  /** What the entry does, under its name. */
  hint: string;
  /** The search's field. */
  search: string;
  /** A link pasted alone became its chip. */
  pasted: string;
}

/** The words for a kind, in the editor's language now. */
export function referenceWords(kind: ReferenceKind, t: EditorTranslate): ReferenceWords {
  switch (kind) {
    case 'task':
      return {
        link: t('rich-editor.reference-task', 'Link a task'),
        hint: t('rich-editor.reference-task-hint', 'Searches the tasks, to link one'),
        search: t('rich-editor.reference-search-task', 'Search tasks'),
        pasted: t('rich-editor.pasted-task', 'Pasted as a task'),
      };
    case 'note':
      return {
        link: t('rich-editor.reference-note', 'Link a note'),
        hint: t('rich-editor.reference-note-hint', 'Searches the notes, to link one'),
        search: t('rich-editor.reference-search-note', 'Search notes'),
        pasted: t('rich-editor.pasted-note', 'Pasted as a note'),
      };
    case 'event':
      return {
        link: t('rich-editor.reference-event', 'Link an event'),
        hint: t('rich-editor.reference-event-hint', 'Searches the events, to link one'),
        search: t('rich-editor.reference-search-event', 'Search events'),
        pasted: t('rich-editor.pasted-event', 'Pasted as an event'),
      };
    case 'project':
      return {
        link: t('rich-editor.reference-project', 'Link a project'),
        hint: t('rich-editor.reference-project-hint', 'Searches the projects, to link one'),
        search: t('rich-editor.reference-search-project', 'Search projects'),
        pasted: t('rich-editor.pasted-project', 'Pasted as a project'),
      };
    case 'drawing':
      return {
        link: t('rich-editor.reference-drawing', 'Link a drawing'),
        hint: t('rich-editor.reference-drawing-hint', 'Searches the drawings, to link one'),
        search: t('rich-editor.reference-search-drawing', 'Search drawings'),
        pasted: t('rich-editor.pasted-drawing', 'Pasted as a drawing'),
      };
  }
}

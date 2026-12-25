import type { ProfileCapabilities } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/core';
import { isInTable } from '@tiptap/pm/tables';

import { insertItems, type ReferenceOffer } from '../mobile/insert-sheet.js';
import type { IconName } from '../models/icon-name.model.js';
import type { SlashItem } from '../models/slash-item.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { blockTypes } from './block-types.js';
import { chipFits } from './chip-fits.js';
import { fold } from './mention-options.js';

/** What the menu's own items make: schema 1. The "+" sheet's say what theirs need (stack B's blocks: 2). */
const SCHEMA_1 = 1;

/** The "+" sheet's items the "/" menu offers too, with an icon and the words they are found by. */
const INSERTS: Readonly<Record<string, { icon: IconName; keywords: readonly string[] }>> = {
  image: { icon: 'image', keywords: ['image', 'picture', 'photo', 'img', 'anh', 'hinh'] },
  video: { icon: 'videocam', keywords: ['video', 'clip', 'movie'] },
  file: { icon: 'attach_file', keywords: ['file', 'attachment', 'upload', 'document', 'pdf', 'tep', 'tai lieu'] },
  voice: { icon: 'mic', keywords: ['voice', 'record', 'audio', 'microphone', 'memo', 'ghi am', 'thu am', 'giong noi'] },
  embed: { icon: 'smart_display', keywords: ['embed', 'youtube', 'vimeo', 'figma', 'link', 'nhung'] },
  table: { icon: 'table', keywords: ['table', 'grid', 'bang'] },
  details: {
    icon: 'expand_circle_down',
    keywords: ['details', 'toggle', 'collapsible', 'accordion', 'section', 'muc'],
  },
  divider: { icon: 'horizontal_rule', keywords: ['divider', 'line', 'separator', 'hr', '---', 'duong ke'] },
  steps: { icon: 'stairs', keywords: ['steps', 'step', 'how to', 'guide', 'buoc', 'cac buoc', 'huong dan'] },
  carousel: {
    icon: 'view_carousel',
    keywords: [
      'image slider',
      'carousel',
      'slides',
      'slider',
      'gallery',
      'bo truot anh',
      'truot anh',
      'bang chuyen',
      'trang chieu',
    ],
  },
  tabs: { icon: 'tab', keywords: ['tabs', 'tab', 'panels', 'the', 'cac the'] },
  'code-group': { icon: 'data_object', keywords: ['code group', 'code tabs', 'files', 'snippets', 'nhom ma', 'tep'] },
  contents: { icon: 'toc', keywords: ['contents', 'toc', 'table of contents', 'outline', 'muc luc'] },
  task: { icon: 'task_alt', keywords: ['task', 'issue', 'ticket', 'reference', 'cong viec', 'nhiem vu', 'lien ket'] },
  note: { icon: 'description', keywords: ['note', 'page', 'doc', 'wiki', 'reference', 'ghi chu', 'trang', 'lien ket'] },
  event: { icon: 'event_note', keywords: ['event', 'meeting', 'reference', 'su kien', 'cuoc hop', 'lien ket'] },
  project: { icon: 'folder', keywords: ['project', 'reference', 'du an', 'lien ket'] },
  drawing: { icon: 'draw', keywords: ['drawing', 'sketch', 'whiteboard', 'reference', 'ban ve', 'lien ket'] },
  date: { icon: 'event', keywords: ['date', 'day', 'due', 'deadline', 'calendar', 'ngay', 'han', 'lich'] },
};

interface Offer {
  capabilities: Readonly<ProfileCapabilities>;
  /** Members to mention exist. */
  canMention: boolean;
  /** The newest schema the editor may write now (the ceiling). */
  allowed: number;
  /** The chips offered here: each kind whose provider the host lends, and days. */
  references?: ReferenceOffer;
  /** AI help is offered here (use-ai.tsx): last, on the whole text. */
  ai?: boolean;
  /** The host's templates are offered here (useTemplates). */
  templates?: boolean;
  /** A voice note can be recorded here (useVoiceNotes). */
  voice?: boolean;
}

/**
 * What "/" offers at the caret, in order: the blocks the current one can turn
 * into, then what the "+" sheet inserts (its chips among them), then a
 * template, a mention and an emoji, and AI help, where the host lends it. Each is
 * offered only where the profile has it and its schema is within the ceiling.
 * A block the current one already is, or cannot become here (a heading in a
 * list item), is not offered; nor is a table inside a table.
 */
export function slashItems(
  editor: Editor,
  { capabilities, canMention, allowed, references, ai = false, templates, voice }: Offer,
  t: EditorTranslate,
): SlashItem[] {
  const { state } = editor;
  const chips = chipFits(state, state.selection.to, state.selection.to);
  const items: (SlashItem | null)[] = [
    ...blockTypes(capabilities, allowed, t)
      .filter((type) => !type.active(editor) && type.run(editor.can().chain(), editor).run())
      .map((type): SlashItem => ({
        id: type.id,
        label: type.label,
        icon: type.icon,
        keywords: type.keywords,
        schema: type.schema,
        action: { kind: 'command', run: type.run },
      })),
    // The "+" sheet's own items, so both offer the same and do the same. Its
    // callout is the one above; its mention inserts "@" after a space, which
    // "/" already stands after. A chip only where one can go: not in a
    // section's or a tab's title.
    ...insertItems(capabilities, false, allowed, t, references, false, voice)
      .filter(
        (item) =>
          item.id in INSERTS &&
          (item.id !== 'table' || !isInTable(editor.state)) &&
          (chips || (item.action.kind !== 'reference' && item.action.kind !== 'date')),
      )
      .map((item): SlashItem => ({
        id: item.id,
        label: item.label,
        icon: INSERTS[item.id]?.icon ?? 'add',
        keywords: INSERTS[item.id]?.keywords ?? [],
        schema: item.schema,
        action: item.action,
      })),
    // The "+" sheet's Templates, by the name of one: "/" picks one of them.
    templates
      ? {
          id: 'templates',
          label: t('rich-editor.template-menu', 'Template'),
          icon: 'library_add',
          keywords: ['template', 'layout', 'boilerplate', 'mau', 'bieu mau'],
          schema: SCHEMA_1,
          action: { kind: 'templates' },
        }
      : null,
    canMention
      ? {
          id: 'mention',
          label: t('rich-editor.mention', 'Mention someone'),
          icon: 'alternate_email',
          keywords: ['mention', 'person', 'member', 'nhac'],
          schema: SCHEMA_1,
          action: { kind: 'command', run: (c) => c.insertContent('@') },
        }
      : null,
    {
      id: 'emoji',
      label: t('rich-editor.emoji', 'Emoji'),
      icon: 'add_reaction',
      keywords: ['emoji', 'smiley', 'bieu tuong', 'cam xuc'],
      schema: SCHEMA_1,
      action: { kind: 'emoji' },
    },
    ai
      ? {
          id: 'ai',
          label: t('rich-editor.ai', 'Write with AI'),
          icon: 'auto_awesome',
          keywords: ['ai', 'assistant', 'rewrite', 'translate', 'summarise', 'summarize', 'tro ly', 'viet lai', 'dich'],
          schema: SCHEMA_1,
          action: { kind: 'ai' },
        }
      : null,
  ];

  return items.filter((item): item is SlashItem => item !== null && item.schema <= allowed);
}

/**
 * The items for what follows "/", diacritics and case ignored: a word of the
 * label that starts with it first, then a keyword that does, then a label
 * that holds it; ties keep the menu's order. Nothing typed yet: all of them.
 */
export function matchSlashItems(items: readonly SlashItem[], query: string): SlashItem[] {
  const wanted = fold(query.trim());
  if (!wanted) {
    return [...items];
  }
  const rank = (item: SlashItem): number | null => {
    const label = fold(item.label);
    if (label.startsWith(wanted) || label.split(/\s+/u).some((word) => word.startsWith(wanted))) {
      return 0;
    }
    if (item.keywords.some((keyword) => keyword.startsWith(wanted))) {
      return 1;
    }

    return label.includes(wanted) ? 2 : null;
  };

  return items
    .map((item, order) => ({ item, order, rank: rank(item) }))
    .filter((entry): entry is { item: SlashItem; order: number; rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(({ item }) => item);
}

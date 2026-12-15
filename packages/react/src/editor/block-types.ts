import type { ProfileCapabilities } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/core';

import type { BlockType } from '../models/block-type.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { removeCallout } from './callout.js';

/** What every block type makes today. Stack B's blocks will say 2. */
const SCHEMA_1 = 1;

/** Plain text: a paragraph that is not a list item's. */
const isText = (editor: Editor) =>
  editor.isActive('paragraph') && !editor.isActive('listItem') && !editor.isActive('taskItem');

/**
 * The block types, in the dock's order, that "/" offers to turn into and the
 * desktop bubble's Turn into shows: each only where the profile has it and
 * its schema is within the ceiling. The commands are the dock's, so all three
 * turn a block the same way.
 */
export function blockTypes(
  capabilities: Readonly<ProfileCapabilities>,
  allowed: number,
  t: EditorTranslate,
): BlockType[] {
  const types: (BlockType | false)[] = [
    {
      id: 'paragraph',
      label: t('rich-editor.paragraph', 'Text'),
      icon: 'format_paragraph',
      keywords: ['text', 'paragraph', 'plain'],
      schema: SCHEMA_1,
      active: isText,
      // Out of a list item, a level at a time; anywhere else, a paragraph.
      run: (c, editor) =>
        editor.isActive('taskItem')
          ? c.liftListItem('taskItem')
          : editor.isActive('listItem')
            ? c.liftListItem('listItem')
            : c.setParagraph(),
    },
    ...([1, 2, 3] as const).map(
      (level): BlockType | false =>
        capabilities.headings && {
          id: `heading-${level}`,
          label: t(`rich-editor.heading-${level}`, `Heading ${level}`),
          icon: `format_h${level}`,
          keywords: [`h${level}`, 'heading', 'title', 'tieu de'],
          schema: SCHEMA_1,
          active: (editor) => editor.isActive('heading', { level }),
          run: (c) => c.toggleHeading({ level }),
        },
    ),
    capabilities.lists && {
      id: 'bullet-list',
      label: t('rich-editor.bullet-list', 'Bulleted list'),
      icon: 'format_list_bulleted',
      keywords: ['bullet', 'list', 'ul', 'unordered'],
      schema: SCHEMA_1,
      active: (editor) => editor.isActive('bulletList'),
      run: (c) => c.toggleBulletList(),
    },
    capabilities.lists && {
      id: 'numbered-list',
      label: t('rich-editor.numbered-list', 'Numbered list'),
      icon: 'format_list_numbered',
      keywords: ['numbered', 'ordered', 'list', 'ol'],
      schema: SCHEMA_1,
      active: (editor) => editor.isActive('orderedList'),
      run: (c) => c.toggleOrderedList(),
    },
    capabilities.lists && {
      id: 'todo-list',
      label: t('rich-editor.todo-list', 'To-do list'),
      icon: 'checklist',
      keywords: ['todo', 'task', 'checkbox', 'check', 'viec'],
      schema: SCHEMA_1,
      active: (editor) => editor.isActive('taskList'),
      run: (c) => c.toggleTaskList(),
    },
    capabilities.quotes && {
      id: 'quote',
      label: t('rich-editor.quote', 'Quote'),
      icon: 'format_quote',
      keywords: ['quote', 'blockquote', 'trich dan'],
      schema: SCHEMA_1,
      active: (editor) => editor.isActive('blockquote'),
      run: (c) => c.toggleBlockquote(),
    },
    capabilities.code && {
      id: 'code-block',
      label: t('rich-editor.code-block', 'Code block'),
      icon: 'code_blocks',
      keywords: ['code', 'snippet', 'pre', 'ma'],
      schema: SCHEMA_1,
      active: (editor) => editor.isActive('codeBlock'),
      run: (c) => c.toggleCodeBlock(),
    },
    capabilities.callouts && {
      id: 'callout',
      label: t('rich-editor.callout', 'Callout'),
      icon: 'chat_info',
      keywords: ['callout', 'note', 'info', 'chu y'],
      schema: SCHEMA_1,
      active: (editor) => editor.isActive('callout'),
      run: (c, editor) => (editor.isActive('callout') ? removeCallout(c) : c.wrapIn('callout')),
    },
  ];

  return types.filter((type): type is BlockType => type !== false && type.schema <= allowed);
}

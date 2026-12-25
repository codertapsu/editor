import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

import { knownState, storedChip } from '../editor/chip-view.js';
import { asTemplate, templateName } from '../editor/own-template.js';
import { useEditorHost } from '../editor-host.js';
import type { EditorTemplates } from '../models/editor-templates.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { SheetShell } from './sheet-shell.js';
import { TemplateNameForm } from './template-name-form.js';

interface TemplateSaveSheetProps {
  editor: Editor;
  /** The host's templates, which it can save to (EditorTemplates.save). */
  provider: EditorTemplates;
  /** The document's own name, where the page keeps one (EditorHost.title). */
  title: string | null | undefined;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** The notice under the editor: what came of it is said there. */
  notify: (text: string | null) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * "Save as template" (EditorTemplates.save): asks for the name to keep the
 * document under, and hands the host the document as it is then, made to
 * start from (asTemplate). It closes at once; the notice under the editor
 * says what came of it, never with the error's own words.
 */
export function TemplateSaveSheet({
  editor,
  provider,
  title,
  container,
  notify,
  onClose,
  translate: t,
}: TemplateSaveSheetProps) {
  const tasks = useEditorHost().references?.task;
  const field = useRef<HTMLInputElement>(null);
  const [first] = useState(() => templateName(editor.state.doc, title));
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);

  // Inside the tap, as every close: the editor's focus brings the keyboard back on iOS.
  const close = () => {
    if (!editor.isDestroyed) {
      editor.commands.focus();
    }
    onClose();
  };
  const save = (name: string) => {
    close();
    if (editor.isDestroyed) {
      return;
    }
    const content = asTemplate(editor.getJSON(), ({ attrs }) => {
      const { kind, id } = storedChip(attrs ?? {});

      return kind === 'task' && tasks !== undefined && knownState(tasks, 'task', id)?.own === true;
    });
    const say = (text: string) => {
      if (!editor.isDestroyed) {
        notify(text);
      }
    };
    // A host that throws, rather than rejects, fails the same way.
    void Promise.resolve()
      .then(() => provider.save?.({ name, content }))
      .then(
        () => say(t('rich-editor.template-saved', 'Saved as a template.')),
        (error: { name?: unknown } | null | undefined) =>
          say(
            error?.name === 'QuotaExceededError'
              ? t('rich-editor.template-full', 'You have as many templates as you can keep. Delete one first.')
              : error?.name === 'TooLongError'
                ? t('rich-editor.template-too-long', 'This note is too long for a template.')
                : t(
                    'rich-editor.template-not-saved',
                    "Couldn't save the template. Check your connection and try again.",
                  ),
          ),
      );
  };

  return (
    <SheetShell
      title={t('rich-editor.template-save', 'Save as template')}
      container={container}
      keyboard
      onClose={close}
      translate={t}>
      <TemplateNameForm
        name={first}
        hint={t(
          'rich-editor.template-save-hint',
          'Only you see it. People are kept as plain names, and to-dos as not done yet.',
        )}
        field={field}
        onSave={save}
        translate={t}
      />
    </SheetShell>
  );
}

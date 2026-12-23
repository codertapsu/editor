import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';
import { type ErrorInfo, useCallback, useRef, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { EditorHostProvider } from './editor-host.js';
import type { RichEditorHandle } from './models/rich-editor-handle.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { RichEditorErrorFallback } from './rich-editor-error-fallback.js';
import { RichEditorRoot } from './rich-editor-root.js';

/**
 * The editor, ready to use: drawn in an element of class `zre-host` (which
 * the stylesheet's `$host` names), with `data-read-only` while it is
 * read-only. A render error shows a notice with a Retry button in its place,
 * instead of a blank area; Retry builds the editor anew from the last
 * document it reported.
 *
 * Uncontrolled: `defaultValue` is read once, and every change comes out
 * through `onChange`. The other props may change at any time. An app that
 * brings its own host element and error boundary renders RichEditorRoot.
 */
export function RichEditor(props: RichEditorProps) {
  // Read by the callbacks the editor was built with, so they never go stale.
  const latest = useRef(props);
  latest.current = props;
  // The document the editor reported last, which a retry starts from.
  const reported = useRef<JSONContent | null>(null);
  // A retry draws this anew, so the rebuilt editor reads `reported` as it is then.
  const [, setAttempts] = useState(0);

  const onChange = useCallback((doc: JSONContent) => {
    reported.current = doc;
    latest.current.onChange?.(doc);
  }, []);
  const onReady = useCallback((handle: RichEditorHandle | null) => latest.current.onReady?.(handle), []);
  const onFocusChange = useCallback((focused: boolean) => latest.current.onFocusChange?.(focused), []);
  const onEditingChange = useCallback((editing: boolean) => latest.current.onEditingChange?.(editing), []);
  const onLocalEdit = useCallback(() => latest.current.onLocalEdit?.(), []);
  const onCharacterCountChange = useCallback((count: number) => latest.current.onCharacterCountChange?.(count), []);
  const onPendingUploadsChange = useCallback(
    (count: number, failed: number) => latest.current.onPendingUploadsChange?.(count, failed),
    [],
  );
  const onContentError = useCallback(
    (disableCollaboration: () => void) => latest.current.onContentError?.(disableCollaboration),
    [],
  );
  const getMentionResource = useCallback(() => latest.current.mentions, []);
  const allowedSchema = useCallback(() => latest.current.schemaCeiling?.() ?? SCHEMA_VERSION, []);
  const onError = useCallback((error: unknown, info: ErrorInfo) => latest.current.onError?.(error, info), []);
  const onReset = useCallback(() => setAttempts((attempts) => attempts + 1), []);

  const editor = (
    <ErrorBoundary FallbackComponent={RichEditorErrorFallback} onError={onError} onReset={onReset}>
      <RichEditorRoot
        initialValue={reported.current ?? props.defaultValue}
        placeholder={props.placeholder ?? ''}
        ariaLabel={props.ariaLabel ?? ''}
        readOnly={props.readOnly ?? false}
        autoFocus={props.autoFocus ?? false}
        profile={props.profile ?? 'note'}
        getMentionResource={getMentionResource}
        onChange={onChange}
        onLocalEdit={onLocalEdit}
        onFocusChange={onFocusChange}
        onEditingChange={onEditingChange}
        onReady={onReady}
        collaboration={props.collaboration}
        ready={props.ready}
        draft={props.draft}
        characterLimit={props.characterLimit}
        // Only while the host follows the count: else nothing counts for it.
        onCharacterCountChange={props.onCharacterCountChange ? onCharacterCountChange : undefined}
        onPendingUploadsChange={onPendingUploadsChange}
        onContentError={onContentError}
        allowedSchema={allowedSchema}
      />
    </ErrorBoundary>
  );

  return (
    <div
      className={props.className ? `zre-host ${props.className}` : 'zre-host'}
      data-read-only={props.readOnly ? '' : undefined}>
      {props.host ? <EditorHostProvider host={props.host}>{editor}</EditorHostProvider> : editor}
    </div>
  );
}

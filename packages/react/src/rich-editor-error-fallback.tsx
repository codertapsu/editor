import type { FallbackProps } from 'react-error-boundary';

import { useEditorI18n } from './rich-editor-i18n.js';

/**
 * Shown in place of an editor whose React tree threw while rendering, so the
 * writer sees why the area is empty instead of a silent blank. "Try again"
 * mounts the editor anew, from the last value it reported: a mini app's
 * shell has no reload button to send anyone to.
 */
export function RichEditorErrorFallback({ resetErrorBoundary }: FallbackProps) {
  const translate = useEditorI18n();

  return (
    <div role="alert" className="zre-error">
      <span>{translate('rich-editor.render-error', 'The editor ran into a problem.')}</span>
      <button type="button" className="zre-error__retry" onClick={() => resetErrorBoundary()}>
        {translate('rich-editor.retry', 'Retry')}
      </button>
    </div>
  );
}

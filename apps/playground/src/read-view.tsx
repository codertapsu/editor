import { INTERACTIVE_BLOCKS, TAGGED_CODE, renderRichContent, richContentTextsIn } from '@codertapsu/editor-render';
import { useEffect, useRef } from 'react';

/**
 * A stored value as a reader sees it: editor-render's markup, with tabs, slides and contents made to
 * work, pictures opening in the picture viewer, and code highlighted. Each part loads only when the
 * document has one.
 */
export function ReadView({ value, language }: { value: string; language: string }) {
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = element.current;
    if (!root) {
      return;
    }
    const texts = richContentTextsIn(language);
    root.innerHTML = renderRichContent(value, texts);

    let gone = false;
    let unwire: (() => void) | undefined;
    if (root.querySelector(INTERACTIVE_BLOCKS)) {
      void import('@codertapsu/editor-render/interactive').then(({ enhanceRichContent }) => {
        if (!gone) {
          unwire = enhanceRichContent(root, texts);
        }
      });
    }
    if (root.querySelector(TAGGED_CODE)) {
      void import('@codertapsu/editor-render/code-highlighter').then(({ highlightCodeBlocks }) =>
        gone ? undefined : highlightCodeBlocks(root),
      );
    }
    return () => {
      gone = true;
      unwire?.();
    };
  }, [value, language]);

  return <div ref={element} className="zdoc-view pg-read" data-testid="read-view" />;
}

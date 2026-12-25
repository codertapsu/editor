import { INTERACTIVE_BLOCKS, TAGGED_CODE, renderRichContent, richContentTextsIn } from '@codertapsu/editor-render';
import { type MouseEvent, useEffect, useRef } from 'react';

import { host, openReference, referenceUrl } from './host';

/**
 * A stored value as a reader sees it: editor-render's markup, with tabs, slides and contents made to
 * work, pictures opening in the picture viewer, videos and sound files going on where they were stopped,
 * and code highlighted. Each part loads only when the document has one. A chip says what it points at
 * now, as in the editor, and is a link: a plain click on it goes through openReference, as an app's
 * router would take it.
 */
export function ReadView({ value, language }: { value: string; language: string }) {
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = element.current;
    if (!root) {
      return;
    }
    const texts = richContentTextsIn(language);
    root.innerHTML = renderRichContent(value, texts, { referenceUrl });

    let gone = false;
    let unwire: (() => void) | undefined;
    if (root.querySelector(INTERACTIVE_BLOCKS)) {
      void import('@codertapsu/editor-render/interactive').then(({ enhanceRichContent }) => {
        if (!gone) {
          unwire = enhanceRichContent(root, texts, {
            storage: window.localStorage,
            references: host.references,
            linkPreview: host.linkPreview,
            locale: language,
          });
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

  const open = (event: MouseEvent) => {
    const chip = (event.target as Element).closest<HTMLAnchorElement>('a.zdoc-mention');
    if (chip && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      const [kinds = '', id = ''] = new URL(chip.href).pathname.slice(1).split('/');
      openReference({ kind: kinds === 'people' ? 'user' : kinds.slice(0, -1), id });
    }
  };

  return <div ref={element} className="zdoc-view pg-read" data-testid="read-view" onClick={open} />;
}

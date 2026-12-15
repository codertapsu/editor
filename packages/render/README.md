# @codertapsu/editor-render

The read view of [codertapsu/editor](https://github.com/codertapsu/editor): a stored document as
display HTML, without the editor, and its styles.

```ts
import { renderRichContent, richContentTextsIn } from '@codertapsu/editor-render';
import '@codertapsu/editor-render/content.css';

const texts = richContentTextsIn('vi'); // the view's own words, in Vietnamese or English
element.classList.add('zdoc-view');
element.innerHTML = renderRichContent(stored, texts);
```

`renderRichContent` reads any stored shape that [editor-core](../core) reads (a document or its
envelope, the editor's HTML, Yoopta HTML or JSON, plain HTML or text), makes it schema-valid, and
writes it as markup made for display. `docToDisplayHtml` does the same for a document already read.

It runs on a server too, where documents, envelopes and Yoopta values draw as in a browser. HTML is
read through the platform's `DOMParser`. Without one, it is read as text, a paragraph per block,
until the server sets `globalThis.DOMParser` (from jsdom, linkedom or happy-dom, say).

The markup is class-based, so a strict sanitizer keeps it unchanged. It has no inline style, no event
handler, no `data-*`, no `<input>` and no `<iframe>`. Text and attributes are escaped, and every URL
is checked again. A to-do's state is a class and an ARIA checkbox. A text color is its palette token
as a class (`zdoc-color-red`), which each theme colors. An embed is a card that links to it.

## The interactive parts

```ts
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import { highlightCodeBlocks } from '@codertapsu/editor-render/code-highlighter';

const unwire = enhanceRichContent(element, texts); // tabs, carousels, tables of contents, videos
void highlightCodeBlocks(element); // code in a known language, a block per task
// later, before the content is replaced: unwire();
```

Both are their own entries, to load when a document needs them. `INTERACTIVE_BLOCKS` is the selector
that tells whether it does. To play an embed in place when its card is tapped, `buildEmbedPlayer`
builds the player in code.

## Styles

`content.css` is the compiled stylesheet, for an element of class `zdoc-view`. It has no `@layer`, so
an app that layers its styles loads it into its own. The Sass source ships as `scss/content.scss`,
with `$scope` naming the element:

```scss
@use 'sass:meta';

@layer components {
  @include meta.load-css('@codertapsu/editor-render/scss/content', $with: ('scope': '.my-content'));
}
```

Colors come from the same `--ze-*` custom properties as the editor's, each with a default where it is
used. A dark theme sets `data-theme="dark"` on `<html>`, for the palette and code colors.

## License

MIT. The icons are Google's Material Symbols (Apache-2.0): see [NOTICE](NOTICE).

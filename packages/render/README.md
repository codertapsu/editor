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
as a class (`zdoc-color-red`), which each theme colors. An embed is a card that links to it. An audio
file (MP3, M4A, AAC, WAV, Ogg, Opus, FLAC, or WebM where its format says audio) is its card with a
player under it, `<audio controls preload="none">`, which loads nothing until it is played. A format
the file states, a MIME type or an extension, decides; without one, its name's extension does.

A mention is drawn by its kind, as the editor draws it. A person's stays "@Name" (`zdoc-mention`). A
task's, a note's, an event's, a project's, a drawing's or a day's chip is its icon and its label
(`zdoc-mention zdoc-mention--task`, `--note`, `--event`, `--project`, `--drawing` or `--date`): the label stored with it, a day's with its year ("Fri 25 Dec 2026"), since what a host
says of a task now, and whether a day has passed, are the editor's to draw. A chip is a link where the page
says where it leads:

```ts
renderRichContent(stored, texts, {
  // Kind and id come from the document, which whoever may write it wrote: check them first.
  referenceUrl: ({ kind, id }) => (kind === 'task' && /^\d+$/.test(id) ? `https://example.com/tasks/${id}` : null),
});
```

It is asked for a person (`'user'`), a task, a note, an event, a project or a drawing, with an id of at most 128 characters, as the
editor's `openReference` is, and gives a whole address, checked as any link's; null, or an error it
throws, leaves the chip as it is. The link has the chip's classes and no `target`, so it opens in
place; an app with a router listens for clicks on `a.zdoc-mention` and goes there itself.
`plainText` and `todoName` say a chip as editor-core's `chipAsText` does, as `docToText` reads it: a
task's, a note's (or an event's, a project's, a drawing's) or a day's by its label alone, without the "@" a person's name keeps, and one with
no label by its id.

## The interactive parts

```ts
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import { highlightCodeBlocks } from '@codertapsu/editor-render/code-highlighter';

const unwire = enhanceRichContent(element, texts); // tabs, carousels, tables of contents, videos, pictures, chips
void highlightCodeBlocks(element); // code in a known language, a block per task
// later, before the content is replaced: unwire();
```

Both are their own entries, to load when a document needs them. `INTERACTIVE_BLOCKS` is the selector
that tells whether it does. To play an embed in place when its card is tapped, `buildEmbedPlayer`
builds the player in code.

A video and a sound file go on where they were stopped, on this device, once they have a storage to keep
their places in:

```ts
enhanceRichContent(element, texts, { storage: window.localStorage });
```

A place is kept every few seconds while it plays, and as it stops. A video shows it as it loads, a sound
file as it is played, so their controls say where they are and go back from there. One played to its end
starts over; so does one under half a minute, and one nobody follows from its beginning to its end: a
video that plays by itself, over and over, or without controls. The last 50 places are kept, for 30 days,
under one key (`zre.places`) with a number made of each address, never the address itself, which may hold
a signature. The editor does the same through its host's `storage`, so what was stopped in one goes on in
the other. `keepPlace(player, storage)`, from the package's main entry, does it for a player of the
page's own.

A chip says what it points at now, as the editor draws it, once the page lends what knows it, and a day
reads as today has it, in the language it is told:

```ts
enhanceRichContent(element, texts, { references: host.references, locale: 'vi' });
```

`references` are the editor's own providers (its host's), of which `resolve` alone is asked, for all the
chips on the page at once; an editor beside it shares the answers. A task that is done is crossed out, one
that is closed is muted, and one the reader has no access to reads "No access"; each is said to a screen
reader too. A to-do whose task was made of it in this very document (`own`: "A to-do and its task" in
[the editor's References](../react/README.md#references)) shows whether that task is done. Until the
answer comes, and without `references`, a chip shows the title it was stored with. What the page shows is
asked for again as it comes back into view, a minute later at the earliest. A chip alone on its line has the
picture they say its target has under it (`picture`: "A picture under a chip" in the same place), drawn as the
line comes near the screen, and part of the chip's link.

A link that stands alone on its line, as its own address, becomes a card once the page it leads to has said
what it is, asked as the reader comes near it:

```ts
enhanceRichContent(element, texts, { linkPreview: host.linkPreview });
```

It is the editor's own `linkPreview` ([Link cards](../react/README.md#link-cards) says what it gives, and what
it is never asked), and the same link as before: a press, a long press and Tab find it as they did. Its
picture is a plain `<img>`, loaded lazily and without a referrer.

A picture, a carousel's slides among them, becomes a button that opens the picture viewer: full
screen, every picture of the content in order, with zoom (a pinch, a double tap, Ctrl or ⌘ and the
wheel, its buttons and the + − 0 keys), swipes and arrow keys between pictures, and Escape, its Close
button, a swipe down or the browser's Back to close it. A screen reader hears each picture's count
and description as it turns, and a caption too long to show whole scrolls with the wheel. The click
that opens it calls `preventDefault()`, so a page's own click handler can tell it was handled. Its
code loads on the first picture opened.
Opening it adds a history entry that Back takes away; a host that manages its history itself turns
that off with `enhanceRichContent(element, texts, { viewerHistory: false })`. The viewer is an entry of
its own too:

```ts
import { openImageViewer } from '@codertapsu/editor-render/image-viewer';

const viewer = openImageViewer([{ src, alt }], 0, { texts, opener: pressed });
// viewer.close();
```

## Commented passages

editor-react's `mountComments` shows the comments on a document in its read view, with their list. The marks alone
come from `./comments`, for a list of your own:

```ts
import { commentMarks } from '@codertapsu/editor-render/comments';

const marks = commentMarks(element, { onPress: (id) => open(id) });
marks.show(threads); // [{ id, anchor, quote }]: those still in the text, in its order
marks.point(id); // the one being read; null for none
marks.reveal(id); // on the screen, out of a closed section or another tab
const passage = marks.selected(); // what the reader selected, as { anchor, quote } to keep; null for nothing
marks.destroy(); // the markup as it was
```

Each is a `<span role="mark" class="zdoc-comment">` around its words, found again by them and by what was around them.

## Printing

```ts
import { printRichContent } from '@codertapsu/editor-render/print';

await printRichContent(stored, { title: 'Weekly plan', texts });
```

It prints the document by itself, or saves it as a PDF, which a browser offers among its printers: under its
name, folded sections open, once its pictures are in (it waits ten seconds at most), with nothing of the page
around it. The page needs the read view's styles; where they are for another class than `zdoc-view`, name it as
`viewClass`. What is printed is put on `<body>`, never seen on the screen, and is taken out at the person's next
press. Lent `references`, as above, it prints the pictures under chips too, and waits for them with the rest; a
chip's words on paper are the stored ones. It rejects where the page has no `window.print`. In the web view of a messenger there may be one that
does nothing: offer it only where you know that the page can print.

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
used. A dark theme sets `data-theme="dark"` on `<html>`, for the palette and code colors. The picture
viewer, built on `<body>` and dark in every theme, has its own: `--ze-viewer-backdrop`,
`--ze-viewer-surface` (under its buttons, count and caption) and `--ze-viewer-text`, its layer
`--ze-z-viewer` (1065, over the editor's dialogs), and the screen's safe areas,
`--ze-safe-area-top`, `-right`, `-bottom` and `-left`.

Printed, the content is black on white: every tab's panel under its title, every slide, folded
sections open where the browser can show them (`::details-content`), an embed as its link, an
outside link's address after it, a file card as its name alone, and no button, row of tabs or
player.

## License

MIT. The icons are Google's Material Symbols (Apache-2.0): see [NOTICE](NOTICE).

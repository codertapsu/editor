# @codertapsu/editor-core

## 0.11.0

### Minor Changes

- 5508d72: `./markdown` needs `marked` 18.4 (`~18.4.5`, an optional peer) in place of 17.0. Some Markdown is read more as CommonMark
  says: an opening fence on the last line is an empty block of code, tabs before code in a quote count as they should, and a
  fence or a numbered list after a quote is outside it.

## 0.10.0

No changes in this release.

## 0.9.1

No changes in this release.

## 0.9.0

### Minor Changes

- 3e3acfc: Chips link events, projects and drawings too, each through a provider of its own (`references: { event, project,
  drawing }`), with its icon and its words in the editor and the read view. `[[` lists notes and all of them together,
  each kind with a fair share of the places; "+" and "/" offer each; and a link to one pasted alone becomes its chip.
  
  editor-core exports the kinds (`REFERENCE_KINDS`, `isReferenceKind`, `ReferenceKind`), and `chipAsText` says an event,
  a project or a drawing as its title alone, as it says a task: before, as "@" and the title.

### Patch Changes

- 1109f99: Words copied off a page go in without the colour that page draws all its text in, which a browser writes beside them: off
  a dark page they went in blue, off a light one gray. A colour somebody gave them stays, and one shown by the read view is
  taken by its name, so gray stays gray. editor-core exports `isChosenTextColor`, and reads no mark from a `<span>` that
  names no colour.

## 0.8.0

No changes in this release.

## 0.7.2

No changes in this release.

## 0.7.1

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

### Minor Changes

- 5ac4b85: `chipAsText(attrs)` says a chip as text, the one way every reader now says it: a person as `@` and the name, a task or a note as its title alone, a day as its label, else the day itself, and a kind an app has of its own as `@` and its label. A chip with no label says its id. `docToText` and `docTodos`, Markdown written with `chips: 'text'` (and a chip that `'link'` cannot write as a link), the read view's `plainText` and its table of contents, an editor's `getText()` and plain-text copy, the words a repair keeps of a chip it cannot keep, and the editor's own table of contents, outline and Markdown file names all use it. A task or a note is no longer written with an "@", and a chip with no label no longer comes out as a lone "@", or as nothing. The editor draws a person's chip with no label by its id. Stored HTML is unchanged.
- bbaa8e3: `dateChipLabel(iso, { locale })` gives the label a date chip stores: the day with its year and no relative words, "Thứ 6, 25/12/2026" or "Fri 25 Dec 2026". It reads no clock, so a reader that shows a chip's stored label as it is never says "Ngày mai" a day late.
- a63b0ba: A new entry, `@codertapsu/editor-core/markdown`: `markdownToDoc` reads Markdown (CommonMark and GitHub's flavour, plus highlights) into a valid document, leaving out unsafe links and media and reading a link to `kind:id` as a chip only where its `chips` option lets it in, and `docToMarkdown` writes any stored document as Markdown that reads back as the same document wherever Markdown can say it. With `{ chips: 'text' }`, `docToMarkdown` writes each chip as a reader sees it (`@Name`, or a date chip's label) rather than as a link to `kind:id`, for Markdown that leaves the app. With `{ breaks: true }`, `markdownToDoc` reads each line end inside a paragraph as a line break rather than a space. It needs `marked` 17.0, a new optional peer.
- 9266515: A text kit that runs anywhere, Node included. `textStats` and `docStats` count words (through `Intl.Segmenter`), characters and reading minutes. `foldText` and `findAll` find text with accents and case ignored, or kept on request, and give each match's place in the original text. `parseDateQuery`, `formatDateLabel`, `isOverdue` and `isIsoDate` read what someone typed ("mai", "thứ 6", "next fri", "15/12") as `YYYY-MM-DD` days and label them in Vietnamese or English, in an optional time zone; `parseDateQuery` is in an entry of its own, `@codertapsu/editor-core/date-query`, so that only what offers days as they are typed loads its words and patterns. `docMentions` lists a document's chips, and `docTodos` its to-dos with their text, state, dates and mentions.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

### Minor Changes

- aee3864: Published from this repository from now on, alongside the read view and the editor, with one version for all three. It does what 0.3.1 did. Its Tiptap peers are ranges now (`^3.35.1`), so a Tiptap patch release installs without a new release of this package; keep every `@tiptap/*` package on one version.

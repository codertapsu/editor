# @codertapsu/editor-render

## 0.8.0

### Minor Changes

- 8befc98: A video and a sound file go on where they were stopped, on this device: in the editor through the host's
  `storage`, in the read view with `enhanceRichContent(element, texts, { storage })`. One played to its end, or
  under half a minute, starts at the beginning, as does a video that plays by itself, over and over, or without
  controls. What is kept is a number made of each address, never the address.
  
  editor-render exports `keepPlace`, which does it for one player, and `INTERACTIVE_BLOCKS` now matches every
  video and sound file, so a page that loads the interactive part by it loads it for them.
- 6591800: Voice notes: with the host's `voiceNotes` and `upload`, "+" and "/" offer to record one. A sheet shows how long
  it is and how loud it is heard; stopped, it can be heard, recorded again or put in, as a file block that plays
  where it is. The screen stays on while it records. A call, or on a phone leaving the app, ends it, and what was
  said until then is kept.
  
  A sound file has a player under its card in the editor too, as the read view already drew it.
  editor-render exports `isAudioFile`, which tells one.

### Patch Changes

- @codertapsu/editor-core@0.8.0

## 0.7.2

### Patch Changes

- @codertapsu/editor-core@0.7.2

## 0.7.1

### Patch Changes

- @codertapsu/editor-core@0.7.1

## 0.7.0

### Minor Changes

- 72afeb3: A chip can open what it points at in the read view. `renderRichContent(value, texts, { referenceUrl })`,
  and `docToDisplayHtml` with the same options, ask the page where a person's, a task's or a note's chip
  leads, and draw it as a link there: a tap, the keyboard and a new tab all work. The address is checked
  as any link's; without one, and without the option, a chip is drawn as before.

### Patch Changes

- @codertapsu/editor-core@0.7.0

## 0.6.0

### Minor Changes

- 6959329: References: chips that link a task, a note or a day. `EditorHost.references` lends a provider for tasks and one for notes (`search`, and an optional `resolve`), and `EditorHost.openReference` opens what a chip points at. `#` lists tasks (`# `, `## ` and `### ` still make headings), `[[` lists notes, and `@` lists days after people; "Link a task", "Link a note" and "Date" in the "+" sheet and the "/" menu do the same without a trigger, a day through the browser's own date picker. A chip is editor-core's `mention` of kind `task`, `note` or `date`, so stored HTML and text are unchanged; a day stores its date with its year. With `resolve`, a chip shows its title and status now (done, closed, "No access"), batched, cached and never written into the document. A tap or a click on a chip brings up its row: Open, Change and Remove. The read view draws each chip by its kind, with its icon and its stored label (`zdoc-mention--task`, `--note`, `--date`), and its plain text reads a chip without "@".
- 80f8790: An audio file plays in the read view, in a player under its card that loads nothing until it is played. A format the file states, a MIME type or an extension, decides whether it is audio; without one, its name's extension does.
- fc902a7: The read view's pictures, a carousel's slides among them, open in a full-screen picture viewer with zoom, swipes and keys between pictures, and Back to close it. A screen reader hears each picture's count and description as it turns, a long caption scrolls with the wheel, and the click that opens the viewer is marked handled (`defaultPrevented`). Its code loads on the first picture opened, as a chunk named `image-viewer` for webpack, so that a page with the editor too loads it once, and `@codertapsu/editor-render/image-viewer` opens it directly. `RichContentTexts` gains seven words for the viewer, so a host that writes its own texts adds them.
- 7426fc1: The read view prints black on white, with every tab, slide and folded section shown and no controls.

### Patch Changes

- 5ac4b85: `chipAsText(attrs)` says a chip as text, the one way every reader now says it: a person as `@` and the name, a task or a note as its title alone, a day as its label, else the day itself, and a kind an app has of its own as `@` and its label. A chip with no label says its id. `docToText` and `docTodos`, Markdown written with `chips: 'text'` (and a chip that `'link'` cannot write as a link), the read view's `plainText` and its table of contents, an editor's `getText()` and plain-text copy, the words a repair keeps of a chip it cannot keep, and the editor's own table of contents, outline and Markdown file names all use it. A task or a note is no longer written with an "@", and a chip with no label no longer comes out as a lone "@", or as nothing. The editor draws a person's chip with no label by its id. Stored HTML is unchanged.
- Updated dependencies [5ac4b85]
- Updated dependencies [bbaa8e3]
- Updated dependencies [a63b0ba]
- Updated dependencies [9266515]
  - @codertapsu/editor-core@0.6.0

## 0.5.1

### Patch Changes

- d4406b8: Code highlighting asks for highlight.js 11.13 or later. Older grammars could stall on long code: in 11.11, a long run of C/C++ words took time that grew with the square of its length, about a second for a block at the highlighting limit. 11.12 and 11.13 fixed that, and the same kind of backtracking in the XML, bash, C#, JavaScript, TypeScript, Ruby, Rust and YAML grammars. highlight.js 11.13 needs Node 20 or later.
- @codertapsu/editor-core@0.5.1

## 0.5.0

### Patch Changes

- @codertapsu/editor-core@0.5.0

## 0.4.0

### Minor Changes

- aee3864: First release: the read view. `renderRichContent` draws any stored document as display HTML, in a browser or on a server, and `content.css` styles it. `enhanceRichContent`, from `@codertapsu/editor-render/interactive`, wires up the carousels, tabs, embeds and code blocks on a page. The stylesheet draws the same whether or not the page has a CSS reset.

### Patch Changes

- Updated dependencies [aee3864]
  - @codertapsu/editor-core@0.4.0

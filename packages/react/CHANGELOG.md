# @codertapsu/editor-react

## 0.11.0

### Minor Changes

- 5281772: What the packages bring along is an exact version now, not a range: highlight.js 11.13.0 and lowlight 3.3.0 in
  editor-render; @floating-ui/dom 1.8.1, emoji-mart 5.6.0, @emoji-mart/data 1.2.1 and react-error-boundary 6.1.7 in
  editor-react. An install gets what was tested here, and a newer one comes in a release of these packages. Peer
  dependencies stay ranges: the app chooses those.

### Patch Changes

- f9ceb49: Blocks pasted into a title (a tab's, a step's, a collapsible section's) or into an image slider no longer take it apart:
  the first line joins the title and the rest goes under it, and what may not be a slide goes in after the slider. The same
  goes for what a host puts in (`handle.insertContent`).
  
  With prosemirror-transform 1.14, which a new install brings along, such blocks were lost instead, a video or a file sent
  from an empty slide among them. They stay with every version the peer range allows.
- c34f18a: On a slow device, a step of a selection made with the keys or a finger could be undone: when comments,
  link cards, pictures of chips or a code block's colours were drawn in the same moment. It stays now.
- Updated dependencies [5281772]
- Updated dependencies [5508d72]
  - @codertapsu/editor-render@0.11.0
  - @codertapsu/editor-core@0.11.0

## 0.10.0

### Minor Changes

- 7cfcb3f: A chip that stands alone on its line shows a picture of what it points at under it, where the host's `resolve` says there
  is one (`picture: { src, width, height }`): a drawing as it is now, say, in the editor, in the read view
  (`enhanceRichContent`) and on paper (`printRichContent`, which takes `references` for it). In a sentence, a list or a
  table a chip is only its name, as before, and the document stores the chip alone either way.

### Patch Changes

- 8419112: On an iPhone, a word typed with Telex right after a chip was deleted is the word that was typed: its first letter was taken
  for a tone on the chip's name, and the line before was taken along.
- Updated dependencies [7cfcb3f]
  - @codertapsu/editor-render@0.10.0
  - @codertapsu/editor-core@0.10.0

## 0.9.1

### Patch Changes

- 3083f8e: An editor that takes the focus as it opens keeps its text on a phone and in Safari, whatever that ends with. One that
  ended with a list, a picture or a table, made elsewhere, broke ("Applying a mismatched transaction"). The focus alone no
  longer counts as a change either: an empty line after such an end comes with the first real one.
- @codertapsu/editor-core@0.9.1
  - @codertapsu/editor-render@0.9.1

## 0.9.0

### Minor Changes

- 8d8d196: Words of a note can be commented on, where the host keeps the comments (`EditorHost.comments`): they are marked in the
  text, and their threads are answered, resolved and deleted in a list beside a wide editor, or in a sheet. A passage is
  followed as the text changes, and nothing of a comment is in the document, so that a page which only shows it has the
  same comments: `mountComments`, from `@codertapsu/editor-react/comments`. editor-render's `./comments` marks passages in
  a read view without React.
- f5c33ce: Blocks are dragged by touch too: a note shows the grip beside the block the caret is in, over the page's margin, 44px
  large and in sight as long as some of the block is. The keyboard and the toolbar stay, and close to either end of what
  they leave of the screen the page scrolls. A tap on it, or a quick stroke, moves nothing.
  
  With a mouse, a block let go of close to where it was stays there: it went to the next place before.
- 4f57ee0: An address alone on its line shows a card, with the page's title, its site, a few words and its picture, where the host
  knows them (`linkPreview`): under the address in the editor, and as one link in the read view (`enhanceRichContent`).
  Given words of its own, or in a sentence, a list or a table, it stays a link, and the document stores the link alone.
  An address that seems to carry a secret, or to do something as it is opened, is never asked about.
- 3e3acfc: Chips link events, projects and drawings too, each through a provider of its own (`references: { event, project,
  drawing }`), with its icon and its words in the editor and the read view. `[[` lists notes and all of them together,
  each kind with a fair share of the places; "+" and "/" offer each; and a link to one pasted alone becomes its chip.
  
  editor-core exports the kinds (`REFERENCE_KINDS`, `isReferenceKind`, `ReferenceKind`), and `chipAsText` says an event,
  a project or a drawing as its title alone, as it says a task: before, as "@" and the title.
- 5fa262b: A note can be saved as a template of the person's own, where the host keeps them: `EditorTemplates` takes `save`,
  `rename` and `remove`, and a template may be `own`. More options offer "Save as template", with a name to change; what
  is kept is made to start from, its to-dos not done and the people in it plain names. The sheet lists the person's own
  first, and lets them rename and delete one.
  
  A template's `content` may be left out of the list: with `load`, the host is asked for it as the template is picked.
- 6254972: A picture can be cropped, turned and drawn on, with a pen or an arrow, in one of four colours: "Crop and draw" in a
  selected picture's row opens it in a sheet. Save uploads what came out and puts it in the picture's place, with its
  description, as one step that Undo takes back. The picture's address must let the page read it (CORS).
- 8045512: A document prints by itself, or is saved as a PDF: `printRichContent(value, { title, texts })` in editor-render's new
  `./print` puts its read view on paper under its name, folded sections open and pictures in, with nothing of the page
  around it, and needs `content.css`.
  
  With the host's `print`, a note's More options offer "Print or save as PDF", and `handle.print()` does the same from
  the host's own menu. `title` is the document's name now, where the page keeps one beside the text.
- 8d84a97: A to-do and the task made of it are done together: where a task's `resolve` says it is the document's `own`, and its
  provider has `setDone`, the to-do's box shows the task's status, and ticking it tells the provider, a few seconds later,
  so that a slip can be taken back first. Where the provider cannot, the tick goes back, and a notice says why. A
  provider's `ticked` hears of each press at once, for a page that is closed before `setDone` was answered.
- b7d1f97: A sound file can be turned into text: with the host's `voiceNotes.transcribe`, each one in a text that takes edits offers
  "Turn into text" under its player. While it works, the file says so and offers Cancel; the words go in right below it, as
  one step that Undo takes back.

### Patch Changes

- 8e435a6: A link card always shows the address's own host, before the name the page gives its site, so that no page can pass for
  another. A to-do ticked with its task stays ticked while the tick waits to be passed on, though the answer to an earlier
  question comes meanwhile, and a tick from before the task had said whose it is reaches the task too.
- 1109f99: Words copied off a page go in without the colour that page draws all its text in, which a browser writes beside them: off
  a dark page they went in blue, off a light one gray. A colour somebody gave them stays, and one shown by the read view is
  taken by its name, so gray stays gray. editor-core exports `isChosenTextColor`, and reads no mark from a `<span>` that
  names no colour.
- 59e2716: With React 18, a toolbar or a sheet that closes no longer goes on following the keyboard, and the console no longer
  warns of a ref that returns a function.
- 4ac39ef: With a mouse, the toolbar above the text stays in place while a sheet is open over the page, and takes no press: the
  text no longer moves up under it, and back as the sheet closes.
- bfea8f4: The recorder's code loads as "+" or "/" opens, so the microphone is asked for inside the press that wants a voice
  note, the first time too, as some web views need it.
- 45d7a7b: The read view's chips say what they point at now, as the editor's do: `enhanceRichContent` takes the host's
  `references`, and draws a task's title and state, "No access" where the reader has none, and in the box of a to-do
  whether the task made of it is done. With `locale`, a day reads as today has it ("Tomorrow"), and one that has passed
  is overdue on a to-do still open. The markup of a chip has its id as a class now (`zdoc-ref-…`), for this to find.
  
  What the providers answered is kept in editor-render's `./reference-states`, which the editor and the read view share.
- f32d1c6: On a phone, a sheet over the whole screen ends at the keyboard: its header, and what is being written in it, stay in
  sight. What was selected in the text no longer shows over such a sheet, nor over the picture viewer.
- Updated dependencies [8e435a6]
- Updated dependencies [8d8d196]
- Updated dependencies [4f57ee0]
- Updated dependencies [3e3acfc]
- Updated dependencies [1109f99]
- Updated dependencies [45d7a7b]
- Updated dependencies [8045512]
- Updated dependencies [f32d1c6]
  - @codertapsu/editor-render@0.9.0
  - @codertapsu/editor-core@0.9.0

## 0.8.0

### Minor Changes

- 81c8701: Blocks can be dragged with a mouse: in a note, a grip at the text's left edge moves the block the mouse is beside, or
  a list item within its list and into another of its kind. A line shows where it lands, one Undo takes it back, Escape
  calls it off, and a click selects the block. The text keeps its place on the page, and phones and comments are as
  they were.
- afaf765: Find reads the words a chip shows: a person's name, a task as it is called now, "Tomorrow" for a day. A match
  in them highlights the whole chip. Replace passes over chips, and Replace all changes only the text around
  them, as their words are not the note's to change.
- 8befc98: A video and a sound file go on where they were stopped, on this device: in the editor through the host's
  `storage`, in the read view with `enhanceRichContent(element, texts, { storage })`. One played to its end, or
  under half a minute, starts at the beginning, as does a video that plays by itself, over and over, or without
  controls. What is kept is a number made of each address, never the address.
  
  editor-render exports `keepPlace`, which does it for one player, and `INTERACTIVE_BLOCKS` now matches every
  video and sound file, so a page that loads the interactive part by it loads it for them.
- 52d2122: `mentions.onPick(person)` is called once a person chosen from the "@" list is in the text, or a person's chip is
  changed to another. What it gives back, `{ text, label, run }`, is offered under the editor, on a phone in a bar over
  the keyboard: to share a note with someone who cannot open it yet, say. What `run` gives back is said next.
  
  On a computer, a line under the editor that has a button (Undo, Discard, an offer) stays in sight at the bottom of
  the screen while the end of a long text is further down.
- 15b2c1f: `@` is for people: words after it list no days any more, whatever they could mean ("@m" listed tomorrow,
  the day after and Monday in Vietnamese). A number still lists the day ("@25/12"), and any day is in "+"
  and "/", in a calendar.
  
  - Names with a word that starts with what is typed come first, then those that have it inside.
  - A `MentionCandidate` can say who somebody is, in a second line (`detail`: "You", "Friend"), and have other
    words that find them once typed whole (`aliases`: "me").
- bfe7e37: What a version, a template or an answer of AI help shows before it goes in is closer to the read view: its links
  and files open through the host's `openUrl`, and it leaves no room above its first block or under its last.
  
  On a narrow phone, a sheet's title that needs two lines breaks in the middle. Today's number in the calendar has the
  text's color, its ring the accent.
- 2eb58f3: A to-do action is given the to-do's line in order too, `todo.parts`: its words and its chips as they stand, so that a
  host can name a task without the day it puts in a field of its own.
- 90934aa: `handle.clearDraft()` keeps an older draft that is offered ("You have an unsaved draft.") and not answered yet: it
  is not what was sent, so it stays, and is offered until it is answered, in this editor or the next. Before, a Save
  of anything else threw it away unseen. `discardDraft(storage, key)` still drops whatever is kept: with the editor
  still there, call `clearDraft()` alone.
- f95f1b1: A video and a GIF reach the host's `upload` without where they were made, as pictures already do while
  `imagePolicy` is on.
  
  - A video in an MP4, MOV or 3GP file loses its metadata and user data, a track of places over time, as an
    action camera writes, and a drone's subtitles that say its place. It is cleaned in place: nothing is
    encoded again, and only the file's index is read into memory. A video in another container goes as it was
    picked.
  - A GIF loses its XMP and its comments, and still moves as it did.
- 6591800: Voice notes: with the host's `voiceNotes` and `upload`, "+" and "/" offer to record one. A sheet shows how long
  it is and how loud it is heard; stopped, it can be heard, recorded again or put in, as a file block that plays
  where it is. The screen stays on while it records. A call, or on a phone leaving the app, ends it, and what was
  said until then is kept.
  
  A sound file has a player under its card in the editor too, as the read view already drew it.
  editor-render exports `isAudioFile`, which tells one.

### Patch Changes

- 17ffbfa: `autoFocus` leaves the focus with a field of the page's that somebody is in by the time the editor is ready: a title
  typed while it loaded went on in the text. A button that opened it, or another editor, still gives it up.
  
  What a phone's bar over the keyboard says (Undo, an offer) may take two lines before it is cut.
- Updated dependencies [8befc98]
- Updated dependencies [6591800]
  - @codertapsu/editor-render@0.8.0
  - @codertapsu/editor-core@0.8.0

## 0.7.2

### Patch Changes

- 88725f3: "Date" works on phones. In "+" and "/", and with Change on a day's chip, it opened the browser's date
  picker through `showPicker()` on an unseen field. An iPhone does nothing when a date field is asked so,
  nor does Android for one that has just been made, and neither says so: nobody could choose a day. It now
  opens a sheet that asks nothing of the browser: today, tomorrow and next week's Monday side by side, each
  with its day written out, and under them a month's calendar of the editor's own for any other day. One
  press puts a day in. With a keyboard the calendar is a grid of dates: the arrows, Home, End, PageUp and
  PageDown move in it.
- a03cd67: On an iPhone, the text and its toolbar stay in place as the keyboard comes up:
  
  - The toolbar stands on the keyboard wherever the page is scrolled. It lay partly behind it at the end of
    a short page, floated above it or went away while a long text was scrolled, and so did the sheets with
    a search on a page iOS had zoomed.
  - The page no longer scrolls up when the caret is in view already.
  - The text is 16px there, not 15px. iOS zooms the page for less as the text takes the focus, and never
    back.
  - The search in the emoji sheet is 16px there too, not 14px, and the sheet's other words 17px, not 15px. A
    tap in it zoomed the page by 14%, which cut off the sheet's right side, with its Close.
  - With `autoFocus`, the first tap puts the caret where the finger is, also on the first page of a web view
    nobody has touched yet. It stayed at the end of the text, and the page went there.
- 2545400: Enter in the search for a task, a note or a person takes the first result of what is typed. Pressed right
  after typing, before the answer was there, it took the first of the list still shown from before, and put
  in a chip of another task.
- @codertapsu/editor-core@0.7.2
  - @codertapsu/editor-render@0.7.2

## 0.7.1

### Patch Changes

- 750ad61: An empty editor shows its placeholder as soon as it takes edits. One made with `ready={false}` or
  `readOnly`, and opened later, showed none, also with the caret in it, until something was typed and
  deleted again. So did a section's or a step's empty title there. Read-only, and while a value is still
  on its way, none shows, as before.
  
  A text emptied at one go, as a page empties the comment it sent, or with Select all and Delete, shows
  it at once too, not only once the caret moves.
- 943049e: `#` and `[[` say when they could not search. A provider's `search` that rejects, with no connection
  say, showed nothing at all, as one that finds nothing does, so nobody could tell the two apart. A
  quiet line now says it in the list's place once something was typed after the sign, a screen reader
  hears it, Escape puts it away, and the next letter asks again. The search sheet of "+" and of a chip's
  row, which said "Nothing found", says it too.
- b8f9bce: With the keyboard open, a sheet with a search field (emoji, code languages, the tasks and notes to
  link) stays below the status bar. Where the page is drawn under it, as in an app on an iPhone, a long
  list took the sheet to 16px below the top of the screen, and its Close button under the clock. It now
  keeps clear of `--ze-safe-area-top`, as a full-screen sheet does.
- @codertapsu/editor-core@0.7.1
  - @codertapsu/editor-render@0.7.1

## 0.7.0

### Patch Changes

- 3f0dd35: AI help's button and sheet are named "Write with AI", and "Viết cùng AI" in Vietnamese, not "AI help"
  and "Trợ lý AI": a page that has an assistant of its own had two buttons that read the same. What the
  sheet says when it cannot answer goes with the name.
- 90e7d9f: A draft keeps typing that never pauses. Each change was saved once typing had paused for 800 ms, so a
  WebView that closed the page in the middle of a long run of typing, with no event, kept none of it. A
  change is now saved 1.5 seconds after it was made at the latest.
- e4f237e: `onPendingUploadsChange(count, failed)` also says how many of the files on their way failed, and is
  told when only that changes: an upload that fails, and one sent again with Retry. A page that holds
  its Save back while files are on their way could not tell one still moving from one no waiting brings
  in.
- Updated dependencies [72afeb3]
  - @codertapsu/editor-render@0.7.0
  - @codertapsu/editor-core@0.7.0

## 0.6.0

### Minor Changes

- 80de18c: AI help, which a host lends as `EditorHost.ai` (an `EditorAi`: `run`, and optional `maxInput` and `targets`) together with `EditorHost.markdown`, as the input and the answer are Markdown; without either, nothing of it shows, and taking either back closes its sheet. A ✨ button in the toolbar's text row, on every surface, and on a note with a mouse in the toolbar over the selection and as "/" → AI help, opens a sheet on the selection (without the spaces and line breaks at its ends; two or more of a table's cells together, as a table of their own) or the whole text, only while the editor takes edits and never in code; the sheet's frame, with Close, shows at once while its code loads. The sheet shows what would be sent, its first lines and its length against `maxInput` (8,000 by default, counted as `input.length`), and sends nothing before one of eleven actions is chosen: fix spelling and grammar, add Vietnamese accents, clearer, shorter, longer, more formal, friendlier, translate (to one of `targets`, named in the editor's language), summarise, find action items, or continue writing. Blank text, or text over the limit, is never sent nor cut: the sheet says why. Cancel, or closing the sheet, aborts the run through its `signal`, and the sheet lets it go. The answer is read as untrusted Markdown at the schema ceiling, a chip kept only if its `kind:id` was in the input, with the input's label, and a picture only if the input held its address (any other, in line or by a reference, goes before it is drawn); it shows read-only as the read view draws it (so the page loads editor-render's `content.css`), then goes in place of the input (Replace, offered only where the input's Markdown carries all the text holds, never for several cells, and where no table would go in a table's cell, and only while that text and its formatting still hold), below it (Insert below) or on from its end (Continue writing), as one transaction and one undo step, also on a shared document, followed through every change since the sheet opened. `run` rejects with an `AiRunError`, known by its `kind` (one from a second copy of the package too), to say why: `busy` (the host's words or the sheet's, with Retry and the actions off until `retryAfterSec` has passed, a month at most, and a line that always says when: in a moment, in minutes, or at a time of day), `unavailable`, `off` (the host's words, no Retry; AI help's entries then go as the sheet closes, for as long as the host lends the same `EditorAi`) or `failed`, as any other rejection is, an `AbortError` the run ends with by itself (a time limit of the host's own) too; no error's own text is ever shown, and the input and the answer are never logged. The sheet and what puts the answer in, with the Vietnamese only the sheet says, are a chunk of their own, loaded with the host's Markdown the first time AI help opens. `AiRunError`, `AiAction`, `AiErrorKind`, `AiRequest` and `EditorAi` are exported.
- 8d25a74: Counts. A note shows its words, characters and reading time, counted as editor-core's `docStats` counts them, a text block at a time so that typing counts only the block it changes, at most every 250 ms while the note changes: in a status line under the text with a mouse, and in an Info sheet from More options on touch. A new `characterLimit` prop sets a soft limit on any profile: a counter shows from 80% of it and turns to the error colour over it, never cutting the text, and a screen reader hears it, in words, only when the person's own edit crosses a threshold. The host follows the same count with the new `onCharacterCountChange` prop, and reads it at once with the handle's new `characterCount()`. The status line, the counter and the Info sheet each load as a chunk of their own, where and when they are drawn.
- e891a1c: Drafts. With `draft={{ key }}`, what is typed is kept in the host's `storage` until `handle.clearDraft()` is called, so a reload, or a WebView the system closed in the background, loses nothing. The next editor with the same key offers it back. An empty one takes it at once, with a notice whose button discards it (Undo brings it back). One holding other words offers it above the text, with Restore and Discard, until the offer is answered; Discard says so with Undo, which offers it again until the next change. `discardDraft(storage, key)` drops a draft with no editor mounted (a composer that closed on Send), and `discardDrafts(storage, { keyPrefix })` drops a person's drafts on sign-out. A draft nobody touches expires after `ttlDays` (7 by default). The key is read once; a key changed later is ignored, with a warning in the console. `EditorHost.storage` may now have `removeItem`, which drafts use to drop what they no longer need. A shared document keeps no draft.
- ed447c7: The editor ships its English once. It was in a table of every key (`i18n/en.ts`) and again beside each key where the editor asks for a word; it now comes from the latter alone, which a spec keeps the same as the table, and that takes 2.4 kB, brotli-compressed, off the editor's first load. Nothing the editor says changes. `editorWord('en', key)` now gives only the read view's words in English, and `undefined` for the editor's own keys: an app that asks it for one of those passes its own English beside the key, as the editor's code does. Its Vietnamese is as before.
- a2a1c8b: Find and replace in notes. Find, the first entry in More options, or Mod-F, opens a find bar in the toolbar's place, above the text or over the keyboard, with the selected text to find; with a mouse, More options shows the chord beside Find. It finds what is typed once typing pauses, or once a keyboard has composed the word, block by block, a mention or a line break never part of a match, without regard to case or accents unless Match case or Match accents is on, and follows the document as it changes, a collaborator's changes at once. It shows "3/12" and tells a screen reader "3 of 12" once typing pauses; at most 500 matches are highlighted, around the current one, and the count counts them all. Enter and Shift+Enter, or the arrows, go to the next and the previous match, opening a closed section (stored and shared, but no undo step), showing a tab or scrolling a carousel to its slide as needed, and Escape or Close gives the text focus back at the current match. While the editor takes edits, Replace replaces the current match, after first showing one not yet shown, and goes on to the next, and Replace all replaces every one as one undo step, said in the notice with its Undo. Comments, descriptions, read views and notes that take no edits leave Mod-F to the browser. The bar's code, and its replace row's, load the first time each is needed; if one cannot, the notice says so.
- ea99697: Version history for notes. A host that keeps versions lends them as `EditorHost.history`, a `HistoryProvider` (`list`, `load`, and an optional `checkpoint`), and a note's More options then offers Version history: the versions by day, each with its time, author and reason or name, a version read-only as the read view draws it (so the page loads editor-render's `content.css`), Copy text, "Save this version" with an optional name, and "Restore this version", which asks the host to keep the document first, restores nothing if that fails, and goes in as one undo step with Undo in its notice. A version saved for a newer schema than the editor may write shows with Copy text and no Restore, with a line that says why. `handle.openHistory()` opens it from the host's own menu, also while the editor takes no edits (to look and copy only), and gives focus back to what had it once the sheet closes. Comments and descriptions never offer it, and without `history` nothing shows. The sheet's code is a chunk of its own, loaded the first time it opens. `HistoryEntry`, `HistoryProvider` and `HistoryReason` are exported.
- d2d9c26: Pasted links as chips: a link to a task or a note, pasted alone as plain text or HTML, becomes its chip. A reference provider's new optional `parseUrl(url)` says which item an address points at; the link goes in as any link does, and once `resolve` says the reader may see the item, and what it is called, it becomes the item's chip, with a notice ("Pasted as a task", "Pasted as a note") whose Undo puts the link back. The link is followed through whatever changes while resolve is out; one edited or removed meanwhile stays a link, as does one without `resolve`, without access or a title, in a code block, or in an editor that stopped taking edits. What makes the chip loads with the first such paste.
- 8fe2c28: Markdown in and out of the editor, with editor-core's `./markdown` entry, which a host lends as `EditorHost.markdown` (`() => import('@codertapsu/editor-core/markdown')`, with `marked` installed); the editor never imports it itself, so an app without Markdown still builds without `marked`, and without `markdown` nothing changes. Pasted text that reads as Markdown, on any surface, goes in as pasted at once and takes its structure once the entry has loaded, where the text is by then, as an undo step of its own however soon or late that is, with each line end inside a paragraph kept as a line break: the notice says "Pasted as Markdown." with Undo, which leaves the text as pasted. Only plain text does, at most 100,000 characters of it, and a code editor's text copied from a Markdown file, whatever it looks like (one in any other language stays the block of code it goes in as), never text pasted as plain text (Mod-Shift-V) nor into code, nor text changed inside, or replaced, before the entry loaded, nor a paste whose entry fails to load (the next paste asks again) or has not loaded within 15 seconds, or whose editor stopped taking edits or was torn down meanwhile, nor text that Markdown would not read as it looks: a line of text right under a heading, a list item, a quote or a table row (an email's reply under a quoted line, a sentence after a list), a heading or `---` under a line of text, a line indented as code, a backslash, an entity, an address in angle brackets or a link's definition, or a fence left open. Headings, lists, quotes, code and tables go in only where the paste starts a paragraph whose place can hold them, never a table into a table's cell; in the middle of a line, at its end or in a heading or a title, only Markdown within a line converts. While an input method composes, the structure waits for it. A link to `kind:id` stays its text, never a chip. A note's More options offer "Copy as Markdown", and "Download as Markdown" with a mouse or "Share as Markdown" by touch, with each chip written as a reader sees it (`@Name`, which another app may read as a mention) and the file named after the note's first heading. Markdown starts loading as More options opens; chosen before it is in, Copy still writes the clipboard inside the tap, the text to follow, where the clipboard takes a `ClipboardItem`, and otherwise, as for Download and Share, the notice asks to try again in a moment. `EditorHost.saveFile(file)` saves or shares that file the app's way, for a shell that cannot save a file a page makes; without it, the browser downloads it, or the system's share sheet shares it. The conversion and the export are a chunk of their own, loaded the first time a paste or More options needs them. `EditorMarkdown` and `EditorTextFile` are exported.
- a9478a2: Uploads show their progress and can be called off. The host's `upload` is now given `{ kind, signal, onProgress }` with the file: `onProgress` takes how much has gone, from 0 to 1, and `signal` is aborted on Cancel, or when the editor is taken out; an upload aborted that way is never reported as a failure. A host written for the file alone works as before. While a file uploads, its place shows a card with its name, a preview for a picture, a progress bar and Cancel; the card is no part of the document, so nothing half-sent is stored, shared or put in the undo history, and the block takes its place in one step once the file is in. The card follows every edit around it, a collaborator's rewrite of its own line too, and stays where its line was if that line is deleted. A failed upload's card offers Retry and Remove. The notice under the editor names each file as it goes in, fails or is refused, and says so when the editor can no longer take the block a file was uploaded for. Pictures and files can be picked several at a time, and go in in their order however their uploads finish, the last selected unless someone typed on or went elsewhere meanwhile, so that a sentence typed while they upload is not cut in two; a carousel takes several pictures as new slides. Files pasted with no text (a screenshot), or with text that only names them (a file manager's copy), and files dropped on the editor go in as pictures, videos or file blocks by their type, a HEIC or HEIF photo with no type told by its name (".heic", ".heif" or ".hif") and sent with the type its name gives, each checked against the host's `acceptedFileTypes` and `maxFileSize`, a notice naming any refused. The code that sends files, draws their cards and makes pictures smaller loads with the first file that goes, not with the editor: a paste or a drop is taken at once and the place its files go to is held, and the first time their cards, and any refusal, show a moment later; if that code cannot be loaded, the notice under the editor says the files did not upload, and the next file loads it again.
  
  Without `upload`, the editor now takes no files: it offers no picker for a picture, a video, a file or an image slider, no Replace, no picture to add to a slider or change in it, and leaves files pasted or dropped on it to the page. It used to put them in as local previews, which the document could never keep.
  
  Pictures are now made smaller before they upload, by default: a photo of 100 KB or more is scaled so that its long edge is at most 2048 pixels and encoded as a JPEG at 0.82, which leaves all its metadata behind. A PNG or WebP picture keeps its type and is only scaled when larger than that, a lossless WebP losslessly. A picture under 100 KB, a PNG or WebP picture that moves, one of another type and one the browser cannot read go as they are, and so does the original whenever the picture made again would be no smaller, scaled or not, unless few browsers would show it (HEIC, HEIF). At most two pictures are made ready at a time, the others waiting their turn; one larger than ten times `maxFileSize`, or 64 MB if that is more, is refused at once, and any other is measured as it goes. Change the numbers with `EditorHost.imagePolicy` (`{ maxEdge, quality, type }`; a browser that cannot write WebP gets a JPEG at the same quality).
  
  With the policy on, a picture reaches the host's `upload` without where it was taken, whether it goes in as one (from the picture picker, a paste or a drop, a slider's new slides, Replace) or as a file (from the file picker, Replace on a file block, or a paste or a drop of one whose type does not say it is a picture), and then only cleaned, never made smaller, its block giving the size of the file that went. Either way a picture is told by its bytes, and by its type only when they say nothing: a JPEG that came as a GIF is cleaned as any JPEG is, and a GIF named as a JPEG goes as it is, still moving. Encoded again, it keeps none of its metadata; going as it is, a JPEG, PNG, WebP, HEIC, HEIF, AVIF or TIFF picture keeps its pixels and loses its Exif GPS directory and every value in it, its XMP, a JPEG's Photoshop resources (IPTC) and the pictures after its first (a gain map, a motion photo's video), a PNG's raw profiles, and whatever else a JPEG, a HEIF picture or a WebP holds that does not show it (a maker's or a program's own record, a HEIF motion photo's video); except that its maker notes, which some cameras write a place's name in, and the rest of its Exif (its Orientation, its time zone) stay, and that a GIF or an SVG, a camera's raw file in a format of its own, a video, which may say where it was filmed, any other file, and every picture with `imagePolicy: false` go as they were picked, where they were taken included. A picture the editor cannot read that way fails closed, whatever its bytes show: one in a container the editor does not read (a JPEG XL, a BigTIFF, a JPEG 2000, a HEIF file with a track or a `mini` box), one not as its format has it, one that still holds something that may say where it was taken where the reads do not look, and one that would take more work to read than any picture needs. It is encoded again where the browser can decode it, and refused where it cannot, with a notice that names it; `imagePolicy: { unreadable: 'send' }` sends it as it was instead. Only a BMP or an ICO picture goes as it is in a container the editor does not read, since their formats hold no metadata. New types: `UploadOptions` and `ImagePolicy`.
- c6eadda: Outline. While a note has a heading, its More options offer an outline of the headings, nested as the table of contents nests them, a heading with no text as "Untitled heading". On an editor 1024px wide or more, with a mouse, it is a panel at the text's end, sticky as the page scrolls, marking the heading the caret is in, else the last one scrolled past; anywhere else, a sheet. Choosing a heading opens a closed section around it, shows its tab and scrolls to it. The caret goes to its start from the panel, and from the sheet only while the person was typing, so a phone's keyboard that was down stays down. A page with a sticky header sets `--ze-page-inset-top`, which the panel sticks under and headings stop under. Its panel and sheet load the first time it opens, as a chunk of their own.
- 8dacfdb: A page can tell when a file is still on its way into the document, to hold its Save back or to ask before it closes: the new `onPendingUploadsChange(count)` prop says how many files are on their way each time the number changes, and the handle's new `pendingUploads()` gives the number at once. Each file counts from the moment its place is held until it is in, called off, removed or refused; a failed one still counts, as it waits for Retry or Remove, and a replacement and a slider's new pictures count until each is in, or not. Taking the editor out ends the count. Files dropped on the editor's toolbar or dock, a little off its text, are now refused there, rather than have the browser leave the page to open them. On a narrow card, as on a phone, a failed upload's Retry and Remove go under its words, so that its reason keeps to one line and its name is no longer cut to a few letters.
- 6959329: References: chips that link a task, a note or a day. `EditorHost.references` lends a provider for tasks and one for notes (`search`, and an optional `resolve`), and `EditorHost.openReference` opens what a chip points at. `#` lists tasks (`# `, `## ` and `### ` still make headings), `[[` lists notes, and `@` lists days after people; "Link a task", "Link a note" and "Date" in the "+" sheet and the "/" menu do the same without a trigger, a day through the browser's own date picker. A chip is editor-core's `mention` of kind `task`, `note` or `date`, so stored HTML and text are unchanged; a day stores its date with its year. With `resolve`, a chip shows its title and status now (done, closed, "No access"), batched, cached and never written into the document. A tap or a click on a chip brings up its row: Open, Change and Remove. The read view draws each chip by its kind, with its icon and its stored label (`zdoc-mention--task`, `--note`, `--date`), and its plain text reads a chip without "@".
- ed9644c: Keyboard shortcuts and typing tips. With a mouse, a note's More options offer "Keyboard shortcuts", which Mod-/ also opens from the text: every shortcut by group, with a search that finds one by its name or its keys, accents and case aside. On a phone, More offers "Typing tips": the shortcuts that are typed, which a phone's keyboard types too, each with an example. Keys show as the device names them (⌘B on Apple's devices, Ctrl+B elsewhere), and a toolbar button whose action a chord also does shows the chord in its tooltip and in `aria-keyshortcuts`, its name unchanged. A More entry that a chord opens shows the chord at its end. The lists load the first time one opens, as a chunk of their own.
- ec95853: Templates. A host lends its templates as `EditorHost.templates`, an `EditorTemplates` whose `list({ signal })` answers them in the order to show them, each an `EditorTemplate` (`id`, `name`, an optional `description`, and `content`; one with a blank name is left out, and a description that is not a string is taken as none). The "+" sheet then offers Templates, and a note's "/" menu Template, on notes and descriptions (`ProfileTools.templates`; comments never offer them), while the editor takes edits and where blocks may go. The sheet asks for the list as it opens and aborts the request as it closes; it says while it loads, when there are none, and when the list failed, with Retry and never the error's text. A template picked shows read-only as the read view draws it (so the page loads editor-render's `content.css`), with Insert and Back. Content that is an object is read as a stored value, as `readEditorValue` reads one, and one written for a newer schema than the editor's says it cannot be used; a string is Markdown, never HTML (read stored HTML with `readEditorValue` first), read through the host's `markdown` with its chips kept, and left out of the list without it. Either way it is cleaned as a paste of the same content would be, through the editor's own paste path (a link to an unsafe address loses the link, a bare host or email address gets its scheme, a picture or a video with an unsafe source goes, a file with one is left as its name, and an embed loses an unsafe address), and shows and goes in as the schema ceiling allows, its words as they are written; one that holds nothing to put in says it cannot be used. Insert puts it where "+" or "/" was opened, followed through every change made meanwhile: after the line, or in place of an empty one that it may stand in (never a collapsible section's title), and of what was typed after "/"; in a list, a table or an image slider, after the whole of it, never into an item, a cell or a slide, and in a callout, inside it, the list item it was asked from going with it when that holds nothing but an empty line, and its list when that has no other item; as one undo step, with the caret at its end, as one change on a shared document; and nothing goes in once the editor stopped taking edits, with a notice that says why. Without `templates` nothing shows. The sheet, the preview and what reads and inserts a template are a chunk of their own, loaded the first time the sheet opens, with the sheet's own Vietnamese: `editorWord('vi', key)` gives those words once the chunk is in. `EditorTemplate` and `EditorTemplates` are exported.
- 7e08666: To-do actions: a host's `todoActions` (`TodoAction`: `id`, `label`, `icon?`, `run(todo)`) are buttons with their own labels in a to-do item, right after Italic in the toolbar (Bold and Italic stay on a 360px screen) and, on a note with a mouse, over a selection within one. `run` is called inside the tap, so a host may open its own sheet there, with the to-do's own line as editor-core's `docTodos` reads it (chips said as `chipAsText` says them), its chips as stored and whether it is ticked. A chip it resolves to, such as the task it made, goes at the end of the to-do's line as one undo step, wherever the to-do went meanwhile, a collaborator's change to its list included; where the to-do is gone, the editor no longer takes edits or the chip has no kind, a notice says the chip could not be added. An `AbortError` says nothing, and any other failure says the action failed, by its label alone. What runs an action loads as the buttons first show in a to-do, to be in by the time of a tap: a tap before then runs nothing and says to try again in a moment, until a tap runs the action, and one where it cannot load says so.
- 5add154: A selected picture, a carousel's slide too, has View in its toolbar row, which shows it full screen in editor-render's picture viewer among every picture of the document, in the editor's language, with Back to close it. While the editor takes no edits, a click or a tap on a picture opens it, as in the read view, and so do Enter and Space; a swipe through a carousel opens nothing. The viewer's code loads on the first picture opened.

### Patch Changes

- 5ac4b85: `chipAsText(attrs)` says a chip as text, the one way every reader now says it: a person as `@` and the name, a task or a note as its title alone, a day as its label, else the day itself, and a kind an app has of its own as `@` and its label. A chip with no label says its id. `docToText` and `docTodos`, Markdown written with `chips: 'text'` (and a chip that `'link'` cannot write as a link), the read view's `plainText` and its table of contents, an editor's `getText()` and plain-text copy, the words a repair keeps of a chip it cannot keep, and the editor's own table of contents, outline and Markdown file names all use it. A task or a note is no longer written with an "@", and a chip with no label no longer comes out as a lone "@", or as nothing. The editor draws a person's chip with no label by its id. Stored HTML is unchanged.
- d519672: The selection toolbar no longer asks an editor that is already destroyed whether its text has focus. Tiptap's menu could still ask, a moment after the editor last took focus, and in a test whose page was gone by then the question failed the run.
- 9fdcb42: A person's chip with neither a name nor an id shows "@" in the editor, as the stored HTML does, rather than nothing. A press on the dock between or around its buttons, on its edges or on a divider, keeps the text's focus and its caret, so on a phone the dock and the keyboard stay up; a field inside the dock still takes a press.
- a903f39: A chip's resolve answer is asked for again once it is a minute old, at the chip's next need: the chip drawn again (a note opened again), the editor's focus, or the page shown again. A page left open for hours catches up with a task done or access granted since. The chip shows the old answer until the new one comes, and keeps it where that call fails; the chips of one need still make one call per kind, and an id an answer left out is asked about again in the same way. A link pasted alone takes its chip's title only from an answer under a minute old, and asks again for an older one first.
- 83cf6dd: Fixes to the counts and to find and replace. A press on the counts' row or the status line keeps the text's focus and its caret, and on a phone the dock. When the Info sheet's or version history's code cannot load, focus goes back only if nothing else took it meanwhile. What a limit's counter told a screen reader goes five seconds after a crossing. Find looks for what is typed also while a keyboard is still composing the word, as Android's keyboards do until a space. What is typed after Mod-F no longer goes into the note while the find bar's code loads: the code loads as soon as the text has focus with a mouse, and until it is in, the text lets go of focus, and has it back if the code cannot load. A match in a table wider than the screen, or in a code block's long line, is scrolled sideways into view, and Replace first shows one the table was scrolled away from. Enter pressed before typing pauses goes to the first match from the caret, not the second. Over the keyboard the count, or "No results", shows in the bar's second row, so that the field keeps its width on a narrow phone. Going to a match scrolls at once where a box or the page scrolls smoothly, so the page no longer scrolls past it.
- 1870267: The editor takes edits, or stops, in the same commit that draws it read-only or not, and the draft's offer with it: a key pressed as it turns read-only no longer edits it for a frame. Taking edits or not still reports no change.
- 9391447: Fixes to where "+" and "/" put a block in, for every block, not only templates. A block asked for from an empty collapsible section's title goes after the section, where it used to split the section in two. On a shared document, an insert from "/" that finishes later (a chip, an emoji, a table, an embed, an upload) still takes out what was typed after "/" when a collaborator changed the same top-level block meanwhile, which replaced the block whole and left it behind.
- 610989c: The Vietnamese words that only version history, the keyboard shortcuts and the typing tips say now come with each sheet's code, which loads the first time the sheet opens, and are no longer in the editor's first load, which is 0.5 kB smaller, brotli-compressed. Nothing the editor says changes. `editorWord('vi', key)` gives one of those words once its sheet's code is in, and `undefined` before.
- Updated dependencies [5ac4b85]
- Updated dependencies [bbaa8e3]
- Updated dependencies [a63b0ba]
- Updated dependencies [9266515]
- Updated dependencies [6959329]
- Updated dependencies [80f8790]
- Updated dependencies [fc902a7]
- Updated dependencies [7426fc1]
  - @codertapsu/editor-core@0.6.0
  - @codertapsu/editor-render@0.6.0

## 0.5.1

### Patch Changes

- Updated dependencies [d4406b8]
  - @codertapsu/editor-render@0.5.1
  - @codertapsu/editor-core@0.5.1

## 0.5.0

### Minor Changes

- 4d1ee8f: Beautify takes its formatter from the host, and Prettier is an optional peer. A code block gets Beautify only when the host lends a `codeFormatter`. For Beautify as before, lend `prettierFormatter` from the new `@codertapsu/editor-react/prettier` entry and install `prettier` 3; any `CodeFormatter` (`canFormat(language)`, `format(code, language)`) will do. An app that lends none ships no Prettier and builds without it.

### Patch Changes

- @codertapsu/editor-core@0.5.0
  - @codertapsu/editor-render@0.5.0

## 0.4.0

### Minor Changes

- aee3864: First release: the editor. `RichEditor` for React 18 and 19, and `mountEditor` for any other page, styled by `editor.css`; `@codertapsu/editor-react/collab` adds shared documents through Yjs. The stylesheet draws the same whether or not the page has a CSS reset.

### Patch Changes

- Updated dependencies [aee3864]
- Updated dependencies [aee3864]
  - @codertapsu/editor-core@0.4.0
  - @codertapsu/editor-render@0.4.0

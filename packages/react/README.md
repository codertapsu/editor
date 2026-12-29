# @codertapsu/editor-react

The editor of [codertapsu/editor](https://github.com/codertapsu/editor): Tiptap 3 on
[editor-core](../core)'s schema, one surface for the mouse and for the on-screen keyboard.

- On a phone, a toolbar docks on the keyboard, with rows for the block the caret is in (text, table,
  media, link, code, callout, section, steps, tabs, carousel). Sheets cover inserting, links, colors,
  emoji, table sizes, alt text and code languages. Every target is 44px or more, and ticking a to-do
  never raises the keyboard.
- With a mouse, the same toolbar sits above the editor. Notes also get a "/" menu and a bubble
  toolbar. Keys cover marks, block types, alignment, links (Mod-K) and moving blocks (Alt+Shift+↑/↓).
- A note's blocks are dragged to another place by a grip at the text's edge: with a mouse beside the
  block it is over, by touch beside the one the caret is in, with the keyboard up as it was. The
  toolbar's Move up and Move down do the same a step at a time.
- Notes have an outline of their headings, in More options: a panel beside an editor wide enough,
  with a mouse, and a sheet on a phone. More options also list the keyboard's shortcuts (Mod-/), and on
  a phone the typing tips.
- Typed shortcuts work on phone keyboards too: `# `, `- `, `1. `, `[ ] `, `> `, ` ``` `, `---`,
  `**bold**`, `~~strike~~`, `` `code` ``, `==highlight==`.
- With the host's [Markdown](#markdown), pasted Markdown takes its structure, as a step Undo takes
  back, and a note's More options copy it as Markdown, or download or share it as a `.md` file.
- With the host's [AI help](#ai-help) too, a ✨ button makes the selection, or the whole text,
  shorter, clearer or translated, summarises it, finds its action items and more: nothing is sent
  before an action is chosen, and the answer goes in as one undo step.
- With the host's [templates](#templates), "+" and "/" put in a template, shown first as it would go
  in, as a step Undo takes back whole.
- `@` mentions (people, and days), `#` tasks, `[[` notes and `:` emoji are matched from the document,
  not from keys, so input methods that compose words (Vietnamese Telex and VNI among them) keep
  working. Tasks and notes come from the host: see [References](#references).
- Uploads go through the host, each shown as a card with its progress, Cancel and Retry. Files can be
  picked several at a time, pasted or dropped, and photos are made smaller before they go.
- Shared documents work through Yjs, with carets and presence.
- Vietnamese and English are built in.

## Install

```sh
npm install @codertapsu/editor-react @codertapsu/editor-render @codertapsu/editor-core \
  @tiptap/core @tiptap/pm @tiptap/react @tiptap/starter-kit @tiptap/extensions @tiptap/suggestion \
  @tiptap/extension-details @tiptap/extension-highlight @tiptap/extension-list @tiptap/extension-table \
  @tiptap/extension-text-align @tiptap/extension-text-style @tiptap/static-renderer react react-dom
```

React 18 or 19. Tiptap from 3.35.1: keep every `@tiptap/*` package on one version, as Tiptap's
packages require each other's exact version. For shared documents, also `yjs`, `y-protocols`,
`@tiptap/y-tiptap`, `@tiptap/extension-collaboration` and `@tiptap/extension-collaboration-caret`.
For [Beautify](#beautify) with `prettierFormatter`, also `prettier`. For [Markdown](#markdown), also
`marked`.

## RichEditor

```tsx
import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import { RichEditor, writeEditorValue } from '@codertapsu/editor-react';
import '@codertapsu/editor-react/editor.css';

export function Notes({ stored, save }: { stored: string; save: (value: string) => void }) {
  return (
    <RichEditor
      defaultValue={stored}
      onChange={(doc) => save(writeEditorValue(doc, SCHEMA_VERSION))}
      placeholder="Write something"
      ariaLabel="Notes"
    />
  );
}
```

It is uncontrolled: `defaultValue` is read once, and every change comes out through `onChange`. The
editor is drawn in an element of class `zre-host`, with `data-read-only` while it is read-only. If it
breaks while drawing, a notice with a Retry button takes its place, and Retry builds it anew from the
last document it reported.

The editor draws in the browser only. With server rendering (Next.js, Remix), render it on the client
alone, as with Next.js's `dynamic(..., { ssr: false })`. Importing the package on a server is safe, and
`writeEditorValue` works there.

| Prop                                                 | What it does                                                                                                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defaultValue`                                       | The stored value to start from: a document or its envelope, the editor's HTML, Yoopta HTML or JSON, plain HTML or text                                                              |
| `onChange(doc)`                                      | The document after each change                                                                                                                                                      |
| `profile`                                            | `'note'` (default) offers every block, and on desktop the "/" menu and the bubble toolbar; `'comment'` and `'description'` are composers. Every profile shows what a document holds |
| `host`                                               | What the page lends the editor (below)                                                                                                                                              |
| `mentions`                                           | Whom `@` lists: `{ initialData }`, or `{ fetcher(query) }` to search, see Mentions below                                                                                            |
| `schemaCeiling()`                                    | The newest schema the editor may write; 1 keeps schema 2 out for older readers. Default: the newest                                                                                 |
| `collaboration`                                      | Edit a shared document: see below                                                                                                                                                   |
| `draft`                                              | Keep what is typed on this device until it is sent: `{ key, ttlDays? }`, see Drafts below                                                                                           |
| `readOnly`, `ready`                                  | `ready={false}` holds editing back without the read-only look, until a shared document's first sync, say                                                                            |
| `placeholder`, `ariaLabel`, `autoFocus`, `className` |                                                                                                                                                                                     |
| `characterLimit`                                     | A soft limit on the characters, shown from 80% of it, which cuts nothing: see Counts below                                                                                          |
| `onReady(handle)`                                    | The handle once the editor is built; null once it is gone                                                                                                                           |
| `onCharacterCountChange(count)`                      | The characters as `characterLimit` counts them, as the editor opens and whenever the number changes: see Counts below                                                               |
| `onPendingUploadsChange(count, failed)`              | How many files are on their way into the document, and how many of them failed, whenever either changes: see Counts below                                                           |
| `onFocusChange`, `onEditingChange`, `onLocalEdit`    | Focus; whether the page's bottom bar should make way for the dock; a change made by this person                                                                                     |
| `onError(error, info)`, `onContentError(stop)`       | The editor broke while drawing; a shared document did not fit the schema                                                                                                            |

The handle: `setContent(value)` replaces the document without reporting a change, `getJSON()`,
`focus()`, `blur()`, `insertContent(content)` inserts at the caret, `clearDraft()` drops the draft once
what was typed is sent, `openHistory()` opens Version history from the host's own menu (below),
`characterCount()` counts the characters as `characterLimit` does, `pendingUploads()` says how many
files are on their way, and `changesReached(timeout)` tells whether a shared document's changes reached
the server.

## mountEditor

For a page that is not built with React:

```ts
import { mountEditor } from '@codertapsu/editor-react';

const editor = mountEditor(element, { defaultValue: stored, onChange: (doc) => save(doc) });
editor.handle?.focus(); // the handle comes once the editor is built (onReady)
editor.update({ readOnly: true });
editor.destroy();
```

## The host

Everything the editor needs from the page comes from one object, so the editor reaches no app service
and no global storage. All of it is optional.

```ts
import { prettierFormatter } from '@codertapsu/editor-react/prettier';

const host: EditorHost = {
  // Without it, the editor takes no files. See Uploads below.
  upload: async (file, { signal, onProgress }) => (await myUpload(file, { signal, onProgress })).url,
  imagePolicy: { maxEdge: 2048, quality: 0.82, type: 'image/jpeg' }, // the default; false sends pictures as they are
  maxFileSize: () => 10 * 1024 * 1024,
  acceptedFileTypes: () => ['image/*', 'application/pdf'],
  storage: window.localStorage, // keeps the recent emoji, the drafts, and where a video was stopped
  openUrl: (url, kind, fileName) => window.open(url, '_blank', 'noopener'),
  linkPreview: (url, { signal }) => api.previewOf(url, { signal }), // a link alone on its line shows a card: see Link cards
  i18n: { locale: () => 'vi', subscribe: (onChange) => () => undefined },
  codeFormatter: prettierFormatter, // without it, code blocks have no Beautify
  history: versions, // a note's versions: without it, no Version history
  markdown: () => import('@codertapsu/editor-core/markdown'), // without it, no Markdown
  ai: myAi, // AI help, with markdown: see AI help
  saveFile: (file) => appShell.save(file), // a file the editor made: without it, the browser saves it
  references: { task: tasks, note: notes }, // what "#" and "[[" link: see References
  openReference: ({ kind, id }) => openItem(kind, id), // a chip's Open; without it, a chip has none
  todoActions: [createTask], // buttons in a to-do: see To-do actions
  templates, // what "+" and "/" put in: see Templates; without it, no templates
  voiceNotes: {}, // "+" and "/" offer to record one: see Voice notes; without it, none
};
```

Pass it as `host`, or once for many editors with `<EditorHostProvider host={host}>`.

## Mentions

`mentions` says whom `@` lists: everyone, in `initialData`, matched in the editor without tone marks and
with the names that start with what is typed first; or `fetcher(query)`, for more people than a page
holds. Eight show at once, in the order given.

```ts
const mentions: MentionSource = {
  initialData: [
    { id: me.id, name: me.name, avatar: me.avatar, detail: 'You', aliases: ['me'] },
    { id: 'mai', name: 'Mai Võ', detail: 'Friend · not shared with yet' },
  ],
  // Once a person is in the text. For one who cannot open it, an offer to let them.
  onPick: (person) =>
    canOpen(person.id)
      ? undefined
      : {
          text: `${person.name} can't open this note yet.`,
          label: 'Let them see it',
          run: () => {
            share(person.id);
            return `${person.name} can see it once you save.`;
          },
        },
};
```

`detail` is a second line under the name: who they are to the reader, or which of two of one name.
`aliases` are other words that find them, typed whole ("@me"). What `onPick` gives back shows under the
editor with its button, on a phone in a bar over the keyboard, for ten seconds; what `run` gives back is
said next. It is called too when a person's chip is changed to another person. A mention stores the
person's id and name: `docMentionIds` in editor-core lists the ids, to tell them.

## Uploads

The host's `upload(file, { kind, signal, onProgress })` sends a file and resolves to the address the
document stores for it. `kind` says what the file goes in as (`'image'`, `'video'` or `'file'`).
`onProgress` takes how much of it has gone, from 0 to 1, as often as the host likes, or never: the bar
then only shows that something is happening. `signal` is aborted when the person cancels or the editor
is taken out; whatever the upload does after that is taken as cancelled, never as a failure. A host
written for the file alone, `upload: (file) => …`, works as before.

While a file uploads, its place in the document shows a card: its name, a small preview for a picture,
a progress bar and Cancel. The card is not part of the document, so nothing half-sent is stored, seen
by a collaborator or put in the undo history, and it follows every edit around it, a collaborator's
too: one in its own line included, and if that line is deleted, it stays where the line was. Once the
file is in, its block takes the card's place in one step, which Undo takes back, and only while the
editor takes edits. If the upload fails, the card says so, with Retry, which sends the same file again,
and Remove. The notice under the editor, which screen readers read out, names each file as it goes in,
fails, or cannot be put in where it was to go, after any refusal of the files that came with it; the
card's own words are shown, not read out, and its buttons are described by the file's name. Files that
came together go in in their order, however their uploads finish, and only the last is selected, unless
the selection moved while they uploaded (someone typed on, or went elsewhere): then it stays where it
is, so that a sentence typed meanwhile is not cut in two. At most two pictures are made ready at a
time, the others saying "Preparing…" until their turn. A carousel's new slides and a replacement say
how far they have got in the notice under the editor instead. The code that sends files (the checks
below, the cards, and what makes pictures smaller and takes their location out) is a chunk of its own,
loaded with the first file that goes, not with the editor. A paste or a drop is taken at once, and the
place the files go to is held from then on, through every edit; the first time, their cards, and any
refusal, show a moment later. If that chunk cannot be loaded, the notice under the editor says the
files did not upload, and the next file loads it again.

Files come from the pickers, several at a time for pictures and files (one video at a time), from a
paste and from a drop, where they go in where they were dropped. Files dropped on the editor beside
its text, on its toolbar or its dock, are refused there, rather than have the browser leave the page
to open them; text dragged there is left alone. A paste takes the files on the
clipboard when it has no text beside them (a screenshot, a picture copied), or text that only names
them or gives their paths, with no HTML (a file manager's copy); any other text is pasted as text. A
file pasted or dropped goes in as a picture or a video by its type, and anything else, sound
included, as a file block; a HEIC or HEIF photo that came with no type is told by its name (".heic",
".heif", or ".hif" as some cameras name one), and goes with the type its name tells, so the host's
upload sees what it is. Each file is checked on its own:
a picture must be an image and a video a video, any other file one of `acceptedFileTypes` (MIME
types, wildcards or extensions, read as a file input's `accept` reads them), and none may be larger
than `maxFileSize` (20 MB when the host names none). A notice names each file refused, and the
others go in.

Pictures are made smaller before they upload. A photo of 100 KB or more (a JPEG, or a HEIC or HEIF
photo where the browser can read one) is scaled so that its long edge is at most 2048 pixels and
encoded as a JPEG at 0.82, which also leaves all its metadata behind. A PNG or WebP picture keeps
its type, for its transparency and its crisp text, and is only scaled, and encoded again, when it is
larger than that; a lossless WebP stays lossless. The others go as they are: a picture under 100 KB,
a PNG or WebP picture that moves, a picture of any other type, one the browser cannot read, and the
original whenever making it smaller fails, or would not make it smaller, scaled or not (a screenshot
drawn again is often larger than it was written), unless few browsers would show it (HEIC, HEIF). The
size limit is checked against the picture as it goes, so a 12 MB photo that becomes 1.5 MB goes in
under a 2 MB limit.
`imagePolicy` changes the numbers (`{ maxEdge, quality, type }`, `type` being `'image/jpeg'` or
`'image/webp'`: a browser that cannot write WebP gets a JPEG at the same quality).

With the policy on, as it is by default, a picture reaches the host's `upload` without where it was
taken, whether it goes in as a picture (from the picture picker, a paste or a drop, a slider's new
slides, Replace) or as a file (from the file picker, through "+" or "/", Replace on a file block, or a
paste or a drop of one whose type does not say it is a picture), and then only ever cleaned, never made
smaller, its block giving the size of the file that went. Either way, a picture is told by its bytes,
whatever its type or name says, and by its type only when they say nothing: a JPEG that came as a GIF
loses where it was taken as any JPEG does, and a GIF named as a JPEG stays one, still moving. It
goes with none of its metadata when it was encoded again, and when it goes as it is, a JPEG, PNG, WebP,
HEIC, HEIF, AVIF or TIFF picture with its pixels untouched, without its Exif GPS directory and every
value in it (the latitude and the longitude, the height, the place's name), its XMP, a JPEG's Photoshop
resources (IPTC: a city, a country) and the pictures after its first (an HDR gain map, a depth map, a
motion photo's video), a PNG's raw profiles, and whatever else a JPEG, a HEIF picture or a WebP holds
that does not show it, which a maker or a program may keep a place in as no look finds it: a JPEG keeps
only JFIF's header, its Exif, an ICC profile and Adobe's colour transform, a HEIF picture its file
type, metadata and media data (any other box, a motion photo's video among them, is blanked in place),
a WebP its picture, alpha, animation, ICC profile and Exif, and a GIF its frames, their times, how often
it plays and its ICC profile; except that its maker notes, which some
cameras write a place's name in, and the rest of its Exif (its Orientation, so it still shows the right
way up, its time and time zone, a caption) stay, and that an SVG picture, a camera's raw file
in a format of its own (one not laid out as a TIFF), any other file, and every picture and video with
`imagePolicy: false` go as they were picked, where they were taken included.

A video goes without where it was filmed too, as a video or as a file, where it is in the container
phones film in (MP4, MOV, 3GP): the metadata and the user data of the film and its tracks, its title and
chapters among them, any box a player has no need of, a track of metadata over time (an action camera's
places, a phone's), and a drone's subtitles that say its place. They are blanked in place, so nothing is
encoded again and the film is the same, bit for bit; only its index is read into memory, never the film.
A video in another container (WebM, MKV, AVI), or one the editor cannot read, goes as it was picked,
since no browser can encode a film again.

A picture the editor cannot read that way fails closed, whatever its bytes show, since its metadata may
be compressed or laid out where no look finds it: one in a container the editor does not read (a JPEG
XL, a BigTIFF, a JPEG 2000, a HEIF file with a track or a `mini` box, or of no picture's brand), one
not as its format has it, one that still holds something that may say where it was taken where the
reads do not look (a comment, a thumbnail's own Exif), and one that would take more work to read than
any picture needs. It is encoded again where the browser can decode it, even when it moves or comes out
larger (at its own size, sent as a file), and where the browser cannot, it is refused, and the notice
names it.
`imagePolicy: { unreadable: 'send' }` sends such a picture as it was picked instead. Only a BMP or an
ICO picture goes as it is in a container the editor does not read, since their formats hold no
metadata; should its bytes show some all the same, it fails closed too.

Without `upload`, the editor takes no files, since it keeps none it cannot send: it offers no picker
(no picture, video, file or image slider in the "+" sheet or the "/" menu, no Replace, and no picture
to add to a slider or change in it), and leaves files pasted or dropped on it to the page.

## Voice notes

With the host's `voiceNotes`, and its `upload`, the "+" sheet offers Voice note, and a note's "/" menu too,
where the browser has a microphone to ask for (a page over https; not every app's web view does). It opens
a sheet that records at once, once the microphone is allowed, and shows how long it is and how loud it is
heard. Stopped, it can be heard, recorded again or put in. It ends by itself at its longest; when the
microphone is taken away, by a call say; and on a phone as the app is left or the screen locked, since the
phone gives silence from then on. What was said is kept each time, and the sheet says why it stopped. The
screen stays on while it records, where the browser can keep it so. A press beside the sheet does nothing,
so that none loses a recording. The microphone is on only while it records.

```ts
const voiceNotes: VoiceNotes = {
  // Optional: the app's own way to the microphone, asked for first (a mini app's permission, a consent).
  // False, and the sheet says it isn't allowed, with Retry.
  allow: () => app.askForMicrophone(),
  maxSeconds: 300, // the default
  // Optional: speech to text, for "Turn into text" on each sound file. See below.
  transcribe: async ({ url, name, seconds }, { signal }) => (await api.transcribe(url, { signal })).text,
};
```

A recording goes in as a file block, through `upload` as any file does, named by its day and time: AAC in
an MP4 (`.m4a`) where the browser can write one, which every phone plays, else Opus in a WebM (`.weba`) or
an Ogg, about half a megabyte a minute. Let `acceptedFileTypes` and the server take `audio/mp4`,
`audio/webm` and `audio/ogg`. A sound file, recorded here or not, plays where it is, in the editor as in the read view:
its card, and the browser's player under it, which loads nothing before it is played.

With the host's `storage`, a sound file and a video of half a minute or more go on where they were
stopped, on this device. editor-render's README says how, and how the read view does it too.

The recorder is a chunk of its own, with its Vietnamese, loaded as the sheet first opens. A page that sends
a `Permissions-Policy` header has to allow `microphone` in it.

**Into text.** With `transcribe`, each sound file in a text that takes edits offers "Turn into text" under its
player. Nothing is sent before the press, and a host may ask for a consent of its own then: reject with an
`AbortError` where it is not given, and nothing is said. While it works, the file says so and offers Cancel, which
aborts the `signal`; so does the editor going. The words go in right below the recording, a paragraph for each
line, wherever it is by then, as one step the notice offers to undo. Resolve with `''` where nobody speaks: the
editor says so. Reject with an `AiRunError`, as [AI help](#ai-help) does, where you limit it now (`busy`) or it is
off (`off`): its message is shown, in your words; any other error reads as "Couldn't turn this recording into
text". Lend `transcribe` only while it may be used, and take it back when not: the button comes and goes with it.

## Drafts

`draft={{ key }}` keeps what is typed on this device, through the host's `storage`, so a reload or a
WebView the system closed in the background loses nothing. A change is saved once typing pauses, 1.5
seconds after it was made at the latest, as some WebViews close with no event at all, and at once when
the page hides or the editor is taken out. The next editor built with the same key offers the draft
back the first time it takes edits, after `ready`, so a value the host loads first is in by then:

- an empty editor takes the draft back at once, with a notice whose button discards it (Undo brings the
  draft back). The notice ends with the next change to the document, since Discard would then take the
  new words too;
- an editor holding other words keeps them, and offers the draft above the text: "You have an unsaved
  draft", with Restore and Discard. The offer stands until it is answered: no time or edit ends it, and
  Restore is an edit Undo takes back, so answering late loses nothing typed meanwhile. What is typed
  meanwhile is saved as ever; Discard then lets go of the draft offered, and what was typed stays the
  draft. Discard says so with Undo, which offers the draft again, until the next change to the
  document.

Call `handle.clearDraft()` once what was typed is sent or saved: it drops the draft and ends its notice.
An older draft that is offered, and not answered yet, is not what was sent: it stays, and is offered until
it is answered, in this editor or the next. When the editor may be gone by then (a composer that closes on
Send, a page left while the request was out), call `discardDraft(storage, key)` with the host's storage
instead: it needs no editor, and drops whatever is kept. With the editor still there, call only
`clearDraft()`.
`discardDrafts(storage, { keyPrefix })` drops every draft whose key starts with the prefix, for signing
out on a shared device.

The key is read once, when the editor is built. To write another item in the same place, mount a new
editor (in React, give it a new `key`): a key changed later is ignored, with a warning in the console.
Use one key per thing being written (a new comment on an item, a reply, a description), and make it
tell apart the people who may share a device, with their user id, say: anyone with the device can read
the storage. A draft nobody touches is dropped after `ttlDays` (7 by default); at most 50 are kept, and
one longer than 256 K characters, as stored, is not kept. A shared document (`collaboration`) keeps no
draft.

## References

Chips link a task, a note, an event, a project, a drawing or a day into the text. All but days come from
the host, a provider for each kind (`references: { task, note, event, project, drawing }`), and each kind is
offered only where its provider is; days are built in, offered wherever `@` is.

```ts
const tasks: ReferenceProvider = {
  // The items for what was typed: { id, label, detail? }, detail a second line (a project's name).
  search: async (query, { signal }) => (await fetch(`/api/tasks?q=${encodeURIComponent(query)}`, { signal })).json(),
  // What each chip shows now, by id: { access, label?, status?: 'open' | 'done' | 'closed', own?, picture? }.
  resolve: async (ids, { signal }) =>
    (await fetch('/api/tasks/states', { method: 'POST', body: JSON.stringify(ids), signal })).json(),
  // A tick on the to-do a task was made of: see "A to-do and its task".
  setDone: (id, done) => api.setTaskDone(id, done),
};
```

- **Typing.** `#` followed by anything but a space or another `#` lists tasks: `# `, `## ` and `### `
  still make headings, and `C#` in a word opens nothing. `[[` lists notes, events, projects and drawings
  together, each kind with a fair share of the eight places. `@` lists people, those with
  a word that starts with what is typed first; and days once a number follows, read in the editor's
  language by editor-core's `parseDateQuery` ("@25/12"): words never list days, as "@mai" may be Mai or
  tomorrow. The reading of days (editor-core's `./date-query`) loads with the list's own code, never in
  the first load. A list asks
  `search` once typing pauses (about 200 ms), and a newer query aborts the request before. An empty
  answer closes the list. Reject when the search could not be made, with no connection say: a quiet
  line says so in the list's place, and typing on asks again.
- **Without a trigger.** "Link a task", "Link a note" and so on in the "+" sheet, and on a desktop among the
  "/" items, open the same search in a sheet; "Date" offers today, tomorrow and next week's Monday, and
  any other day in a calendar of the editor's own, since the web view of some Android apps opens none.
  The chip goes in where the caret was, followed through whatever changed meanwhile, and only while the
  editor takes edits.
- **What is stored.** A chip is editor-core's `mention` node, `{ kind, id, label }`, of the provider's
  kind or `'date'` (a person's is `'user'`): its HTML and text keep "@label" for every kind. A day's
  id is its date, `YYYY-MM-DD`, and its label the day with its year in the author's language ("Thứ 6,
  25/12/2026", "Fri 25 Dec 2026", editor-core's `dateChipLabel`), right on any later day. The editor
  draws a day as it reads today ("Ngày mai"), and in the error colour once it has passed on an unticked
  to-do.
- **What resolve says.** With `resolve`, a task's or a note's chip shows its title and status now: done
  struck through, closed muted, and "No access" where the reader has none. It is asked once for every
  chip of a kind drawn at the same moment, up to 100 ids a call and only for ids without an answer from
  the last minute. Answers are kept for each provider object, so keep the same object. One more than a
  minute old is asked for again at its chip's next need: the chip drawn again (a note opened again),
  the editor's focus, the page shown again. Meanwhile, and where that call fails, the chip shows the old
  answer, so a page left open for hours catches up without a flicker. An id an answer leaves out keeps
  its stored label, and is asked about again in the same way, as access may have been granted since. A
  call that fails is asked again at the next need, never in a loop. What it says is drawn, never
  written into the document: every reader would rewrite it, and in a shared note one without access
  would erase the title. Without it, chips show their stored labels.
- **A picture under a chip.** What `resolve` says may hold a `picture`, `{ src, width, height }`: a drawing's,
  say, as it is now. A chip that stands alone on its line, blanks aside, has it under the line, 480 px wide at most
  and on white, in every theme; in a sentence, a heading, a list or a table a chip is only its name, so that the
  writer chooses by how they write it. A chip just put in waits a moment, as it may be the first word of a
  sentence, and the picture goes as soon as a word stands beside it. A press on it is one on the chip. The
  document holds the chip alone, so an app without this shows its name. `src` is an address a plain `<img>`
  loads (`http`, `https`, or a path on the page's own origin), and without both sizes, in pixels, there is no
  picture: its room is kept while it loads. Give a changed picture a new address. Where one does not load, the
  chip is only its name again, and what it points at is asked for once more, as the picture may have changed
  since; the same address is tried again a minute later at the earliest. It is asked for as the reader comes
  near it, and on paper it is there too.
- **"No access" hides nothing.** The label a chip was made with is part of the document: a reader
  without access still finds it in the read view, in text copied out and in the page's HTML. "No
  access" is how the editor draws the chip, not a redaction; keep out of a document what some of its
  readers may not see.
- **A chip's row.** A tap or a click on a chip brings up its row in the toolbar, as does the button
  the toolbar shows for the chip right before the caret: Open, through `openReference` (a day has
  none), Change, which opens the same search or the same days, and Remove. A tap with a phone's
  keyboard down leaves it down. In a read-only editor any chip but a day's is a link
  where the host has `openReference`: a click opens it, and so do Enter and Space once Tab reaches it.
- **What Open is given.** `openReference` gets the chip's kind and id as the document holds them, and
  any client that writes documents may have set them: check both (a kind you know, an id of the form
  yours take) and encode them before building an address from them. The editor asks it only for a
  person's chip (`'user'`) or one of the kinds above, whose id is at most 128 characters long.

- **A to-do and its task.** A task made of a to-do in this very document (by one of the host's
  [`todoActions`](#to-do-actions), say) is told by `own: true` in what `resolve` says of it. With
  `setDone` as well, the two are done together: the box shows the task's status, and ticking it, or
  taking the tick back, tells `setDone`, three seconds after the last press, so that a slip is never
  passed on, and at once as the page is hidden or the editor goes. The status is drawn, not written into
  the document. Where `setDone` rejects, the tick goes back and a notice says why: with an error named
  `NotAllowedError`, that they may not change the task; `InvalidStateError`, that it can only be changed on
  its own page, with a button that opens it; any other, that it could not be reached. Somebody else's tick
  is theirs to pass on: the task is asked about again a few seconds later. A page closed right after a tick may
  take the request with it: `ticked`, beside `setDone`, hears at each press what the task is to be, and `null`
  once that is settled, so that you can write it down for the next start. A to-do with two such tasks is
  tied to neither. `own` is of one document, and answers are kept by provider: lend each document's
  editor a provider object of its own. A template saved of the document leaves its own tasks out.

What only a chip being asked for needs loads then, so an editor that links nothing never downloads it:
the search sheet and the date sheet as the "+" sheet opens, "/" lists its items or a chip's row comes
up; the row itself as the toolbar first shows a chip's button; what reads resolve's answers with the first
chip whose provider has one; what draws the pictures under chips with the first that has one; and what keeps a to-do in step with its task with the first such task.
Where that code cannot load, offline say, Change and the
entries in "+" and "/" say so in the notice under the editor, and the next press asks for it again;
an entry from "/" takes out what was typed for it, as every "/" item does. Remove needs nothing more
than the row.

## Pasted links as chips

A link to a task, a note or any other of these, pasted alone (an address and nothing else, as plain text or
HTML), becomes its chip where the provider can tell which item the address points at: give it a `parseUrl` too.

```ts
const tasks: ReferenceProvider = {
  search,
  resolve,
  // The task an address points at, read from the address alone (no request): its id, else null.
  parseUrl: (url) => /^https:\/\/tasks\.example\.com\/t\/(\d+)$/.exec(url)?.[1] ?? null,
};
```

- **What happens.** The link goes in as any link does. Once `resolve` says the reader may see the item,
  and what it is called, the link becomes the item's chip, labelled with that title, and the notice under
  the editor says "Pasted as a task" (or "Pasted as a note") with Undo, which puts the link back as it was
  pasted, edits made since or not. The editor's own undo takes back the chip first, then the paste; what
  is typed right after the chip is a step of its own, taken back before it. Since the chip stores that
  title, an answer from the last minute is taken at once, and an older one asked for again first.
- **Following the document.** The link is found again where it was pasted, followed through whatever
  changed while resolve was out, typed or a collaborator's, as an upload is; one edited or removed
  meanwhile stays as it is. While a word is being composed (a phone's keyboard composes each one, as
  Telex and VNI do), the chip waits for it to end.
- **When it stays a link.** Without `parseUrl` or `resolve`, without access or a title, where a chip
  cannot go (a code block, a section's or a tab's title), over a selection (a paste there links the
  selection, as before), or where the editor stopped taking edits meanwhile.
- **What `parseUrl` is asked.** The address as the link stores it, always http or https: "example.com/t/12"
  pasted is asked as "https://example.com/t/12". A task's provider is asked before a note's, right after
  the paste goes in, and answers at once, from the address alone; one that throws counts as knowing none.

What makes a pasted link its chip, and reads the address, loads with the first word pasted alone where
a provider has `parseUrl`; one that cannot load, offline say, leaves the link a link, and the next such
paste asks for it again.

## Link cards

An address alone on its line shows a card under it, with the page's title, the address's own host and the name
its site goes by, a few words of it and its picture, once the host's `linkPreview` has said what they are:

```ts
linkPreview: async (url, { signal }) => {
  const page = await api.previewOf(url, { signal }); // your server opens the page
  return page && { title: page.title, description: page.description, siteName: page.site, picture: page.picture };
},
```

- **A card or a link.** The writer chooses by how they write it: the address itself, alone on its line, is a
  card; given words of its own, or in a sentence, a list or a table, it is a link. There is no setting to
  keep, and nothing of the card is stored: the document holds the link, and an app without this shows that.
- **Where it leads.** All of a card but one thing is what the page says of itself, and a page may call itself
  anything. So the host in the address is always on it, whole and before the site's name; of a very long one its
  end, which says whose it is.
- **What is asked.** Each address once for the page, editors and read views together, four at a time, and
  0.8 seconds after the last change. `null` leaves the link a link; a rejection does too, and it is asked
  again a minute later at the earliest.
- **What is not.** An address that seems to carry a token, a key, a code or a signature, or one of a page that
  does something as it is opened (a password reset, an invitation, "unsubscribe"): opening it could use it up.
  Nor one that no page of the open web has: an IP address, `localhost`, a port or a password of its own.
- **On your server.** The address comes from the document, which anybody who may write it wrote. Open it from
  where it can reach nothing of your own network, follow redirects with the same care, and read no more than
  the head of the page. Serve the picture from your own address: its site would otherwise see who reads, and
  when.

The card is drawn by the stylesheet from the line's own attributes, with no element in the text, so that a
phone's keyboard, Backspace on the next line and a copy work as ever. editor-render's `enhanceRichContent`
draws the same cards in the read view, there as one link to press (`linkPreview`, the same function).

## Find and replace

In a note, Find, the first entry in More options, opens the find bar in the toolbar's place: above the
text with a mouse, where the entry shows its chord, and over the keyboard on touch. Mod-F (Ctrl+F, or
⌘F on a Mac) opens it too while the text has focus. Text selected within one block fills its field. It
finds what is typed once typing pauses, also while a keyboard is still composing the word, as Android's
keyboards do until a space, and at once as the word is done: each match is highlighted, the current one
more strongly, and "3/12" says which one is current, or "No results" that nothing matches, in the bar's
second row over the keyboard, so that the field keeps its width on a narrow phone. A screen reader is
told "3 of 12" once typing pauses, and at once after Next or Previous. Enter goes to the next match and
Shift+Enter to the one before, as the arrows do, but not while a keyboard is composing a word; pressed
before typing pauses, Enter goes to the first match of what is typed, from the caret, not past it.
Mod-F again, anywhere in the bar, selects the field's text. Escape or Close closes the bar and takes
the highlights away, and the text has focus again, with the current match selected if it was gone to or
could be seen.

Each block is searched on its own, so no match runs from one block into the next, and a line break reads
as one character that no query holds. A chip is read as the words it shows, a person's name, a task as
it is called now, "Tomorrow" for a day, and a match in them takes the whole chip; Replace leaves chips as
they are. Case and accents count only while Match case
("Aa") or Match accents ("Áá") is on: by default "viet" finds "Việt" and "VIỆT", as editor-core's
`findAll` finds them. The matches follow the document as it changes: found again at most every 150 ms
while this person types, and at once after a change from someone else on a shared document. The
current match stays current while it is there. At most 500 matches are highlighted at once, those
around the current one, moving on with it; the count still counts every match.

Going to a match shows it first: the closed sections around it open, its tab shows, and its slide
scrolls into the carousel's view; then it scrolls into view, clear of the bar and the keyboard, and
within any box the note scrolls in, and sideways into the view of a wide table or a code block's long
line, at once, also where a box or the page scrolls smoothly (`scroll-behavior: smooth`), so that the
page moves only for what a box cannot show. A section opened so is stored and shared, as a press on its
toggle is, so others on a shared document see it open too, but it is no step of Undo. A search alone
only shows the current match where it can already be seen: what it takes to reveal one waits until it
is gone to.

While the editor takes edits, Replace shows a second row. There Replace, or Enter in its field, changes
the current match and goes on to the next; a current match not shown yet (in a closed section, say, or
in a wide table scrolled away from it) is gone to first, and changed on the next press. Replace all
changes every match in one step, which one Undo takes back, said in the editor's notice ("Replaced 12")
with Undo beside it. A replacement takes the marks of the first character it replaces. The bar opens
from the text, so only while the editor takes edits; if the editor stops taking edits while it is open,
it goes on finding, and Replace goes. Comments and descriptions have no find: there Mod-F stays the
browser's. Nor do read views or a note that takes no edits, which are not the editor: the browser's own
find (Ctrl+F, ⌘F) finds the text they show.

The highlights are `--ze-find-match` and `--ze-find-match-current`, with
`--ze-find-match-current-ring` around the current one: see-through, so that the text keeps its
colours, light or dark, and a selection over a match still shows. Above the text the bar stays in view
as the page scrolls, below what the host keeps at the top of the page (`--ze-page-inset-top`). Its code
is a chunk of its own, which an app loads as Find comes near, once the text has focus with a mouse or
as More options opens, or else the first time the bar opens, and so is the replace row's, the first
time Replace is pressed. Mod-F before the bar's code is in takes focus out of the text until it comes,
so that what is typed for the bar goes nowhere rather than into the note, and the bar opens with the
selected text all the same. If one cannot load, offline say, the editor's notice says so, the bar stays
closed, or Replace off, and the next press tries again; after Mod-F the text has focus back, unless
something else took it meanwhile.

## To-do actions

A host may lend actions for a to-do: make it a task, remind someone of it, send it on. Each is a
button with its own label, right after Italic in the toolbar while the caret is in a to-do item (Bold
and Italic stay on a 360px screen, and the row scrolls to the rest), and on a note with a mouse in the
toolbar over a selection that lies within one. They show only while the editor takes edits, on every
surface, and nowhere without them.

```ts
const createTask: TodoAction = {
  id: 'create-task',
  label: 'Tạo việc', // the button's words, in the host's language
  icon: 'task_alt', // one of the editor's icons; a default where it is not one
  // Called inside the tap: a host may open its own sheet or window here.
  run: async (todo) => {
    const task = await api.createTask({ title: todo.text, done: todo.checked });
    return { kind: 'task', id: task.id, label: task.title }; // or nothing, to add no chip
  },
};
```

- **What it is given.** The to-do's own line (its first paragraph, not the items nested under it) as
  `text`, its chips said as editor-core's `chipAsText` says them, the same text `docTodos` gives for it:
  "Gọi @Mai Võ về hợp đồng trước Thứ 6, 25/12/2026". Its `chips`, in order, as stored
  (`{ kind, id, label }`, a person's kind `'user'`), and whether it is `checked`. Its `parts` are the same
  line in order, words and chips, `['Gọi ', chip, ' về hợp đồng trước ', chip]`: for a host whose task has a
  field for the day, say, and so needs no day at the end of its name.
- **Inside the tap.** `run` is called in the tap itself, before any await or change of state, so a window
  or a sheet the host opens there is allowed. While it runs, its button shows it is working
  (`aria-busy`), and no action starts again for that to-do; another to-do's are free. A label is read
  each time the buttons are drawn: a getter can follow the host's language.
- **A chip back.** What it resolves to, `{ kind, id, label }`, goes at the end of the to-do's own line,
  after a space (none where the line is empty or already ends in one), drawn as any chip of its kind: a
  task's shows what its provider's `resolve` says of it. It is one step of Undo, what is typed just
  before or after it kept out of it, on a shared note too, and the caret stays where it is. The to-do is
  found again wherever it went meanwhile: lines typed above it, words typed in it, its tick, Enter at
  the start of its line (which leaves an empty to-do above it), a collaborator's change to its list.
  Only a collaborator's words in its very line lose it. While a word is being composed, the chip waits
  until none is.
- **When nothing is added.** Where the to-do is gone by then (deleted, joined to the one above, made a
  bullet), the editor no longer takes edits, or the chip is none the editor keeps, the notice under the
  editor says the action was done but its link couldn't be added. A chip needs a `kind` of at most 32
  characters, `'user'` for a person: one missing or empty is refused, never taken for a person's. Its
  `id` is at most 128 characters, and a label past 512 is cut.
- **Failing.** A rejection with an `AbortError`, the person cancelling in the host's own UI, says
  nothing. Any other says "Couldn't: Create task" ("Không thực hiện được: Tạo việc"), with the action's
  label alone: what the error says is never shown, and the editor writes the to-do's text nowhere.

What runs an action (the line it is given, the to-do followed, the chip it gives back, the notices)
is a chunk of its own, which starts loading as the buttons first show in a to-do, to be in by the
time of a tap. A tap before then, on a slow connection, runs nothing, as a window the action opened
once the tap is over would be refused: the notice says to try again in a moment, until a tap runs the
action. Where it cannot load, offline say, the notice says so, and the next tap asks for it again.

## Beautify

A code block's Beautify button formats its code with the host's `codeFormatter`. Without one, code
blocks have no Beautify. `prettierFormatter`, from the `./prettier` entry, formats JavaScript, JSX,
TypeScript, TSX, JSON, CSS, SCSS, Less, HTML, YAML and Markdown with Prettier 3, an optional peer
that an app using it installs (`npm install prettier`). Prettier loads on the first press, so until
then the entry adds under a kilobyte to the page. Any `CodeFormatter` will do: `canFormat(language)`
says which blocks get the button, and `format(code, language)` formats one.

## Pictures

A selected picture's row in the toolbar has View, a carousel's slide too. It shows the picture full
screen in editor-render's picture viewer, among every picture of the document in order. While the
editor takes no edits (`readOnly`, or `ready={false}`), a click or a tap on a picture opens it, as in
the read view, and so do Enter and Space on a picture reached with Tab; a press that ends a swipe
through a carousel opens nothing. The viewer speaks the editor's language, and the browser's Back
closes it. Focus then goes back to the picture, or, while the editor takes edits, to the editor with
the picture still selected. The viewer's code, editor-render's `./image-viewer`, loads on the first
picture opened, as a chunk of its own.

Where the host takes files (`upload`), the row has Crop and draw too. It opens the picture in a sheet:
a frame with grips crops it (the arrow keys move the frame, and with Shift change its size), Turn left
turns it by a quarter, and a pen and an arrow, each in one of four colours, draw on it. The sheet's
Undo takes back a step at a time, and leaving it with something done is asked first. Nothing is
changed before Save: what comes out goes to `upload` as a new picture, as large as what is kept of
the old one and no larger than `imagePolicy` has pictures, and then takes the old one's place, with
its description and its title, as one step that the editor's Undo takes back. The old file stays
where it is stored: the editor never asks for one to be deleted. A photo comes out as a JPEG, a PNG,
or a picture that can be seen through, as a PNG, and a GIF that moves stands still from then on, which
the sheet says as it opens one.

The sheet reads the picture's own bytes (`fetch`), or the browser would not let it write what it
painted. So pictures at another address than the page's must come with leave to be read there
(`Access-Control-Allow-Origin`), and a page with a Content-Security-Policy must allow them in
`connect-src`, and `blob:` in `img-src`; where one cannot be read, the sheet says that it couldn't
open it. Its code loads on the first press, as a chunk of its own.

## Version history

With the host's `history`, a note's More options offer Version history: the versions the host keeps,
by day, each with its time, its author and why it was kept. A version picked shows read-only, drawn as
the read view draws it, so a page that offers it loads editor-render's `content.css` too. While the
editor takes edits, "Save this version" keeps the document under an optional name, and "Restore this
version" puts a version back as one undo step, with Undo in the notice that says so. On a shared
document the restore reaches everyone as one change of this person's. The sheet's code is a chunk of
its own, which an app loads the first time the sheet opens; if it cannot load, offline say, the
editor's notice says so, and the next press tries again. Focus then goes back to what had it as the
sheet opened, unless something else took it while the code was on its way: the page's title, say, or
the text, which keep it.

```ts
const versions: HistoryProvider = {
  // Newest first: { id, at, author?, reason?, name? }
  list: ({ signal }) => api.listVersions(noteId, { signal }),
  // Any stored value: a document's JSON, its envelope, HTML or text
  load: (id, { signal }) => api.loadVersion(noteId, id, { signal }),
  // Optional: keeps the document as it is now
  checkpoint: ({ name, reason }) => api.keepVersion(noteId, { name, reason }),
};
```

The editor stores no versions itself: the host keeps them, and saves one on its own as it sees fit.
`at` is ISO 8601 or epoch milliseconds, and `author` a display name, as the host maps its user ids.
`reason` is `'created'`, `'automatic'`, `'manual'`, `'pre-restore'` or `'other'`, which says nothing;
a `name` of up to 80 characters shows in its place. Every string the host gives shows as text. A
request the editor no longer needs is aborted through `signal`, and one that fails offers Try again.

Before a restore the editor asks the host to keep the document as it is
(`checkpoint({ reason: 'pre-restore' })`), and restores nothing if that fails, or if the editor took
no edits by the time it answered. Without `checkpoint` there is no "Save this version", and a restore
keeps nothing first. Comments and descriptions never offer Version history.

On a shared document the server keeps the document as it has it, which may not yet have this
person's latest changes. So `checkpoint` should first make sure they have reached it, with the
handle's `changesReached(timeout)` where it has one, so that the version it keeps has them. If they
have not, it throws: a restore then puts nothing back, and says the current version could not be
saved first.

```ts
checkpoint: async ({ name, reason }) => {
  if (!(await (handle.changesReached?.(5000) ?? true))) {
    throw new Error('Changes not on the server yet');
  }
  await api.keepVersion(noteId, { name, reason });
},
```

A version saved for a newer schema than the editor may write, by `schemaCeiling` or by what this
build knows, shows as this build reads it, with Copy text and no Restore, and a line says why; the
restore refuses it too. A host can serve each version stamped with a schema no lower than the note's
own: an editor too old for the note then takes the version read-only too, as it takes the note.

A host can offer Version history from its own menu too: `handle.openHistory()` opens it, also while
the editor takes no edits, when the sheet shows each version with Copy text, and no Restore or Save.
It returns false, and opens nothing, without `history`, or on a comment or a description. Once the
sheet closes, focus goes back to what had it as it opened: the More button, or the host's own button.

## Comments

Words of a note can be commented on, by whoever may write in it, and by whoever may only read it. The host keeps
the comments (`EditorHost.comments`); nothing of one is in the document:

```ts
const comments: CommentsProvider = {
  list: ({ signal }) => api.threads(noteId, { signal }), // every thread, the resolved ones too
  begin: (passage, content) => api.begin(noteId, { ...passage, content }), // these answer with the thread as it is then
  answer: (thread, content) => api.answer(noteId, thread, content),
  change: (thread, comment, content) => api.change(noteId, thread, comment, content),
  settle: (thread, resolved) => api.settle(noteId, thread, resolved),
  removeComment: (thread, comment) => api.removeComment(noteId, thread, comment),
  removeThread: (thread) => api.removeThread(noteId, thread),
  subscribe: (changed) => socket.onComment(noteId, changed), // optional: what others say shows at once
  mentions: members, // optional: whom "@" lists in a comment
};
```

- **Where they are.** The words somebody commented on are marked in the text. With words selected, Comment in the
  toolbar, and in the one over the selection, begins a thread about them; with the caret in marked words the
  toolbar's button opens theirs, else all of them, as More options does, which says how many are open. They stand
  beside an editor 1024px wide or more, with a mouse, in the outline's place, and in a sheet anywhere else. The
  handle's `openComments(threadId?)` opens them from the page's own button, or a notice's link.
- **What is done with them.** A thread is answered, resolved, and opened again (`canResolve`). A comment is changed or
  deleted by whoever may (`canEdit`, `canDelete`), the first one with its thread (the thread's `canDelete`); it is
  asked about first. A comment is written in an editor of its own, as one is anywhere; Ctrl or ⌘ and Enter send
  it. What could not be sent stays, though the list is closed in between, for as long as the page lasts.
- **What they are about.** A passage is kept with its thread as its `anchor` (printable ASCII, at most 2,048
  characters, which only these packages read) and its `quote` (its words, at most 500 characters). It is found again
  by its place in the shared document, where there is one, else by its words and what was around them, and it goes
  along as the text is written in. Once its words are gone the thread stays, and says so; it is about them again when
  they come back. Where a server may make a shared document anew, tell `collaborationExtensions` its `version`:
  places in another one are not looked for.
- **What goes wrong** is said in the editor's words, by the error's name: `NotAllowedError`, `QuotaExceededError` (as
  many comments as there may be), `TooLongError`. Any other says that it could not be done.

A page that shows the document without an editor has the same threads through an entry of its own:

```ts
const { mountComments } = await import('@codertapsu/editor-react/comments');
const mounted = mountComments(element, { provider: comments, host, onCount: (open) => showCount(open) });
button.onclick = () => mounted.open(); // or mounted.open(threadId)
```

`element` is what editor-render's markup was put in, once its interactive parts are wired. A press on marked words
opens their thread, and a button under the words a reader selects comments on them. After the markup was drawn
anew, call `mounted.refresh()`; `mounted.destroy()` leaves it as it was drawn. It needs `editor.css`, as an editor
does. Load the entry as it is needed, since it brings the editor a comment is written in. editor-render's
`./comments` has the marks alone, with no list and no React.

`--ze-comment` is behind the marked words, `--ze-comment-line` under them and round the ones being read about, whose
own background is `--ze-comment-current`, in both. Their defaults do for a light page and for a dark one.

## Printing

With the host's `print`, a note's More options offer "Print or save as PDF": the document as it is now, drawn
as the read view draws it on paper, under its name, with nothing of the page around it.

```ts
const host: EditorHost = {
  // The document's name, where the page keeps one beside the text.
  title: () => note.title,
  // Asked as somebody chooses to print: done once what the page needs for it is in.
  print: () => import('@codertapsu/editor-render/content.css'),
};
```

Leave `print` out where the page cannot print, as in the web view of a messenger's mini app. `handle.print()`
does the same from the host's own menu, also while the editor takes no edits; it returns false, and prints
nothing, without `print`, or on a comment or a description. What prints is a chunk of its own, loaded as it is
asked for: where it cannot load, or `print` rejects, the notice under the editor says so.

## Counts

A note counts its words, characters and reading time. With a mouse, a status line under the text,
inside the editor's frame, says "1,234 words · 7,890 characters · 7 min read", in the editor's language
and with its numbers written as that language writes them. On touch, Info in More options opens a
sheet with the same three counts, kept current while it is open. They are editor-core's `docStats`:
words as `Intl.Segmenter` finds them in the editor's language, and 200 words a minute. Characters are
what a reader counts, spaces included (a letter with its accents, or an emoji with its modifiers, is
one), and:

- each text block is one line, trimmed at both ends: spaces at the end of a line, and empty blocks,
  count nothing;
- each break between two lines counts one ("a", Enter, "b" is 3), as does a hard break (Shift+Enter)
  inside a line;
- a chip counts as editor-core's `chipAsText` says it: a person as "@" and the name, a task, a note and the like as
  its title, a day as its label;
- code blocks, table cells, hidden tabs, closed sections and every slide of a carousel count; images,
  videos, files and embeds count nothing.

While the note changes the counts are taken again at most every 250 ms, never for a selection that only
moved, and only for the blocks a change touched, so a long note does not slow typing. The status line
is not a live region: a screen reader reads it when asked. Comments and descriptions show no counts. The
status line's code loads as the note opens, and its row is there from the start, so the frame keeps its
size as the line comes; if the code cannot load, the row goes, and the next note to open tries again.
The Info sheet's code loads the first time Info opens, and if it cannot load, the notice under the
editor says so and the next Info tries again; the text takes focus back, unless something else took it
while the code was on its way, the page's title say, which keeps it.

`characterLimit` sets a soft limit, on any profile. From 80% of it a counter at the end of the frame
says "1,950/2,000", and over it "−35", in the error colour (`--ze-danger`). A press on the counter's
row, or on a note's status line, right under the last line where a finger goes to put the caret at the
end, leaves the text focused and its caret where it was, and a phone's keyboard up. Nothing is ever cut
or blocked, not even during an IME composition: the host decides what follows, holding back its Send
button say. `onCharacterCountChange(count)` tells it the count as the editor opens and whenever the
number changes, at most every 250 ms while the text changes, on any profile and with or without a
limit; `handle.characterCount()` gives the count at once, for the moment it sends. Both share the
editor's own count, so the host never counts the text again. A screen reader hears "1,950 of 2,000
characters", or how far over the text went, only when this person's edit takes the text across 80% of
the limit, the limit, or back under it: not for a draft that comes back, a value the host loads, or
another person's change. The words go again five seconds later, so that someone who browses the page
later never finds what was said of an old crossing beside the counter as it is now. The counter's code
loads once the text reaches 60% of the limit, as the editor opens if it opens past that (a draft that
comes back too), so it is in by the time the counter shows; if it cannot load, no counter shows, and
the next threshold the text crosses tries again. The host's count needs none of it.

A page can also tell when a file is still on its way into the document, to hold its Save back
meanwhile, or to ask before it closes: `onPendingUploadsChange(count, failed)` tells it how many files
are on their way, and how many of those failed, each time either number changes, and
`handle.pendingUploads()` gives the count at once. Each file counts from the moment its place is held,
before its card shows (Uploads above), until it is in, called off, removed or refused; a failed one
still counts, as it waits for Retry or Remove. So while `count` is more than `failed`, a file is still
moving, and the page can wait for it; once they are equal, waiting brings nothing in, and the page can
say what to do instead. A replacement and a slider's new pictures count too, each until it is in, or
not. Taking the editor out ends them all, and both numbers go back to 0.

## Values

`readEditorValue(value)` reads any stored shape as a document, and `writeEditorValue(doc, ceiling)`
writes the editor-core HTML a form stores ('' for a blank document). `isBlankDoc`, `editorPlainText`
and `editorMentionIds` read a document.

## Shared documents

```ts
import { collaborationExtensions } from '@codertapsu/editor-react/collab';

const collaboration = collaborationExtensions({
  doc, // a Y.Doc
  field: 'zdoc',
  provider, // anything with an `awareness`
  user: { id: 'u1', name: 'An', color: '#1d4ed8' },
});

<RichEditor collaboration={collaboration} ready={synced} />;
```

The document then comes from the Y.Doc, and Yjs owns undo. editor-core's `./collab` entry seeds and
reads Y.Docs and watches their schema.

## Outline

While a note has a heading, its More options offer an outline: headings 1 to 3, nested as the table of
contents nests them, and a heading with no text as "Untitled heading". With a mouse, on an editor
1024px wide or more (its own width, not the window's), the outline is a panel at the text's end,
sticky as the page scrolls, which More shows and hides. It marks the heading the caret is in, else the
last one scrolled past. Anywhere else, it is a sheet.

Choosing a heading opens a closed section around it and shows its tab, then scrolls it to the top. From
the panel, the caret goes to the heading's start. From the sheet, it goes there only if the person was
typing: on a phone with the keyboard down, the keyboard stays down. A section opened so is written, as
its own toggle writes it: stored, shared, and one undo step.

A page with a sticky header sets its height in `--ze-page-inset-top`: the panel sticks under it, and a
heading scrolled to stops under it.

Until the outline first opens, the editor only reads the headings: the panel, the sheet and going to a
heading are a chunk of their own, which loads then. A press while it loads opens the outline once it
has come, and a press whose load fails opens nothing, so the next one asks again.

## Moving blocks

In a note, with a mouse, a grip shows at the text's left edge beside the block the mouse is over: a list
item, else a whole block, a callout or a table say. Dragged, it moves the block to where a line shows,
scrolling at the edges of the screen, and one Undo takes it back; Escape calls it off. A list item goes
anywhere in a list of its kind, its own or another, deeper as the mouse goes to the right. A click selects
the block. It is drawn over the text's own margin, so nothing moves to make room, and its code loads as a
mouse first comes over a note.

Alt+Shift+↑ and ↓, and Move block up and down in the toolbar's block row, do the same by one place, on a
phone too.

## Keyboard shortcuts and typing tips

With a mouse, a note's More options offer "Keyboard shortcuts", which Mod-/ also opens from the text:
every shortcut by group (text, blocks, lists, moving around, links, tables), with a search that finds
one by its name or its keys, accents and case aside. On a phone, More offers "Typing tips" instead:
the shortcuts that are typed (`# `, `**…**`, `---` and the rest), which a phone's keyboard types as
any other, each with an example.

Keys show as the device names them: ⌘, ⌥, ⇧ and ⌃ on Apple's devices, Ctrl, Alt and Shift elsewhere.
A toolbar button whose action a chord also does shows the chord in its tooltip ("Bold (Ctrl+B)", "Bold
(⌘B)") and in `aria-keyshortcuts`; its name stays as it is.

Both lists come from one table that describes the editor's own keymaps and input rules. A test checks
it against an editor built with every extension, so the two cannot drift apart. The lists and the
table, with the shortcuts' names, load the first time either list opens, as a chunk of their own; the
chords the toolbar's buttons show, and Mod-/, are there from the start.

## Markdown

Markdown is the host's to lend: `markdown: () => import('@codertapsu/editor-core/markdown')`, with
`marked` installed, an optional peer of editor-core. The editor never imports that entry itself, so an
app without Markdown builds without `marked`. The entry loads the first time a paste or More options
needs it, with the editor's own Markdown code, a chunk of its own. Without `markdown`, nothing of this
shows, and a paste goes in as it always has.

On every surface, pasted text that reads as Markdown takes its structure: headings, lists and to-dos,
quotes, code, tables, and bold, links and code in a line. A line end inside a paragraph stays a line
break, as in the text pasted. Only plain text converts, never text pasted as plain text (Mod-Shift-V)
nor into a code block, and only text that Markdown reads as it looks. A paste from an email, a chat or
a terminal often has a line that looks like Markdown among lines that are not, which Markdown would
change, so such text stays as pasted: a line of text right under a heading, a list item, a quote or a
table row (Markdown would run it into that block), a heading right under a line of text, or `---` or
`===` under one (Markdown would make a heading of that line), a line indented as code under no list,
what Markdown would take out of a line (a backslash before punctuation, an entity such as `&amp;`, the
angle brackets around an address, a link's definition), or a fence left open. Prose with an asterisk,
`a**2` or a `#tag` in it stays as it is too, and so does any paste longer than 100,000 characters.

Headings, lists, quotes, code and tables go in only where the paste starts a paragraph whose place can
hold them. Pasted in the middle of a line, at its end, or into a heading or a title (a section's, a
tab's, a step's), only Markdown within a line takes its structure, and text with more stays as pasted;
a table pasted into a table's cell stays as pasted too. A code editor's text copied from a Markdown file
converts whatever it looks like, wherever it goes in, as the code editor says it is Markdown, and Undo
leaves it the block of code it first went in as; from a file in any other language, it stays that block
of code. Numbered lines pasted on their own go in the editor's own way, as a numbered list, with any
Markdown in them as typed. Text that goes in without a paste event, as some phone keyboards put in what
they copied, stays as it goes in. "Paste as plain text" chosen from a menu (a phone's, or a right
click's) can't be told from a paste of plain text, and converts as one would; Undo leaves it as pasted.

The text goes in as pasted at once, whether Markdown has loaded or not, and takes its structure once it
has, as an undo step of its own however soon or late that is: the notice says "Pasted as Markdown." with
Undo, which leaves the text as pasted, as Mod-Z does, and a second Undo takes the paste back. The
structure goes where the text is by then, whatever went in or out around it meanwhile, by this person or
a collaborator; while an input method is composing a word, it waits for the word to end. Text changed
inside before then, even replaced by the same text, stays as pasted, as the structure would wipe out the
change, and so does a paste whose Markdown fails to load (the next paste asks again) or has not loaded
within 15 seconds, and one in an editor that stopped taking edits or was torn down meanwhile. Pasted
Markdown is read as untrusted: a link to `kind:id` stays its text, never a chip, an unsafe link or
picture is left out, and what the editor may not write yet (`schemaCeiling`) is lowered, as in any
paste.

A note's More options offer "Copy as Markdown", and "Download as Markdown" with a mouse or "Share as
Markdown" by touch. Each chip is written as a reader sees it (`@Name`, a date), as Markdown that leaves
the app has no use for a link to `kind:id`; pasted into an app that reads `@Name` as a mention, it may
mention someone there. The file is named after the note's first heading, else its first line, with
`.md`. Markdown starts loading as More options opens, so that an entry runs inside its tap, as the
clipboard and the share sheet ask in some browsers. Chosen before Markdown is in, Copy still writes the
clipboard in the tap, the note's text to follow, where the clipboard takes that (`ClipboardItem`);
elsewhere, and for Download and Share, the notice asks to try again in a moment. A host whose shell
cannot save a file a page makes lends `saveFile(file)`, which gets `{ name, type, text }`, `type` being
`text/markdown`: Download and Share then go to it, a rejection says it failed, and an `AbortError` (the
person cancelled) says nothing. Without it, a download goes through the browser, and a share through
the system's share sheet, with the file where it takes one, else the text; where there is no share
sheet, the note is copied instead.

## AI help

AI help is the host's to lend, with its [Markdown](#markdown), as the input and the answer are
Markdown. Without `ai`, or without `markdown`, nothing of it shows. With both, the toolbar's text row
has a ✨ button, "Write with AI", on every surface; a note with a mouse also has it in the toolbar over the
selection, and as the last item of "/". It shows only while the editor takes edits, and never in
code. It works on the selection, without the spaces and line breaks at its ends, which stay where
they are, or on the whole text with nothing selected, or from "/". Two or more of a table's cells
selected go together, as a table of their own.

Lend the same `ai` object for as long as nothing changed (a module's constant, or `useMemo`): once
it says AI help is off, its entries go as the sheet closes, for as long as the host lends that
object, and another object brings them back. If the host takes `ai` or `markdown` back while the
sheet is open, the sheet closes, its run aborted, and nothing of it comes back by itself.

```ts
import { type AiErrorKind, AiRunError, type EditorAi } from '@codertapsu/editor-react';

// How the host maps its server's answer (the table below).
const kindOf = (status: number): AiErrorKind =>
  status === 429 ? 'busy' : status === 503 ? 'unavailable' : status === 403 || status === 501 ? 'off' : 'failed';

// The server's refusal, as its body says it. Its message is written for the person, in their
// language, only for the reasons named below; any other is for a log, and never reaches the sheet.
interface Refusal {
  error?: { message?: unknown; details?: { reason?: unknown; retryAfterSec?: unknown } };
}
const FOR_THE_PERSON = new Set(['budget_exceeded']);

// How long Retry-After asks to wait, in seconds: written as seconds ("120") or as an HTTP date.
function retryAfter(header: string | null): number | undefined {
  const value = header?.trim() ?? '';
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return seconds > 0 ? Math.ceil(seconds) : undefined;
}

const myAi: EditorAi = {
  run: async ({ action, input, locale, target, signal }) => {
    let response: Response;
    try {
      response = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, input, locale, target }),
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        throw error; // the AbortError, which the editor lets be
      }
      throw new AiRunError('unavailable'); // no answer at all
    }
    if (!response.ok) {
      const { error } = ((await response.json().catch(() => null)) ?? {}) as Refusal;
      const reason = error?.details?.reason;
      const message =
        typeof reason === 'string' && FOR_THE_PERSON.has(reason) && typeof error?.message === 'string'
          ? error.message
          : '';
      // A spending cap's wait is in the body; a rate's in the header.
      const wait = error?.details?.retryAfterSec;
      const retryAfterSec =
        typeof wait === 'number' && wait > 0 ? wait : retryAfter(response.headers.get('Retry-After'));
      throw new AiRunError(kindOf(response.status), message, { retryAfterSec });
    }
    return response.text(); // the answer, as Markdown
  },
  maxInput: 8000, // the default: the longest input, counted as input.length
  targets: ['vi', 'en'], // the default: the languages Translate offers, as BCP 47 tags
};
```

Each run is one `action`: `fix` (Fix spelling and grammar), `diacritics` (Add Vietnamese accents),
`clearer`, `shorter`, `longer`, `formal`, `friendly`, `translate` (with `target`, one of `targets`),
`summarise`, `actions` (Find action items, as `- [ ] ` lines) or `continue` (Continue writing, what
comes next, alone). `input` is the text as editor-core's `docToMarkdown` writes it, a chip as a link
(`[Mai Võ](user:mai)`); `locale` is the editor's language, `'vi'` or else `'en'`; and `signal` aborts
when the person stops waiting (Cancel, or the sheet closed), when the run should stop too. Each action
says what to do, not how: the host's server turns it into its own instructions.

`run` rejects with an `AiRunError`, exported from the package in a module that imports nothing else,
to say why it could not answer. It is known by its `kind`: one of the package's, a host's subclass
too, or any error named `AiRunError` with a known `kind`, as one from a second copy of the package
is. Any other rejection reads as `failed`, an `AbortError` too while `signal` has not aborted: the
editor lets go of a run as the person stops it, so one that ends so by itself, at a time limit of the
host's own, say, is a failure, which Retry sends again. The sheet never shows an error's own text,
only a busy or off host's `message`, as it is: the host's words for the person, in their language.

| The server's answer | `kind`        | What the sheet says                                                                                     | Retry                     |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------- | ------------------------- |
| 429                 | `busy`        | `message`, else that it is busy; with `retryAfterSec`, a line of its own says when it can be used again | off until `retryAfterSec` |
| 503, or no answer   | `unavailable` | that it isn't working right now                                                                         | yes                       |
| 403, 501            | `off`         | `message`, else that writing with AI isn't available here                                               | none: it would not help   |
| anything else       | `failed`      | that it couldn't answer this time                                                                       | yes                       |

A wait may be seconds, for a rate, or hours, for a spending cap; one longer than a month is taken as
a month. Retry and the actions stay off until it has passed, Back or not, for as long as the sheet is
open, and whatever the host's words, a line says when that is: in a moment, in some minutes, or at a
time of day (with its day, when that is not today), as the editor's language writes them. It is worked
out from when the wait ends, again as the page shows again, since a phone stops timers in the
background; nothing of it outlives the sheet.

Nothing is sent before an action is chosen. The sheet first shows what would be sent: its first lines,
and its length against `maxInput` ("1,234 / 8,000 characters"). Text with nothing but white space is
never sent, and neither is text longer than `maxInput`, nor a part of it: the actions are then off, and
a line says why, and how long the text is. The editor never logs the input or the answer.

The answer is read as untrusted Markdown, as a paste is: an unsafe link or picture is left out, HTML is
text, and what the editor may not write yet (`schemaCeiling`) is lowered. A chip stays a chip only if
its `kind:id` was in the input, with the label it had there; any other is its label, as text. A
picture stays only if the input held it, at that address; any other, written in line
(`![alt](address)`) or by a reference (`![alt][name]`), goes before the answer is drawn or put in:
drawing it would fetch its address, which may carry the note's words to any server, or make a request
to the app's own with the person's cookies, when words someone else put in the note ask the model to.
A link stays: it takes a tap. The answer shows read-only, drawn as the read view draws it, so a page
that offers AI help loads editor-render's `content.css` too. Replace then puts it in place of the
input, Insert below after the block the input ends in (with the whole text, after its last words; in
a list, a table or an image slider, after the whole of it), and Continue writing's Insert on from the
input's end, its first paragraph joining the one the input ends in; Retry sends the same again.
Whichever goes in is one transaction and one undo step, with Undo in the notice; on a shared document
it reaches everyone as one change of this person's.

Replace is offered only where the input's Markdown carries all the text holds. Where it does not,
Insert below is the only choice, and a line says why: videos, files and embeds would become links, a
table of contents would go, tabs, steps and image sliders would be lowered, and underline, colours,
alignment, indents, picture sizes and table widths would be lost. Nor is Replace offered where it
would put the answer's table in a table's cell, which the editor never makes: Insert below puts it
after the table. Nor is it offered for two or more of a table's cells, sent as a table of their own:
the answer goes below the table, and a line says so.

What AI help works on is followed through every change from the moment it opens, a collaborator's
too. Once the text sent has changed, its words or its formatting, Replace is off, and a line says why;
Insert below still works. An editor that takes no edits by the time an answer is chosen takes nothing,
and the notice says so.

The sheet, with what writes the input and puts the answer in, and the Vietnamese only the sheet
says, is a chunk of its own (`editor-ai`), which loads with the host's Markdown the first time AI
help opens. Meanwhile the sheet's frame shows, with Close and a line that says it is loading; closed
meanwhile, nothing opens when they come. If they cannot load, offline say, the notice says so, and
the next press asks again.

## Templates

With the host's `templates`, the "+" sheet offers Templates, and a note's "/" menu Template, while the
editor takes edits and where blocks may go. Notes and descriptions offer them; comments keep to
writing. A host that wants them in some editors only lends `templates` to those. The sheet lists the
host's templates, each by its name and description. One picked shows read-only, with Insert, and Back
to the list. It is drawn as the read view draws it, so a page that offers templates loads
editor-render's `content.css` too. The sheet's code is a chunk of its own, which an app loads the first
time the sheet opens; if it cannot load, offline say, the editor's notice says so, and the next press
tries again.

```ts
const templates: EditorTemplates = {
  // In the order to show them: { id, name, description?, own?, content }
  list: ({ signal }) => api.listTemplates({ signal }),
  // The content of one the list brought no `content` of, as it is picked; without it, such a one is left out.
  load: (id, { signal }) => api.loadTemplate(id, { signal }),
  // The person's own, where the host keeps them; each may be left out.
  save: ({ name, content }) => api.saveTemplate({ name, content }),
  rename: (id, name) => api.renameTemplate(id, name),
  remove: (id) => api.deleteTemplate(id),
};
```

With `save`, a note's More options offer "Save as template": it asks for a name, starting from the
document's own (the host's `title`, else its first heading or line), and hands the host the document
made to start from: its to-dos not done, and the people named in it as plain words, so that using it
tells nobody. `list` then answers it with `own: true`. The person's own come first in the sheet, under
"Yours", and are theirs to rename and delete, from the preview, where the host lends `rename` and
`remove`; a deletion is asked first. An error of `save` whose name is `QuotaExceededError` says that
they have as many as they may keep, `TooLongError` that the document is longer than you keep, and any
other that it could not be saved.

The editor keeps no templates itself, and asks for the list each time the sheet opens. A request the
sheet no longer needs, as it closes, is aborted through `signal`, and one that fails offers Retry,
never the error's own text. Every string the host gives, a name or a description, shows as text. A
template whose name is blank is left out, and a description that is not a string (an object of
translations, say) is taken as none.

A template's `content` is an object or a string. An object is a stored value, a document's JSON or its
envelope, read as `readEditorValue` reads one, so a node the editor does not know, or one nested too
deep, is dealt with as in any stored document. One written for a newer schema than the editor's says
it cannot be used, since only what this build reads of it would go in. A string is Markdown, which
the host's [Markdown](#markdown) reads, with its chips kept (`[An Nguyễn](user:an)`), since the host
wrote them; without `markdown`, a template written in Markdown is left out of the list, and a host
whose templates are all objects needs none. A string is never HTML, as a stored value is
(`defaultValue`, `setContent`, `writeEditorValue`): read a template kept as HTML with `readEditorValue`
first, and give the document it reads, or its tags go in as text.

Either way a template is cleaned as a paste of the same content would be, through the editor's own
paste path: a link to an unsafe address keeps its words without the link, a bare host or email address
gets its scheme, a picture or a video with an unsafe source goes, a file with one is left as its name,
and an embed loses an unsafe address. It shows, and goes in, as cleaned, and as the editor may write it
now (`schemaCeiling`), as a paste does. One that holds nothing to put in says it cannot be used, and
has no Insert. Its words go in as they are written: nothing in them is filled in.

Insert puts the template in where "+" or "/" was opened, as "+" puts a block in: after the line the
caret was on, or in place of that line when it is empty, and from "/" in place of what was typed to
find it. An empty line that only a line may stand in, a collapsible section's title say, stays: the
template goes after the section. In a list, a table or an image slider, unlike one block from "+", it
goes after the whole of it: never into an item, a cell or a slide, since a template is a run of blocks
to start from. In a callout it stays inside. The list item it was asked from goes with it if it holds
nothing but an empty line once what was typed after "/" is out, a ticked to-do as well, and so does its
list if it has no other item; an emptied list in an item goes from that item, which stays. An item with
anything else stays, as a cell or a slide does, and one block from "+" still goes into the item. The
place follows the changes made
while the sheet is open, by this person or a collaborator. A change that takes the place away, its line
deleted say, sends the template to the caret instead, and what was typed after "/" goes only if it is
still just before the caret. On a shared document a collaborator's change anywhere in the same
top-level block, another item of the same list say, takes the place away too, since it replaces that
block whole; the caret comes back after what was typed, which then goes as usual. It goes in as one
undo step, apart from the typing before and after it, with the caret at its end; on a shared document
it reaches everyone as one change of this person's. If the editor stopped taking edits while the sheet
was open, nothing goes in, and the notice says why.

## Styles

`editor.css` is the compiled stylesheet. It has no `@layer`, so an app that layers its styles loads it
into its own. The Sass source ships as `scss/editor.scss`. Set `$host` to draw the editor in your own
element:

```scss
@use 'sass:meta';

@layer components {
  @include meta.load-css('@codertapsu/editor-react/scss/editor', $with: ('host': '.my-editor'));
}
```

Every color, radius, inset and layer is a `--ze-*` custom property with a default where it is used.
Map your theme's tokens to them, on `:root` so the sheets and menus drawn in `<body>` get them too. A
dark theme sets `data-theme="dark"` on `<html>`, for the palette and code colors.

The editor's text is 15px, and 16px on an iPhone, where iOS zooms the page for less as the text takes
the focus, and never back.

What the screen keeps at its edges, a status bar or a home indicator, is `env(safe-area-inset-*)` by
default. An app that measures it itself, or that has more there, such as the buttons a messenger draws
over a corner of its mini apps, gives it in `--ze-safe-area-top` and `--ze-safe-area-bottom`: sheets,
the toolbar on a phone and the picture viewer keep clear of it.

## Lower level

`RichEditorRoot` is the editor without its element, host provider and error boundary, for an app that
brings its own: wrap it in `EditorHostProvider` and an error boundary with `RichEditorErrorFallback`.

## License

MIT. The icons are Google's Material Symbols (Apache-2.0), and Beautify's loader is adapted from
Yoopta-Editor (MIT): see [NOTICE](NOTICE).

# @codertapsu/editor-core

The framework-free half of [@codertapsu/editor](https://github.com/codertapsu/editor), a rich-text
editor on ProseMirror via Tiptap 3. It holds what the editors, the read views and a server must
agree on, and nothing that needs a browser:

| Module                 | What it does                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema/`              | The document schema: Tiptap extensions for every node and mark, `SCHEMA_VERSION` and `SCHEMA_ADDITIONS`, the colour palette, the embed allowlist                             |
| `envelope`             | How rich documents are stored (`{ format: 'zdoc', v, schema, doc }`) and `detectFormat` for every legacy shape                                                               |
| `convert/content`      | `contentToDoc`: any stored value — envelope, document, Yoopta value, Yoopta HTML, HTML, plain text — as a document                                                           |
| `convert/html`         | `yooptaFromHtml` (Yoopta's JSON blob, no DOM needed), `htmlToDoc` (the schema's parse rules), `textToDoc`                                                                    |
| `convert/yoopta-json`  | Yoopta content → a document in this schema, with a report of what was simplified or dropped                                                                                  |
| `convert/pm-to-yoopta` | `docToYoopta`: a document back to Yoopta, for old clients, rollback and round-trip checks                                                                                    |
| `convert/sanitize`     | `toValidDoc`: the gate every document passes before an editor, renderer or the Yjs binding sees it                                                                           |
| `convert/lower`        | `lowerDoc`: a document as an older schema can hold it, for clients that have not caught up                                                                                   |
| `render/`              | `docToHtml` (static, escaped, Yoopta-readable mentions), `docToText`, `docMentionIds` (the people the HTML shows), `docMentions` (every chip), `docTodos` (every to-do item) |
| `text/`                | `textStats` and `docStats` (words, characters, reading time), `foldText` and `findAll` (search with or without accents and case)                                             |
| `dates`                | `formatDateLabel`, `dateChipLabel`, `isOverdue`, `isIsoDate`: calendar days for date chips, drawn and checked (`parseDateQuery` is in `./date-query`)                        |
| `profiles`             | What the UI offers to insert on comments, descriptions and notes                                                                                                             |

`@codertapsu/editor-core/collab`, a separate entry so that readers never load yjs:

| Export                    | What it does                                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `yooptaFromYDoc`          | A note's legacy Yoopta Y.Doc (`blockOrder`, `blockMeta`, `blockContents`) as a Yoopta value           |
| `seedYDoc`, `readYDoc`    | Write a document into an empty Y.Doc's `zdoc` fragment, stamping `SCHEMA_VERSION` in `zmeta`; read it |
| `seedUpdate`              | The seed as a deterministic update: same input and key, same bytes, so a retried migration is a no-op |
| `zdocSchemaOf`, `hasZdoc` | Which schema a Y.Doc was written for; whether it holds zdoc content                                   |
| `zdocEpochOf`             | Which seeding a Y.Doc's content descends from: a client holding state from another epoch drops it     |
| `watchZdocSchema`         | Calls back, inside the writer's transaction, when a change needs a newer schema than the stamp        |
| `raiseZdocSchema`         | Raises the stamp, keeping the epoch                                                                   |

`yjs` and `@tiptap/y-tiptap` are optional peers, needed only by `./collab`.

`@codertapsu/editor-core/markdown`, a separate entry so that only an app that reads or writes
Markdown loads a Markdown parser:

| Export          | What it does                                                                                                                                                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdownToDoc` | Markdown as a valid document, with unsafe links and media left out; `{ chips }` says which links to `kind:id` read as chips, `{ breaks }` keeps line ends as line breaks, `{ ceiling }` lowers it for a client on an older schema |
| `docToMarkdown` | Whatever `docToHtml` takes (a document, an envelope, a ProseMirror node), validated first, as Markdown                                                                                                                            |

`marked` 17.0 (`~17.0.1`) is an optional peer, needed only by `./markdown`. See [Markdown](#markdown).

`@codertapsu/editor-core/date-query`, a separate entry so that only what offers days as they are
typed loads the words and patterns that read them:

| Export           | What it does                                                                            |
| ---------------- | --------------------------------------------------------------------------------------- |
| `parseDateQuery` | What someone typed after "@" as the days they may mean, best first. See [Dates](#dates) |

The editor is [`@codertapsu/editor-react`](../react), and the read view
[`@codertapsu/editor-render`](../render).

## Schema versions

| Version | Adds                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | Paragraphs, headings, lists and to-dos, quotes, callouts, code, tables, details, dividers, images, videos, files, embeds, mentions; the marks                                                          |
| 2       | Carousel, tabs (a code group is tabs of code), steps, table of contents; media alignment, image radius, video playback; table borders and density, cell colours and vertical alignment; divider styles |

- **A document is stamped with the lowest schema its content needs** (`requiredSchema`), not the
  newest: `createEnvelope`, `docToHtml` and `seedYDoc` all do. A document that uses nothing
  newer stays at 1, so a client on schema 1 keeps editing it after the schema has grown.
- **A reader older than the stamp** opens the document read-only: `contentToDoc` says
  `newer: true`. A server serves such a client `lowerDoc(doc, itsSchema)` instead: each newer
  block becomes its nearest older form (a carousel its slides, tabs each title in bold over its
  panel, steps an ordered list, a table of contents nothing, as its headings are all there),
  each newer attribute is left out.
- **In a live room the stamp only rises.** The server watches the room (`watchZdocSchema`); when
  a change needs a newer schema it switches older clients to read-only and raises the stamp
  (`raiseZdocSchema`) before the change reaches them.
- `SCHEMA_ADDITIONS` lists what each version added; `introducedIn(type, attr?)` reads it. A node
  type or attribute the schema does not have at all counts as newer than any this build knows,
  as a newer client's would: in a live room the watcher reports it, so the room is raised rather
  than its content stripped. So **stamps come from validated content**
  (`requiredSchema(toValidDoc(doc).doc.toJSON())`), never raw JSON, where a stray attribute would
  stamp a document newer. `createEnvelope`, `docToHtml` and `seedYDoc` do so.

## Colours

Colours come from one palette of nine tokens (`PALETTE`: gray, brown, orange, yellow, green,
blue, purple, pink, red); no colour is null.

- **Cell and divider colours** (schema 2) are stored as tokens.
- **Text colour and highlight** are schema-1 marks, which store a CSS colour. The UI writes the
  token's own value, `PALETTE_COLORS[token].text` or `.highlight`.
- **Every colour is drawn as its token**, never as an inline style: the editor and `docToHtml`
  write `<span data-palette="red" data-color="#DC2626">` and the same on `<mark>`, and the read
  view a class. `data-color` holds the token's palette value, which an older reader takes as a
  CSS colour: 0.2.0 draws a highlight light, not as the keyword.
  Each app maps the tokens to colours per theme, light and dark, so they stay readable on all of
  them. `paletteToken` gives a palette value its own token, Yoopta's table presets theirs, and any
  other colour (hex, `rgb()`, `hsl()`, Yoopta's theme greys) the nearest by hue; reading HTML, a
  colour becomes its token's palette value.

## Embeds

An embed is stored as `provider` + `providerId`, plus the link it came from. The frame source is
rebuilt from those on every render, from a fixed host per provider, and only for an id that
matches that provider's pattern (`isEmbedId(provider, id)`), so an id can fill a path segment or
a query value and nothing else. Any other embed renders as its link.

- `parseEmbedUrl(link)` reads a pasted link: `{ provider, id, url }`, or null to keep it a link.
- `embedSrc(provider, id)` is the frame source; `embedFrame(provider, id)` its title and default
  shape (a ratio for players, a height for posts and audio).
- `embedFramePolicy(provider)` is what its frame gets, whoever draws it. A platform's own
  player or post (every provider but two):

  - `sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"`:
    scripts on the frame's own origin, as players need. Together, those two let a frame lift its
    sandbox only on the page's own origin, and every source here is a third party's. Popups
    ("Watch on YouTube") open as ordinary tabs. No forms, modals, downloads or navigating the page.
  - `allow="autoplay; encrypted-media; picture-in-picture; fullscreen"`: never camera, microphone,
    location, payment or the clipboard.
  - `referrerpolicy="strict-origin-when-cross-origin"`: a frame inherits the page's policy, and a
    no-referrer page gets YouTube's error 153.

  Code its author wrote (CodePen, CodeSandbox) gets `sandbox="allow-scripts allow-same-origin
allow-popups"` and the same referrer policy, nothing else. A page it opens stays sandboxed, so it
  cannot reach back through its opener and navigate the app's tab. It is never full screen, where it
  could draw anything, and no feature is delegated to it.

| Provider      | Links read                                                                   | Frame source                                                        | Id                                    | Note                                                                                                     |
| ------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `youtube`     | `youtube.com` watch, shorts, live, embed; `youtu.be`; `youtube-nocookie.com` | `https://www.youtube.com/embed/{id}`                                | 11 of `A-Z a-z 0-9 _ -`               | A playlist (`videoseries`) is not a video: a link                                                        |
| `vimeo`       | `vimeo.com/{n}`, channels, showcases; `player.vimeo.com`                     | `https://player.vimeo.com/video/{n}?h={hash}`                       | digits, then a hex hash               | The hash is what an unlisted video needs; it is in the link its owner shared                             |
| `dailymotion` | `dailymotion.com/video`, `/embed/video`; `dai.ly`; `geo.dailymotion.com`     | `https://www.dailymotion.com/embed/video/{id}`                      | 2–20 letters and digits               |                                                                                                          |
| `loom`        | `loom.com/share`, `/embed`                                                   | `https://www.loom.com/embed/{id}`                                   | up to 64 letters and digits           |                                                                                                          |
| `wistia`      | `{account}.wistia.com/medias`; `fast.wistia.net/embed/iframe`                | `https://fast.wistia.net/embed/iframe/{id}`                         | up to 32 letters and digits           | Any account's host is read; the frame is always on `fast.wistia.net`                                     |
| `twitter`     | `x.com`, `twitter.com` `/status/{id}`                                        | `https://platform.twitter.com/embed/Tweet.html?id={id}&dnt=true`    | digits                                | `dnt=true`: no tracking for personalisation                                                              |
| `instagram`   | `instagram.com/p`, `/reel`, `/tv`, `/{user}/p`                               | `https://www.instagram.com/p/{id}/embed`                            | 5–64 of `A-Z a-z 0-9 _ -`             |                                                                                                          |
| `figma`       | `figma.com/file`, `/design`, `/proto`, `/board`, with `node-id`              | `https://www.figma.com/embed?embed_host=share&url={figma.com link}` | `{kind}/{key}[/{node}]`               | The inner link is rebuilt from the id, so it is always `www.figma.com`                                   |
| `codepen`     | `codepen.io/{user}/pen`, `/full`, `/details`…                                | `https://codepen.io/{user}/embed/{pen}?default-tab=result`          | `{user}/{pen}`                        | Runs the pen's author's code, on CodePen's origins, inside the sandbox                                   |
| `codesandbox` | `codesandbox.io/s`, `/embed`, `/p/sandbox`                                   | `https://codesandbox.io/embed/{id}`                                 | up to 64 of `A-Z a-z 0-9 -`           | Runs its author's code, on CodeSandbox's origins; none of the device access its own snippet asks for     |
| `spotify`     | `open.spotify.com/{kind}/{id}`, with `intl-…/` or `embed/`                   | `https://open.spotify.com/embed/{kind}/{id}`                        | `{kind}/{22 letters and digits}`      |                                                                                                          |
| `soundcloud`  | `soundcloud.com/{artist}/{track}`, `/sets/{playlist}`, `/s-{secret}`         | `https://w.soundcloud.com/player/?url={soundcloud.com link}`        | `{artist}/[sets/]{slug}[/s-{secret}]` | The inner link is rebuilt from the id, so it is always `soundcloud.com`; a private link's secret is kept |

Google Maps, which Yoopta also framed, is left out on purpose: a Maps link stays a link.

## Markdown

`./markdown` reads and writes one dialect: CommonMark with GitHub's tables, task lists,
strikethrough, alerts and bare links, plus `==highlight==` and chips as links to `kind:id`
(`[Ann](user:42)`). A document written out and read back with `chips: () => true` is the same
document wherever Markdown can say it.

- **Chips are opt-in.** A link to `kind:id` reads as a chip only where `markdownToDoc`'s `chips`
  option lets it in: called with each one's `{ kind, id, label }`, a
  [`DocMention`](#chips-and-to-dos), it returns `true` to make it a chip. Without the option none
  does, and one it refuses, or throws on, keeps its label as text, as a refused link does. A
  chip's label is whatever the Markdown says, so a host that notifies the people a document
  mentions would otherwise notify them for pasted text. Markdown the app wrote itself (its own
  templates, a document written out to be read back) can pass `chips: () => true`, and a round
  trip needs it; a model's answer, only the chips that were in what it was sent.
- **Chips on the way out.** `docToMarkdown` writes each chip as a link to `kind:id`, which reads
  back as the chip. For Markdown that leaves the app (a copy, a file), where such a link leads
  nowhere, `docToMarkdown(value, { chips: 'text' })` writes what a reader sees instead, as
  `chipAsText` says it: a person as `@` and the name, a task, a note, an event, a project or a drawing as its title, a day as its
  label, or its day when it has none, and a chip with no label as its id. That text is escaped as
  any text is.
- **Line ends.** A line end inside a paragraph reads as a space, as CommonMark has it.
  `markdownToDoc(text, { breaks: true })` reads each one as a line break instead, for text whose
  lines were laid out to be read as they are (a chat message, a pasted email), which would
  otherwise run together.
- **Blocks.** Headings 1 to 3 (4 to 6 read as 3), quotes, bulleted, numbered and to-do lists (a
  list that mixes to-dos and other items is split into lists of one kind), code with its language,
  dividers, tables (each cell on one line; the first row is the header when it holds header
  cells), and callouts as GitHub's alerts: info `[!NOTE]`, success `[!TIP]`, the default
  `[!IMPORTANT]`, warning `[!WARNING]`, error `[!CAUTION]`. A collapsible section is written as
  GitHub draws one, `<details>` around a `<summary>` line, and that is the only HTML read as
  markup: any other HTML is text.
- **Media.** An image is `![alt](src "title")`. A video, a file and an embed are written as links
  to their source, and read back as links.
- **Left out on the way out**, the text kept: text colour, underline, a highlight's colour,
  alignment, indent, a callout's emoji, a section summary's marks, cell colours. A spanned cell is
  written as the cell and empty cells. The schema-2 blocks are written as `lowerDoc` lowers them
  (tabs as each title in bold over its panel, steps as a numbered list, a carousel as its
  slides), and a table of contents is left out. Spaces that Markdown would trim from the start or
  end of a line are written as references (`&#32;`), and an empty paragraph as `&nbsp;`, so that
  they read back.
- **Untrusted input.** Links pass through `linkHref` and images through `safeMediaSrc`; a link or
  image they refuse is kept as its text. `markdownToDoc` never throws, takes time in proportion to
  the input's length, input built to make a parser backtrack included, and reads quotes and lists
  nested more than 100 deep as plain text.
- **The parser.** Blocks are lexed by marked, through a lexer and a tokenizer of the entry's own:
  nothing is registered on marked's shared instance, so an app's own use of marked is left as it
  was. Text is parsed by the entry itself. Two details of marked's lexer are relied on, its rule
  for tabs (replaced) and its inline step (skipped), so the peer range keeps to 17.0: a later
  marked comes in a release of this package once it has been tried. marked is an ES module only:
  the CommonJS build loads it through `require`, which Node allows from 20.19 and 22.12.

## Profiles

`EDITOR_PROFILES[profile]` says what the UI offers on comments, descriptions and notes:
headings, lists, quotes, code, media, mentions, tables, callouts, details, embeds, `colors`
(text colour and highlight), and the schema-2 blocks `carousel`, `tabs`, `steps` and
`tableOfContents`. Notes offer everything; comments and descriptions the composer set. An app
offers a schema-2 block only where it also allows schema 2 (for example, behind a feature
switch while its readers roll out).

## Chips and to-dos

A chip is a `mention` node: a person (`kind: 'user'`), a page, a day. A date chip is a mention
of kind `date` whose id is the day, `YYYY-MM-DD`, so it needs nothing new in the schema. Both
walkers take what `docToHtml` takes (an envelope, a document's JSON or a ProseMirror node) and
read the document as it renders, after `toValidDoc`'s repairs, so they list only what a reader
sees.

- `chipAsText(attrs)` says a chip as text, the one way every reader says it: `docToText`, Markdown
  written with `chips: 'text'` (and a chip that `'link'` cannot write as a link), the read view's
  plain text, an editor's `getText()` and plain-text copy, and the words a repair keeps of a chip it
  cannot keep. A person (`kind: 'user'`, or no kind) is `@` and the name, a task, a note, an event, a project or a drawing its title
  alone, a day its label, else the day itself, and a kind an app has of its own `@` and its label,
  as the editor draws it. With no label, a chip says its id instead (`@` and the id for a person or
  a kind of the app's own), a date chip whose id is no day says nothing, and a label's runs of
  whitespace are one space.
- `docMentions(doc)` lists every chip as `{ kind, id, label }`, each kind and id once, first
  occurrence first. A chip with no id is left out, and so is a date chip whose id is not a real
  day (`isIsoDate`). `label` is `''` when the chip has none, and a chip with no kind is a
  person's, as it renders. `docMentionIds` still lists the people alone.
- `docTodos(doc)` lists every to-do item in document order as `{ text, checked, dates, mentions }`,
  wherever it sits: a list, a quote, a callout, a section, a table, a tab, a step. An item nested
  under another is an entry of its own. Each is read from its own line, the item's first text
  block; what is nested under it, or follows that line, is not part of it. `text` reads the line
  as `docToText` does (chips as `chipAsText` says them, hard breaks as line breaks, trimmed), `checked` is
  `attrs.checked === true`, `dates` holds the days of the line's date chips in order, each once,
  and `mentions` the line's other chips, each kind and id once.

## Search, word counts and dates

Pure functions that need no DOM, for an editor's UI and a server alike.

### Search

`foldText(text)` folds text for searching without accents or case, in four steps:

1. Lower-case each code point on its own with `toLowerCase()`. There is no final-sigma context,
   so Σ is always σ; İ becomes i and a combining dot above.
2. Decompose the result (NFD).
3. Drop U+0300–U+036F, the combining diacritical marks. Every Vietnamese mark is among them:
   grave, acute, tilde, hook above, dot below, breve, circumflex and horn. Marks outside the range
   stay, such as Thai vowel signs.
4. Replace đ with d (step 1 made Đ đ).

It returns `{ folded, map }`: `map[i]` is the index in `text` of the code point that folded unit
`i` came from, and `map[folded.length]` is `text.length`. A dropped mark has no entry. The strings
in `src/text/fold-corpus.ts` check the fold against those steps written out, and can check any
other implementation of them.

`findAll(text, query, { matchAccents, matchCase })` returns every match as `{ from, to }`, indices
into `text`, in order and never overlapping, so `text.slice(from, to)` is what was found. By
default it uses the fold: "viet" finds "Việt" and "VIỆT", and "đi" finds "di" and "Đi". A match
ends after the marks the fold dropped from its last letter. `matchCase` keeps case, and folds Đ
to D. `matchAccents` keeps accents: it lower-cases the text and the query a code point at a time
(not with `matchCase` too) and composes them (NFC), so a letter typed with combining marks still
matches the same letter typed as one character. A match then takes whole letters, each with all
its marks: "e" finds no "ệ", and "q" no "q̣". An empty query finds nothing.

### Word counts

`textStats(text, locale?)` returns `{ words, characters, readingMinutes }`. Words are the segments
`Intl.Segmenter` finds word-like, so "don't" and "3.14" are one word each and punctuation or emoji
none; characters are grapheme clusters, whitespace included, so a letter with its combining marks
or an emoji with its modifiers is one; reading time is 200 words a minute, rounded up. Without
`Intl.Segmenter`, a regular expression stands in that counts the same words in text written with
spaces between words. `docStats(doc, locale?)` does the same for a stored document through
`docToText`, one line per text block, so the words of separate blocks never run together, and a
mention counts as its label's words.

### Dates

A date chip's day is a calendar day, `YYYY-MM-DD`, with no time and no zone. Today is the calendar
date `now` falls on in the options' `timeZone` (an IANA id), or in the runtime's zone when there is
none.

- `parseDateQuery(query, { locale, now, timeZone })`, from `@codertapsu/editor-core/date-query`,
  reads what someone typed after "@" as up to six `{ iso, label }`, best first, or none. It matches
  as a search does, accents and case ignored, and the start of a phrase will do: "to" offers today
  and tomorrow, "th" the weekdays "thứ …". Words of either language match whatever the locale; the
  locale picks the labels' language and puts its own words first. Weeks start on Monday.
  - Vietnamese: "hôm nay", "nay"; "mai", "ngày mai"; "mốt", "ngày mốt", "ngày kia"; "hôm qua";
    "thứ 2" to "thứ 7" (or "thứ hai" to "thứ bảy"), "t2" to "t7", "chủ nhật", "cn" for the next
    such day, today included; "tuần sau" or "tuần tới" before or after one of those for that day
    of next week, and alone for next week's Monday.
  - English: "today", "tomorrow", "yesterday"; a weekday's name or its first three letters for the
    next such day, today included; "next" and one of those for that day of next week; "next week"
    for next week's Monday.
  - Numbers, day first: "15/12", "15-12" or "15.12" is the next 15 December, this year's if it is
    today or later; "15/12/2027", or "15/12/27" for 2027; "2027-12-15". A day and an English
    month: "15 dec", "dec 15", "15 december 2027". A day the calendar lacks (31/02) is never
    offered.
- `formatDateLabel(iso, { locale, now, timeZone })` draws a day: "Hôm nay", "Ngày mai", "Hôm qua",
  else "Thứ 6, 15/12" in Vietnamese; "Today", "Tomorrow", "Yesterday", else "Fri 15 Dec" in
  English, for any other locale. The year follows only when it is not this one.
- `dateChipLabel(iso, { locale })` is the label a date chip stores: the day with its year and no
  relative words, "Thứ 6, 25/12/2026" or "Fri 25 Dec 2026", in `formatDateLabel`'s names. It reads
  no clock, so a reader that shows the stored label as it is (the document's text, an older client)
  never says "Ngày mai" a day late; an editor draws `formatDateLabel` at display time instead. A
  value that is not a day comes back as it is.
- `isOverdue(iso, now, { timeZone })` is true for a day before today, and `isIsoDate(value)` for a
  `YYYY-MM-DD` string of a day the calendar has.

## Rules

- **Additive-only schema.** Adding a node, mark or attribute bumps `SCHEMA_VERSION` and
  goes in `SCHEMA_ADDITIONS`, with a lowering in `NODE_LOWERINGS` for a node; renaming or
  removing one is forbidden. A new attribute defaults to null and reads from HTML through
  its own rule. The Yjs binding _deletes_ shared content its schema cannot build, and an
  attribute its node lacks, for every collaborator, so a client older than a document
  opens it read-only instead.
- **Widening a value helper is a schema change.** `attributeSchema` stamps a schema-2 value 1
  when its node's helper (`mediaAlign`, `paletteToken`, `dividerVariant`…) draws it as schema 1
  did, and such values stay stored as they were. A helper that later draws one of them
  differently would turn documents stamped 1 into schema-2 content that schema-1 clients still
  edit and strip: bump `SCHEMA_VERSION` with it.
- **One schema everywhere.** `createSchemaExtensions()` only takes options that change
  behaviour (history, table resizing, node views) — never the schema. A test pins this.
- **Pending marks outlive a collaborator's change.** `createSchemaExtensions()` keeps the
  marks set for the next character (a Bold pressed with nothing selected, a colour, a link
  turned off at the caret) when y-tiptap applies a collaborator's change, which would drop
  them. The editor's own changes clear them, as ProseMirror does.
- **Untrusted input.** Stored content is converted and rendered through validators:
  links are http(s)/mailto/tel, media http(s) or same-origin, colours plain values or tokens,
  embeds rebuilt from (provider, id) through an allowlist. Rendered text and attributes
  are escaped. `toValidDoc` nests nodes at most `MAX_NESTING` deep and keeps anything
  deeper as its words. The link mark (`linkHref`) allows only those links, and a bare host
  or email address, which autolink stores as https or mailto. A link pasted, set
  (`setLink`, `toggleLink`) or read from HTML (`htmlToDoc`) or Yoopta (`yooptaToDoc`) is
  stored the same way, `example.com` as `https://example.com`, so no reader drops it. HTML
  handed to `insertContent` keeps a bare host as written. `docToHtml` and `docToYoopta`
  read each stored link through `linkHref` too, so a link stored as written (as 0.3.0 did)
  points where it would have been stored, and one `linkHref` refuses is kept as its text.
- **Node-safe.** Everything here runs without a DOM; the tests run in a `node`
  environment to keep it that way. The one exception is `htmlToDoc`, which takes a
  parser (the platform `DOMParser` by default) and without one reads HTML as text.
  Tests that drive an editor, or parse HTML with `DOMParser`, run in jsdom.

## Releasing and rolling back

- **The server ships a version before any client does.** A server on 0.2.0 must never host a
  schema-2 room: its write-through runs 0.2.0's `toValidDoc`, which drops schema-2 attributes and
  flattens schema-2 blocks.
- **Never roll the server back past the first raise.** 0.2.0 derives a room's epoch from whoever
  wrote the stamp, so every client of a raised note would go stale once, and its write-through
  would degrade the stored content as above.
- `seedUpdate` writes the same bytes for a key only within one version (see its comment).

## Build and release

```bash
pnpm --filter @codertapsu/editor-core build      # dist/cjs (require) + dist/esm (import), tsc only
pnpm --filter @codertapsu/editor-core typecheck
pnpm vitest run --project core
```

Releases go through Changesets (see the repository's CONTRIBUTING.md).

Nothing is bundled. Every `@tiptap/*` package is a peer dependency, and Tiptap's packages
require each other's exact version: keep every `@tiptap/*` package in the app on one
version, and a single copy of each ProseMirror package and of Yjs.

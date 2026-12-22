---
'@codertapsu/editor-core': minor
---

A text kit that runs anywhere, Node included. `textStats` and `docStats` count words (through `Intl.Segmenter`), characters and reading minutes. `foldText` and `findAll` find text with accents and case ignored, or kept on request, and give each match's place in the original text. `parseDateQuery`, `formatDateLabel`, `isOverdue` and `isIsoDate` read what someone typed ("mai", "thứ 6", "next fri", "15/12") as `YYYY-MM-DD` days and label them in Vietnamese or English, in an optional time zone; `parseDateQuery` is in an entry of its own, `@codertapsu/editor-core/date-query`, so that only what offers days as they are typed loads its words and patterns. `docMentions` lists a document's chips, and `docTodos` its to-dos with their text, state, dates and mentions.

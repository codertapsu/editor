---
'@codertapsu/editor-react': minor
---

Outline. While a note has a heading, its More options offer an outline of the headings, nested as the table of contents nests them, a heading with no text as "Untitled heading". On an editor 1024px wide or more, with a mouse, it is a panel at the text's end, sticky as the page scrolls, marking the heading the caret is in, else the last one scrolled past; anywhere else, a sheet. Choosing a heading opens a closed section around it, shows its tab and scrolls to it. The caret goes to its start from the panel, and from the sheet only while the person was typing, so a phone's keyboard that was down stays down. A page with a sticky header sets `--ze-page-inset-top`, which the panel sticks under and headings stop under. Its panel and sheet load the first time it opens, as a chunk of their own.

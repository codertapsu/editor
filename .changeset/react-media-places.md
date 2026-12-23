---
'@codertapsu/editor-react': minor
'@codertapsu/editor-render': minor
---

A video and a sound file go on where they were stopped, on this device: in the editor through the host's
`storage`, in the read view with `enhanceRichContent(element, texts, { storage })`. One played to its end, or
under half a minute, starts at the beginning, as does a video that plays by itself, over and over, or without
controls. What is kept is a number made of each address, never the address.

editor-render exports `keepPlace`, which does it for one player, and `INTERACTIVE_BLOCKS` now matches every
video and sound file, so a page that loads the interactive part by it loads it for them.

---
'@codertapsu/editor-render': patch
---

Code highlighting asks for highlight.js 11.13 or later. Older grammars could stall on long code: in 11.11, a long run of C/C++ words took time that grew with the square of its length, about a second for a block at the highlighting limit. 11.12 and 11.13 fixed that, and the same kind of backtracking in the XML, bash, C#, JavaScript, TypeScript, Ruby, Rust and YAML grammars. highlight.js 11.13 needs Node 20 or later.

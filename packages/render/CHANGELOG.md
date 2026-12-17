# @codertapsu/editor-render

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

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';

import { readsAsItLooks } from './markdown-actions.js';
import { followPaste, looksLikeMarkdown } from './markdown-paste.js';

// What takes Markdown's structure: text that looks like Markdown, by the
// cheap test that runs as it is pasted (looksLikeMarkdown), and that
// Markdown reads as it looks, as Markdown's chunk asks once it has loaded
// (readsAsItLooks).
describe('looksLikeMarkdown, then readsAsItLooks', () => {
  it.each<[string, string]>([
    ['a heading', '# Weekly plan'],
    ['a heading of the sixth level', '###### Small print'],
    ['a heading a few lines in', 'Notes from today\n\n## Decisions\n\nShip on Friday'],
    ['a list with dashes', '- eggs\n- milk'],
    ['a list with asterisks', '* eggs\n* milk'],
    ['a list with plus signs', '+ eggs'],
    ['a numbered list', '1. Open the door\n2. Walk in'],
    ['a to-do list', '- [ ] Call the bank\n- [x] Pay the rent'],
    ['a quote', '> Less is more'],
    ['a fence', '```ts\nconst a = 1;\n```'],
    ['a table', '| Day | Task |\n| --- | :-: |\n| Mon | Plan |'],
    ['a table without its outer pipes', 'Day | Task\n--- | ---'],
    ['bold in a line', 'This is **really** important'],
    ['a link in a line', 'Read [the guide](https://example.com/guide) first'],
    ['code in a line', 'Run `npm test` before you push'],
    ['code in a line with a path in it, which Markdown keeps as it is', 'Copy it to `C:\\_build\\*.log` first'],
    ['a list after CRLF line ends', 'Shopping\r\n- eggs\r\n- milk'],
    ['a list item indented up to three spaces', '   - eggs'],
    ['a list right under the line it follows', 'Shopping:\n- eggs\n- milk\n\nThanks'],
    ['a list nested four spaces deep', '- eggs\n    - free range\n- milk'],
    ['a quote over two lines', '> Less is more\n> and then some'],
    ['a quote of two paragraphs', '> Less is more\n>\n> More is less'],
    ['a rule between paragraphs', '# Plan\n\nBefore\n***\n\nAfter'],
    ['a rule right under a list', '- eggs\n- milk\n***\n\nThat is all'],
    ['a heading right under a rule', 'Before\n\n***\n## After'],
    ['a heading right under a fence', '```\nnpm ci\n```\n## Next'],
    ['a table, then a line after a blank one', '| Day |\n| --- |\n| Mon |\n\nThat is all'],
    ['a fence, whatever is in it', '```\nC:\\_build\n    indented\n# not a heading\n&amp; <a@b.com>\n```'],
    ['a fence of tildes', '~~~\nconst a = 1;\n~~~'],
    ['bold right after a bracket', 'Done (**all of it**)'],
  ])('takes %s as Markdown', (_, text) => {
    expect(looksLikeMarkdown(text)).toBe(true);
    expect(readsAsItLooks(text)).toBe(true);
  });

  it.each<[string, string]>([
    ['prose with an asterisk', 'The price is 5 * 3, or 15*'],
    ['prose with asterisks around a word', 'I *really* mean it'],
    ['prose with a lone asterisk pair', 'a ** b'],
    ['a lone hash tag', '#launch'],
    ['hash tags in prose', 'Tickets #12 and #13 are done #release'],
    ['a hash with no space', '#1 priority'],
    ['a hash indented as code', '    # not a heading'],
    ['a path', '/usr/local/bin/node'],
    ['a path with a drive letter', 'C:\\Users\\docs\\report.txt'],
    ['a relative path', 'src/editor/markdown-paste.ts'],
    ['an email', 'someone@example.com'],
    ['an address on its own', 'https://example.com/a_b/c?d=e'],
    ['a dash with nothing after it', '-\n- '],
    ['a negative number', '-5 degrees outside'],
    ['a year and a full stop', '2026. A good year'],
    ['a decimal', '1.5 million'],
    ['a comparison', 'a > b, and b >= c'],
    ['a prompt, with no space after its marks', '>>> print("hello")'],
    ['a bracket with no address', 'See [1] and (2)'],
    ['a row with pipes and no separator', 'a | b | c'],
    ['a separator with no row above it', '--- | ---'],
    ['a separator under a line with no pipe', 'Totals\n--- | ---'],
    ['bold inside a word, as a power is', 'a**2 + b**2'],
    ['bold that starts inside a word', 'x**2** + 1'],
    ['bold that ends inside a word, as a power of a bracket does', '(a + b)**2 = a**2 + 2ab + b**2'],
    ['a line that starts with two tildes', '~~5 km to go'],
  ])('leaves %s as text, and loads nothing for it', (_, text) => {
    expect(looksLikeMarkdown(text)).toBe(false);
  });

  // Markdown would read each of these other than as it looks: the lines
  // under a quote, a list or a heading run into it, a line is taken out or
  // made something else, characters go.
  it.each<[string, string]>([
    [
      'an email that quotes one line',
      'Thanks for the update.\n> Can you send it by Friday?\nSure, Thursday.\nBest,\nMinh',
    ],
    [
      'a chat message with a list, then a sentence',
      'Em gửi danh sách:\n- Báo cáo tuần\n- Hợp đồng\nAnh xem giúp em nhé',
    ],
    ['commands under a comment, from a terminal', '# deploy\ngit pull\nnpm ci'],
    ['a comment under code', 'x = a**2 + b**2\n# print it\nprint(x)'],
    ['a heading right under a line of text', 'Notes from today\n## Decisions'],
    ['a numbered list, then a sentence', 'Agenda:\n1. Intro\n2. Q&A\nThanks'],
    ['a table, then a line with no pipe', '| Day |\n| --- |\n| Mon |\nThat is all'],
    ['a line underlined with dashes', '# Plan\n\nSummary\n---\n- eggs'],
    ['a line underlined with equals signs', '- eggs\n\nSummary\n=='],
    ['a line indented four spaces', '- eggs\n\n    and more'],
    ['a line indented with a tab', '# Plan\n\n\tand more'],
    ['a path with a backslash before punctuation', '# Build\n\nCopy it to C:\\_build\\*.log'],
    ['a backslash at the end of a line', '- eggs\n\nC:\\Users\\'],
    ['an entity', '# Q&amp;A'],
    ['an address in angle brackets', '- eggs\n\nAn <an@example.com>'],
    ['a link to a page in angle brackets', '- eggs\n\nSee <https://example.com>'],
    ['a link definition', '- eggs\n\n[1]: https://example.com'],
    ['a fence never closed', '```\nconst a = 1;'],
    ['a fence closed by a shorter one', '````\nconst a = 1;\n```'],
    ['a list item indented as code, under no list', '    - eggs'],
  ])('leaves %s as text, as Markdown would not read it as it looks', (_, text) => {
    expect(looksLikeMarkdown(text)).toBe(true);
    expect(readsAsItLooks(text)).toBe(false);
  });

  it('reads the whole paste: Markdown far down, and a line far down that Markdown would read otherwise', () => {
    const far = 'One more paragraph.\n\n'.repeat(1000);

    expect(looksLikeMarkdown(`${far}- eggs`)).toBe(true);
    expect(readsAsItLooks(`# Plan\n\n${far}- eggs\n- milk`)).toBe(true);
    expect(readsAsItLooks(`# Plan\n\n${far}- eggs\nand milk`)).toBe(false);
  });

  it('takes time in proportion to the text, however many marks start something never closed', () => {
    const started = performance.now();

    expect(looksLikeMarkdown('['.repeat(100_000))).toBe(false);
    expect(looksLikeMarkdown('[a]('.repeat(25_000))).toBe(false);
    expect(looksLikeMarkdown('**a '.repeat(25_000))).toBe(false);
    // One fence's line, never closed.
    expect(looksLikeMarkdown('`'.repeat(100_000))).toBe(true);
    expect(readsAsItLooks('`'.repeat(100_000))).toBe(false);
    // Under a list, as a paste's lines of text: what LOST, a rule and a table's separator look for, never ended.
    expect(readsAsItLooks(`- a\n\n<${'a:'.repeat(50_000)}`)).toBe(true);
    expect(readsAsItLooks(`- a\n\n<${'a@'.repeat(50_000)}`)).toBe(true);
    expect(readsAsItLooks(`- a\n\n&${'a'.repeat(100_000)}`)).toBe(true);
    expect(readsAsItLooks(`- a\n\n[${'a'.repeat(100_000)}`)).toBe(true);
    expect(readsAsItLooks(`- a\n\n${'_ '.repeat(50_000)}x`)).toBe(true);
    expect(readsAsItLooks(`- a\n\na |\n| ${'-'.repeat(100_000)} x`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

// A paste followed from the moment it goes in: the transaction that pasted
// it, and every change after it, until it is no longer followed.
describe('followPaste', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
  });

  afterEach(() => editor.destroy());

  it('keeps the transaction that pasted, and follows every change after it until stopped', async () => {
    const followed = followPaste(editor);
    editor.commands.insertContent('pasted');
    const landed = followed.landed();
    expect(landed?.transaction.doc.textContent).toBe('pasted');

    await Promise.resolve();
    editor.commands.insertContentAt(1, 'typed ');
    expect(followed.landed()).toBe(landed);
    expect(landed?.changes.moves.map(1, 1)).toBe(7);

    followed.stop();
    const mapped = landed?.changes.moves.maps.length;
    editor.commands.insertContentAt(1, 'x');
    expect(landed?.changes.moves.maps.length).toBe(mapped);
  });

  it('follows nothing when the paste never went in: a change after it is no paste', async () => {
    const followed = followPaste(editor);
    await Promise.resolve();

    editor.commands.insertContent('typed later');
    expect(followed.landed()).toBeNull();
  });
});

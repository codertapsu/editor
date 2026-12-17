import { highlightCodeBlocks, highlightInto, highlightRanges, MAX_HIGHLIGHTED_LENGTH } from './code-highlighter.js';
import { CODE_LANGUAGES } from './code-languages.js';

describe('code highlighter', () => {
  it('marks tokens with highlight.js classes, by offset', () => {
    const code = 'const total = 1;';
    const ranges = highlightRanges('javascript', code);

    expect(ranges).toContainEqual({ from: 0, to: 5, className: 'hljs-keyword' });
    const number = ranges.find((range) => range.className === 'hljs-number');
    expect(number && code.slice(number.from, number.to)).toBe('1');
  });

  it("draws nested tokens as runs that never overlap, each its innermost token's", () => {
    const code = '<a href="x">';
    const ranges = highlightRanges('xml', code);

    ranges.forEach((range, index) => {
      expect(range.to).toBeGreaterThan(range.from);
      expect(range.from).toBeGreaterThanOrEqual(index > 0 ? ranges[index - 1].to : 0);
    });
    const text = (className: string) =>
      ranges.filter((range) => range.className === className).map((range) => code.slice(range.from, range.to));
    expect(text('hljs-name')).toEqual(['a']);
    expect(text('hljs-attr')).toEqual(['href']);
    expect(text('hljs-string')).toEqual(['"x"']);
  });

  it('leaves code over the limit plain', () => {
    expect(highlightRanges('javascript', 'const a = 1;\n'.repeat(MAX_HIGHLIGHTED_LENGTH / 13 + 1))).toEqual([]);
  });

  // Before highlight.js 11.12, the C/C++ function rule was retried at every word
  // of a long run with no function name after it (its issue #4362). Time grew
  // with the square of the code: about a second at the limit on a fast laptop,
  // more on a phone, and again on every change while editing. The fixed grammar
  // takes a few milliseconds; the budget leaves room for a slow test runner.
  it('highlights a long run of C++ words at the limit without backtracking', () => {
    const code = 'a '.repeat(MAX_HIGHLIGHTED_LENGTH / 2 - 1);
    const started = performance.now();
    highlightRanges('cpp', code);

    expect(performance.now() - started).toBeLessThan(300);
  });

  it('draws a code block as spans with token classes only, its text never read as markup', () => {
    const target = document.createElement('code');
    highlightInto(target, 'xml', '<script>alert("x")</script>');

    expect(target.textContent).toBe('<script>alert("x")</script>');
    expect(target.querySelector('script')).toBeNull();
    const classes = Array.from(target.querySelectorAll('[class]')).flatMap((element) => Array.from(element.classList));
    expect(classes.length).toBeGreaterThan(0);
    expect(classes.every((name) => /^hljs-[a-z_]+$/.test(name))).toBe(true);
    expect(target.querySelector('[style]')).toBeNull();
    expect(target.querySelectorAll('span span')).toHaveLength(0);
  });

  it("highlights the read view's tagged code blocks, and nothing plain, unlisted or done", async () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<pre><code class="zdoc-lang-javascript">const a = 1;</code></pre>' +
      '<pre><code class="zdoc-lang-cpp">int main() {}</code></pre>' +
      '<pre><code>const plain = 1;</code></pre>' +
      '<pre><code class="zdoc-lang-zig">const z = 1;</code></pre>' +
      '<pre><code class="zdoc-lang-jsx">const j = 1;</code></pre>';
    await highlightCodeBlocks(root);

    const [javascript, cpp, plain, zig, jsx] = Array.from(root.querySelectorAll('code'));
    expect(javascript.querySelector('.hljs-keyword')?.textContent).toBe('const');
    expect(cpp.querySelector('.hljs-type')?.textContent).toBe('int');
    for (const code of [plain, zig, jsx]) {
      expect(code.children).toHaveLength(0);
    }
    const before = javascript.innerHTML;
    await highlightCodeBlocks(root);
    expect(javascript.innerHTML).toBe(before);
  });

  it('highlights one block per task, and skips a block drawn anew meanwhile', async () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<pre><code class="zdoc-lang-javascript">const a = 1;</code></pre>' +
      '<pre><code class="zdoc-lang-python">def f(): pass</code></pre>' +
      '<pre><code class="zdoc-lang-sql">select 1;</code></pre>';
    const [first, second, third] = Array.from(root.querySelectorAll('code'));

    const pass = highlightCodeBlocks(root);
    // The first block at once; the others each in a later task.
    expect(first.children.length).toBeGreaterThan(0);
    expect(second.children).toHaveLength(0);
    // The content is drawn anew before the third block's turn.
    third.closest('pre')?.remove();
    await pass;

    expect(second.querySelector('.hljs-keyword')?.textContent).toBe('def');
    expect(third.children).toHaveLength(0);
  });

  it('has a grammar registered for every language that names one', () => {
    for (const { id, grammar } of CODE_LANGUAGES) {
      if (grammar) {
        expect({ id, highlights: Array.isArray(highlightRanges(grammar, 'x')) }).toEqual({ id, highlights: true });
      }
    }
  });
});

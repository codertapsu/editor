import bash from 'highlight.js/lib/languages/bash';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scala from 'highlight.js/lib/languages/scala';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { createLowlight } from 'lowlight';

import { codeLanguageSlugOf, TAGGED_CODE } from './code-language-class.js';
import { codeLanguageBySlug } from './code-languages.js';

import css from 'highlight.js/lib/languages/css';
import scss from 'highlight.js/lib/languages/scss';

/**
 * Code highlighting: lowlight with only the grammars the editor's languages use
 * (CODE_LANGUAGES), never `common` or `all`, and never highlightAuto, which
 * is slow and wrong on short snippets. A lazy chunk: the editor and the read
 * view import it only once a code block in a highlighted language is there.
 *
 * Its output is class names alone: `hljs-*`, checked against a pattern, on
 * text that is never parsed as markup. No style attributes.
 *
 * The grammars come from highlight.js 11.13 or later, for their fixes: older
 * ones backtrack on long code (ReDoS). 11.12 bounded the C/C++ function rule
 * and XML's sub-languages, and 11.13 the bash, C#, JavaScript, TypeScript,
 * Ruby, Rust and YAML grammars. lowlight runs them on the core of the 11.11
 * line it pins. So an install may hold two copies of highlight.js, but a
 * bundle holds one core: each grammar file stands alone.
 */
const lowlight = createLowlight({
  bash,
  cpp,
  csharp,
  css,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  kotlin,
  php,
  python,
  ruby,
  rust,
  scala,
  scss,
  sql,
  swift,
  typescript,
  xml,
  yaml,
});

/**
 * The token classes highlight.js 11 emits (its scope reference), as
 * `hljs-<scope>`: what may reach the page, and nothing else. A sub-scope's
 * own class (`class_`, `function_`, `language_`) is dropped with the rest.
 */
const TOKEN_CLASSES: ReadonlySet<string> = new Set(
  [
    'addition',
    'attr',
    'attribute',
    'built_in',
    'bullet',
    'char',
    'class',
    'code',
    'comment',
    'deletion',
    'doctag',
    'emphasis',
    'formula',
    'function',
    'keyword',
    'link',
    'literal',
    'meta',
    'name',
    'number',
    'operator',
    'params',
    'property',
    'punctuation',
    'quote',
    'regexp',
    'section',
    'selector-attr',
    'selector-class',
    'selector-id',
    'selector-pseudo',
    'selector-tag',
    'string',
    'strong',
    'subst',
    'symbol',
    'tag',
    'template-tag',
    'template-variable',
    'title',
    'type',
    'variable',
  ].map((scope) => `hljs-${scope}`),
);

/**
 * Longer code stays plain: the editor highlights a block again on each
 * change to it, and on a low-end phone that must stay well inside a frame.
 */
export const MAX_HIGHLIGHTED_LENGTH = 20_000;

interface HastText {
  type: 'text';
  value: string;
}
interface HastElement {
  type: 'element';
  properties?: { className?: unknown };
  children: HastNode[];
}
type HastNode = HastText | HastElement | { type: string };

/** An element's token class: its own allowlisted `hljs-*` class, if it has one. */
const tokenClass = (node: HastElement): string | null => {
  const names = Array.isArray(node.properties?.className) ? node.properties.className : [];

  return names.find((name): name is string => typeof name === 'string' && TOKEN_CLASSES.has(name)) ?? null;
};

/** A run of the code: where it is, and the token class it is drawn with. */
export interface TokenRange {
  from: number;
  to: number;
  className: string;
}

/**
 * The code's tokens in a grammar: runs in order, none overlapping, each
 * drawn as its innermost token (a keyword inside a meta is a keyword). The
 * editor (one decoration per run) and the read view (one span per run) draw
 * the same runs, so they look the same. None for code over the limit.
 */
export function highlightRanges(grammar: string, code: string): TokenRange[] {
  const ranges: TokenRange[] = [];
  if (code.length > MAX_HIGHLIGHTED_LENGTH) {
    return ranges;
  }
  let offset = 0;
  const visit = (node: HastNode, className: string | null): void => {
    if (node.type === 'text') {
      const length = (node as HastText).value.length;
      const last = ranges[ranges.length - 1];
      if (className && length > 0) {
        if (last && last.to === offset && last.className === className) {
          last.to += length;
        } else {
          ranges.push({ from: offset, to: offset + length, className });
        }
      }
      offset += length;
      return;
    }
    if (node.type === 'element') {
      const element = node as HastElement;
      const own = tokenClass(element) ?? className;
      element.children.forEach((child) => visit(child, own));
    }
  };
  lowlight.highlight(grammar, code).children.forEach((child) => visit(child as HastNode, null));

  return ranges;
}

/**
 * The code, highlighted in a grammar, as the children of `target`: a span
 * per token run, its text set as text, never markup parsed from the code.
 * Code with no tokens, or over the limit, is left as it is.
 */
export function highlightInto(target: HTMLElement, grammar: string, code: string): void {
  const ranges = highlightRanges(grammar, code);
  if (ranges.length === 0) {
    return;
  }
  const doc = target.ownerDocument;
  const children: Node[] = [];
  let at = 0;
  for (const { from, to, className } of ranges) {
    if (from > at) {
      children.push(doc.createTextNode(code.slice(at, from)));
    }
    const span = doc.createElement('span');
    span.className = className;
    span.textContent = code.slice(from, to);
    children.push(span);
    at = to;
  }
  if (at < code.length) {
    children.push(doc.createTextNode(code.slice(at)));
  }
  target.replaceChildren(...children);
}

/** The next task: between two blocks, a phone paints and takes input. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * The read view's code blocks, highlighted in place, one per task, so a
 * page of long blocks is never one long task: each `<code>` the renderer
 * tagged with a language the editor highlights (codeLanguageClass). Plain code,
 * an unlisted language, code already highlighted and a block no longer in
 * `root` (its content drawn anew meanwhile) are left alone.
 */
export async function highlightCodeBlocks(root: ParentNode): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(TAGGED_CODE));
  for (const [index, code] of blocks.entries()) {
    if (index > 0) {
      await nextTask();
    }
    const slug = codeLanguageSlugOf(code);
    const grammar = slug ? codeLanguageBySlug(slug)?.grammar : null;
    // The renderer writes text alone in a <code>: an element in it is a pass's own.
    if (grammar && root.contains(code) && !code.firstElementChild) {
      highlightInto(code, grammar, code.textContent ?? '');
    }
  }
}

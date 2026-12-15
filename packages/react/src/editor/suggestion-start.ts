import type { Range } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';

/**
 * What is just before a trigger (":" or "/") in its paragraph: a hard break
 * is a line start, an inline node (a mention) is not. Suggestion itself only
 * looks inside the text node, so a mark ending there ("**Lưu ý**:ab") would
 * look like a line start to it.
 */
function charBefore(state: EditorState, pos: number): string {
  const $pos = state.doc.resolve(pos);
  if ($pos.parentOffset === 0) {
    return '';
  }

  return state.doc.textBetween(pos - 1, pos, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '\ufffc'));
}

/** In a code block or in inline code, a trigger stays code. */
function inCode(state: EditorState, range: Range): boolean {
  if (state.doc.resolve(range.from).parent.type.spec.code) {
    return true;
  }
  const code = state.schema.marks['code'];

  return Boolean(code && state.doc.rangeHasMark(range.from, range.to, code));
}

/**
 * Where ":" and "/" may start a suggestion: after a space or at a line start,
 * never in code. So "10:30", "and/or" and a path ("/home/user" after a word)
 * stay text.
 */
export function startsSuggestion(state: EditorState, range: Range): boolean {
  return /^\s?$/u.test(charBefore(state, range.from)) && !inCode(state, range);
}

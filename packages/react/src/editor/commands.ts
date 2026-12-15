// Tiptap declares each extension's commands (toggleBold, toggleTaskList,
// insertTable, setDetails…) by augmenting @tiptap/core's types from that
// extension's package. editor-core builds the extensions but does not expose
// their types, so load them here: type-only, nothing is bundled from it.
import type {} from '@tiptap/extension-details';
import type {} from '@tiptap/extension-highlight';
import type {} from '@tiptap/extension-list';
import type {} from '@tiptap/extension-table';
import type {} from '@tiptap/extension-text-align';
import type {} from '@tiptap/extension-text-style';
import type {} from '@tiptap/starter-kit';

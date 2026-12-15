import { safeHref } from '@codertapsu/editor-core';
import { type ChainedCommands, type Editor, Extension } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

/**
 * Links from the dock and the keyboard: one rule for what a link may point
 * at, editor-core's (http, https, mailto, tel), as the renderer applies it.
 */

/** A scheme, as URLs start with one. */
const SCHEME = /^([a-z][a-z\d+.-]*):/i;
/** A bare email address: one @, a dotted domain, nothing around it. */
const EMAIL = /^[^\s@/?#:]+@[^\s@/?#:.]+(?:\.[^\s@/?#:.]+)+$/;
/** A phone number as people write one: digits and their separators, a + in front. */
const PHONE = /^\+?[\d\s().-]+$/;
const PHONE_SEPARATORS = /[\s().-]/g;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
/** A date as people write one (2026-12-01, 01.12.2026): digits and separators too, but not a phone number. */
const DATE = /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$|^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/;

/** A phone number's digits (a + kept in front), or null for one too short or too long to dial. */
function dialable(text: string): string | null {
  const number = text.replace(PHONE_SEPARATORS, '');

  return /^\+?\d{3,15}$/.test(number) ? number : null;
}

/** A web address that parses, with a host and no user name in front of it (google.com@evil.example). */
function webAddress(href: string): string | null {
  try {
    const url = new URL(href);

    return url.hostname && !url.username && !url.password ? href : null;
  } catch {
    return null;
  }
}

/**
 * A link as typed or pasted, made one the schema keeps (editor-core's rule:
 * web, email and phone links only). What has no scheme is read the way it
 * looks: an email address becomes a mailto: link, a phone number a tel: link
 * (its spaces, dots and dashes dropped), a host ("example.com", "example.com:8443/x")
 * a web link. Null for anything else: a script link, a word, text with spaces,
 * a date. And null for anything the link row could not open (linkTarget): a
 * control character, an address too long to keep, a mailto: with no address.
 */
export function normalizeHref(input: string): string | null {
  const href = readHref(input.trim());

  return href && linkTarget(href) ? href : null;
}

function readHref(text: string): string | null {
  if (!text) {
    return null;
  }
  // A "scheme" with a dot in it is a host with a port.
  const scheme = SCHEME.exec(text)?.[1]?.toLowerCase();
  if (scheme && !scheme.includes('.')) {
    if (scheme === 'tel') {
      const number = dialable(text.slice(4));

      return number ? `tel:${number}` : null;
    }
    if (/\s/.test(text) || !safeHref(text)) {
      return null;
    }

    return scheme === 'mailto' ? (text.length > 7 ? text : null) : webAddress(text);
  }
  if (EMAIL.test(text)) {
    return `mailto:${text}`;
  }
  if (PHONE.test(text) && !IPV4.test(text) && !DATE.test(text)) {
    const number = dialable(text);

    return number ? `tel:${number}` : null;
  }
  // A host: dotted, with no spaces and no one's name in front of it.
  const [authority = ''] = text.split(/[/?#]/, 1);
  const host = authority.replace(/:\d*$/, '');
  if (/\s/.test(text) || authority.includes('@') || !host.includes('.')) {
    return null;
  }
  // Digits and dots only: an IPv4 address, or a date or a number, not a host.
  if (/^[\d.]+$/.test(host) && !IPV4.test(host)) {
    return null;
  }

  return webAddress(`https://${text}`);
}

/** A stored link the editor may open, and what the dock shows of it. */
export interface LinkTarget {
  /** The address to open, as the read view keeps it. */
  href: string;
  /** Where it goes: a web link's host, an email address, a phone number. */
  label: string;
}

/**
 * What a stored link opens, judged as the read view judges it. A collaborator
 * or an API write can store anything (javascript:, intent:, an app's own
 * scheme), so the editor opens a link only when safeHref keeps it, and only
 * when it goes somewhere: a web link with a host, an email address, a number.
 */
export function linkTarget(stored: unknown): LinkTarget | null {
  const href = safeHref(stored);
  if (!href) {
    return null;
  }
  const colon = href.indexOf(':');
  const scheme = href.slice(0, colon).toLowerCase();
  if (scheme === 'mailto' || scheme === 'tel') {
    // The address or number, without a query (mailto:a@b.vn?subject=…).
    const [target = ''] = href.slice(colon + 1).split('?');
    let label = target;
    try {
      label = decodeURIComponent(target);
    } catch {
      // A stray % stays as written.
    }

    return label.trim() ? { href, label: label.trim() } : null;
  }
  try {
    const host = new URL(href).hostname;

    // Without "www.", unless nothing else is left of the host.
    return host ? { href, label: host.replace(/^www\./, '') || host } : null;
  } catch {
    return null;
  }
}

/**
 * Inserts `text` (else the address itself) as a link at the caret. Typing on
 * after it is not linked.
 */
export function insertLink(chain: ChainedCommands, href: string, text: string): ChainedCommands {
  return chain
    .insertContent({ type: 'text', text: text.trim() || href, marks: [{ type: 'link', attrs: { href } }] })
    .unsetMark('link');
}

/** The caret after what the command acted on: no selection handles left on a phone, and typing goes on. */
const caretAfter = (chain: ChainedCommands) =>
  chain.command(({ tr }) => {
    tr.setSelection(TextSelection.create(tr.doc, tr.selection.to));

    return true;
  });

/**
 * Points the selection, or the whole link the caret is in, at `href`. Typing
 * on after it is not linked: the caret ends at the link's end, where the mark
 * reaches (autolink makes it inclusive), so it is dropped from the caret.
 */
export function setLinkHref(chain: ChainedCommands, href: string): ChainedCommands {
  return caretAfter(chain.extendMarkRange('link').setLink({ href })).unsetMark('link');
}

/** Takes the link away from the selection, or from the whole link the caret is in; its text stays. */
export function removeLink(chain: ChainedCommands): ChainedCommands {
  return caretAfter(chain.extendMarkRange('link').unsetLink());
}

interface LinkShortcutOptions {
  /** Opens the link sheet; read when the key is pressed. False where no link can go. */
  open: () => boolean;
}

/** A link where one can go: not in code, which takes no other mark. */
export const canLink = (editor: Editor): boolean => editor.can().setLink({ href: 'https://example.com' });

/** Mod-K opens the link sheet, as in most editors. Where no link can go, the key is left to the browser. */
export const LinkShortcut = Extension.create<LinkShortcutOptions>({
  name: 'zraLinkShortcut',

  addOptions() {
    return { open: () => false };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-k': () => this.options.open(),
    };
  },
});

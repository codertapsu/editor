import { CALLOUT_VARIANTS, calloutVariant, type CalloutVariant } from '../schema/nodes.js';

/**
 * What reading and writing Markdown agree on, so that whatever
 * docToMarkdown writes, markdownToDoc reads back as it was: when a run of
 * `*`, `_`, `~` or `=` may open or close (CommonMark's flanking rules), which
 * links are mentions, which GitHub alerts are which callouts, and which code
 * languages are kept.
 */

// CommonMark 0.31: punctuation is Unicode's P and S categories; whitespace is Zs, tab and line ends.
const PUNCTUATION = /^[\p{P}\p{S}]$/u;
const WHITESPACE = /^[\t\n\f\r\p{Zs}]$/u;

export function isPunctuation(char: string): boolean {
  return PUNCTUATION.test(char);
}

export function isWhitespace(char: string): boolean {
  return WHITESPACE.test(char);
}

/** The character that ends just before `index`, a whole code point; a line end before the start. */
export function charBefore(text: string, index: number): string {
  if (index <= 0) {
    return '\n';
  }
  const low = text.charCodeAt(index - 1);
  const high = index >= 2 ? text.charCodeAt(index - 2) : 0;
  const pair = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
  return text.slice(pair ? index - 2 : index - 1, index);
}

/** The character that starts at `index`, a whole code point; a line end past the end. */
export function charAfter(text: string, index: number): string {
  const point = text.codePointAt(index);
  return point === undefined ? '\n' : String.fromCodePoint(point);
}

export interface DelimiterSides {
  readonly open: boolean;
  readonly close: boolean;
}

/**
 * Whether a run of `char` between `before` and `after` may open emphasis, close
 * it, or both. `*`, `~` and `=` follow CommonMark's rule for `*`; `_` also
 * refuses to open or close inside a word, so snake_case stays text.
 */
export function delimiterSides(char: string, before: string, after: string): DelimiterSides {
  const afterSpace = isWhitespace(after);
  const beforeSpace = isWhitespace(before);
  const afterPunctuation = isPunctuation(after);
  const beforePunctuation = isPunctuation(before);
  const left = !afterSpace && (!afterPunctuation || beforeSpace || beforePunctuation);
  const right = !beforeSpace && (!beforePunctuation || afterSpace || afterPunctuation);

  if (char === '_') {
    return { open: left && (!right || beforePunctuation), close: right && (!left || afterPunctuation) };
  }
  return { open: left, close: right };
}

/** A mention as a link writes it: `[Name](user:42)`. */
export interface MentionTarget {
  readonly kind: string;
  readonly id: string;
}

// Schemes that name somewhere to go. A link to one of them is a link, never a
// mention, whatever its address looks like.
const URL_SCHEMES = new Set([
  'about',
  'acct',
  'afp',
  'aim',
  'apt',
  'attachment',
  'bitcoin',
  'blob',
  'callto',
  'cid',
  'chrome',
  'content',
  'data',
  'dav',
  'dict',
  'dns',
  'doi',
  'facetime',
  'fax',
  'feed',
  'file',
  'finger',
  'ftp',
  'ftps',
  'geo',
  'git',
  'gopher',
  'gtalk',
  'http',
  'https',
  'icap',
  'im',
  'imap',
  'info',
  'intent',
  'ipfs',
  'ipns',
  'ipp',
  'ipps',
  'irc',
  'ircs',
  'jabber',
  'jar',
  'javascript',
  'ldap',
  'ldaps',
  'magnet',
  'mailto',
  'maps',
  'market',
  'message',
  'mid',
  'mms',
  'news',
  'nfs',
  'nntp',
  'notes',
  'pop',
  'pres',
  'proxy',
  'redis',
  'rediss',
  'res',
  'resource',
  'rmi',
  'rsync',
  'rtmp',
  'rtsp',
  'rtsps',
  'sftp',
  'shttp',
  'sip',
  'sips',
  'skype',
  'slack',
  'smb',
  'sms',
  'snmp',
  'soap',
  'spotify',
  'ssh',
  'steam',
  'stun',
  'stuns',
  'svn',
  'tag',
  'tel',
  'telnet',
  'tftp',
  'tg',
  'turn',
  'turns',
  'tv',
  'udp',
  'urn',
  'vbscript',
  'viber',
  'wais',
  'webcal',
  'whatsapp',
  'ws',
  'wss',
  'xmpp',
  'ymsgr',
  'zoommtg',
  'zoomus',
]);

// A lowercase word, a colon and 1 to 128 characters a URL never needs to escape.
const MENTION_LINK = /^([a-z]{1,32}):([A-Za-z0-9._~-]{1,128})$/;

/** Whether `value` is a `YYYY-MM-DD` day the calendar has: a date chip's id. */
export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return days !== undefined && day >= 1 && day <= days;
}

/**
 * The mention a link's address names, written as `kind:id`: `user:42`,
 * `task:123`, `note:abc`, `date:2027-12-15`, or any other lowercase word that
 * is not a URL scheme. Null for everything else, so a link to a web page, a
 * script or an id with odd characters never becomes a mention.
 */
export function mentionTarget(address: string): MentionTarget | null {
  const match = MENTION_LINK.exec(address);
  const kind = match?.[1];
  const id = match?.[2];
  if (kind === undefined || id === undefined || URL_SCHEMES.has(kind)) {
    return null;
  }
  return kind === 'date' && !isCalendarDate(id) ? null : { kind, id };
}

/**
 * GitHub's five alerts and the five callout variants, one for one, so either
 * side reads back the same: a note is information, a tip is success, a
 * caution is an error, and the plain callout is GitHub's "important".
 */
const ALERTS: Readonly<Record<CalloutVariant, string>> = {
  default: 'IMPORTANT',
  info: 'NOTE',
  success: 'TIP',
  warning: 'WARNING',
  error: 'CAUTION',
};

export function alertOf(variant: unknown): string {
  return ALERTS[calloutVariant(variant)];
}

export function variantOf(alert: string): CalloutVariant {
  const name = alert.toUpperCase();
  return CALLOUT_VARIANTS.find((variant) => ALERTS[variant] === name) ?? 'default';
}

// A language name as fences write it: `ts`, `c++`, `c#`, `objective-c`, `shell-session`.
const LANGUAGE = /^[A-Za-z0-9][\w+#.-]{0,39}$/;

/**
 * A code block's language from a fence's info string: its first word, kept as
 * written when it looks like a language name, so an unknown one survives a
 * round trip and only the read view decides how to draw it.
 */
export function codeLanguage(info: unknown): string | null {
  if (typeof info !== 'string') {
    return null;
  }
  const word = info.trim().split(/\s/, 1)[0] ?? '';
  return LANGUAGE.test(word) ? word : null;
}

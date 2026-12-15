/**
 * Validators for every value that ends up in a URL, a style or an attribute.
 *
 * Stored content is untrusted: Yoopta's HTML serializer wrote text, link URLs
 * and mention names unescaped, and any API client can write a document. These
 * run when content is converted and again when it is rendered.
 */

const LINK_PROTOCOLS = /^(https?:|mailto:|tel:)/i;
const MEDIA_PROTOCOLS = /^https?:/i;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function cleanUrl(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const url = value.trim();
  if (url.length === 0 || url.length > 4096 || CONTROL_CHARS.test(url)) {
    return null;
  }

  return url;
}

/** A link target: http(s), mailto or tel only. `javascript:` and `data:` never pass. */
export function safeHref(value: unknown): string | null {
  const url = cleanUrl(value);
  return url && LINK_PROTOCOLS.test(url) ? url : null;
}

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
// A host name with a top-level domain of letters, then a port, a path, a query or a fragment.
const BARE_HOST = /^[\p{L}\p{N}][\p{L}\p{N}.-]*\.\p{L}{2,}(?::\d{1,5})?(?:[/?#]\S*)?$/u;
const BARE_EMAIL = /^[^\s@/:]+@[\p{L}\p{N}][\p{L}\p{N}.-]*\.\p{L}{2,}$/u;

/**
 * Where a link to `value` points, if a link may: what safeHref allows
 * (http, https, mailto, tel), and what autolink and paste find written
 * without a scheme, a bare host ("example.com", "example.com:8443/x", as https)
 * or an email address (as mailto). Never another scheme (ftp, sms, xmpp...),
 * a relative path or a fragment. The link mark's allowlist (isAllowedUri).
 */
export function linkHref(value: unknown): string | null {
  const href = safeHref(value);
  if (href || typeof value !== 'string') {
    return href;
  }

  const url = value.trim();
  const scheme = SCHEME.exec(url)?.[1];
  // A "scheme" with a dot in it is a host with a port.
  if (scheme && !scheme.includes('.')) {
    return null;
  }
  if (BARE_EMAIL.test(url)) {
    return safeHref(`mailto:${url}`);
  }
  return BARE_HOST.test(url) ? safeHref(`https://${url}`) : null;
}

/**
 * A media source: http(s) or a same-origin path. `blob:` URLs are rejected on
 * purpose — they are local previews that died with the page that made them, so
 * a stored one renders broken forever.
 */
export function safeMediaSrc(value: unknown): string | null {
  const url = cleanUrl(value);
  if (!url) {
    return null;
  }
  if (MEDIA_PROTOCOLS.test(url)) {
    return url;
  }

  return url.startsWith('/') && !url.startsWith('//') ? url : null;
}

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTIONAL_COLOR = /^(?:rgba?|hsla?)\(\s*[-\d.%]+(?:\s*[,/\s]\s*[-\d.%]+){2,3}\s*\)$/i;

/** A colour safe to put in a style: hex or rgb()/hsl() with numeric arguments only. */
export function safeColor(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const color = value.trim();
  return HEX_COLOR.test(color) || FUNCTIONAL_COLOR.test(color) ? color : null;
}

/** A positive pixel size, from a number or a numeric string. Percentages are not sizes. */
export function positiveInt(value: unknown): number | null {
  const number = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number <= 0) {
    return null;
  }

  return Math.min(Math.round(number), 100_000);
}

/** A non-empty string of at most `max` characters, else null. */
export function shortString(value: unknown, max = 512): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();
  return text.length > 0 ? text.slice(0, max) : null;
}

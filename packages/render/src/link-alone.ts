import type { JSONContent } from '@tiptap/core';

/** A run of text in a line, and the address it links to; null where it is no link. */
export interface LineRun {
  text: string;
  href: string | null;
}

/** An address without its scheme, as a browser reads it: "example.com" typed is "https://example.com/". */
function bare(address: string): string | null {
  const text = address.trim();
  try {
    return new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`).href.replace(/^https?:\/\//i, '');
  } catch {
    return null;
  }
}

/**
 * The address of a line that is one link and nothing else, its words the
 * address itself ("https://example.com/a", "example.com/a"): what is drawn as
 * a card. Null for a link in a sentence, or one given words of its own, which
 * stays a link: that is how a writer chooses between the two.
 */
export function linkAlone(runs: readonly LineRun[]): string | null {
  const [said, ...more] = runs.filter(({ text }) => text.trim() !== '');
  if (!said?.href || more.length > 0) {
    return null;
  }
  const address = bare(said.href);

  return address !== null && bare(said.text) === address ? said.href : null;
}

/** The name of an address's site, as a reader knows it: "example.com". */
function siteOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** As much of an address's host as a card shows: of a longer one its end, which says whose it is. */
const HOST_MOST = 60;

/** Where a card leads, as it says it: `host`, always, and the name the page gives its site, where that says more. */
export interface CardSite {
  host: string;
  name: string | null;
}

/**
 * What a card says of where it leads, under the title. The host is the
 * address's own, and is always there: the name, as the rest of a card, is
 * whatever the page likes to call itself, another's name too.
 */
export function siteOnCard(href: string, siteName?: string | null): CardSite {
  const host = siteOf(href);
  const name = siteName?.trim() ?? '';

  return {
    host: host.length > HOST_MOST ? `…${host.slice(-HOST_MOST)}` : host,
    name: name !== '' && name.toLowerCase().replace(/^www\./, '') !== host ? name : null,
  };
}

/** linkAlone for a stored paragraph. A chip, a picture or a line break in it, and it is not alone. */
export function linkAloneIn(paragraph: JSONContent): string | null {
  const runs = (paragraph.content ?? []).map((node) => {
    const link = node.marks?.find((mark) => mark.type === 'link')?.attrs?.['href'] as unknown;

    return node.type === 'text' ? { text: node.text ?? '', href: typeof link === 'string' ? link : null } : null;
  });

  return runs.every((run) => run !== null) ? linkAlone(runs) : null;
}

/** Words a name in an address is made of where what it names is a secret, or good for one use. */
const SECRETS = new Set(
  (
    'auth authorization code credential credentials hash hmac invite jwt key nonce otp pass passcode password pin pwd ' +
    'secret session sessionid sid sig sign signature state ticket token'
  ).split(' '),
);
/**
 * Pages that do something as they are opened, and what leads to them holds
 * the right to it: by the word or two such a step of an address is made of
 * ("reset-password"), where an article's has more ("how-to-reset-a-router").
 */
const ACTS = new Set(
  (
    'activate callback confirm confirmation invitation invite join login logout magic oauth recover reset signin signout ' +
    'sso unsubscribe verify verification'
  ).split(' '),
);

/** "accessToken", "X-Amz-Signature" and "api_key" as the words they are made of. */
const wordsOf = (name: string): string[] =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

/**
 * Whether an address may be asked about, for a card. Never one that seems to
 * carry a token, a key, a code or a signature, whose opening may use it up or
 * hand it on, nor one of a page that does something as it is opened (a
 * password reset, an invitation, "unsubscribe"): each stays the link it is.
 * Nor one no page of the open web has: a number for a name, a name of the
 * reader's own network, a user and a password, a port of its own.
 */
export function mayPreview(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  const { protocol, hostname, port, username, password, pathname, searchParams, hash } = url;
  if (!/^https?:$/.test(protocol) || port || username || password) {
    return false;
  }
  // A name with a dot in it that is no number, and none a home or an office gives itself.
  if (!/\.[a-z][a-z\d-]*$/i.test(hostname) || /\.(?:home|internal|intranet|lan|local|localhost)$/i.test(hostname)) {
    return false;
  }
  const names = [...searchParams.keys(), ...new URLSearchParams(hash.slice(1).replace(/^[^?=]*\?/, '')).keys()];
  if (names.some((name) => wordsOf(name).some((word) => SECRETS.has(word)))) {
    return false;
  }
  const acts = pathname.split('/').some((step) => {
    const words = wordsOf(step);

    return words.length <= 3 && words.some((word) => ACTS.has(word));
  });

  // A signed token is one wherever it stands: a JSON object in base64, with a dot after it.
  return !acts && !/\beyJ[\w-]{8,}\./.test(href);
}

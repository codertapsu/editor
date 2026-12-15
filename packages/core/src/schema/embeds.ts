import { safeHref } from '../safety.js';

/**
 * Embeds are stored as (provider, id), never as a URL to frame. The iframe
 * source is rebuilt from this allowlist every time a document is rendered, so
 * a stored URL, writable by any API client, can never point a frame at an
 * arbitrary origin: each provider's source has a fixed host, and an id must
 * match that provider's own pattern first, so it can only fill in a path
 * segment or a query value there.
 *
 * Providers are attribute values, not schema: a reader that does not know
 * one shows the embed's link.
 */

/** How a frame is shaped where no size was stored. */
export interface EmbedFrame {
  /** Width ÷ height, for players that scale. */
  ratio?: number;
  /** A fixed height in CSS pixels, for posts and audio players. */
  height?: number;
}

interface Provider {
  /** Its name, as people know it; also its frame's title. */
  readonly name: string;
  /** What its ids look like. Anchored: nothing else ever reaches `src`. */
  readonly id: RegExp;
  /** The frame source for a well-formed id. */
  readonly src: (id: string) => string;
  /** The id a link to it holds; null for a link that is not one of its items. */
  readonly read: (url: URL, host: string, path: string[]) => string | null | undefined;
  readonly frame: (id: string) => EmbedFrame;
  /** It runs code its author wrote (a pen, a sandbox): framed under CODE_POLICY. */
  readonly runsAuthorCode?: true;
}

/** `host` is `domain`, or its www. */
const isHost = (host: string, ...domains: string[]) =>
  domains.some((domain) => host === domain || host === `www.${domain}`);

/** `host` is `domain` or one of its subdomains. */
const isUnder = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

const VIDEO: EmbedFrame = { ratio: 16 / 9 };

const youtube: Provider = {
  name: 'YouTube',
  id: /^[A-Za-z0-9_-]{11}$/,
  src: (id) => `https://www.youtube.com/embed/${id}`,
  read: (url, host, path) => {
    if (host === 'youtu.be') {
      return path[0];
    }
    if (!isHost(host, 'youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com')) {
      return null;
    }
    if (path[0] === 'watch') {
      return url.searchParams.get('v');
    }
    // A playlist's frame is /embed/videoseries: not a video.
    return ['embed', 'shorts', 'live', 'v', 'e'].includes(path[0] ?? '') && path[1] !== 'videoseries' ? path[1] : null;
  },
  frame: () => VIDEO,
};

const VIMEO_HASH = /^[0-9a-f]{6,20}$/;

const vimeo: Provider = {
  name: 'Vimeo',
  // The video's number, then the hash an unlisted video's link carries.
  id: /^\d{1,12}(?:\/[0-9a-f]{6,20})?$/,
  src: (id) => {
    const [video, hash] = id.split('/');
    return `https://player.vimeo.com/video/${video}${hash ? `?h=${hash}` : ''}`;
  },
  read: (url, host, path) => {
    if (host === 'player.vimeo.com') {
      const hash = url.searchParams.get('h');
      return path[0] === 'video' && path[1] ? (hash ? `${path[1]}/${hash}` : path[1]) : null;
    }
    if (!isHost(host, 'vimeo.com')) {
      return null;
    }
    // vimeo.com/{video}[/{hash}], …/channels/{name}/{video}, …/showcase/{id}/video/{video}
    const video = path.indexOf('video');
    const at = video >= 0 ? video + 1 : path.findIndex((segment) => /^\d+$/.test(segment));
    if (at < 0 || !path[at]) {
      return null;
    }
    const hash = path[at + 1];
    return hash && VIMEO_HASH.test(hash) ? `${path[at]}/${hash}` : path[at];
  },
  frame: () => VIDEO,
};

const dailymotion: Provider = {
  name: 'Dailymotion',
  id: /^[A-Za-z0-9]{2,20}$/,
  src: (id) => `https://www.dailymotion.com/embed/video/${id}`,
  read: (url, host, path) => {
    if (host === 'dai.ly') {
      return path[0];
    }
    if (host === 'geo.dailymotion.com') {
      return url.searchParams.get('video');
    }
    if (!isHost(host, 'dailymotion.com', 'm.dailymotion.com')) {
      return null;
    }
    // /video/{id}[_title] and /embed/video/{id}
    const at = path[0] === 'embed' ? 1 : 0;
    return path[at] === 'video' ? path[at + 1]?.split('_')[0] : null;
  },
  frame: () => VIDEO,
};

const loom: Provider = {
  name: 'Loom',
  id: /^[A-Za-z0-9]{1,64}$/,
  src: (id) => `https://www.loom.com/embed/${id}`,
  read: (_url, host, path) => {
    if (!isHost(host, 'loom.com') || (path[0] !== 'share' && path[0] !== 'embed')) {
      return null;
    }
    // A share link may lead with the video's title: the id is its end.
    return path[1]?.match(/[0-9a-f]{32}$/)?.[0] ?? path[1];
  },
  frame: () => VIDEO,
};

const wistia: Provider = {
  name: 'Wistia',
  id: /^[A-Za-z0-9]{1,32}$/,
  src: (id) => `https://fast.wistia.net/embed/iframe/${id}`,
  read: (_url, host, path) => {
    if (!isUnder(host, 'wistia.com') && !isUnder(host, 'wistia.net')) {
      return null;
    }
    // {account}.wistia.com/medias/{id}, fast.wistia.net/embed/iframe/{id}
    if (path[0] === 'medias') {
      return path[1];
    }
    return path[0] === 'embed' && (path[1] === 'iframe' || path[1] === 'medias') ? path[2] : null;
  },
  frame: () => VIDEO,
};

const twitter: Provider = {
  name: 'X (Twitter)',
  id: /^\d{1,25}$/,
  // dnt: the post's frame does not track the reader for personalisation.
  src: (id) => `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true`,
  read: (_url, host, path) => {
    if (!isHost(host, 'x.com', 'twitter.com', 'mobile.x.com', 'mobile.twitter.com')) {
      return null;
    }
    // /{user}/status/{id}[/photo/1], /i/web/status/{id}
    const at = path.indexOf('status');
    return at >= 0 ? path[at + 1] : null;
  },
  frame: () => ({ height: 560 }),
};

const instagram: Provider = {
  name: 'Instagram',
  id: /^[A-Za-z0-9_-]{5,64}$/,
  src: (id) => `https://www.instagram.com/p/${id}/embed`,
  read: (_url, host, path) => {
    if (!isHost(host, 'instagram.com')) {
      return null;
    }
    // /p/{id}, /reel/{id}, /tv/{id}, and with the author first: /{user}/p/{id}
    const at = path.findIndex((segment) => ['p', 'reel', 'reels', 'tv'].includes(segment));
    return at === 0 || at === 1 ? path[at + 1] : null;
  },
  frame: () => ({ height: 600 }),
};

const FIGMA_NODE = /^\d{1,10}-\d{1,10}$/;

const figma: Provider = {
  name: 'Figma',
  // The file's kind and key, then the frame it opens at.
  id: /^(?:file|design|proto|board)\/[A-Za-z0-9]{10,64}(?:\/\d{1,10}-\d{1,10})?$/,
  src: (id) => {
    const [kind, key, node] = id.split('/');
    const file = `https://www.figma.com/${kind}/${key}${node ? `?node-id=${node}` : ''}`;
    return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(file)}`;
  },
  read: (url, host, path) => {
    if (!isHost(host, 'figma.com') && host !== 'embed.figma.com') {
      return null;
    }
    const [kind, key] = path;
    if (!kind || !key) {
      return null;
    }
    const node = url.searchParams.get('node-id')?.replace(':', '-');
    return node && FIGMA_NODE.test(node) ? `${kind}/${key}/${node}` : `${kind}/${key}`;
  },
  frame: () => VIDEO,
};

const codepen: Provider = {
  name: 'CodePen',
  runsAuthorCode: true,
  // The pen's author, then the pen.
  id: /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9]{1,32}$/,
  src: (id) => {
    const [user, pen] = id.split('/');
    return `https://codepen.io/${user}/embed/${pen}?default-tab=result`;
  },
  read: (_url, host, path) => {
    if (!isHost(host, 'codepen.io')) {
      return null;
    }
    // /{user}/pen/{id}, also full, details, debug, live, embed and embed/preview.
    const [user, view] = path;
    const pen = view === 'embed' && path[2] === 'preview' ? path[3] : path[2];
    return user && pen && ['pen', 'full', 'details', 'debug', 'live', 'embed'].includes(view ?? '')
      ? `${user}/${pen}`
      : null;
  },
  frame: () => VIDEO,
};

const codesandbox: Provider = {
  name: 'CodeSandbox',
  runsAuthorCode: true,
  id: /^[A-Za-z0-9-]{1,64}$/,
  src: (id) => `https://codesandbox.io/embed/${id}`,
  read: (_url, host, path) => {
    if (!isHost(host, 'codesandbox.io')) {
      return null;
    }
    if (path[0] === 's' || path[0] === 'embed') {
      return path[1];
    }
    return path[0] === 'p' && path[1] === 'sandbox' ? path[2] : null;
  },
  frame: () => VIDEO,
};

const spotify: Provider = {
  name: 'Spotify',
  id: /^(?:track|album|playlist|episode|show|artist)\/[A-Za-z0-9]{22}$/,
  src: (id) => `https://open.spotify.com/embed/${id}`,
  read: (_url, host, path) => {
    if (host !== 'open.spotify.com') {
      return null;
    }
    // /{kind}/{id}, /embed/{kind}/{id}, /intl-vi/{kind}/{id}
    const at = path[0] === 'embed' || path[0]?.startsWith('intl-') ? 1 : 0;
    const [kind, id] = path.slice(at);
    return kind && id ? `${kind}/${id}` : null;
  },
  frame: (id) => ({ height: /^(?:track|episode)\//.test(id) ? 152 : 352 }),
};

/** soundcloud.com pages that are not someone's: /discover, /search… */
const SOUNDCLOUD_PAGES = new Set([
  'charts',
  'discover',
  'feed',
  'imprint',
  'jobs',
  'messages',
  'mobile',
  'notifications',
  'pages',
  'people',
  'search',
  'settings',
  'stream',
  'tags',
  'terms-of-use',
  'upload',
  'you',
]);
/** An artist's pages that are not a track: /{artist}/likes… */
const SOUNDCLOUD_LISTS = new Set([
  'albums',
  'comments',
  'followers',
  'following',
  'likes',
  'popular-tracks',
  'reposts',
  'spotlight',
  'tracks',
]);

const soundcloud: Provider = {
  name: 'SoundCloud',
  // A track ({artist}/{track}) or a playlist ({artist}/sets/{playlist}), then
  // a private link's secret.
  id: /^[A-Za-z0-9_-]{1,64}\/(?:sets\/)?[A-Za-z0-9_-]{1,100}(?:\/s-[A-Za-z0-9]{1,40})?$/,
  src: (id) =>
    `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com/${id}`)}` +
    '&auto_play=false&hide_related=true&show_comments=false&show_user=true' +
    '&show_reposts=false&show_teaser=false',
  read: (_url, host, path) => {
    if (!isHost(host, 'soundcloud.com', 'm.soundcloud.com')) {
      return null;
    }
    const [artist, second] = path;
    if (!artist || !second || SOUNDCLOUD_PAGES.has(artist) || SOUNDCLOUD_LISTS.has(second)) {
      return null;
    }
    const item = second === 'sets' ? path.slice(0, 3) : path.slice(0, 2);
    const secret = path[item.length];
    return [...item, ...(secret?.startsWith('s-') ? [secret] : [])].join('/');
  },
  frame: (id) => ({ height: id.includes('/sets/') ? 352 : 166 }),
};

/** Yoopta's twelve providers, in its order. Google Maps is left out on purpose. */
const PROVIDERS = {
  youtube,
  vimeo,
  dailymotion,
  loom,
  wistia,
  twitter,
  instagram,
  figma,
  codepen,
  codesandbox,
  spotify,
  soundcloud,
} satisfies Record<string, Provider>;

export type EmbedProvider = keyof typeof PROVIDERS;

export const EMBED_PROVIDERS = Object.keys(PROVIDERS) as EmbedProvider[];

export function isEmbedProvider(value: unknown): value is EmbedProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PROVIDERS, value);
}

/** Whether `id` is well formed for `provider`: only such an id ever reaches a frame source. */
export function isEmbedId(provider: unknown, id: unknown): boolean {
  return isEmbedProvider(provider) && typeof id === 'string' && PROVIDERS[provider].id.test(id);
}

/** The iframe source for an allowlisted provider and a well-formed id, else null. */
export function embedSrc(provider: unknown, id: unknown): string | null {
  return isEmbedId(provider, id) ? PROVIDERS[provider as EmbedProvider].src(id as string) : null;
}

/** How long a stored id may be: more than any provider's pattern allows. */
export const EMBED_ID_MAX = 256;

/** A frame's attributes, beyond its source, title and size. */
export type EmbedFramePolicy = Readonly<Record<string, string>>;

/**
 * What the frame of a platform's own player or post gets (YouTube, Spotify,
 * a post on X…), whoever draws it.
 * - `sandbox`: the frame runs scripts on its own origin, as players need.
 *   (Those two together let a frame lift its sandbox only when it shares
 *   the page's origin; every source here is a third party's.) It opens
 *   popups, such as "Watch on YouTube", as ordinary tabs, and may present.
 *   No forms, modals, downloads or navigating the page.
 * - `allow`: playback features only; never camera, microphone, location,
 *   payment or the clipboard.
 * - `referrerpolicy`: a frame inherits the page's policy, and a page served
 *   with no-referrer gets YouTube's error 153.
 */
const PLATFORM_POLICY: EmbedFramePolicy = {
  sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
  allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
  allowfullscreen: 'true',
  referrerpolicy: 'strict-origin-when-cross-origin',
  loading: 'lazy',
};

/**
 * What the frame of code its author wrote gets (CodePen, CodeSandbox).
 * Popups stay in the sandbox, so a page the code opens cannot reach back to
 * the app's tab through its opener and navigate it. It is never full screen,
 * where it could draw anything, and no device or playback feature is
 * delegated to it.
 */
const CODE_POLICY: EmbedFramePolicy = {
  sandbox: 'allow-scripts allow-same-origin allow-popups',
  referrerpolicy: 'strict-origin-when-cross-origin',
  loading: 'lazy',
};

/** What an allowlisted provider's frame gets, beyond its source, title and size; null for any other. */
export function embedFramePolicy(provider: unknown): EmbedFramePolicy | null {
  if (!isEmbedProvider(provider)) {
    return null;
  }
  const known: Provider = PROVIDERS[provider];
  return known.runsAuthorCode ? CODE_POLICY : PLATFORM_POLICY;
}

/** A frame's title (the provider's name) and shape; null where there is no frame. */
export function embedFrame(provider: unknown, id: unknown): ({ title: string } & EmbedFrame) | null {
  if (!isEmbedId(provider, id)) {
    return null;
  }
  const known = PROVIDERS[provider as EmbedProvider];
  return { title: known.name, ...known.frame(id as string) };
}

/** A link to an item one of the providers can frame. */
export interface EmbedLink {
  provider: EmbedProvider;
  id: string;
  /** The link as given, with https:// added if it had no scheme. */
  url: string;
}

/**
 * What a pasted or typed link points at, if one of the providers can frame
 * it: its provider and id. Null for any other link, which stays a link. The
 * frame is then built from the id alone, never from the link.
 */
export function parseEmbedUrl(value: unknown): EmbedLink | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  const href = safeHref(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  if (!href || !/^https?:/i.test(href)) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.split('/').filter(Boolean);

  for (const provider of EMBED_PROVIDERS) {
    const id = PROVIDERS[provider].read(url, host, path);
    if (id) {
      return isEmbedId(provider, id) ? { provider, id, url: href } : null;
    }
  }
  return null;
}

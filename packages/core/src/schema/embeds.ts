/**
 * Embeds are stored as (provider, id), never as a URL to frame. The iframe
 * source is rebuilt from this allowlist every time a document is rendered, so a
 * stored `embedUrl` — writable by any API client — can never point a frame at an
 * arbitrary origin.
 */

const EMBED_SOURCES = {
  youtube: (id: string) => `https://www.youtube.com/embed/${id}`,
  vimeo: (id: string) => `https://player.vimeo.com/video/${id}`,
  dailymotion: (id: string) => `https://www.dailymotion.com/embed/video/${id}`,
  loom: (id: string) => `https://www.loom.com/embed/${id}`,
  wistia: (id: string) => `https://fast.wistia.net/embed/iframe/${id}`,
} as const;

export type EmbedProvider = keyof typeof EMBED_SOURCES;

export const EMBED_PROVIDERS = Object.keys(EMBED_SOURCES) as EmbedProvider[];

const EMBED_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isEmbedProvider(value: unknown): value is EmbedProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EMBED_SOURCES, value);
}

export function isEmbedId(value: unknown): value is string {
  return typeof value === 'string' && EMBED_ID.test(value);
}

/** The iframe source for an allowlisted provider and a well-formed id, else null. */
export function embedSrc(provider: unknown, id: unknown): string | null {
  return isEmbedProvider(provider) && isEmbedId(id) ? EMBED_SOURCES[provider](id) : null;
}

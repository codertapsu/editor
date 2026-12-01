// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import {
  docToHtml,
  docToYoopta,
  EMBED_PROVIDERS,
  embedFrame,
  embedFramePolicy,
  embedSrc,
  isEmbedId,
  parseEmbedUrl,
  type EmbedProvider,
} from '../src/index.js';

const YOUTUBE = 'https://www.youtube.com/embed/dQw4w9WgXcQ';
const VIMEO = 'https://player.vimeo.com/video/76979871';
const DAILYMOTION = 'https://www.dailymotion.com/embed/video/x7tgad0';
const LOOM = 'https://www.loom.com/embed/5bbdeb480ba84e65b1b3de8c190e2003';
const WISTIA = 'https://fast.wistia.net/embed/iframe/e4a27b971d';
const TWEET = 'https://platform.twitter.com/embed/Tweet.html?id=1790000000000000000&dnt=true';
const INSTAGRAM = 'https://www.instagram.com/p/C7xYz12AbCd/embed';
const FIGMA_KEY = 'AbCdEfGhIjKlMnOpQrStUv';
const figmaSrc = (file: string) =>
  `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(file)}`;
const CODEPEN = 'https://codepen.io/zira-dev/embed/abcXYZ1?default-tab=result';
const CODESANDBOX = 'https://codesandbox.io/embed/react-new-abc12';
const SPOTIFY_TRACK = 'track/4uLU6hMCjMI75M1A2tKUQC';
const soundcloudSrc = (id: string) =>
  `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com/${id}`)}` +
  '&auto_play=false&hide_related=true&show_comments=false&show_user=true' +
  '&show_reposts=false&show_teaser=false';

/** [a link as people paste it, its provider, the id read from it, the frame source] */
const LINKS: [string, EmbedProvider, string, string][] = [
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42', 'youtube', 'dQw4w9WgXcQ', YOUTUBE],
  ['https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ', YOUTUBE],
  ['youtu.be/dQw4w9WgXcQ?si=Zx1', 'youtube', 'dQw4w9WgXcQ', YOUTUBE],
  ['https://youtube.com/shorts/dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ', YOUTUBE],
  ['https://www.youtube.com/live/dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ', YOUTUBE],
  ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ', YOUTUBE],
  ['https://vimeo.com/76979871', 'vimeo', '76979871', VIMEO],
  ['https://vimeo.com/channels/staffpicks/76979871', 'vimeo', '76979871', VIMEO],
  ['https://vimeo.com/showcase/123/video/76979871', 'vimeo', '76979871', VIMEO],
  [
    'https://vimeo.com/76979871/8272103f6e',
    'vimeo',
    '76979871/8272103f6e',
    `${VIMEO}?h=8272103f6e`,
  ],
  [
    'https://player.vimeo.com/video/76979871?h=8272103f6e',
    'vimeo',
    '76979871/8272103f6e',
    `${VIMEO}?h=8272103f6e`,
  ],
  ['https://www.dailymotion.com/video/x7tgad0', 'dailymotion', 'x7tgad0', DAILYMOTION],
  ['https://www.dailymotion.com/video/x7tgad0_a-title', 'dailymotion', 'x7tgad0', DAILYMOTION],
  ['https://dai.ly/x7tgad0', 'dailymotion', 'x7tgad0', DAILYMOTION],
  ['https://geo.dailymotion.com/player.html?video=x7tgad0', 'dailymotion', 'x7tgad0', DAILYMOTION],
  [
    'https://www.loom.com/share/5bbdeb480ba84e65b1b3de8c190e2003',
    'loom',
    '5bbdeb480ba84e65b1b3de8c190e2003',
    LOOM,
  ],
  [
    'https://www.loom.com/share/Weekly-demo-5bbdeb480ba84e65b1b3de8c190e2003?sid=1',
    'loom',
    '5bbdeb480ba84e65b1b3de8c190e2003',
    LOOM,
  ],
  ['https://home.wistia.com/medias/e4a27b971d', 'wistia', 'e4a27b971d', WISTIA],
  [
    'https://fast.wistia.net/embed/iframe/e4a27b971d?videoFoam=true',
    'wistia',
    'e4a27b971d',
    WISTIA,
  ],
  ['https://x.com/zira/status/1790000000000000000', 'twitter', '1790000000000000000', TWEET],
  [
    'https://twitter.com/zira/status/1790000000000000000/photo/1',
    'twitter',
    '1790000000000000000',
    TWEET,
  ],
  ['https://x.com/i/web/status/1790000000000000000', 'twitter', '1790000000000000000', TWEET],
  ['https://www.instagram.com/p/C7xYz12AbCd/', 'instagram', 'C7xYz12AbCd', INSTAGRAM],
  ['https://www.instagram.com/reel/C7xYz12AbCd/?igsh=x', 'instagram', 'C7xYz12AbCd', INSTAGRAM],
  ['https://www.instagram.com/zira.app/p/C7xYz12AbCd/', 'instagram', 'C7xYz12AbCd', INSTAGRAM],
  [
    `https://www.figma.com/design/${FIGMA_KEY}/Board?node-id=12-34&t=x`,
    'figma',
    `design/${FIGMA_KEY}/12-34`,
    figmaSrc(`https://www.figma.com/design/${FIGMA_KEY}?node-id=12-34`),
  ],
  [
    `https://www.figma.com/file/${FIGMA_KEY}/Old?node-id=12%3A34`,
    'figma',
    `file/${FIGMA_KEY}/12-34`,
    figmaSrc(`https://www.figma.com/file/${FIGMA_KEY}?node-id=12-34`),
  ],
  [
    `https://www.figma.com/board/${FIGMA_KEY}/Ideas`,
    'figma',
    `board/${FIGMA_KEY}`,
    figmaSrc(`https://www.figma.com/board/${FIGMA_KEY}`),
  ],
  [
    // A frame id it cannot vouch for is left out: the file still opens.
    `https://www.figma.com/proto/${FIGMA_KEY}/x?node-id=I1:2;3:4`,
    'figma',
    `proto/${FIGMA_KEY}`,
    figmaSrc(`https://www.figma.com/proto/${FIGMA_KEY}`),
  ],
  ['https://codepen.io/zira-dev/pen/abcXYZ1', 'codepen', 'zira-dev/abcXYZ1', CODEPEN],
  ['https://codepen.io/zira-dev/full/abcXYZ1', 'codepen', 'zira-dev/abcXYZ1', CODEPEN],
  ['https://codepen.io/zira-dev/embed/preview/abcXYZ1', 'codepen', 'zira-dev/abcXYZ1', CODEPEN],
  ['https://codesandbox.io/s/react-new-abc12', 'codesandbox', 'react-new-abc12', CODESANDBOX],
  [
    'https://codesandbox.io/p/sandbox/react-new-abc12',
    'codesandbox',
    'react-new-abc12',
    CODESANDBOX,
  ],
  [
    `https://open.spotify.com/${SPOTIFY_TRACK}?si=x`,
    'spotify',
    SPOTIFY_TRACK,
    `https://open.spotify.com/embed/${SPOTIFY_TRACK}`,
  ],
  [
    'https://open.spotify.com/intl-vi/album/1DFixLWuPkv3KT3TnV35m3',
    'spotify',
    'album/1DFixLWuPkv3KT3TnV35m3',
    'https://open.spotify.com/embed/album/1DFixLWuPkv3KT3TnV35m3',
  ],
  [
    'https://soundcloud.com/forss/flickermood',
    'soundcloud',
    'forss/flickermood',
    soundcloudSrc('forss/flickermood'),
  ],
  [
    'https://m.soundcloud.com/forss/sets/soulhack',
    'soundcloud',
    'forss/sets/soulhack',
    soundcloudSrc('forss/sets/soulhack'),
  ],
  [
    'https://soundcloud.com/forss/flickermood/s-AbC123',
    'soundcloud',
    'forss/flickermood/s-AbC123',
    soundcloudSrc('forss/flickermood/s-AbC123'),
  ],
];

/** Where each provider's frames may come from: one origin each. */
const ORIGINS: Record<EmbedProvider, string> = {
  youtube: 'https://www.youtube.com',
  vimeo: 'https://player.vimeo.com',
  dailymotion: 'https://www.dailymotion.com',
  loom: 'https://www.loom.com',
  wistia: 'https://fast.wistia.net',
  twitter: 'https://platform.twitter.com',
  instagram: 'https://www.instagram.com',
  figma: 'https://www.figma.com',
  codepen: 'https://codepen.io',
  codesandbox: 'https://codesandbox.io',
  spotify: 'https://open.spotify.com',
  soundcloud: 'https://w.soundcloud.com',
};

describe('embeds', () => {
  it("has Yoopta's twelve providers, and no Google Maps", () => {
    expect(EMBED_PROVIDERS).toEqual(Object.keys(ORIGINS));
  });

  it.each(LINKS)('reads %s', (link, provider, id, src) => {
    const expectedUrl = /^https?:/.test(link) ? link : `https://${link}`;
    expect(parseEmbedUrl(link)).toEqual({ provider, id, url: expectedUrl });
    expect(embedSrc(provider, id)).toBe(src);
    expect(new URL(src).origin).toBe(ORIGINS[provider]);
  });

  it.each([
    ['another host with the path in it', 'https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ'],
    ['a host that only starts like one', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'],
    ['a playlist frame', 'https://www.youtube.com/embed/videoseries?list=PL1234567890'],
    ['a malformed video id', 'https://www.youtube.com/watch?v=short'],
    ['a script link', 'javascript:alert(1)//youtu.be/dQw4w9WgXcQ'],
    ['another scheme', 'ftp://youtu.be/dQw4w9WgXcQ'],
    ["SoundCloud's own pages", 'https://soundcloud.com/discover/sets/charts-top'],
    ["an artist's likes", 'https://soundcloud.com/forss/likes'],
    ['a short Spotify id', 'https://open.spotify.com/track/tooShort'],
    ['a Figma key too short', 'https://www.figma.com/design/short/x'],
    ['a Vimeo profile', 'https://vimeo.com/user12345'],
    ['Google Maps', 'https://www.google.com/maps/place/Hanoi'],
    ['no URL', 'not a url at all'],
    ['nothing', ''],
  ])('leaves %s a link', (_label, link) => {
    expect(parseEmbedUrl(link)).toBeNull();
  });

  it('takes only strings', () => {
    expect(parseEmbedUrl(42)).toBeNull();
    expect(parseEmbedUrl(null)).toBeNull();
  });

  it.each(EMBED_PROVIDERS)('lets no %s id leave its place in the frame source', (provider) => {
    for (const id of [
      '',
      '../x',
      'a/../../b',
      'x?y=1',
      'x#y',
      'x&y=1',
      'x%2Fy',
      'a b',
      'javascript:x',
      '"><script>',
      'https://evil.example',
      'x'.repeat(300),
    ]) {
      expect(isEmbedId(provider, id)).toBe(false);
      expect(embedSrc(provider, id)).toBeNull();
    }
    expect(isEmbedId(`${provider}x`, 'x')).toBe(false);
  });

  it('shapes each frame: players scale, posts and audio have a height', () => {
    expect(embedFrame('youtube', 'dQw4w9WgXcQ')).toEqual({ title: 'YouTube', ratio: 16 / 9 });
    expect(embedFrame('spotify', SPOTIFY_TRACK)).toEqual({ title: 'Spotify', height: 152 });
    expect(embedFrame('spotify', 'playlist/37i9dQZF1DXcBWIGoYBM5M')).toEqual({
      title: 'Spotify',
      height: 352,
    });
    expect(embedFrame('soundcloud', 'forss/flickermood')).toEqual({
      title: 'SoundCloud',
      height: 166,
    });
    expect(embedFrame('twitter', '1790000000000000000')).toEqual({
      title: 'X (Twitter)',
      height: 560,
    });
    expect(embedFrame('youtube', 'nope')).toBeNull();
  });

  it('frames a provider 0.2.0 did not know, at its height, and links what it cannot frame', () => {
    const embed = (attrs: Record<string, unknown>): JSONContent => ({
      type: 'doc',
      content: [{ type: 'embed', attrs }],
    });
    const framed = docToHtml(
      embed({
        provider: 'spotify',
        providerId: SPOTIFY_TRACK,
        url: `https://open.spotify.com/${SPOTIFY_TRACK}`,
      }),
      { wrap: false },
    );
    expect(framed).toContain(`<iframe src="https://open.spotify.com/embed/${SPOTIFY_TRACK}"`);
    expect(framed).toContain('height="152" title="Spotify"');
    expect(framed).toContain(
      'sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"',
    );

    const linked = docToHtml(
      embed({ provider: 'spotify', providerId: 'track/x', url: 'https://open.spotify.com/x' }),
      { wrap: false },
    );
    expect(linked).not.toContain('<iframe');
    expect(linked).toContain('<a href="https://open.spotify.com/x"');
  });

  it('keeps code its author wrote in the sandbox: no escaping popups, full screen or features', () => {
    const frameOf = (provider: EmbedProvider, providerId: string) =>
      docToHtml(
        { type: 'doc', content: [{ type: 'embed', attrs: { provider, providerId } }] },
        { wrap: false },
      );

    for (const [provider, id] of [
      ['codepen', 'zira-dev/abcXYZ1'],
      ['codesandbox', 'react-new-abc12'],
    ] as const) {
      const html = frameOf(provider, id);
      expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-popups"');
      expect(html).not.toMatch(/escape-sandbox|allow-presentation|allowfullscreen|allow="/);
      expect(embedFramePolicy(provider)).toEqual({
        sandbox: 'allow-scripts allow-same-origin allow-popups',
        referrerpolicy: 'strict-origin-when-cross-origin',
        loading: 'lazy',
      });
    }

    // A platform's own player keeps its popups as ordinary tabs, and full screen.
    const player = frameOf('youtube', 'dQw4w9WgXcQ');
    expect(player).toContain('allow-popups-to-escape-sandbox');
    expect(player).toContain('allow="autoplay; encrypted-media; picture-in-picture; fullscreen"');
    expect(embedFramePolicy('nope')).toBeNull();
  });

  it('gives Yoopta a frame source from the allowlist for every provider', () => {
    const value = docToYoopta({
      type: 'doc',
      content: LINKS.map(([url, provider, id]) => ({
        type: 'embed',
        attrs: { provider, providerId: id, url },
      })),
    });
    const sources = Object.values(value)
      .sort((a, b) => a.meta.order - b.meta.order)
      .map(
        (block) =>
          (block.value[0]?.['props'] as { provider?: { embedUrl?: string } } | undefined)?.provider
            ?.embedUrl,
      );
    expect(sources).toEqual(LINKS.map(([, , , src]) => src));
  });
});

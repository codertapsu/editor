import { embedFrame, embedSrc } from '@codertapsu/editor-core';

import { buildEmbedPlayer } from './embed-player.js';

const frameOf = (player: HTMLElement | null) => player?.querySelector('iframe') ?? null;
/** An `aspect-ratio` as a number: a browser writes a number back as "w / h" (1.77778 / 1). */
const ratioOf = (value: string | undefined): number => {
  const [width = NaN, height = 1] = (value ?? '').split('/').map(Number);
  return width / height;
};

describe('buildEmbedPlayer', () => {
  it("frames a platform's player from the allowlist, under the platform policy", () => {
    const player = buildEmbedPlayer(document, 'youtube', 'dQw4w9WgXcQ');
    const frame = frameOf(player);

    expect(frame?.getAttribute('src')).toBe(embedSrc('youtube', 'dQw4w9WgXcQ'));
    expect(frame?.title).toBe('YouTube');
    expect(frame?.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
    );
    expect(frame?.getAttribute('allow')).toBe('autoplay; encrypted-media; picture-in-picture; fullscreen');
    expect(frame?.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(frame?.getAttribute('loading')).toBe('lazy');
    // Scaled at the provider's ratio.
    expect(ratioOf(player?.style.aspectRatio)).toBeCloseTo(embedFrame('youtube', 'dQw4w9WgXcQ')?.ratio ?? NaN, 4);
  });

  it('keeps code its author wrote in the sandbox: no escape, no playback, no full screen', () => {
    const frame = frameOf(buildEmbedPlayer(document, 'codepen', 'someone/abcDEF'));

    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
    expect(frame?.hasAttribute('allow')).toBe(false);
    expect(frame?.hasAttribute('allowfullscreen')).toBe(false);
  });

  it("gives a post or an audio player the provider's height, and keeps a stored size's ratio", () => {
    const spotify = buildEmbedPlayer(document, 'spotify', 'track/4uLU6hMCjMI75M1A2tKUQC');
    const height = embedFrame('spotify', 'track/4uLU6hMCjMI75M1A2tKUQC')?.height;
    expect(frameOf(spotify)?.style.height).toBe(`${height}px`);

    const sized = buildEmbedPlayer(document, 'vimeo', '76979871', { width: 400, height: 300 });
    expect(ratioOf(sized?.style.aspectRatio)).toBeCloseTo(4 / 3);
  });

  it('builds nothing outside the allowlist, or for an id that does not fit', () => {
    expect(buildEmbedPlayer(document, 'maps', 'x')).toBeNull();
    expect(buildEmbedPlayer(document, 'youtube', '"><script>')).toBeNull();
    expect(buildEmbedPlayer(document, null, null)).toBeNull();
  });
});

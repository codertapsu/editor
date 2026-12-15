import { embedFrame, embedFramePolicy, embedSrc } from '@codertapsu/editor-core';

const positive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

/**
 * An embed's player, built in code when someone taps its card: never from
 * stored HTML, never from a stored URL. Shared by the editor and the read
 * view, so no third-party frame loads before a tap in either.
 *
 * - Its source is editor-core's (`embedSrc`): a fixed host per provider,
 *   filled with an id that matched that provider's own pattern.
 * - It carries the policy editor-core gives that provider
 *   (`embedFramePolicy`): code providers (CodePen, CodeSandbox) keep their
 *   popups in the sandbox and get no playback features.
 * - Its shape is the provider's (`embedFrame`): a ratio for players that
 *   scale, a height for posts and audio. A stored size keeps its ratio.
 *
 * Every attribute is set before the frame enters the page, so the sandbox
 * applies from its first load. Null when there is no player to build: a
 * provider outside the allowlist, or an id that does not fit it.
 */
export function buildEmbedPlayer(
  doc: Document,
  provider: unknown,
  id: unknown,
  size: { width?: unknown; height?: unknown } = {},
): HTMLElement | null {
  const src = embedSrc(provider, id);
  const frame = embedFrame(provider, id);
  const policy = embedFramePolicy(provider);
  if (!src || !frame || !policy) {
    return null;
  }

  const box = doc.createElement('div');
  box.className = 'zdoc-embed-player';
  const iframe = doc.createElement('iframe');
  for (const [name, value] of Object.entries(policy)) {
    iframe.setAttribute(name, value);
  }
  iframe.title = frame.title;
  iframe.src = src;

  const width = positive(size.width);
  const height = positive(size.height);
  if (frame.ratio !== undefined) {
    box.style.aspectRatio = String(width && height ? width / height : frame.ratio);
  } else {
    iframe.style.height = `${height ?? frame.height ?? 400}px`;
  }
  box.append(iframe);

  return box;
}

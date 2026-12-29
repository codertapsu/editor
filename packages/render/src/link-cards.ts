import type { LinkPreview, LinkPreviews } from './models/link-preview.model.js';
import { awaitPreview, siteOnCard } from './link-previews.js';
import { nearScreen } from './near-screen.js';

/** What a card says, in the order it says it. The link it is made of stays: a press, a long press and Tab find it as they did. */
function fillCard(link: HTMLAnchorElement, { title, description, siteName, picture }: LinkPreview): void {
  const doc = link.ownerDocument;
  const part = (name: string, text: string): HTMLElement => {
    const element = doc.createElement('span');
    element.className = `zdoc-link-card__${name}`;
    element.textContent = text;

    return element;
  };
  const body = part('body', '');
  const { host, name } = siteOnCard(link.href, siteName);
  const site = part('site', '');
  site.append(part('host', host));
  if (name) {
    // Cut where there is no room for all of it; the host never is.
    site.append(part('name', ` · ${name}`));
  }
  body.append(part('title', title), site);
  if (description) {
    body.append(part('text', description));
  }
  const parts: HTMLElement[] = [body];
  if (picture) {
    const image = doc.createElement('img');
    image.className = 'zdoc-link-card__picture';
    // Said by the title already.
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = picture;
    parts.push(image);
  }
  link.classList.add('zdoc-link-card');
  link.replaceChildren(...parts);
}

/**
 * Links that stand alone on their line, as their own address (linkAlone):
 * each becomes a card once the page it leads to has said what it is, asked as
 * the reader comes near it. Where it says nothing, or cannot be asked, the
 * link stays as it is. The function returned makes them links again.
 */
export function linkCards(root: HTMLElement, preview: LinkPreviews): () => void {
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('.zdoc-link-alone > a.zdoc-link'));
  const waits: (() => void)[] = [];
  const undo: (() => void)[] = [];
  const ask = (link: HTMLAnchorElement): void => {
    waits.push(
      awaitPreview(preview, link.getAttribute('href') ?? '', (answer) => {
        if (answer) {
          const before = Array.from(link.childNodes);
          undo.push(() => {
            link.classList.remove('zdoc-link-card');
            link.replaceChildren(...before);
          });
          fillCard(link, answer);
        }
      }),
    );
  };
  const stopLooking = nearScreen(links, (near) => near.forEach(ask));

  return () => {
    stopLooking();
    waits.forEach((stop) => stop());
    undo.forEach((step) => step());
  };
}

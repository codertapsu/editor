/** What a web page says of itself, for the card a link to it is drawn as. */
export interface LinkPreview {
  title: string;
  description?: string | null;
  /** The name the site gives itself. The card shows it after the address's own host, which is always there. */
  siteName?: string | null;
  /**
   * The address of a picture, for a plain `<img>`: best a copy the page keeps
   * itself, as another site's would tell it who reads, and when.
   */
  picture?: string | null;
}

/**
 * Asks what the page at an address says of itself. Null where there is nothing
 * to show, and the link stays a link; rejects where it could not be asked
 * (no connection, a server that is down), and is asked again later. `signal`
 * aborts once nothing waits for the answer.
 *
 * Asked only for a link that stands alone on its line as its own address, and
 * never for one that seems to carry a secret, or to do something as it is
 * opened (mayPreview). The address still comes from the document, which
 * whoever may write it wrote: a server that opens it must refuse addresses
 * of its own network.
 */
export type LinkPreviews = (url: string, options: { signal: AbortSignal }) => Promise<LinkPreview | null>;

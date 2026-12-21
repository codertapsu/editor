/**
 * How the editor makes a picture smaller before it uploads
 * (EditorHost.imagePolicy). A photo straight from a phone's camera is often
 * 4000 pixels across and several megabytes: far more than a page ever shows,
 * and slow to send over a phone's connection. Each field may be left out for
 * its default; the policy as a whole, too, for all of them.
 *
 * A photo (a JPEG, or a HEIC or HEIF photo where the browser can read one,
 * told by its name when it came with no type) is encoded again, to `type`,
 * scaled down if it is larger than `maxEdge`: which also leaves its
 * metadata behind, where it was taken included. When that makes a photo
 * that needed no scaling larger, its original goes instead, unless it is a
 * JPEG that carries Exif, which may say where it was taken: that one goes
 * encoded again all the same, and is measured against the host's limit as
 * it goes. A PNG or a WebP picture keeps its type, for its transparency and
 * its crisp text, and is only scaled down when it is larger than
 * `maxEdge`. A GIF, a PNG or WebP picture that moves, an SVG, a picture
 * under 100 KB and one the browser cannot read go as they are.
 *
 * What makes pictures smaller loads with what sends files, with the first
 * file that goes rather than with the editor; a picture's card says
 * "Preparing…" while it is made smaller.
 */
export interface ImagePolicy {
  /**
   * The longest a picture's long edge may be, in pixels: a larger one is
   * scaled down to it, its proportions kept. 2048 when left out, which is
   * sharp on a phone's screen and a laptop's at a fraction of the weight.
   */
  maxEdge?: number;
  /**
   * How closely a picture encoded again keeps to the original, from just
   * over 0 to 1: lower is smaller and coarser. 0.82 when left out. A PNG,
   * which keeps its type, loses nothing whatever it says.
   */
  quality?: number;
  /**
   * The type a photo is encoded to: 'image/jpeg', which every browser
   * shows, when left out, or 'image/webp', smaller still for the same look.
   * A browser that cannot write WebP gets a JPEG at the same quality. A PNG
   * or a WebP picture keeps its own type.
   */
  type?: 'image/jpeg' | 'image/webp';
}

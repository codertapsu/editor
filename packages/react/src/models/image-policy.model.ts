/**
 * How the editor makes a picture smaller before it uploads, and takes out
 * of it where it was taken (EditorHost.imagePolicy). A photo straight from a
 * phone's camera is often 4000 pixels across and several megabytes: far
 * more than a page ever shows, and slow to send over a phone's connection.
 * It also says, often, where it was taken. Each field may be left out for
 * its default; the policy as a whole, too, for all of them.
 *
 * A photo (a JPEG, or a HEIC or HEIF photo where the browser can read one,
 * told by its name when it came with no type) of 100 KB or more is encoded
 * again, to `type`, or to JPEG where the browser cannot write that type,
 * scaled down if it is larger than `maxEdge`. A PNG or a WebP picture keeps
 * its type, for its transparency and its crisp text, and is only scaled
 * down, and encoded again, when it is larger than `maxEdge`; a lossless
 * WebP losslessly. A picture encoded again leaves all its metadata behind,
 * and goes only when that made it smaller: the original goes otherwise,
 * scaled or not, unless few browsers would show it (HEIC, HEIF).
 *
 * With the policy on, a picture reaches the host's `upload` without where it
 * was taken, whether it goes in as one (from the picture picker, a paste or a
 * drop, a slider's new slides, Replace) or as a file (from the file picker,
 * Replace on a file block, or a paste or a drop of one whose type does not
 * say it is a picture), told then by its bytes, whatever its type or name,
 * and only ever cleaned, never made smaller. It goes with none of its
 * metadata when it was encoded again, and when it goes as it is (under 100
 * KB; one that came out no smaller, encoded again, scaled or not; a PNG or
 * WebP picture that needs no scaling, or that moves; a picture of another
 * type, or one the browser cannot decode or encode, a HEIC photo outside
 * Safari say), a JPEG, PNG, WebP, HEIC, HEIF, AVIF or TIFF picture with its
 * pixels untouched, without its Exif GPS directory and every value of it, its
 * XMP, a JPEG's Photoshop resources (IPTC: a city, a region, a country) and
 * the pictures after its first (an HDR gain map, a depth map, a motion
 * photo's video), and a PNG's raw profiles; except that its maker notes,
 * which some cameras write a place's name in, and the rest of its Exif (its
 * Orientation, so it still shows the right way up, its time zone, a caption)
 * stay, and that an SVG, never touched, a camera's raw file in a format of
 * its own (one not laid out as a TIFF), any other file, and every picture and
 * video with the policy off (`false`) go as they were picked, where they were
 * taken included. One the editor cannot read that way: see `unreadable`. A
 * GIF, which may move, is only ever cleaned: without its XMP and comments.
 *
 * With the policy on, a video in the container phones film in (MP4, MOV,
 * 3GP) goes without where it was filmed too, whether it goes in as one or as
 * a file: cleaned in place, never encoded again. One in any other container,
 * or that cannot be read, goes as it was picked.
 *
 * What makes pictures smaller loads with what sends files, with the first
 * file that goes rather than with the editor; a picture's card says
 * "Preparing…" while it is made ready.
 */
export interface ImagePolicy {
  /**
   * The longest a picture's long edge may be, in pixels: a larger one is
   * scaled down to it, its proportions kept, unless that would make the
   * file no smaller, when the original goes. 2048 when left out, which is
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
  /**
   * What becomes of a picture the editor cannot read to take out where it
   * was taken, whatever its bytes show, since its metadata may be compressed
   * or laid out where no look finds it: one in a container the editor does
   * not read (a JPEG XL, a BigTIFF, a JPEG 2000, a HEIF file with a track or
   * a mini box), one not as its format has it, one that still holds
   * something that may say where it was taken where the reads do not look (a
   * comment, a thumbnail's own Exif), and one that would take more work to
   * read than any picture needs. 'refuse', when left out, fails closed: it
   * is encoded again where the browser can decode it, which leaves all its
   * metadata behind, and where it cannot, it is refused, with a notice that
   * names it, and never reaches the host's `upload`. 'send' sends it as it
   * was picked instead, where it was taken included. A BMP or an ICO
   * picture, whose formats hold no metadata, goes as it is, unless its bytes
   * show some.
   */
  unreadable?: 'refuse' | 'send';
}

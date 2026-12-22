import type { MediaKind } from '../models/media-kind.model.js';

/**
 * A MIME type as the editor reads and writes one: in lower case, without
 * parameters ("image/jpeg; q=0.9" is "image/jpeg"). Every File the editor
 * makes carries a type in this form, and what reads its files relies on it.
 */
export function bareType(type: string): string {
  return (type.split(';')[0] ?? '').trim().toLowerCase();
}

// The types the editor tells by a file's name when it came with none: a
// HEIC or HEIF photo, which some systems hand over with no MIME type at all,
// and a HEIF photo as some cameras name it (".HIF").
const TYPES_BY_EXTENSION: Readonly<Record<string, string>> = {
  heic: 'image/heic',
  heif: 'image/heif',
  hif: 'image/heif',
};

/**
 * A file's MIME type as the editor reads it: bare (`bareType`), or, for a
 * file that came with none, the type its extension names, for the few the
 * editor tells by their name (".heic", ".heif" and ".hif", in any case).
 * '' for any other file without a type.
 */
export function fileType(file: File): string {
  const type = bareType(file.type);
  if (type !== '') {
    return type;
  }
  const dot = file.name.lastIndexOf('.');

  return dot < 0 ? '' : (TYPES_BY_EXTENSION[file.name.slice(dot + 1).toLowerCase()] ?? '');
}

/**
 * `file`, carrying the type the editor reads for it (`fileType`) when it
 * came with none: a HEIC or HEIF photo some system handed over with no MIME
 * type goes as an "image/heic" or "image/heif" one, so the host's upload,
 * and its server, see what it is, rather than "". `file` itself when it came
 * with a type, or its name tells none.
 */
export function withFileType(file: File): File {
  const type = fileType(file);

  return file.type === '' && type !== ''
    ? new File([file], file.name, { type, lastModified: file.lastModified })
    : file;
}

/**
 * What a file goes in as when no picker chose for it (a paste, a drop), by
 * its MIME type (`fileType`): a picture, a video, or a file block for
 * anything else, sound included.
 */
export function kindOf(file: File): MediaKind {
  const type = fileType(file);

  return type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : 'file';
}

/**
 * Whether `file` is one of `accepted`, read as a file input's `accept` is:
 * MIME types ("application/pdf"), wildcards ("image/*") and extensions
 * (".pdf"), in any case; an entry may hold several, separated by commas.
 * No entry at all takes any file. The file's type is the one the editor
 * reads (`fileType`): a HEIC photo that came with none is an "image/heic".
 */
export function accepts(file: File, accepted: readonly string[]): boolean {
  const entries = accepted
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '');
  if (entries.length === 0) {
    return true;
  }
  const type = fileType(file);
  const name = file.name.toLowerCase();

  return entries.some((entry) => {
    if (entry.startsWith('.')) {
      return name.endsWith(entry);
    }

    return entry.endsWith('/*') ? type.startsWith(entry.slice(0, -1)) : type === entry;
  });
}

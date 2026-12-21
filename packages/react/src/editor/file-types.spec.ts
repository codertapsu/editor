/**
 * @vitest-environment node
 */
import { accepts, bareType, fileType, kindOf } from './file-types.js';

const file = (name: string, type: string): File => new File([], name, { type });

describe('file types', () => {
  it('reads a MIME type bare: in lower case, without parameters', () => {
    expect(bareType('image/JPEG; q=0.9')).toBe('image/jpeg');
    expect(bareType(' audio/webm;codecs=opus ')).toBe('audio/webm');
    expect(bareType('')).toBe('');
  });

  it('tells a HEIC or HEIF photo that came with no type by its name, in any case, and nothing else', () => {
    expect(fileType(file('IMG_0001.HEIC', ''))).toBe('image/heic');
    expect(fileType(file('ảnh.heif', ''))).toBe('image/heif');
    expect(fileType(file('ảnh.Heic', ''))).toBe('image/heic');
    // A type given is the one read, bare; no other name says one.
    expect(fileType(file('ảnh.heic', 'Image/HEIC; q=1'))).toBe('image/heic');
    expect(fileType(file('ảnh.heic', 'application/octet-stream'))).toBe('application/octet-stream');
    expect(fileType(file('ảnh.png', ''))).toBe('');
    expect(fileType(file('heic', ''))).toBe('');
    expect(fileType(file('ảnh.heic.zip', ''))).toBe('');
  });

  it('puts a picture in as an image, a video as a video, and anything else as a file, sound too', () => {
    expect(kindOf(file('a.png', 'image/png'))).toBe('image');
    expect(kindOf(file('a.heic', 'image/heic'))).toBe('image');
    expect(kindOf(file('a.mp4', 'video/mp4'))).toBe('video');
    expect(kindOf(file('a.m4a', 'audio/mp4'))).toBe('file');
    expect(kindOf(file('a.pdf', 'application/pdf'))).toBe('file');
    expect(kindOf(file('a', ''))).toBe('file');
    expect(kindOf(file('IMG_0001.HEIC', ''))).toBe('image');
  });

  it("takes what a file input's accept would: MIME types, wildcards and extensions, in any case", () => {
    const list = ['application/pdf, image/*', '.TXT'];

    expect(accepts(file('a.pdf', 'application/pdf'), list)).toBe(true);
    expect(accepts(file('a.png', 'image/png'), list)).toBe(true);
    expect(accepts(file('Notes.txt', ''), list)).toBe(true);
    expect(accepts(file('a.PDF', 'Application/PDF; charset=binary'), list)).toBe(true);
    expect(accepts(file('a.exe', 'application/x-msdownload'), list)).toBe(false);
    expect(accepts(file('a.mp4', 'video/mp4'), list)).toBe(false);
    // "image/*" is no prefix of "imagex/…", nor a type of none.
    expect(accepts(file('a.bin', 'imagex/png'), ['image/*'])).toBe(false);
    expect(accepts(file('a.png', ''), ['image/*'])).toBe(false);
    // A HEIC photo with no type is a picture, by its name.
    expect(accepts(file('a.HEIC', ''), ['image/*'])).toBe(true);
    expect(accepts(file('a.heif', ''), ['image/heif'])).toBe(true);
  });

  it('takes any file when there is no entry at all', () => {
    expect(accepts(file('a.exe', 'application/x-msdownload'), [])).toBe(true);
    expect(accepts(file('a.exe', 'application/x-msdownload'), [' ', ','])).toBe(true);
  });
});

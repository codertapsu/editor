/**
 * @vitest-environment node
 */
import { onlyNamesOf } from './file-names.js';

const file = (name: string, type: string): File => new File([], name, { type });

describe('file names', () => {
  it("knows a file manager's copy: text that only names the files, or gives their paths, a line each", () => {
    const files = [file('ảnh 1.png', 'image/png'), file('bảng.pdf', 'application/pdf')];

    expect(onlyNamesOf('ảnh 1.png', files)).toBe(true);
    expect(onlyNamesOf('ảnh 1.png\nbảng.pdf\n', files)).toBe(true);
    expect(onlyNamesOf('/home/user/Ảnh/ảnh 1.png\r\n/home/user/bảng.pdf', files)).toBe(true);
    expect(onlyNamesOf('C:\\Users\\user\\ảnh 1.png', files)).toBe(true);
    expect(onlyNamesOf('"C:\\Users\\user\\bảng.pdf"', files)).toBe(true);
    expect(onlyNamesOf('file:///home/user/%E1%BA%A3nh%201.png', files)).toBe(true);
    // A name written decomposed, as some systems write it, is the same name.
    expect(onlyNamesOf('ảnh 1.png'.normalize('NFD'), files)).toBe(true);
    expect(onlyNamesOf('bảng.pdf', [file('bảng.pdf'.normalize('NFD'), 'application/pdf')])).toBe(true);
    // Text with nothing in it says nothing either.
    expect(onlyNamesOf(' \n ', files)).toBe(true);
  });

  it('knows text someone means to paste: a sentence, a name of another file, a broken file address', () => {
    const files = [file('ảnh.png', 'image/png')];

    expect(onlyNamesOf('Xem ảnh.png', files)).toBe(false);
    expect(onlyNamesOf('ảnh.png\nvà thêm một dòng', files)).toBe(false);
    expect(onlyNamesOf('khác.png', files)).toBe(false);
    expect(onlyNamesOf('/home/user/ảnh.png/', files)).toBe(false);
    expect(onlyNamesOf('file:///home/user/%E0%A4%A.png', files)).toBe(false);
    expect(onlyNamesOf('ảnh.png', [])).toBe(false);
  });
});

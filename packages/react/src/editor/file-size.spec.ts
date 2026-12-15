import { formatFileSize } from './file-size.js';

describe('formatFileSize', () => {
  it('says megabytes with one decimal from 1 MB up', () => {
    expect(formatFileSize(20 * 1024 * 1024)).toBe('20.0 MB');
    expect(formatFileSize(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB');
  });

  it('says whole kilobytes from 1 KB up', () => {
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(12.4 * 1024)).toBe('12 KB');
    expect(formatFileSize(1024 * 1024 - 1)).toBe('1024 KB');
  });

  it('says bytes below 1 KB', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1023)).toBe('1023 B');
  });
});

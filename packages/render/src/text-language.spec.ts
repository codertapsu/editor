import { textLanguage } from './text-language.js';

describe('textLanguage', () => {
  it('is Vietnamese for a Vietnamese locale, however it is written', () => {
    for (const locale of ['vi', 'vi-VN', 'vi_VN', 'VI', ' vi-vn ']) {
      expect(textLanguage(locale)).toBe('vi');
    }
  });

  it('is English for any other locale, and for none', () => {
    for (const locale of ['en', 'en-US', 'ru', 'vie', 'fr-vi', '', null, undefined]) {
      expect(textLanguage(locale)).toBe('en');
    }
  });
});

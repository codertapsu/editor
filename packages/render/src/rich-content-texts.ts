import type { RichContentTexts } from './models/rich-content-texts.model.js';
import { textLanguage } from './text-language.js';

/** Each of the read view's own words: its key, by which the editor asks for some of them too, and its English. */
export const RICH_CONTENT_TEXT_KEYS: Readonly<Record<keyof RichContentTexts, readonly [key: string, english: string]>> =
  {
    contents: ['rich-content.contents', 'Contents'],
    videoPlay: ['rich-content.video-play', 'Play video'],
    videoPause: ['rich-content.video-pause', 'Pause video'],
    tab: ['rich-content.tab', 'Tab {{ number }}'],
    carousel: ['rich-content.carousel', 'image slider'],
    slide: ['rich-content.slide', 'slide'],
    slideLabel: ['rich-content.slide-label', '{{ current }} of {{ total }}'],
    slideCount: ['rich-content.slide-count', 'Slide {{ current }} of {{ total }}'],
    slidePrevious: ['rich-content.slide-previous', 'Previous slide'],
    slideNext: ['rich-content.slide-next', 'Next slide'],
    todoEmpty: ['rich-content.todo-empty', 'Empty to-do'],
    chipNoAccess: ['rich-editor.chip-no-access', 'No access'],
    chipDone: ['rich-editor.chip-done', 'done'],
    chipClosed: ['rich-editor.chip-closed', 'closed'],
    chipOverdue: ['rich-editor.chip-overdue', 'Overdue'],
    viewerClose: ['rich-content.viewer-close', 'Close'],
    viewerPrevious: ['rich-content.viewer-previous', 'Previous picture'],
    viewerNext: ['rich-content.viewer-next', 'Next picture'],
    viewerZoomIn: ['rich-content.viewer-zoom-in', 'Zoom in'],
    viewerZoomOut: ['rich-content.viewer-zoom-out', 'Zoom out'],
    viewerZoomReset: ['rich-content.viewer-zoom-reset', 'Reset zoom'],
    viewerCount: ['rich-content.viewer-count', 'Picture {{ current }} of {{ total }}'],
  };

/** The read view's own words, each through `word`: from its key and its English. */
export function richContentTexts(word: (key: string, english: string) => string): RichContentTexts {
  const texts: Partial<Record<keyof RichContentTexts, string>> = {};
  for (const name of Object.keys(RICH_CONTENT_TEXT_KEYS) as (keyof RichContentTexts)[]) {
    texts[name] = word(...RICH_CONTENT_TEXT_KEYS[name]);
  }
  return texts as RichContentTexts;
}

/**
 * The read view's own words in English. Marked pure, so that a bundle
 * that never reads it (one that takes only `fill`, as the interactive
 * chunk does) leaves out the call and the table of keys with it.
 */
export const ENGLISH_TEXTS: RichContentTexts = /* @__PURE__ */ richContentTexts((_key, english) => english);

/** The read view's own words in Vietnamese. */
export const VIETNAMESE_TEXTS: RichContentTexts = {
  contents: 'Mục lục',
  videoPlay: 'Phát video',
  videoPause: 'Tạm dừng video',
  tab: 'Thẻ {{ number }}',
  carousel: 'bộ trượt ảnh',
  slide: 'trang chiếu',
  slideLabel: '{{ current }} trên {{ total }}',
  slideCount: 'Trang chiếu {{ current }} trên {{ total }}',
  slidePrevious: 'Trang chiếu trước',
  slideNext: 'Trang chiếu sau',
  todoEmpty: 'Việc cần làm chưa có nội dung',
  chipNoAccess: 'Không có quyền truy cập',
  chipDone: 'hoàn thành',
  chipClosed: 'đã đóng',
  chipOverdue: 'Quá hạn',
  viewerClose: 'Đóng',
  viewerPrevious: 'Ảnh trước',
  viewerNext: 'Ảnh sau',
  viewerZoomIn: 'Phóng to',
  viewerZoomOut: 'Thu nhỏ',
  viewerZoomReset: 'Đặt lại thu phóng',
  viewerCount: 'Ảnh {{ current }} trên {{ total }}',
};

/** The read view's own words in the reader's language (textLanguage): Vietnamese, or English. */
export function richContentTextsIn(locale: string | null | undefined): RichContentTexts {
  return textLanguage(locale) === 'vi' ? VIETNAMESE_TEXTS : ENGLISH_TEXTS;
}

/** Fills a text's `{{ name }}` placeholders; one without a value stays as written. */
export function fill(text: string, params: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

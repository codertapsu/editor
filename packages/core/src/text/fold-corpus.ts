/**
 * Strings that exercise foldText: its spec checks each one against the fold's steps written out,
 * and any other implementation of those steps can be checked against the same strings. Plain
 * strings, with escapes where a character does not show (combining marks, joiners, variation
 * selectors) or would read as another one.
 */
export const FOLD_CORPUS: readonly string[] = [
  '',
  // Vietnamese in mixed case, composed (NFC)...
  'Tiếng Việt có dấu',
  'ĐẶNG THỊ NGỌC HÀ đi chợ',
  'Hôm nay trời đẹp, MAI trời mưa.',
  // ...and the same decomposed (NFD), as some keyboards type it, then both in one string.
  'Tie\u0302\u0301ng Vie\u0323\u0302t co\u0301 da\u0302\u0301u',
  'ĐA\u0323\u0306NG THI\u0323 NGO\u0323C HA\u0300 đi cho\u031b\u0323',
  'Ho\u0302m nay tro\u031b\u0300i đe\u0323p, MAI tro\u031b\u0300i mu\u031ba.',
  'Việt và Vie\u0323\u0302t',
  // Đ and đ, which no decomposition turns into d.
  'Đi đâu đó? ĐÂU CŨNG ĐƯỢC',
  // İ lower-cases to i and a combining dot above, which the fold drops.
  'İstanbul và İzmir',
  // A word-final capital sigma lower-cases to σ, never ς: each code point is lower-cased on its own.
  'ΟΔΟΣ ΛΌΓΟΣ',
  // Marks outside U+0300–U+036F stay: an enclosing circle, Thai vowel and tone marks, a voicing mark.
  'a\u20dd b\u20dd',
  'กินข้าว',
  'がぎぐ',
  // Hangul syllables, which NFD writes as their letters (jamo).
  '한국어',
  // Two marks after one letter in another order than NFD's, which NFD puts in its own.
  '\u0622\u0655',
  // Signs that are letters in disguise: Kelvin, ångström, ohm.
  '\u212a \u212b \u2126',
  // An emoji with a variation selector (U+FE0F), a joined (ZWJ) family and a skin tone.
  '❤\ufe0f 👨\u200d👩\u200d👧 👍🏽',
  // All marks: inside the range, then one outside it.
  '\u0301\u0323\u0309',
  '\u0301\u20dd',
  // Digits, punctuation and symbols pass through.
  'Giá: 1.500.000đ (giảm 10%) — xem #3 @An',
];

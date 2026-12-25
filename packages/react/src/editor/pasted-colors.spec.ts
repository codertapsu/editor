import { withoutPageColors } from './pasted-colors.js';

/** A run of words as Chromium copies it off a page. */
const copied = (color: string, words = 'chín giờ') =>
  `<span style="box-sizing: border-box; background-color: rgb(13, 17, 23); font-family: system-ui, &quot;Segoe UI&quot;; color: ${color}; font-weight: 400;">${words}</span>`;
const without = (words = 'chín giờ') =>
  `<span style="box-sizing: border-box; background-color: rgb(13, 17, 23); font-family: system-ui, &quot;Segoe UI&quot;;; font-weight: 400;">${words}</span>`;

describe('the colours of what is pasted', () => {
  it.each([
    'rgb(31, 35, 40)',
    'rgb(230, 237, 243)',
    'rgb(0, 0, 0)',
    '#fff',
    'rgb(101, 104, 108)',
    'rgba(255, 255, 255, 0.81)',
    'black',
  ])('leave out the one its page draws all text in: %s', (color) =>
    expect(withoutPageColors(`<p>Họp lúc ${copied(color)}</p>`)).toBe(`<p>Họp lúc ${without()}</p>`),
  );

  it.each(['rgb(220, 38, 38)', 'rgb(248, 113, 113)', '#1F4E79', 'rgb(107, 114, 128)'])(
    'keep one somebody gave to the words: %s',
    (color) => expect(withoutPageColors(copied(color))).toBe(copied(color)),
  );

  it('are told apart in one paste, a run at a time, whichever quotes it is written with', () => {
    expect(withoutPageColors(copied('rgb(0, 0, 0)', 'một') + copied('rgb(220, 38, 38)', 'hai'))).toBe(
      without('một') + copied('rgb(220, 38, 38)', 'hai'),
    );
    expect(withoutPageColors(`<span class="a" style='color:#000'>một</span>`)).toBe(
      `<span class="a" style=''>một</span>`,
    );
  });

  it('leave alone what names no text colour, and what is no run of words', () => {
    const html =
      '<p style="color: rgb(0, 0, 0)">Một</p><span style="background-color: rgb(0, 0, 0)">hai</span><span data-palette="gray" data-color="#6B7280">ba</span> style="color: #000"';

    expect(withoutPageColors(html)).toBe(html);
  });
});

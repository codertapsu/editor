import type { Page } from '@playwright/test';

import { type Press, documentEditor, expect, newLineAfter, test } from './support';

/**
 * What a page's reset stylesheet usually does, in the low layer frameworks put theirs in: boxes
 * sized with their borders, no margins or padding, unstyled lists and headings, block media, and
 * controls and links that take the text's look. Written for this test, after what common resets do.
 */
const RESET = `@layer reset {
  *, ::before, ::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid; }
  html { line-height: 1.5; -webkit-text-size-adjust: 100%; }
  h1, h2, h3, h4, h5, h6 { font-size: inherit; font-weight: inherit; }
  ol, ul, menu { list-style: none; }
  img, svg, video, canvas, audio, iframe, embed, object { display: block; vertical-align: middle; }
  img, video { max-width: 100%; height: auto; }
  button, input, select, optgroup, textarea { font: inherit; letter-spacing: inherit; color: inherit;
    border-radius: 0; background-color: transparent; opacity: 1; }
  button, [type="button"], [type="reset"], [type="submit"] { appearance: button; }
  a { color: inherit; text-decoration: inherit; }
  b, strong { font-weight: bolder; }
  code, kbd, samp, pre { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 1em; }
  small { font-size: 80%; }
  table { text-indent: 0; border-color: inherit; border-collapse: collapse; }
  hr { height: 0; color: inherit; border-top-width: 1px; }
  textarea { resize: vertical; }
  ::placeholder { opacity: 1; }
}`;

/** What is compared, for each element drawn. */
const PROPERTIES = [
  'box-sizing',
  'display',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-top-color',
  'border-top-left-radius',
  'background-color',
  'color',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-indent',
  'text-decoration-line',
  'vertical-align',
  'list-style-type',
  'border-collapse',
  'max-width',
  'cursor',
] as const;

interface Drawn {
  label: string;
  size: string;
  style: Record<string, string>;
}

/** Every element of the editor, its pieces on <body> and, unless it is redrawing, the read view. */
const look = (page: Page, read: boolean): Promise<Drawn[]> =>
  page.evaluate(
    ([properties, read]) => {
      const roots = [
        ...document.querySelectorAll(read ? '.zre-host, .zdoc-view' : '.zre-host'),
        ...[...document.body.children].filter((child) => !child.matches('.pg-header, .pg-main, script')),
      ];
      const drawn: Drawn[] = [];
      for (const root of roots) {
        const where = root.matches('.zdoc-view') ? 'read' : root.matches('.zre-host') ? 'edit' : 'body';
        for (const element of [root, ...root.querySelectorAll('*')]) {
          // An icon's paths draw from its own attributes.
          if (element.closest('svg') && element.localName !== 'svg') {
            continue;
          }
          if (!element.checkVisibility({ visibilityProperty: true }) || element.getClientRects().length === 0) {
            continue;
          }
          const computed = getComputedStyle(element);
          const style: Record<string, string> = {};
          for (const property of properties) {
            style[property] = computed.getPropertyValue(property);
          }
          const names = [...element.classList].filter((name) => /^(zre|zdoc|ProseMirror)/.test(name)).slice(0, 2);
          const box = element.getBoundingClientRect();
          drawn.push({
            label: `${where} ${[element.localName, ...names].join('.')}`,
            size: `${Math.round(box.width)}×${Math.round(box.height)}`,
            style,
          });
        }
      }
      return drawn;
    },
    [PROPERTIES, read] as const,
  );

/** Differences nobody sees, set aside before comparing. */
function visible(element: Drawn): Drawn {
  const style = { ...element.style };
  // A border's style and color with no width.
  if (style['border-top-width'] === '0px') {
    delete style['border-top-style'];
    delete style['border-top-color'];
  }
  // Alignment on the line, for what is not on one.
  if (!/^inline|^table-cell$/.test(style['display'] ?? '')) {
    delete style['vertical-align'];
  }
  // A divider draws with its border's color.
  if (/ hr(\.|$)/.test(element.label)) {
    delete style['color'];
  }
  // The editor leaves underlining links to the page; the read view sets its own.
  if (element.label === 'edit a') {
    delete style['text-decoration-line'];
  }
  return { ...element, style };
}

/** How many elements of each kind are drawn. */
const counts = (drawn: Drawn[]): Map<string, number> =>
  drawn.reduce((count, { label }) => count.set(label, (count.get(label) ?? 0) + 1), new Map<string, number>());

const differences = (plain: Drawn[], reset: Drawn[]): string[] => {
  if (plain.length !== reset.length) {
    const [a, b] = [counts(plain), counts(reset)];
    return [...new Set([...a.keys(), ...b.keys()])]
      .filter((label) => a.get(label) !== b.get(label))
      .map((label) => `${label}: ${a.get(label) ?? 0} drawn on a plain page, ${b.get(label) ?? 0} with a reset`);
  }
  const found: string[] = [];
  plain.forEach((element, index) => {
    const [a, b] = [visible(element), visible(reset[index])];
    if (a.label !== b.label) {
      found.push(`#${index}: ${a.label} on a plain page, ${b.label} with a reset`);
      return;
    }
    if (a.size !== b.size) {
      found.push(`${a.label} #${index}: ${a.size} → ${b.size}`);
    }
    for (const [property, value] of Object.entries(a.style)) {
      if (b.style[property] !== value) {
        found.push(`${a.label} #${index} ${property}: ${value} → ${b.style[property]}`);
      }
    }
  });
  return found;
};

interface State {
  name: string;
  /** For the mouse and keyboard only. */
  desktop?: boolean;
  /** The state types in the document, so the read view is redrawing: it is compared at rest. */
  typed?: boolean;
  /** Opens what is compared; at rest, nothing. */
  show?: (page: Page, press: Press) => Promise<void>;
}

const lastHeading = (page: Page) => documentEditor(page).locator('h2', { hasText: 'Tiếng Việt' });

const STATES: readonly State[] = [
  { name: 'at rest' },
  {
    name: 'with the Insert sheet open',
    show: async (page, press) => {
      await press(documentEditor(page).locator('p').first());
      await press(page.getByRole('button', { name: 'Insert', exact: true }));
      await expect(page.getByRole('dialog', { name: 'Insert' })).toBeVisible();
    },
  },
  {
    name: 'with the date sheet open',
    show: async (page, press) => {
      await press(documentEditor(page).locator('p').first());
      await press(page.getByRole('button', { name: 'Insert', exact: true }));
      await press(page.getByRole('dialog', { name: 'Insert' }).getByRole('button', { name: /^Date / }));
      await expect(page.getByRole('dialog', { name: 'Date' })).toBeVisible();
    },
  },
  {
    name: 'with the mention list open',
    typed: true,
    show: async (page, press) => {
      await newLineAfter(lastHeading(page), press);
      await page.keyboard.type('@');
      await expect(page.getByRole('listbox', { name: 'Mention someone' })).toBeVisible();
    },
  },
  {
    name: 'with the "/" menu open',
    desktop: true,
    typed: true,
    show: async (page, press) => {
      await newLineAfter(lastHeading(page), press);
      await page.keyboard.type('/');
      await expect(page.getByRole('listbox', { name: 'Blocks' })).toBeVisible();
    },
  },
];

test('the editor and its read view look the same on a page with a reset as on one without', async ({
  context,
  phone,
  press,
}) => {
  // Ten visits.
  test.slow();
  // Each visit starts from the sample.
  await context.addInitScript(() => localStorage.removeItem('playground.document'));

  for (const state of STATES.filter((each) => !(each.desktop && phone))) {
    const drawn: Drawn[][] = [];
    for (const withReset of [false, true]) {
      // A page of its own, closed before the next visit: the playground keeps its document 300 ms after a
      // change, and a page left open could hand what was typed in it to the next one.
      const page = await context.newPage();
      if (withReset) {
        await page.route(/\/editor\/(?:[\w-]+\.html)?(?:\?.*)?$/, async (route) => {
          const response = await route.fetch();
          const body = (await response.text()).replace('<head>', `<head><style>${RESET}</style>`);
          await route.fulfill({ response, body });
        });
      }
      await page.goto('./');
      // Without it, the plain page would be compared with itself.
      expect(await page.evaluate(() => document.head.innerHTML.includes('@layer reset'))).toBe(withReset);
      const read = page.getByTestId('read-view');
      await expect(read.locator('.zdoc-tabs--wired')).toBeAttached();
      await expect(read.locator('.zdoc-carousel--wired')).toBeAttached();
      // The comments on the document come a moment after it.
      await expect(documentEditor(page).locator('.zre-comment')).toBeVisible();
      await expect(read.locator('.zdoc-comment')).toBeVisible();
      // Those far from the screen too, which would load as they come near it.
      await expect
        .poll(() =>
          page.locator('img').evaluateAll((images) =>
            images.every((image) => {
              (image as HTMLImageElement).loading = 'eager';
              return (image as HTMLImageElement).complete;
            }),
          ),
        )
        .toBe(true);
      await state.show?.(page, press);
      // The mouse out of the way: a day of the calendar that opened under it is drawn as hovered, now or a moment later.
      await page.mouse.move(0, 0);
      drawn.push(await look(page, !state.typed));
      await page.close();
    }
    expect(differences(drawn[0] ?? [], drawn[1] ?? []), state.name).toEqual([]);
  }
});

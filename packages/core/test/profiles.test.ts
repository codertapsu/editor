// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { EDITOR_PROFILES, SCHEMA_ADDITIONS } from '../src/index.js';

describe('editor profiles', () => {
  it('offer the schema-2 blocks, colours and the rest of the notes set in notes only', () => {
    const offered = (profile: keyof typeof EDITOR_PROFILES) =>
      Object.entries(EDITOR_PROFILES[profile])
        .filter(([, on]) => on)
        .map(([capability]) => capability)
        .sort();

    const composer = ['code', 'headings', 'lists', 'media', 'mentions', 'quotes'];
    expect(offered('comment')).toEqual(composer);
    expect(offered('description')).toEqual(composer);
    expect(offered('note')).toEqual(
      [
        ...composer,
        'callouts',
        'carousel',
        'colors',
        'details',
        'embeds',
        'steps',
        'tableOfContents',
        'tables',
        'tabs',
      ].sort(),
    );
  });

  it('name each schema-2 block as the schema does', () => {
    // The capabilities that make a schema-2 node, and the node they make.
    const blocks = {
      carousel: 'carousel',
      tabs: 'tabs',
      steps: 'steps',
      tableOfContents: 'tableOfContents',
    };
    for (const [capability, nodeName] of Object.entries(blocks)) {
      expect(capability in EDITOR_PROFILES.note).toBe(true);
      expect(SCHEMA_ADDITIONS.nodes[nodeName]).toBe(2);
    }
  });
});

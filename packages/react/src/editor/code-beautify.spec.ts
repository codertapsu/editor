import { beautify, canBeautify, MAX_BEAUTIFY_LENGTH } from './code-beautify.js';

describe('Beautify', () => {
  it("offers exactly the languages Prettier formats well, Yoopta's set", () => {
    for (const language of [
      'javascript',
      'jsx',
      'typescript',
      'tsx',
      'json',
      'css',
      'scss',
      'less',
      'html',
      'yaml',
      'markdown',
    ]) {
      expect({ language, offered: canBeautify(language) }).toEqual({ language, offered: true });
    }
    for (const language of [
      'python',
      'go',
      'c++',
      'sql',
      'vue',
      'angular-html',
      'zig',
      null,
      undefined,
      'JavaScript ',
    ]) {
      expect({ language, offered: canBeautify(language) }).toEqual({ language, offered: false });
    }
  });

  it('formats code in its language, as Yoopta did', async () => {
    expect(await beautify('const a={b:1,c:"x"}', 'javascript')).toEqual({ code: "const a = { b: 1, c: 'x' };" });
    expect(await beautify('{"a":1,"b":[1,2]}', 'json')).toEqual({ code: '{ "a": 1, "b": [1, 2] }' });
    expect(await beautify('a{color:red}', 'css')).toEqual({ code: 'a {\n  color: red;\n}' });
  });

  it('says why it gives nothing back: code it cannot parse, a language it does not take, code too long', async () => {
    expect(await beautify('const = = 1', 'javascript')).toEqual({ failed: 'unparsable' });
    expect(await beautify('print(1)', 'python')).toEqual({ failed: 'unsupported' });
    expect(await beautify('a'.repeat(MAX_BEAUTIFY_LENGTH + 1), 'javascript')).toEqual({ failed: 'too-long' });
  });

  it('tells a formatter that failed to load (offline) apart from code it cannot parse', async () => {
    vi.resetModules();
    vi.doMock('prettier/plugins/babel', () => {
      throw new Error('ChunkLoadError: offline');
    });
    try {
      const isolated = await import('./code-beautify.js');

      expect(await isolated.beautify('const a = 1', 'javascript')).toEqual({ failed: 'unavailable' });
    } finally {
      vi.doUnmock('prettier/plugins/babel');
      vi.resetModules();
    }
  });
});

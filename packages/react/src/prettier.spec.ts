import { prettierFormatter } from './prettier.js';

describe('prettierFormatter', () => {
  it("takes Prettier's languages, and not plain text", () => {
    expect(prettierFormatter.canFormat('typescript')).toBe(true);
    expect(prettierFormatter.canFormat('markdown')).toBe(true);
    expect(prettierFormatter.canFormat('')).toBe(false);
    expect(prettierFormatter.canFormat('python')).toBe(false);
  });

  it('formats code with Prettier, and says why it gives nothing back', async () => {
    expect(await prettierFormatter.format('let a:number=1', 'typescript')).toEqual({ code: 'let a: number = 1;' });
    expect(await prettierFormatter.format('print(1)', 'python')).toEqual({ failed: 'unsupported' });
  });
});

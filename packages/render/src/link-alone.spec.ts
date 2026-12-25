import { linkAlone, linkAloneIn, mayPreview, siteOnCard } from './link-alone.js';

const run = (text: string, href: string | null = null) => ({ text, href });

describe('a link alone on its line', () => {
  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['example.com/a?b=1#c', 'https://example.com/a?b=1#c'],
    ['http://example.com', 'https://example.com/'],
    ['  https://example.com/a ', 'https://example.com/a'],
    ['https://vi.wikipedia.org/wiki/Hà_Nội', 'https://vi.wikipedia.org/wiki/H%C3%A0_N%E1%BB%99i'],
    ['HTTPS://EXAMPLE.com/A', 'https://example.com/A'],
  ])('is one whose words are its address: %s', (text, href) => {
    expect(linkAlone([run(text, href)])).toBe(href);
  });

  it('may have spaces around it', () => {
    const href = 'https://example.com/a';

    expect(linkAlone([run(' '), run(href, href), run('  ')])).toBe(href);
  });

  it.each([
    ['words of its own', [run('A page', 'https://example.com/a')]],
    ['a sentence around it', [run('See '), run('https://example.com/a', 'https://example.com/a')]],
    [
      'another link beside it',
      [run('https://example.com/a', 'https://example.com/a'), run('https://example.com/b', 'https://example.com/b')],
    ],
    [
      'a part of it bold, which cuts it in two',
      [run('https://exam', 'https://example.com/a'), run('ple.com/a', 'https://example.com/a')],
    ],
    ['an address that is another than it shows', [run('https://bank.example/', 'https://evil.example/')]],
    ['no link at all', [run('https://example.com/a')]],
    ['nothing', []],
    ['an address nothing can read', [run('https://', 'https://')]],
  ])('is none with %s', (_, runs) => {
    expect(linkAlone(runs)).toBeNull();
  });

  it('is read from a stored paragraph of text alone', () => {
    const href = 'https://example.com/a';
    const link = { type: 'text', text: href, marks: [{ type: 'bold' }, { type: 'link', attrs: { href } }] };
    const paragraph = (...content: object[]) => ({ type: 'paragraph', content });

    expect(linkAloneIn(paragraph(link, { type: 'text', text: ' ' }))).toBe(href);
    expect(linkAloneIn(paragraph(link, { type: 'hardBreak' }))).toBeNull();
    expect(linkAloneIn(paragraph(link, { type: 'mention', attrs: { id: 'mai' } }))).toBeNull();
    expect(linkAloneIn(paragraph({ ...link, marks: [{ type: 'link', attrs: { href: 7 } }] }))).toBeNull();
    expect(linkAloneIn({ type: 'paragraph' })).toBeNull();
  });
});

describe('an address that may be asked about', () => {
  it.each([
    'https://example.com',
    'http://www.example.co.uk/news/2026/a-long-title?page=2&utm_source=zalo#comments',
    'https://docs.google.com/document/d/1A2b3C4d5E6f7G8h9I0jKlMnOpQrStUvWxYz0123456789/edit?usp=sharing',
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://example.com/keyboards/monkey?keyword=design&author=Mai&zipcode=70000',
    'https://xn--bo-hoa-gta.vn/tin-tuc',
    'https://example.com/blog/how-to-reset-your-router-and-join-again',
  ])('is one of the open web: %s', (href) => {
    expect(mayPreview(href)).toBe(true);
  });

  it.each([
    ['a token', 'https://example.com/a?token=abc'],
    ['one with another name', 'https://example.com/a?accessToken=abc'],
    ['a key', 'https://maps.example.com/embed?api_key=1'],
    ['a code', 'https://example.com/a?code=123456'],
    ['a signature', 'https://bucket.s3.amazonaws.com/a.pdf?X-Amz-Signature=ab'],
    ['a token after the #', 'https://example.com/a#access_token=abc&x=1'],
    ['a token after the # of an app', 'https://example.com/#/open?token=abc'],
    ['a signed token in its path', 'https://example.com/o/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig'],
    ['a password reset', 'https://example.com/reset-password/3f9a8c'],
    ['an invitation', 'https://chat.example.com/invite/3f9a8c'],
    ['a page that unsubscribes', 'https://news.example.com/unsubscribe/42'],
    ['a sign-in', 'https://example.com/account/login'],
    ['a user and a password', 'https://mai:secret@example.com/'],
    ['a port of its own', 'https://example.com:8443/'],
    ['a number for a name', 'http://192.168.1.1/admin'],
    ['another one', 'http://[::1]/'],
    ['the reader’s own computer', 'http://localhost/a'],
    ['a name of their own network', 'http://printer.local/'],
    ['another scheme', 'mailto:mai@example.com'],
    ['nothing that can be read', 'not an address'],
  ])('is none with %s', (_, href) => {
    expect(mayPreview(href)).toBe(false);
  });
});

describe('what a card says of where it leads', () => {
  it('is the host of its address, always, and the name its site gives itself after it', () => {
    expect(siteOnCard('https://bank-login.example/a', 'Your Bank')).toEqual({
      host: 'bank-login.example',
      name: 'Your Bank',
    });
    expect(siteOnCard('https://www.example.com/a')).toEqual({ host: 'example.com', name: null });
    expect(siteOnCard('https://example.com/a', '  ')).toEqual({ host: 'example.com', name: null });
  });

  it('is the host alone where the name says no more', () => {
    for (const name of ['example.com', 'Example.com', 'www.example.com']) {
      expect(siteOnCard('https://www.example.com/', name).name).toBeNull();
    }
  });

  it('is the end of a long host, which says whose it is', () => {
    const { host } = siteOnCard(`https://yourbank.com.${'secure.'.repeat(12)}evil.example/`, 'Your Bank');
    expect(host).toMatch(/^….*secure\.evil\.example$/);
    expect(host.length).toBeLessThanOrEqual(61);
  });

  it('is a name of another alphabet as the browser has it, which no look-alike hides behind', () => {
    // A Cyrillic "а".
    expect(siteOnCard('https://b\u0430nk.example/').host).toBe('xn--bnk-6cd.example');
  });
});

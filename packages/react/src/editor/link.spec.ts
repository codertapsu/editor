import { linkTarget, normalizeHref } from './link.js';

describe('linkTarget', () => {
  it('opens a web link and shows its host', () => {
    expect(linkTarget('https://www.example.com/tasks?id=1')).toEqual({
      href: 'https://www.example.com/tasks?id=1',
      label: 'example.com',
    });
    expect(linkTarget('http://example.vn')).toEqual({ href: 'http://example.vn', label: 'example.vn' });
    // "www." stays when nothing else would be left.
    expect(linkTarget('https://www.')).toEqual({ href: 'https://www.', label: 'www.' });
  });

  it('opens an email or a phone link and shows the address or the number', () => {
    expect(linkTarget('mailto:an@example.vn?subject=Ch%C3%A0o')).toEqual({
      href: 'mailto:an@example.vn?subject=Ch%C3%A0o',
      label: 'an@example.vn',
    });
    expect(linkTarget('tel:+84912345678')).toEqual({ href: 'tel:+84912345678', label: '+84912345678' });
  });

  it('opens nothing the read view would not: other schemes, however written', () => {
    for (const stored of [
      'javascript:alert(document.domain)',
      ' JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'intent://scan/#Intent;scheme=zxing;end',
      'myapp://chat',
      'tg://resolve?domain=x',
      'ftp://example.com',
      '/tasks/1',
      '',
      null,
      42,
    ]) {
      expect(linkTarget(stored)).toBeNull();
    }
  });

  it('opens nothing for a link that goes nowhere', () => {
    expect(linkTarget('https://')).toBeNull();
    expect(linkTarget('mailto:')).toBeNull();
    expect(linkTarget('tel:?x')).toBeNull();
  });
});

describe('normalizeHref', () => {
  it('keeps a link with its scheme, when it is a web, email or phone link', () => {
    expect(normalizeHref(' https://example.com/tasks?id=1 ')).toBe('https://example.com/tasks?id=1');
    expect(normalizeHref('HTTP://EXAMPLE.VN')).toBe('HTTP://EXAMPLE.VN');
    expect(normalizeHref('mailto:an@example.vn')).toBe('mailto:an@example.vn');
    expect(normalizeHref('tel:+84 912 345 678')).toBe('tel:+84912345678');
  });

  it('adds https:// to a host, a port and a path included', () => {
    expect(normalizeHref('example.com')).toBe('https://example.com');
    expect(normalizeHref('example.com:8443/x')).toBe('https://example.com:8443/x');
    expect(normalizeHref('medium.com/@someone')).toBe('https://medium.com/@someone');
    expect(normalizeHref('192.168.1.1')).toBe('https://192.168.1.1');
  });

  it('makes a bare email address a mailto: link', () => {
    expect(normalizeHref('an@example.vn')).toBe('mailto:an@example.vn');
    expect(normalizeHref('An.Nguyen+viec@example.com.vn')).toBe('mailto:An.Nguyen+viec@example.com.vn');
  });

  it('makes a phone number a tel: link, its separators dropped', () => {
    expect(normalizeHref('0912 345 678')).toBe('tel:0912345678');
    expect(normalizeHref('0912.345.678')).toBe('tel:0912345678');
    expect(normalizeHref('+84 (28) 3822-1234')).toBe('tel:+842838221234');
    expect(normalizeHref('1900 1234')).toBe('tel:19001234');
  });

  it('refuses what is not a web, email or phone link', () => {
    for (const input of [
      '',
      '   ',
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'data:text/html,x',
      'intent://scan',
      'myapp://chat',
      'example app',
      'example',
      'https://example.com/a b',
      'https://',
      'mailto:',
      'mailto:an @example.vn',
      'tel:12',
      'an@example.vn/x',
      'an@example',
      'https://example.com@evil.example',
      // What the link row could not open: control characters, too long to keep, no address.
      'a\u0001b@example.vn',
      'example.com/a\u0001b',
      `example.com/${'a'.repeat(4100)}`,
      'mailto:?to=an@example.vn',
      // Dates are digits and separators too.
      '2026-12-01',
      '01.12.2026',
      '12',
    ]) {
      expect(normalizeHref(input)).toBeNull();
    }
  });
});

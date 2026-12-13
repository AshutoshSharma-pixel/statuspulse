const { isPrivateHost, assertSafeUrl } = require('../src/utils/urlSafety');

describe('isPrivateHost', () => {
  it.each([
    'localhost',
    'app.localhost',
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '0.0.0.0',
    '[::1]',
    'fd12:3456::1',
    'printer.local',
    'db.internal',
  ])('treats %s as private', (host) => {
    expect(isPrivateHost(host)).toBe(true);
  });

  it.each(['example.com', '8.8.8.8', '172.32.0.1', '172.15.0.1', 'api.github.com'])(
    'treats %s as public',
    (host) => {
      expect(isPrivateHost(host)).toBe(false);
    }
  );
});

describe('assertSafeUrl', () => {
  it('accepts a normal https URL', () => {
    expect(assertSafeUrl('https://example.com/health')).toBe('https://example.com/health');
  });

  it('rejects non-http protocols', () => {
    expect(() => assertSafeUrl('ftp://example.com')).toThrow(/http/);
    expect(() => assertSafeUrl('file:///etc/passwd')).toThrow(/http/);
  });

  it('rejects garbage and embedded credentials', () => {
    expect(() => assertSafeUrl('not a url')).toThrow(/valid URL/);
    expect(() => assertSafeUrl('https://user:pass@example.com')).toThrow(/credentials/);
  });

  it('rejects private targets unless explicitly allowed', () => {
    expect(() => assertSafeUrl('http://localhost:3000')).toThrow(/Private/);
    expect(assertSafeUrl('http://localhost:3000/', { allowPrivate: true })).toBe('http://localhost:3000/');
  });
});

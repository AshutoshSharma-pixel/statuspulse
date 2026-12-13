const http = require('http');
const config = require('../src/config/env');
const { performCheck } = require('../src/services/checker');

let server;
let base;
let healthy = true;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    switch (req.url) {
      case '/health':
        res.statusCode = healthy ? 200 : 503;
        return res.end('x');
      case '/slow':
        return undefined; // never answers
      case '/moved':
        res.writeHead(301, { Location: '/health' });
        return res.end();
      case '/loop':
        res.writeHead(302, { Location: '/loop' });
        return res.end();
      case '/to-metadata':
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' });
        return res.end();
      case '/to-ftp':
        res.writeHead(302, { Location: 'ftp://example.com/file' });
        return res.end();
      default:
        res.statusCode = 404;
        return res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const monitor = (path, overrides = {}) => ({
  url: base + path,
  method: 'GET',
  expectedStatus: 200,
  timeoutMs: 1500,
  ...overrides,
});

describe('performCheck', () => {
  beforeEach(() => {
    healthy = true;
  });

  it('passes when the status matches', async () => {
    const r = await performCheck(monitor('/health'));
    expect(r).toMatchObject({ ok: true, statusCode: 200 });
    expect(r.responseMs).toEqual(expect.any(Number));
  });

  it('fails with a clear message on the wrong status', async () => {
    healthy = false;
    const r = await performCheck(monitor('/health'));
    expect(r).toMatchObject({ ok: false, statusCode: 503, error: 'Expected status 200 but got 503' });
  });

  it('passes when the user expects a non-200 status', async () => {
    healthy = false;
    expect((await performCheck(monitor('/health', { expectedStatus: 503 }))).ok).toBe(true);
  });

  it('supports HEAD requests', async () => {
    expect((await performCheck(monitor('/health', { method: 'HEAD' }))).ok).toBe(true);
  });

  it('times out instead of hanging', async () => {
    const r = await performCheck(monitor('/slow', { timeoutMs: 800 }));
    expect(r).toMatchObject({ ok: false, error: 'Timed out after 800ms' });
  });

  it('returns a failure (not an exception) for an unknown host', async () => {
    const r = await performCheck(monitor('/', { url: 'http://does-not-exist.invalid/' }));
    expect(r.ok).toBe(false);
    expect(r.error).toEqual(expect.any(String));
  });
});

describe('redirect handling', () => {
  afterEach(() => {
    config.allowPrivateTargets = true;
  });

  it('follows a redirect to the final page', async () => {
    const r = await performCheck(monitor('/moved'));
    expect(r).toMatchObject({ ok: true, statusCode: 200 });
  });

  it('does not follow a redirect when that status is what the user expects', async () => {
    const r = await performCheck(monitor('/moved', { expectedStatus: 301 }));
    expect(r).toMatchObject({ ok: true, statusCode: 301 });
  });

  it('gives up on redirect loops', async () => {
    const r = await performCheck(monitor('/loop'));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Too many redirects/);
  });

  it('refuses redirects to private addresses when private targets are disabled (SSRF)', async () => {
    config.allowPrivateTargets = false;
    const r = await performCheck(monitor('/to-metadata'));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/private address/);
  });

  it('refuses redirects to non-http protocols', async () => {
    const r = await performCheck(monitor('/to-ftp'));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/unsupported protocol/);
  });
});

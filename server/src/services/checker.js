const config = require('../config/env');
const { isPrivateHost } = require('../utils/urlSafety');

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

/**
 * Performs a single HTTP check against a monitor's URL.
 * Never throws: network failures are returned as { ok: false, error }.
 *
 * Redirects are followed manually (not by fetch) so every hop can be checked.
 * Otherwise a public URL could redirect the server to http://169.254.169.254
 * or another internal address and bypass the SSRF check done when the monitor was saved.
 */
async function performCheck(monitor) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), monitor.timeoutMs);
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  const fail = (error, statusCode) => ({ ok: false, statusCode, responseMs: elapsed(), error });

  try {
    let url = monitor.url;
    let res;

    for (let hops = 0; ; hops += 1) {
      res = await fetch(url, {
        method: monitor.method,
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'StatusPulse/1.0 (+uptime monitor)' },
      });

      const location = res.headers.get('location');
      const isRedirect = REDIRECT_STATUSES.has(res.status) && location;
      // If the user expects this exact status (for example 301), do not follow it.
      if (!isRedirect || res.status === monitor.expectedStatus) break;

      // We never need the body, so free the connection right away.
      if (res.body) res.body.cancel().catch(() => {});

      if (hops >= MAX_REDIRECTS) return fail(`Too many redirects (more than ${MAX_REDIRECTS})`, res.status);

      const next = new URL(location, url);
      if (!['http:', 'https:'].includes(next.protocol)) {
        return fail(`Redirected to unsupported protocol ${next.protocol}`, res.status);
      }
      if (!config.allowPrivateTargets && isPrivateHost(next.hostname)) {
        return fail('Redirected to a private address, which is blocked', res.status);
      }
      url = next.toString();
    }

    if (res.body) res.body.cancel().catch(() => {});

    const ok = res.status === monitor.expectedStatus;
    return {
      ok,
      statusCode: res.status,
      responseMs: elapsed(),
      error: ok ? undefined : `Expected status ${monitor.expectedStatus} but got ${res.status}`,
    };
  } catch (err) {
    const error =
      err.name === 'AbortError'
        ? `Timed out after ${monitor.timeoutMs}ms`
        : err.cause?.code || err.cause?.errors?.[0]?.code || err.message || 'Request failed';
    return fail(error);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { performCheck };

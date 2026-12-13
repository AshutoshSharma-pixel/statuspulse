/**
 * Basic SSRF protection for user-supplied monitor URLs.
 *
 * Without this, any user could make the server request internal addresses
 * (e.g. http://169.254.169.254 cloud metadata, http://localhost:27017).
 *
 * Limitation: this checks the hostname literal only. It does not resolve DNS,
 * so a public hostname that resolves to a private IP (DNS rebinding) is not caught.
 */

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;

  // IPv4 literal
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    return false;
  }

  // IPv6 literal
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fc') || host.startsWith('fd')) return true; // unique local
    if (host.startsWith('fe80')) return true; // link-local
    if (host.startsWith('::ffff:')) return true; // IPv4-mapped, treat as private to be safe
  }

  return false;
}

/**
 * Validates and normalizes a monitor URL.
 * @returns {string} normalized URL
 * @throws {Error} with a user-facing message
 */
function assertSafeUrl(value, { allowPrivate = false } = {}) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('Must be a valid URL, for example https://example.com');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http and https URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }
  if (!allowPrivate && isPrivateHost(parsed.hostname)) {
    throw new Error('Private, local and internal addresses are not allowed');
  }
  return parsed.toString();
}

module.exports = { isPrivateHost, assertSafeUrl };

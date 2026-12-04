// Guards against the scanner being pointed at internal/private addresses (SSRF).
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

function v4ToInt(ip) {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (v4ToInt(base) & mask);
    });
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true;
    // IPv4-mapped / translated forms: ::ffff:1.2.3.4, ::ffff:7f00:1, 64:ff9b::7f00:1, ::1.2.3.4
    const dotted = v.match(/^(?:::ffff:|64:ff9b::|::)(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateIp(dotted[1]);
    const hex = v.match(/^(?:::ffff:|64:ff9b::|::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16);
      const lo = parseInt(hex[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    if (v.startsWith('2001:db8') || v.startsWith('ff')) return true; // documentation, multicast
    return false;
  }
  return true;
}

/** Normalizes a user-entered address and returns a URL object, or throws. */
export function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Please enter a web address.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only web addresses (http/https) can be checked.');
  if (u.username || u.password) throw new Error('Web addresses with a username or password cannot be checked.');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('Only standard web ports can be checked.');
  if (!u.hostname.includes('.') || net.isIP(u.hostname)) throw new Error('Please enter a website name, not an IP address.');
  u.hash = '';
  return u;
}

/** Throws if the hostname resolves to a private or reserved address. */
export async function assertPublicHost(hostname, allowPrivate = false) {
  if (allowPrivate) return;
  const addrs = await lookup(hostname, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error(`${hostname} does not point to a public website.`);
  }
}

// ---- per-request guard used by the browser and the PDF fetcher ----
const hostCache = new Map(); // hostname -> Promise<boolean public>

/**
 * True only for http(s) URLs on standard ports whose host resolves exclusively to
 * public addresses. Every request the scanner makes goes through this, including
 * redirects and things a scanned page's own scripts try to load.
 */
export async function isAllowedUrl(href, allowPrivate = false) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return false;
  }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return true; // inline content, no network
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (allowPrivate) return true;
  if (u.username || u.password) return false;
  if (u.port && !['80', '443'].includes(u.port)) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return !isPrivateIp(host);
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) return false;
  if (!hostCache.has(host)) {
    hostCache.set(host, lookup(host, { all: true })
      .then((addrs) => addrs.length > 0 && !addrs.some((a) => isPrivateIp(a.address)))
      .catch(() => false));
  }
  return hostCache.get(host);
}

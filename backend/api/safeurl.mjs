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
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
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

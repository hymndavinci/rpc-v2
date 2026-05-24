/**
 * URL guard for Worker fetch/download jobs.
 * Blocks SSRF-style requests to localhost, private LAN, link-local, and metadata IPs.
 * Set WORKER_ALLOW_PRIVATE_URLS=true only if the worker is never exposed publicly.
 */
const dns = require('dns').promises;
const net = require('net');

function truthy(value) {
    return /^(1|true|yes|on)$/i.test(String(value || ''));
}

function allowPrivateUrls() {
    return truthy(process.env.WORKER_ALLOW_PRIVATE_URLS);
}

function parseHttpUrl(input, label = 'url') {
    if (!input || typeof input !== 'string') throw new Error(`${label} wajib diisi`);
    let u;
    try { u = new URL(input); } catch { throw new Error(`${label} bukan URL valid`); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`${label} harus http/https`);
    if (!u.hostname) throw new Error(`${label} host kosong`);
    return u;
}

function cleanHost(hostname) {
    return String(hostname || '')
        .trim()
        .replace(/^\[|\]$/g, '')
        .replace(/%25.*$/i, '')
        .replace(/%.*$/i, '')
        .toLowerCase();
}

function ipv4ToInt(ip) {
    const parts = String(ip || '').split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inRange(ipInt, base, bits) {
    const baseInt = ipv4ToInt(base);
    if (ipInt == null || baseInt == null) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (ipInt & mask) === (baseInt & mask);
}

function isPrivateIpv4(ip) {
    const n = ipv4ToInt(ip);
    return n == null ||
        inRange(n, '0.0.0.0', 8) ||
        inRange(n, '10.0.0.0', 8) ||
        inRange(n, '127.0.0.0', 8) ||
        inRange(n, '169.254.0.0', 16) ||
        inRange(n, '172.16.0.0', 12) ||
        inRange(n, '192.168.0.0', 16) ||
        inRange(n, '100.64.0.0', 10) ||
        inRange(n, '192.0.0.0', 24) ||
        inRange(n, '192.0.2.0', 24) ||
        inRange(n, '198.18.0.0', 15) ||
        inRange(n, '198.51.100.0', 24) ||
        inRange(n, '203.0.113.0', 24) ||
        inRange(n, '224.0.0.0', 4) ||
        inRange(n, '240.0.0.0', 4);
}

function normalizeIpv4MappedIpv6(value) {
    const v = cleanHost(value);
    const dotted = v.match(/(?:^|:)ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
    if (dotted && net.isIP(dotted[1]) === 4) return dotted[1];

    const hexPair = v.match(/(?:^|:)ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexPair) {
        const hi = parseInt(hexPair[1], 16);
        const lo = parseInt(hexPair[2], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
            return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
        }
    }

    const compact = v.match(/(?:^|:)ffff:([0-9a-f]{8})$/i);
    if (compact) {
        const bytes = compact[1].match(/../g).map(x => parseInt(x, 16));
        return bytes.join('.');
    }

    return null;
}

function expandIpv6(ip) {
    const v = cleanHost(ip);
    if (!v || v.includes('.')) return null;
    if ((v.match(/::/g) || []).length > 1) return null;

    const hasCompress = v.includes('::');
    const [leftRaw, rightRaw = ''] = v.split('::');
    const left = leftRaw ? leftRaw.split(':') : [];
    const right = rightRaw ? rightRaw.split(':') : [];
    const parts = [...left, ...right];
    if (parts.some(p => !/^[0-9a-f]{1,4}$/i.test(p))) return null;

    const zeroCount = hasCompress ? 8 - parts.length : 0;
    if ((hasCompress && zeroCount < 0) || (!hasCompress && parts.length !== 8)) return null;

    return [
        ...left.map(p => parseInt(p, 16)),
        ...Array(zeroCount).fill(0),
        ...right.map(p => parseInt(p, 16)),
    ];
}

function isPrivateIpv6(ip) {
    const host = cleanHost(ip);
    const mapped = normalizeIpv4MappedIpv6(host);
    if (mapped) return isPrivateIpv4(mapped);

    const parts = expandIpv6(host);
    if (!parts) return true;

    const allZero = parts.every(p => p === 0);
    const loopback = parts.slice(0, 7).every(p => p === 0) && parts[7] === 1;
    const first = parts[0];

    return allZero || loopback ||
        (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
        (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
        (first & 0xff00) === 0xff00 || // ff00::/8 multicast
        (parts[0] === 0x2001 && parts[1] === 0x0db8); // documentation
}

function isBlockedHostLiteral(hostname) {
    const host = cleanHost(hostname);
    if (!host) return true;
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
    if (host === 'metadata.google.internal') return true;

    const mapped = normalizeIpv4MappedIpv6(host);
    if (mapped) return isPrivateIpv4(mapped);

    const family = net.isIP(host);
    if (family === 4) return isPrivateIpv4(host);
    if (family === 6) return isPrivateIpv6(host);
    return false;
}

function isSafeHttpUrlSync(input) {
    if (allowPrivateUrls()) {
        try { parseHttpUrl(input); return true; } catch { return false; }
    }
    try {
        const u = parseHttpUrl(input);
        return !isBlockedHostLiteral(u.hostname);
    } catch {
        return false;
    }
}

async function assertPublicHttpUrl(input, label = 'url') {
    const u = parseHttpUrl(input, label);
    if (allowPrivateUrls()) return u.toString();

    if (isBlockedHostLiteral(u.hostname)) {
        throw new Error(`${label} mengarah ke host private/local yang diblokir`);
    }

    let addrs;
    try {
        addrs = await dns.lookup(u.hostname, { all: true, verbatim: true });
    } catch (err) {
        throw new Error(`${label} gagal resolve DNS: ${err.message}`);
    }

    if (!Array.isArray(addrs) || addrs.length === 0) throw new Error(`${label} DNS kosong`);
    for (const item of addrs) {
        const addr = item.address;
        if ((item.family === 4 && isPrivateIpv4(addr)) || (item.family === 6 && isPrivateIpv6(addr))) {
            throw new Error(`${label} resolve ke IP private/local yang diblokir`);
        }
    }
    return u.toString();
}

async function assertPublicHostname(hostname, label = 'host') {
    const host = cleanHost(hostname);
    if (!host) throw new Error(`${label} kosong`);
    if (allowPrivateUrls()) return host;

    if (isBlockedHostLiteral(host)) {
        throw new Error(`${label} mengarah ke host private/local yang diblokir`);
    }

    let addrs;
    try {
        addrs = await dns.lookup(host, { all: true, verbatim: true });
    } catch (err) {
        throw new Error(`${label} gagal resolve DNS: ${err.message}`);
    }

    if (!Array.isArray(addrs) || addrs.length === 0) throw new Error(`${label} DNS kosong`);
    for (const item of addrs) {
        const addr = item.address;
        if ((item.family === 4 && isPrivateIpv4(addr)) || (item.family === 6 && isPrivateIpv6(addr))) {
            throw new Error(`${label} resolve ke IP private/local yang diblokir`);
        }
    }
    return host;
}

module.exports = {
    assertPublicHttpUrl,
    assertPublicHostname,
    isSafeHttpUrlSync,
    isBlockedHostLiteral,
};

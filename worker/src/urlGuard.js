/**
 * URL guard for Worker fetch/download jobs.
 * Blocks SSRF-style requests to localhost, private LAN, link-local, and metadata IPs.
 * Set WORKER_ALLOW_PRIVATE_URLS=true only if the worker is never exposed publicly.
 */
const dnsCore = require('dns');
const dns = dnsCore.promises;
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

function expandIpv6(ip) {
    let v = cleanHost(ip);
    if (!v) return null;

    // Support embedded IPv4 dotted-quad suffix (e.g. ::ffff:127.0.0.1, ::127.0.0.1, 64:ff9b::127.0.0.1)
    if (v.includes('.')) {
        const lastColon = v.lastIndexOf(':');
        if (lastColon === -1) return null;
        const ipv4Part = v.slice(lastColon + 1);
        if (net.isIP(ipv4Part) !== 4) return null;
        const octets = ipv4Part.split('.').map(Number);
        const hi = ((octets[0] << 8) | octets[1]).toString(16);
        const lo = ((octets[2] << 8) | octets[3]).toString(16);
        v = `${v.slice(0, lastColon + 1)}${hi}:${lo}`;
    }

    if ((v.match(/::/g) || []).length > 1) return null;

    const hasCompress = v.includes('::');
    const [leftRaw, rightRaw = ''] = v.split('::');
    const left = leftRaw ? leftRaw.split(':') : [];
    const right = rightRaw ? rightRaw.split(':') : [];
    const parts = [...left, ...right];
    if (parts.some(p => !/^[0-9a-f]{1,4}$/i.test(p))) return null;

    const zeroCount = hasCompress ? 8 - parts.length : 0;
    if ((hasCompress && zeroCount < 1) || (!hasCompress && parts.length !== 8)) return null;

    return [
        ...left.map(p => parseInt(p, 16)),
        ...Array(zeroCount).fill(0),
        ...right.map(p => parseInt(p, 16)),
    ];
}

function normalizeIpv4MappedIpv6(value) {
    const v = cleanHost(value);
    if (!v) return null;

    // Handle non-standard compact 8-hex-digit tail if present
    const compact = v.match(/^(.*):([0-9a-f]{8})$/i);
    const candidate = compact
        ? `${compact[1]}:${compact[2].slice(0, 4)}:${compact[2].slice(4)}`
        : v;

    const parts = expandIpv6(candidate);
    if (!parts) return null;

    // RFC 4291 IPv4-mapped IPv6 strictly requires 80 leading zero bits (5 groups) before 0xffff
    const has80LeadingZeroBits =
        parts[0] === 0 &&
        parts[1] === 0 &&
        parts[2] === 0 &&
        parts[3] === 0 &&
        parts[4] === 0;
    if (!has80LeadingZeroBits || parts[5] !== 0xffff) return null;

    const hi = parts[6];
    const lo = parts[7];
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function isPrivateIpv6(ip) {
    const host = cleanHost(ip);
    const mapped = normalizeIpv4MappedIpv6(host);
    if (mapped) return isPrivateIpv4(mapped);

    const parts = expandIpv6(host);
    if (!parts) return true;

    const first = parts[0];
    const isIpv4Compatible =
        parts[0] === 0 && parts[1] === 0 && parts[2] === 0 &&
        parts[3] === 0 && parts[4] === 0 && parts[5] === 0; // ::/96 (includes :: and ::1)
    const isIpv4Translated =
        parts[0] === 0 && parts[1] === 0 && parts[2] === 0 &&
        parts[3] === 0 && parts[4] === 0xffff && parts[5] === 0; // ::ffff:0:0/96
    const isNat64WellKnown =
        parts[0] === 0x0064 && parts[1] === 0xff9b &&
        parts[2] === 0 && parts[3] === 0 && parts[4] === 0 && parts[5] === 0; // 64:ff9b::/96
    const isNat64Local =
        parts[0] === 0x0064 && parts[1] === 0xff9b && parts[2] === 0x0001; // 64:ff9b:1::/48
    const is6to4 = first === 0x2002; // 2002::/16
    const isTeredo = parts[0] === 0x2001 && parts[1] === 0x0000; // 2001::/32
    const isSiteLocal = (first & 0xffc0) === 0xfec0; // fec0::/10 deprecated site-local
    const isDiscard =
        parts[0] === 0x0100 && parts[1] === 0 && parts[2] === 0 && parts[3] === 0; // 100::/64

    return isIpv4Compatible ||
        isIpv4Translated ||
        isNat64WellKnown ||
        isNat64Local ||
        is6to4 ||
        isTeredo ||
        isSiteLocal ||
        isDiscard ||
        (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
        (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
        (first & 0xff00) === 0xff00 || // ff00::/8 multicast
        (parts[0] === 0x2001 && parts[1] === 0x0db8); // 2001:db8::/32 documentation
}

function isPrivateIp(address, family) {
    const fam = family || net.isIP(address);
    if (fam === 4) return isPrivateIpv4(address);
    if (fam === 6) return isPrivateIpv6(address);
    return true;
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

/**
 * Custom DNS lookup compatible with Node net/http/https/axios/undici `lookup` option.
 * Validates resolved IP(s) at socket connect time to defeat DNS rebinding (TOCTOU).
 */
function safeDnsLookup(hostname, options, callback) {
    let opts = options;
    let cb = callback;
    if (typeof opts === 'function') {
        cb = opts;
        opts = {};
    } else if (typeof opts === 'number') {
        opts = { family: opts };
    } else if (!opts || typeof opts !== 'object') {
        opts = {};
    }

    if (allowPrivateUrls()) {
        return dnsCore.lookup(hostname, opts, cb);
    }

    const host = cleanHost(hostname);
    if (!host || isBlockedHostLiteral(host)) {
        const err = new Error(`Host private/local diblokir: ${hostname}`);
        err.code = 'EACCES';
        return process.nextTick(() => cb(err));
    }

    const lookupOpts = {
        ...opts,
        all: true,
        verbatim: opts.verbatim !== undefined ? opts.verbatim : true,
    };

    dnsCore.lookup(hostname, lookupOpts, (err, addresses) => {
        if (err) return cb(err);
        if (!Array.isArray(addresses) || addresses.length === 0) {
            const emptyErr = new Error(`DNS kosong untuk ${hostname}`);
            emptyErr.code = 'ENOTFOUND';
            return cb(emptyErr);
        }
        for (const item of addresses) {
            if (isPrivateIp(item.address, item.family)) {
                const blockedErr = new Error(`Host ${hostname} resolve ke IP private/local yang diblokir`);
                blockedErr.code = 'EACCES';
                return cb(blockedErr);
            }
        }
        if (opts.all) {
            return cb(null, addresses);
        }
        return cb(null, addresses[0].address, addresses[0].family);
    });
}

function createPinnedLookup(pinned = null) {
    if (!pinned) return safeDnsLookup;
    const entries = Array.isArray(pinned) ? pinned : [pinned];
    return function pinnedLookup(hostname, options, callback) {
        let opts = options;
        let cb = callback;
        if (typeof opts === 'function') {
            cb = opts;
            opts = {};
        } else if (typeof opts === 'number') {
            opts = { family: opts };
        } else if (!opts || typeof opts !== 'object') {
            opts = {};
        }

        if (allowPrivateUrls()) {
            return dnsCore.lookup(hostname, opts, cb);
        }

        const matching = entries.filter((item) => {
            if (!item || !item.address) return false;
            if (opts.family && opts.family !== 0 && item.family !== opts.family) return false;
            return !isPrivateIp(item.address, item.family);
        });

        if (matching.length === 0) {
            return safeDnsLookup(hostname, opts, cb);
        }

        if (opts.all) {
            return process.nextTick(() => cb(null, matching));
        }
        return process.nextTick(() => cb(null, matching[0].address, matching[0].family));
    };
}

module.exports = {
    assertPublicHttpUrl,
    assertPublicHostname,
    isSafeHttpUrlSync,
    isBlockedHostLiteral,
    isPrivateIpv4,
    isPrivateIpv6,
    safeDnsLookup,
    createPinnedLookup,
};

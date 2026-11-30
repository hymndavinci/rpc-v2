// Dipindah verbatim dari commands/aiManager.js (#26c).
const fs = require('fs');
const os = require('os');

// Initialize API — endpoint dipilih otomatis dari daftar kandidat karena
// beberapa environment (mis. Pterodactyl/Docker) tidak bisa menjangkau
// domain publik node-nya sendiri (NAT hairpin). Urutan coba:
//   1. AI_BASE_URL persis seperti di .env
//   2. host sama tapi via Docker bridge gateway (172.17.0.1)
//   3. localhost
const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';

// Kumpulkan host kandidat berdasarkan jaringan container yang sebenarnya:
// - default gateway dari /proc/net/route (Linux/Docker)
// - gateway subnet tiap network interface (x.x.x.1)
// - fallback umum Docker bridge
function discoverCandidateHosts() {
    const hosts = new Set();

    // Default gateway dari routing table
    try {
        const lines = fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1);
        for (const line of lines) {
            const parts = line.trim().split(/\s+/);
            if (parts.length < 3 || parts[1] !== '00000000') continue;
            const h = parts[2];
            hosts.add([6, 4, 2, 0].map(i => parseInt(h.slice(i, i + 2), 16)).join('.'));
        }
    } catch (_) {}

    // Gateway subnet dari setiap interface (mis. container 172.18.0.5 -> 172.18.0.1)
    for (const list of Object.values(os.networkInterfaces())) {
        for (const ni of list || []) {
            if (ni.family === 'IPv4' && !ni.internal) {
                hosts.add(ni.address.replace(/\.\d+$/, '.1'));
            }
        }
    }

    hosts.add('172.17.0.1');
    hosts.add('172.18.0.1');
    hosts.add('127.0.0.1');
    return [...hosts];
}

function candidateBaseURLs() {
    const raw = String(process.env.AI_BASE_URL || '').replace(/\/+$/, '');
    if (!raw) return [DEFAULT_BASE_URL];
    const list = [raw];
    try {
        const u = new URL(raw);
        if (u.protocol === 'http:') {
            const portPart = u.port ? `:${u.port}` : '';
            for (const host of discoverCandidateHosts()) {
                const alt = `${u.protocol}//${host}${portPart}${u.pathname}`.replace(/\/+$/, '');
                if (!list.includes(alt)) list.push(alt);
            }
        }
    } catch (_) {}
    return list;
}

module.exports = { DEFAULT_BASE_URL, discoverCandidateHosts, candidateBaseURLs };

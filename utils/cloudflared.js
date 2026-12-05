const fs = require('fs');
const path = require('path');
const https = require('https');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BIN_DIR = path.join(ROOT, 'bin');
const RUNTIME_DIR = path.join(ROOT, '.runtime');
const PID_FILE = path.join(RUNTIME_DIR, 'cloudflared.pid');

let child = null;
let bridgeServer = null;
let restartTimer = null;
let stopping = false;
let started = false;
let restartDelayMs = 5000;

function log(msg) {
    console.log(`[cloudflared] ${msg}`);
}

function warn(msg) {
    console.warn(`[cloudflared] ${msg}`);
}

function getDownloadSpec() {
    const platform = process.platform;
    const arch = process.arch;
    if (platform === 'linux') {
        const map = {
            x64: 'cloudflared-linux-amd64',
            arm64: 'cloudflared-linux-arm64',
            arm: 'cloudflared-linux-arm',
            ia32: 'cloudflared-linux-386',
        };
        const asset = map[arch];
        if (!asset) return null;
        return {
            filename: 'cloudflared',
            url: `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`,
        };
    }
    if (platform === 'win32') {
        const asset = arch === 'x64' ? 'cloudflared-windows-amd64.exe' : 'cloudflared-windows-386.exe';
        return {
            filename: 'cloudflared.exe',
            url: `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`,
        };
    }
    return null;
}

function hasSystemCloudflared() {
    try {
        const res = spawnSync('cloudflared', ['--version'], { stdio: 'ignore', timeout: 3000 });
        return res.status === 0;
    } catch {
        return false;
    }
}

function downloadFile(url, destPath, redirectsLeft = 6) {
    return new Promise((resolve, reject) => {
        const req = https.get(
            url,
            { headers: { 'User-Agent': 'bunny-cloudflared-bootstrap/1.0' } },
            (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                    res.resume();
                    if (redirectsLeft <= 0) {
                        return reject(new Error('Too many redirects downloading cloudflared'));
                    }
                    const nextUrl = new URL(res.headers.location, url).toString();
                    return downloadFile(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
                }
                if (res.statusCode !== 200) {
                    res.resume();
                    return reject(new Error(`HTTP ${res.statusCode} downloading cloudflared`));
                }
                const tmpPath = `${destPath}.tmp-${process.pid}`;
                const out = fs.createWriteStream(tmpPath, { mode: 0o755 });
                res.pipe(out);
                out.on('finish', () => {
                    out.close(() => {
                        try {
                            const st = fs.statSync(tmpPath);
                            if (st.size < 1024 * 1024) {
                                fs.unlinkSync(tmpPath);
                                return reject(new Error(`Downloaded binary too small (${st.size} bytes)`));
                            }
                            if (process.platform !== 'win32') {
                                fs.chmodSync(tmpPath, 0o755);
                            }
                            fs.renameSync(tmpPath, destPath);
                            resolve(destPath);
                        } catch (err) {
                            try { fs.unlinkSync(tmpPath); } catch {}
                            reject(err);
                        }
                    });
                });
                out.on('error', (err) => {
                    try { fs.unlinkSync(tmpPath); } catch {}
                    reject(err);
                });
            }
        );
        req.on('error', reject);
        req.setTimeout(60000, () => {
            req.destroy(new Error('Timed out downloading cloudflared'));
        });
    });
}

async function ensureBinary() {
    if (hasSystemCloudflared()) {
        return 'cloudflared';
    }
    const spec = getDownloadSpec();
    if (!spec) {
        throw new Error(`Unsupported platform/arch for auto-download: ${process.platform}/${process.arch}`);
    }
    const binPath = path.join(BIN_DIR, spec.filename);
    if (fs.existsSync(binPath)) {
        try {
            const st = fs.statSync(binPath);
            if (st.size >= 1024 * 1024) {
                if (process.platform !== 'win32') {
                    try { fs.chmodSync(binPath, 0o755); } catch {}
                }
                return binPath;
            }
        } catch {}
    }
    fs.mkdirSync(BIN_DIR, { recursive: true });
    log(`Binary tidak ditemukan — mengunduh ${spec.url} ...`);
    await downloadFile(spec.url, binPath);
    log(`Binary siap di ${binPath}`);
    return binPath;
}

function killStalePid() {
    try {
        if (!fs.existsSync(PID_FILE)) return;
        const pid = Number.parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
            try { process.kill(pid, 'SIGTERM'); } catch {}
        }
    } catch {}
}

function writePid(pid) {
    try {
        fs.mkdirSync(RUNTIME_DIR, { recursive: true });
        fs.writeFileSync(PID_FILE, String(pid));
    } catch {}
}

function clearPid() {
    try {
        if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE);
    } catch {}
}

function sanitizeLine(line, token) {
    if (!token) return line;
    return line.split(token).join('<REDACTED>');
}

function attachLogs(stream, token) {
    if (!stream) return;
    let buf = '';
    stream.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
            const line = sanitizeLine(buf.slice(0, idx).trim(), token);
            buf = buf.slice(idx + 1);
            if (!line) continue;
            if (
                /Registered tunnel connection|Updated to new configuration|Starting tunnel|ERR |WRN /i.test(line)
            ) {
                log(line);
            }
        }
    });
}

function spawnTunnel(binPath, token) {
    if (stopping) return;
    const protocol = (process.env.CLOUDFLARED_PROTOCOL || 'http2').trim() || 'http2';
    const args = ['tunnel', '--no-autoupdate', '--protocol', protocol, 'run'];

    killStalePid();
    log(`Menjalankan tunnel (protocol=${protocol})...`);

    const proc = spawn(binPath, args, {
        cwd: ROOT,
        env: { ...process.env, TUNNEL_TOKEN: token },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = proc;
    if (proc.pid) writePid(proc.pid);

    attachLogs(proc.stdout, token);
    attachLogs(proc.stderr, token);

    const startedAt = Date.now();
    proc.on('error', (err) => {
        warn(`Gagal spawn cloudflared: ${err.message}`);
    });

    proc.on('exit', (code, signal) => {
        if (child === proc) child = null;
        clearPid();
        if (stopping) return;
        const ranMs = Date.now() - startedAt;
        if (ranMs > 30000) restartDelayMs = 5000;
        warn(`Tunnel berhenti (code=${code}, signal=${signal}). Restart dalam ${Math.round(restartDelayMs / 1000)}s...`);
        restartTimer = setTimeout(() => {
            restartTimer = null;
            spawnTunnel(binPath, token);
        }, restartDelayMs);
        if (typeof restartTimer.unref === 'function') restartTimer.unref();
        restartDelayMs = Math.min(restartDelayMs * 2, 30000);
    });
}

function parsePort(value, fallback) {
    const num = Number.parseInt(String(value ?? '').trim(), 10);
    return Number.isInteger(num) && num > 0 && num < 65536 ? num : fallback;
}

function stopLoopbackBridge() {
    if (!bridgeServer) return;
    const srv = bridgeServer;
    bridgeServer = null;
    try {
        srv.close();
    } catch {}
}

/**
 * Jika server/hosting memaksa dashboard berjalan di port lain (mis. Pterodactyl
 * menyuntikkan PORT=21151) sementara Cloudflare Zero Trust Public Hostname
 * tetap mengarah ke 127.0.0.1:2105, buka loopback TCP bridge otomatis agar
 * tunnel langsung tersambung tanpa perlu ubah konfigurasi Cloudflare.
 */
function ensureLoopbackBridge(appPort) {
    stopLoopbackBridge();
    const targetPort = parsePort(process.env.CLOUDFLARED_TARGET_PORT, 2105);
    const listenPort = parsePort(appPort, parsePort(process.env.PORT, 2105));
    if (listenPort === targetPort) return;

    const srv = net.createServer((clientSock) => {
        const upstream = net.connect({ host: '127.0.0.1', port: listenPort });
        const cleanup = () => {
            try { clientSock.destroy(); } catch {}
            try { upstream.destroy(); } catch {}
        };
        clientSock.on('error', cleanup);
        upstream.on('error', cleanup);
        clientSock.on('close', () => {
            try { upstream.destroy(); } catch {}
        });
        upstream.on('close', () => {
            try { clientSock.destroy(); } catch {}
        });
        clientSock.pipe(upstream);
        upstream.pipe(clientSock);
    });

    srv.on('error', (err) => {
        if (bridgeServer === srv) bridgeServer = null;
        if (err && err.code === 'EADDRINUSE') {
            warn(`Port bridge 127.0.0.1:${targetPort} sudah dipakai proses lain — melewati loopback bridge.`);
        } else {
            warn(`Loopback bridge error (${targetPort} -> ${listenPort}): ${err?.message || err}`);
        }
    });

    srv.listen(targetPort, '127.0.0.1', () => {
        log(`Auto port-bridge aktif: 127.0.0.1:${targetPort} -> 127.0.0.1:${listenPort}`);
    });
    if (typeof srv.unref === 'function') srv.unref();
    bridgeServer = srv;
}

async function startCloudflared(options = {}) {
    const token = String(process.env.CLOUDFLARED_TOKEN || '').trim();
    if (!token) return;
    if (started) return;
    started = true;
    stopping = false;

    try {
        ensureLoopbackBridge(options.port);
        const binPath = await ensureBinary();
        if (stopping) {
            stopLoopbackBridge();
            return;
        }
        spawnTunnel(binPath, token);
    } catch (err) {
        started = false;
        stopLoopbackBridge();
        warn(`Gagal menyiapkan cloudflared: ${err.message}`);
    }
}

function stopCloudflared() {
    stopping = true;
    stopLoopbackBridge();
    if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
    }
    if (child) {
        const proc = child;
        child = null;
        try { proc.kill('SIGTERM'); } catch {}
    }
    clearPid();
}

module.exports = { startCloudflared, stopCloudflared, ensureLoopbackBridge, stopLoopbackBridge };

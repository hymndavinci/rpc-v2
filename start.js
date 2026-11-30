#!/usr/bin/env node
/**
 * Pterodactyl Startup Script
 * - Installs backend + frontend dependencies if needed
 * - Builds React SPA if web/dist missing
 * - Starts Lavalink in background (if java available)
 * - Starts the bot
 */

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

const ROOT = __dirname;
const WEB = path.join(ROOT, 'web');
const RUNTIME_DIR = path.join(ROOT, '.runtime');
const LAVALINK_PID_FILE = path.join(RUNTIME_DIR, 'lavalink.pid');

function log(msg) {
  console.log(`[startup] ${msg}`);
}

function run(cmd, opts) {
  log(`Running: ${cmd}`);
  execSync(cmd, { cwd: ROOT, stdio: 'inherit', ...opts });
}

// 1. Install backend dependencies (juga cek package baru bila node_modules lama sudah ada)
const needsBackendInstall = !fs.existsSync(path.join(ROOT, 'node_modules'))
  || !fs.existsSync(path.join(ROOT, 'node_modules', '@dank074', 'discord-video-stream'));

if (needsBackendInstall) {
  log('Installing backend dependencies...');
  try {
    run('npm install --omit=dev');
    log('Backend dependencies installed.');
  } catch (e) {
    console.error('[startup] Backend npm install failed:', e.message);
    process.exit(1);
  }
}

// 1b. Pastikan prebuild native untuk Stream Badge (node_datachannel & ffmpeg-static) terpasang
//     meski npm di Pterodactyl memblokir install script (--ignore-scripts / allowScripts).
async function ensureStreamNativePrebuilds() {
  try {
    const { ensureNativeStreamingDeps } = require('./streaming/manager');
    await ensureNativeStreamingDeps((msg) => log(`[stream-native] ${msg}`));
  } catch (e) {
    log(`Warning: stream native prebuild check skipped/failed: ${e.message}`);
  }
}

// 2. Install frontend dependencies + build SPA only if web/dist/index.html missing
if (fs.existsSync(WEB)) {
  if (!fs.existsSync(path.join(WEB, 'dist', 'index.html'))) {
    if (!fs.existsSync(path.join(WEB, 'node_modules'))) {
      log('Installing frontend dependencies...');
      try {
        run('npm install', { cwd: WEB });
        log('Frontend dependencies installed.');
      } catch (e) {
        console.error('[startup] Frontend npm install failed:', e.message);
        process.exit(1);
      }
    }

    log('Building React SPA...');
    try {
      run('npm run build', { cwd: WEB });
      log('SPA built successfully.');
    } catch (e) {
      console.error('[startup] SPA build failed:', e.message);
      process.exit(1);
    }
  } else {
    log('SPA dist already exists, skipping build.');
  }
}

// 3. Start Lavalink if java + lavalink/ exists
const lavalinkDir = path.join(ROOT, 'lavalink');

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function readLavalinkPid() {
  try {
    const raw = fs.readFileSync(LAVALINK_PID_FILE, 'utf8').trim();
    const pid = Number.parseInt(raw, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch (_) {
    return null;
  }
}

// ─── Supervisi Lavalink (#30) ────────────────────────────────────────────────
// Sebelumnya Lavalink di-spawn detached + unref tanpa PID/health-check: bila
// Java crash tidak ada yang restart, dan bila bot restart, Lavalink lama
// tetap hidup sebagai orphan sehingga instance baru gagal bind port.
// Sekarang: (1) PID dicatat ke .runtime/lavalink.pid; (2) sebelum spawn, cek
// apakah port sudah merespons — bila ya, pakai instance lama (tidak spawn
// ganda). Restart otomatis bila Java crash TIDAK dilakukan di sini: start.js
// adalah one-shot startup, bukan supervisor — restart ditangani panel
// Pterodactyl / watchdog boot.js (BOOT_WATCHDOG=1).
function lavalinkPort() {
  const fromEnv = Number.parseInt(process.env.LAVALINK_PORT || '', 10);
  if (Number.isInteger(fromEnv) && fromEnv > 0 && fromEnv < 65536) return fromEnv;
  // Baca server.port dari lavalink/application.yml (format sederhana).
  try {
    const yml = path.join(lavalinkDir, 'application.yml');
    if (fs.existsSync(yml)) {
      const text = fs.readFileSync(yml, 'utf8');
      const m = text.match(/^server:\s*\n(?:[ \t]+.*\n)*?[ \t]*port:\s*(\d+)/m)
        || text.match(/^\s*port:\s*(\d+)\s*$/m);
      const port = m ? Number.parseInt(m[1], 10) : NaN;
      if (Number.isInteger(port) && port > 0 && port < 65536) return port;
    }
  } catch (_) {}
  return 2333; // default Lavalink
}

function isPortResponding(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const done = (ok) => { try { socket.destroy(); } catch (_) {} resolve(ok); };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, '127.0.0.1');
  });
}

function recordLavalinkPid(pid) {
  try {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    fs.writeFileSync(LAVALINK_PID_FILE, String(pid));
  } catch (e) {
    log(`Warning: could not write Lavalink PID file: ${e.message}`);
  }
}

async function startLavalinkIfNeeded() {
  if (!fs.existsSync(lavalinkDir)) {
    log('No lavalink/ directory, skipping.');
    return;
  }
  const jarFile = fs.readdirSync(lavalinkDir).find(f => f.endsWith('.jar'));
  if (!jarFile) {
    log('No Lavalink jar found, skipping.');
    return;
  }

  let hasJava = false;
  try {
    execSync('java -version', { stdio: 'ignore' });
    hasJava = true;
  } catch (_) {
    hasJava = false;
  }
  if (!hasJava) {
    log('Java not found, skipping Lavalink.');
    return;
  }

  const existingPid = readLavalinkPid();
  if (existingPid && isPidAlive(existingPid)) {
    log(`Lavalink process already alive (PID ${existingPid} from .runtime/lavalink.pid) — reusing existing instance, not spawning a new one.`);
    return;
  }

  const port = lavalinkPort();
  if (await isPortResponding(port)) {
    log(`Lavalink port ${port} already responding — reusing existing instance, not spawning a new one.`);
    return;
  }

  log('Starting Lavalink...');
  const lav = spawn('java', ['-Djava.net.preferIPv4Stack=true', '-jar', jarFile], {
    cwd: lavalinkDir,
    stdio: 'ignore',
    detached: true,
  });
  lav.on('error', (err) => {
    log(`Warning: Lavalink spawn error: ${err.message}`);
  });
  lav.unref();
  if (lav.pid) recordLavalinkPid(lav.pid);
  log(`Lavalink started (PID ${lav.pid}, port ${port}, pidfile .runtime/lavalink.pid)`);
}

Promise.resolve()
  .then(() => ensureStreamNativePrebuilds())
  .then(() => startLavalinkIfNeeded())
  .then(() => {
    // 4. Start the bot
    log('Starting bot...');
    try {
      require('./index.js');
    } catch (e) {
      console.error('[startup] Bot failed to start:', e.message);
      process.exit(1);
    }
  })
  .catch((e) => {
    console.error('[startup] Startup sequence failed:', e.message);
    process.exit(1);
  });

#!/usr/bin/env node
/**
 * Pterodactyl Startup Script
 * - Installs backend + frontend dependencies if needed
 * - Builds React SPA if web/dist missing
 * - Starts Lavalink in background (if java available)
 * - Starts the bot
 *
 * Resource mode (SLIM_MODE) defaults by entrypoint (all respect explicit env / .env overrides):
 * - `node start.js` / `node index.js` -> default SLIM_MODE=1 (low-RAM/storage mode; set SLIM_MODE=0 in .env for full)
 * - `node boot.js`                    -> default SLIM_MODE=0 (full resource: Chromium + embedded worker; set SLIM_MODE=1 in .env for slim)
 */

const { execSync, spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

const ROOT = __dirname;
const WEB = path.join(ROOT, 'web');
const RUNTIME_DIR = path.join(ROOT, '.runtime');
const LAVALINK_PID_FILE = path.join(RUNTIME_DIR, 'lavalink.pid');
let spawnedLavalink = null;

function log(msg) {
  console.log(`[startup] ${msg}`);
}

function run(cmd, opts) {
  log(`Running: ${cmd}`);
  execSync(cmd, { cwd: ROOT, stdio: 'inherit', ...opts });
}

function ensureDependenciesAndSpa() {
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

  // Load .env after backend deps exist so LAVALINK_PORT / SLIM_MODE overrides are visible
  // without ever clobbering existing environment variables.
  try { require('dotenv').config(); } catch {}

  // 2. Install frontend dependencies + build SPA if web/dist/index.html missing or outdated
  if (fs.existsSync(WEB)) {
    const distIndex = path.join(WEB, 'dist', 'index.html');
    const distMtime = fs.existsSync(distIndex) ? latestMtimeMs(distIndex) : 0;
    const srcMtime = Math.max(
      latestMtimeMs(path.join(WEB, 'src')),
      latestMtimeMs(path.join(WEB, 'package.json')),
      latestMtimeMs(path.join(WEB, 'index.html'))
    );
    const needsSpaBuild = !distMtime || srcMtime > distMtime;

    if (needsSpaBuild) {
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

      log(distMtime ? 'Frontend sources updated — rebuilding React SPA...' : 'Building React SPA...');
      try {
        run('npm run build', { cwd: WEB });
        log('SPA built successfully.');
      } catch (e) {
        console.error('[startup] SPA build failed:', e.message);
        process.exit(1);
      }
    } else {
      log('SPA dist is up to date, skipping build.');
    }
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

function latestMtimeMs(targetPath) {
  try {
    const st = fs.statSync(targetPath);
    if (st.isFile()) return st.mtimeMs;
    if (!st.isDirectory()) return 0;
    let max = st.mtimeMs;
    for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
      const full = path.join(targetPath, entry.name);
      if (entry.isDirectory()) {
        max = Math.max(max, latestMtimeMs(full));
      } else if (entry.isFile()) {
        try {
          max = Math.max(max, fs.statSync(full).mtimeMs);
        } catch {}
      }
    }
    return max;
  } catch {
    return 0;
  }
}

// 3. Start Lavalink if java + lavalink/ exists
const lavalinkDir = path.join(ROOT, 'lavalink');

function isPidAlive(pid, expectedPattern = /\b(?:java|lavalink)\b/i) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch (err) {
    if (err && err.code === 'EPERM') {
      alive = true;
    } else {
      return false;
    }
  }

  // Verify process identity to avoid PID-reuse false positives.
  if (alive && process.platform === 'linux') {
    try {
      const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim();
      if (!cmdline || (expectedPattern && !expectedPattern.test(cmdline))) return false;
    } catch (err) {
      if (err && err.code === 'ENOENT') return false;
    }
  } else if (alive && process.platform === 'win32') {
    try {
      const res = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
      });
      if (res.status === 0 && typeof res.stdout === 'string') {
        const line = res.stdout.trim();
        if (!line || /^INFO:/i.test(line)) return false;
        const imageName = (line.split(',')[0] || '').replace(/"/g, '').toLowerCase();
        if (!imageName.includes('java')) return false;
      }
    } catch {}
  } else if (alive) {
    try {
      const res = spawnSync('ps', ['-p', String(pid), '-o', 'command='], {
        encoding: 'utf8',
        timeout: 3000,
      });
      if (res.status === 0 && typeof res.stdout === 'string') {
        const cmdline = res.stdout.trim();
        if (!cmdline || (expectedPattern && !expectedPattern.test(cmdline))) return false;
      }
    } catch {}
  }

  return alive;
}

function readLavalinkPid() {
  try {
    const raw = fs.readFileSync(LAVALINK_PID_FILE, 'utf8').trim();
    const pid = Number.parseInt(raw, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function removeLavalinkPidFile(expectedPid = null) {
  try {
    if (expectedPid !== null && readLavalinkPid() !== expectedPid) return;
    if (fs.existsSync(LAVALINK_PID_FILE)) fs.unlinkSync(LAVALINK_PID_FILE);
  } catch {}
}

function stopLavalink({ force = false } = {}) {
  const keepOnExit = ['1', 'true', 'yes', 'on'].includes(
    String(process.env.KEEP_LAVALINK_ON_EXIT || '').trim().toLowerCase()
  );
  if (!force && keepOnExit) return false;
  if (!spawnedLavalink || !spawnedLavalink.pid) return false;

  const { pid } = spawnedLavalink;
  spawnedLavalink = null;
  let stopped = false;

  if (isPidAlive(pid)) {
    try {
      process.kill(pid, 'SIGTERM');
      stopped = true;
      log(`Stopped spawned Lavalink (PID ${pid}).`);
    } catch (err) {
      if (err && err.code !== 'ESRCH') {
        log(`Warning: failed to stop Lavalink (PID ${pid}): ${err.message}`);
      }
    }
  }
  removeLavalinkPidFile(pid);
  return stopped;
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

  const port = lavalinkPort();
  const existingPid = readLavalinkPid();
  if (existingPid) {
    const pidLooksValid = isPidAlive(existingPid);
    const portUp = pidLooksValid ? await isPortResponding(port) : false;
    if (pidLooksValid && portUp) {
      log(`Lavalink process already alive (PID ${existingPid}, port ${port} responding) — reusing existing instance, not spawning a new one.`);
      return;
    }
    log(`Removing stale Lavalink PID file (PID ${existingPid}, alive=${pidLooksValid}, portResponding=${portUp}).`);
    removeLavalinkPidFile(existingPid);
  }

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
  lav.once('exit', () => {
    if (spawnedLavalink && spawnedLavalink.pid === lav.pid) {
      spawnedLavalink = null;
      removeLavalinkPidFile(lav.pid);
    }
  });
  lav.unref();
  if (lav.pid) {
    spawnedLavalink = { pid: lav.pid, process: lav };
    recordLavalinkPid(lav.pid);
  }
  log(`Lavalink started (PID ${lav.pid}, port ${port}, pidfile .runtime/lavalink.pid)`);
}

if (require.main === module) {
  ensureDependenciesAndSpa();
  process.once('exit', () => {
    try { stopLavalink(); } catch {}
  });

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
}

module.exports = {
  isPidAlive,
  stopLavalink,
  lavalinkPort,
  isPortResponding,
};

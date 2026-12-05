const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

try { require('dotenv').config(); } catch (_) {}

const HOME = process.env.BUNNY_HOME || process.env.BUNNYJELLYCAT_HOME || process.env.HYMNPLUS_HOME || '/home/container';
const APP_ENTRY = process.env.BUNNY_APP_ENTRY || process.env.BUNNYJELLYCAT_APP_ENTRY || process.env.HYMNPLUS_APP_ENTRY || 'index.js';
// Container (BUNNY_HOME / BUNNYJELLYCAT_HOME / HYMNPLUS_HOME diset) -> semua path di bawah HOME.
// Local dev -> pakai folder project, jangan bikin /home/container aneh.
const IN_CONTAINER = Boolean(process.env.BUNNY_HOME || process.env.BUNNYJELLYCAT_HOME || process.env.HYMNPLUS_HOME);
const WORK_DIR = IN_CONTAINER ? HOME : process.cwd();
const RUNTIME_DIR = path.join(WORK_DIR, '.runtime');
const LOCK_PATH = path.join(RUNTIME_DIR, 'boot.pid');
const tmpDir = process.env.TMPDIR || path.join(WORK_DIR, 'tmp');

let child = null;
let lockFd = null;

if (!IN_CONTAINER) {
  // Local dev: jangan override env sistem
  process.env.BUNNY_STARTED_BY_BOOT = '1';
  process.env.BUNNYJELLYCAT_STARTED_BY_BOOT = '1';
  process.env.HYMNPLUS_STARTED_BY_BOOT = '1';
} else {
  process.env.HOME = HOME;
  process.env.TMPDIR = tmpDir;
  process.env.TMP = tmpDir;
  process.env.BUNNY_STARTED_BY_BOOT = '1';
  process.env.BUNNYJELLYCAT_STARTED_BY_BOOT = '1';
  process.env.HYMNPLUS_STARTED_BY_BOOT = '1';
}

// Lokasi browser Chromium (dihitung SETELAH HOME diset pada container mode):
//   - Container -> <HOME>/.cache/ms-playwright
//   - Local dev -> default OS Playwright (%LOCALAPPDATA%\ms-playwright / ~/.cache/ms-playwright)
const DEFAULT_LOCAL_BROWSERS = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'ms-playwright')
  : path.join(process.env.HOME || require('os').homedir(), '.cache', 'ms-playwright');
const hasExplicitBrowsersPath = Boolean(process.env.PLAYWRIGHT_BROWSERS_PATH);
const cacheDir = process.env.PLAYWRIGHT_BROWSERS_PATH
  || (IN_CONTAINER ? path.join(HOME, '.cache', 'ms-playwright') : DEFAULT_LOCAL_BROWSERS);

if (IN_CONTAINER && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = cacheDir;
}

// Entry point menentukan default SLIM_MODE (override eksplisit di env / .env selalu dihormati):
//   node boot.js                 -> default SLIM_MODE=0 (FULL RESOURCE: Chromium + embedded worker)
//   node start.js / node index.js -> default SLIM_MODE=1 (SLIM MODE: hemat RAM/storage)
if (process.env.SLIM_MODE == null || process.env.SLIM_MODE === '') {
  process.env.SLIM_MODE = '0';
}

function log(message) {
  console.log(`[boot] ${message}`);
}

function warn(message) {
  console.warn(`[boot] ${message}`);
}

function fail(message, code = 1) {
  console.error(`[boot] ${message}`);
  process.exit(code);
}

function readPid(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').trim();
    const pid = Number(raw);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch (_) {
    return null;
  }
}

function pidAlive(pid) {
  if (!pid || pid === process.pid) return false;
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
  if (alive && process.platform === 'linux') {
    try {
      const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
      if (!/\bboot(?:\.js)?\b/.test(cmdline)) return false;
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
        const imageName = (line.split(',')[0] || '').toLowerCase();
        if (!imageName.includes('node')) return false;
      }
    } catch (_) {}
  }
  return alive;
}

function acquireBootLock() {
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const tmpLockPath = path.join(RUNTIME_DIR, `boot.pid.${process.pid}.${attempt}.tmp`);
    try {
      fs.writeFileSync(tmpLockPath, `${process.pid}\n`, { mode: 0o600 });
      try {
        fs.linkSync(tmpLockPath, LOCK_PATH);
        return;
      } catch (linkErr) {
        if (linkErr && ['EPERM', 'EXDEV', 'ENOSYS', 'ENOTSUP'].includes(linkErr.code)) {
          lockFd = fs.openSync(LOCK_PATH, 'wx');
          fs.writeFileSync(lockFd, `${process.pid}\n`);
          return;
        }
        throw linkErr;
      }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;

      const oldPid = readPid(LOCK_PATH);
      if (pidAlive(oldPid)) {
        log(`another boot process is already running (pid ${oldPid}). exiting duplicate startup.`);
        process.exit(0);
      }

      warn('stale boot lock found. removing.');
      try { fs.unlinkSync(LOCK_PATH); } catch (_) {}
    } finally {
      try { if (fs.existsSync(tmpLockPath)) fs.unlinkSync(tmpLockPath); } catch (_) {}
    }
  }

  fail('failed to acquire boot lock');
}

function releaseBootLock() {
  try {
    if (lockFd !== null) {
      const fd = lockFd;
      lockFd = null;
      fs.closeSync(fd);
    }
  } catch (_) {}

  try {
    if (readPid(LOCK_PATH) === process.pid) fs.unlinkSync(LOCK_PATH);
  } catch (_) {}
}

function hasChromium(dir) {
  if (!fs.existsSync(dir)) return false;

  return fs.readdirSync(dir).some((name) => {
    const lower = String(name).toLowerCase();
    return (lower.includes('chromium') || lower.includes('chrome')) && !lower.endsWith('.tmp');
  });
}

function logDiskSpace(dir) {
  try {
    if (typeof fs.statfsSync !== 'function') return;
    const stats = fs.statfsSync(dir);
    const freeBytes = stats.bavail * stats.bsize;
    const totalBytes = stats.blocks * stats.bsize;
    const freeMB = (freeBytes / 1024 / 1024).toFixed(1);
    const totalMB = (totalBytes / 1024 / 1024).toFixed(1);
    log(`disk space at ${dir}: ${freeMB}MB free / ${totalMB}MB total`);
  } catch (error) {
    warn(`could not read disk stats for ${dir}: ${error.message}`);
  }
}

function cleanupStaleBrowserFiles(dir) {
  if (!fs.existsSync(dir)) return;

  try {
    for (const name of fs.readdirSync(dir)) {
      const lower = name.toLowerCase();
      const fullPath = path.join(dir, name);
      // Remove partial/incomplete download artifacts (.tmp files, empty dirs, zip leftovers)
      const looksPartial = lower.endsWith('.tmp') || lower.endsWith('.zip') || lower.endsWith('.crdownload');
      if (looksPartial) {
        log(`removing stale partial download: ${name}`);
        fs.rmSync(fullPath, { recursive: true, force: true });
        continue;
      }
      // Remove chromium/chrome dirs that exist but are empty or missing the actual binary
      if (lower.includes('chromium') || lower.includes('chrome')) {
        try {
          const contents = fs.readdirSync(fullPath);
          if (contents.length === 0) {
            log(`removing empty incomplete browser dir: ${name}`);
            fs.rmSync(fullPath, { recursive: true, force: true });
          }
        } catch (_) {}
      }
    }
  } catch (error) {
    warn(`cleanup pass failed: ${error.message}`);
  }
}

function maybePrintServerLocation() {
  const enabled = String(process.env.PRINT_SERVER_LOCATION || '').toLowerCase();
  if (!['1', 'true', 'yes', 'on'].includes(enabled)) return;

  const req = https.get('https://ipinfo.io/json', { timeout: 5000 }, (res) => {
    let data = '';
    res.on('data', (chunk) => {
      data += chunk;
      if (data.length > 20_000) req.destroy();
    });
    res.on('end', () => log(`server location: ${data}`));
  });

  req.on('timeout', () => req.destroy());
  req.on('error', (error) => warn(`server location check failed: ${error.message}`));
}

function resolveAppEntry() {
  const entry = path.basename(APP_ENTRY) === 'boot.js' ? 'index.js' : APP_ENTRY;
  const fullPath = path.resolve(WORK_DIR, entry);

  if (!fs.existsSync(fullPath)) fail(`app entry not found: ${fullPath}`);
  return entry;
}

// ─── Watchdog opsional (#15) ─────────────────────────────────────────────────
// Default MATI: perilaku boot tidak berubah kecuali BOOT_WATCHDOG=1.
// Bila aktif dan child exit dengan kode non-nol (crash), child di-restart
// maks BOOT_MAX_RESTARTS kali (default 5) dengan backoff eksponensial
// (5 dtk, 10 dtk, 20 dtk, ... maks 60 dtk). Exit kode 0 (berhenti bersih)
// atau sinyal tidak pernah di-restart. Boot lock tetap dipegang selama
// watchdog berjalan supaya tidak ada boot ganda.
const BOOT_WATCHDOG = ['1', 'true', 'yes', 'on'].includes(
  String(process.env.BOOT_WATCHDOG || '').toLowerCase()
);
const BOOT_MAX_RESTARTS = Math.max(0, Number.parseInt(process.env.BOOT_MAX_RESTARTS || '5', 10) || 0);
const SHUTDOWN_GRACE_MS = 500;
const KILL_ESCALATION_MS = 8000;
let restartCount = 0;
let restartTimer = null;
let shuttingDown = false;
let shutdownStartedAt = 0;
let killEscalationTimer = null;

function stopChild(signal) {
  if (!child || child.killed) return;
  try {
    child.kill(signal || 'SIGTERM');
  } catch (_) {}
}

function cancelPendingRestart() {
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
}

function clearKillEscalation() {
  if (killEscalationTimer) {
    clearTimeout(killEscalationTimer);
    killEscalationTimer = null;
  }
}

function scheduleKillEscalation() {
  if (killEscalationTimer) return;
  killEscalationTimer = setTimeout(() => {
    killEscalationTimer = null;
    if (child && !child.killed) {
      warn(`child did not exit within ${KILL_ESCALATION_MS / 1000}s after shutdown signal; escalating to SIGKILL.`);
      try { child.kill('SIGKILL'); } catch (_) {}
    }
  }, KILL_ESCALATION_MS);
  if (typeof killEscalationTimer.unref === 'function') killEscalationTimer.unref();
}

function handleShutdownSignal(signal) {
  const now = Date.now();
  if (shuttingDown) {
    if (now - shutdownStartedAt < SHUTDOWN_GRACE_MS) return;
    if (child && !child.killed) {
      warn(`received second ${signal}; escalating child termination to SIGKILL.`);
      try { child.kill('SIGKILL'); } catch (_) {}
    } else {
      releaseBootLock();
      process.exit(0);
    }
    return;
  }

  shuttingDown = true;
  shutdownStartedAt = now;
  cancelPendingRestart();

  if (!child) {
    releaseBootLock();
    process.exit(0);
  }

  // In a foreground TTY, Ctrl+C (SIGINT) is delivered by the OS to the whole
  // process group, so the child already receives SIGINT directly; avoid sending
  // a duplicate SIGINT that would abort the child's graceful shutdown.
  const childSignaledByTty = signal === 'SIGINT' && Boolean(process.stdin && process.stdin.isTTY);
  if (!childSignaledByTty) {
    stopChild(signal);
  }
  scheduleKillEscalation();
}

process.on('SIGINT', () => handleShutdownSignal('SIGINT'));
process.on('SIGTERM', () => handleShutdownSignal('SIGTERM'));
process.on('exit', releaseBootLock);

acquireBootLock();

if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

const SLIM = ['1', 'true', 'yes', 'on'].includes(String(process.env.SLIM_MODE || '').toLowerCase());
const chromiumInstalled = (hasExplicitBrowsersPath || Boolean(process.env.PLAYWRIGHT_BROWSERS_PATH))
  ? (Boolean(cacheDir) && hasChromium(cacheDir))
  : (Boolean(cacheDir) && (hasChromium(cacheDir) || hasChromium(DEFAULT_LOCAL_BROWSERS)));

if (SLIM) {
  log('SLIM_MODE=1: skipping Chromium download to save ~280MB storage.');
} else if (String(process.env.SKIP_PLAYWRIGHT_INSTALL || '').toLowerCase() === 'true') {
  log('Chromium install check skipped by SKIP_PLAYWRIGHT_INSTALL=true.');
} else if (!chromiumInstalled) {
  log('Chromium missing. Installing (headless-shell only, lighter download)...');
  cleanupStaleBrowserFiles(cacheDir);
  logDiskSpace(cacheDir);
  try {
    // chromium-headless-shell is significantly smaller than full chromium
    // (Playwright downloads both headed + headless builds by default since 1.49+
    // when you just say "chromium"). We only need headless for screenshot jobs.
    const result = spawnSync('npx', ['playwright', 'install', 'chromium-headless-shell'], {
      stdio: 'inherit',
      shell: true,
      cwd: WORK_DIR,
      env: process.env,
    });
    if (result.status !== 0) {
      warn(`chromium-headless-shell install failed (exit ${result.status}). cleaning up partial files.`);
      cleanupStaleBrowserFiles(cacheDir);
      logDiskSpace(cacheDir);
      warn('app will still start; screenshot jobs will not work until install succeeds.');
      warn('if this keeps failing at the same %, it is a hard disk/quota limit -- not something fixable from here.');
    }
  } catch (error) {
    warn(`chromium install error: ${error.message}. app will still start.`);
  }
} else {
  log('Chromium already installed. Skipping install.');
}

maybePrintServerLocation();

const entry = resolveAppEntry();

function startChild() {
  log(`starting app: ${entry}${restartCount > 0 ? ` (restart #${restartCount})` : ''}`);

  const startedAt = Date.now();
  const stableResetTimer = setTimeout(() => {
    restartCount = 0;
  }, 5 * 60 * 1000);
  if (typeof stableResetTimer.unref === 'function') stableResetTimer.unref();

  child = spawn(process.execPath, [entry], {
    stdio: 'inherit',
    cwd: WORK_DIR,
    env: process.env,
  });

  child.on('error', (error) => {
    clearTimeout(stableResetTimer);
    clearKillEscalation();
    fail(`failed to start app: ${error.message}`);
  });

  child.on('exit', (code, signal) => {
    clearTimeout(stableResetTimer);
    clearKillEscalation();
    child = null;
    if (Date.now() - startedAt > 5 * 60 * 1000) {
      restartCount = 0;
    }
    if (shuttingDown) {
      // Shutdown yang diminta dari luar: teruskan sinyal/kode seperti semula.
      releaseBootLock();
      if (signal) {
        process.removeAllListeners(signal);
        process.kill(process.pid, signal);
      }
      process.exit(code || 0);
    }
    // Watchdog: restart hanya untuk crash (exit non-nol, bukan sinyal,
    // bukan exit bersih), selama jatah restart masih ada.
    if (BOOT_WATCHDOG && !signal && code !== 0 && restartCount < BOOT_MAX_RESTARTS) {
      restartCount += 1;
      const backoffMs = Math.min(5000 * Math.pow(2, restartCount - 1), 60000);
      warn(`app crashed (exit ${code}). restarting in ${backoffMs / 1000}s (attempt ${restartCount}/${BOOT_MAX_RESTARTS})...`);
      restartTimer = setTimeout(() => {
        restartTimer = null;
        startChild();
      }, backoffMs);
      return;
    }
    if (BOOT_WATCHDOG && !signal && code !== 0 && restartCount >= BOOT_MAX_RESTARTS) {
      warn(`app crashed (exit ${code}) and restart budget exhausted (${BOOT_MAX_RESTARTS}). giving up.`);
    }
    releaseBootLock();
    if (signal) {
      process.removeAllListeners(signal);
      process.kill(process.pid, signal);
    }
    process.exit(code || 0);
  });
}

startChild();
const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

const HOME = process.env.HYMNPLUS_HOME || '/home/container';
const APP_ENTRY = process.env.HYMNPLUS_APP_ENTRY || 'index.js';
const RUNTIME_DIR = path.join(HOME, '.runtime');
const LOCK_PATH = path.join(RUNTIME_DIR, 'boot.pid');
const cacheDir = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(HOME, '.cache', 'ms-playwright');
const tmpDir = process.env.TMPDIR || path.join(HOME, 'tmp');

let child = null;
let lockFd = null;

process.env.HOME = HOME;
process.env.TMPDIR = tmpDir;
process.env.TMP = tmpDir;
process.env.TEMP = tmpDir;
process.env.PLAYWRIGHT_BROWSERS_PATH = cacheDir;
process.env.HYMNPLUS_STARTED_BY_BOOT = '1';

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
  try {
    process.kill(pid, 0);
    return true;
  } catch (_) {
    return false;
  }
}

function acquireBootLock() {
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      lockFd = fs.openSync(LOCK_PATH, 'wx');
      fs.writeFileSync(lockFd, String(process.pid));
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;

      const oldPid = readPid(LOCK_PATH);
      if (pidAlive(oldPid)) {
        log(`another boot process is already running (pid ${oldPid}). exiting duplicate startup.`);
        process.exit(0);
      }

      warn('stale boot lock found. removing.');
      try { fs.unlinkSync(LOCK_PATH); } catch (_) {}
    }
  }

  fail('failed to acquire boot lock');
}

function releaseBootLock() {
  try {
    if (lockFd !== null) fs.closeSync(lockFd);
  } catch (_) {}

  try {
    if (readPid(LOCK_PATH) === process.pid) fs.unlinkSync(LOCK_PATH);
  } catch (_) {}
}

function run(cmd, args) {
  log(`running: ${cmd} ${args.join(' ')}`);

  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: false,
    cwd: HOME,
    env: process.env,
  });

  if (result.status !== 0) {
    fail(`failed: ${cmd} ${args.join(' ')}`, result.status || 1);
  }
}

function hasChromium(dir) {
  if (!fs.existsSync(dir)) return false;

  return fs.readdirSync(dir).some((name) => {
    const lower = String(name).toLowerCase();
    return lower.includes('chromium') || lower.includes('chrome');
  });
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
  const fullPath = path.resolve(HOME, entry);

  if (!fs.existsSync(fullPath)) fail(`app entry not found: ${fullPath}`);
  return entry;
}

function stopChild(signal) {
  if (!child || child.killed) return;
  try {
    child.kill(signal || 'SIGTERM');
  } catch (_) {}
}

process.on('SIGINT', () => stopChild('SIGINT'));
process.on('SIGTERM', () => stopChild('SIGTERM'));
process.on('exit', releaseBootLock);

acquireBootLock();

fs.mkdirSync(cacheDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

if (String(process.env.SKIP_PLAYWRIGHT_INSTALL || '').toLowerCase() === 'true') {
  log('Chromium install check skipped by SKIP_PLAYWRIGHT_INSTALL=true.');
} else if (!hasChromium(cacheDir)) {
  log('Chromium missing. Installing...');
  run('npx', ['playwright', 'install', 'chromium']);
} else {
  log('Chromium already installed. Skipping install.');
}

maybePrintServerLocation();

const entry = resolveAppEntry();
log(`starting app: ${entry}`);

child = spawn(process.execPath, [entry], {
  stdio: 'inherit',
  cwd: HOME,
  env: process.env,
});

child.on('error', (error) => {
  fail(`failed to start app: ${error.message}`);
});

child.on('exit', (code, signal) => {
  releaseBootLock();
  if (signal) process.kill(process.pid, signal);
  process.exit(code || 0);
});

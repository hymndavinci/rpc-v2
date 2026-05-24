const os = require('os');
const fs = require('fs');
const path = require('path');
const si = require('systeminformation');
const worker = require('../utils/workerClient');
const statusManager = require('./statusManager');

const ROOT = process.cwd();
const SECRET_KEY_RE = /(TOKEN|PASS|PASSWORD|SECRET|WEBHOOK|API|KEY|HF_TOKEN|NVIDIA|LAVALINK_PASSWORD)/i;

function codeBlock(text) {
  return '```txt\n' + String(text || '').slice(0, 1900) + '\n```';
}

function chunkLines(lines, limit = 1850) {
  const chunks = [];
  let current = [];
  let size = 0;

  for (const line of lines) {
    const len = String(line).length + 1;
    if (current.length && size + len > limit) {
      chunks.push(current.join('\n'));
      current = [];
      size = 0;
    }
    current.push(line);
    size += len;
  }

  if (current.length) chunks.push(current.join('\n'));
  return chunks;
}

function bytes(n) {
  n = Number(n || 0);
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

function duration(msOrSec, unit = 'sec') {
  const sec = Math.floor(unit === 'ms' ? Number(msOrSec || 0) / 1000 : Number(msOrSec || 0));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

function percent(used, total) {
  if (!total) return '0%';
  return `${((Number(used || 0) / Number(total || 1)) * 100).toFixed(1)}%`;
}

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function dirSizeSync(target, opts = {}) {
  const maxDepth = Number(opts.maxDepth ?? 6);
  const seen = new Set();

  function walk(p, depth) {
    if (depth > maxDepth) return 0;

    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return 0;
    }

    if (st.isSymbolicLink()) return 0;
    if (st.isFile()) return st.size;
    if (!st.isDirectory()) return 0;

    const real = (() => {
      try { return fs.realpathSync(p); } catch { return p; }
    })();
    if (seen.has(real)) return 0;
    seen.add(real);

    let total = 0;
    let entries = [];
    try {
      entries = fs.readdirSync(p);
    } catch {
      return 0;
    }

    for (const entry of entries) total += walk(path.join(p, entry), depth + 1);
    return total;
  }

  return fs.existsSync(target) ? walk(target, 0) : 0;
}

function fileCountSync(target, opts = {}) {
  const maxDepth = Number(opts.maxDepth ?? 5);
  let count = 0;

  function walk(p, depth) {
    if (depth > maxDepth) return;
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }

    if (st.isSymbolicLink()) return;
    if (st.isFile()) {
      count += 1;
      return;
    }
    if (!st.isDirectory()) return;

    let entries = [];
    try {
      entries = fs.readdirSync(p);
    } catch {
      return;
    }

    for (const entry of entries) walk(path.join(p, entry), depth + 1);
  }

  if (fs.existsSync(target)) walk(target, 0);
  return count;
}

function latestFile(dirName, exts = null) {
  const dir = path.join(ROOT, dirName);
  if (!fs.existsSync(dir)) return null;

  let files = [];
  try {
    files = fs.readdirSync(dir)
      .map((name) => {
        const full = path.join(dir, name);
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) return null;
          if (exts && !exts.some((ext) => name.endsWith(ext))) return null;
          return { name, size: st.size, mtime: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    files = [];
  }

  return files[0] || null;
}

function listBackups() {
  const dir = path.join(ROOT, 'backups');
  if (!fs.existsSync(dir)) return [];

  try {
    return fs.readdirSync(dir)
      .filter((name) => /\.(tar\.gz|zip)$/i.test(name))
      .map((name) => {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        return { name, size: st.size, mtime: st.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

function parseListEnv(name) {
  return String(process.env[name] || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function featureState(envName, index) {
  const disabled = parseListEnv(envName);
  if (!disabled.length) return 'on';
  return disabled.includes(String(index)) ? 'off' : 'on';
}

function envStatus(key) {
  const exists = Object.prototype.hasOwnProperty.call(process.env, key);
  if (!exists || process.env[key] === '') return 'missing';
  if (SECRET_KEY_RE.test(key)) return 'set';
  return process.env[key];
}

function getAccountIndex(message, client) {
  return client?.accountIndex || client?.index || message?.client?.accountIndex || message?.client?.index || '?';
}

function commandCategories(client) {
  const names = Array.from(new Set(Array.from(client?.commands?.keys?.() || []))).sort();
  const categories = {
    media: ['dl', 'mp3', 'mp4', 'meta', 'thumb', 'playlist', 'compress', 'gif', 'convert'],
    web: ['ss', 'scrape', 'check', 'headers', 'redirects', 'ssl', 'og', 'favicon', 'sitemap', 'rss', 'links', 'robots', 'robotscheck', 'mime'],
    dev: ['hash', 'b64', 'urlcode', 'jsonfmt', 'regex', 'color', 'time', 'slug', 'uuid', 'passgen', 'minify', 'diff', 'calculator', 'currency'],
    text: ['textstats', 'wordfreq', 'emails', 'qr', 'imginfo', 'ocr', 'say', 'dm'],
    net: ['ip', 'geo', 'dns', 'whois', 'ping'],
    music: ['join', 'left', 'play', 'queue', 'skip', 'stop', 'volume', 'loop', 'autoplay', 'seek', 'fav', 'tts', 'rec'],
    system: ['report', 'status', 'health', 'stats', 'worker', 'wjobs', 'wclean', 'purge', 'backup'],
    ai: ['ai', 'ask', 'chat', 'img', 'waifu', 'neko', 'hug', 'pat', 'slap'],
    automation: ['afk', 'autoMsg', 'timedMsg', 'mirror', 'mimic', 'welcomer', 'reaction'],
    rpc: ['rpc', 'profilecard']
  };

  const rows = [];
  for (const [category, wanted] of Object.entries(categories)) {
    const count = wanted.filter((name) => names.includes(name)).length;
    if (count) rows.push(`${category.padEnd(10)} : ${count}/${wanted.length}`);
  }

  return { total: names.length, rows };
}

async function getDiskInfo() {
  try {
    const list = await si.fsSize();
    const cwd = ROOT;
    let selected = null;

    for (const item of list || []) {
      if (item.mount && cwd.startsWith(item.mount)) {
        if (!selected || item.mount.length > selected.mount.length) selected = item;
      }
    }

    selected = selected || list?.[0];
    if (!selected) return null;

    return {
      used: selected.used,
      total: selected.size,
      free: selected.size - selected.used,
      percent: Number(selected.use || 0),
      mount: selected.mount || '-'
    };
  } catch {
    return null;
  }
}

async function getWorkerInfo() {
  if (!worker.isConfigured()) {
    return { configured: false, status: 'not configured', latency: '-', queue: '-', health: null };
  }

  const started = Date.now();
  try {
    const health = await worker.getHealth();
    const latency = `${Date.now() - started}ms`;
    let queue = 'unavailable';

    try {
      const jobs = await worker.listJobs({ limit: 100 });
      const list = Array.isArray(jobs.jobs) ? jobs.jobs : [];
      const counts = list.reduce((acc, job) => {
        const key = job.status || 'unknown';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      queue = `${counts.running || 0} running / ${counts.pending || 0} pending / ${counts.done || 0} done / ${counts.failed || 0} failed`;
    } catch {}

    return {
      configured: true,
      status: health?.status || (health?.success ? 'online' : 'online'),
      latency,
      queue,
      health
    };
  } catch (err) {
    return { configured: true, status: `offline (${err.message})`, latency: '-', queue: '-', health: null };
  }
}

function getStorageStats() {
  const paths = [
    ['data', path.join(ROOT, 'data')],
    ['backups', path.join(ROOT, 'backups')],
    ['worker outputs', path.join(ROOT, 'worker', 'outputs')],
    ['uploads', path.join(ROOT, 'dashboard', 'public', 'uploads')],
    ['Playwright cache', path.join(ROOT, '.cache', 'ms-playwright')],
    ['node_modules', path.join(ROOT, 'node_modules')]
  ];

  return paths.map(([label, target]) => ({
    label,
    exists: fs.existsSync(target),
    size: dirSizeSync(target, { maxDepth: label === 'node_modules' ? 3 : 8 }),
    files: fileCountSync(target, { maxDepth: label === 'node_modules' ? 3 : 8 })
  }));
}

function jsonHealth() {
  const dataDir = path.join(ROOT, 'data');
  if (!fs.existsSync(dataDir)) return { ok: 0, bad: 0, total: 0, badFiles: [] };

  const files = [];
  function walk(dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (st.isDirectory()) walk(full);
      else if (entry.endsWith('.json')) files.push(full);
    }
  }
  walk(dataDir);

  const badFiles = [];
  let ok = 0;
  for (const file of files) {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
      ok += 1;
    } catch {
      badFiles.push(path.relative(ROOT, file));
    }
  }

  return { ok, bad: badFiles.length, total: files.length, badFiles };
}

function getStatusSummary(index) {
  const data = statusManager.loadData(index);
  const status = data.status || 'online';
  const text = data.custom_status || data.text || data.name || data.state || data.details || '';
  const emoji = data.emoji ? `${data.emoji} ` : '';
  return text ? `${status}: ${emoji}${text}` : status;
}

async function buildCompact(message, client) {
  const index = getAccountIndex(message, client);
  const proc = process.memoryUsage();
  const [mem, load, disk, workerInfo] = await Promise.all([
    si.mem().catch(() => null),
    si.currentLoad().catch(() => null),
    getDiskInfo(),
    getWorkerInfo()
  ]);

  const backups = listBackups();
  const latestBackup = backups[0];
  const json = jsonHealth();
  const categories = commandCategories(client);
  const storage = getStorageStats();
  const storageMap = Object.fromEntries(storage.map((x) => [x.label, x]));
  const guilds = client?.guilds?.cache?.size ?? 0;
  const users = client?.users?.cache?.size ?? 0;
  const ping = client?.ws?.ping;
  const queueSize = client?.queueManager?.get?.(message.guild?.id)?.tracks?.length ?? 0;

  const lines = [
    '╭─ HYMN+ STATS',
    `│ Account     : ${index} / ${client?.user?.tag || 'unknown'}`,
    `│ Prefix      : ${client?.prefix || process.env[`PREFIX_${index}`] || process.env.PREFIX || '!'}`,
    `│ Status      : ${getStatusSummary(index)}`,
    `│ Latency     : ${Number.isFinite(ping) ? `${ping}ms` : 'unknown'}`,
    `│ Uptime      : ${duration(client?.uptime || process.uptime() * 1000, client?.uptime ? 'ms' : 'sec')}`,
    `│ Guilds      : ${guilds}`,
    `│ Users cache : ${users}`,
    `│ Commands    : ${categories.total}`,
    '│',
    '├ Runtime',
    `│ Node        : ${process.version}`,
    `│ CPU         : ${load ? `${Number(load.currentLoad || 0).toFixed(1)}%` : `${os.loadavg()[0].toFixed(2)} load`}`,
    `│ RAM Server  : ${mem ? `${bytes(mem.used)} / ${bytes(mem.total)} (${percent(mem.used, mem.total)})` : 'unknown'}`,
    `│ RAM Process : RSS ${bytes(proc.rss)} / Heap ${bytes(proc.heapUsed)} / Ext ${bytes(proc.external)}`,
    `│ Disk        : ${disk ? `${bytes(disk.used)} / ${bytes(disk.total)} (${disk.percent.toFixed(1)}%)` : 'unknown'}`,
    '│',
    '├ Worker / Jobs',
    `│ Status      : ${workerInfo.status}`,
    `│ Latency     : ${workerInfo.latency}`,
    `│ Queue       : ${workerInfo.queue}`,
    `│ Outputs     : ${bytes(storageMap['worker outputs']?.size)} (${storageMap['worker outputs']?.files || 0} files)`,
    '│',
    '├ Storage',
    `│ Data        : ${bytes(storageMap.data?.size)} (${storageMap.data?.files || 0} files)` ,
    `│ Uploads     : ${bytes(storageMap.uploads?.size)} (${storageMap.uploads?.files || 0} files)`,
    `│ Playwright  : ${bytes(storageMap['Playwright cache']?.size)}`,
    `│ Backups     : ${bytes(storageMap.backups?.size)} (${backups.length} file)` ,
    `│ Latest bk   : ${latestBackup ? `${latestBackup.name} / ${bytes(latestBackup.size)}` : 'none'}`,
    '│',
    '├ Config',
    `│ RPC log     : ${process.env.RPC_LOG_MODE || 'compact'} / ${process.env.RPC_LOG_INTERVAL_MS || '3600000'}ms`,
    `│ QuestWatch  : ${process.env.QUEST_WATCHER_ENABLED || 'true'} / startup=${process.env.QUEST_WATCHER_PROCESS_ON_START || 'false'}`,
    `│ URL guard   : private=${process.env.WORKER_ALLOW_PRIVATE_URLS === 'true' ? 'allowed' : 'blocked'}`,
    `│ JSON health : ${json.ok}/${json.total} ok${json.bad ? `, ${json.bad} bad` : ''}`,
    `│ Music       : ${featureState('DISABLE_MUSIC_ACCOUNTS', index)}`,
    `│ AI          : ${featureState('DISABLE_AI_ACCOUNTS', index)}`,
    `│ Mirror      : ${featureState('DISABLE_MIRROR_ACCOUNTS', index)}`,
    `│ AutoMsg     : ${featureState('DISABLE_AUTOMSG_ACCOUNTS', index)}`,
    `│ Queue       : ${queueSize} track(s)`,
    '╰ Use: stats full | storage | worker | commands | env | accounts | json'
  ];

  return lines;
}

async function buildStorage() {
  const disk = await getDiskInfo();
  const storage = getStorageStats();
  const lines = [
    '╭─ STORAGE STATS',
    `│ Disk        : ${disk ? `${bytes(disk.used)} / ${bytes(disk.total)} (${disk.percent.toFixed(1)}%)` : 'unknown'}`,
    `│ Free        : ${disk ? bytes(disk.free) : 'unknown'}`,
    `│ Mount       : ${disk?.mount || '-'}`,
    '│'
  ];

  for (const item of storage) {
    lines.push(`│ ${item.label.padEnd(15)}: ${bytes(item.size).padEnd(10)} ${String(item.files).padStart(5)} files ${item.exists ? '' : '(missing)'}`.trimEnd());
  }

  lines.push('╰ Cleanup: wclean, backup clean <keep>, or dashboard /ops');
  return lines;
}

async function buildWorker() {
  const info = await getWorkerInfo();
  return [
    '╭─ WORKER STATS',
    `│ Configured  : ${info.configured ? 'yes' : 'no'}`,
    `│ Status      : ${info.status}`,
    `│ Latency     : ${info.latency}`,
    `│ Queue       : ${info.queue}`,
    `│ Public URL  : ${process.env.WORKER_PUBLIC_URL ? 'set' : 'missing'}`,
    `│ Local URL   : ${process.env.LOCAL_WORKER_URL ? 'set' : 'missing'}`,
    `│ Secret      : ${process.env.WORKER_SECRET ? 'set' : 'missing'}`,
    `│ URL Guard   : ${process.env.WORKER_ALLOW_PRIVATE_URLS === 'true' ? 'private allowed' : 'private blocked'}`,
    `│ Cleanup     : ${process.env.CLEANUP_AFTER_MS || '86400000'}ms`,
    `│ Max jobs    : ${process.env.MAX_CONCURRENT_JOBS || '2'}`,
    `│ Job timeout : ${process.env.JOB_TIMEOUT_MS || '900000'}ms`,
    `│ File limit  : ${process.env.MAX_FILE_SIZE_MB || '500'} MB`,
    '╰'
  ];
}

function buildCommands(client) {
  const categories = commandCategories(client);
  const names = Array.from(new Set(Array.from(client?.commands?.keys?.() || []))).sort();
  return [
    '╭─ COMMAND STATS',
    `│ Total loaded: ${categories.total}`,
    `│ Unique names : ${names.length}`,
    '│',
    ...categories.rows.map((row) => `│ ${row}`),
    '│',
    `│ Sample      : ${names.slice(0, 18).join(', ')}${names.length > 18 ? ', ...' : ''}`,
    '╰'
  ];
}

function buildEnv() {
  const keys = [
    'PORT', 'MAX_ACCOUNTS', 'LOW_MEMORY_MODE', 'NODE_OPTIONS',
    'RPC_HEARTBEAT_MS', 'RPC_LOG_MODE', 'RPC_LOG_INTERVAL_MS',
    'QUEST_WATCHER_ENABLED', 'QUEST_WATCHER_PROCESS_ON_START', 'QUEST_WATCHER_INTERVAL_MS',
    'WORKER_ALLOW_PRIVATE_URLS', 'CLEANUP_AFTER_MS', 'MAX_CONCURRENT_JOBS',
    'RATE_LIMIT_MAX', 'COOKIE_SECURE', 'DASHBOARD_ROUTE_LOGS', 'SCREENSHOT_MODE',
    'SS_RENDER_DELAY', 'SS_APP_READY_TIMEOUT', 'MUSIC_MAX_QUEUE_SIZE', 'MUSIC_HISTORY_LIMIT',
    'TOKEN_1', 'TOKEN_2', 'TOKEN_3', 'TOKEN_4', 'WEBHOOK', 'AI_API', 'NVIDIA_API_KEY', 'HF_TOKEN', 'WORKER_SECRET'
  ];

  const lines = ['╭─ ENV STATUS'];
  for (const key of keys) lines.push(`│ ${key.padEnd(32)}: ${envStatus(key)}`);
  lines.push('╰ secret values are hidden');
  return lines;
}

function buildAccounts(client) {
  const current = getAccountIndex(null, client);
  const lines = ['╭─ ACCOUNT FEATURE MATRIX', '│ Account  Music AI Reaction Mirror AutoMsg TimedMsg Prefix'];

  for (let i = 1; i <= Number(process.env.MAX_ACCOUNTS || 10); i++) {
    const token = process.env[`TOKEN_${i}`];
    if (!token && i > 4) continue;
    const prefix = process.env[`PREFIX_${i}`] || '-';
    const mark = String(i) === String(current) ? '*' : ' ';
    lines.push(
      `│ ${mark}${String(i).padEnd(7)} ${featureState('DISABLE_MUSIC_ACCOUNTS', i).padEnd(5)} ` +
      `${featureState('DISABLE_AI_ACCOUNTS', i).padEnd(2)} ` +
      `${featureState('DISABLE_REACTION_ACCOUNTS', i).padEnd(8)} ` +
      `${featureState('DISABLE_MIRROR_ACCOUNTS', i).padEnd(6)} ` +
      `${featureState('DISABLE_AUTOMSG_ACCOUNTS', i).padEnd(7)} ` +
      `${featureState('DISABLE_TIMEDMSG_ACCOUNTS', i).padEnd(8)} ${prefix}`
    );
  }

  lines.push('╰ * = current account');
  return lines;
}

function buildJsonHealth() {
  const health = jsonHealth();
  const lines = [
    '╭─ JSON DATA HEALTH',
    `│ Total : ${health.total}`,
    `│ OK    : ${health.ok}`,
    `│ Bad   : ${health.bad}`,
  ];

  if (health.badFiles.length) {
    lines.push('│', '├ Broken files');
    for (const file of health.badFiles.slice(0, 15)) lines.push(`│ - ${file}`);
    if (health.badFiles.length > 15) lines.push(`│ ... +${health.badFiles.length - 15} more`);
  }

  lines.push('╰');
  return lines;
}

async function buildFull(message, client) {
  return [
    ...(await buildCompact(message, client)),
    '',
    ...(await buildStorage()),
    '',
    ...(await buildWorker()),
    '',
    ...buildCommands(client),
    '',
    ...buildAccounts(client),
    '',
    ...buildJsonHealth()
  ];
}

async function sendLines(message, lines, editMessage = null) {
  const chunks = chunkLines(lines);
  if (editMessage && chunks[0]) {
    await editMessage.edit(codeBlock(chunks.shift()));
  }
  for (const chunk of chunks) await message.channel.send(codeBlock(chunk));
}

module.exports = {
  name: 'stats',
  aliases: ['stat', 'sys', 'sysinfo'],
  description: 'Dashboard-style runtime/account/worker/storage stats',
  async execute(message, args, client) {
    const mode = String(args?.[0] || 'compact').toLowerCase();
    const loading = await message.reply(codeBlock('Collecting stats...'));

    try {
      let lines;
      if (['full', 'all'].includes(mode)) lines = await buildFull(message, client);
      else if (['storage', 'disk'].includes(mode)) lines = await buildStorage();
      else if (['worker', 'jobs'].includes(mode)) lines = await buildWorker();
      else if (['commands', 'cmds'].includes(mode)) lines = buildCommands(client);
      else if (['env', 'config'].includes(mode)) lines = buildEnv();
      else if (['accounts', 'acc'].includes(mode)) lines = buildAccounts(client);
      else if (['json', 'data'].includes(mode)) lines = buildJsonHealth();
      else lines = await buildCompact(message, client);

      return sendLines(message, lines, loading);
    } catch (err) {
      console.error('[Stats Command Error]', err);
      return loading.edit(codeBlock(`Stats gagal: ${err.message}`));
    }
  }
};

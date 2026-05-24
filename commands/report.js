const os = require('os');
const path = require('path');
const worker = require('../utils/workerClient');
const statusManager = require('./statusManager');
const { dirSizeBytes, diskUsageForContainer } = require('../dashboard/utils/storageStats');

function codeBlock(text) {
  return '```txt\n' + String(text || '').slice(0, 1900) + '\n```';
}

function bytes(n) {
  n = Number(n || 0);
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

function duration(sec) {
  sec = Math.floor(Number(sec) || 0);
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
  return `${((used / total) * 100).toFixed(1)}%`;
}

function statusLabel(status) {
  const labels = {
    online: 'Online',
    idle: 'Idle',
    dnd: 'Do not disturb',
    invisible: 'Invisible',
    offline: 'Offline'
  };
  return labels[status] || status || 'Unknown';
}

function wsStatusName(code) {
  const map = {
    0: 'Ready',
    1: 'Connecting',
    2: 'Reconnecting',
    3: 'Idle',
    4: 'Nearly',
    5: 'Disconnected',
    6: 'Waiting for guilds',
    7: 'Identifying',
    8: 'Resuming'
  };
  return map[code] || `Code ${code}`;
}

async function processCpuSample(sampleMs = 150) {
  const startUsage = process.cpuUsage();
  const start = Date.now();
  await new Promise((resolve) => setTimeout(resolve, sampleMs));
  const diff = process.cpuUsage(startUsage);
  const elapsedUs = Math.max(1, (Date.now() - start) * 1000);
  return Math.round(((diff.user + diff.system) / elapsedUs) * 1000) / 10;
}

function getSystemSnapshot() {
  const mem = process.memoryUsage();
  const totalRam = os.totalmem();
  const freeRam = os.freemem();
  const usedRam = totalRam - freeRam;
  const projectRoot = path.resolve(__dirname, '..');
  const dashboardDir = path.join(projectRoot, 'dashboard');
  const disk = diskUsageForContainer(projectRoot);

  return {
    mem,
    ram: { total: totalRam, used: usedRam, free: freeRam, percent: totalRam ? (usedRam / totalRam) * 100 : 0 },
    disk,
    storage: {
      workerOutputs: dirSizeBytes(path.join(projectRoot, 'worker', 'outputs'), 3),
      playwrightCache: dirSizeBytes(path.join(projectRoot, '.cache', 'ms-playwright'), 4),
      uploads: dirSizeBytes(path.join(dashboardDir, 'public', 'uploads'), 4),
      data: dirSizeBytes(path.join(projectRoot, 'data'), 4),
    }
  };
}

async function getWorkerSummary() {
  if (!worker.isConfigured()) {
    return { status: 'not configured', latency: '-', queue: '-' };
  }

  const started = Date.now();

  try {
    const health = await worker.getHealth();
    const latency = Date.now() - started;
    let queue = '-';

    try {
      const jobs = await worker.listJobs({ limit: 100 });
      const list = Array.isArray(jobs.jobs) ? jobs.jobs : [];
      const counts = list.reduce((acc, job) => {
        const key = job.status || 'unknown';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      queue = `${counts.running || 0} running / ${counts.pending || 0} pending / ${counts.done || 0} done / ${counts.failed || 0} failed`;
    } catch {
      queue = 'unavailable';
    }

    return {
      status: health?.status || (health?.success ? 'online' : 'online'),
      latency: `${latency}ms`,
      queue
    };
  } catch (err) {
    return { status: `offline (${err.message})`, latency: '-', queue: '-' };
  }
}

function getClientSnapshot(client) {
  const accountIndex = client?.accountIndex || client?._accountIndex || 1;
  const statusData = statusManager.loadData(accountIndex);
  const ping = client?.ws?.ping;
  const latency = typeof ping === 'number' && ping >= 0 ? `${ping}ms` : 'N/A';

  return {
    accountIndex,
    username: client?.user?.tag || client?.user?.username || 'unknown',
    userId: client?.user?.id || 'unknown',
    prefix: client?.prefix || process.env[`PREFIX_${accountIndex}`] || process.env.PREFIX || '!',
    uptime: Math.floor((client?.uptime || 0) / 1000),
    latency,
    rawLatency: typeof ping === 'number' ? ping : -1,
    guilds: client?.guilds?.cache?.size || 0,
    commands: client?.commands?.size || 0,
    status: statusData.status || client?.presence?.status || 'online',
    customStatus: statusData.custom_status || '',
    emoji: statusData.emoji || '',
    connected: client?.ws?.status === 0,
    wsStatus: wsStatusName(client?.ws?.status)
  };
}

module.exports = {
  name: 'report',
  aliases: ['status'],
  description: 'Dashboard-matched bot/server/worker health report',
  async execute(message, args, client) {
    const statusMsg = await message.reply(codeBlock('Generating dashboard-matched report...'));

    try {
      const [workerInfo, cpuUsage] = await Promise.all([
        getWorkerSummary(),
        processCpuSample().catch(() => null)
      ]);

      const bot = getClientSnapshot(client);
      const sys = getSystemSnapshot();
      const heapPct = sys.mem.heapTotal ? (sys.mem.heapUsed / sys.mem.heapTotal) * 100 : 0;
      const now = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false });

      const customLine = bot.customStatus
        ? `│ Custom      : ${bot.emoji ? `${bot.emoji} ` : ''}${bot.customStatus}\n`
        : '';

      const report =
`╭─ HYMN+ DASHBOARD STATUS
│
├ Account
│ Account     : ${bot.accountIndex}
│ User        : ${bot.username}
│ User ID     : ${bot.userId}
│ Prefix      : ${bot.prefix}
│ Status      : ${statusLabel(bot.status)}
${customLine}│ Connected   : ${bot.connected ? 'Yes' : 'No'} (${bot.wsStatus})
│ Uptime      : ${duration(bot.uptime)}
│ Latency     : ${bot.latency}
│ Servers     : ${bot.guilds}
│ Commands    : ${bot.commands}
│
├ System Stats
│ Process CPU : ${cpuUsage === null ? 'N/A' : `${cpuUsage}%`}
│ RAM Usage   : ${bytes(sys.ram.used)} / ${bytes(sys.ram.total)} (${percent(sys.ram.used, sys.ram.total)})
│ Heap        : ${bytes(sys.mem.heapUsed)} / ${bytes(sys.mem.heapTotal)} (${heapPct.toFixed(1)}%)
│ RSS Memory  : ${bytes(sys.mem.rss)}
│ Disk Usage  : ${bytes(sys.disk.used)} / ${bytes(sys.disk.total)} (${sys.disk.percent}%)
│ Node Uptime : ${duration(process.uptime())}
│ OS          : ${os.type()} ${os.release()}
│ Node        : ${process.version}
│
├ Storage
│ Worker Out  : ${bytes(sys.storage.workerOutputs)}
│ Browser     : ${bytes(sys.storage.playwrightCache)}
│ Uploads     : ${bytes(sys.storage.uploads)}
│ Data Folder : ${bytes(sys.storage.data)}
│
├ Worker
│ Status      : ${workerInfo.status}
│ Latency     : ${workerInfo.latency}
│ Queue       : ${workerInfo.queue}
│
╰ Generated   : ${now} WIB`;

      return statusMsg.edit(codeBlock(report));
    } catch (err) {
      console.error('[Report Command Error]', err);
      return statusMsg.edit(codeBlock('Report gagal. Cek console.'));
    }
  }
};

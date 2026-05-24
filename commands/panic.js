const fs = require('fs');
const path = require('path');
const os = require('os');
const { cleanDirectoryContents, fmtBytes } = require('../utils/wowUtils');

const CLEAN_DIRS = [
  'cache',
  'tmp',
  'temp',
  'downloads',
  'worker/tmp',
  'worker/output',
  'worker/downloads',
  'worker/cache'
];

function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const item of fs.readdirSync(dir)) {
    const p = path.join(dir, item);
    try {
      const s = fs.statSync(p);
      total += s.isDirectory() ? dirSize(p) : s.size;
    } catch (_) {}
  }
  return total;
}

function countCommands() {
  const dir = path.join(process.cwd(), 'commands');
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter(f => f.endsWith('.js')).length;
}

async function workerHealth() {
  try {
    const worker = require('../utils/workerClient');
    if (!worker?.isConfigured()) return 'not configured';
    const h = await worker.getHealth();
    return h?.status || h?.success ? 'online' : JSON.stringify(h).slice(0, 80);
  } catch (e) {
    return 'failed: ' + e.message;
  }
}

async function workerCleanup() {
  try {
    const worker = require('../utils/workerClient');
    if (!worker?.isConfigured()) return 'skipped';
    const r = await worker.cleanupJobs();
    return r?.success === false ? 'failed' : 'ok';
  } catch (e) {
    return 'failed: ' + e.message;
  }
}

module.exports = {
  name: 'panic',
  description: 'Emergency cleanup + system diagnostic',
  async execute(message, args, client) {
    const dry = args.includes('--dry') || args.includes('dry');
    const status = await message.channel.send(`\`\`\`⚠️ PANIC MODE ${dry ? '(dry run)' : ''}: checking system...\`\`\``);

    try {
      const memBefore = process.memoryUsage();
      const healthBefore = await workerHealth();
      const cleanupWorker = dry ? 'dry-run' : await workerCleanup();

      const cleaned = [];
      if (!dry) {
        for (const dir of CLEAN_DIRS) cleaned.push(cleanDirectoryContents(dir));
      } else {
        for (const dir of CLEAN_DIRS) {
          const full = path.join(process.cwd(), dir);
          cleaned.push({ dir, count: fs.existsSync(full) ? fs.readdirSync(full).length : 0, bytes: fs.existsSync(full) ? dirSize(full) : 0, skipped: !fs.existsSync(full) });
        }
      }

      if (!dry && typeof global.gc === 'function') {
        try { global.gc(); } catch (_) {}
      }

      const memAfter = process.memoryUsage();
      const rootSize = dirSize(process.cwd());
      const deletedFiles = cleaned.reduce((a, x) => a + (x.count || 0), 0);
      const deletedBytes = cleaned.reduce((a, x) => a + (x.bytes || 0), 0);
      const top = cleaned.map(x => `${x.skipped ? 'skip' : 'clean'} ${x.dir}: ${x.count || 0}`).join('\n  ');

      let out = '';
      out += '╭─[ PANIC REPORT ]────────────────────╮\n\n';
      out += `  Mode        : ${dry ? 'dry-run' : 'live cleanup'}\n`;
      out += `  Worker      : ${healthBefore}\n`;
      out += `  Job cleanup : ${cleanupWorker}\n`;
      out += `  Deleted     : ${deletedFiles} items / ${fmtBytes(deletedBytes)}\n`;
      out += `  RSS before  : ${fmtBytes(memBefore.rss)}\n`;
      out += `  RSS after   : ${fmtBytes(memAfter.rss)}\n`;
      out += `  Heap used   : ${fmtBytes(memAfter.heapUsed)}\n`;
      out += `  Project     : ${fmtBytes(rootSize)}\n`;
      out += `  Commands    : ${countCommands()}\n`;
      out += `  Uptime      : ${Math.round(process.uptime())}s\n`;
      out += `  Node        : ${process.version}\n`;
      out += `  Platform    : ${os.platform()} ${os.arch()}\n\n`;
      out += '  Clean dirs:\n  ' + top.slice(0, 900) + '\n\n';
      out += '╰─────────────────────────────────────╯';

      await status.edit(`\`\`\`\n${out}\n\`\`\``).catch(() => {});
    } catch (e) {
      console.error('[panic] error:', e);
      await status.edit(`\`\`\`❌ Panic failed: ${e.message}\`\`\``).catch(() => {});
    }
  }
};

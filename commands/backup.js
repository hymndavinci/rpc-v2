/**
 * backup.js — Hymn+ clean backup command.
 * Runtime-only archive, small output, quiet console logs by default.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = process.cwd();
const BACKUP_DIR = path.join(ROOT, process.env.BACKUP_DIR || 'backups');

const DEFAULT_SEND_LIMIT_MB = 25;
const MAX_KEEP = 50;
const MAX_ARCHIVE_SECONDS = 300;

const ROOT_FILES = [
    '.env',
    '.env.local',
    '.env.production',
    'index.js',
    'start.js',
    'boot.js',
    'logger.js',
    'uptimeMonitor.js',
    'package.json',
    'package-lock.json',
];

const RUNTIME_DIRS = [
    'commands',
    'dashboard',
    'utils',
    'music',
    'quests',
    'cloner',
    'worker',
    'bin',
    'data',
];

const OPTIONAL_DIRS = [
    'config',
    'database',
    'db',
    'storage',
    'sessions',
    'cookies',
    'src',
    'routes',
    'views',
    'public',
    'events',
];

const CORE_DIRS = [
    'commands',
    'dashboard',
    'utils',
    'music',
    'quests',
    'cloner',
    'worker',
    'bin',
    'data',
];

const EXCLUDE_PATTERNS = [
    'node_modules',
    '.git',
    '.cache',
    '.cache/ms-playwright',
    '.npm',
    'backups',
    'backup',
    'cache',
    'tmp',
    'temp',
    'dist',
    'build',
    '.next',
    'coverage',
    'downloads',
    'download',
    'uploads/tmp',
    'uploads/temp',
    'worker/tmp',
    'worker/temp',
    'worker/output',
    'worker/outputs',
    'worker/downloads',
    'worker/data/jobs.json',
    'dashboard/public/uploads/tmp',
    'docs',
    'scripts',
    '*.log',
    '*.txt',
    '*.md',
    '*.tar.gz',
    '*.tgz',
    '*.zip',
    '*.7z',
    '*.rar',
    '*.tmp',
    '*.bak',
    '*.old',
    '*.cache',
    'core',
    'core.*',
];

function ensureDir(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
    if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(2)} KB`;
    return `${n} B`;
}

function makeStamp() {
    const d = new Date();
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function existsRel(relPath) {
    return fs.existsSync(path.join(ROOT, relPath));
}

function getExistingPaths(mode) {
    const dirs = mode === 'core' ? CORE_DIRS : [...RUNTIME_DIRS, ...OPTIONAL_DIRS];
    const paths = [...ROOT_FILES, ...dirs].filter(existsRel);
    return [...new Set(paths)];
}

function getMissingOptional(mode) {
    const dirs = mode === 'core' ? [] : OPTIONAL_DIRS;
    return [...ROOT_FILES, ...dirs].filter((p) => !existsRel(p));
}

function ownerAllowed(userId) {
    const raw = process.env.OWNER_IDS || process.env.OWNER_ID || '';
    const owners = raw.split(',').map((x) => x.trim()).filter(Boolean);
    if (!owners.length) return true;
    return owners.includes(String(userId));
}

async function safeEdit(msg, text) {
    try {
        if (msg && typeof msg.edit === 'function') return await msg.edit(text);
    } catch (_) {}
}

function getRelativeFileCount(paths) {
    let count = 0;

    function walk(abs) {
        if (!fs.existsSync(abs)) return;
        const stat = fs.statSync(abs);
        if (stat.isFile()) {
            count += 1;
            return;
        }
        if (!stat.isDirectory()) return;
        for (const entry of fs.readdirSync(abs)) walk(path.join(abs, entry));
    }

    for (const rel of paths) walk(path.join(ROOT, rel));
    return count;
}

function runCommand(cmd, args, cwd, onLog) {
    return new Promise((resolve, reject) => {
        const verbose = process.env.BACKUP_VERBOSE === '1' || process.env.BACKUP_VERBOSE === 'true';
        if (verbose) onLog(`[backup] ${cmd} ${args.join(' ')}`);

        const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            child.kill('SIGKILL');
            reject(new Error(`Backup timeout (>${MAX_ARCHIVE_SECONDS}s)`));
        }, MAX_ARCHIVE_SECONDS * 1000);

        child.stdout.on('data', (c) => { stdout += c.toString(); });
        child.stderr.on('data', (c) => { stderr += c.toString(); });

        child.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
        });

        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);

            const out = stdout.trim();
            const err = stderr.trim();
            if (verbose && out) onLog(`[stdout] ${out.slice(0, 500)}`);
            if (err && (verbose || code !== 0)) onLog(`[stderr] ${err.slice(0, 800)}`);

            if (code === 0) return resolve();
            reject(new Error(err || `exit code ${code}`));
        });
    });
}

function runTarGz(outputPath, includePaths, onLog) {
    const args = [
        '-czf', outputPath,
        ...EXCLUDE_PATTERNS.map((x) => `--exclude=${x}`),
        ...includePaths,
    ];
    return runCommand('tar', args, ROOT, onLog);
}

function runZip(outputPath, includePaths, onLog) {
    const excludeArgs = [];
    for (const pat of EXCLUDE_PATTERNS) {
        excludeArgs.push('-x', pat, '-x', `${pat}/*`, '-x', `*/${pat}`, '-x', `*/${pat}/*`);
    }
    const args = ['-r', outputPath, ...includePaths, ...excludeArgs];
    return runCommand('zip', args, ROOT, onLog);
}

async function createBackup(mode = 'full', format = 'tar.gz', onLog = () => {}) {
    ensureDir(BACKUP_DIR);

    const safeMode = mode === 'core' ? 'core' : 'full';
    const includePaths = getExistingPaths(safeMode);
    if (!includePaths.length) throw new Error('Tidak ada path backup yang ditemukan.');

    const ext = format === 'zip' ? 'zip' : 'tar.gz';
    const name = `hymnplus-${safeMode}-backup-${makeStamp()}.${ext}`;
    const filePath = path.join(BACKUP_DIR, name);
    const startedAt = Date.now();
    const fileCount = getRelativeFileCount(includePaths);

    onLog(`[backup] ${safeMode} .${ext} -> ${path.relative(ROOT, filePath)}`);
    onLog(`[backup] include ${includePaths.length} path(s), about ${fileCount} file(s)`);

    if (format === 'zip') await runZip(filePath, includePaths, onLog);
    else await runTarGz(filePath, includePaths, onLog);

    if (!fs.existsSync(filePath)) throw new Error('File backup tidak ditemukan setelah proses selesai.');
    const stat = fs.statSync(filePath);
    if (!stat.size) throw new Error('Backup selesai tapi ukuran file 0 B.');

    const durationMs = Date.now() - startedAt;
    onLog(`[backup] done ${formatBytes(stat.size)} in ${(durationMs / 1000).toFixed(1)}s`);

    return {
        name,
        filePath,
        size: stat.size,
        format: ext,
        mode: safeMode,
        includePaths,
        missingOptional: getMissingOptional(safeMode),
        excludePatterns: EXCLUDE_PATTERNS,
        fileCount,
        durationMs,
    };
}

function listBackups(limit = 10) {
    ensureDir(BACKUP_DIR);
    return fs.readdirSync(BACKUP_DIR)
        .filter((n) => /backup.*\.(tar\.gz|zip)$/i.test(n))
        .map((n) => {
            const fp = path.join(BACKUP_DIR, n);
            const stat = fs.statSync(fp);
            return { name: n, filePath: fp, size: stat.size, mtimeMs: stat.mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, Math.min(Number(limit) || 10, 50));
}

function cleanBackups(keep = 5) {
    ensureDir(BACKUP_DIR);
    const safeKeep = Math.max(1, Math.min(MAX_KEEP, Number(keep) || 5));
    const all = fs.readdirSync(BACKUP_DIR)
        .filter((n) => /backup.*\.(tar\.gz|zip)$/i.test(n))
        .map((n) => {
            const fp = path.join(BACKUP_DIR, n);
            const stat = fs.statSync(fp);
            return { name: n, filePath: fp, size: stat.size, mtimeMs: stat.mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

    const removed = [];
    for (const item of all.slice(safeKeep)) {
        try {
            fs.unlinkSync(item.filePath);
            removed.push(item);
        } catch (err) {
            console.error('[backup clean]', item.filePath, err.message);
        }
    }
    return { keep: safeKeep, removed };
}

function shortList(items, max = 12) {
    if (!items.length) return '-';
    const head = items.slice(0, max).join(', ');
    const extra = items.length > max ? `, +${items.length - max} more` : '';
    return head + extra;
}

function backupInfoText(b) {
    const hasBoot = b.includePaths.includes('boot.js');
    const hasEnv = b.includePaths.some((p) => p.startsWith('.env'));

    return [
        'HYMN+ BACKUP OK',
        '',
        `File     : ${b.name}`,
        `Mode     : ${b.mode}`,
        `Format   : .${b.format}`,
        `Size     : ${formatBytes(b.size)}`,
        `Duration : ${(b.durationMs / 1000).toFixed(1)}s`,
        `Includes : ${b.includePaths.length} path(s), ~${b.fileCount} file(s)`,
        `Boot     : ${hasBoot ? 'boot.js included' : 'boot.js missing'}`,
        `Env      : ${hasEnv ? '.env included' : '.env missing'}`,
        '',
        `Included : ${shortList(b.includePaths)}`,
        `Skipped  : ${shortList(b.missingOptional, 8)}`,
        '',
        'Restore:',
        '  tar -xzf <file>.tar.gz -C /home/container',
        '  Main file / CMD_RUN: node boot.js',
        '',
        'Excluded heavy files:',
        '  node_modules, .cache, backups, worker/outputs, downloads, logs, archives',
        '',
        'PRIVATE: backup may contain .env / token / session data.',
    ].join('\n');
}

async function sendBackupFile(message, backup, status) {
    const maxBytes = Number(process.env.BACKUP_SEND_LIMIT_MB || DEFAULT_SEND_LIMIT_MB) * 1024 * 1024;
    const infoText = backupInfoText(backup);

    if (backup.size > maxBytes) {
        return safeEdit(
            status,
            '```txt\n' + infoText
            + `\n\nNOT SENT: ${formatBytes(backup.size)} > Discord limit ${formatBytes(maxBytes)}.\n`
            + `Local path: ${path.relative(ROOT, backup.filePath)}\n` + '```',
        );
    }

    await message.reply({
        content: '```txt\nBackup file attached. Keep it private.\n```',
        files: [backup.filePath],
    });
    return safeEdit(status, `\`\`\`txt\n${infoText}\n\`\`\``);
}

function helpText() {
    return [
        'BACKUP COMMAND',
        '',
        'backup               -> full backup .tar.gz + send',
        'backup --zip         -> full backup .zip + send',
        'backup local         -> full backup, local only',
        'backup core          -> core backup only',
        'backup core --zip    -> core backup .zip',
        'backup list          -> show last 10 backups',
        'backup clean [n]     -> keep newest n backups, default 5',
        'backup check         -> show include/exclude audit only',
        'backup help          -> this help',
        '',
        'ENV:',
        '  BACKUP_SEND_LIMIT_MB=25',
        '  BACKUP_DIR=backups',
        '  BACKUP_VERBOSE=1',
        '  OWNER_ID=discord_user_id',
        '  OWNER_IDS=id1,id2',
    ].join('\n');
}

function backupCheckText(mode = 'full') {
    const safeMode = mode === 'core' ? 'core' : 'full';
    const includePaths = getExistingPaths(safeMode);
    const missingOptional = getMissingOptional(safeMode);
    const fileCount = getRelativeFileCount(includePaths);

    return [
        'BACKUP CHECK',
        '',
        `Mode     : ${safeMode}`,
        `Includes : ${includePaths.length} path(s), ~${fileCount} file(s)`,
        '',
        `Included : ${shortList(includePaths, 30)}`,
        `Skipped  : ${shortList(missingOptional, 20)}`,
        '',
        'Heavy excluded:',
        'node_modules, .cache, backups, worker/outputs, downloads, archives, logs',
    ].join('\n');
}

async function execute(message, args = []) {
    if (!ownerAllowed(message.author.id)) {
        return message.reply('```txt\nOwner only.\n```');
    }

    const flags = args.filter((a) => a.startsWith('-'));
    const plainArgs = args.filter((a) => !a.startsWith('-'));
    const useZip = flags.includes('--zip') || flags.includes('-z');

    const sub = String(plainArgs[0] || 'send').toLowerCase();
    const sub2 = String(plainArgs[1] || '').toLowerCase();

    if (['help', '-h', '--help'].includes(sub)) {
        return message.reply(`\`\`\`txt\n${helpText()}\n\`\`\``);
    }

    if (sub === 'check' || sub === 'audit') {
        const mode = sub2 === 'core' ? 'core' : 'full';
        return message.reply(`\`\`\`txt\n${backupCheckText(mode)}\n\`\`\``);
    }

    if (sub === 'list') {
        const rows = listBackups(10);
        if (!rows.length) return message.reply('```txt\nNo backups found.\n```');
        const lines = rows.map((x, i) => (
            `${String(i + 1).padStart(2)}. ${x.name}\n    ${formatBytes(x.size)} — ${new Date(x.mtimeMs).toLocaleString('id-ID')}`
        ));
        return message.reply(`\`\`\`txt\nBACKUP LIST (${rows.length})\n\n${lines.join('\n')}\n\`\`\``);
    }

    if (sub === 'clean') {
        const keep = Number(plainArgs[1]) || 5;
        const result = cleanBackups(keep);
        const rmText = result.removed.length
            ? result.removed.map((r) => `  - ${r.name} (${formatBytes(r.size)})`).join('\n')
            : '  - none';
        return message.reply(
            `\`\`\`txt\nBACKUP CLEAN OK\nKeep    : ${result.keep}\nRemoved : ${result.removed.length}\n${rmText}\n\`\`\``
        );
    }

    const mode = sub === 'core' ? 'core' : 'full';
    const format = useZip ? 'zip' : 'tar.gz';
    const shouldSend = !(sub === 'local' || sub2 === 'local');

    const status = await message.reply(`\`\`\`txt\nCreating ${mode} backup (.${format})...\n\`\`\``);
    const logs = [];
    const onLog = (line) => {
        logs.push(line);
        console.log(line);
    };

    try {
        const backup = await createBackup(mode, format, onLog);
        if (!shouldSend) {
            return safeEdit(status, `\`\`\`txt\n${backupInfoText(backup)}\n\nLocal only: ${path.relative(ROOT, backup.filePath)}\n\`\`\``);
        }
        return await sendBackupFile(message, backup, status);
    } catch (err) {
        console.error('[backup] Error:', err);
        const tail = logs.slice(-6).join('\n');
        const errMsg = ['BACKUP FAILED', '', `Error: ${err.message}`, tail ? `\nLast log:\n${tail}` : ''].join('\n');
        return safeEdit(status, `\`\`\`txt\n${errMsg.slice(0, 1800)}\n\`\`\``);
    }
}

module.exports = {
    name: 'backup',
    aliases: ['bk', 'fullbackup'],
    category: 'owner',
    description: 'Create clean project backup (.tar.gz or --zip), runtime-only and boot.js ready.',
    usage: 'backup [send|local|core|list|clean|check|help] [--zip]',
    execute,
    run: execute,
};

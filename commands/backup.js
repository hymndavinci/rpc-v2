/**
 * backup.js — Hymn+ clean backup command.
 * Runtime-only archive, small output, quiet console logs by default.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BACKUP_DIR = path.resolve(ROOT, process.env.BACKUP_DIR || 'backups');

let backupInFlight = false;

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
    'web',
    'streaming',
    'events',
    'farming',
    'src',
];

const OPTIONAL_DIRS = [
    'config',
    'database',
    'db',
    'storage',
    'sessions',
    'cookies',
    'routes',
    'views',
    'public',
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
    'web',
    'streaming',
    'events',
    'farming',
    'src',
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
    'runtime-cache',
    'stream-cache',
    'tmp',
    'temp',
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
    // Binary yt-dlp berukuran besar (~40 MB) dan mudah diunduh ulang — tidak perlu ikut arsip backup.
    'bin/yt-dlp',
    'bin/yt-dlp.exe',
    // Cache sementara runtime/stream tidak perlu ikut backup.
    'data/runtime-cache',
    'data/stream-cache',
    // activity_log.json menyimpan ISI PESAN lengkap (termasuk token yang
    // tidak sengaja ditempel di chat) — jangan pernah ikut ter-backup (#2).
    'data/activity_log.json',
    'dashboard/public/uploads/tmp',
    'docs',
    'scripts',
    'agent-skills',
    '*.log',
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
    const suffix = crypto.randomBytes(2).toString('hex');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}-${suffix}`;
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

function ownerAllowed(userId, message) {
    // 1. Akun bot sendiri yang mengetik command
    if (message && message.client && message.client.user && message.client.user.id === String(userId)) {
        return true;
    }

    // 2. Cek ALLOWED_USERS dari allowedManager
    try {
        const allowedManager = require('./allowedManager');
        if (allowedManager.isAllowed(String(userId))) return true;
    } catch (_) {}

    // 3. Cek OWNER_IDS / OWNER_ID dari .env
    const raw = process.env.OWNER_IDS || process.env.OWNER_ID || '';
    const owners = raw.split(',').map((x) => x.trim()).filter(Boolean);
    if (owners.includes(String(userId))) return true;

    return false;
}

async function safeEdit(msg, text) {
    try {
        if (msg && typeof msg.edit === 'function') return await msg.edit(text);
    } catch (_) {}
}

const EXCLUDED_COUNT_DIRS = new Set([
    'node_modules',
    '.git',
    '.cache',
    '.npm',
    'backups',
    'backup',
    'cache',
    'runtime-cache',
    'stream-cache',
    'tmp',
    'temp',
    'build',
    '.next',
    'coverage',
    'downloads',
    'download',
    'outputs',
    'output',
    'docs',
    'scripts',
    'agent-skills',
]);

function getRelativeFileCount(paths) {
    let count = 0;

    function walk(abs) {
        let stat;
        try {
            stat = fs.lstatSync(abs);
        } catch {
            return;
        }
        if (stat.isSymbolicLink()) return;
        if (stat.isFile()) {
            count += 1;
            return;
        }
        if (!stat.isDirectory()) return;
        const base = path.basename(abs);
        if (EXCLUDED_COUNT_DIRS.has(base)) return;
        let entries;
        try {
            entries = fs.readdirSync(abs);
        } catch {
            return;
        }
        for (const entry of entries) walk(path.join(abs, entry));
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

// ── Enkripsi backup (#2) ────────────────────────────────────────────────────
// Format file `.enc` (streaming, cocok untuk arsip besar):
//   [0..8)    magic "HPBKENC1"
//   [8..24)   salt scrypt (16 byte acak)
//   [24..36)  IV AES-GCM (12 byte acak)
//   [36..N-16) ciphertext AES-256-GCM
//   [N-16..N) auth tag GCM (16 byte)
// Kunci: scrypt(passphrase, salt, N=16384, r=8, p=1, 32 byte).
// Enkripsi zip bawaan TIDAK dipakai (ZipCrypto lemah, AES ZipCrypt tidak
// didukung `zip` CLI). Passphrase TIDAK PERNAH disimpan — tidak di backup,
// kode, .env, maupun log. Spesifikasi lengkap: docs/backup-encryption.md.
const ENC_MAGIC = Buffer.from('HPBKENC1', 'ascii');
const ENC_SALT_LEN = 16;
const ENC_IV_LEN = 12;
const ENC_TAG_LEN = 16;
const ENC_HEADER_LEN = ENC_MAGIC.length + ENC_SALT_LEN + ENC_IV_LEN; // 36
const ENC_MIN_PASSPHRASE_LEN = 8;
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function assertPassphrase(passphrase) {
    if (typeof passphrase !== 'string' || passphrase.length < ENC_MIN_PASSPHRASE_LEN) {
        throw new Error(
            `Passphrase wajib diisi (minimal ${ENC_MIN_PASSPHRASE_LEN} karakter). ` +
            'Backup berisi .env sehingga tidak boleh dibuat tanpa enkripsi. ' +
            'Contoh: !backup --pass <passphrase-rahasia-anda>'
        );
    }
}

function deriveKey(passphrase, salt) {
    return crypto.scryptSync(passphrase, salt, 32, SCRYPT_OPTS);
}

function encryptFile(inputPath, outputPath, passphrase) {
    assertPassphrase(passphrase);
    const salt = crypto.randomBytes(ENC_SALT_LEN);
    const iv = crypto.randomBytes(ENC_IV_LEN);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
    return new Promise((resolve, reject) => {
        const input = fs.createReadStream(inputPath);
        const output = fs.createWriteStream(outputPath);
        let settled = false;
        const fail = (err) => {
            if (settled) return;
            settled = true;
            try { input.destroy(); } catch (_) {}
            try { output.destroy(); } catch (_) {}
            try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
            reject(err);
        };
        output.write(Buffer.concat([ENC_MAGIC, salt, iv]));
        input.on('error', fail);
        cipher.on('error', fail);
        output.on('error', fail);
        output.on('finish', () => { if (!settled) { settled = true; resolve(); } });
        // Tag GCM baru tersedia setelah cipher selesai — tulis di akhir file.
        cipher.on('end', () => {
            try { output.end(cipher.getAuthTag()); }
            catch (err) { fail(err); }
        });
        input.pipe(cipher).pipe(output, { end: false });
    });
}

function decryptFile(inputPath, outputPath, passphrase) {
    assertPassphrase(passphrase);
    const stat = fs.statSync(inputPath);
    if (stat.size <= ENC_HEADER_LEN + ENC_TAG_LEN) {
        throw new Error('File backup terenkripsi tidak valid (terlalu kecil).');
    }
    const fd = fs.openSync(inputPath, 'r');
    try {
        const header = Buffer.alloc(ENC_HEADER_LEN);
        fs.readSync(fd, header, 0, ENC_HEADER_LEN, 0);
        if (!header.subarray(0, ENC_MAGIC.length).equals(ENC_MAGIC)) {
            throw new Error(
                'Format file tidak dikenali — bukan backup terenkripsi Hymn+. ' +
                'Bila ini backup plaintext lama (.tar.gz/.zip tanpa .enc), ' +
                'ekstrak langsung dengan tar/unzip; file itu TIDAK terenkripsi.'
            );
        }
        const salt = header.subarray(ENC_MAGIC.length, ENC_MAGIC.length + ENC_SALT_LEN);
        const iv = header.subarray(ENC_MAGIC.length + ENC_SALT_LEN, ENC_HEADER_LEN);
        const tag = Buffer.alloc(ENC_TAG_LEN);
        fs.readSync(fd, tag, 0, ENC_TAG_LEN, stat.size - ENC_TAG_LEN);
        const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
        decipher.setAuthTag(tag);
        return new Promise((resolve, reject) => {
            const input = fs.createReadStream(inputPath, {
                start: ENC_HEADER_LEN,
                end: stat.size - ENC_TAG_LEN - 1,
            });
            const output = fs.createWriteStream(outputPath);
            let settled = false;
            const fail = () => {
                if (settled) return;
                settled = true;
                try { input.destroy(); } catch (_) {}
                try { output.destroy(); } catch (_) {}
                // Hapus output parsial — jangan tinggalkan arsip setengah
                // terdekripsi yang bisa disangka utuh.
                try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
                reject(new Error('Dekripsi gagal — passphrase salah atau file rusak/terpotong.'));
            };
            input.on('error', fail);
            decipher.on('error', fail);
            output.on('error', fail);
            output.on('finish', () => { if (!settled) { settled = true; resolve(); } });
            input.pipe(decipher).pipe(output);
        });
    } finally {
        fs.closeSync(fd);
    }
}

async function createBackup(mode = 'full', format = 'tar.gz', onLog = () => {}) {
    if (backupInFlight) {
        const err = new Error('Backup sedang berjalan. Tunggu sampai selesai.');
        err.statusCode = 409;
        throw err;
    }
    backupInFlight = true;
    try {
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

        try {
            if (format === 'zip') await runZip(filePath, includePaths, onLog);
            else await runTarGz(filePath, includePaths, onLog);
        } catch (err) {
            try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (_) {}
            throw err;
        }

        if (!fs.existsSync(filePath)) throw new Error('File backup tidak ditemukan setelah proses selesai.');
        const stat = fs.statSync(filePath);
        if (!stat.size) {
            try { fs.unlinkSync(filePath); } catch (_) {}
            throw new Error('Backup selesai tapi ukuran file 0 B.');
        }

        const durationMs = Date.now() - startedAt;
        onLog(`[backup] done ${formatBytes(stat.size)} in ${(durationMs / 1000).toFixed(1)}s`);

        return {
            name,
            filePath,
            size: stat.size,
            format: ext,
            mode: safeMode,
            encrypted: false,
            includePaths,
            missingOptional: getMissingOptional(safeMode),
            excludePatterns: EXCLUDE_PATTERNS,
            fileCount,
            durationMs,
        };
    } finally {
        backupInFlight = false;
    }
}

function listBackups(limit = 10) {
    ensureDir(BACKUP_DIR);
    return fs.readdirSync(BACKUP_DIR)
        .filter((n) => /backup.*\.(tar\.gz|zip)(\.enc)?$/i.test(n))
        .map((n) => {
            const fp = path.join(BACKUP_DIR, n);
            try {
                const stat = fs.lstatSync(fp);
                if (!stat.isFile()) return null;
                return { name: n, filePath: fp, size: stat.size, mtimeMs: stat.mtimeMs, encrypted: /\.enc$/i.test(n) };
            } catch {
                return null;
            }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, Math.min(Number(limit) || 10, 50));
}

function cleanBackups(keep = 5) {
    ensureDir(BACKUP_DIR);
    const safeKeep = Math.max(1, Math.min(MAX_KEEP, Number(keep) || 5));
    const all = fs.readdirSync(BACKUP_DIR)
        .filter((n) => /backup.*\.(tar\.gz|zip)(\.enc)?$/i.test(n))
        .map((n) => {
            const fp = path.join(BACKUP_DIR, n);
            try {
                const stat = fs.lstatSync(fp);
                if (!stat.isFile()) return null;
                return { name: n, filePath: fp, size: stat.size, mtimeMs: stat.mtimeMs };
            } catch {
                return null;
            }
        })
        .filter(Boolean)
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
        `  node scripts/restore-backup.js <file> <dest-dir>`,
        '  Main file / CMD_RUN: node boot.js',
        '',
        'Excluded heavy files:',
        '  node_modules, .cache, backups, worker/outputs, downloads, logs, archives',
        '  + data/activity_log.json (isi pesan lengkap)',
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

    await message.channel.send({
        content: `\`\`\`txt\nBackup terlampir: ${backup.name} (${formatBytes(backup.size)})\n\`\`\``,
        files: [backup.filePath],
    });
    return safeEdit(status, `\`\`\`txt\n${infoText}\n\`\`\``);
}

function helpText() {
    return [
        'BACKUP COMMAND',
        '',
        'backup              -> full backup .tar.gz + send',
        'backup --zip        -> full backup .zip + send',
        'backup local        -> full backup, local only',
        'backup core         -> core backup only',
        'backup core local   -> core backup, local only',
        'backup list         -> show last 10 backups',
        'backup clean [n]    -> keep newest n backups, default 5',
        'backup check        -> show include/exclude audit only',
        'backup help         -> this help',
        '',
        'Restore:',
        '  node scripts/restore-backup.js <file> <dest-dir>',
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
    if (!ownerAllowed(message.author.id, message)) {
        return message.reply('```txt\nOwner only.\n```');
    }

    // Abaikan flag --pass / --passphrase lama bila masih dikirim agar
    // kompatibel mundur tanpa mewajibkan enkripsi.
    const restArgs = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--pass' || a === '--passphrase') {
            i++;
        } else if (a.startsWith('--pass=') || a.startsWith('--passphrase=')) {
            continue;
        } else {
            restArgs.push(a);
        }
    }

    const flags = restArgs.filter((a) => a.startsWith('-'));
    const plainArgs = restArgs.filter((a) => !a.startsWith('-'));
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
            `${String(i + 1).padStart(2)}. ${x.name}${x.encrypted ? ' [enc]' : ''}\n    ${formatBytes(x.size)} — ${new Date(x.mtimeMs).toLocaleString('id-ID')}`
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
    description: 'Create project backup (.tar.gz or --zip).',
    usage: 'backup [send|local|core] [--zip] | backup [list|clean|check|help]',
    execute,
    run: execute,
    // Dipakai dashboard (routes/ops.js) + scripts/restore-backup.js.
    createBackup,
    listBackups,
    cleanBackups,
    encryptFile,
    decryptFile,
};

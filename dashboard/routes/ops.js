const fs = require('fs');
const path = require('path');
const { dirSizeBytes, diskUsageForContainer } = require('../utils/storageStats');
// createBackup (arsip plaintext .tar.gz / .zip) — dipakai endpoint POST /api/ops/backup.
const backupCommands = require('../../commands/backup');

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
    if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(2)} KB`;
    return `${n} B`;
}

function safeNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function readDirSafe(dir) {
    try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return []; }
}

function statSafe(filePath) {
    try { return fs.statSync(filePath); } catch (_) { return null; }
}

function isBackupName(name) {
    return Boolean(
        name &&
        !name.startsWith('.') &&
        path.basename(name) === name &&
        !name.includes('..') &&
        (/\.tar\.gz(\.enc)?$/i.test(name) || /\.zip(\.enc)?$/i.test(name))
    );
}

function getBackupDir(projectRoot) {
    return path.resolve(projectRoot, process.env.BACKUP_DIR || 'backups');
}

function listBackups(projectRoot, limit = 20) {
    const backupDir = getBackupDir(projectRoot);
    return readDirSafe(backupDir)
        .filter((entry) => entry.isFile() && isBackupName(entry.name))
        .map((entry) => {
            const fp = path.join(backupDir, entry.name);
            const st = statSafe(fp);
            if (!st) return null;
            return {
                name: entry.name,
                size: st.size,
                sizeHuman: formatBytes(st.size),
                mtimeMs: st.mtimeMs,
                modifiedAt: new Date(st.mtimeMs).toISOString(),
                encrypted: /\.enc$/i.test(entry.name),
            };
        })
        .filter(Boolean)
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, limit);
}

function envPresent(keys) {
    return keys.map((key) => ({ key, present: Boolean(process.env[key]) }));
}

function envValue(keys) {
    return keys.map((key) => ({ key, value: process.env[key] ?? '' }));
}

function commandStats(projectRoot) {
    const commandsDir = path.join(projectRoot, 'commands');
    const files = readDirSafe(commandsDir).filter((entry) => entry.isFile() && entry.name.endsWith('.js'));
    const categories = new Map();

    for (const entry of files) {
        const fp = path.join(commandsDir, entry.name);
        let category = 'uncategorized';
        try {
            const src = fs.readFileSync(fp, 'utf8');
            const match = src.match(/category\s*:\s*['"]([^'"]+)['"]/);
            if (match) category = match[1];
        } catch (_) {}
        categories.set(category, (categories.get(category) || 0) + 1);
    }

    return {
        total: files.length,
        categories: [...categories.entries()]
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
}

function dataHealth(projectRoot) {
    const dataDir = path.join(projectRoot, 'data');
    const files = [];
    const maxFiles = 80;

    function walk(dir, relBase = '') {
        if (files.length >= maxFiles) return;
        for (const entry of readDirSafe(dir)) {
            if (files.length >= maxFiles) return;
            const fp = path.join(dir, entry.name);
            const rel = path.join(relBase, entry.name).replace(/\\/g, '/');
            if (entry.isDirectory()) {
                if (rel.split('/').length <= 2) walk(fp, rel);
                continue;
            }
            if (!entry.name.endsWith('.json')) continue;
            const st = statSafe(fp);
            let ok = false;
            let error = null;
            try {
                JSON.parse(fs.readFileSync(fp, 'utf8'));
                ok = true;
            } catch (e) {
                error = e.message;
            }
            files.push({
                file: rel,
                ok,
                error,
                size: st?.size || 0,
                sizeHuman: formatBytes(st?.size || 0),
                modifiedAt: st ? new Date(st.mtimeMs).toISOString() : null,
            });
        }
    }

    walk(dataDir);
    return {
        total: files.length,
        ok: files.filter((x) => x.ok).length,
        broken: files.filter((x) => !x.ok),
        files,
    };
}

function accountSummary(clients = []) {
    return clients
        .map((client, index) => {
            if (!client) return null;
            return {
                index: index + 1,
                ready: Boolean(client.user),
                username: client.user?.username || null,
                id: client.user?.id || null,
                guilds: client.guilds?.cache?.size || 0,
                ping: client.ws?.ping ?? null,
                status: client.presence?.status || null,
                uptimeSeconds: client.uptime ? Math.floor(client.uptime / 1000) : 0,
                commandCount: client.commands?.size || 0,
            };
        })
        .filter(Boolean);
}

const MIN_CLEANUP_AGE_MS = 60_000;

function getActiveWorkerJobIds() {
    try {
        const storePath = require.resolve('../../worker/src/jobStore');
        const store = require.cache[storePath]?.exports;
        if (!store || typeof store.getAll !== 'function') return new Set();
        return new Set(
            store.getAll()
                .filter((j) => j && (j.status === 'processing' || j.status === 'queued'))
                .map((j) => j.id)
                .filter(Boolean)
        );
    } catch {
        return new Set();
    }
}

function isFileOwnedByActiveJob(fileName, activeJobIds) {
    if (!activeJobIds || activeJobIds.size === 0) return false;
    for (const id of activeJobIds) {
        if (
            fileName.startsWith(`${id}.`) ||
            fileName.startsWith(`${id}_`) ||
            fileName.includes(`-${id}.`)
        ) {
            return true;
        }
    }
    return false;
}

function cleanupOldFiles(dir, minAgeMs, activeJobIds = null) {
    const now = Date.now();
    let removed = 0;
    let bytes = 0;

    function walk(target) {
        for (const entry of readDirSafe(target)) {
            const fp = path.join(target, entry.name);
            const st = statSafe(fp);
            if (!st) continue;
            if (entry.isDirectory()) {
                walk(fp);
                try {
                    if (!fs.readdirSync(fp).length) fs.rmdirSync(fp);
                } catch (_) {}
                continue;
            }
            if (now - st.mtimeMs < minAgeMs) continue;
            if (isFileOwnedByActiveJob(entry.name, activeJobIds)) continue;
            try {
                fs.unlinkSync(fp);
                removed++;
                bytes += st.size;
            } catch (_) {}
        }
    }

    walk(dir);
    return { removed, bytes, bytesHuman: formatBytes(bytes) };
}

module.exports = function registerOpsRoutes(app, options = {}) {
    const projectRoot = options.projectRoot || path.resolve(__dirname, '../..');
    const dashboardDir = options.dashboardDir || path.resolve(__dirname, '..');
    const clients = options.clients || [];

    // Cache /api/ops/status (#8): handler ini membaca ~130 file command,
    // mem-parse semua JSON data/, dan me-walk node_modules depth 2 per
    // panggilan, padahal frontend mem-poll tiap 30 dtk. Cache 20 dtk;
    // generatedAt di respons menunjukkan kapan data dihitung.
    const OPS_STATUS_CACHE_TTL_MS = 20_000;
    let opsStatusCache = null;
    let opsStatusCacheAt = 0;

    app.get('/api/ops/status', (req, res) => {
        if (opsStatusCache && Date.now() - opsStatusCacheAt < OPS_STATUS_CACHE_TTL_MS) {
            return res.json(opsStatusCache);
        }

        const mem = process.memoryUsage();
        const backupDir = getBackupDir(projectRoot);
        const secretKeys = [
            'TOKEN_1', 'TOKEN_2', 'TOKEN_3', 'TOKEN_4',
            'WEBHOOK', 'APP_PASS', 'AI_API', 'NVIDIA_API_KEY',
            'HF_TOKEN', 'WORKER_SECRET', 'LAVALINK_PASSWORD',
        ];
        const settingKeys = [
            'LOW_MEMORY_MODE', 'NODE_OPTIONS', 'MAX_ACCOUNTS',
            'RPC_HEARTBEAT_MS', 'RPC_LOG_MODE', 'RPC_LOG_INTERVAL_MS',
            'QUEST_WATCHER_ENABLED', 'QUEST_WATCHER_PROCESS_ON_START', 'QUEST_WATCHER_INTERVAL_MS',
            'WORKER_ALLOW_PRIVATE_URLS', 'CLEANUP_AFTER_MS', 'MAX_CONCURRENT_JOBS',
            'DISABLE_MUSIC_ACCOUNTS', 'DISABLE_AI_ACCOUNTS', 'DISABLE_REACTION_ACCOUNTS',
            'DISABLE_MIRROR_ACCOUNTS', 'DISABLE_AUTOMSG_ACCOUNTS', 'DISABLE_TIMEDMSG_ACCOUNTS',
        ];

        const disk = diskUsageForContainer(projectRoot);
        const storage = {
            projectRoot,
            backups: dirSizeBytes(backupDir, 2),
            workerOutputs: dirSizeBytes(path.join(projectRoot, 'worker', 'outputs'), 3),
            playwrightCache: dirSizeBytes(path.join(projectRoot, '.cache', 'ms-playwright'), 4),
            uploads: dirSizeBytes(path.join(dashboardDir, 'public', 'uploads'), 4),
            data: dirSizeBytes(path.join(projectRoot, 'data'), 4),
            nodeModules: dirSizeBytes(path.join(projectRoot, 'node_modules'), 2),
        };

        opsStatusCache = {
            success: true,
            generatedAt: new Date().toISOString(),
            process: {
                pid: process.pid,
                node: process.version,
                uptimeSeconds: Math.floor(process.uptime()),
                memory: {
                    rss: mem.rss,
                    heapUsed: mem.heapUsed,
                    heapTotal: mem.heapTotal,
                    external: mem.external,
                },
            },
            accounts: accountSummary(clients),
            commands: commandStats(projectRoot),
            env: {
                secrets: envPresent(secretKeys),
                settings: envValue(settingKeys),
            },
            storage: Object.fromEntries(Object.entries(storage).map(([key, value]) => [key, {
                bytes: typeof value === 'number' ? value : 0,
                human: typeof value === 'number' ? formatBytes(value) : String(value),
            }])),
            disk: {
                ...disk,
                totalHuman: formatBytes(disk.total),
                usedHuman: formatBytes(disk.used),
                freeHuman: formatBytes(disk.free),
            },
            backups: {
                dir: backupDir,
                items: listBackups(projectRoot, 20),
            },
            dataHealth: dataHealth(projectRoot),
        };
        opsStatusCacheAt = Date.now();
        res.json(opsStatusCache);
    });

    app.post('/api/ops/cleanup-worker-outputs', (req, res) => {
        const workerOutputs = path.join(projectRoot, 'worker', 'outputs');
        const requestedAge = safeNumber(req.body?.minAgeMs, safeNumber(process.env.CLEANUP_AFTER_MS, 86400000));
        const minAgeMs = Math.max(MIN_CLEANUP_AGE_MS, requestedAge);
        const activeJobIds = getActiveWorkerJobIds();
        const result = cleanupOldFiles(workerOutputs, minAgeMs, activeJobIds);
        opsStatusCache = null;
        opsStatusCacheAt = 0;
        res.json({ success: true, minAgeMs, ...result });
    });

    // Buat backup unencrypted dari dashboard. Body JSON:
    //   { mode?: 'full' | 'core', format?: 'tar.gz' | 'zip' }
    // Dilindungi CSRF (middleware global) + sesi dashboard (auth guard).
    app.post('/api/ops/backup', async (req, res) => {
        try {
            const mode = req.body?.mode === 'core' ? 'core' : 'full';
            const format = req.body?.format === 'zip' ? 'zip' : 'tar.gz';
            const backup = await backupCommands.createBackup(mode, format, () => {});
            opsStatusCache = null;
            opsStatusCacheAt = 0;
            res.json({
                success: true,
                encrypted: Boolean(backup.encrypted),
                backup: {
                    name: backup.name,
                    size: backup.size,
                    sizeHuman: formatBytes(backup.size),
                    mode: backup.mode,
                    format: backup.format,
                    fileCount: backup.fileCount,
                    durationMs: backup.durationMs,
                },
            });
        } catch (err) {
            console.error('[ops/backup] create failed:', err.message || err);
            const status = err?.statusCode === 409 ? 409 : 500;
            const message = status === 409 ? err.message : 'Backup failed';
            return res.status(status).json({ success: false, error: message });
        }
    });

    app.get('/api/ops/backups/:name/download', (req, res) => {
        const name = req.params.name;
        if (!isBackupName(name)) return res.status(400).json({ success: false, error: 'Invalid backup name' });
        const filePath = path.join(getBackupDir(projectRoot), name);
        let st;
        try {
            st = fs.lstatSync(filePath);
        } catch {
            return res.status(404).json({ success: false, error: 'Backup not found' });
        }
        if (!st.isFile()) return res.status(400).json({ success: false, error: 'Invalid backup file' });
        res.download(filePath, name, (err) => {
            if (err && !res.headersSent) {
                res.status(500).json({ success: false, error: 'Failed to download backup' });
            }
        });
    });

    app.delete('/api/ops/backups/:name', (req, res) => {
        const name = req.params.name;
        if (!isBackupName(name)) return res.status(400).json({ success: false, error: 'Invalid backup name' });
        const filePath = path.join(getBackupDir(projectRoot), name);
        let st;
        try {
            st = fs.lstatSync(filePath);
        } catch {
            return res.status(404).json({ success: false, error: 'Backup not found' });
        }
        if (!st.isFile()) return res.status(400).json({ success: false, error: 'Invalid backup file' });
        try {
            fs.unlinkSync(filePath);
        } catch (err) {
            return res.status(500).json({ success: false, error: 'Failed to delete backup' });
        }
        opsStatusCache = null;
        opsStatusCacheAt = 0;
        res.json({ success: true, removed: name, bytes: st.size, bytesHuman: formatBytes(st.size) });
    });
};

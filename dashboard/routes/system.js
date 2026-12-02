const os = require('os');
const path = require('path');
const { dirSizeBytes, diskUsageForContainer } = require('../utils/storageStats');
const { assertPublicHttpUrl } = require('../../worker/src/urlGuard');

module.exports = function registerSystemRoutes(app, options = {}) {
    const dashboardDir = options.dashboardDir || path.resolve(__dirname, '..');
    const projectRoot = options.projectRoot || path.resolve(dashboardDir, '..');
    const uptimeMonitor = require('../../uptimeMonitor');

    let lastCpuUsage = process.cpuUsage();
    let lastCpuTime = Date.now();
    let uptimeStarted = false;

    // Cache /api/sysinfo (#8): handler ini me-walk 4 direktori secara rekursif
    // + `df` per panggilan (s.d. ~3 dtk) dan dipoll frontend tiap 5 dtk.
    // Data berubah lambat — cache 20 dtk. processCpuPercent() tetap akurat:
    // ia mengukur delta sejak perhitungan terakhir (tiap cache miss).
    const SYSINFO_CACHE_TTL_MS = 20_000;
    let sysinfoCache = null;
    let sysinfoCacheAt = 0;

    function processCpuPercent() {
        const now = Date.now();
        const curCpu = process.cpuUsage();
        const elapsedUs = Math.max(1, (now - lastCpuTime) * 1000);
        const userDelta = curCpu.user - lastCpuUsage.user;
        const sysDelta = curCpu.system - lastCpuUsage.system;
        lastCpuUsage = curCpu;
        lastCpuTime = now;
        return Math.round(((userDelta + sysDelta) / elapsedUs) * 1000) / 10;
    }

    app.get('/api/sysinfo', (req, res) => {
        try {
            if (sysinfoCache && Date.now() - sysinfoCacheAt < SYSINFO_CACHE_TTL_MS) {
                return res.json(sysinfoCache);
            }

            const mem = process.memoryUsage();
            const totalRam = os.totalmem();
            const freeRam = os.freemem();
            const usedRam = totalRam - freeRam;

            sysinfoCache = {
                cpu: {
                    brand: os.cpus()[0]?.model || 'Unknown',
                    cores: os.cpus().length,
                    threads: os.cpus().length,
                    usage: processCpuPercent(),
                    scope: 'node-process',
                },
                ram: {
                    total: totalRam,
                    used: usedRam,
                    free: freeRam,
                    percent: Math.round((usedRam / totalRam) * 1000) / 10,
                    heapUsed: mem.heapUsed,
                    heapTotal: mem.heapTotal,
                    rss: mem.rss,
                },
                disk: diskUsageForContainer(projectRoot),
                storage: {
                    workerOutputs: dirSizeBytes(path.join(projectRoot, 'worker', 'outputs'), 3),
                    playwrightCache: dirSizeBytes(path.join(projectRoot, '.cache', 'ms-playwright'), 4),
                    uploads: dirSizeBytes(path.join(dashboardDir, 'public', 'uploads'), 4),
                    data: dirSizeBytes(path.join(projectRoot, 'data'), 4),
                },
                os: {
                    platform: os.platform(),
                    distro: os.type(),
                    uptime: Math.floor(process.uptime()),
                },
            };
            sysinfoCacheAt = Date.now();
            res.json(sysinfoCache);
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    if (!uptimeStarted) {
        uptimeMonitor.startScheduler();
        uptimeStarted = true;
    }

    app.get('/api/uptime', (req, res) => {
        try {
            const monitors = uptimeMonitor.getMonitors();
            const result = monitors.map((monitor) => ({
                ...monitor,
                history: monitor.history.slice(0, 30),
                stats: uptimeMonitor.getStats(monitor),
            }));
            res.json(result);
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.post('/api/uptime', async (req, res) => {
        const { name, url, interval } = req.body;
        if (!name || !url) return res.status(400).json({ success: false, error: 'name and url required' });

        let safeUrl;
        try {
            safeUrl = await assertPublicHttpUrl(url, 'url');
        } catch (err) {
            return res.status(400).json({ success: false, error: err.message || 'Invalid URL' });
        }

        try {
            const id = await uptimeMonitor.addMonitor(name, safeUrl, interval);
            res.json({ success: true, id });
        } catch (err) {
            return res.status(400).json({ success: false, error: err.message || 'Failed to add monitor' });
        }
    });

    app.delete('/api/uptime/:id', (req, res) => {
        uptimeMonitor.removeMonitor(req.params.id);
        res.json({ success: true });
    });

    app.post('/api/uptime/:id/ping', async (req, res) => {
        try {
            const result = await uptimeMonitor.pingMonitor(req.params.id);
            res.json({ success: true, result });
        } catch (error) {
            res.status(404).json({ success: false, error: error.message });
        }
    });
};

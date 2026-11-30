const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');
const { getStore } = require('../utils/jsonStore');

const afkLogPath = path.join(__dirname, '..', 'data', 'afklog.json');
const afkLogStore = getStore(afkLogPath, {
    defaultValue: () => [],
    indent: 2,
    normalize: (data) => (Array.isArray(data) ? data : []),
});

// Nomor akun (1-based) untuk storage AFK per-akun (data/afk_<n>.json).
// Guard dashboard/index.js sudah set req.accountIndex (0-based); kalau properti
// itu tidak ada, fallback hitung dari cookie active_account dengan normalisasi
// yang sama (clamp ke akun pertama yang siap).
function resolveAccountNumber(req, clients) {
    let activeIndex = typeof req?.accountIndex === 'number' ? req.accountIndex : null;

    if (activeIndex == null) {
        const list = Array.isArray(clients) ? clients : [];
        const raw = Number.parseInt(req?.cookies?.active_account ?? '0', 10);
        if (Number.isInteger(raw) && raw >= 0 && raw < list.length && list[raw]) {
            activeIndex = raw;
        } else {
            const firstReady = list.findIndex(Boolean);
            activeIndex = firstReady >= 0 ? firstReady : 0;
        }
    }

    return activeIndex + 1;
}

module.exports = (app, ctx = {}) => {
    const clients = ctx.clients || [];

    // --- AFK Routes ---

    app.get('/api/afk', (req, res) => {
        // Storage AFK kini PER-AKUN: data/afk_<n>.json (n = nomor akun), bukan
        // afk.json bersama yang membuat AFK ikut aktif di semua akun.
        const afkPath = path.join(__dirname, '..', 'data', `afk_${resolveAccountNumber(req, clients)}.json`);

        let afkData = { isOn: false, reason: '' };
        if (fs.existsSync(afkPath)) {
            try { afkData = JSON.parse(fs.readFileSync(afkPath, 'utf8')); } catch { /* keep defaults */ }
        }
        // Log feed TETAP bersama (event lintas akun) lewat shared jsonStore.
        const logs = afkLogStore.get();

        res.json({ success: true, data: afkData, logs });
    });

    app.post('/afk/save', (req, res) => {
        let { isOn, reason, logsEnabled } = req.body;
        // Simpan ke file milik akun aktif saja (per-akun, 1-based).
        const afkPath = path.join(__dirname, '..', 'data', `afk_${resolveAccountNumber(req, clients)}.json`);

        const checkBoolean = (val) => {
            if (typeof val === 'boolean') return val;
            if (typeof val === 'string') return val === 'on' || val === 'true';
            if (Array.isArray(val)) return val.includes('on');
            return Boolean(val);
        };

        const isAfkOn = checkBoolean(isOn);
        const isLogsOn = checkBoolean(logsEnabled);

        let existingData = {};
        if (fs.existsSync(afkPath)) {
            try { existingData = JSON.parse(fs.readFileSync(afkPath, 'utf8')); } catch { existingData = {}; }
        }

        const newData = {
            ...existingData,
            isOn: isAfkOn,
            reason: typeof reason === 'string' ? reason : (existingData.reason || 'I am currently AFK.'),
            logsEnabled: isLogsOn,
            // Only set startTime when transitioning off -> on (or when missing)
            startTime: isAfkOn ? (!existingData.isOn || !existingData.startTime ? Date.now() : existingData.startTime) : (existingData.startTime || 0)
        };

        atomicWriteJson(afkPath, newData, 2);

        res.json({ success: true, message: 'Settings saved!' });
    });

    app.post('/afk/clear-logs', (req, res) => {
        const { logId, clearAll } = req.body;

        if (clearAll) {
            afkLogStore.set([]);
            afkLogStore.flush();
        } else if (logId) {
            const logs = afkLogStore.get();
            if (Array.isArray(logs)) {
                afkLogStore.set(logs.filter(l => l.id !== logId));
                afkLogStore.flush();
            }
        }

        res.json({ success: true, message: clearAll ? 'All logs cleared.' : 'Log entry removed.' });
    });

};

// Dipindah verbatim dari dashboard/commands.routes.js (#26b).
// Auto-msg + timed-msg satu modul karena berbagi enrichScheduleItems
// (channelName/guildName per jadwal, #31b) dan pola storage per-akun.
const { getRequestAccountIndex } = require('./commands-shared');

module.exports = (app, _ctx = {}) => {
    // --- Auto Msg Routes ---
    // Storage PER-AKUN (auto_msg_<n>.json): UI menampilkan job milik akun aktif,
    // dan core menjalankan timer per-client — jangan pakai list global bersama.
    // #31b: sertakan channelName/guildName per jadwal (dari cache Discord)
    // supaya tabel tidak hanya menampilkan ID channel mentah (19 digit).
    // Nama null bila channel tidak ada di cache (mis. bot belum fetch guild).
    function enrichScheduleItems(list, client) {
        return (Array.isArray(list) ? list : []).map((item) => {
            let channelName = null;
            let guildName = null;
            try {
                const channel = client?.channels?.cache?.get(item.channelId);
                if (channel) {
                    channelName = channel.name || null;
                    guildName = channel.guild ? channel.guild.name : null;
                    if (!channelName && channel.recipient) {
                        channelName = `DM with ${channel.recipient.tag || channel.recipient.username}`;
                    }
                } else {
                    // Target bisa berupa user (DM) — bukan channel.
                    const user = client?.users?.cache?.get(item.channelId);
                    if (user) channelName = `DM with ${user.tag || user.username}`;
                }
            } catch (_) {}
            return { ...item, channelName, guildName };
        });
    }
    
    app.get('/api/auto-msg', (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const autoMsg = require('../../commands/autoMsg');
        res.json(enrichScheduleItems(autoMsg.getList(getRequestAccountIndex(req)), req.client));
    });
    
    app.post('/api/auto-msg', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const autoMsg = require('../../commands/autoMsg');
        const { action, channelId, message, interval, unit } = req.body;
        const accountIndex = getRequestAccountIndex(req);
    
        try {
            if (action === 'add') {
                // Validate permissions one last time logic?
                // The frontend checks, but backend should too ideally.
                // startTimer throws if invalid.
                await autoMsg.startTimer(req.client, channelId, message, interval, unit);
                autoMsg.addAutoMsg(channelId, message, interval, unit, accountIndex); // Save if start success
            } else if (action === 'remove') {
                autoMsg.removeAutoMsg(channelId, accountIndex, req.client?.user?.id);
            }
            res.json({ success: true });
        } catch (e) {
            res.status(400).json({ error: e.message });
        }
    });
    
    // --- Timed Msg Routes ---
    // Storage PER-AKUN (timed_msg_<n>.json), alasan sama dengan Auto Msg.
    app.get('/api/timed-msg', (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const timedMsg = require('../../commands/timedMsg');
        res.json(enrichScheduleItems(timedMsg.getList(getRequestAccountIndex(req)), req.client));
    });
    
    app.post('/api/timed-msg', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const timedMsg = require('../../commands/timedMsg');
        const { action, id, channelId, message, timestamp, timezone } = req.body;
        const accountIndex = getRequestAccountIndex(req);
    
        try {
            if (action === 'add') {
                const item = timedMsg.addTimedMsg(req.client, channelId, message, timestamp, timezone, accountIndex);
                res.json({ success: true, item });
            } else if (action === 'remove') {
                timedMsg.removeTimedMsg(id, accountIndex);
                res.json({ success: true });
            } else {
                res.status(400).json({ error: 'Invalid action' });
            }
        } catch (e) {
            res.status(400).json({ error: e.message });
        }
    });
};

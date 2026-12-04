// Dipindah verbatim dari dashboard/commands.routes.js (#26b).

module.exports = (app, _ctx = {}) => {
    // --- Mirror Routes ---
    app.get('/api/mirror', (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const mirrorManager = require('../../commands/mirrorManager');
        const list = mirrorManager.getActiveMirrors(req.client) || [];
        const enriched = list.map(m => {
            const s = req.client.channels.cache.get(m.sourceId);
            const t = req.client.channels.cache.get(m.targetId);
            return {
                ...m,
                sourceName: s ? `#${s.name} (${s.guild?.name || 'DM'})` : m.sourceId,
                targetName: t ? `#${t.name} (${t.guild?.name || 'DM'})` : m.targetId,
                sourceIcon: s?.guild?.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png',
                targetIcon: t?.guild?.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png'
            };
        });
        res.json(enriched);
    });
    
    app.post('/api/mirror', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const { sourceId, targetId, mode } = req.body;
        const mirrorManager = require('../../commands/mirrorManager');
        try {
            await mirrorManager.startMirror(req.client, sourceId, targetId, mode);
            res.json({ success: true });
        } catch (e) {
            res.status(400).json({ error: e.message });
        }
    });
    
    app.delete('/api/mirror', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const { sourceId } = req.body;
        const mirrorManager = require('../../commands/mirrorManager');
        try {
            await mirrorManager.stopMirror(req.client, sourceId);
            res.json({ success: true });
        } catch (e) {
            res.status(400).json({ success: false, error: e.message });
        }
    });
};

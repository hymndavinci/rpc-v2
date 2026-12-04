// Dipindah verbatim dari dashboard/commands.routes.js (#26b).

module.exports = (app, _ctx = {}) => {
    // --- Allowed ID Routes ---
    app.get('/api/allowed', async (req, res) => {
        try {
            const allowedManager = require('../../commands/allowedManager');
            const data = allowedManager.loadData();
    
            // Enrich user data
            const enrichedUsers = await Promise.all((data.allowedUsers || []).map(async (id) => {
                const u = await req.client.users.fetch(id).catch(() => null);
                return {
                    id,
                    username: u ? u.username : 'Unknown User',
                    avatar: u ? u.displayAvatarURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png'
                };
            }));
    
            res.json({ allowedUsers: enrichedUsers });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });
    
    app.post('/api/allowed', (req, res) => {
        const { action, id } = req.body;
        const allowedManager = require('../../commands/allowedManager');
    
        if (action !== 'add' && action !== 'remove') {
            return res.status(400).json({ success: false, error: 'Invalid action.' });
        }
        // Discord ID = snowflake string; tolak selain itu (mencegah entri hantu
        // dari body tanpa id).
        if (typeof id !== 'string' || !/^\d{15,21}$/.test(id)) {
            return res.status(400).json({ success: false, error: 'Invalid user ID.' });
        }
    
        let changed;
        if (action === 'add') {
            changed = allowedManager.addAllowedUser(id);
        } else {
            allowedManager.removeAllowedUser(id);
            changed = true;
        }
        res.json({ success: true, added: action === 'add' ? Boolean(changed) : undefined });
    });
};

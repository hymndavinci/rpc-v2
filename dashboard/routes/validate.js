// Dipindah verbatim dari dashboard/commands.routes.js (#26b).
// Kelima endpoint validasi dikumpulkan di sini (semula tersebar di antara
// section lain). Semua path literal sehingga urutan registrasi tidak
// memengaruhi pencocokan route Express.

module.exports = (app, _ctx = {}) => {
    function ensureClientReady(req, res) {
        if (!req.client?.user) {
            res.status(503).json({ success: false, error: 'Client not ready' });
            return false;
        }
        return true;
    }

    // Validation APIs
    app.post('/api/validate/guild', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const { id } = req.body;
        try {
            const guild = req.client.guilds.cache.get(id);
            if (!guild) return res.status(404).json({ error: 'Server not found (Bot must be in it)' });
            res.json({
                id: guild.id,
                name: guild.name,
                icon: guild.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png'
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
    
    app.post('/api/validate/channel', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const { id } = req.body;
        try {
            const channel = req.client.channels.cache.get(id);
            if (!channel) return res.status(404).json({ error: 'Channel not found' });
            res.json({
                id: channel.id,
                name: channel.name,
                guildId: channel.guild?.id,
                guildName: channel.guild?.name || 'Direct Message',
                guildIcon: channel.guild?.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png'
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
    
    app.post('/api/validate/user', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const { id } = req.body;
        try {
            const user = await req.client.users.fetch(id).catch(() => null);
            if (!user) return res.status(404).json({ error: 'User not found' });
            res.json({
                id: user.id,
                username: user.username,
                avatar: user.displayAvatarURL({ dynamic: true })
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
    
    // Validate Channel OR User (Mixed) for Auto Msg
    app.post('/api/validate/mixed', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const { id } = req.body;
        try {
            // Check Channel First
            const channel = await req.client.channels.fetch(id).catch(() => null);
            if (channel) {
                // Must be text-based to send messages
                if (!channel.isText()) return res.status(400).json({ error: 'Channel is not a text channel' });
                return res.json({
                    type: 'channel',
                    id: channel.id,
                    name: channel.name,
                    guildName: channel.guild?.name || 'DM',
                    icon: channel.guild?.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png'
                });
            }
    
            // Check User Second
            const user = await req.client.users.fetch(id).catch(() => null);
            if (user) {
                return res.json({
                    type: 'user',
                    id: user.id,
                    name: user.username,
                    guildName: 'Direct Message', // Display context as DM for clarity
                    icon: user.displayAvatarURL({ dynamic: true })
                });
            }
    
            res.status(404).json({ error: 'ID not found (Must be Channel or User)' });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
    
    app.post('/api/validate/mirror-channel', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const { id, checkWebhook } = req.body;
        try {
            const channel = await req.client.channels.fetch(id).catch(() => null);
            if (!channel) return res.status(404).json({ error: 'Channel not found/Not Visible' });
    
            if (!channel.isText()) return res.status(400).json({ error: 'Not a text channel' });
    
            // Selfbots have full user perms, just check if we can view/send
            // But channel.permissionsFor works if in guild.
            if (channel.guild) {
                const permissions = channel.permissionsFor(req.client.user);
                if (!permissions) {
                    return res.status(403).json({ error: 'Unable to determine channel permissions' });
                }
    
                // If checking Target, ensure we can SEND
                const { type } = req.body;
                if (type === 'target') {
                    if (!permissions.has('SEND_MESSAGES')) return res.status(403).json({ error: 'Missing SEND_MESSAGES permission' });
                } else {
                    // Source: just need to view
                    if (!permissions.has('VIEW_CHANNEL')) return res.status(403).json({ error: 'Missing VIEW_CHANNEL permission' });
                }
    
                if (checkWebhook) {
                    if (!permissions.has('MANAGE_WEBHOOKS')) return res.status(403).json({ error: 'Missing MANAGE_WEBHOOKS permission (Required for Clone)' });
                }
            } else {
                // DM - always can send if friend?
                // Webhooks don't work in DMs.
                if (checkWebhook) return res.status(400).json({ error: 'Clone Mode (Webhooks) not supported in DMs' });
            }
    
            res.json({
                success: true,
                name: channel.name || 'DM',
                guildName: channel.guild?.name || 'Direct Message',
                icon: channel.guild?.iconURL({ dynamic: true }) || channel.recipient?.displayAvatarURL({ dynamic: true })
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
};

module.exports = (app, ctx = {}) => {
    // --- SERVER CLONER ROUTES ---

    // In-memory state for Cloner, PER-AKUN (key: accountIndex dari auth guard).
    // Cloning berjalan pada req.client aktif; state global bersama membuat UI
    // akun lain menampilkan proses/log clone milik akun lain.
    const clonerStates = new Map();

    function getClonerState(req) {
        const raw = Number(req.accountIndex);
        const key = Number.isInteger(raw) && raw >= 0 ? raw : 0;
        if (!clonerStates.has(key)) {
            clonerStates.set(key, {
                instance: null,
                isRunning: false,
                logs: [],
                sourceId: '',
                targetId: '',
                stats: {}
            });
        }
        return clonerStates.get(key);
    }

    app.get('/api/cloner/status', (req, res) => {
        const clonerState = getClonerState(req);
        res.json({
            isRunning: clonerState.isRunning,
            logs: clonerState.logs,
            stats: clonerState.stats
        });
    });

    app.post('/api/cloner/fetch', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const { guildId } = req.body;
        try {
            const guild = req.client.guilds.cache.get(guildId);
            if (!guild) return res.json({ success: false, message: 'Guild not found (Bot must be a member)' });

            const member = await guild.members.fetch(req.client.user.id).catch(() => null);
            const isAdmin = member ? member.permissions.has('ADMINISTRATOR') : false;

            res.json({
                success: true,
                name: guild.name,
                icon: guild.iconURL({ dynamic: true, size: 128 }),
                isAdmin: isAdmin,
                isOwner: guild.ownerId === req.client.user.id
            });
        } catch (e) { res.json({ success: false, message: e.message }); }
    });

    app.post('/api/cloner/dry-run', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const { sourceId, targetId, options = {} } = req.body;
        try {
            const source = req.client.guilds.cache.get(sourceId);
            const target = req.client.guilds.cache.get(targetId);

            if (!source) return res.json({ success: false, message: 'Source server not found or bot is not a member.' });
            if (!target) return res.json({ success: false, message: 'Target server not found or bot is not a member.' });

            const targetMember = await target.members.fetch(req.client.user.id).catch(() => null);
            const hasAdmin = targetMember && (targetMember.permissions.has('ADMINISTRATOR') || target.ownerId === req.client.user.id);
            if (!hasAdmin) return res.json({ success: false, message: 'Bot requires Administrator permissions on target server.' });

            // Calculate impact metrics safely without mutations
            const sourceRoles = source.roles.cache.filter(r => r.name !== '@everyone' && !r.managed).size;
            const sourceChannels = source.channels.cache.size;
            const sourceEmojis = source.emojis.cache.size;

            const targetRoles = target.roles.cache.filter(r => r.name !== '@everyone' && !r.managed).size;
            const targetChannels = target.channels.cache.size;
            const targetEmojis = target.emojis.cache.size;

            res.json({
                success: true,
                source: {
                    id: source.id,
                    name: source.name,
                    rolesCount: sourceRoles,
                    channelsCount: sourceChannels,
                    emojisCount: sourceEmojis
                },
                target: {
                    id: target.id,
                    name: target.name,
                    rolesCount: targetRoles,
                    channelsCount: targetChannels,
                    emojisCount: targetEmojis
                },
                willDelete: {
                    roles: !!options.deleteRoles ? targetRoles : 0,
                    channels: !!options.deleteChannels ? targetChannels : 0,
                    emojis: !!options.deleteEmojis ? targetEmojis : 0
                },
                willClone: {
                    roles: !!options.cloneRoles ? sourceRoles : 0,
                    channels: !!options.cloneChannels ? sourceChannels : 0,
                    emojis: !!options.cloneEmojis ? sourceEmojis : 0
                }
            });
        } catch (e) {
            res.json({ success: false, message: e.message });
        }
    });

    app.post('/api/cloner/start', async (req, res) => {
        if (!req.client?.user) return res.status(503).json({ success: false, error: 'Client not ready' });
        const clonerState = getClonerState(req);
        if (clonerState.isRunning) return res.json({ success: false, message: 'Already running' });

        const { sourceId, targetId, options } = req.body;

        let cloner;
        try {
            const ServerCloner = require('../cloner/ServerCloner');
            cloner = new ServerCloner(req.client, (msg) => {
                clonerState.logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
                if (clonerState.logs.length > 500) clonerState.logs.shift();
            });
        } catch (e) {
            // Konstruktor gagal — jangan biarkan isRunning true selamanya
            clonerState.isRunning = false;
            clonerState.logs.push(`[${new Date().toLocaleTimeString()}] Error: ${e.message}`);
            return res.status(500).json({ success: false, message: e.message });
        }

        clonerState.isRunning = true;
        clonerState.logs = [];
        clonerState.stats = {};
        clonerState.sourceId = sourceId;
        clonerState.targetId = targetId;

        clonerState.logs.push(`[${new Date().toLocaleTimeString()}] Request received. Initializing...`);

        clonerState.instance = cloner;

        // Run in background
        cloner.cloneServer(sourceId, targetId, options)
            .then(stats => {
                const wasStopped = Boolean(stats?.stopped || cloner.stopped);
                clonerState.stats = stats;
                clonerState.isRunning = false;
                clonerState.instance = null;
                if (wasStopped) {
                    clonerState.logs.push(`[${new Date().toLocaleTimeString()}] Process stopped by user.`);
                } else {
                    clonerState.logs.push(`[${new Date().toLocaleTimeString()}] Process completed successfully.`);
                }
            })
            .catch(err => {
                clonerState.isRunning = false;
                clonerState.instance = null;
                // If stopped manually, we might have already logged "stopped by user" in cloner, but let's be safe
                if (err.message !== 'Cloning stopped by user.') { // Assuming standard error if any
                    clonerState.logs.push(`[${new Date().toLocaleTimeString()}] Error: ${err.message}`);
                }
            });

        res.json({ success: true });
    });

    app.post('/api/cloner/stop', (req, res) => {
        const clonerState = getClonerState(req);
        if (clonerState.instance) {
            clonerState.instance.stop();
            // Logging is handled inside Cloner stop() -> log()
            res.json({ success: true, message: 'Stop signal sent.' });
        } else {
            res.json({ success: false, message: 'No active process' });
        }
    });

};

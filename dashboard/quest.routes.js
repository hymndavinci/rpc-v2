const QuestManager = require('../quests/manager');

module.exports = (app, ctx = {}) => {
    // --- QUEST ROUTES ---
    // QuestManager: lazy init — hanya dibuat waktu user klik Start, bukan saat dashboard load
    // Tiap token punya satu instance, WS Discord dibuka hanya saat startAll() dipanggil
    const questManagers = new Map();

    function getQuestManager(token) {
        if (!questManagers.has(token)) {
            questManagers.set(token, new QuestManager(token));
        }
        return questManagers.get(token);
    }

    // Override: jangan connect() di constructor — connect hanya waktu startAll()
    // Patch QuestManagerBridge supaya ga auto-connect saat init
    const OrigQuestManager = QuestManager;
    function LazyQuestManager(token) {
        const inst = new OrigQuestManager(token);
        // Disconnect gateway setelah startAll selesai supaya WS ga nganggur
        const origStartAll = inst.startAll.bind(inst);
        inst.startAll = async function() {
            try {
                await origStartAll();
            } finally {
                // Disconnect WS setelah quest selesai/stop supaya ga leak
                try {
                    if (inst.client && inst.client.websocketManager) {
                        await inst.client.websocketManager.destroy().catch(() => {});
                    }
                } catch(e) {}
                // Hapus dari map supaya next startAll buat instance fresh
                questManagers.delete(token);
            }
        };
        return inst;
    }

    function getOrCreateQuestManager(token) {
        if (!questManagers.has(token)) {
            questManagers.set(token, LazyQuestManager(token));
        }
        return questManagers.get(token);
    }

    // Quest Page
    app.get('/quest', (req, res) => {
        if (!req.client.user) return res.send('Bot loading...');
        res.render('quest', { user: req.client.user, page: 'quest' });
    });

    // --- Quest API: routes match frontend calls in quest.ejs ---
    app.post('/api/quest/start', (req, res) => {
        getOrCreateQuestManager(req.client.token).startAll(); // Async background — connect WS hanya di sini
        res.json({ success: true, message: 'Bot started doing quests in the background.' });
    });

    // Frontend calls /quest/start-all → alias to /api/quest/start logic
    app.post('/quest/start-all', (req, res) => {
        getOrCreateQuestManager(req.client.token).startAll();
        res.json({ success: true, message: 'Quest started.' });
    });

    app.post('/api/quest/stop', (req, res) => {
        getQuestManager(req.client.token).stopAll();
        res.json({ success: true, message: 'Quest process stopped.' });
    });

    // Frontend calls /quest/stop-all → alias to stop logic
    app.post('/quest/stop-all', (req, res) => {
        getQuestManager(req.client.token).stopAll();
        res.json({ success: true, message: 'Quest stopped.' });
    });

    app.post('/quest/clear-logs', (req, res) => {
        const questManager = getQuestManager(req.client.token);
        if (questManager.clearLogs) questManager.clearLogs();
        res.json({ success: true });
    });

    app.get('/quest/status', (req, res) => {
        const questManager = getQuestManager(req.client.token);
        res.json({
            logs: questManager.globalLogs || [],
            isRunning: questManager.isRunning || false
        });
    });

    // Frontend polls /api/quests for logs + isRunning
    app.get('/api/quests', (req, res) => {
        const questManager = getQuestManager(req.client.token);
        res.json({
            logs: questManager.globalLogs || [],
            isRunning: questManager.isRunning || false
        });
    });

};

const QuestManager = require('../quests/manager');

module.exports = (app, ctx = {}) => {
    // --- QUEST ROUTES ---
    // QuestManager: lazy init — hanya dibuat waktu user klik Start, bukan saat dashboard load
    // Tiap token punya satu instance, WS Discord dibuka hanya saat startAll() dipanggil
    const questManagers = new Map();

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
                // Cleanup hanya kalau run benar-benar selesai. Kalau startAll
                // early-return karena "Already running" (double-click Start),
                // isRunning masih true milik run lain — jangan bunuh WS-nya.
                if (!inst.isRunning) {
                    try {
                        if (inst.client && inst.client.websocketManager) {
                            await inst.client.websocketManager.destroy().catch(() => {});
                            inst._clientDestroyed = true;
                        }
                    } catch(e) {}
                    // Keep instance in questManagers so globalLogs and lastQuests survive after completion/error
                }
            }
        };
        return inst;
    }

    function hasActiveClient(req) {
        return Boolean(req.client && req.client.token);
    }

    function waitingResponse(res) {
        res.status(503).json({ success: false, message: 'Waiting for accounts to load...' });
    }

    function getOrCreateQuestManager(token) {
        if (!questManagers.has(token)) {
            questManagers.set(token, LazyQuestManager(token));
        }
        return questManagers.get(token);
    }

    // --- Quest API: routes match frontend calls in quest.ejs ---
    app.post('/api/quest/start', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        // Background job — rejection harus ditangkap sendiri (tidak ada awaiter)
        Promise.resolve(getOrCreateQuestManager(req.client.token).startAll())
            .catch(err => console.error('[quest] startAll failed:', err.message));
        res.json({ success: true, message: 'Bot started doing quests in the background.' });
    });

    // Frontend calls /quest/start-all → alias to /api/quest/start logic
    app.post('/quest/start-all', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        Promise.resolve(getOrCreateQuestManager(req.client.token).startAll())
            .catch(err => console.error('[quest] startAll failed:', err.message));
        res.json({ success: true, message: 'Quest started.' });
    });

    app.post('/api/quest/stop', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = questManagers.get(req.client.token);
        if (questManager) questManager.stopAll();
        res.json({ success: true, message: 'Quest process stopped.' });
    });

    // Frontend calls /quest/stop-all → alias to stop logic
    app.post('/quest/stop-all', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = questManagers.get(req.client.token);
        if (questManager) questManager.stopAll();
        res.json({ success: true, message: 'Quest stopped.' });
    });

    app.post('/quest/clear-logs', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = questManagers.get(req.client.token);
        if (questManager && questManager.clearLogs) questManager.clearLogs();
        res.json({ success: true });
    });

    ctx.questRunning = (token) => Boolean(token && questManagers.get(token)?.isRunning);

    function serializeQuests(questManager) {
        try {
            const list = questManager?.activeManager?.list?.() || questManager?.lastQuests;
            if (!Array.isArray(list)) return [];
            return list.map((q) => {
                const taskConfig = q.config?.task_config || q.config?.task_config_v2;
                const tasks = taskConfig?.tasks && typeof taskConfig.tasks === 'object' ? taskConfig.tasks : {};
                const taskKeys = Object.keys(tasks);
                const taskType =
                    taskKeys.find((k) => k === 'PLAY_ON_DESKTOP') ||
                    taskKeys.find((k) => ['WATCH_VIDEO', 'WATCH_VIDEO_ON_MOBILE'].includes(k)) ||
                    taskKeys[0] ||
                    '';
                const target = Number(tasks[taskType]?.target || 0);
                const current = Number(q.userStatus?.progress?.[taskType]?.value || 0);
                const completed = Boolean(q.isCompleted?.());
                const expired = Boolean(q.isExpired?.());
                const enrolled = Boolean(q.isEnrolledQuest?.());
                const percent = target > 0
                    ? Math.min(100, Math.round((current / target) * 100))
                    : (completed ? 100 : 0);
                const reward =
                    q.config?.rewards_config?.rewards?.[0]?.messages?.name ||
                    q.config?.rewards_config?.rewards?.[0]?.messages?.name_with_article ||
                    q.config?.rewards?.[0]?.name ||
                    '';
                const status = completed
                    ? 'completed'
                    : expired
                        ? 'failed'
                        : (enrolled || questManager.isRunning ? 'active' : 'unknown');
                return {
                    id: String(q.id || ''),
                    name: q.config?.messages?.quest_name || q.config?.application?.name || String(q.id || 'Quest'),
                    reward: String(reward || ''),
                    status,
                    taskType,
                    progress: {
                        current: Math.floor(current),
                        target,
                        percent,
                    },
                };
            });
        } catch {
            return [];
        }
    }

    app.get('/quest/status', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = questManagers.get(req.client.token);
        res.json({
            logs: questManager?.globalLogs || [],
            isRunning: Boolean(questManager?.isRunning),
            quests: serializeQuests(questManager),
        });
    });

    // Frontend polls /api/quests for logs + isRunning + active quest progress
    app.get('/api/quests', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = questManagers.get(req.client.token);
        res.json({
            logs: questManager?.globalLogs || [],
            isRunning: Boolean(questManager?.isRunning),
            quests: serializeQuests(questManager),
        });
    });

};

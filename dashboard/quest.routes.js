const crypto = require('crypto');
const QuestManager = require('../quests/manager');

// QuestManager: lazy init — hanya dibuat waktu user klik Start, bukan saat dashboard load.
// Di-key oleh hash SHA-256 token (bukan raw token string di memori); WS Discord
// dibuka hanya saat startAll() dipanggil dan dibersihkan oleh QuestManagerBridge.
const questManagers = new Map();

function getQuestManagerKey(token) {
    return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function stopAll() {
    for (const manager of questManagers.values()) {
        try {
            if (manager && manager.isRunning && typeof manager.stopAll === 'function') {
                manager.stopAll();
            }
            if (manager && !manager._clientDestroyed && manager.client?.websocketManager?.destroy) {
                Promise.resolve(manager.client.websocketManager.destroy()).catch(() => {});
                manager._clientDestroyed = true;
            }
        } catch { /* ignore shutdown teardown error */ }
    }
}

function registerQuestRoutes(app, ctx = {}) {
    // --- QUEST ROUTES ---
    function hasActiveClient(req) {
        return Boolean(req.client && req.client.token);
    }

    function waitingResponse(res) {
        res.status(503).json({ success: false, message: 'Waiting for accounts to load...' });
    }

    function getQuestManager(token) {
        if (!token) return undefined;
        return questManagers.get(getQuestManagerKey(token));
    }

    function getOrCreateQuestManager(req) {
        const token = req.client.token;
        const key = getQuestManagerKey(token);
        if (!questManagers.has(key)) {
            const accountIndex = Number.isInteger(req.accountIndex) ? req.accountIndex + 1 : undefined;
            questManagers.set(key, new QuestManager(token, { accountIndex }));
        }
        return questManagers.get(key);
    }

    // --- Quest API: routes match frontend calls in quest.ejs ---
    app.post('/api/quest/start', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        // Background job — rejection harus ditangkap sendiri (tidak ada awaiter)
        Promise.resolve(getOrCreateQuestManager(req).startAll())
            .catch(err => console.error('[quest] startAll failed:', err.message));
        res.json({ success: true, message: 'Bot started doing quests in the background.' });
    });

    // Frontend calls /quest/start-all → alias to /api/quest/start logic
    app.post('/quest/start-all', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        Promise.resolve(getOrCreateQuestManager(req).startAll())
            .catch(err => console.error('[quest] startAll failed:', err.message));
        res.json({ success: true, message: 'Quest started.' });
    });

    app.post('/api/quest/stop', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = getQuestManager(req.client.token);
        if (questManager) questManager.stopAll();
        res.json({ success: true, message: 'Quest process stopped.' });
    });

    // Frontend calls /quest/stop-all → alias to stop logic
    app.post('/quest/stop-all', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = getQuestManager(req.client.token);
        if (questManager) questManager.stopAll();
        res.json({ success: true, message: 'Quest stopped.' });
    });

    app.post('/quest/clear-logs', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = getQuestManager(req.client.token);
        if (questManager && questManager.clearLogs) questManager.clearLogs();
        res.json({ success: true });
    });

    ctx.questRunning = (token) => Boolean(token && getQuestManager(token)?.isRunning);

    function serializeQuests(questManager) {
        try {
            if (!questManager?.isRunning) return [];
            const list = questManager?.activeManager?.list?.();
            if (!Array.isArray(list)) return [];
            const runningIds = questManager.runningQuestIds instanceof Set
                ? questManager.runningQuestIds
                : null;
            const failedIds = questManager.failedQuestIds instanceof Set
                ? questManager.failedQuestIds
                : null;

            return list
                .filter((q) => {
                    if (!q) return false;
                    const qid = String(q.id || '');
                    if (q.isCompleted?.() || q.isExpired?.()) return false;
                    if (failedIds && failedIds.has(qid)) return false;
                    if (runningIds && !runningIds.has(qid)) return false;
                    const taskConfig = q.config?.task_config || q.config?.task_config_v2;
                    const tasks = taskConfig?.tasks && typeof taskConfig.tasks === 'object' ? taskConfig.tasks : {};
                    const taskKeys = Object.keys(tasks);
                    const supported = taskKeys.some((k) =>
                        k === 'PLAY_ON_DESKTOP' || k === 'WATCH_VIDEO' || k === 'WATCH_VIDEO_ON_MOBILE',
                    );
                    return supported;
                })
                .map((q) => {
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
                    const percent = target > 0
                        ? Math.min(100, Math.round((current / target) * 100))
                        : 0;
                    const reward =
                        q.config?.rewards_config?.rewards?.[0]?.messages?.name ||
                        q.config?.rewards_config?.rewards?.[0]?.messages?.name_with_article ||
                        q.config?.rewards?.[0]?.name ||
                        '';
                    return {
                        id: String(q.id || ''),
                        name: q.config?.messages?.quest_name || q.config?.application?.name || String(q.id || 'Quest'),
                        reward: String(reward || ''),
                        status: 'active',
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
        const questManager = getQuestManager(req.client.token);
        res.json({
            logs: questManager?.globalLogs || [],
            isRunning: Boolean(questManager?.isRunning),
            quests: serializeQuests(questManager),
        });
    });

    // Frontend polls /api/quests for logs + isRunning + active quest progress
    app.get('/api/quests', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const questManager = getQuestManager(req.client.token);
        res.json({
            logs: questManager?.globalLogs || [],
            isRunning: Boolean(questManager?.isRunning),
            quests: serializeQuests(questManager),
        });
    });
}

registerQuestRoutes.stopAll = stopAll;

module.exports = registerQuestRoutes;

const { ClientQuest } = require('./client');
const { QuestManager } = require('./questManager');

// Shared per-token lock so catalogWatcher and dashboard never run concurrently on the same token
const runningTokens = new Set();

class QuestManagerBridge {
    constructor(token, options = {}) {
        this.options = options || {};
        this.accountIndex = this.options.accountIndex || null;
        this.consoleLog = Boolean(this.options.consoleLog);
        this.source = this.options.source || 'manual';
        this.token = String(token || '').replace('Bot ', '');
        this.client = new ClientQuest(this.token, { QuestManager });
        this._clientDestroyed = false;
        // Gateway connect dilakukan lazy — hanya saat startAll() dipanggil
        // supaya tidak buka WS connection waktu QuestManager diinisialisasi

        this.globalLogs = [];
        this.activeManager = null;
        this.lastQuests = [];
        this.runningQuestIds = new Set();
        this.failedQuestIds = new Set();
        this.isRunning = false;
        this._stopRequested = false;
        this._staggerAbortController = null;
    }

    get activeQuests() { return new Map(); }

    log(questId, msg) {
        let line = '';
        const time = new Date().toLocaleTimeString();

        if (msg) {
            line = msg;
        } else {
            line = questId;
        }

        if (!line.startsWith('[')) {
            line = `[${time}] ${line}`;
        }

        this.globalLogs.push(line);
        if (this.globalLogs.length > 500) this.globalLogs.shift();

        if (this.consoleLog) {
            const account = this.accountIndex ? `[Akun ${this.accountIndex}] ` : '';
            console.log(`${account}[Quest:${this.source}] ${line}`);
        }
    }

    clearLogs() {
        this.globalLogs = [];
        this.log('system', 'Logs cleared.');
    }

    async startAll() {
        if (this.isRunning || (this.token && runningTokens.has(this.token))) {
            this.log('system', 'Already running.');
            return { ok: false, error: 'Already running' };
        }

        this.isRunning = true;
        this._stopRequested = false;
        this.runningQuestIds.clear();
        this.failedQuestIds.clear();
        if (this.token) runningTokens.add(this.token);
        this.log('system', 'Starting Quest Protocol...');

        try {
            if (!this.client || this._clientDestroyed) {
                this.client = new ClientQuest(this.token, { QuestManager });
                this._clientDestroyed = false;
            }

            // Connect ke Discord gateway sekarang (lazy)
            await this.client.connect().catch(err => {
                throw new Error('Gateway Error: ' + err.message);
            });

            if (this._stopRequested) {
                this.log('system', 'Stopped before fetching quests.');
                return { ok: false, error: 'Stopped' };
            }

            const manager = await this.client.fetchQuests();
            this.activeManager = manager;
            this.lastQuests = typeof manager?.list === 'function' ? manager.list() : [];

            if (this._stopRequested) {
                this.log('system', 'Stopped before quest execution.');
                return { ok: false, error: 'Stopped' };
            }

            manager.setLogger((msg) => this.log(msg));

            const validQuests = manager.filterQuestsValid();
            this.log('system', `Found ${validQuests.length} valid quests.`);

            if (validQuests.length === 0) {
                this.log('system', 'No quests to do.');
                return { ok: true, error: null };
            }

            const staggerController = new AbortController();
            this._staggerAbortController = staggerController;

            const cancellableStagger = (ms) => {
                if (this._stopRequested || staggerController.signal.aborted) {
                    return Promise.reject(new Error('Stopped'));
                }
                if (typeof manager.sleep === 'function') {
                    return manager.sleep(ms);
                }
                return new Promise((resolve, reject) => {
                    const onAbort = () => {
                        clearTimeout(timer);
                        reject(new Error('Stopped'));
                    };
                    const timer = setTimeout(() => {
                        staggerController.signal.removeEventListener('abort', onAbort);
                        resolve();
                    }, ms);
                    if (typeof timer.unref === 'function') timer.unref();
                    staggerController.signal.addEventListener('abort', onAbort, { once: true });
                });
            };

            let questError = null;
            const promises = validQuests.map(async (q) => {
                const qid = String(q.id || '');
                try {
                    if (qid) this.runningQuestIds.add(qid);
                    await cancellableStagger(Math.random() * 5000);
                    if (this._stopRequested) return;
                    await manager.doingQuest(q);
                } catch (e) {
                    if (e.message !== 'Stopped') {
                        questError = e;
                        if (qid) this.failedQuestIds.add(qid);
                        this.log(q.id, `Error: ${e.message}`);
                    }
                } finally {
                    if (qid) this.runningQuestIds.delete(qid);
                }
            });

            await Promise.all(promises);
            this.log('system', 'All quests finished processing.');
            if (questError) {
                return { ok: false, error: questError.message || String(questError) };
            }
            return { ok: true, error: null };

        } catch (error) {
            this.log('system', `Critical Error: ${error.message}`);
            return { ok: false, error: error.message || String(error) };
        } finally {
            if (this.activeManager && typeof this.activeManager.list === 'function') {
                try {
                    this.lastQuests = this.activeManager.list();
                } catch (_) {}
            }
            this.isRunning = false;
            this.runningQuestIds.clear();
            this.activeManager = null;
            this._staggerAbortController = null;
            if (this.token) runningTokens.delete(this.token);
            try {
                if (this.client?.websocketManager?.destroy) {
                    await this.client.websocketManager.destroy().catch(() => {});
                    this._clientDestroyed = true;
                }
            } catch (_) {}
        }
    }

    stopAll() {
        this._stopRequested = true;
        if (this._staggerAbortController) {
            try { this._staggerAbortController.abort(); } catch {}
            this._staggerAbortController = null;
        }
        if (this.activeManager) {
            this.activeManager.stopAll();
            this.log('system', 'Stopping all tasks immediately...');
        } else if (this.isRunning) {
            this.log('system', 'Stop requested; aborting startup...');
        } else {
            this.log('system', 'Nothing to stop.');
        }
    }
}

module.exports = QuestManagerBridge;
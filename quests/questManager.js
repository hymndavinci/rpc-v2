const { Quest } = require('./quest');

class QuestManager {
    constructor(client, quests) {
        this.client = client;
        this.quests = quests;
        this.logger = (msg) => console.log(msg); // Default
        this.stopped = false;
        this.abortControllers = new Set();
    }

    setLogger(fn) {
        this.logger = fn;
    }

    log(questId, msg) {
        let prefix = '';
        if (typeof questId === 'string') {
            const q = this.get(questId);
            const name = q ? (q.config?.messages?.quest_name || q.config?.application?.name || questId) : questId;
            prefix = `[${name}] `;
        } else {
            msg = questId;
        }
        this.logger(`${prefix}${msg}`);
    }

    static fromResponse(client, response) {
        const raw = Array.isArray(response) ? response : (response?.quests ?? []);
        const quests = raw
            .map((quest) => Quest.create(quest))
            .filter((quest) => Boolean(quest));
        return new QuestManager(client, quests);
    }

    list() { return this.quests; }
    filterQuestsValid() { return this.list().filter(q => !q.isCompleted() && !q.isExpired()); }
    get(questId) { return this.quests.find((quest) => quest.id === questId); }

    async enroll(quest) {
        try {
            const res = await this.client.rest.post(`/quests/${quest.id}/enroll`, {
                body: { location: 11, is_targeted: false, metadata_raw: null },
            });
            quest.updateUserStatus(res);
        } catch (error) {
            this.log(quest.id, `Enroll Error: ${error.message}`);
            throw error;
        }
    }

    async heartbeat(questId, applicationId, terminal = false) {
        return this.client.rest.post(`/quests/${questId}/heartbeat`, {
            body: { application_id: applicationId, terminal },
        });
    }

    async videoProgress(questId, timestamp) {
        return this.client.rest.post(`/quests/${questId}/video-progress`, {
            body: { timestamp },
        });
    }

    sleep(ms) {
        return new Promise((resolve, reject) => {
            if (this.stopped) return reject(new Error('Stopped'));
            const timer = setTimeout(() => {
                this.abortControllers.delete(cancel);
                resolve();
            }, ms);
            const cancel = () => {
                clearTimeout(timer);
                this.abortControllers.delete(cancel);
                reject(new Error('Stopped'));
            };
            this.abortControllers.add(cancel);
        });
    }

    async doingQuest(quest) {
        if (this.stopped) return;

        this.log(quest.id, 'Processing...');

        if (!quest.isEnrolledQuest()) {
            this.log(quest.id, 'Enrolling...');
            await this.enroll(quest);
        }

        const config = quest.config?.task_config || quest.config?.task_config_v2;
        if (!config || !config.tasks) {
            this.log(quest.id, 'Unsupported or missing Task Config.');
            return;
        }
        const tasks = config.tasks;

        const playTask = Object.keys(tasks).find(k => k === 'PLAY_ON_DESKTOP');
        const videoTask = Object.keys(tasks).find(k => ['WATCH_VIDEO', 'WATCH_VIDEO_ON_MOBILE'].includes(k));

        if (playTask) {
            await this.runPlay(quest, tasks[playTask], playTask);
        } else if (videoTask) {
            await this.runVideo(quest, tasks[videoTask], videoTask);
        } else {
            this.log(quest.id, 'Unsupported Task Type.');
        }

        if (!this.stopped) {
            this.log(quest.id, quest.isCompleted() ? '✅ Quest Completed!' : '⏹ Quest task ended.');
        }
    }

    getProgressValue(quest, taskName) {
        return Number(quest.userStatus?.progress?.[taskName]?.value || 0);
    }

    updateQuestFromResponse(quest, res) {
        const status = res?.user_status || res;
        if (status) quest.updateUserStatus(status);
    }

    isBadRequest(error) {
        const code = error?.status || error?.code || error?.rawError?.code;
        const message = String(error?.message || '').toLowerCase();
        return code === 400 || message.includes('400') || message.includes('bad request');
    }

    isFatalHttpError(error) {
        const status = Number(error?.status || error?.statusCode || error?.rawError?.code);
        return status === 401 || status === 403 || status === 404;
    }

    async refreshQuest(quest) {
        try {
            const res = await this.client.rest.get('/quests/@me');
            const list = Array.isArray(res) ? res : (res?.quests ?? []);
            const remoteQuest = list.find(q => q.id === quest.id);
            if (remoteQuest?.user_status) {
                quest.updateUserStatus(remoteQuest.user_status);
                return remoteQuest;
            }
        } catch (_) {}
        return null;
    }

    async runVideo(quest, taskConfig, taskName) {
        this.log(quest.id, 'Task: WATCH_VIDEO');

        const target = Number(taskConfig.target || 0);
        let current = this.getProgressValue(quest, taskName);

        // Important: Discord rejects WATCH_VIDEO progress that moves faster than real elapsed time.
        // The old backup used +7 seconds every 2 seconds, which causes 400 Bad Request.
        let startedAt = Date.now() - (current * 1000);
        let failures = 0;
        const maxFailures = Number(process.env.QUEST_MAX_TASK_FAILURES || 8);
        const pollMs = Number(process.env.QUEST_VIDEO_POLL_MS || 5000);
        const safetyMarginMs = Number(process.env.QUEST_VIDEO_SAFETY_MARGIN_MS || 800);

        while (current < target && !this.stopped) {
            try {
                const elapsed = Math.max(0, Math.floor((Date.now() - startedAt - safetyMarginMs) / 1000));
                const next = Math.min(target, Math.max(current, elapsed));

                // Nothing safe to report yet. Wait instead of forcing invalid progress.
                if (next <= current) {
                    await this.sleep(1000);
                    continue;
                }

                const res = await this.videoProgress(quest.id, next);
                this.updateQuestFromResponse(quest, res);
                failures = 0;

                current = this.getProgressValue(quest, taskName) || next;
                this.log(quest.id, `Progress: ${Math.floor(current)}/${target}s`);

                if (quest.isCompleted() || res?.completed_at || res?.user_status?.completed_at) {
                    this.log(quest.id, 'COMPLETED!');
                    break;
                }

                await this.sleep(pollMs);
            } catch (e) {
                if (e.message === 'Stopped') break;

                this.log(quest.id, `Error: ${e.message}`);

                // If Discord returns 400, local progress is ahead of server validation.
                // Resync from server and continue from the accepted progress instead of ending the quest.
                if (this.isBadRequest(e)) {
                    const remoteQuest = await this.refreshQuest(quest);
                    current = this.getProgressValue(quest, taskName);
                    startedAt = Date.now() - (current * 1000);
                    this.log(quest.id, `Resynced after 400. Continuing from ${Math.floor(current)}/${target}s`);
                }

                failures += 1;
                if (failures >= maxFailures) {
                    this.log(quest.id, `Too many video errors (${failures}). Stopping this quest.`);
                    break;
                }

                try { await this.sleep(5000); } catch (e) { if (e.message === 'Stopped') break; }
            }
        }

        if (!quest.isCompleted() && !this.stopped) {
            await this.refreshQuest(quest);
        }
    }

    async verifyProgress(questId) {
        try {
            const res = await this.client.rest.get('/quests/@me');
            const list = Array.isArray(res) ? res : (res?.quests ?? []);
            const remoteQuest = list.find(q => q.id === questId);
            return remoteQuest?.user_status?.progress ?? null;
        } catch (e) {
            return null;
        }
    }

    async runPlay(quest, taskConfig, taskName) {
        const appId = quest.config?.application?.id;
        const appName = quest.config?.application?.name || 'Application';
        this.log(quest.id, `Task: PLAY_ON_DESKTOP (${appName})`);

        const target = Number(taskConfig.target || 0);
        let current = this.getProgressValue(quest, taskName);
        let failures = 0;
        const maxFailures = Number(process.env.QUEST_MAX_TASK_FAILURES || 8);

        while (current < target && !this.stopped) {
            try {
                this.log(quest.id, `Heartbeat... Progress: ${Math.floor(current)}/${target}s`);
                const res = await this.heartbeat(quest.id, appId, false);
                this.updateQuestFromResponse(quest, res);
                failures = 0;

                const newProgress = Number(res?.user_status?.progress?.[taskName]?.value ?? this.getProgressValue(quest, taskName));
                if (!isNaN(newProgress) && newProgress > 0) current = newProgress;
                else current += 30;

                if (quest.isCompleted() || res?.completed_at || res?.user_status?.completed_at) {
                    this.log(quest.id, 'COMPLETED!');
                    break;
                }

                if (current >= target) {
                    this.log(quest.id, 'Target reached locally. Verifying...');
                    const realProgressObj = await this.verifyProgress(quest.id);

                    if (realProgressObj === null) {
                        failures += 1;
                        this.log(quest.id, `Progress unverifiable (${failures}/${maxFailures}). Retrying...`);
                        if (failures >= maxFailures) {
                            this.log(quest.id, `Unable to verify progress after ${failures} attempts. Stopping this quest.`);
                            break;
                        }
                        await this.sleep(30000);
                        continue;
                    }

                    const realValue = Number(realProgressObj?.[taskName]?.value);

                    if (isNaN(realValue) || realValue < target) {
                        const corrected = isNaN(realValue) ? Math.max(0, current - 30) : realValue;
                        this.log(quest.id, `Correction: Real progress is ${corrected}/${target}s. Continuing...`);
                        current = corrected;
                        await this.sleep(30000);
                        continue;
                    }

                    const termRes = await this.heartbeat(quest.id, appId, true);
                    this.updateQuestFromResponse(quest, termRes);
                    this.log(quest.id, 'COMPLETED!');
                    break;
                }
                await this.sleep(30000);
            } catch (e) {
                if (e.message === 'Stopped') break;
                this.log(quest.id, `Heartbeat Error: ${e.message}`);
                if (this.isFatalHttpError(e)) {
                    this.log(quest.id, `Fatal HTTP error (${e.status || e.statusCode}). Stopping this quest immediately.`);
                    break;
                }
                failures += 1;
                if (failures >= maxFailures) {
                    this.log(quest.id, `Too many heartbeat errors (${failures}). Stopping this quest.`);
                    break;
                }
                try { await this.sleep(5000); } catch (sleepErr) { if (sleepErr.message === 'Stopped') break; }
            }
        }

        if (!quest.isCompleted() && !this.stopped) {
            await this.refreshQuest(quest);
        }
    }

    stopAll() {
        this.stopped = true;
        this.abortControllers.forEach(cancel => cancel());
        this.abortControllers.clear();
    }
}

module.exports = { QuestManager };

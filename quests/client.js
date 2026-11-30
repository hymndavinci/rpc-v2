const { randomUUID } = require('crypto');
const { Client } = require('@discordjs/core');
const { REST, DefaultRestOptions } = require('@discordjs/rest');
const { WebSocketManager, WebSocketShard } = require('@discordjs/ws');
const { USER_AGENT, Properties } = require('./constants');
// TIDAK ada require questManager di file ini — QuestManager diinjeksikan
// lewat konstruktor (lihat bawah). Sebelumnya ada require di top-level +
// lazy require di fetchQuests() karena dikira ada circular dependency;
// nyatanya questManager.js hanya me-require ./quest (tanpa require balik),
// tapi injeksi tetap dipakai agar dependensi eksplisit & bisa di-test.

function buildClientProperties() {
    return {
        ...Properties,
        client_launch_id: randomUUID(),
        launch_signature: randomUUID(),
        client_heartbeat_session_id: randomUUID(),
    };
}

function createMakeRequest(clientProperties) {
    const superPropertiesHeader = Buffer.from(JSON.stringify(clientProperties)).toString('base64');
    return async function makeRequest(url, init) {
        if (init.headers) {
            const myHeaders = new Headers(init.headers);
            if (myHeaders.has('User-Agent')) {
                myHeaders.set('User-Agent', USER_AGENT);
            }
            if (myHeaders.has('Authorization')) {
                const token = myHeaders.get('Authorization').replace('Bot ', '');
                myHeaders.set('Authorization', token);
            }

            myHeaders.append('accept-language', 'en-US');
            myHeaders.append('origin', 'https://discord.com');
            myHeaders.append('pragma', 'no-cache');
            myHeaders.append('priority', 'u=1, i');
            myHeaders.append('referer', 'https://discord.com/channels/@me');
            myHeaders.append('sec-ch-ua', '"Not)A;Brand";v="8", "Chromium";v="138"');
            myHeaders.append('sec-ch-ua-mobile', '?0');
            myHeaders.append('sec-ch-ua-platform', '"Windows"');
            myHeaders.append('sec-fetch-dest', 'empty');
            myHeaders.append('sec-fetch-mode', 'cors');
            myHeaders.append('sec-fetch-site', 'same-origin');
            myHeaders.append('x-debug-options', 'bugReporterEnabled');
            myHeaders.append('x-discord-locale', 'en-US');
            myHeaders.append('x-discord-timezone', 'Asia/Kolkata');
            myHeaders.append('x-super-properties', superPropertiesHeader);

            init.headers = myHeaders;
        }
        return DefaultRestOptions.makeRequest(url, init);
    };
}

// Scoped Gateway Spoofing: only patches shards owned by ClientQuest gateways
const ownedGateways = new WeakMap();
const originalSend = WebSocketShard?.prototype?.send;
if (typeof originalSend === 'function' && !originalSend.__hymnQuestPatched) {
    const patchedSend = async function (payload) {
        const manager = this?.strategy?.manager;
        const clientProperties = manager ? ownedGateways.get(manager) : null;
        if (clientProperties && payload?.op === 2 && payload?.d) { // GatewayOpcodes.Identify
            payload.d = {
                token: payload.d.token,
                properties: {
                    ...clientProperties,
                    is_fast_connect: false,
                    gateway_connect_reasons: 'AppSkeleton',
                },
                capabilities: 0,
                presence: payload.d.presence,
                compress: payload.d.compress,
                client_state: { guild_versions: {} },
            };
        }
        return originalSend.call(this, payload);
    };
    patchedSend.__hymnQuestPatched = true;
    WebSocketShard.prototype.send = patchedSend;
}

class ClientQuest extends Client {
    /**
     * @param {string} token Discord user token
     * @param {object} [deps] dependensi yang diinjeksikan
     * @param {object} [deps.QuestManager] class QuestManager
     *   (dari ./questManager). WAJIB diisi oleh pembuat — fetchQuests()
     *   akan throw bila tidak ada. quests/manager.js mengopernya saat
     *   membuat ClientQuest.
     */
    constructor(token, deps = {}) {
        const clientProperties = buildClientProperties();
        const rest = new REST({ version: '10', makeRequest: createMakeRequest(clientProperties) }).setToken(token);
        const gateway = new WebSocketManager({
            token: token,
            intents: 0,
            rest,
        });

        ownedGateways.set(gateway, clientProperties);
        gateway.on('error', (err) => {
            console.error('[QuestGateway] Error:', err?.message || err);
        });

        // Mock Gateway Info
        gateway.fetchGatewayInformation = () => {
            return Promise.resolve({
                url: 'wss://gateway.discord.gg',
                shards: 1,
                session_start_limit: {
                    total: 1000,
                    remaining: 1000,
                    reset_after: 14400000,
                    max_concurrency: 1,
                },
            });
        };

        super({ rest, gateway });
        this.clientProperties = clientProperties;
        this.websocketManager = gateway;
        this.QuestManager = deps.QuestManager || null;
        this.questManager = null;
    }

    connect() {
        return this.websocketManager.connect();
    }

    async fetchQuests() {
        if (!this.QuestManager || typeof this.QuestManager.fromResponse !== 'function') {
            throw new Error('ClientQuest dibuat tanpa QuestManager — oper { QuestManager } sebagai argumen ke-2 konstruktor (lihat quests/manager.js).');
        }

        const response = await this.rest.get('/quests/@me');
        this.questManager = this.QuestManager.fromResponse(this, response);
        return this.questManager;
    }
}

module.exports = { ClientQuest };

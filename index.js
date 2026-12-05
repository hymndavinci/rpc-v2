require('dotenv').config();

process.on('warning', (warning) => {
    if (warning.name === 'DeprecationWarning') return;
    console.warn(warning.name, warning.message);
});

require('./logger').initLogger();
const config = require('./utils/config');
config.logValidation();

const { Client, Options } = require('discord.js-selfbot-v13');
const fs = require('fs');
const path = require('path');

const tokenEntries = [];
const parsedMaxAccounts = Number.parseInt(String(config.MAX_ACCOUNTS ?? 10), 10);
const MAX_ACCOUNTS = Number.isFinite(parsedMaxAccounts) && parsedMaxAccounts > 0 ? parsedMaxAccounts : 10;

for (let i = 1; i <= MAX_ACCOUNTS; i++) {
    const raw = process.env[`TOKEN_${i}`];
    const token = typeof raw === 'string' ? raw.trim() : '';
    if (!token) {
        console.log(`[Akun ${i}] Token kosong, skipped.`);
        continue;
    }
    tokenEntries.push({ index: i, token });
}

if (tokenEntries.length === 0 && process.env.TOKEN && process.env.TOKEN.trim()) {
    tokenEntries.push({ index: 1, token: process.env.TOKEN.trim() });
}

if (tokenEntries.length === 0) {
    console.error('Error: TOKEN atau TOKEN_1 tidak ditemukan di .env file');
    process.exit(1);
}

console.log(`🚀 Menjalankan ${tokenEntries.length} akun aktif: ${tokenEntries.map(t => t.index).join(', ')}`);

const Lavalink = require('./music/lavalink');
const Queue = require('./music/queue');
const { attachLavalinkHandlers } = require('./music/lavalinkEvents');

const clients = [];
let dashboardStarted = false;
let dashboardServer = null;

const allowedManager = require('./commands/allowedManager');

// Jebakan bootstrap (#24): fresh install → allowed.json kosong → tidak ada
// satu pun command yang merespons siapa pun. Beri pesan startup yang jelas.
try {
    if (allowedManager.loadData().allowedUsers.length === 0) {
        console.warn('[Setup] Allowed list kosong — tidak ada user yang bisa memakai command. Tambahkan user ID via dashboard → Allowed.');
    }
} catch (_) {}

const commandsPath = path.join(__dirname, 'commands');
let loadedCommands = [];
if (fs.existsSync(commandsPath)) {
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));
    for (const file of commandFiles) {
        try {
            const command = require(path.join(commandsPath, file));
            if (command.name) loadedCommands.push(command);
        } catch (error) {
            console.error('Error loading command ' + file + ':', error);
        }
    }
}

const dashboard = require('./dashboard/index');

const rpcManager = require('./commands/rpcManager');
const statusManager = require('./commands/statusManager');
const reactionManager = require('./commands/reactionManager');
const aiManager = require('./commands/aiManager');
const mirrorManager = require('./commands/mirrorManager');
const autoMsg = require('./commands/autoMsg');
const timedMsg = require('./commands/timedMsg');
const waifuManager = require('./commands/waifuManager');
const welcomerManager = require('./commands/welcomerManager');
const { handleMessageCreate } = require('./events/messageCreate');
const { startQuestCatalogWatcher, stopAll: stopQuestCatalogWatchers } = require('./quests/catalogWatcher');
const { manager: streamBadgeManager } = require('./streaming/manager');
const { manager: fisherManager, VIRTUAL_FISHER_ID, normalizeRawGatewayMessage } = require('./farming/fisherManager');
const { manager: owoManager, OWO_BOT_ID } = require('./farming/owoManager');

const { snapshotAndSweep, sweepClient } = require('./utils/cacheCleaner');
const alertManager = require('./utils/alertManager');
const sniperManager = require('./utils/sniperManager');

// Mode resource ditentukan lewat utils/config.js (override eksplisit di env / .env selalu dihormati):
//   node boot.js                  -> default SLIM_MODE=0 (FULL RESOURCE: Chromium + embedded worker)
//   node start.js / node index.js -> default SLIM_MODE=1 (SLIM MODE: hemat RAM/storage untuk host kecil)
// Override manual: set SLIM_MODE=0 di .env untuk full walau start via start.js/index.js,
// atau set SLIM_MODE=1 di .env untuk slim walau start via boot.js.
// SLIM_MODE aktif berarti:
//   - LOW_MEMORY_MODE dipaksa aktif (cache limits + sweeper agresif)
//   - boot.js tidak mengunduh browser Chromium (~280MB storage)
//   - dashboard tidak memasang embedded worker lokal (job SS via worker eksternal)
const { LOW_MEMORY_MODE } = config;

function envList(name) {
    return String(process.env[name] || '')
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
}

function disabledFor(name, index) {
    return envList(name).includes(String(index));
}

function createLeanClientOptions(accountIndex) {
    const base = { checkUpdate: false };
    try {
        const savedStatus = statusManager.loadData(accountIndex);
        if (savedStatus.device && savedStatus.device !== 'desktop') {
            base.ws = { properties: statusManager.getDeviceWsProperties(savedStatus.device) };
        }
    } catch (_) {}

    if (!LOW_MEMORY_MODE || !Options || typeof Options.cacheWithLimits !== 'function') return base;

    try {
        base.makeCache = Options.cacheWithLimits({
            MessageManager: 0,
            ReactionManager: 0,
            ReactionUserManager: 0,
            PresenceManager: 0,
            GuildMemberManager: 10,
            UserManager: 30,
            VoiceStateManager: 20,
            ThreadManager: 0,
            GuildInviteManager: 0,
            StageInstanceManager: 0,
            GuildScheduledEventManager: 0,
        });
    } catch (e) {
        console.warn('[LowMem] cacheWithLimits unavailable:', e.message);
    }

    return base;
}

let _lastMemWarn = 0;

const memMonitorTimer = setInterval(() => {
    const mem = process.memoryUsage();
    const heapMB = Math.round(mem.heapUsed / 1024 / 1024);
    const rssMB = Math.round(mem.rss / 1024 / 1024);

    if (rssMB > 900) {
        // #6: throttle console.error kritis dengan _lastMemWarn yang sama.
        // console.error sudah diteruskan ke WEBHOOK via logger.js.
        // Sweep cache tetap jalan tiap cek — hanya notifikasinya yang di-throttle.
        const memWarnDue = Date.now() - _lastMemWarn > 5 * 60 * 1000;
        if (memWarnDue) {
            _lastMemWarn = Date.now();
            console.error(`[MemMonitor] CRITICAL: RSS ${rssMB}MB / Heap ${heapMB}MB — approaching OOM`);
        }

        for (const c of clients) {
            if (c?.user) sweepClient(c, clients.indexOf(c) + 1, { aggressive: true, log: true });
        }
    } else if (rssMB > 700 && Date.now() - _lastMemWarn > 10 * 60 * 1000) {
        _lastMemWarn = Date.now();
        console.warn(`[MemMonitor] WARNING: RSS ${rssMB}MB / Heap ${heapMB}MB`);

        for (const c of clients) {
            if (c?.user) sweepClient(c, clients.indexOf(c) + 1, { aggressive: true, log: true });
        }
    }
}, 2 * 60 * 1000);
if (typeof memMonitorTimer.unref === 'function') memMonitorTimer.unref();

const lowMemSweepTimer = setInterval(() => {
    if (!LOW_MEMORY_MODE) return;

    for (const client of clients) {
        if (!client?.user) continue;
        if (client.queueManager?.trimAll) client.queueManager.trimAll();

        snapshotAndSweep(client, clients.indexOf(client) + 1, {
            aggressive: false,
            log: true
        });
    }
}, 30 * 60 * 1000);
if (typeof lowMemSweepTimer.unref === 'function') lowMemSweepTimer.unref();

function startClient(token, index) {
    const client = new Client(createLeanClientOptions(index));
    try {
        const savedStatus = statusManager.loadData(index);
        if (savedStatus.device && savedStatus.device !== 'desktop') {
            statusManager.applyClientDeviceProperties(client, savedStatus.device, { reconnect: false });
        }
    } catch (_) {}
    client.accountIndex = index;
    client._accountIndex = index;

    alertManager.attachClient(client, index);
    sniperManager.attachClient(client, index);

    client.on('error', (err) => {
        console.error(`[Akun ${index}] Client error:`, err?.message || err);
    });
    client.on('shardError', (err, shardId) => {
        console.error(`[Akun ${index}] Shard ${shardId} error:`, err?.message || err);
    });

    const voiceStates = {};
    const clientQueue = new Queue();
    clientQueue.client = client;

    let afkCache = null;
    let afkCacheTime = 0;
    let afkCacheAccount = 0;

    // AFK kini PER-AKUN: tiap client membaca data/afk_<n>.json miliknya sendiri
    // (n = nomor akun 1-based, pola sama seperti rpc_N.json) — bukan afk.json
    // bersama yang membuat toggle AFK ikut menyalakan semua akun.
    function getAfkData(accountNumber) {
        const accNum = Number(accountNumber) || index;
        const now = Date.now();

        if (!afkCache || afkCacheAccount !== accNum || now - afkCacheTime > 5000) {
            const afkPath = path.join(__dirname, 'data', `afk_${accNum}.json`);

            if (fs.existsSync(afkPath)) {
                try {
                    afkCache = JSON.parse(fs.readFileSync(afkPath, 'utf8'));
                } catch (e) {
                    console.error(`[getAfkData] afk_${accNum}.json corrupt, pakai default:`, e.message);
                    afkCache = { isOn: false, reason: '', logsEnabled: false };
                }
            } else {
                afkCache = {
                    isOn: false,
                    reason: '',
                    logsEnabled: false
                };
            }

            afkCacheAccount = accNum;
            afkCacheTime = now;
        }

        return afkCache;
    }

    client.prefix = process.env[`PREFIX_${index}`] || process.env.PREFIX || '!';

    client.ttsMap = new Map();
    client.commands = new Map();

    if (
        !disabledFor('DISABLE_MUSIC_ACCOUNTS', index) &&
        process.env.LAVALINK_WS &&
        process.env.LAVALINK_REST &&
        process.env.LAVALINK_PASSWORD
    ) {
        client.lavalink = new Lavalink({
            restHost: process.env.LAVALINK_REST,
            wsHost: process.env.LAVALINK_WS,
            password: process.env.LAVALINK_PASSWORD,
            clientName: (process.env.CLIENT_NAME || 'bunny') + '-' + index,
        });
    } else {
        client.lavalink = null;
    }

    client.queueManager = clientQueue;
    client.lavalinkVoiceStates = voiceStates;

    for (const cmd of loadedCommands) {
        client.commands.set(cmd.name, cmd);

        if (Array.isArray(cmd.aliases)) {
            for (const alias of cmd.aliases) {
                if (alias && !client.commands.has(alias)) client.commands.set(alias, cmd);
            }
        }
    }

    client.once('ready', () => {
        if (client._bjcReadyInitialized) return;
        client._bjcReadyInitialized = true;
        console.log(`[Akun ${index}] Logged in as ${client.user.tag}`);
        console.log(`[Akun ${index}] User ID: ${client.user.id}`);
        console.log(`[Akun ${index}] bunny is ready!`);
        console.log(`[Akun ${index}] Loaded ${client.commands.size} commands`);
        console.log(`[Akun ${index}] Prefix: ${client.prefix}`);

        client._startTime = Date.now();
        clients[index - 1] = client;

        const safeInit = (label, fn) => {
            Promise.resolve()
                .then(fn)
                .catch((err) => {
                    console.error(`[Akun ${index}] ${label} init error:`, err?.message || err);
                });
        };

        if (client.lavalink) {
            safeInit('Lavalink', () => {
                client.lavalink.connect(client.user.id);
                console.log(`[Akun ${index}] Connecting to Lavalink...`);
            });
        } else {
            console.log(`[Akun ${index}] Lavalink disabled.`);
        }

        if (!disabledFor('DISABLE_RPC_ACCOUNTS', index)) {
            safeInit('RPC', () => {
                const res = rpcManager.initialize(client, index);

                if (client._rpcHeartbeat) {
                    clearTimeout(client._rpcHeartbeat);
                    client._rpcHeartbeat = null;
                }
                client._rpcHeartbeatStopped = false;
                client._rpcHeartbeatInFlight = false;

                const rpcHeartbeatMs = Math.max(15_000, Number.parseInt(process.env.RPC_HEARTBEAT_MS || '30000', 10) || 30_000);
                const scheduleRpcHeartbeat = () => {
                    if (client._rpcHeartbeatStopped) return;
                    client._rpcHeartbeat = setTimeout(async () => {
                        client._rpcHeartbeat = null;
                        if (client._rpcHeartbeatStopped || client._rpcHeartbeatInFlight) return;
                        client._rpcHeartbeatInFlight = true;
                        try {
                            const data = rpcManager.loadData(index);
                            await rpcManager.setPresence(client, data, index);
                        } catch (e) {
                            console.error(`[Akun ${index}] RPC heartbeat error:`, e.message);
                        } finally {
                            client._rpcHeartbeatInFlight = false;
                            scheduleRpcHeartbeat();
                        }
                    }, rpcHeartbeatMs);
                    if (typeof client._rpcHeartbeat.unref === 'function') client._rpcHeartbeat.unref();
                };
                scheduleRpcHeartbeat();

                return res;
            });
        } else {
            console.log(`[Akun ${index}] RPC disabled.`);
        }

        if (!disabledFor('DISABLE_REACTION_ACCOUNTS', index)) {
            safeInit('AutoReaction', () => reactionManager.initialize(client));
        } else {
            console.log(`[Akun ${index}] AutoReaction disabled.`);
        }

        if (!disabledFor('DISABLE_AI_ACCOUNTS', index)) {
            safeInit('AI', () => aiManager.initialize(client));
        } else {
            console.log(`[Akun ${index}] AI disabled.`);
        }

        if (!disabledFor('DISABLE_MIRROR_ACCOUNTS', index)) {
            safeInit('Mirror', () => mirrorManager.initialize(client));
        } else {
            console.log(`[Akun ${index}] Mirror disabled.`);
        }

        if (!disabledFor('DISABLE_AUTOMSG_ACCOUNTS', index)) {
            safeInit('AutoMsg', () => autoMsg.initialize(client));
        } else {
            console.log(`[Akun ${index}] AutoMsg disabled.`);
        }

        if (!disabledFor('DISABLE_TIMEDMSG_ACCOUNTS', index)) {
            safeInit('TimedMsg', () => timedMsg.initialize(client));
        } else {
            console.log(`[Akun ${index}] TimedMsg disabled.`);
        }

        safeInit('Waifu', () => waifuManager.initialize(client));

        if (!disabledFor('DISABLE_QUEST_WATCHER_ACCOUNTS', index)) {
            safeInit('QuestWatcher', () => startQuestCatalogWatcher({
                token,
                accountIndex: index,
                logger: (msg) => console.log(`[Akun ${index}] ${msg}`),
            }));
        } else {
            console.log(`[Akun ${index}] QuestWatcher disabled.`);
        }

        if (!disabledFor('DISABLE_STREAM_ACCOUNTS', index)) {
            safeInit('StreamBadge', () => streamBadgeManager.maybeAutoStart(client, index));
        } else {
            console.log(`[Akun ${index}] StreamBadge disabled.`);
        }

        if (!disabledFor('DISABLE_FARMING_ACCOUNTS', index)) {
            safeInit('Fisher', () => fisherManager.initAccount(index, client));
            safeInit('OwO', () => owoManager.initAccount(index, client));
        } else {
            console.log(`[Akun ${index}] Farming disabled.`);
        }

        if (!dashboardStarted) {
            dashboardStarted = true;
            try {
                dashboardServer = dashboard(clients) || null;
                console.log(`[Akun ${index}] Dashboard started (Multi-Account Ready)`);
                try {
                    const actualPort = dashboardServer?.address?.()?.port || config.PORT;
                    require('./utils/cloudflared').startCloudflared({ port: actualPort });
                } catch (cfErr) {
                    console.warn('[cloudflared] Start error:', cfErr?.message || cfErr);
                }
            } catch (err) {
                dashboardStarted = false;
                console.error(`[Akun ${index}] Dashboard start error:`, err?.message || err);
            }
        }
    });

    if (client.lavalink) {
        attachLavalinkHandlers(client, { index, clientQueue, voiceStates });
    }

    client.on('guildMemberAdd', async member => {
        try {
            if (!client.user) return;
            const ownerClient = clients.find(c => c && c.user && c.guilds?.cache?.has(member.guild.id));
            if (ownerClient && ownerClient !== client) return;

            const setup = welcomerManager.getSetup(member.guild.id);

            if (setup && setup.channelId) {
                const channel = member.guild.channels.cache.get(setup.channelId);

                if (channel) {
                    if (setup.welcomeType === 'text') {
                        let txt = setup.textMessage || 'hey {user} welcome to the {server} you are {count} member';

                        txt = txt.replace(/{user}/g, `<@${member.user.id}>`);
                        txt = txt.replace(/{server}/g, member.guild.name || 'Server');
                        txt = txt.replace(/{count}/g, member.guild.memberCount || 1);

                        await channel.send(txt);
                    } else {
                        const buffer = await welcomerManager.renderWelcomeCard(member, setup);

                        await channel.send({
                            files: [{
                                attachment: buffer,
                                name: 'welcome.png'
                            }]
                        });
                    }
                }
            }
        } catch (e) {
            console.error(`[Akun ${index}] Welcomer Canvas Event Error:`, e);
        }
    });

    client.on('messageCreate', (message) => {
        const firstActiveClient = clients.find(c => c && c.user);
        const firstActiveIndex = firstActiveClient ? firstActiveClient.accountIndex : (tokenEntries[0]?.index || 1);
        return handleMessageCreate(message, {
            client,
            index,
            getAfkData,
            disabledFor,
            firstActiveIndex
        });
    });

    client.on('messageUpdate', (_oldMsg, newMsg) => {
        try {
            const authorId = newMsg?.author?.id;
            if (authorId === VIRTUAL_FISHER_ID || (newMsg?.id && newMsg.id === fisherManager.getLastMessageId(index))) {
                fisherManager.handleMessage(client, index, newMsg);
            } else if (authorId === OWO_BOT_ID) {
                owoManager.handleMessage(client, index, newMsg);
            }
        } catch (e) {
            console.error(`[Akun ${index}] Farming messageUpdate error:`, e);
        }
    });

    // LOW_MEMORY_MODE sets MessageManager: 0 without MESSAGE partial, which causes
    // discord.js-selfbot-v13 to drop MESSAGE_UPDATE events completely. Listening on
    // client.ws guarantees deferred slash replies, edited Fish Again responses, and
    // CAPTCHA updates are ALWAYS delivered to farming managers with zero extra cache.
    if (client.ws && typeof client.ws.on === 'function') {
        client.ws.on('MESSAGE_UPDATE', (rawData) => {
            try {
                if (!rawData || typeof rawData !== 'object') return;
                const authorId = rawData.author?.id;
                const isTrackedFisher = Boolean(rawData.id && rawData.id === fisherManager.getLastMessageId(index));
                if (authorId === VIRTUAL_FISHER_ID || isTrackedFisher) {
                    const normalized = normalizeRawGatewayMessage(client, rawData);
                    if (normalized) fisherManager.handleMessage(client, index, normalized);
                } else if (authorId === OWO_BOT_ID) {
                    const normalized = normalizeRawGatewayMessage(client, rawData);
                    if (normalized) owoManager.handleMessage(client, index, normalized);
                }
            } catch (e) {
                console.error(`[Akun ${index}] Farming raw MESSAGE_UPDATE error:`, e);
            }
        });

        // Also catch uncached DM MESSAGE_CREATE packets (e.g. bot DM CAPTCHA before DM channel is cached)
        client.ws.on('MESSAGE_CREATE', (rawData) => {
            try {
                if (!rawData || typeof rawData !== 'object' || rawData.guild_id) return;
                if (rawData.channel_id && client.channels?.cache?.has(rawData.channel_id)) return;
                const authorId = rawData.author?.id;
                if (authorId === VIRTUAL_FISHER_ID) {
                    const normalized = normalizeRawGatewayMessage(client, rawData);
                    if (normalized) fisherManager.handleMessage(client, index, normalized);
                } else if (authorId === OWO_BOT_ID) {
                    const normalized = normalizeRawGatewayMessage(client, rawData);
                    if (normalized) owoManager.handleMessage(client, index, normalized);
                }
            } catch (e) {
                console.error(`[Akun ${index}] Farming raw DM MESSAGE_CREATE error:`, e);
            }
        });
    }

    client.on('interactionModalCreate', (modal) => {
        try {
            fisherManager.handleModal(client, index, modal);
        } catch (e) {
            console.error(`[Akun ${index}] Farming interactionModalCreate error:`, e);
        }
    });

    client.login(token).catch(error => {
        console.error(`[Akun ${index}] Failed to login:`, error.message);
        clients[index - 1] = null;
    });

    return client;
}

tokenEntries.forEach(({ token, index }) => {
    const client = startClient(token, index);
    clients[index - 1] = client;
});

// ─── Crash handling (#15) ────────────────────────────────────────────────────
// Sebelumnya uncaughtException/unhandledRejection hanya di-log dan proses
// setengah-rusak dibiarkan hidup ("zombie": sebagian handler bisa mati
// diam-diam sementara dashboard tetap merespons seolah sehat).
//
// Perilaku exit bersifat OPT-IN via EXIT_ON_FATAL=1 (default MATI) — keputusan
// sadar, bukan kelalaian: kami tidak bisa memverifikasi dari sini apakah
// restart-on-crash Pterodactyl user sudah andal. Bila default menyala dan
// restart tidak andal, bot bisa mati total saat exception pertama.
// Urutan yang benar: (1) aktifkan restart-on-crash di panel Pterodactyl,
// (2) baru set EXIT_ON_FATAL=1 di .env, (3) restart bot.
// Bila gate menyala: log, tutup client Discord (graceful), lalu exit(1).
// Fallback: paksa exit setelah 5 dtk bila shutdown menggantung.
const EXIT_ON_FATAL = ['1', 'true', 'yes', 'on'].includes(
    String(process.env.EXIT_ON_FATAL || '').toLowerCase()
);
let _fatalExiting = false;

function handleFatal(kind, _error) {
    if (_fatalExiting) return;
    if (!EXIT_ON_FATAL) {
        console.error(`[Anti-Crash] ${kind} — proses dibiarkan hidup (EXIT_ON_FATAL tidak aktif). Aktifkan restart Pterodactyl lalu set EXIT_ON_FATAL=1 agar bot exit & restart saat fatal.`);
        return;
    }
    _fatalExiting = true;
    console.error(`[Anti-Crash] ${kind} — EXIT_ON_FATAL=1, menutup client & exit(1)...`);

    const forceTimer = setTimeout(() => {
        console.error('[Anti-Crash] Graceful shutdown menggantung, paksa exit(1).');
        process.exit(1);
    }, 4000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    cleanupBeforeExit()
        .catch(() => {})
        .finally(() => {
            clearTimeout(forceTimer);
            process.exit(1);
        });
}

function withTimeout(promise, ms) {
    let timer;
    return Promise.race([
        Promise.resolve(promise),
        new Promise((resolve) => {
            timer = setTimeout(resolve, ms);
            if (typeof timer.unref === 'function') timer.unref();
        }),
    ]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

async function cleanupBeforeExit() {
    clearInterval(memMonitorTimer);
    clearInterval(lowMemSweepTimer);

    try { streamBadgeManager.stopAll({ forceImmediate: true }); } catch {}
    try { fisherManager.stopAll(); } catch {}
    try { owoManager.stopAll(); } catch {}
    try { if (typeof autoMsg.stopAll === 'function') autoMsg.stopAll(); } catch {}
    try { if (typeof timedMsg.stopAll === 'function') timedMsg.stopAll(); } catch {}
    try { if (typeof stopQuestCatalogWatchers === 'function') stopQuestCatalogWatchers(); } catch {}
    try { require('./utils/usernameWatchManager').stop(); } catch {}

    for (const c of clients) {
        if (!c) continue;
        c._rpcHeartbeatStopped = true;
        if (c._rpcHeartbeat) {
            clearTimeout(c._rpcHeartbeat);
            c._rpcHeartbeat = null;
        }
    }

    const teardownTasks = [];

    try {
        const recServicePath = require.resolve('./commands/recService');
        const recExports = require.cache[recServicePath]?.exports;
        const stopRec = typeof recExports?.stopAll === 'function'
            ? recExports.stopAll
            : (typeof recExports?.close === 'function' ? recExports.close : null);
        if (stopRec) teardownTasks.push(withTimeout(stopRec(), 2500));
    } catch {}

    try {
        const uptimePath = require.resolve('./uptimeMonitor');
        const uptimeExports = require.cache[uptimePath]?.exports;
        const stopUptime = typeof uptimeExports?.stopAll === 'function'
            ? uptimeExports.stopAll
            : (typeof uptimeExports?.close === 'function' ? uptimeExports.close : null);
        if (stopUptime) teardownTasks.push(withTimeout(stopUptime(), 2500));
    } catch {}

    try {
        const questRoutesPath = require.resolve('./dashboard/quest.routes');
        const questRoutesExports = require.cache[questRoutesPath]?.exports;
        if (typeof questRoutesExports?.stopAll === 'function') {
            teardownTasks.push(withTimeout(questRoutesExports.stopAll(), 2500));
        }
    } catch {}

    try {
        const jobStorePath = require.resolve('./worker/src/jobStore');
        const jobStoreExports = require.cache[jobStorePath]?.exports;
        if (typeof jobStoreExports?.stopAll === 'function') {
            teardownTasks.push(withTimeout(jobStoreExports.stopAll(), 2500));
        }
        if (typeof jobStoreExports?.flushSnapshot === 'function') {
            jobStoreExports.flushSnapshot();
        }
    } catch {}

    try {
        const msgCreatePath = require.resolve('./events/messageCreate');
        const msgCreateExports = require.cache[msgCreatePath]?.exports;
        if (typeof msgCreateExports?.stopAll === 'function') {
            msgCreateExports.stopAll();
        } else if (typeof msgCreateExports?.flushActivityLog === 'function') {
            msgCreateExports.flushActivityLog();
        }
    } catch {}

    try { require('./utils/jsonStore').flushAll(); } catch {}
    try { require('./utils/cloudflared').stopCloudflared(); } catch {}
    try {
        const startPath = require.resolve('./start');
        const startExports = require.cache[startPath]?.exports;
        if (typeof startExports?.stopLavalink === 'function') {
            startExports.stopLavalink();
        }
    } catch {}

    // Hanya tutup shared browser bila modul worker benar-benar sudah pernah di-load;
    // jangan require('./worker/src/runner/base') saat shutdown karena memicu load
    // playwright/sharp/tesseract secara sinkron dan bikin Ctrl+C macet berdetik-detik.
    try {
        const basePath = require.resolve('./worker/src/runner/base');
        const cachedBase = require.cache[basePath];
        if (cachedBase && cachedBase.exports && typeof cachedBase.exports.closeSharedBrowser === 'function') {
            teardownTasks.push(withTimeout(cachedBase.exports.closeSharedBrowser(), 2500));
        }
    } catch {}

    if (dashboardServer && typeof dashboardServer.close === 'function') {
        teardownTasks.push(
            withTimeout(
                new Promise((resolve) => {
                    try {
                        dashboardServer.close(() => resolve());
                    } catch {
                        resolve();
                    }
                }),
                2500
            )
        );
    }

    try {
        const logger = require('./logger');
        if (typeof logger.stopLogger === 'function') logger.stopLogger();
        if (typeof logger.flushLogQueue === 'function') {
            teardownTasks.push(withTimeout(logger.flushLogQueue({ timeoutMs: 2500 }), 2500));
        }
    } catch {}

    for (const c of clients) {
        if (!c) continue;
        teardownTasks.push(
            withTimeout(
                (async () => {
                    if (c.lavalink && typeof c.lavalink.destroy === 'function') c.lavalink.destroy();
                    if (typeof c.destroy === 'function') await c.destroy();
                })(),
                2500
            )
        );
    }

    await Promise.allSettled(teardownTasks);
}

const SHUTDOWN_DUPLICATE_GRACE_MS = 500;
let _signalShuttingDown = false;
let _shutdownStartedAt = 0;
function handleSignalShutdown(signal) {
    const now = Date.now();
    if (_signalShuttingDown) {
        if (now - _shutdownStartedAt < SHUTDOWN_DUPLICATE_GRACE_MS) return;
        process.exit(0);
        return;
    }
    _signalShuttingDown = true;
    _shutdownStartedAt = now;
    console.log(`[Shutdown] Menerima ${signal} — menghentikan stream, flush data, dan menutup client...`);
    const forceTimer = setTimeout(() => process.exit(0), 4000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    cleanupBeforeExit()
        .catch(() => {})
        .finally(() => {
            clearTimeout(forceTimer);
            process.exit(0);
        });
}

process.on('SIGINT', () => handleSignalShutdown('SIGINT'));
process.on('SIGTERM', () => handleSignalShutdown('SIGTERM'));

process.on('unhandledRejection', (reason, _promise) => {
    console.error('[Anti-Crash] Unhandled Promise Rejection:\n', reason);
    handleFatal('Unhandled Promise Rejection', reason);
});

process.on('uncaughtException', (error, origin) => {
    console.error('[Anti-Crash] Uncaught Exception/Catch:\n', error, '\nOrigin:', origin);
    handleFatal('Uncaught Exception', error);
});
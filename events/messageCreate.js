// Handler `messageCreate` (#26) — dipindah verbatim dari index.js.
// Modul ini memiliki state-nya sendiri yang sebelumnya hidup di index.js:
// cooldown AFK, cooldown command, cache + debounce flush activity log dan
// AFK log (#13). Semua itu hanya dipakai oleh handler ini, jadi pindah
// bersama — perilaku identik, satu instans modul per proses.
//
// Yang masih di-inject dari index.js lewat `ctx` (per-client / per-proses):
//   - client, index: client Discord + nomor akun (1-based)
//   - getAfkData: closure per-client (cache afk_<n>.json milik akun itu)
//   - disabledFor: helper env DISABLE_*_ACCOUNTS (juga dipakai handler ready)
const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');
const { getStore } = require('../utils/jsonStore');
const allowedManager = require('../commands/allowedManager');
const mimicManager = require('../commands/mimicManager');
const igManager = require('../commands/igManager');
const ytManager = require('../commands/ytManager');
const calculator = require('../commands/calculator');
const currency = require('../commands/currency');
const qrManager = require('../commands/qrManager');
const ipCommand = require('../commands/ip');
const clipboardManager = require('../commands/clipboardManager');
const { manager: fisherManager, VIRTUAL_FISHER_ID } = require('../farming/fisherManager');
const { manager: owoManager, OWO_BOT_ID } = require('../farming/owoManager');

const MUSIC_COMMANDS = new Set([
    'play', 'skip', 'stop', 'join', 'left', 'leave', 'queue', 'volume',
    'seek', 'loop', 'autoplay', 'fav', 'pause', 'resume', 'nowplaying', 'np',
    'tts', 'rec'
]);

const STREAM_COMMANDS = new Set([
    'stream', 'unstream', 'golive', 'streambadge', 'stopstream', 'streamstop'
]);

const afkCooldowns = new Map();

const afkCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, time] of afkCooldowns) {
        if (now - time > 3600000) afkCooldowns.delete(id);
    }
}, 3600000);
if (typeof afkCleanupTimer.unref === 'function') afkCleanupTimer.unref();

const commandCooldowns = new Map();

function checkCooldown(index, userId, commandName, seconds = 3) {
    const key = `${index}:${userId}:${commandName}`;
    const now = Date.now();

    if (commandCooldowns.has(key) && now - commandCooldowns.get(key) < seconds * 1000) return false;

    commandCooldowns.set(key, now);
    return true;
}

const cmdCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, time] of commandCooldowns) {
        if (now - time > 60000) commandCooldowns.delete(key);
    }
}, 300000);
if (typeof cmdCleanupTimer.unref === 'function') cmdCleanupTimer.unref();

const actLogPath = path.join(__dirname, '..', 'data', 'activity_log.json');
let _actLogCache = null;
let _actLogFlushTimer = null;

function _loadActLog() {
    if (_actLogCache) return _actLogCache;

    try {
        if (fs.existsSync(actLogPath)) {
            _actLogCache = JSON.parse(fs.readFileSync(actLogPath, 'utf8'));
        } else {
            _actLogCache = [];
        }
    } catch (_) {
        _actLogCache = [];
    }

    return _actLogCache;
}

function writeActivityLog(logData) {
    try {
        const actLogs = _loadActLog();

        actLogs.unshift(logData);
        if (actLogs.length > 200) actLogs.splice(200);

        _actLogCache = actLogs;

        if (_actLogFlushTimer) return;

        _actLogFlushTimer = setTimeout(() => {
            try {
                atomicWriteJson(actLogPath, _actLogCache, 2);
            } catch (e) {
                console.error('[Activity Log] Flush error:', e.message);
            }

            _actLogFlushTimer = null;
        }, 5000);
        if (typeof _actLogFlushTimer.unref === 'function') _actLogFlushTimer.unref();
    } catch (e) {
        console.error('[Activity Log] Write error:', e.message);
    }
}

function flushActivityLog() {
    if (_actLogFlushTimer) {
        clearTimeout(_actLogFlushTimer);
        _actLogFlushTimer = null;
    }
    if (_actLogCache) {
        try {
            atomicWriteJson(actLogPath, _actLogCache, 2);
        } catch (e) {
            console.error('[Activity Log] Flush error:', e.message);
        }
    }
}

// ─── AFK log (#13) ────────────────────────────────────────────────────────────
// Menggunakan jsonStore bersama dengan dashboard sehingga POST /afk/clear-logs
// selalu konsisten dan tidak pernah tertimpa kembali oleh cache modul lama.
const afkLogPath = path.join(__dirname, '..', 'data', 'afklog.json');
const afkLogStore = getStore(afkLogPath, {
    defaultValue: () => [],
    indent: 2,
    debounceMs: 5000,
    normalize: (data) => (Array.isArray(data) ? data : []),
});

function writeAfkLog(logEntry) {
    try {
        afkLogStore.update((logs) => {
            logs.unshift(logEntry);
            if (logs.length > 50) logs.splice(50);
        });
    } catch (e) {
        console.error('[AFK Log] Write error:', e.message);
    }
}

async function handleMessageCreate(message, ctx) {
    const { client, index, getAfkData, disabledFor, firstActiveIndex = 1 } = ctx;

    try {
        if (!message.author) return;

        if (message.author.id === VIRTUAL_FISHER_ID) {
            try {
                fisherManager.handleMessage(client, index, message);
            } catch (e) {
                console.error(`[Akun ${index}] Fisher handleMessage error:`, e);
            }
        } else if (message.author.id === OWO_BOT_ID) {
            try {
                owoManager.handleMessage(client, index, message);
            } catch (e) {
                console.error(`[Akun ${index}] OwO handleMessage error:`, e);
            }
        }

        Promise.resolve(mimicManager.handle(message, client))
            .catch((err) => console.error('[Mimic] Error:', err?.message || err));

        const mentionsMe = message.mentions.users.has(client.user.id);
        const isDm = message.channel.type === 'DM';

        if ((mentionsMe || isDm) && message.author.id !== client.user.id) {
            let afkData = getAfkData(client.accountIndex); // file AFK milik akun ini sendiri (1-based)

            if (afkData.logsEnabled) {
                let cleanContent = message.content;

                cleanContent = cleanContent.replace(/<@!?(\d+)>/g, (match, id) => {
                    const user = client.users.cache.get(id);
                    return user ? `@${user.username}` : match;
                });

                cleanContent = cleanContent.replace(/<@&(\d+)>/g, (match, id) => {
                    const role = message.guild ? message.guild.roles.cache.get(id) : null;
                    return role ? `@${role.name}` : match;
                });

                cleanContent = cleanContent.replace(/<#(\d+)>/g, (match, id) => {
                    const channel = client.channels.cache.get(id);
                    return channel ? `#${channel.name}` : match;
                });

                cleanContent = cleanContent.replace(/<a?:(\w+):(\d+)>/g, ':$1:');

                const logEntry = {
                    id: Date.now().toString(),
                    user: message.author.tag,
                    userId: message.author.id,
                    channel: isDm ? 'DM' : message.channel.name || 'Unknown',
                    guild: message.guild ? message.guild.name : 'Direct Message',
                    content: cleanContent,
                    time: new Date().toLocaleString(),
                    link: message.url
                };

                // #13: cache + debounce flush 5 dtk (writeAfkLog, pola
                // writeActivityLog) — tidak lagi baca+tulis ulang file
                // per mention/DM.
                writeAfkLog(logEntry);
            }

            if (afkData.isOn) {
                const now = Date.now();
                const afkKey = `${index}:${message.author.id}`;
                const lastReply = afkCooldowns.get(afkKey) || 0;
                const startTime = afkData.startTime || 0;
                const cooldown = 5 * 60 * 1000;

                if (now - lastReply >= cooldown || lastReply < startTime) {
                    const reason = afkData.reason || "I'm currently AFK.";

                    try {
                        await message.reply(`${reason}`);
                        afkCooldowns.set(afkKey, now);
                    } catch (err) {
                        console.error(`[Akun ${index}] Failed to reply to AFK ping:`, err);
                    }
                }
            }
        }

        const makeLog = (type) => ({
            time: new Date().toLocaleString('id-ID', {
                timeZone: 'Asia/Jakarta'
            }),
            account: `Akun ${index}`,
            type,
            channel: message.guild ? `#${message.channel.name}` : 'DM',
            server: message.guild ? message.guild.name : `DM with ${message.author.tag}`,
            command: String(message.content || '').replace(/(--pass(?:phrase)?(?:\s+|=))\S+/gi, '$1[REDACTED]')
        });

        if (allowedManager.isAllowed(message.author.id) && index === firstActiveIndex) {
            const igHandled = await igManager.handle(message);
            if (igHandled) {
                writeActivityLog(makeLog('ig-fixer'));
                return;
            }

            const ytHandled = await ytManager.handle(message);
            if (ytHandled) {
                writeActivityLog(makeLog('yt-fixer'));
                return;
            }

            const handled = await calculator.handle(message);
            if (handled) {
                writeActivityLog(makeLog('calculator'));
                return;
            }

            const currencyHandled = await currency.handle(message);
            if (currencyHandled) {
                writeActivityLog(makeLog('currency'));
                return;
            }

            const qrHandled = await qrManager.handle(message, client, true, index);
            if (qrHandled) {
                writeActivityLog(makeLog('qr'));
                return;
            }

            const ipHandled = await ipCommand.handle(message);
            if (ipHandled) {
                writeActivityLog(makeLog('ip'));
                return;
            }
        }

        if (allowedManager.isAllowed(message.author.id)) {
            if (message.guild && client.ttsMap && client.ttsMap.has(message.guild.id)) {
                if (message.channel.id === client.ttsMap.get(message.guild.id) && !message.content.startsWith(client.prefix)) {
                    const ttsCommand = client.commands.get('tts');

                    if (ttsCommand && ttsCommand.speak) {
                        try {
                            await ttsCommand.speak(message, client);
                        } catch (err) {
                            console.error(`[Akun ${index}] TTS Speak Error:`, err);
                        }
                    }
                }
            }
        }

        if (!message.content.startsWith(client.prefix)) return;

        const args = message.content.slice(client.prefix.length).trim().split(/ +/);
        const commandName = args.shift().toLowerCase();

        if (!allowedManager.isAllowed(message.author.id)) return;

        const command = client.commands.get(commandName);

        if (!command) {
            const responseText = clipboardManager.getResponse(commandName);

            if (typeof responseText === 'string' && responseText.length > 0) {
                const referenceId = message.reference ? message.reference.messageId : null;

                if (message.author.id === client.user.id) {
                    try {
                        await message.delete();
                    } catch (e) {}
                } else if (message.guild && message.guild.me?.permissionsIn(message.channel)?.has('MANAGE_MESSAGES')) {
                    try {
                        await message.delete();
                    } catch (e) {}
                }

                if (referenceId) {
                    try {
                        const repliedMsg = await message.channel.messages.fetch(referenceId);

                        if (repliedMsg) {
                            await repliedMsg.reply({
                                content: responseText,
                                allowedMentions: {
                                    repliedUser: true
                                }
                            });
                        } else {
                            await message.channel.send(responseText);
                        }
                    } catch (e) {
                        await message.channel.send(responseText);
                    }
                } else {
                    await message.channel.send(responseText);
                }

                writeActivityLog(makeLog('clipboard'));
                return;
            }
        }

        if (!command) return;

        if (disabledFor('DISABLE_MUSIC_ACCOUNTS', index) && MUSIC_COMMANDS.has(command.name || commandName)) {
            try {
                await message.reply('```Music disabled for this account. Use another account for music.```');
            } catch (_) {}

            return;
        }

        if (disabledFor('DISABLE_STREAM_ACCOUNTS', index) && (STREAM_COMMANDS.has(command.name) || STREAM_COMMANDS.has(commandName))) {
            try {
                await message.reply('```Stream disabled for this account. Use another account for stream.```');
            } catch (_) {}

            return;
        }

        if (!checkCooldown(index, message.author.id, commandName)) return;

        writeActivityLog(makeLog('command'));

        if (command.autoDeleteInput || command.deleteInput) {
            setTimeout(() => {
                if (message.deletable || message.author.id === client.user.id) {
                    message.delete().catch(() => {});
                }
            }, Math.min(Math.max(Number(process.env.COMMAND_INPUT_DELETE_DELAY_MS) || 300, 0), 2147483647));
        }

        await command.execute(message, args, client);
    } catch (error) {
        console.error(`[Akun ${index}] Error in messageCreate:`, error);
    }
}

module.exports = { handleMessageCreate, flushActivityLog };

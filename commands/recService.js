// Service recorder (#32) — dipindah verbatim dari commands/rec.js.
// Berisi semua logika perekaman voice + playback + metadata yang dipakai
// command Discord (!rec) DAN dashboard. rec.js me-re-export modul ini
// agar pemanggil lama tidak berubah.
const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');
const { spawn } = require('child_process');
const voiceOwnership = require('../utils/voiceOwnership');

let _voiceModule = null;
function getVoice() {
    if (!_voiceModule) {
        _voiceModule = require('@discordjs/voice');
    }
    return _voiceModule;
}

let _OpusEncoder = null;
function getOpusEncoder() {
    if (!_OpusEncoder) {
        try {
            _OpusEncoder = require('@discordjs/opus').OpusEncoder;
        } catch (error) {
            const OpusScript = require('opusscript');
            _OpusEncoder = class {
                constructor(rate, channels) {
                    this.encoder = new OpusScript(rate, channels, OpusScript.Application.AUDIO);
                }
                decode(buffer) {
                    if (!this.encoder) throw new Error('Opus encoder already deleted');
                    return Buffer.from(this.encoder.decode(buffer));
                }
                delete() {
                    if (this.encoder && typeof this.encoder.delete === 'function') {
                        try { this.encoder.delete(); } catch (_) {}
                    }
                    this.encoder = null;
                }
            };
        }
    }
    return _OpusEncoder;
}

let ffmpegPath = 'ffmpeg';
try { ffmpegPath = require('ffmpeg-static'); } catch (e) {}

const RECORDINGS_DIR = path.join(__dirname, '..', 'dashboard', 'public', 'recordings');
const RECORDINGS_META = path.join(RECORDINGS_DIR, 'recordings.json');
const RECORDER_CONFIG_PATH = path.join(__dirname, '..', 'data', 'recorder_config.json');

const SILENCE_FRAME = Buffer.alloc(3840, 0);
const SILENCE_CHUNK_FRAMES = 500;
const SILENCE_CHUNK = Buffer.alloc(3840 * SILENCE_CHUNK_FRAMES, 0);
const OPUS_SILENCE_FRAME = Buffer.from([0xf8, 0xff, 0xfe]);

const REC_ERROR_HANDLER_ATTACHED = Symbol('recErrorHandlerAttached');
const botFlagCache = new WeakMap();
const userInfoCache = new WeakMap();
const userFetchTimestamps = new WeakMap();
const pendingUserFetches = new WeakMap();
const USER_FETCH_THROTTLE_MS = 30_000;
const MAX_CACHED_USERS_PER_CLIENT = 5000;

function getClientCacheMap(weakMap, client) {
    if (!client || typeof client !== 'object') return null;
    let map = weakMap.get(client);
    if (!map) {
        map = new Map();
        weakMap.set(client, map);
    }
    return map;
}

function setBoundedMapEntry(map, key, value) {
    if (!map) return;
    if (map.size >= MAX_CACHED_USERS_PER_CLIENT && !map.has(key)) {
        const firstKey = map.keys().next().value;
        if (firstKey !== undefined) map.delete(firstKey);
    }
    map.set(key, value);
}

function memoizeUser(client, userId, user, member = null) {
    const uid = String(userId || '');
    if (!client || !uid) return;
    const botMap = getClientCacheMap(botFlagCache, client);
    const infoMap = getClientCacheMap(userInfoCache, client);
    const prev = infoMap ? infoMap.get(uid) : null;

    let isBot = prev ? prev.isBot : undefined;
    if (user && typeof user.bot === 'boolean') {
        isBot = user.bot;
        setBoundedMapEntry(botMap, uid, user.bot);
    }

    let avatarUrl = prev?.avatarUrl || '';
    try {
        if (user && typeof user.displayAvatarURL === 'function') {
            avatarUrl = user.displayAvatarURL({ size: 64 }) || avatarUrl;
        }
    } catch (_) {}

    const displayName = member?.displayName || user?.globalName || user?.username || prev?.displayName || uid;
    const username = user?.username || prev?.username || displayName;

    if (user || member) {
        setBoundedMapEntry(infoMap, uid, {
            username,
            displayName,
            avatarUrl,
            isBot: Boolean(isBot),
        });
    }
}

function hasKnownBotFlag(client, guild, userId) {
    const uid = String(userId || '');
    if (!uid) return true;
    const member = guild?.members?.cache?.get(uid);
    if (member?.user && typeof member.user.bot === 'boolean') return true;
    const user = client?.users?.cache?.get(uid);
    if (user && typeof user.bot === 'boolean') return true;
    const botMap = client && typeof client === 'object' ? botFlagCache.get(client) : null;
    if (botMap && botMap.has(uid)) return true;
    return false;
}

function warmUserCache(client, guild, userId) {
    const uid = String(userId || '');
    if (!client || !uid) return null;
    const canFetchMember = Boolean(guild && typeof guild.members?.fetch === 'function');
    const canFetchUser = Boolean(typeof client.users?.fetch === 'function');
    if (!canFetchMember && !canFetchUser) return null;

    const pendingMap = getClientCacheMap(pendingUserFetches, client);
    if (pendingMap.has(uid)) return pendingMap.get(uid);

    const tsMap = getClientCacheMap(userFetchTimestamps, client);
    const now = Date.now();
    const lastTs = tsMap.get(uid) || 0;
    if (now - lastTs < USER_FETCH_THROTTLE_MS) return null;
    setBoundedMapEntry(tsMap, uid, now);

    const promise = (async () => {
        let member = null;
        let user = null;
        try {
            if (canFetchMember) {
                member = await guild.members.fetch(uid).catch(() => null);
                user = member?.user || null;
            }
            if (!user && canFetchUser) {
                user = await client.users.fetch(uid).catch(() => null);
            }
        } catch (_) {}
        if (user || member) {
            memoizeUser(client, uid, user || member?.user || null, member);
        }
        return { member, user };
    })().finally(() => {
        pendingMap.delete(uid);
    });

    pendingMap.set(uid, promise);
    return promise;
}

function attachConnectionErrorHandler(connection) {
    if (!connection || typeof connection.on !== 'function') return;
    if (connection[REC_ERROR_HANDLER_ATTACHED]) return;
    connection[REC_ERROR_HANDLER_ATTACHED] = true;
    connection.on('error', (err) => {
        console.warn('[rec] VoiceConnection error:', err?.message || err);
    });
}

function closeWriteStreamSafe(ws, timeoutMs = 3000) {
    return new Promise((resolve) => {
        if (!ws || ws.closed || ws.destroyed) return resolve();
        let settled = false;
        let finishTimer = null;
        const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (finishTimer) clearTimeout(finishTimer);
            resolve();
        };
        const timer = setTimeout(done, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
        if (typeof ws.once === 'function') {
            ws.once('close', done);
            ws.once('error', done);
            ws.once('finish', () => {
                if (ws.closed || typeof ws.fd !== 'number') {
                    done();
                } else {
                    finishTimer = setTimeout(done, 100);
                    if (typeof finishTimer.unref === 'function') finishTimer.unref();
                }
            });
        }
        try {
            if (!ws.writableEnded && typeof ws.end === 'function') {
                ws.end();
            } else if (ws.writableFinished && typeof ws.once !== 'function') {
                done();
            }
        } catch (_) {
            done();
        }
    });
}

function ensureDir() {
    if (!fs.existsSync(RECORDINGS_DIR)) fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

function loadAllFilterConfigs() {
    if (!fs.existsSync(RECORDER_CONFIG_PATH)) return {};
    try {
        const parsed = JSON.parse(fs.readFileSync(RECORDER_CONFIG_PATH, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function saveAllFilterConfigs(all) {
    const dir = path.dirname(RECORDER_CONFIG_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    atomicWriteJson(RECORDER_CONFIG_PATH, all, 2);
}

function normalizeUserIdList(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
        const id = String(item || '').trim();
        if (!/^\d{5,32}$/.test(id) || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}

function filterAccountKey(client) {
    return String(client?.user?.id || 'default');
}

function getRecorderFilter(client) {
    const all = loadAllFilterConfigs();
    const entry = all[filterAccountKey(client)];
    return {
        ignoreBots: entry && typeof entry.ignoreBots === 'boolean' ? entry.ignoreBots : true,
        mutedUserIds: normalizeUserIdList(entry?.mutedUserIds),
    };
}

function isUserBot(client, guild, userId) {
    const uid = String(userId || '');
    if (!uid) return false;
    const member = guild?.members?.cache?.get(uid);
    if (member?.user && typeof member.user.bot === 'boolean') {
        memoizeUser(client, uid, member.user, member);
        return member.user.bot;
    }
    const user = client?.users?.cache?.get(uid);
    if (user && typeof user.bot === 'boolean') {
        memoizeUser(client, uid, user, member || null);
        return user.bot;
    }
    const botMap = client && typeof client === 'object' ? botFlagCache.get(client) : null;
    if (botMap && botMap.has(uid)) {
        return Boolean(botMap.get(uid));
    }
    return false;
}

function shouldIgnoreUser(client, guild, userId, filter = null) {
    const uid = String(userId || '');
    if (!uid) return true;
    if (client?.user?.id && uid === String(client.user.id)) return true;
    const cfg = filter || getRecorderFilter(client);
    if (cfg.mutedUserIds.includes(uid)) return true;
    if (cfg.ignoreBots && isUserBot(client, guild, uid)) return true;
    return false;
}

function applyFilterToActiveSessions(client, filter) {
    const accountId = String(client?.user?.id || '');
    for (const session of activeSessions.values()) {
        if (!session?.active) continue;
        if (accountId && session.accountId && String(session.accountId) !== accountId) continue;
        session.filter = {
            ignoreBots: Boolean(filter.ignoreBots),
            mutedUserIds: [...filter.mutedUserIds],
        };
        const guild = client?.guilds?.cache?.get(session.guildId) || null;
        if (session.activeStreamsByUser) {
            for (const [uid, opusStream] of session.activeStreamsByUser.entries()) {
                if (shouldIgnoreUser(client, guild, uid, session.filter)) {
                    session.activeStreamsByUser.delete(uid);
                    if (session.activeOpusStreams) session.activeOpusStreams.delete(opusStream);
                    if (session.activeSubscriptions) session.activeSubscriptions.delete(uid);
                    try { opusStream.destroy(); } catch (_) {}
                }
            }
        }
        // If ignoreBots was turned OFF or a user was unmuted live, re-subscribe
        // any currently speaking users who are no longer ignored.
        const speakingUsers = session.connection?.receiver?.speaking?.users;
        if (speakingUsers && typeof session.onSpeakingStart === 'function') {
            const uids = speakingUsers instanceof Map
                ? speakingUsers.keys()
                : (speakingUsers instanceof Set || Array.isArray(speakingUsers))
                    ? speakingUsers
                    : (typeof speakingUsers.keys === 'function' ? speakingUsers.keys() : []);
            for (const rawUid of uids) {
                const uid = String(rawUid || '');
                if (!uid) continue;
                if (session.activeSubscriptions?.has(uid)) continue;
                if (!shouldIgnoreUser(client, guild, uid, session.filter)) {
                    try { session.onSpeakingStart(uid); } catch (_) {}
                }
            }
        }
    }
}

function setRecorderFilter(client, patch = {}) {
    const all = loadAllFilterConfigs();
    const key = filterAccountKey(client);
    const current = getRecorderFilter(client);

    let ignoreBots = current.ignoreBots;
    if (typeof patch.ignoreBots === 'boolean') {
        ignoreBots = patch.ignoreBots;
    }

    let mutedSet = new Set(current.mutedUserIds);
    if (Array.isArray(patch.mutedUserIds)) {
        mutedSet = new Set(normalizeUserIdList(patch.mutedUserIds));
    }

    if (patch.toggleMuteUserId != null) {
        const uid = String(patch.toggleMuteUserId).trim();
        if (/^\d{5,32}$/.test(uid)) {
            if (typeof patch.muted === 'boolean') {
                if (patch.muted) mutedSet.add(uid);
                else mutedSet.delete(uid);
            } else if (mutedSet.has(uid)) {
                mutedSet.delete(uid);
            } else {
                mutedSet.add(uid);
            }
        }
    }

    const next = {
        ignoreBots,
        mutedUserIds: Array.from(mutedSet),
    };
    all[key] = next;
    saveAllFilterConfigs(all);
    applyFilterToActiveSessions(client, next);
    return next;
}

function getVoiceChannelMembers(client, guildId, channelId) {
    if (!client || !guildId || !channelId) return [];
    const guild = client.guilds?.cache?.get(guildId);
    if (!guild) return [];

    const selfId = String(client.user?.id || '');
    const filter = getRecorderFilter(client);
    const session = getSession(client, guildId);
    const memberMap = new Map();

    const channel = guild.channels?.cache?.get(channelId);
    if (channel?.members && typeof channel.members.forEach === 'function') {
        channel.members.forEach((member, id) => {
            const uid = String(id || member?.id || '');
            if (uid && uid !== selfId) memberMap.set(uid, member);
        });
    }

    if (guild.voiceStates?.cache && typeof guild.voiceStates.cache.forEach === 'function') {
        guild.voiceStates.cache.forEach((vs) => {
            if (String(vs?.channelId || '') !== String(channelId)) return;
            const uid = String(vs?.id || vs?.member?.id || '');
            if (!uid || uid === selfId || memberMap.has(uid)) return;
            const member = vs.member || guild.members?.cache?.get(uid) || null;
            memberMap.set(uid, member);
        });
    }

    const infoMap = client && typeof client === 'object' ? userInfoCache.get(client) : null;
    const botMap = client && typeof client === 'object' ? botFlagCache.get(client) : null;
    const list = [];
    for (const [uid, member] of memberMap.entries()) {
        const user = member?.user || client.users?.cache?.get(uid) || null;
        if (user) {
            memoizeUser(client, uid, user, member);
        } else {
            warmUserCache(client, guild, uid);
        }
        const cachedInfo = infoMap ? infoMap.get(uid) : null;
        const isBot = user && typeof user.bot === 'boolean'
            ? user.bot
            : (botMap && botMap.has(uid) ? Boolean(botMap.get(uid)) : Boolean(cachedInfo?.isBot));
        const isManuallyMuted = filter.mutedUserIds.includes(uid);
        const isMutedByBotFilter = Boolean(filter.ignoreBots && isBot);
        const displayName = member?.displayName || user?.globalName || user?.username || cachedInfo?.displayName || uid;
        const username = user?.username || cachedInfo?.username || displayName;
        let avatarUrl = cachedInfo?.avatarUrl || '';
        try {
            if (user && typeof user.displayAvatarURL === 'function') {
                avatarUrl = user.displayAvatarURL({ size: 64 }) || avatarUrl;
            }
        } catch (_) {}

        list.push({
            id: uid,
            username,
            displayName,
            avatarUrl,
            isBot,
            isManuallyMuted,
            isMutedByBotFilter,
            isMuted: isManuallyMuted || isMutedByBotFilter,
            isSpeaking: Boolean(session?.activeSubscriptions?.has(uid)),
        });
    }

    list.sort((a, b) => {
        if (a.isBot !== b.isBot) return a.isBot ? 1 : -1;
        return a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' });
    });

    return list;
}

// Sanitasi filename recorder (H1): hanya basename polos .mp3 yang diizinkan —
// tolak `..`, pemisah path (`/` dan `\`), byte NUL, dan non-mp3 (seperti
// recordings.json atau direktori) — lalu pastikan hasil akhir tetap di dalam RECORDINGS_DIR.
function resolveRecordingPath(filename) {
    if (typeof filename !== 'string' || !filename || filename.includes('\0')) {
        throw new Error('Invalid recording filename');
    }
    if (filename !== path.basename(filename) || filename.includes('..')) {
        throw new Error('Invalid recording filename');
    }
    if (!/\.mp3$/i.test(filename)) {
        throw new Error('Invalid recording filename');
    }
    const resolved = path.resolve(RECORDINGS_DIR, filename);
    const rel = path.relative(RECORDINGS_DIR, resolved);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        throw new Error('Invalid recording filename');
    }
    return resolved;
}

function loadMeta() {
    ensureDir();
    if (!fs.existsSync(RECORDINGS_META)) return [];
    try { return JSON.parse(fs.readFileSync(RECORDINGS_META, 'utf8')); } catch { return []; }
}

function saveMeta(data) {
    ensureDir();
    atomicWriteJson(RECORDINGS_META, data, 2);
}

const activeSessions = new Map();
const startingSessions = new Set();
const playbackPlayers = new Map();
const playbackProcesses = new Map();
const activeMergeProcesses = new Set();

function sessionKey(client, guildId) {
    const accountId = client?.user?.id || 'default';
    return `${accountId}:${guildId}`;
}

function getSession(client, guildId) {
    return activeSessions.get(sessionKey(client, guildId)) || null;
}

const FFMPEG_ENV_ALLOWLIST = ['PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'SYSTEMROOT'];
const FFMPEG_MERGE_TIMEOUT_MS = 120_000;
const FFMPEG_STDERR_TAIL_BYTES = 4096;

function buildMinimalFfmpegEnv(srcEnv = process.env) {
    const out = {};
    for (const key of FFMPEG_ENV_ALLOWLIST) {
        if (srcEnv && typeof srcEnv[key] === 'string' && srcEnv[key].length > 0) {
            out[key] = srcEnv[key];
        }
    }
    return out;
}

function unlinkQuietly(filePath) {
    try {
        if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

function mergeRawToMp3(tracks, outputPath, timeoutMs = FFMPEG_MERGE_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        if (!Array.isArray(tracks) || tracks.length === 0) {
            return reject(new Error('No tracks to merge'));
        }

        const inputArgs = [];
        tracks.forEach(t => {
            inputArgs.push('-f', 's16le', '-ar', '48000', '-ac', '2', '-i', t.pcmPath);
        });

        let args;
        if (tracks.length === 1) {
            args = ['-y', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', tracks[0].pcmPath, '-c:a', 'libmp3lame', '-b:a', '192k', outputPath];
        } else {
            args = [
                '-y', ...inputArgs,
                '-filter_complex', `amix=inputs=${tracks.length}:duration=longest:dropout_transition=2:normalize=0`,
                '-c:a', 'libmp3lame', '-b:a', '192k',
                outputPath
            ];
        }

        let settled = false;
        let killTimer = null;
        let stderrTail = '';

        const proc = spawn(ffmpegPath, args, {
            stdio: ['ignore', 'ignore', 'pipe'],
            shell: false,
            windowsHide: true,
            env: buildMinimalFfmpegEnv(),
        });
        activeMergeProcesses.add(proc);

        const clearTimers = () => {
            clearTimeout(timer);
            if (killTimer) {
                clearTimeout(killTimer);
                killTimer = null;
            }
        };

        const finishResolve = () => {
            if (settled) return;
            settled = true;
            activeMergeProcesses.delete(proc);
            clearTimers();
            resolve();
        };

        const finishReject = (err) => {
            if (settled) return;
            settled = true;
            activeMergeProcesses.delete(proc);
            clearTimers();
            unlinkQuietly(outputPath);
            reject(err);
        };

        if (proc.stderr) {
            proc.stderr.on('data', (chunk) => {
                stderrTail = (stderrTail + chunk.toString('utf8')).slice(-FFMPEG_STDERR_TAIL_BYTES);
            });
        }

        const timer = setTimeout(() => {
            try {
                if (proc.exitCode === null && proc.signalCode === null) {
                    proc.kill('SIGTERM');
                }
            } catch (_) {}
            killTimer = setTimeout(() => {
                try {
                    if (proc.exitCode === null && proc.signalCode === null) {
                        proc.kill('SIGKILL');
                    }
                } catch (_) {}
            }, 3000);
            if (typeof killTimer.unref === 'function') killTimer.unref();
            const detail = stderrTail.trim().split(/\r?\n/).pop();
            finishReject(new Error(`ffmpeg merge timeout after ${Math.round(timeoutMs / 1000)}s${detail ? `: ${detail}` : ''}`));
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();

        proc.on('error', (err) => {
            finishReject(err);
        });

        proc.on('close', (code, signal) => {
            if (code === 0) {
                finishResolve();
            } else {
                const detail = stderrTail.trim().split(/\r?\n/).pop();
                const reason = code !== null ? `code ${code}` : `signal ${signal}`;
                finishReject(new Error(`ffmpeg failed (${reason})${detail ? `: ${detail}` : ''}`));
            }
        });
    });
}

function assertNoStreamBadgeConflict(client) {
    let st = null;
    try {
        const { manager: streamBadgeManager } = require('../streaming/manager');
        st = streamBadgeManager.getStatus(client?.accountIndex || 1, client);
    } catch (_) {
        return;
    }
    if (st && st.isRunning) {
        const where = [st.guildName, st.channelName ? `#${st.channelName}` : ''].filter(Boolean).join(' / ');
        const err = new Error(
            `Akun ini sedang menjalankan Stream Badge${where ? ` (${where})` : ''}. ` +
            'Stop Stream Badge dulu atau ganti ke akun lain untuk memakai Recorder.'
        );
        err.statusCode = 409;
        throw err;
    }
}

function primeVoiceReceive(connection) {
    try {
        const { VoiceConnectionStatus } = getVoice();
        if (connection?.state?.status !== VoiceConnectionStatus.Ready) return;
        if (typeof connection.playOpusPacket === 'function') {
            connection.playOpusPacket(OPUS_SILENCE_FRAME);
        }
    } catch (_) {}
}

// ---- DASHBOARD HELPERS ----
async function joinTargetVC(client, guildId, channelId) {
    const { joinVoiceChannel, entersState, VoiceConnectionStatus } = getVoice();
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new Error("Guild not found");

    // Akun user Discord hanya bisa berada di 1 VC global sekaligus.
    // Tolak dengan pesan jelas jika Stream Badge sedang aktif di akun ini
    // (baik di server yang sama maupun berbeda) agar tidak tarik-menarik VC.
    assertNoStreamBadgeConflict(client);

    // Clean up same-guild Music (Lavalink) if active
    try {
        const hasMusicQueue = Boolean(client.queueManager && typeof client.queueManager.has === 'function' && client.queueManager.has(guildId));
        const isMusicOwner = voiceOwnership.getOwner(client, guildId) === 'music';
        if (client.lavalink && (hasMusicQueue || isMusicOwner)) {
            try {
                await Promise.resolve(client.lavalink.destroyPlayer(guildId)).catch(() => {});
            } catch (_) {}
            if (client.queueManager && typeof client.queueManager.delete === 'function') {
                client.queueManager.delete(guildId);
            }
            if (client.lavalinkVoiceStates && Object.prototype.hasOwnProperty.call(client.lavalinkVoiceStates, guildId)) {
                delete client.lavalinkVoiceStates[guildId];
            }
        }
    } catch (_) {}

    // Clean up same-guild TTS if active
    try {
        if (client.ttsMap && typeof client.ttsMap.delete === 'function') {
            client.ttsMap.delete(guildId);
        }
    } catch (_) {}

    voiceOwnership.claim(client, guildId, 'recorder', channelId);

    let connection;
    try {
        connection = joinVoiceChannel({
            channelId, guildId,
            group: client.user.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: false, selfMute: false
        });
    } catch (err) {
        voiceOwnership.release(client, guildId, 'recorder');
        throw err;
    }

    attachConnectionErrorHandler(connection);

    try {
        await entersState(connection, VoiceConnectionStatus.Ready, 6000);
    } catch (e) {
        const status = connection?.state?.status;
        if (status === VoiceConnectionStatus.Destroyed || status === VoiceConnectionStatus.Disconnected) {
            voiceOwnership.release(client, guildId, 'recorder');
            try {
                if (status !== VoiceConnectionStatus.Destroyed && typeof connection.destroy === 'function') {
                    connection.destroy();
                }
            } catch (_) {}
            throw new Error(`Voice connection failed to become ready (${status})`);
        }
    }

    const finalStatus = connection?.state?.status;
    if (finalStatus === VoiceConnectionStatus.Destroyed || finalStatus === VoiceConnectionStatus.Disconnected) {
        voiceOwnership.release(client, guildId, 'recorder');
        try {
            if (finalStatus !== VoiceConnectionStatus.Destroyed && typeof connection.destroy === 'function') {
                connection.destroy();
            }
        } catch (_) {}
        throw new Error(`Voice connection is not ready (${finalStatus})`);
    }

    primeVoiceReceive(connection);

    return connection;
}

async function startRecordingDirect(client, guildId, channelId, authorStr) {
    assertNoStreamBadgeConflict(client);

    const key = sessionKey(client, guildId);
    if (activeSessions.has(key) || startingSessions.has(key)) {
        throw new Error('Recording already in progress');
    }
    startingSessions.add(key);

    try {
        const { getVoiceConnection, VoiceConnectionStatus, EndBehaviorType } = getVoice();
        const OpusEncoder = getOpusEncoder();

        let connection = getVoiceConnection(guildId, client.user.id);
        let g = client.guilds.cache.get(guildId);
        let c = g && channelId ? g.channels.cache.get(channelId) : null;

        const connStatus = connection?.state?.status;
        const isDeadConn = !connection || connStatus === VoiceConnectionStatus.Destroyed || connStatus === VoiceConnectionStatus.Disconnected;
        const requestedChId = channelId ? String(channelId) : null;
        const connChIdBefore = connection?.joinConfig?.channelId ? String(connection.joinConfig.channelId) : null;
        const isWrongChannel = Boolean(connection && requestedChId && connChIdBefore && connChIdBefore !== requestedChId);

        if (isDeadConn || isWrongChannel) {
            const targetJoinChId = c ? c.id : (requestedChId || connChIdBefore);
            if (targetJoinChId) {
                connection = await joinTargetVC(client, guildId, targetJoinChId);
                if (!c && g) c = g.channels.cache.get(targetJoinChId) || null;
            } else {
                throw new Error("Bot is not in VC and channelId is missing.");
            }
        } else {
            attachConnectionErrorHandler(connection);
            voiceOwnership.claim(client, guildId, 'recorder', c?.id || connChIdBefore || null);
            primeVoiceReceive(connection);
        }

        if (!c && g) {
            // Prioritaskan channel dari koneksi voice bot sendiri (bukan device lain user)
            const connChId = connection?.joinConfig?.channelId;
            if (connChId) c = g.channels.cache.get(connChId) || null;
            if (!c) {
                const member = g.members.cache.get(client.user.id);
                if (member && member.voice && member.voice.channel) c = member.voice.channel;
            }
        }

        ensureDir();
        const sessionId = Date.now().toString();
        const sessionDir = path.join(RECORDINGS_DIR, sessionId);
        fs.mkdirSync(sessionDir, { recursive: true });

        const receiver = connection.receiver;
        const recordingStartTime = Date.now();
        const userStreams = new Map();
        const activeOpusStreams = new Set();
        const activeSubscriptions = new Set();
        const activeStreamsByUser = new Map();
        const initialFilter = getRecorderFilter(client);

        const session = {
            client,
            accountId: client.user.id,
            sessionId, sessionDir,
            channelId: c ? c.id : '',
            channelName: c ? c.name : 'Unknown',
            guildId, guildName: g ? g.name : 'Unknown',
            startedAt: new Date().toISOString(),
            recordingStartTime,
            startedBy: authorStr || 'System',
            connection, userStreams, activeOpusStreams,
            activeSubscriptions, activeStreamsByUser,
            filter: initialFilter,
            active: true,
            onSpeakingStart: null,
            onConnectionDestroyed: null,
            onConnectionDisconnected: null,
            onConnectionReady: null,
            clearDisconnectTimer: null,
        };

        function getOrCreateUser(userId) {
            if (userStreams.has(userId)) return userStreams.get(userId);
            const pcmPath = path.join(sessionDir, `${userId}.pcm`);
            const writeStream = fs.createWriteStream(pcmPath);
            writeStream.on('error', () => {});
            const encoder = new OpusEncoder(48000, 2);

            const elapsed = Math.max(0, Date.now() - recordingStartTime);
            let remainingFrames = Math.floor(elapsed / 20);
            while (remainingFrames >= SILENCE_CHUNK_FRAMES) {
                writeStream.write(SILENCE_CHUNK);
                remainingFrames -= SILENCE_CHUNK_FRAMES;
            }
            if (remainingFrames > 0) {
                writeStream.write(SILENCE_CHUNK.subarray(0, remainingFrames * 3840));
            }

            const userData = {
                pcmPath,
                writeStream,
                encoder,
                silenceInterval: null,
                decodedPackets: 0,
                removed: false,
            };
            userStreams.set(userId, userData);
            return userData;
        }

        function beginSilence(userId) {
            if (!session.active) return;
            const u = userStreams.get(userId);
            if (!u || u.removed || u.silenceInterval) return;
            u.silenceInterval = setInterval(() => {
                if (!session.active || u.removed) {
                    endSilence(userId);
                    return;
                }
                const stream = u.writeStream;
                if (!stream || !stream.writable || stream.writableNeedDrain) return;
                stream.write(SILENCE_FRAME);
            }, 20);
            if (typeof u.silenceInterval.unref === 'function') u.silenceInterval.unref();
        }

        function endSilence(userId) {
            const u = userStreams.get(userId);
            if (!u || !u.silenceInterval) return;
            clearInterval(u.silenceInterval);
            u.silenceInterval = null;
        }

        function discardIgnoredUserTrack(uid) {
            const stream = activeStreamsByUser.get(uid);
            if (stream) {
                activeStreamsByUser.delete(uid);
                activeOpusStreams.delete(stream);
                activeSubscriptions.delete(uid);
                try { stream.destroy(); } catch (_) {}
            } else {
                activeSubscriptions.delete(uid);
            }
            const u = userStreams.get(uid);
            if (u) {
                u.removed = true;
                endSilence(uid);
                userStreams.delete(uid);
                if (typeof u.encoder?.delete === 'function') {
                    try { u.encoder.delete(); } catch (_) {}
                }
                closeWriteStreamSafe(u.writeStream, 1500).then(() => {
                    try { if (fs.existsSync(u.pcmPath)) fs.unlinkSync(u.pcmPath); } catch (_) {}
                });
            }
        }

        const onSpeakingStart = (userId) => {
            if (!session.active) return;
            const uid = String(userId || '');
            if (!uid) return;
            const guildObj = g || client.guilds.cache.get(guildId) || null;
            if (shouldIgnoreUser(client, guildObj, uid, session.filter)) return;

            // Under LOW_MEMORY_MODE, user/member may have been evicted; fetch asynchronously
            // and abort + discard track immediately if it turns out to be a bot or ignored user.
            if (!hasKnownBotFlag(client, guildObj, uid)) {
                const warmPromise = warmUserCache(client, guildObj, uid);
                if (warmPromise && typeof warmPromise.then === 'function') {
                    warmPromise.then(() => {
                        if (!session.active) return;
                        if (shouldIgnoreUser(client, guildObj, uid, session.filter)) {
                            discardIgnoredUserTrack(uid);
                        }
                    }).catch(() => {});
                }
            }

            if (activeSubscriptions.has(uid)) return;
            const userData = getOrCreateUser(uid);
            endSilence(uid);

            activeSubscriptions.add(uid);
            const opusStream = receiver.subscribe(uid, {
                end: { behavior: EndBehaviorType.AfterSilence, duration: 200 }
            });
            activeOpusStreams.add(opusStream);
            activeStreamsByUser.set(uid, opusStream);

            const cleanupSubscription = (startSilence) => {
                activeOpusStreams.delete(opusStream);
                if (activeStreamsByUser.get(uid) === opusStream) {
                    activeStreamsByUser.delete(uid);
                    activeSubscriptions.delete(uid);
                    if (startSilence && session.active && !userData.removed) {
                        beginSilence(uid);
                    }
                }
            };

            let decodeErrLogged = false;
            opusStream.on('data', (chunk) => {
                if (!session.active || userData.removed) return;
                if (shouldIgnoreUser(client, guildObj, uid, session.filter)) return;
                try {
                    const pcm = userData.encoder.decode(chunk);
                    if (pcm && pcm.length > 0) {
                        userData.decodedPackets += 1;
                        if (userData.writeStream.writable) userData.writeStream.write(pcm);
                    }
                } catch (e) {
                    if (!decodeErrLogged) {
                        decodeErrLogged = true;
                        console.warn(`[rec] Opus decode error for user ${uid}:`, e?.message || e);
                    }
                }
            });

            opusStream.on('end', () => cleanupSubscription(true));
            opusStream.on('close', () => cleanupSubscription(true));
            opusStream.on('error', (err) => {
                console.warn(`[rec] Audio stream error for user ${uid}:`, err?.message || err);
                cleanupSubscription(true);
            });
        };

        let disconnectRecoveryTimer = null;
        const clearDisconnectTimer = () => {
            if (disconnectRecoveryTimer) {
                clearTimeout(disconnectRecoveryTimer);
                disconnectRecoveryTimer = null;
            }
        };

        const onConnectionDestroyed = () => {
            if (activeSessions.get(key) !== session) return;
            activeSessions.delete(key);
            session.active = false;
            clearDisconnectTimer();
            try {
                if (session.connection) {
                    session.connection.off(VoiceConnectionStatus.Destroyed, onConnectionDestroyed);
                    session.connection.off(VoiceConnectionStatus.Disconnected, onConnectionDisconnected);
                    session.connection.off(VoiceConnectionStatus.Ready, onConnectionReady);
                }
            } catch (_) {}
            try {
                if (session.onSpeakingStart && session.connection?.receiver?.speaking) {
                    session.connection.receiver.speaking.off('start', session.onSpeakingStart);
                }
            } catch (e) {}
            for (const stream of session.activeOpusStreams) {
                try { stream.destroy(); } catch (e) {}
            }
            session.activeOpusStreams.clear();
            activeStreamsByUser.clear();
            activeSubscriptions.clear();

            const closePromises = [];
            for (const [, userData] of session.userStreams) {
                if (userData.silenceInterval) {
                    clearInterval(userData.silenceInterval);
                    userData.silenceInterval = null;
                }
                if (typeof userData.encoder?.delete === 'function') {
                    try { userData.encoder.delete(); } catch (_) {}
                }
                closePromises.push(closeWriteStreamSafe(userData.writeStream, 1500));
            }

            voiceOwnership.release(client, guildId, 'recorder');

            if (closePromises.length === 0) {
                try { fs.rmSync(session.sessionDir, { recursive: true, force: true }); } catch (_) {}
            } else {
                Promise.allSettled(closePromises).then(() => {
                    for (const [, userData] of session.userStreams) {
                        try { if (fs.existsSync(userData.pcmPath)) fs.unlinkSync(userData.pcmPath); } catch (_) {}
                    }
                    try { fs.rmSync(session.sessionDir, { recursive: true, force: true }); } catch (_) {}
                });
            }
        };

        const onConnectionDisconnected = () => {
            if (!session.active) return;
            clearDisconnectTimer();
            disconnectRecoveryTimer = setTimeout(() => {
                disconnectRecoveryTimer = null;
                if (!session.active) return;
                const st = connection?.state?.status;
                if (st !== VoiceConnectionStatus.Ready) {
                    onConnectionDestroyed();
                }
            }, 4000);
            if (typeof disconnectRecoveryTimer.unref === 'function') {
                disconnectRecoveryTimer.unref();
            }
        };

        const onConnectionReady = () => {
            clearDisconnectTimer();
        };

        session.onSpeakingStart = onSpeakingStart;
        session.onConnectionDestroyed = onConnectionDestroyed;
        session.onConnectionDisconnected = onConnectionDisconnected;
        session.onConnectionReady = onConnectionReady;
        session.clearDisconnectTimer = clearDisconnectTimer;

        receiver.speaking.on('start', onSpeakingStart);
        // Tangkap juga user yang sudah keburu berbicara saat tombol Start diklik
        if (receiver.speaking?.users && typeof receiver.speaking.users.keys === 'function') {
            for (const uid of receiver.speaking.users.keys()) {
                onSpeakingStart(uid);
            }
        }
        connection.on(VoiceConnectionStatus.Disconnected, onConnectionDisconnected);
        connection.on(VoiceConnectionStatus.Ready, onConnectionReady);
        connection.once(VoiceConnectionStatus.Destroyed, onConnectionDestroyed);
        activeSessions.set(key, session);
    } finally {
        startingSessions.delete(key);
    }
}

async function stopRecordingDirect(client, guildId) {
    const key = sessionKey(client, guildId);
    const session = activeSessions.get(key);
    if (!session) throw new Error("No active recording in this server");
    activeSessions.delete(key);

    session.active = false;
    if (typeof session.clearDisconnectTimer === 'function') {
        try { session.clearDisconnectTimer(); } catch (_) {}
    }
    try {
        if (session.connection) {
            const { VoiceConnectionStatus } = getVoice();
            if (session.onConnectionDestroyed) {
                session.connection.off(VoiceConnectionStatus.Destroyed, session.onConnectionDestroyed);
            }
            if (session.onConnectionDisconnected) {
                session.connection.off(VoiceConnectionStatus.Disconnected, session.onConnectionDisconnected);
            }
            if (session.onConnectionReady) {
                session.connection.off(VoiceConnectionStatus.Ready, session.onConnectionReady);
            }
        }
    } catch (e) {}
    try {
        if (session.onSpeakingStart && session.connection?.receiver?.speaking) {
            session.connection.receiver.speaking.off('start', session.onSpeakingStart);
        }
    } catch (e) {}

    if (session.activeOpusStreams) {
        for (const stream of session.activeOpusStreams) {
            try { stream.destroy(); } catch (e) {}
        }
        session.activeOpusStreams.clear();
    }
    if (session.activeStreamsByUser) session.activeStreamsByUser.clear();
    if (session.activeSubscriptions) session.activeSubscriptions.clear();

    const durationMs = Date.now() - session.recordingStartTime;
    const closePromises = [];
    for (const [, userData] of session.userStreams) {
        if (userData.silenceInterval) {
            clearInterval(userData.silenceInterval);
            userData.silenceInterval = null;
        }
        if (typeof userData.encoder?.delete === 'function') {
            try { userData.encoder.delete(); } catch (_) {}
        }
        closePromises.push(closeWriteStreamSafe(userData.writeStream, 3000));
    }

    await Promise.allSettled(closePromises);

    const safeChannelName = session.channelName.replace(/[^a-z0-9]/gi, '_');
    const safeGuildName = session.guildName.replace(/[^a-z0-9]/gi, '_');
    const filename = `${safeGuildName}_${safeChannelName}_${session.sessionId}.mp3`;
    const outputPath = path.join(RECORDINGS_DIR, filename);

    try {
        const tracks = [];
        let totalPackets = 0;
        for (const [userId, userData] of session.userStreams) {
            const pktCount = Number(userData.decodedPackets) || 0;
            totalPackets += pktCount;
            if (pktCount > 0 && fs.existsSync(userData.pcmPath)) {
                const stat = fs.statSync(userData.pcmPath);
                if (stat.size > 0) tracks.push({ userId, pcmPath: userData.pcmPath });
            }
        }

        console.log(`[rec] stopped ${filename}: ${tracks.length} track(s), decodedPackets=${totalPackets}`);

        if (totalPackets === 0) {
            throw new Error("Recording stopped but no voice audio was decoded");
        }
        if (tracks.length === 0) {
            throw new Error("Recording stopped but no audio captured");
        }

        await mergeRawToMp3(tracks, outputPath);
    } finally {
        for (const [, userData] of session.userStreams) {
            try { if (fs.existsSync(userData.pcmPath)) fs.unlinkSync(userData.pcmPath); } catch (e) {}
        }
        try { fs.rmSync(session.sessionDir, { recursive: true, force: true }); } catch (e) {}
    }

    const meta = loadMeta();
    const fileStat = await fs.promises.stat(outputPath);
    const durationSec = Math.round(durationMs / 1000);
    const maxNum = meta.reduce((acc, curr) => Math.max(acc, curr.number || 0), 0);

    meta.push({
        number: maxNum + 1,
        sessionId: session.sessionId,
        filename: filename,
        channel: session.channelName,
        guild: session.guildName,
        guildId: session.guildId,
        startedAt: session.startedAt,
        duration: durationSec,
        startedBy: session.startedBy,
        fileSize: fileStat.size
    });
    saveMeta(meta);
}

async function playRecordingDirect(client, guildId, filename) {
    const filePath = resolveRecordingPath(filename);
    let stat;
    try {
        stat = fs.lstatSync(filePath);
    } catch {
        throw new Error("File not found");
    }
    if (!stat.isFile()) throw new Error("Invalid recording filename");

    const { getVoiceConnection, VoiceConnectionStatus, createAudioPlayer, createAudioResource, AudioPlayerStatus, NoSubscriberBehavior } = getVoice();
    const key = sessionKey(client, guildId);
    let connection = getVoiceConnection(guildId, client.user.id);
    if (
        !connection ||
        connection.state?.status === VoiceConnectionStatus.Destroyed ||
        connection.state?.status === VoiceConnectionStatus.Disconnected
    ) {
        throw new Error("Bot must be in the voice channel first.");
    }

    if (playbackPlayers.has(key)) {
        try { playbackPlayers.get(key).stop(); } catch (e) {}
        playbackPlayers.delete(key);
    }
    if (playbackProcesses.has(key)) {
        try { playbackProcesses.get(key).kill(); } catch (e) {}
        playbackProcesses.delete(key);
    }

    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    const onConnDestroy = () => {
        if (playbackPlayers.get(key) === player) {
            try { player.stop(); } catch (_) {}
            playbackPlayers.delete(key);
        }
    };
    const detachDestroy = () => {
        try {
            if (typeof connection.off === 'function') {
                connection.off(VoiceConnectionStatus.Destroyed, onConnDestroy);
            }
        } catch (_) {}
    };

    if (typeof connection.once === 'function') {
        connection.once(VoiceConnectionStatus.Destroyed, onConnDestroy);
    }
    player.on('error', () => {
        detachDestroy();
        if (playbackPlayers.get(key) === player) playbackPlayers.delete(key);
    });
    playbackPlayers.set(key, player);
    connection.subscribe(player);

    const resource = createAudioResource(filePath, { inlineVolume: true });
    resource.volume.setVolume(1);
    player.play(resource);

    player.on(AudioPlayerStatus.Idle, () => {
        detachDestroy();
        if (playbackPlayers.get(key) === player) playbackPlayers.delete(key);
    });
}

function stopPlaybackDirect(guildIdOrClient, maybeGuildId = null) {
    let client = null;
    let guildId = guildIdOrClient;
    if (guildIdOrClient && typeof guildIdOrClient === 'object' && guildIdOrClient.user) {
        client = guildIdOrClient;
        guildId = maybeGuildId;
    } else if (maybeGuildId && typeof maybeGuildId === 'object' && maybeGuildId.user) {
        client = maybeGuildId;
    }

    if (client && client.user?.id) {
        const key = sessionKey(client, guildId);
        if (playbackPlayers.has(key)) {
            try { playbackPlayers.get(key).stop(); } catch (e) {}
            playbackPlayers.delete(key);
        }
        return;
    }

    for (const [key, player] of playbackPlayers.entries()) {
        if (key === guildId || key.endsWith(`:${guildId}`)) {
            try { player.stop(); } catch (e) {}
            playbackPlayers.delete(key);
        }
    }
}

function deleteRecordingDirect(filename) {
    const filePath = resolveRecordingPath(filename);
    let stat = null;
    try {
        stat = fs.lstatSync(filePath);
    } catch (e) {
        if (e.code !== 'ENOENT') throw e;
    }
    if (stat && !stat.isFile()) {
        throw new Error('Invalid recording filename');
    }
    const meta = loadMeta();
    const idx = meta.findIndex(r => r.filename === filename);
    if (idx !== -1) {
        meta.splice(idx, 1);
        saveMeta(meta);
    }
    if (stat && stat.isFile()) fs.unlinkSync(filePath);
}

function setSelfMuteDirect(client, guildId, muted = undefined) {
    const gid = String(guildId || '').trim();
    if (!gid) {
        const err = new Error('guildId is required');
        err.statusCode = 400;
        throw err;
    }
    if (voiceOwnership.getOwner(client, gid) === 'tts') {
        const err = new Error('Voice connection is owned by TTS, not Recorder');
        err.statusCode = 400;
        throw err;
    }
    const { getVoiceConnection, VoiceConnectionStatus } = getVoice();
    const conn = getVoiceConnection(gid, client.user.id);
    const st = conn?.state?.status;
    if (!conn || !st || st === VoiceConnectionStatus.Destroyed || st === VoiceConnectionStatus.Disconnected) {
        const err = new Error('Recorder is not connected to a voice channel in this server');
        err.statusCode = 400;
        throw err;
    }
    const nextMuted = typeof muted === 'boolean' ? muted : !Boolean(conn.joinConfig?.selfMute);
    const ok = typeof conn.rejoin === 'function'
        ? conn.rejoin({ selfMute: nextMuted, selfDeaf: false })
        : false;
    if (!ok) {
        // Fallback: update joinConfig & send OP 4 directly if adapter rejected rejoin
        if (conn.joinConfig) {
            conn.joinConfig.selfMute = nextMuted;
            conn.joinConfig.selfDeaf = false;
        }
        const chId = conn.joinConfig?.channelId || voiceOwnership.getEntry(client, gid)?.channelId || null;
        if (!chId) {
            const err = new Error('Voice channel not found for mute toggle');
            err.statusCode = 400;
            throw err;
        }
        voiceOwnership.sendVoiceState(client, gid, chId, { selfMute: nextMuted, selfDeaf: false });
    }
    return { isMuted: nextMuted };
}

async function stopAll() {
    for (const player of playbackPlayers.values()) {
        try { player.stop(); } catch {}
    }
    playbackPlayers.clear();

    for (const proc of playbackProcesses.values()) {
        try {
            if (proc && proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
        } catch {}
    }
    playbackProcesses.clear();

    for (const proc of activeMergeProcesses) {
        try {
            if (proc && proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
        } catch {}
    }
    activeMergeProcesses.clear();

    const closePromises = [];
    const sessions = Array.from(activeSessions.entries());
    activeSessions.clear();
    startingSessions.clear();

    for (const [, session] of sessions) {
        session.active = false;
        if (typeof session.clearDisconnectTimer === 'function') {
            try { session.clearDisconnectTimer(); } catch {}
        }
        try {
            if (session.connection) {
                const { VoiceConnectionStatus } = getVoice();
                if (session.onConnectionDestroyed) {
                    session.connection.off(VoiceConnectionStatus.Destroyed, session.onConnectionDestroyed);
                }
                if (session.onConnectionDisconnected) {
                    session.connection.off(VoiceConnectionStatus.Disconnected, session.onConnectionDisconnected);
                }
                if (session.onConnectionReady) {
                    session.connection.off(VoiceConnectionStatus.Ready, session.onConnectionReady);
                }
            }
        } catch {}
        try {
            if (session.onSpeakingStart && session.connection?.receiver?.speaking) {
                session.connection.receiver.speaking.off('start', session.onSpeakingStart);
            }
        } catch {}
        if (session.activeOpusStreams) {
            for (const stream of session.activeOpusStreams) {
                try { stream.destroy(); } catch {}
            }
            session.activeOpusStreams.clear();
        }
        if (session.activeStreamsByUser) session.activeStreamsByUser.clear();
        if (session.activeSubscriptions) session.activeSubscriptions.clear();

        const sessionClosePromises = [];
        if (session.userStreams) {
            for (const [, userData] of session.userStreams) {
                if (userData.silenceInterval) {
                    clearInterval(userData.silenceInterval);
                    userData.silenceInterval = null;
                }
                if (typeof userData.encoder?.delete === 'function') {
                    try { userData.encoder.delete(); } catch {}
                }
                sessionClosePromises.push(closeWriteStreamSafe(userData.writeStream, 1500));
            }
        }
        if (session.client && session.guildId) {
            try { voiceOwnership.release(session.client, session.guildId, 'recorder'); } catch {}
        }
        closePromises.push(
            Promise.allSettled(sessionClosePromises).then(() => {
                if (session.userStreams) {
                    for (const [, userData] of session.userStreams) {
                        unlinkQuietly(userData.pcmPath);
                    }
                }
                try {
                    if (session.sessionDir) fs.rmSync(session.sessionDir, { recursive: true, force: true });
                } catch {}
            })
        );
    }

    if (closePromises.length > 0) {
        await Promise.allSettled(closePromises);
    }
}

module.exports = {
    activeSessions,
    playbackPlayers,
    playbackProcesses,
    sessionKey,
    getSession,
    loadMeta,
    getRecorderFilter,
    setRecorderFilter,
    getVoiceChannelMembers,
    isUserBot,
    shouldIgnoreUser,
    joinTargetVC,
    setSelfMuteDirect,
    startRecordingDirect,
    stopRecordingDirect,
    playRecordingDirect,
    stopPlaybackDirect,
    deleteRecordingDirect,
    resolveRecordingPath,
    stopAll,
    close: stopAll
};

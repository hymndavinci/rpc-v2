// Service recorder (#32) — dipindah verbatim dari commands/rec.js.
// Berisi semua logika perekaman voice + playback + metadata yang dipakai
// command Discord (!rec) DAN dashboard. rec.js me-re-export modul ini
// agar pemanggil lama tidak berubah.
const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');
const { spawn } = require('child_process');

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
                    return Buffer.from(this.encoder.decode(buffer));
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

const SILENCE_FRAME = Buffer.alloc(3840, 0);

function ensureDir() {
    if (!fs.existsSync(RECORDINGS_DIR)) fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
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

function sessionKey(client, guildId) {
    const accountId = client?.user?.id || 'default';
    return `${accountId}:${guildId}`;
}

function getSession(client, guildId) {
    return activeSessions.get(sessionKey(client, guildId)) || null;
}

function mergeRawToMp3(tracks, outputPath) {
    return new Promise((resolve, reject) => {
        if (tracks.length === 0) return reject(new Error('No tracks to merge'));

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

        const proc = spawn(ffmpegPath, args);
        proc.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg failed ' + code)));
        proc.on('error', reject);
    });
}

// ---- DASHBOARD HELPERS ----
async function joinTargetVC(client, guildId, channelId) {
    const { joinVoiceChannel, entersState, VoiceConnectionStatus } = getVoice();
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new Error("Guild not found");
    try {
        const { manager: streamBadgeManager } = require('../streaming/manager');
        const st = streamBadgeManager.getStatus(client.accountIndex || 1, client);
        if (st && st.isRunning) {
            await streamBadgeManager.stop(client.accountIndex || 1, { silent: true }).catch(() => {});
        }
    } catch (_) {}
    const connection = joinVoiceChannel({
        channelId, guildId,
        group: client.user.id,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: false, selfMute: false
    });
    // Wait shorter time, prevent extreme hangs
    try {
        await entersState(connection, VoiceConnectionStatus.Ready, 4000);
    } catch(e) {
        // Disregard strict state timeout if connection object is present
        // since often it is connected but DJS missed the state update packet
    }
    return connection;
}

async function startRecordingDirect(client, guildId, channelId, authorStr) {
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
        let c = g ? g.channels.cache.get(channelId) : null;

        if (!connection && c) {
            connection = await joinTargetVC(client, guildId, c.id);
        } else if (!connection) {
            throw new Error("Bot is not in VC and channelId is missing.");
        }

        if (!c && g) {
            // Find channel looking at connection
            const member = g.members.cache.get(client.user.id);
            if (member && member.voice && member.voice.channel) c = member.voice.channel;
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

        const session = {
            accountId: client.user.id,
            sessionId, sessionDir,
            channelId: c ? c.id : '',
            channelName: c ? c.name : 'Unknown',
            guildId, guildName: g ? g.name : 'Unknown',
            startedAt: new Date().toISOString(),
            recordingStartTime,
            startedBy: authorStr || 'System',
            connection, userStreams, activeOpusStreams,
            active: true,
            onSpeakingStart: null,
            onConnectionDestroyed: null,
        };

        function getOrCreateUser(userId) {
            if (userStreams.has(userId)) return userStreams.get(userId);
            const pcmPath = path.join(sessionDir, `${userId}.pcm`);
            const writeStream = fs.createWriteStream(pcmPath);
            writeStream.on('error', () => {});
            const encoder = new OpusEncoder(48000, 2);

            const elapsed = Date.now() - recordingStartTime;
            const padFrames = Math.floor(elapsed / 20);
            for (let i = 0; i < padFrames; i++) writeStream.write(SILENCE_FRAME);

            const userData = { pcmPath, writeStream, encoder, silenceInterval: null };
            userStreams.set(userId, userData);
            return userData;
        }

        function beginSilence(userId) {
            if (!session.active) return;
            const u = userStreams.get(userId);
            if (!u || u.silenceInterval) return;
            u.silenceInterval = setInterval(() => {
                if (!session.active) {
                    endSilence(userId);
                    return;
                }
                if (u.writeStream.writable) u.writeStream.write(SILENCE_FRAME);
            }, 20);
        }

        function endSilence(userId) {
            const u = userStreams.get(userId);
            if (!u || !u.silenceInterval) return;
            clearInterval(u.silenceInterval);
            u.silenceInterval = null;
        }

        const onSpeakingStart = (userId) => {
            if (!session.active) return;
            if (activeSubscriptions.has(userId)) return;
            const userData = getOrCreateUser(userId);
            endSilence(userId);

            activeSubscriptions.add(userId);
            const opusStream = receiver.subscribe(userId, {
                end: { behavior: EndBehaviorType.AfterSilence, duration: 200 }
            });
            activeOpusStreams.add(opusStream);

            const cleanupSubscription = (startSilence) => {
                activeOpusStreams.delete(opusStream);
                activeSubscriptions.delete(userId);
                if (startSilence && session.active) beginSilence(userId);
            };

            opusStream.on('data', (chunk) => {
                if (!session.active) return;
                try {
                    const pcm = userData.encoder.decode(chunk);
                    if (userData.writeStream.writable) userData.writeStream.write(pcm);
                } catch (e) {}
            });

            opusStream.on('end', () => cleanupSubscription(true));
            opusStream.on('close', () => cleanupSubscription(false));
            opusStream.on('error', () => cleanupSubscription(false));
        };

        const onConnectionDestroyed = () => {
            if (activeSessions.get(key) !== session) return;
            activeSessions.delete(key);
            session.active = false;
            try {
                if (session.onSpeakingStart && session.connection?.receiver?.speaking) {
                    session.connection.receiver.speaking.off('start', session.onSpeakingStart);
                }
            } catch (e) {}
            for (const stream of session.activeOpusStreams) {
                try { stream.destroy(); } catch (e) {}
            }
            session.activeOpusStreams.clear();
            activeSubscriptions.clear();
            for (const [, userData] of session.userStreams) {
                if (userData.silenceInterval) {
                    clearInterval(userData.silenceInterval);
                    userData.silenceInterval = null;
                }
                try { userData.writeStream.end(); } catch (e) {}
            }
        };

        session.onSpeakingStart = onSpeakingStart;
        session.onConnectionDestroyed = onConnectionDestroyed;
        receiver.speaking.on('start', onSpeakingStart);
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
    try {
        if (session.onConnectionDestroyed && session.connection) {
            const { VoiceConnectionStatus } = getVoice();
            session.connection.off(VoiceConnectionStatus.Destroyed, session.onConnectionDestroyed);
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

    const durationMs = Date.now() - session.recordingStartTime;
    for (const [, userData] of session.userStreams) {
        if (userData.silenceInterval) { clearInterval(userData.silenceInterval); userData.silenceInterval = null; }
        try { userData.writeStream.end(); } catch (e) {}
    }

    await new Promise(r => setTimeout(r, 2000)); // wait for streams to close

    const safeChannelName = session.channelName.replace(/[^a-z0-9]/gi, '_');
    const safeGuildName = session.guildName.replace(/[^a-z0-9]/gi, '_');
    const filename = `${safeGuildName}_${safeChannelName}_${session.sessionId}.mp3`;
    const outputPath = path.join(RECORDINGS_DIR, filename);

    try {
        const tracks = [];
        for (const [userId, userData] of session.userStreams) {
            if (fs.existsSync(userData.pcmPath)) {
                const stat = fs.statSync(userData.pcmPath);
                if (stat.size > 0) tracks.push({ userId, pcmPath: userData.pcmPath });
            }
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

    const { getVoiceConnection, createAudioPlayer, createAudioResource, AudioPlayerStatus, NoSubscriberBehavior } = getVoice();
    const key = sessionKey(client, guildId);
    let connection = getVoiceConnection(guildId, client.user.id);
    if (!connection) throw new Error("Bot must be in the voice channel first.");
    
    if (playbackPlayers.has(key)) {
        try { playbackPlayers.get(key).stop(); } catch(e) {}
    }
    if (playbackProcesses.has(key)) {
        try { playbackProcesses.get(key).kill(); } catch(e) {}
    }

    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    player.on('error', () => {
        if (playbackPlayers.get(key) === player) playbackPlayers.delete(key);
    });
    playbackPlayers.set(key, player);
    connection.subscribe(player);

    const resource = createAudioResource(filePath, { inlineVolume: true });
    resource.volume.setVolume(1);
    player.play(resource);

    player.on(AudioPlayerStatus.Idle, () => {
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

module.exports = {
    activeSessions,
    playbackPlayers,
    playbackProcesses,
    sessionKey,
    getSession,
    loadMeta,
    joinTargetVC,
    startRecordingDirect,
    stopRecordingDirect,
    playRecordingDirect,
    stopPlaybackDirect,
    deleteRecordingDirect,
    resolveRecordingPath
};

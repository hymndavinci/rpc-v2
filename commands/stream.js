'use strict';

const { manager, PRESETS } = require('../streaming/manager');

const SNOWFLAKE_RE = /^\d{15,22}$/;
const CHANNEL_MENTION_RE = /^<#(\d{15,22})>$/;
const VALID_PRESETS = Object.keys(PRESETS);

function parseChannelId(raw) {
    const str = String(raw || '').trim();
    if (SNOWFLAKE_RE.test(str)) return str;
    const mention = str.match(CHANNEL_MENTION_RE);
    return mention ? mention[1] : '';
}

function parsePreset(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PRESETS, key) ? key : '';
}

function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
    if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
    return `${secs}s`;
}

function formatHours(ms) {
    const hours = Math.max(0, Number(ms) || 0) / 3_600_000;
    return `${hours.toFixed(2)}h`;
}

function getPrefix(message, client) {
    if (client?.prefix) return client.prefix;
    if (process.env.PREFIX) return process.env.PREFIX;
    const raw = String(message?.content || '').trim();
    const first = raw[0];
    if (first && !/[a-zA-Z0-9]/.test(first)) return first;
    return '!';
}

function formatStatusBlock(accountIndex, status) {
    const presetInfo = PRESETS[status.config?.preset] || PRESETS['ultra-light'];
    const targetParts = [];
    if (status.guildName) targetParts.push(status.guildName);
    if (status.channelName) targetParts.push(`#${status.channelName}`);
    const targetLabel = targetParts.length
        ? `${targetParts.join(' / ')}${status.channelId ? ` (${status.channelId})` : ''}`
        : (status.channelId ? `<#${status.channelId}> (${status.channelId})` : 'Not configured');

    const lines = [
        `GO LIVE STREAM STATUS (Account #${accountIndex})`,
        '────────────────────────────────────',
        `Status       : ${status.status}`,
        `Target       : ${targetLabel}`,
        `Preset       : ${presetInfo ? presetInfo.label : (status.config?.preset || 'ultra-light')}`,
        `Session      : ${formatDuration(status.sessionElapsedMs)}`,
        `Total Farmed : ${formatHours(status.totalStreamMs)} (${formatDuration(status.totalStreamMs)})`,
        `Reconnects   : ${status.reconnectCount || 0} (auto: ${status.config?.autoReconnect ? 'on' : 'off'})`,
    ];

    if (status.lastError) {
        lines.push(`Last Error   : ${status.lastError}`);
    }

    lines.push('Dashboard    : /stream');
    return '```txt\n' + lines.join('\n') + '\n```';
}

function resolveGuildIdForChannel(client, channelId, fallbackGuildId) {
    if (channelId && client?.channels?.cache) {
        const ch = client.channels.cache.get(channelId);
        if (ch?.guildId) return ch.guildId;
        if (ch?.guild?.id) return ch.guild.id;
    }
    if (channelId && client?.guilds?.cache) {
        for (const guild of client.guilds.cache.values()) {
            if (guild.channels?.cache?.has(channelId)) {
                return guild.id;
            }
        }
    }
    return fallbackGuildId || '';
}

module.exports = {
    name: 'stream',
    aliases: ['golive', 'streambadge'],
    category: 'Music',
    description: 'Start Go Live stream badge farmer in a voice channel',
    usage: 'stream [channel_id|status|stop] [ultra-light|low|standard]',
    async execute(message, args, client) {
        const accountIndex = (client && client.accountIndex) || 1;
        const prefix = getPrefix(message, client);
        const firstArg = String(args[0] || '').trim();
        const firstLower = firstArg.toLowerCase();

        if (firstLower === 'stop' || firstLower === 'off') {
            try {
                await manager.stop(accountIndex);
                return message.reply('Go Live stream stopped and disconnected from voice channel.');
            } catch (err) {
                return message.reply(`Failed to stop stream: ${err.message || err}`);
            }
        }

        if (firstLower === 'status' || firstLower === 'info') {
            try {
                const status = manager.getStatus(accountIndex, client);
                return message.reply(formatStatusBlock(accountIndex, status));
            } catch (err) {
                return message.reply(`Failed to get stream status: ${err.message || err}`);
            }
        }

        let explicitChannelId = '';
        let preset = '';

        if (firstArg) {
            const parsedChannel = parseChannelId(firstArg);
            const parsedPreset = parsePreset(firstArg);

            if (parsedChannel) {
                explicitChannelId = parsedChannel;
                if (args[1]) {
                    const secondPreset = parsePreset(args[1]);
                    if (!secondPreset) {
                        return message.reply(
                            `Invalid preset \`${args[1]}\`. Valid presets: ${VALID_PRESETS.map((p) => `\`${p}\``).join(', ')}.\n` +
                            `Usage: \`${prefix}stream [channel_id|status|stop] [ultra-light|low|standard]\``
                        );
                    }
                    preset = secondPreset;
                }
            } else if (parsedPreset) {
                preset = parsedPreset;
                if (args[1]) {
                    const secondChannel = parseChannelId(args[1]);
                    if (!secondChannel) {
                        return message.reply(
                            `Invalid channel \`${args[1]}\`.\n` +
                            `Usage: \`${prefix}stream [channel_id|status|stop] [ultra-light|low|standard]\``
                        );
                    }
                    explicitChannelId = secondChannel;
                }
            } else {
                return message.reply(
                    `Invalid argument \`${firstArg}\`.\n` +
                    `Usage: \`${prefix}stream [channel_id|status|stop] [ultra-light|low|standard]\``
                );
            }
        }

        const savedConfig = manager.getConfig(accountIndex);
        let channelId = explicitChannelId;
        let guildId = '';

        if (channelId) {
            guildId = resolveGuildIdForChannel(
                client,
                channelId,
                message.guild?.id || savedConfig.guildId
            );
        } else {
            const authorVoiceChannelId =
                message.member?.voice?.channelId ||
                message.guild?.members?.cache?.get(message.author?.id)?.voice?.channelId ||
                message.guild?.voiceStates?.cache?.get(message.author?.id)?.channelId ||
                '';

            if (authorVoiceChannelId) {
                channelId = authorVoiceChannelId;
                guildId = resolveGuildIdForChannel(
                    client,
                    channelId,
                    message.guild?.id || savedConfig.guildId
                );
            } else if (savedConfig.channelId) {
                channelId = savedConfig.channelId;
                guildId = resolveGuildIdForChannel(
                    client,
                    channelId,
                    savedConfig.guildId || message.guild?.id
                );
            }
        }

        if (!guildId || !channelId) {
            return message.reply(
                'No voice channel found. Join a voice channel first, provide a `channel_id`, or configure a target in Dashboard `/stream`.\n' +
                `Usage: \`${prefix}stream [channel_id|status|stop] [ultra-light|low|standard]\``
            );
        }

        const overrides = { guildId, channelId };
        if (preset) {
            overrides.preset = preset;
        }

        try {
            const status = await manager.start(client, accountIndex, overrides);
            const activePreset = PRESETS[status.config?.preset] || PRESETS['ultra-light'];
            const targetName = status.guildName && status.channelName
                ? `${status.guildName} / <#${status.channelId}> (#${status.channelName})`
                : `<#${status.channelId}>`;

            return message.reply(
                `Go Live stream started in ${targetName}\n` +
                `Preset: **${activePreset ? activePreset.label : status.config.preset}**\n` +
                `Monitor live status & logs in Dashboard \`/stream\` tab (or run \`${prefix}stream status\`).`
            );
        } catch (err) {
            return message.reply(`Failed to start Go Live stream: ${err.message || err}`);
        }
    },
};

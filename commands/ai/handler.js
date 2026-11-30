// Dipindah verbatim dari commands/aiManager.js (#26c).
const allowedManager = require('../allowedManager');
const { loadData } = require('./config');
const { generateReply } = require('./generate');

function splitAIMessage(text, maxLength = 1900) {
    const clean = String(text || '').trim();
    if (!clean) return ['AI tidak ngasih output.'];

    const chunks = [];
    for (let i = 0; i < clean.length; i += maxLength) {
        chunks.push(clean.slice(i, i + maxLength));
    }

    return chunks;
}

async function safeSendAIChunks(message, content) {
    const chunks = Array.isArray(content)
        ? content.map(x => String(x || '').trim()).filter(Boolean)
        : splitAIMessage(content);

    if (!chunks.length) chunks.push('AI tidak ngasih output.');

    let first = true;

    for (const chunk of chunks) {
        try {
            if (first) {
                await message.reply({
                    content: chunk,
                    allowedMentions: { repliedUser: false }
                });
                first = false;
            } else {
                await message.channel.send({
                    content: chunk,
                    allowedMentions: { parse: [] }
                });
            }
        } catch (replyErr) {
            if (first) {
                try {
                    await message.channel.send({
                        content: chunk,
                        allowedMentions: { parse: [] }
                    });
                    first = false;
                    continue;
                } catch (sendErr) {
                    console.error('[AI] Failed sending reply:', sendErr.message);
                    break;
                }
            }

            console.error('[AI] Failed sending chunk:', replyErr.message);
            break;
        }
    }
}

// Initialization and Event Listening
function initialize(client) {
    console.log("[AI System] Initializing...");

    if (client._aiHandler) {
        client.off('messageCreate', client._aiHandler);
    }

    client._aiHandler = async (message) => {
        try {
            if (message.author.bot) return;
            if (!client.user || message.author.id === client.user.id) return;
            if (!process.env.AI_API) return;

            const prefix = client.prefix || process.env.PREFIX || '!';
            const rawTrimmed = (message.content || '').trim();
            if (prefix && rawTrimmed.startsWith(prefix)) return;

            // SECURITY: AI auto-reply is owner/allowed-user only.
            // Without this, anyone mentioning the account in any server can trigger AI.
            if (!allowedManager.isAllowed(message.author.id)) return;

            const config = loadData();
            if (config.blockedUsers.includes(message.author.id)) return;

            const isDM = !message.guild;
            const isGroupDM = message.channel?.type === 'GROUP_DM' || (!message.guild && message.channel?.recipients?.size > 1);
            const isMentioned = message.mentions?.has?.(client.user);
            const channelId = message.channel.id;
            const guildId = message.guild?.id;

            let shouldReply = false;

            // WHITELIST FIX:
            // Mention & global TIDAK boleh bypass whitelist server.
            // AI hanya aktif di: server/channel yang di-whitelist, DM/group yang
            // di-whitelist, atau semua tempat HANYA kalau config.global === true.
            const serverWhitelisted = !!guildId && config.enabledServers.includes(guildId);
            const channelWhitelisted =
                config.enabledChannels.includes(channelId) ||
                (Array.isArray(config.freeWillChannels) && config.freeWillChannels.some((item) => (typeof item === 'object' ? item?.id : item) === channelId));
            const dmWhitelisted = isDM && config.dmUsers.includes(message.author.id);
            const groupWhitelisted =
                (isGroupDM && config.enabledGroups.includes(channelId)) ||
                (isGroupDM && config.enabledGroupsMention.includes(channelId) && isMentioned);

            if (config.global) shouldReply = true;
            if (serverWhitelisted || channelWhitelisted) shouldReply = true;
            if (dmWhitelisted || groupWhitelisted) shouldReply = true;

            if (!shouldReply) return;

            const rawContent = message.content || '';
            const cleanContent = rawContent.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim();
            if (!cleanContent && !message.attachments?.size) return;

            const imageAttachment = message.attachments?.find?.(a => a.contentType?.startsWith('image/'));
            const imageUrl = imageAttachment?.url || null;

            if (config.disablePing) {
                await message.channel.sendTyping?.();
            }

            const safeUsername = message.author.username.replace(/[\n\r]/g, ' ').slice(0, 50);
            const prompt = `(User: ${safeUsername}) ${cleanContent || 'Jelaskan gambar ini.'}`.trim();
            const reply = await generateReply(message.author.id, prompt, imageUrl);

            if (!reply) return;

            await safeSendAIChunks(message, reply);
        } catch (err) {
            console.error('[AI Handler Error]', err);
        }
    };

    client.on('messageCreate', client._aiHandler);
    console.log("[AI System] Ready.");
}

module.exports = { initialize, splitAIMessage, safeSendAIChunks };

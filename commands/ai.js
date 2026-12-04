const aiManager = require('./aiManager');

function splitChunks(text, max = 1900) {
    const clean = String(text || '').trim();
    if (!clean) return ['AI tidak ngasih output.'];

    const chunks = [];
    for (let i = 0; i < clean.length; i += max) {
        chunks.push(clean.slice(i, i + max));
    }

    return chunks;
}

function pickImageFromMessage(message) {
    const attachment = message.attachments?.find?.(a => {
        const type = a.contentType || '';
        const name = a.name || a.filename || '';
        return type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name);
    });

    if (attachment?.url) return attachment.url;

    const url = message.content?.match?.(/https?:\/\/\S+\.(?:png|jpg|jpeg|webp|gif)(?:\?\S*)?/i)?.[0];
    return url || null;
}

async function getFirstImageUrl(message) {
    const direct = pickImageFromMessage(message);
    if (direct) return direct;

    try {
        const refId = message.reference?.messageId;
        if (!refId) return null;

        const replied = await message.channel.messages.fetch(refId);
        return pickImageFromMessage(replied);
    } catch {
        return null;
    }
}

module.exports = {
    name: 'ai',
    aliases: ['ask', 'chat'],
    description: 'Force AI chat reply without enabling auto AI channel',

    async execute(message, args, _client) {
        const prompt = args.join(' ').trim();
        const imageUrl = await getFirstImageUrl(message);

        if (!prompt && !imageUrl) {
            return message.reply('```Usage: .ai <message>\nReply/upload image + .ai <question> juga bisa.```');
        }

        let loading;
        try {
            loading = await message.reply(imageUrl ? 'AI reading image...' : 'AI thinking...');
        } catch (_) {}

        try {
            const userText = `(User: ${message.author.username}) ${prompt || 'Jelaskan gambar ini.'}`.trim();
            const reply = await aiManager.generateReply(message.author.id, userText, imageUrl);
            const chunks = splitChunks(reply);

            if (loading) {
                await loading.edit({
                    content: chunks[0],
                    allowedMentions: { parse: [] }
                });
            } else {
                await message.reply({
                    content: chunks[0],
                    allowedMentions: { repliedUser: false }
                });
            }

            for (const chunk of chunks.slice(1)) {
                await message.channel.send({
                    content: chunk,
                    allowedMentions: { parse: [] }
                });
            }
        } catch (err) {
            console.error('[AI Command Error]', err);
            const text = `AI error: ${err.message || 'unknown error'}`;
            if (loading) return loading.edit(text);
            return message.reply(text);
        }
    }
};

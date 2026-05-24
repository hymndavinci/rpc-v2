const DISCORD_EPOCH = 1420070400000n;

function snowflakeToDate(id) {
    try {
        const n = BigInt(id);
        return new Date(Number((n >> 22n) + DISCORD_EPOCH));
    } catch (_) {
        return null;
    }
}

function cleanQuery(input) {
    return String(input || '')
        .trim()
        .replace(/[<@!>]/g, '')
        .replace(/^id:/i, '')
        .replace(/^usn:/i, '')
        .trim();
}

function isSnowflake(value) {
    return /^\d{15,25}$/.test(String(value || '').trim());
}

function fmtDate(date) {
    if (!date || Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB';
}

function userLabel(user) {
    if (!user) return 'Unknown';
    const tag = user.discriminator && user.discriminator !== '0'
        ? `${user.username}#${user.discriminator}`
        : user.username;
    return user.globalName ? `${user.globalName} (${tag})` : tag;
}

function avatarUrl(user, size = 1024) {
    try {
        return user.displayAvatarURL({ dynamic: true, size });
    } catch (_) {
        return '-';
    }
}

function bannerUrl(user, size = 1024) {
    try {
        if (typeof user.bannerURL !== 'function') return '-';
        return user.bannerURL({ dynamic: true, size }) || '-';
    } catch (_) {
        return '-';
    }
}

function flagsToText(user) {
    try {
        const arr = user.flags?.toArray?.() || user.publicFlags?.toArray?.() || [];
        return arr.length ? arr.join(', ') : '-';
    } catch (_) {
        return '-';
    }
}

async function findInCurrentGuild(message, query) {
    if (!message.guild) return [];

    const q = query.toLowerCase();
    const found = new Map();

    for (const member of message.guild.members.cache.values()) {
        const u = member.user;
        const hay = [
            u.id,
            u.username,
            u.globalName,
            u.tag,
            member.displayName,
            `${u.username}#${u.discriminator}`,
        ].filter(Boolean).map(x => String(x).toLowerCase());

        if (hay.some(x => x.includes(q))) found.set(u.id, member);
    }

    if (found.size < 10 && query.length >= 2) {
        try {
            const fetched = await message.guild.members.fetch({ query, limit: 10 }).catch(() => null);
            if (fetched) {
                for (const member of fetched.values()) found.set(member.user.id, member);
            }
        } catch (_) {}
    }

    return [...found.values()].slice(0, 10);
}

function mutualGuilds(client, userId) {
    const rows = [];

    for (const guild of client.guilds.cache.values()) {
        const member = guild.members.cache.get(userId);
        if (!member) continue;
        rows.push(guild.name || guild.id);
        if (rows.length >= 8) break;
    }

    return rows;
}

async function fetchUser(client, id) {
    try {
        return await client.users.fetch(id, { force: true });
    } catch (_) {
        try { return await client.users.fetch(id); } catch (_) { return null; }
    }
}

async function showUser(message, client, user, member = null) {
    let fullUser = user;

    try {
        const fetched = await fetchUser(client, user.id);
        if (fetched) fullUser = fetched;
    } catch (_) {}

    const created = fullUser.createdAt || snowflakeToDate(fullUser.id);
    const mutuals = mutualGuilds(client, fullUser.id);
    const roles = member?.roles?.cache
        ? member.roles.cache
            .filter(r => r && r.name !== '@everyone')
            .sort((a, b) => b.position - a.position)
            .map(r => r.name)
            .slice(0, 12)
        : [];

    let out = '```ini\n';
    out += '[ DISCORD USER LOOKUP ]\n\n';
    out += `Name        : ${userLabel(fullUser)}\n`;
    out += `Username    : ${fullUser.username || '-'}\n`;
    out += `Global Name : ${fullUser.globalName || '-'}\n`;
    out += `ID          : ${fullUser.id}\n`;
    out += `Bot         : ${fullUser.bot ? 'yes' : 'no'}\n`;
    out += `System      : ${fullUser.system ? 'yes' : 'no'}\n`;
    out += `Created     : ${fmtDate(created)}\n`;
    out += `Badges      : ${flagsToText(fullUser)}\n`;

    if (member) {
        out += '\n[ SERVER MEMBER ]\n';
        out += `Display     : ${member.displayName || '-'}\n`;
        out += `Joined      : ${fmtDate(member.joinedAt)}\n`;
        out += `Nickname    : ${member.nickname || '-'}\n`;
        out += `Roles       : ${roles.length ? roles.join(', ') : '-'}\n`;
    }

    out += '\n[ MUTUAL GUILDS CACHE ]\n';
    out += `${mutuals.length ? mutuals.join('\n') : '-'}\n`;
    out += '```\n';

    const avatar = avatarUrl(fullUser);
    const banner = bannerUrl(fullUser);

    out += `Avatar: ${avatar}\n`;
    if (banner !== '-') out += `Banner: ${banner}\n`;

    await message.channel.send(out.slice(0, 1950));
}

module.exports = {
    name: 'dcuser',
    aliases: ['du', 'uid', 'usn', 'discorduser', 'userinfo', 'lookupuser'],
    category: 'Utility',
    description: 'Lookup Discord user by ID, mention, username, or tag',
    usage: 'dcuser <id|mention|username|tag>',

    async execute(message, args, client) {
        const query = cleanQuery(args.join(' '));

        if (!query) {
            return message.channel.send('```txt\nUsage:\n!dcuser <id|mention|username|tag>\n!dcuser 443335216833101825\n!dcuser username\n!uid <id>\n!usn <username>\n```');
        }

        if (isSnowflake(query)) {
            const user = await fetchUser(client, query);
            if (!user) return message.channel.send('```txt\nUser not found or unreachable.\n```');

            let member = null;
            if (message.guild) {
                member = message.guild.members.cache.get(user.id) || await message.guild.members.fetch(user.id).catch(() => null);
            }

            return showUser(message, client, user, member);
        }

        const matches = await findInCurrentGuild(message, query);

        if (!matches.length) {
            const cached = [...client.users.cache.values()].filter((u) => {
                const q = query.toLowerCase();
                return [u.username, u.globalName, u.tag, `${u.username}#${u.discriminator}`]
                    .filter(Boolean)
                    .some(x => String(x).toLowerCase().includes(q));
            }).slice(0, 10);

            if (cached.length === 1) return showUser(message, client, cached[0], null);

            if (cached.length > 1) {
                let out = '```txt\nUSER MATCHES FROM CACHE\n\n';
                cached.forEach((u, i) => {
                    out += `${String(i + 1).padStart(2, '0')}. ${userLabel(u)} | ${u.id}\n`;
                });
                out += '\nUse: !dcuser <id> for exact lookup\n```';
                return message.channel.send(out);
            }

            return message.channel.send('```txt\nNo match found. Username search only works from current server/member cache. Use user ID for global lookup.\n```');
        }

        if (matches.length === 1) {
            return showUser(message, client, matches[0].user, matches[0]);
        }

        let out = '```txt\nUSER MATCHES\n\n';
        matches.forEach((m, i) => {
            out += `${String(i + 1).padStart(2, '0')}. ${userLabel(m.user)} | ${m.user.id}`;
            if (m.displayName && m.displayName !== m.user.username) out += ` | ${m.displayName}`;
            out += '\n';
        });
        out += '\nUse: !dcuser <id> for exact lookup\n```';

        return message.channel.send(out);
    }
};

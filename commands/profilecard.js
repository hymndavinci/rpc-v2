const {
  resolveDiscordUser, discordCreatedAt, remoteImageToDataUri,
  esc, trim, svgToPng
} = require('../utils/wowUtils');

function usage() {
  return '```Usage: profilecard <id|mention|username>\nExample: profilecard 443335216833101825```';
}

function fmtDate(d) {
  if (!d) return '?';
  return d.toISOString().slice(0, 10);
}

function avatarUrl(user, member) {
  try {
    if (member?.displayAvatarURL) return member.displayAvatarURL({ format: 'png', size: 1024, dynamic: false });
  } catch (_) {}
  try { return user.displayAvatarURL({ format: 'png', size: 1024, dynamic: false }); } catch (_) { return ''; }
}

function bannerUrl(user) {
  try { return user.bannerURL({ format: 'png', size: 2048, dynamic: false }) || ''; } catch (_) { return ''; }
}

module.exports = {
  name: 'profilecard',
  description: 'Generate Discord user profile card image',
  async execute(message, args, client) {
    const query = args.join(' ').trim();
    if (!query && !message.mentions?.users?.size) return message.channel.send(usage());

    const status = await message.channel.send('```⏳ Profilecard: fetching user data...```');

    try {
      const found = await resolveDiscordUser(client, message, query);
      if (!found?.user) return status.edit('```❌ User not found in ID/cache/server. Use ID for best result.```');

      const { user, member } = found;
      const avUrl = avatarUrl(user, member);
      const bnUrl = bannerUrl(user);
      const avatarData = await remoteImageToDataUri(avUrl);
      const bannerData = await remoteImageToDataUri(bnUrl);

      const created = discordCreatedAt(user.id);
      const username = user.username || user.tag || 'unknown';
      const globalName = user.globalName || user.displayName || member?.displayName || username;
      const serverName = message.guild?.name || 'DM / unknown guild';
      const displayName = member?.displayName || globalName;
      const isBot = user.bot ? 'YES' : 'NO';
      const accent = user.accentColor ? `#${Number(user.accentColor).toString(16).padStart(6, '0')}` : '#facc15';

      const bannerBlock = bannerData
        ? `<image href="${bannerData}" x="28" y="28" width="1224" height="270" preserveAspectRatio="xMidYMid slice" clip-path="url(#bannerClip)"/>`
        : `<rect x="28" y="28" width="1224" height="270" rx="34" fill="#111827"/><circle cx="1090" cy="95" r="82" fill="${accent}" opacity="0.8"/><circle cx="1190" cy="220" r="120" fill="#60a5fa" opacity="0.7"/>`;
      const avatarBlock = avatarData
        ? `<image href="${avatarData}" x="78" y="218" width="210" height="210" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)"/>`
        : `<rect x="78" y="218" width="210" height="210" rx="46" fill="#e5e7eb"/>`;

      const svg = `
<svg width="1280" height="720" viewBox="0 0 1280 720" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="bannerClip"><rect x="28" y="28" width="1224" height="270" rx="34"/></clipPath>
    <clipPath id="avatarClip"><rect x="78" y="218" width="210" height="210" rx="48"/></clipPath>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset="1" stop-color="#e0e7ff"/></linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <rect x="18" y="18" width="1244" height="684" rx="40" fill="#fffaf0" stroke="#111827" stroke-width="5"/>
  ${bannerBlock}
  <rect x="68" y="208" width="230" height="230" rx="58" fill="#fffaf0" stroke="#111827" stroke-width="6"/>
  ${avatarBlock}
  <rect x="330" y="322" width="892" height="328" rx="34" fill="#ffffff" stroke="#111827" stroke-width="5"/>
  <text x="358" y="378" font-family="Arial, sans-serif" font-size="42" font-weight="900" fill="#111827">${esc(trim(displayName, 28))}</text>
  <text x="360" y="414" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#4b5563">@${esc(trim(username, 34))}</text>
  <rect x="360" y="455" width="820" height="2" fill="#111827" opacity="0.25"/>
  <text x="360" y="502" font-family="Arial, sans-serif" font-size="23" font-weight="800" fill="#111827">ID</text>
  <text x="500" y="502" font-family="Arial, sans-serif" font-size="22" fill="#374151">${esc(user.id)}</text>
  <text x="360" y="545" font-family="Arial, sans-serif" font-size="23" font-weight="800" fill="#111827">Created</text>
  <text x="500" y="545" font-family="Arial, sans-serif" font-size="22" fill="#374151">${esc(fmtDate(created))}</text>
  <text x="360" y="588" font-family="Arial, sans-serif" font-size="23" font-weight="800" fill="#111827">Server</text>
  <text x="500" y="588" font-family="Arial, sans-serif" font-size="22" fill="#374151">${esc(trim(serverName, 34))}</text>
  <text x="845" y="502" font-family="Arial, sans-serif" font-size="23" font-weight="800" fill="#111827">Bot</text>
  <text x="950" y="502" font-family="Arial, sans-serif" font-size="22" fill="#374151">${esc(isBot)}</text>
  <text x="845" y="545" font-family="Arial, sans-serif" font-size="23" font-weight="800" fill="#111827">Source</text>
  <text x="950" y="545" font-family="Arial, sans-serif" font-size="22" fill="#374151">${esc(trim(found.source || 'cache', 20))}</text>
  <rect x="78" y="470" width="210" height="54" rx="18" fill="${accent}" stroke="#111827" stroke-width="4"/>
  <text x="183" y="506" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" font-weight="900" fill="#111827">PROFILECARD</text>
  <text x="82" y="570" font-family="Arial, sans-serif" font-size="18" fill="#374151">Banner: ${esc(bnUrl ? 'YES' : 'NO')}</text>
  <text x="82" y="602" font-family="Arial, sans-serif" font-size="18" fill="#374151">Avatar: ${esc(avUrl ? 'YES' : 'NO')}</text>
</svg>`;

      const png = await svgToPng(svg);
      await message.channel.send({ files: [{ attachment: png, name: `profilecard-${user.id}.png` }] });
      const links = [
        `Avatar: ${avUrl || '-'}`,
        `Banner: ${bnUrl || '-'}`,
      ].join('\n');
      await message.channel.send(`\`\`\`\n${links}\n\`\`\``).catch(() => {});
      await status.delete().catch(() => {});
    } catch (e) {
      console.error('[profilecard] error:', e);
      await status.edit(`\`\`\`❌ Profilecard failed: ${e.message}\`\`\``).catch(() => {});
    }
  }
};

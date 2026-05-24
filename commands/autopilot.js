const {
  normalizeUrl, fetchSiteMeta, checkUrl, screenshotViaWorker, resolveDiscordUser,
  discordCreatedAt, fmtBytes, fmtMs, trim
} = require('../utils/wowUtils');

function help() {
  return '```AUTOPILOT\n\nautopilot site <url>\nautopilot <url>\nautopilot user <id|mention|username>\n\nExamples:\nautopilot site https://example.com\nautopilot user 443335216833101825```';
}

function fmtDate(d) {
  return d ? d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '?';
}

async function runSite(message, url) {
  const status = await message.channel.send('```⏳ Autopilot: scanning website...```');
  try {
    const meta = await fetchSiteMeta(url);
    await status.edit('```⏳ Autopilot: checking robots/sitemap/security headers...```').catch(() => {});

    const robotsUrl = new URL('/robots.txt', meta.origin).toString();
    const sitemapUrl = new URL('/sitemap.xml', meta.origin).toString();
    const [robots, sitemap] = await Promise.all([
      checkUrl(robotsUrl),
      checkUrl(sitemapUrl),
    ]);

    const h = meta.headers || {};
    const security = [
      ['CSP', h['content-security-policy']],
      ['HSTS', h['strict-transport-security']],
      ['XFO', h['x-frame-options']],
      ['XCTO', h['x-content-type-options']],
      ['Referrer', h['referrer-policy']],
    ].map(([name, val]) => `${name}:${val ? 'yes' : 'no'}`).join('  ');

    let report = '';
    report += '╭─[ AUTOPILOT SITE ]──────────────────╮\n\n';
    report += `  URL       : ${trim(meta.finalUrl || url, 70)}\n`;
    report += `  Host      : ${meta.host}\n`;
    report += `  Status    : ${meta.status} ${meta.ok ? 'OK' : 'WARN'}\n`;
    report += `  Time      : ${fmtMs(meta.responseTime)}\n`;
    report += `  Size      : ${fmtBytes(meta.htmlSize)}\n`;
    report += `  Type      : ${trim(meta.contentType || '?', 55)}\n\n`;
    report += `  Title     : ${trim(meta.title || '?', 64)}\n`;
    report += `  Desc      : ${trim(meta.description || '-', 64)}\n\n`;
    report += `  robots    : ${robots.status || robots.error || '?'} (${fmtMs(robots.time)})\n`;
    report += `  sitemap   : ${sitemap.status || sitemap.error || '?'} (${fmtMs(sitemap.time)})\n`;
    report += `  headers   : ${security}\n\n`;
    report += '╰─────────────────────────────────────╯';

    await status.edit(`\`\`\`\n${report}\n\`\`\``).catch(() => {});

    try {
      const shot = await screenshotViaWorker(meta.finalUrl || url, {
        fullPage: false,
        width: 1366,
        height: 768,
        delay: Number(process.env.SS_RENDER_DELAY || 6000),
        scroll: true,
        timeoutMs: 220000,
      });
      await message.channel.send({ files: [{ attachment: shot.buffer, name: `autopilot-site-${Date.now()}.png` }] });
    } catch (e) {
      await message.channel.send(`\`\`\`⚠️ Screenshot skipped: ${e.message}\`\`\``).catch(() => {});
    }
  } catch (e) {
    console.error('[autopilot site] error:', e);
    await status.edit(`\`\`\`❌ Autopilot site failed: ${e.message}\`\`\``).catch(() => {});
  }
}

async function runUser(message, client, query) {
  const status = await message.channel.send('```⏳ Autopilot: resolving Discord user...```');
  try {
    const found = await resolveDiscordUser(client, message, query);
    if (!found?.user) return status.edit('```❌ User not found. Use ID for best result.```');
    const { user, member } = found;
    let banner = '';
    let avatar = '';
    try { avatar = user.displayAvatarURL({ format: 'png', size: 4096, dynamic: false }); } catch (_) {}
    try { banner = user.bannerURL({ format: 'png', size: 4096, dynamic: false }) || ''; } catch (_) {}
    let serverAvatar = '';
    try { serverAvatar = member?.displayAvatarURL({ format: 'png', size: 4096, dynamic: false }) || ''; } catch (_) {}

    const created = discordCreatedAt(user.id);
    const candidates = found.candidates?.length || 1;

    let out = '';
    out += '╭─[ AUTOPILOT USER ]──────────────────╮\n\n';
    out += `  ID          : ${user.id}\n`;
    out += `  Username    : ${user.username || '?'}\n`;
    out += `  Global name : ${user.globalName || user.displayName || '-'}\n`;
    out += `  Tag         : ${user.tag || '-'}\n`;
    out += `  Bot         : ${user.bot ? 'yes' : 'no'}\n`;
    out += `  Created     : ${fmtDate(created)}\n`;
    out += `  Source      : ${found.source || 'cache'}\n`;
    out += `  Candidates  : ${candidates}\n\n`;
    out += `  Avatar      : ${avatar ? 'yes' : 'no'}\n`;
    out += `  Server av   : ${serverAvatar ? 'yes' : 'no'}\n`;
    out += `  Banner      : ${banner ? 'yes' : 'no'}\n\n`;
    out += '╰─────────────────────────────────────╯';

    await status.edit(`\`\`\`\n${out}\n\`\`\``).catch(() => {});
    const links = [`Avatar: ${avatar || '-'}`, `Server Avatar: ${serverAvatar || '-'}`, `Banner: ${banner || '-'}`].join('\n');
    await message.channel.send(`\`\`\`\n${links}\n\`\`\``).catch(() => {});
  } catch (e) {
    console.error('[autopilot user] error:', e);
    await status.edit(`\`\`\`❌ Autopilot user failed: ${e.message}\`\`\``).catch(() => {});
  }
}

module.exports = {
  name: 'autopilot',
  description: 'Run automatic site/user workflow',
  async execute(message, args, client) {
    if (!args.length) return message.channel.send(help());
    const mode = String(args[0] || '').toLowerCase();
    if (mode === 'help') return message.channel.send(help());
    if (mode === 'site') {
      const url = normalizeUrl(args[1]);
      if (!url) return message.channel.send(help());
      return runSite(message, url);
    }
    if (mode === 'user') {
      const query = args.slice(1).join(' ').trim();
      if (!query && !message.mentions?.users?.size) return message.channel.send(help());
      return runUser(message, client, query);
    }

    const maybeUrl = normalizeUrl(args[0]);
    if (maybeUrl) return runSite(message, maybeUrl);
    return runUser(message, client, args.join(' '));
  }
};

const PREFIX_FALLBACK = process.env.PREFIX || '!';

function getPrefix(message) {
  const raw = (message.content || '').trim();
  const first = raw[0];
  if (first && !/[a-zA-Z0-9]/.test(first)) return first;
  return message.client?.prefix || PREFIX_FALLBACK;
}

function block(title, rows, footer = []) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const width = safeRows.length
    ? Math.min(38, Math.max(...safeRows.map((row) => String(row[0] || '').length)) + 2)
    : 0;

  const body = safeRows.map(([cmd, desc]) => {
    if (!desc) return String(cmd);
    return String(cmd).padEnd(width, ' ') + desc;
  });

  const lines = [
    title,
    '─'.repeat(Math.min(56, title.length + 14)),
    ...body,
  ];

  if (footer.length) lines.push('', ...footer);
  return '```txt\n' + lines.join('\n') + '\n```';
}

function cmd(prefix, value) {
  return prefix + value;
}

const RPC_PLACEHOLDERS = [
  '{ping}', '{latency}', '{uptime}', '{time}', '{wib}', '{wib_full}',
  '{wib_date}', '{day}', '{memory}', '{ram}', '{worker_status}',
  '{worker_ms}', '{guilds}', '{users}', '{index}', '{username}', '{tag}'
];

const PAGES = {
  music: {
    title: 'MUSIC / VOICE',
    rows: (p) => [
      [cmd(p, 'join <channel_id>'), 'join voice channel'],
      [cmd(p, 'left'), 'leave voice channel'],
      [cmd(p, 'play <query/url>'), 'play YouTube/search'],
      [cmd(p, 'queue'), 'show current queue'],
      [cmd(p, 'skip'), 'skip current track'],
      [cmd(p, 'stop'), 'stop and clear queue'],
      [cmd(p, 'pause'), 'pause (queue kept)'],
      [cmd(p, 'resume'), 'resume paused track'],
      [cmd(p, 'nowplaying'), 'show current track + position'],
      [cmd(p, 'volume <0-500>'), 'set volume'],
      [cmd(p, 'loop [track|queue|none]'), 'loop mode'],
      [cmd(p, 'autoplay'), 'toggle autoplay'],
      [cmd(p, 'seek <time|+sec|-sec>'), 'seek track position'],
      [cmd(p, 'fav add|list|remove|load'), 'music favorites'],
      [cmd(p, 'tts on|off'), 'speak channel text in VC'],
      [cmd(p, 'rec [stop]'), 'voice recorder'],
      [cmd(p, 'stream [channel_id|status|stop]'), 'Go Live stream badge farmer in VC'],
      [cmd(p, 'unstream'), 'stop stream and leave VC'],
    ],
    footer: [
      'Aliases: volume = vol/v, loop = l/repeat, fav = favorite/favourite, nowplaying = np, leave = alias of left.',
      'Stream aliases: stream = golive/streambadge, unstream = stopstream/streamstop.'
    ]
  },

  media: {
    title: 'MEDIA / DOWNLOADER',
    rows: (p) => [
      [cmd(p, 'dl <url>'), 'smart download'],
      [cmd(p, 'mp3 <url>'), 'download audio'],
      [cmd(p, 'mp4 <url>'), 'download video'],
      [cmd(p, 'meta <url>'), 'video/link metadata'],
      [cmd(p, 'thumb <video_url>'), 'get thumbnail'],
      [cmd(p, 'playlist <url> [limit]'), 'playlist info'],
      [cmd(p, 'compress <url> [crf] [h]'), 'compress video'],
      [cmd(p, 'gif <url> [start] [duration]'), 'make GIF'],
      [cmd(p, 'convert <file_url> [format]'), 'convert media/file'],
      [cmd(p, 'tt <tiktok_url>'), 'TikTok video/slide downloader'],
      [cmd(p, 'ttmp3 <tiktok_url>'), 'TikTok audio downloader'],
      [cmd(p, 'ytmp3 <youtube_url>'), 'YouTube audio downloader'],
      [cmd(p, 'ytmp4 <youtube_url> [360/480/720/1080]'), 'YouTube video downloader'],
      [cmd(p, 'spdl <spotify_track_url>'), 'Spotify track downloader'],
      [cmd(p, 'ig <instagram_url>'), 'Instagram post/reel downloader'],
      [cmd(p, 'fb <facebook_url>'), 'Facebook video downloader'],
      [cmd(p, 'threads <threads_url>'), 'Threads media downloader'],
      [cmd(p, 'capcut <capcut_url>'), 'CapCut downloader'],
      [cmd(p, 'pindl <pinterest_url>'), 'Pinterest media downloader'],
      [cmd(p, 'mf <mediafire_url>'), 'MediaFire direct downloader'],
      [cmd(p, 'tourl'), 'upload replied/attached file to URL'],
      [cmd(p, 'mirror <url>'), 'mirror URL to GoFile/Pixeldrain/Catbox/TmpFiles'],
      [cmd(p, 'reupload'), 'reply attachment and create mirrors'],
      [cmd(p, 'gofile'), 'upload replied/URL file to GoFile'],
      [cmd(p, 'pixeldrain'), 'upload replied/URL file to Pixeldrain'],
      [cmd(p, 'catbox'), 'upload replied/URL file to Catbox'],
      [cmd(p, 'imghost'), 'image mirror to Telegraph/Catbox/TmpFiles'],
      [cmd(p, 'hd'), 'enhance replied/attached image'],
      [cmd(p, 'removebg'), 'remove image background'],
      [cmd(p, 'txt2img <prompt>'), 'AI image generator; needs NEOXR_APIKEY'],
    ],
    footer: ['Heavy jobs use embedded worker on /worker-api.', 'OURIN donor commands use external APIs; large files fall back to URL. Mirror limit via MIRROR_MAX_SIZE_MB.']
  },

  web: {
    title: 'WEB / SEO / SCRAPE',
    rows: (p) => [
      [cmd(p, 'ss <url> [--delay ms]'), 'website screenshot'],
      [cmd(p, 'scrape <url> [selector]'), 'light scrape'],
      [cmd(p, 'check <url>'), 'HTTP/security check'],
      [cmd(p, 'headers <url>'), 'response headers'],
      [cmd(p, 'redirects <url>'), 'redirect chain'],
      [cmd(p, 'ssl <domain>'), 'SSL certificate'],
      [cmd(p, 'og <url>'), 'OpenGraph card'],
      [cmd(p, 'favicon <url>'), 'favicon/icon finder'],
      [cmd(p, 'sitemap <url>'), 'sitemap check'],
      [cmd(p, 'rss <url>'), 'RSS/feed parser'],
      [cmd(p, 'links <url> [limit]'), 'extract links'],
      [cmd(p, 'robots <url>'), 'robots.txt + sitemap'],
      [cmd(p, 'robotscheck <url> [path]'), 'robots allow/disallow'],
      [cmd(p, 'mime <url>'), 'content-type check'],
    ],
  },

  dev: {
    title: 'DEV TOOLS',
    rows: (p) => [
      [cmd(p, 'hash <text|url>'), 'MD5/SHA1/SHA256'],
      [cmd(p, 'b64 encode|decode <text>'), 'base64'],
      [cmd(p, 'urlcode encode|decode <text>'), 'URL encode/decode'],
      [cmd(p, 'jsonfmt [min] <json>'), 'format/minify JSON'],
      [cmd(p, 'regex <pattern> <flags> <text>'), 'test regex'],
      [cmd(p, 'color <hex|rgb>'), 'color convert'],
      [cmd(p, 'time [date/timestamp]'), 'time parser'],
      [cmd(p, 'slug <text>'), 'make slug'],
      [cmd(p, 'uuid [count]'), 'generate UUID'],
      [cmd(p, 'passgen [len] [count]'), 'password generator'],
      [cmd(p, 'minify js|css|html <text|url>'), 'minify'],
      [cmd(p, 'diff <A> || <B>'), 'text diff'],
      [cmd(p, 'repo <owner/name>'), 'GitHub repo info'],
      [cmd(p, 'ghuser <username>'), 'GitHub user info'],
      [cmd(p, 'npms <query>'), 'npm package search'],
      [cmd(p, 'short <url>'), 'shorten URL'],
      [cmd(p, 'httpcat <code>'), 'HTTP status cat image'],
      [cmd(p, 'carbon <code>'), 'carbon-style code image'],
    ],
    // calculator & currency are auto-handlers, not !commands (they trigger
    // on bare messages and fail if prefixed) — documented here, not as rows.
    footer: ['No-prefix auto-handlers: send "2+2" for calculator, "100 usd to idr" for currency.'],
  },

  text: {
    title: 'TEXT / IMAGE / EXTRACT',
    rows: (p) => [
      [cmd(p, 'textstats <text|url>'), 'word/char count'],
      [cmd(p, 'wordfreq <text|url>'), 'top words'],
      [cmd(p, 'emails <text|url>'), 'extract emails'],
      [cmd(p, 'qr <text|url>'), 'generate QR'],
      [cmd(p, 'imginfo <image_url>'), 'image info'],
      [cmd(p, 'ocr <image_url>'), 'OCR image'],
      [cmd(p, 'wiki <query>'), 'Wikipedia summary'],
      [cmd(p, 'tr [lang] <text>'), 'translate text'],
      [cmd(p, 'lyrics <song>'), 'lyrics search'],
      [cmd(p, 'say <text>'), 'send text'],
      [cmd(p, 'dm <user_id> <text>'), 'DM user'],
    ],
  },

  net: {
    title: 'NETWORK / DOMAIN',
    rows: (p) => [
      [cmd(p, 'geo <ip/domain>'), 'geo lookup'],
      [cmd(p, 'dns <domain>'), 'DNS records'],
      [cmd(p, 'whois <domain>'), 'WHOIS lookup'],
      [cmd(p, 'ping'), 'client latency'],
    ],
    // ip lookup is an auto-handler (bare "ip <target>"), not a !command.
    footer: ['No-prefix auto-handler: send "ip 8.8.8.8" for IP lookup.'],
  },

  system: {
    title: 'SYSTEM / HEALTH / CONTROL',
    rows: (p) => [
      [cmd(p, 'stats [full|storage|worker|env]'), 'dashboard-style runtime stats'],
      [cmd(p, 'report'), 'full bot/server/worker report'],
      [cmd(p, 'status'), 'alias for report'],
      [cmd(p, 'health'), 'alias for report'],
      [cmd(p, 'worker'), 'embedded worker health'],
      [cmd(p, 'wjobs [limit]'), 'list worker jobs'],
      [cmd(p, 'wclean'), 'clean finished worker jobs'],
      [cmd(p, 'purge <count>'), 'delete own messages'],
      [cmd(p, 'backup [send|local|core]'), 'project backup'],
      [cmd(p, 'backup list'), 'list backups'],
      [cmd(p, 'backup clean <keep>'), 'delete old backups'],
    ],
    footer: ['Aliases: backup = bk/fullbackup. Worker is embedded in SV1.']
  },

  ai: {
    title: 'AI / FUN',
    rows: (p) => [
      [cmd(p, 'ai <message>'), 'AI chat if enabled'],
      [cmd(p, 'ask <message>'), 'alias for ai'],
      [cmd(p, 'chat <message>'), 'alias for ai'],
      [cmd(p, 'img <prompt>'), 'AI image'],
      [cmd(p, 'waifu'), 'anime image (NSFW in NSFW channels)'],
      [cmd(p, 'neko'), 'anime image (NSFW in NSFW channels)'],
      [cmd(p, 'hug / pat / slap / kiss / kill'), 'reaction image'],
      [cmd(p, 'blowjob / hentai / anal / boobs'), 'NSFW (NSFW channels/DM only)'],
    ],
    footer: ['Waifu commands are dynamic (waifuManager) — no separate files.', 'Some AI commands need API/provider config.']
  },

  auto: {
    title: 'AUTOMATION',
    rows: (p) => [
      [cmd(p, 'mimic <user_id>'), 'mimic a user'],
      [cmd(p, 'rec'), 'voice recorder via dashboard/command'],
    ],
    // afk/rpc/reaction/auto-msg/timed-msg/clipboard/welcomer are dashboard-only
    // (no !command) — documented here so users don't try !afk etc.
    footer: ['AFK, RPC, Reaction, Auto-msg, Timed-msg, Clipboard, Welcomer: dashboard only (no !command).', 'QR login flow: send "qr" in DM (account 1).', 'Bio updater stays disabled/no-op.']
  },

  worker: {
    title: 'EMBEDDED WORKER',
    rows: (p) => [
      [cmd(p, 'worker'), 'worker health/status'],
      [cmd(p, 'wjobs [limit]'), 'list worker jobs'],
      [cmd(p, 'wclean'), 'clean finished jobs'],
      [cmd(p, 'ss <url> [--delay ms]'), 'screenshot job'],
      [cmd(p, 'mp3/mp4/dl <url>'), 'download job'],
      [cmd(p, 'compress/gif/convert <url>'), 'media job'],
      [cmd(p, 'ocr/imginfo <url>'), 'image job'],
      [cmd(p, 'scrape <url> [selector]'), 'scrape job'],
    ],
    footer: ['/worker = dashboard, /worker-api = API. SV2 no longer required for these jobs.']
  },


  wow: {
    title: 'WOW / VISUAL / RECOVERY',
    rows: (p) => [
      [cmd(p, 'autopilot site <url>'), 'website scan + headers + robots + sitemap + screenshot'],
      [cmd(p, 'autopilot <url>'), 'alias for autopilot site'],
      [cmd(p, 'autopilot user <id|mention|username>'), 'Discord user lookup + avatar/banner'],
      [cmd(p, 'dcuser <id|mention|username|tag>'), 'Discord user info + avatar/banner'],
      [cmd(p, 'profilecard <id|mention|username>'), 'generate Discord profile card image'],
      [cmd(p, 'panic'), 'clean cache/tmp/worker output + health report'],
      [cmd(p, 'panic --dry'), 'preview cleanup without deleting files'],
    ],
    footer: ['Visual commands may use worker/browser rendering. Panic live deletes cache/temp output only.']
  },

  backup: {
    title: 'BACKUP COMMANDS',
    rows: (p) => [
      [cmd(p, 'backup'), 'create backup and send if possible'],
      [cmd(p, 'backup send'), 'force send backup to Discord'],
      [cmd(p, 'backup local'), 'save backup only'],
      [cmd(p, 'backup core'), 'backup core files only'],
      [cmd(p, 'backup core local'), 'core backup only, local'],
      [cmd(p, 'backup list'), 'show backup files'],
      [cmd(p, 'backup clean 5'), 'keep latest 5 backups'],
      [cmd(p, 'backup help'), 'backup help'],
    ],
    footer: ['Backup includes commands/, dashboard/, utils/, music/, quests/, cloner/, worker/, bin/, data/, web/, streaming/, events/.']
  },

  rpc: {
    title: 'RPC DYNAMIC PLACEHOLDERS',
    rows: () => RPC_PLACEHOLDERS.map((x) => [x, '']),
    footer: [
      'Example Details: Worker {worker_status} / {worker_ms}',
      'Example State: Ping {latency} • {wib} WIB',
      'RPC refreshes every 30s and skips duplicate output.'
    ]
  },
};

const ALIASES = {
  h: 'index',
  commands: 'index',
  cmd: 'index',
  all: 'all',
  downloader: 'media',
  downloads: 'media',
  download: 'media',
  website: 'web',
  seo: 'web',
  tools: 'dev',
  utility: 'dev',
  util: 'dev',
  image: 'text',
  search: 'text',
  img: 'text',
  network: 'net',
  domain: 'net',
  server: 'system',
  sys: 'system',
  health: 'system',
  report: 'system',
  server2: 'worker',
  sv2: 'worker',
  visual: 'wow',
  recovery: 'wow',
  cards: 'wow',
  admin: 'system',
  automation: 'auto',
  dashboard: 'auto',
  placeholders: 'rpc',
  placeholder: 'rpc',
  bk: 'backup',
  backups: 'backup',
};

function renderIndex(prefix) {
  return block('BUNNYJELLYCAT HELP INDEX', [
    [cmd(prefix, 'help music'), 'voice/music commands'],
    [cmd(prefix, 'help media'), 'download/media tools'],
    [cmd(prefix, 'help web'), 'website/SEO/scrape'],
    [cmd(prefix, 'help dev'), 'developer utilities'],
    [cmd(prefix, 'help text'), 'text/image/extract tools'],
    [cmd(prefix, 'help net'), 'network/domain tools'],
    [cmd(prefix, 'help system'), 'bot/server/worker control'],
    [cmd(prefix, 'help ai'), 'AI/fun commands'],
    [cmd(prefix, 'help auto'), 'dashboard automation'],
    [cmd(prefix, 'help worker'), 'embedded worker tools'],
    [cmd(prefix, 'help wow'), 'autopilot/profilecard/panic'],
    [cmd(prefix, 'help backup'), 'backup commands'],
    [cmd(prefix, 'help rpc'), 'dynamic RPC placeholders'],
    [cmd(prefix, 'help search <keyword>'), 'search command help'],
    [cmd(prefix, 'help all'), 'send every page'],
  ], [
    `Prefix aktif: ${prefix}`,
    `Example: ${cmd(prefix, 'play lil tjay')}`,
    `Example: ${cmd(prefix, 'ss https://rpc.bunnyjellycat.my.id --delay 7000')}`,
    `Example: ${cmd(prefix, 'backup clean 5')}`,
    `Example: ${cmd(prefix, 'panic --dry')}`, 
  ]);
}

function renderPage(prefix, key) {
  const page = PAGES[key];
  if (!page) return null;
  return block(page.title, page.rows(prefix), page.footer || []);
}

function collectRows(prefix) {
  const rows = [];
  for (const [key, page] of Object.entries(PAGES)) {
    for (const row of page.rows(prefix)) {
      rows.push({ page: key, cmd: row[0], desc: row[1] || '' });
    }
  }
  return rows;
}

function renderSearch(prefix, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    return block('HELP SEARCH', [
      [cmd(prefix, 'help search ss'), 'search by command'],
      [cmd(prefix, 'help search backup'), 'search by feature'],
      [cmd(prefix, 'help search worker'), 'search by category'],
    ]);
  }

  const hits = collectRows(prefix)
    .filter((row) => `${row.page} ${row.cmd} ${row.desc}`.toLowerCase().includes(q))
    .slice(0, 30)
    .map((row) => [row.cmd, `[${row.page}] ${row.desc}`]);

  if (!hits.length) {
    return block('HELP SEARCH RESULT', [
      [cmd(prefix, 'help'), 'open index'],
      [cmd(prefix, 'help all'), 'show everything'],
    ], [`No match for: ${query}`]);
  }

  return block(`HELP SEARCH: ${query}`, hits, hits.length >= 30 ? ['Showing first 30 matches.'] : []);
}

async function safeSend(channel, content) {
  if (content.length <= 1990) return channel.send(content);

  const chunks = [];
  let current = [];
  for (const line of content.replace(/^```txt\n|\n```$/g, '').split('\n')) {
    if (('```txt\n' + [...current, line].join('\n') + '\n```').length > 1990) {
      chunks.push('```txt\n' + current.join('\n') + '\n```');
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length) chunks.push('```txt\n' + current.join('\n') + '\n```');
  for (const chunk of chunks) await channel.send(chunk);
}

module.exports = {
  name: 'help',
  aliases: ['h', 'commands', 'cmd'],
  description: 'Complete bunnyjellycat command list',
  usage: 'help [music|media|web|dev|text|net|system|ai|auto|worker|wow|backup|rpc|search|all]',
  async execute(message, args) {
    const prefix = getPrefix(message);
    const rawPage = String(args[0] || 'index').toLowerCase();

    if (rawPage === 'search' || rawPage === 'find') {
      return safeSend(message.channel, renderSearch(prefix, args.slice(1).join(' ')));
    }

    const page = ALIASES[rawPage] || rawPage;

    if (page === 'all') {
      await safeSend(message.channel, renderIndex(prefix));
      for (const key of Object.keys(PAGES)) {
        await safeSend(message.channel, renderPage(prefix, key));
      }
      return;
    }

    const rendered = page === 'index' ? renderIndex(prefix) : renderPage(prefix, page);
    if (rendered) return safeSend(message.channel, rendered);

    return safeSend(message.channel, block('HELP PAGE NOT FOUND', [
      [cmd(prefix, 'help'), 'open index'],
      [cmd(prefix, 'help search ' + rawPage), 'search keyword'],
      [cmd(prefix, 'help all'), 'show everything'],
    ], [`Unknown page: ${rawPage}`]));
  }
};

// Diekspor untuk smoke test (tests/help-entries.test.js) — loader mengabaikan
// properti tambahan di luar name/aliases/execute.
module.exports.PAGES = PAGES;
module.exports.ALIASES = ALIASES;

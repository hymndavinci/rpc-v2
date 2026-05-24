<p align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Inter&weight=800&size=36&duration=2800&pause=700&color=38BDF8&center=true&vCenter=true&width=520&lines=Hymn%2B;RPC+Dashboard;Multi+Account+Control" alt="Hymn+" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-5.x-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express" />
  <img src="https://img.shields.io/badge/EJS-Dashboard-B4CA65?style=for-the-badge" alt="EJS" />
  <img src="https://img.shields.io/badge/Lavalink-v4-7C3AED?style=for-the-badge" alt="Lavalink" />
  <img src="https://img.shields.io/badge/License-ISC-blue?style=for-the-badge" alt="License" />
</p>

<p align="center">
  Clean public source for <b>Hymn+</b>, a Node.js Discord selfbot dashboard with multi-account control, RPC management, music, worker utilities, screenshot jobs, AI tools, and operational monitoring.
</p>

---

## Overview

`rpc-v2` is the public clean build of Hymn+. The project is built around a boot entrypoint, a multi-account Discord client, an Express/EJS dashboard, command modules, Lavalink music support, and an optional worker service for heavier jobs such as screenshots, media processing, web utilities, and remote task execution.

This repository is intentionally cleaned for public storage. Runtime data, account tokens, dashboard passwords, API keys, uploaded files, logs, backups, cache folders, and generated JSON state are not committed.

---

## Features

### Core

- Boot-based startup through `boot.js`
- Multi-account client loader
- Per-account command prefix
- Dashboard login
- Runtime status monitor
- Rich Presence manager
- Custom status manager
- Command activity reporting
- Safe public `.env.example`
- Git-ignored runtime storage

### Dashboard

- Home dashboard with account/system overview
- Music control panel
- Rich Presence editor
- AI configuration page
- Allowed user manager
- Auto message manager
- Timed message manager
- Auto reaction manager
- Mirror manager
- Welcomer manager
- Recorder page
- Server cloner page
- Quest/worker pages
- Operations/debug panels

### Commands

- Music: play, stop, skip, queue, seek, loop, autoplay, volume, playlist, favorites
- Voice: join, leave, recorder, TTS
- Utility: ping, help, status, report, purge, DM, say
- Web tools: DNS, headers, redirects, SSL, sitemap, robots, WHOIS, metadata, OG tags
- Media tools: screenshot, image info, favicon, thumbnail, MP3/MP4 utilities
- Text tools: base64, hash, regex, slug, UUID, JSON formatter, minify, diff, word frequency
- Worker tools: worker jobs, webcard, screenshot proxy, download helpers
- AI tools: AI chat and AI image helper hooks

### Worker

- HTTP job runner
- URL guard
- Screenshot runner
- Media runner
- Text/web runner
- Job store
- Worker proxy integration with dashboard

---

## Project Structure

```txt
rpc-v2/
├── boot.js                  # Main startup entrypoint
├── index.js                 # Main client/dashboard runtime
├── logger.js
├── uptimeMonitor.js
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
│
├── commands/
│   ├── help.js
│   ├── ping.js
│   ├── play.js
│   ├── rpcManager.js
│   ├── statusManager.js
│   ├── ss.js
│   ├── worker.js
│   └── ...
│
├── dashboard/
│   ├── index.js
│   ├── *.routes.js
│   ├── public/
│   ├── routes/
│   ├── utils/
│   └── views/
│
├── music/
│   ├── lavalink.js
│   └── queue.js
│
├── quests/
│   ├── manager.js
│   ├── questManager.js
│   ├── catalogWatcher.js
│   └── ...
│
├── utils/
│   ├── atomicJson.js
│   ├── cacheCleaner.js
│   ├── workerClient.js
│   └── ...
│
├── worker/
│   ├── mount.js
│   └── src/
│
└── data/
    └── .gitkeep
```

---

## Requirements

- Node.js 18 or newer
- npm
- Git
- FFmpeg support for media/voice features
- Optional Lavalink v4 server for music
- Optional external API keys for AI/image features
- Optional worker public URL for remote screenshot/media jobs

---

## Installation

```bash
git clone https://github.com/hymndavinci/rpc-v2.git
cd rpc-v2
npm install
cp .env.example .env
npm start
```

On Windows CMD:

```bat
git clone https://github.com/hymndavinci/rpc-v2.git
cd rpc-v2
npm install
copy .env.example .env
npm start
```

---

## Environment Setup

Edit `.env` locally after copying `.env.example`.

Main values:

```env
CLIENT_NAME=HymnPlus
PORT=3000
MAX_ACCOUNTS=4

PREFIX_1=!
PREFIX_2=.
PREFIX_3=,
PREFIX_4=?

TOKEN_1=
TOKEN_2=
TOKEN_3=
TOKEN_4=

APP_USER=admin
APP_PASS=change_this_password

LAVALINK_WS=
LAVALINK_REST=
LAVALINK_PASSWORD=

AI_API=
NVIDIA_API_KEY=
HF_TOKEN=

WORKER_PUBLIC_URL=
LOCAL_WORKER_URL=
WORKER_SECRET=
```

Do not commit `.env`.

---

## Running

```bash
npm start
```

Equivalent direct command:

```bash
node boot.js
```

Default dashboard URL:

```txt
http://localhost:3000
```

For panel/server deployment, set the startup command to:

```bash
node boot.js
```

---

## Runtime Data

Runtime files are intentionally ignored by Git.

Ignored examples:

- `.env`
- `data/*.json`
- `data/runtime-cache/`
- `worker/data/`
- `dashboard/public/uploads/rpc/*`
- `dashboard/public/recordings/`
- `dashboard/public/cache/`
- `backups/`
- `*.log`
- `*.zip`
- `*.tar.gz`
- `bin/yt-dlp`

Keep real account data and generated state local to the server.

---

## Security Checklist Before Push

Run these before committing public changes:

```bash
git status --short
git diff --cached --name-only
```

Quick check for risky files:

```bash
git ls-files | grep -E "\.env|data/.*\.json|node_modules|\.tar\.gz|\.zip|\.log|worker/data|backups|bin/yt-dlp"
```

Windows CMD equivalent:

```bat
git ls-files | findstr /I ".env data\ node_modules .tar.gz .zip .log worker\data backups bin\yt-dlp"
```

Expected output: empty.

If a real token, password, webhook, or API key was ever committed, rotate it. Deleting the file later is not enough.

---

## Scripts

```json
{
  "start": "node boot.js"
}
```

---

## Notes

This repository is a clean public snapshot. It does not include private runtime state, account credentials, server-specific cache, generated recordings, or local binary tools.

Use responsibly. Automation against third-party platforms can violate their terms or trigger account restrictions.

---

## License

ISC

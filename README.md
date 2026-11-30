# Hymn+

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.23.4-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](#license)

**Hymn+** is an all-in-one, self-hosted Discord multi-account selfbot suite featuring a modern React web dashboard, an embedded media processing worker, Lavalink v4 music playback, Go Live streaming, and modular automation utilities — all orchestrated inside a single Node.js runtime.

> [!WARNING]
> **Personal-Use & Security Notice**
> This project is intended strictly for private, single-operator use. Never run this software with someone else's Discord tokens, and do not expose the web dashboard publicly without understanding the security implications (reverse proxy, HTTPS, host binding, and strong credentials). Using selfbots may violate Discord's Terms of Service; use at your own risk.

---

## Table of Contents

- [Architecture](#architecture)
- [Key Features](#key-features)
- [Web Dashboard Pages](#web-dashboard-pages)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Entry Points & Resource Modes](#entry-points--resource-modes)
- [Configuration](#configuration)
- [Commands & Automation](#commands--automation)
- [Music (Lavalink)](#music-lavalink)
- [Stream Badge & Voice Coordination](#stream-badge--voice-coordination)
- [Embedded & Remote Worker](#embedded--remote-worker)
- [Backup & Restore](#backup--restore)
- [Testing & Linting](#testing--linting)
- [Project Structure](#project-structure)
- [Operational & Security Notes](#operational--security-notes)
- [License](#license)

---

## Architecture

Hymn+ runs as a **4-in-1 single-process Node.js application** with JSON-backed persistence (`data/` via `utils/jsonStore.js`) and optional Discord webhook logging (`logger.js`):

| Component | Location | Description |
| :--- | :--- | :--- |
| **Discord Selfbot Engine** | `index.js`, `commands/`, `events/` | Multi-account `discord.js-selfbot-v13` runtime (`TOKEN_1..TOKEN_N`) with modular commands, managers, and auto-handlers. |
| **Web Dashboard** | `dashboard/` (Express 5) + `web/` (React 19 SPA) | Password-protected control panel served on `PORT` (default `2105`) with live monitoring and per-account management. |
| **Embedded Media Worker** | `worker/` (mounted at `/worker-api`) | In-process job queue for media downloads, FFmpeg transcoding, Playwright screenshots, OCR, web scraping, and HTTP/SEO audits. |
| **Music Engine** | `music/` + Lavalink (Java) | Lavalink v4 REST/WebSocket client with per-guild queues, autoplay, favorites, TTS, and voice recording. |

```text
Discord Gateway ──► index.js ──► commands/ (134 modules: commands, managers & auto-handlers)
                        │            └─► utils/workerClient.js ──► worker/ (/worker-api, embedded)
                        ├─► dashboard/ (Express 5 API) ──► web/dist (React 19 SPA)
                        ├─► streaming/ & farming/ & quests/ & cloner/
                        └─► music/lavalink.js ──► Lavalink v4 Server (Java, port 2333)
```

---

## Key Features

- **Multi-Account Support**: Manage up to `MAX_ACCOUNTS` (default `10`) Discord accounts concurrently with per-account prefixes (`PREFIX_1..PREFIX_N`) and granular per-account feature toggles (`DISABLE_*_ACCOUNTS`).
- **Modern Web Dashboard**: Built with React 19, Vite 8, TypeScript, Tailwind CSS v4, HeroUI, and TanStack Query — includes live status monitoring, account switching, command palette, uptime monitors, and live log streaming.
- **Rich Presence (RPC) Studio**: Live preview, preset management, uploaded asset hosting, and dynamic placeholders (`{ping}`, `{uptime}`, `{memory}`, `{worker_status}`, `{wib}`, `{guilds}`, and more).
- **Dashboard Automation**: Configure AFK responses, auto-reactions, recurring Auto-Messages, timezone-aware Timed Messages, message mirroring, clipboard snippets, and guild welcomers directly from the UI.
- **Embedded Media & Web Worker**: Powered by `yt-dlp`, `ffmpeg-static`, `playwright`, `sharp`, and `tesseract.js` (lazy-loaded on demand to keep startup fast and RAM low) with SSRF URL guards (`worker/src/urlGuard.js`), external screenshot fallbacks when Chromium is unavailable, concurrency caps, and automatic job cleanup.
- **Music, Voice Recorder & Go Live Streaming**:
  - Full Lavalink v4 music controls (`!play`, `!pause`, `!resume`, `!queue`, `!skip`, `!loop`, `!seek`, `!volume`, `!autoplay`, `!fav`) with mute/deafen sync and single-request loop mode selection.
  - Multi-track **Voice Recorder** (`!rec` + dashboard UI) with per-account **Ignore Bots** filtering (enabled by default), live **per-member mute** toggles, MP3 mixing, in-browser playback/download, and UDP receive priming for containerized hosts.
  - **Go Live Stream Badge** (`streaming/` + `!stream` / `!unstream`) with built-in default video, custom video upload gallery (up to 100 MB), direct/YouTube URL resolution (`yt-dlp` + local VOD caching + optional `data/yt-cookies.txt`), quality presets, and auto-reconnect.
  - **Multi-Device Voice Isolation & Ownership Coordination** (`utils/voiceOwnership.js`): Keeps bot voice connections isolated from your own PC/mobile Discord sessions and coordinates Music, Recorder, Stream Badge, and TTS to prevent silent voice-channel conflicts.
- **Specialized Automation Modules**:
  - **Discord Quests Watcher** (`quests/`): Background quest catalog monitoring and tracking with persistent run logs.
  - **Farming Modules** (`farming/`): Per-account Virtual Fisher and OwO automation with anti-24/7 break scheduling (`breakScheduler.js`) and CAPTCHA/anti-bot detection that pauses automation and alerts the operator.
  - **Server Cloner** (`cloner/`): Guided dashboard wizard with dry-run preview.
- **Developer, Network & AI Utilities**: OpenAI-compatible AI chat (with dashboard Free Will channel support), image generation, OCR, URL/SEO/SSL/DNS/WHOIS/headers analysis, code formatting, regex testing, GitHub/npm lookup, and Discord profile cards.
- **Security Hardening**: CSRF double-submit cookies, sliding session expiry, login (`429`) & worker rate limiting, Helmet security headers, fail-closed worker authentication, atomic JSON persistence (`utils/atomicJson.js`), and Brotli body-parser decompression protection.

---

## Web Dashboard Pages

The React 19 SPA (`web/src/routes/`) exposes dedicated control surfaces per active Discord account:

| Category | Pages | Capabilities |
| :--- | :--- | :--- |
| **Overview & Presence** | `Home`, `RPC`, `AFK`, `Stream Badge` | Live control strip, uptime monitors, live logs, Rich Presence studio & asset uploads, AFK auto-responder, and 24/7 Go Live video streaming. |
| **Audio & Voice** | `Music`, `Recorder` | Lavalink playback queue/controls, multi-track voice recording, Ignore Bots / per-member mute filters, and recording library playback. |
| **Automation & Commands** | `Commands Hub`, `Auto Message`, `Timed Message`, `Mirror`, `Clipboard`, `Reaction`, `Welcomer`, `Allowed Users` | Recurring & timezone-aware schedulers, channel mirroring, trigger snippets, auto-reactions, guild welcomer cards, and operator access control. |
| **Tools & Modules** | `AI Chat`, `Quests`, `Farming`, `Server Cloner` | AI chat config & Free Will channels, Discord Quests runner, Virtual Fisher / OwO control panel, and server clone wizard. |
| **System** | `Worker`, `Ops` | Embedded/remote worker health & job queue management, runtime backups, and operational diagnostics. |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Runtime** | Node.js `>= 22.23.4` |
| **Discord Client** | `discord.js-selfbot-v13`, `@discordjs/voice`, `@dank074/discord-video-stream` |
| **Backend API** | Express 5, Helmet, `express-rate-limit`, `cookie-parser`, `compression`, `multer`, `ws` |
| **Frontend SPA** | React 19, TypeScript 6, Vite 8, Tailwind CSS v4, HeroUI v3, TanStack Query, React Router 7, Recharts, Zod |
| **Media & Browser** | Playwright (Chromium), `yt-dlp`, `ffmpeg-static`, `sharp`, `canvas`, `tesseract.js`, `cheerio` |
| **Testing & Linting** | Native `node:test`, Oxlint |

---

## Prerequisites

- **Node.js `22.23.4+`** (or **`24.22.1+`** / **`26.12.1+`**).
  > [!IMPORTANT]
  > Do **not** run Hymn+ on Node.js 20 or unpatched Node.js releases. Node.js 20 is EOL and vulnerable to **CVE-2026-111497 (Node2Shell)** in Node's Brotli decoder. Always verify your production runtime with `node -v`.
- **Java (JDK/JRE 17+)** *(optional)* — Required only if running a local Lavalink server for music playback.
- **Chromium / Playwright** *(optional)* — Automatically prepared by `boot.js` in full-resource mode for browser screenshots and visual rendering.

---

## Quick Start

### 1. Clone & Configure

```bash
git clone https://github.com/hymndavinci/rpc-v2.git
cd rpc-v2

cp .env.example .env
```

Generate a cryptographically secure `WORKER_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` and fill in at minimum `TOKEN_1`, `WORKER_SECRET`, and `APP_PASS`.

### 2. Install & Launch

```bash
npm install
npm start
```

> By default, the dashboard is available at `http://localhost:2105`.

### 3. First-Time Bootstrap (Allowed Users)

On a fresh installation, `data/allowed.json` is empty — **no Discord commands will respond to anyone** until at least one user ID is authorized.

1. Start Hymn+ and sign in to the web dashboard using your `APP_PASS`.
2. Navigate to **Allowed Users** and add your Discord User ID (or edit `data/allowed.json` manually).
3. Test in Discord by sending `!help`.

---

## Entry Points & Resource Modes

Choose the entry point that matches your deployment environment:

| Command | Target Environment | Behavior |
| :--- | :--- | :--- |
| `npm start` (`start.js`) | **Production / Pterodactyl** | Installs backend & frontend dependencies if missing, builds `web/dist` when missing or outdated, ensures native streaming prebuilds, launches Lavalink if `lavalink/*.jar` + `java` exist, then loads `index.js`. |
| `node boot.js` | **Container / Full-Resource Bootstrapper** | Enforces a single-instance PID lock (`.runtime/boot.pid`), installs/prepares Playwright Chromium, spawns `index.js` as a supervised child process, and **defaults to `SLIM_MODE=0` (full resources)**. |
| `node index.js` | **Local Development / Low-RAM Hosts** | Starts the application directly with **`SLIM_MODE=1` by default** (strict Discord cache limits, aggressive cache sweeping, no Chromium download, and no embedded local screenshot worker). |

You can explicitly override resource behavior via `.env` (`SLIM_MODE=0` or `LOW_MEMORY_MODE=false`).

---

## Configuration

All cross-module environment variables are centralized, validated, and defaulted in [`utils/config.js`](./utils/config.js). Refer to [`.env.example`](./.env.example) for the complete, commented list of options.

### Core Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `TOKEN_1` (or `TOKEN`) | Yes | — | Primary Discord selfbot token. Add `TOKEN_2..TOKEN_N` for multi-account mode. |
| `WORKER_SECRET` | Yes | — | Shared secret for `/worker-api` (fail-closed when unset). |
| `APP_PASS` | Yes | — | Login password for the web dashboard. |
| `APP_USER` | No | *(empty)* | Optional dashboard login username. |
| `PORT` | No | `2105` | HTTP port shared by the dashboard and embedded worker. |
| `HOST` | No | `0.0.0.0` | Network interface to bind. Set `127.0.0.1` when behind a reverse proxy or tunnel. |
| `PREFIX` | No | `!` | Default command prefix (overridable per account via `PREFIX_1`, `PREFIX_2`, ...). |
| `MAX_ACCOUNTS` | No | `10` | Maximum number of `TOKEN_1..TOKEN_N` accounts loaded at startup. |
| `OWNER_ID` / `OWNER_IDS` | No | — | Operator Discord user ID(s) for privileged administrative commands. |
| `COOKIE_SECURE` | No | `false` | Set `true` when serving the dashboard over HTTPS. |
| `DASHBOARD_PUBLIC_URL` / `DASHBOARD_ALLOWED_HOSTS` | No | — | Public dashboard URL (for uploaded RPC image links) and trusted `x-forwarded-host` values behind a tunnel/proxy. |
| `SLIM_MODE` / `LOW_MEMORY_MODE` | No | `1` (`index.js`) / `0` (`boot.js`) | Resource optimization toggles (cache limits, aggressive sweeping, embedded worker mounting). |
| `SKIP_PLAYWRIGHT_INSTALL` | No | `false` | Set `true` on disk-constrained containers (e.g., Pterodactyl) to skip downloading Chromium (~115 MB) while keeping `boot.js` & the embedded worker active. |
| `WORKER_MODE` / `WORKER_URL` / `WORKER_PUBLIC_URL` | No | `embedded` | Use `embedded` (default) or `remote` to point jobs at an external worker server. |
| `WORKER_ALLOW_PRIVATE_URLS` | No | `false` | Keep `false` in production so SSRF guards block localhost/private IP targets. |
| `YTDLP_PATH` / `YT_COOKIES_PATH` | No | `bin/yt-dlp(.exe)` / `data/yt-cookies.txt` | Optional custom path overrides for the `yt-dlp` binary and Netscape-format YouTube cookies file. |
| `BACKUP_DIR` / `BACKUP_SEND_LIMIT_MB` | No | `backups` / `25` | Backup storage folder and max archive size sent directly as a Discord attachment. |
| `WEBHOOK` | No | — | Discord webhook URL for forwarding application and error logs (`logger.js`). |
| `LAVALINK_REST` / `LAVALINK_WS` / `LAVALINK_PASSWORD` | Music only | `127.0.0.1:2333` | Lavalink v4 REST endpoint, WebSocket URL, and server password. |
| `AI_API` / `AI_BASE_URL` / `AI_MODEL` | AI only | — | OpenAI-compatible provider credentials for AI chat commands. |
| `HF_TOKEN` / `NEOXR_APIKEY` | Optional | — | API keys for `!img` and `!txt2img` image generation. |

### Per-Account Feature Toggles

Disable specific modules on selected account indices using comma-separated lists (e.g., `DISABLE_MUSIC_ACCOUNTS=2,3`):

- `DISABLE_MUSIC_ACCOUNTS`
- `DISABLE_AI_ACCOUNTS`
- `DISABLE_REACTION_ACCOUNTS`
- `DISABLE_RPC_ACCOUNTS`
- `DISABLE_MIRROR_ACCOUNTS`
- `DISABLE_AUTOMSG_ACCOUNTS`
- `DISABLE_TIMEDMSG_ACCOUNTS`
- `DISABLE_QUEST_WATCHER_ACCOUNTS`

---

## Commands & Automation

Run `!help` in Discord to browse categorized command pages (`music`, `media`, `web`, `dev`, `text`, `net`, `system`, `ai`, `auto`, `worker`, `wow`, `backup`, `rpc`), or search with `!help search <keyword>`. See [`commands/CONTRACT.md`](./commands/CONTRACT.md) for command authoring conventions.

### Prefix-Free Auto-Handlers

Several utilities operate directly on regular messages without a command prefix:

- **Calculator**: Send a bare math expression (e.g., `2+2`) to receive the result.
- **Currency Converter**: Send patterns such as `100 usd to idr`.
- **IP Lookup**: Send `ip 8.8.8.8`.
- **QR Flow**: Send `qr` in DM (Account 1).

### Dashboard-Only Features

The following features are configured exclusively through the web dashboard and have no `!command` triggers:

- **AFK Responder**, **Rich Presence (RPC)**, **Auto-Reactions**, **Auto-Messages**, **Timed Messages**, **Clipboard**, **Welcomer**, **Server Cloner**, **Discord Quests**, and **Farming (Virtual Fisher & OwO)**.

---

## Music (Lavalink)

Music playback requires a Lavalink v4 server. Place your Lavalink `.jar` and `application.yml` inside `lavalink/` — `start.js` will automatically launch and track it (`.runtime/lavalink.pid`) when `java` is available on the host.

**Available commands:** `!join`, `!leave` (`!left`), `!play`, `!pause`, `!resume`, `!nowplaying` (`!np`), `!queue`, `!skip`, `!stop`, `!volume`, `!loop`, `!seek`, `!autoplay`, `!fav`, `!tts`, `!rec`.

---

## Stream Badge & Voice Coordination

### Go Live Stream Badge (`streaming/` & Dashboard → Stream Badge)

Stream video into any standard voice channel (`GUILD_VOICE`) directly from the dashboard or via `!stream` / `!unstream`:

- **Video Sources**: Built-in default video (`data/stream-default.mp4`), **uploaded video gallery** (`POST /api/stream/upload-video` — MP4/WebM/MKV/MOV/GIF/PNG/JPG/WEBP up to 100 MB saved in `data/stream-videos/`), direct media URLs, or YouTube/external links resolved via `yt-dlp` (with local VOD caching for 24/7 looping).
- **YouTube Extraction**: Place an optional Netscape-format cookie file at `data/yt-cookies.txt` (or set `YT_COOKIES_PATH`). Both `streaming/manager.js` and the worker pass Node JS challenge solver flags (`--js-runtimes node:... --remote-components ejs:github`) to `yt-dlp`.
- **Presets & Reliability**: Configurable presets (`ultra-light`, `low`, `balanced`, `hd`), auto-start, auto-reconnect, abortable FFmpeg/yt-dlp helpers, and total stream time stats.

### Voice Recorder & Multi-Device Isolation

- **Speaker Filters**: Voice Recorder ignores bot accounts by default (`ignoreBots: true`) and lets you mute/unmute individual voice channel members live from **Dashboard → Recorder** (or `!rec`) without restarting the recording.
- **Multi-Device Isolation**: Bot voice state is tracked independently of your own Discord PC/mobile client sessions, so you can stay in another server's VC on your device while managing Music or Recorder on a different guild.
- **Single-VC Account Guard**: Because a Discord user account can only occupy **one voice channel globally at a time**, Recorder blocks with HTTP `409` if **Stream Badge** is currently running on the same account — switch to another account in the dashboard header to record while keeping Stream Badge live 24/7.

---

## Embedded & Remote Worker

By default (`WORKER_MODE=embedded`), the media & web worker is mounted inside the dashboard at `/worker-api` (authenticated via `x-worker-key` or signed download URLs).

- **Lazy-Loaded Heavy Dependencies**: `playwright`, `sharp`, `cheerio`, `tesseract.js`, and `@distube/ytdl-core` are loaded only when a matching job runs, keeping boot times fast and idle memory low.
- **External Screenshot Fallback**: If Chromium is not installed (for example on tight Pterodactyl disk quotas with `SKIP_PLAYWRIGHT_INSTALL=true`), `!ss` automatically falls back to external screenshot services (`image.thum.io` / `mini.s-shot.ru`) so screenshot commands keep working without a ~250 MB browser install.
- **Remote Worker Mode**: Set `WORKER_MODE=remote` and `WORKER_URL` in `.env` to offload heavy jobs to a separate worker instance.

---

## Backup & Restore

Create runtime backups from Discord (`!backup`) or via **Dashboard → Ops → Backup**.

```text
!backup                 # Full .tar.gz archive (sent to Discord if under BACKUP_SEND_LIMIT_MB)
!backup --zip           # Full .zip archive
!backup local           # Save locally to backups/ without sending to Discord
!backup core [local]    # Core modules backup only
!backup list            # List existing backups
!backup clean [n]       # Retain the latest n backups (default 5, max 50)
!backup check           # Preview included and excluded paths
```

Backups include runtime code, `farming/`, `src/`, the built frontend (`web/dist`), `.env`, and `data/yt-cookies.txt`, while automatically excluding heavy/transient artifacts (`node_modules`, `.cache`, `bin/yt-dlp`, `bin/yt-dlp.exe`, `data/runtime-cache`, `data/stream-cache`, `worker/outputs`, logs) and `data/activity_log.json`. Always store backup archives securely and run `!backup` only in private channels.

### Restoring a Backup

Use the included cross-platform restore utility (supports `.tar.gz`, `.zip` on both Linux & Windows, and legacy `.enc` AES-256-GCM archives, with built-in zip-slip validation and `.env` overwrite protection):

```bash
node scripts/restore-backup.js <backup-file> [dest-dir] [--list] [--force]
```

> By default, the restore script extracts into a fresh target directory and refuses to overwrite the live repository root or an existing `.env` unless `--force` is passed. See [`docs/backup-encryption.md`](./docs/backup-encryption.md) for details on the `.enc` encryption specification.

---

## Testing & Linting

### Backend

```bash
npm test          # Runs the built-in Node test suite (tests/**/*.test.js)
npm run lint      # Runs Oxlint across the backend workspace
```

Tests run against isolated mock environment variables ([`tests/helpers/env.js`](./tests/helpers/env.js)) and never touch your live `.env` file or connect to Discord.

### Frontend (`web/`)

```bash
cd web
npm install
npm run dev       # Start Vite development server
npm run build     # Type-check (tsc -b) and build production SPA into web/dist
npm run lint      # Lint frontend sources with Oxlint
```

---

## Project Structure

```text
.
├── boot.js                # Full-resource bootstrapper (PID lock + Playwright Chromium)
├── start.js               # Production/Pterodactyl startup script (deps, SPA build, Lavalink)
├── index.js               # Main multi-account Discord selfbot entry point
├── logger.js              # Console + Discord webhook logger
├── uptimeMonitor.js       # Endpoint uptime monitoring service
├── bin/                   # yt-dlp binaries and SHA-256 checksum (bin/yt-dlp.sha256)
├── cloner/                # Discord server cloning engine
├── commands/              # Modular commands, managers, auto-handlers, and CONTRACT.md
├── dashboard/             # Express 5 API, auth/CSRF middleware, and route handlers
├── data/                  # Runtime JSON data stores (auto-managed via utils/jsonStore.js)
├── docs/                  # Security notes and backup encryption documentation
├── events/                # Discord gateway event handlers
├── farming/               # Virtual Fisher & OwO managers + anti-24/7 break scheduler
├── music/                 # Lavalink v4 client, event bindings, and per-guild queue
├── quests/                # Discord Quests client, manager, and catalog watcher
├── scripts/               # Operational utilities (e.g., restore-backup.js)
├── src/                   # Auxiliary scraper helpers (e.g., removebackground.js)
├── streaming/             # Go Live voice/video stream badge manager
├── tests/                 # Node native test suite (commands, security, voice, recorder, stream, worker, farming)
├── utils/                 # Centralized config, atomic JSON store, voice ownership, worker client, cache cleaner
├── web/                   # React 19 + TypeScript + Vite 8 dashboard SPA
└── worker/                # Embedded media & web processing worker (/worker-api)
```

---

## Operational & Security Notes

- **Garbage Collection Hook**: Explicit `global.gc()` calls in the memory monitor, `!panic`, and cache cleaner only execute when Node.js is launched with `--expose-gc` (e.g., `NODE_OPTIONS=--expose-gc node start.js`). Otherwise, they safely no-op.
- **Reverse Proxy / Tunnel Binding**: If the dashboard is accessed exclusively through Cloudflare Tunnel (`cloudflared`) or a local reverse proxy, set `HOST=127.0.0.1` and configure `DASHBOARD_ALLOWED_HOSTS` in `.env` so the port is not directly exposed on the host network.
- **Binary Integrity**: `yt-dlp` binaries in `bin/` are updated manually from official GitHub releases; recorded checksums are stored in `bin/yt-dlp.sha256`.
- **Single Instance**: Avoid launching multiple instances against the same workspace (`boot.js` enforces a `.runtime/boot.pid` lock automatically).
- **Further Documentation**:
  - [`docs/security-notes.md`](./docs/security-notes.md) — Runtime security posture, CSRF, sessions, and CVE mitigations.
  - [`docs/backup-encryption.md`](./docs/backup-encryption.md) — AES-256-GCM backup encryption specification.
  - [`commands/CONTRACT.md`](./commands/CONTRACT.md) — Command architecture and development rules.
  - [`MIGRATION-GUIDE.md`](./MIGRATION-GUIDE.md) — Upgrade and migration notes.

---

## License

This project is licensed under the **ISC License**.

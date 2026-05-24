# rpc-v2

Clean public source for Hymn+.

## Setup

```bash
npm install
cp .env.example .env
npm start
```

Fill `.env` locally. Do not commit tokens, passwords, webhooks, runtime JSON, uploaded files, logs, or backups.

## Notes

- Runtime data is stored under `data/` and ignored by Git.
- Worker data and uploaded files are ignored by Git.
- `yt-dlp` binary is not committed. Install it on the server or set `YTDLP_PATH`.

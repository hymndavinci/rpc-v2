# Hymn+

Dashboard + selfbot Discord privat (multi-akun) dengan worker media embedded
dan pemutar musik Lavalink. Satu proses Node.js menjalankan semuanya.

> Proyek pribadi, satu operator. Jangan jalankan dengan token orang lain,
> dan jangan expose dashboard ke publik tanpa memahami risikonya.

## Arsitektur (4-in-1)

Satu proses Node.js berisi empat komponen:

| Komponen | Lokasi | Keterangan |
|---|---|---|
| Bot Discord (selfbot, multi-akun) | `index.js`, `commands/` | `discord.js-selfbot-v13`; akun 1..N via `TOKEN_1..TOKEN_N` |
| Dashboard web | `dashboard/` (Express) + `web/` (React SPA) | Login password (`APP_PASS`), port `PORT` (default 2105) |
| Worker embedded | `worker/` (di-mount di `/worker-api`) | Job media: download, screenshot, convert, scrape, OCR, dll. |
| Musik | `music/` (Lavalink client) + server Lavalink (Java) | Antrean per guild, `LAVALINK_*` |

Penyimpanan memakai file JSON di `data/` (via `utils/jsonStore.js`).
Log dikirim ke webhook Discord bila `WEBHOOK` diset (`logger.js`).

```
Discord ──► index.js ──► commands/ (126 file: command + manager)
                │             └─► utils/workerClient.js ──► worker/ (embedded)
                ├─► dashboard/ ──► web/dist (SPA)
                └─► music/lavalink.js ──► Lavalink (Java, port 2333)
```

## Cara jalan

Ada tiga entry point — pilih satu sesuai environment:

| Entry | Dipakai di | Perilaku |
|---|---|---|
| `npm start` → `start.js` | **Pterodactyl (produksi)** | Install deps bila belum ada, build SPA bila `web/dist` belum ada, jalankan Lavalink bila `lavalink/*.jar` + java ada, lalu `require('./index.js')` |
| `node boot.js` | Container / bootstrapper | Kunci proses (`.runtime/boot.pid`), siapkan Chromium Playwright, spawn `index.js` sebagai child. **Memaksa `SLIM_MODE=0` (full resource)** |
| `node index.js` | Dev lokal | Langsung jalan. **Default `SLIM_MODE=1`** (cache dibatasi, sweeper agresif, tanpa Chromium) |

```bash
# Pertama kali
cp .env.example .env   # lalu isi TOKEN_1, WORKER_SECRET, APP_PASS
npm install
npm start              # atau: node boot.js / node index.js
```

Node yang didukung: **22.23.4+ / 24.22.1+ / 26.12.1+** (Node 20 EOL dan rentan
CVE-2026-111497 / Node2Shell — jangan dipakai). Cek versi produksi dengan
`node -v` di server.

## Environment variable

Lihat `.env.example` (lengkap dengan komentar + default). Yang wajib:

- `TOKEN_1` (atau `TOKEN` bila satu akun) — token Discord selfbot.
- `WORKER_SECRET` — secret worker API; fail-closed bila kosong.
  Buat nilai acak: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `APP_PASS` — password login dashboard.
- `LAVALINK_REST` / `LAVALINK_WS` / `LAVALINK_PASSWORD` — wajib bila pakai musik.
- `PORT` — default `2105` (satu konstanta di `utils/config.js`).

Konfigurasi terpusat ada di `utils/config.js` (baca + validasi + default
sekali). Jangan menulis `process.env.PORT || 2105` di modul baru — pakai
`require('../utils/config').PORT`.

## Bootstrap: allowed users

Fresh install → `data/allowed.json` kosong → **tidak ada satu pun command
yang merespons siapa pun**. Setelah bot jalan, tambahkan user ID Discord-mu
lewat dashboard → **Allowed** (atau isi `data/allowed.json` manual),
lalu command `!help` akan merespons.

## Command

Prefix default `!` (`PREFIX`, bisa per akun `PREFIX_1`, ...). Daftar lengkap
di Discord via `!help`, atau baca kontrak pola command di
`commands/CONTRACT.md`.

Beberapa hal tidak memakai prefix (auto-handler, berjalan pada pesan biasa):

- Kalkulator: kirim ekspresi matematika, mis. `2+2` → bot membalas hasilnya.
- Currency: `100 usd to idr`.
- IP lookup: `ip 8.8.8.8`.
- QR manager: kirim `qr` (akun 1, DM) untuk flow QR.

Fitur AFK, RPC, Reaction, Auto-msg, Timed-msg, Clipboard, dan Welcomer
hanya dikonfigurasi lewat **dashboard** (tidak ada `!command`-nya).

## Musik

Butuh server Lavalink (Java). Letakkan `.jar` Lavalink di `lavalink/` —
`start.js` akan menjalankannya otomatis bila `java` tersedia. Command:
`!play`, `!pause`, `!resume`, `!nowplaying` (`!np`), `!queue`, `!skip`,
`!stop`, `!leave`/`!left`, `!volume`, `!loop`, `!seek`, `!autoplay`, `!fav`.

## Backup

`!backup` atau dashboard → Ops → Backup. Backup disimpan di `backups/`
dan **dienkripsi dengan passphrase** yang dimasukkan operator saat membuat
backup (passphrase tidak pernah disimpan). Retensi default 50 file
(`MAX_KEEP` di `commands/backup.js`).

## Test & lint

```bash
npm test        # node:test bawaan Node — tanpa dependensi tambahan
npm run lint    # oxlint (konsisten dengan web/)
```

Test memakai environment variable dummy (lihat `tests/helpers/env.js`) —
tidak pernah menyentuh `.env` asli atau Discord asli.

## Catatan operasional

- `global.gc()` di memory monitor / `!panic` / cache cleaner hanya aktif
  bila Node dijalankan dengan `--expose-gc`
  (mis. `NODE_OPTIONS=--expose-gc node start.js`); tanpa itu ketiganya
  no-op (sudah di-guard `typeof global.gc === 'function'`).
- Biner `yt-dlp` di `bin/` diperbarui manual dari GitHub releases;
  checksum tercatat di `bin/yt-dlp.sha256`.
- Jangan menjalankan dua instance bersamaan (boot lock hanya berlaku
  bila lewat `boot.js`).

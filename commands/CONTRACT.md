# Kontrak Command bunnyjellycat

Dokumen ini adalah kontrak pola command di `commands/`. Baca sebelum menambah
atau mengubah command.

## 1. Cara command dimuat

`index.js` me-require **semua** file `*.js` di `commands/` saat startup dan
mendaftarkan yang mengekspor `name`:

```js
const command = require(path.join(commandsPath, file));
if (command.name) loadedCommands.push(command);
```

Artinya:

- File tanpa `name` di top-level export **bukan command** (manager,
  auto-handler, `_template.js`) — loader mengabaikannya.
- File DENGAN `name` tapi tanpa `execute` akan terdaftar lalu crash saat
  dipanggil. Smoke test (`tests/commands-loader.test.js`) menangkap ini.
- Nama + alias harus unik. Tabrakan nama ditimpa diam-diam oleh file yang
  dimuat terakhir (`Map.set`); tabrakan alias dimenangkan pendaftar pertama
  (`if (!client.commands.has(alias))`).

## 2. Bentuk command

```js
module.exports = {
  name: 'contoh',              // wajib, lowercase, unik, tanpa spasi
  aliases: ['ct'],             // opsional
  category: 'Music',           // opsional (dipakai beberapa listing)
  description: '...',          // wajib — tampil di help/dashboard
  usage: 'contoh <arg>',       // opsional
  autoDeleteInput: true,       // opsional — hapus pesan pemicu setelah jalan
  async execute(message, args, client) { /* ... */ }, // wajib bila ada name
};
```

- `execute(message, args, client)`: `message` pesan Discord pemicu,
  `args` array argumen (sudah di-split spasi), `client` akun selfbot.
- Jangan mengandalkan `this` di `execute` — beberapa command mendelegasikan
  via `execute: other.execute`.
- Shim `run(client, message, args)` adalah **kode mati** (nol pemanggil
  `.run(` di codebase). Jangan tambah shim baru; yang lama dibersihkan
  bertahap (fase 2, #18).
- Hapus pesan input sendiri (`if (message.deletable) message.delete()`)
  atau set `autoDeleteInput: true` — jangan dua-duanya.

Template siap salin: `_template.js` (sengaja TIDAK mengekspor command agar
loader mengabaikannya).

## 3. Tiga generasi pola (yang ada saat ini)

| Generasi | Ciri | Status |
|---|---|---|
| Gen 1 — generated / salin-tempel | File 200+ baris hasil salin `dl.js` (header "Generated from dl.js"), helper `downloadBuffer`/`pollAndReport` diduplikasi per file | **Dihapus (#17).** Jangan buat lagi. |
| Gen 2 — thin wrapper | ~10–30 baris; hanya nama/deskripsi/argumen + panggil helper bersama di `utils/workerJobUtils.js` (`submitAndPoll`, `runDownloadJob`, `sendFileOrLink`) | **Pola yang dianjurkan** untuk command baru, terutama command worker. |
| Gen 3 — bespoke | Logika besar di dalam file (`aiManager.js`, `play.js`, `report.js`, `stats.js`, `rec.js`) | Boleh untuk logika yang memang unik. Bila ada duplikasi dengan command lain, ekstrak helper bersama dulu (contoh: `report.js` mengekspor helper format untuk `stats.js`). |

## 4. Aturan untuk command worker (job)

- Pakai `utils/workerJobUtils.js` — jangan salin `downloadBuffer`, polling,
  atau `toLocalWorkerFileUrl` ke file command.
- Download media: `runDownloadJob(message, url, 'audio'|'video'|'metadata'|'scrape', opts)`.
  Format media divalidasi terhadap allowlist di sana (`AUDIO_FORMATS` /
  `VIDEO_FORMATS`) — jangan teruskan format mentah user ke worker.
- Job lain: `submitAndPoll(message, label, worker => worker.submitX(...), onDone)`.
- Parameter numerik dari user (delay, viewport, maxHeight, crf, fps) WAJIB
  lewat `clampJobOpts()` sebelum submit.
- Download URL **eksternal** (bukan file worker lokal), mis. thumbnail dari
  metadata video: pakai `downloadPublicBuffer()` (SSRF guard + byte cap).
  File worker lokal (`/worker-api/files/...`) pakai `downloadBuffer(
  localDownloadUrl(fileUrl))` — guard akan menolak localhost.
- Selalu `deleteJob(jobId)` setelah selesai (di `finally` bila ada).

## 5. Klaster upload

- `reupload.js` adalah rumah template klaster upload:
  `createMirrorCommand` (reupload + mirror) dan `createSingleUploadCommand`
  (catbox / gofile / pixeldrain). Command upload baru harus memakai factory
  ini, bukan menyalin template.
- `mirror` adalah alias perilaku `reupload` (provider identik) — filenya
  tetap ada demi kompatibilitas, isinya hanya memanggil factory.
- Provider didefinisikan di `utils/mirrorUtils.js` (`PROVIDERS`).

## 6. Laporan kesehatan: report vs stats

- `report.js` adalah satu-satunya sumber kebenaran helper format
  (`codeBlock`, `bytes`, `duration`, `percent`) + ringkasan worker
  (`getWorkerSummary`). `stats.js` memakai helper itu.
- `report` = satu laporan ringkas (dashboard-matched). `stats` = laporan
  multi-mode (`stats full|storage|worker|commands|env|accounts|json`).
- `status.js` + `health.js` hanya re-export `report.execute` — itu
  duplikasi nama, bukan kode; dibiarkan.

## 7. Bukan command: manager & auto-handler

File-file ini tinggal serumah di `commands/` karena historis. **Jangan
pindahkan ke direktori lain** (diputuskan di #32: churn tinggi, nilai
rendah, risiko require rusak).

- **Manager** (`*Manager.js`, `autoMsg.js`, `timedMsg.js`): tanpa `name`,
  diekspor sebagai objek fungsi (`loadData`/`saveData`/`handle`). Dipakai
  `index.js` + dashboard, bukan dipanggil sebagai `!command`.
- **Auto-handler** (tanpa prefix, berjalan pada pesan biasa — dipanggil
  langsung dari `index.js` sebelum dispatch prefix):
  - `calculator.js` — ekspresi matematika telanjang (`2+2`).
  - `currency.js` — pola `100 usd to idr`.
  - `ip.js` — pesan diawali `ip <target>`.
  - `qrManager.js` — pesan `qr` / `change qr` (akun 1).
  - `igManager.js`, `ytManager.js` — handler link Instagram/YouTube.
  - Jangan daftarkan ketiganya di `help.js` sebagai `!command` — ketiganya
    justru gagal bila diawali `!`.
- **Dashboard-only** (tidak ada `!command`-nya, konfigurasi lewat
  dashboard): afk, rpc, reaction, auto-msg, timed-msg, clipboard,
  welcomer. Jangan tulis sebagai command di `help.js`.

## 8. Command dinamis waifuManager (11)

`commands/waifuManager.js` mendaftarkan 11 command ke `client.commands`
saat runtime (`initialize()`), BUKAN sebagai file. Mereka tidak terlihat
oleh loader file maupun `commandStats` file-based — tapi nyata dan bisa
dipakai dengan prefix. Jangan membuat file `kiss.js` dkk. — akan tabrakan.

| Command | Tipe | Sumber |
|---|---|---|
| `waifu` | mixed (SFW/NSFW ikut channel) | nekos.best / nekobot |
| `neko` | mixed | nekos.best / nekobot |
| `hug` | SFW | nekos.best |
| `kiss` | SFW | nekos.best |
| `pat` | SFW | nekos.best |
| `slap` | SFW | nekos.best |
| `kill` | SFW (fallback endpoint `punch`) | nekos.best |
| `blowjob` | NSFW (channel NSFW/DM saja) | nekobot |
| `hentai` | NSFW | nekobot |
| `anal` | NSFW | nekobot |
| `boobs` | NSFW | nekobot |

NSFW ditolak di channel non-NSFW. `help.js` halaman `ai` mendokumentasikan
kesebelasnya.

## 9. Musik & MUSIC_COMMANDS

Command musik: `play`, `pause`, `resume`, `nowplaying` (`np`), `queue`,
`skip`, `stop`, `join`, `left`, `leave`, `volume`, `seek`, `loop`,
`autoplay`, `fav`, `tts`, `rec`.

- `index.js` mendefinisikan `MUSIC_COMMANDS` (dipakai
  `DISABLE_MUSIC_ACCOUNTS` untuk mematikan musik per akun). Bila menambah
  command musik baru, tambahkan namanya ke set itu.
- `pause`/`resume` mengubah `queue.paused` + `lavalink.updatePlayerProperties({ paused })`
  dan membekukan `queue.position` — JANGAN memakai `stop` untuk jeda
  (Stop memutus voice + menghapus antrean).
- `leave` adalah alias `left` (delegasi penuh ke `left.js`).

## 10. help.js

- `help.js` masih hardcoded (430 baris). Bila menambah/menghapus command,
  perbarui halaman yang relevan di `PAGES` + alias halaman di `ALIASES`.
- Setiap entri `!command` di help HARUS merujuk command yang benar-benar
  ada (file, alias, atau command dinamis §8). Smoke test
  (`tests/help-entries.test.js`) memverifikasi ini otomatis.
- Footer halaman backup mencantumkan isi backup dari `RUNTIME_DIRS`
  di `commands/backup.js` — perbarui bila daftar itu berubah.

## 11. Redundansi yang SENGAJA dipertahankan

- `ytmp3`/`ytmp4` vs `mp3`/`mp4`, `tiktok` vs `dl`: fallback bila yt-dlp
  atau API eksternal mati. Jangan hapus salah satunya.
- `status.js`/`health.js`: re-export `report` (lihat §6).
- `webcard.js`: command yang sengaja dimatikan (mengarahkan ke `!ss`).

# Backup Terenkripsi Hymn+

Sejak 2026-11-13, **semua backup Hymn+ wajib terenkripsi**. Alasannya:
backup berisi `.env` (token Discord, `APP_PASS`, `WORKER_SECRET`, dan
semua secret lain) — keputusan operator: `.env` **tetap masuk backup**,
tapi arsipnya tidak boleh pernah ada dalam bentuk plaintext di luar
proses pembuatan.

Aturan keras yang ditegakkan kode:

- Tanpa passphrase → backup **ditolak** (tidak ada backup plaintext
  diam-diam).
- Arsip plaintext hanya hidup sementara di `os.tmpdir()` selama proses
  tar/zip + enkripsi, lalu dihapus — tidak pernah tersimpan di `backups/`.
- Pengiriman via Discord hanya untuk file `.enc` (ciphertext). Fungsi
  pengirim menolak file non-`.enc` secara eksplisit.
- Download dashboard menolak file backup plaintext lama (HTTP 410).
- `data/activity_log.json` **dikecualikan** dari backup (berisi isi pesan
  lengkap, termasuk token yang tidak sengaja ditempel di chat).

## Format file `.enc`

```
[0..8)     magic "HPBKENC1"
[8..24)    salt scrypt (16 byte acak)
[24..36)   IV AES-GCM (12 byte acak)
[36..N-16) ciphertext AES-256-GCM
[N-16..N)  auth tag GCM (16 byte)
```

- Algoritma: **AES-256-GCM** (`node:crypto`), streaming (cocok untuk
  arsip besar).
- Kunci: **scrypt** dari passphrase — `scrypt(passphrase, salt, N=16384,
  r=8, p=1, 32 byte)`.
- Enkripsi zip bawaan tidak dipakai (ZipCrypto lemah; AES ZipCrypt tidak
  didukung `zip` CLI).
- Passphrase salah / file rusak → dekripsi gagal bersih (auth tag GCM
  tidak valid), tanpa meninggalkan output parsial.
- Implementasi: `encryptFile` / `decryptFile` di `commands/backup.js`
  (dipakai command Discord, endpoint dashboard, dan skrip restore).

## Membuat backup

### Via Discord (`!backup`)

```
!backup --pass <passphrase>            full backup .tar.gz.enc + kirim ke Discord
!backup --pass <passphrase> --zip      full backup .zip.enc + kirim
!backup --pass <passphrase> local      full backup, hanya lokal (tanpa kirim)
!backup --pass <passphrase> core       core backup saja
!backup list                           daftar backup (tandai [enc] / [PLAINTEXT!])
!backup clean [n]                      pertahankan n backup terbaru (default 5)
!backup check                          audit include/exclude tanpa membuat backup
```

- Passphrase minimal 8 karakter. Tanpa passphrase, command ditolak dengan
  pesan cara pakai.
- Pesan pemicu (`!backup --pass ...`) berisi passphrase mentah — bot
  menghapusnya secara best-effort setelah dibaca. **Tetap disarankan:**
  jalankan `!backup` di DM sendiri / channel privat, dan jangan
  membagikan passphrase di channel yang sama dengan file backup.
  Jalur paling aman untuk passphrase adalah dashboard (di bawah) — di sana
  passphrase hanya transit di body POST HTTPS dan tidak pernah tertulis
  di riwayat chat.

### Via dashboard

- `POST /api/ops/backup` dengan body JSON:
  `{ "passphrase": "...", "mode": "full"|"core", "format": "tar.gz"|"zip" }`
  → `{ "success": true, "encrypted": true, "backup": { "name", ... } }`.
  Membutuhkan sesi dashboard + token CSRF (seperti mutasi lain).
  Backup dari dashboard **tidak dikirim ke Discord** — unduh lewat daftar
  backup (`GET /api/ops/backups/:name/download`).
- Daftar backup (`GET /api/ops/status` → `backups.items`) kini menyertakan
  field `encrypted` per item.

## Restore / dekripsi

```bash
# Lihat isi dulu (tanpa mengekstrak)
node scripts/restore-backup.js backups/hymnplus-full-backup-2026-11-13_14-30-00.tar.gz.enc --list

# Ekstrak ke direktori baru (default: ./hymnplus-restore-<stamp>)
node scripts/restore-backup.js backups/hymnplus-full-backup-2026-11-13_14-30-00.tar.gz.enc

# Ekstrak ke direktori tertentu
node scripts/restore-backup.js <file.enc> /path/ke/dest
```

- Passphrase diminta lewat prompt tersembunyi (tidak di-echo). Untuk
  otomasi: `HYMNPLUS_BACKUP_PASSPHRASE='...' node scripts/restore-backup.js
  <file.enc>` (env var sementara — tidak disimpan ke file).
- Restore **tidak pernah menimpa project yang sedang berjalan** secara
  otomatis: hasil ekstrak masuk direktori baru, lalu operator meninjau
  dan menyalin file yang dibutuhkan secara manual.
- Bila `.env` ikut ter-restore, pastikan itu secret yang memang ingin
  dipakai (lihat peringatan rotasi di bawah).

## Passphrase

- **Simpan di password manager.** Passphrase tidak disimpan di mana pun
  oleh Hymn+ — tidak di backup, kode, `.env`, maupun log. Bila hilang,
  backup tidak bisa dibuka. Tidak ada jalan pintas.
- Gunakan passphrase yang kuat dan unik untuk backup (bukan password
  dashboard / password lain).

## Backup plaintext lama

- Backup `.tar.gz` / `.zip` lama (tanpa `.enc`) masih tercantum di daftar
  dashboard dan `!backup list` dengan tanda `[PLAINTEXT!]` /
  `encrypted: false`, tapi **tidak bisa diunduh** via dashboard (HTTP 410)
  dan **tidak bisa dikirim** via Discord.
- Bila isinya masih dibutuhkan, ambil langsung dari filesystem server
  (`backups/`), ekstrak dengan `tar -xzf` / `unzip` biasa, lalu buat
  backup terenkripsi baru dan **hapus file plaintext-nya**.

## ⚠️ Peringatan: backup plaintext yang mungkin sudah terkirim di masa lalu

Enkripsi ke depan **tidak menghapus risiko** backup plaintext yang mungkin
sudah terkirim via Discord (atau tersimpan di tempat lain) sebelum
perubahan ini. Bila ada satu saja backup plaintext yang pernah terkirim:

- **Rotasi SEMUA secret** di `.env` (token Discord, `APP_PASS`,
  `WORKER_SECRET`, `AI_API`, `LAVALINK_PASSWORD`, `HF_TOKEN`, `WEBHOOK`,
  dan semua yang tercantum di `.env`) — backup lama yang sudah terkirim
  tidak bisa ditarik kembali, dan URL attachment Discord dapat diakses
  siapa pun yang memegang link.
- Hapus file backup plaintext dari `backups/` dan dari channel Discord
  (hapus pesan attachment-nya).

Status rotasi ini adalah **pertanyaan terbuka untuk operator** — belum
terkonfirmasi apakah backup plaintext pernah terkirim via Discord.

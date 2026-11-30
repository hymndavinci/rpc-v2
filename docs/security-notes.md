# Catatan Keamanan Hymn+

Dokumen ini mencatat keputusan + persyaratan keamanan backend Hymn+
(perubahan 2026-11-13, Area 1). Untuk backup terenkripsi, lihat
[backup-encryption.md](./backup-encryption.md).

## 1. Versi Node produksi — Node2Shell (CVE-2026-111497)

**Wajib: Node >= 22.23.4** (atau 24.22.1 / 26.12.1). Node 20 EOL dan
**tidak mendapat perbaikan** untuk CVE ini.

- CVE-2026-111497: RCE out-of-bounds write di decoder Brotli bawaan Node
  (CVSS 4.0: 9.2; CISA KEV 27 Okt 2026, dieksploitasi aktif).
- Dashboard memasang body-parser sebelum auth guard, dan body-parser
  meng-inflate `Content-Encoding: br` secara default — satu POST ke
  `/api/login` dengan body Brotli malformasi mencapai decoder tanpa login.
- `package.json` sudah mem-pin `engines: { node: ">=22.23.4" }`.
- Mitigasi kode yang sudah diterapkan (`dashboard/index.js`):
  `express.json({ inflate: false })` +
  `urlencoded({ extended: true, inflate: false })`. **Ini hanya menutup
  jalur body-parser**, bukan jalur worker-fetch (axios/undici men-decompress
  respons Brotli dari URL arbitrary). Mitigasi ini BUKAN pengganti upgrade
  runtime — cek `node -v` di server Pterodactyl dan upgrade bila belum
  di-patch.

## 2. Binding host (HOST)

- Dashboard bind ke `HOST` (env, default `0.0.0.0`) — default dipertahankan
  agar setup Pterodactyl tidak rusak.
- **Rekomendasi:** bila dashboard hanya diakses lewat cloudflared/tunnel,
  set `HOST=127.0.0.1` di `.env` supaya port tidak terekspos langsung di
  jaringan container. Port yang terekspos langsung membuat spoof
  `X-Forwarded-For` terhadap rate limit login praktis dieksploitasi.

## 3. CSRF (double-submit cookie)

- Cookie `csrf-token` (bisa dibaca JS — `httpOnly: false`, disengaja),
  header `x-csrf-token`, token per sesi dari `crypto.randomBytes`.
- Berlaku untuk semua POST/PUT/PATCH/DELETE dashboard, kecuali:
  - `POST /api/login` (menghindari ayam-telur; risiko login CSRF rendah
    untuk dashboard satu operator),
  - `/worker-api/*` (auth via header `x-worker-key`, bukan cookie).
- Token di-rotate saat login, dihapus saat logout.
- Implementasi: `dashboard/middleware/csrf.js`; frontend mengirim header
  dari `web/src/api/client.ts`. Kontrak ini sudah disepakati dengan worker
  frontend — jangan ubah nama cookie/header sepihak.

## 4. Logout

- `GET /logout` **dihapus** — logout adalah aksi state-changing dan tidak
  boleh jadi GET (rentan CSRF via `<img>`/link).
- Gunakan `POST /api/logout` (satu sesi) atau `POST /api/logout-all`
  (mencabut SEMUA sesi — untuk dipakai bila sesi dicurigai bocor).
  Frontend sudah memakai `POST /api/logout`.

## 5. Sesi (sliding expiry)

- Sesi memakai sliding expiry berbasis `lastSeenAt`:
  - idle timeout 24 jam (env `SESSION_IDLE_TIMEOUT_MS`),
  - batas absolut 7 hari sejak dibuat (env `SESSION_MAX_AGE_MS`) —
    dicabut paksa walau masih aktif.
- Cookie `auth_token` di-refresh (rolling) pada tiap request terautentikasi
  supaya sliding expiry tidak dipatahkan cookie yang kedaluwarsa.
- Sesi kedaluwarsa dihapus fail-closed saat dicek maupun oleh
  `sessionCleaner` per jam. Map `failedLoginAttempts` dibersihkan oleh
  cleaner yang sama (entri yang blokirnya sudah lewat dihapus; jendela
  3-strikes efektif menjadi ~1 jam).

## 6. Header keamanan (helmet + CSP)

- `helmet` dipasang (`dashboard/index.js`, fungsi `mountSecurityHeaders`).
- CSP: `default-src 'self'`, `img-src` mengizinkan CDN Discord
  (`cdn.discordapp.com`, `media.discordapp.net`) untuk avatar,
  `style-src 'self' 'unsafe-inline'`, `object-src 'none'`.
- `upgrade-insecure-requests` sengaja TIDAK dipakai (dashboard bisa
  diakses via `http://localhost`), COEP dimatikan, CORP `same-site`
  (agar `/uploads` tetap bisa di-fetch lintas subdomain tunnel).

## 7. Pesan error generik

- Error 5xx ke klien selalu generik (`Internal server error`); detail
  lengkap (termasuk stack) hanya ke log server. Berlaku di error handler
  `dashboard/index.js` dan `dashboard/utils/asyncRoute.js` (`sendError`).
- Error 4xx tetap memakai pesannya (validasi klien, aman ditampilkan).

## 8. Health check

- `GET /api/health` → `{ "status": "ok" }`, tanpa auth, tanpa kerja berat
  (tanpa `dirSizeBytes`). Untuk monitor eksternal seperti UptimeRobot.

## 9. Port

- Default PORT disatukan ke **2105** via `utils/config.js`
  (`dashboard/index.js`, `utils/workerClient.js`,
  `worker/src/config.js`). **Perubahan perilaku:** dashboard yang
  sebelumnya default ke 3000 bila `PORT` tidak diset kini default ke 2105.
  Di produksi `PORT` umumnya sudah diset di `.env`, jadi tidak ada
  perubahan; tanpa `PORT`, sesuaikan URL akses / konfigurasi tunnel.

## 10. Secret fail-closed

- `WORKER_SECRET` kosong → `worker/src/config.js` dan
  `utils/workerClient.js` melempar error saat startup (tidak ada fallback
  default). Deployment yang lupa set env gagal start dengan pesan jelas —
  itu yang diinginkan.

## 11. Kompresi

- Middleware `compression` aktif untuk respons dashboard (gzip).

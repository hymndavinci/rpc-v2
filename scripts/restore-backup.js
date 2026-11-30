#!/usr/bin/env node
/**
 * scripts/restore-backup.js — ekstrak backup Hymn+ (.tar.gz / .zip, serta legacy .enc).
 *
 * Cara pakai:
 *   node scripts/restore-backup.js <file> [dest-dir] [--list]
 *
 *   <file>       backup .tar.gz / .zip (atau legacy .tar.gz.enc / .zip.enc)
 *   [dest-dir]   direktori tujuan ekstrak. Default: ./hymnplus-restore-<stamp>
 *                (direktori BARU — tidak pernah menimpa project yang sedang
 *                berjalan; pindahkan file secara manual setelah ditinjau).
 *   --list       hanya tampilkan isi arsip, tanpa mengekstrak.
 *
 * Backup baru tidak terenkripsi dan langsung diekstrak tanpa passphrase.
 * Untuk file legacy `.enc`, passphrase diminta lewat prompt tersembunyi
 * (atau env var HYMNPLUS_BACKUP_PASSPHRASE).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');
const { spawn } = require('child_process');
const { decryptFile } = require('../commands/backup');

const REPO_ROOT = path.resolve(__dirname, '..');

function usage(exitCode = 0) {
    console.log([
        'restore-backup.js — ekstrak backup Hymn+ (.tar.gz / .zip / legacy .enc)',
        '',
        'Cara pakai:',
        '  node scripts/restore-backup.js <file> [dest-dir] [--list] [--force]',
        '',
        '  <file>      backup .tar.gz, .zip, atau legacy .tar.gz.enc / .zip.enc',
        '  [dest-dir]  default: ./hymnplus-restore-<stamp> (direktori baru)',
        '  --list      hanya tampilkan isi arsip, tanpa mengekstrak',
        '  --force     izinkan ekstrak ke repo root atau direktori yang sudah punya .env',
        '',
        'Untuk file legacy .enc, passphrase diminta lewat prompt atau env var:',
        "  HYMNPLUS_BACKUP_PASSPHRASE='...' node scripts/restore-backup.js <file.enc>",
    ].join('\n'));
    process.exit(exitCode);
}

function makeStamp() {
    const d = new Date();
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function samePath(a, b) {
    const ra = path.resolve(a);
    const rb = path.resolve(b);
    return process.platform === 'win32'
        ? ra.toLowerCase() === rb.toLowerCase()
        : ra === rb;
}

// Baca passphrase tanpa echo (mode raw). Fallback ke readline biasa bila
// stdin bukan TTY (mis. passphrase di-pipe).
function readPassphrase(prompt) {
    if (!process.stdin.isTTY) {
        const rl = readline.createInterface({ input: process.stdin, terminal: false });
        return new Promise((resolve) => {
            let settled = false;
            const finish = (val) => {
                if (settled) return;
                settled = true;
                rl.close();
                resolve(val);
            };
            process.stdout.write(prompt);
            rl.once('line', (line) => finish(line.trim()));
            rl.once('close', () => finish(''));
        });
    }
    return new Promise((resolve) => {
        process.stdout.write(prompt);
        const stdin = process.stdin;
        stdin.setRawMode(true);
        stdin.resume();
        let value = '';
        const onData = (chunk) => {
            const ch = chunk.toString('utf8');
            for (const c of ch) {
                if (c === '\r' || c === '\n') {
                    stdin.setRawMode(false);
                    stdin.pause();
                    stdin.removeListener('data', onData);
                    process.stdout.write('\n');
                    return resolve(value);
                }
                if (c === '\u0003') { // Ctrl+C
                    process.stdout.write('\n');
                    process.exit(130);
                }
                if (c === '\u007f' || c === '\b') { // Backspace
                    value = value.slice(0, -1);
                    continue;
                }
                value += c;
            }
        };
        stdin.on('data', onData);
    });
}

function runCommand(cmd, args, cwd, extraEnv = null) {
    return new Promise((resolve, reject) => {
        const env = extraEnv ? { ...process.env, ...extraEnv } : process.env;
        const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (c) => { stdout += c.toString(); });
        child.stderr.on('data', (c) => { stderr += c.toString(); });
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) return resolve(stdout);
            reject(new Error(`${cmd} exit ${code}: ${(stderr || stdout).trim().slice(0, 500)}`));
        });
    });
}

function splitLines(text) {
    return String(text || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
}

function parseUnzipListOutput(stdout) {
    // Parse `unzip -l` table rows: Length  Date  Time  Name
    const lines = String(stdout || '').split(/\r?\n/);
    const entries = [];
    let inBody = false;
    for (const line of lines) {
        if (/^\s*-+\s+-+/.test(line)) {
            if (!inBody) { inBody = true; continue; }
            break;
        }
        if (!inBody) continue;
        const m = line.match(/^\s*\d+\s+\S+\s+\S+\s+(.+)$/);
        if (m && m[1]) entries.push(m[1].trim());
    }
    return entries;
}

async function listZipWithPowerShell(archivePath) {
    const psCmd = "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead($env:HYMN_ZIP_SRC); try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }";
    const out = await runCommand(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        undefined,
        { HYMN_ZIP_SRC: archivePath }
    );
    return splitLines(out);
}

async function extractZipWithPowerShell(archivePath, destDir) {
    const psCmd = 'Expand-Archive -LiteralPath $env:HYMN_ZIP_SRC -DestinationPath $env:HYMN_ZIP_DEST -Force';
    await runCommand(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        undefined,
        { HYMN_ZIP_SRC: archivePath, HYMN_ZIP_DEST: destDir }
    );
}

async function listArchiveEntries(archivePath, isZip) {
    if (!isZip) {
        const out = await runCommand('tar', ['-tzf', archivePath]);
        return splitLines(out);
    }

    if (process.platform === 'win32') {
        try {
            const out = await runCommand('tar', ['-tf', archivePath]);
            return splitLines(out);
        } catch {
            return listZipWithPowerShell(archivePath);
        }
    }

    try {
        const out = await runCommand('unzip', ['-Z1', archivePath]);
        return splitLines(out);
    } catch (err) {
        if (err && err.code === 'ENOENT') {
            const out = await runCommand('tar', ['-tf', archivePath]);
            return splitLines(out);
        }
        // Fallback when unzip doesn't support -Z1 (e.g. minimal/BusyBox unzip)
        try {
            const out = await runCommand('tar', ['-tf', archivePath]);
            return splitLines(out);
        } catch {
            const out = await runCommand('unzip', ['-l', archivePath]);
            return parseUnzipListOutput(out);
        }
    }
}

function validateArchiveEntries(entries) {
    const unsafe = [];
    for (const raw of entries) {
        const entry = String(raw || '').trim();
        if (!entry) continue;
        const normalized = entry.replace(/\\/g, '/');
        const hasDrive = /^[A-Za-z]:/.test(entry);
        const isAbsolute = normalized.startsWith('/') || path.isAbsolute(entry);
        const hasTraversal = normalized.split('/').includes('..');
        if (hasDrive || isAbsolute || hasTraversal) {
            unsafe.push(entry);
        }
    }
    if (unsafe.length > 0) {
        throw new Error(
            `Arsip ditolak: terdeteksi ${unsafe.length} entri path tidak aman (contoh: ${unsafe.slice(0, 3).join(', ')})`
        );
    }
}

async function extractZipArchive(archivePath, destDir) {
    if (process.platform === 'win32') {
        try {
            await runCommand('tar', ['-xf', archivePath, '-C', destDir]);
            return;
        } catch {
            await extractZipWithPowerShell(archivePath, destDir);
            return;
        }
    }

    try {
        await runCommand('unzip', ['-o', '-q', archivePath, '-d', destDir]);
    } catch (err) {
        if (err && err.code === 'ENOENT') {
            await runCommand('tar', ['-xf', archivePath, '-C', destDir]);
            return;
        }
        throw err;
    }
}

async function main() {
    const rawArgs = process.argv.slice(2);
    if (rawArgs.includes('--help') || rawArgs.includes('-h') || rawArgs.length === 0) usage(0);

    const listOnly = rawArgs.includes('--list');
    const force = rawArgs.includes('--force');
    const positional = rawArgs.filter((a) => !a.startsWith('--'));
    const inputPath = positional[0];
    if (!inputPath) usage(1);

    const absInput = path.resolve(inputPath);
    if (!fs.existsSync(absInput)) {
        console.error(`File tidak ditemukan: ${inputPath}`);
        process.exit(1);
    }

    const isEncrypted = /\.enc$/i.test(absInput);
    const isZip = /\.zip(\.enc)?$/i.test(absInput);
    const isTar = /\.tar\.gz(\.enc)?$/i.test(absInput);
    if (!isZip && !isTar) {
        console.error('Nama file harus berakhiran .tar.gz, .zip, .tar.gz.enc, atau .zip.enc');
        process.exit(1);
    }

    const destDir = positional[1]
        ? path.resolve(positional[1])
        : path.join(process.cwd(), `hymnplus-restore-${makeStamp()}`);

    if (!listOnly && !force) {
        if (samePath(destDir, REPO_ROOT)) {
            console.error(`Menolak ekstrak langsung ke repo root (${REPO_ROOT}). Pilih direktori baru atau tambahkan --force.`);
            process.exit(1);
        }
        if (fs.existsSync(path.join(destDir, '.env'))) {
            console.error(`Menolak ekstrak ke ${destDir} karena sudah berisi file .env. Pilih direktori baru atau tambahkan --force.`);
            process.exit(1);
        }
    }

    const ext = isZip ? 'zip' : 'tar.gz';
    let tmpPlain = null;
    let archivePath = absInput;

    try {
        if (isEncrypted) {
            const passphrase = process.env.HYMNPLUS_BACKUP_PASSPHRASE
                || await readPassphrase('Passphrase backup (.enc): ');
            if (!passphrase) {
                console.error('Passphrase kosong — dibatalkan.');
                process.exitCode = 1;
                return;
            }
            tmpPlain = path.join(os.tmpdir(), `hymnplus-restore-${process.pid}-${Date.now()}.${ext}`);
            console.log(`Dekripsi ${path.basename(absInput)} ...`);
            await decryptFile(absInput, tmpPlain, passphrase);
            console.log('Dekripsi OK (auth tag GCM valid).');
            archivePath = tmpPlain;
        }

        const entries = await listArchiveEntries(archivePath, isZip);

        if (listOnly) {
            console.log(entries.join('\n'));
            return;
        }

        validateArchiveEntries(entries);

        fs.mkdirSync(destDir, { recursive: true });
        if (isZip) {
            try {
                await extractZipArchive(archivePath, destDir);
            } catch (err) {
                if (isEncrypted && tmpPlain) {
                    const fallback = path.join(destDir, path.basename(absInput).replace(/\.enc$/i, ''));
                    fs.copyFileSync(tmpPlain, fallback);
                    console.log(`PERHATIAN: ekstraksi zip gagal (${err.message}).`);
                    console.log(`Arsip hasil dekripsi disimpan di: ${fallback}`);
                    console.log('Ekstrak manual dengan tar/unzip/7-Zip.');
                    return;
                }
                throw err;
            }
        } else {
            await runCommand('tar', ['-xzf', archivePath, '-C', destDir]);
        }

        console.log(`\nRestore selesai -> ${destDir}`);
        console.log('Langkah berikut (manual, dengan sengaja tidak otomatis):');
        console.log('  1. Tinjau isi direktori di atas — JANGAN langsung menimpa project aktif.');
        console.log('  2. Salin file yang dibutuhkan ke project, lalu restart bot (node boot.js).');
    } catch (err) {
        console.error(`\nGAGAL: ${err.message}`);
        process.exitCode = 1;
    } finally {
        try { if (tmpPlain && fs.existsSync(tmpPlain)) fs.unlinkSync(tmpPlain); } catch (_) {}
    }
}

main();

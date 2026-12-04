#!/usr/bin/env node
/**
 * scripts/restore-backup.js — ekstrak backup bunnyjellycat (.tar.gz / .zip).
 *
 * Cara pakai:
 *   node scripts/restore-backup.js <file> [dest-dir] [--list] [--force]
 *
 *   <file>       backup .tar.gz atau .zip
 *   [dest-dir]   direktori tujuan ekstrak. Default: ./bunnyjellycat-restore-<stamp>
 *                (direktori BARU — tidak pernah menimpa project yang sedang
 *                berjalan; pindahkan file secara manual setelah ditinjau).
 *   --list       hanya tampilkan isi arsip, tanpa mengekstrak.
 *   --force      izinkan ekstrak ke repo root atau direktori yang sudah punya .env.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..');

const FORBIDDEN_UNIX_MODES = new Set([
    0o120000, // symlink
    0o010000, // FIFO
    0o020000, // char device
    0o060000, // block device
    0o140000, // socket
]);

function usage(exitCode = 0) {
    console.log([
        'restore-backup.js — ekstrak backup bunnyjellycat (.tar.gz / .zip)',
        '',
        'Cara pakai:',
        '  node scripts/restore-backup.js <file> [dest-dir] [--list] [--force]',
        '',
        '  <file>      backup .tar.gz atau .zip',
        '  [dest-dir]  default: ./bunnyjellycat-restore-<stamp> (direktori baru)',
        '  --list      hanya tampilkan isi arsip, tanpa mengekstrak',
        '  --force     izinkan ekstrak ke repo root atau direktori yang sudah punya .env',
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
    const psCmd = "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead($env:BJC_ZIP_SRC); try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }";
    const out = await runCommand(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        undefined,
        { BJC_ZIP_SRC: archivePath }
    );
    return splitLines(out);
}

async function extractZipWithPowerShell(archivePath, destDir) {
    const psCmd = 'Expand-Archive -LiteralPath $env:BJC_ZIP_SRC -DestinationPath $env:BJC_ZIP_DEST -Force';
    await runCommand(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        undefined,
        { BJC_ZIP_SRC: archivePath, BJC_ZIP_DEST: destDir }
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

function validateTarVerboseOutput(stdout) {
    const forbidden = [];
    for (const line of splitLines(stdout)) {
        // tar -tvzf entry type char:
        //   '-' regular file, 'd' directory
        //   'l' symlink, 'h' hardlink, 'b' block dev, 'c' char dev, 'p' FIFO
        if (/^[lhbcp]/.test(line)) {
            forbidden.push(line);
        }
    }
    if (forbidden.length > 0) {
        throw new Error(
            `Arsip tar ditolak: terdeteksi ${forbidden.length} entri berbahaya (symlink/hardlink/device/FIFO), contoh: ${forbidden.slice(0, 3).join('; ')}`
        );
    }
}

function inspectZipCentralDirectory(archivePath) {
    const fd = fs.openSync(archivePath, 'r');
    try {
        const stat = fs.fstatSync(fd);
        if (stat.size < 22) return;

        const tailLen = Math.min(stat.size, 65557);
        const tail = Buffer.alloc(tailLen);
        fs.readSync(fd, tail, 0, tailLen, stat.size - tailLen);

        let eocdPos = -1;
        for (let i = tailLen - 22; i >= 0; i--) {
            if (tail.readUInt32LE(i) === 0x06054b50) {
                const commentLen = tail.readUInt16LE(i + 20);
                if (i + 22 + commentLen === tailLen) {
                    eocdPos = i;
                    break;
                }
            }
        }
        if (eocdPos < 0) return;

        const cdSize = tail.readUInt32LE(eocdPos + 12);
        const cdOffset = tail.readUInt32LE(eocdPos + 16);
        // Skip ZIP64 sentinel values; CLI inspection still covers them.
        if (cdSize === 0xffffffff || cdOffset === 0xffffffff) return;
        if (cdSize === 0 || cdSize > 64 * 1024 * 1024 || cdOffset + cdSize > stat.size) return;

        const cd = Buffer.alloc(cdSize);
        fs.readSync(fd, cd, 0, cdSize, cdOffset);

        const forbidden = [];
        let pos = 0;
        while (pos + 46 <= cd.length) {
            if (cd.readUInt32LE(pos) !== 0x02014b50) break;
            const versionMadeBy = cd.readUInt16LE(pos + 4);
            const hostOs = versionMadeBy >> 8;
            const nameLen = cd.readUInt16LE(pos + 28);
            const extraLen = cd.readUInt16LE(pos + 30);
            const commentLen = cd.readUInt16LE(pos + 32);
            const externalAttr = cd.readUInt32LE(pos + 38);
            const name = cd.toString('utf8', pos + 46, Math.min(cd.length, pos + 46 + nameLen));

            const unixType = (externalAttr >>> 16) & 0o170000;
            if ((hostOs === 3 || unixType !== 0) && FORBIDDEN_UNIX_MODES.has(unixType)) {
                forbidden.push(name);
            }
            pos += 46 + nameLen + extraLen + commentLen;
        }

        if (forbidden.length > 0) {
            throw new Error(
                `Arsip zip ditolak: terdeteksi ${forbidden.length} entri berbahaya (symlink/device/FIFO), contoh: ${forbidden.slice(0, 3).join(', ')}`
            );
        }
    } finally {
        fs.closeSync(fd);
    }
}

async function validateArchiveTypes(archivePath, isZip) {
    if (!isZip) {
        const verbose = await runCommand('tar', ['-tvzf', archivePath]);
        validateTarVerboseOutput(verbose);
        return;
    }

    // 1. Inspect ZIP Central Directory external attributes directly (cross-platform)
    inspectZipCentralDirectory(archivePath);

    // 2. Also inspect via `unzip -Z` (or `tar -tvf` fallback) when available
    let verbose = null;
    if (process.platform !== 'win32') {
        try {
            verbose = await runCommand('unzip', ['-Z', archivePath]);
        } catch {
            try {
                verbose = await runCommand('tar', ['-tvf', archivePath]);
            } catch {
                verbose = null;
            }
        }
    } else {
        try {
            verbose = await runCommand('tar', ['-tvf', archivePath]);
        } catch {
            verbose = null;
        }
    }

    if (verbose) {
        const forbidden = [];
        for (const line of splitLines(verbose)) {
            if (/^[lhbcp][-rwxsStT]{6,9}\s/.test(line)) {
                forbidden.push(line);
            }
        }
        if (forbidden.length > 0) {
            throw new Error(
                `Arsip zip ditolak: terdeteksi ${forbidden.length} entri berbahaya (symlink/hardlink/device/FIFO), contoh: ${forbidden.slice(0, 3).join('; ')}`
            );
        }
    }
}

function validateArchiveEntries(entries, destDir) {
    const resolvedDest = destDir ? path.resolve(destDir) : null;
    const destPrefix = resolvedDest
        ? (resolvedDest.endsWith(path.sep) ? resolvedDest : resolvedDest + path.sep)
        : null;

    const unsafe = [];
    for (const raw of entries) {
        const entry = String(raw || '').trim();
        if (!entry) continue;
        const normalized = entry.replace(/\\/g, '/');
        const hasNull = entry.includes('\0');
        const hasDrive = /^[A-Za-z]:/.test(entry);
        const isAbsolute = normalized.startsWith('/') || path.isAbsolute(entry);
        const hasTraversal = normalized.split('/').includes('..');
        let escapesDest = false;
        if (resolvedDest && !hasNull && !hasDrive && !isAbsolute) {
            const target = path.resolve(resolvedDest, normalized);
            escapesDest = target !== resolvedDest && !target.startsWith(destPrefix);
        }
        if (hasNull || hasDrive || isAbsolute || hasTraversal || escapesDest) {
            unsafe.push(entry);
        }
    }
    if (unsafe.length > 0) {
        throw new Error(
            `Arsip ditolak: terdeteksi ${unsafe.length} entri path tidak aman (contoh: ${unsafe.slice(0, 3).join(', ')})`
        );
    }
}

function verifyExtractedTree(destDir) {
    const realDest = fs.realpathSync(destDir);
    const realPrefix = realDest.endsWith(path.sep) ? realDest : realDest + path.sep;

    function walk(dir) {
        for (const entry of fs.readdirSync(dir)) {
            const fullPath = path.join(dir, entry);
            const stat = fs.lstatSync(fullPath);
            if (
                stat.isSymbolicLink() ||
                stat.isFIFO() ||
                stat.isCharacterDevice() ||
                stat.isBlockDevice() ||
                stat.isSocket()
            ) {
                try { fs.unlinkSync(fullPath); } catch (_) {}
                throw new Error(`Ekstraksi ditolak: entri non-reguler (symlink/device/FIFO) terdeteksi di ${fullPath}`);
            }
            const realPath = fs.realpathSync(fullPath);
            if (realPath !== realDest && !realPath.startsWith(realPrefix)) {
                throw new Error(`Ekstraksi ditolak: path keluar dari direktori tujuan (${fullPath})`);
            }
            if (stat.isDirectory()) {
                walk(fullPath);
            }
        }
    }

    walk(realDest);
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

    const isZip = /\.zip$/i.test(absInput);
    const isTar = /\.tar\.gz$/i.test(absInput);
    if (!isZip && !isTar) {
        console.error('Nama file harus berakhiran .tar.gz atau .zip');
        process.exit(1);
    }

    const destDir = positional[1]
        ? path.resolve(positional[1])
        : path.join(process.cwd(), `bunnyjellycat-restore-${makeStamp()}`);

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

    try {
        const entries = await listArchiveEntries(absInput, isZip);

        if (listOnly) {
            console.log(entries.join('\n'));
            return;
        }

        await validateArchiveTypes(absInput, isZip);
        validateArchiveEntries(entries, destDir);

        fs.mkdirSync(destDir, { recursive: true });
        if (isZip) {
            await extractZipArchive(absInput, destDir);
        } else {
            await runCommand('tar', ['-xzf', absInput, '-C', destDir]);
        }

        verifyExtractedTree(destDir);

        console.log(`\nRestore selesai -> ${destDir}`);
        console.log('Langkah berikut (manual, dengan sengaja tidak otomatis):');
        console.log('  1. Tinjau isi direktori di atas — JANGAN langsung menimpa project aktif.');
        console.log('  2. Salin file yang dibutuhkan ke project, lalu restart bot (node boot.js).');
    } catch (err) {
        console.error(`\nGAGAL: ${err.message}`);
        process.exitCode = 1;
    }
}

main();

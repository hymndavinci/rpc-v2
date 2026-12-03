const { signFileUrl } = require('../fileAuth');

// Allowlist format output (item #5). Nilai format dari payload user SEBELUM
// ini diinterpolasi mentah ke nama file (`${job.id}.${format}`) — format
// `../../../../x` membuat ffmpeg menulis ke luar OUTPUT_DIR.
// Daftar ini mencakup semua format yang dipakai command + dashboard:
//   !mp3 [mp3|opus|m4a|wav]
//   !mp4 [mp4|webm|mkv]
//   !convert <format bebas> -> dibatasi ke container yang dikenali ffmpeg
const AUDIO_FORMATS = new Set(['aac', 'alac', 'flac', 'm4a', 'mp3', 'opus', 'vorbis', 'wav']);
const VIDEO_FORMATS = new Set(['avi', 'flv', 'm4v', 'mkv', 'mov', 'mp4', 'ogg', 'webm']);
const CONVERT_FORMATS = new Set(['3gp', 'aac', 'aiff', 'avi', 'flac', 'gif', 'm4a', 'm4v', 'mkv', 'mov', 'mp3', 'mp4', 'oga', 'ogg', 'ogv', 'opus', 'wav', 'webm', 'wma']);

function assertFormat(value, allowed, label) {
    const fmt = String(value ?? '').trim().toLowerCase();
    if (!allowed.has(fmt)) {
        throw new Error(`Format ${label} tidak didukung: ${String(value ?? '(kosong)').slice(0, 40)} (didukung: ${[...allowed].sort().join(', ')})`);
    }
    return fmt;
}

// Koersi numerik + clamp. Nilai non-numerik/NaN -> fallback (bukan NaN yang
// lolos ke argumen ffmpeg sebagai string 'NaN').
function clampInt(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.trunc(n)));
}

function clampNum(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

// Bitrate ffmpeg (-b:v/-b:a): terima '192k' atau angka mentah (bit/s).
// Kembalikan bentuk '<n>k' yang sudah di-clamp, atau null bila tidak diisi.
function assertBitrate(value, label) {
    if (value == null || value === '') return null;
    const s = String(value).trim().toLowerCase();
    let kbps;
    if (/^\d+(\.\d+)?k$/.test(s)) kbps = parseFloat(s);
    else if (/^\d+(\.\d+)?m$/.test(s)) kbps = parseFloat(s) * 1000;
    else if (/^\d+$/.test(s)) kbps = Number(s) / 1000;
    else throw new Error(`${label} tidak valid: ${String(value).slice(0, 40)} (pakai format '192k')`);
    if (!Number.isFinite(kbps) || kbps <= 0 || kbps > 50000) throw new Error(`${label} di luar batas (1k-50000k): ${String(value).slice(0, 40)}`);
    return `${Math.round(kbps)}k`;
}

// Ekstensi file dari URL input: hanya [a-z0-9] pendek, selain itu 'tmp'.
// (tempFile() tidak menyanitasi ekstensi — 'a/b' akan lolos ke path.)
function safeExtFromUrl(url) {
    const raw = String(url || '').split('?')[0].split('.').pop().toLowerCase();
    return /^[a-z0-9]{1,10}$/.test(raw || '') ? raw : 'tmp';
}

module.exports = (ctx) => {
    const { fs, path, os, cfg, store, assertPublicHttpUrl, fileUrl, fileSizeMb, tempFile, isYouTubeUrl, youtubeMetadata, youtubeAudioDownload, youtubeVideoDownload, runCommand, downloadToFile } = ctx;

    // URL file bertanda tangan (item #11): /worker-api/files kini butuh auth,
    // jadi semua fileUrl yang dikembalikan job harus membawa ?exp=&sig= agar
    // bot (downloadBuffer tanpa header) dan link Discord tetap bisa membukanya.
    const signedFileUrl = (fileName) => signFileUrl(fileUrl(fileName));

    function buildAudioConvertArgs(inputPath, outputPath, format) {
        const fmt = String(format || 'mp3').toLowerCase();
        const ffmpegArgs = ['-y', '-i', inputPath, '-vn'];
        if (fmt === 'wav') {
            ffmpegArgs.push('-c:a', 'pcm_s16le');
        } else if (fmt === 'flac') {
            ffmpegArgs.push('-c:a', 'flac');
        } else if (fmt === 'alac') {
            ffmpegArgs.push('-c:a', 'alac');
        } else if (fmt === 'mp3') {
            ffmpegArgs.push('-c:a', 'libmp3lame', '-b:a', '192k');
        } else if (fmt === 'm4a' || fmt === 'aac') {
            ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k');
        } else if (fmt === 'opus') {
            ffmpegArgs.push('-c:a', 'libopus', '-b:a', '160k');
        } else if (fmt === 'ogg' || fmt === 'vorbis') {
            ffmpegArgs.push('-c:a', 'libvorbis', '-b:a', '192k');
        } else {
            ffmpegArgs.push('-b:a', '192k');
        }
        ffmpegArgs.push(outputPath);
        return ffmpegArgs;
    }

    function safeRemoveFile(filePath) {
        if (!filePath) return;
        try {
            fs.rmSync(filePath, { force: true, maxRetries: 3, retryDelay: 200 });
        } catch {}
    }

    function cleanupJobTempFiles(jobId, keepFileName = null) {
        try {
            const prefix = `${jobId}_`;
            for (const f of fs.readdirSync(cfg.OUTPUT_DIR)) {
                if (!f.startsWith(prefix)) continue;
                if (keepFileName && f === keepFileName) continue;
                safeRemoveFile(path.join(cfg.OUTPUT_DIR, f));
            }
        } catch {}
    }

    function cleanupJobPartialFiles(jobId, keepFileName = null) {
        try {
            const prefixUnderscore = `${jobId}_`;
            const prefixDot = `${jobId}.`;
            for (const f of fs.readdirSync(cfg.OUTPUT_DIR)) {
                if (!f.startsWith(prefixUnderscore) && !f.startsWith(prefixDot)) continue;
                if (keepFileName && f === keepFileName) continue;
                safeRemoveFile(path.join(cfg.OUTPUT_DIR, f));
            }
        } catch {}
    }

async function youtubeThumbnail(job, url, outputPath) {
    const meta = await youtubeMetadata(url);
    if (!meta.thumbnail) throw new Error('Thumbnail YouTube tidak ditemukan');
    await downloadToFile(meta.thumbnail, outputPath, 60_000, job.signal);
}

async function handleAudio(job) {
    const { url, audioFormat = 'mp3' } = job.payload;
    const safeFormat = assertFormat(audioFormat, AUDIO_FORMATS, 'audio');
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let tmpInput = null;
    let succeeded = false;
    try {
        if (isYouTubeUrl(safeUrl)) {
            await youtubeAudioDownload(job, safeUrl, outputPath, safeFormat);
        } else {
            tmpInput = tempFile(safeExtFromUrl(safeUrl));
            store.addLog(job.id, 'Downloading media source...');
            await downloadToFile(safeUrl, tmpInput, 120_000, job.signal);
            store.addLog(job.id, `Converting audio to ${safeFormat}...`);
            await runCommand(job.id, 'ffmpeg', buildAudioConvertArgs(tmpInput, outputPath, safeFormat), os.tmpdir());
        }
        if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    } finally {
        safeRemoveFile(tmpInput);
        if (!succeeded) {
            safeRemoveFile(outputPath);
            cleanupJobPartialFiles(job.id);
        }
    }
}

async function handleVideo(job) {
    const { url, format = 'mp4' } = job.payload;
    const safeFormat = assertFormat(format, VIDEO_FORMATS, 'video');
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let tmpInput = null;
    let succeeded = false;
    try {
        if (isYouTubeUrl(safeUrl)) {
            if (safeFormat === 'mp4') {
                await youtubeVideoDownload(job, safeUrl, outputPath);
            } else {
                tmpInput = tempFile('mp4');
                await youtubeVideoDownload(job, safeUrl, tmpInput);
                store.addLog(job.id, `Converting video to ${safeFormat}...`);
                await runCommand(job.id, 'ffmpeg', ['-y', '-i', tmpInput, outputPath], os.tmpdir());
            }
        } else {
            const inputExt = safeExtFromUrl(safeUrl);
            tmpInput = tempFile(inputExt);
            store.addLog(job.id, 'Downloading direct video URL...');
            await downloadToFile(safeUrl, tmpInput, 120_000, job.signal);
            if (inputExt === safeFormat) {
                fs.copyFileSync(tmpInput, outputPath);
            } else {
                store.addLog(job.id, `Converting video to ${safeFormat}...`);
                await runCommand(job.id, 'ffmpeg', ['-y', '-i', tmpInput, outputPath], os.tmpdir());
            }
        }
        if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    } finally {
        safeRemoveFile(tmpInput);
        if (!succeeded) {
            safeRemoveFile(outputPath);
            cleanupJobPartialFiles(job.id);
        }
    }
}

async function handleMetadata(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    if (isYouTubeUrl(safeUrl)) {
        store.addLog(job.id, 'Fetching YouTube metadata via @distube/ytdl-core...');
        return youtubeMetadata(safeUrl);
    }
    throw new Error('Hanya URL YouTube yang didukung untuk metadata tanpa yt-dlp');
}

async function handleConvert(job) {
    const { inputUrl, outputFormat = 'mp3', videoBitrate = null, audioBitrate = '192k' } = job.payload;
    const safeFormat = assertFormat(outputFormat, CONVERT_FORMATS, 'output');
    const safeVideoBitrate = assertBitrate(videoBitrate, 'videoBitrate');
    const safeAudioBitrate = assertBitrate(audioBitrate, 'audioBitrate');
    const safeInputUrl = await assertPublicHttpUrl(inputUrl, 'inputUrl');
    const inputExt = safeExtFromUrl(safeInputUrl);
    const tmpInput = tempFile(inputExt);
    const fileName = `${job.id}.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let succeeded = false;
    try {
        store.addLog(job.id, 'Downloading input file...');
        await downloadToFile(safeInputUrl, tmpInput, 120_000, job.signal);
        store.addLog(job.id, `Converting to ${safeFormat}...`);
        const ffmpegArgs = ['-y', '-i', tmpInput];
        if (safeVideoBitrate) ffmpegArgs.push('-b:v', safeVideoBitrate);
        if (safeAudioBitrate) ffmpegArgs.push('-b:a', safeAudioBitrate);
        ffmpegArgs.push(outputPath);
        await runCommand(job.id, 'ffmpeg', ffmpegArgs, os.tmpdir());
        if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan setelah konversi');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath), outputFormat: safeFormat };
    } finally {
        safeRemoveFile(tmpInput);
        if (!succeeded) safeRemoveFile(outputPath);
    }
}

async function handleCompress(job) {
    const { url, crf = 28, maxHeight = 720, format = 'mp4' } = job.payload;
    // crf/maxHeight sebelumnya diinterpolasi mentah ke argumen ffmpeg
    // (maxHeight ke string filter -vf) — kini integer ter-clamp, jadi
    // interpolasi ke filter aman dari injeksi.
    const safeCrf = clampInt(crf, 0, 51, 28); // libx264: 0 (lossless) - 51
    const safeMaxHeight = clampInt(maxHeight, 144, 4320, 720);
    const safeFormat = assertFormat(format, VIDEO_FORMATS, 'video');
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const rawExt = isYouTubeUrl(safeUrl) ? 'mp4' : safeExtFromUrl(safeUrl);
    const rawPath = path.join(cfg.OUTPUT_DIR, `${job.id}_raw.${rawExt}`);
    const fileName = `${job.id}_compressed.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let succeeded = false;
    try {
        store.addLog(job.id, 'Downloading video...');
        if (isYouTubeUrl(safeUrl)) {
            await youtubeVideoDownload(job, safeUrl, rawPath);
        } else {
            await downloadToFile(safeUrl, rawPath, 120_000, job.signal);
        }
        if (!fs.existsSync(rawPath)) throw new Error('Download gagal');
        store.addLog(job.id, `Compressing (CRF ${safeCrf}, max ${safeMaxHeight}p)...`);
        const vf = `scale='min(iw,trunc(oh*a/2)*2)':'min(${safeMaxHeight},ih)'`;
        await runCommand(job.id, 'ffmpeg', ['-y','-i',rawPath,'-vf',vf,'-c:v','libx264','-crf',String(safeCrf),'-preset','fast','-c:a','aac','-b:a','128k','-movflags','+faststart',outputPath], os.tmpdir());
        if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan setelah compress');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath), crf: safeCrf, maxHeight: safeMaxHeight };
    } finally {
        cleanupJobTempFiles(job.id, succeeded ? fileName : null);
    }
}

async function handleThumbnail(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}_thumb.jpg`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let rawFile = null;
    let succeeded = false;
    try {
        store.addLog(job.id, 'Extracting thumbnail...');
        if (isYouTubeUrl(safeUrl)) {
            await youtubeThumbnail(job, safeUrl, outputPath);
            if (!fs.existsSync(outputPath)) throw new Error('Thumbnail tidak bisa diekstrak');
            succeeded = true;
            return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'ytdl-core' };
        }
        rawFile = tempFile(safeExtFromUrl(safeUrl));
        store.addLog(job.id, 'Downloading video for frame extraction via ffmpeg...');
        await downloadToFile(safeUrl, rawFile, 120_000, job.signal);
        if (!fs.existsSync(rawFile)) throw new Error('Gagal download untuk thumbnail');
        await runCommand(job.id, 'ffmpeg', ['-y','-i',rawFile,'-vframes','1','-q:v','2',outputPath], os.tmpdir());
        if (!fs.existsSync(outputPath)) throw new Error('Thumbnail tidak bisa diekstrak');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    } finally {
        safeRemoveFile(rawFile);
        cleanupJobTempFiles(job.id, succeeded ? fileName : null);
    }
}

async function handleYtplaylist() {
    throw new Error('Download playlist tidak tersedia karena dukungan yt-dlp telah dihapus.');
}

async function handleGifmaker(job) {
    const { url, startTime = '0', duration = 5, fps = 12, width = 480 } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const rawExt = isYouTubeUrl(safeUrl) ? 'mp4' : safeExtFromUrl(safeUrl);
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_gif_raw.${rawExt}`);
    const palettePng = path.join(cfg.OUTPUT_DIR, `${job.id}_palette.png`);
    const fileName = `${job.id}.gif`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    // Semua parameter numerik di-koersi + di-clamp sebelum masuk argumen
    // ffmpeg (filter -vf/-lavfi diinterpolasi sebagai string — nilai mentah
    // dari payload bisa menginjeksikan filter ffmpeg).
    const safeStart = clampNum(startTime, 0, 86400, 0);
    const maxDur = clampInt(duration, 1, 30, 5);
    const gifFps = clampInt(fps, 1, 24, 12);
    const gifWidth = clampInt(width, 16, 800, 480);
    let succeeded = false;
    try {
        store.addLog(job.id, 'Downloading video clip...');
        if (isYouTubeUrl(safeUrl)) {
            await youtubeVideoDownload(job, safeUrl, rawFile);
        } else {
            await downloadToFile(safeUrl, rawFile, 120_000, job.signal);
        }
        if (!fs.existsSync(rawFile)) throw new Error('Download gagal');
        store.addLog(job.id, 'Generating GIF...');
        await runCommand(job.id, 'ffmpeg', ['-y','-ss',String(safeStart),'-t',String(maxDur),'-i',rawFile,'-vf',`fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,palettegen`,palettePng], os.tmpdir());
        await runCommand(job.id, 'ffmpeg', ['-y','-ss',String(safeStart),'-t',String(maxDur),'-i',rawFile,'-i',palettePng,'-lavfi',`fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos [x]; [x][1:v] paletteuse`,outputPath], os.tmpdir());
        if (!fs.existsSync(outputPath)) throw new Error('GIF gagal dibuat');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath), startTime: safeStart, duration: maxDur, fps: gifFps, width: gifWidth };
    } finally {
        cleanupJobTempFiles(job.id);
        if (!succeeded) safeRemoveFile(outputPath);
    }
}

    return { handleAudio, handleVideo, handleMetadata, handleConvert, handleCompress, handleThumbnail, handleYtplaylist, handleGifmaker };
};

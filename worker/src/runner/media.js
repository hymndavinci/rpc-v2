const { signFileUrl } = require('../fileAuth');

// Allowlist format output (item #5). Nilai format dari payload user SEBELUM
// ini diinterpolasi mentah ke nama file (`${job.id}.${format}`) — format
// `../../../../x` membuat yt-dlp/ffmpeg menulis ke luar OUTPUT_DIR.
// Daftar ini mencakup semua format yang dipakai command + dashboard:
//   !mp3 [mp3|opus|m4a|wav] (+ nilai --audio-format yt-dlp yang valid)
//   !mp4 [mp4|webm|mkv] (+ nilai --merge-output-format yt-dlp yang valid)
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
// lolos ke argumen ffmpeg/yt-dlp sebagai string 'NaN').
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
    const { fs, path, os, sharp, getSharp, ffmpegStatic, cfg, store, assertPublicHttpUrl, fileUrl, fileSizeMb, tempFile, isYtDlpMissing, ytDlpBaseArgs, isYouTubeUrl, youtubeMetadata, youtubeAudioDownload, youtubeVideoDownload, runCommand, downloadToFile } = ctx;

    const resolveSharp = () => (typeof getSharp === 'function' ? getSharp() : sharp);

    // URL file bertanda tangan (item #11): /worker-api/files kini butuh auth,
    // jadi semua fileUrl yang dikembalikan job harus membawa ?exp=&sig= agar
    // bot (downloadBuffer tanpa header) dan link Discord tetap bisa membukanya.
    const signedFileUrl = (fileName) => signFileUrl(fileUrl(fileName));

    function getYtDlpArgs() {
        if (typeof ytDlpBaseArgs === 'function') return ytDlpBaseArgs();
        return (ffmpegStatic && fs.existsSync(ffmpegStatic)) ? ['--ffmpeg-location', ffmpegStatic] : [];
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
    await downloadToFile(meta.thumbnail, outputPath, 60_000);
}

async function handleAudio(job) {
    const { url, audioFormat = 'mp3', audioQuality = '0' } = job.payload;
    const safeFormat = assertFormat(audioFormat, AUDIO_FORMATS, 'audio');
    const safeQuality = String(clampInt(audioQuality, 0, 10, 0)); // yt-dlp: 0 (terbaik) - 10
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let succeeded = false;
    try {
        try {
            await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '-x','--audio-format',safeFormat,'--audio-quality',safeQuality,'--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'--no-warnings','-o',outputPath,safeUrl]);
        } catch (err) {
            if (!isYtDlpMissing(err) || !isYouTubeUrl(safeUrl)) throw err;
            await youtubeAudioDownload(job, safeUrl, outputPath, safeFormat);
        }
        if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    } finally {
        if (!succeeded) {
            safeRemoveFile(outputPath);
            cleanupJobPartialFiles(job.id);
        }
    }
}

async function handleVideo(job) {
    const { url, format = 'mp4', quality = 'bv*+ba/b' } = job.payload;
    const safeFormat = assertFormat(format, VIDEO_FORMATS, 'video');
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let succeeded = false;
    try {
        try {
            await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '-f',quality,'--merge-output-format',safeFormat,'--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'--no-warnings','-o',outputPath,safeUrl]);
        } catch (err) {
            if (!isYtDlpMissing(err) || !isYouTubeUrl(safeUrl)) throw err;
            await youtubeVideoDownload(job, safeUrl, outputPath);
        }
        if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    } finally {
        if (!succeeded) {
            safeRemoveFile(outputPath);
            cleanupJobPartialFiles(job.id);
        }
    }
}

async function handleMetadata(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    try {
        const { stdout } = await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '--dump-json','--no-playlist','--no-warnings',safeUrl]);
        let meta;
        try { meta = JSON.parse(stdout.trim()); } catch { throw new Error('Gagal parse metadata'); }
        return {
            id: meta.id, title: meta.title, uploader: meta.uploader,
            duration: meta.duration, durationStr: meta.duration_string,
            viewCount: meta.view_count, likeCount: meta.like_count,
            uploadDate: meta.upload_date, thumbnail: meta.thumbnail, url: meta.webpage_url,
            formats: (meta.formats || []).map(f => ({ formatId: f.format_id, ext: f.ext, quality: f.quality, filesize: f.filesize, note: f.format_note })).slice(0, 20),
        };
    } catch (err) {
        if (!isYtDlpMissing(err) || !isYouTubeUrl(safeUrl)) throw err;
        store.addLog(job.id, 'yt-dlp unavailable; using pure JS YouTube metadata fallback...');
        return youtubeMetadata(safeUrl);
    }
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
        await downloadToFile(safeInputUrl, tmpInput, 120_000);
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
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_raw`);
    const rawPath = `${rawFile}.mp4`;
    const fileName = `${job.id}_compressed.${safeFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let succeeded = false;
    try {
        store.addLog(job.id, 'Downloading video...');
        await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '-f','bv*+ba/b','--merge-output-format','mp4','--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'--no-warnings','-o',rawPath,safeUrl]);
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
    const basePath = path.join(cfg.OUTPUT_DIR, `${job.id}_thumb`);
    const fileName = `${job.id}_thumb.jpg`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_snap.mp4`);
    let succeeded = false;
    try {
        store.addLog(job.id, 'Extracting thumbnail...');
        try {
            await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '--write-thumbnail','--convert-thumbnails','jpg','--skip-download','--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'--no-warnings','-o',basePath,safeUrl]);
        } catch (err) {
            const cur = store.get(job.id);
            if (cur && (cur.status === 'cancelled' || cur.status === 'failed')) throw err;
            if (isYtDlpMissing(err) && isYouTubeUrl(safeUrl)) {
                await youtubeThumbnail(job, safeUrl, outputPath);
                succeeded = true;
                return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'ytdl-core-fallback' };
            }
        }
        const candidates = fs.readdirSync(cfg.OUTPUT_DIR).filter(f => f.startsWith(`${job.id}_thumb`) && /\.(jpg|jpeg|png|webp)$/i.test(f));
        if (candidates.length > 0) {
            const found = path.join(cfg.OUTPUT_DIR, candidates[0]);
            if (found !== outputPath) {
                if (/\.(jpg|jpeg)$/i.test(found)) {
                    fs.renameSync(found, outputPath);
                } else {
                    const imgBuf = fs.readFileSync(found);
                    await resolveSharp()(imgBuf).jpeg({ quality: 90 }).toFile(outputPath);
                    safeRemoveFile(found);
                }
            }
            succeeded = true;
            return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
        }
        if (isYouTubeUrl(safeUrl)) {
            await youtubeThumbnail(job, safeUrl, outputPath);
            succeeded = true;
            return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'ytdl-core-fallback' };
        }
        store.addLog(job.id, 'Fallback: frame extract via ffmpeg...');
        await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '-f','bv[height<=480]/bv/b','--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'--no-warnings','--playlist-items','1','-o',rawFile,safeUrl]);
        if (!fs.existsSync(rawFile)) throw new Error('Gagal download untuk thumbnail');
        await runCommand(job.id, 'ffmpeg', ['-y','-i',rawFile,'-vframes','1','-q:v','2',outputPath], os.tmpdir());
        if (!fs.existsSync(outputPath)) throw new Error('Thumbnail tidak bisa diekstrak');
        succeeded = true;
        return { fileName, fileUrl: signedFileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    } finally {
        cleanupJobTempFiles(job.id, succeeded ? fileName : null);
    }
}

async function handleYtplaylist(job) {
    const { url, audioOnly = false, audioFormat = 'mp3', format = 'mp4', limit = 10 } = job.payload;
    const safeAudioFormat = assertFormat(audioFormat, AUDIO_FORMATS, 'audio');
    const safeFormat = assertFormat(format, VIDEO_FORMATS, 'video');
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const maxItems = clampInt(limit, 1, 25, 10);
    const outTemplate = path.join(cfg.OUTPUT_DIR, `${job.id}_%(playlist_index)s_%(id)s.%(ext)s`);
    let succeeded = false;
    try {
        store.addLog(job.id, `Downloading playlist (max ${maxItems} items)...`);
        const args = [...getYtDlpArgs(), '--yes-playlist','--playlist-items',`1-${maxItems}`,'--no-warnings','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'-o',outTemplate];
        if (audioOnly) { args.push('-x','--audio-format',safeAudioFormat,'--audio-quality','0'); }
        else { args.push('-f','bv*+ba/b','--merge-output-format',safeFormat); }
        args.push(safeUrl);
        await runCommand(job.id, 'yt-dlp', args);
        const prefix = `${job.id}_`;
        const files = fs.readdirSync(cfg.OUTPUT_DIR).filter(f => f.startsWith(prefix)).map(f => ({ fileName: f, fileUrl: signedFileUrl(f), sizeMb: fileSizeMb(path.join(cfg.OUTPUT_DIR, f)) }));
        if (files.length === 0) throw new Error('Tidak ada file yang berhasil didownload');
        succeeded = true;
        return { url: safeUrl, count: files.length, totalMb: Number(files.reduce((s,f)=>s+f.sizeMb,0).toFixed(2)), files };
    } finally {
        if (!succeeded) cleanupJobTempFiles(job.id);
    }
}

async function handleGifmaker(job) {
    const { url, startTime = '0', duration = 5, fps = 12, width = 480 } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_gif_raw.mp4`);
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
        await runCommand(job.id, 'yt-dlp', [...getYtDlpArgs(), '-f','bv[height<=480]/bv/b','--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB || 150}M`,'--no-warnings','-o',rawFile,safeUrl]);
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

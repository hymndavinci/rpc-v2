module.exports = (ctx) => {
    const { fs, path, os, axios, chromium, cheerio, dns, crypto, tls, QRCode, sharp, Tesseract, whoisJson, cfg, store, assertPublicHttpUrl, assertPublicHostname, fileUrl, fileSizeMb, validHttpUrl, tempFile, isYtDlpMissing, isYouTubeUrl, youtubeMetadata, youtubeAudioDownload, youtubeVideoDownload, runCommand, downloadToFile, shouldUseExternalBrowserFallback, safeText, baseOrigin, fetchTextLimited, parseColor, simpleMinify } = ctx;

async function youtubeThumbnail(job, url, outputPath) {
    const meta = await youtubeMetadata(url);
    if (!meta.thumbnail) throw new Error('Thumbnail YouTube tidak ditemukan');
    await downloadToFile(meta.thumbnail, outputPath, 60_000);
}

async function handleAudio(job) {
    const { url, audioFormat = 'mp3', audioQuality = '0' } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.${audioFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    try {
        await runCommand(job.id, 'yt-dlp', ['-x','--audio-format',audioFormat,'--audio-quality',audioQuality,'--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB}M`,'--no-warnings','-o',outputPath,safeUrl]);
    } catch (err) {
        if (!isYtDlpMissing(err) || !isYouTubeUrl(safeUrl)) throw err;
        await youtubeAudioDownload(job, safeUrl, outputPath, audioFormat);
    }
    if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
}

async function handleVideo(job) {
    const { url, format = 'mp4', quality = 'bv*+ba/b' } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.${format}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    try {
        await runCommand(job.id, 'yt-dlp', ['-f',quality,'--merge-output-format',format,'--no-playlist','--max-filesize',`${cfg.MAX_FILE_SIZE_MB}M`,'--no-warnings','-o',outputPath,safeUrl]);
    } catch (err) {
        if (!isYtDlpMissing(err) || !isYouTubeUrl(safeUrl)) throw err;
        await youtubeVideoDownload(job, safeUrl, outputPath);
    }
    if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
}

async function handleMetadata(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    try {
        const { stdout } = await runCommand(job.id, 'yt-dlp', ['--dump-json','--no-playlist','--no-warnings',safeUrl]);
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
    const safeInputUrl = await assertPublicHttpUrl(inputUrl, 'inputUrl');
    const inputExt = safeInputUrl.split('?')[0].split('.').pop().toLowerCase() || 'tmp';
    const tmpInput = tempFile(inputExt);
    const fileName = `${job.id}.${outputFormat}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    store.addLog(job.id, 'Downloading input file...');
    await downloadToFile(safeInputUrl, tmpInput, 120_000);
    store.addLog(job.id, `Converting to ${outputFormat}...`);
    const ffmpegArgs = ['-y', '-i', tmpInput];
    if (videoBitrate) ffmpegArgs.push('-b:v', videoBitrate);
    if (audioBitrate) ffmpegArgs.push('-b:a', audioBitrate);
    ffmpegArgs.push(outputPath);
    try { await runCommand(job.id, 'ffmpeg', ffmpegArgs, os.tmpdir()); } finally { try { fs.unlinkSync(tmpInput); } catch {} }
    if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan setelah konversi');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), outputFormat };
}

async function handleCompress(job) {
    const { url, crf = 28, maxHeight = 720, format = 'mp4' } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_raw`);
    const fileName = `${job.id}_compressed.${format}`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    store.addLog(job.id, 'Downloading video...');
    await runCommand(job.id, 'yt-dlp', ['-f','bv*+ba/b','--merge-output-format','mp4','--no-playlist','--no-warnings','-o',`${rawFile}.mp4`,safeUrl]);
    const rawPath = `${rawFile}.mp4`;
    if (!fs.existsSync(rawPath)) throw new Error('Download gagal');
    store.addLog(job.id, `Compressing (CRF ${crf}, max ${maxHeight}p)...`);
    const vf = `scale='min(iw,trunc(oh*a/2)*2)':'min(${maxHeight},ih)'`;
    try {
        await runCommand(job.id, 'ffmpeg', ['-y','-i',rawPath,'-vf',vf,'-c:v','libx264','-crf',String(crf),'-preset','fast','-c:a','aac','-b:a','128k','-movflags','+faststart',outputPath], os.tmpdir());
    } finally { try { fs.unlinkSync(rawPath); } catch {} }
    if (!fs.existsSync(outputPath)) throw new Error('File output tidak ditemukan setelah compress');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), crf, maxHeight };
}

async function handleThumbnail(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const basePath = path.join(cfg.OUTPUT_DIR, `${job.id}_thumb`);
    const fileName = `${job.id}_thumb.jpg`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    store.addLog(job.id, 'Extracting thumbnail...');
    try {
        await runCommand(job.id, 'yt-dlp', ['--write-thumbnail','--convert-thumbnails','jpg','--skip-download','--no-playlist','--no-warnings','-o',basePath,safeUrl]);
    } catch (err) {
        if (isYtDlpMissing(err) && isYouTubeUrl(safeUrl)) {
            await youtubeThumbnail(job, safeUrl, outputPath);
            return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'ytdl-core-fallback' };
        }
    }
    const candidates = fs.readdirSync(cfg.OUTPUT_DIR).filter(f => f.startsWith(`${job.id}_thumb`) && /\.(jpg|jpeg|png|webp)$/i.test(f));
    if (candidates.length > 0) {
        const found = path.join(cfg.OUTPUT_DIR, candidates[0]);
        if (found !== outputPath) fs.renameSync(found, outputPath);
        return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
    }
    if (isYouTubeUrl(safeUrl)) {
        await youtubeThumbnail(job, safeUrl, outputPath);
        return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'ytdl-core-fallback' };
    }
    store.addLog(job.id, 'Fallback: frame extract via ffmpeg...');
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_snap.mp4`);
    await runCommand(job.id, 'yt-dlp', ['-f','bv[height<=480]/bv/b','--no-playlist','--no-warnings','--playlist-items','1','-o',rawFile,safeUrl]);
    if (!fs.existsSync(rawFile)) throw new Error('Gagal download untuk thumbnail');
    try { await runCommand(job.id, 'ffmpeg', ['-y','-i',rawFile,'-vframes','1','-q:v','2',outputPath], os.tmpdir()); } finally { try { fs.unlinkSync(rawFile); } catch {} }
    if (!fs.existsSync(outputPath)) throw new Error('Thumbnail tidak bisa diekstrak');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
}

async function handleYtplaylist(job) {
    const { url, audioOnly = false, audioFormat = 'mp3', format = 'mp4', limit = 10 } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const maxItems = Math.min(Number(limit), 25);
    const outTemplate = path.join(cfg.OUTPUT_DIR, `${job.id}_%(playlist_index)s_%(id)s.%(ext)s`);
    store.addLog(job.id, `Downloading playlist (max ${maxItems} items)...`);
    const args = ['--yes-playlist','--playlist-items',`1-${maxItems}`,'--no-warnings','--max-filesize',`${cfg.MAX_FILE_SIZE_MB}M`,'-o',outTemplate];
    if (audioOnly) { args.push('-x','--audio-format',audioFormat,'--audio-quality','0'); }
    else { args.push('-f','bv*+ba/b','--merge-output-format',format); }
    args.push(safeUrl);
    await runCommand(job.id, 'yt-dlp', args);
    const prefix = `${job.id}_`;
    const files = fs.readdirSync(cfg.OUTPUT_DIR).filter(f => f.startsWith(prefix)).map(f => ({ fileName: f, fileUrl: fileUrl(f), sizeMb: fileSizeMb(path.join(cfg.OUTPUT_DIR, f)) }));
    if (files.length === 0) throw new Error('Tidak ada file yang berhasil didownload');
    return { url: safeUrl, count: files.length, totalMb: Number(files.reduce((s,f)=>s+f.sizeMb,0).toFixed(2)), files };
}

async function handleGifmaker(job) {
    const { url, startTime = '0', duration = 5, fps = 12, width = 480 } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const rawFile = path.join(cfg.OUTPUT_DIR, `${job.id}_gif_raw.mp4`);
    const palettePng = path.join(cfg.OUTPUT_DIR, `${job.id}_palette.png`);
    const fileName = `${job.id}.gif`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    const maxDur = Math.min(Number(duration), 30);
    const gifFps = Math.min(Number(fps), 24);
    const gifWidth = Math.min(Number(width), 800);
    store.addLog(job.id, 'Downloading video clip...');
    await runCommand(job.id, 'yt-dlp', ['-f','bv[height<=480]/bv/b','--no-playlist','--no-warnings','-o',rawFile,safeUrl]);
    if (!fs.existsSync(rawFile)) throw new Error('Download gagal');
    store.addLog(job.id, 'Generating GIF...');
    try {
        await runCommand(job.id, 'ffmpeg', ['-y','-ss',String(startTime),'-t',String(maxDur),'-i',rawFile,'-vf',`fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,palettegen`,palettePng], os.tmpdir());
        await runCommand(job.id, 'ffmpeg', ['-y','-ss',String(startTime),'-t',String(maxDur),'-i',rawFile,'-i',palettePng,'-lavfi',`fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos [x]; [x][1:v] paletteuse`,outputPath], os.tmpdir());
    } finally { try { fs.unlinkSync(rawFile); } catch {}; try { fs.unlinkSync(palettePng); } catch {}; }
    if (!fs.existsSync(outputPath)) throw new Error('GIF gagal dibuat');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), startTime, duration: maxDur, fps: gifFps, width: gifWidth };
}

    return { handleAudio, handleVideo, handleMetadata, handleConvert, handleCompress, handleThumbnail, handleYtplaylist, handleGifmaker };
};

const { spawn }    = require('child_process');
const { pipeline } = require('stream/promises');
const fs           = require('fs');
const path         = require('path');
const os           = require('os');
const axios        = require('axios');
const { chromium } = require('playwright');
const cheerio      = require('cheerio');
const dns          = require('dns').promises;
const crypto       = require('crypto');
const tls          = require('tls');
const QRCode       = require('qrcode');
const sharp        = require('sharp');
const Tesseract    = require('tesseract.js');
const whoisJson    = require('whois-json');
const ffmpegStatic = require('ffmpeg-static');
let ytdl = null;
try { ytdl = require('@distube/ytdl-core'); } catch {}

const cfg   = require('../config');
const store = require('../jobStore');
const { isSafeHttpUrlSync, assertPublicHttpUrl, assertPublicHostname } = require('../urlGuard');

function fileUrl(fileName) {
    return `${cfg.PUBLIC_URL}/files/${encodeURIComponent(fileName)}`;
}

function fileSizeMb(filePath) {
    if (!fs.existsSync(filePath)) return 0;
    return Number((fs.statSync(filePath).size / 1024 / 1024).toFixed(2));
}

function validHttpUrl(input) {
    return isSafeHttpUrlSync(input);
}

function tempFile(ext) {
    return path.join(os.tmpdir(), `hymn_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`);
}

function getYtDlpCommand() {
    const local = process.env.YTDLP_PATH || path.join(process.cwd(), 'bin', 'yt-dlp');
    if (local && fs.existsSync(local)) return local;
    return 'yt-dlp';
}

function ytDlpInstalled() {
    const local = process.env.YTDLP_PATH || path.join(process.cwd(), 'bin', 'yt-dlp');
    return Boolean(local && fs.existsSync(local));
}

function isYtDlpMissing(err) {
    const msg = (err && (err.code || err.message || err.stack || String(err))) || '';
    return /ENOENT|spawn yt-dlp|yt-dlp.*not found|not found/i.test(String(msg));
}

function isYouTubeUrl(input) {
    try {
        const host = new URL(input).hostname.replace(/^www\./, '');
        return host === 'youtu.be' || host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com');
    } catch { return false; }
}

function requireYtdlFallback() {
    if (!ytdl) throw new Error('@distube/ytdl-core belum terinstall. Pastikan package.json v2.1.8 sudah kereplace lalu restart.');
    return ytdl;
}

async function streamToFile(stream, outputPath) {
    await pipeline(stream, fs.createWriteStream(outputPath));
}

function bestThumbnail(thumbnails) {
    if (!Array.isArray(thumbnails) || thumbnails.length === 0) return null;
    const sorted = [...thumbnails].sort((a,b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
    return sorted[0]?.url || null;
}

async function getYoutubeInfo(url) {
    const yd = requireYtdlFallback();
    return yd.getInfo(url, {
        requestOptions: { headers: { 'User-Agent': 'Mozilla/5.0 HymnWorker/2.1.8' } },
    });
}

async function youtubeMetadata(url) {
    const info = await getYoutubeInfo(url);
    const vd = info.videoDetails || {};
    const formats = (info.formats || []).map(f => ({
        formatId: f.itag ? String(f.itag) : null,
        ext: f.container || null,
        quality: f.qualityLabel || f.audioQuality || null,
        filesize: f.contentLength ? Number(f.contentLength) : null,
        note: [f.hasVideo ? 'video' : null, f.hasAudio ? 'audio' : null, f.qualityLabel || null].filter(Boolean).join('+')
    })).slice(0, 20);
    return {
        id: vd.videoId,
        title: vd.title,
        uploader: vd.author?.name || vd.ownerChannelName || vd.channelId,
        duration: Number(vd.lengthSeconds || 0) || null,
        durationStr: vd.lengthSeconds ? `${Math.floor(Number(vd.lengthSeconds)/60)}:${String(Number(vd.lengthSeconds)%60).padStart(2,'0')}` : null,
        viewCount: vd.viewCount ? Number(vd.viewCount) : null,
        likeCount: vd.likes ? Number(vd.likes) : null,
        uploadDate: vd.uploadDate || null,
        thumbnail: bestThumbnail(vd.thumbnails),
        url: vd.video_url || url,
        formats,
        engine: 'ytdl-core-fallback',
    };
}

async function youtubeVideoDownload(job, url, outputPath) {
    const yd = requireYtdlFallback();
    store.addLog(job.id, 'yt-dlp unavailable; using pure JS YouTube video fallback...');
    const stream = yd(url, {
        filter: (format) => format.hasVideo && format.hasAudio && (format.container === 'mp4' || !format.container),
        quality: 'highest',
        requestOptions: { headers: { 'User-Agent': 'Mozilla/5.0 HymnWorker/2.1.8' } },
    });
    await streamToFile(stream, outputPath);
}

async function youtubeAudioDownload(job, url, outputPath, audioFormat) {
    const yd = requireYtdlFallback();
    store.addLog(job.id, 'yt-dlp unavailable; using pure JS YouTube audio fallback...');
    const tmpAudio = tempFile('webm');
    try {
        const stream = yd(url, {
            filter: 'audioonly',
            quality: 'highestaudio',
            requestOptions: { headers: { 'User-Agent': 'Mozilla/5.0 HymnWorker/2.1.8' } },
        });
        await streamToFile(stream, tmpAudio);
        await runCommand(job.id, 'ffmpeg', ['-y', '-i', tmpAudio, '-vn', '-b:a', '192k', outputPath], os.tmpdir());
    } finally {
        try { fs.unlinkSync(tmpAudio); } catch {}
    }
}

function runCommand(jobId, command, args, cwd) {
    cwd = cwd || cfg.OUTPUT_DIR;
    if (command === 'ffmpeg' && ffmpegStatic && fs.existsSync(ffmpegStatic)) command = ffmpegStatic;
    if (command === 'yt-dlp') command = getYtDlpCommand();
    if (command === 'yt-dlp' && process.env.YTDLP_PATH && fs.existsSync(process.env.YTDLP_PATH)) command = process.env.YTDLP_PATH;
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { cwd, shell: false, env: process.env });
        store.registerProcess(jobId, child);
        let stdout = '', stderr = '';
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Job timeout')); }, cfg.JOB_TIMEOUT_MS);
        child.stdout.on('data', d => { const t = d.toString(); stdout += t; store.addLog(jobId, t); });
        child.stderr.on('data', d => { const t = d.toString(); stderr += t; store.addLog(jobId, t); });
        child.on('error', err => { clearTimeout(timer); store.unregisterProcess(jobId); if ((command || '').includes('yt-dlp') && err.code === 'ENOENT') err.message = 'yt-dlp tidak tersedia di container. Untuk YouTube, command utama pakai fallback JS; fitur playlist/compress/gif dari URL video tetap butuh yt-dlp binary atau custom Docker image.'; reject(err); });
        child.on('close', code => {
            clearTimeout(timer); store.unregisterProcess(jobId);
            if (code !== 0) return reject(new Error(stderr.trim() || `Exit code ${code}`));
            resolve({ stdout, stderr });
        });
    });
}

module.exports = { spawn, pipeline, fs, path, os, axios, chromium, cheerio, dns, crypto, tls, QRCode, sharp, Tesseract, whoisJson, ffmpegStatic, cfg, store, isSafeHttpUrlSync, assertPublicHttpUrl, assertPublicHostname, fileUrl, fileSizeMb, validHttpUrl, tempFile, getYtDlpCommand, ytDlpInstalled, isYtDlpMissing, isYouTubeUrl, requireYtdlFallback, streamToFile, bestThumbnail, getYoutubeInfo, youtubeMetadata, youtubeVideoDownload, youtubeAudioDownload, runCommand };

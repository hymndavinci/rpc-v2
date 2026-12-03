module.exports = (ctx) => {
    const { axios, cfg, store, assertPublicHttpUrl, safeHttpAgent, safeHttpsAgent, handleAudio, handleVideo, handleMetadata, handleScreenshot, handleScrape, handleConvert, handleCompress, handleThumbnail, handleQr, handlePdf, handleImginfo, handleOcr, handleIplookup, handleWhois, handleDns, handleYtplaylist, handleGifmaker, handleHttpcheck, handleExtractlinks, handleHash, handleRobots, handleTextstats, handleUuid, handleBase64, handleUrlcode, handleJsonfmt, handleRegex, handleColor, handleTimestamp, handleSlugify, handlePassword, handleHeaders, handleRedirects, handleSslcert, handleOg, handleFavicon, handleSitemap, handleRss, handleMinify, handleDiff, handleMime, handleExtractEmails, handleWordfreq, handleRobotsCheck } = ctx;
async function runJob(job) {
    switch (job.type) {
        case 'audio':      return handleAudio(job);
        case 'video':      return handleVideo(job);
        case 'metadata':   return handleMetadata(job);
        case 'screenshot': return handleScreenshot(job);
        case 'scrape':     return handleScrape(job);
        case 'convert':    return handleConvert(job);
        case 'compress':   return handleCompress(job);
        case 'thumbnail':  return handleThumbnail(job);
        case 'qr':         return handleQr(job);
        case 'pdf':        return handlePdf(job);
        case 'imginfo':    return handleImginfo(job);
        case 'ocr':        return handleOcr(job);
        case 'iplookup':   return handleIplookup(job);
        case 'whois':      return handleWhois(job);
        case 'dns':        return handleDns(job);
        case 'ytplaylist': return handleYtplaylist(job);
        case 'gifmaker':   return handleGifmaker(job);
        case 'httpcheck':  return handleHttpcheck(job);
        case 'extractlinks': return handleExtractlinks(job);
        case 'hash':       return handleHash(job);
        case 'robots':     return handleRobots(job);
        case 'textstats':  return handleTextstats(job);

        case 'uuid':       return handleUuid(job);
        case 'base64':     return handleBase64(job);
        case 'urlcode':    return handleUrlcode(job);
        case 'jsonfmt':    return handleJsonfmt(job);
        case 'regex':      return handleRegex(job);
        case 'color':      return handleColor(job);
        case 'timestamp':  return handleTimestamp(job);
        case 'slugify':    return handleSlugify(job);
        case 'password':   return handlePassword(job);
        case 'headers':    return handleHeaders(job);
        case 'redirects':  return handleRedirects(job);
        case 'sslcert':    return handleSslcert(job);
        case 'og':         return handleOg(job);
        case 'favicon':    return handleFavicon(job);
        case 'sitemap':    return handleSitemap(job);
        case 'rss':        return handleRss(job);
        case 'minify':     return handleMinify(job);
        case 'diff':       return handleDiff(job);
        case 'mime':       return handleMime(job);
        case 'emails':     return handleExtractEmails(job);
        case 'wordfreq':   return handleWordfreq(job);
        case 'robotscheck': return handleRobotsCheck(job);
        default: throw new Error(`Unknown job type: ${job.type}`);
    }
}

async function sendCallback(job) {
    const url = job.callbackUrl || cfg.WEBHOOK_CALLBACK_URL;
    if (!url) return;
    let safeUrl;
    try {
        safeUrl = await assertPublicHttpUrl(url, 'callbackUrl');
    } catch (error) {
        console.error(`[webhook] callback blocked for job ${job.id}: ${error.message}`);
        return;
    }
    try {
        await axios.post(
            safeUrl,
            { jobId: job.id, type: job.type, status: job.status, result: job.result, error: job.error, finishedAt: job.finishedAt },
            {
                timeout: 10_000,
                maxRedirects: 0,
                ...(safeHttpAgent ? { httpAgent: safeHttpAgent } : {}),
                ...(safeHttpsAgent ? { httpsAgent: safeHttpsAgent } : {}),
            }
        );
    } catch (e) {
        console.error(`[webhook] callback failed for job ${job.id}: ${e.message}`);
    }
}

// Batas waktu keseluruhan per job (#9). Memakai cfg.JOB_TIMEOUT_MS yang sama
// dengan timeout runCommand yt-dlp/ffmpeg (default 15 menit, bisa di-override
// lewat env JOB_TIMEOUT_MS). Job legit terlama yang ada di kode adalah
// download/convert yt-dlp-ffmpeg (dibatasi 15 mnt oleh runCommand sendiri)
// dan screenshot Playwright (maks ~3 mnt dari seluruh wait-nya); 15 menit
// memberi margin besar di atas keduanya. Job yang melewati batas ini
// dianggap hang dan digagalkan agar tidak mengunci slot selamanya.
const JOB_TIMEOUT_MS = Number(cfg.JOB_TIMEOUT_MS) || 900_000;

function releaseJobResources(jobId, reason) {
    if (typeof store.abortJob === 'function') {
        store.abortJob(jobId, reason);
    } else if (typeof store.clearJobTimeout === 'function') {
        store.clearJobTimeout(jobId);
    }
    // Matikan child process (yt-dlp/ffmpeg) bila ada ...
    if (typeof store.killProcess === 'function') {
        store.killProcess(jobId);
    } else {
        const child = store.getProcess(jobId);
        if (child) {
            try { child.kill('SIGKILL'); } catch (_) {}
            store.unregisterProcess(jobId);
        }
    }
    // ... dan tutup context Playwright job ini (browser pool tetap hidup).
    // Await yang menggantung di handler (goto/waitFor/screenshot) akan reject
    // begitu context ditutup.
    if (typeof store.closeBrowser === 'function') {
        Promise.resolve(store.closeBrowser(jobId)).catch(() => {});
    }
}

function processQueue() {
    while (store.getActive() < cfg.MAX_CONCURRENT && store.queueLength() > 0) {
        const jobId = store.dequeue();
        if (!jobId) break;
        const job = store.get(jobId);
        if (!job || job.status === 'cancelled') continue;
        store.incActive();
        store.patch(jobId, { status: 'processing', startedAt: Date.now() });

        const abortController = new AbortController();
        if (typeof store.registerAbortController === 'function') {
            store.registerAbortController(jobId, abortController);
        }
        const runnableJob = { ...job, signal: abortController.signal };

        // Slot HARUS terbebas tepat sekali, bahkan bila runJob tidak pernah
        // settle (hang murni tanpa handle aktif). Timeout melepaskannya;
        // .finally() menjadi no-op bila timeout sudah lebih dulu jalan.
        let slotReleased = false;
        const releaseSlot = () => {
            if (slotReleased) return;
            slotReleased = true;
            if (typeof store.clearJobTimeout === 'function') store.clearJobTimeout(jobId);
            if (typeof store.unregisterAbortController === 'function') store.unregisterAbortController(jobId);
            store.decActive();
            processQueue();
        };

        const timeoutTimer = setTimeout(() => {
            if (typeof store.clearJobTimeout === 'function') store.clearJobTimeout(jobId);
            releaseJobResources(jobId, new Error('Job timeout'));
            const current = store.get(jobId);
            if (current && (current.status === 'processing' || current.status === 'queued')) {
                const timeoutLabel = JOB_TIMEOUT_MS >= 60_000
                    ? `${Math.round(JOB_TIMEOUT_MS / 60_000)} menit`
                    : `${Math.round(JOB_TIMEOUT_MS / 100) / 10} detik`;
                store.patch(jobId, {
                    status: 'failed',
                    error: `Job timeout setelah ${timeoutLabel}`,
                    finishedAt: Date.now(),
                });
                sendCallback(store.get(jobId));
            }
            releaseSlot();
        }, JOB_TIMEOUT_MS);
        // Sengaja TIDAK di-unref: timer ini adalah jaring pengaman terakhir.
        if (typeof store.registerJobTimeout === 'function') {
            store.registerJobTimeout(jobId, timeoutTimer);
        }

        runJob(runnableJob)
            .then(result => {
                clearTimeout(timeoutTimer);
                if (typeof store.clearJobTimeout === 'function') store.clearJobTimeout(jobId);
                if (typeof store.unregisterAbortController === 'function') store.unregisterAbortController(jobId);
                const current = store.get(jobId);
                if (!current) return;
                // Jangan timpa status terminal: job yang di-cancel/timeout
                // tidak boleh berubah menjadi 'done' bila handler-nya akhirnya
                // selesai (bug lama: hanya .catch yang mengecek 'cancelled').
                if (current.status === 'cancelled' || current.status === 'failed' || current.status === 'done') return;
                store.patch(jobId, { status: 'done', result, finishedAt: Date.now() });
                sendCallback(store.get(jobId));
            })
            .catch(err => {
                clearTimeout(timeoutTimer);
                if (typeof store.clearJobTimeout === 'function') store.clearJobTimeout(jobId);
                if (typeof store.unregisterAbortController === 'function') store.unregisterAbortController(jobId);
                const current = store.get(jobId);
                if (!current) return;
                if (current.status === 'cancelled') {
                    sendCallback(current);
                    return;
                }
                // Sudah terminal (mis. timeout lebih dulu patch 'failed'):
                // jangan timpa error timeout dengan error turunan (mis.
                // "Target page, context or browser has been closed").
                if (current.status === 'failed' || current.status === 'done') return;
                store.patch(jobId, { status: 'failed', error: err.message || String(err), finishedAt: Date.now() });
                sendCallback(store.get(jobId));
            })
            .finally(releaseSlot);
    }
}



    return { runJob, sendCallback, processQueue };
};

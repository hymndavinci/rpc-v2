module.exports = (ctx) => {
    const { axios, cfg, store, assertPublicHttpUrl, handleAudio, handleVideo, handleMetadata, handleScreenshot, handleScrape, handleConvert, handleCompress, handleThumbnail, handleQr, handlePdf, handleImginfo, handleOcr, handleIplookup, handleWhois, handleDns, handleYtplaylist, handleGifmaker, handleHttpcheck, handleExtractlinks, handleHash, handleRobots, handleTextstats, handleUuid, handleBase64, handleUrlcode, handleJsonfmt, handleRegex, handleColor, handleTimestamp, handleSlugify, handlePassword, handleHeaders, handleRedirects, handleSslcert, handleOg, handleFavicon, handleSitemap, handleRss, handleMinify, handleDiff, handleMime, handleExtractEmails, handleWordfreq, handleRobotsCheck } = ctx;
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
    try { await axios.post(safeUrl, { jobId: job.id, type: job.type, status: job.status, result: job.result, error: job.error, finishedAt: job.finishedAt }, { timeout: 10_000, maxRedirects: 0 }); }
    catch (e) { console.error(`[webhook] callback failed for job ${job.id}: ${e.message}`); }
}

function processQueue() {
    while (store.getActive() < cfg.MAX_CONCURRENT && store.queueLength() > 0) {
        const jobId = store.dequeue();
        if (!jobId) break;
        const job = store.get(jobId);
        if (!job || job.status === 'cancelled') continue;
        store.incActive();
        store.patch(jobId, { status: 'processing', startedAt: Date.now() });
        runJob(job)
            .then(result => { store.patch(jobId, { status: 'done', result, finishedAt: Date.now() }); sendCallback(store.get(jobId)); })
            .catch(err => {
                const current = store.get(jobId);
                if (current && current.status === 'cancelled') {
                    sendCallback(current);
                    return;
                }
                store.patch(jobId, { status: 'failed', error: err.message || String(err), finishedAt: Date.now() });
                sendCallback(store.get(jobId));
            })
            .finally(() => { store.decActive(); processQueue(); });
    }
}



    return { runJob, sendCallback, processQueue };
};

/**
 * regexWorker.js — worker thread untuk eksekusi regex user (item #29, ReDoS).
 *
 * Dijalankan oleh worker/src/runner/text.js (handleRegex) via worker_threads.
 * Regex dijalankan di thread terpisah agar backtracking katastrofik TIDAK
 * membekukan event loop proses utama (bot + dashboard). Thread induk
 * me-terminate thread ini bila melewati timeout.
 *
 * Protokol: workerData { pattern, flags, text }.
 *   sukses -> parentPort.postMessage({ pattern, flags, count, matches })
 *   gagal  -> parentPort.postMessage({ error: <pesan> })
 *
 * File ini SENGAJA tidak me-require modul proyek lain (startup thread murah,
 * tanpa efek samping).
 */
const { parentPort, workerData } = require('worker_threads');

try {
    const { pattern, flags, text } = workerData;
    const re = new RegExp(pattern, flags);
    const input = String(text == null ? '' : text);
    const matches = [];
    let m;
    let guard = 0;
    while ((m = re.exec(input)) && guard++ < 100) {
        matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
        if (m[0] === '') re.lastIndex++;
    }
    parentPort.postMessage({ pattern, flags: re.flags, count: matches.length, matches });
} catch (err) {
    parentPort.postMessage({ error: err && err.message ? err.message : String(err) });
}

/**
 * jsonStore.js — penyimpanan JSON terpusat (#21).
 *
 * Menggantikan 12 pasang loadData/saveData yang tersebar di commands/* dan
 * uptimeMonitor.js. Setiap store:
 *   - memuat file sekali lalu menyimpannya di cache in-memory (tanpa baca disk
 *     berulang di jalur panas, mis. isAllowedUser per pesan Discord),
 *   - menulis lewat antrean debounce (tulis terakhir menang, default 1 dtk)
 *     sehingga mutasi beruntun tidak menulis ulang file berkali-kali,
 *   - menulis secara atomik via utils/atomicJson (tidak ada file setengah
 *     tertulis bila dua operasi bersamaan).
 *
 * Semantik snapshot (sengaja, agar migrasi tidak mengubah perilaku pemanggil):
 *   - get() mengembalikan DEEP CLONE dari cache — pemanggil bebas memutasi
 *     hasilnya tanpa merusak cache, persis seperti loadData lama yang mem-parse
 *     ulang file di tiap panggilan.
 *   - set(data) menyimpan deep clone dari data — mutasi objek pemanggil
 *     setelah set() tidak ikut ter-flush ke disk.
 *   - update(fn) memutasi cache secara sinkron lalu menjadwalkan flush;
 *     pakai ini untuk read-modify-write atomik dalam satu proses.
 *
 * Catatan: debounce berarti crash dalam jendela ~1 dtk setelah set() bisa
 * kehilangan tulis terakhir. Untuk data non-kritis (pengaturan, log, history)
 * ini dapat diterima; flushAll() dipanggil otomatis di 'beforeExit' sebagai
 * jaring pengaman saat proses keluar secara natural.
 */

const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('./atomicJson');

const DEFAULT_DEBOUNCE_MS = 1000;

// Registry: satu store per path absolut, supaya dua modul yang membuka file
// yang sama (mis. rpcManager + dashboard) berbagi cache yang sama.
const stores = new Map();

function clone(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
}

function freshDefault(defaultValue) {
    if (typeof defaultValue === 'function') return defaultValue();
    if (defaultValue === undefined) return {};
    return clone(defaultValue);
}

function createStore(filePath, options = {}) {
    const file = path.resolve(filePath);
    const indent = options.indent ?? 2;
    const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    const retryMs = options.retryMs ?? 3000;
    const maxRetries = options.maxRetries ?? 5;
    const normalize = typeof options.normalize === 'function' ? options.normalize : null;
    const onError = typeof options.onError === 'function' ? options.onError : null;

    let cache;
    let loaded = false;
    let timer = null;
    let dirty = false;
    let retryCount = 0;
    // Apakah file pernah ada di disk (saat load) atau pernah di-set sejak
    // proses jalan. Dipakai manager per-akun (status/autoMsg/timedMsg) untuk
    // memutuskan "pakai file akun ini" vs "fallback ke legacy": setelah
    // saveData(), file akun dianggap ada walau flush debounce-nya belum
    // menulis ke disk — tanpa ini, loadData() sesaat setelah saveData()
    // akan salah kembali ke legacy/default.
    let fileExisted = false;

    function report(err) {
        if (onError) {
            try { onError(err); } catch (_) {}
        } else {
            console.error(`[jsonStore] ${path.basename(file)}:`, err && err.message ? err.message : err);
        }
    }

    function backupCorruptFile() {
        try {
            if (!fs.existsSync(file)) return null;
            const backupPath = `${file}.corrupt.${Date.now()}`;
            try {
                fs.renameSync(file, backupPath);
            } catch (_) {
                fs.copyFileSync(file, backupPath);
            }
            console.warn(`[jsonStore] Preserved corrupt ${path.basename(file)} as ${path.basename(backupPath)}`);
            return backupPath;
        } catch (backupErr) {
            console.error(`[jsonStore] Failed to preserve corrupt ${path.basename(file)}:`, backupErr && backupErr.message ? backupErr.message : backupErr);
            return null;
        }
    }

    function loadFromDisk() {
        try {
            if (!fs.existsSync(file)) {
                cache = freshDefault(options.defaultValue);
            } else {
                fileExisted = true;
                const raw = fs.readFileSync(file, 'utf8');
                if (raw.trim()) {
                    try {
                        cache = JSON.parse(raw);
                    } catch (parseErr) {
                        backupCorruptFile();
                        throw parseErr;
                    }
                } else {
                    cache = freshDefault(options.defaultValue);
                }
            }
            if (normalize) cache = normalize(cache);
        } catch (err) {
            report(err);
            cache = freshDefault(options.defaultValue);
            if (normalize) {
                try { cache = normalize(cache); } catch (_) {}
            }
        }
        loaded = true;
        return cache;
    }

    function ensureLoaded() {
        if (!loaded) loadFromDisk();
        return cache;
    }

    function flush() {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        if (!dirty) return false;
        try {
            atomicWriteJson(file, ensureLoaded(), indent);
            dirty = false;
            retryCount = 0;
            return true;
        } catch (err) {
            report(err);
            if (dirty && retryCount < maxRetries) {
                retryCount++;
                timer = setTimeout(() => {
                    timer = null;
                    flush();
                }, retryMs);
                if (typeof timer.unref === 'function') timer.unref();
            }
            return false;
        }
    }

    function scheduleFlush() {
        dirty = true;
        retryCount = 0;
        if (timer) return;
        timer = setTimeout(() => {
            timer = null;
            flush();
        }, debounceMs);
        if (typeof timer.unref === 'function') timer.unref();
    }

    return {
        file,

        /** Deep clone dari nilai tersimpan (aman dimutasi pemanggil). */
        get() {
            return clone(ensureLoaded());
        },

        /** Referensi langsung ke cache internal (READ-ONLY — jangan dimutasi). */
        peek() {
            return ensureLoaded();
        },

        /** Ganti nilai tersimpan (di-clone), flush di-debounce. */
        set(data) {
            const next = clone(data);
            cache = normalize ? normalize(next) : next;
            loaded = true;
            fileExisted = true;
            scheduleFlush();
            return clone(cache);
        },

        /** Mutasi atomik: fn(draft) lalu normalize & commit hanya bila sukses. */
        update(fn) {
            const draft = clone(ensureLoaded());
            fn(draft);
            cache = normalize ? normalize(draft) : draft;
            fileExisted = true;
            scheduleFlush();
            return clone(cache);
        },

        /**
         * Apakah file ini "ada" dari sudut pandang proses: pernah dibaca
         * dari disk, atau pernah di-set (flush debounce mungkin belum
         * menulisnya). Untuk keputusan fallback legacy di manager per-akun.
         */
        hasFile() {
            if (fileExisted) return true;
            if (loaded) return false;
            return fs.existsSync(file);
        },

        /** Tulis ke disk sekarang juga (batalkan debounce). */
        flush,

        /** Buang cache; get() berikutnya baca ulang dari disk. */
        invalidate() {
            loaded = false;
            cache = undefined;
            dirty = false;
            retryCount = 0;
            fileExisted = false;
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
        },

        isDirty() {
            return dirty;
        },
    };
}

function getStore(filePath, options = {}) {
    const key = path.resolve(filePath);
    if (!stores.has(key)) stores.set(key, createStore(key, options));
    return stores.get(key);
}

function flushAll() {
    for (const store of stores.values()) {
        try {
            store.flush();
        } catch (_) {}
    }
}

// Jaring pengaman: flush tulis yang masih tertunda bila proses keluar natural.
process.once('beforeExit', flushAll);

module.exports = { getStore, createStore, flushAll };

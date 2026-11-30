const fs = require('fs');
const path = require('path');

function ensureDir(file) {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function syncSleep(ms) {
    try {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    } catch (_) {}
}

let tmpCounter = 0;

function atomicWriteFile(file, content) {
    ensureDir(file);
    const tmp = `${file}.${process.pid}.${Date.now()}.${++tmpCounter}.tmp`;
    try {
        fs.writeFileSync(tmp, content);
        const retryCodes = new Set(['EPERM', 'EBUSY', 'EACCES']);
        let lastRenameErr = null;
        for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
                fs.renameSync(tmp, file);
                lastRenameErr = null;
                break;
            } catch (err) {
                lastRenameErr = err;
                if (!err || !retryCodes.has(err.code) || attempt === 4) {
                    break;
                }
                syncSleep(15 + attempt * 5);
            }
        }
        if (lastRenameErr) {
            if (lastRenameErr.code === 'EPERM' || lastRenameErr.code === 'EBUSY') {
                fs.writeFileSync(file, content, 'utf8');
                try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
                return;
            }
            throw lastRenameErr;
        }
    } catch (err) {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
        throw err;
    }
}

function atomicWriteJson(file, data, spaces = 2) {
    atomicWriteFile(file, JSON.stringify(data, null, spaces));
}

module.exports = { atomicWriteFile, atomicWriteJson };

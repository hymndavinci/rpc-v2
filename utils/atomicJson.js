const fs = require('fs');
const path = require('path');

function ensureDir(file) {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function atomicWriteFile(file, content) {
    ensureDir(file);
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, file);
}

function atomicWriteJson(file, data, spaces = 2) {
    atomicWriteFile(file, JSON.stringify(data, null, spaces));
}

module.exports = { atomicWriteFile, atomicWriteJson };

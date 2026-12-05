const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function dirSizeBytes(targetDir, maxDepth = 5) {
    let total = 0;

    function walk(dir, depth) {
        if (depth > maxDepth || !fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const fp = path.join(dir, entry.name);
            try {
                const st = fs.statSync(fp);
                if (entry.isDirectory()) walk(fp, depth + 1);
                else total += st.size;
            } catch (_) {}
        }
    }

    walk(targetDir, 0);
    return total;
}

function diskUsageForContainer(target = process.env.BUNNY_HOME || process.env.BUNNYJELLYCAT_HOME || process.env.HYMNPLUS_HOME || '/home/container') {
    try {
        const out = execFileSync('df', ['-kP', target], { encoding: 'utf8', timeout: 3000 });
        const line = out.trim().split('\n')[1];
        const parts = line.trim().split(/\s+/);
        const total = Number(parts[1]) * 1024;
        const used = Number(parts[2]) * 1024;
        const free = Number(parts[3]) * 1024;
        return { total, used, free, percent: total ? Math.round((used / total) * 1000) / 10 : 0 };
    } catch (_) {
        return { total: 0, used: 0, free: 0, percent: 0 };
    }
}

module.exports = { dirSizeBytes, diskUsageForContainer };

const WebSocket = require('ws');
const https = require('https');
const http = require('http');
const { EventEmitter } = require('events');

const LAVALINK_HTTP_TIMEOUT_MS = 15000;

// #30: password Lavalink dikirim sebagai header Authorization di tiap request
// REST dan handshake WS. Untuk host remote (bukan localhost), http/ws
// plaintext berarti password lewat jaringan tanpa enkripsi.
//   - Default: host remote + plaintext hanya diperingatkan (bukan diblokir /
//     di-upgrade otomatis) — upgrade paksa akan merusak server remote yang
//     memang tidak menyediakan TLS, dan itu keputusan operator.
//   - LAVALINK_FORCE_TLS=1: upgrade http→https dan ws→wss untuk host remote.
//     Set ini bila Lavalink remote sudah mendukung TLS.
function isLocalHost(host) {
    try {
        const h = new URL(host).hostname.toLowerCase();
        return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
    } catch (_) {
        return false;
    }
}

function upgradeToTls(host, secureScheme) {
    try {
        const u = new URL(host);
        if (u.protocol === 'http:' || u.protocol === 'ws:') u.protocol = secureScheme;
        return u.toString().replace(/\/$/, '');
    } catch (_) {
        return host;
    }
}

class Lavalink extends EventEmitter {
    constructor({ restHost, wsHost, password, clientName }) {
        super();
        const forceTls = ['1', 'true', 'yes', 'on'].includes(
            String(process.env.LAVALINK_FORCE_TLS || '').toLowerCase()
        );
        let rest = restHost.replace(/\/$/, '');
        let ws = wsHost.replace(/\/$/, '');

        if (forceTls) {
            if (!isLocalHost(rest)) rest = upgradeToTls(rest, 'https:');
            if (!isLocalHost(ws)) ws = upgradeToTls(ws, 'wss:');
        } else {
            if (!isLocalHost(rest) && /^http:\/\//i.test(rest)) {
                console.warn('[Lavalink] PERINGATAN: LAVALINK_REST remote memakai http:// — password dikirim plaintext. Pakai https:// atau set LAVALINK_FORCE_TLS=1.');
            }
            if (!isLocalHost(ws) && /^ws:\/\//i.test(ws)) {
                console.warn('[Lavalink] PERINGATAN: LAVALINK_WS remote memakai ws:// — password dikirim plaintext. Pakai wss:// atau set LAVALINK_FORCE_TLS=1.');
            }
        }

        this.restHost = rest;
        this.wsHost = ws;
        this.password = password;
        this.clientName = clientName;
        this.sessionId = null;
        this.ws = null;
        this.userId = null;
        this._reconnectAttempts = 0;
        this._reconnectTimer = null;
        this._destroyed = false;
    }

    async connect(userId) {
        this.userId = userId;
        this._destroyed = false;
        this._reconnectAttempts = 0;
        this._doConnect();
    }

    destroy() {
        this._destroyed = true;
        if (this._reconnectTimer) {
            clearTimeout(this._reconnectTimer);
            this._reconnectTimer = null;
        }
        this.sessionId = null;
        if (this.ws) {
            const oldWs = this.ws;
            this.ws = null;
            try { oldWs.close(1000); } catch (_) {}
        }
    }

    _doConnect() {
        if (this._destroyed) return;
        if (this._reconnectTimer) {
            clearTimeout(this._reconnectTimer);
            this._reconnectTimer = null;
        }
        if (this.ws) {
            const oldWs = this.ws;
            this.ws = null;
            try { oldWs.close(1000); } catch (_) {}
        }

        const ws = new WebSocket(this.wsHost, {
            headers: {
                Authorization: this.password,
                'User-Id': this.userId,
                'Client-Name': this.clientName,
            },
        });
        this.ws = ws;

        ws.on('open', () => {
            if (ws !== this.ws) return;
            console.log('[Lavalink] Connected');
            this._reconnectAttempts = 0;
        });
        ws.on('close', (code, _reason) => {
            if (ws !== this.ws) return;
            this.sessionId = null;
            this.ws = null;
            console.log(`[Lavalink] Closed: ${code}`);
            if (code !== 1000 && !this._destroyed) {
                const delay = Math.min(5000 * Math.pow(2, this._reconnectAttempts), 60000);
                this._reconnectAttempts++;
                console.log(`[Lavalink] Reconnecting in ${delay / 1000}s (attempt ${this._reconnectAttempts})...`);
                if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
                this._reconnectTimer = setTimeout(() => {
                    this._reconnectTimer = null;
                    this._doConnect();
                }, delay);
                if (typeof this._reconnectTimer.unref === 'function') this._reconnectTimer.unref();
            }
        });
        ws.on('error', (error) => {
            if (ws !== this.ws) return;
            console.error('[Lavalink] Error:', error.message);
        });
        ws.on('message', (msg) => {
            if (ws !== this.ws) return;
            try {
                const data = JSON.parse(msg);
                this.handlePayload(data);
            } catch (err) {
                console.error('[Lavalink] Parse error:', err);
            }
        });
    }

    handlePayload(payload) {
        switch (payload.op) {
            case 'ready':
                this.sessionId = payload.sessionId;
                console.log('[Lavalink] Session:', this.sessionId);
                this.emit('ready', payload);
                break;
            case 'playerUpdate':
                this.emit('playerUpdate', payload);
                break;
            case 'event':
                this.emit('event', payload);
                break;
            case 'stats':
                this.emit('stats', payload);
                break;
        }
    }

    async loadTracks(identifier) {
        const url = `${this.restHost}/loadtracks?identifier=${encodeURIComponent(identifier)}`;

        return new Promise((resolve, reject) => {
            const protocol = url.startsWith('https') ? https : http;
            const req = protocol.get(url, {
                headers: { Authorization: this.password }
            }, (res) => {
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    if (res.statusCode !== 200) {
                        reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 200)}`));
                    } else {
                        try {
                            resolve(JSON.parse(data));
                        } catch (e) {
                            reject(new Error(`Invalid JSON from Lavalink: ${data.substring(0, 100)}`));
                        }
                    }
                });
            });
            req.setTimeout(LAVALINK_HTTP_TIMEOUT_MS, () => req.destroy(new Error('Lavalink REST timeout (loadtracks)')));
            req.on('error', reject);
        });
    }

    async updatePlayer(guildId, track, voiceState, options = {}) {
        if (!this.sessionId) throw new Error('Session ID not set');
        const url = `${this.restHost}/sessions/${this.sessionId}/players/${guildId}?noReplace=false`;

        const payload = {
            voice: voiceState
        };

        if (track) {
            // noReplace=false dikirim via query param agar Lavalink mengganti track
            // meskipun encoded sama persis (mis. loop track)
            payload.track = { encoded: track.encoded, userData: {} };
        }

        if (options.volume !== undefined) {
            payload.volume = options.volume;
        }

        if (options.paused !== undefined) {
            payload.paused = options.paused;
        }

        if (options.filters !== undefined) {
            payload.filters = options.filters;
        }

        return this.makeRequest(url, 'PATCH', payload);
    }

    async updatePlayerProperties(guildId, properties = {}) {
        if (!this.sessionId) throw new Error('Session ID not set');
        const url = `${this.restHost}/sessions/${this.sessionId}/players/${guildId}`;

        const payload = {};

        if (properties.volume !== undefined) {
            payload.volume = properties.volume;
        }

        if (properties.paused !== undefined) {
            payload.paused = properties.paused;
        }

        if (properties.filters !== undefined) {
            payload.filters = properties.filters;
        }

        if (properties.position !== undefined) {
            payload.position = properties.position;
        }

        return this.makeRequest(url, 'PATCH', payload);
    }

    async destroyPlayer(guildId) {
        if (!this.sessionId) throw new Error('Session ID not set');
        const url = `${this.restHost}/sessions/${this.sessionId}/players/${guildId}`;

        return new Promise((resolve, reject) => {
            const protocol = url.startsWith('https') ? https : http;
            const urlObj = new URL(url);

            const req = protocol.request({
                hostname: urlObj.hostname,
                port: urlObj.port,
                path: urlObj.pathname + urlObj.search,
                method: 'DELETE',
                headers: { Authorization: this.password }
            }, (res) => {
                res.resume();
                resolve(res.statusCode === 204);
            });

            req.setTimeout(LAVALINK_HTTP_TIMEOUT_MS, () => req.destroy(new Error('Lavalink REST timeout (destroyPlayer)')));
            req.on('error', reject);
            req.end();
        });
    }

    makeRequest(url, method, body) {
        return new Promise((resolve, reject) => {
            const protocol = url.startsWith('https') ? https : http;
            const urlObj = new URL(url);

            const options = {
                hostname: urlObj.hostname,
                port: urlObj.port,
                path: urlObj.pathname + urlObj.search,
                method: method,
                headers: {
                    Authorization: this.password,
                    'Content-Type': 'application/json'
                }
            };

            const req = protocol.request(options, (res) => {
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    if (res.statusCode >= 400) {
                        reject(new Error(`HTTP ${res.statusCode}`));
                    } else if (!data) {
                        resolve({});
                    } else {
                        try {
                            resolve(JSON.parse(data));
                        } catch (_) {
                            reject(new Error(`Invalid JSON from Lavalink: ${data.substring(0, 100)}`));
                        }
                    }
                });
            });

            req.setTimeout(LAVALINK_HTTP_TIMEOUT_MS, () => req.destroy(new Error('Lavalink REST timeout')));
            req.on('error', reject);
            if (body) {
                req.write(JSON.stringify(body));
            }
            req.end();
        });
    }
}

module.exports = Lavalink;
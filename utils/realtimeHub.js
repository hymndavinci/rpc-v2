'use strict';

const { EventEmitter } = require('events');

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

const BROADCAST_CHANNEL = 'broadcast';

const EVENTS = Object.freeze({
    AFK_LOGS: 'afk-logs',
    SNIPE: 'snipe',
    ALERT: 'alert',
    ACCOUNTS: 'accounts',
    USERNAME_WATCH: 'username-watch',
});

function publish(event, payload = {}) {
    if (!event || typeof event !== 'string') return;
    const listeners = emitter.listeners(BROADCAST_CHANNEL);
    for (const listener of listeners) {
        try {
            listener(event, payload);
        } catch (err) {
            console.error(`[realtimeHub] listener error on "${event}":`, err?.message || err);
        }
    }
}

function subscribe(listener) {
    if (typeof listener !== 'function') {
        return () => {};
    }
    emitter.on(BROADCAST_CHANNEL, listener);
    let active = true;
    return () => {
        if (!active) return;
        active = false;
        emitter.off(BROADCAST_CHANNEL, listener);
    };
}

function listenerCount() {
    return emitter.listenerCount(BROADCAST_CHANNEL);
}

module.exports = {
    publish,
    subscribe,
    listenerCount,
    EVENTS,
};

function truthy(value) {
    return /^(1|true|yes|on)$/i.test(String(value || ''));
}

module.exports = function requestLogger(options = {}) {
    const enabled = options.enabled ?? truthy(process.env.DASHBOARD_ROUTE_LOGS);
    const slowMs = Number(process.env.DASHBOARD_SLOW_ROUTE_MS || 750);

    return (req, res, next) => {
        if (!enabled) return next();

        const startedAt = Date.now();
        res.on('finish', () => {
            const ms = Date.now() - startedAt;
            const marker = ms >= slowMs ? 'slow' : 'route';
            console.log(`[dashboard:${marker}] ${req.method} ${req.originalUrl} -> ${res.statusCode} ${ms}ms`);
        });
        next();
    };
};

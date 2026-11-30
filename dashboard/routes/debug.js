function routePathFromLayer(layer) {
    if (layer.route?.path) return layer.route.path;
    if (layer.regexp?.fast_slash) return '/';
    if (layer.path) return layer.path;
    return null;
}

function collectRoutes(app) {
    const stack = app.router?.stack || app._router?.stack || [];
    const routes = [];

    for (const layer of stack) {
        if (!layer.route) continue;
        const methods = Object.keys(layer.route.methods || {}).map((m) => m.toUpperCase()).sort();
        routes.push({
            methods,
            path: routePathFromLayer(layer),
        });
    }

    return routes.sort((a, b) => String(a.path).localeCompare(String(b.path)));
}

module.exports = function registerDebugRoutes(app, options = {}) {
    app.get('/api/debug/routes', (req, res) => {
        res.json({
            success: true,
            count: collectRoutes(app).length,
            routes: collectRoutes(app),
        });
    });

    app.get('/api/debug/runtime', (req, res) => {
        const mem = process.memoryUsage();
        res.json({
            success: true,
            node: process.version,
            pid: process.pid,
            uptime: Math.floor(process.uptime()),
            env: process.env.NODE_ENV || 'development',
            memory: {
                rss: mem.rss,
                heapUsed: mem.heapUsed,
                heapTotal: mem.heapTotal,
                external: mem.external,
            },
            clients: (options.clients || [])
                .map((client, index) => {
                    if (!client) return null;
                    return {
                        index: index + 1,
                        ready: Boolean(client.user),
                        user: client.user?.username || null,
                        id: client.user?.id || null,
                        guilds: client.guilds?.cache?.size || 0,
                        ping: client.ws?.ping ?? null,
                        status: client.presence?.status || null,
                    };
                })
                .filter(Boolean),
        });
    });
};

function asyncRoute(fn) {
    return function wrappedAsyncRoute(req, res, next) {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

function sendError(res, error, status = 500) {
    const code = error.statusCode || error.status || status;
    // Pesan error generik ke klien (#22c): detail hanya ke log server.
    // Error 4xx (validasi klien) tetap memakai pesannya.
    if (code >= 500) {
        console.error('[dashboard:asyncRoute]', error.stack || error.message || error);
    }
    res.status(code).json({
        success: false,
        error: code >= 500 ? 'Internal server error' : (error.message || String(error)),
    });
}

module.exports = { asyncRoute, sendError };

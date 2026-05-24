function asyncRoute(fn) {
    return function wrappedAsyncRoute(req, res, next) {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

function sendError(res, error, status = 500) {
    res.status(error.statusCode || error.status || status).json({
        success: false,
        error: error.message || String(error),
    });
}

module.exports = { asyncRoute, sendError };

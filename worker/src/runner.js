/**
 * Worker runner bootstrap.
 * Real implementation is split into worker/src/runner/* so each feature is debuggable.
 */

const ctx = require('./runner/base');
Object.assign(ctx, require('./runner/http')(ctx));
Object.assign(ctx, require('./runner/media')(ctx));
Object.assign(ctx, require('./runner/screenshot')(ctx));
Object.assign(ctx, require('./runner/web')(ctx));
Object.assign(ctx, require('./runner/text')(ctx));
Object.assign(ctx, require('./runner/dispatch')(ctx));

module.exports = { processQueue: ctx.processQueue };
